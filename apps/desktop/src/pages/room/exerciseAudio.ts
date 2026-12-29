import type { ExerciseConfig } from '@poke-life/contracts'
import { exerciseCues, exercisePose } from '@poke-life/game-core'

type Chart = ExerciseConfig['charts'][number]
type Action = ExerciseConfig['actions'][number]

// One audio clock owns both the accompaniment and all movement transients.
export class ExerciseAudio {
  private context?: AudioContext
  private master?: GainNode
  private buffers = new Map<string, Promise<AudioBuffer>>()
  private sources = new Set<AudioScheduledSourceNode>()
  private branches = new Set<AudioNode>()
  private timer = 0
  private anchor = 0
  private offset = 0
  private active = false
  private generation = 0
  muted = false

  private ensure() {
    this.context ??= new AudioContext({ latencyHint: 'interactive' })
    if (!this.master) {
      this.master = this.context.createGain()
      this.master.gain.value = this.muted ? 0 : 0.7
      this.master.connect(this.context.destination)
    }
    return this.context
  }
  unlock() {
    const context = this.ensure()
    return context.resume()
  }
  preload(action: Action) {
    if (!action.music) return Promise.resolve(undefined)
    const context = this.ensure(),
      src = action.music.src
    if (!this.buffers.has(src))
      this.buffers.set(
        src,
        fetch(src)
          .then(async (response) => {
            if (!response.ok) throw Error('音乐加载失败')
            return context.decodeAudioData(await response.arrayBuffer())
          })
          .catch((error) => {
            this.buffers.delete(src)
            throw error
          }),
      )
    return this.buffers.get(src)!
  }
  setMuted(muted: boolean) {
    this.muted = muted
    if (this.context && this.master)
      this.master.gain.setTargetAtTime(muted ? 0 : 0.7, this.context.currentTime, 0.008)
  }
  get running() {
    return this.active && this.context?.state === 'running'
  }
  get elapsed() {
    if (!this.active || !this.context) return this.offset
    const output = this.context.getOutputTimestamp?.().contextTime
    const audible = output && output > 0 ? output : this.context.currentTime
    return Math.max(this.offset, this.offset + (audible - this.anchor) * 1000)
  }
  private track<T extends AudioScheduledSourceNode>(node: T) {
    this.sources.add(node)
    node.onended = () => {
      this.sources.delete(node)
      node.disconnect()
    }
    return node
  }
  stop() {
    this.generation++
    this.offset = this.elapsed
    this.active = false
    window.clearInterval(this.timer)
    const stopAt = this.context ? this.context.currentTime + 0.008 : 0
    if (this.context && this.master) {
      const now = this.context.currentTime
      this.master.gain.cancelScheduledValues(now)
      this.master.gain.setValueAtTime(this.master.gain.value, now)
      this.master.gain.linearRampToValueAtTime(0, now + 0.006)
    }
    for (const source of this.sources) {
      try {
        source.stop(stopAt)
      } catch {
        /* Already ended. */
      }
    }
    this.sources.clear()
    const branches = [...this.branches]
    window.setTimeout(() => branches.forEach((node) => node.disconnect()), 12)
    this.branches.clear()
  }
  async play(chart: Chart, action: Action, elapsed: number) {
    this.stop()
    const generation = this.generation
    const context = this.ensure()
    await context.resume()
    const buffer = await this.preload(action)
    if (generation !== this.generation) return false
    if (context.state !== 'running') throw Error('音频未启动')
    this.offset = elapsed
    this.anchor = context.currentTime + 0.08
    this.master!.gain.setValueAtTime(this.muted ? 0 : 0.7, this.anchor)
    this.active = true
    const duration = (chart.prepare + chart.finish + (60 / chart.bpm) * chart.beats * chart.loops) * 1000
    if (buffer && action.music) {
      const music = action.music
      if (music.offset + music.length > buffer.duration + 0.001) {
        this.stop()
        throw Error('音乐配置超出资源时长')
      }
      const source = this.track(context.createBufferSource())
      const filter = context.createBiquadFilter(),
        gain = context.createGain()
      this.branches.add(filter)
      this.branches.add(gain)
      filter.type = 'lowpass'
      filter.frequency.value = action.renderer === 'breath' ? 1000 : 9000
      const breathing = exercisePose(
        chart,
        Math.max(0, (elapsed - chart.prepare * 1000) / (60000 / chart.bpm)),
      )
      gain.gain.value =
        action.renderer === 'breath'
          ? 0.28 + 0.37 * (breathing.event.pose === 'inhale' ? breathing.progress : 1 - breathing.progress)
          : 0.75
      if (action.renderer === 'breath') {
        for (const cue of exerciseCues(chart).filter((cue) => cue.at >= elapsed)) {
          const at = this.anchor + (cue.at - elapsed) / 1000
          gain.gain.linearRampToValueAtTime(cue.pose === 'inhale' ? 0.28 : 0.65, at)
        }
      }
      gain.gain.setValueAtTime(
        action.renderer === 'breath' ? 0.28 : 0.75,
        this.anchor + Math.max(0, (duration - elapsed) / 1000 - 0.3),
      )
      gain.gain.linearRampToValueAtTime(0, this.anchor + (duration - elapsed) / 1000)
      source.buffer = buffer
      source.loop = true
      source.loopStart = music.offset
      source.loopEnd = music.offset + music.length
      const rate = chart.bpm / music.bpm
      source.playbackRate.value = rate
      const phase =
        ((((elapsed / 1000 - chart.prepare) * rate) % music.length) + music.length) % music.length
      source.connect(filter).connect(gain).connect(this.master!)
      source.start(this.anchor, music.offset + phase)
      source.stop(this.anchor + (duration - elapsed) / 1000)
    }
    const cues = exerciseCues(chart).map((cue) => ({
      ...cue,
      kind: cue.pose,
      frequency:
        cue.lane === 'right'
          ? 660
          : cue.lane === 'left'
            ? 220
            : cue.pose === 'open'
              ? 880
              : cue.pose === 'close'
                ? 160
                : 440,
    }))
    const count = Math.ceil((chart.prepare * chart.bpm) / 60)
    const pre = Array.from({ length: count }, (_, i) => ({
      at: chart.prepare * 1000 - ((count - i) * 60000) / chart.bpm,
      kind: 'count',
      frequency: i === count - 1 ? 880 : 440,
      strong: false,
    }))
    const queue = [...pre, ...cues].filter((cue) => cue.at >= elapsed - 0.5).sort((a, b) => a.at - b.at)
    let next = 0
    const schedule = () => {
      if (!this.active) return
      while (next < queue.length) {
        const cue = queue[next],
          at = this.anchor + (cue.at - elapsed) / 1000
        if (at > context.currentTime + 0.15) break
        next++
        if (at < context.currentTime - 0.015) continue
        const osc = this.track(context.createOscillator()),
          gain = context.createGain()
        this.branches.add(gain)
        const breath = cue.kind === 'inhale' || cue.kind === 'exhale'
        osc.type = cue.kind === 'open' ? 'triangle' : 'sine'
        osc.frequency.setValueAtTime(cue.frequency, at)
        osc.frequency.exponentialRampToValueAtTime(cue.frequency * 0.55, at + (breath ? 0.5 : 0.1))
        const peak = breath ? 0.045 : cue.kind === 'count' ? 0.09 : cue.strong ? 0.24 : 0.17
        gain.gain.setValueAtTime(0.0001, at)
        gain.gain.linearRampToValueAtTime(peak, at + 0.003)
        gain.gain.exponentialRampToValueAtTime(0.0001, at + (breath ? 0.8 : 0.14))
        osc.connect(gain).connect(this.master!)
        osc.start(at)
        osc.stop(at + (breath ? 0.85 : 0.16))
      }
    }
    schedule()
    this.timer = window.setInterval(schedule, 25)
    return true
  }
  close() {
    this.stop()
    void this.context?.close()
  }
}

import { onUnmounted, watch, ref } from 'vue'
import { useLife } from '../../stores/life'
export const exerciseAudioActive = ref(false)
export function useAudio(background = true) {
  const life = useLife()
  let audio: AudioContext | undefined
  let music: GainNode | undefined
  async function play(ctx: AudioContext, destination: GainNode) {
    const response = await fetch('/sunwalk.mp3')
    if (!response.ok) throw new Error('音乐加载失败')
    const source = ctx.createBufferSource()
    source.buffer = await ctx.decodeAudioData(await response.arrayBuffer())
    source.loop = true
    source.connect(destination)
    source.start()
  }
  watch(
    () =>
      background && life.ready && life.state.sound && !exerciseAudioActive.value
        ? life.state.musicVolume / 100
        : 0,
    (level) => {
      if (!window.AudioContext) return
      if (level > 0 && !music) {
        audio ??= new AudioContext()
        music = audio.createGain()
        music.gain.value = 0
        music.connect(audio.destination)
        play(audio, music).catch(() => life.notify('背景音乐加载失败，请重新打开小屋'))
      }
      if (audio && music) music.gain.setTargetAtTime(level, audio.currentTime, 0.025)
    },
  )
  function unlock() {
    if (life.state.sound && audio?.state === 'suspended') void audio.resume()
  }
  function visibility() {
    if (document.hidden) void audio?.suspend()
    else unlock()
  }
  document.addEventListener('visibilitychange', visibility)
  const events = ['pointerdown', 'pointerup', 'keydown', 'click']
  events.forEach((e) => document.addEventListener(e, unlock))
  onUnmounted(() => {
    document.removeEventListener('visibilitychange', visibility)
    events.forEach((e) => document.removeEventListener(e, unlock))
    void audio?.close()
  })
  return (freq = 560, texture: OscillatorType = 'sine') => {
    if (!life.state.sound || !window.AudioContext) return
    audio ??= new AudioContext()
    const osc = audio.createOscillator(),
      gain = audio.createGain(),
      t = audio.currentTime
    osc.type = texture
    osc.frequency.setValueAtTime(freq, t)
    osc.frequency.exponentialRampToValueAtTime(freq * 1.62, t + 0.12)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.linearRampToValueAtTime(0.065, t + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22)
    osc.connect(gain).connect(audio.destination)
    osc.start()
    osc.stop(t + 0.25)
  }
}

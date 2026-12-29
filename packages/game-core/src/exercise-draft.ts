import type { ExerciseCompletion } from '@poke-life/contracts'
// A reset cannot discard an in-flight native request or the only in-memory intent.
export class ExerciseDraft {
  pending: ExerciseCompletion | undefined
  busy = false
  get locked() {
    return this.busy || !!this.pending
  }
  change(reset: () => void) {
    if (this.locked) return false
    reset()
    return true
  }
  capture(value: ExerciseCompletion) {
    if (this.pending && this.pending.record.session !== value.record.session)
      throw Error('仍有待保存的练习')
    this.pending = value
  }
  async save(write: (value: ExerciseCompletion) => Promise<void>) {
    if (this.busy || !this.pending) return
    const value = this.pending
    this.busy = true
    try {
      await write(value)
      this.pending = undefined
    } finally {
      this.busy = false
    }
  }
}

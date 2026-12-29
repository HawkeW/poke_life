// A disposer owns only the presentation that created it.
export function presentationOwner() {
  let current: symbol | undefined
  return (finish: () => void) => {
    const token = Symbol()
    current = token
    return () => {
      if (current !== token) return
      current = undefined
      finish()
    }
  }
}

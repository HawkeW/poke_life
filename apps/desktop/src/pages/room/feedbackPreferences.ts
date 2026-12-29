import { ref } from 'vue'
function read() {
  try {
    return localStorage.getItem('poke-life/reduced-feedback') === 'true'
  } catch {
    return false
  }
}
export const reducedFeedback = ref(read())
export function saveFeedbackPreference() {
  try {
    localStorage.setItem('poke-life/reduced-feedback', String(reducedFeedback.value))
  } catch {
    /* Session preference still applies. */
  }
}

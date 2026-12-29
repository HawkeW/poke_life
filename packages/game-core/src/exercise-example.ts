import { exerciseConfig } from './exercise-config'
// Same engine and renderer, new IDs and timing. Select this config in the panel.
export const morningExerciseConfig = structuredClone(exerciseConfig)
morningExerciseConfig.pages.push({ id: 'morning-desk', name: '晨光桌边', layout: 'desk' })
morningExerciseConfig.charts.push({
  ...structuredClone(exerciseConfig.charts[1]),
  id: 'gentle-four',
  bpm: 84,
})
morningExerciseConfig.actions.push({
  ...exerciseConfig.actions[1],
  id: 'gentle-hands',
  name: '慢拍手心操',
  chart: 'gentle-four',
})
morningExerciseConfig.defaultPage = 'morning-desk'
morningExerciseConfig.defaultAction = 'gentle-hands'

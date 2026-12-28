import type { Skill, Attribute } from '@poke-life/contracts'
export function findSkill(skills: Skill[], name: string) {
  const key = (s: string) => s.trim().normalize('NFKC').toLowerCase()
  return skills.find((skill) => key(skill.name) === key(name))
}

export function register(skills: Skill[], name: string, fields: Attribute[], initial?: number) {
  let skill = findSkill(skills, name)
  if (!skill) {
    skill = { id: crypto.randomUUID(), name: name.trim(), fields: [] }
    skills.push(skill)
  }
  if (initial !== undefined) skill.initial ??= initial
  skill.fields = [...new Set([...skill.fields, ...fields])]
  return skill
}

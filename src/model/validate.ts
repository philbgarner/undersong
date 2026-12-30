import { QUANTIZE, type Cue } from './types.ts'

export const BPM_MIN = 20
export const BPM_MAX = 400

const isVolume = (value: number) => Number.isFinite(value) && value >= 0
const isCount = (value: number) => Number.isInteger(value) && value >= 1

/** What is wrong with a cue, in words. Empty when it can be played. */
export function validateCue(cue: Cue): string[] {
  const problems: string[] = []
  const check = (ok: boolean, problem: string) => {
    if (!ok) problems.push(problem)
  }
  const unique = (kind: string, items: readonly { id: string }[]) => {
    const seen = new Set<string>()
    for (const { id } of items) {
      check(id !== '', `A ${kind} has no id`)
      check(!seen.has(id), `Two ${kind}s have the id "${id}"`)
      seen.add(id)
    }
    return seen
  }

  check(cue.bpm >= BPM_MIN && cue.bpm <= BPM_MAX, `The BPM must be from ${BPM_MIN} to ${BPM_MAX}`)
  check(isCount(cue.beatsPerBar), 'The beats per bar must be a whole number from 1')
  check(isCount(cue.bars), 'The length in bars must be a whole number from 1')
  const stems = unique('stem', cue.stems)
  const states = unique('state', cue.states)
  const sections = unique('section', cue.sections ?? [])
  unique('rule', cue.rules)

  const inSection = (what: string, section: string | undefined) =>
    check(section === undefined || sections.has(section), `${what} uses the section "${section}", which doesn't exist`)
  for (const section of cue.sections ?? []) {
    check(isCount(section.bars), `The length of section "${section.name}" must be a whole number of bars from 1`)
  }
  for (const stem of cue.stems) {
    check(isVolume(stem.volume), `The volume of stem "${stem.name}" must be 0 or more`)
    inSection(`Stem "${stem.name}"`, stem.section)
  }
  for (const state of cue.states) {
    inSection(`State "${state.name}"`, state.section)
    for (const [stem, volume] of Object.entries(state.mix)) {
      check(stems.has(stem), `State "${state.name}" uses the stem "${stem}", which doesn't exist`)
      check(isVolume(volume), `The volume of "${stem}" in state "${state.name}" must be 0 or more`)
    }
  }
  if (cue.initial !== undefined) check(states.has(cue.initial), `The first state "${cue.initial}" doesn't exist`)
  for (const rule of cue.rules) {
    check(rule.on !== '', `Rule "${rule.id}" has no event`)
    check(rule.off !== rule.on, `Rule "${rule.id}" starts and ends on the same event`)
    check(states.has(rule.state), `Rule "${rule.id}" uses the state "${rule.state}", which doesn't exist`)
    check(QUANTIZE.includes(rule.quantize), `Rule "${rule.id}" has an unknown timing "${rule.quantize}"`)
    check(Number.isFinite(rule.fade) && rule.fade >= 0, `The fade of rule "${rule.id}" must be 0 or more`)
    check(rule.priority === undefined || Number.isFinite(rule.priority), `The priority of rule "${rule.id}" must be a number`)
  }
  return problems
}

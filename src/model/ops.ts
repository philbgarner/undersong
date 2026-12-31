import type { Cue, MixState, Rule, Section, Stem } from './types.ts'

// Editing a cue. Every function returns a new cue and leaves the old one alone.

/** An id made from a name that none of `taken` has. */
export function uniqueId(name: string, taken: Iterable<string>): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item'
  const used = new Set(taken)
  let id = base
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`
  return id
}

const ids = (items: readonly { id: string }[]) => items.map((item) => item.id)

function patch<T extends { id: string }>(items: readonly T[], id: string, change: Partial<Omit<T, 'id'>>): T[] {
  if (!items.some((item) => item.id === id)) throw new Error(`There is no "${id}"`)
  return items.map((item) => (item.id === id ? { ...item, ...change } : item))
}

export function createCue(init: Partial<Cue> = {}): Cue {
  return { id: 'cue', name: 'Cue', bpm: 120, beatsPerBar: 4, bars: 4, stems: [], states: [], rules: [], ...init }
}

export function addStem(cue: Cue, stem: Omit<Stem, 'id' | 'volume'> & Partial<Stem>): Cue {
  const id = stem.id ?? uniqueId(stem.name, ids(cue.stems))
  return { ...cue, stems: [...cue.stems, { volume: 1, ...stem, id }] }
}

export function updateStem(cue: Cue, id: string, change: Partial<Omit<Stem, 'id'>>): Cue {
  return { ...cue, stems: patch(cue.stems, id, change) }
}

/** Also takes it out of every state and composition. */
export function removeStem(cue: Cue, id: string): Cue {
  return {
    ...cue,
    stems: cue.stems.filter((stem) => stem.id !== id).map((stem) => (stem.composition
      ? { ...stem, composition: { ...stem.composition, tracks: stem.composition.tracks.filter((track) => track.stem !== id) } } : stem)),
    states: cue.states.map((state) => (Object.hasOwn(state.mix, id) ? { ...state, mix: without(state.mix, id) } : state)),
  }
}

export function addSection(cue: Cue, section: { name: string; bars: number; id?: string }): Cue {
  const sections = cue.sections ?? []
  const id = section.id ?? uniqueId(section.name, ids(sections))
  return { ...cue, sections: [...sections, { id, name: section.name, bars: section.bars }] }
}

export function updateSection(cue: Cue, id: string, change: Partial<Omit<Section, 'id'>>): Cue {
  return { ...cue, sections: patch(cue.sections ?? [], id, change) }
}

/** Also removes its stems, and takes it out of every state. */
export function removeSection(cue: Cue, id: string): Cue {
  const rest = cue.stems.filter((stem) => stem.section === id).reduce((left, stem) => removeStem(left, stem.id), cue)
  return {
    ...rest,
    sections: (cue.sections ?? []).filter((section) => section.id !== id),
    states: rest.states.map((state) => {
      const { section, ...others } = state
      return section === id ? others : state
    }),
  }
}

export function addState(cue: Cue, state: { name: string; id?: string; mix?: MixState['mix']; section?: string }): Cue {
  const id = state.id ?? uniqueId(state.name, ids(cue.states))
  const { name, mix = {}, section } = state
  return { ...cue, states: [...cue.states, { id, name, mix, ...(section === undefined ? {} : { section }) }] }
}

/** Sets a stem's volume in a state. `undefined` leaves the stem to what is below the state. */
export function setStateVolume(cue: Cue, stateId: string, stemId: string, volume: number | undefined): Cue {
  const state = cue.states.find(({ id }) => id === stateId)
  if (!state) throw new Error(`There is no "${stateId}"`)
  const mix = volume === undefined ? without(state.mix, stemId) : { ...state.mix, [stemId]: volume }
  return { ...cue, states: patch(cue.states, stateId, { mix }) }
}

/** Also removes the rules that use it. A track that waits for no other state is not heard any more. */
export function removeState(cue: Cue, id: string): Cue {
  const { initial, ...rest } = cue
  return {
    ...rest,
    ...(initial !== undefined && initial !== id ? { initial } : {}),
    stems: cue.stems.map((stem) => {
      const { composition } = stem
      if (!composition?.tracks.some(({ states }) => states?.includes(id))) return stem
      const tracks = composition.tracks.map((track) => (track.states ? { ...track, states: track.states.filter((state) => state !== id) } : track))
      return { ...stem, composition: { ...composition, tracks } }
    }),
    states: cue.states.filter((state) => state.id !== id),
    rules: cue.rules.filter((rule) => rule.state !== id),
  }
}

export function addRule(cue: Cue, rule: Omit<Rule, 'id' | 'quantize' | 'fade'> & Partial<Rule>): Cue {
  const id = rule.id ?? uniqueId([rule.on, rule.target].filter(Boolean).join('-'), ids(cue.rules))
  return { ...cue, rules: [...cue.rules, { quantize: 'bar', fade: 0.5, ...rule, id }] }
}

export function updateRule(cue: Cue, id: string, change: Partial<Omit<Rule, 'id'>>): Cue {
  return { ...cue, rules: patch(cue.rules, id, change) }
}

export function removeRule(cue: Cue, id: string): Cue {
  return { ...cue, rules: cue.rules.filter((rule) => rule.id !== id) }
}

function without(mix: MixState['mix'], id: string): MixState['mix'] {
  return Object.fromEntries(Object.entries(mix).filter(([key]) => key !== id))
}

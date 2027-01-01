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

/** Also takes it out of every state and arrangement. */
export function removeStem(cue: Cue, id: string): Cue {
  return {
    ...cue,
    stems: cue.stems.filter((stem) => stem.id !== id).map((stem) => (stem.arrangement
      ? { ...stem, arrangement: { ...stem.arrangement, tracks: stem.arrangement.tracks.filter((track) => track.stem !== id) } } : stem)),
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
      const { arrangement } = stem
      if (!arrangement?.tracks.some(({ states, except }) => states?.includes(id) || except?.includes(id))) return stem
      const tracks = arrangement.tracks.map(({ states, except, ...track }) => {
        const others = except?.filter((state) => state !== id) ?? []
        return { ...track, ...(states ? { states: states.filter((state) => state !== id) } : {}), ...(others.length > 0 ? { except: others } : {}) }
      })
      return { ...stem, arrangement: { ...arrangement, tracks } }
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

/**
 * The cue with only these stems and arrangements, for a place that wants just a part of the music. They still follow the events.
 * One that nothing would start plays from the beginning. What a chosen arrangement plays is heard in it, but not by itself. With
 * none that the cue has, it stays as it is.
 */
export function chooseStems(cue: Cue, chosen: Iterable<string>): Cue {
  const wanted = new Set(chosen)
  const picked = cue.stems.filter(({ id }) => wanted.has(id))
  if (picked.length === 0) return cue
  const reached = cue.states.filter(({ id }) => id === cue.initial || cue.rules.some((rule) => rule.state === id))
  const isStarted = ({ id, section }: Stem) =>
    reached.some((state) => (section === undefined || state.section === section) && (state.mix[id] ?? (section === undefined ? 0 : 1)) > 0)
  const started = new Set(picked.filter(isStarted).map(({ id }) => id))
  const inside = new Set(picked.flatMap(({ arrangement }) => arrangement?.tracks.map(({ stem }) => stem) ?? []))
  const stems = cue.stems.filter(({ id }) => wanted.has(id) || inside.has(id)).map((stem): Stem => {
    const { section, ...rest } = stem
    return section === undefined || started.has(stem.id) ? stem : rest
  })
  const sections = (cue.sections ?? []).filter(({ id }) => stems.some((stem) => stem.section === id))
  const states = cue.states.map(({ section, mix, ...rest }) => ({
    ...rest,
    mix: Object.fromEntries(Object.entries(mix).filter(([id]) => started.has(id))),
    ...(section !== undefined && sections.some(({ id }) => id === section) ? { section } : {}),
  }))
  const next: Cue = { ...cue, stems, states, ...(cue.sections ? { sections } : {}) }
  const others = picked.filter(({ id }) => !started.has(id))
  if (others.length === 0) return next
  const base = states.some(({ id }) => id === cue.initial) ? next : withFirstState(next)
  return others.reduce((before, { id }) => setStateVolume(before, base.initial as string, id, 1), base)
}

function withFirstState(cue: Cue): Cue {
  const id = uniqueId('always', ids(cue.states))
  return { ...addState(cue, { id, name: 'Always' }), initial: id }
}

function without(mix: MixState['mix'], id: string): MixState['mix'] {
  return Object.fromEntries(Object.entries(mix).filter(([key]) => key !== id))
}

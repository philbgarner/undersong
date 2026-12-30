import type { Cue, MixState, Rule } from './types.ts'

/** A held rule. `id` is that of the event that started it. */
interface Hold {
  rule: string
  id: string
}

/** What the events so far have led to. Plain data, never changed in place. */
export interface Direction {
  /** The oldest first. */
  held: readonly Hold[]
  /** The rule without an `off` that went off last. */
  latched: string | null
}

export const NO_DIRECTION: Direction = { held: [], latched: null }

/** The new direction after an event, and the rules it set off or ended. */
export function direct(cue: Cue, direction: Direction, event: string, id = ''): { direction: Direction; rules: Rule[] } {
  let { held, latched } = direction
  const rules: Rule[] = []
  for (const rule of cue.rules) {
    if (rule.target !== undefined && rule.target !== id) continue
    const isThis = (hold: Hold) => hold.rule === rule.id && hold.id === id
    if (event === rule.on) {
      if (rule.off === undefined) latched = rule.id
      else if (!held.some(isThis)) held = [...held, { rule: rule.id, id }]
      rules.push(rule)
    } else if (event === rule.off && held.some(isThis)) {
      held = held.filter((hold) => !isThis(hold))
      rules.push(rule)
    }
  }
  return { direction: { held, latched }, rules }
}

/** Without what an edited cue no longer has. */
export function pruneDirection(cue: Cue, direction: Direction): Direction {
  const find = (id: string | null) => cue.rules.find((rule) => rule.id === id)
  return {
    held: direction.held.filter((hold) => find(hold.rule)?.off !== undefined),
    latched: direction.latched !== null && find(direction.latched)?.off === undefined && find(direction.latched) ? direction.latched : null,
  }
}

/** The active states, the deciding one first: the held ones, then the latched one, then the first state. */
export function activeStates(cue: Cue, direction: Direction): MixState[] {
  const rules = new Map(cue.rules.map((rule) => [rule.id, rule]))
  const held = direction.held
    .map((hold, order) => ({ rule: rules.get(hold.rule), order }))
    .sort((a, b) => (b.rule?.priority ?? 0) - (a.rule?.priority ?? 0) || b.order - a.order)
    .map(({ rule }) => rule?.state)
  const latched = direction.latched === null ? undefined : rules.get(direction.latched)?.state
  const found = [...held, latched, cue.initial].map((id) => cue.states.find((state) => state.id === id))
  return [...new Set(found.filter((state) => state !== undefined))]
}

/** The section that should play: that of the first active state that names one. */
export function resolveSection(cue: Cue, direction: Direction): string | null {
  return activeStates(cue, direction).find((state) => state.section !== undefined)?.section ?? null
}

/**
 * The volume every stem should have. Each one is decided by the first active state that mentions it. Without one it is
 * silent, unless it belongs to a section: then it is heard whenever that plays.
 */
export function resolveMix(cue: Cue, direction: Direction): Map<string, number> {
  const states = activeStates(cue, direction)
  return new Map(cue.stems.map(({ id, section }) => [
    id, states.find((state) => Object.hasOwn(state.mix, id))?.mix[id] ?? (section === undefined ? 0 : 1),
  ]))
}

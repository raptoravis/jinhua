import { draw, emit, population, q } from './model.ts'
import type { Association, SocialEvent, Tile, World } from './model.ts'

const expressions: Association['expression'][] = ['ANCESTORS', 'NATURAL_SIGNS', 'MUTUAL_PROMISE']

function record(w: World, t: Tile, event: Omit<SocialEvent, 'tick' | 'tile'>) {
  w.socialHistory.push({ tick: w.tick, tile: t.id, ...event })
  emit(w, t, 'association-' + event.kind, JSON.stringify(event))
}

// A single voluntary association is an aggregate approximation, never extra population.
export function socialSeason(w: World, t: Tile, allocated?: number) {
  const e = t.economy
  if (!w.society || !e) return
  const circle = t.association
  if (circle) {
    if (t.owner < 0 || !population(t)) {
      record(w, t, { kind: 'dissolution', association: circle.id })
      delete t.association
      return
    }
    circle.seasons++
    const labor = allocated ?? e.ledger.civic
    circle.labor = q(circle.labor + labor)
    if (labor) record(w, t, { kind: 'meeting', association: circle.id, labor })
    // Participants donate only their actual private stocks; no public grain is used.
    const ranked = e.households.map((h, i) => ({ h, i })).sort((a, b) => a.h.stores - b.h.stores || a.i - b.i)
    const poor = ranked[0],
      rich = ranked.at(-1)!
    const amount = poor.i !== rich.i && poor.h.stores < rich.h.stores * 0.25 ? q(rich.h.stores * 0.01) : 0
    if (amount > 0 && labor > 0) {
      rich.h.stores = q(rich.h.stores - amount)
      poor.h.stores = q(poor.h.stores + amount)
      circle.donated = q(circle.donated + amount)
      circle.quiet = 0
      record(w, t, { kind: 'donation', association: circle.id, from: rich.i, to: poor.i, amount })
    } else circle.quiet++
    if (circle.quiet >= 10) {
      record(w, t, { kind: 'dissolution', association: circle.id })
      delete t.association
    }
    return
  }
  if (!w.invent || t.owner < 0 || !population(t) || t.history.length < 2) return
  const ticks = t.history.reduce((n, s) => n + s.ticks, 0)
  const deprivation = t.history.reduce((n, s) => n + s.deprivation, 0)
  if (!ticks || deprivation / ticks <= 0.02) return
  const expression = expressions[Math.floor(draw(w.seed, w.tick, t.id, 931) * expressions.length)]
  const id = 'association-' + t.id + '-' + w.tick
  t.association = { id, foundedAt: w.tick, expression, seasons: 0, quiet: 0, donated: 0, labor: 0 }
  record(w, t, { kind: 'formation', association: id, expression })
}

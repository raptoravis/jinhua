import { clamp, draw, emit, grain, population, q, terrain } from './model.ts'
import type { Policy, Tile, World } from './model.ts'
import { fieldWater } from '../civilization/workshop.ts'

function flock(heads: number) {
  return { initial: heads, heads, born: 0, died: 0, culled: 0 }
}

export function newHerd(t: Tile) {
  return {
    cattle: flock(t.biome === 'river' ? 24 : 12),
    sheep: flock(t.biome === 'plateau' ? 80 : 48),
    mode: 'GRAZE' as NonNullable<Policy['herding']>,
    pasture: 0,
    hay: 0,
    ration: 1,
    forage: 0,
    fed: 0,
    spoiled: 0,
    grazed: 0,
    feedGrain: 0,
    water: 0,
    labor: 0,
    milk: 0,
    meat: 0,
    waste: 0,
    manure: 0,
  }
}
export type Herd = ReturnType<typeof newHerd>
export const units = (h: Herd) => h.cattle.heads * 4 + h.sheep.heads
export const tending = (h: Herd) => Math.ceil(units(h) / 8)

// Use a share of the same arable area. The rest of the land is allocated at sowing.
export function planHerd(w: World, t: Tile, h: Herd) {
  const stock = units(h)
  h.mode =
    t.local.herding ??
    (w.invent && h.hay >= stock * 8
      ? 'STALL'
      : w.invent && h.ration < 0.42 && t.history.at(-1)?.shortage
        ? 'CULL'
        : 'GRAZE')
  h.pasture = h.mode === 'STALL' || !population(t) ? 0 : q(Math.min(0.22, stock / t.economy!.area))
}

export function auditHerd(h: Herd) {
  for (const x of [h.cattle, h.sheep]) {
    if (!Number.isSafeInteger(x.heads) || x.heads < 0 || x.initial + x.born !== x.heads + x.died + x.culled)
      throw Error('Unbalanced livestock')
  }
  if (q(h.forage - h.fed - h.spoiled - h.hay) !== 0 || h.hay < 0 || h.pasture < 0 || h.pasture > 1)
    throw Error('Unbalanced forage')
}

export function settleHerd(w: World, t: Tile, h: Herd) {
  const a = t.farm!,
    e = t.economy!
  const present = units(h)
  const labor = e.ledger.herding
  h.labor += labor
  const care = present ? clamp(labor / tending(h)) : 0
  let water = 0
  if (care && population(t)) {
    if (t.workshop) water = fieldWater(t.workshop, false)
    else if (a.pond?.stock) {
      a.pond.stock--
      water = 1
    }
  }
  h.water += water
  const appetite = present * 8
  const climate = terrain(w)
  const grass = q(
    Math.min(
      appetite,
      h.pasture * e.area * (climate === 'drought' ? 4 : climate === 'freeze' ? 5 : 9) * care,
    ),
  )
  const fed = q(Math.min(h.hay, appetite - grass, appetite * care))
  h.grazed = q(h.grazed + grass)
  h.fed = q(h.fed + fed)
  h.hay = q(h.hay - fed)
  const spoiled = q(h.hay - Math.min(4800, h.hay * 0.95))
  h.spoiled = q(h.spoiled + spoiled)
  h.hay = q(h.hay - spoiled)
  const grainFeed =
    h.mode === 'STALL' && water && care ? q(Math.min(t.free * 0.1, Math.max(0, appetite - grass - fed))) : 0
  t.free = q(t.free - grainFeed)
  t.book.consumed = q(t.book.consumed + grainFeed)
  h.feedGrain = q(h.feedGrain + grainFeed)
  if (!present) return
  h.ration = q(Math.min(care, water, clamp((grass + fed + grainFeed) / appetite)))
  const milk = q(h.cattle.heads * 7 * h.ration)
  let meat = 0,
    born = 0,
    died = 0,
    culled = 0
  for (const [i, x] of [h.cattle, h.sheep].entries()) {
    const round = (v: number, k: number) => Math.floor(v + draw(w.seed, w.tick, t.id, i, k))
    const losses = Math.min(x.heads, round(x.heads * (0.017 + 0.16 * (1 - h.ration)), 910))
    const survivors = x.heads - losses
    const slaughter = Math.min(survivors, round(survivors * (h.mode === 'CULL' ? 0.24 : 0.012) * care, 911))
    const adults = survivors - slaughter
    const births =
      adults >= 2
        ? round(adults * (i ? 0.11 : 0.08) * h.ration ** 2 * clamp(1 - x.heads / (i ? 160 : 48)), 912)
        : 0
    x.heads = adults + births
    x.born += births
    x.died += losses
    x.culled += slaughter
    born += births
    died += losses
    culled += slaughter
    meat += slaughter * (i ? 12 : 45)
  }
  const waste = q(Math.max(0, grain(t) + milk + meat - t.capacity))
  t.free = q(t.free + milk + meat - waste)
  t.book.animalFood = q(milk + meat)
  t.book.wasted = q(t.book.wasted + waste)
  h.milk = q(h.milk + milk)
  h.meat += meat
  h.waste = q(h.waste + waste)
  const manure = (present * h.ration) / 20000
  for (const p of a.plots) {
    const gain = q(Math.min(1 - p.soil, manure))
    p.soil = q(p.soil + gain)
    h.manure = q(h.manure + gain)
  }
  emit(
    w,
    t,
    'herd',
    JSON.stringify({ mode: h.mode, water, grass, fed, grainFeed, milk, meat, born, died, culled, waste }),
  )
  auditHerd(h)
}

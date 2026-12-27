import { createWorld } from '../src/map/world.ts'
import { simulate } from '../src/sim/engine.ts'
import { population, q, sum, VERSION } from '../src/sim/model.ts'
import type { Policy } from '../src/sim/model.ts'

const base: Policy = { cropping: 'MONO', breeding: 'SAVE', irrigation: 'RAIN' }
const variants: Record<string, Policy> = {
  mono: base,
  rotate: { ...base, cropping: 'ROTATE' },
  fallow: { ...base, cropping: 'FALLOW' },
  select: { ...base, breeding: 'SELECT' },
  cross: { ...base, breeding: 'CROSS' },
  canal: { ...base, irrigation: 'CANAL' },
  power: { ...base, irrigation: 'POWER' },
  auto: {},
}

// Same single district in every arm. Orders use normal delivery. The first crop
// is already in the ground when the directives arrive.
function run(seed: number, ticks: number, climate: 'mild' | 'drought' | 'freeze', mode: string) {
  const initial = createWorld({
    seed,
    single: true,
    economy: true,
    technology: true,
    farming: true,
    invent: true,
    climate,
  })
  let shortage = 0
  const result = simulate(
    initial,
    ticks,
    (w) => (w.tick || mode === 'auto' ? [] : [{ kind: 'policy', nation: 0, patch: variants[mode] }]),
    (w) => {
      if (w.events.some((e) => e.kind === 'reject')) throw Error('Rejected agricultural experiment')
      if (w.tick % 12 === 0) shortage += w.tiles[0].history.at(-1)!.shortage
    },
  )
  const t = result.tiles[0],
    a = t.farm!,
    s = a.stats
  return {
    seed,
    climate,
    mode,
    people: population(t),
    food: q(s.gross - s.saved),
    shortage: q(shortage + t.season.shortage),
    soil: q(sum(a.plots.map((p) => p.soil)) / 3),
    generation: Math.max(...a.lines.map((l) => l.generation)),
    ...s,
  }
}

export function farmingCases(firstSeed: number, seeds: number, ticks: number) {
  const rows = []
  const means = []
  for (const climate of ['mild', 'drought', 'freeze'] as const) {
    for (const mode of Object.keys(variants)) {
      const group = Array.from({ length: seeds }, (_, i) => run(firstSeed + i, ticks, climate, mode))
      rows.push(...group)
      const avg = (fn: (r: (typeof group)[number]) => number) => q(sum(group.map(fn)) / seeds)
      means.push({
        climate,
        mode,
        food: avg((r) => r.food),
        shortage: avg((r) => r.shortage),
        people: avg((r) => r.people),
        soil: avg((r) => r.soil),
        water: avg((r) => r.water),
        adopted: avg((r) => r.adopted),
        rejected: avg((r) => r.rejected),
      })
    }
  }
  return { rules: VERSION, firstSeed, seeds, ticks, means, rows }
}

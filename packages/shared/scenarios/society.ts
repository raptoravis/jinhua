import { createWorld } from '../src/map/world.ts'
import { simulate } from '../src/sim/engine.ts'
import { population, q } from '../src/sim/model.ts'

export function societyCases(firstSeed: number, seeds: number, ticks: number) {
  const rows: {
    seed: number
    society: boolean
    formations: number
    meetings: number
    donations: number
    grain: number
    labor: number
    population: number
    owners: string
  }[] = []
  for (let seed = firstSeed; seed < firstSeed + seeds; seed++) {
    for (const society of [false, true]) {
      const w = simulate(createWorld({ seed, society }), ticks)
      const events = w.socialHistory
      rows.push({
        seed,
        society,
        formations: events.filter((e) => e.kind === 'formation').length,
        meetings: events.filter((e) => e.kind === 'meeting').length,
        donations: events.filter((e) => e.kind === 'donation').length,
        grain: q(events.reduce((s, e) => s + (e.amount ?? 0), 0)),
        labor: q(events.reduce((s, e) => s + (e.labor ?? 0), 0)),
        population: q(w.tiles.reduce((s, t) => s + population(t), 0)),
        owners: w.tiles.map((t) => t.owner).join(','),
      })
    }
  }
  const on = rows.filter((r) => r.society)
  const totals = {
    seeds,
    ticks,
    formations: on.reduce((s, r) => s + r.formations, 0),
    worldsWithDonations: on.filter((r) => r.donations > 0).length,
    donations: on.reduce((s, r) => s + r.donations, 0),
    grain: q(on.reduce((s, r) => s + r.grain, 0)),
    labor: q(on.reduce((s, r) => s + r.labor, 0)),
    changedPopulation: Array.from(
      { length: seeds },
      (_, i) => rows[2 * i].population !== rows[2 * i + 1].population,
    ).filter(Boolean).length,
    changedMap: Array.from({ length: seeds }, (_, i) => rows[2 * i].owners !== rows[2 * i + 1].owners).filter(
      Boolean,
    ).length,
  }
  return { rows, totals }
}

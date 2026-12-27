import { createWorld } from '../src/map/world.ts'
import { simulate } from '../src/sim/engine.ts'
import { population, q } from '../src/sim/model.ts'

const operations = new Set([
  'RESERVE_GRAIN',
  'RELEASE_GRAIN',
  'CAP_EXPEDITION',
  'CAP_AID',
  'REMIT_LEVY',
  'LIGHTEN_SERVICE',
  'REASSIGN_COMMONS',
])

// Paired runs isolate contact itself; all outcomes remain path-dependent.
export function institutions(firstSeed: number, seeds: number, ticks: number) {
  const rows: {
    seed: number
    contact: boolean
    trials: number
    foreignLearn: number
    derived: number
    imported: number
    importedExecuted: number
    actionEvents: number
    population: number
    owners: string
  }[] = []
  for (let seed = firstSeed; seed < firstSeed + seeds; seed++) {
    for (const contact of [false, true]) {
      let foreignLearn = 0,
        actionEvents = 0
      const executed = new Set<string>()
      const state = simulate(createWorld({ seed, contact }), ticks, undefined, (w) => {
        for (const e of w.events) {
          if (e.kind === 'learn') {
            const detail = JSON.parse(e.detail) as { owner: number }
            if (detail.owner !== w.tiles[e.tile].owner) foreignLearn++
          }
          if (operations.has(e.kind)) {
            actionEvents++
            executed.add(e.detail.split(' ')[0])
          }
        }
      })
      const sources = new Map(state.lineage.map((p) => [p.id, p]))
      const derived = state.lineage.filter((p) => p.parents.length > 0)
      const imported = derived.filter((p) =>
        p.parents.some((id) => {
          const origin = sources.get(id.slice(0, id.lastIndexOf('/')))
          return origin && origin.tile !== p.tile
        }),
      )
      const row = {
        seed,
        contact,
        trials: state.lineage.length,
        foreignLearn,
        derived: derived.length,
        imported: imported.length,
        importedExecuted: imported.filter((p) => executed.has(p.id)).length,
        actionEvents,
        population: q(state.tiles.reduce((sum, t) => sum + population(t), 0)),
        owners: state.tiles.map((t) => t.owner).join(','),
      }
      rows.push(row)
    }
    // Rows are kept paired in deterministic seed order.
  }
  const totals = {
    seeds,
    ticks,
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

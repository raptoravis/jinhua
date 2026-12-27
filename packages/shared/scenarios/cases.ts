import { rations } from '../src/sim/battle.ts'
import { createWorld } from '../src/map/world.ts'
import { simulate } from '../src/sim/engine.ts'
import { emptySeason, population, q } from '../src/sim/model.ts'
import type { Policy } from '../src/sim/model.ts'
import { summary } from './experiments.ts'

// A history of actual pressure, no instructions or named solution in the input.
export function frontier(seed = 42) {
  const w = createWorld({ seed, climate: 'mild', economy: false })
  w.tick = 11
  const port = w.tiles[0]
  port.history = [{ ...emptySeason(), supply: 12, ticks: 12, need: 400, net: 100, sent: 15 }]
  port.season = { ...emptySeason(), need: 1000, shortage: 18, ticks: 11, supply: 10.8 }
  // A small net harvest after the shortage; the next season can actually save and release grain.
  port.capacity = 2000
  port.free = 20
  const need = rations(port) * (1.15 * port.f + 1.1 * port.m + 0.65 * port.o + 0.4 * port.j)
  port.yield = q((need + 10) / Math.min(1, (port.f + 0.8 * port.m) / (0.4 * port.land)))
  const border = w.tiles[2]
  border.history = [{ ...emptySeason(), supply: 12, ticks: 12, attacked: 1, exposed: 1 }]
  border.season = { ...emptySeason(), supply: 11, ticks: 11, attacked: 1, exposed: 1, losses: 1 }
  return w
}

export function baseline() {
  return [0.8, 1, 1.2].map((scale) => {
    const start = createWorld({ single: true, scale })
    const t = simulate(start, 6000).tiles[0]
    const end = population(t)
    return {
      scale,
      start: population(start.tiles[0]),
      end,
      j: t.j,
      f: t.f,
      m: t.m,
      o: t.o,
      passed:
        scale === 1
          ? t.f === 1500 && t.m === 1500 && t.o === 1440 && t.j === 400
          : Math.abs(end / 4840 - 1) < 0.01,
    }
  })
}

export function compare(seed: number, ticks: number) {
  const strategies: Record<string, Policy> = {
    local: { combat: 'FORTIFY' },
    levy: { combat: 'FORTIFY', preset: 'DOC_WAR_GRANARY_TAX' },
    bastion: { combat: 'FORTIFY', preset: 'DOC_CITADEL_NETWORK' },
    advance: { combat: 'BLITZ', preset: 'DOC_SHOCK_VANGUARD', share: 0.7, threshold: 1 },
  }
  const rows = []
  for (const climate of ['mild', 'drought'] as const)
    for (let rotation = 0; rotation < 4; rotation++) {
      for (const [strategy, patch] of Object.entries(strategies)) {
        const w = createWorld({ seed, rotation, climate, allowPresets: true })
        const result = simulate(w, ticks, (s) => (s.tick ? [] : [{ kind: 'policy', nation: 0, patch }]))
        rows.push({ seed, climate, rotation, strategy, ...summary(result)[0] })
      }
    }
  const means = []
  for (const climate of ['mild', 'drought'])
    for (const strategy of Object.keys(strategies)) {
      const xs = rows.filter((x) => x.strategy === strategy && x.climate === climate)
      const avg = (f: (row: (typeof xs)[number]) => number) => q(xs.reduce((v, r) => v + f(r), 0) / xs.length)
      means.push({
        climate,
        strategy,
        tiles: avg((s) => s.tiles),
        population: avg((s) => s.population),
        grain: avg((s) => s.grain),
        share: avg((s) => s.share ?? 0),
        generations: avg((s) => s.generations),
      })
    }
  return { means, rows }
}

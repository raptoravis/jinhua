import { createWorld } from '../src/map/world.ts'
import { digest, simulate } from '../src/sim/engine.ts'
import { grain, population, q, sum, terrain } from '../src/sim/model.ts'
import type { Input, World } from '../src/sim/model.ts'

export function summary(w: World) {
  return w.nations.map((n) => {
    const own = w.tiles.filter((t) => t.owner === n.id)
    const source = n.founder
    const descendants = source === null ? 0 : sum(w.tiles.map((t) => population(t) * t.ancestry[source]))
    return {
      id: n.id,
      parent: n.parent,
      foundedAt: n.foundedAt,
      founder: source,
      tiles: own.length,
      population: q(sum(own.map(population))),
      grain: q(sum(own.map(grain))),
      descendants: source === null ? null : q(descendants),
      share: source === null ? null : q(descendants / (sum(w.tiles.map(population)) || 1)),
      survived: !n.extinctAt,
      generations: Math.floor(((n.extinctAt || w.tick) - n.foundedAt) / 60),
      remaining: n.points,
      spent: n.spent,
      overflow: n.overflow,
      orders: n.version,
    }
  })
}

// One focal player. All other factions are autonomous controls. Identical observable
// conditions and decision function for every matched run, only check times differ.
export function decisions(w: World, interval: number): Input[] {
  const n = w.nations[0]
  if (n.extinctAt || w.tick % interval) return []
  const t = w.tiles[n.capital]
  const scarcity = t.lastSupply < 0.9 || terrain(w) === 'drought'
  const rate = scarcity ? 0.15 : t.history.at(-1)?.attacked ? 0.35 : 0.2
  const allocation = scarcity ? [0.4, 0.2, 0.25, 0.15] : [0.25, 0.25, 0.25, 0.25]
  if (n.policy.rate === rate && n.policy.allocation?.[0] === allocation[0]) return []
  return [{ kind: 'policy', nation: 0, patch: { rate, allocation } }]
}
export function trial(seed: number, interval: number, days = 30) {
  const rotation = (seed - 1) % 4
  const w = simulate(createWorld({ seed, rotation }), 360 * days, (s) => decisions(s, interval))
  return { seed, rotation, days, interval, ...summary(w)[0], digest: digest(w) }
}
export function aggregate(rows: ReturnType<typeof trial>[]) {
  const means = [180, 120, 6].map((interval) => {
    const sample = rows.filter((r) => r.interval === interval)
    const avg = (f: (r: (typeof sample)[number]) => number) => q(sum(sample.map(f)) / sample.length)
    return {
      interval,
      seeds: sample.length,
      survival: avg((r) => Number(r.survived)),
      population: avg((r) => r.population),
      remaining: avg((r) => r.remaining),
      overflow: avg((r) => r.overflow),
      spent: avg((r) => r.spent),
      orders: avg((r) => r.orders),
    }
  })
  const survival = (interval: number) => {
    const sample = rows.filter((r) => r.interval === interval)
    return sample.filter((x) => x.survived).length / sample.length
  }
  const gaps = means.slice(0, 2).map((s) => q(Math.abs(survival(s.interval) - survival(6))))
  return { means, gaps, passed: Math.max(...gaps) <= 0.1 }
}

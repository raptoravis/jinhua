import { simulate } from '../shared/src/sim/engine.ts'
import { population, sum } from '../shared/src/sim/model.ts'
import { dispatch, quote } from '../shared/src/sim/policy.ts'
import type { World, Faction, Patch } from '../shared/src/sim/model.ts'

// Strip foreign territory, schedules and the real random stream before either branch.
export function forecast(world: World, nation: Faction, patch: Patch) {
  const bill = quote(world, nation, patch)
  if (!bill) return
  const tiles = world.tiles.filter((t) => t.owner === nation.id)
  const index = new Map(tiles.map((t, i) => [t.id, i]))
  const base = structuredClone({
    ...world,
    tiles,
    seed: 17,
    basins: [],
    contact: false,
    politics: false,
    events: [],
    lineage: [],
    transmissions: [],
    civilizationHistory: [],
    socialHistory: [],
    incursions: {},
    league: undefined,
    voyages: undefined,
    nations: world.nations.map((n) =>
      n.id === nation.id ? n : { ...n, policy: {}, manuals: {}, extinctAt: 1 },
    ),
  })
  const owner = base.nations[nation.id]
  owner.capital = index.get(owner.capital)!
  for (const t of base.tiles) {
    t.id = index.get(t.id)!
    t.near = t.near.filter((i) => index.has(i)).map((i) => index.get(i)!)
  }
  function remap(p: typeof owner.policy) {
    if (p.plans)
      p.plans = p.plans.map((rule) => ({
        ...rule,
        anchor: index.get(rule.anchor) ?? -1,
        actions: rule.actions.map((a) => ('other' in a ? { ...a, other: index.get(a.other) ?? -1 } : a)),
      }))
    if (p.code)
      p.code = p.code.map((l) => (l.area === undefined ? l : { ...l, area: index.get(l.area) ?? -1 }))
  }
  remap(owner.policy)
  for (const t of base.tiles) {
    remap(t.local)
    remap(t.goal)
    for (const d of t.queue) remap(d.policy)
  }
  function estimate() {
    const result = simulate(base, 10)
    return {
      food: Math.round(sum(result.tiles.map((t) => t.free))),
      population: Math.round(sum(result.tiles.map(population))),
      guards: Math.round(sum(result.tiles.map((t) => t.lastGarrison))),
    }
  }
  const keep = estimate()
  owner.policy = structuredClone(bill.next)
  remap(owner.policy)
  owner.version++
  for (const t of base.tiles) dispatch(base, owner, t, base.tick + 1)
  return { keep, change: estimate() }
}

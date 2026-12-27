import { createWorld } from '../src/map/world.ts'
import type { Options } from '../src/map/world.ts'
import { simulate } from '../src/sim/engine.ts'
import { population, q, sum, VERSION } from '../src/sim/model.ts'
import type { World } from '../src/sim/model.ts'
import { rotationCrops } from '../src/sim/crops.ts'

export function ruralTotals(w: World) {
  const farms = w.tiles.flatMap((t) => (t.farm ? [t.farm] : []))
  const herds = farms.flatMap((a) => (a.herd ? [a.herd] : []))
  const pasture = (measure: (h: (typeof herds)[number]) => number) => q(sum(herds.map(measure)))
  const crops = Object.fromEntries(
    rotationCrops.map((c) => [c, q(sum(farms.map((a) => a.other?.harvest[c] ?? 0)))]),
  )
  const river = (reach: number) => sum(w.basins.map((b) => b.totals.intake[reach]))
  const traded = q(sum(farms.map((a) => a.trade.bought)))
  const payments = q(sum(farms.map((a) => a.trade.paid)))
  if (traded !== sum(farms.map((a) => a.trade.sold)) || payments !== sum(farms.map((a) => a.trade.earned)))
    throw Error('Unbalanced seed market')
  return {
    cattle: pasture((h) => h.cattle.heads),
    sheep: pasture((h) => h.sheep.heads),
    milk: pasture((h) => h.milk),
    meat: pasture((h) => h.meat),
    spoiledFood: pasture((h) => h.waste),
    feedGrain: pasture((h) => h.feedGrain),
    hayFed: pasture((h) => h.fed),
    grazed: pasture((h) => h.grazed),
    traded,
    payments,
    crops,
    riverFlow: sum(w.basins.map((b) => b.totals.flow)),
    upper: river(0),
    middle: river(1),
    lower: river(2),
    outlet: sum(w.basins.map((b) => b.totals.outlet)),
    cropFood: q(sum(farms.map((a) => a.stats.gross - a.stats.saved))),
    people: q(sum(w.tiles.map(population))),
  }
}

const variants: Record<string, Options> = {
  full: {},
  noLivestock: { livestock: false },
  noTrade: { seedTrade: false },
  noCrops: { crops: false },
  localWater: { basins: false },
  upperPriority: {},
  upperRelease: {},
}

function run(seed: number, mode: string, ticks: number) {
  const initial = createWorld({ seed, ...variants[mode] })
  let shortage = 0,
    trades = 0,
    foreign = 0
  const end = simulate(
    initial,
    ticks,
    (w) => {
      if (w.tick || !mode.startsWith('upper')) return []
      // The original two northern states own all four headwaters.
      return [0, 1].map((nation) => ({
        kind: 'policy' as const,
        nation,
        patch: { waterRule: mode === 'upperPriority' ? ('PRIORITY' as const) : ('RELEASE' as const) },
      }))
    },
    (w) => {
      for (const e of w.events) {
        if (e.kind === 'reject') throw Error('Rejected rural experiment order')
        if (e.kind === 'seedTrade') {
          trades++
          if (JSON.parse(e.detail).foreign) foreign++
        }
      }
      if (w.tick % 12 === 0) shortage += sum(w.tiles.map((t) => t.history.at(-1)!.shortage))
    },
  )
  return {
    seed,
    mode,
    trades,
    foreign,
    shortage: q(shortage + sum(end.tiles.map((t) => t.season.shortage))),
    ...ruralTotals(end),
  }
}

export function ruralCases(firstSeed: number, seeds: number, ticks: number) {
  const rows = []
  const means = []
  for (const mode of Object.keys(variants)) {
    const sample = Array.from({ length: seeds }, (_, i) => run(firstSeed + i, mode, ticks))
    rows.push(...sample)
    const avg = (fn: (r: (typeof sample)[number]) => number) => q(sum(sample.map(fn)) / seeds)
    means.push({
      mode,
      people: avg((r) => r.people),
      shortage: avg((r) => r.shortage),
      cattle: avg((r) => r.cattle),
      sheep: avg((r) => r.sheep),
      trades: avg((r) => r.trades),
      foreign: avg((r) => r.foreign),
      upper: avg((r) => r.upper),
      lower: avg((r) => r.lower),
      outlet: avg((r) => r.outlet),
    })
  }
  return { rules: VERSION, firstSeed, seeds, ticks, means, rows }
}

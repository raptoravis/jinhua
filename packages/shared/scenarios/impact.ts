import { createWorld } from '../src/map/world.ts'
import { simulate } from '../src/sim/engine.ts'
import { inequality } from '../src/sim/economy.ts'
import { grain, population, q, sum, SEASON } from '../src/sim/model.ts'
import type { Tile, World, Policy } from '../src/sim/model.ts'

export function accounts(t: Tile) {
  const e = t.economy
  if (!e) return undefined
  const h = e.households
  const stores = h.map((x) => x.stores)
  const titles = h.map((x) => x.title)
  return {
    tile: t.id,
    area: e.area,
    households: h,
    lastLedger: e.ledger,
    commons: e.commons,
    landGini: inequality(titles),
    wealthGini: sum(stores) ? inequality(stores) : null,
    privateGrain: q(sum(stores)),
    treasury: t.free,
    reserve: t.reserve,
    arrears: q(sum(h.map((x) => x.arrears))),
    works: e.works,
    ...e.totals,
  }
}

function run(initial: World, ticks: number, policy?: Policy) {
  let unifiedAt: number | null = null,
    battles = 0,
    changes = 0,
    trials = 0,
    lateBattles = 0,
    shortage = 0,
    harvest = 0
  const adopted = new Set<string>()
  const wars: string[] = []
  const w = simulate(
    initial,
    ticks,
    (s) => (s.tick || !policy ? [] : [{ kind: 'policy', nation: 0, patch: policy }]),
    (s) => {
      if (unifiedAt === null && s.tiles[0].owner >= 0 && s.tiles.every((t) => t.owner === s.tiles[0].owner))
        unifiedAt = s.tick
      for (const t of s.tiles) {
        harvest += t.book.produced
        if (s.tick % SEASON === 0) shortage += t.history.at(-1)!.shortage
      }
      for (const e of s.events) {
        switch (e.kind) {
          case 'battle':
            battles++
            if (s.tick > ticks * 0.8) lateBattles++
            wars.push(s.tick + '/' + e.tile)
            break
          case 'secession':
            wars.push(
              s.tick +
                '/secession/' +
                JSON.parse(e.detail)
                  .districts.map((x: { id: number }) => x.id)
                  .join(','),
            )
            break
          case 'capture':
            changes++
            wars.push(s.tick + '/' + e.tile + '/' + e.detail)
            break
          case 'trial':
            trials++
            break
          case 'adopt':
            adopted.add(e.detail.split(' ')[0])
            break
          case 'reject':
            throw Error('Scenario order failed: ' + e.detail)
        }
      }
    },
  )
  const ts = w.tiles
  const byTile = (fn: (t: Tile) => number) => q(sum(ts.map(fn)))
  const stats = {
    unifiedAt,
    battles,
    changes,
    lateBattles,
    trials,
    adopted: adopted.size,
    living: w.nations.filter((n) => !n.extinctAt).length,
    territory: ts.map((t) => t.owner),
    people: byTile(population),
    food: byTile(grain),
    unmet: q(shortage + byTile((t) => t.season.shortage)),
    harvest: q(harvest),
    limited: byTile((t) => t.effects.sortiesLimited),
    held: byTile((t) => t.effects.held),
    supplyBlocked: byTile((t) => t.effects.supplyBlocked),
    reserved: byTile((t) => t.effects.reserved),
    aidSent: byTile((t) => t.effects.aidSent),
    released: byTile((t) => t.effects.released),
    remitted: byTile((t) => t.economy?.totals.feesWaived ?? 0),
    laborSaved: byTile((t) => t.economy?.totals.workExcused ?? 0),
    plots: byTile((t) => t.economy?.totals.reassigned ?? 0),
  }
  return { stats, wars, accounts: ts.map(accounts) }
}

export function impact(start: number, seeds: number, ticks: number, economy = true, politics = economy) {
  type Outcome = ReturnType<typeof run>['stats']
  const pairs: { seed: number; firstWarDifference: number | null; off: Outcome; on: Outcome }[] = []
  for (let i = 0; i < seeds; i++) {
    const seed = start + i
    const off = run(createWorld({ seed, economy, politics, invent: false }), ticks)
    const on = run(createWorld({ seed, economy, politics, invent: true }), ticks)
    let k = 0
    while (k < off.wars.length && off.wars[k] === on.wars[k]) k++
    const first =
      k === off.wars.length && k === on.wars.length
        ? null
        : Math.min(...[off.wars[k], on.wars[k]].filter(Boolean).map((s) => Number(s.split('/')[0])))
    pairs.push({ seed, firstWarDifference: first, off: off.stats, on: on.stats })
  }
  const totals = (['off', 'on'] as const).map((mode) => {
    const xs = pairs.map((p) => p[mode])
    const total = (fn: (x: (typeof xs)[number]) => number) => q(sum(xs.map(fn)))
    return {
      mode,
      unified: total((x) => Number(x.unifiedAt !== null)),
      battles: total((x) => x.battles),
      changes: total((x) => x.changes),
      lateBattles: total((x) => x.lateBattles),
      trials: total((x) => x.trials),
      limited: total((x) => x.limited),
      adopted: total((x) => x.adopted),
    }
  })
  return {
    start,
    seeds,
    ticks,
    economy,
    politics,
    totals,
    warChanged: pairs.filter((p) => p.firstWarDifference !== null).length,
    mapChanged: pairs.filter((p) => p.on.territory.some((id, i) => id !== p.off.territory[i])).length,
    pairs,
  }
}

// Isolate taxation, tenure and labor with the same population, terrain and
// decision time; don't let local innovation override the controlled variable.
export function economyCases(seed: number, ticks: number) {
  const control: Policy = { taxBase: 'HARVEST', taxRate: 0.14, laborRate: 0.04, landPolicy: 'FREEHOLD' }
  const variants: Record<string, Policy> = {
    control,
    equal: { ...control, landPolicy: 'EQUAL_USE' },
    commons: { ...control, landPolicy: 'COMMON_FIELD' },
    landTax: { ...control, taxBase: 'LAND' },
    pollTax: { ...control, taxBase: 'HEAD' },
    heavyTax: { ...control, taxRate: 0.3 },
    heavyService: { ...control, laborRate: 0.2 },
    eldest: { ...control, inheritance: 'ELDEST_CHILD' },
  }
  const rows = []
  for (const climate of ['mild', 'drought'] as const)
    for (const [name, policy] of Object.entries(variants)) {
      const start = createWorld({ single: true, seed, economy: true, climate, invent: false })
      const r = run(start, ticks, policy)
      rows.push({ climate, name, policy, ...r.stats, ...r.accounts[0] })
    }
  return { seed, ticks, rows }
}

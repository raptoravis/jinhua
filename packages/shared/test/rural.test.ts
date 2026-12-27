import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld } from '../src/map/world.ts'
import { digest, simulate, step } from '../src/sim/engine.ts'
import { grain, q, sum, draw } from '../src/sim/model.ts'
import { auditFarm, sow } from '../src/sim/agriculture.ts'
import { allocateWater } from '../src/sim/basins.ts'
import { seedMarket } from '../src/sim/seed-market.ts'
import { settleHerd, tending } from '../src/sim/livestock.ts'
import { ruralTotals } from '../scenarios/rural.ts'

function village() {
  return createWorld({ single: true, economy: true, farming: true, rural: true, technology: false })
}
test('grazing uses land and labor, forage is never distributed as human food', () => {
  const w = village(),
    t = w.tiles[0]
  t.local.herding = 'GRAZE'
  t.local.cropping = 'FORAGE'
  const state = simulate(w, 12)
  const x = state.tiles[0],
    a = x.farm!,
    h = a.herd!,
    l = x.economy!.ledger
  assert.ok(h.pasture > 0 && q(a.planted + h.pasture) === 1)
  assert.ok(l.herding > 0 && h.grazed > 0)
  assert.equal(q(l.farm + l.service + l.idle + l.husbandry + l.herding), l.civilians)
  assert.ok(h.forage > 0)
  assert.equal(q(h.forage + a.other!.forageSeed), a.other!.harvest.FORAGE)
  assert.equal(q(sum(a.plots.map((p) => p.gross)) - a.other!.harvest.FORAGE), a.stats.gross)
  assert.equal(q(h.fed + h.spoiled + h.hay), h.forage)
  assert.ok(h.milk > 0 && h.manure > 0)
  assert.equal(x.book.animalFood, q(h.milk + h.meat))
  auditFarm(a)
})

test('stalled animals use real public grain and cannot eat reserves or reproduce without care', () => {
  const w = village(),
    t = w.tiles[0],
    a = t.farm!,
    h = a.herd!
  h.mode = 'STALL'
  t.free = 1000
  t.reserve = 200
  t.economy!.ledger.herding = tending(h)
  const before = grain(t)
  settleHerd(w, t, h)
  assert.equal(h.feedGrain, 100)
  assert.equal(t.reserve, 200)
  assert.equal(grain(t), q(before - t.book.consumed + t.book.animalFood - t.book.wasted))
  const empty = village(),
    b = empty.tiles[0],
    starved = b.farm!.herd!
  b.free = 1000
  starved.mode = 'STALL'
  settleHerd(empty, b, starved)
  assert.equal(starved.milk + starved.meat + starved.cattle.born + starved.sheep.born + starved.feedGrain, 0)
  assert.ok(starved.cattle.died + starved.sheep.died > 0)
  assert.equal(b.free, 1000)
})

test('a fixed inflow reaches more downstream users when headwaters release water, with or without workshops', () => {
  for (const technology of [false, true]) {
    const w = createWorld({ unified: true, climate: 'drought', technology })
    const down = w.tiles[8]
    const water = () => down.workshop?.stock.water ?? down.farm!.pond!.stock
    const before = water()
    const upstream = structuredClone(w)
    upstream.tiles[0].local.waterRule = 'PRIORITY'
    w.tiles[0].local.waterRule = 'RELEASE'
    allocateWater(w)
    allocateWater(upstream)
    const a = w.basins[0],
      b = upstream.basins[0]
    assert.equal(a.flow, b.flow)
    assert.ok(a.intake[0] < b.intake[0] && a.intake[2] > b.intake[2])
    assert.equal(water() - before, a.intake[2])
    for (const r of [a, b]) assert.equal(r.flow, sum(r.intake) + r.outlet)
    const pools = w.tiles.map((t) => t.workshop?.stock.water ?? t.farm!.pond!.stock)
    for (const t of w.tiles) {
      if (t.workshop) t.workshop.stock.water = 20
      else t.farm!.pond!.stock = 12
    }
    assert.ok(pools.every((x) => x >= 0))
    allocateWater(w)
    assert.equal(a.outlet, a.flow)
  }
})

function market() {
  const w = createWorld({ unified: true, livestock: false })
  w.tick = 12
  for (const t of w.tiles) t.local.seedTrade = 'CLOSED'
  const [buyer, seller, second] = w.tiles
  for (const t of [buyer, seller, second]) {
    t.local.seedTrade = 'OPEN'
    t.local.cropping = 'MILLET'
  }
  return { w, buyer, seller, second }
}

test('two districts bidding on the same source cannot spend a lot twice, and the buyer actually sows it', () => {
  const { w, buyer, seller, second } = market()
  const total = sum(w.tiles.map(grain)),
    free = seller.free
  seedMarket(w)
  const trades = w.events.filter((e) => e.kind === 'seedTrade')
  assert.equal(trades.length, 1)
  const winner = w.tiles[trades[0].tile]
  assert.ok(winner === buyer || winner === second)
  assert.equal(seller.farm!.other!.stock.MILLET, 96)
  assert.equal(seller.free, free + 48)
  assert.equal(winner.book.outgoing, seller.book.incoming)
  assert.equal(sum(w.tiles.map(grain)), total)
  assert.equal(winner.farm!.other!.stock.MILLET, 48)
  w.tick++
  sow(w, winner)
  assert.equal(winner.farm!.other!.stock.MILLET, 0)
  assert.ok(winner.farm!.plots.some((p) => p.crop === 'MILLET' && p.planted === 1))
  assert.equal(ruralTotals(w).traded, 48)
})

test('foreign seed contracts respect both borders, contact, treasury and seller capacity', () => {
  const { w, buyer, seller, second } = market()
  second.local.seedTrade = 'CLOSED'
  seller.owner = 1
  while (draw(w.seed, w.tick, buyer.id, seller.id, 740) >= 0.35) w.seed++
  for (const block of ['buyer', 'seller', 'contact', 'funds', 'capacity', 'hostilities']) {
    const copy = structuredClone(w),
      [b, s] = copy.tiles
    if (block === 'buyer') b.local.seedTrade = 'DOMESTIC'
    if (block === 'seller') s.local.seedTrade = 'DOMESTIC'
    if (block === 'contact') copy.contact = false
    if (block === 'funds') b.free = 71
    if (block === 'capacity') s.capacity = grain(s)
    if (block === 'hostilities') s.history = [{ ...s.season, attacked: 1 }]
    const previous = structuredClone(copy)
    seedMarket(copy)
    assert.deepEqual(copy, previous)
  }
  seedMarket(w)
  assert.equal(buyer.farm!.trade.paid, 72)
  assert.equal(seller.farm!.trade.earned, 72)
})

test('a lost cereal lot can be replaced with an imported line without inventing ancestry or stock', () => {
  const { w, buyer, seller, second } = market()
  second.local.seedTrade = 'CLOSED'
  const b = buyer.farm!,
    s = seller.farm!
  b.stats.retired += b.lines[0].stock
  b.lines[0].stock = 0
  const original = structuredClone(s.lines[0])
  seedMarket(w)
  assert.equal(b.lines[0].id, original.id)
  assert.equal(b.lines[0].vigor, original.vigor)
  assert.equal(b.lines[0].stock + s.lines[0].stock, original.stock)
  assert.notEqual(s.lines[0], b.lines[0])
  auditFarm(b)
  auditFarm(s)
})

test('farm choices vary by habitat, work without orders and replay across market clearing and river allocation', () => {
  const w = createWorld({ seed: 42 })
  const whole = simulate(w, 720)
  const saved = simulate(w, 323)
  saved.tiles.reverse().forEach((t) => t.near.reverse())
  const resumed = simulate(JSON.parse(JSON.stringify(saved)), 397)
  assert.equal(digest(whole), digest(resumed))
  const totals = ruralTotals(whole)
  assert.ok(Object.values(totals.crops).every((x) => x > 0))
  assert.ok(totals.traded > 0 && totals.milk > 0 && totals.meat > 0)
  assert.equal(totals.riverFlow, totals.upper + totals.middle + totals.lower + totals.outlet)
  assert.ok(whole.nations.every((n) => !n.spent))
})

test('unsupported rural orders are rejected before charging; policy changes respect the existing seasonal commitments', () => {
  const old = createWorld({ rural: false })
  for (const patch of [
    { seedTrade: 'CLOSED' },
    { waterRule: 'SHARE' },
    { cropping: 'RICE' },
    { herding: 'CULL' },
  ] as const) {
    const denied = step(old, [{ kind: 'policy', nation: 0, patch }])
    assert.equal(denied.nations[0].spent, 0)
    assert.ok(denied.events.some((e) => e.kind === 'reject'))
  }
  const ordered = step(village(), [
    { kind: 'policy', nation: 0, patch: { herding: 'STALL', cropping: 'FORAGE' } },
  ])
  const end = simulate(ordered, 11)
  assert.equal(end.tiles[0].farm!.herd!.mode, 'GRAZE')
  assert.equal(end.nations[0].spent, 44)
  const next = step(end).tiles[0].farm!
  assert.equal(next.herd!.mode, 'STALL')
  assert.equal(next.herd!.pasture, 0)
  assert.equal(next.mode, 'FORAGE')
})

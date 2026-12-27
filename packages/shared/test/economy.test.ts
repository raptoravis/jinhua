import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld } from '../src/map/world.ts'
import { emptySeason } from '../src/sim/model.ts'
import { simulate, step, digest, relief } from '../src/sim/engine.ts'
import { assign, cultivate, distribute, market, succession, inequality, PRICE } from '../src/sim/economy.ts'
import { grain, population, q, sum } from '../src/sim/model.ts'
import type { Input, Policy } from '../src/sim/model.ts'
import { accounts, impact } from '../scenarios/impact.ts'

function farm() {
  const w = createWorld({ single: true, economy: true })
  const t = w.tiles[0],
    e = t.economy!
  return { w, t, e, hs: e.households }
}

test('ownership and usufruct reconcile independently; common land can never be sold', () => {
  const { t, e, hs } = farm()
  const titles = hs.map((h) => h.title)
  const initial = hs.map((h) => h.use)
  assert.equal(q(sum(titles) + e.commons), e.area)
  t.local.landPolicy = 'EQUAL_USE'
  assign(t)
  assert.deepEqual(
    hs.map((h) => h.title),
    titles,
  )
  assert.ok(hs[0].use > initial[0])
  assert.ok(inequality(hs.map((h) => h.use)) < inequality(initial))
  assert.equal(q(sum(hs.map((h) => h.use))), e.area)
  t.local.landPolicy = 'COMMON_FIELD'
  assign(t)
  assert.deepEqual(
    hs.map((h) => h.use),
    titles,
  )
  const crop = cultivate(t, 3000, 0, 5000)
  assert.ok(e.ledger.publicCrop > 0)
  assert.equal(q(sum(hs.map((h) => h.harvest)) + e.ledger.publicCrop), crop)
})

test('tax in kind changes the recipient, not gross harvest; head tax arrears are not stock', () => {
  const receipts = []
  for (const taxBase of ['HARVEST', 'LAND', 'HEAD'] as const) {
    const { t, e, hs } = farm()
    t.local.taxBase = taxBase
    t.local.taxRate = 0.2
    const crop = cultivate(t, 2400, 600, 500)
    const x = distribute(t, 0, 0)
    assert.equal(x.used, 0)
    assert.equal(grain(t), crop)
    assert.equal(e.ledger.collected, t.free)
    assert.equal(q(sum(hs.map((h) => h.arrears))), q(e.ledger.assessed - e.ledger.collected))
    if (taxBase === 'HARVEST') {
      assert.ok(Math.abs(crop * 0.2 - t.free) < 0.000002)
    } else assert.ok(e.ledger.assessed > e.ledger.collected)
    receipts.push(hs.map((h) => h.due))
    const before = grain(t)
    t.local.taxRate = 0
    const next = cultivate(t, 2700, 300, 5000)
    const { used, waste } = distribute(t, 1200, 120)
    // Even when household stocks are full, an untaxed treasury can run short of army food.
    assert.equal(q(before + next - used - waste), grain(t))
    assert.equal(used, 1080 + e.ledger.militaryFood)
    assert.equal(q(sum(hs.map((h) => h.arrears))), 0)
  }
  assert.notDeepEqual(receipts[1], receipts[2])
})

test('service removes already demobilized hands once; works only help future production', () => {
  const { t, e } = farm()
  t.local.laborRate = 0.2
  const y = cultivate(t, 2000, 1000, 5000)
  assert.equal(e.ledger.service, 400)
  assert.equal(e.ledger.farm, 1600)
  assert.equal(e.ledger.idle, 0)
  assert.equal(q(sum(e.households.map((h) => h.service))), 400)
  assert.ok(cultivate(t, 2000, 1000, 5000) > y)
  const { t: free } = farm()
  free.local.laborRate = 0
  assert.ok(cultivate(free, 2000, 1000, 5000) > y)
})

test('distress sale transfers actual grain and private title; no buyer means no sale', () => {
  const { w, t, e, hs } = farm()
  hs[0].gap = 100
  market(w, t)
  assert.equal(e.totals.sales, 0)
  const [seller, , buyer] = hs
  const a = seller.title,
    b = buyer.title
  seller.gap = 50
  buyer.stores = 1000
  market(w, t)
  assert.equal(grain(t), 1000)
  assert.equal(buyer.stores, 950)
  assert.equal(seller.stores, 50)
  assert.equal(seller.title, q(a - 50 / PRICE))
  assert.equal(buyer.title, q(b + 50 / PRICE))
  assert.equal(q(sum(hs.map((h) => h.title)) + e.commons), e.area)
  assert.equal(e.totals.sales, 50)
})

test('settlement distributes existing estates only, with no automatic grant of public land', () => {
  const { t, e, hs } = farm()
  hs[2].stores = 800
  const before = inequality(hs.map((h) => h.title)),
    commons = e.commons
  const sole = structuredClone(t)
  succession(t, t.adults)
  assert.ok(inequality(hs.map((h) => h.title)) < before)
  const heir = sole.adults[0]
  heir.raised = { ...heir.raised, inheritance: 'ELDEST_CHILD' }
  heir.e = 3
  succession(sole, [heir])
  assert.ok(inequality(sole.economy!.households.map((h) => h.title)) > before)
  for (const x of [t, sole]) {
    assert.equal(grain(x), 800)
    assert.equal(x.economy!.commons, commons)
    assert.equal(q(sum(x.economy!.households.map((h) => h.title)) + commons), e.area)
  }
})

test('fiscal measures are ordered, delayed, auditable and individually releasable', () => {
  const { w } = farm()
  const patch: Policy = { landPolicy: 'COMMON_FIELD', taxBase: 'LAND', taxRate: 0.24, laborRate: 0.1 }
  const a = step(w, [{ kind: 'policy', nation: 0, patch }])
  assert.equal(a.nations[0].spent, 48)
  assert.equal(a.tiles[0].local.taxBase, undefined)
  const b = simulate(a, 11)
  assert.equal(b.tiles[0].local.taxBase, 'LAND')
  assert.ok(b.tiles[0].economy!.ledger.publicCrop > 0)
  const blocked = step(b, [
    { kind: 'practice', nation: 0, tile: 0, clauses: [{ op: 'REMIT_LEVY', share: 1 }] },
  ])
  assert.equal(blocked.nations[0].spent, 48)
  assert.ok(blocked.events.some((e) => e.kind === 'reject'))
  const c = step(b, [{ kind: 'policy', nation: 0, patch: { landPolicy: 'AUTO' } }])
  assert.equal(c.nations[0].policy.landPolicy, undefined)
  assert.equal(c.nations[0].policy.taxBase, 'LAND')
  const invalid = step(w, [{ kind: 'policy', nation: 0, patch: { taxRate: 0.9 } }])
  assert.equal(invalid.nations[0].spent, 0)
})
test('local fiscal trial has real effects and ends on schedule; snapshot has no repeat charges', () => {
  const { w } = farm()
  const order: Input = {
    kind: 'practice',
    tile: 0,
    nation: 0,
    seasons: 1,
    clauses: [
      { op: 'REASSIGN_COMMONS' },
      { op: 'REMIT_LEVY', share: 0.5 },
      { op: 'LIGHTEN_SERVICE', share: 0.5 },
    ],
  }
  const a = step(w, [order])
  const during = simulate(a, 12)
  const r = accounts(during.tiles[0])!
  assert.ok(r.feesWaived > 0 && r.workExcused > 0 && r.reassigned > 0)
  const b = simulate(during, 11)
  const later = simulate(JSON.parse(JSON.stringify(b)), 96)
  assert.equal(later.tiles[0].economy!.totals.feesWaived, b.tiles[0].economy!.totals.feesWaived)
  assert.equal(digest(later), digest(simulate(a, 119)))
})
test('fixed climate and population: tax, service and succession affect long-run stocks and births', () => {
  const run = (patch: Policy) => {
    const initial = createWorld({ single: true, economy: true, climate: 'drought' })
    return simulate(initial, 600, (s) => (s.tick ? [] : [{ kind: 'policy', nation: 0, patch }])).tiles[0]
  }
  const control = run({ taxBase: 'HARVEST' }),
    heavy = run({ laborRate: 0.2 }),
    eldest = run({ inheritance: 'ELDEST_CHILD' })
  assert.ok(population(heavy) < population(control))
  assert.ok(accounts(eldest)!.landGini > accounts(control)!.landGini)
  assert.ok(accounts(eldest)!.sales > 0)
})
test('matched worlds change real actions and outcomes rather than only their event logs', () => {
  const report = impact(1, 1, 600)
  const { off, on } = report.pairs[0]
  assert.equal(off.trials, 0)
  assert.ok(on.remitted > 0)
  assert.ok(on.aidSent > 0)
  assert.notEqual(on.aidSent, off.aidSent)
  assert.ok(report.warChanged > 0)
  assert.notEqual(on.people, off.people)
})

test('short-term relief waits for reversion to AUTO before starting its clock', () => {
  const { w } = farm()
  const active: number[] = []
  const state = simulate(
    w,
    180,
    (s) => {
      if (s.tick === 0) return [{ kind: 'policy', nation: 0, patch: { taxRate: 0.2 } }]
      if (s.tick === 60) return [{ kind: 'policy', nation: 0, patch: { taxRate: 'AUTO' } }]
      if (s.tick === 72)
        return [
          { kind: 'practice', nation: 0, tile: 0, seasons: 2, clauses: [{ op: 'REMIT_LEVY', share: 0.5 }] },
        ]
      return []
    },
    (s) => {
      if (s.events.some((e) => e.kind === 'REMIT_LEVY')) {
        assert.equal(s.tiles[0].local.taxRate, undefined)
        active.push(s.tick)
      }
    },
  )
  assert.equal(active.length, 2)
  assert.equal(active[1] - active[0], 12)
  assert.equal(state.tiles[0].manual, undefined)
  assert.ok(state.tiles[0].economy!.totals.feesWaived > 0)
})

test('seasonal relief cannot transfer reserves, private savings or onward receipts', () => {
  const w = createWorld()
  const [a, b, c] = w.tiles
  c.owner = a.owner
  a.free = 1000
  a.reserve = 7000
  b.free = 0
  b.history = [{ ...emptySeason(), shortage: 60 }]
  c.history = [{ ...emptySeason(), shortage: 50 }]
  const before = w.tiles.map(grain)
  const stores = a.economy!.households.map((h) => h.stores)
  relief(w, new Set())
  assert.equal(a.free, 940)
  assert.equal(a.reserve, 7000)
  assert.deepEqual(
    a.economy!.households.map((h) => h.stores),
    stores,
  )
  assert.equal(b.free, 60)
  assert.equal(grain(c), before[2])
  assert.equal(sum(before), sum(w.tiles.map(grain)))
  assert.equal(a.season.sent, 60)
})

test('after an attack, local defense retains real soldiers without freezing every front', () => {
  const w = createWorld({ protection: 0, seed: 1 })
  const a = w.tiles[1]
  a.m = 4000
  a.history = [{ ...emptySeason(), supply: 12, ticks: 12, attacked: 1 }]
  a.direction = 2
  w.tiles[2].lastGarrison = 250
  const unbound = step(w)
  a.practice = {
    id: 'local',
    age: 0,
    parents: [],
    clauses: [{ op: 'CAP_EXPEDITION', signal: 'ATTACKED_LAST_SEASON', maxShare: 0.25 }],
  }
  const limited = step(w)
  assert.equal(unbound.tiles[1].effects.held, 0)
  assert.ok(unbound.tiles[1].lastAttack === 1)
  assert.equal(limited.tiles[1].effects.held, 400)
  assert.equal(limited.tiles[1].lastAttack, 0)
  assert.equal(limited.tiles[1].effects.sortiesLimited, 1)
})

test('credit balances and land claims remain accountable after a JSON restart', () => {
  const w = createWorld({ seed: 32, climate: 'drought' })
  const order: Input = {
    kind: 'policy',
    nation: 0,
    patch: { taxBase: 'HEAD', taxRate: 0.32, laborRate: 0.13 },
  }
  const first = step(w, [order])
  const partial = simulate(first, 210)
  const resumed = simulate(JSON.parse(JSON.stringify(partial)), 149)
  assert.equal(digest(resumed), digest(simulate(first, 359)))
  assert.ok(resumed.tiles.some((t) => t.economy!.totals.collected > 0))
})

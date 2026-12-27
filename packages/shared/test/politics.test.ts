import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorld } from '../src/map/world.ts'
import { blocs, emptySeason, grain, population, q, sum, SEASON } from '../src/sim/model.ts'
import type { World, Tile } from '../src/sim/model.ts'
import { step, simulate, digest } from '../src/sim/engine.ts'
import { resolvePolitics } from '../src/sim/politics.ts'
import { propose } from '../src/practices/index.ts'
import { unifiedCase } from '../scenarios/politics.ts'
import { summary } from '../scenarios/experiments.ts'

function province() {
  return createWorld({ seed: 42, unified: true, protection: 0, invent: false, climate: 'mild' })
}
function rebel(t: Tile) {
  const p = t.politics!
  p.stage = 'REVOLT'
  for (const key of blocs) p.groups[key].grievance = 0.98
  Object.assign(p.samples, { ticks: 12, tax: 4, service: 2, hunger: 2, armyShortage: 4, mobilization: 5 })
  t.free = 0
}
function totals(w: World) {
  return [
    q(sum(w.tiles.map(population))),
    q(sum(w.tiles.map(grain))),
    q(sum(w.tiles.map((t) => sum(t.economy!.households.map((h) => h.title))))),
    q(sum(w.nations.map((n) => n.points))),
  ]
}

test('all four groups respond to real hardship, with a petition and resistance before revolt', () => {
  const w = province()
  const t = w.tiles[11]
  const stages = []
  for (let i = 1; i <= 4; i++) {
    w.tick = i * SEASON
    Object.assign(t.politics!.samples, {
      ticks: 12,
      tax: 4.5,
      service: 2.6,
      hunger: 2.5,
      armyShortage: 4,
      mobilization: 5,
      unpaid: 5,
    })
    t.free = 0
    resolvePolitics(w)
    stages.push(t.politics!.stage)
  }
  assert.deepEqual(stages, ['CALM', 'PETITION', 'RESIST', 'REVOLT'])
  assert.deepEqual(t.politics!.participants, blocs)
  assert.equal(t.owner, 0)
  w.tick += SEASON
  t.politics!.samples.ticks = 12
  resolvePolitics(w)
  assert.notEqual(t.owner, 0)
})
test('one angry group cannot rebel, sustained relief permits deescalation', () => {
  const w = province(),
    p = w.tiles[1].politics!
  p.stage = 'RESIST'
  p.groups.ARMY.grievance = 1
  for (let i = 0; i < 10; i++) {
    w.tick += 12
    p.samples.ticks = 12
    resolvePolitics(w)
    assert.notEqual(p.stage, 'REVOLT')
  }
  assert.equal(p.stage, 'CALM')
  assert.ok(w.events.some((e) => e.kind === 'settled'))
})

test('work refusal and clan tax withholding affect the ledgers exactly once', () => {
  const w = province(),
    p = w.tiles[0].politics!
  p.stage = 'RESIST'
  p.participants = ['FARMERS', 'CLANS']
  p.band = 2
  const a = step(w).tiles[0],
    e = a.economy!,
    x = a.politics!.totals
  assert.ok(x.refusedWork > 0 && x.withheldTax > 0)
  assert.equal(q(e.ledger.service + x.refusedWork), q(e.ledger.civilians * 0.04))
  assert.equal(q(e.ledger.assessed - e.ledger.collected), x.withheldTax)
  assert.equal(e.households[2].arrears, x.withheldTax)
  assert.equal(e.totals.feesWaived, 0)
})
test('officials can retain an otherwise available shipment, soldiers can decline an actual sortie', () => {
  const w = province(),
    a = w.tiles[0],
    b = w.tiles[1]
  b.history = [{ ...emptySeason(), shortage: 40 }]
  a.politics!.participants = ['OFFICIALS']
  a.politics!.stage = 'RESIST'
  assert.equal(step(w).tiles[0].politics!.totals.blockedAid, 40)
  assert.equal(step(w).tiles[0].book.outgoing, 0)
  const battle = createWorld({ protection: 0 }),
    border = battle.tiles[1]
  border.direction = 2
  battle.tiles[2].lastGarrison = 0
  assert.equal(step(battle).tiles[1].lastAttack, 1)
  border.politics!.participants = ['ARMY']
  border.politics!.stage = 'RESIST'
  const s = step(battle)
  assert.equal(s.tiles[1].lastAttack, 0)
  assert.equal(s.tiles[1].politics!.totals.mutinies, 1)
  assert.ok(s.tiles[1].lastGarrison > 0)
})

test('an organized request competes for an existing practice slot and respects central constraints', () => {
  const w = province(),
    t = w.tiles[0]
  t.history = [emptySeason(), emptySeason()]
  const p = t.politics!
  p.participants = ['FARMERS', 'CLANS']
  p.stage = 'PETITION'
  p.groups.FARMERS.grievance = 0.65
  p.groups.CLANS.grievance = 0.48
  assert.equal(propose(w, t)?.sponsor, 'FARMERS')
  t.goal.laborRate = 0.15
  t.goal.landPolicy = 'FREEHOLD'
  assert.equal(propose(w, t)?.sponsor, 'CLANS')
  t.goal.taxRate = 0.25
  assert.equal(propose(w, t), undefined)
})

test('adjacent rebels share a government, disconnected ones split separately, old orders cannot return', () => {
  const w = province()
  w.tick = 96
  const border = w.tiles[10]
  border.local.taxRate = 0.32
  border.goal.taxRate = 0.32
  border.queue.push({ epoch: 0, version: 2, due: 98, policy: { combat: 'BLITZ' } })
  border.timers.taxBase = 8
  border.manual = { id: 'royal', clauses: [], age: 0, parents: [] }
  border.pending = border.manual
  border.memory.push({
    id: 'fragment',
    holder: 'council',
    clause: { op: 'LIGHTEN_SERVICE', share: 0.4 },
    evidence: 'oral',
  })
  w.nations[0].manuals[10] = border.manual
  w.nations[0].points = 71.5
  for (const id of [0, 2, 10, 11]) rebel(w.tiles[id])
  const before = totals(w),
    sources = structuredClone(w.tiles.map((t) => t.ancestry))
  resolvePolitics(w)
  assert.deepEqual(totals(w), before)
  assert.deepEqual(
    w.tiles.map((t) => t.ancestry),
    sources,
  )
  assert.equal(w.nations.length, 3)
  assert.equal(w.tiles[0].owner, 0)
  assert.equal(w.tiles[2].owner, 1)
  assert.equal(border.owner, 2)
  assert.equal(w.tiles[11].owner, 2)
  assert.equal(w.nations[2].parent, 0)
  assert.equal(w.nations[2].foundedAt, 96)
  assert.equal(w.nations[2].founder, null)
  assert.equal(summary(w)[2].share, null)
  assert.deepEqual(border.queue, [])
  assert.deepEqual(border.timers, {})
  assert.equal(border.manual, undefined)
  assert.equal(border.pending, undefined)
  assert.equal(border.memory[0].id, 'fragment')
  assert.equal(w.nations[0].manuals[10], undefined)
  assert.equal(border.epoch, 1)
  assert.equal(simulate(w, 10).tiles[10].local.combat, undefined)
  const child = w.nations[2]
  const authorized = simulate(w, 26, (s) =>
    s.tick === 102 ? [{ kind: 'policy', nation: child.id, patch: { rate: 0.25 } }] : [],
  )
  assert.equal(authorized.nations[2].version, 1)
  assert.equal(authorized.tiles[10].goal.rate, 0.25)
  assert.equal(authorized.nations[0].version, 0)
  const illegal = step(w, [
    { kind: 'practice', nation: 0, tile: 10, clauses: [{ op: 'REMIT_LEVY', share: 0.5 }] },
  ])
  assert.ok(illegal.events.some((e) => e.kind === 'reject'))
})
test('grants debit the public treasury, patrol rations are consumed, empty stores cannot pay', () => {
  for (const response of ['CONCILIATE', 'ENFORCE'] as const) {
    const w = province(),
      t = w.tiles[0],
      p = t.politics!
    t.local.response = response
    p.stage = 'PETITION'
    p.samples.ticks = 12
    p.participants = ['FARMERS']
    const before = grain(t),
      treasury = t.free
    resolvePolitics(w)
    assert.ok(t.free < treasury)
    assert.equal(q(grain(t) + t.book.consumed), before)
    assert.equal(q(treasury - t.free), response === 'ENFORCE' ? p.totals.patrolFood : p.totals.grants)
    t.free = 0
    p.stage = 'PETITION'
    p.samples.ticks = 12
    const x = structuredClone(p.totals)
    resolvePolitics(w)
    assert.deepEqual(p.totals, x)
  }
})

test('a civilian grant cannot satisfy the army and patrols cannot be financed from private grain', () => {
  function complaint(free: number, actor: 'FARMERS' | 'ARMY') {
    const w = province(),
      t = w.tiles[0],
      p = t.politics!
    t.free = free
    p.stage = 'PETITION'
    p.groups.FARMERS.grievance = 0.6
    p.groups.ARMY.grievance = 0.6
    p.participants = [actor]
    p.samples.ticks = 12
    p.samples.armyShortage = 4
    p.samples.hunger = 2
    t.local.response = 'CONCILIATE'
    resolvePolitics(w)
    return p
  }
  const farm = complaint(3000, 'FARMERS'),
    army = complaint(3000, 'ARMY'),
    empty = complaint(0, 'ARMY')
  assert.ok(farm.totals.grants > 0 && army.totals.backPay > 0)
  assert.equal(farm.groups.ARMY.grievance, empty.groups.ARMY.grievance)
  assert.equal(army.groups.FARMERS.grievance, empty.groups.FARMERS.grievance)
  assert.ok(army.groups.ARMY.grievance < empty.groups.ARMY.grievance)
})
test('a young or recently separated polity does not immediately fragment again', () => {
  const w = createWorld({ unified: true, protection: 60 })
  w.tick = 12
  const t = w.tiles[7]
  rebel(t)
  resolvePolitics(w)
  assert.equal(t.owner, 0)
  w.tick = 72
  rebel(t)
  resolvePolitics(w)
  assert.equal(t.owner, 1)
  assert.equal(t.politics!.truceUntil, 132)
  assert.equal(t.politics!.stage, 'CALM')
})
test('an unforced crisis is reproducible with independent successors and no changes to founder indices', () => {
  const a = unifiedCase(6, 600, 'auto')
  assert.ok(a.splits > 0)
  assert.ok(a.refusedWork > 0 && a.withheldTax > 0)
  assert.equal(unifiedCase(6, 600, 'disabled').splits, 0)
  const intact = unifiedCase(2, 1200, 'auto')
  assert.ok(intact.revolts > 0)
  assert.equal(intact.splits, 0)
  assert.equal(unifiedCase(42, 600, 'peace').revolts, 0)
  const w = createWorld({ unified: true, seed: 6 })
  const before = simulate(w, a.firstSplit! - 1)
  before.tiles.reverse().forEach((t) => t.near.reverse())
  const resumed = simulate(JSON.parse(JSON.stringify(before)), 600 - before.tick)
  assert.equal(digest(resumed), digest(simulate(w, 600)))
  assert.ok(resumed.nations.every((n) => n.spent === 0))
  assert.ok(resumed.tiles.every((t) => t.ancestry.length === 5))
  assert.ok(resumed.nations.some((n) => n.parent === 0))
})

test('the m0.4.3 political outcomes are preserved with rural extensions disabled', () => {
  for (const seed of [6, 42]) {
    const initial = createWorld({ unified: true, seed, rural: false })
    let revolts = 0
    const end = simulate(initial, seed === 6 ? 600 : 1200, undefined, (w) => {
      revolts += w.events.filter((e) => e.kind === 'revolt').length
    })
    assert.ok(revolts > 0)
    assert.deepEqual(
      end.nations.slice(1).map((n) => n.foundedAt),
      seed === 6 ? [540] : [],
    )
  }
})

test('isolating the farming change preserves the m0.4.2 political scenarios', () => {
  for (const seed of [2, 1]) {
    const w = createWorld({ seed, unified: true, farming: false })
    let revolts = 0
    const state = simulate(w, seed === 2 ? 600 : 1200, undefined, (s) => {
      revolts += s.events.filter((e) => e.kind === 'revolt').length
    })
    assert.ok(revolts > 0)
    assert.deepEqual(
      state.nations.slice(1).map((n) => n.foundedAt),
      seed === 2 ? [576] : [],
    )
  }
})

test('the prior crisis and intact government remain reproducible without farming, faith and workshops', () => {
  for (const seed of [2, 42]) {
    const start = createWorld({ unified: true, seed, religion: false, technology: false, farming: false })
    const splits: number[] = []
    let revolts = 0
    simulate(start, seed === 2 ? 600 : 1200, undefined, (s) => {
      for (const e of s.events) {
        if (e.kind === 'secession') splits.push(e.tick)
        if (e.kind === 'revolt') revolts++
      }
    })
    assert.ok(revolts > 0)
    assert.deepEqual(splits, seed === 2 ? [420] : [])
  }
})

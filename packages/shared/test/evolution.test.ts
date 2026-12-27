import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld } from '../src/map/world.ts'
import { ageKnowledge, exchange, learn, openSeason, propose } from '../src/practices/index.ts'
import { digest, relief, simulate } from '../src/sim/engine.ts'
import { draw, emptySeason } from '../src/sim/model.ts'

test('peaceful foreign contact transmits only a known fragment and cannot cascade in the same season', () => {
  const w = createWorld({ politics: false })
  const [a, b, c] = w.tiles
  a.owner = 0
  b.owner = 1
  c.owner = 1
  a.near = [1]
  b.near = [0, 2]
  c.near = [1]
  w.tick = 12
  while (draw(w.seed, w.tick, b.id, a.id, 740) >= 0.35) w.seed++
  learn(a, { id: 'origin/0', holder: 'council', evidence: 'oral', clause: { op: 'REMIT_LEVY', share: 0.25 } })
  exchange(w)
  assert.equal(b.memory.length, 1)
  assert.deepEqual(w.transmissions[0], {
    tick: 12,
    from: 0,
    to: 1,
    fromOwner: 0,
    toOwner: 1,
    source: 'origin/0',
  })
  assert.deepEqual(b.memory[0].via, { tile: 0, owner: 0, tick: 12 })
  assert.equal(c.memory.length, 0)
  exchange(w)
  assert.equal(c.memory[0].id, 'origin/0')
  b.memory = []
  b.history = [{ ...emptySeason(), attacked: 1 }]
  c.memory = []
  exchange(w)
  assert.equal(b.memory.length, 0)
})

test('known fragments recombine and mutate within authority, then change a real economic account', () => {
  const w = createWorld({ single: true, economy: true, invent: true })
  const t = w.tiles[0]
  t.local.taxRate = undefined
  t.goal.taxRate = undefined
  t.history = [{ ...emptySeason(), ticks: 12, deprivation: 2, unpaid: 3 }]
  learn(t, { id: 'other/0', holder: 'council', evidence: 'oral', clause: { op: 'REMIT_LEVY', share: 0.25 } })
  learn(t, { id: 'other/1', holder: 'council', evidence: 'oral', clause: { op: 'REASSIGN_COMMONS' } })
  const p = propose(w, t)!
  assert.deepEqual(p.parents, ['other/0', 'other/1'])
  assert.deepEqual(p.clauses, [{ op: 'REMIT_LEVY', share: 0.35 }, { op: 'REASSIGN_COMMONS' }])
  t.practice = p
  openSeason(w, t)
  assert.equal(t.economy!.taxDiscount, 0.35)
  assert.equal(t.economy!.equalUse, true)
  t.goal.taxRate = 0.2
  assert.ok(!propose(w, t)?.clauses.some((c) => c.op === 'REMIT_LEVY'))
})

test('aid limit only reduces real automatic transfers, leaving both grain accounts balanced', () => {
  const w = createWorld({ politics: false })
  const [a, b] = w.tiles
  a.free = 1000
  b.free = 0
  b.history = [{ ...emptySeason(), shortage: 60 }]
  a.practice = {
    id: 'limit',
    age: 0,
    parents: [],
    clauses: [{ op: 'CAP_AID', signal: 'FREE_STOCK_BELOW', ratio: 0.4, maxShare: 0.05 }],
    trial: { goal: 'food', before: 1, reviews: 0, hits: 0, breaches: 0, kept: false },
  }
  openSeason(w, a)
  relief(w, new Set())
  assert.equal(a.free, 950)
  assert.equal(b.free, 50)
  assert.equal(a.book.outgoing, 50)
  assert.equal(b.book.incoming, 50)
  assert.equal(a.effects.aidWithheld, 10)
  assert.equal(a.practice.trial!.hits, 1)
})

test('a local shortage following an earlier shipment can generate an aid limit without presets', () => {
  const w = createWorld({ single: true, economy: true, invent: true })
  const t = w.tiles[0]
  t.history = [{ ...emptySeason(), ticks: 12, need: 100, shortage: 10, sent: 20, deprivation: 2 }]
  const p = propose(w, t)!
  assert.equal(w.allowPresets, false)
  assert.ok(p.clauses.some((c) => c.op === 'CAP_AID' && c.maxShare === 0))
})

test('memory and records expire independently; archived history cannot provide a missing source', () => {
  const w = createWorld({ single: true, economy: false, invent: true })
  const t = w.tiles[0]
  const clause = { op: 'CAP_EXPEDITION', signal: 'ATTACKED_LAST_SEASON', maxShare: 0.25 } as const
  w.lineage.push({ id: 'old', tile: 0, tick: 0, parents: [], clauses: [clause] })
  t.memory = [
    { id: 'old/0', holder: 'council', evidence: 'oral', age: 9, clause },
    { id: 'old/0', holder: 'archive', evidence: 'record', age: 38, clause },
  ]
  ageKnowledge(w)
  assert.equal(t.memory.length, 1)
  ageKnowledge(w)
  assert.equal(t.memory.length, 0)
  t.history = [{ ...emptySeason(), attacked: 1, losses: 1 }]
  const p = propose(w, t)!
  assert.deepEqual(p.parents, [])
  assert.notEqual(p.id, 'old')
  assert.equal(w.lineage.length, 1)
})

test('active rules refresh knowledge; newly created lineage and contact survive checkpoint replay', () => {
  const w = createWorld({ seed: 2 })
  const t = w.tiles[0]
  t.practice = { id: 'active', age: 1, parents: [], clauses: [{ op: 'LIGHTEN_SERVICE', share: 0.25 }] }
  for (let i = 0; i < 20; i++) ageKnowledge(w)
  assert.ok(t.memory.some((m) => m.id === 'active/0'))
  delete t.practice
  for (let i = 0; i < 10; i++) ageKnowledge(w)
  assert.ok(!t.memory.some((m) => m.id === 'active/0'))
  const fresh = createWorld({ seed: 2 })
  const uninterrupted = simulate(fresh, 600)
  const checkpoint = JSON.parse(JSON.stringify(simulate(fresh, 289)))
  const resumed = simulate(checkpoint, 311)
  assert.equal(digest(resumed), digest(uninterrupted))
  assert.ok(resumed.lineage.length > 0)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld } from '../src/map/world.ts'
import { frontier } from '../scenarios/cases.ts'
import { step, simulate } from '../src/sim/engine.ts'
import { closeSeason, forget, learn, openSeason, propose, transmit, valid } from '../src/practices/index.ts'
import type { Clause, Input, Practice } from '../src/sim/model.ts'
import { grain } from '../src/sim/model.ts'

const clauses: Clause[] = [
  { op: 'RESERVE_GRAIN', share: 0.2 },
  { op: 'RELEASE_GRAIN', signal: 'FREE_STOCK_BELOW', ratio: 0.3, share: 1 },
  { op: 'CAP_EXPEDITION', signal: 'FREE_STOCK_BELOW', ratio: 0.3, maxShare: 0 },
]
function manual(): Practice {
  return { id: 'one', age: 0, parents: [], clauses }
}

test('river ledger reads one opening snapshot, handles the exact threshold', () => {
  for (const [initial, expected, cap] of [
    [160, 160, 0],
    [170, 150, 0.85],
  ]) {
    const w = createWorld({ single: true }),
      t = w.tiles[0]
    t.manual = manual()
    t.free = initial
    t.capacity = 500
    t.season.net = 100
    closeSeason(w, t)
    assert.equal(t.reserve, 20)
    openSeason(w, t)
    assert.equal(t.free, expected)
    assert.equal(t.cap, cap)
    assert.equal(grain(t), initial)
  }
})

test('all integer balances at capacity 500 conserve grain; no hidden rounding overdraft', () => {
  const w = createWorld({ single: true }),
    t = w.tiles[0]
  t.capacity = 500
  t.manual = manual()
  for (let f = 0; f <= 500; f++)
    for (let r = 0; r <= 500 - f; r++) {
      w.events = []
      t.free = f
      t.reserve = r
      openSeason(w, t)
      assert.equal(grain(t), f + r)
      assert.equal(t.cap, f < 150 ? 0 : 0.85)
      assert.ok(t.free >= 0 && t.reserve >= 0)
    }
})
test('partial adoption, memory loss and independent origins do not read archived events', () => {
  const w = step(frontier()),
    [a, b] = w.tiles
  assert.equal(a.practice?.clauses.length, 2)
  assert.equal(a.practice?.parents.length, 0)
  assert.equal(w.tiles[2].practice?.duration, 2)
  const p = a.practice!
  learn(a, { holder: 'h1', id: p.id + '/1', clause: p.clauses[1], evidence: 'oral' })
  learn(a, { holder: 'h2', id: p.id + '/0', clause: p.clauses[0], evidence: 'oral' })
  assert.equal(transmit(a, b, 0), p.id + '/1')
  assert.equal(b.memory.length, 1)
  assert.equal(b.memory[0].clause.op, 'RELEASE_GRAIN')
  learn(b, { ...b.memory[0], holder: 'book', evidence: 'record' })
  forget(b, 'council')
  assert.equal(b.memory.length, 1)
  forget(b, 'book')
  assert.equal(b.memory.length, 0)
  const other = propose(w, a)!
  assert.notEqual(other.id, p.id)
  forget(a, 'h1')
  forget(a, 'h2')
  const rediscovered = propose(w, a)!
  assert.deepEqual(rediscovered.parents, [])
  assert.notEqual(rediscovered.id, p.id)
  assert.ok(w.events.length)
})
test('no human, model or presets: real local costs, adoption and expiry', () => {
  const log: string[] = []
  const w = simulate(frontier(), 49, undefined, (s) => {
    for (const event of s.events) log.push(event.kind + ' ' + event.detail)
  })
  assert.ok(log.some((e) => e.startsWith('RESERVE_GRAIN') && e.endsWith(' 36')))
  assert.ok(log.some((e) => e.startsWith('RELEASE_GRAIN') && e.endsWith(' 18')))
  assert.ok(log.some((e) => e.startsWith('CAP_EXPEDITION')))
  assert.ok(log.some((e) => e.startsWith('adopt')))
  assert.ok(log.some((e) => e.endsWith('expired')))
  assert.ok(w.nations.every((n) => n.spent === 0 && n.version === 0))
  assert.equal(w.allowPresets, false)
})
test('local authority, missing exit path and conflicts block trial', () => {
  const w = frontier()
  w.tiles[0].authority.grain = false
  assert.equal(step(w).tiles[0].practice, undefined)
  assert.equal(valid(clauses.slice(0, 1)), false)
  assert.equal(valid([...clauses, clauses[0]]), false)
  assert.equal(valid([{ op: 'RESERVE_GRAIN', share: NaN }, clauses[1]]), false)
})
test('confirmed package costs 44, lasts one season, cannot be resurrected on resume', () => {
  const request: Input = { kind: 'practice', nation: 0, tile: 0, clauses, seasons: 1 }
  const w = step(createWorld({ single: true }), [request])
  assert.equal(w.nations[0].spent, 44)
  const pending = simulate(w, 11)
  assert.equal(pending.tiles[0].manual, undefined)
  const active = step(pending)
  assert.equal(active.tiles[0].manual?.age, 0)
  const ended = simulate(active, 11)
  assert.equal(ended.tiles[0].manual, undefined)
  const later = simulate(JSON.parse(JSON.stringify(ended)), 25, (s) =>
    s.tick === 24 ? [{ kind: 'policy', nation: 0, patch: { rate: 0.3 } }] : [],
  )
  assert.equal(later.tiles[0].manual, undefined)
  assert.equal(later.tiles[0].pending, undefined)
})

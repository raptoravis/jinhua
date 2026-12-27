import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld } from '../src/map/world.ts'
import { simulate, step } from '../src/sim/engine.ts'
import { grain, population, q, sum } from '../src/sim/model.ts'

function arena() {
  const w = createWorld({ seed: 7, protection: 0, climate: 'mild' })
  for (const t of w.tiles) {
    t.local.combat = 'FORTIFY'
    t.local.conquest = 'ASSIMILATE_WOMEN'
    t.lastGarrison = 0
    t.g = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5]
    t.temp = 0.5
    t.wet = 0.5
    t.disease = 0.5
    t.f = t.m = 1000
    t.o = t.j = 0
  }
  return w
}
test('three armies, one victory and a single title transfer, independent of order', () => {
  const w = arena()
  // 1, 4 and 9 converge on 5.
  for (const [id, owner, m] of [
    [1, 0, 4500],
    [4, 1, 1600],
    [9, 2, 900],
  ]) {
    const t = w.tiles[id]
    t.owner = owner
    t.m = m
    t.direction = 5
    t.local.combat = 'BLITZ'
    t.local.share = 0.8
  }
  const a = step(w)
  assert.equal(a.tiles[5].owner, 0)
  assert.equal(a.events.filter((e) => e.tile === 5 && e.kind === 'capture').length, 1)
  w.tiles.reverse()
  assert.deepEqual(step(w), a)
})
test('mutual capture closes both return paths and stations survivors exactly once', () => {
  const w = arena()
  for (const id of [1, 2]) {
    const t = w.tiles[id]
    t.direction = 3 - id
    t.local.combat = 'BLITZ'
    t.local.share = 0.85
  }
  const a = step(w)
  assert.equal(a.tiles[1].owner, 1)
  assert.equal(a.tiles[2].owner, 0)
  assert.ok(a.tiles[1].lastGarrison > 0 && a.tiles[2].lastGarrison > 0)
  assert.equal(
    q(sum(w.tiles.map(population)) - sum(a.tiles.map(population))),
    q(sum(a.tiles.map((t) => t.book.died))),
  )
})
test('failed expedition, cutoff and fallback leave no duplicate force', () => {
  const w = arena()
  const t = w.tiles[1]
  t.direction = 2
  t.local.combat = 'RAID'
  t.local.share = 0.8
  w.tiles[5].owner = 2
  w.tiles[5].m = 6000
  w.tiles[5].local.combat = 'BLITZ'
  w.tiles[5].direction = 1
  const a = step(w)
  assert.equal(a.tiles[1].owner, 2)
  assert.equal(a.tiles[2].owner, 1)
  assert.equal(a.tiles[2].book.outgoing, 0)
  assert.ok(a.tiles[2].book.arrivals > 0)
})
test('raid transfers existing grain and residents, never changes ownership', () => {
  const w = arena()
  const t = w.tiles[1]
  t.m = 8000
  t.local.share = 0.8
  t.local.combat = 'RAID'
  t.direction = 2
  const a = step(w)
  assert.equal(a.tiles[2].owner, 1)
  assert.ok(a.tiles[1].book.incoming > 0)
  assert.equal(a.tiles[1].book.incoming, a.tiles[2].book.outgoing)
  assert.ok(a.tiles[1].book.arrivals > 0)
  assert.ok(grain(a.tiles[2]) > 0)
})
test('siege requires three uninterrupted ticks; protected borders reject attacks', () => {
  const w = arena()
  const t = w.tiles[1]
  t.m = 8000
  t.local.share = 0.8
  // Three turns of supply must be public, not borrowed from private stores.
  t.free = 13000
  t.local.combat = 'SIEGE'
  t.direction = 2
  w.tiles[2].m = 100
  w.nations[1].protectedUntil = 1
  const a = simulate(w, 3)
  assert.equal(a.tiles[2].owner, 1)
  assert.equal(a.tiles[2].siege[0], 2)
  assert.equal(step(a).tiles[2].owner, 0)
})

test('siege breaks when the treasury empties even with grain in households', () => {
  const w = arena(),
    t = w.tiles[1]
  t.local.combat = 'SIEGE'
  t.direction = 2
  t.m = 8000
  t.local.share = 0.8
  w.tiles[2].m = 100
  const a = step(w)
  assert.equal(a.tiles[2].siege[0], 1)
  a.tiles[1].free = 0
  assert.ok(grain(a.tiles[1]) > 0)
  const b = step(a)
  assert.equal(b.tiles[2].siege[0], undefined)
  assert.equal(b.tiles[1].effects.supplyBlocked, 1)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld } from '../src/map/world.ts'
import { cultivate } from '../src/sim/economy.ts'
import { digest, simulate } from '../src/sim/engine.ts'
import { emptySeason, grain, population, q } from '../src/sim/model.ts'
import { socialSeason } from '../src/sim/society.ts'

function pressured() {
  const w = createWorld({ single: true, economy: true, society: true, invent: true })
  w.tick = 24
  const t = w.tiles[0]
  t.history = [
    { ...emptySeason(), ticks: 12, deprivation: 1 },
    { ...emptySeason(), ticks: 12, deprivation: 1 },
  ]
  return w
}

test('a community forms without orders and transfers only actual household grain', () => {
  const w = pressured(),
    t = w.tiles[0],
    e = t.economy!
  const people = population(t),
    publicGrain = t.free
  socialSeason(w, t)
  assert.ok(t.association)
  assert.equal(w.nations[0].spent, 0)
  assert.equal(w.allowPresets, false)
  e.households[0].stores = 0
  e.households[1].stores = 50
  e.households[2].stores = 1000
  const food = grain(t)
  cultivate(t, 2000, 0, 5000, 0.01)
  assert.ok(e.ledger.civic > 0)
  assert.equal(q(e.ledger.farm + e.ledger.idle + e.ledger.civic + e.ledger.service), 2000)
  w.tick = 36
  socialSeason(w, t)
  assert.equal(e.households[0].stores, 10)
  assert.equal(e.households[2].stores, 990)
  assert.equal(grain(t), food)
  assert.equal(t.free, publicGrain)
  assert.equal(population(t), people)
  assert.equal(t.association!.donated, 10)
  assert.equal(w.socialHistory.at(-1)?.kind, 'donation')
})

test('different symbolic expressions cannot directly change production or aid', () => {
  const w = pressured(),
    t = w.tiles[0]
  socialSeason(w, t)
  const other = structuredClone(w),
    b = other.tiles[0]
  t.association!.expression = 'ANCESTORS'
  b.association!.expression = 'NATURAL_SIGNS'
  for (const tile of [t, b]) {
    tile.economy!.households[0].stores = 0
    tile.economy!.households[2].stores = 1000
  }
  assert.equal(cultivate(t, 2000, 0, 5000, 0.01), cultivate(b, 2000, 0, 5000, 0.01))
  socialSeason(w, t)
  socialSeason(other, b)
  assert.deepEqual(t.economy, b.economy)
})

test('gatherings consume workers and unsupported groups eventually dissolve', () => {
  const w = pressured(),
    t = w.tiles[0]
  const baseline = structuredClone(t)
  const plain = cultivate(baseline, 2000, 0, 5000)
  const organized = cultivate(t, 2000, 0, 5000, 0.01)
  assert.ok(organized < plain)
  socialSeason(w, t)
  t.economy!.households.forEach((h) => (h.stores = 0))
  for (let i = 0; i < 10; i++) socialSeason(w, t)
  assert.equal(t.association, undefined)
  assert.equal(w.socialHistory.at(-1)?.kind, 'dissolution')
})

test('spontaneous associations and their history survive deterministic checkpoint replay', () => {
  const start = createWorld({ seed: 42 })
  const whole = simulate(start, 1200)
  const saved = JSON.parse(JSON.stringify(simulate(start, 589)))
  const resumed = simulate(saved, 611)
  assert.ok(whole.socialHistory.some((x) => x.kind === 'formation'))
  assert.ok(whole.socialHistory.some((x) => x.kind === 'meeting'))
  assert.ok(whole.socialHistory.some((x) => x.kind === 'donation'))
  assert.equal(digest(resumed), digest(whole))
})

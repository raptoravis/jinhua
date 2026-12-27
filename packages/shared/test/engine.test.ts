import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld } from '../src/map/world.ts'
import { digest, diversity, simulate, step } from '../src/sim/engine.ts'
import { approach } from '../src/sim/policy.ts'
import { draw, grain, population, q, split, sum } from '../src/sim/model.ts'
import type { World, Input } from '../src/sim/model.ts'
import { baseline } from '../scenarios/cases.ts'

test('peaceful 6000-tick attractor and exact equilibrium', () => {
  const rows = baseline()
  assert.ok(rows.every((r) => r.passed))
  assert.equal(rows[0].end.toFixed(2), '4836.80')
  assert.equal(rows[2].end.toFixed(2), '4841.91')
})
test('a century of autonomous generations without intervention', () => {
  const events = new Set<string>()
  const w = simulate(createWorld(), 6000, undefined, (w) => w.events.forEach((e) => events.add(e.kind)))
  assert.ok(w.nations.every((n) => n.spent === 0))
  assert.equal(w.tick, 6000)
  for (const k of ['generation', 'battle', 'trial', 'plague']) assert.ok(events.has(k), k)
})
test('pure step, canonical tile order and JSON checkpoint across war, plague and reforms', () => {
  const w = createWorld({ seed: 12 })
  const before = JSON.stringify(w)
  const inputs: Input[] = [{ kind: 'policy', nation: 0, patch: { descent: 'PATRILINEAL' } }]
  const init = step(w, inputs)
  assert.equal(JSON.stringify(w), before)
  assert.throws(() => step(w, [], 'unknown'))
  const reverse = structuredClone(init)
  reverse.tiles.reverse().forEach((t) => t.near.reverse())
  const hashes: string[] = []
  simulate(init, 910, undefined, (s) => hashes.push(digest(s)))
  function verify(s: World) {
    assert.equal(digest(s), hashes[s.tick - 2], 'tick ' + s.tick)
  }
  let resumed = reverse
  for (const n of [1, 16, 41, 1, 1, 58, 173, 619])
    resumed = simulate(JSON.parse(JSON.stringify(resumed)), n, undefined, verify)
  assert.equal(resumed.tick, 911)
})
test('2000 simplex trajectories with repeated target changes and fixed-point rounding', () => {
  for (let seed = 0; seed < 2000; seed++) {
    const simplex = (k: number) =>
      split(
        1,
        [1, 2, 3, 4].map((i) => draw(seed, k, i)),
      )
    let x = simplex(0),
      target = simplex(1)
    for (let i = 0; i < 500; i++) {
      if (i === 6 || i === 12) target = simplex(i)
      x = approach(x, target, [1, 0.92, 0.45][seed % 3])
      assert.ok(x.every((y) => y >= 0))
      assert.equal(q(sum(x)), 1)
      if (i > 12 && x.every((v, i) => v === target[i])) break
    }
    assert.deepEqual(x, target)
  }
  const target = [0.695979, 0.30392e-1, 0.154035, 0.119594]
  assert.deepEqual(approach([0.695975, 0.030396, 0.154038, 0.119591], target, 0.45), target)
})
test('no recharging on reject, distance, delayed delivery, disconnect and protection', () => {
  const w = createWorld()
  const command: Input = { kind: 'policy', nation: 0, patch: { marriage: 'STANDARD_MONOGAMY' } }
  const a = step(w, [command, command])
  assert.equal(a.nations[0].spent, 26)
  assert.equal(a.tiles[1].queue[0].due, 3)
  a.tiles[0].near = []
  const b = simulate(a, 18)
  assert.equal(b.tiles[0].local.marriage, 'STANDARD_MONOGAMY')
  assert.equal(b.tiles[1].local.marriage, undefined)
  b.tiles[0].near = [1, 4]
  const c = simulate(b, 20)
  assert.equal(c.tiles[1].local.marriage, 'STANDARD_MONOGAMY')
  const released = simulate(c, 20, (s) =>
    s.tick === 39 ? [{ kind: 'policy', nation: 0, patch: { marriage: 'AUTO' } }] : [],
  )
  assert.equal(released.tiles[1].local.marriage, undefined)
  assert.deepEqual(
    released.tiles.map((t) => t.owner),
    w.tiles.map((t) => t.owner),
  )
})
test('budgets, rate limits and disabled presets enforced', () => {
  const w = createWorld()
  const bad: Input[] = [
    { kind: 'policy', nation: 0, patch: { rate: 0.8 } },
    { kind: 'policy', nation: 0, patch: { allocation: [1, 1, 1, 1] } },
    { kind: 'policy', nation: 0, patch: { preset: 'DOC_CITADEL_NETWORK' } },
  ]
  w.nations[0].points = 10
  assert.equal(
    step(w, [...bad, { kind: 'policy', nation: 0, patch: { descent: 'MATRILINEAL' } }]).nations[0].version,
    0,
  )
  w.nations[0].points = 100
  assert.equal(step(w, bad).nations[0].spent, 0)
})
test('transfer conflict cannot spend grain twice; wards and food are accounted for', () => {
  const w = createWorld()
  const cmd: Input = { kind: 'transfer', nation: 0, from: 0, to: 1, amount: 500 }
  const a = step(w, [cmd, cmd])
  assert.equal(a.tiles[1].book.incoming, 500)
  assert.equal(a.tiles[0].book.outgoing, 500)
  assert.equal(a.tiles[0].season.breaches, 1)
  const b = step(w, [{ kind: 'evacuate', nation: 0, from: 0, to: 1 }])
  assert.equal(b.tiles[0].book.departures, b.tiles[1].book.arrivals)
  assert.ok(b.tiles[1].families.some((h) => h.id === w.tiles[0].families[0].id))
  assert.deepEqual(simulate(b, 60), simulate(JSON.parse(JSON.stringify(b)), 60))
})
test('empty settlements and plague threshold do not invent resources or extra losses', () => {
  const w = createWorld({ single: true })
  const t = w.tiles[0]
  t.f = t.m = t.j = t.o = 0
  t.families = []
  t.adults = []
  const empty = simulate(w, 120).tiles[0]
  assert.equal(population(empty) + grain(empty), 0)
  const prior = simulate(createWorld({ single: true, climate: 'plague' }), 299)
  assert.equal(population(prior.tiles[0]), 4840)
  const struck = step(prior)
  assert.equal(population(struck.tiles[0]), 2904)
  assert.equal(population(step(struck).tiles[0]), 2904)
  prior.tiles[0].ancestry = [0.9, 0.1]
  assert.equal(q(diversity(prior.tiles)), 0.18)
})

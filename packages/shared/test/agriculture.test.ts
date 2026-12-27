import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld } from '../src/map/world.ts'
import { digest, simulate, step } from '../src/sim/engine.ts'
import { grain, q, sum } from '../src/sim/model.ts'
import type { Policy } from '../src/sim/model.ts'
import { auditFarm } from '../src/sim/agriculture.ts'
import { clue } from '../src/civilization/workshop.ts'

function field(policy: Policy = {}, technology = false) {
  const w = createWorld({ single: true, farming: true, economy: true, technology })
  const t = w.tiles[0]
  Object.assign(t.local, policy)
  Object.assign(t.goal, policy)
  return w
}

test('harvest, saved seed, crop trials and retirement balance separately from food and taxes', () => {
  const start = field({ breeding: 'CROSS' })
  let before = grain(start.tiles[0])
  const w = simulate(start, 240, undefined, (s) => {
    const t = s.tiles[0],
      f = t.farm!,
      e = t.economy!,
      b = t.book,
      l = e.ledger
    assert.equal(grain(t), q(before + b.produced - b.toSeed - b.consumed - b.wasted))
    assert.equal(q(l.publicCrop + sum(e.households.map((h) => h.harvest)) + b.toSeed), b.produced)
    assert.equal(q(l.farm + l.service + l.idle + l.husbandry), l.civilians)
    before = grain(t)
    auditFarm(f)
  })
  const a = w.tiles[0].farm!
  assert.ok(a.stats.crosses > 0 && a.stats.retired > 0)
  const stock = sum(a.lines.map((x) => x.stock)) + a.pulses + (a.trial?.line.stock ?? 0)
  assert.equal(q(a.stats.initial + a.stats.saved), q(a.stats.sown + a.stats.retired + stock))
})

test('a failed harvest cannot replenish seed, and no seed means no harvest', () => {
  const start = field()
  start.tiles[0].yield = 0
  const dry = simulate(start, 24)
  const t = dry.tiles[0]
  assert.equal(t.farm!.stats.saved, 0)
  assert.equal(t.farm!.stats.sown, t.farm!.stats.initial - t.farm!.pulses)
  t.yield = 6000
  const next = step(dry).tiles[0]
  assert.equal(next.farm!.planted, 0)
  assert.equal(next.book.produced, 0)
  assert.equal(next.economy!.ledger.farm, 0)
})

test('a rotation moves the pulse strip, while fallow returns labor without changing title', () => {
  const w = field({ cropping: 'ROTATE' })
  const pulse: number[] = []
  const rotated = simulate(w, 120, undefined, (s) => {
    if (s.tick % 12 === 1) pulse.push(s.tiles[0].farm!.plots.findIndex((p) => p.crop === 'PULSE'))
  }).tiles[0]
  assert.deepEqual(pulse.slice(0, 4), [0, 1, 2, 0])
  const continuous = simulate(field({ cropping: 'MONO' }), 120).tiles[0]
  assert.ok(rotated.farm!.plots.every((p, i) => p.soil > continuous.farm!.plots[i].soil))
  const resting = step(field({ cropping: 'FALLOW' })).tiles[0]
  const e = resting.economy!
  assert.equal(e.ledger.farm, q((e.area * 2) / 3))
  assert.ok(e.ledger.idle > 0)
  assert.deepEqual(
    e.households.map((h) => h.title),
    w.tiles[0].economy!.households.map((h) => h.title),
  )
})

test('choosing and crossing lines requires a paid season of testing with the actual parents', () => {
  for (const mode of ['SELECT', 'CROSS'] as const) {
    const pending = simulate(field({ breeding: mode }), 12)
    const a = pending.tiles[0].farm!,
      sample = a.trial!.line
    assert.equal(new Set(sample.parents).size, mode === 'SELECT' ? 1 : 2)
    assert.ok(!a.lines.some((l) => l.id === sample.id))
    const active = step(pending).tiles[0].farm!
    assert.equal(active.plots.filter((p) => p.variety === sample.id).length, 1)
    assert.equal(active.trial!.line.stock, active.plots[active.trial!.plot].saved)
    const end = simulate(pending, 12)
    const result = JSON.parse(end.events.find((e) => e.kind === 'cropReview')!.detail)
    assert.ok(result.baseline > 0)
    const f = end.tiles[0].farm!
    assert.equal(
      f.lines.some((l) => l.id === sample.id),
      result.accepted,
    )
    const planted = new Set(f.plots.map((p) => p.variety))
    for (const id of f.trial?.line.parents ?? []) assert.ok(planted.has(id))
  }
  const single = field({ breeding: 'CROSS', cropping: 'ROTATE' })
  const a = single.tiles[0].farm!
  a.stats.retired = a.lines[1].stock
  a.lines[1].stock = 0
  assert.equal(simulate(single, 12).tiles[0].farm!.trial, undefined)
})

test('water is paid up front, cannot be applied twice and cannot help during a mild season', () => {
  const s = field({ irrigation: 'CANAL' })
  s.climate = 'drought'
  const irrigated = simulate(s, 12)
  const f = irrigated.tiles[0].farm!
  assert.equal(f.stats.manual, 1)
  assert.equal(f.pond!.stock + f.stats.water, f.pond!.supplied)
  const dry = structuredClone(irrigated)
  dry.tiles[0].farm!.coverage = 0
  assert.ok(step(irrigated).tiles[0].book.produced > step(dry).tiles[0].book.produced)
  const empty = simulate(irrigated, 96).tiles[0].farm!
  assert.equal(empty.pond!.stock, 0)
  assert.equal(empty.coverage, 0)
  dry.climate = irrigated.climate = 'mild'
  assert.equal(step(irrigated).tiles[0].book.produced, step(dry).tiles[0].book.produced)
})

test('pumping uses one working machine and its drive water from the shared workshop', () => {
  const s = field({ irrigation: 'POWER' }, true)
  s.climate = 'drought'
  const a = s.tiles[0].workshop!
  clue(a, 'WHEEL', 'water-lift')!.successes = 2
  a.stock.WHEEL = a.supplied.WHEEL = 12
  const t = simulate(s, 12).tiles[0]
  assert.equal(t.workshop!.used.WHEEL, 1)
  assert.equal(t.workshop!.used.water, 4)
  assert.equal(t.farm!.stats.powered, 1)
  assert.equal(t.farm!.stats.water, 2)
  assert.equal(t.farm!.stats.manual, 0)
  s.tiles[0].local.workshop = s.tiles[0].goal.workshop = 'CLOSED'
  const blocked = simulate(s, 12).tiles[0]
  assert.equal(blocked.farm!.coverage, 0)
  assert.equal(blocked.workshop!.used.WHEEL, 0)
})

test('midseason policy changes wait for sowing, and released mandates do not remove a crop', () => {
  const s = field()
  const ordered = step(simulate(s, 3), [
    { kind: 'policy', nation: 0, patch: { cropping: 'FALLOW', breeding: 'SELECT' } },
  ])
  const delivered = simulate(ordered, 11)
  assert.equal(delivered.tiles[0].local.cropping, 'FALLOW')
  assert.equal(delivered.tiles[0].farm!.mode, 'MONO')
  const planted = simulate(delivered, 10)
  assert.ok(planted.tiles[0].farm!.plots.some((p) => p.crop === 'FALLOW'))
  const released = step(planted, [
    { kind: 'policy', nation: 0, patch: { cropping: 'AUTO', breeding: 'AUTO' } },
  ])
  assert.equal(released.tiles[0].farm!.mode, 'FALLOW')
  assert.equal(simulate(released, 11).tiles[0].farm!.mode, 'MONO')
  assert.equal(
    step(createWorld({ single: true }), [{ kind: 'policy', nation: 0, patch: { irrigation: 'CANAL' } }])
      .nations[0].spent,
    0,
  )
})

test('autonomous crop trials leave a lineage, and replay preserves midseason seed and water balances', () => {
  const start = createWorld({ seed: 42 })
  const whole = simulate(start, 600)
  const saved = JSON.parse(JSON.stringify(simulate(start, 257)))
  const stats = whole.tiles.map((t) => t.farm!.stats)
  for (const key of ['adopted', 'rejected', 'powered', 'manual', 'selections', 'crosses', 'pulses'] as const)
    assert.ok(
      stats.some((s) => s[key] > 0),
      key,
    )
  assert.ok(whole.nations.every((n) => n.spent === 0))
  assert.equal(digest(simulate(saved, 343)), digest(whole))
})

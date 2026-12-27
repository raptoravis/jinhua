import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorld } from '../src/map/world.ts'
import { affiliation, allocate, evolve, inherit, settle, support } from '../src/sim/families.ts'
import { mean, q, sum } from '../src/sim/model.ts'
import { simulate, step } from '../src/sim/engine.ts'

const children = [
  { rank: 0, male: false, legitimate: true },
  { rank: 1, male: true, legitimate: true },
  { rank: 2, male: true, legitimate: false },
]
test('eldest by registration, birth order, equal and fallback with no eligible son', () => {
  assert.deepEqual(inherit(children, 'EQUAL_CHILDREN'), [1, 1, 1])
  assert.deepEqual(inherit(children, 'ELDEST_CHILD'), [3, 0, 0])
  assert.deepEqual(inherit(children, 'LEGITIMATE_ELDEST_SON'), [0, 3, 0])
  assert.deepEqual(
    inherit(
      children.filter((c) => c.rank !== 1),
      'LEGITIMATE_ELDEST_SON',
    ),
    [1, 1],
  )
  assert.deepEqual(
    inherit(
      children.map((c) => ({ ...c, legitimate: false })),
      'LEGITIMATE_ELDEST_SON',
    ),
    [1, 1, 1],
  )
  const h = createWorld().tiles[0].families[0]
  const batch = { ...h, count: 100, children }
  batch.law = { ...h.law, inheritance: 'LEGITIMATE_ELDEST_SON' }
  const survivors = settle(batch, 0.75, 0.8)
  assert.equal(q(sum(survivors.map((x) => x.f + x.m))), 195)
  assert.equal(q(sum(survivors.map((x) => (x.f + x.m) * x.e))), 195)
  assert.deepEqual(settle(batch, 0, 1), [])
  assert.deepEqual(
    settle(batch, 1, 0).map((a) => a.e),
    [1],
  )
})
test('social kinship and biological origin are independent', () => {
  const mother = [1, 0],
    father = [0, 1]
  assert.deepEqual(affiliation(mother, father, 'MATRILINEAL'), mother)
  assert.deepEqual(affiliation(mother, father, 'PATRILINEAL'), father)
  assert.deepEqual(affiliation(mother, father, 'BILATERAL'), [0.5, 0.5])
  assert.deepEqual(mean(mother, father), [0.5, 0.5])
  assert.deepEqual(evolve([0.4, 0.6], [6, 4], [4, 6]), [0.43, 0.57])
  assert.deepEqual(evolve([0.4, 0.6], [0, 0], [0, 0]), [0.4, 0.6])
})
test('fixed descent does not freeze marriage or retroactively change siblings', () => {
  const w = createWorld({ protection: 200 })
  const original = structuredClone(w.tiles[0].families)
  const next = step(w, [{ kind: 'policy', nation: 0, patch: { descent: 'MATRILINEAL' } }])
  const midway = simulate(next, 58)
  assert.deepEqual(midway.tiles[0].families, original)
  const a = step(midway)
  assert.ok(a.tiles[0].families.every((h) => h.law.descent === 'MATRILINEAL'))
  assert.deepEqual(a.tiles[0].culture.descent, w.tiles[0].culture.descent)
  assert.notDeepEqual(a.tiles[0].culture.marriage, w.tiles[0].culture.marriage)
  const b = step(a, [{ kind: 'policy', nation: 0, patch: { descent: 'PATRILINEAL' } }])
  assert.deepEqual(simulate(b, 58).tiles[0].families, a.tiles[0].families)
  assert.ok(simulate(b, 59).tiles[0].families.every((h) => h.law.descent === 'PATRILINEAL'))
})
test('no registration, monogamy and merit unions differ under scarce partners', () => {
  const w = createWorld({ single: true })
  w.tiles[0].m = 500
  const run = (marriage: 'CUSTOMARY_UNION' | 'STANDARD_MONOGAMY' | 'MERIT_POLYGAMY') => {
    const a = structuredClone(w)
    a.tiles[0].local.marriage = marriage
    return simulate(a, 60).tiles[0]
  }
  const informal = run('CUSTOMARY_UNION'),
    formal = run('STANDARD_MONOGAMY')
  assert.ok(informal.families.every((h) => h.children.every((c) => !c.legitimate)))
  assert.ok(formal.families.every((h) => h.children.every((c) => c.legitimate)))
  assert.ok(informal.j > formal.j && run('MERIT_POLYGAMY').j > informal.j)
  assert.deepEqual(allocate(1, [1, 1, 1], [0.5, 2, 0.5]), [1 / 6, 2 / 3, 1 / 6])
  assert.deepEqual(allocate(3, [1, 1, 1], [0.5, 2, 0.5]), [1, 1, 1])
})
test('kin budget and redistribution with equal pooled headcounts', () => {
  const t = createWorld({ single: true }).tiles[0]
  const families = [
    [1, 0],
    [0, 1],
  ].map((clan) => ({ ...t.families[0], clan, count: 25 }))
  const adults = families.map((h, i) => ({ ...t.adults[0], clan: h.clan, e: i ? 1 : 3 }))
  const r = support(families, adults, 0.25)
  assert.deepEqual(r, [0.3125, 0.1875])
  assert.equal(50 * sum(r), 25)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld } from '../src/map/world.ts'
import { digest, simulate, step } from '../src/sim/engine.ts'
import { emptySeason, grain, population, q, SEASON } from '../src/sim/model.ts'
import { faithSeason, unaffiliated } from '../src/civilization/religion.ts'
import { auditWorkshop, clue, workshopSeason } from '../src/civilization/workshop.ts'
import { visit } from '../src/civilization/visit.ts'
import type { Faith, Materials, Method, Workshop } from '../src/civilization/types.ts'

function local() {
  const w = createWorld({ single: true, economy: true, religion: true, technology: true })
  const t = w.tiles[0],
    a = t.workshop!,
    e = t.economy!
  w.tick = 24
  t.history = [emptySeason(), { ...emptySeason(), need: 20, shortage: 10, ticks: 12 }]
  return { w, t, a, e }
}
function tradition(rite: Faith['rite']): Faith {
  return {
    id: 'root',
    symbol: 'ANCESTORS',
    rite,
    omen: 'RELIEF',
    share: 0.2,
    confirmations: 0,
    misses: 0,
    lastGathering: 12,
  }
}
function grant(a: Workshop, stock: Partial<Materials>) {
  Object.assign(a.stock, stock)
  Object.assign(a.supplied, stock)
}
function skilled(a: Workshop, method: Method) {
  const s = clue(a, method, 'first-' + method)!
  s.successes = 2
  s.evidence[0] = { attempts: 2, successes: 2 }
}

test('offerings consume grain, alms move grain, and a symbol cannot change the cost', () => {
  for (const rite of ['OFFERING', 'ALMS', 'RECITAL'] as const) {
    const { w, t, e } = local()
    e.households[2].stores = 1000
    t.faiths = [tradition(rite)]
    e.ledger.ritual = 5
    const g = grain(t),
      p = population(t)
    const other = structuredClone(w)
    other.tiles[0].faiths[0].symbol = 'NATURAL_SIGNS'
    faithSeason(w, t)
    faithSeason(other, other.tiles[0])
    assert.deepEqual(other.tiles[0].economy, e)
    assert.equal(population(t), p)
    assert.equal(t.book.consumed, rite === 'OFFERING' ? 6 : 0)
    assert.equal(e.households[0].stores, rite === 'ALMS' ? 6 : 0)
    assert.equal(q(grain(t) + t.book.consumed), g)
    assert.equal(t.faiths[0].misses, 0)
  }
})

test('failed predictions can produce a new branch with inherited symbols and divided affiliation', () => {
  const { w, t, e } = local()
  w.invent = true
  t.faiths = [tradition('ALMS')]
  e.ledger.ritual = 2
  for (let i = 0; i < 3; i++) {
    w.tick += SEASON
    faithSeason(w, t)
  }
  const [parent, child] = t.faiths
  assert.equal(parent.misses, 2)
  assert.equal(child.parent, parent.id)
  assert.equal(child.symbol, parent.symbol)
  assert.notEqual(child.rite, parent.rite)
  assert.notEqual(child.omen, parent.omen)
  assert.ok(unaffiliated(t) > 0.7)
  t.local.worship = 'PRIVATE'
  w.invent = false
  for (let i = 0; i < 30; i++) {
    w.tick += SEASON
    faithSeason(w, t)
  }
  assert.deepEqual(t.faiths, [])
})

test('a visit carries a tradition or a protocol, never equipment or local proof, with no same-season relay', () => {
  for (const domain of ['faith', 'skill']) {
    const w = createWorld({ unified: true })
    const [a, b, c] = w.tiles
    for (const t of w.tiles) {
      t.near = []
      t.workshop!.remaining = 2
      t.workshop!.stats.labor = 2
    }
    b.near = [a.id]
    c.near = [b.id]
    if (domain === 'faith') a.faiths = [tradition('OFFERING')]
    else skilled(a.workshop!, 'METAL')
    w.contact = false
    visit(w)
    assert.equal(w.events.length, 0)
    w.contact = true
    visit(w)
    assert.equal(c.faiths.length + c.workshop!.skills.length, 0)
    if (domain === 'faith') {
      assert.equal(b.faiths[0].id, 'root')
      assert.ok(b.faiths[0].share < a.faiths[0].share)
    } else {
      const received = b.workshop!.skills[0]
      assert.equal(received.via, a.id)
      assert.equal(received.source, 'first-METAL')
      assert.equal(received.successes, 0)
      assert.equal(b.workshop!.stock.METAL, 0)
      assert.equal(a.workshop!.stats.spent, 1)
      assert.equal(b.workshop!.stats.spent, 1)
    }
  }
})

test('ore, local knowledge and workers are jointly required, and failed attempts consume inputs', () => {
  for (const missing of ['idea', 'ore', 'labor']) {
    const { w, t, e, a } = local()
    if (missing !== 'idea') clue(a, 'METAL', 'lesson')
    if (missing === 'ore') grant(a, { ore: 0 })
    e.ledger.research = missing === 'labor' ? 0 : 15
    workshopSeason(w, t)
    assert.equal(a.stats.trials, 0)
    assert.equal(a.used.ore, 0)
  }
  let failed = false
  for (let seed = 0; seed < 20; seed++) {
    const { w, t, e, a } = local()
    w.seed = seed
    clue(a, 'METAL', 'local')
    e.ledger.research = 12
    workshopSeason(w, t)
    assert.equal(a.used.ore, 2)
    assert.equal(a.stock.METAL, 0)
    assert.ok(a.stats.spent > 0)
    if (a.stats.failures) {
      assert.equal(a.skills[0].last!.success, false)
      failed = true
      break
    }
  }
  assert.ok(failed)
})

test('physical manuals permit a new attempt after skill loss, an archived event alone cannot', () => {
  const { w, t, e, a } = local()
  skilled(a, 'METAL')
  grant(a, { PAPER: 1, INK: 1, METAL: 5 })
  e.ledger.research = 6
  workshopSeason(w, t)
  assert.equal(a.manuals.length, 1)
  assert.equal(a.used.PAPER, 1)
  assert.equal(a.used.INK, 1)
  e.ledger.research = 0
  for (let i = 0; i < 25; i++) {
    w.tick += SEASON
    workshopSeason(w, t)
  }
  assert.equal(a.skills.length, 0)
  assert.equal(a.manuals.length, 1)
  const lost = structuredClone(w)
  lost.tiles[0].workshop!.manuals = []
  lost.civilizationHistory.push({ kind: 'verified', tick: 24, tile: 0, detail: 'first-METAL' })
  for (const state of [w, lost]) {
    state.tick += SEASON
    state.tiles[0].economy!.ledger.research = 12
    workshopSeason(state, state.tiles[0])
  }
  assert.equal(a.skills[0].source, 'first-METAL')
  assert.ok(a.skills[0].successes < 2)
  assert.equal(lost.tiles[0].workshop!.skills.length, 0)
})

test('copying a civil rule needs a surviving source, a free slot and real writing supplies', () => {
  const { w, t, a } = local()
  t.memory.push({ id: 'custom/1', holder: 'council', evidence: 'oral', clause: { op: 'REASSIGN_COMMONS' } })
  const request = { kind: 'record', nation: 0, tile: 0, source: 'custom/1', holder: 'town' } as const
  const shortage = simulate(step(w, [request]), 11)
  assert.ok(shortage.events.some((e) => e.kind === 'reject'))
  assert.equal(shortage.tiles[0].memory.filter((m) => m.evidence === 'record').length, 0)
  grant(a, { PAPER: 1, INK: 1 })
  const submitted = step(w, [request, request])
  assert.equal(submitted.events.filter((e) => e.kind === 'reject').length, 1)
  const active = simulate(submitted, 11).tiles[0]
  assert.ok(active.memory.some((m) => m.evidence === 'record' && m.holder === 'town'))
  assert.equal(active.workshop!.used.PAPER, 1)
  assert.equal(active.workshop!.used.INK, 1)
  const forgotten = step(submitted, [{ ...request, kind: 'forget', holder: 'council' }])
  const expired = simulate(forgotten, 10).tiles[0]
  assert.equal(expired.memory.length, 0)
  assert.equal(expired.workshop!.stock.PAPER, 1)
})

test('recital preserves one local tradition and never resurrects a missing skill', () => {
  const { w, t, e, a } = local()
  skilled(a, 'PAPER')
  a.skills[0].age = 24
  e.ledger.ritual = 2
  t.faiths = [tradition('RECITAL')]
  const noGathering = structuredClone(w)
  const other = noGathering.tiles[0]
  other.local.worship = 'PRIVATE'
  for (const state of [w, noGathering]) {
    const tile = state.tiles[0]
    faithSeason(state, tile)
    workshopSeason(state, tile)
  }
  assert.equal(a.skills.length, 1)
  assert.equal(other.workshop!.skills.length, 0)
  other.local.worship = 'PUBLIC'
  noGathering.tick += SEASON
  faithSeason(noGathering, other)
  assert.equal(other.workshop!.skills.length, 0)
})

test('preexisting machinery alone cannot replace a missing operator, and the steam route consumes fuel', () => {
  for (const operator of [false, true]) {
    const { w, t, e, a } = local()
    if (operator) skilled(a, 'STEAM')
    grant(a, { STEAM: 2 })
    w.climate = 'drought'
    e.ledger.research = 2
    workshopSeason(w, t)
    assert.equal(a.irrigated, operator)
    assert.equal(a.used.STEAM, Number(operator))
    assert.equal(a.used.wood, Number(operator))
  }
})

test('power cannot be double spent, and a device without a drive cannot run a forecast', () => {
  for (const drive of [false, true]) {
    const { w, t, a, e } = local()
    for (const m of ['GENERATOR', 'WHEEL', 'COMPUTE'] as const) skilled(a, m)
    grant(a, { GENERATOR: 10, WHEEL: drive ? 1 : 0, COMPUTE: 10, wood: 0 })
    a.samples = Array(10).fill(true)
    e.ledger.research = 2
    workshopSeason(w, t)
    assert.equal(a.stats.generated, Number(drive))
    assert.equal(a.used.COMPUTE, Number(drive))
    assert.equal(a.used.WHEEL, Number(drive))
    assert.equal(a.forecast, drive ? true : undefined)
    assert.equal(a.irrigated, false)
    auditWorkshop(a)
  }
})

test('powered irrigation only helps the following season and consumes actual water and equipment', () => {
  const { w, t, a, e } = local()
  w.climate = 'drought'
  skilled(a, 'WHEEL')
  grant(a, { WHEEL: 12 })
  e.ledger.research = 2
  workshopSeason(w, t)
  assert.equal(a.irrigated, true)
  assert.equal(a.used.water, 4)
  assert.equal(a.used.WHEEL, 1)
  const dry = structuredClone(w)
  dry.tiles[0].workshop!.irrigated = false
  assert.ok(step(w).tiles[0].book.produced > step(dry).tiles[0].book.produced)
  e.ledger.research = 0
  w.tick += SEASON
  workshopSeason(w, t)
  assert.equal(a.irrigated, false)
})

test('a government can suspend gatherings and workshop labor but cannot prescribe a faith or a discovery', () => {
  const { w, t } = local()
  t.faiths = [tradition('RECITAL')]
  w.invent = true
  const ordered = step(w, [{ kind: 'policy', nation: 0, patch: { workshop: 'CLOSED', worship: 'PRIVATE' } }])
  assert.equal(ordered.tiles[0].local.workshop, undefined)
  assert.equal(ordered.nations[0].spent, 44)
  const end = simulate(ordered, 11)
  assert.equal(end.tiles[0].local.workshop, 'CLOSED')
  assert.equal(end.tiles[0].faiths[0].id, 'root')
  assert.equal(end.tiles[0].economy!.ledger.research, 0)
  assert.equal(end.tiles[0].economy!.ledger.ritual, 0)
  assert.equal(end.tiles[0].workshop!.stats.trials, 0)
  const reopened = simulate(
    step(end, [{ kind: 'policy', nation: 0, patch: { workshop: 'AUTO', worship: 'AUTO' } }]),
    11,
  )
  assert.ok(reopened.tiles[0].economy!.ledger.research > 0)
  assert.ok(reopened.tiles[0].economy!.ledger.ritual > 0)
})

test('no orders or presets needed for autonomous branches, technical exchange, writing and power across a restart', () => {
  const start = createWorld({ seed: 42 })
  const whole = simulate(start, 1200)
  const log = new Set(whole.civilizationHistory.map((e) => e.kind))
  for (const name of [
    'faithFounded',
    'faithSpread',
    'schism',
    'verified',
    'taught',
    'skillLost',
    'recovered',
  ])
    assert.ok(log.has(name), name)
  assert.ok(whole.tiles.some((t) => t.workshop!.stats.printed > 0))
  assert.ok(whole.tiles.some((t) => t.workshop!.stats.forecasts > 0))
  assert.ok(whole.nations.every((n) => n.spent === 0))
  const checkpoint = JSON.parse(JSON.stringify(simulate(start, 599)))
  assert.equal(digest(simulate(checkpoint, 601)), digest(whole))
})

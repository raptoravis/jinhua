import { test } from 'node:test'
import assert from 'node:assert/strict'
import { begin, view } from '../chronicle.ts'
import { Campaigns } from '../campaigns.ts'
import { legislate, modules } from '../laws.ts'
import type { Tile, World } from '../../shared/src/sim/model.ts'
import { draw, grain, population } from '../../shared/src/sim/model.ts'
import { activate, validCode } from '../../shared/src/sim/statutes.ts'
import { initialize, auditTreasury } from '../../shared/src/sim/treasury.ts'
import { openMarket, clearMarkets, exchangePayment } from '../../shared/src/sim/bank.ts'
import { step } from '../../shared/src/sim/engine.ts'
import { migrate } from '../../shared/src/sim/community.ts'
import { civilSeason, deferred, expireStays } from '../../shared/src/sim/registry.ts'
import { resetAdministration } from '../../shared/src/sim/jurisdiction.ts'
import { agreed, fulfill, safePassage } from '../../shared/src/sim/accord.ts'
import { closed, commerce, negotiateBorders } from '../../shared/src/sim/diplomacy.ts'
import { shipping, sail } from '../../shared/src/sim/shipping.ts'
import {
  factory,
  receive,
  auditFactory,
  fabricationSeason,
} from '../../shared/src/civilization/fabrication.ts'
import { plant } from '../../shared/src/civilization/foundry.ts'
import { school, languageSeason, trainText, decode, counsel } from '../../shared/src/civilization/academy.ts'
import { clue, auditWorkshop } from '../../shared/src/civilization/workshop.ts'

function enact(w: World, t: Tile, s: string) {
  const r = legislate(w, w.nations[t.owner], s)
  assert.deepEqual(r.issues, [], s)
  assert.equal(r.remaining, '', s)
  assert.ok(r.code && validCode(w, t.owner, r.code), s)
  t.local.code = r.code
  activate(w, t)
  initialize(w, t)
}
function desk(t: Tile) {
  const a = t.workshop!
  a.remaining = a.stats.labor = 60
  a.stock.PAPER = a.supplied.PAPER = 20
  a.stock.INK = a.supplied.INK = 20
  return a
}

test('paired offers invert cargo, pay once and compensate a missed delivery only when one side defaults', () => {
  const game = begin(42),
    w = game.world
  w.rulers = [0, 1]
  w.tick = 13
  enact(w, w.tiles[0], '与燕国签订《通商约》：约期3季，每季以木材2份换矿石1份，违约赔粮10份')
  negotiateBorders(w)
  const reply = view(game, 1, []).states.find((n) => n.id === 0)?.reply
  assert.equal(reply, '3季，每季以矿石1份换木材2份，违约赔粮10份')
  assert.equal(view(game, 2, []).states.find((n) => n.id === 0)?.reply, undefined)
  enact(w, w.tiles[3], '与越国签订《回信》：约期3季，每季以木材2份换矿石1份，违约赔粮10份')
  negotiateBorders(w)
  assert.ok(!agreed(w, 0, 1, '互市'))
  enact(w, w.tiles[3], '与越国签订《复约》：约期' + reply)
  negotiateBorders(w)
  assert.ok(agreed(w, 0, 1, '互市'))
  const b = w.tiles[2],
    s = w.tiles[1]
  const a = s.workshop!,
    other = b.workshop!
  const before = structuredClone([a.stock, other.stock])
  w.tick = 24
  fulfill(w, new Set(), closed)
  fulfill(w, new Set(), closed)
  assert.deepEqual(
    [a.stock.wood, other.stock.wood, a.stock.ore, other.stock.ore],
    [before[0].wood - 2, before[1].wood + 2, before[0].ore + 1, before[1].ore - 1],
  )
  const cash = grain(s),
    money = grain(b),
    wood = a.stock.wood
  other.used.ore += other.stock.ore
  other.stock.ore = 0
  w.tick = 36
  fulfill(w, new Set(), closed)
  assert.equal(grain(s), cash + 10)
  assert.equal(grain(b), money - 10)
  assert.equal(a.stock.wood, wood)
  for (const z of [a, other]) auditWorkshop(z)
})

test('losing a border suspends trade without renewing a pact, even if it expires while disconnected', () => {
  for (const reopen of [37, 61]) {
    const { world: w } = begin(42)
    w.rulers = [0, 1]
    w.tick = 13
    enact(w, w.tiles[0], '与燕国签订《通商约》：约期3季，每季以木材2份换矿石1份')
    enact(w, w.tiles[3], '与越国签订《回约》：约期3季，每季以矿石1份换木材2份')
    negotiateBorders(w)
    const a = w.tiles[1],
      b = w.tiles[2]
    const near = [a.near, b.near]
    a.near = a.near.filter((i) => i !== b.id)
    b.near = b.near.filter((i) => i !== a.id)
    w.tick = 25
    negotiateBorders(w)
    assert.equal(agreed(w, 0, 1, '互市'), false)
    assert.equal(w.league!.pacts!['0-1'].until, 49)
    ;[a.near, b.near] = near
    w.tick = reopen
    negotiateBorders(w)
    assert.equal(agreed(w, 0, 1, '互市'), reopen < 49)
    assert.equal(w.league!.pacts!['0-1'].until, 49)
    w.tick = Math.max(49, reopen)
    negotiateBorders(w)
    const before = a.workshop!.stock.wood
    fulfill(w, new Set(), closed)
    assert.equal(a.workshop!.stock.wood, before)
    assert.ok(w.league!.pacts!['0-1'].ended)
  }
})

test('matching maritime offers suspend blockades for the agreed term only', () => {
  const { world: w } = begin(42)
  const seller = w.tiles[0],
    buyer = w.tiles[3],
    patrol = w.tiles[4]
  patrol.owner = 2
  w.rulers = [0, 1, 2]
  w.tick = 13
  enact(w, seller, '远洋通商1船，每份8粮卖出矿石，保障航运1季')
  enact(w, buyer, '远洋通商1船，每份12粮买入矿石')
  enact(w, patrol, '海上封锁40%，保障航运2季')
  enact(w, w.tiles[8], '向越国宣战')
  negotiateBorders(w)
  assert.ok(!safePassage(w, seller, patrol))
  const a = desk(seller)
  clue(a, 'COMPASS', 'test')!.successes = 2
  a.stock.COMPASS = a.supplied.COMPASS = 1
  patrol.lastGarrison = 1000
  w.tick = 24
  while (
    draw(w.seed, w.tick, seller.id, buyer.id, 760) < 0.1 ||
    draw(w.seed, w.tick, seller.id, buyer.id, 760) > 0.7
  )
    w.seed++
  shipping(w)
  assert.equal(w.voyages?.length, 1)
  w.tick = 37
  enact(w, patrol, '海上封锁40%，保障航运1季')
  negotiateBorders(w)
  assert.ok(safePassage(w, seller, patrol))
  assert.ok(!safePassage(w, seller, buyer))
  const expired = structuredClone(w)
  const stock = buyer.workshop!.stock.ore
  w.tick = 48
  shipping(w)
  assert.equal(buyer.workshop!.stock.ore, stock + 3)
  expired.tick = 49
  negotiateBorders(expired)
  assert.ok(!safePassage(expired, expired.tiles[0], expired.tiles[4]))
  expired.tick = 61
  negotiateBorders(expired)
  shipping(expired)
  assert.equal(expired.tiles[3].workshop!.stock.ore, stock)
  assert.equal(expired.tiles[3].escrow, 0)
})

test('review charges points, rejects circular designs and incompatible output quantities', async (t) => {
  const g = new Campaigns(':memory:')
  t.after(() => g.dispose())
  const { room, token } = g.join('', 0, 'fast', 42)
  const parts = modules
    .find((m) => m[0] === '造物与零件')!
    .slice(1, 4)
    .join('。')
  const accepted = await g.review(room, token, parts)
  assert.ok(accepted.id && accepted.cost > 0)
  for (const raw of [
    '制法《甲》：乙1份+木材1份经锻压产出1份。制法《乙》：甲1份+木材1份经锻压产出1份',
    '制法《合金》：金属1份+木材1份经锻压产出3份',
    '造器《无限》：木材1份+金属1份，以电力驱动发电',
    '与燕国签订《假约》：约期3季，互市',
    '与燕国签订《假约》：约期3季，每季以公粮10份换公粮3份，违约赔粮2份',
  ])
    assert.ok(!(await g.review(room, token, raw)).id, raw)
  assert.equal(g.read(room, token).me?.points, 100)
})

test('two paid trials for parts, then equipment consumes the actual local stock', () => {
  const { world: w } = begin(42)
  w.tick = 12
  const t = w.tiles[0],
    a = desk(t)
  t.plant = plant()
  t.plant.graduates = 12
  enact(w, t, '制法《铜丝》：金属2份+木材1份经锻压产出2份。造器《风电机》：铜丝1份+金属1份，以风力驱动发电')
  a.stock.METAL = a.supplied.METAL = 15
  clue(a, 'METAL', 'test')!.successes = 2
  while ([1, 2, 3, 4].some((trial, i) => draw(w.seed, 12 * (i + 1), t.id, trial, 1881) > 0.97)) w.seed++
  fabricationSeason(w, t)
  assert.equal(t.factory?.inventory.length, 0)
  assert.equal(a.used.METAL, 2)
  for (let i = 2; i <= 8; i++) {
    w.tick = 12 * i
    fabricationSeason(w, t)
  }
  const item = t.factory!.inventory[0]
  assert.ok(item.created >= 2 && item.spent >= 2)
  assert.ok(t.factory!.plans[1].success >= 2)
  auditFactory(t)
  auditWorkshop(a)
})

test('cross-border components preserve quality, money and ownership of the delivered units', () => {
  const state = begin(42),
    w = state.world
  w.tick = 13
  w.rulers = [0, 1]
  const a = w.tiles[1],
    b = w.tiles[2]
  enact(w, a, '每份8粮卖出《丝线》')
  enact(w, b, '每份10粮买入《丝线》')
  a.factory = factory()
  receive(a.factory, '丝线', [5, 7, 4, 3], 2, true)
  const total = grain(a) + grain(b),
    old = grain(b)
  commerce(w)
  assert.equal(a.factory.inventory[0].count, 0)
  assert.equal(b.factory?.inventory[0].count, 2)
  assert.deepEqual(b.factory?.inventory[0].properties, [5, 7, 4, 3])
  assert.equal(grain(b), old - 16)
  commerce(w)
  assert.equal(grain(a) + grain(b), total)
  assert.equal(grain(b), old - 16)
  auditFactory(a)
  auditFactory(b)
  assert.ok(!('works' in view(state, 1, []).map[1]))
})

test('tax stay protects existing arrears without erasing them, and a transferred court drops its mandate', () => {
  const state = begin(42),
    w = state.world
  w.tick = 12
  w.climate = 'drought'
  const t = w.tiles[0],
    a = desk(t)
  enact(w, t, '开设法庭2席，灾年缓征2季，编修族谱3户')
  const h = t.economy!.households[0]
  h.arrears = 15
  const residents = population(t)
  civilSeason(w, t)
  assert.equal(deferred(t, 0), 15)
  assert.equal(h.arrears, 15)
  assert.equal(population(t), residents)
  const k = t.registry!.registered
  assert.ok(k > 0)
  assert.ok(a.used.PAPER >= 2)
  assert.ok(!('registry' in view(state, 1, []).map[0]))
  w.tick = 24
  civilSeason(w, t)
  assert.equal(t.registry!.registered, k)
  assert.equal(t.registry!.cases.length, 1)
  expireStays(t, 36)
  assert.equal(deferred(t, 0), 15)
  expireStays(t, 37)
  assert.equal(deferred(t, 0), 0)
  w.tick = 48
  civilSeason(w, t)
  assert.equal(deferred(t, 0), 15)
  resetAdministration(w, t, 'conquest')
  assert.equal(deferred(t, 0), 0)
  assert.equal(t.registry!.registered, k)
  auditWorkshop(a)
})

test('a named migrant remains a single resident, carries no former office and keeps a dated entry', () => {
  const { world: w } = begin(9)
  w.tick = 72
  const s = w.tiles[1],
    b = w.tiles[2]
  s.history = [{ ...s.season, attacked: 1, need: 100 }]
  desk(s)
  enact(w, s, '编修族谱2户')
  civilSeason(w, s)
  const resident = s.registry!.people[0]
  const sex = resident.sex === '男' ? 'm' : 'f'
  resident.settled = 60
  resident.officeUntil = 120
  s.registry!.office = resident.id
  const group = s.adults.find((g) => g[sex] >= 1)!
  group.representatives = { [sex]: resident.id }
  enact(w, b, '接纳难民，允许保留信仰')
  const before = population(s) + population(b)
  migrate(w)
  assert.equal(s.registry!.office, undefined)
  assert.equal(group.representatives?.[sex], undefined)
  assert.equal(resident.moved, b.id)
  const arrived = b.registry!.people.find((p) => p.id === resident.id)!
  assert.equal(arrived.from, s.id)
  assert.equal(arrived.arrived, w.tick)
  assert.equal(arrived.officeUntil, undefined)
  assert.equal(arrived.moved, undefined)
  assert.equal(before, population(s) + population(b))
})

test('partial evacuation cannot duplicate a named representative in another household', () => {
  const { world: w } = begin(13)
  const t = w.tiles[0]
  t.families[0].enrolled = 'local-family'
  t.adults[0].representatives = { m: 'local-adult' }
  const moved = step(w, [{ kind: 'evacuate', nation: 0, from: 0, to: 1 }])
  assert.ok(moved.tiles[1].book.arrivals > 0)
  assert.ok(!moved.tiles[1].adults.some((x) => x.representatives?.m === 'local-adult'))
  assert.ok(!moved.tiles[1].families.some((x) => x.enrolled === 'local-family'))
  assert.equal(moved.tiles[0].adults[0].representatives?.m, 'local-adult')
})

test('issuer-specific currency is actually redeemed and respects trade restrictions', () => {
  const { world: w } = begin(42)
  w.tick = 13
  const a = w.tiles[1],
    b = w.tiles[2]
  for (const t of [a, b]) {
    enact(w, t, '接受外币30%，汇率浮动20%')
    t.coins!.minted = t.coins!.treasury = 240
  }
  const x = a.coins!,
    y = b.coins!
  x.exchange!.rate = 0.5
  y.exchange!.rate = 1
  assert.ok(!exchangePayment(a, b, 50))
  assert.ok(exchangePayment(a, b, 12))
  assert.equal(x.treasury, 216)
  assert.equal(y.exchange!.reserves[a.id], 24)
  assert.equal(y.treasury, 240)
  const before = grain(a),
    balance = grain(b)
  w.contact = false
  clearMarkets(w, closed)
  assert.equal(y.exchange!.reserves[a.id], 24)
  w.contact = true
  clearMarkets(w, closed)
  assert.equal(y.exchange!.reserves[a.id], 0)
  assert.equal(x.treasury, 240)
  assert.equal(grain(a), before - 12)
  assert.equal(grain(b), balance + 12)
  w.tick = 25
  openMarket(w, a)
  assert.ok(x.exchange!.rate >= 0.4 && x.exchange!.rate <= 0.6)
  auditTreasury(a)
  auditTreasury(b)
})

test('voyages advance at most once per tick, settle once after traversing the course', () => {
  const { world: w } = begin(42)
  w.tick = 24
  const s = w.tiles[0],
    b = w.tiles[3],
    a = desk(s)
  w.atlas = begin(7, 64).world.atlas
  enact(w, s, '远洋通商1船，每份8粮卖出矿石')
  enact(w, b, '远洋通商1船，每份12粮买入矿石')
  clue(a, 'COMPASS', 'test')!.successes = 2
  a.stock.COMPASS = a.supplied.COMPASS = 1
  while (draw(w.seed, w.tick, s.id, b.id, 760) < 0.05) w.seed++
  const start = b.workshop!.stock.ore
  shipping(w)
  const c = w.voyages![0].course!
  assert.equal(c.sailed, 0)
  for (let i = 0; i < 400 && c.sailed < c.distance; i++) {
    w.tick++
    sail(w)
    const last: number = c.sailed
    sail(w)
    assert.equal(c.sailed, last)
    assert.equal(b.workshop!.stock.ore, start)
  }
  assert.equal(c.sailed, c.distance)
  shipping(w)
  shipping(w)
  assert.equal(b.workshop!.stock.ore, start + 3)
  assert.equal(b.escrow, 0)
  assert.equal(w.voyages?.length, 0)
  auditWorkshop(a)
  auditWorkshop(b.workshop!)
})

test('training changes learned probabilities on the frozen decoder, emits only witnessed actions and requires working equipment', () => {
  const m = school(42, 0)
  m.examples = Array.from({ length: 12 }, () => ({ word: '兴学', situation: 8, success: true }))
  assert.equal(decode(m, 8)?.word, '兴学')
  const before = decode(m, 8)!.share
  trainText(m)
  const loss = m.loss
  trainText(m)
  assert.ok(loss > m.loss && before < decode(m, 8)!.share)
  const { world: w } = begin(42)
  w.tick = 96
  const t = w.tiles[0],
    a = desk(t)
  enact(w, t, '训练文策模型1轮')
  t.plant = plant()
  const p = t.plant
  p.academy = m
  p.graduates = 2
  p.software = 2
  p.chips = 3
  a.stock.COMPUTE = a.supplied.COMPUTE = 4
  clue(a, 'COMPUTE', 'test')!.successes = 2
  languageSeason(w, t)
  assert.equal(m.rounds, 2)
  assert.equal(a.stock.COMPUTE, 4)
  p.energy.made = p.grid = 3
  w.tick += 12
  languageSeason(w, t)
  assert.equal(p.grid, 0)
  assert.equal(p.energy.spent, 3)
  assert.equal(a.stock.COMPUTE, 2)
  assert.equal(m.rounds, 3)
  assert.equal(counsel(m)?.memo?.policy, '开办学堂1班')
  assert.ok(!('input' in counsel(m)!))
  const memo = structuredClone(m.memo)
  w.tick += 12
  languageSeason(w, t)
  assert.deepEqual(m.memo, memo)
  auditWorkshop(a)
})

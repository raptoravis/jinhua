import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Campaigns } from '../campaigns.ts'
import { begin, view, advance } from '../chronicle.ts'
import { blueprints, legislate, places } from '../laws.ts'
import { has, portion, treaty, activate } from '../../shared/src/sim/statutes.ts'
import { commerce, negotiateBorders } from '../../shared/src/sim/diplomacy.ts'
import { migrate, migrantShare, expireTerms, societies } from '../../shared/src/sim/community.ts'
import { auditWorkshop, clue } from '../../shared/src/civilization/workshop.ts'
import { population, grain, q } from '../../shared/src/sim/model.ts'
import { plan } from '../../shared/src/sim/battle.ts'
import type { World, Tile } from '../../shared/src/sim/model.ts'

function apply(w: World, t: Tile, text: string) {
  const result = legislate(w, w.nations[t.owner], text)
  assert.deepEqual(result.issues, [])
  assert.equal(result.remaining, '')
  t.local.code = result.code
  activate(w, t)
}
test('custom statutes: owned scope, duplicate and incomplete mandates, two triggers and trial expiry', async (t) => {
  const g = new Campaigns(':memory:')
  t.after(() => g.dispose())
  const { room, token } = g.join('', 3, 'fast', 42)
  const review = (text: string) => g.review(room, token, text)
  for (const s of blueprints) assert.ok((await review(s)).id, s)
  for (const s of [
    '在丰泽试行三季《平准》：缺粮时赈济百姓',
    '设立《魔法》：无中生有',
    '《征兵》：遭袭时固守并劫掠',
    '《粮仓》：丰年时储粮两成',
    '向越国宣战',
    '关税75%',
    '与秦国结盟',
  ])
    assert.equal((await review(s)).id, null, s)
  const before = JSON.stringify(g.room(room).state)
  const d = await review('在月泉试行三季《守望》：缺粮且遭袭时开仓五成并停止出征；丰年时储粮两成')
  assert.ok(d.id)
  assert.equal(d.cost, 44)
  assert.ok(d.forecast)
  assert.equal(JSON.stringify(g.room(room).state), before)
  g.confirm(room, token, d.id)
  for (let i = 0; i < 25; i++) g.tick(room)
  const w = g.room(room).state.world
  const a = w.tiles[10]
  assert.equal(portion(a, '储粮'), 20)
  assert.ok(!has(w.tiles[11], '储粮'))
  assert.equal(has(a, '开仓'), false)
  a.history = [{ ...a.season, attacked: 1, shortage: 0 }]
  activate(w, a)
  assert.ok(!has(a, '开仓'))
  a.history[0].shortage = 1
  activate(w, a)
  assert.ok(has(a, '开仓') && has(a, '固守'))
  activate(w, a)
  assert.ok(!has(a, '开仓') && !has(a, '储粮'))
  assert.ok(w.events.some((e) => e.kind === 'statuteEnd'))
})
test('two player consent, deception, reputation and a real declaration change battle targets', async (t) => {
  const g = new Campaigns(':memory:')
  t.after(() => g.dispose())
  const a = g.join('', 0, 'fast', 49)
  const b = g.join(a.room, 1, 'fast')
  const order = async (x: typeof a, text: string) => {
    const d = await g.review(x.room, x.token, text)
    assert.ok(d.id, d.issues.join(' '))
    g.confirm(x.room, x.token, d.id)
  }
  function through(tick: number) {
    const r = g.room(a.room)
    while (r.state.world.tick < tick) g.tick(a.room)
    return r.state.world
  }
  await order(a, '与燕国结盟')
  assert.equal(treaty(through(13), 0, 1), undefined)
  await order(b, '与越国结盟')
  assert.equal(treaty(through(37), 0, 1)?.kind, '同盟')
  const peace = structuredClone(through(61))
  const source = peace.tiles[1]
  source.direction = 2
  source.local.combat = 'BLITZ'
  source.lastAttack = 0
  peace.tiles[2].lastGarrison = 0
  assert.equal(plan(peace)[1].units.length, 1)
  await order(b, '向越国宣战')
  assert.equal(treaty(through(85), 0, 1)?.kind, '交战')
  assert.equal(g.read(a.room, a.token).states.find((s) => s.id === 1)?.trust, -40)
  const w = begin(42).world
  apply(w, w.tiles[0], '对燕国诈和')
  apply(w, w.tiles[3], '与越国停战')
  w.tick = 13
  negotiateBorders(w)
  assert.equal(treaty(w, 0, 1)?.kind, '休战')
  w.tick = 37
  negotiateBorders(w)
  assert.equal(treaty(w, 0, 1)?.kind, '交战')
})
test('autonomous neighbors may answer offers; no replies are invented for a human who is offline', () => {
  const w = begin(2).world
  w.rulers = [0]
  apply(w, w.tiles[0], '与燕国结盟')
  negotiateBorders(w)
  assert.equal(treaty(w, 0, 1)?.kind, '同盟')
  w.rulers.push(1)
  negotiateBorders(w)
  assert.equal(treaty(w, 0, 1), undefined)
})
test('mutual tribute, priced trade, duty and war embargo transfer only existing stocks', () => {
  const w = begin(16).world
  w.rulers = [0, 1, 2, 3]
  w.tick = 24
  const b = w.tiles[1],
    s = w.tiles[2]
  const food = () => grain(s) + grain(b)
  const before = food(),
    initial = b.free
  apply(w, b, '每份8粮买入木材')
  apply(w, s, '每份8粮卖出木材，关税10%')
  commerce(w)
  assert.equal(b.free, initial)
  apply(w, b, '每份9粮买入木材')
  commerce(w)
  assert.equal(b.free, initial - 27)
  assert.equal(b.workshop!.stock.wood, 13)
  assert.equal(s.workshop!.stock.wood, 7)
  assert.equal(food(), before)
  auditWorkshop(b.workshop!)
  auditWorkshop(s.workshop!)
  apply(w, w.tiles[0], '向燕国臣服')
  apply(w, w.tiles[3], '接受越国臣服')
  negotiateBorders(w)
  assert.equal(treaty(w, 0, 1)?.lord, 1)
  commerce(w)
  assert.ok(w.events.some((e) => e.kind === 'shipment'))
  apply(w, w.tiles[3], '向越国宣战')
  negotiateBorders(w)
  const after = b.free
  commerce(w)
  assert.equal(after, b.free)
})
test('refugees bring skills and lineage, resettlement, service and tax concessions expire separately', () => {
  const w = begin(3).world
  w.tick = 72
  const s = w.tiles[1],
    b = w.tiles[2]
  s.history = [{ ...s.season, attacked: 1, need: 100 }]
  clue(s.workshop!, 'PAPER', 'local')!.successes = 2
  apply(w, b, blueprints[2])
  const populationBefore = q(population(s) + population(b)),
    cost = grain(b)
  migrate(w)
  assert.equal(q(population(s) + population(b)), populationBefore)
  assert.ok(b.ancestry[0] > 0)
  assert.ok(b.book.arrivals > 0)
  assert.equal(cost - grain(b), b.book.arrivals * 2)
  assert.ok(migrantShare(b, 'exempt') > 0 && migrantShare(b, 'service') > 0)
  assert.equal(b.workshop!.skills[0].successes, 0)
  w.tick += 61
  expireTerms(w, b)
  assert.equal(migrantShare(b, 'service'), 0)
  assert.ok(migrantShare(b, 'exempt') > 0)
  w.tick += 120
  expireTerms(w, b)
  assert.equal(b.settlers?.length, 0)
})
test('a local guild composes a technique, paying both input stocks and time; skills remain private', () => {
  const state = begin(42),
    w = state.world,
    t = w.tiles[0],
    a = t.workshop!
  apply(w, t, '扶持行会')
  for (const item of ['PAPER', 'INK'] as const) {
    clue(a, item, item)!.successes = 2
    a.stock[item] = a.supplied[item] = 2
  }
  t.economy!.ledger.civic = 10
  a.remaining = a.stats.labor = 4
  societies(w, t)
  auditWorkshop(a)
  assert.equal(t.technique?.used, 1)
  assert.equal(a.stock.PAPER, 1)
  assert.equal(a.stock.INK, 1)
  assert.equal(a.stats.spent, 2)
  assert.ok('invention' in view(state, 0, []).map[0])
  assert.ok(!('invention' in view(state, 1, []).map[0]))
})
test('Voronoi cells have reciprocal, connected routes, working clocks, readable names and deterministic replay', () => {
  assert.equal(new Set(places).size, 120)
  for (const size of [64, 96, 120] as const) {
    const state = begin(872, size),
      w = state.world
    assert.equal(w.atlas!.length, size)
    const visited = new Set([0])
    for (const id of visited)
      for (const neighbor of w.tiles[id].near) {
        assert.ok(w.tiles[neighbor].near.includes(id))
        visited.add(neighbor)
      }
    assert.equal(visited.size, size)
    assert.equal(w.nations.length, 8)
    for (const n of w.nations) assert.equal(w.tiles[n.capital].owner, n.id)
    const a = advance(state, [])
    assert.equal(JSON.stringify(a), JSON.stringify(advance(JSON.parse(JSON.stringify(state)), [])))
  }
})
test('newcomers may found in unoccupied districts once, with a new ID and a full generation of protection', (t) => {
  const game = new Campaigns(':memory:')
  t.after(() => game.dispose())
  const { room } = game.join('', 0, 'fast', 42, 64)
  const site = game.read(room, '').map.find((s) => s.canFound)!
  game.tick(room)
  const { token } = game.join(room, -1, 'fast', 42, undefined, '', site.id)
  const me = game.read(room, token).me!
  assert.equal(me.protection, 60)
  assert.ok(me.descendants > 0)
  assert.equal(me.capital, site.id)
  assert.throws(() => game.join(room, -1, 'fast', 42, undefined, '', site.id))
  assert.equal(game.read(room, '').map[site.id].owner, me.id)
})
test('grouped battlefield orders recheck jurisdiction, reserve once and keep a cooldown across renames', async (t) => {
  const g = new Campaigns(':memory:')
  t.after(() => g.dispose())
  const { room, token } = g.join('', 0, 'fast', 42)
  const read = async (text: string) => g.review(room, token, text)
  for (const phrase of [
    '公粮低于三成',
    '敌我比超过150%',
    '人口下降',
    '旱灾',
    '遭劫掠',
    '疫病高于60%',
    '驻军低于80%',
  ]) {
    assert.ok((await read('在临川设预案《守城》：' + phrase + '时从沙陵调粮并改为要塞')).id, phrase)
  }
  for (const action of [
    '改为粮仓',
    '动员率增加10个百分点',
    '撤民到临川',
    '改用围城',
    '转攻雁门',
    '占领后自治',
    '从临川调粮',
  ]) {
    const r = await read('在沙陵设预案《边关》：遭劫掠时' + action)
    assert.ok(r.id, action)
  }
  assert.equal((await read('在临川设预案《守城》：旱灾时从云津调粮并改为要塞')).id, null)
  const d = await read(
    '在临川设预案《接济》：公粮低于八成时从沙陵调粮并改为要塞。在沙陵设预案《反向》：公粮低于八成时从临川调粮并增加10个百分点',
  )
  assert.ok(d.id, d.issues.join())
  assert.equal(d.cost, 32)
  g.confirm(room, token, d.id)
  for (let i = 0; i < 3; i++) g.tick(room)
  const copy = structuredClone(g.room(room).state)
  copy.world.tiles[1].owner = 1
  const lost = advance(copy, [])
  assert.equal(lost.world.tiles[0].special?.ROLE, undefined)
  assert.ok(!lost.world.events.some((e) => e.kind === 'transfer'))
  g.tick(room)
  const at4 = g.room(room).state.world
  assert.equal(at4.events.filter((e) => e.kind === 'transfer').length, 1)
  assert.ok(at4.tiles[0].special?.ROLE)
  assert.equal(at4.tiles[0].cooldowns?.SUPPLY, 16)
  assert.equal(at4.tiles[1].special?.RATE, undefined)
  for (let i = 4; i < 6; i++) g.tick(room)
  const replace = await read(
    '撤销预案《接济》。在临川设预案《换名》：公粮低于八成时从沙陵调粮并改为要塞。撤销预案《反向》',
  )
  assert.ok(replace.id, replace.issues.join())
  g.confirm(room, token, replace.id)
  for (let i = 6; i < 15; i++) {
    g.tick(room)
    assert.ok(!g.room(room).state.world.events.some((e) => e.kind === 'executePlan' && e.detail === '换名'))
  }
  g.tick(room)
  assert.ok(g.room(room).state.world.events.some((e) => e.kind === 'executePlan' && e.detail === '换名'))
})
test('only opted-in worlds are discoverable, and a returned lobby has no seat credentials', (t) => {
  const g = new Campaigns(':memory:')
  t.after(() => g.dispose())
  g.join('', 0, 'fast', 1)
  const listed = g.join('', 0, 'fast', 1, 64, '', undefined, true)
  assert.equal(g.lobby().length, 1)
  assert.equal(g.lobby()[0].id, listed.room)
  assert.equal(g.lobby()[0].players, 1)
  assert.ok(!JSON.stringify(g.lobby()).includes(listed.token))
})
test('the refugee charter parses all six obligations and some migrants can decline the oath', async (t) => {
  const g = new Campaigns(':memory:')
  t.after(() => g.dispose())
  const { room, token } = g.join('', 0, 'fast', 7)
  const draft = await g.review(
    room,
    token,
    '允许外国难民定居，前三代免税，但必须服役五年。允许保留原有宗教，只要宣誓效忠国家。优先引进掌握先进技术的工匠。',
  )
  assert.equal(draft.cost, 80)
  const w = g.room(room).state.world
  const b = w.tiles[1],
    a = w.tiles[2]
  a.history = [{ ...a.season, attacked: 1 }]
  const without = structuredClone(w)
  apply(without, without.tiles[1], '接纳难民')
  migrate(without)
  apply(w, b, '接纳难民，要求宣誓效忠')
  migrate(w)
  assert.ok(b.book.arrivals > 0 && b.book.arrivals < without.tiles[1].book.arrivals)
  assert.equal(b.book.arrivals, a.book.departures)
})
test('militia and guild coexist without using the same hours twice', () => {
  let state = begin(9)
  const w = state.world,
    t = w.tiles[0]
  const code = legislate(w, w.nations[0], '推广保甲，扶持行会').code
  t.local.code = code
  for (let i = 0; i < 24; i++) state = advance(state, [])
  const at = state.world.tiles[0]
  assert.ok(at.watch?.work && at.circle?.work)
  assert.ok(q(at.watch.work + at.circle.work) <= at.economy!.ledger.civic)
})

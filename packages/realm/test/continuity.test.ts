import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Accounts } from '../accounts.ts'
import { Campaigns } from '../campaigns.ts'
import { createApp } from '../server.ts'
import { advance, begin } from '../chronicle.ts'
import { legislate, modules } from '../laws.ts'
import { activate, has } from '../../shared/src/sim/statutes.ts'
import {
  auditTreasury,
  commute,
  finishFinance,
  initialize,
  laborMarket,
  held,
  successionRights,
} from '../../shared/src/sim/treasury.ts'
import { grain, population, draw, emptySeason } from '../../shared/src/sim/model.ts'
import { industrialSeason, networkSeason, plant } from '../../shared/src/civilization/foundry.ts'
import { auditWorkshop, clue } from '../../shared/src/civilization/workshop.ts'
import { availableGuard, shipping, settleCoins } from '../../shared/src/sim/shipping.ts'
import { negotiateBorders, commerce } from '../../shared/src/sim/diplomacy.ts'
import { agreed } from '../../shared/src/sim/accord.ts'
import type { Tile, World } from '../../shared/src/sim/model.ts'

function enact(w: World, t: Tile, s: string) {
  const result = legislate(w, w.nations[t.owner], s)
  assert.deepEqual(result.issues, [], s)
  assert.equal(result.remaining, '', s)
  t.local.code = result.code
  activate(w, t)
  initialize(w, t)
}
test('coin and grain are separate; no commutation produces unpaid labor; reissue and exchange conserve claims', () => {
  const { world: w } = begin(42)
  w.tick = 13
  const a = w.tiles[0],
    b = w.tiles[2]
  enact(w, a, '铸币1批，折役2币，雇工4币，接受外币30%')
  enact(w, b, '铸币1批，接受外币40%')
  for (const zone of [a, b]) {
    const workshop = zone.workshop!
    workshop.remaining = workshop.stats.labor = 7
    finishFinance(w, zone)
    assert.equal(zone.coins!.minted, 0)
    workshop.stock.METAL = workshop.supplied.METAL = 1
    finishFinance(w, zone)
    assert.equal(zone.coins!.minted, 240)
    auditWorkshop(workshop)
  }
  const f = a.coins!
  assert.deepEqual(commute(6, 8, 2, 4, 9), {
    received: 8,
    hired: 2,
    unpaid: 2,
    excused: 4,
    left: 0,
    wages: 8,
  })
  assert.equal(commute(6, 8, 2, 4, 0).left, 8)
  assert.equal(laborMarket(a, 6, 0).service, 0)
  assert.equal(f.account.missed, 6)
  const before = grain(a)
  assert.equal(settleCoins(a, b, 60), true)
  auditTreasury(a)
  auditTreasury(b)
  const supply = f.treasury + f.wallets.reduce((v, n) => v + n, 0)
  enact(w, a, '改币2倍')
  assert.equal(f.unit, 2)
  assert.equal(f.change?.converted, supply)
  assert.equal(grain(a), before)
  auditTreasury(a)
})
test('land rights have holders, limits, service conditions and heirs; staged policy only fires in its interval', () => {
  const { world: w } = begin(4)
  const a = w.tiles[0]
  w.tick = 13
  enact(w, a, '轮值3番，守边授田36亩，女嗣承田2季')
  assert.equal(
    held(a).reduce((x, y) => x + y),
    36,
  )
  const estate = a.coins!.rights[0]
  estate.served = 2
  const heir = a.adults[0]
  successionRights(a, [{ ...heir, f: 20, m: 0, e: 2 }])
  assert.equal(held(a)[2], 36)
  successionRights(a, [{ ...heir, f: 0, m: 20 }])
  assert.equal(a.coins!.rights.length, 0)
  auditTreasury(a)
  enact(w, a, '设立《轮守》：第1至2季固守；第3季劫掠')
  assert.ok(has(a, '固守'))
  activate(w, a)
  activate(w, a)
  assert.ok(has(a, '劫掠') && !has(a, '固守'))
  activate(w, a)
  assert.ok(!has(a, '劫掠'))
})
test('two different names for identical reciprocal terms make one treaty, changed terms never auto-sign', () => {
  const { world: w } = begin(42)
  w.rulers = [0, 1]
  w.tick = 13
  enact(w, w.tiles[0], '与燕国签订《河盟》：约期3季，互不侵犯、互免关税、灾年援粮100份')
  negotiateBorders(w)
  assert.ok(!agreed(w, 0, 1, '互不侵犯'))
  enact(w, w.tiles[3], '与越国签订《谷约》：约期3季，互免关税、互不侵犯、灾年援粮100份')
  negotiateBorders(w)
  assert.ok(agreed(w, 0, 1, '互不侵犯'))
  const b = w.tiles[2]
  b.history = [{ ...emptySeason(), shortage: 10 }]
  const old = b.free
  commerce(w)
  assert.equal(b.free, old + 100)
  w.tick = 49
  negotiateBorders(w)
  assert.ok(!agreed(w, 0, 1, '互免关税'))
  w.tick = 61
  negotiateBorders(w)
  assert.ok(!agreed(w, 0, 1, '互免关税'))
})
test('sea cargo is locked in transit, consumes navigation, and settles once at the receiving port', () => {
  const { world: w } = begin(42)
  w.tick = 24
  const s = w.tiles[0],
    b = w.tiles[3]
  enact(w, s, '远洋通商1船，每份8粮卖出矿石，商队护航20%')
  enact(w, b, '远洋通商1船，每份12粮买入矿石')
  const a = s.workshop!,
    other = b.workshop!
  a.remaining = a.stats.labor = 4
  const ore = a.stock.ore,
    imported = other.stock.ore,
    food = grain(b)
  shipping(w)
  assert.equal(w.voyages?.length ?? 0, 0)
  clue(a, 'COMPASS', 'test')!.successes = 2
  a.stock.COMPASS = a.supplied.COMPASS = 1
  while (draw(w.seed, w.tick, s.id, b.id, 760) < 0.04) w.seed++
  shipping(w)
  assert.equal(w.voyages?.length, 1)
  assert.equal(grain(b), food)
  assert.equal(b.escrow, 24)
  assert.equal(a.stock.ore, ore - 3)
  assert.equal(other.stock.ore, imported)
  assert.ok(availableGuard(s) < 1)
  const atSea = structuredClone(w)
  w.tick = 48
  shipping(w)
  assert.equal(other.stock.ore, imported + 3)
  assert.equal(grain(b), food - 24)
  assert.equal(availableGuard(s), 1)
  auditWorkshop(a)
  auditWorkshop(other)
  atSea.tiles[3].owner = 0
  atSea.tick = 48
  shipping(atSea)
  assert.equal(atSea.tiles[0].workshop!.stock.ore, ore)
  assert.equal(grain(atSea.tiles[3]), food)
})
test('research, power losses, hardware, data, training and inference all consume finite resources', () => {
  const { world: w } = begin(7)
  w.tick = 96
  const t = w.tiles[0],
    a = t.workshop!
  t.plant = plant()
  const p = t.plant
  enact(w, t, '训练模型1轮，调查灾情1组')
  p.graduates = 3
  p.chips = 3
  p.software = 2
  a.remaining = a.stats.labor = 40
  a.stock.COMPUTE = a.supplied.COMPUTE = 8
  clue(a, 'COMPUTE', 'test')!.successes = 2
  p.samples = Array.from({ length: 12 }, (_, i) => [1, 0.6, 0.5, 0.7, 0, 0, i % 2])
  industrialSeason(w, t)
  assert.equal(p.model?.training, undefined)
  p.grid = p.energy.made = 6
  industrialSeason(w, t)
  assert.equal(p.model?.training, 1)
  assert.notEqual(p.forecast, undefined)
  assert.equal(p.energy.spent, 3)
  assert.equal(a.stock.COMPUTE, 6)
  const b = w.tiles[1]
  b.plant = plant()
  p.line = b.plant.line = 2
  p.grid += 5
  p.energy.made += 5
  networkSeason(w)
  assert.equal(p.energy.lost, 1)
  assert.equal(b.plant.grid, 2)
  auditWorkshop(a)
})
test('changing only the use of a named prototype requires new local trials', async (t) => {
  const g = new Campaigns(':memory:')
  t.after(() => g.dispose())
  const { room, token } = g.join('', 0, 'fast', 42)
  for (const use of ['抽水', '修造']) {
    const proposal = await g.review(room, token, '研制《江轮》：水轮+金属用于' + use)
    assert.equal(g.confirm(room, token, proposal.id!).cost, 20)
    for (let i = 0; i < 24; i++) g.tick(room)
    const designs = g.room(room).state.world.tiles[0].plant!.designs
    assert.equal(designs.length, 1)
    assert.equal(designs[0].use, use)
    if (use === '抽水') Object.assign(designs[0], { evidence: 3, trials: 4, uses: 2 })
    else {
      assert.equal(designs[0].evidence, 0)
      assert.equal(designs[0].trials, 0)
      assert.equal(designs[0].uses, 0)
    }
  }
})

test('a player prototype needs compatible methods, labor and a local trial; failure cannot refund components', () => {
  const { world: w } = begin(8)
  const t = w.tiles[0],
    a = t.workshop!
  assert.ok(legislate(w, w.nations[0], '研制《假水车》：纸张+墨用于抽水').issues.length)
  enact(w, t, '研制《新水车》：水轮+金属用于抽水')
  a.remaining = a.stats.labor = 30
  for (const m of ['WHEEL', 'METAL'] as const) {
    a.stock[m] = a.supplied[m] = 3
    clue(a, m, 'proof')!.successes = 2
  }
  while (draw(w.seed, 0, 0, 453) < 0.5) w.seed++
  industrialSeason(w, t)
  assert.equal(t.plant?.designs[0].evidence, 0)
  assert.equal(a.stock.WHEEL, 2)
  assert.equal(t.plant?.failed, 1)
  auditWorkshop(a)
})
test('all policy examples are executable and never change the real world during forecast', async (t) => {
  const game = new Campaigns(':memory:')
  t.after(() => game.dispose())
  const { room, token } = game.join('', 0, 'fast', 42)
  const before = JSON.stringify(game.room(room).state)
  for (const [, ...samples] of modules)
    for (const text of samples) {
      const proposal = await game.review(room, token, text)
      assert.ok(proposal.id, text + ': ' + proposal.issues.join(' '))
    }
  assert.equal(JSON.stringify(game.room(room).state), before)
})
test('recovery code is single use and revokes all previous device sessions', async (t) => {
  const game = new Campaigns(':memory:')
  t.after(() => game.dispose())
  const accounts = new Accounts(game.db)
  const user = await accounts.enter('register', '浣花', 'old-passphrase', '')
  const device = await accounts.enter('login', '浣花', 'old-passphrase', '')
  const proof = accounts.recoveryCode(user.name)
  await accounts.enter('recover', '浣花', 'new-passphrase', '', proof)
  assert.equal(accounts.identify(user.key), '')
  assert.equal(accounts.identify(device.key), '')
  await assert.rejects(accounts.enter('recover', '浣花', 'another-passphrase', '', proof))
  await assert.rejects(accounts.enter('login', '浣花', 'old-passphrase', ''))
  assert.equal((await accounts.enter('login', '浣花', 'new-passphrase', '')).name, user.name)
})
test('the live stream uses a single-use seat ticket, includes only permitted fields and sends ordered deltas', async (t) => {
  const g = new Campaigns(':memory:')
  const { room, token } = g.join('', 0, 'fast', 42)
  const server = createApp(g)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const origin = 'http://127.0.0.1:' + addr.port
  const response = await fetch(origin + '/api/ticket?room=' + room, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: '{}',
  })
  const { ticket } = await response.json()
  const socket = new WebSocket(origin.replace('http', 'ws') + '/api/live', { origin })
  t.after(async () => {
    socket.terminate()
    server.close()
    await once(server, 'close')
    g.dispose()
  })
  await once(socket, 'open')
  socket.send(ticket)
  const snapshot = JSON.parse((await once(socket, 'message'))[0].toString())
  assert.equal(snapshot.snapshot.me.id, 0)
  assert.equal(snapshot.snapshot.map[3].industry, undefined)
  const reuse = new WebSocket(origin.replace('http', 'ws') + '/api/live', { origin })
  await once(reuse, 'open')
  reuse.send(ticket)
  assert.equal((await once(reuse, 'close'))[0], 1008)
  const diff = JSON.parse((await once(socket, 'message'))[0].toString())
  assert.equal(diff.since, snapshot.tick)
  assert.equal(diff.serial, 2)
  assert.equal(diff.delta.changed.find((x: Tile) => x.id === 3)?.budget, undefined)
})
test('a failed clock closes the live stream and invalidates unused tickets before HTTP fallback', async (t) => {
  const game = new Campaigns(':memory:')
  const { room, token } = game.join('', 0, 'fast', 42)
  const server = createApp(game, true, { exerciseInterval: 100 })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.emit('drainWorlds')
    server.close()
    await once(server, 'close')
    game.dispose()
  })
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const origin = 'http://127.0.0.1:' + addr.port
  const headers = { Authorization: 'Bearer ' + token, 'content-type': 'application/json' }
  async function issue() {
    const res = await fetch(origin + '/api/ticket?room=' + room, { method: 'POST', headers, body: '{}' })
    return (await res.json()).ticket
  }
  async function connect(ticket: string) {
    const s = new WebSocket(origin.replace('http', 'ws') + '/api/live', { origin })
    await once(s, 'open')
    s.send(ticket)
    return s
  }
  const socket = await connect(await issue())
  await once(socket, 'message')
  const unused = await issue()
  const ended = once(socket, 'close', { signal: AbortSignal.timeout(5000) })
  const log = t.mock.method(console, 'error', () => {})
  game.db.exec('PRAGMA query_only=ON')
  assert.equal((await ended)[0], 1011)
  assert.deepEqual(log.mock.calls[0].arguments.slice(0, 2), ['世界暂停', room])
  const state = await fetch(origin + '/api/world?room=' + room, { headers })
  assert.equal((await state.json()).paused, true)
  const stale = await connect(unused)
  assert.equal((await once(stale, 'close', { signal: AbortSignal.timeout(5000) }))[0], 1008)
})

test('founders append to the committed tick without overwriting private orders or skipping unread events', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'jinhua-found-'))
  const file = join(dir, 'game.sqlite')
  let game = new Campaigns(file)
  t.after(() => {
    game.dispose()
    rmSync(file)
    rmdirSync(dir)
  })
  const { room, token } = game.join('', 0, 'fast', 42, 64)
  const draft = await game.review(room, token, '固守本土')
  game.confirm(room, token, draft.id!)
  game.tick(room)
  const sites = game.read(room, '').map.filter((x) => x.canFound)
  const read = (player = 0, history = false) =>
    game.journal.open(room, game.room(room).state, player, undefined, undefined, history)
  const before = read()
  assert.ok(before.events.some((e) => e.line.includes('扣除')))
  const first = game.join(room, -1, 'fast', undefined, undefined, 'first', sites[0].id)
  assert.ok(game.journal.acknowledge(room, 0, before.id!))
  const one = read()
  assert.deepEqual(
    one.events.map((e) => e.tile),
    [sites[0].id],
  )
  assert.ok(game.journal.acknowledge(room, 0, one.id!))
  game.join(room, -1, 'fast', undefined, undefined, 'second', sites[1].id)
  assert.deepEqual(
    read().events.map((e) => e.tile),
    [sites[1].id],
  )
  game.tick(room)
  game.dispose()
  game = new Campaigns(file)
  const history = read(0, true).events
  assert.equal(history.filter((e) => e.line.includes('扣除')).length, 1)
  const found = history.filter((e) => e.line.includes('建国'))
  assert.deepEqual(
    found.map((e) => e.tile),
    sites.slice(0, 2).map((s) => s.id),
  )
  assert.ok(found.every((e) => e.tick === 1 && e.public))
  const other = read(game.seat(room, first.token), true).events
  assert.ok(!other.some((e) => e.line.includes('扣除')))
  assert.equal(other.filter((e) => e.line.includes('建国')).length, 2)
})

test('annals freeze page boundaries, acknowledgements are scoped to the seat, and snapshots restore after restart', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'jinhua-history-')),
    file = join(dir, 'history.db')
  let g = new Campaigns(file)
  t.after(() => {
    g.dispose()
    rmSync(file)
    rmdirSync(dir)
  })
  const { room, token } = g.join('', 0, 'fast', 42)
  const prior = g.room(room).state
  const simulated = advance(prior, [])
  for (let i = 0; i < 51; i++)
    simulated.log.push({ tile: 0, tick: 1, line: 'item' + i, kind: 'life', public: false, parties: [0] })
  g.journal.save(room, simulated)
  const part = g.journal.open(room, simulated, 0)
  assert.equal(part.events.length, 36)
  assert.equal(part.hasMore, true)
  assert.equal(g.journal.acknowledge(room, 1, part.id!), false)
  assert.ok(g.journal.acknowledge(room, 0, part.id!))
  const tail = g.journal.open(room, advance(simulated, []), 0, undefined, 1)
  assert.equal(tail.hasMore, false)
  assert.equal(tail.events.length, 15)
  assert.ok(g.journal.acknowledge(room, 0, tail.id!))
  assert.ok(g.journal.acknowledge(room, 0, part.id!))
  assert.equal(g.journal.open(room, simulated, 1).events.length, 0)
  g.dispose()
  g = new Campaigns(file)
  assert.equal(g.seat(room, token), 0)
  assert.equal(g.journal.previous(room, 0).base?.tick, 1)
  const frames = g.journal.frames(room, 0, 1)
  assert.equal(frames[0].tiles[3].pop, undefined)
  assert.equal(frames[0].tiles[0].pop, Math.round(population(prior.world.tiles[0])))
})
test('spontaneous village knowledge records only the observed part of a player statute', async (t) => {
  const game = new Campaigns(':memory:')
  t.after(() => game.dispose())
  const { room, token } = game.join('', 0, 'fast', 42)
  const d = await game.review(
    room,
    token,
    '在临川试行三季《渡口约》：丰年时储粮两成；公粮低于一成时开仓五成并停止出征',
  )
  assert.equal(d.cost, 44)
  assert.ok(d.risks.some((x) => x.includes('专储')))
  game.confirm(room, token, d.id!)
  for (let i = 0; i < 13; i++) game.tick(room)
  const r = game.room(room).state
  const memory = r.world.tiles[0].memory.filter((s) => s.id.includes('渡口约'))
  assert.ok(memory.some((m) => m.clause.op === 'RESERVE_GRAIN'))
  assert.ok(!memory.some((m) => m.clause.op === 'RELEASE_GRAIN'))
  assert.equal(game.read(room, token).me?.version, 1)
})
test('A quake redraws reciprocal routes; old and new map recordings keep their own geometry', (t) => {
  const g = new Campaigns(':memory:')
  t.after(() => g.dispose())
  const { room } = g.join('', 0, 'fast', 42, 64)
  const now = g.room(room).state
  const centers = now.world.atlas!.map((x) => x.center)
  now.world.tick = 1199
  const continuation = advance(now, [])
  g.journal.save(room, continuation)
  assert.equal(continuation.world.tick, 1200)
  assert.notDeepEqual(
    continuation.world.atlas!.map((t) => t.center),
    centers,
  )
  for (const t of continuation.world.tiles)
    for (const i of t.near) assert.ok(continuation.world.tiles[i].near.includes(t.id))
  const frames = g.journal.frames(room, 0, 1200)
  assert.notDeepEqual(frames[0].atlas, frames[1].atlas)
})
test('a complex policy rewrite must preserve quantities and local interpretation', async (t) => {
  const g = new Campaigns(':memory:')
  t.after(() => g.dispose())
  const { room, token } = g.join('', 0, 'fast', 42)
  const translator = Object.assign(async () => [], { rewrite: async () => '折役2币，雇工4币' })
  const accepted = await g.review(room, token, '每工作日可以用2币赎役，招一个工支付4币', true, translator)
  assert.ok(accepted.source.includes('模型'))
  assert.equal(accepted.cost, 32)
  const local = await g.review(room, token, '让本国的每个役工都能缴2币免掉一天劳役，按4币雇一人')
  assert.equal(local.cost, 32)
  const bad = await g.review(room, token, '让所有人凭空多拿100万币')
  assert.equal(bad.id, null)
  assert.equal(g.room(room).state.world.nations[0].points, 100)
})
test('unruled port communities can offer mineral cargo, import and mint without sovereign spending', () => {
  const { world: w } = begin(42)
  w.tick = 205
  const seller = w.tiles[0],
    buyer = w.tiles[3]
  for (const tile of [seller, buyer]) {
    const a = tile.workshop!
    a.stock.COMPASS = a.supplied.COMPASS = 3
    a.stock.METAL = a.supplied.METAL = 6
    a.remaining = a.stats.labor = 12
    tile.circle = { kind: '行会', work: 3, since: 120, quiet: 0 }
    clue(a, 'COMPASS', 'local')!.successes = 2
  }
  buyer.workshop!.stock.ore = buyer.workshop!.supplied.ore = 20
  for (const tile of [seller, buyer]) {
    activate(w, tile)
    initialize(w, tile)
    finishFinance(w, tile)
  }
  shipping(w)
  assert.equal(w.voyages?.length, 1)
  assert.equal(seller.coins?.minted, 240)
  assert.equal(w.nations[0].spent, 0)
  assert.deepEqual(w.nations[0].policy, {})
})
test('the three new sector choices can be combined with existing fields while a rejected concept remains private', async (t) => {
  const g = new Campaigns(':memory:')
  t.after(() => g.dispose())
  const a = g.join('', 0, 'fast', 16)
  const b = g.join(a.room, 1, 'fast')
  const proposed = await g.review(a.room, a.token, '折役2币，远洋通商1船，开办学堂1班，固守本土')
  assert.ok(proposed.id)
  assert.equal(proposed.cost, 62)
  const denied = await g.review(a.room, a.token, '凭空创造1000吨黄金')
  assert.equal(denied.id, null)
  assert.equal(g.db.prepare('select count(*) as count from concepts where player=0').get()?.count, 1)
  assert.ok(!JSON.stringify(g.read(b.room, b.token)).includes('黄金'))
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { Campaigns } from '../campaigns.ts'
import { begin, advance, view } from '../chronicle.ts'
import { aligned, check, effectiveChanges, examples, guide, interpret, parse, translator } from '../orders.ts'
import { createApp } from '../server.ts'
import { draw, grain } from '../../shared/src/sim/model.ts'
import { seedMarket } from '../../shared/src/sim/seed-market.ts'
import { plan } from '../../shared/src/sim/battle.ts'

test('resources can be allocated freely with a balanced budget and equivalent instructions cost the same', () => {
  const w = begin(1).world
  const free = parse('育儿两成，军备20%，农桑四成，远征二成')
  assert.deepEqual(free.issues, [])
  assert.deepEqual(free.patch, parse('以农立国').patch)
  assert.equal(check(w, w.nations[0], free.patch), 16)
  assert.ok(parse('农桑30%，育儿一成').issues.length)
  assert.ok(parse('农桑40%，军备40%，育儿10%，远征20%').issues.length)
  assert.ok(parse('军备优先，农桑40%，军备20%，育儿20%，远征20%').issues.length)
  assert.equal(typeof check(w, w.nations[0], parse(guide[0]).patch), 'number')
})

test('only an opted-in unknown phrase reaches the configured HTTP translator, which cannot set the price', async (t) => {
  const requests: string[] = []
  const stub = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push(JSON.parse(body).messages[1].content)
    res.setHeader('Content-Type', 'application/json')
    const content = JSON.stringify({ orders: ['固守本土', '开放种粮贸易'], unsupported: [], cost: 0 })
    res.end(JSON.stringify({ choices: [{ message: { content } }] }))
  })
  stub.listen(0, '127.0.0.1')
  await once(stub, 'listening')
  const addr = stub.address()
  assert.ok(addr && typeof addr !== 'string')
  const translate = translator({ LLM_MODEL: 'test', LLM_BASE_URL: 'http://127.0.0.1:' + addr.port + '/v1' })
  const game = new Campaigns(':memory:', translate)
  t.after(async () => {
    stub.close()
    await once(stub, 'close')
    game.dispose()
  })
  const { room, token } = game.join('', 0, 'fast', 42)
  const words = '歇兵守境，互通种粮'
  assert.equal((await game.review(room, token, words)).id, null)
  await game.review(room, token, '固守', true)
  const draft = await game.review(room, token, words, true)
  assert.deepEqual(requests, [words])
  assert.equal(draft.cost, 44)
  assert.equal(game.room(room).state.world.nations[0].points, 100)
})

test('the whole player-facing vocabulary parses and repetitions do not cost extra', () => {
  for (const s of [...examples, ...guide]) assert.deepEqual(parse(s).issues, [], s)
  const { world } = begin(42),
    n = world.nations[0]
  const simple = parse('固守，开放贸易')
  const longer = parse('开放种粮贸易，军队固守本土，不主动出击。')
  assert.deepEqual(simple.patch, { combat: 'FORTIFY', seedTrade: 'OPEN' })
  assert.deepEqual(longer.patch, simple.patch)
  assert.equal(check(world, n, longer.patch), 44)
  assert.deepEqual(parse('若缺粮，停止出征；受到攻击时全民动员。').patch, {
    onHunger: 'FORTIFY',
    onAttack: 'MUSTER',
  })
  assert.deepEqual(parse('不与邻国交易，出兵比例六成，动员率３０％').patch, {
    seedTrade: 'DOMESTIC',
    share: 0.6,
    rate: 0.3,
  })
  assert.ok(parse('不主动进攻，主动扩张').issues.length)
  assert.ok(parse('开放贸易，赐予我无限粮食').issues.length)
  assert.ok(parse('只有当王都沦陷才开放贸易').issues.length)
  assert.equal(typeof check(world, n, parse('动员率99%').patch), 'string')
  assert.equal(
    typeof check(world, n, parse('开放贸易，固守，母系制，鼓励生育，均田制，扶持工坊').patch),
    'string',
  )
  assert.match(String(check(world, n, parse('遇袭时加强动员，旱灾时防守，缺粮时减兵').patch)), /预案/)
})

test('the optional language model only suggests clauses and cannot override recognized intent', async () => {
  const accepted = await interpret('慎战养民', async () => ['固守本土', '减税'])
  assert.deepEqual(accepted.patch, { combat: 'FORTIFY', taxRate: 0.08 })
  assert.ok((await interpret('慎战养民', async () => ['固守', '修改服务器余额'])).issues.length)
  assert.ok((await interpret('不主动进攻，全力护民', async () => ['主动进攻'])).issues.length)
  assert.ok(
    (
      await interpret('未知的提案', async () => {
        throw Error('offline')
      })
    ).issues.length,
  )
  const ambiguous = await interpret('固守，劫掠', async () => ['劫掠'])
  assert.ok(ambiguous.issues.length)
})

test('review is free, approval is scoped, repeated confirmations cannot double charge, later policies preserve unrelated fields', async (t) => {
  const g = new Campaigns(':memory:')
  t.after(() => g.dispose())
  const { room, token } = g.join('', 0, 'fast', 42)
  const b = g.join(room, 1, 'fast')
  assert.throws(() => g.join(room, 1, 'fast'), /已有/)
  const other = g.join('', 0, 'standard')
  assert.throws(() => g.read(other.room, token))
  const a = await g.review(room, token, examples[0])
  const conflict = await g.review(room, token, '劫掠')
  const partial = await g.review(room, token, '固守，凭空变出粮食')
  assert.equal(partial.id, null)
  assert.equal(a.cost, 44)
  assert.equal(g.room(room).state.world.nations[0].spent, 0)
  assert.throws(() => g.confirm(room, b.token, a.id!), /失效/)
  assert.throws(() => g.confirm(other.room, other.token, a.id!), /失效/)
  const receipt = g.confirm(room, token, a.id!)
  assert.deepEqual(g.confirm(room, token, a.id!), receipt)
  assert.throws(() => g.confirm(room, token, conflict.id!), /已有/)
  g.tick(room)
  assert.throws(() => g.confirm(room, token, conflict.id!), /变化/)
  const w = g.room(room).state.world
  assert.equal(w.nations[0].spent, 44)
  assert.equal(w.nations[0].points, 56.5)
  assert.equal(w.tiles[0].version, 1)
  assert.equal(w.tiles[1].version, 0)
  assert.equal(w.tiles[0].local.combat, undefined)
  const noChange = await g.review(room, token, '固守')
  assert.equal(noChange.id, null)
  const retract = await g.review(room, token, '战法恢复自治')
  assert.equal(retract.cost, 26)
  assert.throws(() => g.confirm(room, token, retract.id!), /冷却/)
  for (let i = 1; i < 6; i++) g.tick(room)
  assert.equal(g.room(room).state.world.tiles[1].local.combat, 'FORTIFY')
  g.confirm(room, token, retract.id!)
  for (let i = 6; i < 15; i++) g.tick(room)
  const current = g.room(room).state.world
  assert.deepEqual(current.nations[0].policy, { seedTrade: 'OPEN' })
  assert.equal(current.tiles[1].local.seedTrade, 'OPEN')
  assert.equal(current.tiles[1].local.combat, undefined)
  assert.deepEqual(effectiveChanges(current.nations[0], { seedTrade: 'OPEN', rate: 0.3 }), { rate: 0.3 })
  assert.ok(!JSON.stringify(g.read(room, b.token)).includes('开放种粮贸易'))
  assert.ok(!JSON.stringify(g.read(room, '')).includes(token))
})

test('lost territory, a changed balance, and expiry all invalidate unpaid drafts', async (t) => {
  const g = new Campaigns(':memory:')
  t.after(() => g.dispose())
  const { room, token } = g.join('', 3, 'fast', 42)
  const a = await g.review(room, token, '开放贸易')
  const w = g.room(room).state.world
  w.tiles[10].epoch++
  assert.throws(() => g.confirm(room, token, a.id!), /变化/)
  const b = await g.review(room, token, '固守')
  assert.ok(b.id)
  w.nations[3].points = 0
  assert.throws(() => g.confirm(room, token, b.id!), /变化/)
  w.nations[3].points = 100
  w.tick = b.expires
  assert.throws(() => g.confirm(room, token, b.id!), /失效/)
  assert.equal(w.nations[3].spent, 0)
})

test('model rewrites keep the counterparty, side and quantity of each shipment', async (t) => {
  const market = '每份8粮购入木材，每份5粮出售矿石'
  assert.ok(aligned(market, '每份8粮买入木材，每份5粮卖出矿石'))
  assert.ok(!aligned(market, '每份8粮卖出木材，每份5粮买入矿石'))
  assert.ok(!aligned(market, '每份5粮买入木材，每份8粮卖出矿石'))
  const g = new Campaigns(':memory:')
  t.after(() => g.dispose())
  const { room, token } = g.join('', 0, 'fast', 42)
  const raw = '与燕国签订三季互市协约，每季交付木材2份换取矿石1份'
  const review = (offer: string, partner = '燕国', text = raw) =>
    g.review(
      room,
      token,
      text,
      true,
      Object.assign(async () => [], {
        rewrite: async () => '与' + partner + '签订《互市约》：约期3季，每季以' + offer,
      }),
    )
  for (const offer of ['矿石2份换木材1份', '矿石1份换木材2份', '木材1份换矿石2份', '木材2份换金属1份'])
    assert.equal((await review(offer)).id, null)
  assert.equal((await review('木材2份换矿石1份', '蜀国')).id, null)
  assert.equal(g.db.prepare('SELECT count(*) AS n FROM proposals').get()?.n, 0)
  assert.equal((await review('木材2份换矿石1份')).cost, 20)
  assert.ok(
    (await review('木材2份换矿石1份', '燕国', '与燕国签订三季互市协约，每季交付两份木材换取一份矿石')).id,
  )
})

test('defense plan overrides famine locally, changes actual troops, then releases them without changing the standing order', () => {
  const { world: w } = begin(16)
  const t = w.tiles[0],
    neighbor = w.tiles[1]
  w.tick = 65
  t.local = { combat: 'BLITZ', onHunger: 'REST', onAttack: 'MUSTER' }
  t.history = [{ ...t.season, shortage: 10, attacked: 1 }]
  const first = plan(w)
  assert.equal(first[0].doc, 'FORTIFY')
  assert.equal(first[0].units[0].m, Math.round(t.m * 0.4 * 1e6) / 1e6)
  assert.equal(neighbor.responseKey, undefined)
  t.history[0].attacked = 0
  const rest = plan(w)
  assert.equal(rest[0].units[0].m, Math.round(t.m * 0.1 * 1e6) / 1e6)
  t.history[0].shortage = 0
  assert.equal(plan(w)[0].doc, 'BLITZ')
  assert.equal(t.responseKey, undefined)
  assert.equal(t.local.combat, 'BLITZ')
})

test('embargo applies to either side of a real seed purchase and expires exactly three generations after invasion', () => {
  for (const defender of [0, 1]) {
    const { world: w } = begin(1)
    const [buyer, seller] = w.tiles
    w.tick = 240
    for (const t of w.tiles) t.local.seedTrade = 'CLOSED'
    buyer.local.seedTrade = seller.local.seedTrade = 'OPEN'
    buyer.local.cropping = 'MILLET'
    seller.owner = 1
    while (draw(w.seed, w.tick, 0, 1, 740) >= 0.35) w.seed++
    w.tiles[defender].local.embargo = '3'
    w.incursions = { [defender]: { [1 - defender]: 61 } }
    const before = grain(buyer) + grain(seller)
    seedMarket(w)
    assert.ok(w.events.some((e) => e.kind === 'embargoed'))
    assert.equal(buyer.farm!.trade.paid, 0)
    w.incursions[defender][1 - defender] = 60
    seedMarket(w)
    assert.equal(buyer.farm!.trade.paid, 72)
    assert.equal(seller.farm!.trade.earned, 72)
    assert.equal(grain(buyer) + grain(seller), before)
  }
})

test('two policies produce cross-border trade, then war and automatic defense without player clicks', async (t) => {
  const g = new Campaigns(':memory:')
  t.after(() => g.dispose())
  const { room, token } = g.join('', 3, 'fast', 42)
  const { token: b } = g.join(room, 2, 'fast')
  async function enact(key: string, text: string) {
    const p = await g.review(room, key, text)
    assert.ok(p.id, p.issues.join())
    g.confirm(room, key, p.id)
  }
  await enact(token, examples[0] + '，遇袭时加强动员，' + examples[3])
  await enact(b, '开放种粮贸易，主动进攻')
  for (let i = 0; i < 60; i++) g.tick(room)
  const first = g.room(room).state
  assert.equal(first.counts[3].trades, 1)
  assert.equal(first.counts[3].battles, 0)
  assert.equal(first.counts[3].net, 72)
  assert.equal(first.counts[2].net, -72)
  await enact(b, '动员率40%，出兵比例七成，开战门槛80%')
  for (let i = 60; i < 80; i++) g.tick(room)
  const seen = g.room(room).state
  const my = view(seen, 3, [2, 3])
  assert.ok(my.events.some((e) => e.tile === 10 && e.from === 9 && e.tick === 67 && e.kind === 'war'))
  assert.ok(my.events.some((e) => e.tick === 73 && e.line.includes('触发')))
  assert.ok(seen.world.incursions![3][2])
  assert.ok(my.map.some((x) => 'bans' in x && x.bans.includes('蜀国')))
  assert.equal(my.me!.version, 1)
  const policy = seen.world.nations[2].policy
  assert.deepEqual(policy, { combat: 'BLITZ', seedTrade: 'OPEN', rate: 0.4, share: 0.7, threshold: 0.8 })
})

test('a real database restores the checkpoint, replays committed ticks and retains queued idempotency receipts', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'jinhua-realm-'))
  const file = join(dir, 'test.sqlite')
  let g = new Campaigns(file)
  t.after(() => {
    g.dispose()
    rmSync(file)
    rmdirSync(dir)
  })
  const { room, token } = g.join('', 3, 'standard', 42)
  const p = await g.review(room, token, '开放贸易，固守')
  const receipt = g.confirm(room, token, p.id!)
  for (let i = 0; i < 63; i++) g.tick(room)
  const d = await g.review(room, token, '遇袭时动员')
  const queued = g.confirm(room, token, d.id!)
  const before = JSON.stringify(g.room(room).state)
  g.dispose()
  g = new Campaigns(file)
  assert.equal(JSON.stringify(g.room(room).state), before)
  assert.equal(g.room(room).interval, 240000)
  assert.deepEqual(g.confirm(room, token, p.id!), receipt)
  assert.deepEqual(g.confirm(room, token, d.id!), queued)
  g.tick(room)
  const after = g.room(room).state
  assert.equal(after.world.nations[3].spent, 64)
  g.dispose()
  g = new Campaigns(file)
  assert.equal(JSON.stringify(g.room(room).state), JSON.stringify(after))
  assert.equal(JSON.stringify(advance(g.room(room).state, [])), JSON.stringify(advance(after, [])))
})

test('HTTP client disconnect does not stop the server clock; raw inputs cannot bypass review', async (t) => {
  const game = new Campaigns(':memory:')
  const server = createApp(game)
  t.after(async () => {
    server.close()
    await once(server, 'close')
    game.dispose()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const url = 'http://127.0.0.1:' + addr.port + '/api/'
  let token = '',
    room = ''
  async function api(route: string, body?: unknown) {
    const res = await fetch(url + route + '?room=' + room, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', connection: 'close' },
      body: JSON.stringify(body),
    })
    return res.json()
  }
  const join = await api('join', { player: 0 })
  room = join.room
  assert.ok((await api('confirm', { id: 'guess', nation: 1, patch: { rate: 1 } })).error)
  token = join.token
  const draft = await api('review', { text: '开放贸易', player: 2 })
  const posted = await api('confirm', { id: draft.id, player: 1, patch: { combat: 'RAID' } })
  assert.equal(posted.cost, 26)
  await new Promise((resolve) => setTimeout(resolve, 2250))
  const state = await api('world')
  assert.ok(state.tick >= 1)
  assert.equal(state.me.id, 0)
  assert.deepEqual(
    state.me.orders.map((x: { label: string }) => x.label),
    ['开放种粮贸易'],
  )
  assert.ok(!state.map[3].orders)
  assert.equal(state.me.version, 1)
})

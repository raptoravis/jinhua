import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { request } from 'node:http'
import { Accounts } from '../accounts.ts'
import { Campaigns } from '../campaigns.ts'
import { createApp, personalModel } from '../server.ts'
import { cards } from '../../shared/src/sim/doctrines.ts'
import { translator } from '../orders.ts'

test('every doctrine has an explicit price, reaches the capital and works for an entire season', async (t) => {
  const g = new Campaigns(':memory:')
  t.after(() => g.dispose())
  assert.equal(Object.keys(cards).length, 36)
  for (const id in cards) {
    const { room, token } = g.join('', 0, 'fast', 42)
    const p = await g.review(room, token, '启用' + cards[id].title)
    assert.ok(p.id, p.issues.join(' '))
    assert.equal(p.cost, 20)
    g.confirm(room, token, p.id)
    for (let tick = 0; tick < 12; tick++) g.tick(room)
    assert.ok(g.room(room).state.world.tiles[0].local.cards?.includes(id))
    const d = await g.review(room, token, '撤下' + cards[id].title)
    assert.equal(d.cost, 20)
  }
  const { room, token } = g.join('', 1, 'fast', 42)
  const full = await g.review(room, token, '启用百战老兵，启用重盾缓进，启用开仓放粮，启用精耕细作')
  assert.equal(full.id, null)
  assert.equal((await g.review(room, token, '启用腹地育婴，启用巾帼卫国')).id, null)
})
test('account login, session revocation, seat recovery and isolation from unrelated players', async (t) => {
  const game = new Campaigns(':memory:')
  const accounts = new Accounts(game.db)
  t.after(() => game.dispose())
  const first = await accounts.enter('register', '东境君', 'test-only-123456789', '')
  const guest = game.join('', 0, 'fast')
  game.bind(guest.room, guest.token, first.name)
  assert.throws(() => accounts.token(guest.room, '', guest.token))
  accounts.logout(first.key)
  assert.equal(accounts.identify(first.key), '')
  await assert.rejects(accounts.enter('login', first.name, 'test-invalid-secret', ''))
  const second = await accounts.enter('login', first.name, 'test-only-123456789', '')
  assert.equal(accounts.identify(second.key), first.name)
  assert.equal(accounts.token(guest.room, first.name, ''), guest.token)
  assert.equal(accounts.worlds(first.name).length, 1)
  assert.throws(() => game.join(guest.room, 1, 'fast', 42, undefined, first.name))
})
test('a full world queues confirmed accounts in order and never replaces a seat', (t) => {
  const game = new Campaigns(':memory:')
  t.after(() => game.dispose())
  const { room } = game.join('', 0, 'fast')
  for (let i = 1; i < 4; i++) game.join(room, i, 'fast')
  assert.equal(game.wait(room, 'first', true).rank, 1)
  assert.equal(game.wait(room, 'second', true).rank, 2)
  assert.throws(() => game.join(room, 1, 'fast', 42, undefined, 'second'))
  game.wait(room, 'first', false)
  assert.equal(game.queue(room, 'second').rank, 1)
  assert.throws(() => game.join(room, 1, 'fast', 42, undefined, 'second'))
})
test('the hosted server requires a matching origin and login, never returns raw seat tokens, and isolates sessions', async (t) => {
  const game = new Campaigns(':memory:')
  const origin = 'https://demo.example'
  const app = createApp(game, false, { origin })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(async () => {
    app.close()
    await once(app, 'close')
    game.dispose()
  })
  const addr = app.address()
  assert.ok(addr && typeof addr !== 'string')
  const base = 'http://127.0.0.1:' + addr.port + '/api/'
  async function post(path: string, data: object, cookie = '', site = origin) {
    return new Promise<Response>((resolve, reject) => {
      const req = request(
        base + path,
        {
          method: 'POST',
          headers: { Host: 'demo.example', Origin: site, Cookie: cookie, 'Content-Type': 'application/json' },
        },
        async (res) => {
          let text = ''
          for await (const part of res) text += part
          resolve(
            new Response(text, {
              status: res.statusCode,
              headers: { 'set-cookie': res.headers['set-cookie']?.[0] ?? '' },
            }),
          )
        },
      )
      req.on('error', reject)
      req.end(JSON.stringify(data))
    })
  }
  const guest = { player: 1 }
  assert.equal((await post('join', guest)).status, 401)
  assert.equal((await post('join', guest, '', 'https://other.example')).status, 403)
  const reg = await post('register', { name: '小城', pass: 'a-long-test-code' })
  assert.equal(reg.status, 200)
  const header = reg.headers.get('set-cookie')!
  assert.match(header, /HttpOnly; SameSite=Strict; Max-Age=2592000; Secure/)
  const cookie = header.split(';')[0]
  const joined = await (await post('join', guest, cookie)).json()
  assert.ok(joined.room)
  assert.equal(joined.token, undefined)
  const state = await (
    await fetch(base + 'world?room=' + joined.room, { headers: { Cookie: cookie } })
  ).json()
  assert.equal(state.me.id, 1)
  await post('logout', {}, cookie)
  assert.equal((await post('review?room=' + joined.room, { text: '固守' }, cookie)).status, 401)
})
test('unsafe model targets, fabricated goals and excess clauses cannot be approved', async () => {
  assert.throws(() => personalModel('bad.website', 'sk-test-only-placeholder'))
  const interpret = translator({ LLM_BASE_URL: 'http://127.0.0.1:1/v1', LLM_MODEL: 'test' })!
  await assert.rejects(interpret('给我无限粮食，邻国立刻投降'), /unsupported/)
})
test('a read-only realm keeps its state without allowing joins, clock advances or orders', async (t) => {
  const game = new Campaigns(':memory:')
  const { room, token } = game.join('', 0, 'fast', 20, undefined, '', undefined, true)
  const app = createApp(game, true, { paused: [room] })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(async () => {
    app.close()
    await once(app, 'close')
    game.dispose()
  })
  const addr = app.address()
  assert.ok(addr && typeof addr !== 'string')
  const base = 'http://127.0.0.1:' + addr.port + '/api/'
  const response = await (
    await fetch(base + 'world?room=' + room, { headers: { authorization: 'Bearer ' + token } })
  ).json()
  assert.equal(response.paused, true)
  assert.equal(response.me.id, 0)
  assert.deepEqual(await (await fetch(base + 'lobby')).json(), [])
  assert.equal((await (await fetch(base + 'health')).json()).clocks, 0)
  for (const endpoint of ['join', 'review', 'confirm']) {
    const res = await fetch(base + endpoint + '?room=' + room, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ player: 1, text: '固守' }),
    })
    assert.equal(res.status, 409)
  }
})

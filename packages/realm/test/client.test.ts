import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import { Campaigns } from '../campaigns.ts'
import { Accounts } from '../accounts.ts'

// Load both browser scripts against the actual page IDs. Only stub the DOM methods used by these flows.
function client(room: string, fetch?: (url: string, init: RequestInit) => Promise<Response>) {
  const source = (file: string) => readFileSync(new URL('../client/' + file, import.meta.url), 'utf8')
  const elements = new Map<string, Record<string, unknown>>()
  const noop = () => {}
  function register(html: string, initial = false) {
    for (const [, tag, id] of html.matchAll(/<(\w+)\b[^>]*\bid="([^"]+)"[^>]*>/g)) {
      if (initial) assert.ok(!elements.has(id), 'duplicate id ' + id)
      let content = ''
      elements.set(id, {
        tag,
        dataset: {},
        style: {},
        classList: { toggle: noop },
        addEventListener: noop,
        querySelectorAll: () => [],
        insertAdjacentHTML: noop,
        get innerHTML() {
          return content
        },
        set innerHTML(value: string) {
          content = value
          register(value)
        },
      })
    }
  }
  register(source('index.html'), true)
  const clicks: ((event: object) => Promise<void>)[] = []
  const get = (id: string) => elements.get(id)!
  const context = createContext({
    URL,
    fetch,
    location: { href: 'http://127.0.0.1/?room=' + room },
    history: { replaceState: noop },
    window: { addEventListener: noop, scrollTo: noop },
    document: {
      getElementById: get,
      querySelector: noop,
      addEventListener: (event: string, fn: (event: object) => Promise<void>) => {
        if (event === 'click') clicks.push(fn)
      },
    },
  })
  const run = (script: string) => runInContext(script, context)
  run(source('play.js'))
  run(source('council.js'))
  return {
    get,
    run,
    clickTile: async (tile: number) => {
      const target = { closest: () => ({ dataset: { tile: String(tile) } }) }
      for (const click of clicks) await click({ target })
    },
  }
}

test('personal model submission uses the input, leaves the toolbar intact and clears the one-time key', async () => {
  const requests: unknown[] = []
  const { get, run } = client('12345678', async (_, init) => {
    requests.push(JSON.parse(String(init.body)))
    return Response.json({ delivery: [], issues: [], lines: [], unchanged: [], id: null })
  })
  assert.equal(get('modelWorkspace').tag, 'input')
  assert.match(String(get('workspace').innerHTML), /造物工坊/)
  get('order').value = '鼓励新技术'
  get('model').checked = true
  get('modelWorkspace').value = ' demo '
  get('modelKey').value = ' test-only '
  await run("library = {model: false}; $('compose').onsubmit({preventDefault(){}})")
  assert.deepEqual(requests, [
    { text: '鼓励新技术', model: true, personal: true, workspace: 'demo', key: 'test-only' },
  ])
  assert.equal(get('modelKey').value, '')
  assert.equal(get('model').checked, false)
  assert.equal(get('personal').hidden, true)
  assert.equal(get('error').textContent, '')
})

test('the confirm button closes at the exclusive expiry tick', () => {
  const { get, run } = client('12345678')
  run(
    "data = {tick:59, me:{version:0}}; preview({id:'draft',base:0,expires:60,cost:20,delivery:[],issues:[],lines:[],unchanged:[]})",
  )
  assert.equal(get('confirm').disabled, false)
  run('data.tick++; updateButton()')
  assert.equal(get('confirm').disabled, true)
})

test('after extinction the same account can queue, select an open nation on the map and take its seat', async (t) => {
  const game = new Campaigns(':memory:')
  t.after(() => game.dispose())
  const accounts = new Accounts(game.db)
  const account = 'player'
  const { room, token } = game.join('', 0, 'fast', 23, undefined, account)
  const neighbor = game.join(room, 1, 'fast', 23, undefined, 'neighbor')
  const policy = async (seat: string, text: string) => {
    const d = await game.review(room, seat, text)
    game.confirm(room, seat, d.id!)
  }
  await policy(token, '动员率10%，出兵比例30%，撤退线5%，固守本土')
  await policy(neighbor.token, '主动扩张，动员率40%，出兵比例70%，全民参战，撤退线35%，公田共耕，税率34%')
  for (let i = 0; i < 253; i++) game.tick(room)
  assert.ok(game.read(room, token).me!.dead)
  const { get, run, clickTile } = client(room, async (url, init) => {
    const body = JSON.parse(String(init.body ?? '{}'))
    switch (url.split('?')[0]) {
      case '/api/world':
        return Response.json({
          ...game.read(room, accounts.token(room, account, '')),
          queue: game.queue(room, account),
        })
      case '/api/guide':
        return Response.json({ account, hosted: true })
      case '/api/join':
        return Response.json({
          room: game.join(room, body.player, 'fast', undefined, undefined, account).room,
        })
      case '/api/wait':
        return Response.json(game.wait(room, account, body.wait))
      default:
        throw Error(url)
    }
  })
  await run("api('guide').then(info => {library = info; return sync(true)})")
  assert.equal(get('lobby').hidden, false)
  assert.equal(get('write').hidden, true)
  assert.equal(get('office').hidden, false)
  assert.equal(get('join').disabled, false)
  assert.equal(get('waiting').hidden, true)
  const capital = game.room(room).state.world.nations[3].capital
  await clickTile(capital)
  assert.match(String(get('join').innerHTML), /执掌秦国/)
  game.join(room, 2, 'fast', 23, undefined, 'third')
  game.join(room, 3, 'fast', 23, undefined, 'fourth')
  await run('sync(true)')
  assert.equal(get('waiting').hidden, false)
  assert.equal(get('join').disabled, true)
  await run("$('waiting').onclick()")
  assert.equal(game.queue(room, account).rank, 1)
  assert.match(String(get('waiting').textContent), /候补第 1 位/)
  for (let i = 253; i < 288; i++) game.tick(room)
  await run('sync(true)')
  assert.equal(get('join').disabled, false)
  assert.match(String(get('join').innerHTML), /执掌齐国/)
  await run("$('join').onclick()")
  assert.equal(get('lobby').hidden, true)
  assert.equal(get('write').hidden, false)
  assert.equal(run('data.me.id'), 4)
  assert.equal(game.queue(room, account).length, 0)
  assert.equal(game.db.prepare('SELECT player FROM former WHERE account=?').get(account)?.player, 0)
})

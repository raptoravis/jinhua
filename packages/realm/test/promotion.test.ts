import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { version } from '../../ha/control.ts'
import { Campaigns } from '../campaigns.ts'

test('only a restored replica claims the lease, even with 59 ticks to replay per large world', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'jinhua-election-'))
  const children: ChildProcess[] = []
  t.after(async () => {
    for (const child of children.reverse()) {
      if (child.exitCode !== null || child.signalCode !== null) continue
      const exit = once(child, 'exit')
      child.kill()
      await exit
    }
    rmSync(dir, { recursive: true, force: true })
  })
  const file = join(dir, 'source.sqlite')
  const game = new Campaigns(file)
  const seats = [42, 47].map((seed) => game.join('', 0, 'standard', seed, 120))
  // No commands or intermediate checkpoints. The only replay inputs are the seed and the head.
  game.db.exec('UPDATE realms SET head=59')
  game.dispose()
  const listeners = await Promise.all(
    Array.from({ length: 4 }, async () => {
      const server = createServer().listen(0, '127.0.0.1')
      await once(server, 'listening')
      return server
    }),
  )
  const [control, gate, a, b] = listeners.map((s) => {
    const address = s.address()
    assert.ok(address && typeof address !== 'string')
    s.close()
    return String(address.port)
  })
  const key = randomBytes(32).toString('hex')
  function start(name: 'control' | 'peer') {
    const child = spawn(process.execPath, ['packages/ha/' + name + '.ts'], {
      windowsHide: true,
      env: {
        ...process.env,
        JINHUA_HA_DIR: join(dir, name),
        JINHUA_SEED_DB: file,
        JINHUA_HA_KEY: key,
        JINHUA_PEER: 'a',
        JINHUA_CONTROL_PORT: control,
        JINHUA_GATE_PORT: gate,
        JINHUA_A_PORT: a,
        JINHUA_B_PORT: b,
        JINHUA_LEASE_MS: '1500',
        JINHUA_HA_EXERCISE: '',
        JINHUA_ORIGIN: '',
        JINHUA_PAUSED: '',
        LLM_BASE_URL: '',
      },
    })
    children.push(child)
    return child
  }
  const arbiter = start('control')
  await once(arbiter.stdout, 'data', { signal: AbortSignal.timeout(60000) })
  const request = (path: string, method = 'GET') =>
    fetch('http://127.0.0.1:' + control + path, {
      method,
      headers: { authorization: 'Bearer ' + key, 'x-peer': 'b', 'x-build': version, 'x-seq': '0' },
    })
  const sync = await (await request('/sync')).json()
  assert.equal(sync.lease, undefined)
  assert.equal((await (await request('/state')).json()).primary, undefined)
  const peer = start('peer')
  const deadline = performance.now() + 60000
  for (;;) {
    assert.equal(peer.exitCode, null, 'peer exited during promotion')
    const state = await (await request('/state')).json()
    if (state.ready) {
      assert.equal(state.primary, 'a')
      assert.equal(state.term, 1)
      break
    }
    assert.ok(performance.now() < deadline, 'promotion timed out')
    await delay(100)
  }
  assert.equal((await request('/claim', 'POST')).status, 409)
  for (const { room } of seats) {
    const result = await fetch('http://127.0.0.1:' + gate + '/api/world?room=' + room)
    assert.equal((await result.json()).tick, 59)
  }
  // A second replica that started replay at revision 0 cannot claim after an intervening write.
  const first = seats[0]
  const review = await fetch('http://127.0.0.1:' + gate + '/api/review?room=' + first.room, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + first.token, 'content-type': 'application/json' },
    body: JSON.stringify({ text: '固守本土' }),
  })
  assert.ok((await review.json()).id)
  const exit = once(peer, 'exit')
  peer.kill()
  await exit
  const expired = performance.now() + 5000
  while ((await (await request('/state')).json()).primary) {
    assert.ok(performance.now() < expired, 'lease did not expire')
    await delay(100)
  }
  assert.equal((await request('/claim', 'POST')).status, 409)
  const changes = await request('/sync')
  assert.equal(changes.headers.get('x-seq'), '1')
  assert.ok((await changes.arrayBuffer()).byteLength > 0)
})

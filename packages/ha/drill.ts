import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { WebSocket } from 'ws'
import { makeBackup } from './maintain.ts'
import { version } from './control.ts'

async function reserve() {
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const addr = listener.address()
  if (!addr || typeof addr === 'string') throw Error('Test port unavailable')
  return { port: addr.port, listener }
}
export async function drill() {
  const parent = resolve('.m0/ha-drills')
  mkdirSync(parent, { recursive: true })
  const root = mkdtempSync(join(parent, 'exercise-'))
  const sockets = await Promise.all([reserve(), reserve(), reserve(), reserve()])
  const [control, gate, a, b] = sockets.map((x) => x.port)
  for (const s of sockets) s.listener.close()
  const key = randomBytes(32).toString('hex')
  const gateway = 'http://127.0.0.1:' + gate,
    privateAddress = 'http://127.0.0.1:' + control
  const children = new Set<ReturnType<typeof spawn>>()
  const messages: string[] = []
  let initialized = false
  const start = (name: 'a' | 'b' | 'control', restore = '') => {
    const proc = spawn(
      process.execPath,
      [resolve('packages/ha/' + (name === 'control' ? 'control' : 'peer') + '.ts')],
      {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          JINHUA_HA_DIR: join(root, restore ? 'restore' : name),
          JINHUA_PEER: name,
          JINHUA_A_PORT: String(a),
          JINHUA_B_PORT: String(b),
          JINHUA_CONTROL_PORT: String(control),
          JINHUA_GATE_PORT: String(gate),
          JINHUA_HA_INIT: name === 'control' && !initialized ? 'empty' : '',
          JINHUA_HA_EXERCISE: '1',
          JINHUA_LEASE_MS: '1800',
          JINHUA_HA_KEY: key,
          JINHUA_SEED_DB: restore,
          JINHUA_ORIGIN: '',
          LLM_BASE_URL: '',
          LLM_MODEL: '',
          LLM_API_KEY: '',
          JINHUA_PAUSED: '',
          JINHUA_INVITE: '',
        },
      },
    )
    proc.stderr.on('data', (d) => messages.push(name + ': ' + String(d).slice(0, 400)))
    children.add(proc)
    proc.on('exit', () => children.delete(proc))
    return proc
  }
  const state = async () =>
    (
      await fetch(privateAddress + '/state', {
        headers: { authorization: 'Bearer ' + key, 'x-build': version, 'x-peer': 'a' },
      })
    ).json()
  async function poll(test: () => Promise<boolean>) {
    for (let i = 0; i < 230; i++) {
      try {
        if (await test()) return
      } catch {
        /* startup or election */
      }
      await delay(100)
    }
    throw Error('Timed out waiting for replication ' + messages.join('\n'))
  }
  let cookie = '',
    room = ''
  async function api(path: string, data?: object) {
    const res = await fetch(gateway + '/api/' + path + '?room=' + room, {
      method: data ? 'POST' : 'GET',
      headers: { cookie, 'content-type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
    })
    if (!res.ok)
      throw Error(
        path + ' failed ' + res.status + ' ' + (await res.text()).slice(0, 128) + ' ' + messages.join('\n'),
      )
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie')!.split(';')[0]
    return res.json()
  }
  async function socket(player: number) {
    const ticket = await api('ticket', {})
    const ws = new WebSocket('ws://127.0.0.1:' + gate + '/api/live', {
      origin: gateway,
      handshakeTimeout: 3000,
    })
    ws.on('error', () => {})
    await once(ws, 'open')
    const msg = once(ws, 'message', { signal: AbortSignal.timeout(4000) })
    ws.send(ticket.ticket)
    const frame = JSON.parse(String((await msg)[0]))
    assert.equal(frame.room, room)
    assert.equal(frame.snapshot.me.id, player)
    return ws
  }
  try {
    const arbiter = start('control')
    await poll(async () => !!(await state()))
    initialized = true
    const first = start('a')
    await poll(async () => (await state()).primary === 'a' && (await api('health')).ready)
    const second = start('b')
    await poll(async () => !!(await state()).peers.b)
    const secret = randomBytes(20).toString('hex')
    await api('register', { name: '演练席位', pass: secret })
    room = (await api('join', { player: 0, speed: 'fast' })).room
    const firstCookie = cookie
    cookie = ''
    await api('register', { name: '联机邻国', pass: randomBytes(22).toString('hex') })
    const secondCookie = cookie
    assert.equal((await api('join', { player: 1, speed: 'fast' })).room, room)
    const pending = await api('review', { text: '固守本土' })
    assert.ok(pending.id)
    const neighbor = await socket(1)
    cookie = firstCookie
    const live = [neighbor, await socket(0)]
    const closed = Promise.all(live.map((s) => once(s, 'close', { signal: AbortSignal.timeout(6000) })))
    assert.equal((await fetch('http://127.0.0.1:' + a + '/api/health')).status, 503)
    const d = await api('review', { text: '开放贸易，固守本土' })
    assert.equal(d.cost, 44)
    const receipt = await api('confirm', { id: d.id })
    const startTime = performance.now()
    first.kill('SIGKILL')
    await poll(async () => (await state()).primary === 'b' && (await api('health')).ready)
    await closed
    const failover = Math.round(performance.now() - startTime)
    assert.deepEqual(await api('confirm', { id: d.id }), receipt)
    await poll(async () => (await api('world')).me.version === 1)
    const active = await api('world')
    assert.equal(active.me.orders.length, 2)
    assert.equal(active.me.points, 56 + (active.tick - receipt.due + 1) / 2)
    const resumed = await socket(0)
    resumed.close()
    cookie = secondCookie
    const other = await api('world')
    assert.equal(other.me.id, 1)
    assert.equal(other.me.version, 0)
    assert.ok(!('materials' in other.map[0]))
    const [one, two] = await Promise.all([
      api('confirm', { id: pending.id }),
      api('confirm', { id: pending.id }),
    ])
    assert.deepEqual(one, two)
    assert.equal(one.cost, 26)
    cookie = firstCookie
    const report = await api('reports', {})
    assert.equal(report.events.filter((e: { line: string }) => e.line.includes('扣除 44 点')).length, 1)
    await api('read', { receipt: report.id })
    const replacement = start('a')
    await poll(async () => (await api('world')).tick >= 61)
    const lagged = await fetch(privateAddress + '/sync', {
      headers: { 'x-peer': 'a', 'x-seq': '0', 'x-build': version, authorization: 'Bearer ' + key },
    })
    assert.equal(lagged.status, 410)
    await poll(async () => {
      const st = await state()
      return st.primary === 'b' && st.peers.a?.seq >= st.seq - 4
    })
    const before = await state()
    assert.equal(before.term, 2)
    const forged = await fetch(privateAddress + '/commit', {
      method: 'POST',
      headers: {
        'x-peer': 'a',
        'x-lease': 'expired',
        'x-seq': String(before.seq),
        'x-build': version,
        authorization: 'Bearer ' + key,
      },
      body: 'discard',
    })
    assert.equal(forged.status, 409)
    await api('logout', {})
    await api('login', { name: '演练席位', pass: secret })
    second.kill('SIGKILL')
    await poll(async () => (await state()).primary === 'a' && (await api('health')).ready)
    const final = await api('world')
    assert.ok(final.tick >= active.tick)
    assert.equal(final.me.version, 1)
    assert.equal(final.previous.tick, report.upper)
    assert.deepEqual(await api('confirm', { id: d.id }), receipt)
    assert.equal((await state()).term, 3)
    assert.ok(final.tick >= 61)
    const demoted = once(replacement, 'exit', { signal: AbortSignal.timeout(5000) })
    arbiter.kill('SIGKILL')
    assert.equal((await demoted)[0], 75)
    await assert.rejects(fetch('http://127.0.0.1:' + a + '/api/health'))
    const restarted = start('control')
    await poll(async () => !!(await state()))
    const afterRestart = start('b')
    await poll(async () => (await state()).primary === 'b' && (await api('health')).ready)
    const recovered = await api('world')
    assert.ok(recovered.tick >= final.tick)
    assert.equal(recovered.me.version, 1)
    assert.equal(recovered.previous.tick, report.upper)
    assert.deepEqual(await api('confirm', { id: d.id }), receipt)
    assert.equal((await state()).term, 4)
    cookie = secondCookie
    const neighborView = await api('world')
    assert.equal(neighborView.me.id, 1)
    assert.equal(neighborView.me.version, 1)
    const image = await makeBackup(join(root, 'control'), join(root, 'backups'))
    assert.ok(image.sequence >= before.seq)
    assert.equal(image.worlds, 1)
    for (const node of [afterRestart, restarted]) {
      const stopped = once(node, 'exit', { signal: AbortSignal.timeout(4000) })
      node.kill('SIGKILL')
      await stopped
    }
    start('control', image.path)
    await poll(async () => (await state()).seq === image.sequence)
    start('a')
    await poll(async () => (await state()).primary === 'a' && (await api('health')).ready)
    const restored = await api('world')
    assert.equal(restored.me.id, 1)
    assert.equal(restored.me.version, 1)
    assert.ok(restored.tick >= neighborView.tick)
    assert.deepEqual(await api('confirm', { id: pending.id }), one)
    assert.equal((await state()).term, 5)
    const result = {
      backupRevision: image.sequence,
      restoredTick: restored.tick,
      failoverMilliseconds: failover,
      players: 2,
      confirmedAfterSwitch: one.cost,
      resyncRequired: lagged.status,
      term: 5,
      firstTick: active.tick,
      recoveredTick: recovered.tick,
      charged: 44,
      policyVersion: final.me.version,
      staleWrite: forged.status,
      disconnected: live.length,
      arbiterLossExit: 75,
      stored: root,
    }
    writeFileSync(join(root, 'report.json'), JSON.stringify(result, null, 2))
    return result
  } catch (err) {
    console.error(messages)
    throw err
  } finally {
    const jobs = [...children].map(async (c) => {
      if (c.exitCode === null && c.signalCode === null) {
        const done = once(c, 'exit')
        c.kill()
        await done
      }
    })
    await Promise.all(jobs)
  }
}
if (import.meta.main) console.log(await drill())

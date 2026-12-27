import { DatabaseSync } from 'node:sqlite'
import { writeFileSync, mkdtempSync, openSync, closeSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Campaigns } from '../realm/campaigns.ts'
import { createApp } from '../realm/server.ts'
import { translator } from '../realm/orders.ts'
import { config, apply, version } from './control.ts'

export async function startPeer() {
  const conf = config()
  const id = process.env.JINHUA_PEER
  if (id !== 'a' && id !== 'b') throw Error('JINHUA_PEER must be a or b')
  const port = conf.ports[id]
  const url = 'http://127.0.0.1:' + conf.control
  let seq = 0,
    lease = '',
    lastOK = 0
  const headers = () => ({
    authorization: 'Bearer ' + conf.key,
    'x-peer': id,
    'x-seq': String(seq),
    'x-lease': lease,
    'x-build': version,
  })
  function call(path: string, body?: Uint8Array) {
    return fetch(url + path, {
      // Replay can block the event loop past the idle timeout of any seed/sync socket.
      headers: lease ? headers() : { ...headers(), connection: 'close' },
      method: body ? 'POST' : 'GET',
      body: body ? Buffer.from(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(path === '/seed' ? 120000 : Math.floor(conf.ttl * 0.75)),
    })
  }
  // This cache is not authoritative. Never open campaigns.sqlite from single-server mode.
  let file = ''
  async function snapshot() {
    file = join(mkdtempSync(join(conf.dir, 'replica-' + id + '-')), 'world.sqlite')
    const res = await call('/seed')
    if (!res.ok) throw Error('Seed unavailable ' + res.status)
    if (!res.body) throw Error('Empty database transfer')
    const reader = res.body.getReader()
    const fd = openSync(file, 'wx', 0o600)
    let bytes = 0
    try {
      for (;;) {
        const part = await reader.read()
        if (part.done) break
        writeFileSync(fd, part.value)
        bytes += part.value.byteLength
      }
    } finally {
      closeSync(fd)
    }
    if (bytes < 512) throw Error('Incomplete database transfer')
    const disk = new DatabaseSync(file)
    disk.exec('PRAGMA synchronous=FULL; PRAGMA journal_mode=WAL')
    if (disk.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') throw Error('Corrupt database')
    seq = Number(disk.prepare('SELECT seq FROM replication WHERE id=1').get()!.seq)
    return disk
  }
  let disk = await snapshot()
  let game: Campaigns
  for (;;) {
    const res = await call('/sync')
    if (res.status === 410) {
      disk.close()
      disk = await snapshot()
      continue
    }
    if (!res.ok) throw Error('Standby rejected: ' + res.status)
    if (res.headers.has('x-seq')) {
      if (+res.headers.get('x-seq')! !== seq + 1) throw Error('Missing replication record')
      apply(disk, seq, new Uint8Array(await res.arrayBuffer()))
      seq++
      continue
    }
    if ((await res.json()).primary) {
      await delay(Math.max(100, Math.floor(conf.ttl / 8)))
      continue
    }
    const candidate = new Campaigns(file, translator(process.env))
    const before = performance.now()
    const claim = await call('/claim', new Uint8Array())
    if (!claim.ok) {
      candidate.dispose()
      await claim.text()
      if (claim.status === 409) continue
      throw Error('Promotion rejected: ' + claim.status)
    }
    const state = await claim.json()
    game = candidate
    lease = state.lease
    lastOK = before
    console.log('Promotion', id, 'term', state.term, 'through', seq)
    break
  }
  disk.close()
  // A failed barrier is terminal: a private cache may contain an unacknowledged write.
  const stop = () => {
    console.error('Lease lost. Restart from the committed image.')
    process.exit(75)
  }
  let session = game.db.createSession()
  let tail = Promise.resolve()
  const allowed = () => performance.now() - lastOK < conf.ttl * 0.9
  function barrier() {
    if (!allowed()) return stop()
    const batch = session.changeset()
    if (!batch.byteLength) return tail
    session.close()
    session = game.db.createSession()
    tail = tail
      .then(async () => {
        const r = await call('/commit', batch)
        if (!r.ok || (await r.json()).seq !== seq + 1) stop()
        seq++
      })
      .catch(stop)
    return tail
  }
  const server = createApp(game, true, {
    barrier,
    allowed,
    proxyKey: lease,
    exerciseInterval: !process.env.JINHUA_ORIGIN && process.env.JINHUA_HA_EXERCISE === '1' ? 75 : undefined,
    origin: process.env.JINHUA_ORIGIN,
    invite: process.env.JINHUA_INVITE,
    paused: process.env.JINHUA_PAUSED?.split(',')
      .map((k) => k.trim())
      .filter(Boolean),
  })
  server.listen(port, '127.0.0.1', async () => {
    for (;;) {
      try {
        const before = performance.now()
        const r = await call('/pulse', new Uint8Array())
        if (!r.ok) stop()
        await r.text()
        lastOK = before
      } catch {
        stop()
      }
      await delay(Math.floor(conf.ttl / 4))
    }
  })
  process.once('SIGTERM', () => {
    server.emit('drainWorlds')
    server.close(() => {
      game.dispose()
      process.exit()
    })
  })
}
if (import.meta.main) await startPeer()

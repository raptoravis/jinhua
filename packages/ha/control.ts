// Trusted control plane. No replication endpoint is reachable on the game listener.
import { createServer, request } from 'node:http'
import { createReadStream, mkdirSync, existsSync, unlinkSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { connect } from 'node:net'
import type { Duplex } from 'node:stream'
import { Campaigns } from '../realm/campaigns.ts'
import { Accounts } from '../realm/accounts.ts'

export function config() {
  const env = process.env
  const key = env.JINHUA_HA_KEY
  if (!key || !/^[a-f0-9]{64}$/.test(key))
    throw Error('JINHUA_HA_KEY must be 32 random bytes as lowercase hex')
  const ports = { a: Number(env.JINHUA_A_PORT ?? 4511), b: Number(env.JINHUA_B_PORT ?? 4512) }
  const control = Number(env.JINHUA_CONTROL_PORT ?? 4510)
  const ingress = Number(env.JINHUA_GATE_PORT ?? 4509)
  if (!env.JINHUA_HA_DIR) throw Error('Use a dedicated JINHUA_HA_DIR for each process')
  const dir = resolve(env.JINHUA_HA_DIR)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const ttl = Number(env.JINHUA_LEASE_MS ?? 6000)
  const values = [...Object.values(ports), control, ingress]
  if (
    !(ttl >= 1500 && ttl <= 120000) ||
    values.some((x) => !Number.isInteger(x) || x < 1 || x > 65535) ||
    new Set(values).size !== 4
  )
    throw Error('Invalid HA configuration')
  return { key, ports, control, ingress, dir, ttl }
}
export const version = 'realm-10'
export function apply(db: DatabaseSync, base: number, delta: Uint8Array, term?: number) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const current = db.prepare('SELECT seq,term FROM replication WHERE id=1').get()!
    if (Number(current.seq) !== base || (term !== undefined && Number(current.term) !== term))
      throw Error('Sequence conflict')
    db.exec('PRAGMA defer_foreign_keys=ON')
    if (!db.applyChangeset(delta, { filter: (table) => !['replication', 'deltas'].includes(table) }))
      throw Error('Replica conflict')
    db.prepare('UPDATE replication SET seq=seq+1 WHERE id=1').run()
    if (term !== undefined) {
      db.prepare('INSERT INTO deltas VALUES(?,?)').run(base + 1, delta)
      db.prepare('DELETE FROM deltas WHERE seq<=?').run(base + 1 - 60)
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

export async function startControl() {
  const conf = config()
  const filename = join(conf.dir, 'arbiter.sqlite')
  if (!existsSync(filename)) {
    if (process.env.JINHUA_SEED_DB) {
      const source = new DatabaseSync(resolve(process.env.JINHUA_SEED_DB), { readOnly: true })
      const staging = join(conf.dir, 'initial-' + randomUUID() + '.sqlite')
      try {
        source.prepare('SELECT head FROM realms LIMIT 1').get()
        if (source.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') throw Error('Bad seed database')
        await backup(source, staging)
      } finally {
        source.close()
      }
      renameSync(staging, filename)
    } else if (process.env.JINHUA_HA_INIT !== 'empty')
      throw Error('Arbiter database absent. Seed from backup or explicitly initialize an empty world.')
  }
  if (existsSync(filename)) {
    const existing = new DatabaseSync(filename, { readOnly: true })
    try {
      existing.prepare('SELECT head FROM realms LIMIT 1').get()
    } finally {
      existing.close()
    }
  }
  const storage = new Campaigns(filename)
  const db = storage.db
  new Accounts(db)
  storage.rooms.clear()
  if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') throw Error('Invalid arbiter image')
  for (const row of db
    .prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()) {
    if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE pk > 0 LIMIT 1').get(row.name))
      throw Error('Replication requires a primary key on ' + row.name)
  }
  db.exec(
    'CREATE TABLE IF NOT EXISTS replication(id INTEGER PRIMARY KEY,seq INTEGER NOT NULL,term INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS deltas(seq INTEGER PRIMARY KEY,change BLOB NOT NULL);INSERT OR IGNORE INTO replication VALUES(1,0,0)',
  )
  const head = () => Number(db.prepare('SELECT seq FROM replication WHERE id=1').get()!.seq)
  type NodeId = 'a' | 'b'
  type Writer = { id: NodeId; lease: string; term: number; expires: number; ready: boolean }
  let writer: Writer | undefined
  const checkTerm = db.prepare('SELECT term FROM replication WHERE id=1')
  const present = new Map<NodeId, { seq: number; seen: number }>()
  const streams = new Set<Duplex>()
  function elected() {
    if (writer && (performance.now() >= writer.expires || Number(checkTerm.get()!.term) !== writer.term)) {
      writer = undefined
      for (const conn of streams) conn.destroy()
      streams.clear()
    }
    return writer
  }
  const timer = setInterval(elected, Math.max(40, conf.ttl / 10))
  timer.unref()
  const control = createServer(async (req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    if (req.headers.authorization !== 'Bearer ' + conf.key || req.headers['x-build'] !== version)
      return send(403, { error: 'denied' })
    const id = req.headers['x-peer']
    if (id !== 'a' && id !== 'b') return send(403, { error: 'unknown node' })
    const seq = Number(req.headers['x-seq'])
    const proof = String(req.headers['x-lease'] ?? '')
    try {
      const current = elected()
      const cursor = head()
      if (req.method === 'GET' && req.url === '/state') {
        const peers = Object.fromEntries(
          [...present.entries()].filter(([, v]) => performance.now() - v.seen <= 2 * conf.ttl),
        )
        return send(200, {
          seq: cursor,
          primary: current?.id,
          term: current?.term,
          ready: !!current?.ready,
          peers,
        })
      }
      if (req.method === 'GET' && req.url === '/seed') {
        const file = join(conf.dir, 'copy-' + randomUUID() + '.sqlite')
        await backup(db, file)
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' })
        const source = createReadStream(file)
        source.on('error', () => res.destroy())
        source.on('close', () => {
          if (existsSync(file)) unlinkSync(file)
        })
        res.on('close', () => source.destroy())
        source.pipe(res)
        return
      }
      if (!Number.isSafeInteger(seq) || seq < 0 || seq > cursor) return send(409, { error: 'stale database' })
      if (req.url === '/sync' && req.method === 'GET') {
        present.set(id, { seq, seen: performance.now() })
        if (seq < cursor) {
          const next = db.prepare('SELECT change FROM deltas WHERE seq=?').get(seq + 1)
          if (!next) return send(410, { error: 'reload' })
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'x-seq': String(seq + 1) })
          res.end(next.change as Uint8Array)
          return
        }
        return send(200, { primary: current?.id, seq: cursor })
      }
      // Replay can outlast a lease. Elect only a fully restored, still current replica.
      if (req.method === 'POST' && req.url === '/claim') {
        if (current || seq !== cursor) return send(409, { error: 'election or revision changed' })
        const { term } = db.prepare('UPDATE replication SET term=term+1 WHERE id=1 RETURNING term').get()!
        writer = {
          id,
          lease: randomUUID(),
          term: Number(term),
          expires: performance.now() + conf.ttl,
          ready: false,
        }
        return send(200, { lease: writer.lease, term: writer.term })
      }
      if (!current || current.id !== id || current.lease !== proof) return send(409, { error: 'fenced' })
      if (req.method === 'POST' && req.url === '/pulse') {
        current.expires = performance.now() + conf.ttl
        current.ready = true
        present.set(id, { seq: cursor, seen: performance.now() })
        return send(200, { seq: cursor })
      }
      if (req.method === 'POST' && req.url === '/commit') {
        if (seq !== cursor) return send(409, { error: 'wrong revision' })
        const parts: Buffer[] = []
        let bytes = 0
        for await (const part of req) {
          bytes += part.length
          if (bytes > 128 * 1024 * 1024) return send(413, { error: 'batch too large' })
          parts.push(part)
        }
        // Check again after streaming, not just before reading the body.
        if (elected() !== current || seq !== head() || !bytes) return send(409, { error: 'stale writer' })
        apply(db, seq, Buffer.concat(parts), current.term)
        present.set(id, { seq: seq + 1, seen: performance.now() })
        return send(200, { seq: seq + 1 })
      }
      return send(404, { error: 'unknown operation' })
    } catch (err) {
      console.error('HA transaction failed', err)
      if (!res.headersSent) send(500, { error: 'rejected' })
    }
  })
  const gateway = createServer((req, res) => {
    const role = elected()
    if (!role?.ready) {
      res.writeHead(503, { 'Retry-After': '1' })
      res.end('Switching leader')
      return
    }
    const upstream = request(
      {
        hostname: '127.0.0.1',
        port: conf.ports[role.id],
        method: req.method,
        path: req.url,
        headers: { ...req.headers, 'x-jinhua-gate': role.lease },
      },
      (reply) => {
        if (elected() !== role) {
          reply.resume()
          res.writeHead(503)
          res.end()
          return
        }
        res.writeHead(reply.statusCode ?? 502, reply.headers)
        reply.pipe(res)
      },
    )
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(503)
      res.end()
    })
    req.on('error', () => upstream.destroy())
    res.on('close', () => {
      if (!res.writableFinished) upstream.destroy()
    })
    req.pipe(upstream)
  })
  gateway.on('upgrade', (req, client, first) => {
    const role = elected()
    if (!role?.ready || req.url !== '/api/live') return client.destroy()
    const socket = connect(conf.ports[role.id], '127.0.0.1')
    streams.add(client)
    const drop = () => {
      streams.delete(client)
      client.destroy()
      socket.destroy()
    }
    socket.on('error', drop)
    client.on('error', drop)
    socket.on('close', drop)
    client.on('close', drop)
    socket.on('connect', () => {
      if (elected() !== role) return drop()
      const headers = req.rawHeaders.reduce<string[]>((list, s, i, arr) => {
        if (i % 2 === 0 && s.toLowerCase() !== 'x-jinhua-gate') list.push(s + ': ' + arr[i + 1])
        return list
      }, [])
      socket.write(
        ['GET /api/live HTTP/1.1', ...headers, 'X-Jinhua-Gate: ' + role.lease, '', ''].join('\r\n'),
      )
      if (first.length) socket.write(first)
      socket.pipe(client).pipe(socket)
    })
  })
  control.listen(conf.control, '127.0.0.1')
  gateway.listen(conf.ingress, '127.0.0.1')
  console.log('HA gateway ready on 127.0.0.1:' + conf.ingress)
}
if (import.meta.main) await startControl()

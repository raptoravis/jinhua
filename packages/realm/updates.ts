import type { Server } from 'node:http'
import { randomUUID } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import type { Campaigns } from './campaigns.ts'
import type { Accounts } from './accounts.ts'

type Request = { room: string; account: string; session: string; guest: string; token: string; until: number }
type View = ReturnType<Campaigns['read']>
type Connection = { permit: Request; last?: View; serial: number; alive: boolean }
export function changes(last: View, next: View) {
  const { map, events, ...detail } = next
  const changed = map.filter((t) => JSON.stringify(t) !== JSON.stringify(last.map[t.id]))
  const recent = events.filter((e) => e.tick > last.tick)
  return { detail, changed, recent }
}

// A one-shot ticket binds a socket to the same projection as GET /api/world.
export class Updates {
  private accounts: Accounts
  private game: Campaigns
  private allowed?: () => boolean
  private barrier?: () => Promise<void>
  private tickets = new Map<string, Request>()
  private peers = new Map<WebSocket, Connection>()
  constructor(accounts: Accounts, game: Campaigns) {
    this.accounts = accounts
    this.game = game
  }
  issue(room: string, account: string, session: string, guest: string, token: string) {
    this.game.room(room)
    if (token) this.game.seat(room, token)
    const now = Date.now()
    for (const [id, ticket] of this.tickets) if (ticket.until < now) this.tickets.delete(id)
    if (this.tickets.size >= 256) this.tickets.delete(this.tickets.keys().next().value!)
    const id = randomUUID()
    this.tickets.set(id, { room, account, session, guest, token, until: now + 30000 })
    return id
  }
  send(socket: WebSocket, peer: Connection) {
    const { permit: r, last } = peer
    try {
      if (socket.readyState !== WebSocket.OPEN) return
      if (socket.bufferedAmount > 256 * 1024) return socket.close(1013)
      if (
        r.account !== this.accounts.identify(r.session) ||
        r.token !== this.accounts.token(r.room, r.account, r.guest)
      )
        return socket.close(1008)
      const next = this.game.read(r.room, r.token)
      const queue = this.game.queue(r.room, r.account)
      const serial = ++peer.serial
      const full = !last || next.tick !== last.tick + 1 || next.extent !== last.extent || next.tick % 60 === 0
      const payload = full ? { snapshot: next } : { since: last.tick, delta: changes(last, next) }
      const frame = JSON.stringify({ ...payload, room: r.room, tick: next.tick, serial, queue })
      const deliver = () => {
        if (this.allowed && !this.allowed()) return socket.terminate()
        if (socket.readyState === WebSocket.OPEN) socket.send(frame)
      }
      if (this.barrier)
        void this.barrier()
          .then(deliver)
          .catch(() => socket.terminate())
      else deliver()
      peer.last = next
    } catch {
      socket.close(1011)
    }
  }
  broadcast(room: string) {
    for (const [s, p] of this.peers) if (p.permit.room === room) this.send(s, p)
  }
  pause(room: string) {
    // Closing prompts the client to fetch the last committed HTTP snapshot and its paused flag.
    for (const [id, ticket] of this.tickets) if (ticket.room === room) this.tickets.delete(id)
    for (const [s, p] of this.peers) if (p.permit.room === room) s.close(1011, 'World paused')
  }
  attach(
    server: Server,
    origin?: string,
    proxyKey?: string,
    allowed?: () => boolean,
    barrier?: () => Promise<void>,
  ) {
    this.allowed = allowed
    this.barrier = barrier
    const hub = new WebSocketServer({ noServer: true, maxPayload: 128, perMessageDeflate: false })
    server.on('upgrade', (req, stream, head) => {
      const host = req.headers.host
      if (
        req.url !== '/api/live' ||
        (proxyKey && req.headers['x-jinhua-gate'] !== proxyKey) ||
        (allowed && !allowed()) ||
        !host ||
        req.headers.origin !== (origin || 'http://' + host) ||
        (origin ? host !== new URL(origin).host : !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) ||
        hub.clients.size >= 150
      )
        return stream.destroy()
      hub.handleUpgrade(req, stream, head, (s) => {
        const deadline = setTimeout(() => s.terminate(), 6000)
        s.on('error', () => s.terminate())
        s.once('close', () => {
          clearTimeout(deadline)
          this.peers.delete(s)
        })
        s.on('pong', () => {
          const peer = this.peers.get(s)
          if (peer) peer.alive = true
        })
        s.on('message', (buf) => {
          const key = buf.toString()
          const permit = this.tickets.get(key)
          this.tickets.delete(key)
          if (!permit || this.peers.has(s) || permit.until < Date.now()) return s.close(1008)
          clearTimeout(deadline)
          const peer = { permit, alive: true, serial: 0 }
          this.peers.set(s, peer)
          this.send(s, peer)
        })
      })
    })
    const clock = setInterval(() => {
      for (const [s, p] of this.peers) {
        if (!p.alive || this.accounts.identify(p.permit.session) !== p.permit.account) s.terminate()
        else {
          p.alive = false
          s.ping()
        }
      }
    }, 20000)
    clock.unref()
    server.once('drainWorlds', () => {
      for (const socket of hub.clients) socket.terminate()
    })
    server.once('close', () => {
      clearInterval(clock)
      for (const socket of hub.clients) socket.terminate()
      hub.close()
    })
  }
}

import { Journal } from './journal.ts'
import { DatabaseSync } from 'node:sqlite'
import { randomInt, randomUUID } from 'node:crypto'
import { advance, begin, view } from './chronicle.ts'
import { legislate } from './laws.ts'
import { forecast } from './forecast.ts'
import { limitations, considerations } from './advice.ts'
import type { Entry, Realm } from './chronicle.ts'
import { aligned, check, describe, describePatch, effectiveChanges, interpret, parse } from './orders.ts'
import type { Translator } from './orders.ts'
import { distances, deliveryDelay } from '../shared/src/sim/policy.ts'
import { VERSION } from '../shared/src/sim/model.ts'
import type { Faction, Patch, World } from '../shared/src/sim/model.ts'

import type { Extent } from '../shared/src/map/continent.ts'
import { resetAdministration } from '../shared/src/sim/jurisdiction.ts'
import { population, type Tile } from '../shared/src/sim/model.ts'
import { who, places } from './laws.ts'
const canSettle = (t?: Tile) => !!t && t.owner < 0 && t.epoch === 0 && population(t) > 100
export class Refused extends Error {}
type Room = { id: string; interval: number; state: Realm }
type Draft = {
  room: string
  player: number
  base: number
  expires: number
  cost: number
  patch: Patch
  land: string
}
function mandate(w: World, n: Faction) {
  return (
    n.capital +
    '|' +
    w.tiles
      .filter((t) => t.owner === n.id)
      .map((t) => t.id + '@' + t.epoch)
      .join(',')
  )
}
function validate(r: Room, player: number) {
  const n = r.state.world.nations[player]
  if (!n || n.extinctAt) throw new Refused('该势力已失去领地，无法再颁布国策。')
  return n
}

// A single writer owns the clock. Each committed head can be rebuilt from the last
// checkpoint plus the accepted orders, including orders awaiting the next tick.
export class Campaigns {
  db: DatabaseSync
  journal: Journal
  rooms = new Map<string, Room>()
  translate?: Translator
  constructor(file: string, translate?: Translator) {
    this.translate = translate
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;')
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS realms(id TEXT PRIMARY KEY,interval INTEGER NOT NULL,head INTEGER NOT NULL,snapshot TEXT NOT NULL);' +
        'CREATE TABLE IF NOT EXISTS seats(room TEXT REFERENCES realms(id),player INTEGER,token TEXT UNIQUE NOT NULL,PRIMARY KEY(room,player));' +
        'CREATE TABLE IF NOT EXISTS commands(id TEXT PRIMARY KEY,room TEXT,player INTEGER,due INTEGER,cost INTEGER,patch TEXT NOT NULL,UNIQUE(room,due,player),FOREIGN KEY(room,player) REFERENCES seats(room,player));',
    )
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS players(room TEXT NOT NULL,player INTEGER NOT NULL,account TEXT NOT NULL,PRIMARY KEY(room,player),UNIQUE(room,account),FOREIGN KEY(room,player) REFERENCES seats(room,player));' +
        'CREATE TABLE IF NOT EXISTS waiting(room TEXT REFERENCES realms(id),account TEXT NOT NULL,PRIMARY KEY(room,account));' +
        'CREATE TABLE IF NOT EXISTS listed(room TEXT PRIMARY KEY REFERENCES realms(id));',
    )
    // SQLite's replication sessions only include rows with explicit primary keys.
    if (
      !this.db
        .prepare('PRAGMA table_info(waiting)')
        .all()
        .some((x) => x.pk)
    ) {
      this.db.exec(
        'BEGIN IMMEDIATE; ALTER TABLE waiting RENAME TO legacy_queue; CREATE TABLE waiting(room TEXT REFERENCES realms(id),account TEXT NOT NULL,PRIMARY KEY(room,account)); INSERT INTO waiting SELECT room,account FROM legacy_queue ORDER BY rowid; DROP TABLE legacy_queue; COMMIT',
      )
    }
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS proposals(id TEXT PRIMARY KEY,room TEXT NOT NULL,player INTEGER NOT NULL,expires INTEGER NOT NULL,draft TEXT NOT NULL,FOREIGN KEY(room,player) REFERENCES seats(room,player))',
    )
    this.journal = new Journal(this.db)
    for (const row of this.db.prepare('SELECT * FROM realms').all()) {
      const state: Realm = JSON.parse(String(row.snapshot))
      const room = { id: String(row.id), state, interval: Number(row.interval) }
      if (state.world.rulesVersion !== VERSION || state.world.tick > Number(row.head))
        throw Error('世界存档与当前规则不符')
      while (room.state.world.tick < Number(row.head)) room.state = this.simulate(room)
      room.state.world.rulers = this.occupied(room.id)
      this.rooms.set(room.id, room)
      for (const player of room.state.world.rulers)
        if (!this.journal.previous(room.id, player).base) this.journal.start(room.id, room.state, player)
    }
  }
  dispose() {
    this.db.close()
  }
  room(id: string) {
    const room = this.rooms.get(id)
    if (!room) throw new Refused('找不到这个世界，请检查邀请链接。')
    return room
  }
  seat(id: string, token: string) {
    const seat = this.db.prepare('SELECT player FROM seats WHERE room=? AND token=?').get(id, token)
    if (!seat) throw new Refused('请先选择一个尚未入主的国家。')
    return Number(seat.player)
  }
  private occupied(room: string) {
    return this.db
      .prepare('SELECT player FROM seats WHERE room=?')
      .all(room)
      .map((r) => Number(r.player))
  }
  private candidates(room: Room) {
    const taken = this.occupied(room.id)
    return room.state.world.nations.filter((n) => !n.extinctAt && !taken.includes(n.id))
  }
  lobby() {
    return this.db
      .prepare('SELECT room FROM listed ORDER BY rowid DESC')
      .all()
      .map((row) => {
        const room = this.room(String(row.room))
        const w = room.state.world
        return {
          id: room.id,
          extent: w.tiles.length,
          speed: room.interval,
          tick: w.tick,
          players: this.occupied(room.id).length,
          seats: this.candidates(room).length,
          frontier: w.atlas ? w.tiles.filter(canSettle).length : 0,
        }
      })
  }
  wait(roomId: string, name: string, join: boolean) {
    const room = this.room(roomId)
    if (!name) throw new Refused('请登录后参与候补。')
    if (join) {
      const existing = this.db
        .prepare('SELECT player FROM players WHERE room=? AND account=?')
        .get(roomId, name)
      if (existing && !room.state.world.nations[Number(existing.player)].extinctAt)
        throw new Refused('本账号已经在此世界主政。')
      if (
        this.candidates(room).length ||
        (room.state.world.atlas && room.state.world.tiles.some((t) => canSettle(t)))
      )
        throw new Refused('仍有可选国家或无主地。')
      this.db.prepare('INSERT OR IGNORE INTO waiting(room,account) VALUES(?,?)').run(roomId, name)
    } else this.db.prepare('DELETE FROM waiting WHERE room=? AND account=?').run(roomId, name)
    return this.queue(roomId, name)
  }
  queue(roomId: string, name: string) {
    const list = this.db.prepare('SELECT account FROM waiting WHERE room=? ORDER BY rowid').all(roomId)
    return { length: list.length, rank: list.findIndex((row) => row.account === name) + 1 }
  }
  bind(room: string, token: string, name: string) {
    if (!name) throw new Refused('请登录后绑定席位。')
    const player = this.seat(room, token)
    if (!this.db.prepare('INSERT OR IGNORE INTO players VALUES(?,?,?)').run(room, player, name).changes)
      throw new Refused('账号或席位已绑定。')
    return { bound: true }
  }
  join(
    roomId: string,
    player: number,
    speed: string,
    seed = randomInt(1, 2147483647),
    extent?: Extent,
    account = '',
    province?: number,
    listed = false,
  ) {
    if (!Number.isInteger(player) || (extent !== undefined && ![64, 96, 120].includes(extent)))
      throw new Refused('请选择有效国家和大陆。')
    const room = roomId
      ? this.room(roomId)
      : {
          id: randomUUID().slice(0, 8),
          state: begin(seed, extent),
          interval: speed === 'standard' ? 240000 : 2000,
        }
    const q = this.queue(room.id, account)
    if (q.length && q.rank !== 1) throw new Refused('本世界已有候补，请等待前一位确认席位。')
    const existing = account
      ? this.db.prepare('SELECT player FROM players WHERE room=? AND account=?').get(room.id, account)
      : undefined
    if (existing && !room.state.world.nations[Number(existing.player)].extinctAt)
      throw new Refused('该账号在本世界已有席位。')
    const state = roomId ? structuredClone(room.state) : room.state
    let founding: Entry | undefined
    if (province !== undefined) {
      if (
        !roomId ||
        !state.world.atlas ||
        !Number.isInteger(province) ||
        !canSettle(state.world.tiles[province])
      )
        throw new Refused('仅能在有居民、从未被占领的无主地建国。')
      const w = state.world,
        t = w.tiles[province]
      player = w.nations.length
      w.nations.push({
        id: player,
        parent: null,
        founder: 8 + province,
        capital: province,
        policy: {},
        manuals: {},
        version: 0,
        foundedAt: w.tick,
        points: 100,
        lastOrder: w.tick - 6,
        spent: 0,
        overflow: 0,
        protectedUntil: w.tick + 60,
        extinctAt: 0,
      })
      t.epoch++
      t.owner = player
      resetAdministration(w, t, 'abandoned')
      state.counts.push({ battles: 0, trades: 0, net: 0, captured: 0, lost: 0 })
      founding = {
        tick: w.tick,
        kind: 'land',
        tile: t.id,
        line: who(player) + '在' + places[t.id] + '建国，获得一代保护。',
        parties: [player],
        public: true,
      }
      state.log.push(founding)
    } else {
      validate(room, player)
      if (this.occupied(room.id).includes(player)) throw new Refused('已有人入主，请另选一国。')
    }
    state.world.rulers = [...this.occupied(room.id), player].sort((a, b) => a - b)
    const token = randomUUID()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (!roomId)
        this.db
          .prepare('INSERT INTO realms VALUES(?,?,0,?)')
          .run(room.id, room.interval, JSON.stringify(state))
      if (
        state !== room.state &&
        !this.db
          .prepare('UPDATE realms SET snapshot=? WHERE id=? AND head=?')
          .run(JSON.stringify(state), roomId, state.world.tick).changes
      )
        throw new Refused('疆域已经改变，请重新选择。')
      if (!roomId && listed) this.db.prepare('INSERT INTO listed VALUES(?)').run(room.id)
      this.db.prepare('INSERT INTO seats VALUES(?,?,?)').run(room.id, player, token)
      this.journal.start(room.id, state, player, founding)
      if (account) {
        if (existing)
          this.db
            .prepare('INSERT OR IGNORE INTO former VALUES(?,?,?,?)')
            .run(room.id, Number(existing.player), account, state.world.tick)
        if (existing) this.db.prepare('DELETE FROM players WHERE room=? AND account=?').run(room.id, account)
        this.db.prepare('INSERT INTO players VALUES(?,?,?)').run(room.id, player, account)
        this.db.prepare('DELETE FROM waiting WHERE room=? AND account=?').run(room.id, account)
      }
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
    room.state = state
    this.rooms.set(room.id, room)
    return { room: room.id, token }
  }
  private pending(r: Room, player: number) {
    return this.db
      .prepare('SELECT cost,due,patch FROM commands WHERE room=? AND player=? AND due>?')
      .get(r.id, player, r.state.world.tick)
  }
  read(roomId: string, token: string) {
    if (!roomId) return { ...view(begin(42), null, []), room: '', interval: 2000 }
    const room = this.room(roomId)
    const player = token ? this.seat(roomId, token) : null
    const order = player !== null ? this.pending(room, player) : null
    return {
      ...view(room.state, player, this.occupied(roomId)),
      room: roomId,
      interval: room.interval,
      previous: player !== null ? this.journal.previous(roomId, player).base : null,
      considerations:
        player === null ? [] : considerations(room.state.world, room.state.world.nations[player]),
      pending: order
        ? { cost: order.cost, due: order.due, orders: describePatch(JSON.parse(String(order.patch))) }
        : null,
    }
  }
  async review(roomId: string, token: string, text: string, model = false, translate = this.translate) {
    const room = this.room(roomId)
    const player = this.seat(roomId, token)
    if (!text.trim() || text.length > 480) throw new Refused('请写下 1–480 个字的国策。')
    if (model && !translate) throw new Refused('此服未配置模型。')
    const before = room.state.world
    const current = validate(room, player)
    let custom = legislate(before, current, text)
    let normalized: string | undefined
    const complex =
      /\d|[一二两三四五六七八九十](?:季|成|代|年|月|币)|[若旱]|当.+时|如果|一旦|每当|研制|遇袭|征税|授田|币|贸易协定/.test(
        custom.remaining,
      )
    if (
      model &&
      complex &&
      translate?.rewrite &&
      !custom.issues.length &&
      parse(custom.remaining).issues.length
    ) {
      try {
        const candidate = await translate.rewrite(custom.remaining)
        if (!aligned(custom.remaining, candidate)) throw Error('改写与原令不符')
        // Preserve independently understood clauses and revalidate all new ones locally.
        const original = parse(custom.remaining)
        const verbatim = legislate(before, current, candidate)
        const mapped = verbatim.remaining ? parse(verbatim.remaining) : { patch: {} as Patch, issues: [] }
        if (
          !Object.keys(original.patch).some(
            (k) =>
              JSON.stringify(original.patch[k as keyof Patch]) !==
              JSON.stringify(mapped.patch[k as keyof Patch]),
          ) &&
          !mapped.issues.length &&
          !verbatim.issues.length
        ) {
          const extra = custom.code ?? current.policy.code ?? []
          const supplement =
            verbatim.code?.filter(
              (l) => !current.policy.code?.some((prior) => JSON.stringify(prior) === JSON.stringify(l)),
            ) ?? []
          if (
            verbatim.plans ||
            verbatim.cards ||
            supplement.some((l) => extra.some((p) => p.name === l.name))
          ) {
            if (!custom.code && !custom.plans && !custom.cards) {
              custom = verbatim
              normalized = candidate
            }
          } else {
            custom = {
              ...custom,
              remaining: verbatim.remaining,
              code: supplement.length ? [...extra, ...supplement] : custom.code,
            }
            normalized = candidate
          }
        }
      } catch {
        /* Unsupported language stays in the original review. */
      }
    }
    const parsed =
      custom.remaining || (!custom.code && !custom.cards && !custom.plans)
        ? await interpret(custom.remaining, model && !complex ? translate : undefined)
        : { patch: {} as Patch, issues: [] as string[], source: '本地制度编译' }
    if (normalized) parsed.source = '模型拟定 · 请核对 ' + normalized
    if (custom.code) parsed.patch.code = custom.code
    if (custom.plans) parsed.patch.plans = custom.plans.length ? custom.plans : 'AUTO'
    if (custom.cards) parsed.patch.cards = custom.cards.length ? custom.cards : 'AUTO'
    parsed.issues.push(...custom.issues)
    // The clock keeps ticking during model calls. Always price against the current state.
    const w = room.state.world
    const n = validate(room, player)
    if (n.version !== current.version || mandate(w, n) !== mandate(before, current))
      throw new Refused('审议期间国策或领地变化，请再试一次。')
    const patch = effectiveChanges(n, parsed.patch)
    const lines = describePatch(patch).map((item) => ({
      ...item,
      old: n.policy[item.key] === undefined ? '自发' : describe(item.key, n.policy[item.key]).label,
    }))
    const unchanged = describePatch(parsed.patch)
      .filter((s) => !Object.hasOwn(patch, s.key))
      .map((s) => s.label)
    const issues = [...parsed.issues]
    const cost = check(w, n, patch)
    if (!issues.length && typeof cost === 'string') issues.push(cost)
    const hops = distances(w, n)
    const delivery = w.tiles
      .filter((t) => t.owner === n.id)
      .map((t) => ({ tile: t.id, delay: hops.has(t.id) ? deliveryDelay(w, t, hops.get(t.id)!) : null }))
    const summary = {
      lines,
      issues,
      unchanged,
      delivery,
      source: parsed.source,
      risks: limitations(w, n, patch),
    }
    if (issues.length || typeof cost === 'string') {
      if (parsed.issues.length && !model) {
        this.db
          .prepare('INSERT OR REPLACE INTO concepts VALUES(?,?,?,?,?)')
          .run(roomId, player, text, JSON.stringify(issues), Date.now())
        this.db
          .prepare(
            'DELETE FROM concepts WHERE rowid IN (SELECT rowid FROM concepts WHERE room=? AND player=? ORDER BY created DESC LIMIT -1 OFFSET 24)',
          )
          .run(roomId, player)
      }
      return { ...summary, cost: null, id: null }
    }
    const id = randomUUID()
    const expires = w.tick + 60
    // Store only the validated contract. Neither a personal API key nor the player's prompt is required on promotion.
    const draft: Draft = { room: room.id, player, cost, expires, patch, base: n.version, land: mandate(w, n) }
    this.db
      .prepare('INSERT INTO proposals VALUES(?,?,?,?,?)')
      .run(id, room.id, player, expires, JSON.stringify(draft))
    this.db
      .prepare(
        'DELETE FROM proposals WHERE rowid IN (SELECT rowid FROM proposals WHERE room=? AND player=? ORDER BY rowid DESC LIMIT -1 OFFSET 24)',
      )
      .run(room.id, player)
    return { ...summary, cost, id, expires, base: n.version, forecast: forecast(w, n, patch) }
  }
  confirm(roomId: string, token: string, id: string) {
    const room = this.room(roomId)
    const player = this.seat(roomId, token)
    const prior = this.db
      .prepare('SELECT due,cost FROM commands WHERE room=? AND player=? AND id=?')
      .get(roomId, player, id)
    if (prior) return { due: Number(prior.due), cost: Number(prior.cost) }
    const found = this.db
      .prepare('SELECT draft FROM proposals WHERE room=? AND player=? AND id=?')
      .get(roomId, player, id)
    const d = found ? (JSON.parse(String(found.draft)) as Draft) : undefined
    const w = room.state.world
    const n = validate(room, player)
    if (!d || d.room !== roomId || d.player !== player || w.tick >= d.expires)
      throw new Refused('草案已失效，请重新审议。')
    if (n.version !== d.base || mandate(w, n) !== d.land || check(w, n, d.patch) !== d.cost)
      throw new Refused('疆域、国策或所需执行力已变化，请重新审议。')
    if (this.pending(room, player)) throw new Refused('已有一份政令等待下一步颁布。')
    const due = w.tick + 1
    if (due - n.lastOrder < 6) throw new Refused('上次政令仍在冷却，请稍后确认。')
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db
        .prepare('INSERT INTO commands VALUES(?,?,?,?,?,?)')
        .run(id, roomId, player, due, d.cost, JSON.stringify(d.patch))
      this.db.prepare('DELETE FROM proposals WHERE id=?').run(id)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    return { due, cost: d.cost }
  }
  private simulate(room: Room) {
    const old = room.state.world
    const orders = this.db
      .prepare('SELECT player,cost,patch FROM commands WHERE room=? AND due=? ORDER BY player')
      .all(room.id, old.tick + 1)
    const next = advance(
      room.state,
      orders.map((row) => ({
        kind: 'policy',
        nation: Number(row.player),
        patch: JSON.parse(String(row.patch)),
      })),
    )
    for (const order of orders) {
      const i = Number(order.player)
      if (next.world.nations[i].spent - old.nations[i].spent !== Number(order.cost))
        throw Error('政令结算与报价不符')
    }
    return next
  }
  tick(id: string) {
    const room = this.room(id)
    const next = this.simulate(room)
    const head = next.world.tick
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const saved =
        head % 60 === 0
          ? this.db
              .prepare('UPDATE realms SET head=?,snapshot=? WHERE id=? AND head=?')
              .run(head, JSON.stringify(next), id, head - 1)
          : this.db.prepare('UPDATE realms SET head=? WHERE id=? AND head=?').run(head, id, head - 1)
      if (!saved.changes) throw Error('世界时钟存在多个写入者')
      this.db.prepare('DELETE FROM proposals WHERE room=? AND expires<=?').run(id, head)
      this.journal.save(id, next)
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
    room.state = next
  }
}

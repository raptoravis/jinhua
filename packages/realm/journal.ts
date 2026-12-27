import { randomUUID } from 'node:crypto'
import { deflateSync, inflateSync } from 'node:zlib'
import type { DatabaseSync } from 'node:sqlite'
import { population, sum } from '../shared/src/sim/model.ts'
import type { Entry, Realm } from './chronicle.ts'
import { who, places } from './laws.ts'

type Baseline = { id: number; tick: number; pop: number; counts: Realm['counts'][number] }
type Receipt = { room: string; player: number; from: number; last: number; base?: Baseline; expires: number }
export function baseline(state: Realm, player: number): Baseline {
  return {
    id: player,
    tick: state.world.tick,
    pop: Math.round(sum(state.world.tiles.filter((t) => t.owner === player).map(population))),
    counts: structuredClone(state.counts[player]),
  }
}
type Frame = {
  step: number
  weather: string
  epoch: number
  tiles: {
    owner: number
    capital: boolean
    pop: number
    food: number
    guard: number
    supply: number
    damage: number
  }[]
  leaders: number[]
}
function recordFrame(s: Realm): Frame {
  const w = s.world
  return {
    step: w.tick,
    weather: ['丰年', '旱季', '冰期', '大疫', '地动'][Math.floor(Math.max(0, w.tick - 1) / 300) % 5],
    epoch: Math.floor((w.tick + 300) / 1500),
    tiles: w.tiles.map((t) => ({
      owner: t.owner,
      capital: t.owner >= 0 && w.nations[t.owner].capital === t.id,
      pop: Math.round(population(t)),
      food: Math.round(t.free),
      guard: Math.round(t.lastGarrison),
      supply: Math.round(t.lastSupply * 100),
      damage: Math.round(t.ruin * 100),
    })),
    leaders: w.nations.filter((n) => !n.extinctAt).map((n) => n.id),
  }
}
export class Journal {
  db: DatabaseSync
  receipts = new Map<string, Receipt>()
  snapshots = new Map<string, Baseline>()
  constructor(db: DatabaseSync) {
    this.db = db
    db.exec(
      'CREATE TABLE IF NOT EXISTS annals(room TEXT NOT NULL,tick INTEGER NOT NULL,entries BLOB NOT NULL, PRIMARY KEY(room,tick));' +
        'CREATE TABLE IF NOT EXISTS frames(room TEXT NOT NULL,tick INTEGER NOT NULL,frame BLOB NOT NULL,PRIMARY KEY(room,tick));' +
        'CREATE TABLE IF NOT EXISTS landscapes(room TEXT,epoch INTEGER,atlas BLOB,PRIMARY KEY(room,epoch));' +
        'CREATE TABLE IF NOT EXISTS reading(room TEXT, player INTEGER, cursor INTEGER NOT NULL, baseline TEXT NOT NULL, PRIMARY KEY(room,player));' +
        'CREATE TABLE IF NOT EXISTS former(room TEXT,player INTEGER,account TEXT,lastTick INTEGER, PRIMARY KEY(room,player));' +
        'CREATE TABLE IF NOT EXISTS concepts(room TEXT,player INTEGER, text TEXT, issues TEXT, created INTEGER, PRIMARY KEY(room,player,text));',
    )
  }
  start(room: string, s: Realm, player: number, founding?: Entry) {
    const tick = s.world.tick
    const row = this.db.prepare('SELECT entries FROM annals WHERE room=? AND tick=?').get(room, tick)
    const entries: Entry[] = row ? JSON.parse(inflateSync(row.entries as Uint8Array).toString()) : []
    const cursor = tick * 10000 + entries.length - 1
    if (founding) {
      // Joins run between clock ticks. Append to the committed batch without changing existing event IDs.
      entries.push(founding)
      this.db
        .prepare('INSERT OR REPLACE INTO annals VALUES(?,?,?)')
        .run(room, tick, deflateSync(JSON.stringify(entries)))
      // Older saves acknowledged the entire tick, including slots not yet written.
      this.db
        .prepare('UPDATE reading SET cursor=? WHERE room=? AND cursor=?')
        .run(cursor, room, tick * 10000 + 9999)
    }
    this.db
      .prepare('INSERT OR IGNORE INTO reading VALUES(?,?,?,?)')
      .run(room, player, cursor, JSON.stringify(baseline(s, player)))
    this.frame(room, s)
  }
  frame(room: string, s: Realm) {
    const frame = recordFrame(s)
    if (
      s.world.atlas &&
      !this.db.prepare('SELECT 1 FROM landscapes WHERE room=? AND epoch=?').get(room, frame.epoch)
    ) {
      this.db
        .prepare('INSERT INTO landscapes VALUES(?,?,?)')
        .run(room, frame.epoch, deflateSync(JSON.stringify(s.world.atlas)))
    }
    this.db
      .prepare('INSERT OR REPLACE INTO frames VALUES(?,?,?)')
      .run(room, s.world.tick, deflateSync(JSON.stringify(frame)))
  }
  save(room: string, s: Realm) {
    const step = s.world.tick,
      active = new Set(s.world.rulers)
    const events = s.log.filter((e) => e.tick === step && (e.public || e.parties.some((p) => active.has(p))))
    if (events.length)
      this.db.prepare('INSERT INTO annals VALUES(?,?,?)').run(room, step, deflateSync(JSON.stringify(events)))
    if (step % 12 === 0 || events.some((e) => e.kind === 'land')) this.frame(room, s)
  }
  previous(room: string, player: number) {
    const row = this.db
      .prepare('SELECT cursor,baseline FROM reading WHERE room=? AND player=?')
      .get(room, player)
    return {
      cursor: Number(row?.cursor ?? -1),
      base: row ? (JSON.parse(String(row.baseline)) as Baseline) : null,
    }
  }
  open(room: string, s: Realm, player: number, before?: number, last?: number, history = false, filter = '') {
    const prior = this.previous(room, player)
    const upper = Math.max(0, Math.min(last ?? s.world.tick, s.world.tick))
    const frozenKey = room + '|' + player + '|' + upper
    if (!history && upper === s.world.tick) {
      if (this.snapshots.size >= 1024) this.snapshots.delete(this.snapshots.keys().next().value!)
      this.snapshots.set(frozenKey, baseline(s, player))
    }
    const start = history ? (before ?? -1) : prior.cursor
    const rows = this.db
      .prepare('SELECT tick,entries FROM annals WHERE room=? AND tick>=? AND tick<=? ORDER BY tick LIMIT 101')
      .all(room, Math.max(0, Math.floor(start / 10000)), upper)
    let cursor = start
    const events: Entry[] = []
    let hasMore = false
    for (const r of rows) {
      const list: Entry[] = JSON.parse(inflateSync(r.entries as Uint8Array).toString())
      for (const [i, e] of list.entries()) {
        const id = e.tick * 10000 + i
        if (id <= start) continue
        if (
          (e.public || e.parties.includes(player)) &&
          (!filter || e.line.includes(filter) || e.kind === filter)
        ) {
          if (events.length === 36) {
            hasMore = true
            break
          }
          events.push(e)
        }
        cursor = id
      }
      if (hasMore) break
    }
    if (rows.length === 101 && Number(rows.at(-1)!.tick) < upper) hasMore = true
    // Subsequent founders can still append public events at this same tick.
    if (!hasMore) cursor = Math.max(cursor, upper * 10000 - 1)
    let id: string | undefined
    if (!history && cursor > start) {
      for (const [k, r] of this.receipts) if (r.expires < Date.now()) this.receipts.delete(k)
      if (this.receipts.size >= 1024) this.receipts.delete(this.receipts.keys().next().value!)
      id = randomUUID()
      this.receipts.set(id, {
        room,
        player,
        from: start,
        last: cursor,
        base: !hasMore ? this.snapshots.get(frozenKey) : undefined,
        expires: Date.now() + 300000,
      })
    }
    return { events, cursor, id, hasMore, upper }
  }
  acknowledge(room: string, player: number, id: string) {
    const r = this.receipts.get(id)
    if (!r || r.room !== room || r.player !== player || r.expires < Date.now()) return false
    const prev = this.previous(room, player)
    if (prev.cursor < r.from) return false
    if (prev.cursor < r.last) {
      this.db
        .prepare('INSERT OR REPLACE INTO reading VALUES(?,?,?,?)')
        .run(room, player, r.last, JSON.stringify(r.base ?? prev.base))
    }
    return true
  }
  frames(room: string, player: number, until: number) {
    const list = this.db
      .prepare('SELECT frame FROM frames WHERE room=? AND tick<=? ORDER BY tick DESC LIMIT 120')
      .all(room, until)
    let last = -1
    return list.reverse().map((r) => {
      const f: Frame = JSON.parse(inflateSync(r.frame as Uint8Array).toString())
      const atlas =
        f.epoch !== last
          ? this.db.prepare('SELECT atlas FROM landscapes WHERE room=? AND epoch=?').get(room, f.epoch)
          : undefined
      last = f.epoch
      return {
        tick: f.step,
        climate: f.weather,
        epoch: f.epoch,
        atlas: atlas ? JSON.parse(inflateSync(atlas.atlas as Uint8Array).toString()) : undefined,
        states: f.leaders.map((id) => ({ id, name: who(id) })),
        tiles: f.tiles.map((t, id) => ({
          id,
          name: places[id],
          owner: t.owner,
          capital: t.capital,
          ...(t.owner === player
            ? { pop: t.pop, grain: t.food, guard: t.guard, supply: t.supply, damage: t.damage }
            : {}),
        })),
      }
    })
  }
}

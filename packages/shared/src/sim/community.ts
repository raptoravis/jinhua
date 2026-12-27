import { moveRepresentatives } from './registry.ts'
import { closedWall, effect } from './doctrines.ts'
import { clue, auditWorkshop } from '../civilization/workshop.ts'
import { receiveFaith } from '../civilization/religion.ts'
import type { Method } from '../civilization/types.ts'
import { dimensions, draw, emit, GENERATION, mix, population, q, SEASON, split, sum } from './model.ts'
import type { Tile, World } from './model.ts'
import { has, portion, hostile } from './statutes.ts'

export type Circle = { kind: '行会' | '保甲'; since: number; quiet: number; work: number }
export type Cohort = { from: number; number: number; exempt: number; service: number }
export type Technique = { ingredients: [Method, Method]; origin: number; used: number; age: number }

export function migrate(w: World) {
  if (!w.incursions) return
  const occupied = new Set<number>()
  for (const a of w.tiles) {
    if (a.owner < 0 || occupied.has(a.id) || a.m + a.f < 30) continue
    const prior = a.history.at(-1)
    if (!prior || (!prior.attacked && prior.shortage < prior.need * 0.1 && a.politics?.stage !== 'REVOLT'))
      continue
    const b = a.near
      .map((i) => w.tiles[i])
      .filter(
        (t) =>
          !occupied.has(t.id) &&
          t.owner >= 0 &&
          t.owner !== a.owner &&
          (has(t, '接纳') ||
            (w.atlas &&
              !has(t, '拒入') &&
              !hostile(w, a.owner, t.owner) &&
              t.lastSupply >= 0.98 &&
              t.free > 3000)) &&
          !has(t, '拒入') &&
          !closedWall(a, t) &&
          t.free > 10 &&
          population(t) < t.land,
      )
      .sort((l, r) => Number(has(r, '募匠')) - Number(has(l, '募匠')) || r.free - l.free)[0]
    if (!b) continue
    const candidates = Math.floor(
      Math.min((a.f + a.m) * 0.03 * effect(b, 'influx'), b.free / 2, b.land - population(b), 80),
    )
    const willing = has(b, '宣誓')
      ? Math.max(
          0.2,
          Math.min(
            0.95,
            0.65 +
              portion(b, '免税期') * 0.05 -
              portion(b, '服役期') * 0.03 -
              (hostile(w, a.owner, b.owner) ? 0.2 : 0),
          ),
        )
      : 1
    const max = Math.floor(candidates * willing)
    if (max < 1) continue
    const [f, m] = split(max, [a.f, a.m])
    const previous = population(b)
    mix(b, previous, a, max)
    for (const k of dimensions)
      b.culture[k] = split(
        1,
        b.culture[k].map((v, i) => v * previous + a.culture[k][i] * max),
      )
    a.m = q(a.m - m)
    a.f = q(a.f - f)
    b.m = q(b.m + m)
    b.f = q(b.f + f)
    a.book.departures = q(a.book.departures + max)
    b.book.arrivals = q(b.book.arrivals + max)
    b.free = q(b.free - 2 * max)
    b.book.consumed = q(b.book.consumed + 2 * max)
    const representative = a.adults.find((x) => x.m + x.f > 0)
    if (representative) {
      const arrivals = { ...structuredClone(representative), m, f, ancestry: a.ancestry, g: a.g }
      moveRepresentatives(w, a, b, arrivals, has(b, '护教'))
      b.adults.push(arrivals)
    }
    const exempt = w.tick + portion(b, '免税期') * GENERATION,
      service = w.tick + portion(b, '服役期') * SEASON
    if (exempt > w.tick || service > w.tick)
      (b.settlers ??= []).push({ number: max, from: a.id, exempt, service })
    if (has(b, '护教') && a.faiths.length) receiveFaith(w, b, a, a.faiths[0])
    const artisan =
      has(b, '募匠') &&
      a.workshop?.skills.find(
        (s) => s.successes >= 2 && !b.workshop?.skills.some((x) => x.method === s.method),
      )
    if (artisan && b.workshop) clue(b.workshop, artisan.method, artisan.source, artisan.careful, a.id)
    emit(
      w,
      b,
      'migration',
      JSON.stringify({
        from: a.id,
        number: max,
        declined: candidates - max,
        artisan: artisan && artisan.method,
      }),
    )
    occupied.add(a.id)
    occupied.add(b.id)
  }
}
export function migrantShare(t: Tile, role: 'exempt' | 'service') {
  if (!t.settlers?.length) return 0
  const n = sum(t.settlers.filter((s) => s[role] > 0).map((s) => s.number))
  return Math.min(1, n / Math.max(1, population(t)))
}
export function expireTerms(w: World, t: Tile) {
  if (!t.settlers) return
  for (const c of t.settlers) {
    if (w.tick > c.service) c.service = 0
    if (w.tick > c.exempt) c.exempt = 0
  }
  t.settlers = t.settlers.filter((c) => c.service || c.exempt)
}

// Local organizations claim a share of this season's labor and consume supplies.
export function societies(w: World, t: Tile, budget?: { guild: number; watch: number }) {
  if (!w.incursions || !t.economy || t.owner < 0 || !population(t)) return
  const s = t.history.at(-1),
    pool = t.workshop
  if (t.circle?.kind === '保甲') {
    t.watch = t.circle
    delete t.circle
  }
  const automatic = w.invent && (!!w.atlas || w.tick >= 180)
  const wantsWatch = has(t, '保甲') || (automatic && !!s?.attacked)
  const wantsGuild =
    has(t, '行会') || (automatic && (pool?.skills.filter((x) => x.successes >= 2).length ?? 0) >= 2)
  for (const key of ['circle', 'watch'] as const) {
    const requested = key === 'circle' ? wantsGuild : wantsWatch
    const kind = key === 'circle' ? '行会' : '保甲'
    const current = t[key]
    if (current && !requested && ++current.quiet >= 4) {
      emit(w, t, 'organization', kind + '因缺少支持而解散')
      delete t[key]
    }
    if (!current && requested) {
      t[key] = { kind, since: w.tick, quiet: 0, work: 0 }
      emit(w, t, 'organization', kind + '成立')
    } else if (current && requested) current.quiet = 0
  }
  const work = q(
    t.economy.ledger.civic / Math.max(1, Number(!!t.circle) + Number(!!t.watch) + Number(!!t.association)),
  )
  if (t.watch) t.watch.work = budget?.watch ?? work
  const c = t.circle
  if (c) {
    c.work = budget?.guild ?? work
    if (c.kind === '行会' && c.work >= 1 && pool) {
      const skill = pool.skills.find((x) => x.successes >= 2)
      if (skill) {
        skill.age = 0
        const local = pool.skills.filter((x) => x.successes >= 2).map((x) => x.method)
        if (local.length >= 2 && !t.technique) {
          const i = Math.floor(draw(w.seed, t.id, w.tick, 950) * local.length)
          t.technique = {
            ingredients: [local[i], local[(i + 1) % local.length]],
            origin: t.id,
            age: 0,
            used: 0,
          }
          emit(w, t, 'innovation', JSON.stringify(t.technique))
        }
      }
    }
  }
  if (!pool) return
  const method = t.technique
  if (!method) return
  const [a, b] = method.ingredients
  const canUse =
    pool.remaining >= 2 &&
    pool.stock[a] > 0 &&
    pool.stock[b] > 0 &&
    method.ingredients.every((k) => pool.skills.some((x) => x.method === k && x.successes >= 2))
  if (canUse) {
    pool.stock[a]--
    pool.used[a]++
    pool.stock[b]--
    pool.used[b]++
    pool.remaining -= 2
    pool.stats.spent += 2
    const skill = pool.skills.find((x) => x.successes < 2)
    if (skill) skill.careful = true
    for (const id of t.near) {
      const peer = w.tiles[id]
      if (
        !peer.workshop ||
        peer.owner < 0 ||
        hostile(w, t.owner, peer.owner) ||
        closedWall(t, peer) ||
        peer.technique ||
        !w.contact
      )
        continue
      if (draw(w.seed, t.id, w.tick, id, 951) < 0.22) {
        peer.technique = { ingredients: [a, b], origin: method.origin, used: 0, age: 0 }
        emit(w, peer, 'innovation', JSON.stringify(peer.technique))
        break
      }
    }
    method.age = 0
    method.used++
    auditWorkshop(pool)
  } else if (++method.age >= 10) {
    delete t.technique
    emit(w, t, 'organization', '工坊因十季未能复用而失去组合工艺')
  }
}

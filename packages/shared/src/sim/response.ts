import { population, grain, terrain, emit, q, doctrines } from './model.ts'
import type { Tile, World, Input, Policy } from './model.ts'
import { friendly, treaty } from './statutes.ts'
export const roles = ['粮仓', '要塞', '劫掠前线', '军屯', '焦土缓冲带'] as const
export type Response =
  | { op: 'ROLE'; value: (typeof roles)[number] }
  | { op: 'RATE'; delta: number }
  | { op: 'MOVE' | 'SUPPLY' | 'TARGET'; other: number }
  | { op: 'TACTIC'; value: NonNullable<Policy['combat']> }
  | { op: 'RULE'; value: NonNullable<Policy['conquest']> }
export type GuardPlan = {
  name: string
  anchor: number
  when: '粮比' | '敌我比' | '人口下降' | '天灾' | '袭扰' | '疫病' | '驻军比'
  value: number
  actions: Response[]
  cooldown: number
}
export type Temporary = Partial<Record<Response['op'], { until: number; action: Response }>>
export function temporary<K extends 'ROLE' | 'RATE' | 'TACTIC' | 'RULE' | 'TARGET'>(t: Tile, key: K) {
  return t.special?.[key]?.action as (Response & { op: K }) | undefined
}
export function authorized(w: World, owner: number, p: GuardPlan) {
  const t = w.tiles[p.anchor]
  if (
    !t ||
    t.owner !== owner ||
    !Array.isArray(p.actions) ||
    p.actions.length < 1 ||
    p.actions.length > 3 ||
    !Number.isInteger(p.cooldown) ||
    p.cooldown < 10 ||
    p.cooldown > 600
  )
    return false
  const ranges = {
    粮比: [10, 80],
    敌我比: [100, 300],
    人口下降: [0, 0],
    天灾: [1, 3],
    袭扰: [0, 0],
    疫病: [20, 80],
    驻军比: [0, 100],
  }
  if (
    !Object.hasOwn(ranges, p.when) ||
    !Number.isInteger(p.value) ||
    p.value < ranges[p.when][0] ||
    p.value > ranges[p.when][1]
  )
    return false
  const ops = new Set<string>()
  for (const a of p.actions) {
    if (!a || ops.has(a.op)) return false
    ops.add(a.op)
    switch (a.op) {
      case 'TACTIC':
        if (!doctrines.includes(a.value)) return false
        break
      case 'ROLE':
        if (!roles.includes(a.value)) return false
        break
      case 'RULE':
        if (!['AUTONOMY', 'ENSLAVE', 'ASSIMILATE_WOMEN', 'MASSACRE'].includes(a.value)) return false
        break
      case 'RATE':
        if (!Number.isInteger(a.delta) || a.delta === 0 || Math.abs(a.delta) > 25) return false
        break
      case 'MOVE':
      case 'TARGET':
      case 'SUPPLY': {
        const dest = w.tiles[a.other]
        if (
          !dest ||
          !t.near.includes(a.other) ||
          (a.op === 'TARGET'
            ? dest.owner === owner || friendly(treaty(w, owner, dest.owner))
            : dest.owner !== owner)
        )
          return false
        break
      }
      default:
        return false
    }
  }
  return true
}
export function planFee(w: World, nation: number, next: GuardPlan[], old: GuardPlan[] = []) {
  if (
    !w.incursions ||
    !Array.isArray(next) ||
    next.length > 4 ||
    next.some((p) => !p || !/^[\u4e00-\u9fffA-Za-z0-9]{1,16}$/.test(p.name))
  )
    return
  if (new Set(next.map((p) => p.name)).size !== next.length) return
  let change = old.filter((p) => !next.some((n) => n.name === p.name)).length
  for (const p of next) {
    if (old.some((a) => JSON.stringify(p) === JSON.stringify(a))) continue
    if (!authorized(w, nation, p)) return
    change++
  }
  return change * 12
}
function trigger(w: World, t: Tile, p: GuardPlan) {
  switch (p.when) {
    case '粮比':
      return t.free * 100 < t.capacity * p.value
    case '敌我比': {
      const army = t.near
        .map((i) => w.tiles[i])
        .filter((n) => n.owner >= 0 && n.owner !== t.owner && !friendly(treaty(w, n.owner, t.owner)))
        .reduce((s, n) => s + n.lastGarrison, 0)
      return army > 0 && army * 100 > p.value * t.lastGarrison
    }
    case '人口下降':
      return t.census !== undefined && population(t) < t.census
    case '天灾':
      return terrain(w) === ['', 'drought', 'freeze', 'plague'][p.value]
    case '袭扰':
      return t.raided === w.tick - 1
    case '疫病':
      return t.disease * 100 > p.value
    case '驻军比':
      return t.m > 0 && t.lastGarrison * 100 < t.m * p.value
  }
}
// Reserve against the same opening snapshot. No writes on a skipped rule.
export function respond(w: World, occupied: Set<number>) {
  const moves: Input[] = [],
    locked = new Set(occupied)
  for (const t of w.tiles) {
    for (const key of Object.keys(t.special ?? {}) as Response['op'][])
      if (t.special![key]!.until <= w.tick) delete t.special![key]
    if (t.owner < 0) continue
    for (const p of t.local.plans ?? []) {
      if (p.anchor !== t.id || !trigger(w, t, p)) continue
      const pending: Input[] = [],
        used = new Set<number>()
      const stop = p.actions.some((a) => {
        if (t.special?.[a.op] || (t.cooldowns?.[a.op] ?? 0) > w.tick) return true
        if (a.op === 'RATE') return q(t.rate + a.delta / 100) < 0.1 || q(t.rate + a.delta / 100) > 0.85
        if (a.op === 'TARGET')
          return (
            w.tick <= w.nations[t.owner].protectedUntil ||
            w.tick <= (w.nations[w.tiles[a.other]?.owner]?.protectedUntil ?? 0)
          )
        if (a.op !== 'SUPPLY' && a.op !== 'MOVE') return false
        const b = w.tiles[a.other]
        if (!b || locked.has(t.id) || locked.has(b.id)) return true
        used.add(t.id)
        used.add(b.id)
        if (a.op === 'SUPPLY') {
          const amount = q(Math.min(0.1 * b.free, t.capacity - grain(t)))
          if (amount <= 0) return true
          pending.push({ kind: 'transfer', from: b.id, to: t.id, nation: t.owner, amount })
        } else {
          if (population(t) <= 0) return true
          pending.push({ kind: 'evacuate', from: t.id, to: b.id, nation: t.owner })
        }
        return false
      })
      if (stop || !authorized(w, t.owner, p)) {
        if (!p.actions.some((a) => (t.cooldowns?.[a.op] ?? 0) > w.tick)) emit(w, t, 'skipPlan', p.name)
        continue
      }
      for (const id of used) locked.add(id)
      for (const a of p.actions) {
        ;(t.cooldowns ??= {})[a.op] = w.tick + p.cooldown
        if (a.op !== 'SUPPLY' && a.op !== 'MOVE') (t.special ??= {})[a.op] = { until: w.tick + 4, action: a }
      }
      moves.push(...pending)
      emit(w, t, 'executePlan', p.name)
    }
  }
  return moves
}

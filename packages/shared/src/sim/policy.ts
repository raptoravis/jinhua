import { resetAdministration } from './jurisdiction.ts'
import { planFee } from './response.ts'
import { cards, effect, active } from './doctrines.ts'
import { codeFee, validCode } from './statutes.ts'
import { rotationCrops } from './crops.ts'
import { DEFAULT_TAX, DEFAULT_LABOR } from './economy.ts'
import {
  contingencies,
  reactions,
  clamp,
  customs,
  dimensions,
  doctrines,
  emit,
  grain,
  population,
  presets,
  q,
  split,
  sum,
} from './model.ts'
import type { Clause, Dispatch, Faction, Input, Patch, Policy, Tile, World } from './model.ts'
import { unlock, valid, fiscal } from '../practices/index.ts'

const ranges: Record<string, number[]> = {
  rate: [0.1, 0.85],
  taxRate: [0, 0.4],
  laborRate: [0, 0.25],
  training: [0, 1],
  threshold: [0.5, 3],
  share: [0, 0.85],
  retreat: [0.05, 0.5],
}
const options: Record<string, readonly string[]> = {
  onAttack: reactions,
  onHunger: reactions,
  onDrought: reactions,
  embargo: ['1', '2', '3'],
  ...customs,
  response: ['CONCILIATE', 'ENFORCE'],
  worship: ['PRIVATE', 'PUBLIC'],
  workshop: ['TRAIN', 'CLOSED'],
  irrigation: ['RAIN', 'CANAL', 'POWER'],
  cropping: ['MONO', 'ROTATE', 'FALLOW', ...rotationCrops],
  herding: ['GRAZE', 'STALL', 'CULL'],
  seedTrade: ['OPEN', 'DOMESTIC', 'CLOSED'],
  waterRule: ['PRIORITY', 'SHARE', 'RELEASE'],
  breeding: ['SAVE', 'SELECT', 'CROSS'],
  landPolicy: ['FREEHOLD', 'EQUAL_USE', 'COMMON_FIELD'],
  taxBase: ['HARVEST', 'LAND', 'HEAD'],
  combat: doctrines,
  preset: presets,
  welfare: ['FAMILY_CARE', 'RUTHLESS_YOUTH', 'BENEVOLENT_FULL'],
  women: ['PROTECTED_REAR', 'LOGISTICS_AUX', 'EQUAL_COMBAT'],
  conquest: ['AUTONOMY', 'MASSACRE', 'ENSLAVE', 'ASSIMILATE_WOMEN'],
}
const initial: Record<string, number> = {
  rate: 0.2,
  taxRate: DEFAULT_TAX,
  laborRate: DEFAULT_LABOR,
  training: 0,
  threshold: 1.2,
  share: 0.5,
  retreat: 0.15,
}

export function approach(x: number[], y: number[], f: number) {
  const gap = Math.max(...y.map((v, i) => Math.abs(v - x[i])))
  if (gap <= 0.00002) return y.slice()
  const a = Math.min(0.12 * f, 0.025 / gap)
  return split(
    1,
    x.map((v, i) => v + a * (y[i] - v)),
  )
}
export function distances(w: World, n: Faction) {
  const seen = new Map([[n.capital, 0]])
  for (const [id, d] of seen) {
    for (const k of w.tiles[id].near) if (!seen.has(k) && w.tiles[k].owner === n.id) seen.set(k, d + 1)
  }
  return seen
}
export function deliveryDelay(w: World, t: Tile, hops: number) {
  return Math.max(0, hops * 2 - ((t.factory?.relay ?? -1) >= w.tick ? Math.min(2, hops) : 0))
}
export function dispatch(w: World, n: Faction, t: Tile, from = w.tick) {
  const hops = distances(w, n).get(t.id)
  const item: Dispatch = {
    epoch: t.epoch,
    version: n.version,
    due: hops === undefined ? -1 : from + deliveryDelay(w, t, hops),
    policy: { ...n.policy },
  }
  if (n.manuals[t.id]) item.manual = structuredClone(n.manuals[t.id])
  t.queue.push(item)
}
function conflicts(clauses: Clause[], policy: Policy) {
  return clauses.some(
    (c) =>
      (c.op === 'REASSIGN_COMMONS' && policy.landPolicy !== undefined) ||
      (c.op === 'REMIT_LEVY' && (policy.taxRate !== undefined || policy.preset === 'DOC_WAR_GRANARY_TAX')) ||
      (c.op === 'LIGHTEN_SERVICE' && policy.laborRate !== undefined),
  )
}

export function slots(w: World, n: Faction) {
  return Math.min(4, 2 + Math.floor((w.tick - n.foundedAt) / 180))
}
const isContingency = (key: string) => contingencies.some((k) => k === key)
export function quote(w: World, n: Faction, patch: Patch) {
  let delta = 0,
    cost = 8
  const next = { ...n.policy }
  for (const [key, x] of Object.entries(patch)) {
    const k = key as keyof Policy,
      old = n.policy[k]
    if (k === 'plans') {
      const plans = patch.plans === 'AUTO' ? [] : patch.plans
      if (!plans) return
      const fee = planFee(w, n.id, plans, n.policy.plans)
      if (fee === undefined || fee === 0) return
      cost += fee
      if (plans.length) next.plans = structuredClone(plans)
      else delete next.plans
      continue
    }
    if (k === 'cards') {
      const ids = patch.cards === 'AUTO' ? [] : patch.cards
      if (
        !w.incursions ||
        !Array.isArray(ids) ||
        ids.length > 3 ||
        new Set(ids).size !== ids.length ||
        ids.some((id) => typeof id !== 'string' || !Object.hasOwn(cards, id))
      )
        return
      const prev = n.policy.cards ?? []
      cost +=
        12 * (prev.filter((id) => !ids.includes(id)).length + ids.filter((id) => !prev.includes(id)).length)
      if (ids.length) next.cards = ids.slice().sort()
      else delete next.cards
      continue
    }
    if (k === 'code') {
      const code = patch.code === 'AUTO' ? [] : patch.code
      if (!w.incursions || !code || !validCode(w, n.id, code, n.policy.code)) return
      cost += codeFee(n.policy.code, code)
      if (code.length) next.code = structuredClone(code)
      else delete next.code
      continue
    }
    if (!Object.hasOwn(options, key) && !Object.hasOwn(ranges, key) && key !== 'allocation') return
    if (isContingency(key) && !w.incursions) return
    if (key === 'response' && !w.politics) return
    if (key === 'worship' && !w.religion) return
    if (key === 'workshop' && !w.technology) return
    const farm = w.tiles[n.capital].farm
    if (key === 'herding' && !farm?.herd) return
    if (key === 'seedTrade' && !w.seedTrade) return
    if (key === 'waterRule' && !w.basins.length) return
    if (key === 'cropping' && !farm?.other && !['MONO', 'ROTATE', 'FALLOW', 'AUTO'].includes(String(x)))
      return
    if (key === 'cropping' && x === 'FORAGE' && !farm?.herd) return
    if (['irrigation', 'cropping', 'breeding'].includes(key) && !w.tiles[n.capital].farm) return
    if (key === 'irrigation' && x === 'POWER' && !w.technology) return
    if (['landPolicy', 'taxBase', 'taxRate', 'laborRate'].includes(key) && !w.tiles[n.capital].economy) return
    const v = x === 'AUTO' ? undefined : x
    if (v === null) return
    if (JSON.stringify(v) === JSON.stringify(old)) continue
    if (key === 'allocation') {
      const a = (v as number[] | undefined) ?? [0.25, 0.25, 0.25, 0.25]
      if (
        !Array.isArray(a) ||
        a.length !== 4 ||
        a.some((x) => !Number.isFinite(x) || x < 0) ||
        q(sum(a)) !== 1
      )
        return
      const b = n.policy.allocation ?? w.tiles[n.capital].allocation
      for (let i = 0; i < 4; i++) {
        const gap = q(Math.abs(a[i] - b[i]))
        if (gap > 0.2) return
        delta += gap
      }
    } else if (Object.hasOwn(ranges, key)) {
      const [lo, hi] = ranges[key],
        value = v ?? initial[key]
      if (typeof value !== 'number' || !Number.isFinite(value) || value < lo || value > hi) return
      const prior = Number(old ?? (key === 'rate' ? w.tiles[n.capital].rate : initial[key]))
      const gap = q(Math.abs(value - prior) / (key === 'threshold' ? hi - lo : 1))
      if (gap > 0.2) return
      delta += gap
    } else {
      if (v !== undefined && (typeof v !== 'string' || !options[key].includes(v))) return
      if (key === 'preset' && !w.allowPresets) return
      cost += key === 'preset' ? 12 * (old && v ? 2 : 1) : isContingency(key) ? 12 : 18
    }
    if (v === undefined) delete next[k]
    else Object.assign(next, { [key]: structuredClone(v) })
  }
  if (contingencies.filter((k) => next[k]).length + (next.plans?.length ?? 0) > slots(w, n)) return
  if (next.cards?.includes('SHIELD_MAIDENS') && next.cards.includes('MATERNAL_SANCTUARY')) return
  if (next.cards?.includes('MERIT_MARRIAGE') && next.marriage) return
  if (next.cards?.includes('PURGE_HERETICS') && next.scope) return
  if (next.cards?.includes('SCAVENGER_CONQUEST') && next.combat) return
  if (next.cards?.includes('EXILE_ELDERLY') && next.welfare) return
  if (next.preset === 'DOC_WAR_GRANARY_TAX' && next.taxRate !== undefined) return
  if (Object.values(n.manuals).some((p) => conflicts(p.clauses, next))) return
  if (JSON.stringify(n.policy) === JSON.stringify(next)) return
  return { cost: Math.ceil(q(cost + 25 * delta)), next }
}
export function order(w: World, n: Faction, input: Extract<Input, { kind: 'policy' | 'practice' }>) {
  const home = w.tiles[n.capital]
  const reject = (msg: string) => emit(w, home, 'reject', msg)
  if (w.tick - n.lastOrder < 6) return reject('cooldown')
  let cost: number
  if (input.kind === 'policy') {
    const draft = quote(w, n, input.patch)
    if (!draft) return reject('policy')
    cost = draft.cost
    if (n.points < cost) return reject('budget')
    n.policy = draft.next
  } else {
    const { tile, clauses, seasons } = input
    if (
      w.tiles[tile]?.owner !== n.id ||
      (seasons !== undefined && (!Number.isSafeInteger(seasons) || seasons < 1))
    )
      return reject('scope')
    if (!Array.isArray(clauses) || (!w.tiles[tile].economy && clauses.some(fiscal)))
      return reject('capability')
    if (clauses.length && !valid(clauses)) return reject('clause')
    if (conflicts(clauses, n.policy)) return reject('fixed policy')
    const old = n.manuals[tile]
    const changed = new Set([...(old?.clauses ?? []), ...clauses].map((c) => c.op))
    for (const op of changed)
      if (
        old?.duration === seasons &&
        JSON.stringify(old?.clauses.find((c) => c.op === op)) ===
          JSON.stringify(clauses.find((c) => c.op === op))
      )
        changed.delete(op)
    if (!changed.size) return reject('empty')
    cost = 8 + 12 * changed.size
    if (n.points < cost) return reject('budget')
    if (!clauses.length) delete n.manuals[tile]
    else
      n.manuals[tile] = {
        id: 'order-' + ++w.serial,
        age: 0,
        parents: [],
        clauses: structuredClone(clauses),
        ...(seasons ? { duration: seasons } : {}),
      }
  }
  n.points -= cost
  n.spent += cost
  n.lastOrder = w.tick
  n.version++
  for (const t of w.tiles) if (t.owner === n.id) dispatch(w, n, t)
  emit(w, home, 'commit', n.id + ' v' + n.version + ' -' + cost)
}

export function deliver(w: World, t: Tile, d: number | undefined) {
  if (d === undefined) {
    for (const item of t.queue) if (item.due <= w.tick) item.due = -1
  } else if (t.queue.length) {
    t.queue = t.queue.filter((item) => {
      if (item.epoch !== t.epoch || item.version <= t.version) return false
      if (item.due < 0) item.due = w.tick + deliveryDelay(w, t, d)
      if (item.due > w.tick) return true
      for (const field of new Set([...Object.keys(t.goal), ...Object.keys(item.policy)])) {
        const k = field as keyof Policy
        if (
          Object.hasOwn(ranges, k) ||
          k === 'allocation' ||
          t.goal[k] === item.policy[k] ||
          ((k === 'code' || k === 'cards' || k === 'plans') &&
            JSON.stringify(t.goal[k]) === JSON.stringify(item.policy[k]))
        )
          continue
        if (t.local[k] === item.policy[k]) delete t.timers[k]
        else
          t.timers[k] = dimensions.some((x) => x === k)
            ? 18
            : ['combat', 'preset', 'cards', 'plans'].includes(k) || isContingency(k)
              ? 4
              : 12
      }
      if (item.manual?.id !== (Object.hasOwn(t.timers, 'manual') ? t.pending : t.manual)?.id) {
        if (item.manual) t.pending = item.manual
        else delete t.pending
        t.timers.manual = 12
      }
      t.version = item.version
      t.goal = item.policy
      emit(w, t, 'delivered', String(item.version))
      return false
    })
  }
  let pending = 0
  for (const key in t.timers) {
    if (t.timers[key] > 0) t.timers[key]--
    // An AUTO target can still be converging from a fixed tax or service rate.
    // Start the full term at the first eligible season, never burn it while blocked.
    const waiting = key === 'manual' && t.pending && conflicts(t.pending.clauses, t.local)
    if (t.timers[key] || (key === 'manual' && (w.tick - 1) % 12) || waiting) {
      pending++
      continue
    }
    if (key === 'manual') {
      if (t.pending) t.manual = t.pending
      else delete t.manual
      delete t.pending
      unlock(t)
    } else {
      const k = key as keyof Policy
      if (t.goal[k] === undefined) delete t.local[k]
      else Object.assign(t.local, { [k]: t.goal[k] })
    }
    delete t.timers[key]
    emit(w, t, 'effective', key)
  }
  if (active(t, 'GRANARY_VAULT') && t.baseCapacity === undefined) t.baseCapacity = t.capacity
  if (t.baseCapacity !== undefined) {
    t.capacity = active(t, 'GRANARY_VAULT') ? q(t.baseCapacity * 1.75) : Math.max(t.baseCapacity, grain(t))
    if (t.capacity === t.baseCapacity) delete t.baseCapacity
  }
  const f = Math.min(
    1.25,
    (d === undefined ? 0.45 : Math.max(0.45, 1 - 0.08 * Math.max(0, d - 1))) * effect(t, 'fidelity'),
  )
  const v = (t.goal.rate ?? t.autoRate) - t.rate
  t.rate = q(t.rate + (Math.abs(v) <= 0.00002 ? v : clamp(v * 0.12 * f, -0.025, 0.025)))
  let reform = 0
  for (const key of ['share', 'retreat', 'training', 'threshold', 'taxRate', 'laborRate'] as const) {
    if (t.local[key] === undefined && t.goal[key] === undefined) continue
    const x = t.local[key] ?? initial[key],
      target = t.goal[key] ?? initial[key]
    const scale = key === 'threshold' ? 2.5 : 1
    const delta = (target - x) / scale
    if (Math.abs(delta) <= 0.00002) {
      if (t.goal[key] === undefined) delete t.local[key]
      else t.local[key] = target
    } else {
      reform = Math.max(reform, Math.abs(delta))
      t.local[key] = q(x + scale * clamp(delta * 0.12 * f, -0.025, 0.025))
    }
  }
  const a = t.goal.allocation ?? t.autoAllocation
  let gap = 0
  for (let i = 0; i < 4; i++) gap = Math.max(gap, Math.abs(a[i] - t.allocation[i]))
  if (gap) t.allocation = approach(t.allocation, a, f)
  t.friction = 0.25 * Math.min(1, Math.max(reform, gap, Math.abs(v)) + 0.2 * pending)
  return f
}

export function govern(t: Tile) {
  const s = t.season
  const hungry = s.ticks > 0 && s.supply < 0.9 * s.ticks
  t.autoRate = q(
    clamp(
      t.autoRate + (hungry ? -0.05 : s.attacked ? 0.05 : clamp(0.2 - t.autoRate, -0.05, 0.05)),
      0.1,
      0.85,
    ),
  )
  const shift = hungry ? Math.min(0.05, t.autoAllocation[3]) : Math.max(-0.05, 0.25 - t.autoAllocation[0])
  t.autoAllocation[0] = q(t.autoAllocation[0] + shift)
  t.autoAllocation[3] = q(t.autoAllocation[3] - shift)
}
export function capitals(w: World) {
  for (const n of w.nations) {
    if (n.extinctAt) continue
    const owned = w.tiles.filter((t) => t.owner === n.id)
    if (!owned.some((t) => population(t) > 0)) {
      n.extinctAt = w.tick
      for (const t of owned) {
        t.owner = -1
        t.epoch++
        delete n.manuals[t.id]
        resetAdministration(w, t, 'abandoned')
      }
      emit(w, w.tiles[n.capital], 'extinct', String(n.id))
    } else if (w.tiles[n.capital].owner !== n.id) {
      n.capital = owned.sort((a, b) => population(b) - population(a) || a.id - b.id)[0].id
    }
  }
}

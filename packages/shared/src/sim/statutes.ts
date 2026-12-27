import { emit, q, terrain, population, SEASON } from './model.ts'
import type { Tile, World } from './model.ts'
import { blueprintOK, acyclic, acceptableName, type Fabrication } from '../civilization/fabrication.ts'
import { agreements, checkSwap, type Terms, type Pact } from './accord.ts'
import { canDesign, type Design } from '../civilization/foundry.ts'

import { compartment, extended, validExtension, type ExtendedAction } from './extensions.ts'
export const goods = [
  'wood',
  'ore',
  'PAPER',
  'INK',
  'METAL',
  'COMPASS',
  'QUARRY',
  'PRINT',
  'WHEEL',
  'STEAM',
  'GENERATOR',
  'COMPUTE',
] as const
export type Good = (typeof goods)[number]
export const overtures = [
  '结盟',
  '停战',
  '宣战',
  '臣服',
  '纳贡',
  '毁约',
  '诈和',
  '传艺',
  '绝交',
  '示好',
] as const
export type Overture = (typeof overtures)[number]
export type Predicate = {
  test:
    | '丰年'
    | '旱季'
    | '冰期'
    | '大疫'
    | '地动'
    | '缺粮'
    | '遭袭'
    | '民变'
    | '无战事'
    | '余粮'
    | '饥馑'
    | '人口不足'
    | '少兵'
  value?: number
}
export type Action =
  | { op: '工法'; spec: Fabrication }
  | { op: '买料' | '卖料'; part: string; price: number }
  | Terms
  | { op: '研制'; design: Design }
  | ExtendedAction
  | { op: '储粮' | '开仓' | '减税' | '减役' | '限征' | '关税' | '免税期' | '服役期'; value: number }
  | {
      op:
        | '固守'
        | '增兵'
        | '劫掠'
        | '闭市'
        | '安民'
        | '停援'
        | '接纳'
        | '拒入'
        | '授艺'
        | '保甲'
        | '行会'
        | '护教'
        | '宣誓'
        | '募匠'
    }
  | { op: '买入' | '卖出'; item: Good; price: number }
  | { op: '外交'; to: number; intent: Overture }
export type Statute = {
  name: string
  area?: number
  duration?: number
  terms: { when: Predicate[]; actions: Action[]; start?: number; end?: number }[]
}
export type EdictState = {
  ages: Record<string, number>
  origins?: Record<string, string>
  actions: Action[]
  active: string[]
}
export type Compact = {
  a: number
  b: number
  kind: '同盟' | '休战' | '宗藩' | '交战' | '断交'
  since: number
  lord?: number
  shame?: number
}
export type League = {
  pacts?: Record<string, Pact>
  passage?: Record<string, number>
  treaties: Record<string, Compact>
  trust: Record<string, number>
  offers: Record<string, string>
}
export const codeKey = (law: Statute) => law.name + '@' + (law.area ?? '*')
export function codeFee(old: Statute[] = [], next: Statute[] = []) {
  const key = new Set([...old, ...next].map(codeKey))
  let changes = 0
  for (const k of key) {
    const a = old.find((x) => codeKey(x) === k),
      b = next.find((x) => codeKey(x) === k)
    if (JSON.stringify(a) === JSON.stringify(b)) continue
    const count = (l?: Statute) =>
      l?.terms.reduce(
        (n, t) => n + t.actions.reduce((v, a) => v + (a.op === '协约' ? a.flags.length : 1), 0),
        0,
      ) ?? 0
    changes += Math.max(count(a), count(b))
  }
  return 12 * changes
}
export function validCode(w: World, owner: number, list: Statute[], old: Statute[] = []) {
  const designs: Fabrication[] = []
  if (!Array.isArray(list) || list.length > 16) return false
  const names = new Set<string>()
  const unique = new Set<string>()
  for (const law of list) {
    if (
      !law ||
      typeof law.name !== 'string' ||
      !/^[\u3400-\u9fffA-Za-z0-9]{1,24}$/.test(law.name) ||
      names.has(law.name) ||
      !Array.isArray(law.terms) ||
      !law.terms.length ||
      law.terms.length > 6
    )
      return false
    names.add(law.name)
    const changed = !old.some((x) => JSON.stringify(x) === JSON.stringify(law))
    if (
      law.area !== undefined &&
      (!Number.isInteger(law.area) || (changed && w.tiles[law.area]?.owner !== owner))
    )
      return false
    if (
      law.duration !== undefined &&
      (!Number.isInteger(law.duration) || law.duration < 1 || law.duration > 30)
    )
      return false
    for (const term of law.terms) {
      if (
        !term ||
        !Array.isArray(term.when) ||
        term.when.length > 4 ||
        !Array.isArray(term.actions) ||
        !term.actions.length ||
        term.actions.length > 4
      )
        return false
      if (
        (term.start !== undefined && (!Number.isInteger(term.start) || term.start < 1 || term.start > 30)) ||
        (term.end !== undefined &&
          (!Number.isInteger(term.end) || term.end < (term.start ?? 1) || term.end > 30))
      )
        return false
      for (const p of term.when) {
        if (
          !p ||
          ![
            '丰年',
            '旱季',
            '冰期',
            '大疫',
            '地动',
            '缺粮',
            '遭袭',
            '民变',
            '无战事',
            '余粮',
            '饥馑',
            '人口不足',
            '少兵',
          ].includes(p.test)
        )
          return false
        if (
          ['余粮', '饥馑', '人口不足', '少兵'].includes(p.test) &&
          (!Number.isInteger(p.value) ||
            !(p.value! > 0 && p.value! <= (['人口不足', '少兵'].includes(p.test) ? 100000 : 100)))
        )
          return false
      }
      for (const a of term.actions) {
        if (!a) return false
        if (a.op === '协约') {
          if (
            !Number.isInteger(a.to) ||
            a.to === owner ||
            !w.nations[a.to] ||
            law.area !== undefined ||
            term.when.length ||
            (changed && !adjacent(w, owner, a.to)) ||
            !Array.isArray(a.flags) ||
            a.flags.length < 1 ||
            a.flags.length > 4 ||
            !a.flags.every((x) => agreements.includes(x)) ||
            new Set(a.flags).size !== a.flags.length ||
            !checkSwap(a) ||
            !Number.isInteger(a.length) ||
            a.length < 1 ||
            a.length > 30 ||
            !Number.isInteger(a.aid) ||
            a.aid < 0 ||
            a.aid > 500 ||
            a.flags.includes('灾年援粮') !== a.aid > 0
          )
            return false
        } else if (a.op === '工法') {
          if (!blueprintOK(a.spec)) return false
          designs.push(a.spec)
        } else if (a.op === '买料' || a.op === '卖料') {
          if (!acceptableName(a.part) || !Number.isInteger(a.price) || a.price < 1 || a.price > 200)
            return false
        } else if (a.op === '研制') {
          if (
            !a.design ||
            !canDesign(a.design) ||
            !a.design.inputs.every((k) => goods.some((g) => g === k) && !['ore', 'wood'].includes(k))
          )
            return false
        } else if (extended(a.op)) {
          if (!validExtension(a as ExtendedAction)) return false
        } else if (a.op === '外交') {
          if (
            !overtures.includes(a.intent) ||
            !Number.isInteger(a.to) ||
            a.to === owner ||
            law.area !== undefined ||
            term.when.length
          )
            return false
          const other = w.nations[a.to]
          if (!other || (changed && (other.extinctAt || !adjacent(w, owner, a.to)))) return false
        } else if (a.op === '买入' || a.op === '卖出') {
          if (!goods.includes(a.item) || !Number.isInteger(a.price) || a.price < 1 || a.price > 200)
            return false
        } else if (['储粮', '开仓', '减税', '减役', '限征', '关税', '免税期', '服役期'].includes(a.op)) {
          if (
            !('value' in a) ||
            !Number.isInteger(a.value) ||
            a.value < 0 ||
            a.value >
              (a.op === '关税'
                ? 50
                : a.op === '限征'
                  ? 85
                  : a.op === '免税期'
                    ? 5
                    : a.op === '服役期'
                      ? 10
                      : 100)
          )
            return false
        } else if (
          ![
            '固守',
            '增兵',
            '劫掠',
            '闭市',
            '安民',
            '停援',
            '接纳',
            '拒入',
            '授艺',
            '保甲',
            '行会',
            '护教',
            '宣誓',
            '募匠',
          ].includes(a.op)
        )
          return false
        const channel = extended(a.op)
          ? compartment(a.op)
          : ['固守', '增兵', '劫掠'].includes(a.op)
            ? '军令'
            : ['接纳', '拒入'].includes(a.op)
              ? '入境'
              : a.op
        const slot = [
          law.area ?? '*',
          term.start ?? 1,
          term.end ?? '*',
          ...term.when.map((p) => JSON.stringify(p)).sort(),
          channel,
          'to' in a ? a.to : '',
          'item' in a ? a.item : 'part' in a ? a.part : a.op === '工法' ? a.spec.name : '',
        ].join('|')
        if (unique.has(slot)) return false
        unique.add(slot)
      }
    }
  }
  return acyclic(designs)
}
export const adjacent = (w: World, a: number, b: number) =>
  w.tiles.some((t) => t.owner === a && t.near.some((i) => w.tiles[i].owner === b))
export const pair = (a: number, b: number) => (a < b ? a + '-' + b : b + '-' + a)
export const treaty = (w: World, a: number, b: number) => w.league?.treaties[pair(a, b)]
export const friendly = (c?: Compact) => !!c && ['同盟', '休战', '宗藩'].includes(c.kind)
export const hostile = (w: World, a: number, b: number) =>
  ['交战', '断交'].includes(treaty(w, a, b)?.kind ?? '')
export function has(t: Tile, op: Action['op']) {
  return !!t.civic?.actions.some((x) => x.op === op)
}
export function portion(t: Tile, op: Action['op']) {
  const a = t.civic?.actions.find((x) => x.op === op)
  return a && 'value' in a ? a.value : 0
}
const seasons = ['mild', 'drought', 'freeze', 'plague', 'quake']
export function applies(w: World, t: Tile, p: Predicate) {
  const s = t.history.at(-1)
  switch (p.test) {
    case '缺粮':
      return !!s?.shortage
    case '遭袭':
      return !!s?.attacked
    case '无战事':
      return !!s && !s.attacked && !s.exposed
    case '民变':
      return !!t.politics && t.politics.stage !== 'CALM'
    case '余粮':
      return t.free * 100 >= t.capacity * p.value!
    case '饥馑':
      return t.free * 100 < t.capacity * p.value!
    case '人口不足':
      return population(t) < p.value!
    case '少兵':
      return t.lastGarrison < p.value!
    default:
      return terrain(w) === seasons[['丰年', '旱季', '冰期', '大疫', '地动'].indexOf(p.test)]
  }
}
export function activate(w: World, t: Tile) {
  const laws = t.local.code ?? []
  const village =
    w.incursions && w.invent && t.owner >= 0 && w.tick > 180 && t.workshop && t.local.workshop !== 'CLOSED'
  if (!laws.length && !t.civic && !village) return
  const former = t.civic
  const state: EdictState = { ages: {}, active: [], actions: [], origins: {} }
  const ranked: { priority: number; law: Statute; actions: Action[] }[] = []
  for (const law of laws) {
    if (law.area !== undefined && law.area !== t.id) continue
    const key = JSON.stringify(law)
    const age = former?.ages[key] ?? 0
    state.ages[key] = age + 1
    state.origins![key] = former?.origins?.[key] ?? 'law-' + t.id + '-' + w.tick + '-' + law.name
    if (law.duration && age >= law.duration) {
      if (age === law.duration) emit(w, t, 'statuteEnd', law.name)
      continue
    }
    for (const term of law.terms)
      if (
        age + 1 >= (term.start ?? 1) &&
        age + 1 <= (term.end ?? Infinity) &&
        term.when.every((p) => applies(w, t, p))
      )
        ranked.push({
          priority: (law.area !== undefined ? 10 : 0) + term.when.length,
          law,
          actions: term.actions,
        })
  }
  const taken = new Set<string>()
  for (const { law, actions } of ranked.sort((a, b) => b.priority - a.priority)) {
    const keys = actions.map((a) =>
      extended(a.op)
        ? compartment(a.op)
        : ['固守', '增兵', '劫掠'].includes(a.op)
          ? '军令'
          : ['接纳', '拒入'].includes(a.op)
            ? '入境'
            : a.op +
              ('to' in a
                ? a.to
                : 'item' in a
                  ? a.item
                  : 'part' in a
                    ? a.part
                    : a.op === '工法'
                      ? a.spec.name
                      : ''),
    )
    if (keys.some((k) => taken.has(k))) {
      emit(w, t, 'missed', law.name + '与高优先级条款冲突，本组未执行')
      continue
    }
    for (const k of keys) taken.add(k)
    state.actions.push(...actions)
    if (!state.active.includes(law.name)) state.active.push(law.name)
  }
  if (village && t.workshop) {
    const a = t.workshop
    const add = (name: string, choice: Action) => {
      if (
        state.actions.some((x) => x.op === choice.op) ||
        laws.some((l) => l.terms.some((r) => r.actions.some((x) => x.op === choice.op)))
      )
        return
      state.actions.push(choice)
      state.active.push(name)
    }
    if (t.circle?.work && a.stock.METAL >= 4 && (t.coins?.minted ?? 0) < 1440 && t.authority.grain)
      add('行会试铸', { op: '铸币', value: 1 })
    if (
      t.coins?.minted &&
      t.economy?.households.some((h) => h.arrears > 0) &&
      t.local.taxRate === undefined &&
      t.authority.grain
    )
      add('以币折欠', { op: '折税', value: 1 })
    if (
      w.contact &&
      ['bay', 'river'].includes(t.biome) &&
      !has(t, '闭市') &&
      !state.actions.some((x) => x.op === '闭市') &&
      t.local.seedTrade !== 'CLOSED' &&
      t.local.seedTrade !== 'DOMESTIC' &&
      a.skills.some((s) => s.method === 'COMPASS' && s.successes >= 2)
    ) {
      add('行商结船', { op: '远洋通商', value: 1 })
      if (a.stock.ore > 130) add('海商售矿', { op: '卖出', item: 'ore', price: 7 })
      else if (t.free > 800) add('海商购矿', { op: '买入', item: 'ore', price: 11 })
    }
  }
  t.civic = state
  for (const name of state.active) if (!former?.active.includes(name)) emit(w, t, 'statute', name)
  if (!laws.length && !state.active.length) delete t.civic
}
export function manage(w: World, t: Tile) {
  if (!t.civic) return
  for (const a of t.civic.actions) {
    if (a.op === '限征') t.cap = Math.min(t.cap, a.value / 100)
    if (a.op === '停援') t.aidCap = 0
    if (a.op === '开仓') {
      const amount = q((t.reserve * a.value) / 100)
      t.reserve = q(t.reserve - amount)
      t.free = q(t.free + amount)
      if (amount) emit(w, t, 'warehouse', '开仓 ' + Math.round(amount))
    }
    if (a.op === '安民' && t.economy) {
      const h = t.economy.households.slice().sort((l, r) => l.stores - r.stores)[0]
      const aid = q(Math.min(t.free * 0.1, 200))
      t.free = q(t.free - aid)
      h.stores = q(h.stores + aid)
      if (aid) emit(w, t, 'warehouse', '拨给缺粮家户 ' + Math.round(aid))
    }
  }
}
export function storeSurplus(w: World, t: Tile) {
  const ratio = portion(t, '储粮')
  if (!ratio) return
  const amount = q((Math.min(t.free, Math.max(0, t.season.net)) * ratio) / 100)
  t.free = q(t.free - amount)
  t.reserve = q(t.reserve + amount)
  if (amount) emit(w, t, 'warehouse', '新存 ' + Math.round(amount))
}
export const seasonsPerGeneration = 60 / SEASON

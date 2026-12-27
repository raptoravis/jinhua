import { emit, grain, q, SEASON, terrain } from './model.ts'
import type { World, Tile } from './model.ts'
import { pair, hostile, portion } from './statutes.ts'
import { auditWorkshop } from '../civilization/workshop.ts'
export const cargo = {
  公粮: 'food',
  木材: 'wood',
  金属: 'METAL',
  矿石: 'ore',
  纸张: 'PAPER',
  墨: 'INK',
  指南针: 'COMPASS',
  水轮: 'WHEEL',
  印刷器: 'PRINT',
  采掘工具: 'QUARRY',
  蒸汽机: 'STEAM',
  发电机: 'GENERATOR',
  计算机: 'COMPUTE',
} as const
export type Shipment = { what: keyof typeof cargo; amount: number }
export type Swap = { give: Shipment; take: Shipment; when: '每季' | '旱季' | '丰年'; penalty: number }
export const agreements = ['互不侵犯', '互免关税', '共享技艺', '灾年援粮', '互保航路', '互市'] as const
export type Terms = {
  op: '协约'
  to: number
  length: number
  flags: (typeof agreements)[number][]
  aid: number
  swap?: Swap
}
export function checkSwap(x: Terms) {
  const s = x.swap
  if (!s) return !x.flags.includes('互市')
  return (
    x.flags.includes('互市') &&
    ['每季', '旱季', '丰年'].includes(s.when) &&
    s.give?.what !== s.take?.what &&
    [s.give, s.take].every(
      (g) =>
        g &&
        Object.hasOwn(cargo, g.what) &&
        Number.isInteger(g.amount) &&
        g.amount > 0 &&
        g.amount <= (g.what === '公粮' ? 500 : 30),
    ) &&
    Number.isInteger(s.penalty) &&
    s.penalty >= 0 &&
    s.penalty <= 500
  )
}
const words = (s: Shipment) => s.what + s.amount + '份'
function describeSwap(s: Swap) {
  return s.when + '以' + words(s.give) + '换' + words(s.take) + '，违约赔粮' + s.penalty + '份'
}
export type Pact = {
  a: number
  b: number
  terms: Terms
  settledAt?: number
  until: number
  ended: boolean
  suspended?: boolean
  signature: string
}
export const treatyWords = (x: Terms) =>
  x.length +
  '季，' +
  x.flags
    .map((flag) =>
      flag === '灾年援粮' ? flag + x.aid + '份' : flag === '互市' && x.swap ? describeSwap(x.swap) : flag,
    )
    .join('，')
export function agreed(w: World, a: number, b: number, item: (typeof agreements)[number]) {
  const p = w.league?.pacts?.[pair(a, b)]
  return (
    !!p && !p.ended && !p.suspended && p.until > w.tick && !hostile(w, a, b) && p.terms.flags.includes(item)
  )
}
const offer = (w: World, a: number, b: number) =>
  w.tiles[w.nations[a].capital].civic?.actions.find((x): x is Terms => x.op === '协约' && x.to === b)
function message(w: World, a: number, b: number, text: string) {
  emit(w, w.tiles[w.nations[a].capital], 'treaty', JSON.stringify({ a, b, message: text, published: false }))
}
export function countersign(w: World, local: number, foreign: number) {
  if (local === foreign || hostile(w, local, foreign)) return
  const proposal = offer(w, foreign, local)
  if (!proposal) return
  const pact = w.league?.pacts?.[pair(local, foreign)]
  if (pact && (!pact.ended || pact.until > 0)) return
  const s = proposal.swap
  return treatyWords(s ? { ...proposal, swap: { ...s, give: s.take, take: s.give } } : proposal)
}
export function agree(w: World, a: number, b: number, connected = true) {
  const x = offer(w, a, b),
    y = offer(w, b, a),
    key = pair(a, b)
  const pacts = (w.league!.pacts ??= {})
  const current = pacts[key]
  const initial = x ?? y
  const actor = x ? a : b
  if (
    current &&
    !current.ended &&
    (w.tick >= current.until ||
      hostile(w, a, b) ||
      (!x && w.rulers?.includes(a)) ||
      (!y && w.rulers?.includes(b)))
  ) {
    const expired = w.tick >= current.until
    current.ended = true
    message(w, a, b, expired ? '协约期满' : '协约因冲突或撤回而中断')
    if (!expired) w.league!.trust[key] = Math.max(-100, (w.league!.trust[key] ?? 0) - 10)
  }
  if (!initial) {
    delete pacts[key]
    return
  }
  if (!connected) {
    if (current) current.suspended = true
    return
  }
  if (current) delete current.suspended
  const reversed = y?.swap ? { ...y, swap: { ...y.swap, give: y.swap.take, take: y.swap.give } } : y
  const same = x && reversed && treatyWords(x) === treatyWords(reversed)
  const willingness =
    !initial.swap && !w.rulers?.includes(initial.to) && (w.league!.trust[key] ?? 0) >= 0 && initial.aid <= 120
  const signature = (x ? treatyWords(x) : '-') + '|' + (y ? treatyWords(y) : '-')
  if (current?.signature === signature || hostile(w, a, b)) return
  if (current && !current.ended) message(w, a, b, '双方提出了新条件，原约终止')
  const signed = same || (!x && willingness) || (!y && willingness)
  pacts[key] = {
    a,
    b,
    terms: initial,
    until: signed ? w.tick + SEASON * initial.length : 0,
    ended: !signed,
    signature,
  }
  message(
    w,
    actor,
    initial.to,
    signed
      ? '双方通过协约 · ' + treatyWords(initial)
      : x && y
        ? '条款不同，尚未签约'
        : '提议协约 · ' + treatyWords(initial),
  )
}

// Maritime offers can match across the sea without a shared land border.
const routeKey = (a: number, b: number, seasons: number) => pair(a, b) + '/' + seasons
export function agreePassage(w: World) {
  const offers = new Map<number, Set<number>>()
  for (const t of w.tiles) {
    const length = portion(t, '保障航运')
    if (!length || t.owner < 0) continue
    if (!offers.has(length)) offers.set(length, new Set())
    offers.get(length)!.add(t.owner)
  }
  const prior = w.league!.passage ?? {}
  const next: Record<string, number> = {}
  for (const [length, owners] of offers) {
    for (const a of owners)
      for (const b of owners) {
        if (a >= b) continue
        const key = routeKey(a, b, length)
        // Retain the expired deadline until the matching offers are withdrawn or changed.
        const until = prior[key] ?? w.tick + length * SEASON
        next[key] = until
        if (!prior[key]) message(w, a, b, '双方保障航运，至第 ' + until + ' 步到期')
        else if (until === w.tick) message(w, a, b, '航运保障期满')
      }
  }
  if (Object.keys(next).length) w.league!.passage = next
  else delete w.league!.passage
}
export function safePassage(w: World, a: Tile, b: Tile) {
  const length = portion(a, '保障航运')
  return (
    !!length &&
    length === portion(b, '保障航运') &&
    (w.league?.passage?.[routeKey(a.owner, b.owner, length)] ?? 0) > w.tick
  )
}
function deliverable(t: Tile, other: Tile, s: Shipment) {
  const k = cargo[s.what]
  if (k === 'food') return t.free >= s.amount && q(grain(other) + s.amount) <= other.capacity
  return !!other.workshop && !!t.workshop && t.workshop.stock[k] >= s.amount
}
function handover(t: Tile, other: Tile, s: Shipment) {
  const k = cargo[s.what],
    n = s.amount
  if (k === 'food') {
    t.free = q(t.free - n)
    t.book.outgoing = q(t.book.outgoing + n)
    other.free = q(other.free + n)
    other.book.incoming = q(other.book.incoming + n)
  } else {
    t.workshop!.stock[k] -= n
    t.workshop!.used[k] += n
    other.workshop!.stock[k] += n
    other.workshop!.supplied[k] += n
    auditWorkshop(t.workshop!)
    auditWorkshop(other.workshop!)
  }
}
export function fulfill(w: World, occupied: Set<number>, closed: (w: World, a: Tile, b: Tile) => boolean) {
  for (const p of Object.values(w.league?.pacts ?? {})) {
    const s = p.terms.swap
    if (!s || p.settledAt === w.tick || !agreed(w, p.a, p.b, '互市')) continue
    if (s.when !== '每季' && terrain(w) !== (s.when === '旱季' ? 'drought' : 'mild')) continue
    const partner = p.terms.to,
      actor = partner === p.a ? p.b : p.a
    const pairs = w.tiles
      .filter((t) => t.owner === actor && !occupied.has(t.id))
      .flatMap((a) =>
        a.near
          .map((i) => w.tiles[i])
          .filter((b) => b.owner === partner && !occupied.has(b.id) && !closed(w, a, b))
          .map((b) => ({ a, b, gives: deliverable(a, b, s.give), gets: deliverable(b, a, s.take) })),
      )
    const border = pairs.find((x) => x.gives && x.gets) ?? pairs[0]
    if (!border) {
      message(w, actor, partner, '没有通行且空闲的边境，互市顺延')
      continue
    }
    p.settledAt = w.tick
    const { a, b, gives, gets } = border
    occupied.add(a.id)
    occupied.add(b.id)
    const key = pair(actor, partner)
    if (gives && gets) {
      handover(a, b, s.give)
      handover(b, a, s.take)
      emit(w, b, 'swap', JSON.stringify({ from: a.id, give: s.give, take: s.take }))
      w.league!.trust[key] = Math.min(100, (w.league!.trust[key] ?? 0) + 3)
    } else {
      const defaulter = gives ? b : a,
        other = gives ? a : b
      const due =
        gives !== gets
          ? Math.max(
              0,
              Math.min(s.penalty, Math.floor(defaulter.free), Math.floor(other.capacity - grain(other))),
            )
          : 0
      if (due) {
        handover(defaulter, other, { what: '公粮', amount: due })
        emit(w, other, 'redemption', JSON.stringify({ from: defaulter.id, cost: due, breach: true }))
      }
      if (gives !== gets) w.league!.trust[key] = Math.max(-100, (w.league!.trust[key] ?? 0) - 5)
      message(
        w,
        defaulter.owner,
        other.owner,
        (gives !== gets ? '未能履约' : '双方均无法履约') + '，互市双方未交货，实赔 ' + due + ' 份公粮',
      )
    }
  }
}
export function aid(w: World, t: Tile, neighbor: Tile, available: number) {
  if (
    !agreed(w, t.owner, neighbor.owner, '灾年援粮') ||
    !neighbor.history.at(-1)?.shortage ||
    t.history.at(-1)?.shortage
  )
    return 0
  const terms = w.league!.pacts![pair(t.owner, neighbor.owner)].terms
  const amount = Math.min(
    terms.aid,
    Math.floor(available / 4),
    Math.floor(neighbor.capacity - grain(neighbor)),
  )
  if (amount > 0) {
    t.free = q(t.free - amount)
    t.book.outgoing = q(t.book.outgoing + amount)
    neighbor.free = q(neighbor.free + amount)
    neighbor.book.incoming = q(neighbor.book.incoming + amount)
  }
  message(w, t.owner, neighbor.owner, '依约援粮 ' + amount + ' / ' + terms.aid + ' 份')
  return amount
}

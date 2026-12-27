import { auditWorkshop } from '../civilization/workshop.ts'
import { spend } from '../civilization/foundry.ts'
import { agreed, safePassage } from './accord.ts'
import { exchangePayment } from './bank.ts'
import { delegated } from './treasury.ts'
import { draw, emit, grain, q, SEASON, terrain } from './model.ts'
import { closedWall } from './doctrines.ts'
import { hostile, portion, has } from './statutes.ts'
import { embargoUntil } from './seed-market.ts'
import type { Action, Good } from './statutes.ts'
import type { Tile, World } from './model.ts'

export type Voyage = {
  from: number
  to: number
  seller: number
  buyer: number
  depart: number
  arrival: number
  item: Good
  quantity: number
  cost: number
  duty: number
  escorts: number
  rolled?: boolean
  course?: {
    distance: number
    sailed: number
    speed: number
    weather: string
    wind: number
    heading: number
    extraRisk: number
    updated: number
  }
}

// Distances are chart units. A laden ship keeps its velocity between ticks, even
// when the trade winds turn or a quake changes its destination's coastline.
export function sail(w: World) {
  if (!w.atlas) return
  for (const v of w.voyages ?? []) {
    const c = v.course
    if (!c || c.updated >= w.tick || c.sailed >= c.distance) continue
    const [x, y] = w.atlas[v.from].center,
      [dx, dy] = w.atlas[v.to].center
    const heading = Math.atan2(dy - y, dx - x)
    const direction = draw(w.seed, Math.floor(w.tick / SEASON), v.from, 712) * Math.PI * 2
    const wind = draw(w.seed, Math.floor(w.tick / 4), v.to, 713) * 14
    const current = Math.cos(direction - heading) * wind
    const weather = terrain(w)
    const severe = weather === 'quake' && wind > 10
    const drag =
      (weather === 'freeze' ? 0.44 : severe ? 0.32 : 1) / (1 + v.quantity * 0.08 + v.escorts * 0.0008)
    const top = Math.max(2, (18 + current + (w.tiles[v.from].workshop?.navigated ? 2 : 0)) * drag)
    c.speed = q(c.speed + 0.28 * (top - c.speed))
    c.sailed = q(Math.min(c.distance, c.sailed + c.speed))
    c.heading = q(heading)
    c.weather = weather
    c.wind = q(current)
    c.updated = w.tick
    if (severe) c.extraRisk = q(Math.min(0.3, c.extraRisk + 0.01))
    const remaining = Math.ceil((c.distance - c.sailed) / Math.max(2, c.speed))
    v.arrival = SEASON * Math.ceil((w.tick + remaining) / SEASON)
  }
}

const port = (t: Tile) =>
  ['river', 'bay'].includes(t.biome) &&
  t.owner >= 0 &&
  !!t.workshop &&
  !has(t, '闭市') &&
  portion(t, '远洋通商') > 0
const navigates = (t: Tile) => t.workshop!.skills.some((s) => s.method === 'COMPASS' && s.successes >= 2)
export function availableGuard(t: Tile) {
  const patrol = Math.floor((t.lastGarrison * portion(t, '海上封锁')) / 100)
  return Math.max(0, 1 - ((t.escort ?? 0) + patrol) / Math.max(1, t.lastGarrison))
}
export function tax(s: Tile, price: number) {
  const tariff = portion(s, '关税')
  return Math.ceil((price * tariff * (delegated(s, '行会') ? 0.8 : 1)) / 100)
}
export function settleCoins(b: Tile, s: Tile, price: number) {
  if (portion(b, '汇率浮动') || portion(s, '汇率浮动')) return exchangePayment(b, s, price)
  const x = b.coins,
    y = s.coins
  if (!x || !y || !portion(b, '接受外币') || !portion(s, '接受外币') || x.treasury < price) return false
  const accepted = Math.floor(((y.minted + y.incoming) * portion(s, '接受外币')) / 100)
  if (accepted < price) return false
  x.treasury -= price
  x.outgoing += price
  y.incoming += price
  y.treasury += price
  return true
}

function forbidden(w: World, a: Tile, b: Tile) {
  return (
    !w.contact ||
    closedWall(a, b) ||
    hostile(w, a.owner, b.owner) ||
    Math.max(embargoUntil(w, a, b.owner), embargoUntil(w, b, a.owner)) > w.tick
  )
}
function settle(w: World, v: Voyage) {
  const s = w.tiles[v.from],
    b = w.tiles[v.to]
  const promised = s.owner === v.seller && b.owner === v.buyer && port(s) && port(b) && !forbidden(w, s, b)
  const raiders = w.tiles.filter(
    (t) =>
      t.owner >= 0 &&
      hostile(w, t.owner, v.seller) &&
      t.owner !== v.buyer &&
      !safePassage(w, t, s) &&
      portion(t, '海上封锁') &&
      (t.near.includes(s.id) || t.near.includes(b.id)),
  )
  const strength = raiders.reduce(
    (n, t) => n + Math.floor((t.lastGarrison * portion(t, '海上封锁')) / 100),
    0,
  )
  const bonus = agreed(w, b.owner, s.owner, '互保航路') ? 40 : safePassage(w, b, s) ? 20 : 0
  const hazard =
    (terrain(w) === 'quake' ? 0.3 : 0.03) +
    strength / (100 + strength + v.escorts * 2 + bonus) +
    (v.course?.extraRisk ?? 0)
  const loss = promised && draw(w.seed, v.depart, v.from, v.to, 760) < hazard
  const sale = promised && !loss && q(grain(s) + v.cost) <= s.capacity
  s.escort = Math.max(0, (s.escort ?? 0) - v.escorts)
  b.escrow = q((b.escrow ?? 0) - v.cost)
  if (b.escrow < 0) throw Error('Invalid escrow')
  if (sale) {
    s.free = q(s.free + v.cost)
    b.book.outgoing = q(b.book.outgoing + v.cost)
    s.book.incoming = q(s.book.incoming + v.cost)
    emit(
      w,
      b,
      'goods',
      JSON.stringify({
        from: s.id,
        item: v.item,
        quantity: v.quantity,
        price: v.cost,
        duty: v.duty,
        overseas: true,
      }),
    )
  } else b.free = q(b.free + v.cost)
  if (!loss) {
    const site = sale ? b : s
    const workshop = site.workshop!
    workshop.stock[v.item] += v.quantity
    workshop.supplied[v.item] += v.quantity
    auditWorkshop(workshop)
  }
  emit(
    w,
    b,
    'voyage',
    JSON.stringify({
      ...v,
      result: loss ? '途中损失，退回货款' : sale ? '到港交割' : '未能交割，船货退回原港',
    }),
  )
}
export function shipping(w: World) {
  if (!w.incursions) return
  const running = w.voyages ?? []
  const arrived = (v: Voyage) => (v.course ? v.course.sailed >= v.course.distance : v.arrival <= w.tick)
  for (const v of running) if (arrived(v)) settle(w, v)
  const active = running.filter((v) => !arrived(v))
  if (running.length) w.voyages = active
  const ports = w.tiles.filter(port)
  if (!ports.length) return
  const candidates = []
  const cap = (t: Tile) =>
    active.filter((v) => v.from === t.id || v.to === t.id).length < portion(t, '远洋通商')
  for (const buyer of ports) {
    for (const bid of buyer.civic!.actions) {
      if (bid.op !== '买入') continue
      for (const seller of ports) {
        if (seller.owner === buyer.owner || buyer.near.includes(seller.id) || forbidden(w, seller, buyer))
          continue
        const ask = seller.civic!.actions.find(
          (x): x is Extract<Action, { price: number }> => x.op === '卖出' && x.item === bid.item,
        )
        if (!ask) continue
        const duty = agreed(w, buyer.owner, seller.owner, '互免关税') ? 0 : tax(seller, ask.price)
        if (ask.price + duty > bid.price) continue
        candidates.push({ seller, buyer, price: ask.price + duty, duty, item: bid.item })
      }
    }
  }
  for (const { seller: s, buyer: b, item, price, duty } of candidates.sort(
    (a, b) => a.price - b.price || a.seller.id - b.seller.id,
  )) {
    if (!cap(s) || !cap(b)) continue
    const a = s.workshop!
    const quantity = Math.min(
      3,
      Math.floor(b.free / price),
      a.stock[item] - (item === 'wood' ? 2 : item === 'COMPASS' ? 1 : 0),
    )
    if (!navigates(s) || quantity <= 0 || !spend(a, 3, { wood: 2, COMPASS: 1 })) {
      emit(w, s, 'missed', '海运缺少货款、库存、航海器具或人手，尚未发船')
      continue
    }
    const escorts = Math.floor((Math.max(0, s.lastGarrison - (s.escort ?? 0)) * portion(s, '商队护航')) / 100)
    s.escort = (s.escort ?? 0) + escorts
    const cost = price * quantity
    b.free = q(b.free - cost)
    b.escrow = q((b.escrow ?? 0) + cost)
    a.stock[item] -= quantity
    a.used[item] += quantity
    const duration = 2 + Number(terrain(w) === 'freeze')
    const v = {
      from: s.id,
      to: b.id,
      seller: s.owner,
      buyer: b.owner,
      item,
      depart: w.tick,
      arrival: w.tick + SEASON * duration,
      quantity,
      cost,
      duty: duty * quantity,
      escorts,
    }
    if (w.atlas) {
      const [x, y] = w.atlas[s.id].center,
        [u, h] = w.atlas[b.id].center
      const distance = q(Math.hypot(x - u, y - h) * 1.09)
      v.arrival = w.tick + SEASON * Math.max(1, Math.ceil(distance / (13 * SEASON)))
      Object.assign(v, {
        course: {
          distance,
          sailed: 0,
          speed: 0,
          weather: terrain(w),
          wind: 0,
          heading: Math.atan2(h - y, u - x),
          extraRisk: 0,
          updated: w.tick,
        },
      })
    }
    active.push(v)
    emit(w, s, 'voyage', JSON.stringify({ ...v, result: '离港' }))
    auditWorkshop(a)
  }
  if (active.length) w.voyages = active
}

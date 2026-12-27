import { grain, q, clamp, sum, emit, SEASON } from './model.ts'
import type { Tile, World } from './model.ts'
import { portion } from './statutes.ts'

export type Exchange = {
  rate: number
  turn: number
  volume: number
  reserves: Record<number, number>
  trades: number
  received: number
  paid: number
  last?: { from: number; quote: number; invoice: number; actual: number; denomination: number }
}
export function openMarket(w: World, t: Tile) {
  const book = t.coins
  if (!book || !portion(t, '汇率浮动')) return
  const a = (book.exchange ??= { rate: 1, turn: 0, volume: 0, reserves: {}, trades: 0, received: 0, paid: 0 })
  const turn = Math.floor((w.tick - 1) / SEASON)
  if (a.turn === turn) return
  const circulation = Math.max(
    1,
    book.minted - book.outgoing + book.incoming - sum(Object.values(a.reserves)),
  )
  const previous = a.rate,
    band = portion(t, '汇率浮动') / 100
  const backing = clamp((grain(t) + 60) / (4 * circulation), 0.2, 4)
  const demand = clamp(1 + a.volume / circulation, 0.65, 1.35)
  a.rate = q(
    clamp(
      0.7 * previous + 0.3 * backing * demand,
      Math.max(0.1, previous * (1 - band)),
      Math.min(5, previous * (1 + band)),
    ),
  )
  a.turn = turn
  a.volume = 0
  a.paid = 0
  a.received = 0
  if (previous !== a.rate && book.minted)
    emit(w, t, 'fiscal', '汇市新价 · 每基准币可抵 ' + a.rate.toFixed(3) + ' 粮')
}

function fx(t: Tile) {
  return portion(t, '汇率浮动') && portion(t, '接受外币') ? t.coins?.exchange : undefined
}
export function quoteCurrency(b: Tile, s: Tile, invoice: number) {
  const buyer = fx(b),
    seller = fx(s)
  if (!buyer || !seller) return null
  const vault = s.coins!,
    cash = b.coins!
  const quote = q(seller.rate / buyer.rate)
  const actual = Math.ceil(invoice * quote)
  const limit = Math.floor(((vault.minted + vault.incoming) * portion(s, '接受外币')) / 100)
  const own = buyer.reserves[s.id] ?? 0
  if (own >= invoice) return { quote: 1, actual: invoice, returning: true }
  if (!actual || actual > cash.treasury || actual + seller.received > limit) return null
  return { quote, actual, returning: false }
}
export function exchangePayment(b: Tile, s: Tile, invoice: number) {
  const deal = quoteCurrency(b, s, invoice)
  if (!deal) return false
  const x = b.coins!,
    y = s.coins!,
    buyer = x.exchange!,
    seller = y.exchange!
  if (deal.returning) {
    buyer.reserves[s.id] -= deal.actual
    y.treasury += deal.actual
  } else {
    x.treasury -= deal.actual
    seller.reserves[b.id] = (seller.reserves[b.id] ?? 0) + deal.actual
    seller.received += deal.actual
  }
  x.outgoing += deal.actual
  y.incoming += deal.actual
  buyer.volume -= deal.actual
  seller.volume += deal.actual
  buyer.paid += deal.actual
  buyer.trades++
  seller.trades++
  seller.last = buyer.last = {
    from: b.id,
    quote: deal.quote,
    invoice,
    actual: deal.actual,
    denomination: deal.returning ? y.unit : x.unit,
  }
  return true
}
// An issuer buys back its own currency with domestic grain, never with an IOU.
export function clearMarkets(w: World, closed: (w: World, b: Tile, s: Tile) => boolean) {
  for (const b of w.tiles) {
    const ledger = fx(b)
    if (!ledger || b.owner < 0) continue
    for (const [issuer, balance] of Object.entries(ledger.reserves)) {
      if (!balance) continue
      const s = w.tiles[Number(issuer)]
      const own = s && fx(s)
      if (!own || s.owner < 0 || !s.near.includes(b.id) || closed(w, b, s)) continue
      const price = own.rate
      const units = Math.floor(Math.min(balance, (s.free * 0.05) / price, (b.capacity - grain(b)) / price))
      if (units < 1) continue
      const cost = q(units * price)
      if (cost > s.free || q(grain(b) + cost) > b.capacity) continue
      ledger.reserves[s.id] -= units
      b.coins!.outgoing += units
      s.coins!.incoming += units
      s.coins!.treasury += units
      s.free = q(s.free - cost)
      s.book.outgoing = q(s.book.outgoing + cost)
      b.free = q(b.free + cost)
      b.book.incoming = q(b.book.incoming + cost)
      emit(w, b, 'redemption', JSON.stringify({ from: s.id, units, cost, price }))
    }
  }
}

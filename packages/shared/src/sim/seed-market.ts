import { canVisit } from '../practices/index.ts'
import { has } from './statutes.ts'
import { auditFarm, seedRate } from './agriculture.ts'
import { isRotation, preferred, rotationCrops } from './crops.ts'
import { GENERATION, draw, emit, grain, q } from './model.ts'
import type { Tile, World } from './model.ts'

export function embargoUntil(w: World, t: Tile, other: number) {
  const attack = w.incursions?.[t.owner]?.[other]
  if (!attack || !t.local.embargo) return 0
  return attack + Number(t.local.embargo) * GENERATION
}

function offer(w: World, buyer: Tile, seller: Tile) {
  const b = buyer.farm!,
    s = seller.farm!
  const missing = b.lines.findIndex((line) => !line.stock)
  const spare = s.lines
    .filter((line) => line.stock >= seedRate * 2 && !b.lines.some((x) => x.id === line.id))
    .sort((x, y) => y.score - x.score)[0]
  // A whole lot from a neighbor can replace a lost line, including its actual traits.
  if (missing >= 0 && spare && !b.trial)
    return {
      priority: 3,
      crop: 'CEREAL',
      variety: spare.id,
      deliver: () => {
        spare.stock = q(spare.stock - seedRate)
        b.lines[missing] = { ...spare, parents: [...spare.parents], stock: seedRate, score: 0 }
      },
    }
  const mode = buyer.local.cropping
  if ((!mode || mode === 'ROTATE') && b.pulses < seedRate && s.pulses >= seedRate * 2)
    return {
      priority: 2,
      crop: 'PULSE',
      deliver: () => {
        b.pulses = q(b.pulses + seedRate)
        s.pulses = q(s.pulses - seedRate)
      },
    }
  if (!b.other || !s.other) return
  const want = mode ?? preferred(w, buyer)
  // Open border markets in hosted worlds may also buy one lot of a missing specialty.
  // Immediate sowing needs always take precedence over these reserve orders.
  const possible = (crop: (typeof rotationCrops)[number]) =>
    b.other!.stock[crop] < seedRate && s.other!.stock[crop] >= seedRate * 2
  const crop =
    isRotation(want) && possible(want)
      ? want
      : w.incursions && buyer.owner !== seller.owner && buyer.local.seedTrade === 'OPEN'
        ? rotationCrops.find((c) => c !== 'FORAGE' && !b.other!.stock[c] && possible(c))
        : undefined
  if (!crop) return
  return {
    priority: crop !== want ? 0 : mode ? 2 : 1,
    crop,
    deliver: () => {
      b.other!.stock[crop] = q(b.other!.stock[crop] + seedRate)
      s.other!.stock[crop] = q(s.other!.stock[crop] - seedRate)
    },
  }
}

// All bids see the same balances. One transaction per participant prevents
// re-exporting imports or using money received during this clearing round.
export function seedMarket(w: World) {
  if (!w.seedTrade || !w.contact) return
  const bids = []
  for (const buyer of w.tiles) {
    if (!buyer.farm || buyer.local.seedTrade === 'CLOSED' || (!w.invent && !buyer.local.seedTrade)) continue
    for (const id of buyer.near) {
      const seller = w.tiles[id]
      if (!seller.farm || !canVisit(w, buyer, seller) || seller.local.seedTrade === 'CLOSED') continue
      const foreign = seller.owner !== buyer.owner
      if (has(seller, '闭市') || has(buyer, '闭市')) continue
      if (foreign && (buyer.local.seedTrade === 'DOMESTIC' || seller.local.seedTrade === 'DOMESTIC')) continue
      const price = foreign ? 72 : 48
      if (buyer.free < price || q(grain(seller) + price) > seller.capacity) continue
      const lot = offer(w, buyer, seller)
      if (
        lot &&
        foreign &&
        Math.max(embargoUntil(w, buyer, seller.owner), embargoUntil(w, seller, buyer.owner)) > w.tick
      ) {
        emit(w, buyer, 'embargoed', String(seller.id))
        continue
      }
      if (lot)
        bids.push({
          buyer,
          seller,
          foreign,
          price,
          lot,
          rank: draw(w.seed, w.tick, buyer.id, seller.id, 920),
        })
    }
  }
  bids.sort(
    (a, b) =>
      b.lot.priority - a.lot.priority ||
      a.price - b.price ||
      a.rank - b.rank ||
      a.buyer.id - b.buyer.id ||
      a.seller.id - b.seller.id,
  )
  const busy = new Set<number>()
  for (const { buyer, seller, foreign, price, lot } of bids) {
    if (busy.has(buyer.id) || busy.has(seller.id)) continue
    busy.add(buyer.id)
    busy.add(seller.id)
    lot.deliver()
    buyer.free = q(buyer.free - price)
    seller.free = q(seller.free + price)
    buyer.book.outgoing = q(buyer.book.outgoing + price)
    seller.book.incoming = q(seller.book.incoming + price)
    buyer.farm!.trade.paid += price
    seller.farm!.trade.earned += price
    buyer.farm!.trade.bought += seedRate
    seller.farm!.trade.sold += seedRate
    auditFarm(buyer.farm!)
    auditFarm(seller.farm!)
    emit(
      w,
      buyer,
      'seedTrade',
      JSON.stringify({
        from: seller.id,
        foreign,
        crop: lot.crop,
        variety: lot.variety,
        quantity: seedRate,
        price,
      }),
    )
  }
}

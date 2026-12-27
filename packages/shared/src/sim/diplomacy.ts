import { closedWall } from './doctrines.ts'
import { factory, receive, auditFactory } from '../civilization/fabrication.ts'
import { agree, agreePassage, agreed, aid, fulfill } from './accord.ts'
import { quoteCurrency } from './bank.ts'
import { settleCoins, tax } from './shipping.ts'
import { clue, auditWorkshop } from '../civilization/workshop.ts'
import { emit, grain, q } from './model.ts'
import type { World, Tile } from './model.ts'
import { pair, friendly, hostile, has, portion, treaty, adjacent } from './statutes.ts'
import type { Action, Overture, Compact } from './statutes.ts'
import { embargoUntil } from './seed-market.ts'

function intent(w: World, a: number, b: number) {
  const capital = w.tiles[w.nations[a].capital]
  const offer = capital.civic?.actions.find(
    (x): x is Extract<Action, { op: '外交' }> => x.op === '外交' && x.to === b && x.intent !== '传艺',
  )
  return offer?.intent
}

function announce(w: World, t: Tile, b: number, message: string, published = true) {
  emit(w, t, 'treaty', JSON.stringify({ a: t.owner, b, message, published }))
}
function negotiate(w: World, a: number, b: number, x?: Overture, y?: Overture) {
  const league = w.league!
  const key = pair(a, b),
    last = league.treaties[key]
  const capital = w.tiles[w.nations[a].capital]
  function decide(owner: number, other: number, request?: Overture): Overture | undefined {
    if (!w.rulers || w.rulers.includes(owner) || !request) return
    const local = w.tiles[w.nations[owner].capital]
    const recent = w.incursions?.[owner]?.[other]
    const reputation = league.trust[key] ?? 0
    if (request === '臣服') return '纳贡'
    if (
      request === '纳贡' &&
      local.lastSupply < 0.75 &&
      w.tiles[w.nations[other].capital].lastGarrison > local.lastGarrison * 2
    )
      return '臣服'
    if (request === '停战' || request === '诈和') return reputation >= -20 ? '停战' : undefined
    if (request === '结盟' && reputation >= 0 && (!recent || w.tick - recent >= 60)) return '结盟'
  }
  if (!x) x = decide(a, b, y)
  if (!y) y = decide(b, a, x)
  const proposal = (x ?? '-') + '|' + (y ?? '-')
  const renewed = league.offers[key] !== proposal
  if (!x && !y && !last) {
    delete league.offers[key]
    return
  }
  league.offers[key] = proposal
  let kind: Compact['kind'] | undefined, lord: number | undefined
  const peace = (v?: Overture) => v === '结盟' || v === '停战' || v === '诈和'
  const deception = x === '诈和' || y === '诈和'
  const defect =
    !!last &&
    friendly(last) &&
    (x === '毁约' || y === '毁约' || x === '宣战' || y === '宣战' || (deception && w.tick >= last.since + 24))
  if (
    x === '宣战' ||
    y === '宣战' ||
    x === '毁约' ||
    y === '毁约' ||
    defect ||
    (last?.kind === '交战' && deception)
  )
    kind = '交战'
  else if (x === '绝交' || y === '绝交') kind = '断交'
  else if ((x === '臣服' && y === '纳贡') || (x === '纳贡' && y === '臣服')) {
    kind = '宗藩'
    lord = x === '臣服' ? b : a
  } else if (x === '结盟' && y === '结盟') kind = '同盟'
  else if (peace(x) && peace(y)) kind = '休战'

  if (renewed && (x === '示好' || y === '示好'))
    league.trust[key] = Math.min(100, (league.trust[key] ?? 0) + 3)
  if (renewed && !kind) {
    if (x) announce(w, capital, b, x === '诈和' ? '提出停战' : '提出' + x, false)
    if (y) announce(w, w.tiles[w.nations[b].capital], a, y === '诈和' ? '提出停战' : '提出' + y, false)
  }
  if (last?.kind === kind && last?.lord === lord) return
  if (defect) {
    league.trust[key] = Math.max(-100, (league.trust[key] ?? 0) - 40)
    const breaker = x === '毁约' || x === '宣战' || x === '诈和' ? a : b
    announce(w, w.tiles[w.nations[breaker].capital], breaker === a ? b : a, '背弃条约，双方信誉下降 40')
  }
  if (kind) {
    league.treaties[key] = { a, b, kind, since: w.tick, ...(lord !== undefined ? { lord } : {}) }
    const first = lord ?? (y === '宣战' || y === '毁约' || (kind === '交战' && y === '诈和') ? b : a)
    announce(
      w,
      w.tiles[w.nations[first].capital],
      first === b ? a : b,
      kind === '宗藩'
        ? '接受其臣服'
        : kind === '同盟'
          ? '缔结同盟'
          : kind === '休战'
            ? '达成停战'
            : kind === '断交'
              ? '断绝往来'
              : '进入战争',
    )
  } else if (last) {
    delete league.treaties[key]
    announce(w, capital, b, '结束原有关系')
  }
}

export function negotiateBorders(w: World) {
  if (!w.incursions) return
  if (
    !w.league &&
    !w.tiles.some((t) =>
      t.civic?.actions.some((a) => a.op === '外交' || a.op === '协约' || a.op === '保障航运'),
    )
  )
    return
  const league = (w.league ??= { treaties: {}, trust: {}, offers: {} })
  const seen = new Set<string>()
  for (const t of w.tiles)
    for (const id of t.near) {
      const a = t.owner,
        b = w.tiles[id].owner
      if (a < 0 || b < 0 || b <= a || seen.has(pair(a, b))) continue
      seen.add(pair(a, b))
      negotiate(w, a, b, intent(w, a, b), intent(w, b, a))
      agree(w, a, b)
    }
  for (const [key, pact] of Object.entries(league.pacts ?? {})) {
    if (seen.has(key)) continue
    if (w.nations[pact.a].extinctAt || w.nations[pact.b].extinctAt) delete league.pacts![key]
    else agree(w, pact.a, pact.b, false)
  }
  agreePassage(w)
  for (const [key, c] of Object.entries(league.treaties))
    if (!seen.has(key) || !adjacent(w, c.a, c.b)) {
      delete league.treaties[key]
      delete league.offers[key]
    }
}
function pay(from: Tile, to: Tile, amount: number) {
  if (!amount || amount > from.free || q(grain(to) + amount) > to.capacity) return false
  from.free = q(from.free - amount)
  to.free = q(to.free + amount)
  from.book.outgoing = q(from.book.outgoing + amount)
  to.book.incoming = q(to.book.incoming + amount)
  return true
}
function shareSkills(w: World, donor: Tile, recipient: Tile) {
  const source = donor.workshop,
    dest = recipient.workshop
  if (!dest || !source || source.remaining < 1) return
  if (
    !has(donor, '授艺') &&
    !agreed(w, donor.owner, recipient.owner, '共享技艺') &&
    !donor.civic?.actions.some((a) => a.op === '外交' && a.intent === '传艺' && a.to === recipient.owner)
  )
    return
  const skill = source.skills.find((a) => a.successes >= 2 && !dest.skills.some((b) => a.method === b.method))
  if (!skill) return
  if (!clue(dest, skill.method, skill.source, skill.careful, donor.id)) return
  source.remaining--
  source.stats.spent++
  emit(w, recipient, 'tutoring', JSON.stringify({ from: donor.id, method: skill.method }))
}
export function closed(w: World, b: Tile, s: Tile) {
  return (
    closedWall(b, s) ||
    !w.contact ||
    b.owner < 0 ||
    s.owner < 0 ||
    has(b, '闭市') ||
    has(s, '闭市') ||
    hostile(w, b.owner, s.owner) ||
    Math.max(embargoUntil(w, b, s.owner), embargoUntil(w, s, b.owner)) > w.tick
  )
}

export function commerce(w: World) {
  if (!w.incursions) return
  const used = new Set<number>()
  fulfill(w, used, closed)
  const prior = new Set<string>()
  const cash = w.tiles.map((t) => t.free)
  for (const t of w.tiles) {
    if (t.owner < 0) continue
    for (const id of t.near) {
      const other = w.tiles[id]
      if (t.owner === other.owner || other.owner < 0) continue
      const c = treaty(w, t.owner, other.owner)
      const key = pair(t.owner, other.owner)
      if (!prior.has(key) && !closed(w, t, other)) {
        const amount = aid(w, t, other, cash[t.id])
        if (amount > 0) {
          cash[t.id] -= amount
          prior.add(key)
        }
      }
      if (friendly(c) && !prior.has(key)) {
        const tribute = c?.lord === other.owner
        const need = c?.kind === '同盟' && other.history.at(-1)?.attacked && t.free > other.free * 1.2
        if (tribute || need) {
          const amount = Math.min(
            tribute ? 200 : 120,
            Math.floor(cash[t.id] * (tribute ? 0.05 : 0.025)),
            Math.floor(other.capacity - grain(other)),
          )
          if (amount > 0 && pay(t, other, amount)) {
            cash[t.id] -= amount
            prior.add(key)
            emit(w, other, 'shipment', JSON.stringify({ from: t.id, amount, tribute }))
          }
        }
      }
      if (closed(w, t, other)) continue
      shareSkills(w, t, other)
    }
  }
  const bids = []
  const components = []
  for (const b of w.tiles) {
    for (const bid of b.civic?.actions ?? []) {
      if (bid.op !== '买料') continue
      for (const id of b.near) {
        const s = w.tiles[id]
        if (s.owner === b.owner || closed(w, b, s)) continue
        const supply = s.factory?.inventory.find((m) => m.name === bid.part && m.count > 0)
        const ask = s.civic?.actions.find((x) => x.op === '卖料' && x.part === bid.part)
        if (!supply || ask?.op !== '卖料') continue
        const duty = agreed(w, s.owner, b.owner, '互免关税') ? 0 : tax(s, ask.price)
        const price = ask.price + duty
        const quantity = Math.min(
          3,
          supply.count,
          Math.floor(cash[b.id] / price),
          Math.floor((s.capacity - grain(s)) / price),
        )
        if (price <= bid.price && quantity > 0) components.push({ s, b, supply, quantity, duty, price })
      }
    }
  }
  for (const { s, b, supply, quantity, duty, price } of components.sort(
    (a, b) => a.price - b.price || a.s.id - b.s.id,
  )) {
    if (
      used.has(s.id) ||
      used.has(b.id) ||
      (b.factory &&
        b.factory.inventory.length >= 32 &&
        !b.factory.inventory.some((m) => m.name === supply.name))
    )
      continue
    if (!pay(b, s, quantity * price)) continue
    if (!receive((b.factory ??= factory()), supply.name, supply.properties, quantity, true))
      throw Error('Component delivery failed')
    supply.exported += quantity
    supply.count -= quantity
    used.add(s.id)
    used.add(b.id)
    auditFactory(s)
    auditFactory(b)
    emit(
      w,
      b,
      'goods',
      JSON.stringify({
        from: s.id,
        item: supply.name,
        quantity,
        duty: duty * quantity,
        price: price * quantity,
        component: true,
      }),
    )
  }
  for (const b of w.tiles) {
    if (!b.workshop || b.owner < 0) continue
    const requests: Action[] = [...(b.civic?.actions ?? [])]
    if (w.rulers && !w.rulers.includes(b.owner) && b.free >= 500) {
      for (const i of b.near)
        for (const sale of w.tiles[i].civic?.actions ?? []) {
          if (sale.op === '卖出' && b.workshop.stock[sale.item] < 4)
            requests.push({
              op: '买入',
              item: sale.item,
              price: sale.item === 'wood' || sale.item === 'ore' ? 12 : 36,
            })
        }
    }
    for (const order of requests) {
      if (order.op !== '买入') continue
      for (const id of b.near) {
        const s = w.tiles[id]
        if (!s.workshop || s.owner === b.owner || closed(w, b, s)) continue
        const ask =
          s.civic?.actions.find(
            (a): a is Extract<Action, { price: number }> => a.op === '卖出' && a.item === order.item,
          ) ??
          (w.rulers && !w.rulers.includes(s.owner) && s.workshop.stock[order.item] > 6
            ? { price: order.item === 'wood' || order.item === 'ore' ? 8 : 20 }
            : undefined)
        if (!ask) continue
        const duty = agreed(w, b.owner, s.owner, '互免关税') ? 0 : tax(s, ask.price)
        const price = ask.price + duty
        if (order.price < price) continue
        const canUseCoins = !!portion(s, '接受外币') && !!portion(b, '接受外币')
        let quantity = Math.min(
          3,
          s.workshop.stock[order.item],
          order.item === 'wood' ? 24 - b.workshop.stock.wood : 3,
        )
        const fx = portion(b, '汇率浮动') || portion(s, '汇率浮动')
        while (quantity > 0) {
          const total = quantity * price
          if (cash[b.id] >= total && grain(s) + total <= s.capacity) break
          if (
            canUseCoins &&
            (fx
              ? quoteCurrency(b, s, total)
              : (b.coins?.treasury ?? 0) >= total &&
                (((s.coins?.minted ?? 0) + (s.coins?.incoming ?? 0)) * portion(s, '接受外币')) / 100 >= total)
          )
            break
          quantity--
        }
        if (quantity > 0) bids.push({ s, b, item: order.item, quantity, duty, price })
      }
    }
  }
  bids.sort((x, y) => x.price - y.price || x.b.id - y.b.id || x.s.id - y.s.id)
  for (const { s, b, item, quantity, duty, price } of bids) {
    if (used.has(b.id) || used.has(s.id) || (item === 'wood' && b.workshop!.stock.wood + quantity > 24))
      continue
    const coins = settleCoins(b, s, quantity * price)
    if (!coins && !pay(b, s, quantity * price)) continue
    used.add(b.id)
    used.add(s.id)
    s.workshop!.stock[item] -= quantity
    s.workshop!.used[item] += quantity
    b.workshop!.stock[item] += quantity
    b.workshop!.supplied[item] += quantity
    auditWorkshop(s.workshop!)
    auditWorkshop(b.workshop!)
    const key = pair(b.owner, s.owner)
    if (w.league) w.league.trust[key] = Math.min(100, (w.league.trust[key] ?? 0) + 2)
    emit(
      w,
      b,
      'goods',
      JSON.stringify({
        from: s.id,
        item,
        quantity,
        price: price * quantity,
        duty: duty * quantity,
        coins,
        exchange: coins && portion(b, '汇率浮动') ? b.coins?.exchange?.last : undefined,
      }),
    )
  }
}

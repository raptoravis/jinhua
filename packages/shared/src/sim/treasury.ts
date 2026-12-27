import { emit, q, sum, split, resisting, population } from './model.ts'
import type { Tile, World, Adult } from './model.ts'
import { portion } from './statutes.ts'
import { extended } from './extensions.ts'
import { spend } from '../civilization/foundry.ts'
import { openMarket, type Exchange } from './bank.ts'

export type CharterRight = {
  band: number
  plot: number
  served: number
  needed: number
  line: '公有' | '子女' | '女嗣'
  origin: '军功' | '轮值'
  epoch: number
}
export type Treasury = {
  exchange?: Exchange
  treasury: number
  wallets: number[]
  minted: number
  incoming: number
  outgoing: number
  unit: number
  change?: { from: number; to: number; converted: number }
  season: number
  turn: number
  rotation: number
  roster: number
  served: number
  merit: number[]
  badges: number[]
  outstanding: number[]
  rights: CharterRight[]
  onDuty: number[]
  leaveDue: number
  delegates: { office: '行会' | '保甲'; until: number; epoch: number }[]
  guild: number
  collected: number
  relief: number
  account: {
    assessed: number
    received: number
    remitted: number
    wages: number
    excused: number
    contracted: number
    missed: number
  }
}
export function newTreasury(): Treasury {
  return {
    treasury: 0,
    wallets: [0, 0, 0],
    minted: 0,
    incoming: 0,
    outgoing: 0,
    unit: 1,
    season: 0,
    turn: 0,
    rotation: 1,
    roster: 0,
    served: 0,
    merit: [0, 0, 0],
    badges: [0, 0, 0],
    outstanding: [0, 0, 0],
    rights: [],
    onDuty: [0, 0, 0],
    leaveDue: 0,
    delegates: [],
    guild: 0,
    collected: 0,
    relief: 0,
    account: empty(),
  }
}
const empty = () => ({
  assessed: 0,
  received: 0,
  remitted: 0,
  wages: 0,
  excused: 0,
  contracted: 0,
  missed: 0,
})
const count = (t: Tile) => Math.min(t.m, Math.max(0, Math.floor(t.rate * t.m)))
export function initialize(w: World, t: Tile) {
  if (!t.economy || !w.incursions || t.owner < 0) return
  if (!t.coins && !t.registry && !t.civic?.actions.some((a) => extended(a.op))) return
  const f = (t.coins ??= newTreasury())
  f.season = Math.floor(w.tick / 12) + 1
  f.account = empty()
  f.rotation = portion(t, '轮值') || 1
  f.turn = f.rotation > 1 ? ((f.season - 1) % f.rotation) % 3 : (f.season - 1) % 3
  f.roster = count(t)
  f.served = 0
  f.onDuty = [0, 0, 0]
  const unit = portion(t, '改币')
  if (unit && f.unit !== unit) {
    f.change = { from: f.unit, to: unit, converted: f.minted + f.incoming - f.outgoing }
    emit(
      w,
      t,
      'fiscal',
      '旧币按新面额折算，' + f.change.converted + ' 基准币换为 ' + f.change.converted * unit + ' 新币',
    )
    f.unit = unit
  }
  const old = f.delegates
  openMarket(w, t)
  f.delegates = old.filter(
    (d) =>
      d.epoch === t.epoch && d.until >= f.season && portion(t, d.office === '保甲' ? '授权保甲' : '授权行会'),
  )
  for (const office of ['行会', '保甲'] as const) {
    const key = office === '保甲' ? '授权保甲' : '授权行会'
    const length = portion(t, key)
    const group = office === '保甲' ? t.watch : t.circle
    if (!length) continue
    const law = t.local.code?.find(
      (l) => t.civic?.active.includes(l.name) && l.terms.some((a) => a.actions.some((c) => c.op === key)),
    )
    const age = law ? (t.civic?.ages[JSON.stringify(law)] ?? 1) : 1
    if (age > length) continue
    if (!group?.work) {
      emit(w, t, 'missed', office + '未能履职，委托未执行')
      continue
    }
    if (!f.delegates.some((d) => d.office === office)) {
      f.delegates.push({ office, until: f.season + length - age, epoch: t.epoch })
      emit(
        w,
        t,
        'fiscal',
        office +
          '获得' +
          (office === '行会' ? '市场和传艺' : '轮值与互保') +
          '委托，至第 ' +
          (f.season + length - age) +
          ' 季',
      )
    }
  }
  if (t.circle?.work) {
    const fee = portion(t, '行会会费')
    for (const [i, wallet] of f.wallets.entries()) {
      const paid = Math.floor((wallet * fee) / 100)
      f.wallets[i] -= paid
      f.guild += paid
      f.collected += paid
    }
    const dest = t.economy.households.findIndex((h) => h.supply < 0.92)
    if (dest >= 0 && f.guild) {
      const help = Math.min(f.guild, 24)
      f.wallets[dest] += help
      f.guild -= help
      f.relief += help
    }
  }
  const guarantee = portion(t, '互保')
  if (guarantee && t.watch?.work) {
    const bands = t.economy.households.slice().sort((a, b) => a.stores - b.stores)
    const richest = bands[2],
      poorest = bands[0]
    const payment = q(Math.min((richest.stores - poorest.stores) * 0.5, (richest.stores * guarantee) / 100))
    if (payment) {
      richest.stores = q(richest.stores - payment)
      poorest.stores = q(poorest.stores + payment)
      emit(w, t, 'fiscal', '保甲互保实付 ' + Math.round(payment) + ' 份私粮')
    }
  }
  if (portion(t, '守边授田') && !f.rights.some((r) => r.origin === '轮值'))
    allocateAward(w, t, f.turn, portion(t, '守边授田'), '轮值')
}
export function delegated(t: Tile, office: '保甲' | '行会') {
  return (
    !!t.coins?.delegates.some(
      (d) => d.office === office && d.epoch === t.epoch && d.until >= t.coins!.season,
    ) && !!(office === '行会' ? t.circle : t.watch)?.work
  )
}
export function held(t: Tile) {
  const a = [0, 0, 0]
  for (const r of t.coins?.rights ?? []) a[r.band] = q(a[r.band] + r.plot)
  return a
}
export function allocateAward(w: World, t: Tile, band: number, want: number, origin: CharterRight['origin']) {
  const f = t.coins!,
    e = t.economy!
  const plot = Math.min(want, Math.floor(q(e.commons - sum(held(t)))))
  if (plot <= 0) return 0
  const line = portion(t, '女嗣承田') ? '女嗣' : portion(t, '世袭') ? '子女' : '公有'
  f.rights.push({
    band,
    plot,
    origin,
    served: 0,
    needed: portion(t, '女嗣承田') || portion(t, '世袭') || 3,
    line,
    epoch: t.epoch,
  })
  emit(w, t, 'fiscal', origin + '授田 ' + plot + ' 亩，使用权归第 ' + (band + 1) + ' 户组')
  return plot
}
export function rotation(t: Tile) {
  const f = t.coins
  if (!f || f.rotation <= 1) return 1
  const owed = Math.min(f.leaveDue, Math.floor(f.roster * 0.2))
  return Math.max(0, 1 / f.rotation - owed / Math.max(1, f.roster))
}
export function muster(t: Tile, actual: number) {
  const f = t.coins
  if (!f) return
  f.served += actual
  if (f.rotation > 1) f.onDuty[f.turn] += Math.floor(actual)
  else for (let i = 0; i < 3; i++) f.onDuty[i] += Math.floor(actual / 3)
}
export function recordMerit(t: Tile, won: boolean) {
  const f = t.coins
  if (f && won && f.onDuty[f.turn] > 0) f.merit[f.turn]++
}
export function successionRights(t: Tile, heirs: Adult[]) {
  const f = t.coins
  if (!f) return
  f.rights = f.rights.filter((r) => {
    if (r.line === '公有' || r.served < r.needed) return false
    const claims = [0, 0, 0]
    for (const a of heirs) {
      const eligible = r.line === '女嗣' ? a.f : a.f + a.m
      claims[a.e < 0.9 ? 0 : a.e > 1.1 ? 2 : 1] += eligible * a.e
    }
    if (!sum(claims)) return false
    r.band = claims.indexOf(Math.max(...claims))
    r.served = 0
    r.epoch = t.epoch
    return true
  })
  const part = f.wallets.map((v) => Math.floor(v * 0.12)),
    total = sum(part)
  const weights = [0, 0, 0]
  for (const a of heirs) weights[a.e < 0.9 ? 0 : a.e > 1.1 ? 2 : 1] += (a.f + a.m) * a.e
  if (total && sum(weights)) {
    const portions = split(total, weights).map(Math.floor)
    portions[weights.indexOf(Math.max(...weights))] += total - sum(portions)
    f.wallets = f.wallets.map((v, i) => v - part[i] + portions[i])
  }
}

// Obligations and purchases are two settlements. Commutation never creates workers.
export function commute(due: number, balance: number, rate: number, wage: number, volunteers: number) {
  const excused = rate ? Math.min(Math.floor(due), Math.floor(balance / rate)) : 0
  const received = excused * rate
  const hired = wage ? Math.min(excused, Math.floor(volunteers), Math.floor(received / wage)) : 0
  return {
    excused,
    received,
    hired,
    unpaid: q(due - excused),
    wages: hired * wage,
    left: received - hired * wage,
  }
}
export function laborMarket(t: Tile, required: number, free: number) {
  const f = t.coins
  if (!f) return { service: required, excused: 0 }
  const rate = portion(t, '折役'),
    wage = portion(t, '雇工')
  const paid = commute(required, f.wallets[f.turn], rate, 0, 0)
  f.wallets[f.turn] -= paid.received
  f.treasury += paid.received
  const offers = resisting(t, 'FARMERS') ? 0 : Math.max(0, Math.floor(free * 0.04))
  const hired = wage ? Math.min(offers, paid.excused, Math.floor(f.treasury / wage)) : 0
  f.treasury -= hired * wage
  f.wallets[(f.turn + 1) % 3] += hired * wage
  f.account.received += paid.received
  f.account.wages += hired * wage
  f.account.contracted += hired
  f.account.excused += paid.excused
  f.account.missed += paid.excused - hired
  return { service: q(paid.unpaid + hired), excused: paid.excused }
}
export function cashTax(t: Tile, i: number, due: number) {
  const f = t.coins
  if (!f) return 0
  const price = portion(t, '折税')
  f.account.assessed = q(f.account.assessed + due)
  const reduction = price ? Math.min(Math.floor(f.wallets[i] / price), Math.floor(due)) : 0
  const paid = reduction * price
  f.wallets[i] -= paid
  f.treasury += paid
  f.account.remitted += paid
  return reduction
}

export function finishFinance(w: World, t: Tile) {
  const f = t.coins
  if (!f || !t.economy || t.owner < 0) return
  const a = t.workshop,
    lots = portion(t, '铸币')
  if (a && lots) {
    let issued = 0
    for (let i = 0; i < lots; i++)
      if (spend(a, 2, { METAL: 1 })) {
        f.minted += 240
        issued += 240
        f.treasury += 96
        f.wallets = f.wallets.map((v) => v + 48)
      }
    if (issued)
      emit(w, t, 'fiscal', '铸出 ' + issued * f.unit + ' 币，向家户实发 ' + issued * 0.6 * f.unit + ' 币')
    else emit(w, t, 'missed', '铸币缺少金属或工时，本季没有增发')
  }
  const rate = portion(t, '军功授田')
  for (let i = 0; i < 3; i++) {
    if (rate && f.merit[i]) {
      f.outstanding[i] += f.merit[i] * rate
      f.badges[i] += f.merit[i]
    }
    f.merit[i] = 0
    if (f.outstanding[i]) {
      f.outstanding[i] -= allocateAward(w, t, i, f.outstanding[i], '军功')
      if (f.outstanding[i]) emit(w, t, 'missed', '公田不足，尚欠军功田 ' + f.outstanding[i] + ' 亩')
    }
  }
  f.rights = f.rights.filter((r) => {
    if (t.lastGarrison > 0 && f.onDuty[r.band] > 0) r.served++
    if (r.line === '公有' && r.served >= r.needed) {
      emit(w, t, 'fiscal', '收回到期公田 ' + r.plot + ' 亩')
      return false
    }
    return true
  })
  if (f.rotation > 1) {
    const due = Math.floor(f.roster / f.rotation)
    const actual = Math.round(f.served / 12)
    f.leaveDue = Math.max(0, Math.round(f.leaveDue * 0.5) + actual - due)
    if (delegated(t, '保甲')) f.leaveDue = Math.floor(f.leaveDue / 2)
    emit(
      w,
      t,
      'fiscal',
      '本季第 ' +
        (((f.season - 1) % f.rotation) + 1) +
        ' 番应到 ' +
        due +
        '，日均到勤 ' +
        actual +
        '，待补休 ' +
        f.leaveDue,
    )
  }
  if (f.account.received || f.account.remitted)
    emit(
      w,
      t,
      'fiscal',
      '收折役款 ' +
        f.account.received * f.unit +
        ' 币，免役 ' +
        f.account.excused +
        ' 工日，实雇 ' +
        f.account.contracted +
        ' 工日，收税 ' +
        f.account.remitted * f.unit +
        ' 币',
    )
}
export function auditTreasury(t: Tile) {
  const f = t.coins
  if (!f) return
  const all = [...f.wallets, f.treasury, f.guild, ...Object.values(f.exchange?.reserves ?? {})]
  if (
    !all.every((x) => Number.isSafeInteger(x) && x >= 0) ||
    sum(all) !== f.minted + f.incoming - f.outgoing ||
    q(sum(held(t))) > t.economy!.commons ||
    f.account.contracted > f.account.excused ||
    population(t) < 0
  )
    throw Error('Monetary or tenure imbalance ' + t.id)
}

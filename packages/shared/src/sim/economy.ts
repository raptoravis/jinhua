import { clamp, emit, grain, population, q, split, sum, resisting } from './model.ts'
import type { Adult, Economy, Tile, World } from './model.ts'
import { harvest } from './agriculture.ts'
import { tending } from './livestock.ts'
import { held, laborMarket, cashTax, successionRights } from './treasury.ts'
import { migrantShare } from './community.ts'

import { portion } from './statutes.ts'
import { deferred } from './registry.ts'
export const DEFAULT_TAX = 0.14
export const DEFAULT_LABOR = 0.04
export const PRICE = 5 // grain per area unit, no money creation
export const account = (e: number) => (e < 0.9 ? 0 : e > 1.1 ? 2 : 1)

// Three equally sized representative household groups. Arable rights and
// grain have distinct units. A grant of usufruct never transfers title.
export function found(t: Tile) {
  if (t.economy) throw Error('Farm accounts already exist')
  const area = q(0.4 * t.land)
  const [commons, ...deeds] = split(area, [20, 16, 25, 39])
  const [publicStock, ...privateStock] = split(t.free, [40, 10, 20, 30])
  t.free = publicStock
  const e: Economy = {
    area,
    commons,
    households: deeds.map((title, i) => ({
      title,
      use: title,
      stores: privateStock[i],
      due: 0,
      paid: 0,
      arrears: 0,
      supply: 1,
      harvest: 0,
      service: 0,
      gap: 0,
    })),
    works: 0,
    equalUse: false,
    taxDiscount: 0,
    laborDiscount: 0,
    ledger: {
      civilians: 0,
      farm: 0,
      service: 0,
      civic: 0,
      ritual: 0,
      research: 0,
      husbandry: 0,
      herding: 0,
      toSeed: 0,
      idle: 0,
      military: 0,
      publicCrop: 0,
      assessed: 0,
      collected: 0,
      relief: 0,
      militaryFood: 0,
    },
    totals: {
      assessed: 0,
      collected: 0,
      service: 0,
      relief: 0,
      sales: 0,
      areaSold: 0,
      feesWaived: 0,
      workExcused: 0,
      reassigned: 0,
      publicCrop: 0,
    },
  }
  t.economy = e
  assign(t)
}

export function assign(t: Tile) {
  const e = t.economy!
  const hs = e.households
  const leases = held(t)
  const unassigned = q(e.commons - sum(leases))
  const regime = t.local.landPolicy ?? (e.equalUse ? 'EQUAL_USE' : 'FREEHOLD')
  if (regime === 'COMMON_FIELD') {
    hs.forEach((h, i) => (h.use = q(h.title + leases[i])))
    return
  }
  const weights = regime === 'EQUAL_USE' ? hs.map((h) => Math.max(0, e.area / 3 - h.title)) : [1, 1, 1]
  const grants = split(unassigned, weights)
  hs.forEach((h, i) => (h.use = q(h.title + grants[i] + leases[i])))
}

export function inequality(values: number[]) {
  const total = sum(values)
  if (!total) return 0
  let diff = 0
  for (const a of values) for (const b of values) diff += Math.abs(a - b)
  return q(diff / (2 * values.length * total))
}

// Each band retains its field or leases the unused part for a share of the crop.
// Harvest and actual labor are both capped by available land and hands.
export function cultivate(
  t: Tile,
  civilians: number,
  military: number,
  potential: number,
  civicRate = 0,
  activities?: { ritual: boolean; research: boolean; husbandry?: number },
  era = 'mild',
) {
  const e = t.economy!,
    l = e.ledger,
    hs = e.households
  const rate = t.local.laborRate ?? DEFAULT_LABOR
  const requested = q(
    civilians *
      rate *
      (1 - Math.max(portion(t, '减役') / 100, t.local.laborRate === undefined ? e.laborDiscount : 0)),
  )
  const refused = resisting(t, 'FARMERS') ? q(requested * (t.politics!.stage === 'REVOLT' ? 0.6 : 0.3)) : 0
  const obligation = laborMarket(t, q(requested - refused), q(civilians - requested))
  const service = obligation.service
  if (refused) t.politics!.totals.refusedWork = q(t.politics!.totals.refusedWork + refused)
  const available = q(civilians - service)
  const civic = q(available * clamp(civicRate))
  const other = q(available - civic)
  l.ritual = activities?.ritual ? q(Math.min(8, other * 0.004)) : 0
  const train = t.local.workshop === 'TRAIN'
  l.research = activities?.research
    ? Math.floor(Math.min(train ? 36 : 22, (other - l.ritual) * (train ? 0.025 : 0.014)))
    : 0
  const free = q(other - l.ritual - l.research)
  l.husbandry = Math.min(Math.floor(free), activities?.husbandry ?? 0)
  l.herding = activities && t.farm?.herd ? Math.min(Math.floor(free) - l.husbandry, tending(t.farm.herd)) : 0
  const hands = q(free - l.husbandry - l.herding)
  const planted = t.farm?.planted ?? 1
  const common =
    t.local.landPolicy === 'COMMON_FIELD' ? Math.min(q(e.commons - sum(held(t))) * planted, hands) : 0
  const per = (hands - common) / 3
  const worked = hs.map((h) => Math.min(h.use * planted, per))
  const spare = hs.map((_, i) => Math.max(0, per - worked[i]))
  const unfarmed = hs.map((h, i) => Math.max(0, h.use * planted - worked[i]))
  const extra = sum(spare),
    fields = sum(unfarmed)
  const hired = Math.min(extra, fields)
  const farm = q(common + sum(worked) + hired)
  // Rent is 40% of the leased crop. The worker receives the other 60%.
  const output = worked.map(
    (n, i) =>
      n +
      (extra ? (0.6 * hired * spare[i]) / extra : 0) +
      (fields ? (0.4 * hired * unfarmed[i]) / fields : 0),
  )
  const base = q(potential * clamp(farm / e.area) * (0.97 + 0.12 * e.works))
  l.toSeed = 0
  const produced = t.farm ? harvest(t, base, farm, era) : base
  const [publicCrop, ...income] = split(produced, [common, ...output])
  const duties = split(
    service,
    t.coins?.rotation && t.coins.rotation > 1 ? hs.map((_, i) => Number(t.coins!.turn === i)) : [1, 1, 1],
  )
  hs.forEach((h, i) => {
    h.harvest = income[i]
    h.service = duties[i]
  })
  l.civilians = civilians
  l.military = military
  l.farm = farm
  l.idle = q(hands - farm)
  l.service = service
  l.civic = civic
  l.publicCrop = publicCrop
  e.totals.service = q(e.totals.service + service)
  e.totals.workExcused = q(e.totals.workExcused + q(civilians * rate) - requested + obligation.excused)
  e.totals.publicCrop = q(e.totals.publicCrop + publicCrop)
  // Improvements decay. Today's labor first affects tomorrow's yield.
  e.works = q(clamp(e.works * 0.98 + (0.02 * service) / (e.area * 0.08)))
  return produced
}

// Collect only what exists. Unpaid assessments remain a receivable, never food.
export function distribute(t: Tile, need: number, armyNeed: number) {
  const e = t.economy!,
    hs = e.households,
    l = e.ledger
  const rate = t.local.taxRate ?? (t.local.preset === 'DOC_WAR_GRANARY_TAX' ? 0.24 : DEFAULT_TAX)
  const base = t.local.taxBase ?? 'HARVEST'
  const liabilities = hs.map((h) =>
    base === 'HARVEST'
      ? h.harvest
      : base === 'LAND'
        ? (h.use * t.yield) / e.area
        : (2 * (l.civilians + l.military)) / 3,
  )
  const demand = split(q(need - armyNeed), [1, 1, 1])
  let collected = 0,
    assessed = 0
  let paidInCoin = 0
  const scheduled = portion(t, '分期') === 2
  const collect = !scheduled || t.season.ticks === 5 || t.season.ticks === 11
  const gaps = hs.map((h, i) => {
    const normal = population(t) + l.military ? q(rate * liabilities[i]) : 0
    const discount = Math.max(
      portion(t, '减税') / 100,
      t.local.taxRate === undefined && t.local.preset !== 'DOC_WAR_GRANARY_TAX' ? e.taxDiscount : 0,
    )
    const migrants = migrantShare(t, 'exempt')
    h.due = q(normal * (1 - discount) * (1 - migrants))
    e.totals.feesWaived = q(e.totals.feesWaived + normal - h.due)
    const assets = q(h.stores + h.harvest)
    // Collection of old arrears cannot confiscate the current subsistence ration.
    const recoverable = Math.max(0, q(h.arrears - deferred(t, i)))
    const recovery = Math.min(recoverable, Math.max(0, q(assets - h.due - demand[i])))
    const bill = collect ? q(h.due + (scheduled ? recoverable : recovery)) : 0
    const paid = cashTax(t, i, bill)
    paidInCoin += paid
    const payable = Math.min(assets, q(bill - paid))
    const withheld = resisting(t, 'CLANS') && i === t.politics!.band ? q(payable * 0.5) : 0
    h.paid = q(payable - withheld)
    if (withheld) t.politics!.totals.withheldTax = q(t.politics!.totals.withheldTax + withheld)
    h.arrears = q(h.arrears + h.due - h.paid - paid)
    assessed += h.due
    collected += h.paid
    const balance = q(assets - h.paid - demand[i])
    h.stores = Math.max(0, balance)
    return Math.max(0, -balance)
  })
  l.assessed = q(assessed)
  l.collected = q(collected)
  const pool = q(t.free + l.publicCrop + l.collected)
  l.militaryFood = Math.min(pool, armyNeed)
  const gap = q(sum(gaps))
  l.relief = Math.min(q(pool - l.militaryFood), gap)
  const aid = split(l.relief, gaps)
  hs.forEach((h, i) => {
    const deficit = q(gaps[i] - aid[i])
    h.gap = q(h.gap + deficit)
    h.supply = demand[i] ? 1 - deficit / demand[i] : 1
  })
  t.free = q(pool - l.militaryFood - l.relief)
  e.totals.collected = q(e.totals.collected + l.collected + paidInCoin)
  e.totals.assessed = q(e.totals.assessed + l.assessed)
  e.totals.relief = q(e.totals.relief + l.relief)
  const used = q(need - armyNeed + l.militaryFood - gap + l.relief)
  // Tenants and government share physical storage. Overflow is spoiled in
  // proportion to the new balances, without touching pre-existing reserves.
  const excess = Math.max(0, q(grain(t) - t.capacity))
  let lostPublic = 0
  if (excess) {
    const [pub, ...lost] = split(excess, [t.free, ...hs.map((h) => h.stores)])
    lostPublic = pub
    t.free = q(t.free - pub)
    hs.forEach((h, i) => (h.stores = q(h.stores - lost[i])))
  }
  t.season.deprivation += hs.reduce((s, h) => s + (1 - h.supply) / 3, 0)
  if (collect) t.season.unpaid += Math.max(0, l.assessed - l.collected - paidInCoin)
  const publicNet = q(l.publicCrop + l.collected - l.militaryFood - l.relief - lostPublic)
  return { used, waste: excess, publicNet, armySupply: armyNeed ? l.militaryFood / armyNeed : 1 }
}

// Distress sales clear at a fixed grain price. A deed and its payment move
// in the same step, and publicly allocated cultivation rights cannot be sold.
export function market(w: World, t: Tile) {
  const e = t.economy!,
    hs = e.households
  const sellers = hs.filter((h) => h.gap > 0 && h.title > 0).sort((a, b) => b.gap - a.gap)
  for (const seller of sellers) {
    const buyer = hs.filter((h) => !h.gap && h !== seller).sort((a, b) => b.stores - a.stores)[0]
    if (!buyer) break
    const area = q(
      Math.floor(Math.min(seller.title * 0.06, seller.gap / PRICE, (buyer.stores * 0.35) / PRICE) * 1e6) /
        1e6,
    )
    if (!area) continue
    const payment = q(area * PRICE)
    seller.title = q(seller.title - area)
    buyer.title = q(buyer.title + area)
    seller.stores = q(seller.stores + payment)
    buyer.stores = q(buyer.stores - payment)
    e.totals.sales = q(e.totals.sales + payment)
    e.totals.areaSold = q(e.totals.areaSold + area)
    emit(w, t, 'landSale', JSON.stringify({ from: hs.indexOf(seller), to: hs.indexOf(buyer), area, payment }))
  }
  for (const h of hs) h.gap = 0
  assign(t)
}

// Retiring households transfer only 12% of existing private assets. A child's
// claim weights allocation, it never mints an extra plot or a sack of grain.
export function succession(t: Tile, heirs: Adult[]) {
  successionRights(t, heirs)
  const e = t.economy!,
    hs = e.households
  const claims = [0, 0, 0]
  for (const a of heirs) {
    const n = (a.f + a.m) * a.e
    if (a.raised.inheritance === 'EQUAL_CHILDREN') {
      for (let i = 0; i < 3; i++) claims[i] += n / 3
    } else claims[account(a.e)] += n
  }
  if (!sum(claims)) return
  for (const key of ['title', 'stores'] as const) {
    const estate = hs.map((h) => q(h[key] * 0.12))
    const portions = split(q(sum(estate)), claims)
    hs.forEach((h, i) => (h[key] = q(h[key] - estate[i] + portions[i])))
  }
  assign(t)
}

export function auditEconomy(t: Tile) {
  const e = t.economy!,
    hs = e.households,
    l = e.ledger
  const common = t.local.landPolicy === 'COMMON_FIELD' ? q(e.commons - sum(held(t))) : 0
  if (
    q(e.commons + sum(hs.map((h) => h.title))) !== e.area ||
    q(common + sum(hs.map((h) => h.use))) !== e.area ||
    q(l.farm + l.idle + l.service + l.civic + l.ritual + l.research + l.husbandry + l.herding) !==
      l.civilians ||
    q(l.publicCrop + sum(hs.map((h) => h.harvest)) + l.toSeed) !== t.book.produced ||
    q(e.totals.assessed - e.totals.collected - sum(hs.map((h) => h.arrears))) !== 0 ||
    hs.some(
      (h) =>
        ![h.title, h.use, h.stores, h.paid, h.arrears, h.service].every((x) => Number.isFinite(x) && x >= 0),
    ) ||
    l.idle < 0 ||
    l.farm < 0 ||
    l.service < 0 ||
    l.civic < 0 ||
    l.ritual < 0 ||
    l.research < 0 ||
    l.husbandry < 0 ||
    l.herding < 0 ||
    l.toSeed < 0
  )
    throw Error('Land, tax or labor imbalance at tile ' + t.id + ' ' + JSON.stringify(e))
}

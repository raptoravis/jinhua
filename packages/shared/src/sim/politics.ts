import { blocs, clamp, emit, population, q, SEASON, split, sum } from './model.ts'
import type { Bloc, Faction, Politics, Stage, Tile, World } from './model.ts'
import { inequality } from './economy.ts'
import { evidence, resetAdministration } from './jurisdiction.ts'
import { distances } from './policy.ts'

// The same residents can have economic, kinship and military roles. These
// are political constituencies, never additional persons or stockpiles.
export function observeSociety(t: Tile, armyNeed: number, armySupply: number) {
  const e = t.economy!,
    l = e.ledger,
    s = t.politics!.samples
  s.ticks++
  s.tax += clamp(l.assessed / Math.max(1, t.book.produced))
  s.service += l.civilians ? l.service / l.civilians : 0
  s.unpaid += l.assessed ? clamp(1 - l.collected / l.assessed) : 0
  s.armyShortage += armyNeed ? 1 - armySupply : 0
  s.mobilization += l.military / Math.max(1, l.civilians + l.military)
  const supplies = e.households.map((h) => h.supply)
  s.hunger += 1 - Math.min(...supplies)
  s.meanHunger += 1 - sum(supplies) / supplies.length
  s.clanHunger += 1 - e.households.reduce((a, b) => (a.title >= b.title ? a : b)).supply
}

function demands(t: Tile, p: Politics, hops: number | undefined) {
  const econ = t.economy!,
    hh = econ.households
  const s = p.samples
  const n = Math.max(1, s.ticks)
  const kin = t.ancestry.map((_, i) => sum(t.adults.map((a) => a.clan[i] * (a.m + a.f))))
  p.clan = kin.indexOf(Math.max(...kin))
  const dominant = kin[p.clan] / Math.max(1, sum(kin))
  const title = hh.map((h) => h.title),
    privateLand = sum(title)
  p.band = title.indexOf(Math.max(...title))
  const share = title[p.band] / Math.max(1, privateLand)
  const missingLand = clamp(1 - (3 * Math.min(...hh.map((h) => h.use))) / econ.area)
  const distance = hops === undefined ? 1 : clamp(hops / 5)
  // One missed meal in six over a full season is already a severe shortage.
  const hungry = clamp(s.hunger / n / 0.16)
  const residents = clamp(s.meanHunger / n / 0.16)
  const kinHunger = clamp(s.clanHunger / n / 0.16)
  const tax = clamp((s.tax / n - 0.14) / 0.2)
  const labor = clamp((s.service / n - 0.04) / 0.16)
  const unpaid = s.unpaid / n
  const short = clamp(s.armyShortage / n / 0.2)
  const draft = clamp((s.mobilization / n - 0.1) / 0.18)
  const war = clamp(s.losses / Math.max(1, population(t)) / 0.12)
  const strained = clamp(s.transfers / Math.max(1, t.yield))
  const concentration = inequality(title)
  const influence = [
    0.36 + 0.18 * missingLand,
    0.16 + 0.32 * share + 0.15 * dominant,
    0.3 + 0.1 * econ.works,
    0.18 + 0.32 * draft + 0.18 * clamp(t.lastGarrison / Math.max(1, t.m)),
  ]
  const pressure = [
    0.7 * hungry + 0.34 * tax + 0.42 * labor + 0.24 * missingLand + 0.16 * war,
    0.38 * tax +
      0.24 * labor +
      0.24 * distance +
      0.3 * concentration +
      0.22 * unpaid +
      0.2 * residents +
      0.2 * kinHunger,
    0.5 * unpaid +
      0.23 * distance +
      0.26 * tax +
      0.19 * labor +
      0.24 * strained +
      0.2 * t.ruin +
      0.46 * residents,
    0.91 * short + 0.38 * draft + 0.45 * war + 0.2 * distance + 0.16 * strained,
  ]
  const power = sum(influence)
  const response = respond(t, p)
  for (const [i, key] of blocs.entries()) {
    const group = p.groups[key]
    group.influence = q(influence[i] / power)
    group.pressure = q(clamp(pressure[i]))
    group.grievance = q(
      clamp(
        0.65 * group.grievance + 0.35 * group.pressure - (response?.recipient === key ? response.effect : 0),
      ),
    )
  }
  // A coalition needs both broad support and an opportunity to break away.
  p.participants = blocs.filter((key) => p.groups[key].grievance >= 0.4)
  p.backing = q(sum(p.participants.map((key) => p.groups[key].grievance * p.groups[key].influence)))
  const loyal = clamp(t.lastGarrison / Math.max(1, t.m * 0.2)) * (1 - short) * (1 - p.groups.ARMY.grievance)
  // Only actual public relief arriving via allied routes demonstrates
  // central reach. Loot and transfers between domestic accounts do not.
  const last = t.history.at(-1)
  const relief = last?.need ? clamp((s.aid * last.ticks) / last.need) : 0
  p.control = q(
    clamp(0.32 + 0.1 * relief + 0.22 * (1 - distance) + 0.2 * loyal + 0.3 * p.patrol - 0.16 * t.ruin),
  )
  p.last = s
  p.samples = evidence()
}

// Paid at the end of the season. Only current, unsealed public grain can be
// used. Relief changes ownership; patrol rations leave the physical ledger.
function respond(t: Tile, p: Politics): { recipient: Bloc; effect: number } | undefined {
  p.patrol = 0
  if (p.stage === 'CALM' || !t.free || !population(t)) return
  const populationBase = population(t)
  if (t.local.response === 'ENFORCE') {
    const available = Math.min(t.lastGarrison, t.f + t.m) * (1 - p.groups.ARMY.grievance)
    const paid = q(Math.min(t.free * 0.2, available * 0.5))
    p.patrol = q(clamp(paid / Math.max(1, 0.04 * populationBase)))
    t.free = q(t.free - paid)
    t.book.consumed = q(t.book.consumed + paid)
    p.totals.patrolFood = q(p.totals.patrolFood + paid)
    return
  }
  // A payout must address a concrete claim. Civilian aid cannot buy the
  // army's allegiance or discharge the officials' uncollected tax accounts.
  const explicit = t.local.response === 'CONCILIATE'
  const applicants = p.participants.filter(
    (key) =>
      key !== 'OFFICIALS' && (key === 'ARMY' ? p.samples.armyShortage > 0 : explicit || p.samples.hunger > 0),
  )
  const weight = (key: Bloc) => p.groups[key].grievance * p.groups[key].influence
  const recipient = applicants.sort((a, b) => weight(b) - weight(a))[0]
  if (!recipient) return
  const requested = q(0.12 * populationBase)
  const grant = q(Math.min(requested, t.free * (explicit ? 0.25 : 0.05)))
  const hh = t.economy!.households
  t.free = q(t.free - grant)
  if (recipient === 'ARMY') {
    t.book.consumed = q(t.book.consumed + grant)
    p.totals.backPay = q(p.totals.backPay + grant)
  } else {
    const beneficiary =
      recipient === 'CLANS'
        ? hh[p.band]
        : hh.reduce((a, b) =>
            a.supply < b.supply || (a.supply === b.supply && a.stores <= b.stores) ? a : b,
          )
    beneficiary.stores = q(beneficiary.stores + grant)
    p.totals.grants = q(p.totals.grants + grant)
  }
  return { recipient, effect: q(((explicit ? 0.16 : 0.04) * grant) / Math.max(1, requested)) }
}

function change(w: World, t: Tile, next: Stage, event: string) {
  const p = t.politics!
  const from = p.stage
  p.stage = next
  p.since = w.tick
  emit(
    w,
    t,
    event,
    JSON.stringify({
      owner: t.owner,
      from,
      to: next,
      groups: p.participants,
      backing: p.backing,
      control: p.control,
      grievances: blocs.map((k) => p.groups[k].grievance),
    }),
  )
}

function review(w: World, t: Tile, hops: number | undefined) {
  const p = t.politics!
  if (!p.samples.ticks) return false
  demands(t, p, hops)
  if (t.owner < 0 || !population(t) || w.tick <= w.nations[t.owner].protectedUntil || w.tick <= p.truceUntil)
    return false
  const peak = Math.max(...blocs.map((k) => p.groups[k].grievance))
  const broad = p.participants.length >= 2 && p.backing >= 0.36
  switch (p.stage) {
    case 'CALM':
      if (peak >= 0.4) change(w, t, 'PETITION', 'petition')
      break
    case 'PETITION':
      if (peak < 0.3) change(w, t, 'CALM', 'settled')
      else if (peak >= 0.52) change(w, t, 'RESIST', 'resistance')
      break
    case 'RESIST':
      if (peak < 0.38) change(w, t, 'PETITION', 'deescalate')
      else if (broad && p.backing >= 0.44) change(w, t, 'REVOLT', 'revolt')
      break
    case 'REVOLT':
      if (broad && p.backing > p.control && t.id !== w.nations[t.owner].capital) return true
      // A capital can face a revolt, but cannot secede from itself.
      t.ruin = q(clamp(t.ruin + 0.04))
      change(w, t, 'CALM', broad ? 'suppressed' : 'settled')
      p.truceUntil = w.tick + 5 * SEASON
      break
  }
  return false
}

// Determine every connected uprising on the old map before changing a
// border. Only adjacent successful districts of the same parent join.
function components(w: World, departing: Set<number>) {
  const regions: Tile[][] = []
  for (const start of w.tiles) {
    if (!departing.delete(start.id)) continue
    const region = [start]
    for (const t of region)
      for (const id of t.near) {
        if (w.tiles[id].owner === start.owner && departing.delete(id)) region.push(w.tiles[id])
      }
    region.sort((a, b) => a.id - b.id)
    regions.push(region)
  }
  return regions
}

function separate(w: World, n: Faction, region: Tile[], points: number) {
  const id = w.nations.length
  const capital = region.reduce((a, b) => (population(a) >= population(b) ? a : b))
  const child: Faction = {
    id,
    parent: n.id,
    founder: null,
    foundedAt: w.tick,
    capital: capital.id,
    policy: {},
    version: 0,
    points,
    overflow: 0,
    spent: 0,
    lastOrder: w.tick,
    protectedUntil: w.tick,
    extinctAt: 0,
    manuals: {},
  }
  w.nations.push(child)
  emit(
    w,
    capital,
    'secession',
    JSON.stringify({
      parent: n.id,
      id,
      capital: capital.id,
      points,
      districts: region.map((t) => ({
        id: t.id,
        groups: t.politics!.participants,
        backing: t.politics!.backing,
        control: t.politics!.control,
      })),
    }),
  )
  for (const t of region) {
    delete n.manuals[t.id]
    t.epoch++
    t.owner = id
    resetAdministration(w, t, 'secession')
    t.ruin = q(clamp(t.ruin + 0.04))
    t.occupiedUntil = w.tick + SEASON
  }
}

export function resolvePolitics(w: World) {
  const routes = w.nations.map((n) => (n.extinctAt ? undefined : distances(w, n)))
  const leaving = new Set<number>()
  for (const t of w.tiles) {
    if (!t.politics || !t.economy) continue
    if (review(w, t, routes[t.owner]?.get(t.id))) leaving.add(t.id)
  }
  if (!leaving.size) return
  const groups = Map.groupBy(components(w, leaving), (region) => region[0].owner)
  for (const [owner, regions] of groups) {
    const parent = w.nations[owner]
    const former = w.tiles.filter((t) => t.owner === owner)
    const counts = regions.map((region) => region.length)
    const [remaining, ...portions] = split(parent.points, [former.length - sum(counts), ...counts])
    parent.points = remaining
    regions.forEach((region, i) => separate(w, parent, region, portions[i]))
  }
}

export function factionsAt(t: Tile) {
  const p = t.politics
  if (!p) return undefined
  return {
    tile: t.id,
    owner: t.owner,
    stage: p.stage,
    since: p.since,
    clan: p.clan,
    band: p.band,
    groups: p.groups,
    participants: p.participants,
    backing: p.backing,
    control: p.control,
    last: p.last,
    totals: p.totals,
  }
}

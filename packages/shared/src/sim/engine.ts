import { effect } from './doctrines.ts'
import { assign, auditEconomy, market } from './economy.ts'
import { sow, finishHarvest } from './agriculture.ts'
import { allocateWater } from './basins.ts'
import { settleHerd } from './livestock.ts'
import { seedMarket } from './seed-market.ts'
import { fabricationSeason, transferDesigns } from '../civilization/fabrication.ts'
import { continent, type Extent } from '../map/continent.ts'
import { shipping, sail } from './shipping.ts'
import { civilSeason, expireStays } from './registry.ts'
import { clearMarkets } from './bank.ts'
import { initialize, finishFinance, auditTreasury } from './treasury.ts'
import { industrialSeason, networkSeason } from '../civilization/foundry.ts'
import { respond } from './response.ts'
import { expireTerms, migrate, societies } from './community.ts'
import { closed, commerce, negotiateBorders } from './diplomacy.ts'
import { createHash } from 'node:crypto'
import { ageKnowledge, closeSeason, exchange, forget, learn, openSeason } from '../practices/index.ts'
import { capitals, deliver, dispatch, distances, govern, order } from './policy.ts'
import { resolvePolitics } from './politics.ts'
import { levy, plan, resolve, supply } from './battle.ts'
import { reproduce } from './families.ts'
import { socialSeason } from './society.ts'
import { faithSeason } from '../civilization/religion.ts'
import { workshopSeason } from '../civilization/workshop.ts'
import { visit } from '../civilization/visit.ts'
import { VERSION, emit, grain, ledger, mix, population, q, sum, split, terrain, resisting } from './model.ts'
import type { Input, Tile, World } from './model.ts'

const historical = new Set([
  'cropTrial',
  'cropReview',
  'seedTrade',
  'faithFounded',
  'faithSpread',
  'schism',
  'faithLost',
  'inquiry',
  'taught',
  'verified',
  'skillLost',
  'recovered',
  'manualLost',
])

function commands(w: World, inputs: readonly Input[]) {
  const available = w.tiles.map((t) => t.free)
  const sent = new Set<number>(),
    arrived = new Set<number>()
  for (const input of inputs) {
    const n = w.nations[input.nation]
    if (!n || n.extinctAt) throw Error('Unknown or extinct faction')
    if (input.kind === 'policy' || input.kind === 'practice') {
      order(w, n, input)
      continue
    }
    if (input.kind === 'transfer' || input.kind === 'evacuate') {
      const a = w.tiles[input.from],
        b = w.tiles[input.to]
      if (
        a?.owner !== n.id ||
        b?.owner !== n.id ||
        !a.near.includes(b.id) ||
        sent.has(a.id) ||
        (input.kind === 'evacuate' && arrived.has(a.id))
      ) {
        if (a?.owner === n.id && sent.has(a.id)) a.season.breaches++
        emit(w, w.tiles[n.capital], 'reject', 'invalid or occupied route')
        continue
      }
      if (input.kind === 'transfer') {
        const amount = typeof input.amount === 'number' ? q(input.amount) : NaN
        if (
          !Number.isFinite(amount) ||
          amount <= 0 ||
          amount > available[a.id] ||
          amount > q(b.capacity - grain(b))
        ) {
          a.season.breaches++
          emit(w, a, 'reject', 'grain')
          continue
        }
        a.free = q(a.free - amount)
        b.free = q(b.free + amount)
        a.book.outgoing = q(a.book.outgoing + amount)
        b.book.incoming = q(b.book.incoming + amount)
        a.season.sent = q(a.season.sent + amount)
        a.season.net = q(a.season.net - amount)
        emit(w, a, 'transfer', amount + ' -> ' + b.id)
      } else {
        const old = population(b)
        const reserved = levy(w, a)
        const adults = w.incursions
          ? { f: q(0.2 * (a.f - reserved.f)), m: q(0.2 * (a.m - reserved.m)) }
          : { f: 0, m: 0 }
        const moved = q(0.2 * (a.j + a.o))
        arrived.add(b.id)
        const j = q(a.j * 0.2),
          o = q(moved - j)
        const n1 = sum(a.families.map((h) => h.count * h.children.length))
        const n2 = sum(b.families.map((h) => h.count * h.children.length))
        if (n2) for (const h of b.families) h.count *= b.j / n2
        if (n1 && j)
          for (const h of a.families) {
            const copy = b.families.find((x) => x.id === h.id)
            if (copy) copy.count += (h.count * j) / n1
            else {
              // A partial evacuation splits the cohort. Its single registered
              // family remains at origin until the destination records its own.
              const family = { ...h, count: (h.count * j) / n1 }
              delete family.enrolled
              b.families.push(family)
            }
            h.count *= (a.j - j) / n1
            for (const m of a.memory) if (m.holder === h.id) learn(b, m)
          }
        a.j = q(a.j - j)
        a.o = q(a.o - o)
        b.j = q(b.j + j)
        b.o = q(b.o + o)
        if (adults.f + adults.m > 0) {
          const arrivals = a.adults.map((person) => {
            const group = { ...person, f: 0, m: 0 }
            delete group.rep
            delete group.representatives
            return group
          })
          for (const k of ['f', 'm'] as const) {
            const weights = a.adults.map((band) => band[k])
            if (sum(weights) && adults[k] > 0) {
              const counts = split(adults[k], weights)
              for (const [i, band] of a.adults.entries()) {
                band[k] *= 1 - adults[k] / Math.max(a[k], 0.000001)
                arrivals[i][k] = counts[i]
              }
            }
            a[k] = q(a[k] - adults[k])
            b[k] = q(b[k] + adults[k])
          }
          b.adults.push(...arrivals.filter((person) => person.m + person.f > 0))
        }
        const total = q(moved + adults.f + adults.m)
        a.book.departures = q(a.book.departures + total)
        b.book.arrivals = q(b.book.arrivals + total)
        mix(b, old, a, total)
        emit(w, a, 'evacuate', total + ' -> ' + b.id)
      }
      sent.add(a.id)
    } else {
      if (input.kind !== 'record' && input.kind !== 'forget') throw Error('Unknown input')
      const t = w.tiles[input.tile]
      if (t?.owner !== n.id) throw Error('Foreign knowledge')
      if (input.kind === 'forget') forget(t, input.holder, input.source)
      else {
        const source = t.memory.find((m) => m.id === input.source)
        if (!source || t.workshop?.request) emit(w, t, 'reject', 'unknown source or occupied copying slot')
        else if (t.workshop) t.workshop.request = { id: source.id, holder: input.holder, epoch: t.epoch }
        else learn(t, { ...source, holder: input.holder, evidence: 'record' })
      }
    }
  }
  return sent
}

// A seasonal relief obligation uses last season's accounts, including when
// institutional invention is disabled. Recipients never relay aid on arrival.
export function relief(w: World, occupied: Set<number>) {
  const requests = w.tiles.map((t) => {
    const last = t.history.at(-1)
    return Math.max(0, Math.min(last?.shortage ?? 0, q(t.capacity - grain(t))))
  })
  const offers = w.tiles.map((t) =>
    t.owner < 0 || occupied.has(t.id) || requests[t.id] || t.book.incoming > 0 ? 0 : q(t.free * 0.1),
  )
  for (const t of w.tiles) {
    if (!offers[t.id]) continue
    const dest = t.near
      .filter((i) => w.tiles[i].owner === t.owner && requests[i] > 0)
      .sort((a, b) => requests[b] - requests[a] || a - b)[0]
    if (dest === undefined) continue
    const possible = Math.min(requests[dest], offers[t.id])
    const amount = q(Math.min(possible, q(t.free * t.aidCap * effect(t, 'escort'))))
    if (!resisting(t, 'OFFICIALS')) {
      const withheld = q(possible - amount)
      t.effects.aidWithheld = q(t.effects.aidWithheld + withheld)
      const p = t.practice
      if (
        withheld &&
        p?.trial &&
        !t.manual?.clauses.some((c) => c.op === 'CAP_AID') &&
        p.clauses.some((c) => c.op === 'CAP_AID' && c.maxShare === t.aidCap)
      )
        p.trial.hits++
    }
    if (!amount) continue
    if (resisting(t, 'OFFICIALS')) {
      t.politics!.totals.blockedAid = q(t.politics!.totals.blockedAid + amount)
      emit(w, t, 'retainAid', amount + ' -> ' + dest)
      continue
    }
    const b = w.tiles[dest]
    requests[dest] = q(requests[dest] - amount)
    t.free = q(t.free - amount)
    b.free = q(b.free + amount)
    t.book.outgoing = q(t.book.outgoing + amount)
    b.book.incoming = q(b.book.incoming + amount)
    t.season.sent = q(t.season.sent + amount)
    t.season.net = q(t.season.net - amount)
    if (b.politics) b.politics.samples.aid += amount
    t.effects.aidSent = q(t.effects.aidSent + amount)
    emit(w, t, 'relief', amount + ' -> ' + dest)
  }
}

export function diversity(tiles: Tile[]) {
  const total = sum(tiles.map(population))
  if (!total) return 0
  return Math.max(
    0,
    1 -
      sum(
        tiles[0].ancestry.map((_, i) => (sum(tiles.map((t) => population(t) * t.ancestry[i])) / total) ** 2),
      ),
  )
}
function disaster(w: World) {
  const next = terrain({ ...w, tick: w.tick + 1 })
  if (next === 'quake') {
    for (const t of w.tiles) t.ruin = Math.min(1, t.ruin + 0.2)
    if (w.atlas && w.atlas.length === w.tiles.length) {
      const shifted = continent(w.seed + w.tick, w.tiles.length as Extent)
      w.atlas = shifted.cells.map(({ center, outline }) => ({ center, outline }))
      for (const t of w.tiles) {
        const near = shifted.cells[t.id].near
        if (near.some((i) => !t.near.includes(i))) emit(w, t, 'redistribution', '山道改向，接壤关系已变')
        t.near = near
        for (const item of t.queue) item.due = -1
        if (t.direction !== undefined && !near.includes(t.direction)) delete t.direction
      }
      for (const [i, b] of shifted.routes.entries()) {
        const prior = w.basins[i]
        if (prior) {
          b.totals.flow = prior.totals.flow
          b.totals.outlet = prior.totals.outlet
          b.totals.intake = prior.totals.intake.slice()
          while (b.totals.intake.length < b.course.length) b.totals.intake.push(0)
        }
      }
      if (w.basins.length) w.basins = shifted.routes
    }
  }
  if (next !== 'plague') return
  for (const n of w.nations) {
    const ts = w.tiles.filter((t) => t.owner === n.id)
    const mu = 0.4 * Math.max(0, 1 - diversity(ts) / 0.35) ** 2
    for (const t of ts) {
      const p = population(t)
      for (const key of ['f', 'm', 'o', 'j'] as const) t[key] = q(t[key] * (1 - mu * effect(t, 'plague')))
      t.book.died = q(t.book.died + p - population(t))
      emit(w, t, 'plague', String(q(p - population(t))))
    }
  }
}

function audit(w: World, t: Tile, p: number, g: number) {
  const b = t.book
  const dp = q(population(t) - p - b.born - b.arrivals + b.died + b.departures)
  const dg = q(
    grain(t) - g - b.produced - b.animalFood - b.incoming + b.consumed + b.toSeed + b.outgoing + b.wasted,
  )
  if (
    dp ||
    dg ||
    ![t.f, t.m, t.j, t.o, t.free, t.reserve, ...t.allocation].every((x) => Number.isFinite(x) && x >= 0) ||
    grain(t) > t.capacity ||
    q(sum(t.allocation)) !== 1
  )
    throw Error(
      'Conservation failure ' + JSON.stringify({ seed: w.seed, tick: w.tick, tile: t.id, dp, dg, p, g, b }),
    )
}
function tick(w: World, inputs: readonly Input[]) {
  w.tick++
  w.events = []
  const opening = w.tick % 12 === 1,
    closing = w.tick % 12 === 0
  const people = w.tiles.map(population),
    food = w.tiles.map(grain)
  for (const t of w.tiles) t.book = ledger()
  const occupied = commands(w, inputs)
  sail(w)
  const routes = w.nations.map((n) => {
    if (!n.extinctAt) {
      n.overflow += Math.max(0, n.points + 0.5 - 100)
      n.points = Math.min(100, q(n.points + 0.5))
    }
    return n.extinctAt ? undefined : distances(w, n)
  })
  const f = w.tiles.map((t) => {
    expireTerms(w, t)
    expireStays(t, w.tick)
    const value = deliver(w, t, t.owner < 0 ? 0 : routes[t.owner]?.get(t.id))
    return value
  })
  if (w.incursions) {
    const instructions = respond(w, occupied)
    if (instructions.length) for (const id of commands(w, instructions)) occupied.add(id)
  }
  for (const t of w.tiles) {
    if (opening) openSeason(w, t)
    if (opening) initialize(w, t)
    if (opening && t.farm) sow(w, t)
    if (t.economy) assign(t)
  }
  if (opening) negotiateBorders(w)
  if (opening) relief(w, occupied)
  const fronts = plan(w),
    era = terrain(w)
  for (const b of fronts) supply(w, b, era, f[b.tile.id])
  const changed = resolve(w, fronts)
  if (w.politics)
    for (const t of w.tiles)
      if (t.politics && t.owner >= 0) {
        t.politics.samples.transfers += t.book.outgoing
      }
  capitals(w)
  for (const t of changed) if (t.owner >= 0) dispatch(w, w.nations[t.owner], t, w.tick + 1)

  if (w.tick % 60 === 0) {
    // Every region learns from the same pre-birth census, regardless of iteration order.
    const census = w.tiles.map(population)
    const cultures = w.tiles.map((t) => reproduce(w, t, era, census))
    w.tiles.forEach((t, i) => (t.culture = cultures[i]))
    if (w.tick % 300 === 0) disaster(w)
    capitals(w)
  }
  if (w.incursions && w.tick % 300 === 240)
    emit(w, w.tiles[0], 'warning', terrain({ ...w, tick: w.tick + 61 }))
  if (closing) {
    allocateWater(w)
    for (const t of w.tiles) {
      if (t.economy) market(w, t)
      govern(t)
      const old = t.manual
      closeSeason(w, t)
      const groups = [t.association, t.circle, t.watch].map((g) => Number(!!g))
      const [mutual, guild, watch] = groups.some(Boolean)
        ? split(t.economy?.ledger.civic ?? 0, groups)
        : [0, 0, 0]
      socialSeason(w, t, mutual)
      faithSeason(w, t)
      if (t.farm?.herd) settleHerd(w, t, t.farm.herd)
      workshopSeason(w, t)
      industrialSeason(w, t)
      fabricationSeason(w, t)
      finishFinance(w, t)
      civilSeason(w, t)
      if (t.coins) assign(t)
      societies(w, t, { guild, watch })
      if (t.farm) finishHarvest(w, t)
      if (old && !t.manual && w.nations[t.owner]?.manuals[t.id]?.id === old.id) {
        delete w.nations[t.owner].manuals[t.id]
        for (const item of t.queue) if (item.manual?.id === old.id) delete item.manual
      }
      t.ruin = Math.max(0, q(t.ruin - 0.02))
    }
    if (w.politics) resolvePolitics(w)
    networkSeason(w)
    transferDesigns(w)
    seedMarket(w)
    clearMarkets(w, closed)
    commerce(w)
    shipping(w)
    migrate(w)
    if (w.incursions) for (const t of w.tiles) t.census = population(t)
    ageKnowledge(w)
    if (w.contact) {
      exchange(w)
      visit(w)
    }
    // The chronology is only an observer. Decisions read local knowledge and records.
    for (const event of w.events) if (historical.has(event.kind)) w.civilizationHistory.push(event)
  }
  let transfer = 0,
    migration = 0
  for (const t of w.tiles) {
    audit(w, t, people[t.id], food[t.id])
    if (t.economy) auditEconomy(t)
    auditTreasury(t)
    transfer += t.book.incoming - t.book.outgoing
    migration += t.book.arrivals - t.book.departures
  }
  if (q(transfer) || q(migration)) throw Error('Unbalanced transfers at tick ' + w.tick)
}

export function digest(w: World) {
  return createHash('sha256').update(JSON.stringify(w)).digest('hex')
}

export function simulate(
  state: World,
  ticks: number,
  script?: (w: World) => readonly Input[],
  observe?: (w: World) => void,
  rulesVersion = VERSION,
): World {
  if (!Number.isSafeInteger(ticks) || ticks < 0) throw Error('Invalid ticks')
  if (state.rulesVersion !== VERSION || rulesVersion !== VERSION) throw Error('Unsupported rules version')
  const w = structuredClone(state)
  w.tiles.sort((a, b) => a.id - b.id)
  w.nations.sort((a, b) => a.id - b.id)
  w.tiles.forEach((t, i) => {
    if (t.id !== i) throw Error('Bad map index')
    t.near.sort((a, b) => a - b)
  })
  for (let i = 0; i < ticks; i++) {
    tick(w, script?.(w) ?? [])
    observe?.(w)
  }
  return w
}

export function step(state: World, orderedInputs: readonly Input[] = [], rulesVersion = VERSION) {
  return simulate(state, 1, () => orderedInputs, undefined, rulesVersion)
}

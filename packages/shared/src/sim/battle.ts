import { active, effect, foodFactor } from './doctrines.ts'
import { cultivate, distribute } from './economy.ts'
import { husbandryBudget } from './agriculture.ts'
import { clamp, emit, grain, match, mix, population, q, split, resisting, terrain } from './model.ts'
import type { Policy, Tile, World } from './model.ts'
import { resetAdministration } from './jurisdiction.ts'
import { observeSociety } from './politics.ts'
import { agreed } from './accord.ts'
import { availableGuard } from './shipping.ts'
import { rotation, muster, recordMerit } from './treasury.ts'
import { temporary } from './response.ts'
import { migrantShare } from './community.ts'
import { friendly, has, treaty } from './statutes.ts'

type Doctrine = NonNullable<Policy['combat']>
type Unit = {
  home: Tile
  target: Tile
  owner: number
  doc: Doctrine
  f: number
  m: number
  power: number
  out: boolean
  retreated: boolean
}
export type Front = {
  tile: Tile
  units: Unit[]
  incoming: Unit[]
  doc: Doctrine
  siege: number
  fresh: number
}

function protectedTile(w: World, t: Tile) {
  return t.owner >= 0 && w.tick <= w.nations[t.owner].protectedUntil
}
function target(w: World, t: Tile, amount: number, doc: Doctrine) {
  if (t.owner < 0 || doc === 'FORTIFY' || protectedTile(w, t) || !amount) return
  let best: Tile | undefined
  const threshold = t.local.threshold ?? 1.2
  const direction = temporary(t, 'TARGET')?.other ?? t.direction
  for (const id of t.near) {
    const other = w.tiles[id]
    if (
      other.owner === t.owner ||
      friendly(treaty(w, t.owner, other.owner)) ||
      agreed(w, t.owner, other.owner, '互不侵犯') ||
      protectedTile(w, other) ||
      (direction !== undefined && direction !== id)
    )
      continue
    const war = treaty(w, t.owner, other.owner)?.kind === '交战'
    if (other.lastGarrison * threshold * (war ? 0.85 : 1) > amount) continue
    const prior = best && treaty(w, t.owner, best.owner)?.kind === '交战'
    if (best && war !== prior) {
      if (war) best = other
      continue
    }
    if (
      !best ||
      (other.owner < 0 && best.owner >= 0) ||
      (other.owner < 0 === best.owner < 0 &&
        (other.lastGarrison < best.lastGarrison ||
          (other.lastGarrison === best.lastGarrison && id < best.id)))
    )
      best = other
  }
  return best
}
export function levy(w: World, t: Tile) {
  const p = t.local
  const autonomous = t.occupiedUntil >= w.tick && t.occupation === 'AUTONOMY'
  const previous = t.history.at(-1)
  const action =
    previous?.attacked && p.onAttack
      ? p.onAttack
      : previous?.shortage && p.onHunger
        ? p.onHunger
        : terrain(w) === 'drought'
          ? p.onDrought
          : undefined
  const rate = temporary(t, 'RATE')
    ? clamp(t.rate + temporary(t, 'RATE')!.delta / 100, 0.1, 0.85)
    : action === 'MUSTER' || has(t, '增兵')
      ? Math.min(0.85, t.rate + 0.2)
      : action === 'REST'
        ? Math.max(0.1, t.rate - 0.1)
        : t.rate
  const m = autonomous
    ? Math.min(t.m, t.garrison?.m ?? 0)
    : q(
        t.m *
          rotation(t) *
          (active(t, 'MATERNAL_SANCTUARY') ? 0.85 : 1) *
          Math.min(1, rate + (1 - rate) * migrantShare(t, 'service')),
      )
  const f = autonomous
    ? Math.min(t.f, t.garrison?.f ?? 0)
    : q(
        t.f *
          rotation(t) *
          (active(t, 'SHIELD_MAIDENS') || p.women === 'EQUAL_COMBAT'
            ? 0.55
            : p.women === 'LOGISTICS_AUX'
              ? 0.12
              : 0),
      )

  return { f, m }
}
export function plan(w: World): Front[] {
  const fronts: Front[] = w.tiles.map((t) => {
    const prev = t.history.at(-1)
    // Conditions read the previous season. They never replace the standing order.
    const key =
      prev?.attacked && t.local.onAttack
        ? 'onAttack'
        : prev && prev.shortage > 0 && t.local.onHunger
          ? 'onHunger'
          : t.local.onDrought && terrain(w) === 'drought'
            ? 'onDrought'
            : undefined
    const response = key && t.local[key]
    const active = key && key + ':' + response
    if (active !== t.responseKey) {
      if (active) {
        t.responseKey = active
        emit(w, t, 'trigger', active)
      } else {
        delete t.responseKey
        emit(w, t, 'standDown', '')
      }
    }
    // A raid raises the levy in govern(). Holding the whole army back is a
    // separate decision: otherwise ATTACKED_LAST_SEASON can never limit a sortie.
    const passive = prev && prev.supply < 0.9 * prev.ticks
    return {
      tile: t,
      units: [],
      incoming: [],
      doc: response
        ? response === 'MUSTER' || response === 'REST'
          ? ('FORTIFY' as const)
          : response
        : (t.local.combat ?? (passive ? 'FORTIFY' : 'BLITZ')),
      siege: Math.max(0, ...Object.values(t.siege)),
      fresh: 0,
    }
  })
  for (const b of fronts) {
    const t = b.tile,
      p = t.local,
      autonomous = t.occupiedUntil >= w.tick && t.occupation === 'AUTONOMY'
    if (active(t, 'SCAVENGER_CONQUEST')) b.doc = 'SCORCHED'
    if (has(t, '增兵') || has(t, '固守')) b.doc = 'FORTIFY'
    else if (has(t, '劫掠')) b.doc = 'RAID'
    const role = temporary(t, 'ROLE')?.value
    if (role)
      b.doc =
        role === '军屯'
          ? 'BLITZ'
          : role === '焦土缓冲带'
            ? 'SCORCHED'
            : role === '劫掠前线'
              ? 'RAID'
              : 'FORTIFY'
    b.doc = temporary(t, 'TACTIC')?.value ?? b.doc
    const { m, f } = levy(w, t)
    const requested = p.share ?? 0.5
    muster(t, m + f)
    // Provision a sortie from usable public stocks; private stores and sealed
    // reserves cannot be promised to an army. The ration is charged in supply().
    const transport = 0.3 * (1 - t.allocation[3])
    const grainPerUnit = rations(t) * (1.1 * m + 1.15 * f) + transport * (m + f)
    const funded = t.economy && grainPerUnit > 0 ? Math.min(requested, t.free / grainPerUnit) : requested
    const refusal = resisting(t, 'ARMY') || t.politics?.stage === 'REVOLT'
    const share = Math.min(funded, t.cap, refusal ? 0 : requested * (1 - 0.35 * (t.politics?.patrol ?? 0)))
    // After a transfer of power, a detached occupation force first has to
    // secure the province. Explicit orders still cannot conscript protected locals.
    const settling = t.epoch > 0 && t.occupiedUntil + 48 >= w.tick
    const recovering = b.doc !== 'SIEGE' && t.lastAttack > 0 && w.tick - t.lastAttack < 4
    const potential =
      autonomous || settling || recovering ? undefined : target(w, t, (m + f) * requested, b.doc)
    const dest = potential && share < requested ? target(w, t, (m + f) * share, b.doc) : potential
    if (potential && funded < requested) t.effects.supplyBlocked++
    if (potential && refusal && target(w, t, (m + f) * Math.min(funded, t.cap), b.doc)) {
      t.politics!.totals.mutinies++
      emit(w, t, 'refuseSortie', String(potential.id))
    }
    if (potential && t.cap < funded && share === t.cap && target(w, t, (m + f) * funded, b.doc)) {
      const held = q((m + f) * (funded - (dest ? share : 0)))
      if (held > 0) {
        t.effects.sortiesLimited++
        t.effects.held = q(t.effects.held + held)
        if (
          t.practice?.trial &&
          !t.manual?.clauses.some((c) => c.op === 'CAP_EXPEDITION') &&
          t.practice.clauses.some((c) => c.op === 'CAP_EXPEDITION')
        )
          t.practice.trial.hits++
        emit(w, t, 'heldBack', String(held))
      }
    }
    const unit = (loc: Tile, n: number, k: number): Unit => ({
      home: t,
      target: loc,
      owner: t.owner,
      doc: b.doc,
      f: n,
      m: k,
      power: 0,
      out: loc !== t,
      retreated: false,
    })
    const away = dest ? unit(dest, q(f * share), q(m * share)) : undefined
    const guard = unit(t, q(f - (away?.f ?? 0)), q(m - (away?.m ?? 0)))
    b.units.push(guard)
    if (away) {
      b.units.push(away)
      fronts[away.target.id].incoming.push(away)
    }
    // lastGarrison stays immutable during planning. resolve() publishes the
    // complete post-battle snapshot for the next tick.
    if (away) t.lastAttack = w.tick
  }
  return fronts
}
function damage(u: Unit, dm: number, df: number) {
  const m = q(u.m * clamp(dm)),
    f = q(u.f * clamp(df))
  u.m = q(u.m - m)
  u.f = q(u.f - f)
  u.home.book.died = q(u.home.book.died + f + m)
}
function add(t: Tile, m: number, f: number) {
  t.m = q(t.m + m)
  t.f = q(t.f + f)
}
export function rations(t: Tile) {
  const g = t.g
  return (0.45 + 1.15 * g[3] ** 1.4) * (0.75 + 0.45 * g[4] + 0.25 * g[2] ** 2) * (1.1 - 0.2 * g[5])
}
export function supply(w: World, b: Front, era: string, fidelity: number) {
  const t = b.tile,
    p = t.local,
    g = t.g
  const [farm, military, child, exp] = t.allocation
  const out = b.units[1],
    away = out ? out.f + out.m : 0
  const benevolent = p.welfare === 'BENEVOLENT_FULL',
    austere = p.welfare === 'RUTHLESS_YOUTH' || active(t, 'EXILE_ELDERLY')
  const tax = p.preset === 'DOC_WAR_GRANARY_TAX',
    fort = p.preset === 'DOC_CITADEL_NETWORK'
  const enslaved = t.occupiedUntil >= w.tick && t.occupation === 'ENSLAVE'
  const cost = rations(t) * effect(t, 'food') * (era === 'freeze' && (t.insulated ?? 0) >= w.tick ? 0.88 : 1)
  const armyNeed = q(
    cost * (1.15 * (b.units[0].f + (out?.f ?? 0)) + 1.1 * (b.units[0].m + (out?.m ?? 0))) +
      0.3 * away * (1 - exp),
  )
  const premium = q(armyNeed * (effect(t, 'army') - 1))
  const need = q(
    premium +
      cost * (1.15 * t.f + (austere ? 0.15 : benevolent ? 1.1 : 0.65) * t.o + 1.1 * t.m + 0.4 * t.j) +
      0.3 * away * (1 - exp),
  )
  for (const u of b.units) add(t, -u.m, -u.f)
  const labor = clamp((t.m + t.f) / (0.4 * t.land))
  const friction = t.occupiedUntil >= w.tick && t.occupation === 'AUTONOMY' ? 0 : t.friction
  const potential =
    t.yield *
    (temporary(t, 'ROLE')?.value === '粮仓' ? 1.12 : temporary(t, 'ROLE')?.value === '要塞' ? 0.9 : 1) *
    (0.75 + farm) *
    (1 - (active(t, 'NOMAD_MIGRATION') ? 0.25 : 0.5) * t.ruin) *
    foodFactor(t, era) *
    (1 - friction) *
    (1 - 0.1 * b.siege) *
    (!t.farm && era === 'drought' ? (t.workshop?.irrigated ? 0.9 : 0.75) : 1) *
    (tax && !t.economy ? 1.24 : fort ? 0.86 : 1) *
    (enslaved ? 1.1 : 1)
  let prod: number, used: number, waste: number, publicNet: number, armySupply: number
  if (t.economy) {
    const military = b.units[0].f + b.units[0].m + away
    prod = cultivate(
      t,
      q(t.f + t.m),
      q(military),
      potential,
      w.society && w.tick % 12 === 0
        ? (t.association ? 0.01 : 0) + (t.circle ? 0.01 : 0) + (t.watch?.kind === '保甲' ? 0.01 : 0)
        : 0,
      w.tick % 12 === 0 && t.owner >= 0
        ? {
            ritual: w.religion && !!t.faiths.length && t.local.worship !== 'PRIVATE',
            husbandry: husbandryBudget(w, t),
            research:
              w.technology &&
              t.local.workshop !== 'CLOSED' &&
              (w.invent ||
                !!t.workshop?.skills.length ||
                !!t.workshop?.manuals.length ||
                !!t.workshop?.request),
          }
        : undefined,
      era,
    )
    ;({ used, waste, publicNet, armySupply } = distribute(t, need, Math.min(need, armyNeed + premium)))
  } else {
    prod = q(potential * labor)
    const avail = q(t.free + prod)
    used = Math.min(avail, need)
    t.free = q(Math.min(t.capacity - t.reserve, avail - used))
    waste = q(avail - used - t.free)
    publicNet = q(prod - used - waste)
    armySupply = need ? used / need : 1
  }
  const s = need ? used / need : 1
  t.book.toSeed = t.economy?.ledger.toSeed ?? 0
  t.book.produced = q(prod + t.book.toSeed)
  t.book.consumed = used
  t.book.wasted = waste
  if (t.politics) observeSociety(t, armyNeed, armySupply)
  t.lastSupply = s
  const y = t.season
  y.net = q(y.net + publicNet)
  y.need = q(y.need + need)
  y.shortage = q(y.shortage + need - used)
  y.ticks++
  y.supply += s
  if (need) {
    const r = t.period
    r.ticks++
    r.supply += s
    r.child += child
    r.support += benevolent ? 0.04 : 0
    r.old += austere ? 0.5 : benevolent ? 0.15 : 0.25
    r.fertility += (tax && !t.economy ? 0.82 : 1) * effect(t, 'birth')
    if (t.economy) for (const [i, h] of t.economy.households.entries()) r.householdSupply[i] += h.supply
    r.training += Math.max(p.training ?? 0, effect(t, 'train') - 1)
  }
  const starvation = 0.01 * Math.max(0, 0.75 - s)
  function loss(x: Tile, hunger: number) {
    const h =
      0.0025 * Math.max(0, Math.min(1, x.disease + x.exposure) - g[2]) ** 1.3 +
      0.0017 * (1 - match(g, x, era))
    return 1 - (1 - h) * (1 - hunger)
  }
  const rate = loss(t, starvation)
  for (const k of ['j', 'f', 'm', 'o'] as const) {
    const amount = q(t[k] * (k === 'j' ? loss(t, starvation * 2) : rate))
    t[k] = q(t[k] - amount)
    t.book.died = q(t.book.died + amount)
  }
  for (const u of b.units) {
    const environmental =
      loss(u.target, starvation) *
      effect(t, 'attrition') *
      (active(t, 'WINTER_FORAGE') && era === 'freeze' ? 0.7 : 1) *
      (active(t, 'COLONIAL_SETTLE') && t.epoch ? 0.68 : 1)
    damage(u, environmental, environmental)
    if (u.out && !armySupply) {
      u.retreated = true
      continue
    }
    const opp = u.target
    const offense =
      u.doc === 'BLITZ' ? 1.2 : u.doc === 'SCORCHED' ? 0.85 : u.doc === 'RAID' || u.doc === 'SIEGE' ? 0.9 : 1
    const defense =
      (u.doc === 'FORTIFY' ? 1.3 : u.doc === 'GUERRILLA' ? 1.1 : 1) * (t.watch && t.watch.work > 0 ? 1.08 : 1)
    u.power =
      (u.m + (p.women === 'LOGISTICS_AUX' ? 0.5 : 1) * u.f) *
      (0.6 + 0.9 * g[3]) *
      (0.7 + 0.6 * g[4]) *
      match(g, opp, era) *
      (0.5 + 0.5 * armySupply) *
      (0.9 + 0.4 * military) *
      (1 - t.friction) *
      fidelity *
      availableGuard(t) *
      (u.out
        ? 1
        : temporary(t, 'ROLE')?.value === '要塞'
          ? 1.18
          : temporary(t, 'ROLE')?.value === '粮仓'
            ? 0.85
            : 1) *
      effect(t, 'morale') *
      effect(t, u.out ? 'attack' : 'defend') *
      (!u.out && active(t, 'WINTER_FORAGE') && era === 'freeze' ? 1.12 : 1) *
      (!u.out && active(t, 'FIRE_MOAT') && b.incoming.some((x) => x.doc === 'RAID' || x.doc === 'BLITZ')
        ? 1.25
        : 1) *
      (austere ? 0.9 : benevolent ? 1.15 : 1) *
      (enslaved ? 0.8 : 1) *
      (u.out
        ? offense * (p.preset === 'DOC_SHOCK_VANGUARD' ? 1.32 : 1)
        : defense * (1 - 0.1 * b.siege) * (fort ? 1.3 : 1))
  }
}
function winner(w: World, b: Front): Unit | undefined {
  const t = b.tile,
    guard = b.units[0],
    old = t.siege
  t.siege = {}
  if (!b.incoming.some((u) => u.power > 0)) return
  if (w.incursions && t.owner >= 0) {
    const ledger = (w.incursions[t.owner] ??= {})
    for (const u of b.incoming) if (u.power > 0) ledger[u.owner] = w.tick
  }
  t.season.attacked++
  if (active(t, 'SCORCHED_EARTH')) t.ruin = clamp(q(t.ruin + 0.025))
  for (const u of b.incoming)
    if (u.power && u.doc === 'SIEGE' && active(u.home, 'BIOLOGICAL_SIEGE')) {
      t.disease = clamp(q(t.disease + 0.02))
      u.home.disease = clamp(q(u.home.disease + 0.01))
    }
  if (b.units[1]?.power) t.season.exposed++
  const troops = [guard, ...b.incoming]
  const power = new Map<number, number>()
  let total = 0
  for (const u of troops) {
    power.set(u.owner, (power.get(u.owner) ?? 0) + u.power)
    total += u.power
  }
  const after = new Map<number, number>()
  for (const u of troops) {
    if (!u.power) continue
    const loss =
      effect(u.home, 'loss') *
      (u.out ? effect(u.home, 'shock') : 1) *
      ((0.24 * (total - power.get(u.owner)!)) / total) *
      (u.doc === 'GUERRILLA' ? 0.65 : u.out && u.doc === 'RAID' ? 0.8 : u.out && u.doc === 'BLITZ' ? 1.2 : 1)
    const before = u.m + u.f,
      pw = u.m + u.f * (u.home.local.women === 'LOGISTICS_AUX' ? 0.5 : 1)
    damage(u, loss * (u.out && u.home.local.preset === 'DOC_SHOCK_VANGUARD' ? 1.35 : 1), loss)
    if (w.incursions && before - u.m - u.f > 0.5)
      emit(
        w,
        u.home,
        'attrition',
        JSON.stringify({ field: t.id, losses: Math.round(before - u.m - u.f), expedition: u.out }),
      )
    if (u.home.politics) u.home.politics.samples.losses += q(before - u.m - u.f)
    u.retreated = 1 - (u.m + u.f) / before >= (u.home.local.retreat ?? 0.15)
    u.power = u.retreated
      ? 0
      : (u.power * (u.m + u.f * (u.home.local.women === 'LOGISTICS_AUX' ? 0.5 : 1))) / pw
    after.set(u.owner, (after.get(u.owner) ?? 0) + u.power)
    if (u.out && u.doc === 'SIEGE' && u.power) t.siege[u.owner] = Math.min(3, (old[u.owner] ?? 0) + 1)
  }
  const ranks = [...after].sort((a, b) => b[1] - a[1])
  const [id, highest] = ranks[0]
  emit(
    w,
    t,
    'battle',
    JSON.stringify({
      strength: Object.fromEntries(ranks),
      ...(w.incursions ? { from: b.incoming.filter((u) => after.has(u.owner)).map((u) => u.home.id) } : {}),
    }),
  )
  if (!highest || id === t.owner || highest === ranks[1]?.[1] || highest < guard.power * 1.2) return
  return b.incoming
    .filter((u) => u.owner === id)
    .sort((a, b) => b.power - a.power || a.home.id - b.home.id)[0]
}

function move(u: Unit, t: Tile, fraction: number) {
  const m = q(u.m * fraction),
    f = q(u.f * fraction)
  u.m = q(u.m - m)
  u.f = q(u.f - f)
  if (t !== u.home) {
    mix(t, population(t), u.home, m + f)
    t.book.arrivals = q(t.book.arrivals + m + f)
    u.home.book.departures = q(u.home.book.departures + m + f)
    if (m + f)
      t.adults.push({
        g: u.home.g,
        ancestry: u.home.ancestry,
        clan: u.home.ancestry,
        e: 1,
        m,
        f,
        raised: u.home.adults[0]?.raised ?? {
          descent: 'BILATERAL',
          marriage: 'STANDARD_MONOGAMY',
          inheritance: 'EQUAL_CHILDREN',
          scope: 'OPEN',
          fertility: 'NORMAL',
        },
      })
  }
  add(t, m, f)
}

export function resolve(w: World, fronts: Front[]) {
  // Lock all outcomes before mutating territory. A returning force cannot fight twice.
  const winners = fronts.map((b) => winner(w, b))
  for (const b of fronts) {
    const win = winners[b.tile.id]
    if (win) recordMerit(win.home, true)
    else if (b.incoming.some((u) => u.m + u.f > 0) && b.units[0].power > 0) recordMerit(b.tile, true)
  }
  const changed: Tile[] = []
  const captives: { from: Tile; to: Tile; f: number }[] = []
  for (const {
    tile: t,
    units: [guard],
  } of fronts) {
    t.exposure = 0
    add(t, guard.m, guard.f)
    if (t.garrison) {
      if (t.occupiedUntil >= w.tick) t.garrison = { m: guard.m, f: guard.f }
      else delete t.garrison
    }
    t.lastGarrison = q(guard.m + guard.f)
    const u = winners[t.id]
    if (!u || (u.doc !== 'BLITZ' && !(u.doc === 'SIEGE' && t.siege[u.owner] >= 3))) continue
    emit(w, t, 'capture', t.owner + ' -> ' + u.owner)
    t.season.losses++
    if (t.owner >= 0) delete w.nations[t.owner].manuals[t.id]
    t.owner = u.owner
    t.epoch++
    t.siege = {}
    changed.push(t)
    t.occupation = temporary(u.home, 'RULE')?.value ?? u.home.local.conquest ?? 'AUTONOMY'
    t.occupiedUntil = w.tick + 12
    t.lastAttack = 0
    t.ruin = clamp(q(t.ruin + 0.08 * effect(t, 'damage') * effect(u.home, 'damage')))
  }
  for (const { tile: t } of fronts) {
    const u = winners[t.id]
    if (!u) continue
    if (changed.includes(t) && t.occupation === 'MASSACRE') {
      t.book.died = q(t.book.died + population(t))
      t.j = t.m = t.o = t.f = 0
      t.ruin = 1
      t.families = []
      t.adults = []
    } else if (u.doc === 'SCORCHED') {
      t.ruin = clamp(t.ruin + 0.3)
      t.disease = clamp(t.disease + 0.1)
      for (const id of t.near) if (!protectedTile(w, w.tiles[id])) w.tiles[id].exposure = 0.02
    } else if (u.doc === 'RAID' && u.home.owner === u.owner) {
      const loot = q(
        Math.min(
          0.2 * (grain(t) - (t.escrow ?? 0)) * effect(u.home, 'raid'),
          u.home.capacity - grain(u.home),
        ),
      )
      const hs = t.economy?.households ?? []
      const [fromFree, fromR, ...privateLoot] = split(loot, [t.free, t.reserve, ...hs.map((h) => h.stores)])
      t.free = q(t.free - fromFree)
      t.reserve = q(t.reserve - fromR)
      hs.forEach((h, i) => (h.stores = q(h.stores - privateLoot[i])))
      t.book.outgoing = q(t.book.outgoing + loot)
      t.season.net = q(t.season.net - loot)
      fronts[u.home.id].fresh = loot
      if (u.home.local.conquest === 'ASSIMILATE_WOMEN') {
        const f = q(t.f * 0.1)
        t.f = q(t.f - f)
        captives.push({ from: t, to: u.home, f })
      }
      emit(w, t, 'raid', String(loot))
      if (w.incursions) t.raided = w.tick
    }
  }
  // In simultaneous raids inbound civilians cannot themselves be looted.
  for (const { from, to, f } of captives) move({ ...winners[from.id]!, home: from, f, m: 0 }, to, 1)
  for (const { tile: t, units, fresh } of fronts) {
    t.free = q(t.free + fresh)
    t.book.incoming = q(t.book.incoming + fresh)
    const u = units[1]
    if (!u) continue
    const dest = u.target
    if (winners[dest.id] === u && changed.includes(dest)) {
      // Without local levies the occupier must provide the entire initial guard.
      const stationed = dest.occupation === 'AUTONOMY' ? 1 : 0.3
      dest.garrison = { m: q(u.m * stationed), f: q(u.f * stationed) }
      dest.lastGarrison = q(dest.garrison.m + dest.garrison.f)
      move(u, dest, stationed)
    }
    const back =
      t.owner === u.owner
        ? t
        : dest.owner === u.owner
          ? dest
          : (dest.near.map((i) => w.tiles[i]).find((x) => x.owner === u.owner) ?? dest)
    move(u, back, 1)
  }
  for (const t of changed) resetAdministration(w, t, 'conquest')
  return changed
}

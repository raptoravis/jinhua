import { closedWall, effect } from '../sim/doctrines.ts'
import { assign, DEFAULT_TAX, DEFAULT_LABOR } from '../sim/economy.ts'
import { hostile } from '../sim/statutes.ts'
import { activate, manage, storeSurplus } from '../sim/statutes.ts'
import { draw, emptySeason, emit, population, q } from '../sim/model.ts'
import type { Clause, Memory, Practice, Season, Tile, World } from '../sim/model.ts'

export function fiscal(c: Clause) {
  return c.op === 'REMIT_LEVY' || c.op === 'LIGHTEN_SERVICE' || c.op === 'REASSIGN_COMMONS'
}
export function allowed(t: Tile, c: Clause) {
  if (c.op === 'REMIT_LEVY')
    return (
      !!t.economy &&
      t.authority.grain &&
      t.goal.taxRate === undefined &&
      t.local.taxRate === undefined &&
      t.local.preset !== 'DOC_WAR_GRANARY_TAX'
    )
  if (c.op === 'LIGHTEN_SERVICE')
    return (
      !!t.economy && t.authority.grain && t.goal.laborRate === undefined && t.local.laborRate === undefined
    )
  if (c.op === 'REASSIGN_COMMONS')
    return !!t.economy && t.authority.grain && !t.local.landPolicy && !t.goal.landPolicy
  return c.op === 'CAP_EXPEDITION' ? t.authority.army : t.authority.grain
}
export function valid(clauses: Clause[]) {
  if (!Array.isArray(clauses) || !clauses.length || new Set(clauses.map((c) => c.op)).size !== clauses.length)
    return false
  if (clauses.some((c) => c.op === 'RESERVE_GRAIN') && !clauses.some((c) => c.op === 'RELEASE_GRAIN'))
    return false
  return clauses.every((c) => {
    if (c.op === 'REASSIGN_COMMONS') return true
    if (c.op === 'RESERVE_GRAIN' || c.op === 'LIGHTEN_SERVICE' || c.op === 'REMIT_LEVY')
      return Number.isFinite(c.share) && c.share > 0 && c.share <= 1
    if (
      c.signal !== 'ATTACKED_LAST_SEASON' &&
      !(c.signal === 'FREE_STOCK_BELOW' && Number.isFinite(c.ratio) && c.ratio > 0 && c.ratio <= 1)
    )
      return false
    if (c.op === 'CAP_EXPEDITION' || c.op === 'CAP_AID')
      return Number.isFinite(c.maxShare) && c.maxShare >= 0 && c.maxShare <= (c.op === 'CAP_AID' ? 0.1 : 0.85)
    return c.op === 'RELEASE_GRAIN' && Number.isFinite(c.share) && c.share > 0 && c.share <= 1
  })
}
export function learn(t: Tile, m: Memory) {
  const old = t.memory.find((x) => x.id === m.id && x.holder === m.holder && x.evidence === m.evidence)
  if (old) old.age = 0
  else t.memory.push({ ...m, age: 0 })
}
export function forget(t: Tile, holder: string, id?: string) {
  t.memory = t.memory.filter((m) => m.holder !== holder || (id !== undefined && m.id !== id))
}
// Copy exactly one observed clause. A retrieved fragment never joins the rest via the event log.
export function transmit(from: Tile, to: Tile, index: number) {
  const unseen = from.memory.filter((m) => !to.memory.some((x) => x.id === m.id))
  if (!unseen.length) return
  const m = unseen[index % unseen.length]
  learn(to, { ...m, holder: 'council', evidence: 'oral' })
  return m.id
}
// Border visits use the same route test for all knowledge. Navigation helps
// peaceful travel but cannot establish contact across a closed or hostile route.
export function canVisit(w: World, t: Tile, n: Tile) {
  if (closedWall(t, n) || hostile(w, t.owner, n.owner)) return false
  if (!w.contact || t.owner < 0 || n.owner < 0 || !population(t) || !population(n)) return false
  return (
    n.owner === t.owner ||
    (!t.history.at(-1)?.attacked &&
      !n.history.at(-1)?.attacked &&
      draw(w.seed, w.tick, t.id, n.id, 740) < (t.workshop?.navigated ? 0.55 : 0.35) * effect(t, 'escort'))
  )
}
export function exchange(w: World) {
  const incoming: { target: Tile; source: Tile; memory: Memory }[] = []
  for (const t of w.tiles) {
    if (t.owner < 0 || !population(t)) continue
    for (const id of t.near) {
      const n = w.tiles[id]
      if (!canVisit(w, t, n)) continue
      const unseen = n.memory.filter((m) => !t.memory.some((x) => x.id === m.id))
      if (!unseen.length) continue
      const m = unseen[Math.floor(draw(w.seed, w.tick, t.id, id) * unseen.length)]
      incoming.push({ target: t, source: n, memory: m })
      break
    }
  }
  for (const { target, source, memory } of incoming) {
    learn(target, {
      ...memory,
      holder: 'council',
      evidence: 'oral',
      via: { tile: source.id, owner: source.owner, tick: w.tick },
    })
    w.transmissions.push({
      tick: w.tick,
      from: source.id,
      to: target.id,
      fromOwner: source.owner,
      toOwner: target.owner,
      source: memory.id,
    })
    emit(w, target, 'learn', JSON.stringify({ id: memory.id, from: source.id, owner: source.owner }))
  }
}

// Unrefreshed knowledge fades independently of the archival lineage.
export function ageKnowledge(w: World) {
  for (const t of w.tiles) {
    for (const p of [t.practice, t.manual]) {
      if (!p || !p.age) continue
      for (const [i, clause] of p.clauses.entries())
        if (p === t.manual || allowed(t, clause))
          learn(t, { id: p.id + '/' + i, clause, holder: 'council', evidence: 'oral' })
    }
    const expired: Memory[] = []
    t.memory = t.memory.filter((m) => {
      m.age = (m.age ?? 0) + 1
      if (m.age < (m.evidence === 'oral' ? 10 : 40)) return true
      expired.push(m)
      return false
    })
    for (const m of expired)
      emit(w, t, 'forget', JSON.stringify({ id: m.id, holder: m.holder, evidence: m.evidence }))
  }
}

function totals(rows: Season[]) {
  const out = emptySeason()
  for (const r of rows) for (const k of Object.keys(out) as (keyof Season)[]) out[k] += r[k]
  return out
}
function metric(s: Season, goal: 'food' | 'defense' | 'hardship') {
  if (goal === 'hardship') return s.ticks ? s.deprivation / s.ticks : undefined
  if (goal === 'food') return s.need ? s.shortage / s.need : undefined
  return s.attacked ? s.losses / s.attacked : undefined
}
const levels = [0.1, 0.2, 0.3]
const limits = [0, 0.25, 0.5]
const thresholds = [0.2, 0.3, 0.4]
function key(c: Clause) {
  if (c.op === 'REASSIGN_COMMONS') return c.op
  if (c.op === 'LIGHTEN_SERVICE' || c.op === 'REMIT_LEVY') return c.op + c.share
  return c.op === 'RESERVE_GRAIN'
    ? c.op + c.share
    : c.op +
        c.signal +
        (c.signal === 'FREE_STOCK_BELOW' ? c.ratio : '') +
        (c.op === 'RELEASE_GRAIN' ? c.share : c.maxShare)
}

// Recombine only fragments currently held locally; archives are never a source.
function recombine(w: World, t: Tile, s: Season): Practice | undefined {
  const shortage = s.shortage > 0
  const exposed = s.attacked > 0
  const hardship = !!t.economy && s.ticks > 0 && s.deprivation > 0.02 * s.ticks
  if (!shortage && !exposed && !hardship) return
  const blocked = new Set(t.manual?.clauses.map((c) => c.op))
  const known = [...t.memory].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const selected: Memory[] = []
  for (const m of known) {
    const c = m.clause
    const relevant =
      (shortage && (c.op === 'RESERVE_GRAIN' || c.op === 'RELEASE_GRAIN' || c.op === 'CAP_AID')) ||
      (exposed && c.op === 'CAP_EXPEDITION') ||
      (hardship && fiscal(c))
    if (relevant && allowed(t, c) && !blocked.has(c.op) && !selected.some((x) => x.clause.op === c.op))
      selected.push(m)
  }
  // A reserve without an observed release cannot be revived by guessing missing history.
  if (
    selected.some((m) => m.clause.op === 'RESERVE_GRAIN') &&
    !selected.some((m) => m.clause.op === 'RELEASE_GRAIN')
  )
    selected.splice(
      selected.findIndex((m) => m.clause.op === 'RESERVE_GRAIN'),
      1,
    )
  if (!selected.length) return
  const clauses = selected.map((m) => ({ ...m.clause }))
  const mutable = clauses.findIndex((c) => c.op !== 'REASSIGN_COMMONS')
  if (mutable >= 0) {
    const c = clauses[mutable]
    // Change one parameter one discrete step, keeping the fragment's lineage.
    if ('signal' in c && c.signal === 'FREE_STOCK_BELOW') c.ratio = c.ratio >= 0.4 ? 0.2 : q(c.ratio + 0.1)
    else if (c.op === 'CAP_EXPEDITION') c.maxShare = c.maxShare >= 0.5 ? 0 : q(c.maxShare + 0.25)
    else if (c.op === 'CAP_AID') c.maxShare = c.maxShare >= 0.1 ? 0 : q(Math.min(0.1, c.maxShare + 0.05))
    else if ('share' in c) c.share = c.share >= 0.5 ? 0.25 : q(c.share + 0.1)
  }
  if (!valid(clauses)) return
  const goal = selected.some(
    (m) => m.clause.op === 'RESERVE_GRAIN' || m.clause.op === 'RELEASE_GRAIN' || m.clause.op === 'CAP_AID',
  )
    ? 'food'
    : selected.some((m) => fiscal(m.clause))
      ? 'hardship'
      : 'defense'
  const before = metric(s, goal)
  if (before === undefined) return
  return {
    id: 'local-' + t.id + '-' + ++w.serial,
    clauses,
    parents: [...new Set(selected.map((m) => m.id))],
    age: 0,
    trial: { goal, before, reviews: 0, hits: 0, breaches: s.breaches, kept: false },
  }
}

// A constituency may sponsor a trial only in an uncommitted local slot.
// Higher organized backing gets the first hearing, not a second budget.
function sponsored(w: World, t: Tile, s: Season): Practice | undefined {
  const p = t.politics
  if (!p || p.stage === 'CALM' || p.stage === 'REVOLT') return
  const byBacking = p.participants.map((group) => ({
    group,
    weight: p.groups[group].grievance * p.groups[group].influence,
  }))
  byBacking.sort((a, b) => b.weight - a.weight)
  for (const { group } of byBacking) {
    const requests: Clause[] = []
    if (group === 'FARMERS') requests.push({ op: 'LIGHTEN_SERVICE', share: 0.5 }, { op: 'REASSIGN_COMMONS' })
    if (group === 'CLANS') requests.push({ op: 'REMIT_LEVY', share: 0.25 })
    if (group === 'OFFICIALS' && s.unpaid) requests.push({ op: 'REMIT_LEVY', share: 0.5 })
    if (group === 'ARMY')
      requests.push({ op: 'CAP_EXPEDITION', signal: 'FREE_STOCK_BELOW', ratio: 0.4, maxShare: 0.25 })
    const choice = requests.find((c) => allowed(t, c) && !t.manual?.clauses.some((x) => x.op === c.op))
    if (!choice) continue
    const ref = t.memory.find((m) => key(m.clause) === key(choice))
    return {
      id: 'local-' + t.id + '-' + ++w.serial,
      age: 0,
      parents: ref ? [ref.id] : [],
      clauses: [choice],
      sponsor: group,
      trial: {
        goal: 'hardship',
        before: p.groups[group].grievance,
        reviews: 0,
        hits: 0,
        breaches: s.breaches,
        kept: false,
      },
    }
  }
}

// Enumerate producers of an available resource and fulfill their prerequisites.
// Candidate scores use the previous two seasons, never the pending season's outcome.
export function propose(w: World, t: Tile): Practice | undefined {
  const s = totals(t.history)
  const request = sponsored(w, t, s)
  if (request) return request
  const learned = recombine(w, t, s)
  if (learned) return learned
  const exposed = s.attacked > 0 && t.authority.army
  const shortage = s.shortage > 0 && t.authority.grain
  const surplus = Math.max(0, ...t.history.map((r) => r.net))
  const storage = shortage && (surplus > 0 || t.reserve > 0)
  const economy = t.economy
  const hardship = economy && s.ticks && s.deprivation > 0.02 * s.ticks
  if (hardship) {
    const candidates: Clause[] = []
    const hs = economy.households
    const low = hs.reduce((a, b) => (a.title < b.title ? a : b))
    if (low.gap > 0 || low.supply < 0.98 || low.title < economy.area / 6)
      candidates.push({ op: 'REASSIGN_COMMONS' })
    if (s.unpaid || s.deprivation > 0.06 * s.ticks || !candidates.length)
      candidates.push({ op: 'REMIT_LEVY', share: s.unpaid ? 0.5 : 0.25 })
    if (!surplus) candidates.push({ op: 'LIGHTEN_SERVICE', share: 0.5 })
    if (s.sent > 0 && s.shortage > 0)
      candidates.push({ op: 'CAP_AID', signal: 'FREE_STOCK_BELOW', ratio: 0.4, maxShare: 0 })
    const clauses = candidates.filter((c) => allowed(t, c) && !t.manual?.clauses.some((a) => a.op === c.op))
    if (clauses.length) {
      const parents = clauses.flatMap((c) => {
        const m = t.memory.find((m) => key(m.clause) === key(c))
        return m ? [m.id] : []
      })
      return {
        id: 'local-' + t.id + '-' + ++w.serial,
        clauses,
        parents,
        age: 0,
        trial: {
          goal: 'hardship',
          before: s.deprivation / s.ticks,
          hits: 0,
          reviews: 0,
          kept: false,
          breaches: s.breaches,
        },
      }
    }
  }
  if (!exposed && !storage) return
  const goal = storage ? 'food' : 'defense'
  const before = metric(s, goal)
  if (before === undefined) return
  const known = t.memory.filter((m) => allowed(t, m.clause))
  const blocked = new Set(t.manual?.clauses.map((c) => c.op))
  const candidates: { clauses: Clause[]; parents: string[]; miss: number; cost: number }[] = []
  for (let i = 0; i < 4; i++) {
    const clauses: Clause[] = [],
      parents: string[] = []
    function add(c: Clause) {
      if (blocked.has(c.op)) return
      const match = known.find((m) => key(m.clause) === key(c))
      if (match) parents.push(match.id)
      clauses.push(c)
    }
    const pick = (k: number) => Math.floor(draw(w.seed, w.tick, t.id, i, k) * 3)
    const ratio = thresholds[pick(1)]
    let cost = 0,
      benefit = 0
    if (storage) {
      const share = levels[i % 3]
      if (surplus > 0) add({ op: 'RESERVE_GRAIN', share })
      const copy = i === 3 ? known.find((m) => m.clause.op === 'RELEASE_GRAIN') : undefined
      const release: Clause = copy?.clause ?? {
        op: 'RELEASE_GRAIN',
        signal: 'FREE_STOCK_BELOW',
        ratio,
        share: pick(3) === 0 ? 0.5 : 1,
      }
      add(release)
      cost = share * surplus
      benefit = (cost + t.reserve) * (release.op === 'RELEASE_GRAIN' ? release.share : 0)
    }
    if (exposed && (!storage || i === 3)) {
      const maxShare = limits[i % 3]
      add({ op: 'CAP_EXPEDITION', signal: 'ATTACKED_LAST_SEASON', maxShare })
      cost += 0.5 - maxShare
      if (!storage) benefit = (0.5 - maxShare) * s.attacked
    }
    if (!valid(clauses) || !clauses.every((c) => allowed(t, c))) continue
    const miss = Math.max(0, (storage ? s.shortage : s.attacked * 0.25) - benefit)
    candidates.push({ clauses, parents, miss, cost })
  }
  candidates.sort((a, b) => a.miss - b.miss || a.cost - b.cost)
  const best = candidates[0]
  if (!best) return
  const id = 'local-' + t.id + '-' + ++w.serial
  return {
    id,
    clauses: best.clauses,
    parents: best.parents,
    age: 0,
    ...(!storage ? { duration: 2 } : {}),
    trial: { goal, before, hits: 0, reviews: 0, kept: false, breaches: s.breaches },
  }
}

function run(w: World, t: Tile, p: Practice, open: boolean, ratio = t.free / t.capacity) {
  for (const [i, c] of p.clauses.entries()) {
    if ((c.op === 'RESERVE_GRAIN') === open) continue
    if (p !== t.manual && (!allowed(t, c) || t.manual?.clauses.some((x) => x.op === c.op))) continue
    let amount: number
    if (c.op === 'REASSIGN_COMMONS' || c.op === 'REMIT_LEVY' || c.op === 'LIGHTEN_SERVICE') {
      const e = t.economy
      if (!e || !allowed(t, c)) continue
      if (c.op === 'REASSIGN_COMMONS') {
        e.equalUse = true
        const prev = e.households.map((h) => h.use)
        assign(t)
        amount = q(e.households.reduce((s, h, i) => s + Math.max(0, h.use - prev[i]), 0))
        e.totals.reassigned = q(e.totals.reassigned + amount)
      } else if (c.op === 'REMIT_LEVY') {
        e.taxDiscount = c.share
        amount = DEFAULT_TAX * c.share
      } else {
        e.laborDiscount = c.share
        amount = DEFAULT_LABOR * c.share
      }
    } else if (c.op === 'RESERVE_GRAIN') {
      amount = q(Math.min(t.free, Math.max(0, t.season.net)) * c.share)
      t.free = q(t.free - amount)
      t.reserve = q(t.reserve + amount)
      t.effects.reserved = q(t.effects.reserved + amount)
    } else {
      if (c.signal === 'FREE_STOCK_BELOW' ? ratio >= c.ratio : !t.history.at(-1)?.attacked) continue
      if (c.op === 'RELEASE_GRAIN') {
        amount = q(t.reserve * c.share)
        t.reserve = q(t.reserve - amount)
        t.effects.released = q(t.effects.released + amount)
        t.free = q(t.free + amount)
      } else if (c.op === 'CAP_AID') {
        t.aidCap = Math.min(t.aidCap, c.maxShare)
        amount = t.aidCap
      } else {
        t.cap = Math.min(t.cap, c.maxShare)
        amount = t.cap
      }
    }
    if (p.trial && amount > 0 && c.op !== 'CAP_EXPEDITION' && c.op !== 'CAP_AID') p.trial.hits++
    const info = { id: p.id + '/' + i, clause: c, evidence: 'oral' as const }
    learn(t, { ...info, holder: 'council' })
    const home = t.families[0]
    if (home) learn(t, { ...info, holder: home.id })
    emit(w, t, c.op, p.id + ' ' + amount)
  }
}
// Only observed actions that can be reproduced by a local council may spread.
function preserve(t: Tile, w: World) {
  const state = t.civic
  if (!state?.origins) return
  for (const law of t.local.code ?? []) {
    const origin = state.origins[JSON.stringify(law)]
    if (!origin || !state.active.includes(law.name)) continue
    const fragments: Clause[] = []
    for (const [ti, term] of law.terms.entries())
      for (const [ai, a] of term.actions.entries()) {
        if (!state.actions.includes(a)) continue
        const when = term.when[0]
        const signal =
          when?.test === '饥馑'
            ? { signal: 'FREE_STOCK_BELOW' as const, ratio: when.value! / 100 }
            : when?.test === '遭袭'
              ? { signal: 'ATTACKED_LAST_SEASON' as const }
              : null
        let clause: Clause | undefined
        if (a.op === '储粮' && a.value) clause = { op: 'RESERVE_GRAIN', share: a.value / 100 }
        if (a.op === '减税' && a.value) clause = { op: 'REMIT_LEVY', share: a.value / 100 }
        if (a.op === '减役' && a.value) clause = { op: 'LIGHTEN_SERVICE', share: a.value / 100 }
        if (signal && term.when.length === 1) {
          if (a.op === '开仓' && a.value) clause = { op: 'RELEASE_GRAIN', share: a.value / 100, ...signal }
          if (a.op === '限征' || a.op === '固守')
            clause = { op: 'CAP_EXPEDITION', maxShare: a.op === '限征' ? a.value / 100 : 0, ...signal }
          if (a.op === '停援') clause = { op: 'CAP_AID', maxShare: 0, ...signal }
        }
        if (!clause) continue
        const id = origin + '/' + ti + '/' + ai
        learn(t, { id, holder: 'council', evidence: 'oral', clause })
        fragments.push(clause)
      }
    if (!fragments.length) continue
    const row = w.lineage.find((r) => r.id === origin)
    if (!row) w.lineage.push({ id: origin, clauses: fragments, tile: t.id, parents: [], tick: w.tick })
    else for (const c of fragments) if (!row.clauses.some((x) => key(x) === key(c))) row.clauses.push(c)
  }
}
export function openSeason(w: World, t: Tile) {
  t.cap = 0.85
  t.aidCap = 0.1
  if (t.economy) {
    t.economy.taxDiscount = 0
    t.economy.laborDiscount = 0
    t.economy.equalUse = false
    assign(t)
  }
  // Snapshot the opening balance even across distinct authors.
  const ratio = t.free / t.capacity
  activate(w, t)
  preserve(t, w)
  manage(w, t)
  if (t.manual) run(w, t, t.manual, true, ratio)
  if (t.practice) run(w, t, t.practice, true, ratio)
}
export function unlock(t: Tile) {
  if (
    t.local.code?.some(
      (law) =>
        (law.area === undefined || law.area === t.id) &&
        (!law.duration || (t.civic?.ages[JSON.stringify(law)] ?? 0) <= law.duration) &&
        law.terms.some((term) => term.actions.some((a) => a.op === '开仓')),
    )
  )
    return
  if (t.reserve && ![t.manual, t.practice].some((p) => p?.clauses.some((c) => c.op === 'RELEASE_GRAIN'))) {
    t.free = q(t.free + t.reserve)
    t.reserve = 0
  }
}
export function closeSeason(w: World, t: Tile) {
  storeSurplus(w, t)
  if (t.manual) run(w, t, t.manual, false)
  if (t.practice) run(w, t, t.practice, false)
  t.history = [...t.history.slice(-1), t.season]
  t.season = emptySeason()
  t.cap = 0.85
  for (const field of ['manual', 'practice'] as const) {
    const p = t[field]
    if (!p) continue
    p.age++
    const a = p.trial
    let reason = ''
    if (a && !p.clauses.every((c) => allowed(t, c))) reason = 'authority'
    if (a && !reason && p.age % 2 === 0) {
      const s = totals(t.history),
        after = p.sponsor && t.politics ? t.politics.groups[p.sponsor].grievance : metric(s, a.goal)
      a.reviews++
      if (s.breaches > a.breaches || (after !== undefined && after > a.before)) reason = 'worse'
      else if (a.hits && after !== undefined && after < a.before) {
        a.kept = true
        emit(w, t, 'adopt', p.id + ' ' + a.before + ' -> ' + after)
        a.before = after
      } else if (!a.kept && a.reviews >= 2) reason = 'no evidence'
      else emit(w, t, 'review', p.id)
      a.hits = 0
    }
    if (p.duration && p.age >= p.duration) reason = 'expired'
    if (reason) {
      emit(w, t, 'end', p.id + ' ' + reason)
      delete t[field]
    }
  }
  unlock(t)
  if (w.invent && t.owner >= 0 && !t.practice && t.history.length === 2) {
    const p = propose(w, t)
    if (p) {
      t.practice = p
      w.lineage.push({
        id: p.id,
        tile: t.id,
        tick: w.tick,
        clauses: structuredClone(p.clauses),
        parents: [...p.parents],
        sponsor: p.sponsor,
      })
      emit(
        w,
        t,
        'trial',
        JSON.stringify({ id: p.id, source: p.parents, clauses: p.clauses, sponsor: p.sponsor }),
      )
    }
  }
}

import { draw, emit, GENERATION, population, q, SEASON, sum } from '../sim/model.ts'
import type { Tile, World } from '../sim/model.ts'
import { rites } from './types.ts'
import type { Faith } from './types.ts'

const symbols = ['ANCESTORS', 'NATURAL_SIGNS', 'MUTUAL_PROMISE'] as const

export function unaffiliated(t: Tile) {
  return q(1 - sum(t.faiths.map((f) => f.share)))
}

// Shares describe local affiliation. Receiving a tradition never moves people or title.
export function receiveFaith(w: World, t: Tile, from: Tile, source: Faith) {
  if (t.faiths.length >= 4 || t.faiths.some((f) => f.id === source.id)) return
  const share = q(Math.min(unaffiliated(t), source.share * 0.18, 0.05))
  if (share < 0.01) return
  const faith: Faith = {
    id: source.id,
    symbol: source.symbol,
    rite: source.rite,
    omen: source.omen,
    share,
    confirmations: 0,
    misses: 0,
    lastGathering: w.tick,
  }
  if (source.parent) faith.parent = source.parent
  t.faiths.push(faith)
  emit(
    w,
    t,
    'faithSpread',
    JSON.stringify({ id: faith.id, from: from.id, foreign: from.owner !== t.owner, share }),
  )
}

function found(w: World, t: Tile, parent?: Faith) {
  const pick = (k: number) => Math.floor(draw(w.seed, w.tick, t.id, 810, k) * 3)
  const symbol = parent?.symbol ?? t.association?.expression ?? symbols[pick(1)]
  const rite = parent ? rites[(rites.indexOf(parent.rite) + 1 + (pick(2) % 2)) % 3] : rites[pick(2)]
  const share = parent ? q(parent.share * 0.35) : q(Math.min(0.14, unaffiliated(t)))
  if (share < 0.01) return
  const faith: Faith = {
    id: 'faith-' + t.id + '-' + w.tick,
    symbol,
    rite,
    share,
    omen: parent
      ? parent.omen === 'RELIEF'
        ? 'PERSISTENCE'
        : 'RELIEF'
      : pick(3) === 0
        ? 'PERSISTENCE'
        : 'RELIEF',
    confirmations: 0,
    misses: 0,
    lastGathering: w.tick,
  }
  if (parent) {
    parent.share = q(parent.share - share)
    faith.parent = parent.id
  }
  t.faiths.push(faith)
  emit(w, t, parent ? 'schism' : 'faithFounded', JSON.stringify(faith))
}

// One gathering per district. Its participants have already been taken out of the farm workforce.
function gather(w: World, t: Tile, faith: Faith) {
  const e = t.economy!
  const labor = e.ledger.ritual
  const ranked = e.households.map((h, i) => ({ h, i })).sort((a, b) => a.h.stores - b.h.stores || a.i - b.i)
  const donor = ranked.at(-1)!,
    recipient = ranked[0]
  let amount = 0,
    lesson: string | undefined
  if (faith.rite === 'RECITAL') {
    // Retell just one local fragment. A vanished source cannot be reconstructed from a log.
    const oral = t.memory.filter((m) => m.evidence === 'oral').sort((a, b) => (b.age ?? 0) - (a.age ?? 0))[0]
    const skill = t.workshop?.skills.filter((s) => s.successes >= 2).sort((a, b) => b.age - a.age)[0]
    if (skill && skill.age > (oral?.age ?? 0)) {
      skill.age = 0
      lesson = skill.source
    } else if (oral) {
      oral.age = 0
      lesson = oral.id
    }
  } else {
    const cap = Math.min(labor * 2, donor.h.stores * faith.share * 0.03)
    if (faith.rite === 'OFFERING') {
      amount = q(cap)
      t.book.consumed = q(t.book.consumed + amount)
    } else {
      amount = q(Math.min(cap, (donor.h.stores - recipient.h.stores) / 2))
      recipient.h.stores = q(recipient.h.stores + amount)
    }
    donor.h.stores = q(donor.h.stores - amount)
  }
  faith.lastGathering = w.tick
  faith.predictsRelief = faith.omen === 'RELIEF' || !t.history.at(-1)?.shortage
  const gain = Math.min(unaffiliated(t), amount || lesson ? 0.025 : 0.008)
  faith.share = q(faith.share + gain)
  emit(
    w,
    t,
    'rite',
    JSON.stringify({
      id: faith.id,
      rite: faith.rite,
      labor,
      amount,
      lesson,
      predictsRelief: faith.predictsRelief,
      donor: amount ? donor.i : undefined,
      recipient: amount && faith.rite === 'ALMS' ? recipient.i : undefined,
    }),
  )
}

export function faithSeason(w: World, t: Tile) {
  if (!w.religion || !t.economy) return
  const last = t.history.at(-1)
  const stress = !!last && (last.shortage > 0 || last.attacked > 0)
  const inhabited = population(t) > 0
  // A birth cohort inherits some local customs. Unaffiliated children can join later.
  const newborns = inhabited && w.tick % GENERATION === 0 ? t.j / population(t) : 0
  let dissent: Faith | undefined
  for (const f of t.faiths) {
    if (newborns) {
      const retention = w.tick - f.lastGathering <= 2 * SEASON ? 0.85 : 0.5
      f.share = q(f.share * (1 - newborns * (1 - retention)))
    }
    if (f.predictsRelief !== undefined && last && last.need > 0) {
      const missed = f.predictsRelief !== (last.shortage === 0)
      if (missed) f.misses++
      else f.confirmations++
      if (missed && f.misses >= 2 && f.share >= 0.06 && f.misses > f.confirmations && f.misses % 3 === 2)
        dissent ??= f
      f.share = q(f.share * (missed ? 0.85 : 1))
      emit(w, t, 'prophecy', JSON.stringify({ id: f.id, missed, shortage: last.shortage }))
    }
    delete f.predictsRelief
    if (w.tick - f.lastGathering > 4 * SEASON) f.share = q(f.share * 0.8)
  }
  t.faiths = t.faiths.filter((f) => {
    if (inhabited && f.share >= 0.005) return true
    emit(w, t, 'faithLost', f.id)
    return false
  })
  if (!inhabited || t.owner < 0) return
  if (t.faiths.length && t.economy.ledger.ritual > 0 && t.local.worship !== 'PRIVATE') {
    const weights = t.faiths.map((f) => f.share + 0.015)
    let ballot = draw(w.seed, w.tick, t.id, 812) * sum(weights)
    const chosen = t.faiths.find((_, i) => (ballot -= weights[i]) < 0) ?? t.faiths[0]
    gather(w, t, chosen)
  }
  if (w.invent && t.faiths.length < 4 && t.history.length >= 2) {
    if (dissent) found(w, t, dissent)
    else if (!t.faiths.length && (stress || t.association || draw(w.seed, w.tick, t.id, 813) < 0.045))
      found(w, t)
  }
  if (unaffiliated(t) < 0 || t.faiths.some((f) => !(f.share > 0))) throw Error('Invalid religious shares')
}

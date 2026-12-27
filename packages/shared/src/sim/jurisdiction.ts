import { unlock } from '../practices/index.ts'
import { assign } from './economy.ts'
import { GENERATION } from './model.ts'
import type { Tile, World, Politics, PoliticalEvidence } from './model.ts'

export function evidence(): PoliticalEvidence {
  return {
    ticks: 0,
    hunger: 0,
    meanHunger: 0,
    clanHunger: 0,
    tax: 0,
    service: 0,
    unpaid: 0,
    armyShortage: 0,
    mobilization: 0,
    losses: 0,
    transfers: 0,
    aid: 0,
  }
}
export function newPolitics(): Politics {
  const group = () => ({ grievance: 0, pressure: 0, influence: 0.25 })
  return {
    groups: { FARMERS: group(), CLANS: group(), OFFICIALS: group(), ARMY: group() },
    stage: 'CALM',
    since: 0,
    truceUntil: 0,
    band: 0,
    clan: 0,
    backing: 0,
    control: 1,
    participants: [],
    last: evidence(),
    samples: evidence(),
    patrol: 0,
    totals: {
      refusedWork: 0,
      withheldTax: 0,
      blockedAid: 0,
      mutinies: 0,
      grants: 0,
      backPay: 0,
      patrolFood: 0,
    },
  }
}

// The caller changes the owner, advances the epoch and cancels the former
// sovereign's manual. Civil records, private title and kinship remain local.
export function resetAdministration(w: World, t: Tile, reason: 'conquest' | 'abandoned' | 'secession') {
  t.local = {}
  t.goal = {}
  t.timers = {}
  t.version = reason === 'conquest' ? -1 : 0
  t.queue = []
  t.rate = 0.2
  t.allocation = [0.25, 0.25, 0.25, 0.25]
  delete t.manual
  delete t.responseKey
  delete t.civic
  if (t.registry) {
    delete t.registry.office
    t.registry.stays = []
    for (const p of t.registry.people) delete p.officeUntil
    for (const c of t.registry.cases)
      if (!c.closed) {
        c.closed = w.tick
        c.result = '辖区易主，待新官署另案复核'
      }
  }
  if (t.coins) {
    t.coins.delegates = []
    t.coins.rights = t.coins.rights.filter((r) => r.line !== '公有' && r.served >= r.needed)
    t.coins.rotation = 1
    t.coins.leaveDue = 0
    t.coins.outstanding = [0, 0, 0]
    t.coins.merit = [0, 0, 0]
  }
  delete t.special
  delete t.cooldowns
  delete t.raided
  delete t.pending
  if (t.workshop) delete t.workshop.request
  delete t.direction
  if (reason !== 'secession')
    t.memory = t.memory.filter((m) => m.holder !== 'council' || m.evidence === 'record')
  t.season.net = 0
  t.cap = 0.85
  if (t.economy) {
    t.economy.equalUse = false
    t.economy.taxDiscount = 0
    t.economy.laborDiscount = 0
    assign(t)
  }
  if (t.politics) {
    const previous = t.politics
    t.politics = newPolitics()
    t.politics.totals = previous.totals
    t.politics.since = w.tick
    t.politics.truceUntil = w.tick + GENERATION
  }
  if (reason !== 'conquest') {
    t.siege = {}
    t.lastAttack = 0
    delete t.occupation
    delete t.garrison
    t.occupiedUntil = 0
  }
  unlock(t)
}

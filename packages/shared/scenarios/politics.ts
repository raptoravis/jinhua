import { createWorld } from '../src/map/world.ts'
import { simulate } from '../src/sim/engine.ts'
import { blocs, population, q, sum } from '../src/sim/model.ts'
import type { World, Policy, Input } from '../src/sim/model.ts'
import { factionsAt } from '../src/sim/politics.ts'
import { summary } from './experiments.ts'

const responses = ['disabled', 'peace', 'auto', 'extract', 'concession', 'enforce', 'reform'] as const
type Case = (typeof responses)[number]

export function politicalLog(max: number) {
  const timeline: { tick: number; tile: number; kind: string; detail: unknown }[] = []
  const successions: { tick: number; capital: number; parent: number; id: number; districts: number[] }[] = []
  const petitions = Object.fromEntries(blocs.map((k) => [k, 0]))
  let firstSplit: number | null = null,
    revolts = 0,
    splits = 0,
    settled = 0,
    petitionsCount = 0,
    resistance = 0,
    suppressed = 0,
    sponsored = 0
  return {
    observe(w: World) {
      for (const e of w.events) {
        switch (e.kind) {
          case 'trial':
            if (JSON.parse(e.detail).sponsor) sponsored++
            continue
          case 'petition':
            petitionsCount++
            for (const k of JSON.parse(e.detail).groups) petitions[k]++
            break
          case 'resistance':
            resistance++
            break
          case 'revolt':
            revolts++
            break
          case 'suppressed':
            suppressed++
            break
          case 'settled':
            settled++
            break
          case 'secession': {
            firstSplit ??= e.tick
            splits++
            const f = JSON.parse(e.detail)
            successions.push({
              tick: e.tick,
              capital: f.capital,
              parent: f.parent,
              id: f.id,
              districts: f.districts.map((x: { id: number }) => x.id),
            })
            break
          }
          case 'deescalate':
            break
          default:
            continue
        }
        if (timeline.length < max) {
          const detail = JSON.parse(e.detail)
          const p = w.tiles[e.tile].politics
          if (p && e.kind !== 'secession') detail.evidence = p.last
          timeline.push({ ...e, detail })
        }
      }
    },
    result(w: World) {
      const local = w.tiles.map(factionsAt).filter((x) => x !== undefined)
      const total = (fn: (p: (typeof local)[number]) => number) => q(sum(local.map(fn)))
      return {
        firstSplit,
        splits,
        successions,
        revolts,
        settled,
        suppressed,
        petitions: petitionsCount,
        resistance,
        byGroup: petitions,
        sponsored,
        grants: total((p) => p.totals.grants),
        backPay: total((p) => p.totals.backPay),
        patrolFood: total((p) => p.totals.patrolFood),
        refusedWork: total((p) => p.totals.refusedWork),
        withheldTax: total((p) => p.totals.withheldTax),
        blockedAid: total((p) => p.totals.blockedAid),
        mutinies: total((p) => p.totals.mutinies),
        timeline,
        local,
      }
    },
  }
}

export function unifiedCase(seed: number, ticks: number, name: Case, max = 10) {
  const w = createWorld({
    seed,
    unified: true,
    politics: name !== 'disabled',
    climate: name === 'peace' ? 'mild' : 'cycle',
  })
  const initial: Policy = { taxRate: 0.32, laborRate: 0.2 }
  if (name === 'concession') initial.response = 'CONCILIATE'
  if (name === 'enforce') initial.response = 'ENFORCE'
  function script(w: World): Input[] {
    if (name === 'peace' || name === 'auto' || name === 'disabled') return []
    if (!w.tick) return [{ kind: 'policy', nation: 0, patch: initial }]
    if (
      name === 'reform' &&
      !w.nations[0].extinctAt &&
      w.nations[0].version === 1 &&
      w.events.some((e) => e.kind === 'petition' && w.tiles[e.tile].owner === 0)
    )
      return [{ kind: 'policy', nation: 0, patch: { taxRate: 'AUTO', laborRate: 'AUTO' } }]
    return []
  }
  const log = politicalLog(max)
  const end = simulate(w, ticks, script, (s) => {
    const rejected = s.events.find((e) => e.kind === 'reject')
    if (rejected) throw Error('Rejected experiment input: ' + rejected.detail)
    log.observe(s)
  })
  return {
    name,
    seed,
    ticks,
    ...log.result(end),
    living: end.nations.filter((n) => !n.extinctAt).length,
    people: q(sum(end.tiles.map(population))),
    nations: summary(end),
  }
}

export function politicsCases(start: number, seeds: number, ticks: number, max: number) {
  const rows = []
  const totals = []
  for (const name of responses) {
    const sample = Array.from({ length: seeds }, (_, i) => unifiedCase(start + i, ticks, name, max))
    rows.push(...sample)
    const total = (fn: (row: (typeof sample)[number]) => number) => sum(sample.map(fn))
    totals.push({
      name,
      fractured: total((r) => Number(r.splits > 0)),
      petitions: total((r) => r.petitions),
      resistance: total((r) => r.resistance),
      revolts: total((r) => r.revolts),
      suppressed: total((r) => r.suppressed),
      splits: total((r) => r.splits),
      living: q(total((r) => r.living) / seeds),
      people: q(total((r) => r.people) / seeds),
    })
  }
  return { start, seeds, ticks, totals, rows }
}

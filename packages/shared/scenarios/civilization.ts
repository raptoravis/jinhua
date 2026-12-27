import { createWorld } from '../src/map/world.ts'
import { simulate } from '../src/sim/engine.ts'
import { population, q, sum, VERSION } from '../src/sim/model.ts'
import type { World } from '../src/sim/model.ts'
import { methods, rites } from '../src/civilization/types.ts'
import type { Method } from '../src/civilization/types.ts'
import { unaffiliated } from '../src/civilization/religion.ts'

const events = new Set([
  'faithFounded',
  'faithSpread',
  'faithLost',
  'prophecy',
  'schism',
  'rite',
  'experiment',
  'verified',
  'taught',
  'skillLost',
  'recovered',
  'copy',
  'manualLost',
  'forecast',
  'irrigate',
  'inquiry',
])

// A report observes the simulation only. Losing a memory never removes the historical event.
export function civilizationLog(limit: number) {
  const counts: Record<string, number> = {}
  const milestones: { tick: number; tile: number; kind: string; detail: unknown }[] = []
  const first: Partial<Record<Method, { tick: number; tile: number }>> = {}
  const reading = new Set<string>()
  let reverified = 0
  const gatherings = Object.fromEntries(rites.map((r) => [r, 0]))
  let alms = 0,
    consumed = 0,
    ritualLabor = 0,
    crossBorderFaith = 0,
    crossBorderSkills = 0,
    distorted = 0,
    missed = 0,
    failed = 0
  function observe(w: World) {
    for (const e of w.events) {
      if (!events.has(e.kind)) continue
      counts[e.kind] = (counts[e.kind] ?? 0) + 1
      const detail = e.detail.startsWith('{') ? JSON.parse(e.detail) : e.detail
      const localSource = e.tile + '/' + detail.source
      if (e.kind === 'recovered') reading.add(localSource)
      if (e.kind === 'skillLost') reading.delete(localSource)
      if (e.kind === 'verified' && reading.delete(localSource)) reverified++
      let milestone = counts[e.kind] === 1 || ['faithFounded', 'schism'].includes(e.kind)
      if (e.kind === 'faithSpread' && detail.foreign) crossBorderFaith++
      if (e.kind === 'taught') {
        if (detail.foreign) crossBorderSkills++
        if (detail.distorted) distorted++
      }
      if (e.kind === 'prophecy' && detail.missed) missed++
      if (e.kind === 'rite') {
        gatherings[detail.rite]++
        ritualLabor += detail.labor
        if (detail.rite === 'ALMS') alms += detail.amount
        if (detail.rite === 'OFFERING') consumed += detail.amount
      }
      if (e.kind === 'experiment' && !detail.success) failed++
      if (e.kind === 'verified') {
        const method: Method = detail.method
        if (!first[method]) {
          first[method] = { tick: e.tick, tile: e.tile }
          milestone = true
        }
      }
      if (milestone && milestones.length < limit)
        milestones.push({ tick: e.tick, tile: e.tile, kind: e.kind, detail })
    }
  }
  function result(w: World) {
    const populationTotal = sum(w.tiles.map(population))
    const affiliates = sum(w.tiles.map((t) => population(t) * (1 - unaffiliated(t))))
    const active = new Set(w.tiles.flatMap((t) => t.faiths.map((f) => f.id)))
    const local = w.tiles.map((t) => ({
      tile: t.id,
      owner: t.owner,
      faiths: t.faiths,
      unaffiliated: unaffiliated(t),
      workshop: t.workshop,
    }))
    const skills = methods.map((method) => ({
      method,
      first: first[method] ?? null,
      competent: w.tiles.filter((t) =>
        t.workshop?.skills.some((s) => s.method === method && s.successes >= 2),
      ).length,
    }))
    return {
      counts,
      milestones,
      gatherings,
      local,
      skills,
      active: active.size,
      affiliation: populationTotal ? q(affiliates / populationTotal) : 0,
      alms: q(alms),
      consumed: q(consumed),
      ritualLabor: q(ritualLabor),
      crossBorderFaith,
      crossBorderSkills,
      distorted,
      reverified,
      missed,
      failed,
    }
  }
  return { observe, result }
}

const variants = ['control', 'religion', 'technology', 'both', 'isolated'] as const
function run(seed: number, ticks: number, mode: (typeof variants)[number]) {
  const w = createWorld({
    seed,
    religion: mode !== 'control' && mode !== 'technology',
    technology: mode !== 'control' && mode !== 'religion',
    contact: mode !== 'isolated',
  })
  const log = civilizationLog(0)
  const end = simulate(w, ticks, undefined, log.observe)
  const r = log.result(end)
  const workshops = end.tiles.flatMap((t) => (t.workshop ? [t.workshop.stats] : []))
  return {
    seed,
    mode,
    founders: r.counts.faithFounded ?? 0,
    branches: r.counts.schism ?? 0,
    active: r.active,
    affiliation: r.affiliation,
    alms: r.alms,
    offerings: r.consumed,
    ritualLabor: r.ritualLabor,
    spread: r.crossBorderFaith,
    taught: r.counts.taught ?? 0,
    foreignLessons: r.crossBorderSkills,
    distorted: r.distorted,
    trials: r.counts.experiment ?? 0,
    failed: r.failed,
    verified: r.counts.verified ?? 0,
    lost: r.counts.skillLost ?? 0,
    reread: r.counts.recovered ?? 0,
    reverified: r.reverified,
    research: sum(workshops.map((x) => x.labor)),
    printed: sum(workshops.map((x) => x.printed)),
    irrigation: sum(workshops.map((x) => x.irrigations)),
    forecasts: sum(workshops.map((x) => x.forecasts)),
    population: q(sum(end.tiles.map(population))),
    territory: end.tiles.map((t) => t.owner),
  }
}

export function civilizationCases(firstSeed: number, seeds: number, ticks: number) {
  const rows = variants.flatMap((mode) =>
    Array.from({ length: seeds }, (_, i) => run(firstSeed + i, ticks, mode)),
  )
  const totals = variants.map((mode) => {
    const sample = rows.filter((r) => r.mode === mode)
    const total = (f: (r: (typeof sample)[number]) => number) => q(sum(sample.map(f)))
    return {
      mode,
      founders: total((r) => r.founders),
      branches: total((r) => r.branches),
      crossBorderFaith: total((r) => r.spread),
      taught: total((r) => r.taught),
      foreignLessons: total((r) => r.foreignLessons),
      trials: total((r) => r.trials),
      verified: total((r) => r.verified),
      lost: total((r) => r.lost),
      reread: total((r) => r.reread),
      reverified: total((r) => r.reverified),
      printed: total((r) => r.printed),
      irrigation: total((r) => r.irrigation),
      forecasts: total((r) => r.forecasts),
      meanPopulation: q(total((r) => r.population) / seeds),
    }
  })
  return { rules: VERSION, firstSeed, seeds, ticks, totals, rows }
}

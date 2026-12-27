import { auditWorkshop, fieldWater } from '../civilization/workshop.ts'
import { clamp, draw, emit, population, q, SEASON, sum, terrain } from './model.ts'
import type { Policy, Tile, World } from './model.ts'
import { auditHerd, newHerd, planHerd } from './livestock.ts'
import type { Herd } from './livestock.ts'
import { cropFactor, isRotation, newCrops, preferred } from './crops.ts'
import type { OtherCrops, RotationCrop } from './crops.ts'

type Crop = 'CEREAL' | 'PULSE' | 'FALLOW' | RotationCrop
type Variety = {
  id: string
  parents: string[]
  generation: number
  stock: number
  // Abstract game traits share a fixed budget.
  vigor: number
  drought: number
  cold: number
  score: number
}
type Plot = {
  crop: Crop
  variety?: string
  soil: number
  streak: number
  planted: number
  worked: number
  gross: number
  saved: number
  performance: number
}
export type Farm = {
  herd?: Herd
  other?: OtherCrops
  trade: { bought: number; sold: number; paid: number; earned: number }
  plots: Plot[]
  lines: Variety[]
  pulses: number
  trial?: { line: Variety; plot: number }
  plan?: { epoch: number; breeding: NonNullable<Policy['breeding']> }
  mode: NonNullable<Policy['cropping']>
  planted: number
  canal: number
  coverage: number
  pond?: { stock: number; supplied: number }
  stats: {
    initial: number
    saved: number
    sown: number
    retired: number
    selections: number
    crosses: number
    adopted: number
    rejected: number
    pulses: number
    fallows: number
    manual: number
    powered: number
    water: number
    labor: number
    spent: number
    gross: number
  }
}

export const seedRate = 48
const limit = seedRate * 4

export function newFarm(t: Tile, options = { livestock: false, crops: false }): Farm {
  const other = options.crops ? newCrops(t, options.livestock) : undefined
  const lines = [
    [0.7, 0.15],
    [0.3, 0.6],
    [0.35, 0.15],
  ].map(([vigor, drought], i) => ({
    id: 'local-' + t.id + '-' + i,
    parents: [],
    generation: 0,
    stock: seedRate * 2,
    vigor,
    drought,
    cold: q(1 - vigor - drought),
    score: 0,
  }))
  return {
    trade: { bought: 0, sold: 0, paid: 0, earned: 0 },
    ...(other ? { other } : {}),
    ...(options.livestock ? { herd: newHerd(t) } : {}),
    lines,
    plots: lines.map(() => ({
      crop: 'CEREAL',
      soil: 0.8,
      streak: 0,
      planted: 0,
      worked: 0,
      gross: 0,
      saved: 0,
      performance: 0,
    })),
    pulses: seedRate * 2,
    mode: 'MONO',
    planted: 0,
    canal: 0,
    coverage: 0,
    ...(!t.workshop ? { pond: { stock: 8, supplied: 8 } } : {}),
    stats: {
      initial: seedRate * 8 + sum(Object.values(other?.stock ?? {})),
      saved: 0,
      sown: 0,
      retired: 0,
      selections: 0,
      crosses: 0,
      adopted: 0,
      rejected: 0,
      pulses: 0,
      fallows: 0,
      manual: 0,
      powered: 0,
      water: 0,
      labor: 0,
      spent: 0,
      gross: 0,
    },
  }
}

export function auditFarm(a: Farm) {
  const lots = [...a.lines, ...(a.trial ? [a.trial.line] : [])]
  const extra = Object.values(a.other?.stock ?? {})
  const stock = sum(lots.map((s) => s.stock)) + a.pulses + sum(extra)
  if (a.herd) auditHerd(a.herd)
  const { initial, saved, sown, retired, spent, labor } = a.stats
  if (
    q(
      initial + saved + (a.other?.forageSeed ?? 0) + a.trade.bought - a.trade.sold - sown - retired - stock,
    ) !== 0 ||
    extra.some((x) => !(x >= 0 && x <= limit)) ||
    a.planted + (a.herd?.pasture ?? 0) > 1.000001 ||
    a.pulses < 0 ||
    a.pulses > limit ||
    spent > labor ||
    (a.pond &&
      (a.pond.stock < 0 || a.pond.stock + a.stats.water + (a.herd?.water ?? 0) !== a.pond.supplied)) ||
    lots.some((s) => !(s.stock >= 0 && s.stock <= limit) || q(s.vigor + s.drought + s.cold) !== 1) ||
    [a.coverage, a.planted, a.canal, ...a.plots.flatMap((p) => [p.soil, p.planted])].some(
      (x) => !(x >= 0 && x <= 1),
    )
  )
    throw Error('Farm balance failure ' + JSON.stringify(a))
}

function lineAt(a: Farm, i: number) {
  return a.trial?.plot === i ? a.trial.line : a.lines[i]
}

// The season's planting is fixed even if a new order arrives or the title changes.
export function sow(w: World, t: Tile) {
  const a = t.farm!
  if (a.herd) planHerd(w, t, a.herd)
  const arable = 1 - (a.herd?.pasture ?? 0)
  const breakPlot = Math.floor(w.tick / SEASON) % 3
  const plot = a.plots[breakPlot]
  const tired = plot.streak >= 2 || plot.soil < 0.65 || !a.lines[breakPlot].stock
  const rest = plot.soil < 0.4 && !t.history.at(-1)?.shortage
  a.mode = t.local.cropping ?? (w.invent && tired ? (rest || !a.pulses ? 'FALLOW' : 'ROTATE') : 'MONO')
  if (a.other && !t.local.cropping && w.invent) {
    const choice = preferred(w, t)
    if (a.other.stock[choice] && (choice === 'FORAGE' || (tired && plot.soil >= 0.71))) a.mode = choice
  }
  const crops = a.plots.map(
    (_, i): Crop =>
      i !== breakPlot || a.mode === 'MONO' ? 'CEREAL' : a.mode === 'ROTATE' ? 'PULSE' : a.mode,
  )
  if (a.trial) {
    const eligible = a.lines.map((s, i) => ({ i, score: s.score })).filter(({ i }) => crops[i] === 'CEREAL')
    a.trial.plot = eligible.sort((x, y) => x.score - y.score || x.i - y.i)[0].i
  }
  for (const [i, p] of a.plots.entries()) {
    p.crop = crops[i]
    p.gross = p.saved = p.worked = p.performance = 0
    const s = lineAt(a, i)
    if (p.crop === 'CEREAL') p.variety = s.id
    else delete p.variety
    const available = isRotation(p.crop) ? a.other!.stock[p.crop] : p.crop === 'PULSE' ? a.pulses : s.stock
    const seed = p.crop === 'FALLOW' || !population(t) ? 0 : Math.min(q(seedRate * arable), available)
    if (isRotation(p.crop)) {
      a.other!.stock[p.crop] = q(available - seed)
      if (seed) a.other!.planted[p.crop]++
    } else if (p.crop === 'PULSE') {
      a.pulses = q(a.pulses - seed)
      if (seed) a.stats.pulses++
    } else if (p.crop === 'FALLOW') a.stats.fallows++
    else s.stock = q(s.stock - seed)
    a.stats.sown = q(a.stats.sown + seed)
    p.planted = seed / seedRate
  }
  a.planted = sum(a.plots.map((p) => p.planted)) / 3
  auditFarm(a)
  emit(w, t, 'sow', JSON.stringify({ mode: a.mode, planted: a.planted, crops, trial: a.trial?.line.id }))
}

// Three equal strips cut across the existing tenancy and ownership accounts.
// Divide the actual harvest between food and seed before assessing harvest tax.
export function harvest(t: Tile, base: number, worked: number, era: string) {
  const a = t.farm!,
    e = t.economy!
  if (!worked || !a.planted) return 0
  let gross = 0,
    saved = 0
  const intensity = clamp(worked / (a.planted * e.area))
  for (const [i, p] of a.plots.entries()) {
    if (!p.planted) continue
    const s = lineAt(a, i)
    const pulse = p.crop === 'PULSE'
    const drought =
      era === 'drought' ? (0.25 - 0.15 * a.coverage) * (pulse ? 0.72 : 1.1 - 0.55 * s.drought) : 0
    const frost = era === 'freeze' ? 0.055 * (pulse ? 0.8 : 1 - s.cold) : 0
    const vigor = pulse ? 0.87 : 1 + 0.12 * (s.vigor - 0.45)
    const stress = pulse ? 0 : 0.008 * Math.min(p.streak, 6)
    const soil = 1 + 0.18 * (p.soil - 0.8) - stress
    const factor = isRotation(p.crop) ? cropFactor(t, p.crop, era) : vigor * (1 - drought - frost)
    const amount = q(((base * p.planted) / (3 * a.planted)) * soil * factor)
    const stock = isRotation(p.crop) ? a.other!.stock[p.crop] : pulse ? a.pulses : s.stock
    const seed = q(Math.min(amount * 0.012, limit - stock))
    if (isRotation(p.crop)) {
      const other = a.other!
      other.stock[p.crop] = q(stock + seed)
      other.harvest[p.crop] = q(other.harvest[p.crop] + amount)
    } else if (pulse) a.pulses = q(a.pulses + seed)
    else s.stock = q(s.stock + seed)
    if (p.crop === 'FORAGE') {
      const h = a.herd!
      h.hay = q(h.hay + amount - seed)
      h.forage = q(h.forage + amount - seed)
      a.other!.forageSeed = q(a.other!.forageSeed + seed)
    } else {
      gross += amount
      saved += seed
    }
    p.gross = q(p.gross + amount)
    p.saved = q(p.saved + seed)
    p.worked += intensity * p.planted
    // Compare contemporaneous samples per cultivated strip after correcting for the soil difference.
    p.performance += amount / soil
  }
  e.ledger.toSeed = q(saved)
  a.stats.saved = q(a.stats.saved + saved)
  a.stats.gross = q(a.stats.gross + gross)
  return q(gross - saved)
}

function breedingPlan(w: World, t: Tile) {
  if (t.local.breeding) return t.local.breeding
  const a = t.farm!
  if (!w.invent || a.trial || !t.history.length) return 'SAVE'
  const stress = !!t.history.at(-1)?.shortage || terrain(w) === 'freeze' || terrain(w) === 'drought'
  if (draw(w.seed, w.tick, t.id, 851) > (stress ? 0.48 : 0.22)) return 'SAVE'
  const parents = a.plots.filter((p) => p.crop === 'CEREAL' && p.planted > 0)
  return parents.length > 1 && draw(w.seed, w.tick, t.id, 852) < (stress ? 0.65 : 0.3) ? 'CROSS' : 'SELECT'
}

export function husbandryBudget(w: World, t: Tile) {
  if (!t.farm) return 0
  const breeding = breedingPlan(w, t)
  t.farm.plan = { epoch: t.epoch, breeding }
  const water =
    t.local.irrigation ??
    (w.invent && (terrain(w) === 'drought' || t.wet < 0.3 || t.workshop?.forecast) ? 'AUTO' : 'RAIN')
  // Reserve a small crew when a new powered forecast could call for irrigation.
  const forecast = !!t.workshop?.stock.COMPUTE && w.invent && !t.local.irrigation
  const waterWork = water === 'RAIN' ? (forecast ? 4 : 0) : water === 'POWER' ? 4 : 10
  return waterWork + (breeding === 'SAVE' ? 0 : breeding === 'SELECT' ? 4 : 8)
}

function evaluate(w: World, t: Tile) {
  const a = t.farm!
  const controls: Variety[] = []
  for (const [i, p] of a.plots.entries()) {
    const effort = clamp(p.worked / SEASON)
    const cereal = p.crop === 'CEREAL'
    p.streak = cereal && effort > 0 ? p.streak + 1 : 0
    const fertility =
      p.crop === 'PULSE'
        ? 0.09
        : p.crop === 'FORAGE'
          ? 0.035
          : p.crop === 'MILLET'
            ? -0.02
            : p.crop === 'TUBER'
              ? -0.065
              : -0.045
    const change = p.crop === 'FALLOW' ? 0.12 : fertility * effort + 0.035 * (1 - effort)
    p.soil = q(clamp(p.soil + change, 0.25, 1))
    if (!cereal || !p.worked) continue
    const s = lineAt(a, i)
    s.score = q(p.performance / p.worked)
    if (i !== a.trial?.plot && p.gross) controls.push(s)
  }
  if (!a.trial) return
  const { plot, line } = a.trial
  const baseline = controls.length ? q(sum(controls.map((c) => c.score)) / controls.length) : null
  const accepted = baseline !== null && line.score > baseline && line.stock >= seedRate
  if (accepted) {
    a.stats.retired = q(a.stats.retired + a.lines[plot].stock)
    a.lines[plot] = line
    a.stats.adopted++
  } else {
    a.stats.retired = q(a.stats.retired + line.stock)
    a.stats.rejected++
  }
  emit(w, t, 'cropReview', JSON.stringify({ id: line.id, plot, score: line.score, baseline, accepted }))
  delete a.trial
}

function breed(w: World, t: Tile, mode: 'SELECT' | 'CROSS', labor: number) {
  const a = t.farm!
  const cross = mode === 'CROSS'
  const work = cross ? 8 : 4,
    count = cross ? 2 : 1
  if (labor < work) return
  const parents = a.lines
    .filter(
      (s, i) => a.plots[i].variety === s.id && a.plots[i].gross > 0 && s.stock >= seedRate + seedRate / count,
    )
    .sort((x, y) => y.score - x.score)
    .slice(0, count)
  if (parents.length !== count) return
  const [first, second = first] = parents
  const weight = cross ? 0.25 + draw(w.seed, w.tick, t.id, 853) * 0.5 : 1
  // A bounded tradeoff between three game attributes, no guaranteed improvement.
  const vary = (x: number, y: number, k: number) =>
    clamp(x * weight + y * (1 - weight) + (draw(w.seed, w.tick, t.id, k) - 0.5) * 0.15, 0.03, 0.94)
  const v = vary(first.vigor, second.vigor, 854)
  const d = vary(first.drought, second.drought, 855)
  const c = vary(first.cold, second.cold, 856)
  const vigor = q(v / (v + d + c)),
    drought = q(d / (v + d + c))
  const line: Variety = {
    id: 'seed-' + t.id + '-' + w.tick,
    parents: parents.map((s) => s.id),
    generation: Math.max(first.generation, second.generation) + 1,
    stock: seedRate,
    vigor,
    drought,
    cold: q(1 - vigor - drought),
    score: 0,
  }
  for (const s of parents) s.stock = q(s.stock - seedRate / count)
  a.trial = { plot: -1, line }
  a.stats.spent += work
  if (cross) a.stats.crosses++
  else a.stats.selections++
  emit(w, t, 'cropTrial', JSON.stringify({ mode, ...line }))
}

function irrigate(w: World, t: Tile, water: Policy['irrigation'] | 'AUTO', labor: number) {
  const a = t.farm!
  a.coverage = 0
  a.canal = q(Math.max(0, a.canal - 0.06))
  if (water === 'RAIN' || labor < 4) return 0
  const powered =
    water !== 'CANAL' && t.workshop && t.local.workshop !== 'CLOSED' && fieldWater(t.workshop, true)
  let units = powered || 0
  if (!units && water !== 'POWER' && labor >= 10) {
    if (t.workshop) units = fieldWater(t.workshop, false)
    else if (a.pond?.stock) {
      a.pond.stock--
      units = 1
    }
  }
  if (!units) return 0
  const work = powered ? 4 : 10
  a.stats.spent += work
  a.stats.water += units
  if (powered) a.stats.powered++
  else a.stats.manual++
  a.canal = q(Math.min(1, a.canal + 0.18))
  a.coverage = q((units / 2) * (0.6 + 0.4 * a.canal))
  emit(w, t, 'irrigate', JSON.stringify({ powered: !!powered, units, coverage: a.coverage, work }))
  return work
}

export function finishHarvest(w: World, t: Tile) {
  const a = t.farm!
  const labor = t.economy!.ledger.husbandry
  const breeding = a.plan?.breeding ?? 'SAVE'
  const local = !!a.plan && a.plan.epoch === t.epoch && t.owner >= 0 && population(t) > 0
  delete a.plan
  const dry = t.workshop?.forecast ?? (terrain(w) === 'drought' || t.wet < 0.3)
  const water = t.local.irrigation ?? (w.invent && dry ? 'AUTO' : 'RAIN')
  a.stats.labor += labor
  evaluate(w, t)
  const spent = irrigate(w, t, local ? water : 'RAIN', labor)
  if (local && water !== 'RAIN' && t.plant?.pump === w.tick) {
    a.coverage = q(Math.min(1, a.coverage + 0.35))
    a.stats.water++
    emit(
      w,
      t,
      'irrigate',
      JSON.stringify({ powered: true, units: 1, coverage: a.coverage, work: 0, from: 'local-design' }),
    )
  }
  if (local && breeding !== 'SAVE') breed(w, t, breeding, labor - spent)
  auditFarm(a)
  if (t.workshop) auditWorkshop(t.workshop)
}

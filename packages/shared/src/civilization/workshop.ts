import { clamp, draw, emit, population, SEASON, terrain } from '../sim/model.ts'
import type { Tile, World } from '../sim/model.ts'
import { learn } from '../practices/index.ts'
import { portion } from '../sim/statutes.ts'
import { methods } from './types.ts'
import type { Materials, Method, Skill, Workshop } from './types.ts'

type Bill = Partial<Materials>
type Process = {
  input: Bill
  work: number
  batch: number
  // A steam engine and a waterwheel can supply the same mechanical task.
  drive?: boolean
  electric?: boolean
}

// Units for equipment are service cycles. Outputs enter stock only after a repeatable result.
const processes: Record<Method, Process> = {
  PAPER: { input: { wood: 2, water: 2 }, work: 3, batch: 8 },
  INK: { input: { wood: 1, water: 1 }, work: 2, batch: 10 },
  METAL: { input: { ore: 2, wood: 2 }, work: 4, batch: 6 },
  QUARRY: { input: { ore: 1, wood: 1, METAL: 1 }, work: 3, batch: 10 },
  COMPASS: { input: { METAL: 1, wood: 1 }, work: 4, batch: 18 },
  PRINT: { input: { wood: 2, METAL: 1, PAPER: 1, INK: 1 }, work: 4, batch: 16 },
  WHEEL: { input: { wood: 3, water: 4 }, work: 4, batch: 16 },
  STEAM: { input: { METAL: 3, wood: 2, water: 1 }, work: 6, batch: 24 },
  GENERATOR: { input: { METAL: 2 }, work: 6, batch: 18, drive: true },
  COMPUTE: { input: { METAL: 3, PAPER: 2, INK: 1 }, work: 8, batch: 16, electric: true },
}
const blank = (): Materials => ({
  wood: 0,
  water: 0,
  ore: 0,
  METAL: 0,
  QUARRY: 0,
  COMPASS: 0,
  PAPER: 0,
  INK: 0,
  PRINT: 0,
  WHEEL: 0,
  STEAM: 0,
  GENERATOR: 0,
  COMPUTE: 0,
})
export function newWorkshop(t: Tile): Workshop {
  const stock = { ...blank(), wood: 10, water: 8, ore: t.biome === 'plateau' ? 360 : 220 }
  return {
    stock,
    supplied: { ...stock },
    used: blank(),
    skills: [],
    manuals: [],
    samples: [],
    irrigated: false,
    navigated: false,
    remaining: 0,
    stats: {
      trials: 0,
      failures: 0,
      taught: 0,
      verified: 0,
      forgotten: 0,
      copies: 0,
      printed: 0,
      irrigations: 0,
      passages: 0,
      generated: 0,
      forecasts: 0,
      correct: 0,
      labor: 0,
      spent: 0,
    },
  }
}

const keys = (bill: Bill) => Object.keys(bill) as (keyof Materials)[]
function supply(a: Workshop, item: keyof Materials, amount: number) {
  a.stock[item] += amount
  a.supplied[item] += amount
}

export function auditWorkshop(a: Workshop) {
  for (const k of keys(a.supplied)) {
    if (
      ![a.stock[k], a.supplied[k], a.used[k]].every((x) => Number.isSafeInteger(x) && x >= 0) ||
      a.stock[k] + a.used[k] !== a.supplied[k]
    )
      throw Error('Unbalanced workshop material ' + k)
  }
  if (a.stats.spent > a.stats.labor || a.remaining < 0) throw Error('Workshop labor overdrawn')
}

export function clue(a: Workshop, method: Method, source: string, careful = false, via?: number) {
  if (a.skills.some((s) => s.method === method)) return
  const idea: Skill = {
    method,
    source,
    age: 0,
    successes: 0,
    failures: 0,
    careful,
    evidence: [
      { attempts: 0, successes: 0 },
      { attempts: 0, successes: 0 },
    ],
  }
  if (via !== undefined) {
    idea.via = via
    a.stats.taught++
  }
  a.skills.push(idea)
  return idea
}

function knows(a: Workshop, method: Method) {
  return a.skills.some((s) => s.method === method && s.successes >= 2)
}

// An entire transaction is checked before charging any material, labor or service cycle.
function cost(a: Workshop, work: number, bill: Bill, power?: 'drive' | 'electric') {
  const input = { ...bill }
  if (power) {
    if (power === 'electric') {
      if (!knows(a, 'GENERATOR')) return
      input.GENERATOR = 1
    }
    if (knows(a, 'WHEEL') && a.stock.WHEEL && a.stock.water >= (input.water ?? 0) + 2) {
      input.WHEEL = 1
      input.water = (input.water ?? 0) + 2
    } else if (knows(a, 'STEAM') && a.stock.STEAM) {
      input.STEAM = 1
      input.water = (input.water ?? 0) + 1
      input.wood = (input.wood ?? 0) + 1
    } else return
  }
  if (input.ore) {
    if (knows(a, 'QUARRY') && a.stock.QUARRY) input.QUARRY = 1
    else work += 2
  }
  if (keys(input).some((k) => a.stock[k] < input[k]!)) return
  return { input, work }
}

type Budget = { left: number }
function pay(a: Workshop, labor: Budget, price: ReturnType<typeof cost>) {
  if (!price || price.work > labor.left) return false
  for (const k of keys(price.input)) {
    a.stock[k] -= price.input[k]!
    a.used[k] += price.input[k]!
    const skill = a.skills.find((s) => s.method === k && s.successes >= 2)
    if (skill) skill.age = 0
  }
  labor.left -= price.work
  a.stats.spent += price.work
  if (price.input.GENERATOR) a.stats.generated++
  return true
}

function decay(w: World, t: Tile, a: Workshop) {
  a.manuals = a.manuals.filter((m) => {
    if (m.expires > w.tick) return true
    emit(w, t, 'manualLost', m.source)
    return false
  })
  a.skills = a.skills.filter((s) => {
    if (population(t) && ++s.age < (s.successes >= 2 ? 25 : 8)) return true
    a.stats.forgotten++
    emit(w, t, 'skillLost', JSON.stringify({ method: s.method, source: s.source }))
    return false
  })
}

// Work queuing depends on visible shortages and available inputs. A lead from
// another district or a surviving notebook still needs two local successes.
function experiment(w: World, t: Tile, a: Workshop, labor: Budget) {
  const options = methods.flatMap((method, i) => {
    const p = processes[method]
    const skill = a.skills.find((s) => s.method === method)
    const manual = a.manuals.find((m) => m.method === method)
    const skilled = !!skill && skill.successes >= 2
    if (skilled && a.stock[method] > p.batch / 3) return []
    if (!skill && !manual && !w.invent) return []
    if (method === 'COMPUTE' && a.samples.length < 8) return []
    const careful = skill?.careful ?? manual?.careful ?? false
    const price = cost(
      a,
      p.work + (careful ? 2 : 0),
      p.input,
      p.drive ? 'drive' : p.electric ? 'electric' : undefined,
    )
    if (!price || price.work > labor.left) return []
    const scarce = method === 'METAL' || method === 'PAPER' || method === 'INK'
    const priority =
      draw(w.seed, w.tick, t.id, i, 821) +
      (skill && !skilled ? 1 : 0) +
      (scarce && !a.stock[method] ? 0.65 : 0) +
      (manual && !skill ? 0.5 : 0)
    return [{ method, skill, manual, price, priority, i, careful }]
  })
  const option = options.sort((x, y) => y.priority - x.priority || x.i - y.i)[0]
  if (!option || !pay(a, labor, option.price)) return
  const { method, manual, i, careful } = option
  const skill = option.skill ?? clue(a, method, manual?.source ?? 'idea-' + t.id + '-' + w.tick, careful)!
  if (!option.skill)
    emit(w, t, manual ? 'recovered' : 'inquiry', JSON.stringify({ method, source: skill.source }))
  const efficient = skill.successes >= 2
  const chance = clamp(0.55 + (careful ? 0.23 : 0) + (efficient ? 0.36 : 0) - t.ruin * 0.3, 0.1, 0.98)
  const success = draw(w.seed, w.tick, t.id, i, 822) < chance
  skill.age = 0
  skill.last = { tick: w.tick, climate: terrain(w), careful, success }
  const sample = skill.evidence[Number(careful)]
  sample.attempts++
  if (success) sample.successes++
  // Compare observed successes per work unit. Sparse samples can favor a worse protocol.
  const [fast, slow] = skill.evidence
  const work = processes[method].work
  skill.careful =
    (slow.successes + 1) / ((slow.attempts + 2) * (work + 2)) >
    (fast.successes + 1) / ((fast.attempts + 2) * work)
  if (success) skill.successes++
  else {
    skill.failures++
    a.stats.failures++
  }
  a.stats.trials++
  if (success && skill.successes === 2) {
    a.stats.verified++
    emit(w, t, 'verified', JSON.stringify({ method, source: skill.source, via: skill.via }))
  }
  const quantity =
    success && skill.successes >= 2 ? Math.max(0, processes[method].batch - a.stock[method]) : 0
  if (quantity) supply(a, method, quantity)
  emit(
    w,
    t,
    'experiment',
    JSON.stringify({ method, source: skill.source, ...skill.last, ...option.price, quantity }),
  )
}

// A print run shares setup labor but still pays for each sheet and its ink.
function copy(w: World, t: Tile, a: Workshop, labor: Budget) {
  const print = knows(a, 'PRINT') && a.stock.PRINT > 0
  const records = new Set(t.memory.filter((m) => m.evidence === 'record').map((m) => m.id))
  const manuscript = t.memory
    .filter((m) => m.evidence === 'oral' && !records.has(m.id))
    .sort((x, y) => (y.age ?? 0) - (x.age ?? 0))[0]
  const technique = a.skills
    .filter((s) => s.successes >= 2 && !a.manuals.some((m) => m.method === s.method))
    .sort((x, y) => y.age - x.age)[0]
  if (!manuscript && !technique) return
  const duplicate = !!(print && technique && manuscript && a.stock.PAPER >= 2 && a.stock.INK >= 2)
  const count = duplicate ? 2 : 1
  const price = cost(a, print ? 1 : 3, { PAPER: count, INK: count, ...(print ? { PRINT: 1 } : {}) })
  if (!pay(a, labor, price)) return
  const sources = []
  if (technique) {
    a.manuals.push({
      method: technique.method,
      source: technique.source,
      careful: technique.careful,
      expires: w.tick + 40 * SEASON,
    })
    sources.push(technique.source)
  }
  if (manuscript && (!technique || duplicate)) {
    learn(t, { ...manuscript, holder: 'scriptorium', evidence: 'record' })
    sources.push(manuscript.id)
  }
  a.stats.copies += count
  if (print) a.stats.printed += count
  emit(w, t, 'copy', JSON.stringify({ sources, print }))
}

// A requested record reserves the next copying slot, never the contents of a lost source.
function requestedCopy(w: World, t: Tile, a: Workshop, labor: Budget) {
  const request = a.request!
  delete a.request
  const source = t.memory.find((m) => m.id === request.id)
  if (
    !source ||
    !population(t) ||
    t.epoch !== request.epoch ||
    t.local.workshop === 'CLOSED' ||
    !pay(a, labor, cost(a, 3, { PAPER: 1, INK: 1 }))
  ) {
    emit(w, t, 'reject', 'record unavailable')
    return
  }
  learn(t, { ...source, holder: request.holder, evidence: 'record' })
  a.stats.copies++
  emit(w, t, 'copy', JSON.stringify({ sources: [source.id], print: false }))
}

// An in-world two-state predictor trained on a bounded local series. The result
// can affect the decision to irrigate, never the weather or the observed sample.
function predict(w: World, t: Tile, a: Workshop, labor: Budget) {
  const observed = a.samples.at(-1)
  if (a.samples.length < 8 || !knows(a, 'COMPUTE') || !pay(a, labor, cost(a, 2, { COMPUTE: 1 }, 'electric')))
    return
  let n = 0,
    hits = 0
  for (let i = 1; i < a.samples.length; i++) {
    if (a.samples[i - 1] !== observed) continue
    n++
    if (a.samples[i]) hits++
  }
  a.forecast = n ? hits * 2 >= n : observed
  emit(w, t, 'forecast', JSON.stringify({ shortage: a.forecast, matches: n, hits }))
}

// Manual lifting uses farm labor. The powered route also pays for the drive
// and the operator from the same budget as trials and teaching.
export function fieldWater(a: Workshop, powered: boolean) {
  const labor = { left: a.remaining }
  const units = powered ? 2 : Math.min(1, a.stock.water)
  if (!units || !pay(a, labor, cost(a, powered ? 2 : 0, { water: units }, powered ? 'drive' : undefined)))
    return 0
  a.remaining = labor.left
  if (powered) {
    a.irrigated = true
    a.stats.irrigations++
  }
  auditWorkshop(a)
  return units
}

export function workshopSeason(w: World, t: Tile) {
  const a = t.workshop
  if (!a || !w.technology || !t.economy) return
  const last = t.history.at(-1)
  a.navigated = false
  a.irrigated = false
  decay(w, t, a)
  if (!population(t)) a.samples = []
  const drought = terrain(w) === 'drought'
  supply(a, 'wood', Math.max(0, Math.min(24 - a.stock.wood, drought ? 1 : 3)))
  if (!t.farm)
    supply(a, 'water', Math.min(20 - a.stock.water, Math.max(1, Math.floor(t.wet * (drought ? 5 : 12)))))
  const reservedLabor = Math.floor((t.economy.ledger.research * portion(t, '资助研究')) / 10)
  const labor = { left: t.economy.ledger.research - reservedLabor }
  a.stats.labor += t.economy.ledger.research
  if (last?.need && a.forecast !== undefined) {
    a.stats.forecasts++
    const shortage = last.shortage > 0
    if (a.forecast === shortage) a.stats.correct++
  }
  delete a.forecast
  const reserved = !!a.request
  if (reserved) requestedCopy(w, t, a, labor)
  if (population(t) && t.owner >= 0 && labor.left > 0 && t.local.workshop !== 'CLOSED') {
    if (last?.need) a.samples = [...a.samples.slice(-19), last.shortage > 0]
    experiment(w, t, a, labor)
    if (!portion(t, '训练文策模型')) predict(w, t, a, labor)
    if (!t.farm && (a.forecast ?? drought) && pay(a, labor, cost(a, 2, { water: 2 }, 'drive'))) {
      a.irrigated = true
      a.stats.irrigations++
      emit(w, t, 'irrigate', JSON.stringify({ climate: terrain(w), forecast: a.forecast }))
    }
    if (!reserved) copy(w, t, a, labor)
    if (
      w.contact &&
      knows(a, 'COMPASS') &&
      t.near.some((i) => w.tiles[i].owner >= 0 && w.tiles[i].owner !== t.owner) &&
      pay(a, labor, cost(a, 1, { COMPASS: 1 }))
    ) {
      a.navigated = true
      a.stats.passages++
    }
  }
  a.remaining = labor.left + reservedLabor
  auditWorkshop(a)
}

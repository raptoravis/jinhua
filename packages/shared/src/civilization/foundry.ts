import { emit, draw, sum, terrain, population, clamp, SEASON } from '../sim/model.ts'
import type { Tile, World } from '../sim/model.ts'
import type { Materials, Method, Workshop } from './types.ts'
import { auditWorkshop } from './workshop.ts'
import { portion, has, hostile } from '../sim/statutes.ts'
import { delegated } from '../sim/treasury.ts'
import { closedWall } from '../sim/doctrines.ts'
import { learn } from '../practices/index.ts'
import { languageSeason, type Academy } from './academy.ts'

type Material = keyof Materials
type Bill = Partial<Materials>
export type Application = '抽水' | '修造' | '传讯' | '运算' | '采掘'
export type Design = { name: string; inputs: Method[]; use: Application }
type Recipe = Design & {
  origin: number
  evidence: number
  trials: number
  wear: number
  uses: number
  age: number
  prior?: string
}
export type Plant = {
  academy?: Academy
  graduates: number
  software: number
  chips: number
  radio: number
  line: number
  pump?: number
  grid: number
  damage: number
  energy: { made: number; received: number; spent: number; sent: number; lost: number }
  samples: number[][]
  forecast?: number
  model?: { weights: number[]; training: number; checks: number; hits: number; age: number }
  designs: Recipe[]
  notes: { tick: number; subject: string; claim: string; result: string }[]
  last?: string
  findings: number
  failed: number
  repairs: number
  service: number
  books: number
}
const energy = () => ({ made: 0, received: 0, spent: 0, sent: 0, lost: 0 })
export const plant = (): Plant => ({
  graduates: 0,
  software: 0,
  chips: 0,
  radio: 0,
  line: 0,
  grid: 0,
  damage: 0,
  energy: energy(),
  samples: [],
  designs: [],
  notes: [],
  findings: 0,
  failed: 0,
  repairs: 0,
  service: 0,
  books: 0,
})
const knows = (a: Workshop, method: Method) => a.skills.some((s) => s.method === method && s.successes >= 2)
export function spend(a: Workshop, work: number, bill: Bill) {
  const keys = Object.keys(bill) as Material[]
  if (
    !Number.isInteger(work) ||
    work < 0 ||
    a.remaining < work ||
    keys.some((k) => !Number.isSafeInteger(bill[k]) || bill[k]! < 0 || a.stock[k] < bill[k]!)
  )
    return false
  for (const k of keys) {
    a.stock[k] -= bill[k]!
    a.used[k] += bill[k]!
    const skill = a.skills.find((s) => s.method === k && s.successes >= 2)
    if (skill) skill.age = 0
  }
  a.remaining -= work
  a.stats.spent += work
  return true
}
function note(w: World, t: Tile, subject: string, claim: string, result: string) {
  const p = t.plant!
  p.notes = [...p.notes.slice(-9), { tick: w.tick, subject, claim, result }]
}
const uses: Application[] = ['抽水', '修造', '传讯', '运算', '采掘']
const prerequisites: Record<Application, Method[]> = {
  抽水: ['WHEEL', 'STEAM'],
  修造: ['METAL', 'QUARRY'],
  传讯: ['PRINT', 'COMPASS'],
  运算: ['COMPUTE'],
  采掘: ['METAL', 'QUARRY'],
}
export const canDesign = (d: Design) =>
  uses.includes(d.use) &&
  /^[\u3400-\u9fffA-Za-z0-9]{1,18}$/.test(d.name) &&
  Array.isArray(d.inputs) &&
  d.inputs.length >= 2 &&
  d.inputs.length <= 3 &&
  new Set(d.inputs).size === d.inputs.length &&
  d.inputs.some((k) => prerequisites[d.use].includes(k))

function design(w: World, t: Tile, p: Plant, a: Workshop) {
  const order = t.civic?.actions.find((x) => x.op === '研制')
  const local = a.skills.filter((s) => s.successes >= 2).map((s) => s.method)
  let blueprint: Design | undefined = order?.op === '研制' ? order.design : undefined
  if (order) {
    const prior = p.designs.find((d) => d.name === order.design.name)
    if (
      prior &&
      (prior.use !== order.design.use || JSON.stringify(prior.inputs) !== JSON.stringify(order.design.inputs))
    )
      p.designs.splice(p.designs.indexOf(prior), 1)
  }
  if (
    !blueprint &&
    w.invent &&
    local.length >= 2 &&
    p.designs.length < 4 &&
    draw(w.seed, w.tick, t.id, 451) < 0.32
  ) {
    const priorities: Application[] = [
      t.history.at(-1)?.shortage ? '抽水' : '修造',
      '运算',
      '传讯',
      '采掘',
      '抽水',
      '修造',
    ]
    const use = priorities.find(
      (u) =>
        local.some((k) => prerequisites[u].includes(k)) &&
        !p.designs.some((r) => r.use === u && r.evidence >= 2),
    )
    if (use) {
      const required = local.find((k) => prerequisites[use].includes(k))!
      const others = local.filter((k) => k !== required)
      const choice = others[Math.floor(draw(w.seed, w.tick, t.id, 452) * others.length)]
      blueprint = { name: '民造' + use + String(w.tick), inputs: [required, choice], use }
    }
  }
  if (blueprint && !p.designs.some((x) => x.name === blueprint!.name)) {
    if (p.designs.length === 6) p.designs.sort((x, y) => y.age - x.age).shift()
    p.designs.push({ ...blueprint, origin: t.id, evidence: 0, trials: 0, wear: 0, uses: 0, age: 0 })
    emit(w, t, 'industrial', '开始试制《' + blueprint.name + '》，用途为' + blueprint.use)
  }
  for (const d of p.designs) d.age++
  const d =
    p.designs.find((d) => order?.op === '研制' && d.name === order.design.name) ??
    p.designs.filter((x) => x.inputs.every((k) => knows(a, k) && a.stock[k])).sort((x, y) => y.age - x.age)[0]
  if (d) {
    const bill: Bill = {}
    for (const k of d.inputs) bill[k] = 1
    const impediment = d.inputs.filter((k) => !knows(a, k))
    if (impediment.length) p.last = '尚未掌握 ' + impediment.join('、')
    else if (d.wear >= 4) {
      if (spend(a, 2, { METAL: 1 })) {
        d.wear = 0
        p.repairs++
        p.last = '已维修《' + d.name + '》'
      } else p.last = '等待修造材料'
    } else if (d.use === '运算' && p.grid < 1) p.last = '运算设施等待供电'
    else if (spend(a, d.evidence < 2 ? 4 : 2, bill)) {
      d.trials++
      const success =
        draw(w.seed, w.tick, t.id, 453) <
        clamp(0.5 + 0.1 * p.graduates + 0.1 * d.evidence - 0.25 * t.ruin, 0.15, 0.98)
      if (d.use === '运算') usePower(p, 1)
      d.age = 0
      d.wear++
      if (success) d.evidence++
      else p.failed++
      note(w, t, '试制', d.name, success ? '复验成功' : '试制失败，材料已用')
      p.last = d.name + ' · ' + (success ? '成功' : '失败')
      if (success && d.evidence === 2) emit(w, t, 'industrial', '《' + d.name + '》通过两次本地验证')
      if (success && d.evidence >= 2) {
        d.uses++
        if (d.use === '抽水') {
          if (a.stock.water > 0 && t.local.irrigation !== 'RAIN' && spend(a, 1, { water: 1 })) p.pump = w.tick
          else p.last = '设备可用，缺水或缺少操作人员'
        } else if (d.use === '传讯') {
          a.navigated = true
          p.radio = Math.min(10, p.radio + 1)
        } else if (d.use === '修造') t.ruin = Math.max(0, t.ruin - 0.035)
        else if (d.use === '运算') p.software = Math.min(8, p.software + 1)
        else if (d.use === '采掘' && a.stock.ore >= 2 && spend(a, 2, { ore: 2, wood: 1 })) {
          a.supplied.METAL++
          a.stock.METAL++
        }
      }
    } else p.last = '《' + d.name + '》等待材料或工时'
  }
  p.designs = p.designs.filter((d) => {
    if (d.age <= 18) return true
    emit(w, t, 'industrial', '因长期停用而失去《' + d.name + '》的做法')
    return false
  })
}
function usePower(p: Plant, n: number) {
  if (p.grid < n) return false
  p.grid -= n
  p.energy.spent += n
  return true
}
export function industrialSeason(w: World, t: Tile) {
  const a = t.workshop
  if (!w.incursions || !a || !t.economy || t.owner < 0 || !population(t)) return
  const funded = t.civic?.actions.some((x) =>
    [
      '资助研究',
      '开办学堂',
      '保养设备',
      '建设电网',
      '训练模型',
      '训练文策模型',
      '工法',
      '发行手册',
      '调查灾情',
      '炼丹试验',
      '祈雨仪式',
      '研制',
    ].includes(x.op),
  )
  if (
    !t.plant &&
    !funded &&
    (!w.invent || w.tick < 180 || a.skills.filter((s) => s.successes >= 2).length < 3)
  )
    return
  const p = (t.plant ??= plant())
  const past = t.history.at(-1)
  const prev = p.forecast
  if (p.model && prev !== undefined && past) {
    p.model.checks++
    if (prev >= 0.5 === !!past.shortage) p.model.hits++
  }
  delete p.forecast
  if (p.model && ++p.model.age > 20) {
    delete p.model
    emit(w, t, 'industrial', '模型因长期停训而退出使用')
  }
  const prayer = portion(t, '祈雨仪式')
  if (
    prayer &&
    t.local.worship !== 'PRIVATE' &&
    t.faiths.length &&
    t.free >= prayer &&
    t.economy.ledger.ritual >= prayer
  ) {
    t.free = Math.round((t.free - prayer) * 1e6) / 1e6
    t.book.consumed = Math.round((t.book.consumed + prayer) * 1e6) / 1e6
    note(w, t, '观测', '举行祈雨，供粮 ' + prayer, '本季水源已结算，不能据此推断因果')
  }
  if (t.local.workshop === 'CLOSED') {
    languageSeason(w, t)
    return
  }
  const autonomous = w.invent && w.tick >= 180
  const school = portion(t, '开办学堂') || (autonomous && p.graduates < 3 ? 1 : 0)
  if (w.tick % 60 === 0 && p.graduates) p.graduates--
  for (let i = 0; i < school && p.graduates < 10; i++) if (spend(a, 2, { PAPER: 1, INK: 1 })) p.graduates++
  if (portion(t, '调查灾情') || autonomous) {
    const crews = portion(t, '调查灾情') || 1
    if (spend(a, crews, {})) {
      const sample = [
        1,
        t.lastSupply,
        t.wet,
        t.free / t.capacity,
        t.ruin,
        Number(terrain(w) === 'drought'),
        Number(!!past?.shortage),
      ]
      p.samples = [...p.samples.slice(-59), sample]
      p.findings += crews
      if (crews > 1) note(w, t, '多组互证', crews + ' 组交叉核对本季粮食缺口', '合并为一季样本，不重复计算')
    }
  }
  for (let i = 0; i < portion(t, '炼丹试验'); i++) {
    if (!spend(a, 2, { ore: 1, wood: 1, water: 1 })) break
    const failed = draw(w.seed, w.tick, t.id, i, 454) < 0.25
    if (failed) {
      p.failed++
      p.damage = Math.min(5, p.damage + 1)
    }
    note(w, t, '炼制试验', '检查炉具与产物', failed ? '炉具受损，停工检修' : '观察记录已归档，疗效未知')
  }
  for (let i = 0; i < portion(t, '发行手册'); i++) {
    const skill = a.skills.find((s) => s.successes >= 2 && !a.manuals.some((m) => m.method === s.method))
    const fragment = t.memory.find(
      (m) => m.evidence === 'oral' && !t.memory.some((r) => r.id === m.id && r.evidence === 'record'),
    )
    if (!skill && !fragment) break
    const printed = knows(a, 'PRINT') && a.stock.PRINT > 0
    if (!spend(a, printed ? 1 : 3, { PAPER: 1, INK: 1, ...(printed ? { PRINT: 1 } : {}) })) break
    if (skill)
      a.manuals.push({
        method: skill.method,
        source: skill.source,
        careful: skill.careful,
        expires: w.tick + 40 * SEASON,
      })
    else if (fragment) learn(t, { ...fragment, holder: 'scriptorium', evidence: 'record' })
    p.books++
  }
  const maintenance = portion(t, '保养设备') || (autonomous ? 3 : 0)
  if (p.damage && maintenance && spend(a, Math.ceil(maintenance / 2), { METAL: 1 })) {
    p.damage = Math.max(0, p.damage - Math.ceil(maintenance / 2))
    p.repairs++
  }
  if (knows(a, 'GENERATOR') && p.damage < 3 && p.grid <= 8) {
    const power: Bill =
      knows(a, 'WHEEL') && a.stock.WHEEL && a.stock.water >= 2
        ? { WHEEL: 1, water: 2 }
        : knows(a, 'STEAM')
          ? { STEAM: 1, wood: 1, water: 1 }
          : {}
    if (Object.keys(power).length && spend(a, 2, { ...power, GENERATOR: 1 })) {
      a.stats.generated++
      p.energy.made += 4
      p.grid += 4
      p.service++
      if (p.service % 6 === 0) p.damage++
    }
  }
  const requested = portion(t, '建设电网') || (autonomous ? 1 : 0)
  if (p.line < requested && p.graduates && spend(a, 2, { METAL: 1, wood: 1 })) p.line++
  if (p.graduates && p.grid && knows(a, 'METAL') && p.chips < 6 && spend(a, 2, { METAL: 1, INK: 1 })) {
    usePower(p, 1)
    p.chips += 2
  }
  if (
    knows(a, 'COMPUTE') &&
    p.graduates &&
    p.chips &&
    p.grid &&
    p.software < 2 &&
    spend(a, 2, { PAPER: 1, COMPUTE: 1 })
  ) {
    usePower(p, 1)
    p.chips--
    p.software++
  }
  const languageFirst = portion(t, '训练文策模型') > 0
  if (languageFirst) languageSeason(w, t)
  const cycles = portion(t, '训练模型') || (autonomous && !languageFirst ? 1 : 0)
  if (
    cycles &&
    p.samples.length >= 10 &&
    p.graduates >= 2 &&
    p.software &&
    p.chips &&
    p.damage < 3 &&
    knows(a, 'COMPUTE')
  ) {
    for (let i = 0; i < cycles; i++) {
      if (p.grid < 2 || !spend(a, 2, { COMPUTE: 1 })) break
      usePower(p, 2)
      const net = (p.model ??= { weights: [0, 0, 0, 0, 0, 0], training: 0, checks: 0, hits: 0, age: 0 })
      const infer = (xs: number[]) => 1 / (1 + Math.exp(-sum(net.weights.map((v, j) => v * xs[j]))))
      for (let j = 1; j < p.samples.length; j++) {
        const xs = p.samples[j - 1],
          target = p.samples[j][6]
        const residual = target - infer(xs)
        net.weights = net.weights.map((v, k) => Math.round((v + 0.15 * residual * xs[k]) * 1e6) / 1e6)
      }
      net.training++
      net.age = 0
      if (net.training === 1) emit(w, t, 'industrial', '工坊完成首轮粮情模型训练')
      if (net.training % 5 === 0) {
        p.chips--
        p.software--
      }
      if (!p.chips || !p.software) break
    }
    if (p.model && p.grid && p.chips && p.software && spend(a, 1, { COMPUTE: 1 })) {
      usePower(p, 1)
      p.forecast =
        Math.round(1000 / (1 + Math.exp(-sum(p.model.weights.map((v, i) => v * p.samples.at(-1)![i]))))) /
        1000
      a.forecast = p.forecast >= 0.5
      note(w, t, '下季预报', '缺粮概率 ' + Math.round(p.forecast * 100) + '%', '只使用本地档案，待下季核验')
    }
  }
  if (!languageFirst) languageSeason(w, t)
  if (p.damage < 3) design(w, t, p, a)
  else p.last = '设备损坏，等待检修'
  auditWorkshop(a)
}
export function networkSeason(w: World) {
  const offers = w.tiles.map((t) => Math.max(0, (t.plant?.grid ?? 0) - 4))
  const received = new Set<number>()
  const candidates: { to: Tile; recipe: Recipe }[] = []
  for (const a of w.tiles) {
    if (!a.plant || a.owner < 0) continue
    for (const i of a.near) {
      const b = w.tiles[i]
      if (!b.plant || b.owner < 0 || closedWall(a, b) || hostile(w, a.owner, b.owner)) continue
      const max = Math.min(offers[a.id], a.plant.line + 1, b.plant.line + 1, 4 - b.plant.grid + 1)
      if (max >= 2 && a.plant.line && b.plant.line && !received.has(i) && a.owner === b.owner) {
        a.plant.grid -= max
        offers[a.id] -= max
        a.plant.energy.sent += max - 1
        a.plant.energy.lost++
        b.plant.grid += max - 1
        b.plant.energy.received += max - 1
        received.add(i)
      }
      if (!w.contact || !a.workshop || !b.workshop || !a.workshop.remaining || !b.workshop.remaining) continue
      const recipe = a.plant.designs.find(
        (d) => d.evidence >= 2 && !b.plant!.designs.some((r) => r.name === d.name),
      )
      if (
        recipe &&
        (a.plant.radio || delegated(a, '行会') || has(a, '授艺')) &&
        draw(w.seed, w.tick, i, a.id, 455) < 0.38
      )
        candidates.push({ to: b, recipe })
    }
  }
  for (const { to, recipe } of candidates) {
    const p = to.plant!
    if (p.designs.length >= 6 || p.designs.some((x) => x.name === recipe.name) || !spend(to.workshop!, 1, {}))
      continue
    p.designs.push({ ...recipe, prior: recipe.name, age: 0, wear: 0, uses: 0, trials: 0, evidence: 0 })
    emit(w, to, 'industrial', '取得《' + recipe.name + '》的图样，需重新验证')
  }
  for (const t of w.tiles)
    if (t.plant) {
      const e = t.plant.energy
      if (e.made + e.received !== e.spent + e.sent + e.lost + t.plant.grid || t.plant.grid < 0)
        throw Error('Power ledger mismatch')
    }
}

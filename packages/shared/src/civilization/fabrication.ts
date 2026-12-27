import { draw, emit, q, clamp, sum, terrain, SEASON, population } from '../sim/model.ts'
import type { World, Tile } from '../sim/model.ts'
import type { Materials } from './types.ts'
import { has, hostile } from '../sim/statutes.ts'
import { closedWall } from '../sim/doctrines.ts'
import { spend } from './foundry.ts'
import { auditWorkshop } from './workshop.ts'

// Goods keep a material signature after trade. Names never grant capabilities.
type Properties = [number, number, number, number] // stiffness, conductivity, seal, precision
type Component = { item: string; n: number }
export type Fabrication = {
  name: string
  parts: Component[]
  process: string
  output: number
  drive?: string
  uses: string[]
}
export type Inventory = {
  name: string
  properties: Properties
  count: number
  created: number
  spent: number
  exported: number
  imported: number
}
export type Blueprint = {
  spec: Fabrication
  origin: number
  trial: number
  success: number
  age: number
  reason: string
  wear: number
  service: number
  properties?: Properties
}
export type Factory = {
  inventory: Inventory[]
  plans: Blueprint[]
  scrap: number
  inputs: number
  used: number
  losses: number
  relay?: number
}
export const materials: Record<string, [keyof Materials, ...Properties]> = {
  木材: ['wood', 5, 0, 5, 1],
  矿石: ['ore', 4, 2, 1, 0],
  金属: ['METAL', 9, 10, 3, 3],
  纸张: ['PAPER', 1, 0, 4, 7],
  墨: ['INK', 0, 2, 3, 6],
  水轮: ['WHEEL', 7, 1, 8, 3],
  指南针: ['COMPASS', 4, 6, 2, 9],
  采掘工具: ['QUARRY', 9, 2, 1, 4],
  蒸汽机: ['STEAM', 8, 5, 9, 5],
  印刷器: ['PRINT', 5, 1, 4, 9],
  发电机: ['GENERATOR', 6, 10, 5, 8],
  计算机: ['COMPUTE', 2, 8, 2, 10],
}
export const operations: Record<string, Properties> = {
  锻压: [3, 0, -1, 1],
  编织: [1, -1, 3, 0],
  绕制: [-1, 3, 1, 1],
  封装: [0, -1, 4, 1],
  研磨: [0, 1, -1, 3],
  拼装: [1, 1, 1, 1],
}
export const drives = ['水流', '人力', '蒸汽', '电力', '风力', '日照']
const demands: Record<string, Properties> = {
  抽水: [3, 0, 4, 1],
  修桥: [5, 0, 2, 0],
  传讯: [1, 4, 0, 4],
  发电: [4, 5, 2, 2],
  精加工: [4, 0, 1, 4],
  运算: [1, 6, 2, 6],
  保温: [2, 0, 6, 1],
  远航: [4, 0, 5, 3],
}
export const acceptableName = (s: string) =>
  typeof s === 'string' && /^[\u3400-\u9fffA-Za-z0-9]{1,18}$/.test(s) && !Object.hasOwn(materials, s)
export function blueprintOK(d: Fabrication) {
  if (
    !d ||
    !acceptableName(d.name) ||
    !Array.isArray(d.parts) ||
    d.parts.length < 2 ||
    d.parts.length > 4 ||
    !Object.hasOwn(operations, d.process)
  )
    return false
  if (
    new Set(d.parts.map((x) => x.item)).size !== d.parts.length ||
    d.parts.some(
      (x) =>
        typeof x?.item !== 'string' ||
        !/^[\u3400-\u9fffA-Za-z0-9]{1,18}$/.test(x.item) ||
        x.item === d.name ||
        !Number.isInteger(x.n) ||
        x.n < 1 ||
        x.n > 8,
    )
  )
    return false
  if (!Number.isInteger(d.output) || !Array.isArray(d.uses)) return false
  if (!d.drive) return d.output >= 1 && d.output <= sum(d.parts.map((p) => p.n)) && !d.uses.length
  if (
    !drives.includes(d.drive) ||
    d.output !== 0 ||
    !d.uses.length ||
    d.uses.length > 3 ||
    new Set(d.uses).size !== d.uses.length ||
    d.uses.some((x) => !Object.hasOwn(demands, x))
  )
    return false
  return (
    !(d.uses.includes('发电') && ['电力', '人力'].includes(d.drive)) &&
    (!d.uses.includes('运算') || d.drive === '电力')
  )
}
export function acyclic(plans: Fabrication[]) {
  const graph = new Map(plans.map((p) => [p.name, p.parts.map((x) => x.item)]))
  const seen = new Set<string>(),
    visiting = new Set<string>()
  function visit(name: string): boolean {
    if (visiting.has(name)) return false
    if (seen.has(name)) return true
    visiting.add(name)
    if (!graph.get(name)?.every(visit) && graph.has(name)) return false
    visiting.delete(name)
    seen.add(name)
    return true
  }
  return [...graph.keys()].every(visit)
}
export const factory = (): Factory => ({ inventory: [], plans: [], scrap: 0, inputs: 0, used: 0, losses: 0 })
export function auditFactory(t: Tile) {
  const f = t.factory
  if (!f) return
  for (const item of f.inventory)
    if (
      item.created + item.imported !== item.spent + item.exported + item.count ||
      !Number.isSafeInteger(item.count) ||
      item.count < 0
    )
      throw Error('Component ledger mismatch')
  if (f.inputs !== f.scrap + f.used + sum(f.inventory.map((i) => i.created)))
    throw Error('Unbalanced process')
}
function stock(f: Factory, name: string) {
  return f.inventory.find((m) => m.name === name)
}
export function receive(f: Factory, name: string, properties: Properties, n: number, imported = false) {
  let m = stock(f, name)
  if (!m) {
    if (f.inventory.length >= 32) return false
    m = { name, count: 0, properties: [...properties], created: 0, imported: 0, spent: 0, exported: 0 }
    f.inventory.push(m)
  }
  m.properties = m.properties.map((x, i) =>
    q((x * m!.count + properties[i] * n) / (m!.count + n)),
  ) as Properties
  m.count += n
  if (imported) m.imported += n
  else m.created += n
  return true
}
function progress(w: World, t: Tile, r: Blueprint) {
  const f = t.factory!,
    p = t.plant!,
    a = t.workshop!,
    s = r.spec
  const mass = sum(s.parts.map((i) => i.n))
  const base: Partial<Materials> = {}
  const intermediate: { stock: Inventory; n: number }[] = []
  const totals: Properties = [0, 0, 0, 0]
  if (!s.drive && ((!stock(f, s.name) && f.inventory.length >= 32) || (stock(f, s.name)?.count ?? 0) >= 32))
    return '仓位已满'
  for (const part of s.parts) {
    let signature: Properties
    if (Object.hasOwn(materials, part.item)) {
      const [k, ...profile] = materials[part.item]
      if (a.stock[k] < part.n) return '等待' + part.item
      if (k !== 'wood' && k !== 'ore' && !a.skills.some((x) => x.method === k && x.successes >= 2))
        return '等待复验' + part.item
      base[k] = part.n
      signature = profile
    } else {
      const supply = stock(f, part.item)
      if (!supply || supply.count < part.n) return '等待零件「' + part.item + '」'
      intermediate.push({ stock: supply, n: part.n })
      signature = supply.properties
    }
    signature.forEach((v, i) => (totals[i] += v * part.n))
  }
  const shape = totals.map((n, i) => {
    const raw = n / mass
    // A process cannot introduce a missing property, e.g. conductivity into dry timber.
    return q(clamp(raw + operations[s.process][i] * Math.min(raw / 4, 1), 0, 10))
  }) as Properties
  if (s.drive && s.uses.some((name) => demands[name].some((min, i) => shape[i] < min)))
    return '材料性能不足，调整配比或工序'
  if (s.drive === '日照' && (shape[1] < 5 || shape[3] < 4)) return '日照驱动需要导电元件与精密加工'
  const work = Math.ceil(mass / 2) + 1 + (s.drive ? 2 : 0)
  if (!spend(a, work, base)) return '工时不足'
  for (const v of intermediate) {
    v.stock.count -= v.n
    v.stock.spent += v.n
  }
  f.inputs += mass
  r.trial++
  r.age = 0
  r.properties = shape
  const ok =
    draw(w.seed, w.tick, t.id, r.trial, 1881) <
    clamp(0.62 + 0.07 * p.graduates + 0.04 * shape[3] - 0.25 * t.ruin, 0.15, 0.98)
  if (ok) r.success++
  if (!ok || r.success < 2) {
    f.scrap += mass
    if (!ok) {
      f.losses++
      p.failed++
    }
    return ok ? '首件通过，下一批复验' : '试制损耗，材料已用'
  }
  if (!s.drive) {
    if (!receive(f, s.name, shape, s.output)) throw Error('Insufficient factory capacity')
    f.scrap += mass - s.output
  } else {
    f.used += mass
    r.service = Math.max(1, Math.floor(shape[0] + shape[2] / 2))
    r.wear = 0
  }
  if (r.success === 2)
    emit(w, t, 'industrial', '《' + s.name + '》通过本地复验，' + (s.drive ? '投入使用' : '开始出货'))
  return s.drive ? '设备装成' : '入库 ' + s.output + ' 份'
}
function operate(w: World, t: Tile, r: Blueprint) {
  const f = t.factory!,
    p = t.plant!,
    a = t.workshop!,
    s = r.spec
  if (!r.properties || !s.drive) return
  const [stiff, conduct, seal, precision] = r.properties
  const wind = draw(w.seed, t.id, w.tick, 1907)
  const weather = terrain(w)
  const force =
    s.drive === '风力'
      ? wind * 5
      : s.drive === '日照'
        ? weather === 'freeze'
          ? 0.6
          : 1.5 + precision / 4
        : s.drive === '人力'
          ? 2
          : 4
  if (force < 1) {
    r.reason = '风力或日照不足，待机'
    return
  }
  if (s.drive === '电力' && p.grid < 1) {
    r.reason = '缺电待机'
    return
  }
  if (r.wear >= 4) {
    if (!spend(a, 1, { METAL: 1 })) {
      r.reason = '磨损停机，等待金属检修'
      return
    }
    p.repairs++
    r.wear = 0
  }
  const fuel: Partial<Materials> =
    s.drive === '蒸汽' ? { wood: 1, water: 1 } : s.drive === '水流' ? { water: 1 } : {}
  if (s.uses.includes('抽水')) fuel.water = (fuel.water ?? 0) + 1
  if (!spend(a, s.drive === '人力' ? 4 : 1, fuel)) {
    r.reason = '燃料、水或工时不足'
    return
  }
  if (s.drive === '电力') {
    p.grid--
    p.energy.spent++
  }
  const share = force / s.uses.length
  for (const job of s.uses)
    switch (job) {
      case '抽水':
        if (t.local.irrigation !== 'RAIN') p.pump = w.tick
        break
      case '修桥':
        t.ruin = q(Math.max(0, t.ruin - (share * stiff) / 800))
        break
      case '传讯':
        p.radio = Math.min(10, p.radio + 1)
        f.relay = w.tick + SEASON
        break
      case '发电': {
        const output = Math.max(0, Math.min(12 - p.grid, Math.floor((share * conduct) / 8)))
        p.grid += output
        p.energy.made += output
        break
      }
      case '精加工':
        if (precision * share >= 3) {
          p.damage = Math.max(0, p.damage - 1)
          p.repairs++
        }
        break
      case '运算':
        if (p.chips && p.graduates) p.software = Math.min(8, p.software + 1)
        break
      case '保温':
        if (seal * share >= 4) t.insulated = w.tick + SEASON
        break
      case '远航':
        a.navigated = true
        break
    }
  r.age = 0
  r.wear++
  r.service--
  r.reason = '运行中 · ' + s.uses.join('、')
}
export function fabricationSeason(w: World, t: Tile) {
  const a = t.workshop,
    p = t.plant
  if (!p || !a || t.owner < 0 || !w.incursions || !population(t)) return
  const current = t.civic?.actions.filter((x) => x.op === '工法').map((x) => x.spec) ?? []
  if (!t.factory && !current.length && (!w.invent || !t.circle?.work || !p.graduates || w.tick < 300)) return
  const f = (t.factory ??= factory())
  function enroll(spec: Fabrication, origin: number) {
    const found = f.plans.find((r) => r.spec.name === spec.name)
    if (found && JSON.stringify(found.spec) === JSON.stringify(spec)) return
    if (found) f.plans.splice(f.plans.indexOf(found), 1)
    if (f.plans.length < 20)
      f.plans.push({ spec, origin, age: 0, trial: 0, success: 0, service: 0, wear: 0, reason: '新图样' })
  }
  for (const x of current) enroll(x, t.id)
  if (!current.length && !f.plans.length && w.invent && t.circle?.work) {
    const type = t.history.at(-1)?.attacked ? '修桥' : '抽水'
    enroll(
      {
        name: type === '修桥' ? '梁架' : '风提',
        parts: [
          { item: '木材', n: 2 },
          { item: '金属', n: 1 },
        ],
        process: type === '修桥' ? '锻压' : '封装',
        drive: '风力',
        output: 0,
        uses: [type],
      },
      t.id,
    )
  }
  const ready = f.plans.filter(
    (r) =>
      current.some((x) => x.name === r.spec.name) ||
      (w.invent && (r.origin !== t.id || ['梁架', '风提'].includes(r.spec.name))),
  )
  const pending: Blueprint[] = []
  for (const r of f.plans) r.age++
  if (t.local.workshop !== 'CLOSED' && p.damage < 3) {
    for (const r of ready) {
      if (r.spec.drive && r.service) operate(w, t, r)
      else pending.push(r)
    }
    for (const r of pending.sort((x, y) => y.age - x.age)) {
      const before = r.trial
      r.reason = progress(w, t, r)
      if (before !== r.trial) break
    }
  }
  f.plans = f.plans.filter((r) => r.age <= 24 || r.service > 0 || current.some((x) => x.name === r.spec.name))
  auditFactory(t)
  auditWorkshop(a)
}
export function transferDesigns(w: World) {
  if (!w.contact) return
  const gifts: { to: Tile; from: Tile; plan: Blueprint }[] = []
  for (const t of w.tiles) {
    if (!t.factory || !t.workshop || !has(t, '授艺') || !t.workshop.remaining) continue
    const plan = t.factory.plans.find((p) => p.success >= 2)
    if (!plan) continue
    const peer = t.near
      .map((i) => w.tiles[i])
      .find(
        (x) =>
          x.owner >= 0 &&
          x.plant &&
          x.workshop?.remaining &&
          !hostile(w, t.owner, x.owner) &&
          !closedWall(t, x) &&
          !x.factory?.plans.some((p) => p.spec.name === plan.spec.name),
      )
    if (peer) gifts.push({ to: peer, from: t, plan })
  }
  for (const { from, to, plan } of gifts) {
    const f = (to.factory ??= factory())
    if (
      !from.workshop?.remaining ||
      !to.workshop?.remaining ||
      f.plans.length >= 20 ||
      f.plans.some((p) => p.spec.name === plan.spec.name)
    )
      continue
    if (!spend(from.workshop, 1, {}) || !spend(to.workshop, 1, {})) throw Error('Missing teaching labor')
    f.plans.push({
      origin: plan.origin,
      spec: structuredClone(plan.spec),
      age: 0,
      trial: 0,
      success: 0,
      service: 0,
      wear: 0,
      reason: '待在本地验证',
    })
    emit(w, to, 'industrial', '学到《' + plan.spec.name + '》的图样，尚未取得材料与设备')
  }
}

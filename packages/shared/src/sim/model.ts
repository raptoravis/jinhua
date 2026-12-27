import type { Faith, Workshop } from '../civilization/types.ts'
import type { GuardPlan, Temporary } from './response.ts'
import type { Cohort, Circle, Technique } from './community.ts'
import type { Statute, EdictState, League } from './statutes.ts'
import type { Farm } from './agriculture.ts'
import type { Basin } from './basins.ts'
import type { RotationCrop } from './crops.ts'

export const VERSION = 'm0.4.4'
export const SEASON = 12
export const GENERATION = 60
export const UNIT = 1_000_000
export const q = (x: number) => Math.round(x * UNIT) / UNIT
export const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

// Keyed draws: inserting an unrelated event must not advance a global random stream.
export function draw(seed: number, ...keys: number[]) {
  let x = seed | 0
  for (const key of keys) {
    x = Math.imul(x ^ key, 0x9e3779b1)
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b)
    x ^= x >>> 13
  }
  return (x >>> 0) / 4294967296
}

// Largest remainders, in millionths. Callers supply a stable ordering.
export function split(total: number, weights: number[]) {
  const n = Math.round(total * UNIT),
    w = sum(weights)
  if (!w && n) throw Error('Cannot allocate without recipients')
  const exact = weights.map((x) => (w ? (n * x) / w : 0))
  const out = exact.map(Math.floor)
  const order = out.map((_, i) => i).sort((i, j) => exact[j] - out[j] - (exact[i] - out[i]) || i - j)
  for (let k = 0, left = n - sum(out); k < left; k++) out[order[k]]++
  return out.map((x) => x / UNIT)
}

export const customs = {
  descent: ['MATRILINEAL', 'PATRILINEAL', 'BILATERAL'],
  marriage: ['CUSTOMARY_UNION', 'STANDARD_MONOGAMY', 'MERIT_POLYGAMY'],
  inheritance: ['EQUAL_CHILDREN', 'LEGITIMATE_ELDEST_SON', 'ELDEST_CHILD'],
  scope: ['OPEN', 'STRICT_PURITY'],
  fertility: ['NORMAL', 'WARTIME_RATION'],
} as const
export type Dimension = keyof typeof customs
export const dimensions = Object.keys(customs) as Dimension[]
export type Culture = Record<Dimension, number[]>
export type Custom = { [K in Dimension]: (typeof customs)[K][number] }
export const reactions = ['MUSTER', 'FORTIFY', 'REST', 'RAID', 'BLITZ'] as const
export const contingencies = ['onAttack', 'onHunger', 'onDrought', 'embargo'] as const
export type Reaction = (typeof reactions)[number]
export const doctrines = ['BLITZ', 'RAID', 'SIEGE', 'FORTIFY', 'GUERRILLA', 'SCORCHED'] as const
export const presets = ['DOC_SHOCK_VANGUARD', 'DOC_CITADEL_NETWORK', 'DOC_WAR_GRANARY_TAX'] as const
export type Policy = Partial<
  Custom & {
    code?: Statute[]
    plans?: GuardPlan[]
    cards?: string[]
    onAttack: Reaction
    onHunger: Reaction
    onDrought: Reaction
    embargo: '1' | '2' | '3'
    rate: number
    allocation: number[]
    share: number
    retreat: number
    threshold: number
    training: number
    response: 'CONCILIATE' | 'ENFORCE'
    worship: 'PRIVATE' | 'PUBLIC'
    workshop: 'TRAIN' | 'CLOSED'
    irrigation: 'RAIN' | 'CANAL' | 'POWER'
    cropping: 'MONO' | 'ROTATE' | 'FALLOW' | RotationCrop
    herding: 'GRAZE' | 'STALL' | 'CULL'
    seedTrade: 'OPEN' | 'DOMESTIC' | 'CLOSED'
    waterRule: 'PRIORITY' | 'SHARE' | 'RELEASE'
    breeding: 'SAVE' | 'SELECT' | 'CROSS'
    landPolicy: 'FREEHOLD' | 'EQUAL_USE' | 'COMMON_FIELD'
    taxBase: 'HARVEST' | 'LAND' | 'HEAD'
    taxRate: number
    laborRate: number
    combat: (typeof doctrines)[number]
    women: 'PROTECTED_REAR' | 'LOGISTICS_AUX' | 'EQUAL_COMBAT'
    welfare: 'FAMILY_CARE' | 'RUTHLESS_YOUTH' | 'BENEVOLENT_FULL'
    conquest: 'AUTONOMY' | 'MASSACRE' | 'ENSLAVE' | 'ASSIMILATE_WOMEN'
    preset: (typeof presets)[number]
  }
>
export type Patch = { [K in keyof Policy]?: Policy[K] | 'AUTO' }
export type Vector = { g: number[]; ancestry: number[] }
export type Adult = Vector & {
  f: number
  m: number
  clan: number[]
  e: number
  raised: Custom
  rep?: string
  representatives?: { m?: string; f?: string }
}
export type Child = { rank: number; male: boolean; legitimate: boolean }
export type Family = Vector & {
  enrolled?: string
  mother?: string
  father?: string
  band?: number
  id: string
  count: number
  children: Child[]
  clan: number[]
  law: Custom
}
export type Clause =
  | { op: 'RESERVE_GRAIN'; share: number }
  | { op: 'REMIT_LEVY'; share: number }
  | { op: 'LIGHTEN_SERVICE'; share: number }
  | { op: 'REASSIGN_COMMONS' }
  | (({ op: 'RELEASE_GRAIN'; share: number } | { op: 'CAP_EXPEDITION' | 'CAP_AID'; maxShare: number }) &
      ({ signal: 'ATTACKED_LAST_SEASON' } | { signal: 'FREE_STOCK_BELOW'; ratio: number }))
export type Source = { id: string; clause: Clause }
export type Memory = Source & {
  holder: string
  evidence: 'oral' | 'record'
  age?: number
  via?: { tile: number; owner: number; tick: number }
}
export type Lineage = {
  id: string
  tile: number
  tick: number
  clauses: Clause[]
  parents: string[]
  sponsor?: Bloc
}
export type Transmission = {
  tick: number
  from: number
  to: number
  fromOwner: number
  toOwner: number
  source: string
}
export type Practice = {
  id: string
  clauses: Clause[]
  parents: string[]
  age: number
  duration?: number
  sponsor?: Bloc
  trial?: {
    goal: 'food' | 'defense' | 'hardship'
    before: number
    reviews: number
    hits: number
    breaches: number
    kept: boolean
  }
}
export type Season = {
  need: number
  shortage: number
  supply: number
  ticks: number
  net: number
  sent: number
  attacked: number
  exposed: number
  losses: number
  breaches: number
  deprivation: number
  unpaid: number
}
export const emptySeason = (): Season => ({
  need: 0,
  shortage: 0,
  supply: 0,
  ticks: 0,
  net: 0,
  sent: 0,
  attacked: 0,
  exposed: 0,
  losses: 0,
  breaches: 0,
  deprivation: 0,
  unpaid: 0,
})
export function period() {
  return {
    householdSupply: [0, 0, 0],
    supply: 0,
    child: 0,
    support: 0,
    old: 0,
    fertility: 0,
    training: 0,
    ticks: 0,
  }
}
export function ledger() {
  return {
    born: 0,
    died: 0,
    arrivals: 0,
    departures: 0,
    produced: 0,
    animalFood: 0,
    toSeed: 0,
    consumed: 0,
    incoming: 0,
    outgoing: 0,
    wasted: 0,
  }
}
export type Holding = {
  title: number
  use: number
  stores: number
  due: number
  paid: number
  arrears: number
  supply: number
  harvest: number
  service: number
  gap: number
}
export type Economy = {
  area: number
  commons: number
  households: Holding[]
  works: number
  equalUse: boolean
  taxDiscount: number
  laborDiscount: number
  ledger: {
    civilians: number
    farm: number
    service: number
    civic: number
    ritual: number
    research: number
    husbandry: number
    herding: number
    toSeed: number
    idle: number
    military: number
    publicCrop: number
    assessed: number
    collected: number
    relief: number
    militaryFood: number
  }
  totals: {
    assessed: number
    collected: number
    service: number
    relief: number
    sales: number
    areaSold: number
    feesWaived: number
    workExcused: number
    reassigned: number
    publicCrop: number
  }
}
export type Association = {
  id: string
  foundedAt: number
  expression: 'ANCESTORS' | 'NATURAL_SIGNS' | 'MUTUAL_PROMISE'
  seasons: number
  quiet: number
  donated: number
  labor: number
}
export type SocialEvent = {
  tick: number
  tile: number
  association: string
  kind: 'formation' | 'meeting' | 'donation' | 'dissolution'
  expression?: Association['expression']
  from?: number
  to?: number
  amount?: number
  labor?: number
}
export const blocs = ['FARMERS', 'CLANS', 'OFFICIALS', 'ARMY'] as const
export type Bloc = (typeof blocs)[number]
export type Stage = 'CALM' | 'PETITION' | 'RESIST' | 'REVOLT'
export type Constituency = { grievance: number; influence: number; pressure: number }
export type Politics = {
  stage: Stage
  since: number
  truceUntil: number
  groups: Record<Bloc, Constituency>
  clan: number
  band: number
  backing: number
  control: number
  participants: Bloc[]
  last: PoliticalEvidence
  samples: PoliticalEvidence
  patrol: number
  totals: {
    refusedWork: number
    withheldTax: number
    blockedAid: number
    mutinies: number
    grants: number
    backPay: number
    patrolFood: number
  }
}
export type PoliticalEvidence = {
  ticks: number
  hunger: number
  meanHunger: number
  clanHunger: number
  tax: number
  service: number
  unpaid: number
  armyShortage: number
  mobilization: number
  losses: number
  transfers: number
  aid: number
}
export type Tile = Vector & {
  registry?: import('./registry.ts').Registry
  factory?: import('../civilization/fabrication.ts').Factory
  insulated?: number
  escrow?: number
  escort?: number
  coins?: import('./treasury.ts').Treasury
  plant?: import('../civilization/foundry.ts').Plant
  raided?: number
  census?: number
  special?: Temporary
  cooldowns?: Record<string, number>
  circle?: Circle
  watch?: Circle
  technique?: Technique
  settlers?: Cohort[]
  civic?: EdictState
  responseKey?: string
  politics?: Politics
  economy?: Economy
  association?: Association
  faiths: Faith[]
  workshop?: Workshop
  farm?: Farm
  id: number
  near: number[]
  owner: number
  epoch: number
  biome: string
  temp: number
  wet: number
  disease: number
  ruin: number
  land: number
  yield: number
  f: number
  m: number
  j: number
  o: number
  adults: Adult[]
  families: Family[]
  culture: Culture
  free: number
  reserve: number
  capacity: number
  baseCapacity?: number
  season: Season
  history: Season[]
  period: ReturnType<typeof period>
  book: ReturnType<typeof ledger>
  local: Policy
  goal: Policy
  version: number
  queue: Dispatch[]
  timers: Record<string, number>
  rate: number
  allocation: number[]
  autoRate: number
  autoAllocation: number[]
  friction: number
  cap: number
  aidCap: number
  // Actual changes to a plan, distinct from merely firing a trigger.
  effects: {
    sortiesLimited: number
    held: number
    aidSent: number
    aidWithheld: number
    released: number
    reserved: number
    supplyBlocked: number
  }
  lastAttack: number
  memory: Memory[]
  practice?: Practice
  manual?: Practice
  pending?: Practice
  authority: { grain: boolean; army: boolean }
  siege: Record<number, number>
  occupiedUntil: number
  occupation?: Policy['conquest']
  exposure: number
  garrison?: { m: number; f: number }
  direction?: number
  lastSupply: number
  lastGarrison: number
}
export function resisting(t: Tile, group: Bloc) {
  const p = t.politics
  return !!p && (p.stage === 'RESIST' || p.stage === 'REVOLT') && p.participants.includes(group)
}
export type Dispatch = { due: number; epoch: number; version: number; policy: Policy; manual?: Practice }
export type Faction = {
  id: number
  founder: number | null
  parent: number | null
  foundedAt: number
  capital: number
  policy: Policy
  version: number
  points: number
  overflow: number
  spent: number
  lastOrder: number
  protectedUntil: number
  extinctAt: number
  manuals: Record<number, Practice>
}
export type Event = { tick: number; tile: number; kind: string; detail: string }
export type World = {
  voyages?: import('./shipping.ts').Voyage[]
  rulers?: number[]
  atlas?: { center: number[]; outline: number[][] }[]
  league?: League
  // Hosted worlds track the last confirmed attack by defender and aggressor.
  incursions?: Record<number, Record<number, number>>
  seed: number
  rulesVersion: string
  tick: number
  tiles: Tile[]
  nations: Faction[]
  events: Event[]
  lineage: Lineage[]
  transmissions: Transmission[]
  socialHistory: SocialEvent[]
  civilizationHistory: Event[]
  climate: 'cycle' | 'mild' | 'drought' | 'freeze' | 'plague' | 'quake'
  mutation: boolean
  invent: boolean
  contact: boolean
  society: boolean
  religion: boolean
  technology: boolean
  basins: Basin[]
  seedTrade: boolean
  allowPresets: boolean
  politics: boolean
  serial: number
}
export type Input =
  | { kind: 'policy'; nation: number; patch: Patch }
  | { kind: 'practice'; nation: number; tile: number; clauses: Clause[]; seasons?: number }
  | { kind: 'transfer'; nation: number; from: number; to: number; amount: number }
  | { kind: 'evacuate'; nation: number; from: number; to: number }
  | { kind: 'record' | 'forget'; nation: number; tile: number; holder: string; source: string }
export const population = (t: Tile) => q(t.j + t.f + t.m + t.o)
export const grain = (t: Tile) =>
  q(t.free + t.reserve + (t.escrow ?? 0) + (t.economy?.households.reduce((s, h) => s + h.stores, 0) ?? 0))
export const emit = (w: World, t: Tile, kind: string, detail: string) =>
  w.events.push({ tick: w.tick, tile: t.id, kind, detail })
export function terrain(w: World) {
  if (w.climate !== 'cycle') return w.climate
  return ['mild', 'drought', 'freeze', 'plague', 'quake'][Math.floor((w.tick - 1) / 300) % 5]
}
export function match(g: number[], t: Tile, era: string) {
  const temp = era === 'freeze' ? Math.max(0, t.temp - 0.25) : t.temp
  return Math.exp(-2 * ((g[0] - temp) ** 2 + (g[1] - t.wet) ** 2))
}
export function mean(a: number[], b: number[], ratio = 0.5) {
  return a.map((x, i) => q(x + (b[i] - x) * ratio))
}
export function mix(into: Vector, weight: number, source: Vector, added: number) {
  if (added <= 0) return
  const r = added / (added + weight)
  into.g = mean(into.g, source.g, r)
  into.ancestry = split(1, mean(into.ancestry, source.ancestry, r))
}

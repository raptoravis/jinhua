import { draw, emit, population, q, terrain, GENERATION, SEASON } from './model.ts'
import type { World, Tile, Adult, Family } from './model.ts'
import { portion } from './statutes.ts'
import { delegated, allocateAward } from './treasury.ts'
import { spend } from '../civilization/foundry.ts'

type Person = {
  id: string
  name: string
  birth: number
  band: number
  sex: '女' | '男'
  mother?: string
  father?: string
  legitimate: boolean
  rank: number
  faith?: string
  officeUntil?: number
  settled?: number
  inheritance?: number
  death?: number
  moved?: number
  from?: number
  arrived?: number
}
type Hearing = {
  id: string
  epoch: number
  kind: '税欠' | '授田' | '服役'
  band: number
  at: number
  claim: number
  authority: string
  result?: string
  closed?: number
}
type Stay = { band: number; amount: number; end: number }
export type Registry = {
  people: Person[]
  cases: Hearing[]
  stays: Stay[]
  office?: string
  attendance: number
  registered: number
}
export const registered = (t: Tile) =>
  (t.registry ??= { people: [], cases: [], stays: [], registered: 0, attendance: 0 } as Registry)
const familyNames = '林何李陈赵吴田沈张周陆秦孙王'
const given = '澄安川岭舟秋澜江青衡平泽霖秀山棠松明云禾宜朗岚远望洲知辰'
function initial(w: World, t: Tile, person: Person) {
  const r = registered(t)
  if (r.people.some((x) => x.id === person.id)) return
  const k = r.registered++
  person.name =
    familyNames[(t.id + person.band) % familyNames.length] +
    given[Math.floor(draw(w.seed, k, t.id, 872) * given.length)] +
    given[k % given.length]
  r.people.push(person)
}
export function enroll(t: Tile, w: World) {
  const a = t.workshop,
    r = registered(t)
  if (!a) return
  for (let k = 0; k < portion(t, '编修族谱'); k++) {
    const h = t.families.find((x) => x.count >= 1 && !x.enrolled)
    if (!h || !spend(a, 1, { PAPER: 1, INK: 1 })) break
    h.enrolled = h.id + '@' + t.id
    for (const child of h.children) {
      initial(w, t, {
        name: '',
        id: h.enrolled + ':' + child.rank,
        birth: w.tick - (w.tick % GENERATION),
        sex: child.male ? '男' : '女',
        band: h.band ?? 1,
        rank: child.rank,
        legitimate: child.legitimate,
        mother: h.mother,
        father: h.father,
      })
    }
  }
  for (const p of r.people)
    if (!p.death && p.moved === undefined && p.birth + GENERATION * 9 <= w.tick) p.death = w.tick
  // A bounded register samples existing households. No employee or heir adds to the census.
  if (r.people.length > 144) r.people = r.people.slice(-144)
}

export function identifyHeirs(
  t: Tile,
  w: World,
  batches: { h: Family; survival: number; retention: number }[],
  entrants: Adult[],
) {
  const r = t.registry
  if (!r) return
  for (const [i, batch] of batches.entries()) {
    const { h, survival, retention } = batch
    if (!h.enrolled) continue
    for (const child of h.children) {
      const id = h.enrolled + ':' + child.rank
      const p = r.people.find((x) => x.id === id)
      const variants = entrants.filter((x) => x.rep === id)
      const weight = variants.reduce((s, x) => s + x.m + x.f, 0)
      let selection = draw(w.seed, t.id, w.tick, 1091, i, child.rank) * weight
      const a = variants.find((x) => (selection -= x.m + x.f) < 0)
      for (const group of variants) if (group !== a) delete group.rep
      if (
        !p ||
        !a ||
        draw(w.seed, t.id, w.tick, 908, i, child.rank) > survival * (child.male ? retention : 1)
      ) {
        if (p) p.death = w.tick
        if (a) delete a.rep
        continue
      }
      p.settled = w.tick
      p.inheritance = q(a.e)
      if (!portion(t, '军职世袭')) continue
      if (r.office && (p.mother === r.office || p.father === r.office)) {
        const old = r.people.find((x) => x.id === r.office)
        if (old?.officeUntil && old.officeUntil >= w.tick) {
          r.office = id
          p.officeUntil = old.officeUntil
          delete old.officeUntil
          emit(w, t, 'court', p.name + '接替家中军职，须按实际出勤领饷')
        }
      }
    }
  }
}
// A named adult is one sample of the people already counted in the movement.
export function moveRepresentatives(w: World, a: Tile, b: Tile, arrivals: Adult, retainFaith: boolean) {
  delete arrivals.rep
  delete arrivals.representatives
  const source = a.registry
  if (!source) return
  for (const sex of ['m', 'f'] as const) {
    if (arrivals[sex] < 1) continue
    const group = a.adults.find(
      (x) =>
        x[sex] >= 1 &&
        x.representatives?.[sex] &&
        source.people.some(
          (p) => p.id === x.representatives?.[sex] && p.settled && !p.death && p.moved === undefined,
        ),
    )
    const person = source.people.find((p) => p.id === group?.representatives?.[sex])
    if (!person || !group) continue
    const target = registered(b)
    const copy = { ...person, from: a.id, arrived: w.tick }
    if (source.office === person.id) delete source.office
    delete person.officeUntil
    delete copy.officeUntil
    if (!retainFaith) delete copy.faith
    person.moved = b.id
    for (const x of a.adults) if (x.representatives?.[sex] === person.id) delete x.representatives[sex]
    const prior = target.people.findIndex((p) => p.id === person.id)
    if (prior >= 0) target.people.splice(prior, 1)
    else target.registered++
    target.people.push(copy)
    if (target.people.length > 144) target.people.shift()
    const persons = arrivals.representatives ?? (arrivals.representatives = {})
    persons[sex] = person.id
    emit(w, b, 'court', copy.name + '随迁入户，原籍职务未随人移交')
  }
}
export function deferred(t: Tile, band: number) {
  return t.registry?.stays.filter((c) => c.band === band).reduce((s, c) => s + c.amount, 0) ?? 0
}
export function expireStays(t: Tile, tick: number) {
  if (!t.registry) return
  t.registry.stays = t.registry.stays.filter((c) => c.end >= tick)
}
function hearing(t: Tile, w: World, kind: Hearing['kind'], band: number, claim: number) {
  const r = registered(t)
  if (
    claim < 1 ||
    r.cases.some((x) => x.kind === kind && x.band === band && (!x.closed || x.closed + SEASON * 2 > w.tick))
  )
    return
  r.cases.push({
    id: t.epoch + '.' + w.tick + '.' + kind + band,
    epoch: t.epoch,
    kind,
    band,
    at: w.tick,
    claim,
    authority:
      kind === '服役' && delegated(t, '保甲')
        ? '保甲复核'
        : kind === '税欠' && delegated(t, '行会')
          ? '行会查账'
          : '地方官署',
  })
}
function judge(w: World, t: Tile, h: Hearing) {
  const f = t.coins!,
    home = t.economy!.households[h.band]
  if (h.epoch !== t.epoch) return '辖区易主，移交新官署复核'
  if (h.kind === '税欠') {
    const due = q(Math.min(h.claim, home.arrears - deferred(t, h.band)))
    if (due <= 0) return '欠款已结清'
    const seasons = portion(t, '灾年缓征')
    const tough = terrain(w) !== 'mild' || t.history.at(-1)?.shortage
    if (tough && seasons) {
      registered(t).stays.push({ band: h.band, amount: due, end: w.tick + seasons * SEASON })
      return '准予缓征 ' + Math.round(due) + ' 份粮税，' + seasons + ' 季后恢复追收'
    }
    return '未满足缓征条件，保留原税债'
  }
  if (h.kind === '授田') {
    const owing = Math.min(f.outstanding[h.band], h.claim)
    if (owing <= 0) return '军功已兑现'
    const granted = allocateAward(w, t, h.band, owing, '军功')
    f.outstanding[h.band] -= granted
    return '已交付 ' + granted + ' 亩，未兑部分仍在候补'
  }
  const leave = Math.min(f.leaveDue, Math.floor(h.claim))
  if (leave < 1) return '补休已结清'
  const money = Math.min(leave, f.treasury)
  f.treasury -= money
  f.wallets[h.band] += money
  f.leaveDue -= money
  return '实付代休款 ' + money * f.unit + ' 币，未付继续计入轮休'
}
export function civilSeason(w: World, t: Tile) {
  if (!w.incursions || !t.economy || !t.workshop || !t.coins || t.owner < 0 || !population(t)) return
  if (
    !t.registry &&
    !['开设法庭', '编修族谱', '军职世袭', '登记信众'].some((op) => t.civic?.actions.some((a) => a.op === op))
  )
    return
  const r = registered(t),
    f = t.coins
  enroll(t, w)
  if (portion(t, '登记信众')) {
    const population = r.people.filter((x) => !x.death && x.moved === undefined && !x.faith)
    for (const p of population.slice(0, portion(t, '登记信众'))) {
      let chance = draw(w.seed, t.id, w.tick, p.birth, p.rank, 321)
      const faith = t.faiths.find((x) => (chance -= x.share) < 0)
      if (faith && spend(t.workshop, 1, { PAPER: 1 })) p.faith = faith.id
    }
  }
  if (
    r.office &&
    (!portion(t, '军职世袭') ||
      !r.people.some((x) => x.id === r.office && !x.death && (x.officeUntil ?? 0) >= w.tick))
  )
    delete r.office
  if (!r.office && portion(t, '军职世袭')) {
    const adult = r.people.find((x) => !x.death && x.moved === undefined && x.settled && f.onDuty[x.band] > 0)
    if (adult) {
      r.office = adult.id
      adult.officeUntil = w.tick + GENERATION * portion(t, '军职世袭')
      emit(w, t, 'court', adult.name + '出任守备，任期依原约核算')
    }
  }
  if (r.office) {
    const officer = r.people.find((p) => p.id === r.office)
    if (officer && f.onDuty[officer.band] > 0 && f.treasury > 0) {
      f.treasury--
      f.wallets[officer.band]++
      r.attendance++
    }
  }
  let seats = portion(t, '开设法庭')
  if (!seats) return
  for (const [i, h] of t.economy.households.entries()) {
    hearing(t, w, '税欠', i, q(h.arrears - deferred(t, i)))
    hearing(t, w, '授田', i, f.outstanding[i])
  }
  hearing(t, w, '服役', f.turn, f.leaveDue)
  for (const pending of r.cases.filter((c) => !c.closed)) {
    if (!seats || !spend(t.workshop, 1, { PAPER: 1, INK: 1 })) break
    pending.result = judge(w, t, pending)
    pending.closed = w.tick
    seats--
    emit(
      w,
      t,
      'court',
      pending.authority + ' · 第 ' + (pending.band + 1) + ' 户组' + pending.kind + '案，' + pending.result,
    )
  }
  r.cases = [...r.cases.filter((x) => x.closed).slice(-16), ...r.cases.filter((x) => !x.closed)]
}

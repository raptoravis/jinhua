import { active, effect } from './doctrines.ts'
import { account, succession } from './economy.ts'
import { identifyHeirs } from './registry.ts'
import { clamp, customs, dimensions, draw, emit, match, mean, mix, period, q, split, sum } from './model.ts'
import type { Adult, Child, Culture, Custom, Dimension, Family, Tile, World } from './model.ts'

export function inherit(children: Child[], law: Custom['inheritance']) {
  const sorted = children.slice().sort((a, b) => a.rank - b.rank)
  const heir =
    law === 'ELDEST_CHILD'
      ? sorted[0]
      : law === 'LEGITIMATE_ELDEST_SON'
        ? sorted.find((c) => c.legitimate && c.male)
        : undefined
  return children.map((c) => (heir ? Number(heir === c) * children.length : 1))
}
// A batch can represent many households. Split each (up to three children) into
// mutually exclusive survivor subsets before assigning the inheritance.
export function settle(h: Family, survival: number, maleRetention: number) {
  const children = h.children
  const out: Adult[] = []
  const amounts = children.map(() => [0, 0]) // surviving headcount and weighted claims
  for (let mask = 1; mask < 1 << children.length; mask++) {
    let mass = h.count
    const alive: Child[] = []
    children.forEach((child, i) => {
      const p = survival * (child.male ? maleRetention : 1)
      if (mask & (1 << i)) {
        mass *= p
        alive.push(child)
      } else mass *= 1 - p
    })
    if (mass === 0) continue
    const claims = inherit(alive, h.law.inheritance)
    alive.forEach((child, i) => {
      const slot = amounts[children.indexOf(child)]
      slot[0] += mass
      slot[1] += mass * claims[i]
    })
  }
  children.forEach((child, i) => {
    const [count, claim] = amounts[i]
    if (count > 0)
      out.push({
        ...(h.enrolled ? { rep: h.enrolled + ':' + child.rank } : {}),
        f: child.male ? 0 : count,
        m: child.male ? count : 0,
        e: claim / count,
        g: h.g,
        ancestry: h.ancestry,
        clan: h.clan,
        raised: h.law,
      })
  })
  return out
}
export function affiliation(a: number[], b: number[], law: Custom['descent']) {
  return law === 'MATRILINEAL' ? a : law === 'PATRILINEAL' ? b : split(1, mean(a, b))
}
export function evolve(pi: number[], parents: number[], neighbors: number[]) {
  const p = sum(parents),
    n = sum(neighbors)
  return split(
    1,
    pi.map((x, i) => 0.8 * x + 0.15 * (p ? parents[i] / p : x) + 0.05 * (n ? neighbors[i] / n : x)),
  )
}
export function support(families: Family[], adults: Adult[], budget: number) {
  if (!families.length) return []
  const need = families[0].clan.map((_, k) =>
    sum(families.map((h) => h.clan[k] * h.count * h.children.length)),
  )
  const providers = need.map((n, k) => (n ? sum(adults.map((a) => a.clan[k] * (a.f + a.m) * a.e)) : 0))
  const total = sum(providers)
  return families.map((h) =>
    !total
      ? budget
      : (budget *
          (1 + sum(need) * sum(h.clan.map((p, i) => (need[i] ? (p * providers[i]) / total / need[i] : 0))))) /
        2,
  )
}
function primary(a: number[]) {
  return a.indexOf(Math.max(...a))
}
function choose(xs: number[], r: number) {
  for (let i = 0; i < xs.length; i++) if ((r -= xs[i]) < 0) return i
  return xs.length - 1
}
// Water filling. A household priority can shift a match, never duplicate one.
export function allocate(amount: number, capacity: number[], weights: number[]) {
  const out = capacity.map(() => 0)
  for (let pass = 0; pass <= out.length && amount > 1e-9; pass++) {
    let total = 0
    for (let i = 0; i < out.length; i++) if (out[i] < capacity[i]) total += weights[i]
    if (!total) break
    let paid = 0
    for (let i = 0; i < out.length; i++) {
      const x = Math.min(capacity[i] - out[i], (amount * weights[i]) / total)
      out[i] += x
      paid += x
    }
    amount -= paid
  }
  return out
}
function weights(t: Tile, d: Dimension) {
  const law =
    d === 'marriage' && active(t, 'MERIT_MARRIAGE')
      ? 'MERIT_POLYGAMY'
      : d === 'scope' && active(t, 'PURGE_HERETICS')
        ? 'STRICT_PURITY'
        : t.local[d]
  return law ? customs[d].map((x) => Number(x === law)) : t.culture[d]
}
function rescale(t: Tile) {
  const adults = t.adults
  for (const sex of ['f', 'm'] as const) {
    if (!t[sex]) {
      for (const a of adults) a[sex] = 0
      continue
    }
    if (!adults.some((a) => a[sex] > 0)) {
      adults.push({
        g: t.g,
        ancestry: t.ancestry,
        clan: t.ancestry,
        e: 1,
        raised: {
          marriage: 'STANDARD_MONOGAMY',
          scope: 'OPEN',
          descent: 'BILATERAL',
          fertility: 'NORMAL',
          inheritance: 'EQUAL_CHILDREN',
        },
        f: 0,
        m: 0,
        [sex]: t[sex],
      })
    }
    const ns = split(
      t[sex],
      adults.map((a) => a[sex]),
    )
    adults.forEach((a, i) => (a[sex] = ns[i]))
  }
}
type Pair = {
  mother: Adult
  father: Adult
  marriage: Custom['marriage']
  scope: Custom['scope']
  b: number
  legit: number
}
function births(w: World, t: Tile, climate: string, supply: number, foodBonus: number) {
  const crowd = clamp(1 - (t.f + t.m + t.j + t.o) / (2 * t.land))
  const savings = t.economy?.households.map((h) => h.stores) ?? []
  const stock = sum(savings)
  const priority = (a: Adult) => (1 + a.e) * (stock ? 0.5 + (1.5 * savings[account(a.e)]) / stock : 1)
  const pairs: Pair[] = []
  const byClan = Map.groupBy(t.adults, (a) => primary(a.ancestry))
  const scopes = weights(t, 'scope'),
    marriages = weights(t, 'marriage')
  for (const [s, scope] of customs.scope.entries()) {
    if (!scopes[s]) continue
    for (const group of s ? byClan.values() : [t.adults]) {
      for (const [k, marriage] of customs.marriage.entries()) {
        const fraction = scopes[s] * marriages[k]
        if (!fraction) continue
        const fc = group.map((a) => a.f * fraction),
          mc = group.map((a) => a.m * fraction * [2, 1, 3][k])
        const available = Math.min(sum(fc), sum(mc))
        if (!available) continue
        const fs = allocate(
          available,
          fc,
          group.map((a, i) => fc[i] * priority(a)),
        )
        const ms = allocate(
          available,
          mc,
          group.map((a, i) => mc[i] * priority(a) * (k === 2 ? 0.6 + 0.9 * a.g[3] : 1)),
        )
        // Sample the paternal distribution in compact strata instead of materializing every pair.
        const offset = draw(w.seed, t.id, w.tick, k, s)
        for (let i = 0; i < group.length; i++) {
          if (!fs[i]) continue
          const mother = group[i],
            g = mother.g
          const b = ((fs[i] * 0.4) / (0.5 + g[3]) ** 0.65) * match(g, t, climate) * supply * crowd * foodBonus
          if (!b) continue
          const j = choose(
            ms.map((x) => x / available),
            (offset + i * 0.61803398875) % 1,
          )
          pairs.push({
            mother,
            father: group[j],
            marriage,
            scope,
            b,
            legit: k === 0 ? 0 : k === 1 ? 1 : Math.min(1, mc[j] / 3 / ms[j]),
          })
        }
      }
    }
  }
  const culture = Object.fromEntries(dimensions.map((d) => [d, customs[d].map(() => 0)])) as Culture
  const fertility = weights(t, 'fertility')
  const b = q(sum(pairs.map((p) => p.b)) * (1 - 0.4 * fertility[1]))
  if (!b) return { b, families: [] as Family[], culture }
  const totalBirthWeight = sum(pairs.map((row) => row.b))
  const shares = pairs.map((p) => p.b / totalBirthWeight)
  const families: Family[] = []
  const count = w.tiles.length === 1 && !w.mutation ? 2 : 8
  const offset = draw(w.seed, t.id, w.tick, 671)
  // Mirror the sexes in paired households to preserve the 1:1 birth quota.
  for (let i = 0; i < count; i += 2) {
    const pair = pairs[choose(shares, (i + offset * 2) / count)]
    const { mother, father, scope, marriage } = pair
    const rnd = (k: number) => draw(w.seed, w.tick, t.id, i, k)
    const descent = customs.descent[choose(weights(t, 'descent'), rnd(1))]
    const law: Custom = {
      descent,
      marriage,
      scope,
      inheritance: customs.inheritance[choose(weights(t, 'inheritance'), rnd(2))],
      fertility: rnd(3) < (0.6 * fertility[1]) / (1 - 0.4 * fertility[1]) ? 'WARTIME_RATION' : 'NORMAL',
    }
    const g = mean(mother.g, father.g)
    if (w.mutation)
      for (let k = 0; k < 6; k++) {
        const r = rnd(10 + k)
        g[k] = q(clamp(g[k] + (r < 0.005 ? 0.01 : r > 0.995 ? -0.01 : 0)))
      }
    const clan = affiliation(mother.clan, father.clan, descent)
    const ancestry = split(1, mean(mother.ancestry, father.ancestry))
    const size = 1 + Math.floor(3 * rnd(4))
    for (const d of dimensions)
      for (const parent of [mother, father]) {
        const choices: readonly string[] = customs[d]
        culture[d][choices.indexOf(parent.raised[d])] += b / count
      }
    for (let side = 0; side < 2; side++) {
      const children = Array.from({ length: size }, (_, rank) => ({
        rank,
        male: rnd(30 + rank) < 0.5 !== !!side,
        legitimate: rnd(40 + rank) < pair.legit,
      }))
      families.push({
        ...(mother.representatives?.f ? { mother: mother.representatives.f } : {}),
        ...(father.representatives?.m ? { father: father.representatives.m } : {}),
        id: [t.id, w.tick, i + side].join('.'),
        law,
        children,
        g,
        ancestry,
        clan,
        count: b / count / size,
        band: account(
          descent === 'MATRILINEAL'
            ? mother.e
            : descent === 'PATRILINEAL'
              ? father.e
              : (mother.e + father.e) / 2,
        ),
      })
    }
  }
  return { b, families, culture }
}

// Compact cohorts after settlement; preserve totals and first moments when pooling.
function compact(t: Tile) {
  const bins = new Map<string, Adult>()
  for (const a of t.adults) {
    const weight = a.f + a.m
    if (!weight) continue
    if (a.rep) {
      a.representatives = a.m ? { m: a.rep } : { f: a.rep }
      delete a.rep
    }
    const key = [primary(a.clan), Math.min(2, Math.round(a.e)), a.raised.inheritance].join('/')
    const prev = bins.get(key)
    if (!prev) {
      bins.set(key, a)
      continue
    }
    const u = prev.f + prev.m
    if (a.representatives) prev.representatives = { ...prev.representatives, ...a.representatives }
    const r = weight / (weight + u)
    mix(prev, u, a, weight)
    prev.clan = split(1, mean(prev.clan, a.clan, r))
    prev.e = q(prev.e + (a.e - prev.e) * r)
    if (weight > u) prev.raised = a.raised
    prev.f = q(prev.f + a.f)
    prev.m = q(prev.m + a.m)
  }
  t.adults = Array.from(bins.values())
}

export function reproduce(w: World, t: Tile, climate: string, census: readonly number[]) {
  rescale(t)
  if (t.registry)
    for (const band of t.adults)
      for (const sex of ['m', 'f'] as const) {
        const people = t.registry.people
        if (
          band.representatives?.[sex] &&
          !people.some((p) => p.id === band.representatives![sex] && !p.death && p.moved === undefined)
        )
          delete band.representatives[sex]
      }
  const p = t.period,
    samples = p.ticks || 1
  const s = p.ticks ? p.supply / samples : 1
  const born = births(w, t, climate, s, p.ticks ? p.fertility / samples : 1)
  const inputs = support(t.families, t.adults, p.child / samples)
  const j0 = sum(t.families.map((h) => h.count * h.children.length))
  const batches = t.families.map((h, i) => {
    const household = t.economy && h.band !== undefined && p.ticks ? p.householdSupply[h.band] / p.ticks : s
    const survival = j0
      ? clamp(t.j / j0) *
        clamp((0.84 + 0.24 * inputs[i] + p.support / samples) * household * effect(t, 'child'))
      : 0
    const boys = h.children.filter((c) => c.male).length
    return {
      h,
      survival,
      f: h.count * survival * (h.children.length - boys),
      m: h.count * survival * boys,
      retention: 1,
      fit: match(h.g, t, climate),
    }
  })
  const af = Math.min(t.j, q(sum(batches.map((x) => x.f))))
  const am = Math.min(q(t.j - af), q(sum(batches.map((x) => x.m))))
  const train = q(((0.3 * p.training) / samples) * am)
  let left = train
  const bands = Map.groupBy(batches, (b) => b.fit)
  for (const [_, rows] of [...bands].sort(([x], [y]) => x - y)) {
    if (left <= 0) break
    const total = sum(rows.map((a) => a.m))
    if (!total) continue
    const cut = Math.min(left, total)
    rows.forEach((a) => (a.retention = 1 - cut / total))
    left -= cut
  }
  const entering = batches.flatMap((b) => settle(b.h, b.survival, b.retention))
  identifyHeirs(t, w, batches, entering)
  if (t.economy) succession(t, entering)
  const ageF = q(0.12 * t.f),
    ageM = q(0.12 * t.m),
    old = q((p.old / samples) * t.o)
  const deaths = q(t.j - af - am + train + old)
  t.book.died = q(t.book.died + deaths)
  t.book.born = born.b
  t.o = q(t.o - old + ageF + ageM)
  t.f = q(t.f - ageF + af)
  t.m = q(t.m - ageM + am - train)
  for (const a of t.adults) {
    a.f *= 0.88
    a.m *= 0.88
  }
  t.adults.push(...entering)
  compact(t)
  rescale(t)
  t.j = born.b
  let n = 0
  for (const a of t.adults) {
    mix(t, n, a, a.f + a.m)
    n += a.f + a.m
  }
  for (const h of born.families) {
    const size = h.count * h.children.length
    mix(t, n, h, size)
    n += size
  }
  const out = Object.fromEntries(
    dimensions.map((d) => {
      if (t.local[d]) return [d, t.culture[d]]
      const near = t.culture[d].map((_, i) =>
        sum(
          t.near.map((id) => {
            const a = w.tiles[id]
            return a.culture[d][i] * census[id]
          }),
        ),
      )
      return [d, evolve(t.culture[d], born.culture[d], near)]
    }),
  ) as Culture
  emit(w, t, 'generation', JSON.stringify({ births: t.j, deaths, settled: t.families.length }))
  t.memory = t.memory.filter((m) => m.evidence === 'record' || !t.families.some((h) => h.id === m.holder))
  t.families = born.families
  t.period = period()
  return out
}

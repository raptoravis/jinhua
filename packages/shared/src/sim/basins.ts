import { emit, population, terrain } from './model.ts'
import type { Tile, World } from './model.ts'
import { units } from './livestock.ts'

export type Basin = {
  course: number[]
  flow: number
  intake: number[]
  outlet: number
  totals: { flow: number; intake: number[]; outlet: number }
}

// Four independent headwaters run down the columns of the fixed 4 x 3 map.
export function newBasins(): Basin[] {
  return Array.from({ length: 4 }, (_, i) => ({
    course: [i, i + 4, i + 8],
    flow: 0,
    intake: [0, 0, 0],
    outlet: 0,
    totals: { flow: 0, intake: [0, 0, 0], outlet: 0 },
  }))
}

function demand(t: Tile) {
  if (!population(t) || t.owner < 0) return 0
  const room = t.workshop ? 20 - t.workshop.stock.water : 12 - t.farm!.pond!.stock
  const irrigation = t.local.irrigation === 'RAIN' ? 0 : t.local.irrigation === 'CANAL' ? 1 : 4
  const workshop = t.workshop && t.local.workshop !== 'CLOSED' ? 3 : 0
  return Math.min(room, irrigation + workshop + Number(!!t.farm?.herd && units(t.farm.herd) > 0))
}

export function allocateWater(w: World) {
  if (!w.basins.length) {
    const dry = terrain(w) === 'drought'
    for (const t of w.tiles) {
      if (!t.farm) continue
      const pool = t.workshop,
        pond = t.farm.pond
      if (pool) {
        const added = Math.min(20 - pool.stock.water, Math.max(1, Math.floor(t.wet * (dry ? 5 : 12))))
        pool.stock.water += added
        pool.supplied.water += added
      } else if (pond && !dry) {
        const added = Math.min(2, 12 - pond.stock)
        pond.stock += added
        pond.supplied += added
      }
    }
    return
  }
  for (const r of w.basins) {
    const reaches = r.course.map((i) => w.tiles[i])
    const source = reaches[0]
    const climate = terrain(w)
    const rainfall = climate === 'drought' ? 0.38 : climate === 'freeze' ? 0.65 : 1
    const flow = Math.max(1, Math.round((8 + source.wet * 10) * rainfall))
    r.flow = flow
    r.totals.flow += flow
    let available = flow
    const requests = reaches.map(demand)
    for (const [i, t] of reaches.entries()) {
      const downstream = requests.slice(i + 1).filter((x) => x > 0).length
      const share = Math.ceil(available / (downstream + 1))
      const rule = t.local.waterRule ?? 'SHARE'
      const cap =
        !downstream || rule === 'PRIORITY' ? available : rule === 'RELEASE' ? Math.floor(share / 2) : share
      const amount = Math.min(requests[i], cap)
      if (!Number.isSafeInteger(amount) || amount < 0) throw Error('Invalid river intake')
      r.intake[i] = amount
      r.totals.intake[i] += amount
      available -= amount
      const pool = t.workshop
      if (pool) {
        pool.stock.water += amount
        pool.supplied.water += amount
      } else {
        const pond = t.farm!.pond!
        pond.stock += amount
        pond.supplied += amount
      }
      if (requests[i])
        emit(
          w,
          t,
          'river',
          JSON.stringify({ source: source.id, rule, request: requests[i], amount, remaining: available }),
        )
    }
    r.outlet = available
    r.totals.outlet += available
    if (available < 0 || r.totals.flow !== r.totals.intake.reduce((s, x) => s + x, r.totals.outlet))
      throw Error('Unbalanced basin ' + source.id)
  }
}

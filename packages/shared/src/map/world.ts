import { newPolitics } from '../sim/jurisdiction.ts'
import { continent, type Extent } from './continent.ts'
import { found } from '../sim/economy.ts'
import { newFarm } from '../sim/agriculture.ts'
import { newBasins } from '../sim/basins.ts'
import { newWorkshop } from '../civilization/workshop.ts'
import { VERSION, customs, dimensions, draw, emptySeason, ledger, period, q, split } from '../sim/model.ts'
import type { Tile, World, Custom, Culture, Policy } from '../sim/model.ts'

const habitats = [
  ['river', 0.55, 0.65, 0.4, 6400],
  ['plateau', 0.23, 0.45, 0.3, 5400],
  ['oasis', 0.77, 0.22, 0.47, 4850],
  ['marsh', 0.69, 0.92, 0.75, 6150],
  ['rift', 0.83, 0.34, 0.49, 4930],
  ['bay', 0.54, 0.72, 0.47, 5690],
] as const
// Four columns, three rows. Edges are land routes, never diagonal.
const owners = [0, 0, 1, 1, -1, -1, -1, -1, 2, 2, 3, 3]
const homes = [0, 3, 8, 11]
const base: Custom = {
  descent: 'BILATERAL',
  marriage: 'STANDARD_MONOGAMY',
  inheritance: 'EQUAL_CHILDREN',
  scope: 'OPEN',
  fertility: 'NORMAL',
}
export type Options = {
  extent?: Extent
  seed?: number
  single?: boolean
  scale?: number
  rotation?: number
  climate?: World['climate']
  mutation?: boolean
  invent?: boolean
  contact?: boolean
  society?: boolean
  religion?: boolean
  technology?: boolean
  farming?: boolean
  rural?: boolean
  livestock?: boolean
  crops?: boolean
  basins?: boolean
  seedTrade?: boolean
  allowPresets?: boolean
  protection?: number
  economy?: boolean
  politics?: boolean
  unified?: boolean
}
export function createWorld(opts: Options = {}): World {
  const { seed = 42, single = false, scale = 1, rotation = 0 } = opts
  if (
    !Number.isSafeInteger(seed) ||
    !Number.isSafeInteger(rotation) ||
    rotation < 0 ||
    !Number.isFinite(scale) ||
    scale <= 0 ||
    scale > 10
  )
    throw Error('Invalid world parameters')
  const map = opts.extent && !single ? continent(seed, opts.extent) : undefined
  const count = single ? 1 : (map?.homes.length ?? 4),
    total = single ? 1 : (map?.cells.length ?? 12)
  const policy: Policy = single
    ? { ...base, combat: 'FORTIFY', rate: 0.2, allocation: [0.25, 0.25, 0.25, 0.25] }
    : {}
  const nations = Array.from({ length: count }, (_, id) => ({
    id,
    founder: id,
    parent: null,
    foundedAt: 0,
    capital: (map?.homes ?? homes)[(id + count - (rotation % count)) % count],
    policy: { ...policy },
    version: 0,
    points: 100,
    overflow: 0,
    spent: 0,
    lastOrder: -6,
    protectedUntil: opts.protection ?? (single ? 0 : 60),
    extinctAt: 0,
    manuals: {},
  }))
  const tiles = Array.from({ length: total }, (_, id): Tile => {
    const start = (map?.owners ?? owners)[id]
    const owner = start < 0 ? -1 : (start + rotation) % count
    const [biome, temp, wet, disease, yieldRate] = single
      ? (['river', 0.5, 0.5, 0.5, 6000] as const)
      : habitats[
          map ? Math.floor(draw(seed, id, 812) * habitats.length) : [0, 2, 1, 0, 2, 0, 1, 2, 1, 0, 2, 1][id]
        ]
    const size = scale * (single ? 1 : owner < 0 ? 0.38 : 0.85 + 0.3 * draw(seed, id, 3))
    const j = q(400 * size),
      f = q(1500 * size),
      m = f,
      o = q(1440 * size)
    const culture = Object.fromEntries(
      dimensions.map((d, k) => [
        d,
        split(
          1,
          customs[d].map((v, i) =>
            single ? Number(v === base[d]) : 1 + Math.floor(3 * draw(seed, id, 1, k, i)),
          ),
        ),
      ]),
    ) as Culture
    const g = [temp, wet, disease, 0.5, 0.5, 0.5]
    const ancestry = Array.from({ length: count + (map ? total : 1) }, (_, i) =>
      Number(i === (owner < 0 ? count + (map ? id : 0) : owner)),
    )
    const near =
      map?.cells[id].near ??
      Array.from({ length: total }, (_, i) => i).filter(
        (i) => Math.abs((i % 4) - (id % 4)) + Math.abs(Math.floor(i / 4) - Math.floor(id / 4)) === 1,
      )
    const adults = split(f, single ? [1] : [1, 1, 1]).map((n, i) => {
      const raised = { ...base }
      if (!single)
        for (const [k, d] of dimensions.entries()) {
          const choices = customs[d]
          Object.assign(raised, { [d]: choices[(i + k + id) % choices.length] })
        }
      return { g, ancestry, clan: ancestry, raised, f: n, m: n, e: 1 }
    })
    const families = [
      {
        id: 'origin-' + id,
        count: j / 2,
        law: base,
        clan: ancestry,
        ancestry,
        g,
        children: [
          { rank: 0, male: true, legitimate: true },
          { rank: 1, male: false, legitimate: true },
        ],
      },
    ]
    return {
      id,
      near,
      owner,
      epoch: 0,
      biome,
      temp,
      wet,
      disease,
      ruin: 0,
      land: 7260,
      yield: single ? yieldRate : q(yieldRate * (0.88 + 0.24 * draw(seed, id, 4))),
      g,
      ancestry,
      j,
      f,
      m,
      o,
      adults,
      families,
      culture,
      free: single ? 0 : 10000,
      reserve: 0,
      capacity: 20000,
      season: emptySeason(),
      history: [],
      period: period(),
      book: ledger(),
      local: { ...policy },
      goal: { ...policy },
      version: 0,
      queue: [],
      timers: {},
      rate: 0.2,
      allocation: [0.25, 0.25, 0.25, 0.25],
      autoRate: 0.2,
      autoAllocation: [0.25, 0.25, 0.25, 0.25],
      friction: 0,
      cap: 0.85,
      aidCap: 0.1,
      effects: {
        sortiesLimited: 0,
        held: 0,
        aidSent: 0,
        aidWithheld: 0,
        released: 0,
        reserved: 0,
        supplyBlocked: 0,
      },
      lastAttack: 0,
      memory: [],
      faiths: [],
      authority: { grain: true, army: true },
      siege: {},
      occupiedUntil: 0,
      exposure: 0,
      lastSupply: 1,
      lastGarrison: q(0.2 * m),
    }
  })
  // Start with one administration over the same population and founder vectors.
  if (opts.unified) {
    nations.splice(1)
    for (const t of tiles) t.owner = 0
  }
  const economy = opts.economy ?? !single
  const politics = opts.politics ?? (economy && !single)
  const society = opts.society ?? (economy && !single)
  const religion = opts.religion ?? (economy && !single)
  const technology = opts.technology ?? (economy && !single)
  const farming = opts.farming ?? (economy && !single)
  const rural = opts.rural ?? (farming && !single)
  const livestock = opts.livestock ?? rural
  const crops = opts.crops ?? rural
  const basins = opts.basins ?? (rural && !single)
  const seedTrade = opts.seedTrade ?? (rural && !single)
  if (!farming && (livestock || crops || basins || seedTrade)) throw Error('Rural activities require farming')
  if (single && (basins || seedTrade)) throw Error('Rivers and markets require multiple districts')
  if (farming && !economy) throw Error('Farming requires household accounts')
  if (!economy && (religion || technology)) throw Error('Religion and technology require household accounts')
  if (politics && !economy) throw Error('Politics requires household accounts')
  if (society && !economy) throw Error('Society requires household accounts')
  for (const tile of tiles) {
    if (economy) found(tile)
    if (technology) tile.workshop = newWorkshop(tile)
    if (farming) tile.farm = newFarm(tile, { livestock, crops })
    if (politics) tile.politics = newPolitics()
  }
  return {
    seed,
    ...(map ? { atlas: map.cells.map(({ center, outline }) => ({ center, outline })) } : {}),
    politics,
    rulesVersion: VERSION,
    tick: 0,
    tiles,
    nations,
    events: [],
    lineage: [],
    transmissions: [],
    socialHistory: [],
    civilizationHistory: [],
    serial: 0,
    climate: opts.climate ?? (single ? 'mild' : 'cycle'),
    mutation: opts.mutation ?? !single,
    invent: opts.invent ?? !single,
    contact: opts.contact ?? true,
    society,
    religion,
    technology,
    basins: basins ? (map?.routes ?? newBasins()) : [],
    seedTrade,
    allowPresets: opts.allowPresets ?? false,
  }
}

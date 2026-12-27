import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { parseArgs } from 'node:util'
import { createWorld } from '../src/map/world.ts'
import { digest, simulate } from '../src/sim/engine.ts'
import { population, VERSION } from '../src/sim/model.ts'
import type { World, Input, Event } from '../src/sim/model.ts'
import { accounts, impact, economyCases } from './impact.ts'
import { baseline, compare, frontier } from './cases.ts'
import { summary, decisions } from './experiments.ts'
import { politicalLog, politicsCases } from './politics.ts'
import { fairness } from './fairness.ts'
import { institutions } from './institutions.ts'
import { societyCases } from './society.ts'
import { civilizationCases, civilizationLog } from './civilization.ts'
import { farmingCases } from './farming.ts'
import { ruralCases, ruralTotals } from './rural.ts'

function write(path: string, data: unknown) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
}
function read(path: string) {
  return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
}
function integer(x: string | undefined, base: number, min = 1) {
  const n = x === undefined ? base : Number(x)
  if (!Number.isSafeInteger(n) || n < min) throw Error('无效整数 ' + x)
  return n
}
const { values: v, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    seed: { type: 'string' },
    ticks: { type: 'string' },
    days: { type: 'string' },
    seeds: { type: 'string' },
    out: { type: 'string' },
    save: { type: 'string' },
    resume: { type: 'string' },
    input: { type: 'string' },
    trace: { type: 'string' },
    verify: { type: 'string' },
    interval: { type: 'string' },
    rotation: { type: 'string' },
    events: { type: 'string' },
    json: { type: 'boolean' },
    help: { type: 'boolean' },
    presets: { type: 'boolean' },
    unified: { type: 'boolean' },
    'no-politics': { type: 'boolean' },
    'no-invent': { type: 'boolean' },
    'no-contact': { type: 'boolean' },
    'no-society': { type: 'boolean' },
    'no-religion': { type: 'boolean' },
    'no-technology': { type: 'boolean' },
    'no-farming': { type: 'boolean' },
    'no-rural': { type: 'boolean' },
    'no-livestock': { type: 'boolean' },
    'no-crops': { type: 'boolean' },
    'no-basins': { type: 'boolean' },
    'no-seed-trade': { type: 'boolean' },
    'no-economy': { type: 'boolean' },
  },
})
const command = positionals[0] ?? 'world'
const seed = integer(v.seed, 42, 0)
function report(data: unknown, show: () => void) {
  if (v.out) write(v.out, data)
  if (v.json) console.log(JSON.stringify(data))
  else show()
}
async function main() {
  if (v.help) {
    console.log(
      'pnpm m0 [world|frontier|baseline|compare|fairness|impact|economy|politics|institutions|society|civilization|farming|rural]\n' +
        '  world/frontier  --seed 42 --ticks 600 --save .m0/state.json --resume .m0/state.json\n' +
        '                  --input orders.json --events 10 --trace digests.json --verify digests.json\n' +
        '  impact          --seed 1 --seeds 12 --ticks 6000 [--no-economy]\n' +
        '  economy         --ticks 600 [--out .m0/economy.json]\n' +
        '  politics        --seed 42 --seeds 1 --ticks 1200 --out .m0/politics.json\n' +
        '  institutions    --seed 1 --seeds 4 --ticks 1200\n' +
        '  society         --seed 1 --seeds 4 --ticks 1200\n' +
        '  civilization    --seed 1 --seeds 4 --ticks 1200\n' +
        '  farming         --seed 1 --seeds 4 --ticks 600\n' +
        '  rural           --seed 1 --seeds 4 --ticks 1200\n' +
        '  world           --no-religion --no-technology --no-farming\n' +
        '  world           --no-rural --no-livestock --no-crops --no-basins --no-seed-trade\n' +
        '  world           --unified --no-politics --no-invent --no-economy --no-contact --no-society\n' +
        '  compare         --seed 42 --ticks 600\n' +
        '  fairness        --seed 1 --seeds 30 --days 30 --out .m0/fairness.json\n' +
        '  所有场景支持 --json 和 --out。Tick 数表示本次追加步数。',
    )
    return
  }
  if (command === 'rural') {
    const result = ruralCases(integer(v.seed, 1, 0), integer(v.seeds, 4), integer(v.ticks, 1200))
    report(result, () => console.table(result.means))
    return
  }
  if (command === 'farming') {
    const result = farmingCases(integer(v.seed, 1, 0), integer(v.seeds, 4), integer(v.ticks, 600))
    report(result, () => console.table(result.means))
    return
  }
  if (command === 'civilization') {
    const result = civilizationCases(integer(v.seed, 1, 0), integer(v.seeds, 4), integer(v.ticks, 1200))
    report(result, () => {
      console.table(result.totals)
      console.log('每组种子数', result.seeds, '每场 Tick', result.ticks)
    })
    return
  }
  if (command === 'society') {
    const result = societyCases(integer(v.seed, 1, 0), integer(v.seeds, 4), integer(v.ticks, 1200))
    report(result, () => {
      console.table(result.rows)
      console.log('配对结果', result.totals)
    })
    return
  }
  if (command === 'institutions') {
    const result = institutions(integer(v.seed, 1, 0), integer(v.seeds, 4), integer(v.ticks, 1200))
    report(result, () => {
      console.table(result.rows)
      console.log('配对结果', result.totals)
    })
    return
  }
  if (command === 'politics') {
    const result = politicsCases(seed, integer(v.seeds, 1), integer(v.ticks, 1200), integer(v.events, 10, 0))
    report(result, () => {
      console.table(result.totals)
      console.log('样本数（每个方案）', result.seeds, '每场 Tick', result.ticks)
    })
    return
  }
  if (command === 'impact') {
    const result = impact(
      integer(v.seed, 1, 0),
      integer(v.seeds, 12),
      integer(v.ticks, 6000),
      !v['no-economy'],
      !v['no-politics'] && !v['no-economy'],
    )
    report(result, () => {
      console.table(result.totals)
      console.log(
        '配对数',
        result.seeds,
        '交战或占领序列变化',
        result.warChanged,
        '末期疆域变化',
        result.mapChanged,
      )
    })
    return
  }
  if (command === 'economy') {
    const result = economyCases(seed, integer(v.ticks, 600))
    report(result, () =>
      console.table(
        result.rows.map(
          ({
            climate,
            name,
            people,
            privateGrain,
            treasury,
            landGini,
            wealthGini,
            areaSold,
            arrears,
            service,
          }) => ({
            climate,
            name,
            people,
            privateGrain,
            treasury,
            landGini,
            wealthGini,
            areaSold,
            arrears,
            service,
          }),
        ),
      ),
    )
    return
  }
  if (command === 'baseline') {
    const rows = baseline()
    report(rows, () => console.table(rows))
    if (!rows.every((r) => r.passed)) process.exitCode = 1
    return
  }
  if (command === 'compare') {
    const result = compare(seed, integer(v.ticks, 600))
    report(result, () => console.table(result.means))
    return
  }
  if (command === 'fairness') {
    const out = v.out ?? '.m0/fairness.json'
    const result = await fairness(integer(v.seeds, 30), integer(v.days, 30), out, integer(v.seed, 1))
    if (v.json) console.log(JSON.stringify(result))
    else {
      console.table(result.means)
      console.log('存续率绝对差', result.gaps, '完整记录', out)
    }
    if (!result.passed) process.exitCode = 1
    return
  }
  if (!['world', 'frontier'].includes(command) || positionals.length > 1)
    throw Error('未知场景，请用 --help 查看用法')
  const interval = integer(v.interval, 0, 0)
  const ticks = integer(v.ticks, command === 'world' ? 600 : 49, 0)
  const rural = !v['no-rural'] && !v['no-farming'] && !v['no-economy']
  const initial: World = v.resume
    ? read(v.resume)
    : command === 'frontier'
      ? frontier(seed)
      : createWorld({
          seed,
          unified: v.unified,
          politics: !v['no-politics'] && !v['no-economy'],
          rotation: integer(v.rotation, interval ? (seed - 1 + 4) % 4 : 0, 0),
          allowPresets: v.presets,
          invent: !v['no-invent'],
          contact: !v['no-contact'],
          society: !v['no-society'] && !v['no-economy'],
          religion: !v['no-religion'] && !v['no-economy'],
          technology: !v['no-technology'] && !v['no-economy'],
          farming: !v['no-farming'] && !v['no-economy'],
          livestock: rural && !v['no-livestock'],
          crops: rural && !v['no-crops'],
          basins: rural && !v['no-basins'],
          seedTrade: rural && !v['no-seed-trade'],
          economy: !v['no-economy'],
        })
  const schedule: Record<string, Input[]> = v.input ? read(v.input) : {}
  for (const [k, inputs] of Object.entries(schedule))
    if (!/^[1-9]\d*$/.test(k) || !Array.isArray(inputs)) throw Error('输入须为 Tick 到命令数组的映射')
  const trace: Record<number, string> = {}
  const check = v.verify ? read(v.verify) : undefined
  const events: Event[] = [],
    counts: Record<string, number> = {}
  const max = integer(v.events, command === 'frontier' ? 25 : 8, 0)
  const political = politicalLog(max)
  const civilization = civilizationLog(max)
  let completed = initial.tick
  const state = simulate(
    initial,
    ticks,
    (w) => {
      const list = schedule[w.tick + 1] ?? []
      return interval ? [...decisions(w, interval), ...list] : list
    },
    (w) => {
      if (w.politics) political.observe(w)
      if (w.religion || w.technology) civilization.observe(w)
      for (const event of w.events) {
        counts[event.kind] = (counts[event.kind] ?? 0) + 1
        if (events.length < max) events.push(event)
      }
      if (v.trace || check) {
        const hash = digest(w)
        if (v.trace) trace[w.tick] = hash
        if (check && check[w.tick] !== hash) {
          const difference = {
            seed: initial.seed,
            tick: w.tick,
            expected: check[w.tick] ?? null,
            actual: hash,
          }
          write('.m0/first-difference.json', difference)
          throw Error('首次重放差异 ' + JSON.stringify(difference))
        }
      }
      completed = w.tick
    },
  )
  if (v.save) write(v.save, state)
  if (v.trace) write(v.trace, trace)
  const result = {
    rules: VERSION,
    seed: state.seed,
    from: initial.tick,
    tick: completed,
    digest: digest(state),
    nations: summary(state),
    politics: state.politics ? political.result(state) : undefined,
    civilization: state.religion || state.technology ? civilization.result(state) : undefined,
    tiles: state.tiles.map((t) => ({
      tile: t.id,
      biome: t.biome,
      owner: t.owner,
      people: population(t),
      free: t.free,
      reserve: t.reserve,
      practice: t.practice?.id,
      manual: t.manual?.id,
      association: t.association,
    })),
    accounts: state.tiles.filter((t) => t.economy).map(accounts),
    effects: state.tiles.map((t) => ({ tile: t.id, ...t.effects })),
    farms: state.tiles.filter((t) => t.farm).map((t) => ({ tile: t.id, ...t.farm })),
    basins: state.basins,
    rural: state.tiles[0].farm ? ruralTotals(state) : undefined,
    counts,
    events,
    lineage: state.lineage,
    transmissions: state.transmissions,
    socialHistory: state.socialHistory,
    civilizationHistory: state.civilizationHistory,
  }
  report(result, () => {
    console.log('JINHUA', VERSION, '种子', result.seed, 'Tick', initial.tick, '→', completed)
    console.table(result.nations)
    console.table(result.tiles)
    if (result.politics) {
      console.table(
        result.politics.local.map((p) => ({
          tile: p.tile,
          owner: p.owner,
          stage: p.stage,
          groups: p.participants.join('+'),
          backing: p.backing,
          control: p.control,
        })),
      )
      console.log(
        '本次首次分裂 Tick',
        result.politics.firstSplit,
        '新政权数',
        result.politics.splits,
        '当前存续',
        result.nations.filter((n) => n.survived).length,
      )
      if (result.politics.successions.length)
        console.table(result.politics.successions.map((x) => ({ ...x, districts: x.districts.join(',') })))
    }
    if (result.accounts.length)
      console.table(
        result.accounts.map((x) => ({
          tile: x!.tile,
          privateGrain: x!.privateGrain,
          landGini: x!.landGini,
          wealthGini: x!.wealthGini,
          tax: x!.collected,
          arrears: x!.arrears,
          service: x!.service,
          sold: x!.areaSold,
        })),
      )
    if (result.civilization) {
      const r = result.civilization
      if (state.religion)
        console.log(
          '期末信仰传统数',
          r.active,
          '信众占比',
          r.affiliation,
          '本次施粮',
          r.alms,
          '供品消耗',
          r.consumed,
        )
      if (state.technology)
        console.table(
          r.skills.map((s) => ({
            method: s.method,
            firstTick: s.first?.tick,
            tile: s.first?.tile,
            competent: s.competent,
          })),
        )
    }
    if (result.farms.length)
      console.table(
        state.tiles.map((t) => ({
          tile: t.id,
          cropping: t.farm!.mode,
          coverage: t.farm!.coverage,
          soil: t.farm!.plots.map((p) => p.soil.toFixed(2)).join('/'),
          selections: t.farm!.stats.selections,
          crosses: t.farm!.stats.crosses,
          adopted: t.farm!.stats.adopted,
          rejected: t.farm!.stats.rejected,
          cattle: t.farm!.herd?.cattle.heads,
          sheep: t.farm!.herd?.sheep.heads,
          bought: t.farm!.trade.bought,
          sold: t.farm!.trade.sold,
        })),
      )
    if (state.basins.length)
      console.table(
        state.basins.map((r) => ({
          course: r.course.join(' → '),
          flow: r.flow,
          upper: r.intake[0],
          middle: r.intake[1],
          lower: r.intake[2],
          outlet: r.outlet,
        })),
      )
    console.log('事件统计', counts)
    for (const e of events) console.log('#' + e.tick, '地块', e.tile, e.kind, e.detail)
    console.log('摘要', result.digest)
  })
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})

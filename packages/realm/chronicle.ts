import { createWorld } from '../shared/src/map/world.ts'
import { countersign } from '../shared/src/sim/accord.ts'
import { counsel } from '../shared/src/civilization/academy.ts'
import { step } from '../shared/src/sim/engine.ts'
import { population, terrain, sum, contingencies } from '../shared/src/sim/model.ts'
import type { Input, Policy, Tile, World } from '../shared/src/sim/model.ts'
import { describe, describePatch, names } from './orders.ts'
import { slots } from '../shared/src/sim/policy.ts'
import { embargoUntil } from '../shared/src/sim/seed-market.ts'

import { places, who, items, label, planText } from './laws.ts'
import type { Extent } from '../shared/src/map/continent.ts'
import { treaty, pair } from '../shared/src/sim/statutes.ts'
const land: Record<string, string> = {
  river: '河谷',
  plateau: '高原',
  oasis: '绿洲',
  marsh: '泽国',
  rift: '裂谷',
  bay: '海湾',
}
const era: Record<string, string> = {
  mild: '丰年',
  drought: '旱季',
  freeze: '冰期',
  plague: '大疫',
  quake: '地动',
}
const crops: Record<string, string> = {
  TUBER: '薯种',
  MILLET: '杂粮种',
  RICE: '稻种',
  PULSE: '豆种',
  CEREAL: '谷种',
  FORAGE: '草种',
}
const methods: Record<string, string> = {
  PAPER: '造纸',
  INK: '制墨',
  METAL: '冶炼',
  COMPASS: '指南针',
  QUARRY: '采掘',
  PRINT: '印刷',
  WHEEL: '水轮',
  STEAM: '蒸汽机',
  GENERATOR: '发电',
  COMPUTE: '计算',
}
const changes: Record<string, string> = {
  faithFounded: '民间出现了新的信仰',
  schism: '信众分成了两个流派',
  adopt: '地方沿用了试行的规矩',
  petition: '民众提交请愿',
  resistance: '地方开始抵制政令',
  revolt: '爆发叛乱',
  settled: '民间争端平息',
  refuseSortie: '驻军拒绝出征',
  suppressed: '叛乱被镇压',
  standDown: '预案解除，恢复常备国策',
}
export type Entry = {
  tick: number
  tile: number
  from?: number
  kind: 'diplo' | 'war' | 'trade' | 'policy' | 'life' | 'land'
  line: string
  parties: number[]
  public: boolean
}
type Totals = { battles: number; trades: number; net: number; captured: number; lost: number }
const totals = (): Totals => ({ battles: 0, trades: 0, net: 0, captured: 0, lost: 0 })
export type Realm = {
  honors?: {
    generation: number
    territory: number[]
    population: number[]
    lineage: number[]
    endurance: number[]
  }[]
  world: World
  log: Entry[]
  counts: Totals[]
  census?: { population: number; lineage: number }[]
}
function census(w: World) {
  return w.nations.map((n) => ({
    population: total(
      w.tiles.filter((t) => t.owner === n.id),
      population,
    ),
    lineage: n.founder === null ? 0 : total(w.tiles, (t) => population(t) * (t.ancestry[n.founder!] ?? 0)),
  }))
}

export function begin(seed: number, extent?: Extent): Realm {
  const world = createWorld({ seed, extent })
  world.incursions = {}
  return { world, log: [], counts: world.nations.map(totals), census: census(world) }
}

function reaction(value: string) {
  const [key, action] = value.split(':')
  return describe(key as keyof Policy, action as Policy['onAttack']).label
}
export function advance(previous: Realm, inputs: Input[]): Realm {
  const old = previous.world
  const world = step(old, inputs)
  const { tick, tiles, events } = world
  const log = previous.log.slice()
  const counts = world.nations.map((n) => ({ ...(previous.counts[n.id] ?? totals()) }))
  const perTile = new Set<number>()
  for (const e of events) {
    const { tile, kind, detail } = e
    const before = old.tiles[tile].owner
    const here = places[tile]
    const now = tiles[tile].owner
    function record(
      category: Entry['kind'],
      line: string,
      parties = [before],
      from?: number,
      visible = false,
    ) {
      log.push({ tick, tile, kind: category, line, parties, from, public: visible })
    }
    switch (kind) {
      case 'executePlan':
        record('policy', here + '执行战区预案《' + detail + '》。')
        break
      case 'skipPlan':
        record('policy', here + '暂缓《' + detail + '》，路线、额度或兵力条件不满足。')
        break
      case 'transfer':
      case 'evacuate': {
        const [amount, to] = detail.split(' -> ').map(Number)
        record(
          'policy',
          here +
            '向' +
            places[to] +
            (kind === 'transfer' ? '调粮 ' : '撤民 ') +
            Math.round(amount) +
            (kind === 'transfer' ? ' 份。' : ' 人。'),
        )
        break
      }
      case 'warning':
        record('life', '观测到纪元转折信号，下代可能进入' + era[detail] + '。', [], undefined, true)
        break
      case 'redistribution':
        record('land', here + '山道改向，边界和邻地已重绘。', [], undefined, true)
        break
      case 'industrial':
      case 'court':
      case 'fiscal':
      case 'missed':
        record(kind === 'industrial' ? 'life' : 'policy', here + ' · ' + detail + '。', [now])
        break
      case 'voyage': {
        const v = JSON.parse(detail)
        record(
          'trade',
          places[v.from] +
            '至' +
            places[v.to] +
            '的' +
            items[v.item as keyof typeof items] +
            '船队' +
            v.result +
            '，护卫 ' +
            v.escorts +
            ' 人。',
          [v.buyer, v.seller],
          tile === v.to ? v.from : v.to,
        )
        break
      }
      case 'attrition': {
        const { field, losses, expedition } = JSON.parse(detail)
        record(
          'war',
          here + (expedition ? '出征' + places[field] : '守城') + '，交战减员约 ' + losses + ' 人。',
          [before],
        )
        break
      }
      case 'statute':
        record('policy', here + '启动《' + detail + '》。')
        break
      case 'statuteEnd':
        record('policy', here + '的《' + detail + '》试行期满。')
        break
      case 'warehouse':
        record('policy', here + detail + ' 份粮。')
        break
      case 'organization':
        record('life', here + detail + '。', [now])
        break
      case 'innovation': {
        const { ingredients, origin } = JSON.parse(detail)
        record(
          'life',
          here +
            (origin === tile ? '首创' : '学到来自' + places[origin] + '的') +
            ingredients.map((s: string) => methods[s]).join('与') +
            '组合工艺。',
          [now],
        )
        break
      }
      case 'taught':
      case 'learn':
      case 'faithSpread': {
        const e = JSON.parse(detail)
        if (e.from === undefined || !places[e.from]) break
        const what =
          kind === 'learn' ? '条约片段' : kind === 'taught' ? methods[e.method] + '的线索' : '信仰传统'
        record('life', here + '从' + places[e.from] + '学来' + what + '。', [now], e.from)
        break
      }
      case 'skillLost':
        record('life', here + '的' + methods[JSON.parse(detail).method] + '技艺失传。', [now])
        break
      case 'trial':
        record('life', here + '开始试行一项由当地人提出的新制度。', [now])
        break
      case 'treaty': {
        const { a, b, message, published } = JSON.parse(detail)
        record('diplo', who(a) + '与' + who(b) + ' · ' + message + '。', [a, b], undefined, published)
        break
      }
      case 'redemption':
      case 'swap': {
        const { from, give, take, cost, units, breach } = JSON.parse(detail)
        const origin = tiles[from].owner
        const exchange = kind === 'swap'
        const net = exchange
          ? (give.what === '公粮' ? give.amount : 0) - (take.what === '公粮' ? take.amount : 0)
          : cost
        counts[now].net += net
        counts[origin].net -= net
        if (exchange) {
          counts[now].trades++
          counts[origin].trades++
        }
        const content = exchange
          ? '依约交付' + give.what + give.amount + '份，换回' + take.what + take.amount + '份'
          : breach
            ? '按约赔付 ' + cost + ' 份粮'
            : '付粮 ' + cost + ' 份，赎回 ' + units + ' 枚基准币'
        record('trade', places[from] + '向' + here + content + '。', [now, origin], from)
        break
      }
      case 'goods':
      case 'shipment':
      case 'migration':
      case 'tutoring': {
        const {
          from,
          price,
          quantity,
          item,
          duty,
          tribute,
          amount,
          number,
          declined,
          artisan,
          method,
          coins,
          overseas,
          component,
          exchange,
        } = JSON.parse(detail)
        const origin = tiles[from].owner
        let description = ''
        if (kind === 'goods') {
          description =
            here +
            '向' +
            places[from] +
            '买入 ' +
            quantity +
            ' 份' +
            (component ? item : items[item as keyof typeof items]) +
            '，支付 ' +
            (exchange
              ? exchange.actual + ' 基准币（汇价 ' + exchange.quote + '，折卖方 ' + price + '）'
              : price) +
            (exchange ? '，含税 ' : coins ? ' 基准币，含税 ' : overseas ? ' 粮，海运含税 ' : ' 粮，含税 ') +
            duty +
            '。'
          counts[now].trades++
          counts[origin].trades++
          if (!coins) {
            counts[now].net -= price
            counts[origin].net += price
          }
        } else if (kind === 'shipment')
          description = places[from] + '向' + here + (tribute ? '进贡 ' : '支援 ') + amount + ' 粮。'
        else if (kind === 'tutoring')
          description = places[from] + '向' + here + '传授' + methods[method] + '，仍需复验。'
        else
          description =
            here +
            '接纳来自' +
            places[from] +
            '的 ' +
            number +
            ' 位移民，安置用粮 ' +
            number * 2 +
            (declined ? '，另有 ' + declined + ' 人未宣誓，留在原地' : '') +
            (artisan ? '，工匠带来了' + methods[artisan] : '') +
            '。'
        record(
          kind === 'goods' ? 'trade' : kind === 'migration' ? 'life' : 'diplo',
          description,
          [origin, now],
          from,
        )
        break
      }
      case 'seedTrade': {
        const { from, crop, price, quantity, foreign } = JSON.parse(detail)
        const seller = tiles[from].owner
        if (!foreign) break
        counts[now].trades++
        counts[seller].trades++
        counts[now].net -= price
        counts[seller].net += price
        record(
          'trade',
          who(now) +
            '的' +
            here +
            '用 ' +
            price +
            ' 份公粮，向' +
            who(seller) +
            places[from] +
            '购入 ' +
            quantity +
            ' 份' +
            crops[crop] +
            '。',
          [now, seller],
          from,
        )
        break
      }
      case 'embargoed': {
        const from = Number(detail)
        record(
          'trade',
          here + '与' + places[from] + '的种粮交易因禁运取消，双方未付款。',
          [now, tiles[from].owner],
          from,
        )
        break
      }
      case 'battle': {
        const { from } = JSON.parse(detail) as { from: number[] }
        const attackers = [...new Set(from.map((i: number) => old.tiles[i].owner))]
        for (const id of new Set([before, ...attackers])) if (id >= 0) counts[id].battles++
        const result = events.some((x) => x.kind === 'capture' && x.tile === tile)
          ? '守军失地'
          : events.some((x) => x.kind === 'raid' && x.tile === tile)
            ? '当地遭劫掠'
            : '此役领土未变'
        record(
          'war',
          attackers.map(who).join('、') +
            '进攻' +
            (before < 0 ? '无主的' : who(before) + '的') +
            here +
            '，' +
            result +
            '。',
          [before, ...attackers],
          from[0],
          true,
        )
        break
      }
      case 'capture': {
        const [a, b] = detail.split(' -> ').map(Number)
        counts[b].captured++
        if (a >= 0) counts[a].lost++
        record(
          'land',
          who(b) + '占领' + here + '，此前' + (a < 0 ? '此地无主' : '由' + who(a) + '统治') + '。',
          [a, b],
          undefined,
          true,
        )
        break
      }
      case 'extinct':
        record('land', who(+detail) + '失去最后的立足之地。', [+detail], undefined, true)
        break
      case 'secession': {
        const { id, parent, districts } = JSON.parse(detail)
        record(
          'land',
          districts.map((t: Tile) => places[t.id]).join('、') +
            '脱离' +
            who(parent) +
            '，建立' +
            who(id) +
            '。',
          [id, parent],
          undefined,
          true,
        )
        counts[parent].lost += districts.length
        break
      }
      case 'commit': {
        const order = inputs.find((x) => x.nation === before)
        if (order?.kind === 'policy')
          record(
            'policy',
            '颁布「' +
              describePatch(order.patch)
                .map((x) => x.label)
                .join('、') +
              '」，扣除 ' +
              detail.split('-').at(-1) +
              ' 点执行力。',
          )
        break
      }
      case 'delivered':
        record('policy', here + '收到第 ' + detail + ' 版国策，开始调整。')
        break
      case 'effective': {
        if (perTile.has(tile)) break
        perTile.add(tile)
        const keys = events
          .filter((x) => x.kind === 'effective' && x.tile === tile)
          .map((x) => names[x.detail as keyof Policy])
        record('policy', here + '的' + keys.join('、') + '调整完成。')
        break
      }
      case 'trigger':
        record('policy', here + '触发「' + reaction(detail) + '」。')
        break
      case 'verified':
        record('life', here + '工坊掌握了' + methods[JSON.parse(detail).method] + '。', [now])
        break
      case 'plague':
        if (+detail > 0) record('life', here + '大疫中约 ' + Math.round(+detail) + ' 人死亡。', [now])
        break
      default:
        if (changes[kind]) record('life', here + changes[kind] + '。')
    }
  }
  if (tick % 12 === 0) {
    for (const nation of world.nations) {
      if (nation.extinctAt) continue
      const owned = tiles.filter((t) => t.owner === nation.id)
      const hungry = owned
        .filter((t) => t.history.at(-1)?.shortage)
        .sort((a, b) => b.history.at(-1)!.shortage - a.history.at(-1)!.shortage)
      const worst = hungry[0]
      if (worst && (tick % 60 === 0 || !worst.history.at(-2)?.shortage)) {
        const season = worst.history.at(-1)!
        log.push({
          tick,
          tile: worst.id,
          kind: 'life',
          line:
            places[worst.id] +
            '本季缺粮约 ' +
            numText(season.shortage) +
            ' 份。' +
            (worst.free < 72 ? '公仓余粮不够换一批外来种子。' : '尚有公粮，可查看征役与驻军负担。'),
          parties: [nation.id],
          public: false,
        })
      }
      if (tick % 60 === 0) {
        const current = total(owned, population)
        log.push({
          tick,
          tile: nation.capital,
          kind: 'life',
          line:
            '第 ' +
            tick / 60 +
            ' 代结束。' +
            who(nation.id) +
            '辖 ' +
            owned.length +
            ' 地，人口 ' +
            numText(current) +
            '，可用公粮 ' +
            numText(total(owned, (t) => t.free)) +
            '。',
          parties: [nation.id],
          public: false,
        })
      }
    }
  }
  // Archive streams never feed the simulation. Keep the working set bounded across generations.
  for (const stream of [world.lineage, world.transmissions, world.socialHistory, world.civilizationHistory])
    if (stream.length > 240) stream.splice(0, stream.length - 240)
  const survey = tick % 60 === 0 ? census(world) : previous.census
  let honors = previous.honors
  if (tick % 300 === 0 && survey) {
    const winners = (values: number[]) => {
      const best = Math.max(0, ...values)
      return best ? values.flatMap((v, id) => (v === best ? [id] : [])) : []
    }
    const result = {
      generation: tick / 60,
      territory: winners(world.nations.map((n) => tiles.filter((t) => t.owner === n.id).length)),
      population: winners(survey.map((s) => s.population)),
      lineage: winners(survey.map((s) => s.lineage)),
      endurance: winners(world.nations.map((n) => (n.extinctAt || tick) - n.foundedAt)),
    }
    honors = [...(honors ?? []).slice(-23), result]
    const group = (ids: number[]) => ids.map(who).join('、') || '无'
    log.push({
      tick,
      tile: 0,
      kind: 'land',
      parties: [],
      public: true,
      line:
        '第 ' +
        result.generation +
        ' 代纪元结算 · 疆域 ' +
        group(result.territory) +
        '，人口 ' +
        group(result.population) +
        '，后裔 ' +
        group(result.lineage) +
        '，存续 ' +
        group(result.endurance) +
        '。',
    })
  }
  return {
    world,
    counts,
    log: log.slice(-Math.max(800, log.length - previous.log.length)),
    census: survey,
    ...(honors ? { honors } : {}),
  }
}

const numText = (n: number) => Math.round(n).toLocaleString('zh-CN')
const total = (ts: Tile[], amount: (t: Tile) => number) => Math.round(sum(ts.map(amount)))
const discord: Record<string, string> = { CALM: '安定', PETITION: '请愿', RESIST: '抵制', REVOLT: '叛乱' }
export function view(
  { world: w, counts, log, census: stats, honors }: Realm,
  player: number | null,
  taken: number[],
) {
  const n = player === null ? undefined : w.nations[player]
  const owned = w.tiles.filter((t) => t.owner === player)
  const states = w.nations
    .filter((s) => s.id < (w.atlas ? 8 : 4) || s.id === player || !s.extinctAt)
    .map((s) => ({
      id: s.id,
      name: who(s.id),
      survived: Math.floor(((s.extinctAt || w.tick) - s.foundedAt) / 60),
      ancestry: stats?.length
        ? Math.round(
            ((stats[s.id]?.lineage ?? 0) * 1000) / Math.max(1, sum(stats.map((r) => r.population))),
          ) / 10
        : 0,
      ...stats?.[s.id],
      claimed: taken.includes(s.id),
      capital: s.capital,
      dead: !!s.extinctAt,
      size: w.tiles.filter((t) => t.owner === s.id).length,
      reply: n ? countersign(w, n.id, s.id) : undefined,
      relation: n ? treaty(w, n.id, s.id)?.kind : undefined,
      compact:
        n && w.league?.pacts?.[pair(n.id, s.id)] && !w.league.pacts[pair(n.id, s.id)].ended
          ? w.league.pacts[pair(n.id, s.id)]
          : undefined,
      trust: n ? (w.league?.trust[pair(n.id, s.id)] ?? 0) : 0,
    }))
  const map = w.tiles.map((t) => {
    const core = {
      id: t.id,
      owner: t.owner,
      name: places[t.id],
      biome: land[t.biome],
      near: t.near,
      geometry: w.atlas?.[t.id],
      canFound: !!w.atlas && t.owner < 0 && t.epoch === 0 && population(t) > 100,
      capital: t.owner >= 0 && w.nations[t.owner].capital === t.id,
      moisture: Math.round(t.wet * 100),
      weather: Math.round(t.temp * 100),
      damage: Math.round(t.ruin * 100),
    }
    if (t.owner !== player) return core
    const trend = t.history.slice(-2)
    const bans = [...new Set(t.near.map((i) => w.tiles[i].owner))].filter(
      (i) => i >= 0 && embargoUntil(w, t, i) > w.tick,
    )
    const local = {
      ...t.local,
      ...(t.goal.rate !== undefined ? { rate: t.rate } : {}),
      ...(t.goal.allocation ? { allocation: t.allocation } : {}),
    }
    const applied = (Object.keys(n!.policy) as (keyof Policy)[]).filter(
      (key) => JSON.stringify(local[key]) === JSON.stringify(n!.policy[key]) && t.timers[key] === undefined,
    )
    return {
      ...core,
      applied,
      pop: Math.round(population(t)),
      grain: Math.round(t.free),
      supply: Math.round(t.lastSupply * 100),
      rate: Math.round(t.rate * 100),
      guard: Math.round(t.lastGarrison),
      politics: discord[t.politics?.stage ?? 'CALM'],
      trigger: t.responseKey && reaction(t.responseKey),
      bans: bans.map(who),
      version: t.version,
      waiting: t.queue.length,
      timers: Object.keys(t.timers).map((k) => names[k as keyof Policy]),
      orders: describePatch(local)
        .filter((d) => d.key !== 'code')
        .map((d) => d.label),
      laws: t.civic?.active ?? [],
      institutions:
        t.practice?.clauses.map(
          (c) =>
            ({
              RESERVE_GRAIN: '保留余粮',
              RELEASE_GRAIN: '按需开仓',
              LIGHTEN_SERVICE: '减轻劳役',
              REMIT_LEVY: '减税',
              REASSIGN_COMMONS: '重分公田',
              CAP_EXPEDITION: '限制出征',
              CAP_AID: '限制援粮',
            })[c.op],
        ) ?? [],
      club:
        [t.circle?.kind, t.watch?.kind, t.association ? '互助会' : ''].filter(Boolean).join('、') ||
        undefined,
      faith: t.faiths.map((f) => ({
        name: { NATURAL_SIGNS: '天象崇拜', ANCESTORS: '先祖崇拜', MUTUAL_PROMISE: '盟誓信仰' }[f.symbol],
        share: Math.round(f.share * 100),
        branch: !!f.parent,
      })),
      crafts: t.workshop?.skills.filter((s) => s.successes >= 2).map((s) => methods[s.method]),
      materials: t.workshop
        ? Object.entries(items)
            .filter(([k]) => t.workshop!.stock[k as keyof typeof items] > 0)
            .map(([k, v]) => v + ' ' + t.workshop!.stock[k as keyof typeof items])
        : [],
      invention:
        t.technique &&
        t.technique.ingredients.map((k) => methods[k]).join(' + ') + ' · 复用 ' + t.technique.used + ' 次',
      reserves: Math.round(t.reserve),
      evidence: {
        crops: Math.round(t.book.produced),
        use: Math.round(t.book.consumed),
        arrivals: Math.round(t.book.arrivals),
        departures: Math.round(t.book.departures),
        medical: Math.round(t.disease * 100),
        past: trend.map((h) => ({
          shortage: Math.round(h.shortage),
          attacked: h.attacked,
          need: Math.round(h.need),
        })),
        reason:
          trend.length === 2 && trend.every((h) => h.shortage > 0)
            ? '连续两季有口粮缺口，征役、灾情和运粮都值得核查'
            : trend.at(-1)?.attacked
              ? '上季遇袭，边防压力可能还在持续'
              : '尚无明显异常',
      },
      registry: t.registry
        ? {
            attendance: t.registry.attendance,
            registered: t.registry.registered,
            office: t.registry.people.find((x) => x.id === t.registry?.office)?.name,
            people: t.registry.people
              .slice(-18)
              .reverse()
              .map((p) => ({
                name: p.name,
                sex: p.sex,
                birth: p.birth,
                death: p.death,
                settled: p.settled,
                inheritance: p.inheritance,
                moved: p.moved === undefined ? undefined : places[p.moved],
                from: p.from === undefined ? undefined : places[p.from],
                parents: t
                  .registry!.people.filter((a) => a.id === p.mother || a.id === p.father)
                  .map((a) => a.name),
                faith: t.faiths.find((f) => f.id === p.faith)?.symbol,
              })),
            cases: t.registry.cases.slice(-8).reverse(),
            stays: t.registry.stays,
          }
        : null,
      budget: t.coins
        ? {
            ...t.coins,
            treasury: t.coins.treasury * t.coins.unit,
            wallets: t.coins.wallets.map((x) => x * t.coins!.unit),
          }
        : null,
      works: t.factory
        ? {
            goods: t.factory.inventory.map((m) => ({ name: m.name, count: m.count, quality: m.properties })),
            plans: t.factory.plans.map((p) => ({
              name: p.spec.name,
              from: places[p.origin],
              tries: p.trial,
              proof: p.success,
              reason: p.reason,
              service: p.service,
            })),
            scrap: t.factory.scrap,
          }
        : null,
      industry: t.plant
        ? {
            graduates: t.plant.graduates,
            academy: counsel(t.plant.academy),
            software: t.plant.software,
            chips: t.plant.chips,
            radio: t.plant.radio,
            line: t.plant.line,
            grid: t.plant.grid,
            damage: t.plant.damage,
            energy: t.plant.energy,
            notes: t.plant.notes,
            last: t.plant.last,
            model: t.plant.model
              ? {
                  checks: t.plant.model.checks,
                  hits: t.plant.model.hits,
                  rounds: t.plant.model.training,
                  forecast: t.plant.forecast,
                }
              : null,
            designs: t.plant.designs.map((d) => ({
              name: d.name,
              from: places[d.origin],
              application: d.use,
              materials: d.inputs.map((k) => methods[k]),
              confirmed: d.evidence,
              tried: d.trials,
              wear: d.wear,
              uses: d.uses,
            })),
            observations: t.plant.findings,
            failed: t.plant.failed,
            repairs: t.plant.repairs,
            books: t.plant.books,
          }
        : null,
      moneyHeld: t.escrow ?? 0,
      escorts: t.escort ?? 0,
      deliveries: t.queue.map((d) => ({ version: d.version, due: d.due })),
      households: t.economy?.households.map((h) => ({
        title: Math.round(h.title),
        use: Math.round(h.use),
        food: Math.round(h.stores),
        unpaid: Math.round(h.arrears),
        work: Math.round(h.service),
      })),
      practices: w.lineage
        .filter((l) => l.tile === t.id)
        .slice(-10)
        .map((l) => ({ id: l.id, tick: l.tick, origin: l.parents, methods: l.clauses.map((c) => c.op) })),
      memory: t.memory.slice(-8).map((m) => ({
        id: m.id,
        method: m.clause.op,
        source: m.via && places[m.via.tile],
        evidence: m.evidence,
      })),
      customsShare: Object.fromEntries(
        Object.entries(t.culture).map(([k, values]) => [k, values.map((x) => Math.round(x * 100))]),
      ),
      settlers: t.settlers?.reduce((v, c) => v + c.number, 0) ?? 0,
      customs: Object.fromEntries(
        Object.entries(t.culture).map(([k, values]) => [k, values.indexOf(Math.max(...values))]),
      ),
    }
  })
  const descendants = n
    ? total(w.tiles, (t) => population(t) * (n.founder === null ? 0 : (t.ancestry[n.founder] ?? 0)))
    : 0
  const me = n
    ? {
        id: n.id,
        name: who(n.id),
        capital: n.capital,
        pop: total(owned, population),
        descendants,
        food: total(owned, (t) => t.free),
        points: n.points,
        dead: !!n.extinctAt,
        protection: Math.max(0, n.protectedUntil - w.tick),
        version: n.version,
        cooldown: Math.max(0, n.lastOrder + 6 - w.tick - 1),
        slots: slots(w, n),
        used: contingencies.filter((k) => n.policy[k]).length + (n.policy.plans?.length ?? 0),
        orders: describePatch(n.policy).filter((x) => x.key !== 'code' && x.key !== 'plans'),
        laws: [
          ...(n.policy.code?.map((l) => ({ name: l.name, label: label(l) })) ?? []),
          ...(n.policy.plans?.map((p) => ({ name: p.name, label: planText(p), plan: true })) ?? []),
        ],
        counts: counts[n.id],
      }
    : null
  const visible = log.filter((entry) => entry.public || (n && entry.parties.includes(n.id)))
  return {
    tick: w.tick,
    honors:
      honors?.map((r) => ({
        generation: r.generation,
        territory: r.territory.map(who),
        population: r.population.map(who),
        lineage: r.lineage.map(who),
        endurance: r.endurance.map(who),
      })) ?? [],
    routes: (w.voyages ?? [])
      .filter((v) => v.seller === player || v.buyer === player)
      .map((v) => ({ ...v, product: items[v.item] })),
    extent: w.atlas?.length ?? 12,
    geometryEpoch: w.atlas ? Math.floor((w.tick + 300) / 1500) : 0,
    climate: era[terrain(w) ?? 'mild'],
    states,
    map,
    me,
    events: visible.slice(-90).reverse(),
  }
}

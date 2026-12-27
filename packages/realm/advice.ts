import { materials } from '../shared/src/civilization/fabrication.ts'
import { counsel } from '../shared/src/civilization/academy.ts'
import { portion } from '../shared/src/sim/statutes.ts'
import type { World, Faction, Patch } from '../shared/src/sim/model.ts'
import { places } from './laws.ts'

export function limitations(w: World, n: Faction, patch: Patch) {
  const warnings = new Set<string>()
  const own = w.tiles.filter((t) => t.owner === n.id)
  for (const law of Array.isArray(patch.code) ? patch.code : []) {
    if (n.policy.code?.some((old) => JSON.stringify(law) === JSON.stringify(old))) continue
    const ts = own.filter((t) => law.area === undefined || law.area === t.id)
    for (const a of law.terms.flatMap((t) => t.actions)) {
      if (a.op === '远洋通商' && !ts.some((t) => ['bay', 'river'].includes(t.biome)))
        warnings.add('当前没有可用港口，海运要等到拥有河谷或海湾。')
      if (
        a.op === '远洋通商' &&
        !ts.some((t) => t.workshop?.skills.some((s) => s.method === 'COMPASS' && s.successes >= 2))
      )
        warnings.add('本地尚未掌握指南针。发船还要消耗木料、指南针和人手。')
      if (a.op === '工法') {
        const missing = a.spec.parts.filter(
          (p) =>
            !ts.some((t) =>
              Object.hasOwn(materials, p.item)
                ? (t.workshop?.stock[materials[p.item][0]] ?? 0) >= p.n
                : t.factory?.inventory.some((v) => v.name === p.item && v.count >= p.n),
            ),
        )
        const work = 1 + Math.ceil(a.spec.parts.reduce((s, p) => s + p.n, 0) / 2) + (a.spec.drive ? 2 : 0)
        warnings.add(
          '《' +
            a.spec.name +
            '》每批需 ' +
            work +
            ' 工时，至少两次试成才能投产。' +
            (missing.length ? '现缺' + missing.map((p) => p.item).join('、') + '。' : ''),
        )
      }
      if (a.op === '训练文策模型')
        warnings.add(
          '先用纸记录六季行动。训练和推理各需计算周期，合计至少三份电力，还要有工程人才、器件及软件。',
        )
      if (a.op === '开设法庭') warnings.add('每案用纸墨各一份和一工时。没有人手或纸墨时案件候审。')
      if (a.op === '灾年缓征') warnings.add('需由法庭核实灾情。税债保留在原户组，到期后可追征。')
      if (a.op === '协约' && a.swap)
        warnings.add(
          '双方须对向报价。违约时不交货，一方独自缺货时按实有公粮和收纳余地赔付，最多 ' +
            a.swap.penalty +
            ' 份。',
        )
      if (a.op === '研制') {
        const inputs = a.design.inputs
        if (
          !ts.some((t) =>
            inputs.every((k) => t.workshop?.skills.some((s) => s.method === k && s.successes >= 2)),
          )
        )
          warnings.add('当前没有地区同时掌握该工艺所需的全部技艺。')
      }
      if (a.op === '铸币' && !ts.some((t) => t.workshop?.stock.METAL))
        warnings.add('金属库存不足，铸币需要等待冶炼或进口。')
      if (['折役', '折税', '雇工'].includes(a.op) && !ts.some((t) => t.coins?.minted || t.coins?.incoming))
        warnings.add('现在还没有流通币。可以先铸币，仍须实际雇到人才能补工。')
      if (
        a.op === '训练模型' &&
        !ts.some((t) => t.plant?.chips && t.plant.grid > 1 && t.plant.samples.length >= 10)
      )
        warnings.add('训练还需要十季记录、工程人才、电子器件、计算机、软件和两份电力。')
      if (a.op === '协约') warnings.add('只会先向对方发出约定。对方没有同意前，不获得免税、保护或救济。')
      if (a.op === '守边授田' && !ts.some((t) => t.economy?.commons)) warnings.add('辖区缺少可供分配的公田。')
      if (a.op === '开仓' && !ts.some((t) => t.reserve))
        warnings.add('当地尚无专储，开仓时能放多少取决于之前实际存入的粮。')
      if (a.op === '卖出' && !ts.some((t) => t.workshop?.stock[a.item]))
        warnings.add('仓内无货，报价会保留，等产品入库后才能成交。')
    }
  }
  return [...warnings]
}

// Hints are derived only from the player's current holdings and public observations.
export function considerations(w: World, n: Faction) {
  const owned = w.tiles.filter((t) => t.owner === n.id)
  const ideas: { tile: number; observation: string; proposal: string; tradeoff: string }[] = []
  for (const t of owned) {
    const place = places[t.id]
    const history = t.history.at(-1)
    const need = history?.shortage ?? 0
    const budget = t.coins
    const memo = counsel(t.plant?.academy)?.memo
    if (memo && w.tick - memo.tick < 24)
      ideas.unshift({
        tile: t.id,
        observation: place + '学堂 · 第 ' + memo.tick + ' 步建议「' + memo.word + '」',
        proposal: memo.policy,
        tradeoff: '依据地方施行记录，与当时的' + memo.context + '有关。施行后仍要核对收益与损失。',
      })
    if (need > 1 && !t.local.onHunger)
      ideas.push({
        tile: t.id,
        observation: place + '上季缺粮 ' + Math.round(need) + ' 份。',
        proposal: '缺粮时减兵休养',
        tradeoff: '可以归还部分耕作人手，下一季的守军会减少。',
      })
    if (history?.attacked && !t.local.onAttack)
      ideas.push({
        tile: t.id,
        observation: place + '上季遭到 ' + history.attacked + ' 次进攻。',
        proposal: '遇袭时加强动员',
        tradeoff: '军粮和人手要从生产中抽取。',
      })
    if (budget?.account.missed && !portion(t, '雇工'))
      ideas.push({
        tile: t.id,
        observation: place + '已免役但仍缺 ' + budget.account.missed + ' 个工日。',
        proposal: '雇工4币',
        tradeoff: '雇工会动用实收钱币，遇到抵制也会招不到人。',
      })
    if (t.plant?.damage && !portion(t, '保养设备'))
      ideas.push({
        tile: t.id,
        observation: place + '工场有 ' + t.plant.damage + ' 处损坏。',
        proposal: '保养设备3成',
        tradeoff: '维修会占用金属和工时。',
      })
  }
  return ideas.slice(0, 3)
}

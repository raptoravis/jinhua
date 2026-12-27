import { draw, emit, terrain, clamp, q } from '../sim/model.ts'
import type { World, Tile } from '../sim/model.ts'
import { portion, has } from '../sim/statutes.ts'
import { spend } from './foundry.ts'
import table from './academy-data.json' with { type: 'json' }

// For the finite action grammar, hidden activations of the frozen Qwen decoder
// are computed once. Cities train independent rank-3 residuals on output logits.
// A row selects the situation and the exact prefix already emitted.
type Example = { situation: number; word: string; success: boolean }
export type Academy = {
  examples: Example[]
  examplesSeen: number
  rounds: number
  loss: number
  checks: number
  hits: number
  age: number
  input: number[][]
  output: number[][]
  memo?: { tick: number; word: string; context: string; share: number }
  reason: string
  last?: { situation: number; word: string; stress: number }
}
const templates: Record<string, string> = {
  减税: '减税',
  减役: '免除劳役',
  减兵: '少量常备军',
  开仓: '设立《救荒》：缺粮时开仓五成',
  开市: '开放种粮贸易',
  开渠: '人工引水',
  兴农: '以农立国',
  兴学: '开办学堂1班',
  兴工: '扶持工坊',
  增兵: '遇袭时加强动员',
  增粮: '谷豆轮作',
  固守: '固守本土',
}
const width = table.features[0].length,
  rank = 3
const tokens = table.vocabulary
export function school(seed: number, tile: number): Academy {
  return {
    examples: [],
    examplesSeen: 0,
    rounds: 0,
    loss: 0,
    checks: 0,
    hits: 0,
    age: 0,
    reason: '等待地方记录',
    input: Array.from({ length: rank }, (_, i) =>
      Array.from({ length: width }, (_, k) => q(draw(seed, tile, i, k, 1184) - 0.5)),
    ),
    output: tokens.map(() => Array(rank).fill(0)),
  }
}
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0)
function forward(m: Academy, situation: number, prefix = '') {
  const index = situation * (table.prefix.length + 1) + (prefix ? table.prefix.indexOf(prefix) + 1 : 0)
  const allowed = prefix ? table.labels.filter((w) => w[0] === prefix).map((w) => w[1]) : table.prefix
  const ids = allowed.map((c) => tokens.indexOf(c))
  const x = table.features[index].map((n) => n / 10000)
  const h = m.input.map((r) => dot(r, x))
  const logits = ids.map((id) => table.base[index][id] / 30000 + dot(h, m.output[id]))
  const peak = Math.max(...logits)
  const exps = logits.map((n) => Math.exp(n - peak))
  const z = exps.reduce((a, b) => a + b, 0)
  return { x, h, ids, probs: exps.map((e) => e / z), allowed }
}
export function trainText(m: Academy) {
  let loss = 0,
    total = 0
  for (const sample of m.examples.slice(-18)) {
    for (const i of [0, 1]) {
      const { ids, probs, allowed, x, h } = forward(m, sample.situation, sample.word.slice(0, i))
      const correct = allowed.indexOf(sample.word[i])
      if (correct < 0) throw Error('Unknown classroom token')
      const weight = sample.success ? 1 : 0.12
      loss -= weight * Math.log(Math.max(1e-9, probs[correct]))
      total += weight
      const grad = probs.map((p, k) => weight * (p - Number(k === correct)))
      const back = h.map((_, j) => ids.reduce((s, id, k) => s + grad[k] * m.output[id][j], 0))
      for (const [k, id] of ids.entries())
        m.output[id] = h.map((v, j) => q(clamp(m.output[id][j] - 0.16 * grad[k] * v, -5, 5)))
      for (const [j, row] of m.input.entries())
        m.input[j] = row.map((v, k) => q(clamp(v - 0.16 * back[j] * x[k], -5, 5)))
    }
  }
  m.loss = total ? q(loss / total) : 0
  m.rounds++
  m.age = 0
}
export function decode(m: Academy, situation: number) {
  const first = forward(m, situation)
  const candidates = first.allowed.flatMap((prefix, i) => {
    const next = forward(m, situation, prefix)
    return next.allowed.map((letter, j) => ({ word: prefix + letter, share: first.probs[i] * next.probs[j] }))
  })
  // Only advise about an action that actually occurred in this local archive.
  return candidates
    .filter((c) => m.examples.some((e) => e.word === c.word))
    .sort((a, b) => b.share - a.share)[0]
}
function input(t: Tile, w: World) {
  const history = t.history.at(-1)
  const hunger = !!history?.shortage,
    raid = !!history?.attacked
  const dry = terrain(w) === 'drought' || t.wet < 0.3
  const low = t.free < t.capacity * 0.3
  const trained = t.workshop!.skills.filter((s) => s.successes >= 2).length >= 4
  return +hunger + 2 * Number(raid) + 4 * Number(dry) + 8 * Number(low) + 16 * Number(trained)
}
function actual(t: Tile) {
  const e = t.economy!
  if (t.responseKey?.endsWith(':MUSTER') || has(t, '增兵')) return '增兵'
  if (e.laborDiscount || portion(t, '减役') || t.local.laborRate === 0) return '减役'
  if (e.taxDiscount || portion(t, '减税') || (t.local.taxRate !== undefined && t.local.taxRate < 0.14))
    return '减税'
  if (t.local.combat === 'FORTIFY' || has(t, '固守')) return '固守'
  if (t.local.rate !== undefined && t.local.rate < 0.2) return '减兵'
  if (t.local.seedTrade === 'OPEN') return '开市'
  if (portion(t, '开仓') && t.reserve) return '开仓'
  if (t.farm?.coverage) return '开渠'
  if (t.local.cropping === 'ROTATE') return '增粮'
  if (t.local.workshop === 'TRAIN') return '兴工'
  if (portion(t, '开办学堂')) return '兴学'
  return e.ledger.farm ? '兴农' : undefined
}
export function languageSeason(w: World, t: Tile) {
  const p = t.plant,
    a = t.workshop
  if (!p || !a || !t.economy || !w.incursions || t.owner < 0) return
  const cycles =
    portion(t, '训练文策模型') ||
    (w.invent && w.tick >= 300 && p.graduates >= 3 && p.samples.length >= 10 ? 1 : 0)
  if (!cycles && !p.academy) return
  const m = (p.academy ??= school(w.seed, t.id))
  const situation = input(t, w)
  const stress =
    Number(!!t.history.at(-1)?.shortage) +
    Number(!!t.history.at(-1)?.attacked) +
    Number(t.free < t.capacity * 0.1)
  if (m.last) {
    const { situation: past, word, stress: pressure } = m.last
    if (m.memo?.tick === w.tick - 12) {
      m.checks++
      if (m.memo.word === word) m.hits++
    }
    m.examples = [...m.examples.slice(-47), { situation: past, word, success: stress <= pressure }]
    m.examplesSeen++
    delete m.last
  }
  if (++m.age > 24) {
    delete p.academy
    emit(w, t, 'industrial', '文策模型因停训而失传')
    return
  }
  if (!cycles || t.local.workshop === 'CLOSED') {
    m.reason = '学堂停训'
    return
  }
  const action = actual(t)
  if (action && spend(a, 1, { PAPER: 1 })) {
    m.last = { situation, word: action, stress }
  }
  if (m.examples.length < 6) {
    m.reason = '至少需要六季有纸本记录的地方行动'
    return
  }
  if (
    p.damage >= 3 ||
    p.graduates < 2 ||
    p.software < 1 ||
    p.chips < 1 ||
    !a.skills.some((s) => s.method === 'COMPUTE' && s.successes >= 2)
  ) {
    m.reason = '缺少计算设备、软件、器件、人才，或设备待修'
    return
  }
  const prior = m.rounds
  for (let i = 0; i < cycles; i++) {
    if (p.grid < 2 || !p.chips || !p.software || !spend(a, 2, { COMPUTE: 1 })) break
    p.grid -= 2
    p.energy.spent += 2
    trainText(m)
    if (m.rounds % 4 === 0) {
      p.chips--
      p.software--
    }
  }
  if (m.rounds === prior) {
    m.reason = '电力、工时或计算周期不足'
    return
  }
  if (prior === 0) emit(w, t, 'industrial', '文策学堂首次依据本地记录完成语言模型适配')
  if (!p.grid || !p.software || !p.chips || !spend(a, 1, { COMPUTE: 1 })) {
    m.reason = '已训练，本季无推理余量'
    return
  }
  p.grid--
  p.energy.spent++
  const tip = decode(m, situation)
  if (!tip) {
    m.reason = '本地没有可用的先例'
    return
  }
  m.reason = '本季已推理'
  if (m.memo?.word !== tip.word)
    emit(w, t, 'industrial', '学堂据地方先例建议「' + tip.word + '」，可从地方簿册拟成国策')
  m.memo = { tick: w.tick, word: tip.word, context: table.contexts[situation], share: q(tip.share) }
}
export function counsel(m?: Academy) {
  if (!m) return
  return {
    model: table.model,
    examples: m.examples.length,
    rounds: m.rounds,
    loss: m.loss,
    checks: m.checks,
    hits: m.hits,
    reason: m.reason,
    memo: m.memo ? { ...m.memo, policy: templates[m.memo.word] } : undefined,
  }
}

import type { Tile } from './model.ts'
type Stat =
  | 'attack'
  | 'defend'
  | 'loss'
  | 'food'
  | 'army'
  | 'produce'
  | 'birth'
  | 'escort'
  | 'fidelity'
  | 'raid'
  | 'attrition'
  | 'train'
  | 'child'
  | 'morale'
  | 'shock'
  | 'damage'
  | 'plague'
  | 'influx'
type Card = { title: string; desc: string; stats: Partial<Record<Stat, number>> }
export const cards: Record<string, Card> = {
  RAID_HARVEST: {
    title: '以战养战',
    desc: '掠粮提高六成，进攻减弱，战损增加。',
    stats: { raid: 1.6, attack: 0.75, loss: 1.2 },
  },
  SHOCK_VANGUARD: {
    title: '敢死先锋',
    desc: '进攻战力提高32%，出征部队损失增加35%。',
    stats: { attack: 1.32, shock: 1.35 },
  },
  BIOLOGICAL_SIEGE: {
    title: '围城绝粮',
    desc: '围城加重双方疫病压力，军粮需求增加18%。',
    stats: { army: 1.18 },
  },
  NIGHT_GUERRILLA: {
    title: '昼伏夜出',
    desc: '行军环境减员降低35%，攻坚战力下降25%。',
    stats: { attrition: 0.65, defend: 1.1, attack: 0.75 },
  },
  IRON_PHALANX: {
    title: '重盾缓进',
    desc: '攻防提高18%，战损降低，耗粮增加20%，掠粮减少。',
    stats: { attack: 1.18, defend: 1.18, loss: 0.8, food: 1.2, raid: 0.65 },
  },
  DECISIVE_CRUSH: {
    title: '焚舟决战',
    desc: '进攻提高26%，出征折损增加45%。',
    stats: { attack: 1.26, shock: 1.45 },
  },
  SPARTAN_CULL: {
    title: '斯巴达血训',
    desc: '提高训练筛选，新兵承担严苛淘汰。',
    stats: { train: 1, attack: 1.12 },
  },
  SHIELD_MAIDENS: {
    title: '巾帼卫国',
    desc: '增加女性参战与守土战力，战损波及下一代。',
    stats: { defend: 1.25 },
  },
  VETERAN_CADRE: {
    title: '百战老兵',
    desc: '提高守军战力与传令保真度，军粮增加16%。',
    stats: { defend: 1.15, fidelity: 1.15, army: 1.16 },
  },
  PENAL_LEGION: {
    title: '囚徒死士',
    desc: '减少军队损失，士气下降，战火损毁增加。',
    stats: { loss: 0.78, morale: 0.85, damage: 1.3 },
  },
  STRICT_DRILL: {
    title: '连坐军法',
    desc: '增强调度，出兵战损下降，生育减少10%。',
    stats: { fidelity: 1.18, loss: 0.94, birth: 0.9 },
  },
  DUEL_PROMOTION: {
    title: '军营角斗',
    desc: '军训选拔损失增加，增强出征战力。',
    stats: { train: 0.73, attack: 1.15 },
  },
  MERIT_MARRIAGE: { title: '军功配婚', desc: '新家户按军功配婚，军中士气降低8%。', stats: { morale: 0.92 } },
  EXILE_ELDERLY: {
    title: '弃老实边',
    desc: '粮食优先给幼代，削减老年口粮，士气下降12%。',
    stats: { morale: 0.88, child: 1.08 },
  },
  MATERNAL_SANCTUARY: {
    title: '腹地育婴',
    desc: '生育和幼代留存增加，进攻与动员下降。',
    stats: { child: 1.08, birth: 1.1, attack: 0.85 },
  },
  WAR_GRANARY_TAX: {
    title: '重税征粮',
    desc: '粮产提高24%，出生减少18%。',
    stats: { produce: 1.24, birth: 0.82 },
  },
  BENEVOLENT_RELIEF: {
    title: '开仓放粮',
    desc: '提高士气28%和幼代留存10%，民食增加25%。',
    stats: { morale: 1.28, child: 1.1, food: 1.25 },
  },
  ASCETIC_RATION: {
    title: '节食苦行',
    desc: '口粮需求降低18%，进攻降低10%。',
    stats: { food: 0.82, attack: 0.9 },
  },
  SCORCHED_EARTH: {
    title: '坚壁清野',
    desc: '守军撤粮抗敌，战区受损更重。',
    stats: { defend: 1.16, damage: 2 },
  },
  GRANARY_VAULT: {
    title: '深挖洞广积粮',
    desc: '仓容提高75%，进攻降低15%。撤销后超额存粮只能消耗。',
    stats: { attack: 0.85 },
  },
  QUARANTINE_WALL: {
    title: '封城检疫',
    desc: '大疫损失缓和35%，对外接触与援粮减少。',
    stats: { plague: 0.65, escort: 0.82 },
  },
  CITADEL_NETWORK: {
    title: '坞堡林立',
    desc: '防守提高30%，粮产降低14%。',
    stats: { defend: 1.3, produce: 0.86 },
  },
  WINTER_FORAGE: { title: '窖藏耐寒', desc: '冰期减员降低30%并增强防守，丰年生产减少8%。', stats: {} },
  FIRE_MOAT: {
    title: '火攻壕沟',
    desc: '迎击劫掠与闪击时防守提高25%，进攻降低15%。',
    stats: { attack: 0.85 },
  },
  COLONIAL_SETTLE: { title: '军屯实边', desc: '新占地环境减员降低32%，后方产出减少8%。', stats: {} },
  BORDER_MARSHAL: {
    title: '边疆节度',
    desc: '远疆增强防御但降低中央号令效力。',
    stats: { fidelity: 0.91, defend: 1.18 },
  },
  IMPERIAL_POST: {
    title: '驿道直辖',
    desc: '提高政令保真度25%，总体口粮增加15%。',
    stats: { fidelity: 1.25, food: 1.15 },
  },
  NOMAD_MIGRATION: {
    title: '逐水草而居',
    desc: '减轻土地荒废影响，固定防守降低22%。',
    stats: { defend: 0.78 },
  },
  IRRIGATION_CANALS: {
    title: '精耕细作',
    desc: '和平水乡提高粮产32%，战火造成双倍损毁。',
    stats: { damage: 2 },
  },
  FRONTIER_WALL: { title: '万里边墙', desc: '阻断跨境交易和传授，防守提高22%。', stats: { defend: 1.22 } },
  BLOOD_INTEGRATION: {
    title: '胡汉混居',
    desc: '接纳更多迁入者，磨合期士气下降6%。',
    stats: { influx: 1.45, morale: 0.94 },
  },
  PURGE_HERETICS: {
    title: '闭境宗法',
    desc: '限制入境与跨族婚配，提高号令效力20%。',
    stats: { fidelity: 1.2, influx: 0 },
  },
  TRIBUTE_BRIDES: {
    title: '和亲纳贡',
    desc: '扩大移民接纳规模，口粮支出增加10%。',
    stats: { influx: 1.35, food: 1.1 },
  },
  MERCENARY_OUTCASTS: {
    title: '广纳流亡',
    desc: '接纳流民，提高进攻，军粮和调度成本上升。',
    stats: { influx: 1.5, attack: 1.12, army: 1.1, fidelity: 0.88 },
  },
  PLAGUE_HARDENING: {
    title: '瘴乡历练',
    desc: '大疫损失缓和，行军减员增加18%，出生减少8%。',
    stats: { plague: 0.78, attrition: 1.18, birth: 0.92 },
  },
  SCAVENGER_CONQUEST: {
    title: '掠地留荒',
    desc: '改用焦土战法，增加破坏，放弃攻占。',
    stats: { attack: 1.1 },
  },
}
export function active(t: Tile, key: string) {
  return !!t.local.cards?.includes(key)
}
export function effect(t: Tile, key: Stat) {
  let value = 1
  for (const id of t.local.cards ?? [])
    if (key === 'train') value = Math.max(value, (cards[id]?.stats.train ?? 0) + 1)
    else value *= cards[id]?.stats[key] ?? 1
  return value
}
export function closedWall(a: Tile, b: Tile) {
  return a.owner !== b.owner && (active(a, 'FRONTIER_WALL') || active(b, 'FRONTIER_WALL'))
}
export function foodFactor(t: Tile, climate: string) {
  let factor = effect(t, 'produce')
  if (active(t, 'WINTER_FORAGE') && climate === 'mild') factor *= 0.92
  if (active(t, 'IRRIGATION_CANALS') && t.wet > 0.5 && !t.history.at(-1)?.attacked) factor *= 1.32
  if (active(t, 'COLONIAL_SETTLE') && !t.epoch) factor *= 0.92
  return factor
}

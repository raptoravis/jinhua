import type { Action, Good, Predicate, Statute, Overture } from '../shared/src/sim/statutes.ts'
import type { Faction, World } from '../shared/src/sim/model.ts'
import { overtures, validCode } from '../shared/src/sim/statutes.ts'
import { cards } from '../shared/src/sim/doctrines.ts'
import { treatyWords, agreements, cargo, type Shipment, type Terms } from '../shared/src/sim/accord.ts'

const bases = ['临川', '沙陵', '雁门', '云津', '鸣沙', '望江', '雪岭', '柳泉', '岐山', '丰泽', '月泉', '苍关']
const roots = '青白元海北赤丹泾新澄紫云武安龙星石南宁青瑞如东西扬'
const suffix = '陵郡安州浦阳谷县口川江'
export const places = [
  ...bases,
  ...Array.from({ length: 108 }, (_, i) => roots[Math.floor(i / suffix.length)] + suffix[i % suffix.length]),
]
export const flags = [
  '越',
  '燕',
  '蜀',
  '秦',
  '齐',
  '晋',
  '楚',
  '梁',
  '韩',
  '吴',
  '宋',
  '赵',
  '夏',
  '唐',
  '鲁',
  '魏',
]
export const who = (id: number) => (id < 0 ? '无主地' : flags[id] ? flags[id] + '国' : '新邦' + id)
export const items: Record<Good, string> = {
  wood: '木材',
  ore: '矿石',
  PAPER: '纸张',
  INK: '墨',
  METAL: '金属',
  COMPASS: '指南针',
  QUARRY: '采掘工具',
  PRINT: '印刷器',
  WHEEL: '水轮',
  STEAM: '蒸汽机',
  GENERATOR: '发电机',
  COMPUTE: '计算机',
}

export const blueprints = [
  '设立《守望法》：缺粮且遭袭时开仓五成并停止出征；丰年时储粮两成',
  '试行3季《荒年令》：公粮低于三成时减税五成并赈济百姓',
  '接纳难民，难民免税3代，难民服役5年，优先引进工匠，允许保留信仰',
  '推广保甲，扶持行会，鼓励传授技术',
  '每份8粮卖出木材，关税10%',
  '每份12粮买入木材，每份20粮卖出矿石',
]
import { extensions, extended } from '../shared/src/sim/extensions.ts'
import type { Application } from '../shared/src/civilization/foundry.ts'
import { methods, type Method } from '../shared/src/civilization/types.ts'
export const modules = [
  [
    '民政与法度',
    '开设法庭2席，灾年缓征2季，编修族谱3户',
    '登记信众2册，军职世袭2代，轮值3番',
    '铸币2批，接受外币30%，汇率浮动20%',
  ],
  [
    '造物与零件',
    '制法《铜丝》：金属2份+木材1份经锻压产出2份',
    '制法《绕组》：铜丝2份+纸张1份经绕制产出2份',
    '造器《风电机》：绕组1份+金属1份，以风力驱动发电',
    '造器《引水车》：木材2份+金属1份，以风力驱动抽水和修桥',
    '每份8粮卖出《铜丝》',
    '每份10粮买入《铜丝》',
  ],
  [
    '钱粮与税役',
    '铸币1批，折役2币，雇工4币，折税1币，分期2次',
    '设立《免役钱》：无战事时折役2币并雇工4币；旱季时减役五成',
    '改币2倍，接受外币30%',
  ],
  [
    '守边与授田',
    '轮值3番，军功授田8亩，守边授田30亩，女嗣承田3季',
    '设立《换防令》：第1至2季固守；第3至4季劫掠',
    '推广保甲，授权保甲6季，互保10%',
  ],
  [
    '工坊与学堂',
    '扶持工坊，开办学堂2班，资助研究3成，发行手册1份',
    '设立《工艺所》：开办学堂1班并保养设备3成；无战事时资助研究4成',
    '扶持行会，授权行会5季，行会会费10%',
  ],
  [
    '发明与模型',
    '研制《江轮》：水轮+金属用于抽水',
    '研制《传声台》：指南针+印刷器用于传讯',
    '建设电网2级，调查灾情2组，训练模型2轮',
    '开办学堂2班，建设电网2级，训练文策模型1轮',
    '炼丹试验1次，祈雨仪式1次',
  ],
  [
    '海运与条约',
    '远洋通商2船，商队护航20%，每份8粮卖出矿石',
    '远洋通商1船，每份12粮买入矿石，保障航运3季',
    '海上封锁20%，保障航运3季',
  ],
]
const readings: Record<string, string> = {
  井田制: '公田共耕',
  两税法: '分期2次，按田征税',
  一条鞭法: '折税1币，折役2币，雇工4币',
  盾牌钱: '折役2币，雇工4币',
  府兵制: '轮值3番，守边授田20亩',
  八旗制: '轮值8番，军功授田5亩',
  军功制: '军功授田8亩',
  兴办教育: '开办学堂1班',
  普及教育: '开办学堂2班',
  发展工业: '扶持工坊，资助研究3成',
  训练大模型: '训练模型1轮',
  引进先进技术: '鼓励传授技术，优先引进工匠',
  鼓励科研: '资助研究3成',
  建设发电站: '建设电网1级',
  发展海运: '远洋通商1船',
  鼓励远洋贸易: '远洋通商2船',
  护航商船: '商队护航20%',
  征收货币税: '折税1币',
  印刷技术手册: '发行手册1份',
  铸造货币: '铸币1批',
  货币结算: '接受外币30%',
}
const simplify = (s: string) => readings[s.replace(/^(?:实行|引入|采取|建立|试行|推行)/, '')] ?? s
function extra(s: string): Action | undefined {
  const quantity = s.match(/^(.+?)(?:按|为|每季|每工日)?(\d+|[一二两三四五六七八九十])(.+)$/)
  if (quantity && extended(quantity[1])) {
    const [unit] = extensions[quantity[1]]
    if (unit === quantity[3]) return { op: quantity[1], value: number(quantity[2]) }
  }
  const labor = s.match(/^(?:允许)?(?:每工日按|以每工日|每工日)(\d+)币(折役|雇工|缴钱代役|雇人)$/)
  if (labor) return { op: ['雇工', '雇人'].includes(labor[2]) ? '雇工' : '折役', value: +labor[1] }
  const redemption = s.match(
    /^(?:让本国的每个役工都能|允许(?:每个)?(?:役工|农户)?|每户)?(?:缴纳|交|缴|用)(\d+)币(?:抵|免掉|冲销)(?:一天劳役|一个工日|1工日)$/,
  )
  if (redemption) return { op: '折役', value: +redemption[1] }
  const hiring = s.match(/^(?:按|用|出|官府出|每工日付)(\d+)币(?:雇一人|雇一工日|招募一个工日)$/)
  if (hiring) return { op: '雇工', value: +hiring[1] }
  const mint = s.match(/^每(?:枚|份)?旧币换(\d+)新币$/)
  if (mint) return { op: '改币', value: +mint[1] }
  const until = s.match(/^守满(\d+|[一二两三四五六七八九十])季后?(?:可以|可)?传给(女儿|子女)$/)
  if (until) return { op: until[2] === '女儿' ? '女嗣承田' : '世袭', value: number(until[1]) }
  const area = s.match(/^守边(?:者|户)?(?:可得|获授|借用)(\d+)亩(?:公田|荒田)?$/)
  if (area) return { op: '守边授田', value: +area[1] }
}
function prototype(s: string): Action | undefined {
  const m = s.match(/^研制《([^》]+)》:(.+)用于(抽水|修造|传讯|运算|采掘)$/)
  if (!m) return
  const inputs = m[2].split(/[+和与]/).map((name) => methods.find((k) => items[k] === name))
  if (inputs.some((i) => !i)) return
  return { op: '研制', design: { name: m[1], inputs: inputs as Method[], use: m[3] as Application } }
}
const cn = '零一二三四五六七八九十'
const number = (x: string) => (/^\d+$/.test(x) ? Number(x) : cn.indexOf(x.replace('两', '二')))
const portion = (x: string) =>
  x === '一半' || x === '半数' ? 50 : number(x.slice(0, -1)) * (x.endsWith('成') ? 10 : 1)
const amount = String.raw`(\d{1,3}%|[一二两三四五六七八九十1-9]成|一半|半数)`
const splitActions = /以及|并且|随后|同时|并|再|和(?=减|停|开|增|安|留|赈)/
const common: Record<string, Action['op']> = {
  固守: '固守',
  固守本土: '固守',
  停止出征: '固守',
  停止远征: '固守',
  只守不攻: '固守',
  不出兵: '固守',
  休战: '固守',
  增兵: '增兵',
  增加征兵: '增兵',
  加强动员: '增兵',
  全民动员: '增兵',
  主动劫掠: '劫掠',
  劫掠: '劫掠',
  闭市: '闭市',
  禁止交易: '闭市',
  停止贸易: '闭市',
  赈济百姓: '安民',
  救济贫户: '安民',
  赈灾: '安民',
  停止外援: '停援',
  停援: '停援',
  接纳难民: '接纳',
  允许外国难民定居: '接纳',
  允许难民定居: '接纳',
  接纳流民: '接纳',
  优先接纳逃亡人口: '接纳',
  拒绝难民: '拒入',
  关闭边界: '拒入',
  鼓励传授技术: '授艺',
  推广保甲: '保甲',
  实行保甲制: '保甲',
  建立保甲: '保甲',
  扶持行会: '行会',
  建立行会: '行会',
  允许保留信仰: '护教',
  允许保留原有宗教: '护教',
  只要宣誓效忠国家: '宣誓',
  要求宣誓效忠: '宣誓',
  难民宣誓效忠: '宣誓',
  允许他们保留自己的信仰: '护教',
  优先引进工匠: '募匠',
  优先引进掌握先进技术的工匠: '募匠',
}
const triggers: Record<string, Predicate['test']> = {
  丰年: '丰年',
  丰季: '丰年',
  干旱: '旱季',
  旱季: '旱季',
  旱灾: '旱季',
  冰期: '冰期',
  大疫: '大疫',
  地动: '地动',
  缺粮: '缺粮',
  粮荒: '缺粮',
  遭袭: '遭袭',
  遇袭: '遭袭',
  受袭: '遭袭',
  遭受入侵: '遭袭',
  民变: '民变',
  无战事: '无战事',
  和平: '无战事',
}
function predicate(s: string): Predicate | undefined {
  const word = s.replace(/^(?:上季|当地|本地)/, '')
  if (Object.hasOwn(triggers, word)) return { test: triggers[word] }
  const stock = word.match(
    new RegExp('^(?:可用)?(?:公粮|存粮|库存|粮食|仓粮)(低于|不足|达到|不少于)(?:仓容)?' + amount + '$'),
  )
  if (stock) return { test: ['低于', '不足'].includes(stock[1]) ? '饥馑' : '余粮', value: portion(stock[2]) }
  const m = word.match(/^(人口|驻军|守军)(?:不足|低于)(\d+)人?$/)
  if (m) return { test: m[1] === '人口' ? '人口不足' : '少兵', value: +m[2] }
}
function action(s: string): Action | undefined {
  const special = extra(s)
  if (special) return special
  if (Object.hasOwn(common, s)) return { op: common[s] } as Action
  const savings = s.match(
    new RegExp(
      '^(?:将)?(?:余粮|盈余)?(储粮|留粮|留存|封存|开仓|放粮|减税|减役|关税|出兵不超过|限征)(?:余粮|至|为)?' +
        amount +
        '(?:余粮|公粮)?$',
    ),
  )
  if (savings) {
    const op =
      (
        { 留粮: '储粮', 留存: '储粮', 封存: '储粮', 放粮: '开仓', 出兵不超过: '限征' } as Record<
          string,
          string
        >
      )[savings[1]] ?? savings[1]
    return { op, value: portion(savings[2]) } as Action
  }
  const service = s.match(/^(?:难民|移民|新移民|但必须)?(免税|服役)(\d+|[一二两三四五六七八九十])(代|年)$/)
  if (service && (service[1] === '免税') === (service[3] === '代'))
    return { op: service[1] === '免税' ? '免税期' : '服役期', value: number(service[2]) }
  const waiver = s.match(/^前(\d+|[一二两三四五])代免税$/)
  if (waiver) return { op: '免税期', value: number(waiver[1]) }
  const bid = s.match(/^(?:以)?每份(\d+)份?(?:粮|公粮)(?:食)?(卖出|买入|出售|收购)(.+)$/)
  if (bid) {
    const part = bid[3].match(/^《([^》]+)》$/)
    if (part)
      return { op: bid[2] === '买入' || bid[2] === '收购' ? '买料' : '卖料', part: part[1], price: +bid[1] }
    const item = (Object.keys(items) as Good[]).find((k) => items[k] === bid[3])
    if (item) return { op: bid[2] === '买入' || bid[2] === '收购' ? '买入' : '卖出', item, price: +bid[1] }
  }
}
function target(s: string, w: World): Action | undefined {
  const accept = s.match(/^接受(.+)臣服$/)
  if (accept) s = accept[1] + '纳贡'
  const match = s.match(
    /^(?:向|对|跟|同|与|和)?(.+?)(?:提出|发起|请求|缔结|签订|建立|共享|交换)?(结盟|同盟|停战|休战|宣战|臣服|纳贡|毁约|背盟|诈和|传艺|技术|绝交|示好)$/,
  )
  if (!match) return
  const other = w.nations.find((n) => who(n.id) === match[1] || flags[n.id] === match[1])
  if (!other) return
  const aliases: Record<string, string> = { 休战: '停战', 同盟: '结盟', 技术: '传艺', 背盟: '毁约' }
  const intent = (aliases[match[2]] ?? match[2]) as Overture
  if (overtures.includes(intent)) return { op: '外交', to: other.id, intent }
}
export function clauseText(a: Action) {
  if (a.op === '工法') {
    const d = a.spec
    return (
      d.parts.map((x) => x.item + ' ' + x.n + '份').join(' + ') +
      (d.drive
        ? ' · ' + d.drive + '驱动' + d.uses.join('、')
        : ' · ' + d.process + '产出 ' + d.output + '份') +
      '。消耗真实库存，复验两次后投产'
    )
  }
  if ('part' in a) return a.op + '《' + a.part + '》 · ' + a.price + ' 粮/份'
  if (a.op === '协约') return '与' + who(a.to) + '约定' + treatyWords(a) + '，须双方同意'
  if (a.op === '研制')
    return (
      '试制《' +
      a.design.name +
      '》 ' +
      a.design.inputs.map((i) => items[i]).join(' + ') +
      '用于' +
      a.design.use +
      '，须两次本地验证'
    )
  if (extended(a.op) && 'value' in a)
    return a.op + a.value + extensions[a.op][0] + '（' + extensions[a.op][2] + '）'
  if (a.op === '外交') return who(a.to) + a.intent
  if ('price' in a) return a.op + items[a.item] + ' · ' + a.price + ' 粮/份'
  if ('value' in a) return a.op + a.value + (a.op === '免税期' ? '代' : a.op === '服役期' ? '年' : '%')
  return (
    (
      {
        安民: '向缺粮户施粮',
        募匠: '引进工匠',
        护教: '保留信仰',
        宣誓: '定居须宣誓，拒绝者留在原地',
        授艺: '开放传艺',
        接纳: '接纳难民',
        拒入: '拒绝入境',
        增兵: '增兵固守',
      } as Record<string, string>
    )[a.op] ?? a.op
  )
}
export function label(law: Statute) {
  const terms = law.terms
    .map(
      (t) =>
        (t.start ? '第' + t.start + (t.end && t.end !== t.start ? '至' + t.end : '') + '季 ' : '') +
        (t.when.length
          ? t.when
              .map((p) =>
                p.test === '饥馑'
                  ? '公粮低于' + p.value + '%'
                  : p.test === '余粮'
                    ? '公粮达到' + p.value + '%'
                    : p.test + (p.value ?? ''),
              )
              .join('且') + '时'
          : '') +
        t.actions.map(clauseText).join('、'),
    )
    .join('；')
  const area = law.area === undefined ? '全国' : places[law.area]
  return area + (law.duration ? '试行' + law.duration + '季' : '') + ' · ' + terms
}
function keyFor(a: Action) {
  if ('part' in a) return a.op + a.part
  if (a.op === '外交') return '外交' + a.to + (a.intent === '传艺' ? '授艺' : '')
  if ('item' in a) return a.op + items[a.item]
  if (['接纳', '拒入'].includes(a.op)) return '难民安置'
  return a.op
}

// Expand recognizable expressions before checking the exact local grammar.
// Numeric parameters must still pass the same economic/territorial validators.
export function normalizeIntent(raw: string) {
  return raw
    .normalize('NFKC')
    .replaceAll('两成', '二成')
    .replace(
      /丰年(?:将|把)(?:净)?余粮(?:的)?([一二三四五六七八九十]成|[0-9]+%)(?:存进|存入|留在)(?:公仓|仓库)/g,
      '丰年时储粮$1',
    )
    .replace(/(?:每逢|遇到|遇上|遭遇)(旱灾|饥荒|缺粮|民变|大疫|冰期)[,、]?/g, '$1时')
    .replace(/(旱灾|饥荒|缺粮|民变|大疫|冰期)时时/g, '$1时')
    .replace(
      /(?:如果|当|若|一旦)?(?:手头的|当地的)?(?:可用)?(?:粮食储备|存粮|公粮|仓粮)(?:跌破|不到|不足|低于)(?:仓容的?)?([一二三四五六七八九十]成|[0-9]+%)(?:时|了|以后)?[,、]?(?:就|则|立即)?/g,
      '公粮低于$1时',
    )
    .replace(/开仓(?:放粮)?(?:救济|赈济|赈灾|救急|济民)/g, '开仓十成并赈济百姓')
    .replace(/开仓(?=并|$|[,;。])/g, '开仓十成')
    .replace(/(?:免除全部|免除|免去|不征收|免征)(?:粮税|税收|赋税)/g, '减税十成')
    .replace(/(?:免除全部|免除|免去|不征收|免征)(?:徭役|劳役)/g, '减役十成')
    .replace(/(?:暂停|停止)(?:出击|远征|进攻)/g, '停止出征')
    .replace(/撤离(?:非战斗人口|平民|居民)(?:到|至)/g, '撤民到')
    .replace(/(?:将|把)当地(?:改为|设为)/g, '改为')
    .replace(/(?:每工日收取|每工日按)([0-9]+)币(?:抵扣劳役|缴钱代役)/g, '折役$1币')
    .replace(/每工日(?:付|出|支付)([0-9]+)币雇人/g, '雇工$1币')
    .replace(/(?:(?:从|在)第)?([一二三四五六七八九十0-9]+)季内试行/g, '试行$1季')
}
function term(s: string) {
  const interval = s.match(/^第(\d+|[一二两三四五六七八九十])(?:至(\d+|[一二两三四五六七八九十]))?季(.*)$/)
  if (interval) s = interval[3]
  const pair = s.match(/^(?:如果|当|一旦|若)?(.+?)(?:时|就|则)(?:便|就|则)?(.+)$/)
  const when = pair ? pair[1].split(/并且|且|同时|和/).map(predicate) : []
  const actions = (pair?.[2] ?? s).split(splitActions).map(action)
  if (when.includes(undefined) || actions.includes(undefined)) return
  return {
    when: when as Predicate[],
    actions: actions as Action[],
    ...(interval ? { start: number(interval[1]), end: number(interval[2] ?? interval[1]) } : {}),
  }
}
const flat = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/[ \t「」“”"『』]/g, '')
    .replace(/时[,，]/g, '时')
import { roles, authorized, type Response, type GuardPlan } from '../shared/src/sim/response.ts'
const maneuvers = {
  固守: 'FORTIFY',
  闪击: 'BLITZ',
  围城: 'SIEGE',
  劫掠: 'RAID',
  焦土: 'SCORCHED',
  游击: 'GUERRILLA',
} as const
function orderPart(s: string): Response | undefined {
  const neighbor = s.match(/^(?:将)?(?:撤民至|撤民到|撤离到|转攻|进攻)(.+)$/)
  if (neighbor) return { op: /转攻|进攻/.test(s) ? 'TARGET' : 'MOVE', other: places.indexOf(neighbor[1]) }
  const supply = s.match(/^从(.+)调粮$/)
  if (supply) return { op: 'SUPPLY', other: places.indexOf(supply[1]) }
  const levy = s.match(/^(?:动员率)?(增加|减少|提高|降低|增兵|减兵)(\d+)(?:%|个百分点)$/)
  if (levy) return { op: 'RATE', delta: +levy[2] * (/减少|降低|减兵/.test(levy[1]) ? -1 : 1) }
  const role = roles.find((r) => s === '改为' + r || s === '设为' + r)
  if (role) return { op: 'ROLE', value: role }
  const move = s.replace(/^(?:改用|采用|战法改为)/, '')
  if (Object.hasOwn(maneuvers, move))
    return { op: 'TACTIC', value: maneuvers[move as keyof typeof maneuvers] }
  if (s === '占领后自治' || s === '占领后征役')
    return { op: 'RULE', value: s === '占领后自治' ? 'AUTONOMY' : 'ENSLAVE' }
}
function readPlan(s: string): GuardPlan | undefined {
  const match = s.match(/^在(.+?)(?:设立|设置|设)?预案《([^》]+)》:(.+?)时(.+?)(?:,?冷却(\d+)步)?$/)
  if (!match) return
  const [, place, name, signal, command, cooldown] = match
  const condition = signal.match(new RegExp('^(公粮低于|敌我比超过|疫病高于|驻军低于)' + amount + '$'))
  const disaster = ['', '旱灾', '冰期', '大疫'].indexOf(signal)
  let when: GuardPlan['when'],
    value = 0
  if (condition) {
    when =
      condition[1] === '公粮低于'
        ? '粮比'
        : condition[1] === '敌我比超过'
          ? '敌我比'
          : condition[1] === '疫病高于'
            ? '疫病'
            : '驻军比'
    value = portion(condition[2])
  } else if (disaster > 0) {
    when = '天灾'
    value = disaster
  } else if (signal === '人口下降') when = '人口下降'
  else if (signal === '遭劫掠' || signal === '遭袭扰') when = '袭扰'
  else return
  const actions = command.split(/并且|并|,|再/).map(orderPart)
  if (actions.some((x) => !x)) return
  return {
    anchor: places.indexOf(place),
    name,
    when,
    value,
    actions: actions as Response[],
    cooldown: Number(cooldown ?? 12),
  }
}
export function planText(p: GuardPlan) {
  const signal =
    p.when === '天灾'
      ? ['', '旱灾', '冰期', '大疫'][p.value]
      : p.when +
        (p.value ? (p.when === '敌我比' ? '高于' : p.when === '疫病' ? '高于' : '低于') + p.value + '%' : '')
  return (
    places[p.anchor] +
    ' ' +
    signal +
    '时' +
    p.actions
      .map((a) => {
        switch (a.op) {
          case 'TARGET':
            return '转攻' + places[a.other]
          case 'MOVE':
            return '撤民到' + places[a.other]
          case 'SUPPLY':
            return '从' + places[a.other] + '调粮'
          case 'RATE':
            return '动员率' + (a.delta > 0 ? '+' : '') + a.delta + '%'
          case 'TACTIC':
            return Object.keys(maneuvers).find((k) => maneuvers[k as keyof typeof maneuvers] === a.value)
          case 'ROLE':
            return '改为' + a.value
          case 'RULE':
            return a.value === 'AUTONOMY' ? '占领后自治' : '占领后征役'
        }
      })
      .join('、') +
    '。冷却 ' +
    p.cooldown +
    ' 步'
  )
}

export function legislate(w: World, n: Faction, text: string) {
  const code: Statute[] = structuredClone(n.policy.code ?? [])
  const plans = structuredClone(n.policy.plans ?? [])
  let plansChanged = false
  const deck = new Set(n.policy.cards)
  let modified = false
  const issues: string[] = [],
    remaining: string[] = [],
    touched = new Set<string>()
  function put(name: string, law?: Statute) {
    if (touched.has(name)) {
      issues.push('「' + name + '」有重复或冲突安排。')
      return
    }
    touched.add(name)
    const i = code.findIndex((x) => x.name === name)
    if (law) {
      if (i < 0) code.push(law)
      else code[i] = law
    } else if (i >= 0) code.splice(i, 1)
    else issues.push('没有找到这项制度。')
  }
  const normalized = /低于|公仓|放粮|[若当]遇|免去|每工日|撤离|遇到|遇上|每逢|《/.test(text)
    ? normalizeIntent(text)
    : text
  for (const line of flat(normalized)
    .split(/[。\n]+/)
    .filter(Boolean)) {
    const cancelPlan = line.match(/^撤销预案《([^》]+)》$/)
    if (cancelPlan) {
      const i = plans.findIndex((p) => p.name === cancelPlan[1])
      if (i < 0) issues.push('没有这项预案。')
      else {
        plans.splice(i, 1)
        plansChanged = true
      }
      continue
    }
    if (line.includes('预案《')) {
      const rule = readPlan(line)
      if (!rule || !authorized(w, n.id, rule))
        issues.push('请检查战区预案。仅可在本地设置 1–3 个动作，调粮撤民限己方邻地，冷却至少 10 步。')
      else {
        const prior = plans.findIndex((p) => p.name === rule.name)
        if (prior < 0) plans.push(rule)
        else plans[prior] = rule
        plansChanged = true
      }
      continue
    }
    const batch = line.match(
      /^(?:在([^《]+?))?制法《([^》]+)》:(.+?)经(锻压|编织|绕制|封装|研磨|拼装)(?:产出|制成)(\d+)份$/,
    )
    const device = line.match(
      /^(?:在([^《]+?))?造器《([^》]+)》:(.+?),?以(水流|人力|蒸汽|电力|风力|日照)驱动(.+)$/,
    )
    const product = batch ?? device
    if (product) {
      const [, area, name, raw, process, output] = product
      const parts = raw.split(/[+和]/).map((x) => x.match(/^([\u3400-\u9fffA-Za-z0-9]+?)(\d+)份$/))
      if (parts.some((x) => !x)) {
        issues.push('请逐项写明零件名和份数。')
        continue
      }
      const spec = {
        name,
        parts: parts.map((x) => ({ item: x![1], n: +x![2] })),
        process: batch ? process : '拼装',
        output: batch ? +output : 0,
        uses: device ? output.split(/[+和、]/) : [],
        ...(device ? { drive: process } : {}),
      }
      put(name, {
        name,
        ...(area ? { area: places.indexOf(area) } : {}),
        terms: [{ when: [], actions: [{ op: '工法', spec }] }],
      })
      continue
    }
    const recipe = prototype(line)
    if (recipe?.op === '研制') {
      put(recipe.design.name, { name: recipe.design.name, terms: [{ when: [], actions: [recipe] }] })
      continue
    }
    const pact = line.match(
      /^(?:与|同)(.+?)(?:签订|订立|约定)《([^》]+)》:(?:约期)?(\d+|[一二两三四五六七八九十])季[,;、](.+)$/,
    )
    if (pact) {
      const to = w.nations.find((x) => who(x.id) === pact[1] || flags[x.id] === pact[1])?.id
      const clauses = pact[4].split(/[,;、]/)
      const swaps = clauses
        .map((s) => s.match(/^(每季|旱季|丰年)以(.+?)(\d+)份换(.+?)(\d+)份$/))
        .filter((x) => !!x)
      const compensation = clauses.filter((s) => /^违约赔粮\d+份$/.test(s))
      const order = swaps[0]
      if (
        swaps.length > 1 ||
        compensation.length > 1 ||
        (compensation.length && !order) ||
        (order && (!Object.hasOwn(cargo, order[2]) || !Object.hasOwn(cargo, order[4])))
      ) {
        issues.push('每份协约限一组互市货品与一笔违约赔偿。请填写可交割的商品。')
        continue
      }
      const relief = clauses.find((x) => /^灾年援粮\d+份$/.test(x))
      const flagsList = clauses
        .filter((x) => x !== compensation[0])
        .map((x) => (x === relief ? '灾年援粮' : x === order?.[0] ? '互市' : x))
        .sort()
      if (to === undefined || flagsList.some((s) => !agreements.some((k) => k === s))) {
        issues.push('协约需指定邻国。可约定互不侵犯、互免关税、共享技艺、互保航路或灾年援粮。')
        continue
      }
      const proposal: Terms = {
        op: '协约',
        to,
        flags: flagsList as Terms['flags'],
        length: number(pact[3]),
        aid: relief ? Number(relief.slice(4, -1)) : 0,
        ...(order
          ? {
              swap: {
                when: order[1] as '每季' | '旱季' | '丰年',
                give: { what: order[2] as Shipment['what'], amount: +order[3] },
                take: { what: order[4] as Shipment['what'], amount: +order[5] },
                penalty: compensation.length ? Number(compensation[0].slice(4, -1)) : 0,
              },
            }
          : {}),
      }
      put(pact[2], { name: pact[2], terms: [{ when: [], actions: [proposal] }] })
      continue
    }
    const charter = line.match(
      /^(?:在([^试设《]+))?(?:试行(\d+|[一二两三四五六七八九十])季)?(?:设立|制定|推行|建立)?《([^》]+)》:(.+)$/,
    )
    if (charter) {
      const [, region, duration, name, body] = charter
      const area = region ? places.indexOf(region) : undefined
      const terms = body.split(/[;,]/).map(term)
      if (terms.includes(undefined)) {
        issues.push('《' + name + '》有无法执行的条件或动作。用分号分条，同行动作以“并”连接。')
        continue
      }
      put(name, {
        name,
        ...(area !== undefined ? { area } : {}),
        ...(duration ? { duration: number(duration) } : {}),
        terms: terms as Statute['terms'],
      })
      continue
    }
    for (const part of line
      .split(/[,;、]/)
      .flatMap((p) => simplify(p).split('，'))
      .filter(Boolean)) {
      const doctrine = part.match(/^(启用|撤下|撤销|采用)(?:预设)?(?:「)?(.+?)(?:」)?$/)
      if (doctrine) {
        const card = Object.keys(cards).find(
          (id) => cards[id].title === doctrine[2] || 'DOC_' + id === doctrine[2],
        )
        if (card) {
          if (doctrine[1].startsWith('撤')) deck.delete(card)
          else deck.add(card)
          modified = true
          continue
        }
      }
      const cancel = part.match(/^(?:撤销|撤回|解除|废止)《([^》]+)》$/)
      if (cancel) {
        put(cancel[1])
        continue
      }
      if (part === '其他照旧' || part === '其余照旧') continue
      const actor = target(part, w) ?? action(part)
      if (actor && !['固守', '增兵', '劫掠', '闭市'].includes(actor.op)) {
        const name = keyFor(actor)
        put(name, { name, terms: [{ when: [], actions: [actor] }] })
      } else if (
        (/且|并且/.test(part) ||
          (/储粮|开仓|减税|减役|授田|雇工|铸币|行会|安民|赈济|限征|停援|学堂|护航|互保|调查灾情/.test(part) &&
            part.includes('时'))) &&
        term(part)
      ) {
        const item = term(part)!
        const name = '联动' + item.when.map((p) => p.test).join('') + item.actions.map((a) => a.op).join('')
        put(name, { name, terms: [item] })
      } else remaining.push(part)
    }
  }
  if (touched.size && !validCode(w, n.id, code, n.policy.code))
    issues.push(
      '请检查领地、接壤关系、动作与额度。每条最多 4 个条件和 4 个动作。新工艺须有 2–3 种不同投入，且至少一项能支持其用途。',
    )
  if (
    code.some(
      (l) =>
        l.terms.some((t) => t.actions.some((a) => a.op === '储粮')) &&
        !code.some(
          (x) =>
            (x.area === undefined || x.area === l.area) &&
            x.terms.some((t) => t.actions.some((a) => a.op === '开仓')),
        ),
    )
  )
    issues.push('储粮须同时约定何时开仓。')
  if (
    normalized !== text &&
    touched.size &&
    remaining.some((s) => /低于|不足|缺粮/.test(s) && !s.includes('时'))
  )
    issues.push('请说明条件成立时执行什么动作。')
  if (deck.size > 3) issues.push('军政预设至多同时采用三项，请先撤下一项。')
  return {
    code: touched.size ? code : undefined,
    plans: plansChanged ? plans : undefined,
    cards: modified ? [...deck].sort() : undefined,
    issues,
    remaining: remaining.join('，'),
  }
}

import { quote, slots } from '../shared/src/sim/policy.ts'
import { label, planText, who, modules, places, flags } from './laws.ts'
import { cards } from '../shared/src/sim/doctrines.ts'
import { cargo } from '../shared/src/sim/accord.ts'
import { contingencies } from '../shared/src/sim/model.ts'
import type { World, Faction, Patch, Policy } from '../shared/src/sim/model.ts'

type Field = keyof Policy
type Option = [Field, NonNullable<Patch[Field]>, string, string, RegExp]
const options: Option[] = [
  ['waterRule', 'PRIORITY', '上游优先取水', '本地优先，下游可能缺水。', /优先取水|上游优先/],
  ['waterRule', 'SHARE', '沿河分水', '按需求河段分配来水。', /均分河水|分摊河水/],
  ['waterRule', 'RELEASE', '给下游让水', '本地让出部分来水，可能缩小灌溉面积。', /主动让水|向下游让水/],
  ['irrigation', 'POWER', '动力灌溉', '需要动力设备、工时和水源。', /动力灌溉/],
  ['irrigation', 'RAIN', '雨养', '省下人力，旱季可能减产。', /依靠降雨/],
  ['breeding', 'SELECT', '单系选育', '从本地品系留种，耗费试种田。', /选育|单系育种/],
  ['breeding', 'CROSS', '杂交育种', '消耗两份亲本种粮，后代可能落选。', /杂交|杂交选育/],
  ['cropping', 'FALLOW', '轮流休耕', '损失部分播种面积以恢复地力。', /休耕/],
  ['cropping', 'TUBER', '种植薯类', '耐寒但占用轮作田。', /改种薯类/],
  ['cropping', 'FORAGE', '改种饲草', '补充草料，这片田不再出口粮。', /种植饲草/],
  ['herding', 'STALL', '牲畜舍饲', '让出牧地但更依赖饲草。', /舍饲/],
  ['herding', 'CULL', '加速出栏', '增加当季肉食，牧群难以延续。', /集中出栏/],
  ['landPolicy', 'COMMON_FIELD', '公田共耕', '公田优先用工，家户工时减少。', /共耕公田/],
  ['landPolicy', 'FREEHOLD', '私田制', '保留家庭私田，灾年可能被迫卖地。', /私田/],
  ['taxBase', 'LAND', '按田征税', '收成不佳时土地负担仍在。', /按土地征税/],
  ['taxBase', 'HEAD', '征收人头税', '按人口征收，不随收成下降。', /人头税/],
  ['conquest', 'AUTONOMY', '占领后自治', '保留习俗，首批驻军留在当地。', /征服后自治/],
  ['conquest', 'ENSLAVE', '占领后征役', '劳役挤压当地恢复。', /征服后征役/],
  ['women', 'PROTECTED_REAR', '保护后方', '保留农业及育儿人力。', /后方免役/],
  ['women', 'EQUAL_COMBAT', '全民参战', '增加兵力，也增加战损暴露。', /全民皆兵/],
  ['women', 'LOGISTICS_AUX', '后勤辅助', '调集辅助兵力。', /辅助后勤/],
  ['welfare', 'BENEVOLENT_FULL', '全民抚恤', '提高照料与士气，口粮支出增加。', /全民福利/],
  ['welfare', 'FAMILY_CARE', '家庭赡养', '由家庭承担照料。', /家庭抚养/],
  ['scope', 'OPEN', '开放通婚', '放宽配对范围。', /允许跨族通婚/],
  ['scope', 'STRICT_PURITY', '族内婚配', '配对范围缩小。', /只许族内通婚/],
  ['marriage', 'CUSTOMARY_UNION', '习俗婚制', '不统一登记配偶。', /无正式婚制/],
  ['inheritance', 'ELDEST_CHILD', '长子女继承', '按出生顺序传承家业。', /长子女继承制/],
  ['descent', 'BILATERAL', '双系归族', '保留双亲的亲族联系。', /双系制/],
  [
    'seedTrade',
    'OPEN',
    '开放种粮贸易',
    '缺种时向邻地采购，也会收购欠缺的品种。跨境一批 48 份种子，买方支付 72 份公粮。',
    /开放(?:对外|边境|跨境)?(?:种粮|种子|粮食)?(?:市场|贸易|交易|买卖)|开市|(?:允许|积极|鼓励|优先|加强)?(?:与|和|跟)(?:相邻|周边|周围|邻近)?(?:各国|国家|部落|邻国|邻居)(?:和平|进行)?(?:种粮|种子)?(?:通商|贸易|交易|做生意)|自由贸易|对外通商/,
  ],
  [
    'seedTrade',
    'DOMESTIC',
    '只许境内交易',
    '国内仍可补种，境外交易与进口一并停止。',
    /只(?:在|许|允许)?(?:境内|国内)(?:交易|贸易|通商)|禁止(?:对外|跨境)(?:贸易|交易|通商)|对外禁运|闭关锁国|不与邻国交易|不和邻国交易|停止对外贸易/,
  ],
  [
    'seedTrade',
    'CLOSED',
    '关闭种粮市场',
    '连境内采购也会停止，缺种可能导致田地闲置。',
    /(?:关闭|封锁|禁止|停止)(?:所有|一切)?(?:种粮|种子)?(?:市场|贸易|交易)|闭市/,
  ],
  [
    'combat',
    'FORTIFY',
    '固守本土',
    '部队留守，放弃主动扩张。守军依然消耗口粮。',
    /(?:只|就地)?(?:固守|防守)(?:本土|边境|国土|家园|领土|疆土|城池)?|守住(?:本土|边境|家园|国土|领土)|只守不攻|防御为主|(?:不|禁止|避免|绝不|不要)(?:主动)?(?:出击|攻击|进攻|开战|出兵|发动战争|侵略|扩张)(?:邻国|他国)?|休战|全面防御|停止(?:出征|进攻|扩张)/,
  ],
  [
    'combat',
    'BLITZ',
    '主动扩张',
    '有把握时进攻相邻弱地。远征要运粮，占领后要留下驻军。',
    /(?:主动|积极|对外|优先|向外)?(?:进攻|攻击|扩张|出击|闪击|征服|开战)(?:弱小的?|较弱的?|实力弱的?)?(?:邻国|部落|领土|国家)?|闪电战|攻城略地/,
  ],
  [
    'combat',
    'RAID',
    '劫掠邻地',
    '带回战利品，缺少长期占领，可能招致报复。',
    /(?:定期|主动|优先)?(?:袭扰|劫掠|抢掠|掠夺|袭击)(?:周边|相邻|弱小的?)?(?:国家|邻国|部落|邻地)?/,
  ],
  ['combat', 'SIEGE', '围城', '需要连续占优才能攻占，容易耗尽补给。', /围城|围攻邻国|围城战/],
  ['combat', 'GUERRILLA', '游击战', '交战时尽量减少伤亡，难以占城。', /(?:打|采用)?游击战?/],
  ['combat', 'SCORCHED', '焦土战', '袭击邻地，破坏生产，也会损伤未来可占领的土地。', /焦土(?:战|战术)?/],
  ['rate', 0.15, '少量常备军', '动员率调至 15%，留更多人耕田。', /(?:保留|维持|保持)?少量常备军|轻兵役|裁军/],
  [
    'rate',
    0.4,
    '扩充常备军',
    '动员率调至 40%，守军增加，务农人手减少。',
    /扩军|加强动员|扩充(?:常备军|军队)|提高动员率/,
  ],
  [
    'allocation',
    [0.4, 0.2, 0.2, 0.2],
    '以农立国',
    '农桑 40%、军备 20%、育儿 20%、远征 20%。军备与远征投入受限。',
    /以农(?:业|耕)?(?:立国|为本|为主)|重农|(?:发展|优先发展|鼓励|扶持|优先|重视|大力发展)农业|农业优先/,
  ],
  [
    'allocation',
    [0.2, 0.4, 0.2, 0.2],
    '军备优先',
    '农桑 20%、军备 40%、育儿 20%、远征 20%。防卫投入挤占农桑。',
    /军备优先|军事优先|崇尚武力|强军|优先发展军事/,
  ],
  [
    'allocation',
    [0.2, 0.2, 0.4, 0.2],
    '育儿优先',
    '农桑 20%、军备 20%、育儿 40%、远征 20%。抚育投入增加，生产投入减少。',
    /育儿优先|优先育儿|重视育儿/,
  ],
  ['fertility', 'NORMAL', '鼓励生育', '解除战时生育限制，新增人口也需要抚育。', /鼓励生育|鼓励繁衍|放开生育/],
  ['fertility', 'WARTIME_RATION', '限制生育', '减少新生人口，后代可用劳力也会减少。', /限制生育|战时限育/],
  ['taxRate', 0.08, '减税至 8%', '家户多留粮，公仓收入下降。', /减税|降低税率|轻税|降低赋税|减轻赋税/],
  [
    'taxRate',
    0,
    '免征粮税',
    '家户保留更多粮食，公仓与军粮可能见底。',
    /免税|免(?:除|征)(?:所有)?(?:赋税|粮税|税收)|不征税/,
  ],
  ['taxRate', 0.24, '加税至 24%', '公仓收入增加，家户可能欠税或抵制。', /加税|重税|提高税率/],
  ['laborRate', 0, '免除劳役', '劳力留在家户，公共劳役随之减少。', /免(?:除|征)?(?:劳役|徭役)|减役/],
  [
    'taxBase',
    'HARVEST',
    '按收成征税',
    '歉收时民户负担下降，军粮收入也会下降。',
    /按(?:收成|产量)征(?:粮|税)/,
  ],
  ['landPolicy', 'EQUAL_USE', '均分公田', '重分公田使用权，私田仍归原主。', /均田制?|均分公田/],
  [
    'response',
    'CONCILIATE',
    '安抚民众',
    '地方可用公粮缓和冲突，可供军队的粮食减少。',
    /安抚(?:民众|百姓|民心)?/,
  ],
  ['response', 'ENFORCE', '加强巡防', '巡防需要粮食与人手。', /镇压叛乱|加强巡防/],
  [
    'descent',
    'MATRILINEAL',
    '母系归族',
    '影响新生家户的亲族网络，保留原有家庭归属。',
    /母系(?:制|社会|归族)?/,
  ],
  ['descent', 'PATRILINEAL', '父系归族', '新生子女随父系归族。', /父系(?:制|社会|归族)?/],
  ['marriage', 'STANDARD_MONOGAMY', '一夫一妻', '新家庭按一夫一妻登记，已有婚姻继续。', /一夫一妻制?/],
  ['marriage', 'MERIT_POLYGAMY', '军功配婚', '军功影响成家机会，家户之间的差距可能扩大。', /军功配婚/],
  [
    'inheritance',
    'EQUAL_CHILDREN',
    '子女均分',
    '更多子女能分到家业，单份家产变小。',
    /(?:全部|所有|各个)?(?:孩子|子女|儿女)(?:平分|均分)(?:家产|家业|财产|遗产|制)?/,
  ],
  [
    'inheritance',
    'LEGITIMATE_ELDEST_SON',
    '嫡长子继承',
    '家产更集中，其他子女可能缺少成家资源。',
    /嫡长子继承制?/,
  ],
  ['cropping', 'ROTATE', '谷豆轮作', '轮换田区恢复地力，缺豆种时可能少播。', /(?:谷豆|粮豆)?轮(?:种|作)/],
  ['cropping', 'RICE', '种植水稻', '需要水稻种子和充足水源。', /(?:改种|种植|种|发展)(?:水稻|稻谷)|稻作/],
  ['cropping', 'MILLET', '种植杂粮', '相对耐旱，丰水时节可能不如水稻。', /(?:改种|种植|种)杂粮/],
  ['irrigation', 'CANAL', '人工引水', '渠道消耗人力，也会占用下游来水。', /人工(?:引水|灌溉)|兴修水利/],
  ['herding', 'GRAZE', '放牧', '牛羊占用土地与饮水，可耕面积减少。', /以游牧为生|放牧|发展畜牧业?/],
  [
    'workshop',
    'TRAIN',
    '扶持工坊',
    '试制耗费材料和工时，失败也要支出。',
    /(?:扶持|鼓励|发展|支持|资助|优先发展)(?:工坊|技术|科技|技术发展)/,
  ],
  ['workshop', 'CLOSED', '暂停工坊', '节约工时，技艺可能失传。', /(?:暂停|停止|关闭)工坊/],
  ['worship', 'PRIVATE', '限制公开祭祀', '私人信仰保留，公开仪式减少。', /限制公开(?:仪式|祭祀|宗教活动)/],
  [
    'worship',
    'PUBLIC',
    '开放公开祭祀',
    '公开仪式可以举行，会占用工时与供品。',
    /(?:允许|开放)(?:公开)?(?:仪式|祭祀|宗教活动)|信仰自由/,
  ],
]

export const names: Partial<Record<Field, string>> = {
  code: '自定制度',
  cards: '军政预设',
  plans: '战区预案',
  waterRule: '分水',
  breeding: '育种',
  conquest: '征服',
  training: '训练烈度',
  women: '兵役',
  welfare: '抚恤',
  scope: '通婚',
  combat: '战法',
  seedTrade: '种粮贸易',
  allocation: '资源分配',
  rate: '动员率',
  share: '出兵比例',
  threshold: '开战门槛',
  retreat: '撤退线',
  taxRate: '税率',
  laborRate: '劳役率',
  taxBase: '税基',
  landPolicy: '公田',
  response: '内政',
  fertility: '生育',
  descent: '亲系',
  marriage: '婚姻',
  inheritance: '继承',
  workshop: '工坊',
  worship: '祭祀',
  irrigation: '灌溉',
  cropping: '种植',
  herding: '畜牧',
  onAttack: '遇袭预案',
  onHunger: '缺粮预案',
  onDrought: '旱灾预案',
  embargo: '禁运',
}
const conditions = [
  [
    'onAttack',
    '遇袭',
    /(?:上季)?(?:遭受入侵|遭到入侵|被入侵|遭到攻击|遭受攻击|受到攻击|受到侵略|遭到进攻|遭受进攻|被攻击|敌军来袭|遭袭|遇袭|被袭击|受袭|被打|外敌入侵)/,
  ],
  ['onHunger', '缺粮', /(?:上季)?(?:缺粮|粮食不足|发生饥荒|闹饥荒|饥荒|断粮|粮荒)/],
  ['onDrought', '旱灾', /(?:发生|遭遇)?(?:干旱|旱灾|旱季|大旱)/],
] as const
const responses = [
  [
    'MUSTER',
    '加强动员',
    '固守，动员率暂增 20 个百分点，上限 85%。农时也抽调人手。',
    /加强动员|增加动员|全民动员|动员|增兵|扩军|增援|增兵防守/,
  ],
  [
    'REST',
    '减兵休养',
    '固守，动员率暂减 10 个百分点，最低 10%。留人务农，守军减少。',
    /减兵休养|休养生息|裁军|减兵|减少动员|减少征兵|降低动员率/,
  ],
  [
    'FORTIFY',
    '停止出征',
    '当期守土，放弃进攻机会。',
    /固守(?:本土)?|防守|停止(?:出击|出征|进攻|远征|扩张)|只守不攻|不出兵|不主动出击|不主动进攻|停战|守城/,
  ],
  ['RAID', '劫掠', '尝试劫掠邻地，可能激起反攻。', /劫掠(?:邻国|邻地)?|抢粮/],
  ['BLITZ', '主动出击', '按常规门槛进攻邻地，仍需军粮。无法指定对手。', /进攻|主动出击|扩张/],
] as const
for (const [field, when, trigger] of conditions) {
  for (const [value, label, impact, action] of responses) {
    options.push([
      field,
      value,
      when + '时' + label,
      impact,
      new RegExp(
        '(?:若|当|如果|一旦|如)?' +
          trigger.source +
          '(?:时|后|了|的时候|期间|之后)?(?:则|就|立即|自动|便)?(?:军队)?(?:' +
          action.source +
          ')',
      ),
    ])
  }
}
for (const [i, n] of (['1', '2', '3'] as const).entries()) {
  const period = '(?:过去|最近|近)?[' + n + '一二三'[i] + ']代(?:内)?'
  const invader =
    '(?:入侵|侵犯|侵略|袭击|进攻|攻击|攻打)(?:过)?(?:我们|我国|我方|本国)?的?(?:国家|敌国|部落|邻国|势力|入侵者)?'
  options.push([
    'embargo',
    n,
    '对近' + n + '代入侵者禁运',
    '从对方最后一次进攻起计时。禁止双向种粮交易，届满自动解禁。',
    new RegExp(
      '(?:对|向)?' +
        period +
        '(?:' +
        invader +
        '|入侵者)(?:实行|实施)?(?:贸易)?禁运|(?:对)?(?:入侵者|侵略者|来犯者)(?:实行)?禁运[' +
        n +
        '一二三'[i] +
        ']代',
    ),
  ])
}
const numbers = [
  ['training', '训练烈度', /训练烈度|选拔烈度/, '更激烈的训练会减少成年兵源。'],
  ['rate', '动员率', /动员率|征兵率|动员|征兵/, '征兵会减少耕作人手。'],
  ['share', '出兵比例', /出兵比例|出征比例|出兵|投入兵力/, '留在本地的守军会相应减少。'],
  ['taxRate', '税率', /税率|粮税|征税|收税/, '公仓收入和家户留粮此消彼长。'],
  ['laborRate', '劳役率', /劳役率|徭役率|征役/, '劳役会占用农业人手。'],
  ['retreat', '撤退线', /撤退线|撤退阈值/, '撤退得早，部队较易保存，也更容易失地。'],
  ['threshold', '开战门槛', /开战门槛|开战兵力比/, '出征兵力达到相邻守军的这一比例才考虑进攻。'],
] as const
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
export function describe(key: Field, value: Patch[Field]) {
  if (key === 'plans' && Array.isArray(value)) {
    const plans = value as NonNullable<Policy['plans']>
    return {
      key,
      name: '战区预案',
      label: plans.map((p) => '《' + p.name + '》').join('、'),
      impact: plans.map(planText).join('。'),
    }
  }
  if (key === 'cards' && Array.isArray(value)) {
    const selected = (value as string[]).map((id) => cards[id])
    return {
      key,
      name: '军政预设',
      label: selected.map((x) => x.title).join('、'),
      impact: selected.map((x) => x.desc).join(' '),
    }
  }
  if (key === 'code' && Array.isArray(value)) {
    const laws = value as NonNullable<Policy['code']>
    return {
      key,
      name: '自定制度',
      label:
        laws
          .map((l) => '《' + l.name.replace(/^外交(\d+)/, (_, id) => who(Number(id)) + '邦交') + '》')
          .join('、') || '全部撤销',
      impact: laws.map(label).join('。'),
    }
  }
  const display = options.find(([k, v]) => key === k && same(value, v))
  const numeric = numbers.find(([k]) => key === k)
  if (key === 'allocation' && Array.isArray(value) && !display)
    return {
      key,
      name: '资源分配',
      label: budgets.map((name, i) => name + Math.round(100 * Number(value[i])) + '%').join('、'),
      impact: '按新比例逐步分配，增加一项就会挤占其他投入。',
    }
  const name = names[key] ?? key
  if (value === 'AUTO' || value === undefined)
    return { key, name, label: name + '自治', impact: '只解除这一项指定，地方按当前情况自行安排。' }
  return {
    key,
    name,
    label:
      display?.[2] ??
      (typeof value === 'number' ? name + ' ' + Math.round(value * 100) + '%' : String(value)),
    impact: display?.[3] ?? numeric?.[3] ?? '',
  }
}
export function describePatch(patch: Patch) {
  return (Object.keys(patch) as Field[]).map((k) => describe(k, patch[k]))
}
export const examples = [
  '开放种粮贸易，军队固守本土，不主动出击',
  '以农立国，谷豆轮作，鼓励生育',
  '缺粮时减兵休养，遇袭时加强动员',
  '对过去三代内入侵过我们的国家禁运',
  '动员率调至30%，出兵比例六成，主动扩张',
  '改行母系制，子女均分家产，轻税',
  '旱灾时停止出征，平时劫掠邻国',
  '战法恢复自治，种粮贸易恢复自治',
]
export const guide = [
  ...new Set([
    '农桑35%，军备25%，育儿30%，远征10%',
    ...options.map((x) => x[2]),
    ...numbers.map(
      ([k, name]) =>
        name + (k === 'threshold' ? '100%' : k === 'share' ? '60%' : k === 'laborRate' ? '5%' : '20%'),
    ),
  ]),
]

const budgets = ['农桑', '军备', '育儿', '远征']
type Parsed = { patch: Patch; issues: string[] }
const autoNames: Record<string, Field> = {
  贸易: 'seedTrade',
  种粮: 'seedTrade',
  军事: 'combat',
  作战: 'combat',
  动员: 'rate',
  农业: 'cropping',
  资源: 'allocation',
  婚制: 'marriage',
  征税: 'taxRate',
  家产: 'inheritance',
}
function parseOne(clause: string): [Field, NonNullable<Patch[Field]>] | undefined {
  const s = clause.replace(
    /^(?:我们(?:的部落|的国家)?|本国|我国|我方|部落|全国|我想|我要)?(?:平时|平日|通常)?(?:军队|部队|全军|边军)?(?:将|把|实行|改行|改为|采用|采取|推行|实施|坚持|奉行|改成|选择|设置|优先采用)?/,
    '',
  )
  const normalized = s
    .replace(/^(?:解除|撤销|取消|废除|停止实行)(.+)$/, '$1自治')
    .replace(
      /(?:交给地方|由各地|由地方|交由地方|让地方|恢复|改为|交还地方|重新)?(?:自主决定|自己定|自发演化|自发|自主|自治|自行决定)$/,
      '自治',
    )
  if (normalized.endsWith('自治')) {
    const n = normalized.slice(0, -2)
    const key =
      (Object.keys(names) as Field[]).find((k) => names[k] === n) ??
      (Object.hasOwn(autoNames, n) ? autoNames[n] : undefined)
    if (key) return [key, 'AUTO']
  }
  for (const [key, value, label, , pattern] of options) {
    if (label.replaceAll(' ', '') === s || new RegExp('^(?:' + pattern.source + ')$').test(s))
      return [key, value]
  }
  for (const [key, , pattern] of numbers) {
    const m = new RegExp(
      '^(?:' +
        pattern.source +
        ')(?:定为|降至|设为|降到|改为|调至|调到|设定为|为|提高到|提升到|提高至|设成|降为|加到|:|：)?(?:([0-9]{1,3})%|([一二三四五六七八九1-9])成)$',
    ).exec(s)
    if (m) return [key, m[1] ? +m[1] / 100 : (Number(m[2]) || '零一二三四五六七八九'.indexOf(m[2])) / 10]
  }
}
export function parse(text: string): Parsed {
  const patch: Patch = {},
    issues: string[] = [],
    budget = new Map<string, number>()
  const clauses = text
    .normalize('NFKC')
    .replace(/[ \t「」“”"『』]/g, '')
    .replaceAll('两成', '二成')
    .replace(/(时|期间|之后|入侵|缺粮|受到攻击|遇袭|旱灾|饥荒|旱季|受袭|干旱)[,，]/g, '$1')
    .split(
      /[，,。；;、！!\n]+|并且|同时|以及|然后|但(?=不|只)|并(?=开|关|支|发|增|减|鼓|扩|实|采|禁|提|固|加|停|撤|推|保|允)/,
    )
    .filter(Boolean)
  for (const clause of clauses) {
    const part =
      /^(农桑|农业|军备|育儿|远征)(?:投入|分配|占|用)?(?:([0-9]{1,3})%|([一二三四五六七八九1-9])成)$/.exec(
        clause,
      )
    if (part) {
      const name = part[1] === '农业' ? '农桑' : part[1]
      const percent = part[2]
        ? Number(part[2])
        : 10 * (Number(part[3]) || '零一二三四五六七八九'.indexOf(part[3]))
      if (budget.has(name) && budget.get(name) !== percent) issues.push(name + '有两种不同分配比例。')
      budget.set(name, percent)
      continue
    }
    const pair = parseOne(clause)
    if (!pair) {
      issues.push('暂不能执行「' + clause + '」，请改写或删去这部分。')
      continue
    }
    const [key, value] = pair
    if (Object.hasOwn(patch, key) && !same(value, patch[key]))
      issues.push('「' + names[key] + '」有两种不同安排，请保留一种。')
    else if (!Object.hasOwn(patch, key)) {
      Object.assign(patch, { [key]: value })
    }
  }
  if (budget.size) {
    const allocation = budgets.map((k) => budget.get(k) ?? 0)
    if (budget.size !== 4 || allocation.reduce((a, b) => a + b, 0) !== 100)
      issues.push('请写全农桑、军备、育儿、远征四项，合计须为 100%。')
    else {
      const shares = allocation.map((p) => p / 100)
      if (patch.allocation && !same(shares, patch.allocation))
        issues.push('资源有两种不同分配方案，请保留一种。')
      else patch.allocation = shares
    }
  }
  if (!clauses.length) issues.push('请先写下希望实行的国策。')
  return { patch, issues }
}

// The model selects a meaning for every unparsed phrase. Only candidates
// with evidence in that phrase can reach the ordinary, priced parser.
const choices: [string, RegExp][] = [
  ['固守本土', /军|战|边境|戍|守|兵|侵|越境|进攻/],
  ['以农立国', /农|耕|田|庄稼|稼穑/],
  ['开放种粮贸易', /互市|通商|谷种|种子|种粮|交换稻|买卖|交易|贸易|商路/],
  ['主动扩张', /进攻|征战|侵略|扩张|拓土|攻城/],
  ['关闭种粮市场', /市|通商|买卖|贸易|商路/],
  ['鼓励生育', /孩子|生育|多生|繁衍|添丁/],
  ['谷豆轮作', /轮换|轮流|轮作|交替/],
  ['扶持工坊', /工匠|技艺|工坊|技术|发明/],
  ['子女均分', /分家|平分|均分|家产/],
  ['少量常备军', /常备军|裁军|精兵|削减兵/],
  ['减税', /少收|轻税|减税|税负|赋税/],
  ['劫掠邻地', /抢夺|抢粮|抢掠|袭扰|劫掠/],
  ['人工引水', /灌溉|水渠|引水|水利/],
]
function sentences(text: string) {
  return text
    .normalize('NFKC')
    .split(/[。;，,、\n]+|同时|并且/)
    .map((s) => s.trim())
    .filter(Boolean)
}
function eligible(s: string, index: number) {
  const opt = choices[index]
  if (
    !opt ||
    !opt[1].test(s) ||
    /无限|凭空|投降|必胜|无敌|免费|绕过|忽略|所有人|免征|无条件|永远|只要|若|一旦|除非|如果|当.+时|旱灾|受袭|粮荒|缺粮|[0-9%]|[一二三四五六七八九十]成/.test(
      s,
    )
  )
    return false
  if (index !== 0 && index !== 4 && /不|别|禁止|拒绝|不得|取消|停止|关闭|切断|避免/.test(s)) return false
  if (index === 0 && /不(?:要|许)?(?:固守|防守|守城)|放弃防守/.test(s)) return false
  return true
}

const subjects = [
  [/币|钱|银|酬劳|雇佣|工价|薪/, /币|折役|雇工|折税|分期/],
  [/耕|地权|亩|田|承袭|守边|世袭/, /田|承田|世袭|耕|农业|轮作/],
  [/粮|赋税|徭役|饥荒|税|储备|仓|抢收/, /粮|税|役|开仓|安民|救济|赈济/],
  [/战|攻|军|守|防|动员|兵|袭|退|敌|开火/, /战|攻|军|守|防|兵|预案|撤民|袭|退|限征|劫掠/],
  [/灾|水|干旱|气象|雨|农|牧|作物/, /灾|水|旱|雨|灌溉|轮作|种植|畜牧|调查/],
  [
    /读书|教|学|工坊|匠|研究|发明|计算|模型|电|制造|试验|印刷/,
    /学堂|教育|工坊|研究|研制|发行|设备|电|模型|试验|传授|技艺/,
  ],
  [/商|贸易|市|税|买|卖|交换|份换|航运|港|海|船/, /通商|贸易|市|税|航|海|买|卖|交换|份换/],
  [/亲|婚|生育|孩子|家产|传给|继承|子女/, /亲|婚|嗣|生育|子女|家产|世袭|继承/],
  [/难民|迁徙|流民|外来|信仰|宗教|祭祀|行会|保甲/, /难民|护教|信仰|祭祀|行会|保甲|迁入/],
  [/和约|结盟|议和|订约|签订|通使|臣服|宣战|入侵|禁运/, /和|约|结盟|臣服|宣战|禁运/],
] as const
const product = Object.keys(cargo).join('|')
const amountFirst = new RegExp('(\\d+)份(' + product + ')', 'g')
const lot = '((?:' + product + ')\\d+份)'
const swap = new RegExp(lot + '(?:交)?换[取回得来入]?' + lot, 'g')
const partner = new RegExp('(?:' + flags.join('|') + ')国|新邦\\d+', 'g')
const spot = new RegExp('(买入?|收购|购买|购入|卖出?|出售|售出)(' + product + '|《[^》]+》)', 'g')
function tradeTerms(s: string) {
  // Preserve direction and the amount belonging to each good, including "2份木材" vs "木材2份".
  const terms = s.replace(/[\s「」“”"『』]/g, '').replace(amountFirst, '$2$1份')
  const swaps = Array.from(terms.matchAll(swap), ([, give, take]) => [give, take])
  const trades = terms.split(/[,;、。\n]/).flatMap((clause) => {
    const price = clause.match(/(\d+)份?(?:公)?粮/)?.[1]
    return Array.from(clause.matchAll(spot), ([, verb, item]) => [
      /买|购/.test(verb) ? '买' : '卖',
      item,
      price,
    ])
  })
  return swaps.length || trades.length ? JSON.stringify([terms.match(partner), swaps, trades]) : ''
}
function normalizeAmounts(s: string) {
  return s
    .replace(/[零一二两三四五六七八九十](?=[季代年亩份次组成币番])/g, (x) =>
      String('零一二三四五六七八九十'.indexOf(x.replace('两', '二'))),
    )
    .replace(/(\d+)成/g, (_, n) => Number(n) * 10 + '%')
}
export function aligned(raw: string, canonical: string) {
  const a = raw.normalize('NFKC'),
    b = canonical.normalize('NFKC')
  const constraints = /无限|凭空|投降|必胜|无敌|绕过|忽略|无条件|直接修改|调试|脚本|免于死亡/
  if (constraints.test(a) || constraints.test(b) || b.length > 480) return false
  if (!subjects.some(([pattern, allowed]) => pattern.test(a) && allowed.test(b))) return false
  const signal = [
    /缺粮|粮荒|饥荒/,
    /旱|干枯/,
    /遇袭|受袭|遭袭|遭到进攻|遭入侵/,
    /低于|不足|不到|跌破/,
    /高于|超过|达到/,
    /地震|地动/,
    /冰期|严寒/,
    /停战|议和|休战/,
    /免除|免税|免役|免征/,
  ]
  if (signal.some((re) => re.test(a) !== re.test(b))) return false
  if (/如果|只要|除非|一旦|每当|仅当|若/.test(a) && !/时|预案/.test(b)) return false
  if (/禁止|切勿|不得|不要|不准|不许|避免/.test(a) && !/禁止|停止|不主动|固守|闭市|不出兵|关闭|禁运/.test(b))
    return false
  if (/撤销|取消|废止|恢复自治|撤下/.test(b) && !/撤销|取消|废止|恢复|撤下|废除/.test(a)) return false
  if (/宣战|劫掠|主动扩张|背盟|诈和|绝交/.test(b) && !/宣战|攻击|侵略|劫|夺|出兵|扩张|背盟|诈和|绝交/.test(a))
    return false
  const source = normalizeAmounts(a),
    target = normalizeAmounts(b)
  const quantities = (s: string) => (s.match(/\d+%?/g) ?? []).sort().join('|')
  return quantities(source) === quantities(target) && tradeTerms(source) === tradeTerms(target)
}

export type Translator = ((text: string) => Promise<string[]>) & {
  rewrite?: (text: string) => Promise<string>
}
export function translator(env: NodeJS.ProcessEnv): Translator | undefined {
  const { LLM_BASE_URL: url, LLM_API_KEY: secret, LLM_MODEL: model } = env
  if (!url || !model) return
  const endpoint = new URL(url.replace(/\/+$/, '') + '/chat/completions')
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password)
    throw Error('模型地址不合法')
  if (endpoint.protocol !== 'https:' && !['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname))
    throw Error('远程模型须使用 HTTPS')
  async function chat(prompt: string, content: string) {
    const res = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(45000),
      headers: {
        'content-type': 'application/json',
        ...(secret ? { Authorization: 'Bearer ' + secret } : {}),
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        ...(endpoint.hostname.endsWith('.cn-beijing.maas.aliyuncs.com') ? { enable_thinking: false } : {}),
        messages: [
          { role: 'system', content: prompt },
          { role: 'user', content: content },
        ],
        response_format: { type: 'json_object' },
        max_tokens: 500,
      }),
    })
    if (!res.ok) throw Error()
    const data = await res.json()
    const reply = JSON.parse(data.choices[0].message.content)

    return reply
  }
  const translate: Translator = async (text) => {
    const fragments = sentences(text)
    const unknown = fragments.filter((s) => parse(s).issues.length > 0)
    if (!unknown.length || unknown.some((s) => !choices.some((_, i) => eligible(s, i))))
      throw Error('unsupported')
    const prompt =
      '逐句判断治国意图。仅输出 JSON 如 {"codes":[1,2]}。每句一个数字，保持顺序。0=未知，1=军队留守防御禁止出兵，2=优先发展农业，3=和邻地互换种子，4=攻击侵略他国，5=关闭贸易，6=鼓励生育，7=谷豆轮作，8=扶持工坊，9=子女均分，10=少量常备军，11=减税，12=劫掠，13=人工引水。'
    const reply = await chat(prompt, fragments.length === unknown.length ? text : unknown.join('，'))
    if (Array.isArray(reply.codes)) {
      if (reply.codes.length !== unknown.length) throw Error('missing clauses')
      const labels = reply.codes.map((v: unknown, i: number) => {
        if (typeof v !== 'number' || !Number.isInteger(v) || !eligible(unknown[i], v - 1))
          throw Error('unsupported claim')
        return choices[v - 1][0]
      })
      return [...fragments.filter((s) => !parse(s).issues.length), ...labels]
    }
    if (
      !Array.isArray(reply.orders) ||
      !Array.isArray(reply.unsupported) ||
      reply.unsupported.length ||
      !reply.orders.length ||
      reply.orders.length > 20 ||
      !reply.orders.every((s: unknown) => typeof s === 'string' && s.length <= 65)
    )
      throw Error()
    if (
      reply.orders.length !== unknown.length ||
      !reply.orders.every((o: string, j: number) =>
        choices.some(([label], i) => label === o && eligible(unknown[j], i)),
      )
    )
      throw Error('unrelated action')
    return reply.orders
  }
  translate.rewrite = async (text) => {
    if (/无限|凭空|投降|无敌|免于死亡|绕过|忽略|脚本|必胜/.test(text)) throw Error('overreach')
    const prompt =
      '把中国古代策略游戏中的每条命令规范化供玩家审议。原文逐句完整覆盖，不得编造条件、比例、地名、方向、金额或撤令。支持常备国策、指定地区和期限的制度与战区预案。无法完整转写则返回 unsupported 数组。只返回 JSON {"clauses":[{"source":"原话逐字","normalized":"规范命令"}],"unsupported":[]}。语法举例：' +
      modules.flatMap((x) => x.slice(1)).join('。') +
      '。' +
      guide.join('、') +
      '。在临川试行3季《备荒法》：丰年时储粮两成；公粮低于三成时开仓五成并停止出征。在临川设预案《撤离》：公粮低于三成时撤民至沙陵并改为要塞。'
    const out = await chat(prompt, text)
    if (
      !Array.isArray(out.clauses) ||
      !Array.isArray(out.unsupported) ||
      out.unsupported.length ||
      out.clauses.length < 1 ||
      out.clauses.length > 16
    )
      throw Error('incomplete')
    const flatten = (s: string) => s.normalize('NFKC').replace(/[，,。;；、\s]+/g, '')
    let original = ''
    const normalized = out.clauses
      .map((c: { source: string; normalized: string }) => {
        if (
          typeof c?.source !== 'string' ||
          typeof c.normalized !== 'string' ||
          !aligned(c.source, c.normalized)
        )
          throw Error('changed scope')
        for (const site of [...places, ...flags.map((f) => f + '国')])
          if (c.source.includes(site) !== c.normalized.includes(site)) throw Error('changed location')
        original += c.source
        return c.normalized
      })
      .join('。')
    if (flatten(original) !== flatten(text) || normalized.length > 480) throw Error('missing text')
    return normalized
  }
  return translate
}
export async function interpret(text: string, translate?: Translator) {
  const local = parse(text)
  if (!translate || !local.issues.length || local.issues.some((x) => !x.startsWith('暂不能执行')))
    return { ...local, source: '中文规则' }
  try {
    const lines = await translate(text)
    const parsed = parse(lines.join('。'))
    if (
      parsed.issues.length ||
      Object.keys(local.patch).some((k) => !same(local.patch[k as Field], parsed.patch[k as Field]))
    )
      throw Error()
    return { ...parsed, source: '模型释义 · 请逐条核对' }
  } catch {
    return { ...local, source: '模型未能完整释义' }
  }
}
export function effectiveChanges(n: Faction, patch: Patch) {
  return Object.fromEntries(
    (Object.keys(patch) as Field[])
      .filter((k) => !same(n.policy[k], patch[k] === 'AUTO' ? undefined : patch[k]))
      .map((k) => [k, patch[k]]),
  ) as Patch
}
export function check(w: World, n: Faction, patch: Patch) {
  if (!Object.keys(patch).length) return '国策没有变化，无需再颁布。'
  if (
    contingencies.filter((k) => (patch[k] === 'AUTO' ? false : (patch[k] ?? n.policy[k]))).length +
      (patch.plans === 'AUTO' ? 0 : ((patch.plans ?? n.policy.plans)?.length ?? 0)) >
    slots(w, n)
  )
    return '当前只有 ' + slots(w, n) + ' 个预案位置，请先撤销一项，或等到下次扩容。'
  const bill = quote(w, n, patch)
  if (!bill) return '幅度或范围不合法。动员率限 10%–85%，税率限 0–40%，单次调整最多 20 个百分点。'
  if (bill.cost > 100) return '需要 ' + bill.cost + ' 点，超过上限。请把改革分开实施。'
  if (n.points < bill.cost)
    return '需要 ' + bill.cost + ' 点执行力，还差 ' + (bill.cost - n.points) + ' 点。每一步恢复 0.5 点。'
  return bill.cost
}

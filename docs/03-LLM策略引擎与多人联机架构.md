# 《进化：耗材法则》（JINHUA）
## 三、策略编译与持久世界服务端 v3.4

联机版现已提供 WebSocket 视野增量、SQLite 纪事和地貌快照、跨设备阅读回执、账号恢复码与定时副本验证。当前部署的架构边界见[长期世界手册](./08-长期世界与制度实战.md)和[运维说明](../deploy/ecs/README.md)。

[数值规格](./02-数值模型与演化规则引擎.md)规定世界怎样推进。开发优先完成「写国策 → 看代价 → 确认 → 服务器持续结算 → 回来看结果」。[首版联机玩法](./06-联机玩法原型.md)复用 [M0 内核](../packages/shared/README.md)。下文是正式服契约与扩展目标，当前交付范围和仍待验证的能力见[第 7 篇](./07-公网测试服与五阶段玩法.md)。

编译只发生在玩家提出新策略时。模型可以把自由描述翻译为已支持的动作，不能代替服务器报价、决定战果或读取其他玩家的计划。无模型时，中文规则解析也要能完成一局。服务端按同一套资源、情报和时钟规则执行所有已确认的国策。下线、关闭页面、模型故障都不能暂停世界。

## 1. 从自然语言到可执行政令

### 1.1 模型接入与信任边界

网关适配 OpenAI-Compatible Chat Completions。配置仍支持 `baseUrl / model / apiKey`，按部署模式决定由谁提供。

| 部署方式 | 玩家可提交 | 服务端行为 |
| --- | --- | --- |
| 公网多人服（默认） | 已启用的 `providerId`、允许的 `model`、可选的本人临时密钥 | 服务端按供应商目录解析固定端点，拒绝客户端 URL、代理参数、任意请求头和工具调用 |
| 自托管 | 管理员配置的供应商，或由管理员显式开启的自定义三元组 | 自定义端点仅用随该配置提供的凭据。无认证的本地模型必须由管理员显式登记 |

- 默认供应商的 `LLM_BASE_URL / LLM_MODEL / LLM_API_KEY` 是一个完整配置。仅在没有选择其他供应商时整体使用。其他供应商各自绑定凭据，禁止跨端点拼接或逐字段回退。服务端密钥永不返回客户端。个人密钥只在当前会话内存中使用，禁止进入 `localStorage`、数据库、日志、战报、模型上下文或重试错误。
- 端点登记时统一规范为唯一的 `/chat/completions` 路径。公网只允许 HTTPS 和登记的主机、端口、路径。校验解析结果与实际连接地址，拒绝回环、私网、链路本地、保留地址和云元数据地址，禁用重定向，出站网络再做限制。本地推理服务只能走管理员登记的隔离端点。测试接口 `POST /api/llm/test` 和真实编译共用同一出口、限额与超时策略。防护依据见 [OWASP SSRF 防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)。
- 按账号与供应商限制并发、调用次数、输入长度、响应字节和超时。供应商不支持 JSON 模式时可请求纯文本 JSON。结构校验失败只允许一次脱敏重试，失败后保留原策略，不扣点。AI 超时沿用原政策，世界主时钟不等待模型。
- 网关仅发送己方可见情报、公开规则、当前目标与必要的局部状态。模型只返回建议变更和 `rejectedIntents`。客户端流式内容标明“草案”，所有模型文本按不可信纯文本展示。模型无读库、执行脚本或修改世界的权限。

### 1.2 三道审查与短期预演

1. **提取意图**。从玩家描述中提取主体、条件、权益、义务、行动、资金来源与期限。已有参数可直接对应时生成参数差异，新的组合生成结构化条款，仅凭名称陌生不得驳回。未提及字段保持已批准的目标值，避免正在过渡的政策被旧生效值覆盖。
2. **校验结构**。服务端使用同一份运行时 Schema（Zod）生成 TypeScript 类型、模型约束与前端选项。拒绝未知字段、非法枚举、重复 ID、非有限数字、超长列表和超界值。下方类型展示数据形状，范围、关联条件和动态权限由服务端另行检查。
3. **规则裁决与预演**。按当前世界规则版本校验权限、地块、可用动作、预设、互斥、冷却与计价。在隔离副本中以相同已知条件比较维持原策和采纳草案的 10 Tick 结果。未知情报使用公开假设，禁止用预演探测隐藏敌情或消耗真实随机序列。若传令或过渡超过窗口，明确显示“窗口内尚未生效”，另列跨代风险与预计生效范围。

`APPROVED` 表示合法草案，`CONSTRAINED` 表示仅保留明确列出的合法部分，`REJECTED` 不可提交。任何裁剪后的版本必须重新展示差异与报价。模型建议与最终裁决分别记录，只有服务端可以签发可确认草案。

### 1.3 策略与审查契约

```ts
export type ReviewVerdict = 'APPROVED' | 'CONSTRAINED' | 'REJECTED';

export type FemaleCombatPolicy = 'PROTECTED_REAR' | 'LOGISTICS_AUX' | 'EQUAL_COMBAT';
export type CombatDoctrine = 'BLITZ' | 'RAID' | 'SIEGE' | 'SCORCHED' | 'FORTIFY' | 'GUERRILLA';
export type ConquestPolicy = 'ASSIMILATE_WOMEN' | 'MASSACRE' | 'ENSLAVE' | 'AUTONOMY';
export type WelfarePolicy = 'RUTHLESS_YOUTH' | 'FAMILY_CARE' | 'BENEVOLENT_FULL';
export type DescentPolicy = 'MATRILINEAL' | 'PATRILINEAL' | 'BILATERAL';
export type MarriagePolicy = 'CUSTOMARY_UNION' | 'STANDARD_MONOGAMY' | 'MERIT_POLYGAMY';
export type InheritancePolicy = 'LEGITIMATE_ELDEST_SON' | 'EQUAL_CHILDREN' | 'ELDEST_CHILD';
export type MarriageScope = 'OPEN' | 'STRICT_PURITY';
export type FertilityPolicy = 'NORMAL' | 'WARTIME_RATION';
export type Directive<T> = { mode: 'AUTO' } | { mode: 'FIXED'; value: T };
export type TheaterRole = 'GRANARY' | 'FORTRESS' | 'RAID_FRONT' | 'COLONIZE' | 'SCORCHED_BUFFER';

export interface ResourceAllocation {
  agriculture: number;
  military: number;
  childRearing: number;
  expedition: number; // 四项各在 [0,1]，合计 1
}

export interface TheaterDirective {
  tileId: string;
  role: TheaterRole;
  targetTileId?: string;
  combatOverride?: CombatDoctrine;
  conscriptionOverride?: number; // [0.10, 0.85]
}


export type ConditionPredicate =
  | { type: 'TILE_FOOD_RATIO_BELOW'; tileId: string; threshold: number }
  | { type: 'ENEMY_STRENGTH_RATIO_ABOVE'; tileId: string; ratio: number }
  | { type: 'OWN_POP_DECLINING'; tileId: string }
  | { type: 'SEASON_DISASTER_ACTIVE'; disaster: 'DROUGHT' | 'FREEZE' | 'PLAGUE' }
  | { type: 'NEIGHBOR_IS_RAIDING'; tileId: string }
  | { type: 'TILE_DISEASE_ABOVE'; tileId: string; threshold: number }
  | { type: 'GARRISON_BELOW_THRESHOLD'; tileId: string; ratio: number };

export type RuleAction =
  | { type: 'SWITCH_THEATER_ROLE'; tileId: string; role: TheaterRole }
  | { type: 'SHIFT_CONSCRIPTION_DELTA'; tileId: string; delta: number }
  | { type: 'EVACUATE_NONCOMBATANTS'; fromTileId: string; toNeighborId: string }
  | { type: 'SET_COMBAT_DOCTRINE'; tileId: string; doctrine: CombatDoctrine }
  | { type: 'REDIRECT_ATTACK_TARGET'; tileId: string; targetNeighborId: string }
  | { type: 'SET_CONQUEST_POLICY_LOCAL'; tileId: string; policy: ConquestPolicy }
  | { type: 'EMERGENCY_FOOD_TRANSFER'; fromNeighborId: string; toTileId: string };

export interface ConditionalRule {
  id: string;             // 新建时由服务端分配
  ruleName: string;
  anchorTileId: string;
  condition: ConditionPredicate;
  actions: [RuleAction] | [RuleAction, RuleAction] |
           [RuleAction, RuleAction, RuleAction];
  cooldownTicks: number;  // 整数，至少 10
}

export interface PolicyValues {
  conscriptionRate: number;   // [0.10, 0.85]
  femaleCombatPolicy: FemaleCombatPolicy;
  cullIntensity: number;      // [0, 1]
  combatDoctrine: CombatDoctrine;
  attackThreshold: number;    // [0.5, 3]
  expeditionShare: number;    // [0, 0.85]
  retreatLossRatio: number;   // [0.05, 0.50]
  conquestPolicy: ConquestPolicy;
  welfarePolicy: WelfarePolicy;
  descentPolicy: DescentPolicy;
  marriagePolicy: MarriagePolicy;
  inheritancePolicy: InheritancePolicy;
  marriageScope: MarriageScope;
  fertilityPolicy: FertilityPolicy;
  resourceSplit: ResourceAllocation;
}

export type PolicyDirectives = {
  [K in keyof PolicyValues]: Directive<PolicyValues[K]>
};
export type PolicyPatch = Partial<PolicyDirectives>;

// M0 运行时从已注册能力生成的类型。按动作扩展，不按历史名称扩展。
export type SeasonSignal =
  | { signal: 'FREE_STOCK_BELOW'; ratio: number }
  | { signal: 'ATTACKED_LAST_SEASON' };

export type PracticeClause = { clauseId: string } & (
  | { at: 'SEASON_CLOSE'; when: { signal: 'NET_SURPLUS' };
      effect: { op: 'RESERVE_GRAIN'; share: number } }
  | { at: 'SEASON_OPEN'; when: SeasonSignal;
      effect: { op: 'RELEASE_GRAIN'; share: number }
            | { op: 'CAP_EXPEDITION'; maxShare: number }
            | { op: 'CAP_AID'; maxShare: number } }
);

export interface PracticeIR {
  id: string;
  title?: string;
  tileId: string;
  term: { mode: 'STANDING' } | { mode: 'FIXED_TERM'; seasons: number };
  clauses: PracticeClause[];
}

export type PracticeChange =
  | { edit: 'PROPOSE'; draft: Omit<PracticeIR, 'id' | 'clauses'>;
      clauses: Array<NewClause<PracticeClause>> }
  | { edit: 'REVISE'; id: string; baseRevision: number;
      removeIds: string[]; add: Array<NewClause<PracticeClause>>;
      replace: PracticeClause[] }
  | { edit: 'RELEASE'; id: string; baseRevision: number };

type NewClause<T> = T extends unknown ? Omit<T, 'clauseId'> : never;

export interface PracticeRecord {
  practice: PracticeIR;
  revision: number;
  source: 'LOCAL' | 'PLAYER' | 'AI' | 'RECONSTRUCTION';
  parentRefs: Array<{ id: string; revision: number; clauseIds: string[] }>;
  state: 'PENDING' | 'TRIAL' | 'ACTIVE' | 'PAUSED' | 'ENDED';
  firstSeason: number;
  completedSeasons: number;
}

export interface StrategyFrameworkIR {
  doctrineTitle: string;
  policies: PolicyDirectives;
  activeDoctrineIds: string[]; // 当前世界已启用且兼容，最多 3 条
  theaterDirectives: TheaterDirective[]; // 每个己方地块至多一份
  practices: PracticeIR[];             // 仅含已确认的干预，地方实践另存
  conditionalRules: ConditionalRule[];   // 上限随存续代数从 2 增至 4
}

export interface ReviewDetails {
  advisorBriefing: string;
  gaps: Array<{ intent: string; reason: 'NEEDS_CHOICE' | 'MISSING_CAPABILITY'
                | 'UNAUTHORIZED' | 'CONFLICT'; detail: string }>;
  rejectedIntents: Array<{ userPhrase: string; reason: string }>;
  riskWarnings: string[];
  optimizationHints: string[];
}

export type StrategyReviewResult = ReviewDetails & (
  | { verdict: 'REJECTED' }
  | {
      verdict: Exclude<ReviewVerdict, 'REJECTED'>;
      proposalId: string;
      worldId: string;
      factionId: string;
      rulesVersion: string;
      basePolicyVersion: number;
      basedOnTick: number;
      expiresAtTick: number;
      proposedFramework: StrategyFrameworkIR;
      policyCapitalCost: number;
      changes: Array<{ field: string; before: string; after: string }>;
      timeline: Array<{ tileId: string; dueTick: number | null;
                        estimatedTransitionTicks: number | null }>;
      preview: { ticks: 10; assumptions: string[]; observations: string[] };
    }
);

export interface CommitRequest {
  proposalId: string;
  idempotencyKey: string;
}
```

### 1.4 可直接校验的条令示例

玩家要求“全境兵力立刻翻倍，第三军团瞬移到敌都。如果东境粮食跌破三成，把非战斗人员撤到河谷，东境改成焦土缓冲带。”

审查结果为 `CONSTRAINED`。凭空造兵、直接操兵与跨图瞬移分别驳回。假设东境与河谷相邻、均属己方且尚有条令槽位，只新增以下一条。

```json
{
  "id": "rule_east_01",
  "ruleName": "东境焦土撤民预案",
  "anchorTileId": "tile_east",
  "condition": { "type": "TILE_FOOD_RATIO_BELOW", "tileId": "tile_east", "threshold": 0.30 },
  "actions": [
    { "type": "EVACUATE_NONCOMBATANTS", "fromTileId": "tile_east", "toNeighborId": "tile_valley" },
    { "type": "SWITCH_THEATER_ROLE", "tileId": "tile_east", "role": "SCORCHED_BUFFER" }
  ],
  "cooldownTicks": 12
}
```

报价 20 点。若确认时余额为 64，扣费后余 44。假设传令从 Tick 100 开始，东境距母地 2 跳，则 Tick 104 送达，经过 4 Tick 过渡后最早在 107 触发，两动作共享冷却，最早 119 再次触发。河谷在确认前易主则草案失效，确认后、执行前易主则预案跳过且不进入冷却。

### 1.5 逐项干预与恢复自发

建国时 `policies` 的每一项都是 `{ mode: 'AUTO' }`，预设、战区指令、即时条令与跨季安排列表均为空。地块保留当地习俗分布，`AUTO` 不填成全国统一的枚举。空输入、登录、下线、模型不可用均不触发隐式修策。玩家全程旁观时，仿真只依赖世界状态、规则和种子。AI 势力可以另行提出政令，不能替玩家自动立法。

模型返回的 `PolicyPatch` 只包含明确点名的字段，服务端合并至已批准的意图后再验证。缺省键保留原意图，`null` 和带 `value` 的 `AUTO` 一律拒绝。下达“其他照旧”不改变其他字段。“全部恢复自发”须展示将解除的政策、战区指令、预设、即时条令和跨季安排清单，经确认后才移除。超预算时分次预审，不能静默清空。

**示例**　“按母系归族，嫡长子继承家业，婚姻继续由各地自定。”假设此前全为自发，婚姻保持原值，本次只收两项切换的费用，共 `8 + 2 × 18 = 44` 点。

```json
{
  "descentPolicy": { "mode": "FIXED", "value": "MATRILINEAL" },
  "inheritancePolicy": { "mode": "FIXED", "value": "LEGITIMATE_ELDEST_SON" },
  "marriagePolicy": { "mode": "AUTO" }
}
```

审查书提示未登记家庭无嫡出资格，届时回退均分。不能擅自替玩家引入登记婚制。后续“恢复继承自由”只产生 `{"inheritancePolicy":{"mode":"AUTO"}}`。母系制仍生效，其他原有约束不变。两次变更都按各地送达后 18 Tick 过渡，举例时区分法令生效、首次新家户登记与首次分家三个时间点。

- “实行父系制”“所有孩子均分”“一夫一妻”分别对应 `PATRILINEAL`、`EQUAL_CHILDREN`、`STANDARD_MONOGAMY`。不能把父系推断为父权统治，把母系推断为女性独占家业，或将家业继承扩展成王位继承。
- 只说“引入结婚制度”时要求选择具体登记形式，审查书列出可选项。未明确的部分不进入可提交变更。明确要求“不设正式婚制”用 `FIXED(CUSTOMARY_UNION)`，与允许各地自发选择婚制的 `AUTO` 有不同后果。
- 原 `kinshipPolicy` 的四个值拆分至婚姻、通婚范围和生育安排。新契约拒绝旧字段。依赖婚制的原语要求已明确指定相容值，解除时应提示一并卸下冲突原语。若只想改某一项，不能连带解除无关政策。

### 1.6 编译没有名称的新办法

[第 4 篇](./04-制度与策略的生成演化.md)定义生成与传承规则。**世界公开的是可结算的动作及约束。** 历史例子、36 条快捷预设和地方实践记录分别管理。判定一项新制度是否可行时，服务端不检索“允许的制度名”列表。

1. **先作解释**。从已知名称召回可能的解释，但须向玩家展示有实质差别的选择。例如“实行一条鞭法”若未说明合并哪些义务、折缴媒介和兑换条件，先记录待选择项。不存在名称时直接从描述提取这些信息。传说与残卷只作为玩家可见的输入材料。
2. **分解并校验**。核对发起者、授权对象、适用群体、触发事实、输入与输出单位、执行阶段、存续期和冲突字段。按世界版本注册的能力逐项检查。现有 `PolicyPatch`、即时条令与 `PracticeChange` 可以共同组成一份草案。不可分割的承诺作为一个整体通过或驳回。
3. **说明缺口**。有歧义给 `NEEDS_CHOICE`，缺少事实或动作给 `MISSING_CAPABILITY`。不能结算“服役换田”时需明确指出缺少地权登记，不能私自改成增发动员令。全部未决时 `REJECTED` 且无可提交 ID，部分通过时只允许独立条款进入 `CONSTRAINED`。未来增加能力后仍须重新审核。
4. **逐条确认**。按规范化差异报价。列出地方做法中将被覆盖和保留的部分。对超出 10 Tick 的事项显示首个可能执行季、最早可观测后果和终止条件，不把未触发写成零效果。

**河口的可执行草案**　下例是一项长期安排，包含季末留粮、季初开仓和当季避战。标题可以留空。若只保留最后一条并用 `FIXED_TERM` 指定两季，就得到一项有明确结束时间的策略。

```json
{
  "edit": "PROPOSE",
  "draft": {
    "tileId": "tile_estuary",
    "term": { "mode": "STANDING" }
  },
  "clauses": [
    {
      "at": "SEASON_CLOSE",
      "when": { "signal": "NET_SURPLUS" },
      "effect": { "op": "RESERVE_GRAIN", "share": 0.20 }
    },
    {
      "at": "SEASON_OPEN",
      "when": { "signal": "FREE_STOCK_BELOW", "ratio": 0.30 },
      "effect": { "op": "RELEASE_GRAIN", "share": 1 }
    },
    {
      "at": "SEASON_OPEN",
      "when": { "signal": "FREE_STOCK_BELOW", "ratio": 0.30 },
      "effect": { "op": "CAP_EXPEDITION", "maxShare": 0 }
    }
  ]
}
```

`PROPOSE` 和 `add` 中的 ID 由服务端生成。修改或解除须匹配所属势力和基础修订号。修改只作用于明确列出的条款，不能同时删除和替换同一 ID。范围或期限改变时以同一事务撤旧立新，计价按对应条款差异合并。限期到达后移除干预，保留历史和应履行的既有义务，不能因另一份政令的完整快照再次激活。

M0 的 `share` 与 `ratio` 均在 (0,1]，`CAP_EXPEDITION.maxShare` 在 [0,0.85]，`CAP_AID.maxShare` 在 [0,0.1]，`seasons` 为正整数，全部数值必须有限。`CAP_AID` 只限制自动外援，不阻止明确调粮。条款列表不能为空，同一地块每个动作至多一条生效约束，冲突时展示具体条款。`CAP_EXPEDITION` 只能压低实际出征上限，不能借机增加投入、指定目标或绕开战区冷却。按[数值规格第 2 节](./02-数值模型与演化规则引擎.md)计算，该草案需 44 点。

### 1.7 能力扩展与知识隔离

- **新增组合**。当现有动作足够时，保存新产生的 `PracticeIR` 和采用记录即可。各版本的原始条款不可变，复制或拆分时逐条写入来源。决定执行结果的是结构与输入，名称、来源和叙述不得成为额外加成。
- **新增机制**。每个动作由引擎登记稳定标识、版本、参数 Schema、可见输入、适用主体、所需权限、消耗与受益账户、读写冲突、失败与到期处理、确定性执行函数及守恒测试。新机制进入规则版本后扩展类型与预审能力。模型只能组合已登记能力，不能生成可执行代码、修改结算器或指定隐藏数值。
- **自发演化**。本地生成器从压力与已知动作构造候选，使用和模型草案相同的校验器。只有世界写入者能记录试行与采用。地区试行不进入玩家 `practices`，不会改变 `basePolicyVersion`。确认时仍需复核地方授权、冲突和可承担的义务。已过期的玩家安排不能被自治生成器以玩家名义续期。
- **传播与失传**。`PracticeRecord.state` 描述是否执行。另存 `knowledge(holderId, practiceId, revision, clauseId, evidence, learnedAt, lostAt)` 表示哪些人或文书实际携带哪些条款。证据分为亲历、转述和文书。无关的两次独立发现即便规范化内容相同，也有不同 ID 且无父引用。历史索引、模型记忆、过往回放和后台日志不能充当地方知识源。向客户端和外部模型投影时同步过滤来源关系及不可见条款。

## 2. 确认、并发和权限

每个世界只有一个串行写入者。草案持久化、确认、建国、AI 输入和 Tick 结算经过同一队列。模型请求和预演在队列之外处理，不持有写事务。草案只由服务器保存，绑定账号、世界、势力、策略版本、规则版本、涉及地块的归属代号、报价、到期 Tick 和不可变的目标差异。

```mermaid
sequenceDiagram
    actor P as 玩家
    participant API as 网关
    participant C as 模型与规则裁决器
    participant W as 世界写入队列
    participant DB as 持久层
    P->>API: 提交修策意图
    API->>C: 授权后的可见快照、当前目标与规则版本
    C-->>API: 变更、报价、风险与预演
    API->>W: 提交有期限的草案
    W->>DB: 保存草案与所属身份
    API-->>P: 展示审查书
    P->>API: 确认 proposalId 和 idempotencyKey
    API->>W: 携带已认证身份排队
    W->>DB: 开启事务，查重，加载草案与最新权威状态
    alt 已成功的同一请求
        DB-->>W: 原回执
    else 过期、版本冲突或权限变化
        W->>DB: 放弃变更
    else 复核通过
        W->>DB: 扣点、更新目标与冷却、写输入日志和回执、提交
        DB-->>W: 已持久化的序号与应用 Tick
    end
    W-->>API: 返回唯一结果
    API-->>P: 回执或冲突原因
```

### 确认事务的顺序

1. 从已认证会话取得账号与世界权限，校验归属。客户端只提交 `CommitRequest`，不得回传自定价格、目标框架、势力身份或生效时间。先按 `(worldId, accountId, idempotencyKey)` 查回执。同一键与同一请求返回原结果，同键不同请求拒绝。另对 `proposalId` 保证只能成功消费一次，换键重试也不重复扣费。
2. 读取最新已提交 Tick `n`。草案需要 `n < expiresAtTick`、身份一致、势力存续，且策略和规则版本仍匹配。世界时钟自然推进不会单独导致冲突。重新检查受影响地块的归属代号、邻接、保护、当前可见性与可执行权限，拒绝丢失后又夺回的旧地块引用。
3. 以当前目标重新计算差异、改幅、槽位、互斥、预算与冷却。冷却按两次成功确认所在的已提交 Tick 差计算。金额、内容或必要条件变化就返回冲突，不收费，不替玩家接受修改。若预审时世界已变化，客户端可明确请求新草案。
4. 在同一事务内扣点、记录 `lastCommitTick=n`、递增 `policyVersion`、更新全局目标、消费草案并写入唯一的输入记录与回执。记录含 `eventSeq` 和 `applyTick=n+1`。提交成功后才向客户端确认。下一 Tick 仅从该记录创建当地传令，不能重复扣点或改版本。
5. 同一基础版本的两份草案同时确认时，最多一份成功。数据库写入失败不改变内存权威状态。客户端断线后用原键重试，已经成功的回执优先于草案到期检查。AI 与玩家服从同一检查与排序，AI 结果迟到也要经历版本复核。

## 3. 多世界服务、日志与回放

```mermaid
flowchart TB
    subgraph Clients["多端 Web 客户端（随时上线 / 离线挂机 / 实时观战）"]
        UI["React 19 战略终端<br/>离线编年史 + 政令点数槽 + 框架审查卡"]
        MAP["Canvas 2D / PixiJS 暗金战略沙盘<br/>60 FPS 插值 + 离线时间轴回放"]
    end

    subgraph Daemon["长期运行持久世界服务端 (Node.js + TypeScript)"]
        WM["WorldManager<br/>托管长期持久服 + 快进演武服"]
        LOOP["持久化主时钟 Loop<br/>定时推进 WorldTick + 周期灾变 + 断电恢复"]
        ENG["双层确定性演化内核<br/>制度惯性阻尼 + 条件条令 + 显性战争 + 隐性基因耗材"]
        AI["长周期 AI 势力大脑<br/>(随世界时钟按政令点数与冷却合规修策)"]
        WS["WebSocket 实时推送网关<br/>按世界与权限投影增量和离线战报"]
        GW["LLM 受限框架编译网关<br/>(OpenAI-Compatible 通用适配 / 并发限流)"]
    end

    subgraph Storage["持久化存储层 (SQLite WAL / PostgreSQL)"]
        DB1[("worlds & tiles<br/>世界时钟/地貌/疆域快照")]
        DB2[("factions & policies<br/>势力/政令点数/生效与目标框架/隐性基因状态")]
        DB3[("chronicles & snapshots<br/>分权限历史事件和权威快照")]
        DB4[("journal & receipts<br/>有序输入、逐 Tick 日志、确认回执")]
    end

    UI <-->|REST/WS 修策、查询战史| WS
    MAP <--|WS 增量推演流| WS
    WS <--> WM
    WM <--> LOOP
    LOOP <--> ENG
    WM <--> AI
    WS <--> GW
    AI <--> GW
    LOOP <--> Storage
    WS -->|只读已提交投影| Storage
```

### 3.1 写入与恢复边界

首版规划使用 Node.js、TypeScript 和 `node:sqlite` 的 `DatabaseSync`，SQLite 采用 WAL 与 `synchronous=FULL`。世界写入与快照序列化放在独立工作线程。每个世界独立时钟、队列、种子与日志序号。数据库完成提交是系统确认边界，存储介质损坏仍需备份恢复。

| 数据 | 何时写入 | 用途 |
| --- | --- | --- |
| `worlds / factions / policies` | 输入与 Tick 各自的提交事务 | 最新权威头指针、余额、版本、冷却与所有权 |
| `proposals / receipts` | 预审完成、确认事务 | 不可变草案、到期时间、唯一消费与断线重试 |
| `journal` | 每笔已接受输入、每个已完成 Tick | 单调 `eventSeq`、输入内容、规则版本、Tick 边界与状态摘要 |
| `snapshots` | 创世、每 5 个已提交 Tick、规则切换前 | 完整状态、最新纳入的事件序号与校验值，用于加速恢复 |
| `practices / knowledge` | 对应事件的提交事务 | 版本、实际执行、部分传承、遗失与重建，独立于恢复日志 |
| `chronicles / mapFrames` | 每个 Tick 与该 Tick 的日志同一事务 | 离线事件和可见地图帧，供玩家回顾 |

**一次 Tick**　写入者从已提交状态创建工作副本，按 `(applyTick, eventSeq)` 读取已批准的待执行输入，运行六步结算并核对守恒。将输入消费位置、Tick 日志、世界头、状态变更、战报与待发布增量放进同一个事务。成功后再替换内存状态、广播增量。失败则丢弃副本，从同一已提交状态重试。快照可以稍后完成，只能标记其实际包含的日志序号。

**确定性输入**　持久化初始地图、规则与数学版本、随机种子、稳定 ID 分配器、人口分组、逐项干预意图、地方自治状态、分季与分代累计的样本、两仓库存和季内净流量、未完义务、地方试行与候选顺序、条款版本与到期进度、传播关系和知识持有记录、各维度习俗分布、家户和同胞 ID、登记身份、出生顺位、分家标记、成年份额、亲族归属、各地在途队列、临时覆盖、保护期、冷却、围城、代内累计量和未执行命令。建国、重建、AI 最终决策、管理员变更等外部输入必须以已裁决内容落日志。模拟不读取系统时间，不重调模型。摘要使用规范化字段顺序和定点数，排除网络延时、墙钟时间及界面状态。

**重启**　读取最新校验通过的快照，按 `eventSeq` 重放之后的输入和每个已提交 Tick，逐 Tick 比较摘要。即使最后一笔确认发生在最后一个 Tick 之后，也要恢复其扣点、回执和在途输入。重放只恢复模拟状态，不再次发通知、收费或插入历史事件。摘要不一致时尝试更早快照，仍失败则隔离该世界、保留日志并告警。未提交的 Tick 从头执行。首版停机期间冻结模拟时间，重启后从下一 Tick 正常运行。按世界版本重建自发过程并核对候选及采用结果，不能重新请求 LLM 猜测丢失条款。

**恢复算例**　快照在 Tick 100，已提交到 104，另有一笔应用于 105 的确认。此时断电，恢复后应为 Tick 104、余额已扣、该命令排队一次。若写 105 时断电，状态只能是完整的 104 或完整的 105。用最近两份已校验快照和覆盖两者的日志做滚动保留，归档前备份并试恢复。

### 3.2 实时增量、离线摘要与隐私

- WebSocket 订阅校验账号、世界和势力。服务端按当时视野生成己方、可见对手与观战投影。禁止将全量权威状态广播后交给客户端隐藏。投影带 `worldId / tick / cursor`，发现缺口则补拉或取最新授权快照，重复增量按游标去重。
- 按 `(accountId, worldId, factionId)` 保存已确认的 `lastSeenTick` 和事件游标。登录时冻结查询上界，已读 Tick 后的范围为 `(lastSeenTick, currentTick]`，同 Tick 有多页时按游标续读，读完该 Tick 的全部事件才标记已读。客户端确认展示后才前移游标，多个设备取已确认最大连续位置。
- 编年史分别标记地方自主变化、玩家政令与 AI 势力政令。家户志只公开聚合后的制度比例与结果，禁止输出个人档案、隐藏性状与原始家系权重。编年史展示领土变化、伤亡分类、饥荒、补给、改革到达与条令执行结果。事实与归因从事件账本生成，猜测独立标注。历史回放按当时可见范围重建，服务端恢复快照不对玩家开放。目标是让玩家在 30 秒内掌握主要变化。
- 账号、世界、势力三者同时绑定建国、候补、重建和战报。候补确认时再次原子检查空位，避免同一板块被两人占用。灭国后保留旧战史的只读权限，不能用新势力身份继承旧政令、预算或视野。

## 4. 目录与开发路线

近期先把可玩的版本交给玩家。验收以两个独立席位在同一张地图上制定不同策略，双方离线后仍能出现通商、入侵和有代价的自动应对为准。再逐步丰富策略表达和地图。M1–M4 是完整产品需要覆盖的能力，可按一局游戏所需提前接入其中一部分。

```text
jinhua/
├── docs/                                # 策划案与架构规格（v3.4）
│   ├── 01-GDD-核心玩法与世界观.md
│   ├── 02-数值模型与演化规则引擎.md
│   ├── 03-LLM策略引擎与多人联机架构.md
│   ├── 04-制度与策略的生成演化.md
│   ├── 05-信仰组织知识与技术演化.md
│   └── 06-联机玩法原型.md
├── packages/
│   ├── realm/                           # 可玩原型
│   │   ├── client/                      # 舆图、审议、执行状态、编年史
│   │   ├── orders.ts                    # 中文解析、模型释义、差异报价
│   │   ├── campaigns.ts                 # 世界、席位、确认、SQLite 与恢复
│   │   ├── chronicle.ts                 # 联机世界的单步结算与可见信息
│   │   └── server.ts                    # 本机 HTTP 与独立时钟
│   └── shared/                          # 已有 M0 内核，下面部分目录为扩展目标
│       ├── src/schema/                  # StrategyFrameworkIR / ConditionalRule AST / WS 协议
│       ├── src/doctrines/               # 快捷预设与代价
│       ├── src/practices/               # 动作注册、条款生成、执行、传承与失传
│       ├── src/map/                     # 确定性大型 Voronoi 地理地貌与生态位生成器
│       ├── src/sim/                     # 惯性阻尼 + 条件规则引擎 + 显性战争 + 隐性基因内核
│       └── scenarios/                   # M0 固定地图、策略脚本、断言与种子清单
├── apps/
│   ├── server/                          # [规划] 长期运行持久世界服务端
│   │   ├── src/db/storage.ts            # 事务、事件日志、快照、草案与幂等回执
│   │   ├── src/world/manager.ts         # 7x24 主时钟守护、多世界管理、离线编年史与随时入局
│   │   ├── src/llm/compiler.ts          # baseUrl/model/apiKey 受限框架编译器与防越权审查
│   │   └── src/index.ts                 # Express REST + WebSocket 实时推流入口
│   └── web/                             # [规划] React + Canvas 宏观战略沙盘客户端
│       ├── src/components/              # Voronoi 暗金舆图、受限军政终端、LLM 配置弹窗、离线战报、世界大厅
│       └── src/store/gameStore.ts       # 持久世界状态同步与本地会话/LLM 配置管理
├── .env.example                         # [规划] PORT / DATA_DIR / LLM_BASE_URL / LLM_MODEL / LLM_API_KEY
├── package.json
└── pnpm-workspace.yaml
```

### M0 · 离线数值原型

参见[运行与复现实验](../packages/shared/README.md)。以下是设计验收目标，已实现的范围、近似和实测值按原型说明区分。

先用纯函数 `step(state, orderedInputs, rulesVersion)` 和命令行场景运行器验证规则。固定 12 块地、4 个势力、河谷 / 高原 / 绿洲三类地形，使用可复现的邻接表和脚本策略。预设对照组只启用[第 5 节](./02-数值模型与演化规则引擎.md)的三项。制度生成组禁用全部具名预设和历史解释，仅提供基础动作与当地问题。无需 LLM、数据库、WebSocket 或前端。

| 验收项 | 场景与通过条件 |
| --- | --- |
| 百代人口 | 单地对照使用数值规格第 4 节基线，`Y=6000`、`C=20000`、初始库存 0、动员率 0.20、军屯无出击，锁定基线政策与同质习俗，禁用突变与灾害。跑 6000 Tick，四池与初值一致。四池同时缩放至 80% 或 120% 后再各跑百代，末代总人口距 4840 不超过 1% |
| 全程自发 | 新建世界不传策略、不调用模型，跑 100 代。无玩家政令与扣费，家户与战争正常结算。保留有两种以上习俗的对照地，验证 40%、60%、40% 样本对应下一代 43%。相同种子重放结果相同 |
| 制度干预 | 只固定亲系，检查婚制和继承仍演变。改父系后既有子女归属不变，双亲血脉各半。分别测试不登记、一夫一妻、嫡长子、全体均分、无嫡子回退、长子死亡与跨地分家。传令中和分家前后中断恢复均无重复分配 |
| 无名发明 | 移除所有历史名称和预设，禁用模型与人工干预。以固定历史收支样本提供季末余粮、曾经发生的跨地调拨与随后缺粮记录，授权当地管理仓粮，不预置任何制度条款。要求生成包含留粮与开仓的可执行新组合，记录试行的实付、结果与去留。另用出征时遇袭的边塞场景生成限期策略 |
| 局部传播与失传 | 甲传给乙一条开仓办法，乙看不到其余条款。甲停用后若仍有口传则可复行，知识与文书均断绝后不能从日志恢复该地知识。丙无接触独立生成同样条款时不得伪造师承 |
| 语义与时序 | 同名不同条款分别结算，异名同条款得到相同账目。按河口算例验证两仓合计 160、28% 同时触发、30% 不触发。恢复后不重复入仓或重启已到期策略 |
| 守恒与冲突 | 每步断言资源比例和为 1，所有库存及人口非负，每 Tick 对账。覆盖三方争城、互攻换地、归途被切断、调粮争用、空地、断路、失守后撤离与灾变边界。反转地块遍历顺序不得改变结果 |
| 条件性优势 | 相同种子轮换出生地与制度，配对比较丰年与旱灾、边防与进攻。记录领土、人口、存粮、后代份额和存续代数，至少两种环境下出现不同方案的可复现优势。对单一方案全面占优的情况追溯公式，不要求某项制度必亡 |
| 确定性 | 固定规则、地图、种子、输入。连续运行、切换墙钟流速、从中途序列化状态续跑三组逐 Tick 摘要相同。等比例随机减员不得产生额外定向性状奖励，混合来源的统计量可手算复核 |
| 离线公平 | 相同决策脚本只改变允许修策的时间。标准服每天 360 Tick，分别每 180、120、6 Tick 检查一次，均受实际余额与冷却限制。至少 30 个种子轮换出生地，运行 30 个模拟日。两种低频组与高频组的存续率差距初定不超过 10 个百分点，并公布剩余点数、溢出与人口差异 |

**复测参考**

- 和平人口按基线、80%、120% 三组独立运行。按上述公式单独推算，100 代后的总人口依次约为 4840、4836.80、4841.91。验收时同时检查各代的人口收支，不能仅比较末代总数。这些是单地公式的参考值，完整引擎和多势力平衡仍待验证。
- 资源过渡至少覆盖 2000 组起点与目标，分别取保真度 1、0.92、0.45，推进中第 6、12 Tick 再改目标。逐 Tick 校验定点总和恰为 1000000、各分量非负，最终 500 Tick 内到位。直接测试插值函数时允许全范围目标，走政令接口时另验单次改幅限制。
- 复现舍入边界可用百万分单位的当前值 `[695975,30396,154038,119591]` 和目标值 `[695979,30392,154035,119594]`。若逐项变化不足半个单位，连续取整会保持原状。按到位阈值应一次切换到目标，并结束该组摩擦。

场景输入、期望值、失败种子和首个差异 Tick 必须可保存与复跑。上述阈值是验收目标，未执行的场景不得标记通过。若不满足，先调整规则或初值并记录原因，再进入后续阶段。

### M1–M4

| 阶段 | 范围 | 完成证据 |
| --- | --- | --- |
| M1 完整规则 | 生成正式地图，统一运行时 Schema、政令仲裁、传令队列、条令与原语注册表 | 7 个谓词、7 个动作逐条测试，文档双动作示例能往返编译。按第 4 篇逐项增加地权、征收、货币、兵役和委托能力，至少跑通一项跨领域义务。36 条预设独立验收，缺能力必须明确报告。重复修策后分配仍守恒 |
| M2 持久世界与编译 | 多世界、SQLite、网关、AI、离线事件与增量 | 同版双确认仅成功一次，重试不重复扣费。失地、过期、违规端点与跨供应商凭据测试通过。快照间任意阶段中断后状态与连续运行一致 |
| M3 战略沙盘 | React、Canvas / PixiJS、审查书、过渡进度、条令与历史回放 | 能切换单项自发与指定状态，查看家户志、制度分支、执行缺口与残篇。能追溯政令从审批至当地生效的时间，分辨事实与推测。断线补拉无缺失、无重复、无越权数据 |
| M4 联机与平衡 | 持久服及演武服多账号长跑，验证新手保护、满图候补、灭国重建、灾害与制度差异 | 复跑 M0 基线，对照真实修策频率与战报理解度，验证恢复演练与跨世界隔离，记录平衡调整前后的差异 |

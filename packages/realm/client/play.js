const $ = (id) => document.getElementById(id)
const show = (id, visible) => {
  $(id).hidden = !visible
}
const clean = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const num = (n) => n.toLocaleString('zh-CN')
const icons = {
  arrow: 'M3 12h17m-6-6 6 6-6 6',
  users:
    'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M16 4a4 4 0 0 1 0 8m2 3a5 5 0 0 1 4 5v1M12 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  scroll:
    'M5 18V5a2 2 0 0 1 2-2h13M7 3a2 2 0 0 1 2 2v2h13V5a2 2 0 0 0-4 0v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-1h12v1a2 2 0 0 0 2 2M8 11h7m-7 3h6',
  sword: 'm3 3 5 1 12 12-4 4L4 8zM14 21l7-7m-3 4 4 4m-10-14 4-4 5-1-1 5-4 4M3 14l7 7m-4-3-4 4',
  grain:
    'M5 22 18 9m-3 3Q13 4 22 2q0 8-7 10ZM11 16Q4 14 6 7q6 2 5 9Zm0 0q4 6 10 1-4-5-10-1ZM7 20q-6-1-5-7 5 1 5 7',
  flag: 'M5 22V3c5-4 9 4 16 0v11c-6 4-10-4-16 0',
  book: 'M12 21c-4-3-6-3-10-2V4c5-2 7-1 10 1 3-2 6-3 10-1v15c-4-1-7-1-10 2Zm0-16v16',
  castle: 'M3 21h18M5 21v-9h14v9M3 12l9-5 9 5M12 7V2l6 2-6 1M9 21v-5h6v5M3 12h18',
  pen: 'm14 5-9 9-2 7 7-2 9-9zM14 5l4-3 4 4-3 4M6 14l4 4',
  link: 'M9 15l6-6m-1 8-2 2a5 5 0 0 1-7-7l2-2m3-3 2-2a5 5 0 0 1 7 7l-2 2',
  trade: 'M2 7h19l-4-4M22 17H3l4 4',
  heart: 'M12 21 3 12a6 6 0 0 1 9-8 6 6 0 0 1 9 8z',
}
const icon = (k) =>
  `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7" aria-hidden="true"><path d="${icons[k]}"/></svg>`
const colors = ['#22605a', '#9d392c', '#3d5079', '#875411', '#656e29', '#805070', '#8a3e4d', '#285878']
const color = (i) => (i < 0 ? '#625b4b' : colors[i] || ['#614068', '#566333', '#904d32'][i % 3])
const seal = (n, big = false) =>
  `<span class="sigil ${big ? 'big' : ''}" style="--ink:${color(n.id)}">${n.name[0]}${n.id >= 16 ? n.id : ''}</span>`
const snippets = [
  '通商守土',
  '农耕立国',
  '应急预案',
  '对敌禁运',
  '开疆拓土',
  '家户制度',
  '因时制宜',
  '恢复自治',
]
const storage = {
  get(k) {
    try {
      return JSON.parse(localStorage.getItem('jh-' + k))
    } catch {
      return null
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('jh-' + k, JSON.stringify(v))
      return true
    } catch {
      return false
    }
  },
}

let boardSize = 12,
  scale = 1
function mapMarker(t, focus, activity) {
  const [x, y] = t.geometry?.center ?? centers[t.id]
  const affiliation = t.owner < 0 ? '无主地' : stateName(t.owner) + (t.capital ? '都城' : '领地')
  const label = `${t.name} · ${affiliation} · ${t.biome}`
  const status = t.owner < 0 ? 'neutral' : t.owner === focus ? 'mine' : ''
  return `<button class="${t.geometry ? 'district' : 'town'} ${status}" data-tile="${t.id}"
    style="--ink:${color(t.owner)};--x:${x / 10}%;--y:${y / 5.6}%"
    title="${label}" aria-label="${label}">
    <span class="tag">${t.capital ? icon('castle') : '<i></i>'}${t.name}</span>
    ${t.owner < 0 ? '' : '<span class="affiliation">' + affiliation + '</span>'}
    ${activity ? '<span class="activity ' + activity.kind + '">' + icon(activity.kind === 'trade' ? 'trade' : 'sword') + '</span>' : ''}
  </button>`
}
function districtMap(map, focus, actions) {
  const box = $('map')
  const wide = map.length > 64 ? 1650 : 1130
  box.style.width = Math.max(900, wide * scale) + 'px'
  box.style.height = Math.max(450, wide * scale * 0.59) + 'px'
  const routes = actions
    .map((e) => {
      const a = map[e.from].geometry.center,
        b = map[e.tile].geometry.center
      return `<path class="route" stroke="${e.kind === 'war' ? '#b32c17' : '#16735d'}" d="M${a} L${b}"/>`
    })
    .join('')
  $('borders').innerHTML = mapRegions(map, focus) + routes
  $('markers').innerHTML = map.map((t) => mapMarker(t, focus)).join('')
}
function locate() {
  const n = data.me && !data.me.dead ? data.me.id : selected
  const t = data.map.find((t) => t.owner === n && t.capital)
  if (!t?.geometry) return
  const [x, y] = t.geometry.center,
    panel = $('viewport')
  panel.scrollTo({
    left: (x / 1000) * $('map').offsetWidth - panel.clientWidth / 2,
    top: (y / 560) * $('map').offsetHeight - panel.clientHeight / 2,
  })
}
function zoom(change) {
  scale = Math.min(1.7, Math.max(0.8, scale + change))
  mapKey = null
  drawMap()
  locate()
}
$('locate').onclick = locate
$('plus').onclick = () => zoom(0.22)
$('minus').onclick = () => zoom(-0.22)
let drag
$('viewport').addEventListener('pointerdown', (e) => {
  if (!data?.map[0].geometry || e.pointerType === 'touch') return
  drag = { x: e.clientX, y: e.clientY, left: $('viewport').scrollLeft, top: $('viewport').scrollTop }
})
$('viewport').addEventListener('pointermove', (e) => {
  if (!drag || !e.buttons) return
  const dx = drag.x - e.clientX,
    dy = drag.y - e.clientY
  if (Math.abs(dx) + Math.abs(dy) > 8) {
    $('viewport').setPointerCapture(e.pointerId)
    $('viewport').scrollTo(drag.left + dx, drag.top + dy)
  }
})
window.addEventListener('pointerup', () => {
  drag = null
})

function profile() {
  if (library.account) {
    const current = library.worlds.some((w) => w.room === room)
    modal(`<h2>${clean(library.account)}</h2><p>登录同一账号即可在其他设备上继续。</p>
     ${room && token && !current ? '<button class="primary" id="bind">绑定本局到账号</button>' : ''}
     <div class="saved">${library.worlds.map((x) => '<a href="/?room=' + x.room + '">世界 ' + x.room.toUpperCase() + ' · 第 ' + x.head + ' 步</a>').join('')}</div>
     ${window.council.profileActions()}<button class="link" id="logout">退出账号</button>`)
  } else {
    modal(`<div class="eyebrow">我的世界</div><h2>登录或注册</h2><p>用同一账号接续国策，席位保存在服务器上。</p>
    <form id="identity"><label>账号<input id="username" autocomplete="username" minlength="2" maxlength="24" required placeholder="2–24 个字"></label>
     <label>密码<input type="password" id="password" minlength="10" maxlength="128" autocomplete="current-password" required placeholder="至少 10 位"></label>
     ${library.invite ? '<label>注册邀请码<input id="invitation"></label>' : ''}
     <p id="authError" role="alert"></p><div class="identity-buttons"><button class="primary" name="login">登录</button><button name="register">注册并登录</button></div>
    </form>${window.council.profileActions()}`)
    $('identity').onsubmit = async (e) => {
      e.preventDefault()
      try {
        await api(e.submitter?.name || 'login', {
          name: $('username').value,
          pass: $('password').value,
          invite: $('invitation')?.value,
        })
        library = await api('guide')
        $('dialog').close()
        if (room) await sync(true)
        else render()
        notify('已登录 · ' + library.account)
      } catch (err) {
        $('authError').textContent = err.message
      }
    }
  }
}
$('profile').onclick = () => profile()
$('browse').onclick = async () => {
  try {
    const list = await api('lobby')
    modal(
      '<div class="eyebrow">大陆大厅</div><h2>加入公开世界</h2><p>可接手空缺国家，或在大地图的无主地建国。满员可候补。</p>' +
        (list.length
          ? list
              .map(
                (w) =>
                  '<a class="summaryTown hall" href="/?room=' +
                  w.id +
                  '"><b>' +
                  w.id.toUpperCase() +
                  ' · ' +
                  w.extent +
                  ' 地 · ' +
                  (w.speed === 2000 ? '演武' : '标准') +
                  '服</b><small>' +
                  date(w.tick) +
                  ' · ' +
                  w.players +
                  ' 席有人 · ' +
                  w.seats +
                  ' 国可接手 · ' +
                  w.frontier +
                  ' 处可建国</small></a>',
              )
              .join('')
          : '<p>暂无公开招募。新建时勾选「在大厅公开招募其他玩家」即可开放自己的世界。</p>'),
    )
  } catch (err) {
    notify(err.message)
  }
}
function neighborStates() {
  if (!data.me) return []
  const mine = data.me.id
  const near = new Set(
    data.map.filter((t) => t.owner === mine).flatMap((t) => t.near.map((i) => data.map[i].owner)),
  )
  return data.states.filter((n) => n.id !== mine && near.has(n.id))
}
function civic() {
  const m = data.me
  const countries = neighborStates()
  $('ministry').innerHTML =
    `<div class="caption"><h3>邻国往来</h3><button class="link" data-panel="rank">大陆榜</button></div>
   <div class="relations">${countries.map((n) => `<button data-foreign="${n.id}">${seal(n)}<b>${n.name}</b> ${n.relation || '未立约'} <small>互信 ${n.trust}</small></button>`).join('') || '<p>暂无接壤邻国，可等待边疆开拓。</p>'}</div>`
  if (m.laws?.length)
    $('active').insertAdjacentHTML(
      'beforeend',
      '<h3 class="laws">法令与约定</h3>' +
        m.laws
          .map(
            (l) =>
              `<div class="decree"><div>${clean(l.name.replace(/^外交(\d+)/, (_, i) => stateName(+i) + '邦交'))}<small>${clean(l.label)}</small></div>${!m.dead ? '<button class="link" data-revoke="' + (l.plan ? '预案' : '') + '《' + clean(l.name) + '》' + '">撤销</button>' : ''}</div>`,
          )
          .join(''),
    )
}
const buttons = (items) =>
  '<div class="terms">' +
  items.map((x) => `<button data-phrase="${clean(x)}">${clean(x)}</button>`).join('') +
  '</div>'
function panel(kind, foreign) {
  const countries = neighborStates()
  if (kind === 'rank') {
    modal(
      '<div class="eyebrow">当前疆域 · 第 ' +
        data.tick +
        ' 步</div><h2>大陆榜</h2><p>疆域按当前领地计。人口与后裔按上一代末的公开普查计。</p>' +
        data.states
          .slice()
          .sort((a, b) => b.size - a.size)
          .map(
            (n) =>
              `<div class="decree">${seal(n)} <b>${n.name}</b> ${n.size} 地 <small>人口 ${num(n.population ?? 0)} · 后裔 ${num(n.lineage ?? 0)}（${n.ancestry}%） · 存续 ${n.survived} 代</small></div>`,
          )
          .join('') +
        '<h3>历代纪元</h3>' +
        ((data.honors || [])
          .slice()
          .reverse()
          .map(
            (r) =>
              '<p>第 ' +
              r.generation +
              ' 代 · 疆域 ' +
              r.territory.join('、') +
              '，人口 ' +
              r.population.join('、') +
              '，传承 ' +
              r.lineage.join('、') +
              '，存续 ' +
              r.endurance.join('、') +
              '</p>',
          )
          .join('') || '<p>每五代结算各自的成就，世界继续运行。</p>'),
    )
  } else if (kind === 'relations') {
    const n = countries.find((n) => n.id === foreign) ?? countries[0]
    modal(`<div class="eyebrow">使节与商路</div><h2>对外方略</h2><p>按国策自动往来。结盟、停战须对方回应，单方宣战立即影响下一次外交结算。诈和可换取两季停战，随后背盟。臣服的一方每季要付贡粮。</p>
    <div class="terms">${countries.map((a) => `<button data-foreign="${a.id}">${a.name} · ${a.relation || '未立约'}</button>`).join('')}</div>
    ${n ? '<h3>' + n.name + ' · 互信 ' + n.trust + '</h3>' + buttons([...(n.reply ? ['与' + n.name + '签订《复约》：约期' + n.reply] : []), '与' + n.name + '签订《通商约》：约期3季，每季以木材2份换矿石1份，违约赔粮10份', '与' + n.name + '签订《河盟》：约期3季，互不侵犯、互免关税、灾年援粮100份', '与' + n.name + '结盟', '向' + n.name + '宣战', '与' + n.name + '停战', '向' + n.name + '臣服', '接受' + n.name + '臣服', '向' + n.name + '传艺', '对' + n.name + '诈和', '对' + n.name + '毁约', '与' + n.name + '绝交']) : ''}
    <h3>市场报价</h3><p>买方写最高到岸价，卖方写税前底价。每季每地至多一批工坊商品。每份 1–200 粮，出口税 0–50%。点地名查实际库存。</p>
    ${buttons(library.blueprints.slice(4))}<p>木材、矿石、纸张、墨、金属、指南针、采掘工具、印刷器、水轮、蒸汽机、发电机、计算机。</p>`)
  } else if (kind === 'law') {
    modal(`<div class="eyebrow">自定制度</div><h2>起一部新法</h2><p>给制度起名，用分号分条。用“且”连接条件，用“并”合并动作。同名修订将替换旧法。选例后仍可改写。</p>
    ${buttons(['在' + data.map[data.me.capital].name + '试行三季《备荒法》：丰年时储粮两成；公粮低于三成时开仓五成并停止出征', ...library.blueprints.slice(0, 4)])}
    <h3>战区预案</h3><p>以地名指定一个战区。满足条件时，整条预案同时执行。临时改令持续四步，默认冷却十二步。</p>
    ${buttons([
      '在' + data.map[data.me.capital].name + '设预案《坚守》：公粮低于三成时改为要塞并固守',
      ...data.map[data.me.capital].near
        .filter((i) => data.map[i].owner === data.me.id)
        .slice(0, 1)
        .map(
          (i) =>
            '在' +
            data.map[data.me.capital].name +
            '设预案《应急》：敌我比超过150%时撤民至' +
            data.map[i].name +
            '并改为焦土缓冲带',
        ),
    ])}
    <h3>可以观察的情形</h3><p>丰年、旱季、冰期、大疫、地动、缺粮、遭袭、民变、无战事、公粮低于三成、人口不足3000、驻军低于200。</p>
    <h3>可以做的事</h3><p>储粮、开仓、减税、减役、限征可加成数或百分比。也能写固守、增兵、劫掠、闭市、赈济百姓、停止外援等。每条至多四个条件和四个动作。</p>`)
  } else {
    modal(`<div class="eyebrow">当代见闻</div><h2>文明志</h2><p>点开具体地区查看当地信仰、家户、工坊与民间制度。</p>
   ${data.map
     .filter((t) => t.owner === data.me.id)
     .map(
       (t) =>
         `<button class="summaryTown" data-tile="${t.id}"><b>${t.name} · ${t.biome}</b><small>${[t.club, t.invention, ...t.crafts, ...t.institutions].filter(Boolean).join('、') || '地方习俗尚在形成'}</small></button>`,
     )
     .join('')}`)
  }
}
function chronicleDetails(t) {
  const culture =
    ['母系归族', '父系归族', '双系归族'][t.customs.descent] +
    ' · ' +
    ['习俗婚姻', '一夫一妻', '军功配婚'][t.customs.marriage] +
    ' · ' +
    ['子女均分', '嫡长子继承', '长子女继承'][t.customs.inheritance]
  return `<h3>风土与技艺</h3><p>常见家制 · ${culture}<br/>信仰 · ${t.faith.map((f) => f.name + (f.branch ? '支派' : '') + ' ' + f.share + '%').join('、') || '尚未形成'}<br/>结社 · ${t.club || '无'}　移民待遇覆盖 ${t.settlers} 人<br/>当地规矩 · ${t.institutions.join('、') || '自发治理'}<br/>生效新法 · ${t.laws.map(clean).join('、') || '无'}<br/>已掌握 · ${t.crafts.join('、') || '仍在试制'}<br/>组合工艺 · ${t.invention || '尚无'}<br/>专储 ${t.reserves} 粮 · ${t.materials.join('、')}</p>`
}
async function join(province) {
  if (library.hosted && !library.account) return profile()
  const joined = await api('join', {
    player: selected,
    speed,
    size: boardSize,
    seed: data.seed,
    province,
    listed: $('listed').checked,
  })
  room = joined.room
  token = joined.token || null
  draft = null
  $('order').value = ''
  $('error').textContent = ''
  show('bill', false)
  show('compose', true)
  since = null
  back = null
  history.replaceState(null, '', '/?room=' + room)
  if (token) {
    if (!storage.set(room, token)) notify('浏览器限制了本机存档，关闭后将无法恢复席位。')
    storage.set('worlds', [
      { id: room, name: province === undefined ? stateName(selected) : '新国' },
      ...(storage.get('worlds') || []).filter((s) => s.id !== room),
    ])
  }
  library = await api('guide')
  await sync(true)
  window.scrollTo({ top: 0 })
  locate()
}
$('waiting').onclick = async () => {
  if (!library.account) return profile()
  try {
    await api('wait', { wait: !data.queue?.rank })
    await sync(true)
  } catch (err) {
    notify(err.message)
  }
}

let back
let room = new URL(location.href).searchParams.get('room') || ''
let token = room ? storage.get(room) : null
let data,
  library,
  selected = 0,
  speed = 'fast',
  draft,
  tab = '本国',
  since = storage.get('seen-' + room),
  timer,
  loading = false,
  revision = 0,
  selectedTile
const stateName = (i) => data.states.find((s) => s.id === i)?.name || '无主地'
const span = (t) =>
  t < 60 ? t + ' 秒' : t < 3600 ? Math.round(t / 60) + ' 分钟' : Number((t / 3600).toFixed(1)) + ' 小时'
function date(t) {
  const turn = Math.max(0, t - 1)
  return `第 ${Math.floor(turn / 60) + 1} 代 · ${Math.floor((turn % 60) / 12) + 1} 季`
}
const until = (t) => span((t * data.interval) / 1000)
function notify(msg) {
  $('toast').textContent = msg
  show('toast', true)
  clearTimeout(timer)
  timer = setTimeout(() => show('toast', false), 3700)
}
function modal(html) {
  $('inside').innerHTML = html
  if (!$('dialog').open) $('dialog').showModal()
  $('dialog').scrollTop = 0
}
$('close').onclick = () => $('dialog').close()
$('dialog').onclose = () => {
  selectedTile = undefined
}
$('dialog').onclick = (e) => {
  if (e.target === $('dialog')) $('dialog').close()
}
async function api(route, body) {
  const res = await fetch('/api/' + route + '?room=' + encodeURIComponent(room) + '&size=' + boardSize, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if ([502, 503, 504].includes(res.status)) throw new TypeError('连接暂时中断，请稍后重试。')
  const result = await res.json()
  if (!res.ok) throw Error(result.error || '未能连接服务器')
  return result
}

const vertices = [
  [
    [0, 0],
    [270, 0],
    [487, 0],
    [739, 0],
    [1000, 0],
  ],
  [
    [0, 190],
    [234, 172],
    [504, 204],
    [765, 171],
    [1000, 205],
  ],
  [
    [0, 362],
    [271, 385],
    [489, 353],
    [712, 390],
    [1000, 355],
  ],
  [
    [0, 560],
    [245, 560],
    [518, 560],
    [748, 560],
    [1000, 560],
  ],
]
const centers = [
  [126, 125],
  [366, 118],
  [630, 118],
  [862, 122],
  [117, 281],
  [370, 282],
  [616, 263],
  [865, 282],
  [142, 435],
  [380, 434],
  [610, 439],
  [863, 434],
]
function border(a, b) {
  if ((a[0] > b[0] && Math.abs(a[0] - b[0]) > 100) || (a[1] > b[1] && Math.abs(a[1] - b[1]) > 100))
    return border(b, a).reverse()
  const [x, y] = a,
    dx = b[0] - x,
    dy = b[1] - y
  if ((!dy && (y === 0 || y === 560)) || (!dx && (x === 0 || x === 1000))) return [a, b]
  return Array.from({ length: 28 }, (_, i) => {
    const p = i / 27
    const f =
      Math.sin(p * Math.PI) *
      (0.052 * Math.sin(p * 10 + x + y) + 0.022 * Math.sin(p * 33 + y) + 0.014 * Math.cos(p * 71 + x))
    return [x + p * dx + f * dy, y + p * dy - f * dx].map(Math.round)
  })
}
function region(i) {
  const y = Math.floor(i / 4),
    x = i % 4
  const v = [vertices[y][x], vertices[y][x + 1], vertices[y + 1][x + 1], vertices[y + 1][x]]
  return v.flatMap((a, j) => border(a, v[(j + 1) % 4]).slice(0, -1))
}
function mapRegions(map, focus) {
  const big = !!map[0].geometry
  const [mine, neutral, foreign] = big ? [0.5, 0.045, 0.32] : [0.24, 0.03, 0.115]
  const frontier = new Set()
  const regions = map.map((t) => {
    const points = t.geometry?.outline ?? region(t.id)
    const selected = t.owner === focus
    if (selected) {
      // Adjacent polygons traverse their shared edge in opposite directions.
      points.forEach((a, i) => {
        const b = points[(i + 1) % points.length]
        if (!frontier.delete(`M${b}L${a}`)) frontier.add(`M${a}L${b}`)
      })
    }
    const shade = color(t.owner)
    const opacity = selected ? mine : t.owner < 0 ? neutral : foreign
    const line = big
      ? 'stroke="#604f37" stroke-width="0.75"'
      : `stroke="${shade}" stroke-dasharray="4 3" stroke-width="1.35"`
    return `<polygon points="${points.join(' ')}" fill="${shade}" fill-opacity="${opacity}" ${line}/>`
  })
  const highlight = `<path d="${[...frontier].join('')}" fill="none" stroke="#fff0a9" stroke-width="${big ? 1.7 : 2.6}" stroke-linecap="round"/>`
  return regions.join('') + highlight
}
let mapKey
function drawMap() {
  const { map, states, events, me, tick } = data
  const focus = me && !me.dead ? me.id : selected >= 0 ? selected : null
  const big = !!map[0].geometry
  show('atlasBar', big)
  $('viewport').classList.toggle('bigmap', big)
  if (big)
    $('sizeName').textContent =
      map.length + ' 地 · ' + (room ? date(tick) + ' · ' + data.climate : '拖动查看各地')
  const actions = events
    .filter(
      (e) =>
        e.from !== undefined &&
        tick - e.tick < 14 &&
        (e.kind === 'war' || (e.kind === 'trade' && !e.line.includes('取消'))),
    )
    .slice(0, 4)
  const signature = JSON.stringify([
    map.map((t) => [t.owner, t.capital, t.geometry?.center]),
    focus,
    actions,
    !!me,
  ])
  $('era').innerHTML = room ? `<b>${date(tick)}</b><span>${data.climate}</span>` : '天下舆图'
  if (signature === mapKey) return
  mapKey = signature
  if (big) return districtMap(map, focus, actions)
  $('map').style.cssText = ''
  const lines = actions
    .map((e) => {
      const a = centers[e.from],
        b = centers[e.tile]
      const d = `M${a} Q${(a[0] + b[0]) / 2 + 24} ${(a[1] + b[1]) / 2 - 32} ${b}`
      return `<path class="route" stroke="${e.kind === 'trade' ? '#057968' : '#bd2b18'}" d="${d}"/>`
    })
    .join('')
  $('borders').innerHTML = mapRegions(map, focus) + lines
  $('markers').innerHTML = map
    .map((t) => {
      const activity = actions.find((a) => a.tile === t.id || a.from === t.id)
      return mapMarker(t, focus, activity)
    })
    .join('')
  $('legend').innerHTML =
    states
      .filter((n) => !n.dead && n.size)
      .slice(0, 6)
      .map(
        (n) =>
          `<span><i style="background:${color(n.id)}"></i>${n.name}${n.id === me?.id ? ' · 我' : ''}</span>`,
      )
      .join('') + (map.some((t) => t.owner < 0) ? '<span>◇ 无主地</span>' : '')
}

function lobby() {
  const list = data.states.filter((n) => !n.dead)
  show('sizes', !room)
  show('listedRow', !room)
  show(
    'waiting',
    !!room && (data.queue?.rank > 0 || (!list.some((n) => !n.claimed) && !data.map.some((t) => t.canFound))),
  )
  $('waiting').textContent = data.queue?.rank ? '候补第 ' + data.queue.rank + ' 位 · 退出候补' : '申请候补'
  $('joinHint').textContent =
    data.extent === 12 ? '首代免战 · 每代五季 · 四个初始国家' : '八国并立 · 可在无主地另行建国'
  const available = list.filter((n) => !n.claimed && !n.dead)
  if (!available.some((n) => n.id === selected)) selected = available[0]?.id ?? -1
  const chosen = available.find((n) => n.id === selected)
  $('lobbyLabel').textContent = data.me?.dead
    ? data.me.name + '已灭国 · 可在本局重新入主'
    : room
      ? '加入世界 · ' + room.toUpperCase()
      : '新建世界'
  $('nations').innerHTML = list
    .map(
      (n) =>
        `<button class="nation ${n.id === selected ? 'selected' : ''}" style="--ink:${color(n.id)}" data-country="${n.id}" ${n.claimed || n.dead ? 'disabled' : ''}>${seal(n, true)}<span><b>${n.name}</b><small>${n.dead ? '已灭亡' : n.claimed ? '已有玩家' : data.map[n.capital].name + '为都'}</small></span></button>`,
    )
    .join('')
  show('tempo', !room)
  $('join').disabled = !chosen || !!data.paused
  $('join').innerHTML = chosen ? '执掌' + chosen.name + icon('arrow') : '暂无空位，可旁观'
  if (room) $('joinHint').textContent = '此世界已运行 ' + data.tick + ' 步 · 从现有局势接手'
  if (!room && library.account) {
    $('resume').innerHTML = library.worlds
      .map(
        (r) =>
          '<a href="/?room=' + r.room + '">继续世界 · ' + r.room.toUpperCase() + ' · ' + r.head + ' 步</a>',
      )
      .join('')
  } else if (!room) {
    const worlds = storage.get('worlds') || []
    $('resume').innerHTML = worlds
      .filter((s) => storage.get(s.id))
      .map(
        (s) =>
          `<a href="/?room=${encodeURIComponent(s.id)}">回到${clean(s.name)} · ${clean(s.id.toUpperCase())} ${icon('arrow')}</a>`,
      )
      .join('')
  }
  if (data.me?.dead) return
  const ts = data.map.filter((t) => t.owner === selected)
  const neighbors = [
    ...new Set(
      ts.flatMap((t) => t.near.map((i) => data.map[i].owner)).filter((i) => i >= 0 && i !== selected),
    ),
  ]
  $('chronicle').innerHTML = chosen
    ? `<div class="caption"><h2>${icon('flag')}${chosen.name}形势</h2><span>${ts.length} 块领地</span></div>
  <div class="situation">${ts.map((t) => '<span><b>' + t.name + '</b> · ' + t.biome + '</span>').join('')}<span>接壤 · ${neighbors.map(stateName).join('、') || '无邻国'}</span></div>
  <p>${!room ? '首代可以先与邻国交易，也可以休养生息。保护期结束后，军队将按你的国策决定是否出击。' : '已有的习俗与疆域会被保留。无人主政的国家继续自行演化。'}</p>`
    : '<h2>列国并立</h2><p>可旁观本局，也可以新建世界。</p>'
}
function stats() {
  const m = data.me
  const items = [
    ['flag', '领地', data.states.find((n) => n.id === m.id).size],
    ['users', '人口', m.pop],
    ['grain', '可用公粮', m.food],
    ['heart', '大陆后裔', m.descendants],
  ]
  $('resources').innerHTML = items
    .map(
      ([kind, name, value]) =>
        `<div title="${kind === 'heart' ? '按各地人口中本国创始血脉的占比折算' : name}">${icon(kind)}<span>${name}<b>${num(value)}</b></span></div>`,
    )
    .join('')
  const clock = data.interval === 2000 ? '演武' : '标准'
  $('seal').innerHTML =
    seal(m, true) +
    `<div class="ruler"><h1>${m.name}</h1><small>${m.dead ? '已灭国' : m.protection ? '免战还剩 ' + until(m.protection) : clock + '服 · ' + (data.map[m.capital]?.name || '') + '为都'}</small></div><div class="budget"><small>执行力</small><b>${m.points}<small> / 100</small></b><meter value="${m.points}" max="100"></meter></div>`
  show('write', !m.dead)
  const pending = data.pending
  $('active').innerHTML =
    `<div class="caption"><h3>现行国策</h3><small>预案 ${m.used} / ${m.slots}</small></div>` +
    (m.dead ? '<p>已失去立足之地，可继续追踪后裔或开启新世界。</p>' : '') +
    (pending
      ? '<p class="notice">下步颁布 · ' +
        pending.orders.map((x) => x.label).join('、') +
        ' · 待扣 ' +
        pending.cost +
        ' 点</p>'
      : '') +
    (m.cooldown ? '<small>距可再次颁布还有 ' + until(m.cooldown) + '</small>' : '') +
    (m.orders.length
      ? m.orders
          .map((d) => {
            const owned = data.map.filter((t) => t.owner === m.id)
            const live = owned.filter((t) => t.applied.includes(d.key)).length
            return `<div class="decree" title="${clean(d.impact)}"><div>${d.label}<small>${!owned.length ? '已终止' : live === owned.length ? '已实行' : live + ' / ' + owned.length + ' 地实行'}</small></div>${!m.dead ? '<button class="link" data-reset="' + d.name + '">交回自治</button>' : ''}</div>`
          })
          .join('')
      : '<p>各地自行治理。你可以只改一项，其余照旧。</p>') +
    '<div class="tally">跨境成交 ' +
    m.counts.trades +
    ' 笔 · 交战 ' +
    m.counts.battles +
    ' 次 · 得地 ' +
    m.counts.captured +
    ' 块</div>'
  if (draft?.id) updateButton()
}

const categories = {
  diplo: ['外交', 'link'],
  war: ['战事', 'sword'],
  trade: ['商贸', 'trade'],
  land: ['疆域', 'flag'],
  policy: ['政令', 'scroll'],
  life: ['民生', 'grain'],
}
function timeline() {
  const { me, events } = data
  const prevScroll = document.querySelector('.feed')?.scrollTop || 0
  const news = events.filter((e) =>
    tab === '本国'
      ? e.parties.includes(me.id)
      : tab === '天下' || (tab === '战事' && e.kind === 'land') || categories[e.kind][0] === tab,
  )
  let recap = ''
  if (since?.counts && back?.me && since.tick < back.tick && since.id === back.me.id) {
    const m = back.me
    const change = (k) => m.counts[k] - since.counts[k]
    const stats = []
    if (change('captured')) stats.push('新占 ' + change('captured') + ' 地')
    if (change('lost')) stats.push('失去 ' + change('lost') + ' 地')
    if (change('battles')) stats.push('交战 ' + change('battles') + ' 次')
    if (change('trades'))
      stats.push(
        '跨境成交 ' +
          change('trades') +
          ' 笔，公粮净' +
          (change('net') < 0 ? '支出 ' : '收入 ') +
          num(Math.abs(change('net'))) +
          ' 份',
      )
    if (m.pop !== since.pop)
      stats.push('人口' + (m.pop < since.pop ? '减少 ' : '增加 ') + num(Math.abs(m.pop - since.pop)) + ' 人')
    const highlights = back.events.filter((e) => e.tick > since.tick && e.parties.includes(m.id))
    const first =
      highlights.find((e) => e.kind === 'land' || e.line.includes('触发')) ??
      highlights.find((e) => e.kind === 'trade' || e.kind === 'war') ??
      highlights[0]
    recap = `<div class="recap"><div class="caption"><b>离线 ${back.tick - since.tick} 步 · ${stats.length ? stats.join('，') : '疆域、人口和边贸尚无变化'}</b><button class="link" id="seen">查看离线信报</button></div>${first ? '<button class="highlight" data-tile="' + first.tile + '">第 ' + first.tick + ' 步 · ' + clean(first.line) + icon('arrow') + '</button>' : ''}</div>`
  }
  $('return').innerHTML = recap
  const chips = ['本国', '天下', '战事', '商贸', '外交', '政令', '民生']
  $('chronicle').innerHTML =
    `<div class="caption chron"><h2>${icon('book')}编年史</h2><div>${chips.map((k) => '<button data-tab="' + k + '" class="' + (tab === k ? 'chosen' : '') + '">' + k + '</button>').join('')}</div></div>` +
    (news.length
      ? '<div class="feed">' +
        news
          .slice(0, 50)
          .map(
            (e) =>
              `<button class="entry ${e.kind}" data-tile="${e.tile}"><time>第 ${e.tick} 步</time><b>${icon(categories[e.kind][1])}${categories[e.kind][0]}</b><span>${clean(e.line)}</span></button>`,
          )
          .join('') +
        '</div>'
      : '<p>' +
        (tab === '本国'
          ? '此刻边境平静。各地将按季收获、通商和调整习俗。可以先写国策，或等第一季结束再看。'
          : '近期没有相关记录。') +
        '</p>')
  const feed = document.querySelector('.feed')
  if (feed) feed.scrollTop = prevScroll
}
function details(i) {
  selectedTile = i
  const t = data.map[i]
  const mine = data.me && t.owner === data.me.id
  const near = t.near.map((j) => data.map[j].name).join('、')
  const info = mine
    ? `<div class="situation"><span>人口 ${num(t.pop)}</span><span>公粮 ${num(t.grain)}</span><span>驻军 ${num(t.guard)}</span></div>
 <p>本地供给满足 ${t.supply}% · 常备动员率 ${t.rate}% · ${t.politics}</p>
 <h3>当地执行</h3><p>${t.orders.join('、') || '依照地方习俗自主治理'}。</p>
 <p>${t.waiting ? t.waiting + ' 份政令在途。' : ''}${t.timers.length ? t.timers.join('、') + '正在调整。' : ''}${t.trigger ? '预案已触发 · ' + t.trigger + '。' : ''}${t.bans.length ? '正对' + t.bans.join('、') + '禁运。' : ''}</p>` +
      chronicleDetails(t)
    : t.owner < 0
      ? t.canFound && room && (!data.me || data.me.dead)
        ? '<p>可在此建立新国家。现有居民与存粮将被保留。</p><button class="primary" data-found="' +
          t.id +
          '">在此建国</button>'
        : '<p>这里尚无政权。</p>'
      : '<p>他国的资源与国策不公开。</p>'
  const rec = data.events.filter((e) => e.tile === i || e.from === i).slice(0, 5)
  const html = `<div class="eyebrow">${stateName(t.owner)} · ${t.biome}</div><h2>${t.name}${t.capital ? ' · 都城' : ''}</h2><p>邻地 · ${near}</p>${info}${rec.length ? '<h3>近期纪事</h3>' : ''}${rec.map((e) => '<p>第 ' + e.tick + ' 步 · ' + clean(e.line) + '</p>').join('')}`
  if ($('dialog').open) $('inside').innerHTML = html
  else modal(html)
}
function updateButton() {
  const btn = $('confirm')
  if (!btn) return
  const locked = data.me.cooldown || data.pending || data.paused
  const invalid = data.tick >= draft.expires || draft.base !== data.me.version
  btn.disabled = !!locked || invalid || btn.dataset.busy === '1'
  btn.textContent = invalid
    ? '草案已变化，请重新审议'
    : locked
      ? '等待政令冷却或结算'
      : '确认颁布 · ' + draft.cost + ' 点'
}
function edit(text) {
  draft = null
  show('bill', false)
  show('compose', true)
  $('error').textContent = ''
  if (text !== undefined) $('order').value = text
  $('order').focus()
}
function preview(b) {
  draft = b
  const delivery = b.delivery
    .map(
      (x) =>
        data.map[x.tile].name +
        (x.delay === null ? '断路待命' : x.delay ? '再等 ' + until(x.delay) : '下步送达'),
    )
    .join('，')
  $('bill').innerHTML =
    `<div class="caption"><h2>审议国策</h2><button class="link" id="edit">返回修改</button></div>
 <blockquote>${clean($('order').value)}</blockquote><small>${clean(b.source)} · ${b.id ? '确认前不扣费' : '尚未颁布'}</small>
 ${b.issues.map((s) => '<p class="warning">' + clean(s) + '</p>').join('')}
 ${b.risks?.map((s) => '<p class="notice">' + clean(s) + '</p>').join('') || ''}
 ${b.lines.map((d) => `<div class="change"><b>${clean(d.old)} → ${clean(d.label)}</b><p>${clean(d.impact)}</p></div>`).join('')}
 ${b.unchanged.length ? '<p>维持原状 · ' + clean(b.unchanged.join('、')) + '</p>' : ''}
 ${b.forecast ? `<div class="compare"><b>十步预演 · 维持 / 改策</b><p>公粮 ${num(b.forecast.keep.food)} / ${num(b.forecast.change.food)}　驻军 ${num(b.forecast.keep.guards)} / ${num(b.forecast.change.guards)}<br/>仅推演本国。邻国行动和跨境收支未计，制度可能仍在传递。</p></div>` : ''}
 ${b.id ? `<p class="note">${delivery}。送达后仍需过渡，具体进度可点开领地查看。</p><button id="confirm" class="primary"></button>` : '<button class="primary" id="rewrite">修改草案</button>'}`
  show('compose', false)
  show('bill', true)
  if (b.id) updateButton()
}
function remember() {
  if (!data?.me || document.hidden) return
  const { id, pop, counts } = data.me
  storage.set('seen-' + room, { id, pop, counts, tick: data.tick })
}
function render() {
  const { me, tick, interval } = data
  const live = !!room
  show('invite', live)
  $('profile').textContent = library.account ? '我的账号' : '登录'
  show('ministry', !!me)
  show('home', live)
  show('resources', !!me)
  show('lobby', !me || me.dead)
  show('cabinet', !!me)
  $('clock').innerHTML = live
    ? `<i class="${data.paused ? 'paused' : ''}"></i>${data.paused ? '世界暂停' : interval === 2000 ? '演武服' : '标准服'}<span> · ${room.toUpperCase().replace(/[^0-9A-F]/g, '')} · 第 ${tick} 步</span>`
    : ''
  if (!me || me.dead) lobby()
  if (me) {
    stats()
    civic()
    timeline()
    remember()
  }
  drawMap()
  window.council.repaint()
  if (selectedTile !== undefined && $('dialog').open) details(selectedTile)
}
async function sync(force = false) {
  if ((!room && data && !force) || (loading && !force)) return
  const rev = ++revision
  loading = true
  try {
    const result = await api('world')
    if (rev !== revision) return
    data = result
    if (!back) {
      back = data
      if (data.previous && (!since || since.id !== data.previous.id || data.previous.tick > since.tick))
        since = data.previous
    }
    render()
  } catch (e) {
    $('clock').textContent = '连接中断 · 正在重试'
    if (!data) {
      show('home', true)
      $('chronicle').textContent = e.message + '。可点击上方「新世界」重新开始。'
    }
  } finally {
    if (rev === revision) loading = false
  }
}
$('join').onclick = async () => {
  if ($('join').disabled) return
  if (library.hosted && !library.account) return profile()
  $('join').disabled = true
  try {
    await join()
  } catch (e) {
    notify(e.message)
    $('join').disabled = false
    await sync(true)
  }
}
$('compose').onsubmit = async (e) => {
  e.preventDefault()
  const request = $('order').value
  const button = $('review')
  button.disabled = true
  button.textContent = '正在审议…'
  $('error').textContent = ''
  try {
    const personal = $('model').checked && !library.model
    const payload = { text: request, model: $('model').checked, personal }
    if (personal) {
      payload.workspace = $('modelWorkspace').value.trim()
      payload.key = $('modelKey').value.trim()
      $('modelKey').value = ''
      $('model').checked = false
      show('personal', false)
    }
    const result = await api('review', payload)
    if (request === $('order').value) preview(result)
    else notify('草案已改动，请重新审议')
  } catch (err) {
    $('error').textContent = err.message
  } finally {
    button.disabled = false
    button.textContent = '审议国策'
  }
}
async function confirmOrder(button) {
  button.dataset.busy = '1'
  button.disabled = true
  try {
    const original = draft,
      source = room
    let result
    for (let attempt = 0; attempt < 6; attempt++) {
      if (room !== source || draft !== original) return
      try {
        result = await api('confirm', { id: original.id })
        break
      } catch (e) {
        if (!(e instanceof TypeError || e instanceof SyntaxError) || attempt === 5) throw e
        button.textContent = '正在重新连接 · 核对原回执'
        await new Promise((done) => setTimeout(done, 1600))
      }
    }
    if (room !== source || draft !== original) return
    edit('')
    $('order').blur()
    tab = '本国'
    notify('已入列 · 第 ' + result.due + ' 步颁布，消耗 ' + result.cost + ' 点')
    await sync(true)
  } catch (e) {
    $('error').textContent = e.message
    button.dataset.busy = '0'
    updateButton()
  }
}
function guide() {
  modal(
    `<div class="eyebrow">国策示例</div><h2>任选条款，组合成自己的话</h2><p>点击加入草案。可用逗号分隔，比例可以改写。写「战法恢复自治」可解除对应指定。两项相同意图只算一次。</p><details><summary>军政预设 · 可同时采用三项</summary><p>每项 12 点，撤销写「撤下」加预设名。点击一项加入草案。</p>${library.cards.map((c, i) => '<button class="summaryTown" data-doctrine="' + i + '"><b>' + c.title + '</b><small>' + c.desc + '</small></button>').join('')}</details><div class="terms">${library.guide.map((s, i) => '<button data-term="' + i + '">' + clean(s) + '</button>').join('')}</div>`,
  )
}
$('invite').innerHTML = icon('link') + '邀友同局'
$('invite').onclick = () => {
  modal(
    `<div class="eyebrow">共享世界 · ${room.toUpperCase()}</div><h2>邀请另一位主政者</h2><p>${library.hosted ? '用另一账号打开以下链接' : '在这台电脑的其他浏览器或隐私窗口打开以下链接'}，入主一个空闲国家。普通标签页共享你的席位。</p><input readonly id="url" aria-label="邀请地址"/><button id="copy" class="primary">复制邀请链接</button><small>链接仅含世界编号。${library.account ? '席位已关联登录账号。' : '访客请先登录并绑定本局再清理浏览器数据。'}</small>`,
  )
  $('url').value = location.origin + '/?room=' + room
}
$('help').innerHTML = icon('book') + '玩法'
$('help').onclick = () =>
  modal(`<div class="eyebrow">如何游玩</div><h2>为一个国家立下规矩</h2>
 <p>列国共享一片大陆。试着守住粮道、延续后代，或让疆域扩张。即使灭国，后裔也可能留在别国。世界没有固定结局。</p>
 <h3>一、写下国策</h3><p>试写「开放贸易，平时固守，缺粮时减兵休养」。先审议，再看代价决定是否颁布。不提的部分保持原状。空闲国家自发演化。</p>
 <h3>二、让世界自己走</h3><p>12 步一季，60 步一代，首代保护期内免战。每步恢复 0.5 点执行力，最高 100。两次颁布至少相隔 6 步。起初有 2 个预案位置，满三代和六代各增加 1 个。</p>
 <p>每令基础 8 点，变更一项常备制度 18 点，预案每项 12 点。动员、税率等按实际改幅计价。常规战法与预案过渡 4 步，贸易 12 步，家户制度 18 步，比例逐步变化。</p>
 <h3>三、看邻国的回应</h3><p>点地名查看近况。绿色路线表示近期种粮交易，朱红色表示交战。预案按上季遇袭、上季缺粮、当前干旱排序，命中第一条，条件消失后恢复常备政策。禁运按对手独立生效。</p>
 <p>演武服每步 2 秒，标准服每步 4 分钟。关闭页面后服务器仍在运行。保存地址，使用原浏览器回到这局。</p>`)
$('home').onclick = () => {
  location.href = '/'
}
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('button')
  if (!btn || btn.disabled) return
  const d = btn.dataset
  try {
    if (d.size) {
      boardSize = Number(d.size)
      selected = 0
      mapKey = null
      scale = 1
      for (const item of document.querySelectorAll('[data-size]'))
        item.classList.toggle('chosen', item === btn)
      await sync(true)
      locate()
    }
    if (d.foreign !== undefined) panel('relations', +d.foreign)
    if (d.panel) panel(d.panel)
    if (d.revoke) edit('撤销' + d.revoke)
    if (d.phrase) {
      $('dialog').close()
      edit(d.phrase)
    }
    if (d.found !== undefined) {
      $('dialog').close()
      await join(+d.found)
    }
    if (btn.id === 'logout') {
      await api('logout', {})
      location.href = '/'
      return
    }
    if (btn.id === 'bind') {
      await api('bind', {})
      storage.set(room, null)
      location.reload()
      return
    }
    if (btn.id === 'relations') panel('relations')
    if (btn.id === 'culture') panel('culture')
    if (btn.id === 'legislation') panel('law')
  } catch (err) {
    notify(err.message)
  }
  if (d.country !== undefined) {
    selected = +d.country
    render()
    locate()
  }
  if (d.tile !== undefined) {
    const t = data.map[+d.tile]
    const nation = data.states.find((n) => n.id === t.owner)
    if ((!data.me || data.me.dead) && nation && !nation.claimed && !nation.dead) {
      selected = t.owner
      render()
    } else details(t.id)
  }
  if (d.speed) {
    speed = d.speed
    document.querySelectorAll('[data-speed]').forEach((b) => b.classList.toggle('active', b === btn))
  }
  if (d.idea !== undefined) edit(library.examples[+d.idea])
  if (d.doctrine !== undefined) {
    $('dialog').close()
    edit([$('order').value, '启用' + library.cards[+d.doctrine].title].filter(Boolean).join('，'))
  }
  if (d.term !== undefined) {
    $('dialog').close()
    edit([$('order').value, library.guide[+d.term]].filter(Boolean).join('，'))
  }
  if (d.reset) edit(d.reset + '恢复自治')
  if (d.tab) {
    tab = d.tab
    timeline()
    document.querySelector('.feed')?.scrollTo(0, 0)
  }
  switch (btn.id) {
    case 'seen':
      window.council.read()
      break
    case 'guide':
      guide()
      break
    case 'edit':
    case 'rewrite':
      edit()
      break
    case 'confirm':
      await confirmOrder(btn)
      break
    case 'copy': {
      $('url').select()
      try {
        await navigator.clipboard.writeText($('url').value)
        btn.textContent = '已复制'
      } catch {
        btn.textContent = '已选中，请手动复制'
      }
      break
    }
  }
})
async function boot() {
  library = await api('guide')
  $('modelTitle').textContent = library.model
    ? '未识别的语句交由本服模型解释'
    : '使用自己的阿里云百炼模型（可选）'
  $('model').onchange = () => {
    show('personal', !library.model && $('model').checked)
    if (!$('model').checked) $('modelKey').value = ''
  }
  $('ideas').innerHTML = snippets
    .slice(0, 6)
    .map((x, i) => `<button type="button" data-idea="${i}">${x}</button>`)
    .join('')
  await sync(true)
  locate()
  setInterval(() => {
    if (!document.hidden && !window.council.live()) sync()
  }, 1800)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      since = room ? storage.get('seen-' + room) : null
      back = null
      sync(true)
    }
  })
}
document.addEventListener('DOMContentLoaded', () =>
  boot().catch(() => {
    $('clock').textContent = '请检查服务器连接'
  }),
)

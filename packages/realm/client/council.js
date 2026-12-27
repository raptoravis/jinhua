// Additional panels share the main game's current, already authorized projection.
window.council = (() => {
  let layer = '疆域',
    connection,
    subscribed = '',
    retry = 0,
    restart = 0,
    reportEnd = 0
  const chapters = ['疆域', '粮草', '人口', '气候', '海运']
  const action = (name, text) => `<button type="button" data-cmd="${name}">${text}</button>`
  const own = () => data.map.filter((t) => t.owner === data.me.id)
  const card = (title, text) => `<div class="record"><h3>${title}</h3>${text}</div>`
  const line = (name, value) => `<div class="pair"><span>${name}</span><strong>${value}</strong></div>`
  const listNames = ['幼代', '第一户组', '第二户组', '第三户组']
  const usage = {
    REMIT_LEVY: '减税',
    LIGHTEN_SERVICE: '减役',
    RESERVE_GRAIN: '丰季留粮',
    RELEASE_GRAIN: '遇荒开仓',
    CAP_EXPEDITION: '限制出征',
    CAP_AID: '限制外援',
    REASSIGN_COMMONS: '重配公田',
  }
  const desc = {
    粮草: '本地可用公粮 · 朱红为口粮短缺',
    人口: '总人口 / 上步守军',
    气候: '地貌与湿度 · 分区灾害影响随季节变化',
    海运: '河谷与海湾可通航 · 箭线表示在途船队',
    疆域: '点地名看当地执行与民间活动',
  }
  function updateLayer() {
    const t = $('map')
    const field = layer
    const polygons = $('borders').querySelectorAll('polygon')
    const targets = $('markers').querySelectorAll('[data-tile]')
    for (const node of targets) {
      const i = +node.dataset.tile,
        o = data.map[i]
      const home = o.owner === data.me.id
      const port = ['河谷', '海湾'].includes(o.biome)
      const palette = {
        河谷: '#227f58',
        绿洲: '#b77720',
        高原: '#687f9e',
        裂谷: '#a34522',
        海湾: '#207c96',
        泽国: '#346554',
      }
      const value =
        field === '疆域'
          ? ''
          : field === '粮草'
            ? home
              ? '粮 ' + num(o.grain)
              : ''
            : field === '人口'
              ? home
                ? num(o.pop) + ' / ' + num(o.guard)
                : ''
              : field === '气候'
                ? o.biome + ' ' + o.moisture + '%'
                : port
                  ? '港口' + (o.escorts ? ' · 护卫 ' + o.escorts : '')
                  : ''
      let tag = node.querySelector('.marker-info')
      if (!value) {
        tag?.remove()
      } else {
        if (!tag) {
          tag = document.createElement('span')
          tag.className = 'marker-info'
          node.append(tag)
        }
        tag.textContent = value
      }
      if (field === '疆域' || !polygons[i]) continue
      const c =
        field === '气候'
          ? palette[o.biome]
          : field === '海运'
            ? port
              ? '#076b80'
              : '#877a69'
            : home
              ? field === '人口'
                ? '#325782'
                : o.supply < 95
                  ? '#b43117'
                  : '#407a48'
              : '#998e73'
      polygons[i].setAttribute('fill', c)
      polygons[i].setAttribute(
        'fill-opacity',
        field === '气候' ? '.34' : home || (port && field === '海运') ? '.36' : '.19',
      )
    }
    t.classList.toggle('data-layer', layer !== '疆域')
    const chart = $('borders')
    chart.querySelectorAll('.vessel').forEach((node) => node.remove())
    if (field === '海运')
      for (const r of data.routes ?? []) {
        const a = data.map[r.from]?.geometry?.center ?? centers[r.from],
          b = data.map[r.to]?.geometry?.center ?? centers[r.to]
        if (!a || !b) continue
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        path.setAttribute(
          'd',
          'M' + a + ' Q' + (a[0] + b[0]) / 2 + ' ' + Math.max(10, (a[1] + b[1]) / 2 - 55) + ' ' + b,
        )
        path.setAttribute('class', 'vessel route')
        path.setAttribute('stroke', '#006a78')
        chart.append(path)
        if (r.course) {
          const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
          const pos = path.getPointAtLength((path.getTotalLength() * r.course.sailed) / r.course.distance)
          dot.setAttribute('class', 'vessel wake')
          dot.setAttribute('cx', pos.x)
          dot.setAttribute('cy', pos.y)
          dot.setAttribute('r', 5)
          chart.append(dot)
        }
      }
    $('layerHint').textContent = desc[layer]
  }
  function local(t) {
    const f = t.budget,
      p = t.industry
    const fInfo = f
      ? [
          line('国库 · 当前面额', num(f.treasury) + ' 币'),
          line('三组家户持币', f.wallets.map(num).join(' / ')),
          line('每基准币折算', f.unit + ' 币'),
          line('抵役 / 实雇', f.account.excused + ' / ' + f.account.contracted + ' 工日'),
          line('应纳 / 实付工资（基准币）', f.account.received + ' / ' + f.account.wages),
          line('在役登记 / 轮值', f.roster + ' 人 · ' + f.rotation + ' 番'),
          line(
            '已授田 / 未兑付',
            f.rights.reduce((v, r) => v + r.plot, 0) +
              ' / ' +
              f.outstanding.reduce((a, b) => a + b, 0) +
              ' 亩',
          ),
          line(
            '受托',
            f.delegates.map((d) => d.office + ' 至第 ' + d.until + ' 季').join('，') || '本地官署',
          ),
          line('行会公账', num(f.guild * f.unit) + ' 币'),
          ...f.rights
            .slice(-5)
            .map((r) =>
              line(
                r.origin + ' · ' + listNames[r.band + 1],
                r.plot + ' 亩 · 履约 ' + r.served + '/' + r.needed + ' 季 · ' + r.line,
              ),
            ),
        ].join('')
      : '<p>尚未新设地方财税、军役或生产条款。</p>'
    const pInfo = p
      ? [
          line('工程人才 / 软件 / 器件', p.graduates + ' / ' + p.software + ' / ' + p.chips),
          line('电网 / 余电', p.line + ' 级 · ' + p.grid + ' 份'),
          line('累计发电 / 用电 / 损耗', p.energy.made + ' / ' + p.energy.spent + ' / ' + p.energy.lost),
          line('调入 / 调出', p.energy.received + ' / ' + p.energy.sent),
          line('维修 / 待修', p.repairs + ' / ' + p.damage),
          line('观测 / 手册', p.observations + ' / ' + p.books),
          line(
            '预测模型',
            p.model ? p.model.rounds + ' 轮 · 命中 ' + p.model.hits + '/' + p.model.checks : '未完成训练',
          ),
          p.last ? '<p>' + clean(p.last) + '</p>' : '',
          ...p.designs.map((d) =>
            line(
              clean(d.name) + ' · ' + d.application,
              d.materials.join(' + ') +
                ' · 成功 ' +
                d.confirmed +
                '/' +
                d.tried +
                ' · 复用 ' +
                d.uses +
                ' 次',
            ),
          ),
          ...p.notes
            .slice(-4)
            .reverse()
            .map((e) => '<p>第 ' + e.tick + ' 步 · ' + clean(e.claim) + '　' + clean(e.result) + '</p>'),
        ].join('')
      : '<p>还没有建设工场。可扶持工坊，资助观察和传授。</p>'
    const custom = [
      ['descent', '母系 / 父系 / 双系'],
      ['marriage', '习俗 / 登记 / 军功'],
      ['inheritance', '均分 / 嫡长 / 长子女'],
    ]
      .map(([key, labels]) => line(labels, t.customsShare[key].join('% / ') + '%'))
      .join('')
    const holdings = `<table><thead><tr><th>家户</th><th>私田</th><th>在耕</th><th>存粮</th><th>税欠</th></tr></thead><tbody>${(t.households ?? []).map((h, i) => '<tr><td>第 ' + (i + 1) + ' 组</td><td>' + [h.title, h.use, h.food, h.unpaid].map(num).join('</td><td>') + '</td></tr>').join('')}</tbody></table>`
    const rights = t.practices
      .map(
        (r) =>
          '<p>第 ' +
          r.tick +
          ' 步 · ' +
          clean(r.id) +
          ' · ' +
          r.methods.map((m) => usage[m]).join('、') +
          ' · ' +
          (r.origin.length ? '取自 ' + clean(r.origin.join('、')) : '独立起源') +
          '</p>',
      )
      .join('')
    const trail = t.memory
      .map(
        (r) =>
          '<p>' +
          usage[r.method] +
          ' · ' +
          (r.evidence === 'record' ? '文书' : '口传') +
          ' · ' +
          (r.source || '本地') +
          ' · ' +
          clean(r.id) +
          '</p>',
      )
      .join('')
    const deliveries = t.deliveries
      .map((r) => '第 ' + r.version + ' 版 · ' + (r.due < 0 ? '道路中断' : '预计第 ' + r.due + ' 步送达'))
      .join('；')
    const evidence = t.evidence
    const report = evidence
      ? line('最近一步产出 / 消耗', num(evidence.crops) + ' / ' + num(evidence.use)) +
        line('迁入 / 迁出', evidence.arrivals + ' / ' + evidence.departures) +
        evidence.past
          .map((s, i) =>
            line(
              i === evidence.past.length - 1 ? '上季' : '前季',
              '缺粮 ' + num(s.shortage) + ' · 遇袭 ' + s.attacked + ' 次',
            ),
          )
          .join('') +
        '<p>研判 · ' +
        clean(evidence.reason) +
        '</p>'
      : ''
    return (
      card('核对战报', report) +
      card('家户志', holdings + custom) +
      card('钱粮与权利', fInfo) +
      archives(t) +
      card('工场', pInfo) +
      card('政令和制度谱系', clean(deliveries) + (rights || '<p>尚无试行记录。</p>') + trail)
    )
  }
  function showBook(selected) {
    const tiles = own()
    const t = tiles.find((o) => o.id === selected) ?? tiles[0]
    if (!t) return notify('已无领土，可回看旧战报。')
    modal(
      `<div class="eyebrow">地方簿册</div><h2>${t.name} · ${t.biome}</h2><div class="terms">${tiles.map((o) => '<button data-ledger="' + o.id + '">' + o.name + '</button>').join('')}</div>${local(t)}`,
    )
  }
  function drawing() {
    const menu = (items) => items.map((v) => '<option>' + clean(v) + '</option>').join('')
    const stock = own().flatMap((t) => t.works?.goods.map((p) => p.name) ?? [])
    const materials = [
      ...new Set([
        '木材',
        '金属',
        '矿石',
        '纸张',
        '墨',
        '水轮',
        '蒸汽机',
        '发电机',
        '印刷器',
        '计算机',
        '指南针',
        '采掘工具',
        ...stock,
      ]),
    ]
    const select = (id, title, items) =>
      '<label>' + title + '<select id="' + id + '">' + menu(items) + '</select></label>'
    const pair = (i, item, n) =>
      '<div class="lab-row"><label>用料 ' +
      i +
      '<input list="supply" maxlength="18" required id="part' +
      i +
      '" value="' +
      item +
      '"></label><label>份数<input type="number" required min="1" max="8" id="amount' +
      i +
      '" value="' +
      n +
      '"></label></div>'
    modal(
      '<div class="eyebrow">地方自行试制 · 可改写</div><h2>绘制工艺图</h2><form id="blueprint">' +
        '<div class="lab-row">' +
        select('shape', '类别', ['造器', '制法']) +
        '<label>名称<input maxlength="18" required id="specName" value="引水车"></label></div>' +
        '<datalist id="supply">' +
        menu(materials) +
        '</datalist>' +
        pair(1, '木材', 2) +
        pair(2, '金属', 1) +
        '<div class="lab-row" id="deviceFields">' +
        select('sourcePower', '动力', ['风力', '水流', '人力', '电力', '蒸汽', '日照']) +
        select('load', '用途', ['抽水', '修桥', '传讯', '发电', '精加工', '运算', '保温', '远航']) +
        '</div>' +
        '<div class="lab-row" id="millFields" hidden>' +
        select('treatment', '加工', ['锻压', '研磨', '编织', '绕制', '封装', '拼装']) +
        '<label>每批产出<input id="batch" type="number" min="1" max="16" value="2" required></label></div>' +
        '<output id="pattern"></output><p id="processCost"></p><button type="submit" class="primary">填入国策</button></form>' +
        '<p>可填已有零件名。每地独立试制，至少成功两次才能投用。材料不足时等候补给，试制失败也会消耗工料。提交前还可改写地方、配比和用途。</p>',
    )
    function refresh() {
      const device = $('shape').value === '造器'
      $('deviceFields').hidden = !device
      $('millFields').hidden = device
      $('batch').disabled = device
      const total = +$('amount1').value + +$('amount2').value
      $('batch').max = String(total)
      const name = $('specName').value.trim()
      const pieces = [1, 2].map((i) => $('part' + i).value.trim())
      const tail = device
        ? '，以' + $('sourcePower').value + '驱动' + $('load').value
        : '经' + $('treatment').value + '产出' + $('batch').value + '份'
      const materials = pieces.map((word, i) => word + $('amount' + (i + 1)).value + '份').join('+')
      $('pattern').textContent = $('shape').value + '《' + name + '》：' + materials + tail
      const error =
        new Set([name, ...pieces]).size !== 3
          ? '请使用不同的原料名和成品名。'
          : [name, ...pieces].some((x) => !/^[\u3400-\u9fffA-Za-z0-9]{1,18}$/.test(x))
            ? '名称限汉字、字母和数字。'
            : device && $('load').value === '运算' && $('sourcePower').value !== '电力'
              ? '运算设备需要电力。'
              : device && $('load').value === '发电' && ['人力', '电力'].includes($('sourcePower').value)
                ? '发电需要风力、水流、蒸汽或日照。'
                : ''
      $('processCost').textContent =
        error ||
        '每批 ' +
          total +
          ' 份原料，需 ' +
          (Math.ceil(total / 2) + (device ? 3 : 1)) +
          ' 工时。颁布另耗政令点。'
      $('blueprint').querySelector('button').disabled = !!error
    }
    $('blueprint').oninput = refresh
    $('blueprint').onsubmit = (e) => {
      e.preventDefault()
      $('dialog').close()
      edit($('pattern').textContent)
    }
    refresh()
  }
  function archives(t) {
    const a = t.industry?.academy,
      f = t.works,
      r = t.registry,
      fx = t.budget?.exchange
    let text = ''
    if (f)
      text += card(
        '造物工坊',
        f.plans
          .map((p) =>
            line(
              clean(p.name) + ' · ' + p.from + '图样',
              '试成 ' +
                p.proof +
                '/' +
                p.tries +
                ' · ' +
                clean(p.reason) +
                (p.service ? ' · 余寿 ' + p.service : ''),
            ),
          )
          .join('') +
          f.goods
            .map((m) =>
              line(
                clean(m.name) + ' × ' + m.count,
                '强度 / 导电 / 密封 / 精度　' + m.quality.map((x) => x.toFixed(1)).join(' / '),
              ),
            )
            .join('') +
          line('累计耗损', f.scrap + ' 份') +
          action('drawing', '改拟工艺'),
      )
    if (a)
      text += card(
        '文策学堂',
        line('地方记录 / 训练', a.examples + ' 季 · ' + a.rounds + ' 轮') +
          line('本季', clean(a.reason)) +
          (a.memo
            ? '<p>第 ' +
              a.memo.tick +
              ' 步 · ' +
              clean(a.memo.context) +
              '。学堂建议「' +
              clean(a.memo.word) +
              '」。</p><button class="sample" data-phrase="' +
              clean(a.memo.policy) +
              '">拟议 · ' +
              clean(a.memo.policy) +
              icon('arrow') +
              '</button>'
            : '') +
          '<p>学堂从本地施行过的政策中选出建议。采用前仍需审议并支付代价。</p>',
      )
    if (fx)
      text += card(
        '汇市',
        line('本地汇价', fx.rate + ' 粮 / 基准币') +
          line('累计兑换', fx.trades + ' 笔') +
          Object.entries(fx.reserves)
            .filter(([, n]) => n > 0)
            .map(([id, n]) => line(data.map[id].name + '所发行', n + ' 基准币'))
            .join(''),
      )
    if (r)
      text += card(
        '民籍与诉讼',
        line('历年登记', r.registered + ' 人 · 仅抽录部分家户') +
          (r.office ? line('守备', r.office + ' · 累计发饷 ' + r.attendance + ' 次') : '') +
          r.stays
            .map((s) => line(listNames[s.band + 1] + '缓征', num(s.amount) + ' 份 · 至第 ' + s.end + ' 步'))
            .join('') +
          r.cases
            .map((c) => line('第 ' + c.at + ' 步 · ' + c.kind, c.authority + ' · ' + (c.result || '候审')))
            .join('') +
          (r.people.length
            ? '<details><summary>翻看最近登记的族人</summary>' +
              r.people
                .map((p) =>
                  line(
                    p.name + ' · ' + p.sex,
                    (p.parents.length ? '亲属 ' + p.parents.join(' / ') + ' · ' : '') +
                      (p.moved
                        ? '迁往' + p.moved
                        : p.from
                          ? '来自' + p.from
                          : p.death
                            ? '已故'
                            : p.settled
                              ? '成年 · 承产 ' + num(p.inheritance)
                              : '幼代') +
                      (p.faith ? ' · 已登记信仰' : ''),
                  ),
                )
                .join('') +
              '</details>'
            : ''),
      )
    return text
  }
  function applications() {
    modal(`<div class="eyebrow">拟定制度</div><h2>从一条想法开始</h2><p>选一个例子，填入国策框继续改写。自创工艺的原料必须支持用途，验证和运行都会消耗库存。</p>
     ${library.modules.map(([title, ...choices]) => card(title, choices.map((text) => '<button class="sample" data-phrase="' + clean(text) + '">' + clean(text) + icon('arrow') + '</button>').join(''))).join('')}
     <p>想分阶段执行，可写「第1至2季固守；第3季劫掠」。同名会替换原制度。无力履约时看编年史与地方簿册。</p>`)
  }
  const journalQuery = async (route, payload, otherRoom) => {
    if (!otherRoom || otherRoom === room) return api(route, payload)
    const res = await fetch('/api/' + route + '?room=' + encodeURIComponent(otherRoom), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!res.ok) throw Error('无法读取旧席位')
    return res.json()
  }
  async function reports(history = false, after = -1, until, filter = '', former, otherRoom) {
    const result = await journalQuery('reports', { history, after, until, filter, former }, otherRoom)
    const rows = result.events
      .map(
        (e) =>
          '<div class="record"><small>第 ' +
          e.tick +
          ' 步 · ' +
          categories[e.kind][0] +
          '</small><p>' +
          clean(e.line) +
          '</p></div>',
      )
      .join('')
    modal(`<div class="eyebrow">纪事截至第 ${result.upper} 步</div><h2>${history ? '检索编年史' : '离线信报'}</h2>
    ${history ? '<form id="searchNews"><input id="filterNews" maxlength="40" placeholder="输入地名或制度名称"><button>检索</button></form>' : ''}
    ${rows || '<p>此页无可见纪事。</p>'}
    <div class="bookActions">${result.hasMore || !history ? action('nextNews', history ? '下一页' : result.hasMore ? '本页已读，继续' : '标记已读') : ''}${!history ? action('queryNews', '查阅历史') : ''}</div>`)
    if (history) {
      $('filterNews').value = filter
      $('searchNews').onsubmit = (e) => {
        e.preventDefault()
        reports(true, -1, result.upper, $('filterNews').value, former, otherRoom).catch((err) =>
          notify(err.message),
        )
      }
    }
    const next = document.querySelector('[data-cmd="nextNews"]')
    if (next)
      next.onclick = async () => {
        next.disabled = true
        try {
          if (result.id && !(await api('read', { receipt: result.id })).ok)
            throw Error('阅读回执已过期，请重新打开信报。')
          if (result.hasMore) await reports(history, result.cursor, result.upper, filter, former, otherRoom)
          else {
            $('dialog').close()
            since = null
            timeline()
            notify('已同步本次已读位置')
          }
        } catch (e) {
          notify(e.message)
          next.disabled = false
        }
      }
  }
  async function archive() {
    const rows = await api('ideas', {})
    modal(
      '<h2>未完成的设想</h2><p>只保留最近 24 次未通过本地审议的原话，点选可重新拟定。使用外部模型的请求不归档。</p>' +
        rows
          .map(
            (row) =>
              '<button class="sample" data-phrase="' +
              clean(row.text) +
              '"><span>' +
              clean(row.text) +
              '<small>' +
              clean(JSON.parse(row.issues).join(' ')) +
              '</small></span>' +
              icon('pen') +
              '</button>',
          )
          .join(''),
    )
  }
  async function film(end) {
    const frames = await api('frames', { until: end })
    const geography = new Map(frames.filter((f) => f.atlas).map((f) => [f.epoch, f.atlas]))
    if (!frames.length) return notify('尚无更早的历史帧。')
    modal(`<div class="eyebrow">疆域回放 · 只含当时可见的信息</div><h2 id="frameTitle"></h2>
    <svg id="pastMap" viewBox="0 0 1000 560"></svg>
    <input type="range" min="0" max="${frames.length - 1}" id="moment" value="${frames.length - 1}" aria-label="历史时间">
    <div class="bookActions">${action('earlier', '更早') + action('previous', '上一帧') + action('nextFrame', '下一帧') + action('latest', '最新')}</div>
    <div id="snapshot"></div><small>滑动查看每季与疆域变化时的记录。录入历史前的回合不能倒推。</small>`)
    function renderFrame() {
      const frame = frames[+$('moment').value],
        world = frame.tiles.map((t) => ({
          ...t,
          geometry: geography.get(frame.epoch)?.[t.id] ?? data.map[t.id]?.geometry,
        }))
      $('frameTitle').textContent = date(frame.tick) + ' · ' + frame.climate + ' · ' + frame.tick + ' 步'
      const ours = world.filter((t) => t.owner === data.me.id)
      $('pastMap').innerHTML =
        mapRegions(world, data.me.id) +
        world
          .map((t) => {
            const [x, y] = t.geometry?.center ?? centers[t.id]
            return `<text x="${x}" y="${y}" font-size="${world.length > 12 ? 22 : 32}" fill="${t.owner === data.me.id ? '#872b16' : '#172e2b'}">${t.capital ? '◆' : ''}${t.name}</text>`
          })
          .join('')
      $('snapshot').innerHTML =
        line('当时领地', ours.length + ' 地') +
        line('人口', num(ours.reduce((v, t) => v + t.pop, 0))) +
        line('公粮', num(ours.reduce((v, t) => v + t.grain, 0))) +
        line('驻军', num(ours.reduce((v, t) => v + t.guard, 0)))
    }
    $('moment').oninput = renderFrame
    for (const [cmd, delta] of [
      ['previous', -1],
      ['nextFrame', 1],
    ])
      document.querySelector('[data-cmd="' + cmd + '"]').onclick = () => {
        $('moment').value = +$('moment').value + delta
        renderFrame()
      }
    document.querySelector('[data-cmd="earlier"]').onclick = () =>
      frames[0].tick === 0 ? notify('已到开局') : film(frames[0].tick - 1).catch((e) => notify(e.message))
    document.querySelector('[data-cmd="latest"]').onclick = () => film().catch((e) => notify(e.message))
    renderFrame()
  }
  function manageCode(recovery) {
    modal(`<h2>${recovery ? '凭恢复码重置密码' : '领取一次性恢复码'}</h2>
   <p>${recovery ? '使用后原恢复码及所有旧登录会话失效。' : '请先验证密码。新恢复码只显示一次，领取后旧码失效，请保存在个人安全位置。'}</p>
   <form id="identity" autocomplete="off">${recovery ? '<label>账号<input id="rescueAccount" required></label><label>恢复码<input id="rescueKey" type="password" required></label>' : ''}
   <label>${recovery ? '新密码' : '当前密码'}<input type="password" minlength="10" maxlength="128" required id="verifyPass"></label>
   <button class="primary">${recovery ? '重置并登录' : '生成恢复码'}</button><p role="alert" id="authError"></p></form>`)
    $('identity').onsubmit = async (e) => {
      e.preventDefault()
      try {
        const pass = $('verifyPass').value
        if (recovery) {
          await api('recover', { name: $('rescueAccount').value, code: $('rescueKey').value, pass })
          location.reload()
        } else {
          const result = await api('recovery-code', { pass })
          modal(
            '<h2>请立即保存</h2><p>遗失密码后凭此码重置。请勿向他人提供。</p><code class="recovery">' +
              clean(result.code) +
              '</code>',
          )
        }
      } catch (err) {
        $('authError').textContent = err.message
      }
    }
  }
  function status() {
    if (!data.me) return
    const m = data.me
    $('counsel').innerHTML = (data.considerations || [])
      .slice(0, 1)
      .map(
        (c) =>
          '<div class="suggest"><strong>' +
          clean(c.observation) +
          '</strong><p>推测 · ' +
          clean(c.tradeoff) +
          '</p><button class="link" data-phrase="' +
          clean(c.proposal) +
          '">拟议「' +
          clean(c.proposal) +
          '」</button></div>',
      )
      .join('')
    const fleet = data.routes || []
    $('shipping').innerHTML = fleet.length
      ? fleet
          .map(
            (r) =>
              `<div>${data.map[r.from].name} → ${data.map[r.to].name}　${r.quantity} 份${r.product} · 押粮 ${r.cost} · ${r.course ? Math.floor((r.course.sailed / r.course.distance) * 100) + '% · ' + (r.course.wind >= 0 ? '顺风' : '逆风') + ' · 预计' : ''}第 ${r.arrival} 步抵达</div>`,
          )
          .join('')
      : ''
    const exp = own()
      .filter((t) => t.budget)
      .reduce((n, t) => n + t.budget.treasury / t.budget.unit, 0)
    $('inspector').textContent = '府库 ' + num(exp) + ' 基准币 · ' + fleet.length + ' 支船队'
    if (reportEnd !== data.tick) {
      reportEnd = data.tick
      const messages = (data.events || []).filter(
        (e) => (e.parties.includes(m.id) || e.line.includes('纪元转折')) && e.kind !== 'policy',
      )
      const warning = messages.find((e) => e.line.includes('纪元转折') || e.line.includes('缺粮'))
      $('signal').textContent = warning && data.tick - warning.tick <= 24 ? warning.line : ''
      const offers = neighborStates().filter((n) => n.reply)
      for (const n of offers) {
        const button = document.createElement('button')
        button.className = 'link'
        button.dataset.phrase = '与' + n.name + '签订《复约》：约期' + n.reply
        button.textContent = '　' + n.name + '来约 · 拟复「' + n.reply + '」'
        $('signal').append(button)
      }
      const treaties = neighborStates().filter((n) => n.compact)
      if (treaties.length)
        $('signal').append(
          '　' +
            treaties
              .map(
                (n) =>
                  n.name + ' · ' + n.compact.terms.flags.join('、') + '，第 ' + n.compact.until + ' 步到期',
              )
              .join('；'),
        )
    }
  }

  function connect() {
    const id = room + '|' + (data.me?.id ?? '') + '|' + (library.account || '')
    if (!data.me || data.paused || document.hidden || !room || !window.WebSocket) {
      disconnect()
      return
    }
    if (id === subscribed || Date.now() < retry) return
    disconnect()
    subscribed = id
    const event = ++restart
    api('ticket', {})
      .then(({ ticket }) => {
        if (event !== restart) return
        let serial = 0
        const s = (connection = new WebSocket(
          (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/api/live',
        ))
        s.onopen = () => s.send(ticket)
        s.onmessage = (evt) => {
          if (event !== restart || document.hidden) return
          const m = JSON.parse(evt.data)
          if (m.room !== room || m.serial <= serial) return
          if (m.delta && (m.serial !== serial + 1 || m.since !== data.tick)) {
            s.close()
            return
          }
          serial = m.serial
          if (m.tick < data.tick) return
          if (m.snapshot) data = { ...m.snapshot, paused: false, queue: m.queue }
          else {
            const map = data.map.slice()
            for (const t of m.delta.changed) map[t.id] = t
            data = {
              ...data,
              ...m.delta.detail,
              map,
              events: [...m.delta.recent, ...data.events].slice(0, 90),
              queue: m.queue,
            }
          }
          render()
        }
        s.onclose = () => {
          if (event !== restart) return
          connection = null
          subscribed = ''
          retry = Date.now() + 1800
          if (!document.hidden) sync(true)
        }
        s.onerror = () => s.close()
      })
      .catch(() => {
        if (event === restart) {
          subscribed = ''
          retry = Date.now() + 8000
        }
      })
  }
  function disconnect() {
    subscribed = ''
    restart++
    if (connection) {
      connection.onclose = null
      connection.close()
      connection = null
    }
  }
  function repaint() {
    show('layers', !!data.me)
    show('office', !!data.me)
    show('workspace', !!data.me && !data.me.dead)
    if (data.me) {
      updateLayer()
      status()
    }
    connect()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) disconnect()
  })
  document.addEventListener('click', async (e) => {
    const node = e.target.closest('button')
    if (!node) return
    try {
      const d = node.dataset
      if (d.layer) {
        layer = d.layer
        for (const opt of document.querySelectorAll('[data-layer]'))
          opt.classList.toggle('selected', opt === node)
        mapKey = null
        drawMap()
        updateLayer()
      }
      if (d.ledger !== undefined) showBook(+d.ledger)
      if (d.veteran !== undefined) {
        const former = library.former[Number(d.veteran)]
        await reports(true, -1, former.lastTick, '', former.player, former.room)
      }
      switch (d.cmd) {
        case 'ledger':
          showBook(data.me.capital)
          break
        case 'drawing':
          drawing()
          break
        case 'templates':
          applications()
          break
        case 'readNews':
          await reports()
          break
        case 'queryNews':
          await reports(true)
          break
        case 'archive':
          await archive()
          break
        case 'film':
          await film()
          break
        case 'getCode':
          manageCode(false)
          break
        case 'recover':
          manageCode(true)
          break
      }
    } catch (err) {
      notify(err.message)
    }
  })
  $('layers').innerHTML =
    '<div>' +
    chapters
      .map(
        (c, i) => '<button data-layer="' + c + '" class="' + (!i ? 'selected' : '') + '">' + c + '</button>',
      )
      .join('') +
    '</div><small id="layerHint"></small>'
  $('office').innerHTML =
    '<div class="recordnav">' +
    action('ledger', '地方簿册') +
    action('film', '疆域回放') +
    action('readNews', '离线信报') +
    action('queryNews', '查历史') +
    '</div><small id="inspector"></small><div id="shipping"></div><div id="signal"></div><div id="counsel"></div>'
  $('workspace').innerHTML =
    action('templates', '税役、海运与研发') + action('drawing', '造物工坊') + action('archive', '设想簿')
  return {
    repaint,
    live: () => connection?.readyState === WebSocket.OPEN,
    read: () => reports().catch((e) => notify(e.message)),
    profileActions: () =>
      library.account
        ? '<div class="bookActions">' +
          action('getCode', '领取恢复码') +
          (library.former || [])
            .map(
              (r, i) => '<button data-veteran="' + i + '">旧国纪事 · ' + r.room.toUpperCase() + '</button>',
            )
            .join('') +
          '</div>'
        : action('recover', '忘记密码，用恢复码登录'),
  }
})()

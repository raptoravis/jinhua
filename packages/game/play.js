const { eras, laws, opening, replay, scene, choose, ending } = Ferry
const $ = (id) => document.getElementById(id)
const icons = {
  homes:
    '<circle cx="9" cy="7.7" r="3.5"/><path d="M2 20v-2a7 7 0 0 1 14 0v2M15 4a3.7 3.7 0 0 1 0 7M18 13q4 1 4 7"/>',
  food: '<path d="M4 22 19 7M14 12Q12 3 21 3Q22 11 14 12ZM11 15Q4 14 6 7Q12 9 11 15ZM11 15Q17 13 19 19Q13 22 11 15ZM7 19Q1 17 2 12Q8 13 7 19Z"/>',
  trust: '<path d="M12 21C8 18 2 14 2 8a5.5 5.5 0 0 1 10-2A5.5 5.5 0 0 1 22 8c0 6-6 10-10 13Z"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  book: '<path d="M12 6Q7 3 2 4v15q6-1 10 2 4-3 10-2V4q-5-1-10 2v15"/>',
  how: '<circle cx="12" cy="12" r="9.5"/><path d="M9 9a3 3 0 1 1 5 2q-2 1-2 3m0 3v.1"/>',
  rewind: '<path d="m3 10 5-5m-5 5 5 5M4 10h10q7 0 7 5t-7 5"/>',
  reset: '<path d="M4 11a8 8 0 1 1 2 7M4 4v7h7"/>',
}
function icon(key) {
  return (
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
    icons[key] +
    '</svg>'
  )
}
const names = { homes: '家户', food: '存粮', trust: '民心' }
const numerals = '一二三四'
const key = 'jinhua-river-v1'
let game = opening(),
  passing = false,
  spent = false,
  unlocked = [],
  saved = true
try {
  const value = JSON.parse(localStorage.getItem(key))
  if (value) {
    game = replay(value.path)
    spent = !!value.spent
    passing = value.passing && game.path.length > 0 && game.path.length % 3 === 0 && !game.ended
    unlocked = Array.isArray(value.unlocked) ? value.unlocked.filter((x) => typeof x === 'string') : []
  }
} catch {
  saved = false
}
function save() {
  try {
    localStorage.setItem(key, JSON.stringify({ path: game.path, spent, passing, unlocked }))
    saved = true
  } catch {
    saved = false
  }
}
$('book').innerHTML = icon('book') + '族谱'
$('how').innerHTML = icon('how') + '玩法'
$('reset').innerHTML = icon('reset')
const modal = $('modal')
const generation = () =>
  Math.min(3, Math.max(0, Math.floor((game.path.length - (game.ended || passing ? 1 : 0)) / 3)))
const button = (act, label, main = false) =>
  '<button class="action ' + (main ? 'main' : '') + '" data-act="' + act + '">' + label + '</button>'
const law = () => laws[game.path[2]]
function effects(c) {
  return Object.entries(names)
    .filter(([k]) => c[k])
    .map(
      ([k, n]) =>
        '<span class="' +
        (c[k] > 0 ? 'pos' : 'neg') +
        '" aria-label="' +
        n +
        (c[k] > 0 ? '增加' : '减少') +
        Math.abs(c[k]) +
        '" title="' +
        n +
        '">' +
        icon(k) +
        (c[k] > 0 ? '+' : '') +
        c[k] +
        '</span>',
    )
    .join('')
}
function choices() {
  const index = game.path.length,
    page = scene(game)
  const opts = page.options
    .map((c, i) => {
      const next = choose(game, i)
      const entry = next?.history.at(-1)
      const fatal = next && (!next.homes || !next.trust)
      const hint = !next
        ? '粮食不足，还差 ' + (-game.food - c.food) + ' 袋'
        : fatal
          ? '此举会让族人离散'
          : entry?.winter
            ? next.homes < game.homes + c.homes
              ? '过冬将有 ' + (game.homes + c.homes + (next.path[2] === 1 ? 2 : 0) - next.homes) + ' 户离乡'
              : '过冬余粮 ' + next.food + ' 袋'
            : ''
      return (
        '<button class="option" ' +
        (!next ? 'disabled' : '') +
        ' data-choice="' +
        i +
        '"><span class="num">' +
        (i + 1) +
        '</span>' +
        '<span class="label">' +
        c.title +
        '<small>' +
        c.hint +
        '</small>' +
        (hint
          ? '<small class="' +
            (fatal || !next || hint.includes('离乡') ? 'warn' : '') +
            '">' +
            hint +
            '</small>'
          : '') +
        '</span>' +
        '<span class="effects">' +
        effects(c) +
        '</span>' +
        icon('right') +
        '</button>'
      )
    })
    .join('')
  return (
    '<div><div class="tag">本代第' +
    numerals[index % 3] +
    '次抉择 · 共三次</div><h1>' +
    page.title +
    '</h1><p class="copy">' +
    page.body +
    '</p><p class="voice">' +
    page.voice +
    '</p></div><div class="options">' +
    opts +
    '</div>'
  )
}
function recap(gen, last) {
  const finished = game.ended
  const [title, body, tag] = finished
    ? ending(game)
    : ['把木印交给孩子', last.after, '第' + numerals[gen] + '代 · 冬尽']
  const goal = game.homes >= 20 && game.trust > 0
  const notes = finished
    ? game.homes && game.trust
      ? goal
        ? '团圆达成 · 至少二十户在一起'
        : '族人已渡过四代，离二十户团圆还差 ' + (20 - game.homes) + ' 户'
      : '族谱写到了第' + numerals[gen] + '代'
    : last.winter
  return (
    '<div><div class="tag">' +
    tag +
    '</div><h1>' +
    title +
    '</h1><p class="copy">' +
    body +
    '</p><p class="voice">' +
    notes +
    '</p></div>' +
    '<div><div class="tag">' +
    (finished ? '这一生留下的事' : '留给下一代') +
    '</div>' +
    game.history
      .slice(gen * 3)
      .map((x) => '<div class="tally"><span>' + x.title + '</span><b>' + x.pick + '</b></div>')
      .join('') +
    '<div class="actions">' +
    (finished
      ? button('again', '再渡一次', true) + button('history', '读完整族谱')
      : button('pass', '二十年后 · ' + eras[gen + 1] + '  →', true)) +
    '</div></div>'
  )
}
function render() {
  const gen = generation(),
    last = game.history.at(-1)
  const caption = game.ended ? '渡河终章' : eras[gen]
  const mobile = window.innerWidth <= 820
  const echo =
    last && !passing
      ? '<div class="echo"><small>' +
        last.pick +
        '</small>' +
        last.after +
        (game.ended ? ' ' + last.winter : '') +
        '</div>'
      : ''
  const sky = gen === 0 ? 'rain' : gen >= 2 ? 'lights' : ''
  $('track').innerHTML = eras
    .map(
      (e, i) =>
        (i ? '<i class="' + (i <= gen ? 'done' : '') + '"></i>' : '') +
        '<span title="' +
        e +
        '" class="step ' +
        (i === gen ? 'current' : i < gen ? 'done' : '') +
        '">' +
        numerals[i] +
        '</span>',
    )
    .join('')
  const art =
    '<div class="stage"><div class="painting art' +
    gen +
    '"></div>' +
    (sky
      ? '<div aria-hidden="true" class="' +
        sky +
        '">' +
        Array.from(
          { length: gen === 0 ? 70 : 17 },
          (_, i) =>
            '<i style="left:' +
            ((i * 29.3) % 108) +
            '%;animation-delay:-' +
            (i * 0.31).toFixed(2) +
            's"></i>',
        ).join('') +
        '</div>'
      : '') +
    '<div class="caption"><b>第' +
    numerals[gen] +
    '代</b><div><strong>' +
    caption +
    '</strong><small>让族人活过四代，争取二十户团圆</small></div></div>' +
    (mobile ? '' : echo) +
    '</div>'
  const need = Math.ceil((game.homes + (game.path[2] === 1 ? 2 : 0)) / 4)
  const risky = game.food + (game.path[2] === 0 ? 2 : 0) < need
  const values = Object.entries(names)
    .map(
      ([k, name]) =>
        '<span class="value ' +
        ((k === 'food' && risky) || (k === 'trust' && game.trust < 4) ? 'alert' : '') +
        '">' +
        icon(k) +
        name +
        '<b>' +
        game[k] +
        '</b></span>',
    )
    .join('')
  const rule = law()
    ? '<button data-act="help" title="' + law()[1] + '">' + icon('book') + ' ' + law()[0] + '</button>'
    : ''
  const status = passing ? '已过冬' : game.ended ? '本局结束' : '按现有人数，过冬需 ' + need + ' 袋'
  $('content').innerHTML =
    art +
    '<div class="stats">' +
    values +
    '<div class="rule">' +
    rule +
    '<span class="' +
    (risky && !game.ended && !passing ? 'warn' : '') +
    '">' +
    status +
    '</span></div></div>' +
    (mobile ? echo : '') +
    '<section class="story">' +
    (game.ended || passing ? recap(gen, last) : choices()) +
    '</section>'
  $('back').innerHTML = icon('rewind') + (spent ? '已用过回溯' : '回到上一步 · 仅一次')
  $('back').disabled = spent || !last
  $('save').textContent =
    (saved ? '自动保存 · 存档码' : '存档码 / 继续') + '　·　' + game.path.length + ' / 12'
}

function show(title, html) {
  modal.innerHTML =
    '<button class="close" data-act="close" aria-label="关闭">×</button><h2 id="modal-title">' +
    title +
    '</h2>' +
    html
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}
function update() {
  if (modal.open) modal.close()
  save()
  render()
  window.scrollTo(0, 0)
}
function pick(i) {
  if (passing || game.ended || modal.open) return
  const next = choose(game, i)
  if (!next) return
  game = next
  passing = !game.ended && game.path.length % 3 === 0
  if (game.ended && !unlocked.includes(ending(game)[0])) unlocked.push(ending(game)[0])
  update()
}
function act(name) {
  if (name === 'close') return modal.close()
  if (name === 'save') {
    const code = String(4 + Number(spent) + 2 * Number(passing)) + game.path.map((i) => i + 1).join('')
    show(
      '留一份族谱',
      '<p>' +
        (saved ? '本机已自动保存。' : '这个窗口不会自动保存。') +
        '记下这串数字，下次从这里输入就能继续。存档码只保存当前这一局。</p>' +
        '<input id="code" aria-label="存档码" autocomplete="off" inputmode="numeric" maxlength="13" value="' +
        code +
        '">' +
        '<p class="warn" id="invalid"></p><div class="actions">' +
        button('close', '返回') +
        button('restore', '载入并替换进度', true) +
        '</div>',
    )
    $('code').select()
    return
  }
  if (name === 'restore') {
    const code = $('code').value.trim()
    try {
      if (!/^[4-7][123]{0,12}$/.test(code)) throw Error()
      const next = replay([...code.slice(1)].map((x) => Number(x) - 1))
      const atWinter = Number(code[0]) >= 6
      if (atWinter && (next.ended || !next.path.length || next.path.length % 3)) throw Error()
      passing = atWinter
      spent = Number(code[0]) % 2 === 1
      game = next
      if (game.ended && !unlocked.includes(ending(game)[0])) unlocked.push(ending(game)[0])
      update()
    } catch {
      $('invalid').textContent = '没有找到这份族谱，请检查数字。'
    }
    return
  }
  if (name === 'pass' && passing) {
    passing = false
    update()
    return
  }
  if (name === 'reset' && !game.ended && game.path.length) {
    show(
      '从渡口重新开始？',
      '<p>会放下这一局的进度。你见过的结局仍留在族谱中。</p><div class="actions">' +
        button('close', '继续这一局') +
        button('again', '重新开始', true) +
        '</div>',
    )
  } else if (name === 'again' || name === 'reset') {
    game = opening()
    passing = spent = false
    update()
  } else if (name === 'help') {
    show(
      '怎么渡河',
      '<p>你是渡口的首领。<b>每代做三次决定</b>，把木印交给下一代。活过四个冬天就能通关。若最后还有二十户，在族谱上记一次团圆。</p>' +
        '<p>每四户过冬用一袋粮，不满四户也要一袋。每缺一袋，<b>两户离乡，民心减一</b>。家户或民心归零，部族就会解散。</p>' +
        '<p>每个选项右边是眼前的得失。人、手艺和旧约还会影响后代。每局可以回到上一步一次。</p>' +
        '<p>' +
        (law() ? '<b>' + law()[0] + '</b>　' + law()[1] : '第一代入冬前，你可以立一条世代相传的规矩。') +
        '</p>' +
        '<p>点击选择，或按数字键 1、2、3。交接时按回车继续。</p><div class="actions">' +
        button('close', '回到河边', true) +
        '</div>',
    )
  } else if (name === 'history') {
    let html = law() ? '<p><b>' + law()[0] + '</b>　' + law()[1] + '</p>' : ''
    if (!game.history.length) html += '<p>族谱第一页还空着，等你决定最后一船载谁。</p>'
    game.history.forEach((r, i) => {
      if (i % 3 === 0) html += '<h3>第' + numerals[i / 3] + '代　' + eras[i / 3] + '</h3>'
      html +=
        '<div class="ledger"><b>' +
        r.pick +
        '</b><br>' +
        r.after +
        ' ' +
        r.winter +
        '<small>' +
        r.homes +
        ' 户　' +
        r.food +
        ' 袋粮　民心 ' +
        r.trust +
        '</small></div>'
    })
    show(
      '渡口族谱',
      html +
        '<h3>见过的结局</h3><p id="ends"></p><div class="actions">' +
        button('close', '合上族谱', true) +
        '</div>',
    )
    $('ends').textContent = unlocked.join('　·　') || '尚未写到最后一页'
  } else if (name === 'back' && !spent && game.path.length) {
    game = replay(game.path.slice(0, -1))
    spent = true
    passing = false
    update()
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b || b.disabled || e.detail > 1) return
  if (b.hasAttribute('data-choice')) pick(Number(b.dataset.choice))
  else act(b.dataset.act)
})
document.addEventListener('keydown', (e) => {
  if (e.repeat || modal.open || e.altKey || e.ctrlKey || e.metaKey) return
  if (['1', '2', '3'].includes(e.key)) pick(Number(e.key) - 1)
  if (e.key === 'Enter' && passing && document.activeElement === document.body) act('pass')
})
window.matchMedia('(max-width:820px)').addEventListener('change', render)
render()

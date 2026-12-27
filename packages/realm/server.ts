import { createServer } from 'node:http'
import type { IncomingMessage } from 'node:http'
import { readFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomInt } from 'node:crypto'
import { Accounts } from './accounts.ts'
import { blueprints, modules } from './laws.ts'
import { Updates } from './updates.ts'
import { cards } from '../shared/src/sim/doctrines.ts'
import { view, begin } from './chronicle.ts'
import type { Extent } from '../shared/src/map/continent.ts'
import { Campaigns, Refused } from './campaigns.ts'
import { guide, examples, translator } from './orders.ts'

const assets = new Map([
  ['/', 'text/html; charset=utf-8'],
  ['/play.js', 'text/javascript; charset=utf-8'],
  ['/council.js', 'text/javascript; charset=utf-8'],
  ['/council.css', 'text/css; charset=utf-8'],
  ['/style.css', 'text/css; charset=utf-8'],
  ['/atlas.png', 'image/png'],
])
async function body(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new Refused('需要 JSON 请求。')
  const chunks: Buffer[] = []
  let length = 0
  for await (const part of req) {
    length += part.length
    if (length > 8192) throw new Refused('请求过长。')
    chunks.push(part)
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString())
    if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>
  } catch {
    /* Reject incomplete or non-object bodies. */
  }
  throw new Refused('请求格式错误。')
}
const str = (s: unknown) => (typeof s === 'string' ? s : '')
export function personalModel(workspace: string, key: string) {
  if (!/^[a-z0-9][a-z0-9-]{0,61}$/.test(workspace) || !/^sk-[a-zA-Z0-9_-]{14,180}$/.test(key))
    throw new Refused('请核对百炼北京业务空间 ID 和本次密钥。')
  return translator({
    LLM_BASE_URL: 'https://' + workspace + '.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
    LLM_API_KEY: key,
    LLM_MODEL: 'qwen-plus',
  })
}

const isExtent = (v: unknown): v is Extent => v === 64 || v === 96 || v === 120
export function createApp(
  game: Campaigns,
  automatic = true,
  config: {
    origin?: string
    invite?: string
    paused?: string[]
    barrier?: () => Promise<void>
    allowed?: () => boolean
    proxyKey?: string
    exerciseInterval?: number
  } = {},
) {
  const publicHost = config.origin && new URL(config.origin).host
  if (config.origin && config.origin !== 'https://' + publicHost)
    throw Error('公网入口必须是完整的 HTTPS 源，不能带路径')
  const accounts = new Accounts(game.db)
  const updates = new Updates(accounts, game)
  const attempts = new Map<string, { start: number; count: number }>()
  const clocks = new Map<string, NodeJS.Timeout>()
  const failed = new Set<string>()
  const paused = new Set(config.paused)
  const busy = new Set<string>()
  function start(id: string) {
    if (!automatic || clocks.has(id) || paused.has(id)) return
    const room = game.room(id)
    let pending = false
    const handle = setInterval(async () => {
      if (pending || (config.allowed && !config.allowed())) return
      pending = true
      try {
        game.tick(id)
        await config.barrier?.()
        updates.broadcast(id)
      } catch (err) {
        clearInterval(handle)
        failed.add(id)
        updates.pause(id)
        console.error('世界暂停', id, err)
      } finally {
        pending = false
      }
    }, config.exerciseInterval ?? room.interval)
    clocks.set(id, handle)
  }
  for (const id of game.rooms.keys()) start(id)
  const server = createServer(async (req, res) => {
    const reply = async (data: unknown, status = 200) => {
      if (config.barrier && status < 400) {
        try {
          await config.barrier()
        } catch {
          status = 503
          res.removeHeader('Set-Cookie')
          data = { error: '主备确认中断，请使用原申请重试。' }
        }
      }
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(data))
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'",
    )
    try {
      if (
        (config.allowed && !config.allowed()) ||
        (config.proxyKey && req.headers['x-jinhua-gate'] !== config.proxyKey)
      )
        return reply({ error: '只允许当前主节点经入口提供服务。' }, 503)
      const host = req.headers.host
      if (!host || !(/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) || publicHost === host))
        return reply({ error: '访问域名不正确。' }, 403)
      const origin = host === publicHost ? config.origin : 'http://' + host
      if (
        (req.headers.origin && req.headers.origin !== origin) ||
        (publicHost && req.method === 'POST' && req.headers.origin !== config.origin)
      )
        return reply({ error: '请使用游戏原始地址访问。' }, 403)
      const url = new URL(req.url ?? '/', origin)
      const path = url.pathname,
        room = url.searchParams.get('room') ?? ''
      if (room && !/^[a-f0-9]{8}$/.test(room)) throw new Refused('世界编号无效。')
      if (path === '/api/health')
        return reply({ ready: !failed.size, clocks: clocks.size }, failed.size ? 503 : 200)
      const guest = publicHost ? '' : (req.headers.authorization?.match(/^Bearer ([a-f0-9-]+)$/)?.[1] ?? '')
      const key = req.headers.cookie?.match(/(?:^|;\s*)realm=([0-9a-f]{64})/)?.[1] ?? ''
      const name = accounts.identify(key)
      const setSession = (value: string) =>
        res.setHeader(
          'Set-Cookie',
          'realm=' +
            value +
            '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
            (value ? 2592000 : 0) +
            (publicHost ? '; Secure' : ''),
        )
      if (req.method === 'GET') {
        if (path === '/api/lobby') return reply(game.lobby().filter((r) => !paused.has(r.id)))
        if (assets.has(path)) {
          const file = new URL('./client' + (path === '/' ? '/index.html' : path), import.meta.url)
          const data = readFileSync(file)
          res.setHeader('Content-Type', assets.get(path)!)
          if (path === '/atlas.png') res.setHeader('Cache-Control', 'private, max-age=86400')
          return res.end(data)
        }
        if (path === '/api/guide')
          return reply({
            examples,
            guide,
            cards: Object.values(cards),
            blueprints,
            modules,
            former: name
              ? game.db.prepare('SELECT room,player,lastTick FROM former WHERE account=?').all(name)
              : [],
            model: !!game.translate,
            account: name,
            worlds: accounts.worlds(name),
            hosted: !!publicHost,
            invite: !!config.invite,
          })
        if (path === '/api/world') {
          const size = Number(url.searchParams.get('size') ?? 12)
          if (!room && isExtent(size)) {
            const seed = randomInt(1, 2147483647)
            return reply({ ...view(begin(seed, size), null, []), room: '', seed, interval: 2000 })
          }
          const token = accounts.token(room, name, guest)
          return reply({
            ...game.read(room, token),
            queue: game.queue(room, name),
            paused: failed.has(room) || paused.has(room),
          })
        }
      }
      if (req.method === 'POST') {
        const data = await body(req)
        if (
          path === '/api/login' ||
          path === '/api/register' ||
          path === '/api/recover' ||
          path === '/api/recovery-code'
        ) {
          if (path === '/api/register' && config.invite && data.invite !== config.invite)
            throw new Refused('注册邀请码无效。')
          const ip = publicHost ? String(req.headers['x-real-ip'] ?? req.socket.remoteAddress) : 'local'
          const now = Date.now()
          for (const [k, v] of attempts) if (v.start + 60000 <= now) attempts.delete(k)
          const hits = attempts.get(ip) ?? { start: now, count: 0 }
          attempts.set(ip, hits)
          if (++hits.count > 12) return reply({ error: '尝试过于频繁，请一分钟后再试。' }, 429)
          if (path === '/api/recovery-code') {
            if (!name) throw new Refused('请登录后验证密码。')
            await accounts.enter('verify', name, str(data.pass), '')
            if (accounts.identify(key) !== name) throw new Refused('请重新登录。')
            return reply({ code: accounts.recoveryCode(name) })
          }
          const session = await accounts.enter(
            path.slice(5),
            str(data.name),
            str(data.pass),
            key,
            str(data.code),
          )
          setSession(session.key)
          return reply({ name: session.name })
        }
        if (path === '/api/logout') {
          accounts.logout(key)
          setSession('')
          return reply({ ok: true })
        }
        if (publicHost && !name) return reply({ error: '请登录后再进入。' }, 401)
        if (['/api/reports', '/api/read', '/api/frames', '/api/ideas'].includes(path)) {
          const r = game.room(room)
          const old =
            Number.isInteger(data.former) && name
              ? game.db
                  .prepare('SELECT player,lastTick FROM former WHERE room=? AND account=? AND player=?')
                  .get(room, name, Number(data.former))
              : undefined
          if (data.former !== undefined && !old) throw new Refused('无权访问该历史席位。')
          const player = old ? Number(old.player) : game.seat(room, accounts.token(room, name, guest))
          const end = old ? Number(old.lastTick) : r.state.world.tick
          const requested = Number.isSafeInteger(data.until)
            ? Math.max(0, Math.min(Number(data.until), end))
            : end
          if (path === '/api/frames') return reply(game.journal.frames(room, player, requested))
          if (path === '/api/ideas')
            return reply(
              game.db
                .prepare(
                  'SELECT text,issues,created FROM concepts WHERE room=? AND player=? ORDER BY created DESC',
                )
                .all(room, player),
            )
          if (path === '/api/read')
            return reply({ ok: game.journal.acknowledge(room, player, str(data.receipt)) })
          return reply(
            game.journal.open(
              room,
              r.state,
              player,
              Number.isSafeInteger(data.after) ? Number(data.after) : undefined,
              requested,
              !!old || data.history === true,
              data.history === true ? str(data.filter).slice(0, 40) : '',
            ),
          )
        }
        if (failed.has(room)) throw new Refused('世界时钟暂停，请检查服务器日志。')
        if (paused.has(room)) throw new Refused('此世界处于只读状态。')
        if (path === '/api/bind') return reply(game.bind(room, guest, name))
        if (path === '/api/wait') return reply(game.wait(room, name, data.wait === true))
        if (path === '/api/join') {
          if (typeof data.player !== 'number') throw new Refused('请选择国家。')
          if (publicHost && !room && accounts.worlds(name).length >= 5)
            throw new Refused('已有五个世界，请加入已有世界。')
          const extent = isExtent(data.size) ? data.size : undefined
          if (
            publicHost &&
            !room &&
            [...game.rooms.values()]
              .filter((r) => !paused.has(r.id))
              .reduce((sum, r) => sum + r.state.world.tiles.length, 0) +
              (extent ?? 12) >
              600
          )
            throw new Refused('这台测试服务器的地图容量已满，可从邀请链接加入已有的世界。')
          const seed =
            typeof data.seed === 'number' &&
            Number.isSafeInteger(data.seed) &&
            data.seed > 0 &&
            data.seed <= 2147483647
              ? data.seed
              : undefined
          const joined = game.join(
            room,
            data.player,
            str(data.speed),
            seed,
            extent,
            name,
            typeof data.province === 'number' ? data.province : undefined,
            data.listed === true,
          )
          start(joined.room)
          await config.barrier?.()
          updates.broadcast(joined.room)
          return reply(name ? { room: joined.room } : joined)
        }
        const token = accounts.token(room, name, guest)
        if (path === '/api/ticket') return reply({ ticket: updates.issue(room, name, key, guest, token) })
        if (path === '/api/review') {
          if (busy.has(token)) throw new Refused('请等待上一份审议结束。')
          busy.add(token)
          try {
            const personal = data.model === true && data.personal === true
            const translate = personal ? personalModel(str(data.workspace), str(data.key)) : game.translate
            return reply(await game.review(room, token, str(data.text), data.model === true, translate))
          } finally {
            busy.delete(token)
          }
        }
        if (path === '/api/confirm') {
          const result = game.confirm(room, token, str(data.id))
          await config.barrier?.()
          updates.broadcast(room)
          return reply(result)
        }
      }
      reply({ error: '找不到该地址。' }, 404)
    } catch (error) {
      if (error instanceof Refused) return reply({ error: error.message }, 409)
      console.error(error)
      reply({ error: '服务暂时不可用，请重试。' }, 500)
    }
  })
  updates.attach(server, config.origin, config.proxyKey, config.allowed, config.barrier)
  server.once('close', () => {
    for (const timer of clocks.values()) clearInterval(timer)
  })
  return server
}
if (import.meta.main) {
  const port = Number(process.env.JINHUA_PORT ?? 4399)
  const folder = resolve(process.env.JINHUA_DATA ?? '.m0/realms')
  mkdirSync(folder, { recursive: true })
  const game = new Campaigns(resolve(folder, 'campaigns.sqlite'), translator(process.env))
  const server = createApp(game, true, {
    origin: process.env.JINHUA_ORIGIN,
    invite: process.env.JINHUA_INVITE,
    paused: process.env.JINHUA_PAUSED?.split(',')
      .map((id) => id.trim())
      .filter(Boolean),
  })
  server.listen(port, '127.0.0.1', () => console.log('进化  http://127.0.0.1:' + port + '/'))
  const shutdown = () => {
    server.emit('drainWorlds')
    server.close(() => game.dispose())
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

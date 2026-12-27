import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { Refused } from './campaigns.ts'

const digest = (s: string) => createHash('sha256').update(s).digest('hex')
const derive = (pass: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(pass, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (err, result) =>
      err ? reject(err) : resolve(result),
    )
  })

export class Accounts {
  db: DatabaseSync
  private inflight = 0
  constructor(db: DatabaseSync) {
    this.db = db
    db.exec('CREATE TABLE IF NOT EXISTS rescue(name TEXT PRIMARY KEY,proof TEXT NOT NULL);')
    db.exec(
      'CREATE TABLE IF NOT EXISTS accounts(name TEXT PRIMARY KEY,salt TEXT NOT NULL,hash BLOB NOT NULL);' +
        'CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,name TEXT REFERENCES accounts(name),expires INTEGER NOT NULL);',
    )
  }
  identify(key: string) {
    if (!key) return ''
    const row = this.db
      .prepare('SELECT name FROM sessions WHERE id=? AND expires>?')
      .get(digest(key), Date.now())
    return row ? String(row.name) : ''
  }
  logout(key: string) {
    this.db.prepare('DELETE FROM sessions WHERE id=? OR expires<=?').run(digest(key), Date.now())
  }
  recoveryCode(name: string) {
    if (!name) throw new Refused('请登录后领取恢复码。')
    const receipt = randomBytes(24).toString('hex')
    this.db.prepare('INSERT OR REPLACE INTO rescue VALUES(?,?)').run(name, digest(receipt))
    return receipt
  }
  async enter(mode: string, raw: string, pass: string, old: string, receipt = '') {
    const name = raw.normalize('NFKC').trim().toLowerCase()
    if (!/^[\u3400-\u9fffa-z0-9_-]{2,24}$/.test(name) || pass.length < 10 || pass.length > 128)
      throw new Refused('账号使用 2–24 个汉字、字母、数字或横线，密码需 10–128 位。')
    if (this.inflight >= 3) throw new Refused('登录请求较多，请稍后再试。')
    const user = this.db.prepare('SELECT salt,hash FROM accounts WHERE name=?').get(name)
    const salt = String((mode === 'recover' ? null : user?.salt) ?? randomBytes(16).toString('hex'))
    this.inflight++
    let hash: Buffer
    try {
      hash = await derive(pass, salt)
    } finally {
      this.inflight--
    }
    if (mode === 'recover') {
      this.db.exec('BEGIN IMMEDIATE')
      try {
        if (
          !user ||
          !this.db.prepare('DELETE FROM rescue WHERE name=? AND proof=?').run(name, digest(receipt.trim()))
            .changes
        )
          throw new Refused('账号或恢复码错误。')
        this.db.prepare('UPDATE accounts SET salt=?,hash=? WHERE name=?').run(salt, hash, name)
        this.db.prepare('DELETE FROM sessions WHERE name=?').run(name)
        this.db.exec('COMMIT')
      } catch (error) {
        this.db.exec('ROLLBACK')
        throw error
      }
    } else if (mode === 'register') {
      if (!this.db.prepare('INSERT OR IGNORE INTO accounts VALUES(?,?,?)').run(name, salt, hash).changes)
        throw new Refused('账号不可用，请更换名称或直接登录。')
    } else if (
      !user ||
      !timingSafeEqual(user.hash as Uint8Array, hash) ||
      !this.db.prepare('SELECT 1 FROM accounts WHERE name=? AND salt=?').get(name, salt)
    )
      throw new Refused('账号或密码不正确。')
    if (mode === 'verify') return { name, key: '' }
    this.logout(old)
    const key = randomBytes(32).toString('hex')
    this.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(key), name, Date.now() + 30 * 86400000)
    return { name, key }
  }
  worlds(name: string) {
    if (!name) return []
    return this.db
      .prepare(
        'SELECT s.room,s.player,r.head FROM players s JOIN realms r ON r.id=s.room WHERE s.account=? ORDER BY s.rowid DESC',
      )
      .all(name)
  }
  token(room: string, account: string, guest: string) {
    if (!room) return ''
    if (account) {
      const link = this.db
        .prepare(
          'SELECT t.token FROM seats t JOIN players p USING(room,player) WHERE p.room=? AND p.account=?',
        )
        .get(room, account)
      if (link) return String(link.token)
    }
    if (!guest) return ''
    if (this.db.prepare('SELECT 1 FROM players p JOIN seats s USING(room,player) WHERE s.token=?').get(guest))
      throw new Refused('席位已绑定账号，请先登录。')
    return guest
  }
}

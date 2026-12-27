import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { Campaigns } from '../campaigns.ts'
import { apply } from '../../ha/control.ts'

test('replication fences obsolete terms, missing and repeated sequences without partial effects', (t) => {
  const primary = new DatabaseSync(':memory:')
  const mirror = new DatabaseSync(':memory:')
  t.after(() => {
    primary.close()
    mirror.close()
  })
  const schema =
    'CREATE TABLE world(id INTEGER PRIMARY KEY,score INTEGER NOT NULL);INSERT INTO world VALUES(1,0)'
  primary.exec(schema)
  mirror.exec(
    schema +
      ';CREATE TABLE replication(id INTEGER PRIMARY KEY,seq INTEGER,term INTEGER);INSERT INTO replication VALUES(1,0,2);CREATE TABLE deltas(seq INTEGER PRIMARY KEY,change BLOB NOT NULL)',
  )
  const make = () => {
    const changes = primary.createSession()
    primary.exec('UPDATE world SET score=score+1')
    const bytes = changes.changeset()
    changes.close()
    return bytes
  }
  const first = make(),
    next = make()
  const value = () => Number(mirror.prepare('SELECT score FROM world').get()!.score)
  assert.throws(() => apply(mirror, 0, first, 1))
  assert.throws(() => apply(mirror, 1, next, 2))
  assert.throws(() => apply(mirror, 0, next, 2))
  assert.equal(value(), 0)
  apply(mirror, 0, first, 2)
  assert.throws(() => apply(mirror, 0, first, 2))
  assert.equal(value(), 1)
  apply(mirror, 1, next, 2)
  for (let n = 2; n < 63; n++) apply(mirror, n, make(), 2)
  assert.equal(value(), 63)
  assert.equal(mirror.prepare('SELECT min(seq) AS first FROM deltas').get()?.first, 4)
  assert.equal(mirror.prepare('SELECT count(*) AS n FROM deltas').get()?.n, 60)
})

test('validated proposals are bounded by seat, expire with the clock and preserve no original prompt', async (t) => {
  const game = new Campaigns(':memory:')
  t.after(() => game.dispose())
  const { room, token } = game.join('', 0, 'fast', 7)
  const original = '军队固守本土，不主动出击'
  const p = await game.review(room, token, original)
  assert.ok(p.id)
  const stored = String(game.db.prepare('SELECT draft FROM proposals WHERE id=?').get(p.id)!.draft)
  assert.ok(!stored.includes(original) && !stored.includes(token))
  for (let n = 0; n < 24; n++) await game.review(room, token, '鼓励生育')
  assert.throws(() => game.confirm(room, token, p.id!), /失效/)
  const count = () => game.db.prepare('SELECT COUNT(*) AS n FROM proposals').get()!.n
  assert.equal(count(), 24)
  for (let i = 0; i < 59; i++) game.tick(room)
  assert.equal(count(), 24)
  const last = game.db.prepare('SELECT id FROM proposals LIMIT 1').get()!
  const receipt = game.confirm(room, token, String(last.id))
  assert.equal(receipt.due, 60)
  game.tick(room)
  assert.equal(count(), 0)
  assert.deepEqual(game.confirm(room, token, String(last.id)), receipt)
  assert.equal(game.read(room, token).me!.version, 1)
})

import { DatabaseSync, backup } from 'node:sqlite'
import { dirname, join, resolve } from 'node:path'
import { mkdirSync, mkdtempSync, renameSync } from 'node:fs'
import { Campaigns } from '../realm/campaigns.ts'
import { config, version } from './control.ts'

export async function inspect() {
  const conf = config()
  const result = await fetch('http://127.0.0.1:' + conf.control + '/state', {
    headers: { 'x-peer': 'a', 'x-build': version, authorization: 'Bearer ' + conf.key },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  if (!result.ok) throw Error('Control unavailable ' + result.status)
  const data = await result.json()
  return {
    version,
    term: data.term,
    writer: data.primary ?? null,
    ready: data.ready,
    revision: data.seq,
    peers: ['a', 'b'].map((id) => {
      const peer = data.peers[id]
      return { id, lag: peer ? data.seq - peer.seq : null, observed: !!peer }
    }),
  }
}

// Use the committed mirror. Peer caches may have acknowledged neither the
// corresponding request nor the response from the arbiter.
export async function makeBackup(home: string, destination: string) {
  const source = new DatabaseSync(join(resolve(home), 'arbiter.sqlite'), { readOnly: true })
  let file = ''
  try {
    source.prepare('SELECT seq FROM replication WHERE id=1').get()
    mkdirSync(destination, { recursive: true, mode: 0o700 })
    file = join(mkdtempSync(join(resolve(destination), 'copy-')), 'checking.sqlite')
    await backup(source, file)
  } finally {
    source.close()
  }
  const check = new Campaigns(file)
  let sequence = 0
  try {
    if (
      check.db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
      check.db.prepare('PRAGMA foreign_key_check').get()
    )
      throw Error('Snapshot rejected')
    sequence = Number(check.db.prepare('SELECT seq FROM replication WHERE id=1').get()!.seq)
  } finally {
    check.dispose()
  }
  const path = join(dirname(file), 'revision-' + sequence + '.sqlite')
  renameSync(file, path)
  return { path, sequence, worlds: check.rooms.size }
}
if (import.meta.main) {
  if (process.argv[2] === 'status') console.log(await inspect())
  else if (process.argv[2] === 'backup' && process.env.JINHUA_HA_DIR && process.argv[3])
    console.log(await makeBackup(process.env.JINHUA_HA_DIR, process.argv[3]))
  else throw Error('Expected status or backup <directory> on the control node')
}

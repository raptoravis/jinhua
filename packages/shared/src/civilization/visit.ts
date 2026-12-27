import { canVisit } from '../practices/index.ts'
import { draw, emit } from '../sim/model.ts'
import type { World } from '../sim/model.ts'
import { receiveFaith } from './religion.ts'
import { clue } from './workshop.ts'

// Pick one encounter per recipient before delivering any of them. No relay in the same season.
export function visit(w: World) {
  if (!w.contact || (!w.technology && !w.religion)) return
  const pending: (() => void)[] = []
  for (const t of w.tiles) {
    const encounters: (() => void)[] = []
    for (const id of t.near) {
      const n = w.tiles[id]
      if (!canVisit(w, t, n)) continue
      if (
        w.religion &&
        t.local.worship !== 'PRIVATE' &&
        n.local.worship !== 'PRIVATE' &&
        t.faiths.length < 4
      ) {
        for (const f of n.faiths) {
          if (f.share < 0.06 || t.faiths.some((x) => x.id === f.id)) continue
          encounters.push(() => receiveFaith(w, t, n, f))
        }
      }
      const a = t.workshop
      const teacher = n.workshop
      if (
        !w.technology ||
        !a ||
        !teacher ||
        a.remaining < 1 ||
        teacher.remaining < 1 ||
        t.local.workshop === 'CLOSED' ||
        n.local.workshop === 'CLOSED'
      )
        continue
      for (const s of teacher.skills) {
        if (s.successes < 2 || a.skills.some((x) => x.method === s.method)) continue
        const manual = teacher.manuals.find((m) => m.method === s.method && m.source === s.source)
        const distorted = !manual && draw(w.seed, w.tick, n.id, t.id, 832) < 0.18
        const careful = manual?.careful ?? (distorted ? !s.careful : s.careful)
        encounters.push(() => {
          if (!teacher.remaining || !a.remaining) return
          for (const school of [teacher, a]) {
            school.remaining--
            school.stats.spent++
          }
          s.age = 0
          clue(a, s.method, s.source, careful, n.id)
          emit(
            w,
            t,
            'taught',
            JSON.stringify({
              from: n.id,
              foreign: n.owner !== t.owner,
              method: s.method,
              source: s.source,
              manual: !!manual,
              distorted,
              careful,
            }),
          )
        })
      }
    }
    if (encounters.length)
      pending.push(encounters[Math.floor(draw(w.seed, w.tick, t.id, 831) * encounters.length)])
  }
  for (const deliver of pending) deliver()
}

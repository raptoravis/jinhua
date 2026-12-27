import { draw } from '../sim/model.ts'

type Point = [number, number]
export type Extent = 64 | 96 | 120
// Each shared side is the bisector of the same two sites. Touching at one vertex is not a route.
export function continent(seed: number, size: Extent) {
  const cols = size === 64 ? 8 : 12,
    rows = size / cols
  const points: Point[] = Array.from({ length: size }, (_, id) => [
    (((id % cols) + 0.27 + 0.46 * draw(seed, id, 881)) * 1000) / cols,
    ((Math.floor(id / cols) + 0.26 + 0.48 * draw(seed, id, 882)) * 560) / rows,
  ])
  const cells = points.map(([x, y], id) => {
    let poly: Point[] = [
      [0, 0],
      [1000, 0],
      [1000, 560],
      [0, 560],
    ]
    const near: number[] = []
    for (const [i, [u, v]] of points.entries()) {
      if (i === id) continue
      const dx = u - x,
        dy = v - y
      const cut = (dx * (u + x) + dy * (v + y)) / 2
      const d = ([a, b]: Point) => a * dx + b * dy - cut
      const next: Point[] = []
      for (let j = 0; j < poly.length; j++) {
        const p = poly[j],
          q = poly[(j + 1) % poly.length]
        const a = d(p),
          b = d(q)
        if (a <= 0) next.push(p)
        if (a > 0 !== b > 0) {
          const f = a / (a - b)
          next.push([p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])])
        }
      }
      poly = next
    }
    const dist = ([p, q]: Point, u: number, v: number) => (p - u) ** 2 + (q - v) ** 2
    for (const [j, [u, v]] of points.entries()) {
      if (j !== id && poly.filter((p) => Math.abs(dist(p, u, v) - dist(p, x, y)) < 1e-6).length >= 2)
        near.push(j)
    }
    const round = (n: number) => Math.round(n * 100) / 100
    return { center: [round(x), round(y)], outline: poly.map((p) => p.map(round)), near }
  })
  const at = [0, Math.floor(cols / 2) - 1, Math.floor(cols / 2), cols - 1]
  const homes = [...at, ...at.map((i) => size - cols + i)]
  const owners = Array.from({ length: size }, () => -1)
  homes.forEach((id, i) => {
    owners[id] = i
  })
  homes.forEach((id, i) => {
    const other = cells[id].near.find((j) => owners[j] < 0)
    if (other !== undefined) owners[other] = i
  })
  const routes = Array.from({ length: cols }, (_, start) => {
    const course = [start]
    for (let y = 1; y < rows; y++) {
      const source = course.at(-1)!
      const candidates = cells[source].near.filter((j) => Math.floor(j / cols) === y)
      const next = candidates.sort((a, b) => Math.abs(a - source - cols) - Math.abs(b - source - cols))[0]
      if (next === undefined || next % cols !== start) break
      course.push(next)
    }
    const empty = () => course.map(() => 0)
    return { course, flow: 0, intake: empty(), outlet: 0, totals: { flow: 0, intake: empty(), outlet: 0 } }
  })
  return { homes, owners, cells, routes }
}

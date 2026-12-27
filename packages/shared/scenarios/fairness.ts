import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'
import { availableParallelism } from 'node:os'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { aggregate, trial } from './experiments.ts'

type Job = { seed: number; interval: number; days: number }
if (!isMainThread && workerData === 'fairness') {
  parentPort!.on('message', (j: Job) => {
    try {
      parentPort!.postMessage(trial(j.seed, j.interval, j.days))
    } catch (error) {
      throw Error(JSON.stringify(j) + ' ' + String(error))
    }
  })
}

export async function fairness(seeds: number, days: number, out: string, start = 1) {
  const jobs: Job[] = []
  for (let seed = start; seed < start + seeds; seed++)
    for (const interval of [180, 120, 6]) jobs.push({ seed, interval, days })
  const rows: ReturnType<typeof trial>[] = []
  const parallelism = Math.min(6, availableParallelism(), jobs.length)
  mkdirSync(dirname(out), { recursive: true })
  const workers = Array.from(
    { length: parallelism },
    () => new Worker(new URL(import.meta.url), { workerData: 'fairness' }),
  )
  try {
    await Promise.all(
      workers.map(
        (worker) =>
          new Promise<void>((resolve, reject) => {
            function next() {
              if (jobs.length) worker.postMessage(jobs.shift())
              else resolve()
            }
            worker.on('error', reject)
            worker.on('message', (row) => {
              rows.push(row)
              if (rows.length % 6 === 0) console.error('completed', rows.length, '/', seeds * 3)
              next()
            })
            next()
          }),
      ),
    )
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()))
  }
  rows.sort((a, b) => a.seed - b.seed || b.interval - a.interval)
  const result = { start, days, ...aggregate(rows), rows }
  writeFileSync(out, JSON.stringify(result, null, 2) + '\n')
  return result
}

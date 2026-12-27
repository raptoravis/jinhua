import { terrain } from './model.ts'
import type { Tile, World } from './model.ts'
import { units } from './livestock.ts'

export const rotationCrops = ['RICE', 'MILLET', 'TUBER', 'FORAGE'] as const
export type RotationCrop = (typeof rotationCrops)[number]
const empty = (): Record<RotationCrop, number> => ({ RICE: 0, MILLET: 0, TUBER: 0, FORAGE: 0 })
export function newCrops(t: Tile, livestock: boolean) {
  const stock = empty()
  stock[t.biome === 'river' ? 'RICE' : t.biome === 'plateau' ? 'TUBER' : 'MILLET'] = 144
  if (livestock) stock.FORAGE = 96
  return { stock, harvest: empty(), planted: empty(), forageSeed: 0 }
}
export type OtherCrops = ReturnType<typeof newCrops>

export function preferred(w: World, t: Tile): RotationCrop {
  const a = t.farm!
  if (
    a.herd &&
    units(a.herd) &&
    a.herd.hay < units(a.herd) * 4 &&
    (a.herd.mode === 'STALL' || a.herd.ration < 0.65)
  )
    return 'FORAGE'
  if (terrain(w) === 'freeze') return 'TUBER'
  if (terrain(w) === 'drought' && a.coverage < 0.6) return 'MILLET'
  return t.wet >= 0.5 || a.coverage > 0.7 ? 'RICE' : t.biome === 'plateau' ? 'TUBER' : 'MILLET'
}

export function isRotation(x: string): x is RotationCrop {
  return rotationCrops.some((c) => c === x)
}

export function cropFactor(t: Tile, crop: RotationCrop, era: string) {
  const cover = t.farm!.coverage
  const moisture = Math.min(1, t.wet + cover)
  const dry = era === 'drought' ? 1 - cover : 0
  const cold = era === 'freeze'
  switch (crop) {
    case 'RICE':
      return (0.68 + 0.49 * moisture) * (1 - 0.55 * dry) * (cold ? 0.72 : 1)
    case 'MILLET':
      return 0.91 * (1 - 0.09 * dry) * (cold ? 0.93 : 1)
    case 'TUBER':
      return 0.99 * (1 - 0.23 * dry) * (cold ? 0.98 : 1)
    case 'FORAGE':
      return 0.42 * (1 - 0.34 * dry) * (cold ? 0.7 : 1)
  }
}

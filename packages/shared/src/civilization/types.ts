import type { Association } from '../sim/model.ts'

export const rites = ['OFFERING', 'ALMS', 'RECITAL'] as const
export type Faith = {
  id: string
  parent?: string
  symbol: Association['expression']
  rite: (typeof rites)[number]
  omen: 'RELIEF' | 'PERSISTENCE'
  share: number
  // A prediction is checked only when the following season has ended.
  predictsRelief?: boolean
  confirmations: number
  misses: number
  lastGathering: number
}

export const methods = [
  'PAPER',
  'INK',
  'METAL',
  'COMPASS',
  'QUARRY',
  'PRINT',
  'WHEEL',
  'STEAM',
  'GENERATOR',
  'COMPUTE',
] as const
export type Method = (typeof methods)[number]
export type Skill = {
  method: Method
  source: string
  via?: number
  age: number
  successes: number
  failures: number
  careful: boolean
  evidence: { attempts: number; successes: number }[]
  last?: { tick: number; climate: string; careful: boolean; success: boolean }
}

export type Materials = Record<Method | 'wood' | 'water' | 'ore', number>
export type Workshop = {
  stock: Materials
  supplied: Materials
  used: Materials
  skills: Skill[]
  manuals: { method: Method; source: string; careful: boolean; expires: number }[]
  request?: { id: string; holder: string; epoch: number }
  remaining: number
  irrigated: boolean
  navigated: boolean
  // A chronological series of observed seasonal shortages, never future conditions.
  samples: boolean[]
  forecast?: boolean
  stats: {
    trials: number
    failures: number
    taught: number
    verified: number
    forgotten: number
    copies: number
    printed: number
    irrigations: number
    passages: number
    generated: number
    forecasts: number
    correct: number
    labor: number
    spent: number
  }
}

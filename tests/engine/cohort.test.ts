import { describe, expect, it } from 'vitest'
import { newGame, runDays } from '@/game/engine/orchestrator'
import { testIndex } from './helpers'

/**
 * docs/educator/FACILITATOR.md tells a teacher which seed gives which year.
 * Those facts hold for a player who does nothing, the case the table can
 * promise; if a change to the game moves them, the table is wrong and this
 * fails, pointing at it. Re-run `pnpm cohort 30 ciso class` and update both.
 */
const index = testIndex()
const situation = index.content.situations?.[0]?.id

function idleYear(seed: string, difficulty: 'guided' | 'ciso' = 'ciso'): { family: string; month: number }[] {
  const state = newGame(index, { seed, difficulty, situation })
  runDays(state, index, 364)
  return Object.values(state.incidents.incidents)
    .sort((a, b) => a.startedDay - b.startedDay)
    .map((incident) => ({ family: index.incidentFamily.get(incident.familyId)!.name, month: Math.floor(incident.startedDay / 30.4) + 1 }))
}

describe('the facilitator pack names seeds that still give the years it says', () => {
  it('class-12 and class-8 can pass quietly on Guided', () => {
    expect(idleYear('class-12', 'guided')).toEqual([])
    expect(idleYear('class-8', 'guided')).toEqual([])
  })

  it('class-5 opens with a ransomware in May', () => {
    expect(idleYear('class-5')[0]).toEqual({ family: 'Ransomware and service encryption', month: 5 })
  })

  it('class-40 brings three distinct incidents in October', () => {
    expect(idleYear('class-40')).toEqual([
      { family: 'Payment diversion', month: 10 },
      { family: 'Legacy platform compromise and outage', month: 10 },
      { family: 'Customer platform tampering', month: 10 },
    ])
  })

  it('class-238 follows a data exposure with a destructive attack', () => {
    expect(idleYear('class-238')).toEqual([{ family: 'Customer data exposure', month: 4 }, { family: 'Destructive attack', month: 10 }])
  })
})

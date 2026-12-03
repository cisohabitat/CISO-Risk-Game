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
  // Guided: since 25 November CISO years always have an incident by mid-year.
  // Guided has a late incident floor since 29 November, so no year is wholly
  // quiet; class-12 is quiet until November, and class-8 until October.
  it('class-12 and class-8 are quiet Guided years until the autumn', () => {
    expect(idleYear('class-12', 'guided')).toEqual([{ family: 'Ransomware and service encryption', month: 11 }])
    expect(idleYear('class-8', 'guided')[0]!.month).toBeGreaterThanOrEqual(10)
  })

  it('class-5 opens with a ransomware in May', () => {
    expect(idleYear('class-5')[0]).toEqual({ family: 'Ransomware and service encryption', month: 5 })
  })

  // class-26 was ransomware three times until reflections came the day after
  // every incident (28 November) moved the draws; class-62 was twice until the
  // refunds became decisions (29 November); class-43 until the migration slip
  // became one (3 December); class-89 until the June decision on Kestrel's
  // early access (3 December, later); class-40 is twice.
  it('class-40 is ransomware twice', () => {
    expect(idleYear('class-40').map((incident) => incident.family)).toEqual([
      'Ransomware and service encryption', 'Ransomware and service encryption',
    ])
  })

  // class-386 was until the same June decision; class-238 is.
  it('class-238 follows a data exposure with a destructive attack', () => {
    expect(idleYear('class-238')).toEqual([{ family: 'Customer data exposure', month: 4 }, { family: 'Destructive attack', month: 10 }])
  })
})

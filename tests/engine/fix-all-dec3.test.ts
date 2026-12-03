import { describe, expect, it } from 'vitest'
import { testIndex } from './helpers'
import { applyAction, newGame, runDays } from '@/game/engine/orchestrator'
import { DIFFICULTY_PROFILES } from '@/game/engine/setup'
import { tickRelationships } from '@/game/stakeholders/relationships'

// The owner's "fix all" after the 576dc10 round: docs/playtests/2026-12-03-owner-supplied-576dc10-matrix.md, "Fix all".
const index = testIndex()

describe('fix all, 3 December', () => {
  it('High pressure plans delivery tighter than CISO and Guided (MJ-21)', () => {
    expect(DIFFICULTY_PROFILES['high-pressure'].deliverySchedule).toBeGreaterThan(DIFFICULTY_PROFILES.ciso.deliverySchedule)
    expect(DIFFICULTY_PROFILES.ciso.deliverySchedule).toBe(DIFFICULTY_PROFILES.guided.deliverySchedule)
  })

  it('opens a June decision on Kestrel early access before the July join', () => {
    const state = newGame(index, { seed: 'june-kestrel' })
    let opened: number | undefined
    for (let day = 0; day < 200 && opened === undefined; day += 1) {
      for (const id of [...state.decisions.openIds]) {
        const decision = state.decisions.decisions[id]!
        if (decision.defId === 'dec-kestrel-prejoin') { opened = state.currentDay; break }
        const def = index.decision.get(decision.defId)!
        for (const option of def.options) {
          if (applyAction(state, index, { type: 'resolveDecision', decisionId: id, optionId: option.id, rationaleTagIds: def.rationaleTagIds?.slice(0, 1) ?? [] }).ok) break
        }
      }
      if (opened === undefined) runDays(state, index, 1)
    }
    expect(opened).toBeGreaterThanOrEqual(151)
    expect(opened).toBeLessThan(200)
  })

  it('the June decision offers a look at Kestrel that reveals its estate before the join', () => {
    const def = index.decision.get('dec-kestrel-prejoin')!
    expect(def.options.map((option) => option.id)).toEqual(['opt-prejoin-grant', 'opt-prejoin-look', 'opt-prejoin-wait'])
    const look = def.options.find((option) => option.id === 'opt-prejoin-look')!
    expect(look.immediateEffects).toContainEqual(expect.objectContaining({ type: 'evidence.reveal', evidenceId: 'ev-kestrel-unknown' }))
  })

  it('a situation sets how fast its board warms and cools for the whole year', () => {
    const breach = newGame(index, { seed: 'pace', situation: 'sit-after-breach' })
    const tidy = newGame(index, { seed: 'pace', situation: 'sit-tidy' })
    expect(breach.flags['situation.board-warming']).toBeLessThan(1)
    expect(tidy.flags['situation.board-warming']).toBeGreaterThan(1)
    // Same gap, same day: the breach board warms less than the tidy one.
    for (const state of [breach, tidy]) {
      state.stakeholders.boardConfidence = 0.4
      for (const person of Object.values(state.stakeholders.stakeholders)) person.trust = 0.8
      state.stakeholders.boardWaryUntilDay = undefined
    }
    tickRelationships(breach)
    tickRelationships(tidy)
    expect(breach.stakeholders.boardConfidence - 0.4).toBeLessThan(tidy.stakeholders.boardConfidence - 0.4)
  })
})

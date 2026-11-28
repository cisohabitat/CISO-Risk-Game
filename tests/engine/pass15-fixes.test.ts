import { describe, expect, it } from 'vitest'
import { testIndex } from './helpers'
import { newGame } from '@/game/engine/orchestrator'
import { buildAnnualReview } from '@/game/debrief/review'
import { evaluateAssumption } from '@/game/assumptions/validation'
import { programmeDeliveryPercent } from '@/game/programmes/reporting'

// The ff524f9 playtest (pass 15): docs/playtests/2026-11-28-owner-supplied-ff524f9-matrix.md.
const index = testIndex()

describe('ff524f9 playtest fixes', () => {
  it('does not call a worked-around programme 100% delivered (CS-24)', () => {
    expect(programmeDeliveryPercent({ status: 'complete', progress: 1, descoped: true })).toBe(90)
    expect(programmeDeliveryPercent({ status: 'complete', progress: 1 })).toBe(100)
  })

  it('names a failed assumption no later paper mentioned (MJ-38)', () => {
    const state = newGame(index, { seed: 'omitted-assumption' })
    state.currentDay = 363
    state.assumptions.assumptions['a1'] = { id: 'a1', defId: 'asm-retirement', statement: 'The legacy platform retires before the end of Q3.', createdDay: 60, linkedScenarioIds: [], linkedNodeIds: [], status: 'invalidated', invalidatedDay: 120, heldWhenRecorded: true, acknowledged: true } as never
    state.reviews.quarters.push({ quarter: 2, day: 182, topicsChosen: ['risk:fixture'], recommendationIds: [], uncertaintyCommunicated: true, boardReaction: '', completed: true })
    const communication = buildAnnualReview(state, index).dimensions.find((d) => d.id === 'communication')!
    expect(communication.evidence.join(' ')).toContain('You did not tell the board that "The legacy platform retires before the end of Q3" no longer held.')
  })

  it('fails the isolation assumption on the firewall evidence as well as the route (MJ-40)', () => {
    const state = newGame(index, { seed: 'isolation-evidence' })
    const edge = state.organisation.edges['edge-legacy-to-core']!
    edge.exists = true; edge.discovered = false
    expect(evaluateAssumption(state, index, 'legacy-remains-isolated')?.holds).toBe(true)
    state.evidence.items['ev-legacy-routable'] = { id: 'ev-legacy-routable' } as never
    expect(evaluateAssumption(state, index, 'legacy-remains-isolated')?.holds).toBe(false)
  })

  it('caps prioritisation at solid when no risk was raised (MJ-08)', () => {
    const state = newGame(index, { seed: 'nothing-raised' })
    state.currentDay = 363
    const band = buildAnnualReview(state, index).dimensions.find((d) => d.id === 'prioritisation')!.band
    expect(band).not.toBe('strong')
  })
})

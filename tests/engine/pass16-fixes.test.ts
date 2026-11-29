import { describe, expect, it } from 'vitest'
import { testIndex } from './helpers'
import { applyAction, newGame, runDays } from '@/game/engine/orchestrator'
import { createIncident } from '@/game/incidents/create'
import { buildAnnualReview } from '@/game/debrief/review'

// The 46d1019 playtest (pass 16): docs/playtests/2026-11-29-owner-supplied-46d1019-matrix.md.
const index = testIndex()

describe('46d1019 playtest fixes', () => {
  it('stops the clock when an incident opens a response decision, so none lapses unseen (MJ-45)', () => {
    const state = newGame(index, { seed: 'incident-stop' })
    state.flags['incident.floor'] = true
    createIncident(state, index, { familyId: 'fam-data-breach' })
    let stoppedOnOpen = false
    for (let day = 0; day < 40; day += 1) {
      const before = new Set(state.decisions.openIds)
      runDays(state, index, 1)
      const opened = state.decisions.openIds.filter((id) => !before.has(id) && index.decision.get(state.decisions.decisions[id]!.defId)!.id.startsWith('dec-inc-'))
      if (opened.length > 0) { stoppedOnOpen = state.pauseReasons.includes('decision-deadline'); break }
    }
    expect(stoppedOnOpen).toBe(true)
  })

  it('makes the cancelled-tool refunds a choice rather than money that arrives by itself (MN-01)', () => {
    for (const eventId of ['evt-org-tooling-overlap', 'evt-biz-cost-of-control']) {
      const event = index.event.get(eventId)!
      expect(event.decisionId).toBeDefined()
      expect((event.effectsOnReveal ?? []).some((effect) => effect.type === 'budget.change')).toBe(false)
    }
    const state = newGame(index, { seed: 'refund-choice' })
    state.events.scheduled.push({ eventId: 'evt-org-tooling-overlap', day: state.currentDay + 1 })
    const budget = state.resources.budgetRemaining
    runDays(state, index, 1)
    const decision = Object.values(state.decisions.decisions).find((d) => d.defId === 'dec-refund-tooling')!
    expect(state.resources.budgetRemaining).toBe(budget)
    expect(applyAction(state, index, { type: 'resolveDecision', decisionId: decision.id, optionId: 'opt-refund-tooling-keep', rationaleTagIds: [] }).ok).toBe(true)
    expect(state.resources.budgetRemaining).toBe(budget + 90)
  })

  it('reads one unfinished programme as developing at best (CS-39)', () => {
    const state = newGame(index, { seed: 'none-finished' })
    Object.assign(state.programmes.programmes['prog-thirdparty']!, { status: 'active', startedDay: 0, progress: 0.87 })
    state.currentDay = 363
    expect(buildAnnualReview(state, index).dimensions.find((d) => d.id === 'programme-execution')!.band).toBe('developing')
  })

  it('says when a milestone overrides an earlier choice (MN-93)', () => {
    const def = index.programme.get('prog-thirdparty')!
    expect(def.milestones.find((m) => m.name === 'Standing access removed')!.supersedes).toEqual({ decisionId: 'dec-msp-access', optionIds: ['opt-msp-monitor', 'opt-msp-nothing'] })
  })
})

// "Fix all" on the 46d1019 report (owner, 29 November).
describe('46d1019 fix all', () => {
  it('lets one enquiry start when the team is held by programmes (MN-88)', async () => {
    const { roomForOneEnquiry } = await import('@/game/team/capacity')
    const state = newGame(index, { seed: 'room-for-one' })
    for (const fn of Object.values(state.team.functions)) fn.committed = fn.capacity
    expect(roomForOneEnquiry(state)).toBe(true)
    state.resources.focusRemaining = 5
    const result = applyAction(state, index, { type: 'startInvestigation', investigationId: 'inv-recovery-test', leaderId: index.content.leaders[0]!.id })
    expect(result.ok, result.message).toBe(true)
    expect(roomForOneEnquiry(state)).toBe(false)
  })

  it('does not raise the window blocker after the window was taken (MN-107)', () => {
    const blocker = index.programme.get('prog-ransomware')!.blockers.find((b) => b.id === 'blk-ransom-window')!
    expect(blocker.unlessCondition).toEqual({ kind: 'decision.optionTaken', decisionId: 'dec-q4-recovery-window', optionId: 'opt-q4-recovery-now' })
  })
})

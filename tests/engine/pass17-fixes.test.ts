import { describe, expect, it } from 'vitest'
import { testIndex } from './helpers'
import { applyAction, newGame, runDays } from '@/game/engine/orchestrator'
import { createIncident } from '@/game/incidents/create'
import { lastBriefingDay } from '@/game/incidents/board'
import { gateClearsWith, incidentCommand } from '@/store/selectors'

// The 576dc10 playtest (pass 17): docs/playtests/2026-12-03-owner-supplied-576dc10-matrix.md.
const index = testIndex()

function answerAll(state: ReturnType<typeof newGame>) {
  for (const id of [...state.decisions.openIds]) {
    const def = index.decision.get(state.decisions.decisions[id]!.defId)!
    for (const option of def.options) {
      if (applyAction(state, index, { type: 'resolveDecision', decisionId: id, optionId: option.id, rationaleTagIds: def.rationaleTagIds?.slice(0, 1) ?? [] }).ok) break
    }
  }
}

describe('576dc10 playtest fixes', () => {
  it('stops the clock on the last day the board can be briefed first, and says the briefing waits (MJ-45)', () => {
    const state = newGame(index, { seed: 'briefing-stop' })
    state.flags['incident.floor'] = true
    const incident = createIncident(state, index, { familyId: 'fam-data-breach' })!
    let stopDay: number | undefined
    for (let day = 0; day < 40 && stopDay === undefined; day += 1) {
      answerAll(state)
      runDays(state, index, 1)
      if (state.pauseReasons.includes('board-briefing')) stopDay = state.currentDay
    }
    const live = state.incidents.incidents[incident.id]!
    expect(stopDay).toBe(lastBriefingDay(live))
    expect(live.boardHeardElsewhereDay).toBeUndefined()
    const view = incidentCommand(state, index, incident.id)!
    expect(view.board.owed).toBe(true)
    expect(view.board.expectedBy).toBe(state.currentDay)
    // Briefed now, it counts as first.
    expect(applyAction(state, index, { type: 'briefBoard', incidentId: incident.id, tone: 'candid' }).ok).toBe(true)
    runDays(state, index, 2)
    expect(state.incidents.incidents[incident.id]!.boardHeardElsewhereDay).toBeUndefined()
  })

  it('stops Skip ahead for an urgent letter, not only urgent threat mail (MN-127)', () => {
    const state = newGame(index, { seed: 'urgent-stop' })
    state.flags['incident.floor'] = true
    for (let day = 0; day < 145; day += 1) { answerAll(state); runDays(state, index, 1) }
    answerAll(state)
    state.events.scheduled.push({ eventId: 'evt-biz-regulator-thematic', day: state.currentDay + 3 })
    let stoppedFor: string[] = []
    for (let k = 0; k < 10; k += 1) {
      answerAll(state)
      const start = state.currentDay
      applyAction(state, index, { type: 'advance', days: 30, stopOnUpdate: true, holdYearEnd: true })
      if (state.inbox.messages.some((m) => m.subject === 'Regulator opens a thematic review' && m.day > start)) { stoppedFor = state.pauseReasons; break }
    }
    expect(state.inbox.messages.find((m) => m.subject === 'Regulator opens a thematic review')!.day).toBe(state.currentDay)
    expect(stoppedFor.length).toBeGreaterThan(0)
  })

  it('makes the cloud migration slip a decision with ways to buy time back (MN-145)', () => {
    const event = index.event.get('evt-biz-migration-slip')!
    expect(event.decisionId).toBe('dec-migration-slip')
    expect((event.effectsOnReveal ?? []).some((effect) => effect.type === 'objective.delay')).toBe(false)
    const state = newGame(index, { seed: 'migration-slip' })
    state.flags['incident.floor'] = true
    state.events.suppressedEventIds.push('evt-biz-migration-slip')
    for (let day = 0; day < 112; day += 1) { answerAll(state); runDays(state, index, 1) }
    state.events.suppressedEventIds = state.events.suppressedEventIds.filter((id) => id !== 'evt-biz-migration-slip')
    answerAll(state)
    state.events.scheduled.push({ eventId: 'evt-biz-migration-slip', day: state.currentDay + 1 })
    const delayBefore = state.business.objectives['obj-cloud-migration']!.delayDays
    runDays(state, index, 1)
    const decision = Object.values(state.decisions.decisions).find((d) => d.defId === 'dec-migration-slip' && d.resolvedDay === undefined)!
    expect(state.business.objectives['obj-cloud-migration']!.delayDays).toBe(delayBefore)
    expect(applyAction(state, index, { type: 'resolveDecision', decisionId: decision.id, optionId: 'opt-slip-lend', rationaleTagIds: [] }).ok).toBe(true)
    expect(state.business.objectives['obj-cloud-migration']!.delayDays).toBe(delayBefore + 10)
  })

  it('names what clears a security check, and whether it would clear today (MN-118)', () => {
    const state = newGame(index, { seed: 'gate-clears' })
    const before = gateClearsWith(state, index, 'obj-platform-launch')!
    expect(before.options.some((text) => text.includes('Support, with conditions'))).toBe(true)
    expect(before.holdsNow).toBe(false)
    const launch = index.decision.get('dec-launch-conditions')!
    expect(launch.options.find((o) => o.id === 'opt-launch-support')!.visibleKnownEffects[0]).toMatch(/go-live review/)
  })
})

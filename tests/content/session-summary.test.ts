import { describe, expect, it } from 'vitest'
import { aggregateSessions, formatSummary, summariseSession } from '../../scripts/session/summary.ts'
import type { SessionLog } from '../../src/store/session-log'

/** `pnpm session` reads a playtest log as the measures Phase 0 asks for. */
const minute = 60_000
const log: SessionLog = {
  version: 1,
  startedAt: '2026-10-09T10:00:00.000Z',
  userAgent: 'test',
  events: [
    { at: 0, day: 1, kind: 'campaign', seed: 'p-1', difficulty: 'ciso', situation: null },
    { at: 0, day: 1, kind: 'screen', screen: 'home' },
    { at: 2 * minute, day: 1, kind: 'action', type: 'resolveDecision', decisionId: 'd1', ok: true },
    { at: 3 * minute, day: 1, kind: 'screen', screen: 'risk' },
    { at: 4 * minute, day: 1, kind: 'glossary', term: 'gls-residual' },
    { at: 5 * minute, day: 1, kind: 'action', type: 'startInvestigation', investigationId: 'i1', ok: false },
    { at: 6 * minute, day: 1, kind: 'action', type: 'startInvestigation', investigationId: 'i1', ok: true },
    { at: 7 * minute, day: 1, kind: 'action', type: 'dismissTutorial', id: 'lesson-first-quarter', ok: true },
    { at: 9 * minute, day: 1, kind: 'screen', screen: 'home' },
    { at: 10 * minute, day: 1, kind: 'action', type: 'advance', days: 30, ok: true },
    { at: 10 * minute, day: 31, kind: 'paused', reasons: ['decision-deadline'] },
    { at: 12 * minute, day: 31, kind: 'paused', reasons: ['decision-deadline', 'quarter-end'] },
  ],
}

describe('reading a session log', () => {
  const summary = summariseSession(log)

  it('times the firsts by success, not by attempt', () => {
    expect(summary.firsts.decision).toEqual({ day: 1, minutes: 2 })
    // The first try at an enquiry was refused; the one that counts is the next.
    expect(summary.firsts.enquiry).toEqual({ day: 1, minutes: 6 })
    expect(summary.firsts.programme).toBeNull()
  })

  it('says how long was spent where', () => {
    expect(summary.screens).toHaveLength(2)
    expect(summary.screens).toEqual(
      expect.arrayContaining([
        { screen: 'risk', visits: 1, minutes: 6 },
        { screen: 'home', visits: 2, minutes: 6 },
      ]),
    )
    expect(summary.minutesPlayed).toBe(12)
    expect(summary.dayReached).toBe(31)
  })

  it('collects what the player reached for and where the clock stopped them', () => {
    expect(summary.glossary).toEqual(['gls-residual'])
    expect(summary.lessonsDismissed).toEqual(['lesson-first-quarter'])
    expect(summary.skips).toEqual([{ day: 1, days: 30 }])
    expect(summary.pauses).toEqual([
      { reason: 'decision-deadline', count: 2 },
      { reason: 'quarter-end', count: 1 },
    ])
  })

  it('prints a page a facilitator can paste', () => {
    const text = formatSummary(summary)
    expect(text).toContain('Campaign: seed p-1, ciso')
    expect(text).toContain('First enquiry:      day 1, 6 min in')
    expect(text).toContain('First programme:    never')
  })

  it('reads many sessions as one table', () => {
    const idle = summariseSession({ ...log, events: log.events.slice(0, 2) })
    const text = aggregateSessions([summary, idle])
    expect(text).toContain('2 sessions')
    expect(text).toContain('Took a decision:       1 of 2, median 2 min in')
    expect(text).toContain('First skip ahead:      median day 1')
  })
})

describe('what the game did, from logs recorded since 3 December 2026', () => {
  const withGame: SessionLog = {
    ...log,
    events: [
      ...log.events,
      { at: 13 * minute, day: 40, kind: 'budget', from: 1700, to: 1550 },
      { at: 13 * minute, day: 41, kind: 'budget', from: 1550, to: 1610 },
      { at: 14 * minute, day: 50, kind: 'incident', incidentId: 'inc-1', familyId: 'fam-ransomware', phase: 'detected' },
      { at: 15 * minute, day: 58, kind: 'incident', incidentId: 'inc-1', familyId: 'fam-ransomware', phase: 'closed' },
      { at: 15 * minute, day: 52, kind: 'message', messageId: 'm1', type: 'board', priority: 'normal' },
      { at: 15 * minute, day: 53, kind: 'message', messageId: 'm2', type: 'email', priority: 'low' },
      { at: 16 * minute, day: 53, kind: 'read', messageId: 'm2' },
    ],
  }
  const summary = summariseSession(withGame)

  it('totals money, follows incidents and counts letters left unopened', () => {
    expect(summary.budget).toEqual({ movements: 2, spent: 150, received: 60 })
    expect(summary.incidents).toEqual([{ incidentId: 'inc-1', familyId: 'fam-ransomware', startedDay: 50, closedDay: 58 }])
    expect(summary.letters).toEqual({ arrived: 2, opened: 1, urgentUnopened: 1 })
    expect(formatSummary(summary)).toContain('1 urgent or board letters never opened')
  })

  it('says an older log has none of it rather than printing zeros', () => {
    expect(formatSummary(summariseSession(log))).toContain('What the game did: not in this log')
  })
})

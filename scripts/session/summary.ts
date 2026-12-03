/**
 * What a playtest session log says, as the measures Phase 0 of
 * docs/ROADMAP.md asks for. Pure, so it can be tested without a file.
 */
import type { SessionEvent, SessionLog } from '../../src/store/session-log'

export interface SessionSummary {
  campaign?: { seed: string; difficulty: string; situation: string | null }
  minutesPlayed: number
  dayReached: number
  finishedYear: boolean
  firsts: Record<'decision' | 'enquiry' | 'programme' | 'boardPaper', { day: number; minutes: number } | null>
  screens: { screen: string; visits: number; minutes: number }[]
  glossary: string[]
  lessonsDismissed: string[]
  pauses: { reason: string; count: number }[]
  skips: { day: number; days: number }[]
  actions: { type: string; count: number }[]
  /** Logs recorded since 3 December 2026 also carry what the game did. */
  budget: { movements: number; spent: number; received: number }
  incidents: { incidentId: string; familyId: string; startedDay: number; closedDay: number | null }[]
  letters: { arrived: number; opened: number; urgentUnopened: number }
}

const minutes = (ms: number) => Math.round((ms / 60_000) * 10) / 10

const FIRSTS: Record<keyof SessionSummary['firsts'], string> = {
  decision: 'resolveDecision',
  enquiry: 'startInvestigation',
  programme: 'startProgramme',
  boardPaper: 'completeQuarterReview',
}

export function summariseSession(log: SessionLog): SessionSummary {
  const events = log.events
  const last = events.at(-1)
  const campaign = events.find((event) => event.kind === 'campaign')
  const succeeded = (event: SessionEvent) => event.kind === 'action' && event.ok === true

  const firsts = Object.fromEntries(
    Object.entries(FIRSTS).map(([name, type]) => {
      const hit = events.find((event) => succeeded(event) && event.type === type)
      return [name, hit ? { day: hit.day ?? 0, minutes: minutes(hit.at) } : null]
    }),
  ) as SessionSummary['firsts']

  // Time on a screen runs from opening it to opening the next one.
  const screenTime = new Map<string, { visits: number; ms: number }>()
  let open: SessionEvent | undefined
  for (const event of [...events.filter((e) => e.kind === 'screen'), ...(last ? [{ ...last, kind: 'screen' as const, screen: '' }] : [])]) {
    if (open && typeof open.screen === 'string' && open.screen) {
      const entry = screenTime.get(open.screen) ?? { visits: 0, ms: 0 }
      entry.visits += 1
      entry.ms += event.at - open.at
      screenTime.set(open.screen, entry)
    }
    open = event
  }

  const count = (values: string[]) => {
    const tally = new Map<string, number>()
    for (const value of values) tally.set(value, (tally.get(value) ?? 0) + 1)
    return [...tally].sort((a, b) => b[1] - a[1])
  }

  const actions = events.filter((event) => event.kind === 'action')
  return {
    campaign: campaign
      ? { seed: String(campaign.seed), difficulty: String(campaign.difficulty), situation: (campaign.situation as string | null) ?? null }
      : undefined,
    minutesPlayed: minutes(last?.at ?? 0),
    dayReached: Math.max(0, ...events.map((event) => event.day ?? 0)),
    finishedYear: events.some((event) => event.kind === 'year-end'),
    firsts,
    screens: [...screenTime]
      .map(([screen, entry]) => ({ screen, visits: entry.visits, minutes: minutes(entry.ms) }))
      .sort((a, b) => b.minutes - a.minutes),
    glossary: events.filter((event) => event.kind === 'glossary').map((event) => String(event.term ?? '(index)')),
    lessonsDismissed: actions.filter((event) => event.type === 'dismissTutorial').map((event) => String(event.id)),
    pauses: count(events.filter((event) => event.kind === 'paused').flatMap((event) => event.reasons as string[])).map(
      ([reason, n]) => ({ reason, count: n }),
    ),
    skips: actions
      .filter((event) => event.type === 'advance')
      .map((event) => ({ day: event.day ?? 0, days: Number(event.days) })),
    actions: count(actions.filter(succeeded).map((event) => String(event.type))).map(([type, n]) => ({ type, count: n })),
    budget: budgetOf(events),
    incidents: incidentsOf(events),
    letters: lettersOf(events),
  }
}

function budgetOf(events: SessionEvent[]): SessionSummary['budget'] {
  const moves = events.filter((event) => event.kind === 'budget').map((event) => Number(event.to) - Number(event.from))
  return {
    movements: moves.length,
    spent: moves.filter((delta) => delta < 0).reduce((sum, delta) => sum - delta, 0),
    received: moves.filter((delta) => delta > 0).reduce((sum, delta) => sum + delta, 0),
  }
}

function incidentsOf(events: SessionEvent[]): SessionSummary['incidents'] {
  const seen = new Map<string, SessionSummary['incidents'][number]>()
  for (const event of events.filter((e) => e.kind === 'incident')) {
    const id = String(event.incidentId)
    const entry = seen.get(id) ?? { incidentId: id, familyId: String(event.familyId), startedDay: event.day ?? 0, closedDay: null }
    if (event.phase === 'closed') entry.closedDay = event.day ?? 0
    seen.set(id, entry)
  }
  return [...seen.values()]
}

function lettersOf(events: SessionEvent[]): SessionSummary['letters'] {
  const arrived = events.filter((event) => event.kind === 'message')
  const opened = new Set(events.filter((event) => event.kind === 'read').map((event) => String(event.messageId)))
  return {
    arrived: arrived.length,
    opened: arrived.filter((event) => opened.has(String(event.messageId))).length,
    urgentUnopened: arrived.filter((event) => (event.priority === 'urgent' || event.priority === 'critical' || event.type === 'board') && !opened.has(String(event.messageId))).length,
  }
}

export function formatSummary(summary: SessionSummary): string {
  const first = (name: keyof SessionSummary['firsts']) => {
    const hit = summary.firsts[name]
    return hit ? `day ${hit.day}, ${hit.minutes} min in` : 'never'
  }
  const lines = [
    summary.campaign
      ? `Campaign: seed ${summary.campaign.seed}, ${summary.campaign.difficulty}${summary.campaign.situation ? `, ${summary.campaign.situation}` : ''}`
      : 'Campaign: none opened',
    `Played ${summary.minutesPlayed} min, reached day ${summary.dayReached}${summary.finishedYear ? ', finished the year' : ''}`,
    '',
    `First decision:     ${first('decision')}`,
    `First enquiry:      ${first('enquiry')}`,
    `First programme:    ${first('programme')}`,
    `First board paper:  ${first('boardPaper')}`,
    '',
    'Screens (minutes, visits):',
    ...summary.screens.map((s) => `  ${s.screen.padEnd(14)} ${String(s.minutes).padStart(5)}  ${s.visits}`),
    '',
    `Glossary opened: ${summary.glossary.length === 0 ? 'never' : summary.glossary.join(', ')}`,
    `Lessons dismissed: ${summary.lessonsDismissed.length === 0 ? 'none' : summary.lessonsDismissed.join(', ')}`,
    `Clock stopped for: ${summary.pauses.length === 0 ? 'nothing' : summary.pauses.map((p) => `${p.reason} ×${p.count}`).join(', ')}`,
    `Skipped ahead: ${summary.skips.length === 0 ? 'never' : summary.skips.map((s) => `day ${s.day}`).join(', ')}`,
    '',
    'Actions taken:',
    ...summary.actions.map((a) => `  ${a.type.padEnd(24)} ${a.count}`),
    '',
    // Older logs carry none of these; say so rather than print zeros.
    ...(summary.budget.movements + summary.incidents.length + summary.letters.arrived === 0
      ? ['What the game did: not in this log (recorded before 3 December 2026, or nothing happened)']
      : [
          `Budget: ${summary.budget.movements} movements, £${summary.budget.spent}k out, £${summary.budget.received}k in`,
          `Incidents: ${summary.incidents.length === 0 ? 'none' : summary.incidents.map((i) => `${i.familyId} day ${i.startedDay}${i.closedDay === null ? ', still open' : `–${i.closedDay}`}`).join('; ')}`,
          `Letters: ${summary.letters.arrived} arrived, ${summary.letters.opened} opened, ${summary.letters.urgentUnopened} urgent or board letters never opened`,
        ]),
  ]
  return lines.join('\n')
}

/**
 * Many sessions at once, for the tuning cadence in docs/PLAYTEST.md: the
 * middle of each measure across the logs, so a month's playtests read as one
 * table rather than a pile of files. Telemetry without a server.
 */
export function aggregateSessions(summaries: SessionSummary[]): string {
  const median = (values: number[]) => {
    if (values.length === 0) return undefined
    const sorted = [...values].sort((a, b) => a - b)
    return sorted[Math.floor((sorted.length - 1) / 2)]
  }
  const firstMinutes = (name: keyof SessionSummary['firsts']) => {
    const reached = summaries.map((summary) => summary.firsts[name]).filter((hit): hit is { day: number; minutes: number } => hit !== null)
    const middle = median(reached.map((hit) => hit.minutes))
    return `${reached.length} of ${summaries.length}${middle === undefined ? '' : `, median ${middle} min in`}`
  }
  const screenTotals = new Map<string, number>()
  for (const summary of summaries) for (const screen of summary.screens) screenTotals.set(screen.screen, (screenTotals.get(screen.screen) ?? 0) + screen.minutes)
  const totalMinutes = [...screenTotals.values()].reduce((sum, minutes) => sum + minutes, 0) || 1
  const firstSkips = summaries.map((summary) => summary.skips[0]?.day).filter((day): day is number => day !== undefined)
  return [
    `${summaries.length} sessions`,
    `Finished the year:     ${summaries.filter((summary) => summary.finishedYear).length} of ${summaries.length}`,
    `Median minutes played: ${median(summaries.map((summary) => summary.minutesPlayed)) ?? 0}`,
    `Median day reached:    ${median(summaries.map((summary) => summary.dayReached)) ?? 0}`,
    '',
    `Took a decision:       ${firstMinutes('decision')}`,
    `Commissioned enquiry:  ${firstMinutes('enquiry')}`,
    `Started a programme:   ${firstMinutes('programme')}`,
    `Filed a board paper:   ${firstMinutes('boardPaper')}`,
    `First skip ahead:      ${firstSkips.length === 0 ? 'never' : `median day ${median(firstSkips)}`}`,
    `Opened the glossary:   ${summaries.filter((summary) => summary.glossary.length > 0).length} of ${summaries.length}`,
    '',
    'Share of time by screen:',
    ...[...screenTotals]
      .sort((a, b) => b[1] - a[1])
      .map(([screen, minutes]) => `  ${screen.padEnd(14)} ${String(Math.round((minutes / totalMinutes) * 100)).padStart(3)}%`),
  ].join('\n')
}

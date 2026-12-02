/**
 * Command view for a live incident.
 *
 * The simulation always modelled incidents well; the interface treated one as a
 * status line on the Home screen, so the organisation could be in crisis while
 * the game still looked like ordinary management. This sits above every screen
 * while an incident runs and shows the three things a CISO actually needs: what
 * is known so far, what has already been decided, and what is waiting on them.
 *
 * Everything shown comes from what the player has been told. The attack path is
 * hidden truth and does not appear here.
 */
import { Button, Card, CardBody, Disclosure } from '@/components/ui/primitives'
import { useCampaignIndex, useGameStore } from '@/store/game-store'
import { incidentCommands } from '@/store/selectors'
import { plural, shortDate } from '@/lib/formatting/labels'
import { CAMPAIGN_DAYS } from '@/game/types'
import { IncidentIllustration } from './IncidentIllustration'

function idleLine(phase: string, decided: boolean): string {
  if (phase === 'signal') return 'It is not confirmed, and there is nothing to decide until it is.'
  // Escalation lasts a day; the response decisions open on the next.
  if (phase === 'escalation') return 'The response team is framing the first decisions, and they reach you when the clock next moves.'
  return decided
    ? 'The response runs on what you decided. The journal below records each change.'
    : 'The response team is running it without your direction. The journal below records each change.'
}

export function IncidentCommand() {
  const state = useGameStore((store) => store.state)
  const index = useCampaignIndex()
  const setUi = useGameStore((store) => store.setUi)
  const screen = useGameStore((store) => store.ui.screen)
  const setScreen = useGameStore((store) => store.setScreen)
  const dispatch = useGameStore((store) => store.dispatch)
  // Once the year is over nothing can be decided, and the panel sat above the
  // annual review offering a response log. The review says the incident was
  // still running when the year was written up.
  if (!state || state.finished) return null

  // One panel per open incident. Two overlapping incidents showed only the
  // first, and the second's board briefing could not be given until the
  // board had heard elsewhere (80611b8 playtest, MJ-14).
  const incidents = incidentCommands(state, index)
  if (incidents.length === 0) return null

  return (<>{incidents.map((incident, position) => {
    const headingId = position === 0 ? 'incident-command' : `incident-command-${incident.id}`
    return (
    <Card
      // Keyed by the incident, so a new one arrives rather than appearing.
      key={incident.id}
      className="response-room animate-arrive mb-4 overflow-hidden border-band-severe/60 shadow-[var(--shadow-lift)]"
      // Announced once when it appears, then left alone: a live region that
      // re-reads on every tick would talk over the player all day.
      role="region"
      aria-labelledby={headingId}
    >
      {/* The band stays pinned while the panel scrolls with the page. The
          whole panel was sticky, and twice a player mid-incident found it
          covering the Decide control they were trying to reach. */}
      <p className="sticky top-0 z-10 bg-alarm px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-on-alarm">
        Incident active · {incident.name} · {incident.phaseLabel}
      </p>
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 id={headingId} tabIndex={-1} className="scroll-mt-36 font-display text-xl leading-tight text-balance">
              {incident.name}
            </h2>
            <p className="mt-1 text-sm text-ink-muted text-pretty">
              {incident.phaseLabel} ·{' '}
              {incident.daysRunning === 0 ? 'today' : `day ${incident.daysRunning + 1} of the response`}
              {incident.detectedDay === undefined && ' · not yet confirmed detected'}
            </p>
          </div>
          {screen === 'home' && <IncidentIllustration name={incident.name} phase={incident.phaseLabel} className="w-24 shrink-0 sm:w-40" />}
          {incident.awaiting.length === 0 && incident.timeline.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              className="w-full sm:w-auto"
              onClick={() => {
                // Land on the incident, not on whatever was selected last time.
                const latest = incident.timeline.at(-1)
                setUi({ selectedMessageId: latest?.messageId })
                setScreen('inbox')
              }}
            >
              Read the latest incident message
            </Button>
          )}
        </div>

        {/*
          The operational state, in words. Containment is a 0..1 number
          internally and never appears as one: the player is told where the
          response has got to, not given a percentage to optimise.
        */}
        <div className="incident-situation grid grid-cols-2 gap-3 border-y border-line py-3 text-sm sm:grid-cols-3">
          <span className="text-ink-muted">
            <span className="mb-1 block text-xs text-ink-faint">Containment:</span> {incident.containmentLabel}
          </span>
          <span className="text-ink-muted">
            <span className="mb-1 block text-xs text-ink-faint">Recovery:</span> {incident.recoveryLabel}
          </span>
          {screen === 'home' && incident.servicesAffected.length > 0 && (
            <span className="col-span-2 text-ink-muted sm:col-span-1">
              <span className="mb-1 block text-xs text-ink-faint">Services:</span> {incident.servicesAffected.join(', ')}
            </span>
          )}
        </div>

        {/* On the day an incident escalates, and after its decisions are
            answered, the panel was an alarm with nothing to act on, and a
            first-time player could not tell whether they had missed something. */}
        {/* A briefing the board is owed is something waiting on the player:
            "Nothing waits on you yet" sat above it while its deadline lapsed
            (576dc10 playtest, MJ-45 / CS-26). */}
        {incident.awaiting.length === 0 && incident.board.owed && (
          <p className="incident-actions rounded-lg border border-band-severe/50 bg-surface p-3 text-sm text-pretty">
            <span className="font-medium">The board briefing waits on you</span>
            {incident.board.expectedBy !== undefined && incident.board.expectedBy >= incident.board.today
              ? `, ${incident.board.expectedBy === incident.board.today ? 'today' : `by ${shortDate(incident.board.expectedBy)}`}.`
              : '.'}{' '}
            The clock stops on its last day.
          </p>
        )}
        {incident.awaiting.length === 0 && !incident.board.owed && (
          <p className="incident-actions rounded-lg border border-line bg-surface p-3 text-sm text-pretty">
            <span className="font-medium">Nothing waits on you yet.</span>{' '}
            {idleLine(incident.phase, incident.taken.length > 0)}
          </p>
        )}

        {incident.awaiting.length > 0 && (
          <div className="incident-actions rounded-lg border border-band-severe/50 bg-surface p-3">
            <p className="text-sm font-medium">
              {plural(incident.awaiting.length, 'decision', 'decisions')} waiting on you
            </p>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {incident.awaiting.map((item) => (
                <li key={item.decisionId}>
                  <Button variant="primary" size="sm" className="w-full justify-start text-left" onClick={() => setUi({ openDecisionId: item.decisionId })}>
                    {item.title}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* The board reacts to how it hears about an incident, not to the
            incident alone (owner, 19 November). */}
        <div className="incident-board flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface p-3 text-sm" aria-label="The board">
          <p className="min-w-0 flex-1 text-pretty">
            {incident.board.briefedDay !== undefined
              ? `Board briefed on ${shortDate(incident.board.briefedDay)}${incident.board.heardElsewhere ? ', after it had heard elsewhere.' : incident.board.tone === 'reassuring' ? ': you told it the incident is in hand.' : ': what is known and what is not.'}`
              : incident.board.heardElsewhere
                ? 'The board heard about this elsewhere first. It still expects your account.'
                : incident.board.expectedBy !== undefined
                  ? incident.board.expectedBy < incident.board.today
                    ? `The board expected to hear from you by ${shortDate(incident.board.expectedBy)}. A briefing now is late, and the committee will say so.`
                    : `The board expects to hear from you ${incident.board.expectedBy >= CAMPAIGN_DAYS ? 'before the year closes' : incident.board.expectedBy === incident.board.today ? 'today' : `by ${shortDate(incident.board.expectedBy)}`}, before it hears elsewhere. How you put it is remembered when the incident closes.`
                  : 'Once the response starts, the board expects to hear from you within three days, before it hears elsewhere.'}
          </p>
          {incident.board.canBrief && (
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <Button variant="secondary" size="sm" className="w-full sm:w-auto" onClick={() => dispatch({ type: 'briefBoard', incidentId: incident.id, tone: 'candid' })}>
                Brief the board: what we know and do not · 1 attention
              </Button>
              <Button variant="secondary" size="sm" className="w-full sm:w-auto" onClick={() => dispatch({ type: 'briefBoard', incidentId: incident.id, tone: 'reassuring' })}>
                Brief the board: it is in hand · 1 attention
              </Button>
            </div>
          )}
        </div>

        <Disclosure key={`${incident.id}:${screen}`} summary="Response journal" defaultOpen={screen === 'home'}>
          {screen !== 'home' && <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <p>Services: {incident.servicesAffected.length ? incident.servicesAffected.join(', ') : 'Not yet confirmed'}</p>
            <IncidentIllustration name={incident.name} phase={incident.phaseLabel} className="w-24 shrink-0 sm:w-40" />
          </div>}
          {incident.timeline.length > 0 && (
            <div>
              <p className="text-xs font-medium text-ink-faint">Latest update</p>
              <ol className="response-timeline mt-3 text-sm">
                {incident.timeline.slice(-1).map((entry, position) => (
                  <li key={`${entry.day}-${position}`} className="flex gap-3 text-pretty">
                    <span className="shrink-0 tabular-nums text-ink-faint">{shortDate(entry.day)}</span>
                    <span className="text-ink-muted">{entry.text}</span>
                  </li>
                ))}
              </ol>
              {incident.timeline.length > 1 && <div className="mt-3"><Disclosure summary={`Earlier updates (${incident.timeline.length - 1})`}>
                <ol className="response-timeline space-y-3">
                  {incident.timeline.slice(0, -1).map((entry, position) => <li key={`${entry.day}-${position}`} className="flex gap-3 text-pretty">
                    <span className="shrink-0 tabular-nums text-ink-faint">{shortDate(entry.day)}</span>
                    <span>{entry.text}</span>
                  </li>)}
                </ol>
              </Disclosure></div>}
            </div>
          )}

          {incident.taken.length > 0 && (
            <Disclosure summary={`What you have already decided (${incident.taken.length})`}>
              <ul className="mt-1.5 space-y-1 text-sm">
                {incident.taken.map((entry, position) => (
                  <li key={`${entry.day}-${position}`} className="flex gap-2 text-pretty">
                    <span className="shrink-0 tabular-nums text-ink-faint">{shortDate(entry.day)}</span>
                    <span className="text-ink-muted">
                      {entry.title}: <span className="text-ink">{entry.option}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Disclosure>
          )}

        </Disclosure>
      </CardBody>
    </Card>
    )
  })}</>)
}

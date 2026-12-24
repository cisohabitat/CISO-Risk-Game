import { ExecutiveBrief } from '@/components/game/ExecutiveBrief'
import { DeliveryWatch, GuidedExploration } from '@/components/game/GuidedProgress'
import { ObjectiveTracker } from '@/components/game/ObjectiveTracker'
import { BudgetActivity, QuietWeekNote, SkippedMail } from '@/components/game/BriefingNotes'
import { CapacityNotice } from '@/components/game/CapacityNotice'
import { SocWarnings } from '@/components/game/SocWarnings'
import { ProgrammeCommitments } from '@/components/game/ProgrammeCommitments'
/**
 * Home / CISO briefing (plan §28.1): the day, what needs you, what changed and
 * what you still do not know. Qualitative language throughout.
 */
import { Badge, Button, Card, CardBody, Disclosure, EmptyState, Meter, SectionHeading } from '@/components/ui/primitives'
import { DecisionList } from '@/components/decisions/DecisionList'
import { Collisions } from '@/components/game/Collisions'
import { CampaignFeedback } from '@/components/game/CampaignFeedback'
import { QuarterOffice } from '@/components/game/QuarterOffice'
import { CameBack } from '@/components/game/CameBack'
import { Terms } from '@/components/game/Terms'
import { PatternNotice } from '@/components/risk/PatternNotice'
import { Onboarding } from '@/components/game/Onboarding'
import { useCampaignIndex, useGameStore } from '@/store/game-store'
import { wantsYouCount, openSocWarnings, briefing, collisions, patternSuggestions, topConcerns, visibleRisks, undiscoveredCount, programmeViews, teamView, quarterProgress } from '@/store/selectors'
import { attentionLeft, bandTone, capacityTone, confidenceTone, money, plural, shortDate, trendBadge, statusLabel } from '@/lib/formatting/labels'
import { RISK_BAND_LABEL } from '@/game/risk/bands'

export function HomeScreen() {
  const state = useGameStore((store) => store.state)
  const index = useCampaignIndex()
  const setScreen = useGameStore((store) => store.setScreen)
  const setUi = useGameStore((store) => store.setUi)
  const openGlossary = useGameStore((store) => store.openGlossary)
  if (!state) return null

  const view = briefing(state, index)
  const concerns = topConcerns(state, index, 3)
  const unknown = undiscoveredCount(state)
  // What this year is building: a programme an earlier year finished is on
  // the Programmes screen, not under "building".
  const programmes = programmeViews(state, index).filter(
    (p) => p.status !== 'proposed' && !(p.status === 'complete' && (state.programmes.programmes[p.id]?.completedDay ?? 0) < 0),
  )
  const team = teamView(state, index)
  const progress = quarterProgress(state, index)
  const reviewsDue = visibleRisks(state, index).filter((risk) => risk.reviewDue && risk.status !== 'closed')
  const lastHighlights = state.history.entries.filter((entry) => entry.day >= state.currentDay - 7).slice(-4).reverse()
  // Counted here as well as inside the two components, so the masthead can say
  // how many things want the player before they scroll to find out.
  const pressing = collisions(state, index).filter((collision) => collision.verdict !== 'covered')
  const patterns = patternSuggestions(state, index)

  // What actually wants the player today. The four standing bands used to open
  // the screen in four bordered cards of equal weight, alongside eleven other
  // cards — so nothing looked more important than anything else and the whole
  // thing read as a dashboard. The brief leads with what needs an answer; the
  // standing picture is below it, unboxed, where it belongs.
  // A blocked programme waits on the player too. Blockers reached a playtester
  // only through the inbox and a board paper line, never here.
  const blocked = programmeViews(state, index).filter((p) => p.blockers.length > 0 && (p.status === 'active' || p.status === 'at-risk'))
  const wantsYou = wantsYouCount(state, index)

  return (
    <div className="space-y-6">
      {/* A brief has a masthead. It costs nothing and it tells the player what
          kind of document they are reading. */}
      <header className="morning-brief border-b border-line pb-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-ink-faint">
            CISO brief · {view.yearLabel ? `${view.yearLabel} · ` : ''}{view.weekLabel}
          </p>
          <p className="text-xs uppercase tracking-[0.18em] text-ink-faint">
            {index.content.meta.organisation} · Internal
          </p>
        </div>
        <h1 id="standing" className="mt-2 font-display text-2xl leading-tight text-balance sm:text-[1.75rem]">
          {wantsYou === 0
            ? view.activeIncident
              ? 'An incident is running. Response decisions follow as it develops.'
              : 'Nothing is waiting on you today.'
            : `${plural(wantsYou, 'thing')} ${wantsYou === 1 ? 'needs' : 'need'} your attention.`}
        </h1>
        {/* The situation, named from the first morning: "Surprise me" told the
            player its pick only inside a decision paper (15-run playtest, November). */}
        <p className="mt-1 text-sm text-ink-muted">{view.dateLabel}{state.situationId && index.situation.get(state.situationId) ? ` · ${index.situation.get(state.situationId)!.name}` : ''}</p>
        {wantsYou > 0 && <p className="mt-2 text-xs text-ink-muted" role="note" aria-label="Attention breakdown">{plural(view.openDecisions, 'open decision')} · {state.reviews.pendingQuarter !== undefined ? '1 board paper' : '0 board papers'} · {plural(blocked.length, 'blocked programme')} · {pressing.length > 0 ? <a className="underline" href="#collisions">{plural(pressing.length, 'trade-off')}, listed under What is about to collide</a> : plural(0, 'trade-off')}{openSocWarnings(state, index).length > 0 ? ' · a SOC warning' : ''}.</p>}
        {/* The count moved 1, 4, 1, 8, none, 11 with no action and no reason
            given (576dc10 playtest, MN-03 / MN-113): a suggestion is offered
            while its evidence is fresh, and the line now says so. */}
        {patterns.length > 0 && <p className="mt-2 text-xs text-ink-muted">{plural(patterns.length, 'suggested hypothesis', 'suggested hypotheses')} from evidence found in the last 12 days, to explore when you have time. Each leaves this list as its evidence ages, so the number moves without you doing anything.</p>}
        {view.openDecisions > 0 && <p className="mt-2 text-sm text-ink-muted">Start with the next decision below.</p>}
      </header>

      <section aria-labelledby="decisions">
        <SectionHeading>
          <span id="decisions">Waiting on you</span>
        </SectionHeading>
        {/* The quarterly board paper only ever appeared on the Board
            screen. A player working from the Briefing — where the game
            puts them, and where this section tells them what needs an
            answer — could play a whole year, take every decision in good
            time, and still be told at the close that they prepared none of
            the four. "Nothing is waiting on you" was being shown with a
            board paper outstanding. */}
        {state.reviews.pendingQuarter !== undefined && (
          <Card className="mb-3 border-accent/40 bg-accent-soft/25">
            <CardBody className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium text-balance">
                  The Q{state.reviews.pendingQuarter} board paper is due
                </p>
                <p className="mt-0.5 text-sm text-ink-muted text-pretty">
                  What the board hears about this quarter, and what they do not, is your call.
                </p>
              </div>
              {/* Opens the paper, as the deadline strip does; it opened the Board
                  screen and left the player to find it (15-run replay, run 10). */}
              <Button variant="primary" size="sm" onClick={() => { useGameStore.getState().dispatch({ type: 'setSpeed', speed: 'paused' }); useGameStore.getState().setUi({ openBoardPaper: true }); setScreen('board') }}>
                Prepare it
              </Button>
            </CardBody>
          </Card>
        )}
        {blocked.map((programme) => (
          <Card key={programme.id} className="mb-3 border-band-elevated/40">
            <CardBody className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium text-balance">{programme.name} is blocked</p>
                <p className="mt-0.5 text-sm text-ink-muted text-pretty">{programme.blockers[0]!.name}</p>
              </div>
              <Button variant="secondary" size="sm" aria-label={`See what clears it: ${programme.name}`} onClick={() => setScreen('programmes')}>
                See what clears it
              </Button>
            </CardBody>
          </Card>
        ))}
        {/* A failed assumption stopped the clock with nothing to read on the
            Briefing (57c9605 playtest, MN-53). Shown for a fortnight. */}
        {Object.values(state.assumptions.assumptions)
          .filter((assumption) => assumption.status === 'invalidated' && assumption.invalidatedDay !== undefined && assumption.invalidatedDay !== assumption.createdDay && state.currentDay - assumption.invalidatedDay <= 14)
          .map((assumption) => (
            <Card key={assumption.id} className="mb-3 border-band-elevated/40">
              <CardBody className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-balance">An assumption no longer holds: {assumption.statement}</p>
                  <p className="mt-0.5 text-sm text-ink-muted text-pretty">{assumption.invalidationReason} Relied on since {shortDate(assumption.createdDay)}; found not to hold {shortDate(assumption.invalidatedDay!)}.</p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => { useGameStore.getState().setUi({ riskTab: 'risks', selectedScenarioId: assumption.linkedScenarioIds[0] }); setScreen('risk') }}>
                  Review the risk
                </Button>
              </CardBody>
            </Card>
          ))}
        <SocWarnings />
        <DecisionList
          limit={4}
          emphasizeFirst={state.reviews.pendingQuarter === undefined && blocked.length === 0}
          quiet={state.reviews.pendingQuarter !== undefined || blocked.length > 0}
          elsewhere={pressing.length + patterns.length > 0}
        />
        {/* For four weeks after an incident closes, not for the rest of the
            year: it sat on the Briefing from June to December (576dc10
            playtest, MN-132). The debrief stays on the year screen. */}
        {!state.finished && Object.values(state.incidents.incidents).some((incident) => incident.reconstruction && (incident.phase !== 'closed' || state.currentDay - incident.phaseEnteredDay <= 28)) && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-y border-line py-3 text-sm">
            <p>An incident debrief is available, including its recorded response choices.</p>
            <Button variant="secondary" size="sm" onClick={() => {
              // To the recap itself: it sits below the year timeline, and the
              // button landed on the timeline (4398537 playtest, run 8).
              setScreen('debrief')
              // The year screen loads on demand, so the recap may not exist
              // on the next frame; one try landed on the top of Your year in
              // seven runs (80611b8 playtest, MN-07). Try for about a second.
              let tries = 0
              const land = () => {
                const target = document.getElementById('incidents')
                if (target) target.scrollIntoView?.({ block: 'start' })
                else if ((tries += 1) < 60) requestAnimationFrame(land)
              }
              requestAnimationFrame(land)
            }}>Review incident recap</Button>
          </div>
        )}
      </section>

      <Collisions />
      <nav aria-label="Briefing sections" className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium">
        <a className="underline" href="#next-action">Next action</a>
        <a className="underline" href="#executive">Coming up</a>
        <a className="underline" href="#organisation-today">Your organisation</a>
        <a className="underline" href="#objective-tracker">Business dates</a>
        <a className="underline" href="#resources">Resources</a>
      </nav>
      <div id="next-action" className="scroll-mt-36 space-y-3">
        <GuidedExploration />
        <Onboarding className="mb-0" />
        <QuietWeekNote />
      </div>
      <div id="executive" className="scroll-mt-36 space-y-3">
        <DeliveryWatch />
        <ProgrammeCommitments />
        <ExecutiveBrief key={`${state.gameId}-${state.year}`} />
        <CampaignFeedback kind="quarter" />
      </div>
      <QuarterOffice quarter={view.quarter} year={state.year ?? 1} />

      {/* The standing picture. One strip, four readings, no borders: these are
          the state of the organisation, not four things to do. */}
      <section id="organisation-today" aria-label="Where the organisation stands" className="scroll-mt-36 border-y border-line py-3">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
          <Standing
            label="Residual exposure"
            value={RISK_BAND_LABEL[view.residualExposure]}
            tone={bandTone(view.residualExposure)}
            onInfo={() => openGlossary('gls-residual')}
          />
          <Standing label="Board confidence" value={view.boardConfidence} tone="accent" />
          <Standing
            label="Unallocated capacity"
            value={view.teamCapacity}
            tone={capacityTone(view.teamCapacity)}
            note={view.teamHealthNote}
            onInfo={() => openGlossary('gls-capacity')}
          />
          <Standing
            label="Recovery confidence"
            onInfo={() => openGlossary('gls-recovery-confidence')}
            value={view.recoveryConfidence}
            tone={view.recoveryConfidence === 'Limited' ? 'high' : view.recoveryConfidence === 'Partial' ? 'elevated' : 'low'}
            note={['Confidence that services can be restored. Programmes build capability; a recovery test checks it.', view.recoveryNote].filter(Boolean).join(' ')}
          />
        </dl>
        {/* What the quarter has produced, so a quarter of work reads
            differently from a quarter of nothing before the review says so. */}
        <p className="mt-3 border-t border-line pt-3 text-sm text-ink-muted text-pretty" data-testid="quarter-progress">
          <span className="mr-2 font-medium text-ink">So far in Q{view.quarter}:</span>
          {progress.length > 0 ? progress.join(' · ') : 'Nothing has come back yet.'}
        </p>
      </section>

      <CapacityNotice />
      <PatternNotice />
      <BudgetActivity />
      <Disclosure summary="How to judge your year" defaultOpen={state.currentDay <= 7}>
        <p className="mb-2">“Mixed first year” means that useful capability and defensible choices can coexist with serious gaps. Strong individual dimensions do not cancel weak business delivery or an unsustainable team. Programme completion is one part of the year, not its win condition.</p>
        <p>The annual review weighs eight dimensions equally. Protect delivery, keep the team sustainable and test the assumptions behind your biggest risks.</p>
        <details className="mt-2">
          <summary className="cursor-pointer font-medium">What can limit my verdict?</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Meeting zero or one of five business objectives limits the verdict to Difficult. Two limits it to Mixed.</li>
            <li>Weak business enablement, prioritisation or team sustainability limits the verdict to Mixed. Three weak dimensions can mean Difficult.</li>
            <li>Weak material coverage and an unchecked assumption that proved false can limit the verdict to Mixed. The evidence matters regardless of how many enquiries you ordered.</li>
            <li>Paying a ransom, leaving substantial debt or suffering another incident through the same route can also limit the verdict to Mixed.</li>
            <li>Exceptional requires demonstrated recovery through an exercise or a closed incident the business absorbed.</li>
          </ul>
        </details>
      </Disclosure>

      <Disclosure summary="How a week works">
        <ol className="list-decimal space-y-2 pl-5">
          <li>Skip ahead runs to the next thing that needs you (a decision, a board paper, an incident starting or closing, a SOC warning, a blocked programme or a business security check) and says which. Choose a speed to run between those instead.</li>
          <li>At 2× and 4×, an action holds time, including a refused action so you can read why. Choose a speed again when you are ready.</li>
          <li>Read what is waiting, then choose one concern to understand. Enquiries cost attention and sometimes budget; their results arrive later in Inbox and Evidence.</li>
          <li>Use evidence to test a hypothesis, raise a risk and choose what to fund or accept. Programmes also need staffing; pausing competing work can relieve workload.</li>
          <li>Follow the results and prepare the quarterly board paper. Raising a risk makes it eligible; select its agenda item when writing the paper.</li>
        </ol>
        <p className="mt-2">A game week is seven days. Your weekly attention refreshes at the boundary, and unused points do not carry over. Budget is an annual allocation. Keep a reserve for later choices, incidents and programme constraints; spending the full allocation in January leaves those options out of reach. Spare attention has no direct penalty, but it is a chance to investigate, follow through or relieve work. Read at your pace: dialogs and hidden tabs pause the clock; Resume starts it again.</p>
        <Button variant="secondary" size="sm" className="mt-3" onClick={() => setScreen('risk')}>Open Risk</Button>
      </Disclosure>
      <ObjectiveTracker />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <div className="space-y-6">
          {/* What the player's own actions sent back. The first observed
              playtest followed this screen and Skip ahead, and missed a thin
              enquiry result, an unraised hypothesis and a successful follow-up
              for weeks, because each was in an inbox it was not reading. */}
          <SkippedMail />
          <CameBack />

          <section aria-labelledby="concerns">
            <SectionHeading
              action={
                <Button variant="quiet" size="sm" className="compact min-h-9" onClick={() => setScreen('risk')}>
                  All risks
                </Button>
              }
            >
              <span id="concerns">Your top concerns</span>
            </SectionHeading>
            {concerns.length === 0 ? (
              <EmptyState
                title="You have not assessed any risks yet"
                description="You inherited a register, not an understanding. Gather evidence, form a hypothesis, and turn it into something the business can decide about."
                action={
                  <Button variant="secondary" size="sm" onClick={() => setScreen('risk')}>
                    Open the risk workspace
                  </Button>
                }
              />
            ) : (
              <ul className="space-y-3">
                {concerns.map((risk) => (
                  <li key={risk.id}>
                    <Card>
                      <CardBody>
                        <h3 className="font-medium text-balance">{risk.title}</h3>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {/* An unassessed scenario has no residual to report.
                              Rendering the 0 default as "Low residual" said the
                              opposite of the truth about the one kind of risk
                              the player most needs to go and look at. */}
                          {risk.assessed ? (
                            <Badge tone={bandTone(risk.band)}>{RISK_BAND_LABEL[risk.band]} residual</Badge>
                          ) : (
                            <Badge tone="neutral" glyph={false}>Not yet assessed</Badge>
                          )}
                          {/* Acceptance is a decision about a risk, not the
                              removal of one, so it stays on the briefing and
                              says what it is. */}
                          {risk.status === 'emerging' && <Badge tone="neutral" glyph={false}>Emerging · not raised for the board</Badge>}
                          {risk.status === 'accepted' && (
                            <Badge tone="elevated" glyph={false}>Accepted — carried</Badge>
                          )}
                          <Badge tone={confidenceTone(risk.confidence)} glyph={false}>
                            {risk.confidence} confidence
                          </Badge>
                          {risk.hasInvalidatedAssumption && <Badge tone="high" glyph={false}>Assumption failed</Badge>}
                          {trendBadge(risk.trend) && (
                            <Badge tone={trendBadge(risk.trend)!.tone} glyph={false}>{trendBadge(risk.trend)!.label}</Badge>
                          )}
                        </div>
                        <p className="mt-2 text-sm text-ink-muted text-pretty">{risk.statement}</p>
                        <Terms text={`${risk.title} ${risk.statement}`} className="mt-2" />
                        <Button
                          variant="quiet"
                          size="sm"
                          className="compact mt-3 min-h-9"
                          onClick={() => {
                            setUi({ selectedScenarioId: risk.id })
                            setScreen('risk')
                          }}
                        >
                          {risk.status === 'emerging' ? 'Examine and consider raising' : 'Examine'}
                        </Button>
                      </CardBody>
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="space-y-6">
          <section aria-labelledby="resources">
            <SectionHeading><span id="resources" className="scroll-mt-36">Your resources</span></SectionHeading>
            <Card>
              <CardBody className="space-y-4">
                <Meter
                  label="Cyber budget"
                  value={view.budgetRemaining}
                  max={view.budgetTotal}
                  valueLabel={`${money(view.budgetRemaining)} of ${money(view.budgetTotal)}`}
                  tone={view.budgetRemaining / view.budgetTotal < 0.2 ? 'high' : 'accent'}
                />
                <Meter
                  label="Your week"
                  value={Math.min(view.focusRemaining, view.focusPerWeek)}
                  max={view.focusPerWeek}
                  valueLabel={attentionLeft(view.focusRemaining, view.focusPerWeek)}
                  tone={view.focusRemaining === 0 ? 'high' : 'accent'}
                />
                {/*
                  What the player has checked for themselves, not what they
                  were handed. This read "Organisation understood 53%" on day
                  one, before they had looked at anything: a number the game
                  does not render elsewhere, asserting understanding nobody had
                  earned, on the screen that sets the tone for the year.
                */}
                <Meter
                  label="Checked for yourself"
                  value={Math.round(view.examinedShare * 100)}
                  valueLabel={examinedLabel(view.examinedShare)}
                  tone={view.examinedShare < 0.4 ? 'elevated' : 'low'}
                />
                <p className="text-sm text-ink-muted text-pretty">
                  {unknown.nodes > 0 || unknown.edges > 0
                    ? `As of ${view.dateLabel}, ${plural(unknown.nodes, 'system')} and ${plural(unknown.edges, 'dependency', 'dependencies')} remain undiscovered. Systems and their connections are counted separately. The annual review's material unseen items are a subset of these totals, not extra items.`
                    : 'You have brought the whole estate into view.'}
                </p>
                {team.healthNote && <p className="mt-2 text-sm text-ink-muted">Available capacity does not mean morale has recovered. Open Team to see current commitments, recovery conditions, and ways to relieve strain.</p>}
              </CardBody>
            </Card>
          </section>

          {reviewsDue.length > 0 && (
            <section aria-labelledby="reviews">
              <SectionHeading><span id="reviews">Due for reassessment</span></SectionHeading>
              <Card>
                <CardBody>
                  <ul className="space-y-2 text-sm">
                    {reviewsDue.slice(0, 4).map((risk) => (
                      <li key={risk.id} className="flex items-start gap-2">
                        <span aria-hidden="true" className="mt-0.5 text-ink-faint">·</span>
                        <button
                          type="button"
                          className="compact text-left underline decoration-line-strong underline-offset-4 hover:text-accent-ink"
                          onClick={() => {
                            setUi({ selectedScenarioId: risk.id })
                            setScreen('risk')
                          }}
                        >
                          {risk.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                </CardBody>
              </Card>
            </section>
          )}

          <section aria-labelledby="programmes-summary">
            <SectionHeading
              action={
                <Button variant="quiet" size="sm" className="compact min-h-9" onClick={() => setScreen('programmes')}>
                  Portfolio
                </Button>
              }
            >
              <span id="programmes-summary">Capability you are building</span>
            </SectionHeading>
            {programmes.length === 0 ? (
              <EmptyState
                title="No programme has started"
                description="Programmes build lasting capability over months and need funding and people. Individual decisions can also address specific weaknesses."
                action={
                  <Button variant="secondary" size="sm" onClick={() => setScreen('programmes')}>
                    Review programmes
                  </Button>
                }
              />
            ) : (
              <Card>
                <CardBody className="space-y-4">
                  {programmes.map((programme) => (
                    <div key={programme.id}>
                      <Meter
                        label={programme.shortName}
                        value={programme.progressPercent}
                        valueLabel={`${programme.progressPercent}% · ${programme.confidenceLabel.toLowerCase()} confidence`}
                        tone={programme.status === 'at-risk' ? 'elevated' : 'accent'}
                      />
                      <p className="mt-1 text-sm text-ink-muted">{statusLabel(programme.status)}</p>
                      {programme.status === 'paused' && <p className="mt-1 text-sm text-ink-muted">Delivery is paused. Review staffing and blockers in Programmes before resuming.</p>}
                      {programme.status !== 'complete' && programme.milestones.find((milestone) => !milestone.complete) && (
                        <p className="mt-1 text-xs text-ink-faint">Next milestone: {programme.milestones.find((milestone) => !milestone.complete)!.name}</p>
                      )}
                      {programme.blockers.length > 0 && (
                        <p className="mt-1 text-xs text-band-elevated">
                          Blocked: {programme.blockers.map((blocker) => blocker.name).join(', ')}
                        </p>
                      )}
                    </div>
                  ))}
                </CardBody>
              </Card>
            )}
          </section>

          <section aria-labelledby="team-summary">
            <SectionHeading
              action={
                <Button variant="quiet" size="sm" className="compact min-h-9" onClick={() => setScreen('team')}>
                  Team
                </Button>
              }
            >
              <span id="team-summary">Your team</span>
            </SectionHeading>
            <Card>
              <CardBody>
                <p className="text-sm text-ink-muted text-pretty">
                  {team.strainBand === 'available' || team.strainBand === 'committed'
                    ? team.healthClause
                      ? `Your functions have room to take on work, but ${team.healthClause}.`
                      : 'Your functions have room to take on work.'
                    : team.strainBand === 'stretched'
                      ? `Your functions are stretched${team.healthClause ? `, and ${team.healthClause}` : ''}. More delegation will come back thinner.`
                      : `Your team is past what it can sustain${team.healthClause ? `, and ${team.healthClause}` : ''}. Something has to stop.`}
                </p>
                {state.team.assignments.filter((assignment) => assignment.status === 'running').length > 0 && (
                  <ul className="mt-3 space-y-1 text-sm">
                    {state.team.assignments
                      .filter((assignment) => assignment.status === 'running')
                      .slice(0, 3)
                      .map((assignment) => (
                        <li key={assignment.id} className="flex justify-between gap-3">
                          <span className="min-w-0 text-pretty">{assignment.title}</span>
                          <span className="shrink-0 text-ink-faint tabular-nums">
                            {assignment.dueDay <= state.currentDay ? 'Due now' : `Around ${shortDate(assignment.dueDay)}`}
                          </span>
                        </li>
                      ))}
                  </ul>
                )}
              </CardBody>
            </Card>
          </section>

          {lastHighlights.length > 0 && (
            <section aria-labelledby="recent">
              <SectionHeading><span id="recent">Recently</span></SectionHeading>
              <Card>
                <CardBody>
                  <ul className="space-y-2 text-sm text-ink-muted">
                    {lastHighlights.map((entry, position) => (
                      <li key={`${entry.day}-${position}`} className="flex gap-2">
                        <span className="shrink-0 tabular-nums text-ink-faint">{shortDate(entry.day)}</span>
                        <span className="text-pretty">{entry.summary}</span>
                      </li>
                    ))}
                  </ul>
                </CardBody>
              </Card>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

function Standing({
  label,
  value,
  tone,
  note,
  onInfo,
}: {
  label: string
  value: string
  tone: Parameters<typeof Badge>[0]['tone']
  /** A qualifier under the reading, for the case the word alone would mislead. */
  note?: string
  onInfo?: () => void
}) {
  return (
    <div className="min-w-0">
      <dt className="flex h-4 items-center gap-1 text-xs font-medium leading-none text-ink-faint">
        <span className="truncate">{label}</span>
        {onInfo && (
          <button
            type="button"
            onClick={onInfo}
            aria-label={`What does ${label} mean?`}
            className="shrink-0 rounded-full px-1 leading-none text-ink-faint transition-colors hover:text-ink"
          >
            ?
          </button>
        )}
      </dt>
      <dd className="mt-1">
        <Badge tone={tone}>{value}</Badge>
        {note && <p className="mt-1 text-xs text-band-elevated">{note}</p>}
      </dd>
    </div>
  )
}


/**
 * Words rather than a percentage, and about verification rather than sight:
 * the inherited register makes most of Nexora visible on day one, and treating
 * that as understanding is the mistake the whole game is about.
 */
function examinedLabel(share: number): string {
  if (share <= 0) return 'none of it yet'
  if (share < 0.2) return 'barely started'
  if (share < 0.45) return 'a start'
  if (share < 0.7) return 'a fair amount'
  if (share < 0.9) return 'most of it'
  return 'nearly all of it'
}

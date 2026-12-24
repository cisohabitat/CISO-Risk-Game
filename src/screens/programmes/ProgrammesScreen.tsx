import { programmeDrag } from '@/game/business/objectives'
import { objectivePace } from '@/game/business/pace'
import { ProgrammeCommitments } from '@/components/game/ProgrammeCommitments'
/**
 * Programme portfolio (plan §28.5). Programmes take months, need people as well
 * as money, and hit blockers that money cannot clear.
 */
import { minimumProgrammeFunding, programmeAccelerationCost } from '@/game/programmes/funding'
import { ProgrammeJourney } from '@/components/programmes/ProgrammeJourney'
import { useEffect, useMemo, useState } from 'react'
import { Badge, Button, Dialog, Disclosure, Fact, Meter, SectionHeading } from '@/components/ui/primitives'
import { useCampaignIndex, useGameStore } from '@/store/game-store'
import { programmeViews, visibleRisks, type ProgrammeView } from '@/store/selectors'
import { FOCUS_COSTS } from '@/game/engine/orchestrator'
import { daysAWeek, functionLabel, money, plural, shortDate, statusLabel } from '@/lib/formatting/labels'

export function ProgrammesScreen() {
  const state = useGameStore((store) => store.state)
  const index = useCampaignIndex()
  const dispatch = useGameStore((store) => store.dispatch)
  const requestedProgramme = useGameStore((store) => store.ui.selectedProgrammeId)
  const setUi = useGameStore((store) => store.setUi)
  useEffect(() => {
    if (!requestedProgramme) return
    const target = document.getElementById(`programme-${requestedProgramme}`)
    target?.scrollIntoView?.({ block: 'start' })
    target?.focus({ preventScroll: true })
    setUi({ selectedProgrammeId: undefined })
  }, [requestedProgramme, setUi])
  const [starting, setStarting] = useState<ProgrammeView | undefined>()
  const [budget, setBudget] = useState(0)
  const [sponsorId, setSponsorId] = useState('')
  const [blockerReceipt, setBlockerReceipt] = useState<{ gameId: string; text: string }>()
  const [confirmAccelerate, setConfirmAccelerate] = useState<string>()
  const [confirmBlocker, setConfirmBlocker] = useState<string>()
  const resolveBlocker = (programme: { id: string; name: string }, blocker: { id: string; name: string }) => {
    setConfirmBlocker(undefined)
    const before = useGameStore.getState().state!
    const result = dispatch({ type: 'resolveProgrammeBlocker', programmeId: programme.id, blockerId: blocker.id })
    const after = useGameStore.getState().state!
    if (!result.ok) return
    const text = `${programme.name}: ${blocker.name} cleared. Used ${before.resources.focusRemaining - after.resources.focusRemaining} attention and ${money(before.resources.budgetRemaining - after.resources.budgetRemaining)} budget.`
    setBlockerReceipt({ gameId: before.gameId, text: `${text} ${result.message}` })
    useGameStore.getState().pushToast(text, 'success')
  }

  const programmes = useMemo(() => (state ? programmeViews(state, index) : []), [state, index])
  // Which of the player's own risks each programme would move. A card listed
  // cost and duration and left the player to work out what it was for. Only
  // risks the player can see are named; the rest of the register stays hidden.
  const risks = useMemo(() => (state ? visibleRisks(state, index) : []), [state, index])
  const treats = (programmeId: string) => risks.filter((risk) => risk.treatmentProgrammeIds.includes(programmeId))
  if (!state) return null
  // Refused after the click otherwise, as a toast that said nothing the card
  // had not already had the chance to say.
  const attentionShort = state.resources.focusRemaining < FOCUS_COSTS.programmeIntervention

  // Finished in an earlier year: not "Under way" in this one.
  const live = programmes.filter((programme) => programme.status !== 'proposed' && !programme.finishedEarlier)
  const earlier = programmes.filter((programme) => programme.finishedEarlier)
  const proposed = programmes.filter((programme) => programme.status === 'proposed')
  const groupOf = (programme: ProgrammeView) => programme.status === 'complete' ? 'Completed' : programme.status === 'paused' ? 'Paused' : programme.blockers.length > 0 ? 'Blocked' : 'Running'
  const groupedLive = ['Running', 'Paused', 'Blocked', 'Completed'].flatMap((label) => {
    const entries = live.filter((programme) => groupOf(programme) === label)
    return entries.map((programme, position) => ({ programme, label: position === 0 ? label : undefined, count: entries.length }))
  })
  const totalCost = proposed.reduce((sum, programme) => sum + programme.budgetCost, 0)

  const start = () => {
    if (!starting) return
    const result = dispatch({
      type: 'startProgramme',
      programmeId: starting.id,
      budget,
      sponsorId: sponsorId || undefined,
    })
    if (result.ok) setStarting(undefined)
  }

  return (
    <div className="portfolio-workspace space-y-6">
      <div>
        <p className="document-kicker">Nexora Group · Delivery portfolio</p>
        <h1 className="mt-2 font-display text-3xl leading-tight">Programmes</h1>
        <p className="text-sm text-ink-muted text-pretty">
          {money(state.resources.budgetRemaining)} of cyber budget remains. Everything still on the table would cost{' '}
          {money(totalCost)}, so this is a choice rather than a plan.
        </p>
      </div>

      <ProgrammeCommitments />
      {blockerReceipt?.gameId === state.gameId && <p role="status" aria-label="Blocker cleared" className="rounded border border-line p-3 text-sm">{blockerReceipt.text}</p>}
      {earlier.length > 0 && (
        <p className="text-sm text-ink-muted text-pretty">
          Delivered in an earlier year: {earlier.map((programme) => programme.name).join(', ')}.
        </p>
      )}

      {live.length > 0 && (
        <section aria-label="Delivery portfolio">
          <ul className="portfolio-list">
            {groupedLive.map(({ programme, label, count }) => (
              <li key={programme.id} id={`programme-${programme.id}`} tabIndex={-1}>
                {label && <h2 className="portfolio-divider"><span>{label}</span>{' '}<span className="text-sm font-normal tabular-nums text-ink-muted">{count} {count === 1 ? 'programme' : 'programmes'}</span></h2>}
                <article className="programme-row programme-active grid gap-5 py-6">
                  <div className="programme-summary space-y-3">
                    <div className="programme-heading space-y-2">
                      <div>
                        <h3 className="font-display text-xl leading-tight text-balance">{programme.name}</h3>
                        <p className="text-sm text-ink-muted">
                          {programme.sponsorName ? `Sponsored by ${programme.sponsorName}` : 'No executive sponsor'}
                        </p>
                      </div>
                      <Badge tone={programme.status === 'at-risk' ? 'elevated' : programme.status === 'complete' ? 'low' : 'moderate'} glyph={false}>
                        {statusLabel(programme.status)}{programme.status === 'complete' && programme.descoped ? ', last stage dropped' : ''}
                      </Badge>
                    </div>
                    {/* Labelled as earlier when another blocker is current: it
                        described a lifted freeze beside a live one (46d1019
                        playtest, MN-108). */}
                    {programme.latestBlockerNote && <p className="text-xs text-ink-muted">{programme.blockers.length > 0 && !programme.blockers.some((blocker) => programme.latestBlockerNote!.includes(blocker.name)) ? 'Earlier blocker update' : 'Latest recorded blocker update'}: {programme.latestBlockerNote}</p>}

                    <Meter
                      label="Delivered"
                      value={programme.progressPercent}
                      valueLabel={`${programme.progressPercent}%`}
                      tone={programme.status === 'at-risk' ? 'elevated' : 'accent'}
                    />

                    <dl className="grid grid-cols-2 gap-3">
                      <Fact label="Staffing" value={programme.staffingLabel} />
                      <Fact label="Delivery confidence" value={programme.confidenceLabel} />
                    </dl>

                  </div>
                  <div className="space-y-4">
                    {programme.blockers.length > 0 && (
                      <div className="rounded-lg border border-band-elevated/40 bg-band-elevated-soft/50 p-3">
                        <p className="text-sm font-medium">Blocked</p>
                        <ul className="mt-2 space-y-3">
                          {programme.blockers.map((blocker) => (
                            <li key={blocker.id}>
                              <p className="text-sm font-medium">{blocker.name}</p>
                              <p className="mt-0.5 text-sm text-ink-muted text-pretty">{blocker.description}</p>
                              <p className="mt-1 text-sm text-ink-muted">{blocker.progressNote}</p>
                              {/* Refused after the click, with £20k left and a
                                  £120k price on the button. Decisions already
                                  disable what the year cannot pay for. */}
                              {/* Two presses, as Accelerate: the first says what it
                                  costs. A £150k fix went through on one click
                                  (427b290 playtest, MJ-27). */}
                              {confirmBlocker === `${programme.id}:${blocker.id}` ? (
                                <span className="mt-2 flex flex-wrap gap-2">
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    className="compact min-h-9"
                                    onClick={() => resolveBlocker(programme, blocker)}
                                  >
                                    {blockerSpendLabel(blocker, state.resources.budgetRemaining)}
                                  </Button>
                                  <Button variant="quiet" size="sm" className="compact min-h-9" onClick={() => setConfirmBlocker(undefined)}>Not yet</Button>
                                </span>
                              ) : (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  className="compact mt-2 min-h-9"
                                  disabled={
                                    (blocker.budget ?? 0) > state.resources.budgetRemaining ||
                                    (blocker.focus ?? 0) > state.resources.focusRemaining
                                  }
                                  // Money keeps its confirm (MJ-27); a fix that
                                  // costs only attention goes on one press, with
                                  // the receipt as a toast (576dc10, MN-110).
                                  onClick={() => blocker.budget ? setConfirmBlocker(`${programme.id}:${blocker.id}`) : resolveBlocker(programme, blocker)}
                                >
                                  {blocker.budget ? `${blocker.resolution} (${money(blocker.budget)})` : blockerSpendLabel(blocker, state.resources.budgetRemaining)}
                                </Button>
                              )}
                              {(blocker.budget ?? 0) > state.resources.budgetRemaining && (
                                <p className="mt-1 text-xs text-band-elevated">
                                  Costs {money(blocker.budget ?? 0)}, more than the {money(Math.max(0, state.resources.budgetRemaining))} left this year.
                                </p>
                              )}
                              {/* A free way past a priced blocker, at the cost of
                                  the last stage (owner, 25 November: design G). */}
                              {(blocker.budget ?? 0) > 0 && (
                                <div className="mt-2">
                                  <Button
                                    variant="quiet"
                                    size="sm"
                                    className="compact min-h-9"
                                    onClick={() => { const result = dispatch({ type: 'resolveProgrammeBlocker', programmeId: programme.id, blockerId: blocker.id, descope: true }); if (result.ok) setBlockerReceipt({ gameId: state.gameId, text: `${programme.name}: ${blocker.name} worked around. ${result.message}` }) }}
                                  >
                                    Work around it: finish without the last stage
                                  </Button>
                                </div>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <ProgrammeJourney programme={programme} />
                    <Disclosure summary={`Milestones · ${programme.milestones.filter((milestone) => milestone.complete).length} of ${programme.milestones.length} complete`}>
                      <ul className="mt-1 space-y-1 text-sm">
                        {programme.milestones.map((milestone) => (
                          <li key={milestone.id} className="flex gap-2">
                            <span aria-hidden="true" className={milestone.complete ? 'text-positive' : 'text-ink-faint'}>
                              {milestone.complete ? '✓' : '○'}
                            </span>
                            <span><span className="font-medium">{milestone.name}</span><span className="mt-1 block text-ink-muted">{milestone.description}</span></span>
                          </li>
                        ))}
                      </ul>
                    </Disclosure>

                    {programme.status !== 'complete' && (
                      <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                        <Button
                          variant="quiet"
                          size="sm"
                          className="compact min-h-9"
                          onClick={() =>
                            dispatch({
                              type: 'setProgrammeStatus',
                              programmeId: programme.id,
                              status: programme.status === 'paused' ? 'active' : 'paused',
                            })
                          }
                        >
                          {programme.status === 'paused' ? 'Resume' : 'Pause'}
                        </Button>
                        {/* Two presses: the first says what it costs. One click spent
                            £175k in week two, and the button still offered it again
                            (5033820 playtest, MJ-27). */}
                        {programme.accelerated ? (
                          <span className="self-center text-sm text-ink-muted">Accelerated</span>
                        ) : confirmAccelerate === programme.id ? (
                          <>
                            <Button
                              variant="secondary"
                              size="sm"
                              className="compact min-h-9"
                              onClick={() => {
                                setConfirmAccelerate(undefined)
                                dispatch({ type: 'accelerateProgramme', programmeId: programme.id, budget: programmeAccelerationCost(programme.budgetCost) })
                              }}
                            >
                              Spend {money(programmeAccelerationCost(programme.budgetCost))} and 2 attention to accelerate
                            </Button>
                            <Button variant="quiet" size="sm" className="compact min-h-9" onClick={() => setConfirmAccelerate(undefined)}>Keep the pace</Button>
                          </>
                        ) : (
                          <Button variant="quiet" size="sm" className="compact min-h-9" onClick={() => setConfirmAccelerate(programme.id)}>
                            Accelerate ({money(programmeAccelerationCost(programme.budgetCost))})…
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              </li>
            ))}
          </ul>
        </section>
      )}

      {proposed.length > 0 && (
        <section aria-labelledby="proposed">
          <SectionHeading><span id="proposed">On the table</span></SectionHeading>
          <ul className="divide-y divide-line border-y border-line">
            {proposed.map((programme) => (
              <li key={programme.id} id={`programme-${programme.id}`} tabIndex={-1}>
                <article className="programme-row grid gap-5 py-6 lg:grid-cols-2 lg:gap-8">
                  <div className="space-y-3">
                    <div>
                      <h3 className="font-display text-xl leading-tight text-balance">{programme.name}</h3>
                      <p className="mt-1 text-sm text-ink-muted text-pretty">{programme.description}</p>
                    </div>
                    <p className="flex-1 text-sm italic text-ink-faint text-pretty">{programme.rationale}</p>
                  </div>
                  <div className="space-y-4">
                    {/* One risk to a line. Run together with semicolons, three
                        long titles were a paragraph nobody could scan. */}
                    {treats(programme.id).length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-ink-faint">Treats</p>
                        <ul className="mt-1 space-y-0.5 text-sm" data-testid="programme-treats">
                          {treats(programme.id).map((risk) => (
                            <li key={risk.id} className="flex gap-2">
                              <span aria-hidden="true" className="text-ink-faint">–</span>
                              <span className="text-pretty">{risk.title}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <Meter
                      label="Of the budget left"
                      value={programme.budgetCost}
                      max={Math.max(1, state.resources.budgetRemaining)}
                      valueLabel={
                        programme.budgetCost > state.resources.budgetRemaining
                          ? `${money(programme.budgetCost)}, more than is left`
                          : `${money(programme.budgetCost)} of ${money(state.resources.budgetRemaining)}`
                      }
                      tone={programme.budgetCost > state.resources.budgetRemaining ? 'high' : 'neutral'}
                    />
                    <p className="text-sm text-ink-muted">Minimum to start: {money(minimumProgrammeFunding(programme.budgetCost))}. Full funding: {money(programme.budgetCost)}.
                      {programme.budgetCost > state.resources.budgetRemaining && minimumProgrammeFunding(programme.budgetCost) <= state.resources.budgetRemaining && <> You can start with {money(state.resources.budgetRemaining)}; partial funding slows delivery.</>}
                    </p>
                    <dl className="grid grid-cols-2 gap-3">
                      <Fact label="Base duration" value={`about ${Math.round(programme.durationDays / 30)} months`} />
                      <Fact label="Improves" value={programme.controlImpact.join(', ')} />
                      {/* "Identity 2d/wk, Engineering 1.5d/wk" was shorthand the
                          rest of the game never uses; the Team screen counts
                          days a week, and so does this. */}
                      <Fact
                        className="col-span-2"
                        label="People it needs"
                        value={
                          <ul data-testid="programme-people">
                            {programme.capacityDemand.map((demand) => (
                              <li key={demand.fn}>
                                {functionLabel(demand.fn)}, {daysAWeek(demand.days)}
                              </li>
                            ))}
                          </ul>
                        }
                      />
                    </dl>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="self-start"
                      aria-label={`${
                        state.resources.budgetRemaining < minimumProgrammeFunding(programme.budgetCost)
                          ? 'Not affordable'
                          : attentionShort
                            ? 'Out of attention this week'
                            : 'Start this'
                      }: ${programme.name}`}
                      disabled={state.resources.budgetRemaining < minimumProgrammeFunding(programme.budgetCost) || attentionShort}
                      onClick={() => {
                        setStarting(programme)
                        // A fifth of what is left kept back by default: the full
                        // price swept the year's last £530k, and an incident a
                        // fortnight later went unbudgeted (57c9605 playtest, MN-51).
                        setBudget(Math.min(programme.budgetCost, Math.max(minimumProgrammeFunding(programme.budgetCost), Math.floor(state.resources.budgetRemaining * 0.8))))
                        setSponsorId('')
                      }}
                    >
                      {state.resources.budgetRemaining < minimumProgrammeFunding(programme.budgetCost)
                        ? 'Not affordable'
                        : attentionShort
                          ? 'Out of attention this week'
                          : 'Start this'}
                    </Button>
                  </div>
                </article>
              </li>
            ))}
          </ul>
        </section>
      )}

      {starting && (() => {
        const unfinished = Object.values(state.business.objectives)
          .filter((o) => o.status !== 'achieved' && o.status !== 'failed')
          .sort((a, b) => a.targetDay - b.targetDay)
        const exposed = unfinished.find((o) => o.status === 'at-risk' || objectivePace(state, index, o.id)?.atRisk)
        const watch = exposed ?? unfinished[0]
        const drag = programmeDrag(index.programme.get(starting.id)!.businessFriction)
        const fundingMax = Math.min(starting.budgetCost, Math.floor(state.resources.budgetRemaining))
        return (
        <Dialog
          open
          onClose={() => setStarting(undefined)}
          title={`Start ${starting.name}`}
          description="Standing a programme up costs budget, two units of your attention, and a claim on people who are already busy."
          footer={
            <>
              <Button variant="quiet" onClick={() => setStarting(undefined)}>Cancel</Button>
              <Button variant="primary" onClick={start}>Start the programme</Button>
            </>
          }
        >
          <div className="space-y-5">
            <label className="block">
              <span className="mb-2 block text-sm font-semibold uppercase tracking-[0.12em] text-ink-faint">
                Funding
              </span>
              <input
                type="range"
                // Whole £1k steps keep both the half-cost floor and the
                // affordable upper endpoint reachable, including after cuts.
                min={minimumProgrammeFunding(starting.budgetCost)}
                max={fundingMax}
                step={1}
                value={budget}
                aria-valuetext={`${money(budget)} of ${money(starting.budgetCost)}`}
                onChange={(event) => setBudget(Number(event.target.value))}
                className="w-full accent-[var(--accent)]"
                style={{ minHeight: 0 }}
              />
              <span className="mt-1 block text-sm">
                {money(budget)} of {money(starting.budgetCost)} —{' '}
                {budget >= starting.budgetCost
                  ? 'fully funded'
                  : 'underfunded, which will slow delivery'}
                {` · leaves ${money(Math.max(0, state.resources.budgetRemaining - budget))} for the rest of the year`}
              </span>
            </label>

            {watch && drag > 0 && (
              <aside aria-label="Business delivery impact" className="rounded-lg border border-line p-3 text-sm">
                <p className="font-medium">{exposed ? 'Already at risk' : 'Next business deadline'} · {index.objective.get(watch.id)?.name}, {shortDate(watch.targetDay)}</p>
                <p className="mt-1">While this work runs, each objective in delivery loses about {(30 * drag).toFixed(1)} days of normal progress per 30 days of overlap. Other programmes add to that cost.</p>
                <p className="mt-1 text-ink-muted">{budget < starting.budgetCost ? 'Partial funding can extend the overlap.' : 'Full funding avoids the slowdown from underfunding.'} Pausing frees delivery capacity. This estimate excludes outages and security checks.</p>
              </aside>
            )}

            {/* Said before the money is committed: the overload decision
                followed a start the next day in seven runs (46d1019
                playtest, MN-95). */}
            {(() => {
              const over = starting.capacityDemand.filter(({ fn, days }) => {
                const team = state.team.functions[fn as keyof typeof state.team.functions]
                return team && team.capacity > 0 && (team.committed + days) / team.capacity > 0.97
              })
              return over.length > 0 ? (
                <p className="text-sm text-band-elevated text-pretty">
                  This would put {over.map(({ fn }) => functionLabel(fn as never).toLowerCase()).join(' and ')} past sustainable load ({over.map(({ fn, days }) => { const team = state.team.functions[fn as keyof typeof state.team.functions]!; return `${team.committed + days} of ${team.capacity} days a week` }).join('; ')}). Expect your leads to say so.
                </p>
              ) : null
            })()}

            <p className="text-sm text-ink-muted">
              Funding is committed now. Pausing later frees people, but does not return
              this allocation. Keep room for later decisions and incident response.
            </p>

            <fieldset>
              <legend className="mb-2 text-sm font-semibold uppercase tracking-[0.12em] text-ink-faint">
                Executive sponsor
              </legend>
              <select
                aria-label="Executive sponsor"
                value={sponsorId}
                onChange={(event) => setSponsorId(event.target.value)}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-base"
              >
                <option value="">Default sponsor</option>
                {/* A sponsor is an executive. The chair of the committee that
                    oversees the programme cannot also sponsor it. */}
                {index.content.stakeholders.filter((person) => person.id !== 'stk-board').map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name} — {person.shortRole}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-sm text-ink-muted text-pretty">
                A sponsor who already believes you is worth more than one who outranks everyone.
              </p>
            </fieldset>

            <p className="text-sm text-ink-muted text-pretty">
              It will need {plural(starting.capacityDemand.length, 'team')} for about{' '}
              {Math.round(starting.durationDays / 30)} months at the base rate; funding, staffing and blockers move the date.
            </p>
          </div>
        </Dialog>
        )
      })()}
    </div>
  )
}

/** "Spend £150k and 1 attention: …, leaving £270k": what the second press does. */
function blockerSpendLabel(blocker: { resolution: string; budget?: number; focus?: number }, budgetRemaining: number): string {
  const costs = [blocker.budget ? money(blocker.budget) : '', blocker.focus ? `${blocker.focus} attention` : ''].filter(Boolean)
  const spend = costs.length > 0 ? `Spend ${costs.join(' and ')}` : 'Confirm'
  const left = blocker.budget ? `, leaving ${money(Math.max(0, budgetRemaining - blocker.budget))}` : ''
  const action = /^[A-Z][a-z]/.test(blocker.resolution) ? `${blocker.resolution.charAt(0).toLowerCase()}${blocker.resolution.slice(1)}` : blocker.resolution
  return `${spend}: ${action}${left}`
}

/**
 * Board and executives (plan §19, §28.7). Relationships are shown as bands and
 * in the executives' own words; quarterly preparation is an exercise in what to
 * put in front of people, not in writing a document.
 */
import { RiskAppetite } from '@/components/game/RiskAppetite'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge, Button, Card, CardBody, Dialog, Disclosure, EmptyState, SectionHeading } from '@/components/ui/primitives'
import { useCampaignIndex, useGameStore } from '@/store/game-store'
import { stakeholderViews, visibleRisks } from '@/store/selectors'
import { materialTopics } from '@/game/debrief/quarter'
import { formatGameDate } from '@/game/time'
import { DAYS_PER_QUARTER } from '@/game/types'
import { bandTone, plural, statusLabel } from '@/lib/formatting/labels'
import { RISK_BAND_LABEL } from '@/game/risk/bands'
import { Icon } from '@/components/ui/icons'
import { PersonPortrait, RelationshipScale } from '@/components/game/Person'
import { cn } from '@/lib/utils/cn'
import { FOCUS_COSTS } from '@/game/engine/orchestrator'
import { NexoraMark } from '@/components/game/NexoraMark'
import { decisionReactions } from '@/store/decision-reactions'

export function BoardScreen() {
  const state = useGameStore((store) => store.state)
  const index = useCampaignIndex()
  const dispatch = useGameStore((store) => store.dispatch)
  const draft = useGameStore((store) => store.ui.boardDraft)
  // "Review board paper" on the deadline strip opened this screen and left the
  // player to find the paper (15-run playtest, November); it opens the paper.
  const [asked] = useState(() => useGameStore.getState().ui.openBoardPaper === true && state?.reviews.pendingQuarter !== undefined)
  const [preparing, setPreparing] = useState(Boolean(draft && draft.quarter === state?.reviews.pendingQuarter) || asked)
  const [topics, setTopics] = useState<string[]>(() => draft?.quarter === state?.reviews.pendingQuarter
    ? draft?.topics ?? []
    : asked && state ? materialTopics(state, index).filter((topic) => topic.material).map((topic) => topic.id) : [])
  const [recommendations, setRecommendations] = useState<string[]>(draft?.quarter === state?.reviews.pendingQuarter ? draft?.recommendations ?? [] : [])
  const [omissionsAcknowledged, setOmissionsAcknowledged] = useState<string>('')
  const [reviewOmissions, setReviewOmissions] = useState(false)
  const [emptyAcknowledged, setEmptyAcknowledged] = useState(false)
  const [meetingReceipt, setMeetingReceipt] = useState<{ personId: string; gameId: string; text: string }>()
  const omissionHeading = useRef<HTMLHeadingElement>(null)
  const [uncertainty, setUncertainty] = useState(draft?.quarter === state?.reviews.pendingQuarter ? draft?.uncertainty ?? false : false)

  const people = useMemo(() => (state ? stakeholderViews(state, index) : []), [state, index])
  const availableTopics = useMemo(() => (state ? materialTopics(state, index) : []), [state, index])
  // Known material omissions keep their existing, stronger acknowledgement.
  const emptyPaper = topics.length === 0 && recommendations.length === 0 && !availableTopics.some((topic) => topic.material)
  const requiredIds = availableTopics.filter((topic) => topic.material).map((topic) => topic.id)
  const optionalAllowance = Math.min(2, availableTopics.length - requiredIds.length)
  // What the player has assessed each risk at, beside it on the agenda. Seven
  // identical rows meant choosing what the board hears from memory of
  // another screen.
  const riskBands = useMemo(
    () => new Map((state ? visibleRisks(state, index) : []).map((risk) => [`risk:${risk.id}`, risk.band])),
    [state, index],
  )
  // Why a risk the player can see is not on the agenda: it has not been raised.
  const emergingRisks = state ? Object.values(state.risks.scenarios).filter((s) => s.status === 'emerging').flatMap((risk) => { const def = index.riskScenario.get(risk.id); return def ? [{ id: risk.id, title: def.title }] : [] }) : []
  const emergingCount = emergingRisks.length
  const raisedRisks = state ? visibleRisks(state, index).filter((risk) => risk.status !== 'emerging') : []
  const omitted = availableTopics.filter((topic) => topic.material && !topics.includes(topic.id))
  const omissionKey = `${state?.reviews.pendingQuarter}:${omitted.map((topic) => topic.id).sort().join('|')}`
  const openPaper = () => { dispatch({ type: 'setSpeed', speed: 'paused' }); if (draft?.quarter !== state?.reviews.pendingQuarter) setTopics(requiredIds); setEmptyAcknowledged(false); setPreparing(true) }
  // The request is read once, as the screen opens with the paper showing.
  useEffect(() => { if (useGameStore.getState().ui.openBoardPaper) useGameStore.getState().setUi({ openBoardPaper: undefined }) }, [])
  if (!state) return null

  const pendingQuarter = state.reviews.pendingQuarter

  const reviewRisks = () => {
    if (pendingQuarter === undefined) return
    useGameStore.getState().setUi({ boardDraft: { quarter: pendingQuarter, topics, recommendations, uncertainty }, riskTab: 'risks' })
    setPreparing(false)
    useGameStore.getState().setScreen('risk')
  }

  const closePaper = () => {
    useGameStore.getState().setUi({ boardDraft: undefined })
    setPreparing(false)
  }

  const submit = () => {
    if (pendingQuarter === undefined) return
    if (emptyPaper && !emptyAcknowledged) return
    if (omitted.length > 0 && omissionsAcknowledged !== omissionKey) {
      setReviewOmissions(true)
      requestAnimationFrame(() => { omissionHeading.current?.focus(); omissionHeading.current?.scrollIntoView({ block: 'center' }) })
      return
    }
    const result = dispatch({
      type: 'completeQuarterReview',
      quarter: pendingQuarter,
      topics,
      recommendations,
      communicateUncertainty: uncertainty,
    })
    if (result.ok) {
      useGameStore.getState().setUi({ boardDraft: undefined })
      setPreparing(false)
      setTopics([])
      setRecommendations([])
    }
  }

  return (
    <div className="governance-workspace space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="document-kicker">Nexora Group · Governance</p>
          <h1 className="mt-2 font-display text-3xl leading-tight">Board and executives</h1>
        </div>
        {pendingQuarter !== undefined && (
          <Button variant="primary" onClick={openPaper}>
            Prepare the Q{pendingQuarter} board paper
            <span className="font-normal opacity-80"> · {FOCUS_COSTS.boardPreparation} attention</span>
          </Button>
        )}
      </div>

      {pendingQuarter !== undefined && (
        <Card className="committee-brief">
          <CardBody>
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-line pb-3">
              <div className="flex items-center gap-3"><NexoraMark /><p className="document-kicker">Board Risk Committee</p></div>
              <span className="font-display text-3xl text-ink-muted">Q{pendingQuarter}</span>
            </div>
            <p className="font-medium">Q{pendingQuarter} results, presented during Q{Math.min(4, pendingQuarter + 1)}.</p>
            <p className="mt-1 text-sm text-ink-muted text-pretty">
              Choose what goes in front of them. Leaving out something material does more damage than bringing bad news.
            </p>
            <p className="mt-1 text-sm text-ink-muted text-pretty" data-testid="paper-deadline">
              Write it by {formatGameDate((pendingQuarter + 1) * DAYS_PER_QUARTER - 1).label}. After that the committee meets without it, and notices.
            </p>
            <p className="mt-2 text-sm text-ink-muted">This reports the quarter just closed. It opened on {formatGameDate(pendingQuarter * DAYS_PER_QUARTER).label}; the submission window runs through the following quarter. “Prepared” records the day you submit, not the opening date.</p>
          </CardBody>
        </Card>
      )}

      <p className="text-sm text-ink-muted">Board calendar: Q1, Q2 and Q3 each have a follow-up paper. Q4 closes in the annual review on {formatGameDate(364).label}; there is no separate Q4 paper or submission after year end.</p>

      <RiskAppetite />
      <Disclosure summary="Governance correspondence: insurance, appetite and intelligence">
        <p className="text-sm">Use the reports already received when preparing the paper. A report or recommendation does not itself buy cover, change policy or commission a test.</p>
        {state.inbox.messages.filter((message) => message.eventId && index.event.get(message.eventId)?.boardReference).length === 0 ? <p className="mt-2 text-sm">No correspondence in these categories has been received yet.</p> : <ul className="mt-2 space-y-2">{state.inbox.messages.filter((message) => message.eventId && index.event.get(message.eventId)?.boardReference).map((message) => <li key={message.id}><Button variant="quiet" size="sm" onClick={() => { useGameStore.getState().setUi({ selectedMessageId: message.id }); useGameStore.getState().setScreen('inbox') }}>{message.subject}</Button></li>)}</ul>}
      </Disclosure>
      <section aria-labelledby="people">
        <SectionHeading><span id="people">Where you stand</span></SectionHeading>
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {people.map((person) => (
            <li key={person.id}>
              <Card className="person-dossier h-full">
                <CardBody className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <PersonPortrait id={person.id} name={person.name} size="large" />
                      <div className="min-w-0">
                        <h3 className="font-display text-xl leading-tight">{person.name}</h3>
                        <p className="text-sm text-ink-muted">{person.role}</p>
                      </div>
                    </div>
                    <RelationshipScale band={person.band} />
                  </div>
                  <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                    {(['listen', 'brief', 'press'] as const).map((approach) => (
                      <Button
                        key={approach}
                        variant="quiet"
                        size="sm"
                        className="compact min-h-9"
                        aria-label={`${approach === 'listen' ? 'Listen' : approach === 'brief' ? 'Brief them' : 'Press for a commitment'}: ${person.name}, ${FOCUS_COSTS.executiveIntervention} attention`}
                        onClick={() => { const before = useGameStore.getState().state!; const result = dispatch({ type: 'meetStakeholder', stakeholderId: person.id, approach }); const after = useGameStore.getState().state!; if (result.ok) setMeetingReceipt({ personId: person.id, gameId: state.gameId, text: `Meeting with ${person.name} recorded. Used ${before.resources.focusRemaining - after.resources.focusRemaining} attention. ${result.message} ${decisionReactions(before, after, index).map((reaction) => reaction.text).join(' ')}` }) }}
                      >
                        {approach === 'listen' ? 'Listen' : approach === 'brief' ? 'Brief them' : 'Press for a commitment'}
                        {/* Every meeting spends attention and no button said so (AI tablet playtest). */}
                        <span className="font-normal opacity-80"> · {FOCUS_COSTS.executiveIntervention} attention</span>
                      </Button>
                    ))}
                  </div>
                  {meetingReceipt?.personId === person.id && meetingReceipt.gameId === state.gameId && <p role="status" aria-label="Meeting recorded" className="rounded border border-line p-3 text-sm">{meetingReceipt.text}</p>}
                  <Disclosure summary={`Profile and history: ${person.name}`}>
                    <div className="space-y-3">
                      <p className="text-sm italic text-ink-faint text-pretty">{person.voice}</p>
                      <div>
                        <p className="text-xs font-medium text-ink-faint">What they care about</p>
                        <ul className="mt-1 space-y-0.5 text-sm text-ink-muted">
                          {person.priorities.map((priority) => (
                            <li key={priority}>{priority}</li>
                          ))}
                        </ul>
                      </div>
                      {person.concerns.length > 0 && (
                        <div>
                          <p className="text-xs font-medium text-ink-faint">On their mind</p>
                          <ul className="mt-1 space-y-0.5 text-sm text-ink-muted">
                            {person.concerns.map((concern) => (
                              <li key={concern}>{concern}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {person.memory.length > 0 && (
                        <div>
                          <p className="text-xs font-medium text-ink-faint">They remember</p>
                          <ul className="mt-1 space-y-1 text-sm">
                            {person.memory.map((memory, position) => (
                              <li key={`${memory.day}-${position}`} className="flex gap-2">
                                <span
                                  aria-hidden="true"
                                  className={
                                    memory.sentiment === 'positive'
                                      ? 'text-positive'
                                      : memory.sentiment === 'negative'
                                        ? 'text-band-high'
                                        : 'text-ink-faint'
                                  }
                                >
                                  {memory.sentiment === 'positive' ? '+' : memory.sentiment === 'negative' ? '−' : '·'}
                                </span>
                                <span className="text-ink-muted text-pretty">{memory.summary}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                    </div>
                  </Disclosure>
                </CardBody>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      {state.reviews.quarters.length > 0 && (
        <section aria-labelledby="past">
          <SectionHeading><span id="past">Previous board meetings</span></SectionHeading>
          <p className="text-sm text-ink-muted">These are submitted records, not additional open papers. Only the current paper above awaits submission.</p>
          <ul className="space-y-2">
            {/* One row per quarter, as the annual review counts them: a
                duplicated committee response was reported in six runs of the
                42e2b80 playtest and could not be reproduced. */}
            {[...new Map(state.reviews.quarters.map((quarter) => [quarter.quarter, quarter])).values()].map((quarter) => (
              <li key={quarter.quarter}>
                <div className="record-row sm:grid sm:grid-cols-[8rem_1fr] sm:gap-4">
                    <p className="font-medium">Quarter {quarter.quarter}</p>
                    <p className="mt-1 text-sm text-ink-muted text-pretty">{quarter.boardReaction}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Dialog
        open={preparing}
        onClose={closePaper}
        size="lg"
        title={`Board paper: quarter ${pendingQuarter ?? ''}`}
        descriptionInBody
        description="Pick what the committee sees. It expects every risk rated high or with a high consequence, every risk accepted on its behalf, any incident or failed assumption it has not yet been told about, a programme blocked on an unresolved dependency, and a team past its limit. The rest is your call."
        footer={
          <>
            {/* Beside the button, where the eye is: the first press scrolled a
                warning into the paper and read as a button that did nothing
                (4653160 playtest, run 13). */}
            {reviewOmissions && omitted.length > 0 && omissionsAcknowledged !== omissionKey && <span role="status" className="mr-auto w-full text-sm text-band-high sm:w-auto">{plural(omitted.length, 'material item')} not on the agenda. Include {omitted.length === 1 ? 'it' : 'them'}, or tick to omit, in the warning above.</span>}
            <Button variant="quiet" onClick={closePaper}>Cancel</Button>
            {/* Disabled with a reason at no attention: it did nothing and
                said nothing (46d1019 playtest, MN-100). */}
            {(state?.resources.focusRemaining ?? 0) < FOCUS_COSTS.boardPreparation && <span id="paper-attention-notice" className="self-center text-sm text-band-elevated">Taking a paper to the board needs {FOCUS_COSTS.boardPreparation} attention, and none is left this week.</span>}
            <Button variant="primary" disabled={(emptyPaper && !emptyAcknowledged) || (state?.resources.focusRemaining ?? 0) < FOCUS_COSTS.boardPreparation} aria-describedby={emptyPaper ? 'empty-paper-notice' : (state?.resources.focusRemaining ?? 0) < FOCUS_COSTS.boardPreparation ? 'paper-attention-notice' : undefined} onClick={submit}>Take it to the board</Button>
          </>
        }
      >
        <div className="board-paper space-y-6">
          <header className="flex items-start justify-between gap-4 border-b-2 border-ink pb-5">
            <div><p className="document-kicker">Nexora Group</p><p className="mt-2 font-display text-2xl">Board Risk Committee</p><p className="mt-1 text-sm text-ink-muted">Management paper</p></div>
            <span aria-hidden="true" className="font-display text-5xl text-ink-faint">Q{pendingQuarter}</span>
          </header>
          <dl className="paper-dates grid grid-cols-2 gap-4 border-b border-line pb-5 text-sm sm:grid-cols-3">
            <div><dt className="text-xs text-ink-faint">Reporting period</dt><dd className="mt-1 font-medium">Q{pendingQuarter} results · presented in Q{Math.min(4, (pendingQuarter ?? 0) + 1)}</dd></div>
            <div><dt className="text-xs text-ink-faint">Prepared</dt><dd className="mt-1 font-medium">{formatGameDate(state.currentDay).label}</dd></div>
            <div className="col-span-2 sm:col-span-1"><dt className="text-xs text-ink-faint">Submit by</dt><dd className="mt-1 font-medium">{formatGameDate(((pendingQuarter ?? 0) + 1) * DAYS_PER_QUARTER - 1).label}</dd></div>
          </dl>
          <p className="text-sm text-ink-muted">Choose the agenda, programme recommendations and uncertainties you will disclose. Submitting records the paper and returns the committee’s response; recommendations do not start programmes automatically.</p>
          <p className="text-sm" role="note" aria-label="Agenda guidance">Include all {requiredIds.length} required items, selected for a fresh paper. {optionalAllowance === 0 ? 'No optional agenda updates are available today.' : optionalAllowance === 1 ? 'Only one optional agenda update is available today.' : 'Add at most two optional updates.'} The useful range today is {requiredIds.length}–{requiredIds.length + optionalAllowance} agenda items. Material issues always take priority over a short agenda. Accepted risks remain required: accepting exposure does not remove the board’s need to hear about it. Programme recommendations are counted separately. {plural(topics.filter((id) => availableTopics.some((topic) => topic.id === id && !topic.material)).length, 'optional update')} selected.</p>
          <Disclosure summary={`Raised risk register (${raisedRisks.length})`}>
            <p className="mb-2 text-sm text-ink-muted">This register is separate from the agenda selection. Open raised risks can be selected below; closed entries remain here without becoming required agenda items.</p>
            {raisedRisks.length === 0 ? <p className="text-sm">No risk scenario has been raised yet. Forming a hypothesis alone does not raise it.</p> : <ul className="list-disc space-y-2 pl-5 text-sm">{raisedRisks.map((risk) => <li key={risk.id}>{risk.title}{risk.raisedAs ? ` (raised as "${risk.raisedAs}")` : ''} · {statusLabel(risk.status)} · {availableTopics.some((topic) => topic.id === `risk:${risk.id}`) ? 'available on the agenda below' : 'closed; not a current agenda item'}</li>)}</ul>}
          </Disclosure>
          {omitted.length > 0 && reviewOmissions && <section className="rounded-lg border border-band-high/50 bg-band-high-soft p-3" aria-label="Material omissions" role={reviewOmissions ? 'alert' : undefined}>
            <h2 ref={omissionHeading} tabIndex={-1} className="font-medium">{plural(omitted.length, 'material item')} not selected</h2>
            <p className="mt-2 text-sm">The board will not hear these items, and leaving out something material costs its confidence.</p>
            <ul className="mt-2 list-disc pl-5 text-sm">{omitted.map((topic) => <li key={topic.id}>{topic.label}</li>)}</ul>
            <Button variant="secondary" size="sm" className="mt-3" onClick={() => setTopics((current) => [...new Set([...current, ...omitted.map((topic) => topic.id)])])}>Include all material items</Button>
            <label className="mt-3 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={omissionsAcknowledged === omissionKey} onChange={(event) => setOmissionsAcknowledged(event.target.checked ? omissionKey : '')} />I understand and deliberately omit these items</label>
          </section>}
          {availableTopics.length === 0 ? (
            <EmptyState
              title="No agenda topics are eligible yet"
              description="The agenda draws on raised risks, incidents, failed assumptions, off-track programmes and a team beyond its workload limit. Completed checks and low morale alone do not add an agenda item. Programme recommendations remain available below. Open Risk to assess or raise a risk for the paper."
              action={<Button variant="secondary" size="sm" onClick={reviewRisks}>Review risks for the paper</Button>}
            />
          ) : (
            <fieldset>
              <legend className="mb-2 text-sm font-semibold uppercase tracking-[0.12em] text-ink-faint"><span aria-hidden="true" className="paper-number">01</span>Agenda</legend>
              <p className="mb-3 text-sm text-ink-muted">Evidence for the committee to consider.</p>
              {emergingCount > 0 && (
                <p className="mb-3 text-sm text-ink-muted">
                  {plural(emergingCount, 'other concern')} not yet raised. This count excludes raised risks. Check the raised risk register above; open raised items are available on the agenda below. Raise an emerging concern from Risk before choosing it for the paper.
                </p>
              )}
              {emergingCount > 0 && <Disclosure summary="Which risks are still emerging?"><ul className="list-disc pl-5">{emergingRisks.map((risk) => <li key={risk.id}>{risk.title}</li>)}</ul></Disclosure>}
              {emergingCount > 0 && <Button variant="secondary" size="sm" className="mb-3" onClick={reviewRisks}>Review emerging risks and return to this draft</Button>}
              <div className="space-y-2">
                {availableTopics.map((topic) => {
                  const active = topics.includes(topic.id)
                  // The cap the guidance states is the cap the paper keeps: a
                  // third optional item could be ticked, and the board then
                  // asked for "fewer, sharper items" (73ad569 playtest, MJ-20).
                  const capped = !active && !topic.material && topics.filter((id) => availableTopics.some((t) => t.id === id && !t.material)).length >= 2
                  return (
                    <label
                      key={topic.id}
                      className={cn(
                        'board-agenda-row flex cursor-pointer flex-wrap gap-3 border-b border-line px-2 py-4 text-sm',
                        active ? 'bg-accent-soft/30' : 'hover:bg-surface-2',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={active}
                        disabled={capped}
                        aria-describedby={capped ? `optional-cap-note-${topic.id}` : undefined}
                        onChange={(event) => { const checked = event.currentTarget.checked; setTopics((current) => checked ? [...new Set([...current, topic.id])] : current.filter((id) => id !== topic.id)) }}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
                        style={{ minHeight: 0 }}
                      />
                      <span className="min-w-[8rem] flex-1 text-pretty">{topic.label}<span className="mt-1 block text-xs text-ink-muted">{topic.material ? 'Required: material to this committee' : capped ? <span id={`optional-cap-note-${topic.id}`}>Optional update. Two are already chosen; untick one to swap.</span> : 'Optional update'}</span>{state.reviews.quarters.some((paper) => paper.completed && paper.topicsChosen.includes(topic.id)) && <span className="mt-1 block text-xs text-ink-muted">Previously reported; still available for this paper</span>}</span>
                      {riskBands.has(topic.id) ? (
                        <Badge tone={bandTone(riskBands.get(topic.id)!)} className="shrink-0 self-start">
                          {RISK_BAND_LABEL[riskBands.get(topic.id)!]} residual
                        </Badge>
                      ) : topic.id.startsWith('incident:') ? (
                        <Badge tone="high" glyph={false} className="shrink-0 self-start">Incident</Badge>
                      ) : null}
                    </label>
                  )
                })}
              </div>
            </fieldset>
          )}

          <fieldset>
            <legend className="mb-2 text-sm font-semibold uppercase tracking-[0.12em] text-ink-faint">
              <span aria-hidden="true" className="paper-number">02</span>
              Recommendations
            </legend>
            {/* Pills read as tags. Each says whether it is in the paper: a
                tick when it is, a plus when it could be. */}
            <p className="mb-2 text-sm text-ink-muted">What the paper asks the board to back. Choose any.</p>
            <div className="flex flex-wrap gap-2">
              {index.content.programmes.map((programme) => {
                const id = `programme:${programme.id}`
                const active = recommendations.includes(id)
                return (
                  <button
                    key={programme.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setRecommendations((current) => (active ? current.filter((value) => value !== id) : [...current, id]))
                    }
                    className={cn(
                      'compact inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm',
                      active
                        ? 'border-accent bg-accent-soft font-medium text-accent-ink'
                        : 'border-dashed border-line-strong bg-surface text-ink-muted hover:text-ink',
                    )}
                  >
                    <Icon name={active ? 'check' : 'plus'} size={14} />
                    {programme.shortName}
                  </button>
                )
              })}
            </div>
          </fieldset>

          <label className="flex cursor-pointer items-start gap-3 border-y border-line bg-surface-2 p-4">
            <input
              type="checkbox"
              checked={uncertainty}
              onChange={(event) => setUncertainty(event.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
              style={{ minHeight: 0 }}
            />
            <span>
              <span className="block text-sm font-medium">Be explicit about what you do not yet know</span>
              <span className="mt-0.5 block text-sm text-ink-muted text-pretty">
                Honest uncertainty, communicated well, tends to build more credibility than confidence you cannot support.
              </span>
            </span>
          </label>
          <section aria-labelledby="paper-submission" className="paper-submission border-t-2 border-ink pt-5">
            {emptyPaper && <div id="empty-paper-notice" className="mb-4 rounded-lg border border-band-elevated/50 p-3 text-sm">
              {/* "Raise risks first" sat beside nine selectable risks
                  (baf4cf9 playtest, CS-16). */}
              <p>{availableTopics.length > 0 ? 'This paper raises nothing yet. Choose topics from the agenda above, or submit it empty on purpose.' : 'This paper raises nothing. Raise risks first, or submit it empty on purpose.'}</p>
              <label className="mt-3 flex items-start gap-3"><input type="checkbox" checked={emptyAcknowledged} onChange={(event) => setEmptyAcknowledged(event.currentTarget.checked)} className="mt-1 shrink-0" /><span>I intend to submit an empty paper.</span></label>
            </div>}
            <h3 id="paper-submission" className="document-kicker"><span aria-hidden="true" className="paper-number">03</span>Your submission</h3>
            <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
              <div><dt className="text-ink-faint">Agenda topics</dt><dd className="mt-1 font-medium">{topics.length} selected</dd></div>
              <div><dt className="text-ink-faint">Programme recommendations</dt><dd className="mt-1 font-medium">{recommendations.length} selected</dd></div>
              <div><dt className="text-ink-faint">Uncertainty</dt><dd className="mt-1 font-medium">{uncertainty ? 'Explicitly acknowledged' : 'Not acknowledged'}</dd></div>
            </dl>
            <p className="mt-4 text-xs text-ink-muted">Prepared by the Office of the CISO · For committee consideration</p>
          </section>
        </div>
      </Dialog>
    </div>
  )
}

import { ProgrammePromiseQuote } from '@/components/game/ProgrammeCommitments'
/**
 * Taking a decision (plan §21, §22).
 *
 * Options show only what a CISO could reasonably foresee. Hidden consequences
 * stay hidden until they arrive. For material decisions the player records why,
 * using quick-select rationale tags rather than mandatory prose.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge, Button, Dialog } from '@/components/ui/primitives'
import { useCampaignIndex, useGameStore } from '@/store/game-store'
import { Terms } from '@/components/game/Terms'
import { openDecisions, type OpenDecisionView } from '@/store/selectors'
import { cn } from '@/lib/utils/cn'
import { money } from '@/lib/formatting/labels'
import { decisionReactions } from '@/store/decision-reactions'

export function DecisionDialog({ decisionId, onClose }: { decisionId: string; onClose: () => void }) {
  const state = useGameStore((store) => store.state)
  const index = useCampaignIndex()
  const dispatch = useGameStore((store) => store.dispatch)
  const [optionId, setOptionId] = useState<string | undefined>()
  const [tags, setTags] = useState<string[]>([])
  const [note, setNote] = useState('')
  // "Compare options" only scrolled to the options, which on most screens are
  // already in view: two playtests read it as a dead button. It now lays the
  // options side by side, cost and known effects in one table.
  const [comparing, setComparing] = useState(false)

  const decision: OpenDecisionView | undefined = useMemo(() => {
    if (!state) return undefined
    return openDecisions(state, index).find((item) => item.id === decisionId)
  }, [state, index, decisionId])

  // The jump links help only where the paper scrolls. On a desktop the whole
  // paper usually fits, and two buttons that changed nothing visible read as
  // broken in two playtests (15-run matrix and its replay, November).
  const nav = useRef<HTMLElement>(null)
  const [scrolls, setScrolls] = useState(true)
  useEffect(() => {
    const area = nav.current?.closest<HTMLElement>('.scroll-area')
    if (!area || typeof ResizeObserver === 'undefined') return
    const check = () => setScrolls(area.scrollHeight > area.clientHeight + 40)
    const observer = new ResizeObserver(check)
    observer.observe(area)
    for (const child of Array.from(area.children)) observer.observe(child)
    return () => observer.disconnect()
  }, [])
  if (!state || !decision) return null

  // Only the reasons this decision can be taken for. Offering the whole
  // vocabulary put "residual risk is within tolerance" under "stand up
  // incident command now", and the annual review read it back.
  const rationaleTags = index.content.rationaleTags.filter(
    (tag) => !decision.rationaleTagIds || decision.rationaleTagIds.includes(tag.id),
  )
  const evidenceReasonUses = Object.values(state.decisions.decisions).filter((item) => item.resolvedDay !== undefined && !item.resolvedByDefault && item.rationaleTagIds.includes('rat-more-evidence')).length
  const selected = decision.options.find((option) => option.id === optionId)
  const needsRationale = decision.requiresRationale && tags.length === 0
  const moveTo = (id: string) => {
    const target = document.getElementById(id)
    target?.scrollIntoView({ block: 'start' })
    target?.focus({ preventScroll: true })
    // When the section was already in view the jump showed nothing, and the
    // buttons read as broken (15-run playtest, November). One quiet pulse,
    // as a changed value gets, unless motion is reduced.
    const colour = target ? getComputedStyle(target).getPropertyValue('--accent-soft').trim() : ''
    if (target?.animate && colour && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      target.animate([{ backgroundColor: 'transparent' }, { backgroundColor: colour, offset: 0.25 }, { backgroundColor: 'transparent' }], { duration: 1000, easing: 'ease-out' })
    }
  }

  const submit = () => {
    if (!optionId) return
    const result = dispatch({
      type: 'resolveDecision',
      decisionId,
      optionId,
      rationaleTagIds: tags,
      note: note.trim() || undefined,
    })
    if (result.ok) {
      const after = useGameStore.getState().state
      if (after && selected) useGameStore.getState().setUi({ decisionReceipt: {
        gameId: after.gameId, year: after.year ?? 1, day: after.currentDay,
        title: decision.title, choice: selected.label,
        budgetChange: after.resources.budgetRemaining - state.resources.budgetRemaining,
        attentionChange: after.resources.focusRemaining - state.resources.focusRemaining,
        unfundedChange: after.resources.unfundedCommitment - state.resources.unfundedCommitment,
        evidenceIds: after.evidence.order.filter((id) => !state.evidence.items[id]),
        messageIds: after.inbox.messages.filter((message) => !state.inbox.messages.some((before) => before.id === message.id)).map((message) => message.id),
        reactions: decisionReactions(state, after, index),
      } })
      onClose()
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={decision.title}
      titleClassName="text-2xl"
      description={decision.description}
      descriptionInBody
      footer={
        <>
          <span className="mr-auto w-full text-sm text-ink-muted sm:w-auto" aria-live="polite">{selected ? `Selected: ${selected.label}${needsRationale && selected.affordable ? '. This decision needs at least one reason before you commit.' : ''}` : 'Choose an option to continue'}</span>
          <Button variant="quiet" onClick={onClose}>
            Not yet
          </Button>
          {/* Rationale navigation remains reachable while commitment is disabled. */}
          {needsRationale && optionId && selected?.affordable && <Button
            variant="secondary"
            aria-describedby={needsRationale ? 'decision-why' : undefined}
            onClick={() => { const reason = document.querySelector<HTMLElement>('#decision-why-reasons button'); reason?.scrollIntoView?.({ block: 'center' }); reason?.focus() }}
          >Go to reasons</Button>}
          <Button variant="primary" disabled={!optionId || !selected?.affordable || needsRationale} aria-describedby={needsRationale ? 'decision-why' : undefined} onClick={submit}>Commit to this</Button>
        </>
      }
    >
      <div className="decision-paper space-y-6">
        {decision.responseContext && <p className="text-sm font-medium">{decision.responseContext}. This response has its own decisions.</p>}
        {state.currentDay < 7 && state.situationId && <p className="text-sm text-ink-muted">Opening situation: {index.content.situations?.find((situation) => situation.id === state.situationId)?.name ?? 'Your inherited organisation'}. The first task is to establish what you can verify for yourself.</p>}
        <p className="text-sm text-ink-muted">Time pauses while a paper or help dialog is open. Resume it explicitly after reading. {decision.requiresRationale ? 'This material decision requires at least one reason before you can commit; a note remains optional.' : 'Recording a reason is optional for this decision.'}</p>
        {decision.daysRemaining !== undefined && (
          <p className={cn('decision-deadline rounded-lg border border-line p-3 text-sm font-medium', decision.urgent ? 'text-band-high' : 'text-ink-muted')}>
            {decision.daysRemaining <= 0
              ? 'This is due today. If you do not decide, the organisation will decide for you.'
              : `Due in ${decision.daysRemaining} day${decision.daysRemaining === 1 ? '' : 's'}.`}
          </p>
        )}
        <nav ref={nav} aria-label="Decision paper" className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
          <span className="mr-auto text-sm text-ink-muted">{decision.options.length} options · {state.resources.focusRemaining} attention available now (of {state.resources.focusPerWeek} per week)</span>
          <Button variant="quiet" size="sm" aria-expanded={comparing} aria-controls="decision-comparison" onClick={() => setComparing((value) => !value)}>{comparing ? 'Hide comparison' : 'Compare options'}</Button>
          {scrolls && <Button variant="quiet" size="sm" onClick={() => moveTo('decision-why')}>Jump to your reasons</Button>}
        </nav>
        <section aria-labelledby="decision-context" className="decision-context">
          <h3 id="decision-context" className="document-kicker mb-2"><span aria-hidden="true" className="paper-number">01</span>The situation</h3>
          <p className="text-sm leading-relaxed text-ink-muted text-pretty">
            {decision.context}
          </p>
        </section>
        <Terms
          text={`${decision.title} ${decision.description} ${decision.context} ${decision.options.map((o) => `${o.label} ${o.description}`).join(' ')}`}
        />



        <fieldset className="space-y-3">
          <legend id="decision-options" tabIndex={-1} className="mb-2 scroll-mt-4 text-sm font-semibold uppercase tracking-[0.12em] text-ink-faint">
            <span aria-hidden="true" className="paper-number">02</span>
            Your options
          </legend>
          {comparing && <div id="decision-comparison" className="mb-3 overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">The options side by side</caption>
              <thead className="bg-surface-2 text-xs text-ink-faint"><tr><th scope="col" className="p-2 font-medium">Option</th><th scope="col" className="p-2 font-medium">Costs</th><th scope="col" className="p-2 font-medium">Known effects</th></tr></thead>
              <tbody>{decision.options.map((option) => <tr key={option.id} className="border-t border-line align-top">
                <th scope="row" className="p-2 font-medium text-pretty">{option.label}</th>
                <td className="p-2 tabular-nums text-ink-muted">{[option.budgetCost !== undefined ? money(option.budgetCost) : '', option.focusCost !== undefined ? `${option.focusCost} attention` : ''].filter(Boolean).join(' · ') || 'None stated'}</td>
                <td className="p-2 text-ink-muted text-pretty">{option.visibleKnownEffects.join('; ') || 'None stated'}</td>
              </tr>)}</tbody>
            </table>
          </div>}
          {decision.options.map((option) => (
            <label
              key={option.id}
              data-selected={optionId === option.id}
              className={cn(
                'decision-option flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors sm:p-4',
                optionId === option.id ? 'border-accent bg-accent-soft/40' : 'border-line bg-surface-2 hover:border-line-strong',
                !option.affordable && 'opacity-60',
              )}
            >
              <input
                type="radio"
                name="decision-option"
                value={option.id}
                checked={optionId === option.id}
                disabled={!option.affordable}
                onChange={() => setOptionId(option.id)}
                className="mt-1 h-5 w-5 shrink-0 cursor-pointer accent-[var(--accent)]"
                style={{ minHeight: 0, pointerEvents: 'auto', position: 'relative', zIndex: 1 }}
              />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-start justify-between gap-2"><span className="font-display text-xl leading-tight text-balance">{option.label}</span>{optionId === option.id && <span className="rounded border border-accent px-2 py-1 text-xs font-semibold text-accent-ink" aria-hidden="true">✓ Selected</span>}</span>
                <span className="mt-2 block text-sm leading-relaxed text-ink-muted text-pretty">{option.description}</span>
                {(option.budgetCost !== undefined || option.focusCost !== undefined) && <span className="decision-costs mt-3 grid grid-cols-2 gap-3 border-y border-line py-2">
                  {/* A price the organisation already knows is not part of the
                      uncertainty. "Expensive" told the player nothing they could
                      weigh against the budget bar on the same screen. */}
                  {option.budgetCost !== undefined && (
                    // A cut capped at what is left says what it actually takes:
                    // "Budget cost £220k" sat over "this gives nothing"
                    // (73ad569 playtest, CS-19).
                    <span className="text-sm tabular-nums"><span className="mb-1 block text-xs text-ink-faint">Budget cost</span>{money(option.takesOnly ?? option.budgetCost)}</span>
                  )}
                  {/* Attention is spent when the option is taken; two options
                      spent it without their text saying so. */}
                  {option.focusCost !== undefined && (
                    <span className="text-sm tabular-nums"><span className="mb-1 block text-xs text-ink-faint">Attention cost</span>{option.focusCost} attention</span>
                  )}
                </span>}
                {option.programmeCommitment && <ProgrammePromiseQuote {...option.programmeCommitment} />}
                {option.visibleKnownEffects.length > 0 && (
                  <div className="mt-3">
                    <p className="text-xs font-medium text-ink-faint">Known effects</p>
                    <ul className="mt-2 space-y-1">
                      {option.visibleKnownEffects.map((effect) => (
                        <li key={effect} className="flex gap-2 text-sm text-ink-faint">
                          <span aria-hidden="true">·</span>
                          <span className="text-pretty">{effect}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {option.assumes.length > 0 && (
                  <span className="decision-assumes mt-2 block text-sm text-ink-muted text-pretty">
                    Choosing this records {option.assumes.length === 1 ? 'an assumption' : 'assumptions'}: {option.assumes.join(' ')} If {option.assumes.length === 1 ? 'it stops' : 'one stops'} holding, the clock stops to tell you.
                  </span>
                )}
                {option.assumesContradicted.length > 0 && (
                  <span className="mt-1 block text-sm text-band-elevated text-pretty">
                    Already on file, and it contradicts this, whether or not you went looking: {option.assumesContradicted.join(' ')}
                  </span>
                )}
                {option.exceedsBudget && (
                  <span className="mt-2 block text-sm text-band-elevated">
                    Emergency incident spend: this commits more than the year has left. The shortfall is unbudgeted, reported to the CFO and carried into next year.
                  </span>
                )}
                {option.takesOnly !== undefined && (
                  <span className="mt-2 block text-sm text-band-elevated">
                    {option.takesOnly > 0
                      ? `Only ${money(option.takesOnly)} is left uncommitted, so that is all this gives, and it earns thanks in proportion.`
                      : 'Nothing is left uncommitted, so this gives nothing and earns nothing.'}
                  </span>
                )}
                {option.blockedReason && (
                  <span className="mt-2 block text-sm text-band-high">{option.blockedReason}</span>
                )}
              </span>
            </label>
          ))}
        </fieldset>

        <section aria-labelledby="decision-why" className="border-t-2 border-line-strong pt-5">
          <p id="decision-why" tabIndex={-1} className="mb-2 scroll-mt-4 text-sm font-semibold uppercase tracking-[0.12em] text-ink-faint">
            <span aria-hidden="true" className="paper-number">03</span>
            Why? {decision.requiresRationale ? '(at least one reason)' : '(optional)'}
          </p>
          <p className="mb-2 text-sm text-ink-muted">
            Pick the reasons that actually apply. They are the governance basis of the decision, not a score, and the
            annual review reads them back against what happened.
          </p>
          <div id="decision-why-reasons" className="flex flex-wrap gap-2">
            {rationaleTags.map((tag) => {
              const active = tags.includes(tag.id)
              return (
                <button
                  key={tag.id}
                  type="button"
                  aria-pressed={active}
                  title={tag.description}
                  onClick={() => setTags((current) => (active ? current.filter((id) => id !== tag.id) : [...current, tag.id]))}
                  className={cn(
                    'compact min-h-10 rounded-full border px-3 py-1.5 text-sm transition-colors',
                    active ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface-2 text-ink-muted hover:text-ink',
                  )}
                >
                  {tag.label}
                </button>
              )
            })}
          </div>
          {tags.includes('rat-more-evidence') && evidenceReasonUses >= 3 && <p className="mt-3 rounded border border-line p-3 text-sm" role="note">You have used this reason {evidenceReasonUses} times before. What evidence would change this call, who will obtain it, and when? Recording this reason does not commission an enquiry or extend a deadline.</p>}
          <label className="mt-3 block">
            <span className="sr-only">Optional note</span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              placeholder="Add a note for your future self (optional)"
              className="w-full resize-y rounded-lg border border-line bg-surface-2 p-3 text-base placeholder:text-ink-faint"
            />
          </label>
        </section>

        {decision.teaches && (
          <p className="rounded-lg border border-brass/40 bg-brass-soft/60 p-3 text-sm">
            <Badge tone="warning" glyph={false} className="mr-2 align-middle">Note</Badge>
            <span className="align-middle text-pretty">{decision.teaches}</span>
          </p>
        )}
      </div>
    </Dialog>
  )
}

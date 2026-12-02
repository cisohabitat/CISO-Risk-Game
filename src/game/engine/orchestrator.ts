/**
 * The orchestrator is the only entry point the application layer uses. It takes
 * a state and a player intent, validates the intent against scarce resources,
 * and returns a new state plus a short explanation.
 *
 * Everything here is pure: same state + same action = same result.
 */
import { BOARD_CHAIR, briefedInTime, canBriefBoard } from '../incidents/board'
import { BOARD_MATERIAL } from '../incidents/thresholds'
import { minimumProgrammeFunding, programmeAccelerationCost } from '../programmes/funding'
import type {
  ContentIndex,
  CyberFunction,
  DecisionOptionDef,
  GameEffect,
  GameState,
  HypothesisRuntime,
  PauseReason,
} from '../types'
import { CAMPAIGN_DAYS, DAYS_PER_QUARTER, clamp01, money, round2 } from '../types'
import { recordBudgetMovement } from '../resources/activity'
import { createRng } from './rng'
import { applyEffects, recordAssumption, scheduledEffectDay } from './effects'
import { closePlayedYear, tickDay, type TickResult } from './tick'
export type { TickResult }
import { createInitialState, type NewGameOptions } from './setup'
import { canAfford, functionName, mostPressedFunction, refreshCommittedCapacity, roomForOneEnquiry } from '../team/capacity'
import { startInvestigation } from '../team/assignments'
import { remember } from '../stakeholders/relationships'
import { meetingAccount } from '../stakeholders/meeting'
import { computeStaffing } from '../programmes/progression'
import { pushMessage } from '../inbox/messages'
import { buildQuarterReview } from '../debrief/quarter'
import { effectsAsPaid, optionBudgetCost } from '../decisions/cost'
import { evaluateCondition } from '../events/conditions'
import { dateOf, SKIP_LIMIT_DAYS, YEAR_LAST_DAY, yearWord } from '../time'

export type PlayerAction =
  | { type: 'advance'; days: number; stopOnUpdate?: boolean; holdYearEnd?: boolean }
  | { type: 'closeYear'; allowUnanswered?: boolean }
  | { type: 'setSpeed'; speed: GameState['speed'] }
  | { type: 'resolveDecision'; decisionId: string; optionId: string; rationaleTagIds: string[]; note?: string }
  | { type: 'startInvestigation'; investigationId: string; leaderId: string }
  | { type: 'createHypothesis'; templateId: string; evidenceIds: string[]; note?: string }
  | { type: 'attachEvidence'; hypothesisId: string; evidenceId: string; stance: 'supporting' | 'contradicting' }
  | { type: 'detachEvidence'; hypothesisId: string; evidenceId: string }
  | { type: 'convertHypothesis'; hypothesisId: string }
  | { type: 'rejectHypothesis'; hypothesisId: string }
  | { type: 'openRisk'; scenarioId: string }
  | { type: 'acceptRisk'; scenarioId: string; rationaleTagIds: string[]; assumptionDefIds: string[]; days: number }
  | { type: 'treatRisk'; scenarioId: string; programmeId: string }
  | { type: 'escalateRisk'; scenarioId: string; stakeholderId: string }
  | { type: 'briefBoard'; incidentId: string; tone?: 'candid' | 'reassuring' }
  | { type: 'startProgramme'; programmeId: string; budget: number; sponsorId?: string }
  | { type: 'setProgrammeStatus'; programmeId: string; status: 'active' | 'paused' }
  | { type: 'accelerateProgramme'; programmeId: string; budget: number }
  | { type: 'resolveProgrammeBlocker'; programmeId: string; blockerId: string; descope?: boolean }
  | { type: 'meetStakeholder'; stakeholderId: string; approach: 'listen' | 'brief' | 'press' }
  | { type: 'hire'; fn: CyberFunction }
  | { type: 'markRead'; messageId: string }
  | { type: 'markEvidenceRead'; evidenceId: string }
  | { type: 'reaffirmAssumption'; assumptionId: string }
  | { type: 'completeQuarterReview'; quarter: number; topics: string[]; recommendations: string[]; communicateUncertainty: boolean }
  | { type: 'dismissPattern'; templateId: string }
  | { type: 'dismissTutorial'; id: string }
  | { type: 'finishCampaign' }

export interface ActionResult {
  ok: boolean
  /** Player-facing explanation; a refusal always says why. */
  message: string
  ticks?: TickResult[]
}

export function newGame(index: ContentIndex, options: NewGameOptions): GameState {
  const state = createInitialState(index, options)
  // The situation's own starting conditions, through the one reducer.
  const situation = state.situationId ? index.situation.get(state.situationId) : undefined
  if (situation && situation.setupEffects.length > 0) {
    const rng = createRng(state.seed, state.rngCursor)
    applyEffects(state, situation.setupEffects, { index, rng, source: `situation:${situation.id}` })
    state.rngCursor = rng.cursor
  }
  // The opening briefing lands before day 1 so the player starts with context.
  pushMessage(state, {
    from: 'Nexora Group',
    subject: 'Your first day',
    body: index.content.meta.openingBriefing,
    type: 'executive',
    priority: 'urgent',
    pinned: true,
  })
  // Run the first day immediately so the player arrives mid-morning with the
  // CEO already waiting, rather than at an empty desk (plan §6).
  tickDay(state, index)
  return state
}


/** What each kind of intervention costs of the player's week. Read by the screens that offer them. */
/** One post recruited, on the Team screen and in the vacancy decision alike (57c9605 playtest, CS-29). */
export const HIRE_COST = 120

export const FOCUS_COSTS = {
  investigation: 1,
  deepRiskReview: 2,
  executiveIntervention: 1,
  programmeIntervention: 2,
  boardPreparation: 2,
  escalation: 1,
} as const

function fail(message: string): ActionResult {
  return { ok: false, message }
}

function spendFocus(state: GameState, amount: number): boolean {
  if (state.resources.focusRemaining < amount) return false
  state.resources.focusRemaining -= amount
  return true
}

function spendBudget(state: GameState, amount: number, label = 'Budget allocation'): boolean {
  if (amount <= 0) return true
  if (state.resources.budgetRemaining < amount) return false
  const before = state.resources.budgetRemaining
  state.resources.budgetRemaining = Math.round((before - amount) * 100) / 100
  recordBudgetMovement(state, before, label)
  return true
}

export { optionBudgetCost }

/** Why an option's cost may or may not be refused. See `budgetTreatment`. */
export function budgetBlockReason(state: GameState, option: DecisionOptionDef): string | undefined {
  const treatment = option.budgetTreatment ?? 'discretionary'
  if (treatment !== 'discretionary') return undefined
  const cost = optionBudgetCost(option)
  if (cost > 0 && state.resources.budgetRemaining < cost) {
    return `There is not enough budget left this year for that (it costs ${money(cost)}).`
  }
  return undefined
}

/**
 * Applies a player action in place. Callers own immutability (the store uses
 * Immer); the engine itself only needs determinism.
 */
/** What a Skip ahead stopped for, in one line. */
export function describeStop(state: GameState, index: ContentIndex, reasons: PauseReason[]): string {
  const date = dateOf(state.currentDay)
  const pending = state.reviews.pendingQuarter
  for (const reason of reasons) {
    switch (reason) {
      case 'decision-deadline': {
        const open = state.decisions.openIds.map((id) => state.decisions.decisions[id]).filter((decision) => decision && decision.resolvedDay === undefined)
        const arrived = open.find((decision) => decision!.createdDay === state.currentDay)
        if (arrived) return `Stopped on ${date}: ${index.decision.get(arrived.defId)?.title ?? 'a decision'} needs a decision.`
        const due = open.find((decision) => decision!.deadlineDay !== undefined && decision!.deadlineDay - state.currentDay <= 1)
        if (due) return `Stopped on ${date}: ${index.decision.get(due.defId)?.title ?? 'a decision'} is due tomorrow.`
        break
      }
      case 'quarter-end':
        if (pending !== undefined) return `Stopped on ${date}: the Q${pending} board paper is ready, due by ${dateOf((pending + 1) * DAYS_PER_QUARTER - 1)}.`
        break
      case 'board-decision':
        if (pending !== undefined) return `Stopped on ${date}: the Q${pending} board paper is due in 2 days.`
        break
      case 'incident': {
        const latest = state.inbox.messages.findLast((message) => message.type === 'incident' && message.day === state.currentDay)
        return `Stopped on ${date}: ${latest?.subject ?? 'an incident has moved on'}.`
      }
      case 'programme-blocked':
        return `Stopped on ${date}: a programme is blocked.`
      case 'assumption-invalidated': {
        // Name the choice it came with: most were recorded by an option, not
        // typed, and "you recorded" read as an accusation (427b290, MJ-30).
        const latest = Object.values(state.assumptions.assumptions).findLast((assumption) => assumption.invalidatedDay === state.currentDay)
        const linked = latest?.linkedDecisionId ? state.decisions.decisions[latest.linkedDecisionId] : undefined
        const title = linked ? index.decision.get(linked.defId)?.title : undefined
        if (latest && title) return `Stopped on ${date}: an assumption behind your decision on "${title}" no longer holds: ${latest.statement}`
        if (latest) return `Stopped on ${date}: an assumption on the record no longer holds: ${latest.statement}`
        return `Stopped on ${date}: an assumption on the record no longer holds.`
      }
      case 'objective-check': {
        const latest = state.inbox.messages.findLast((message) => message.type === 'business' && message.day === state.currentDay)
        return `Stopped on ${date}: ${latest?.subject ?? 'a business security check ran'}.`
      }
      case 'soc-warning': {
        const latest = state.inbox.messages.findLast((message) => message.signalCampaignId !== undefined && message.day === state.currentDay)
        if (!latest) {
          const urgent = state.inbox.messages.findLast((message) => message.type === 'threat' && message.day === state.currentDay)
          if (urgent) return `Stopped on ${date}: ${urgent.subject}.`
        }
        return `Stopped on ${date}: the SOC raised a warning${latest?.subject ? ` (${latest.subject.toLowerCase()})` : ''}.`
      }
      case 'incident-closed': {
        const latest = state.inbox.messages.findLast((message) => message.type === 'incident' && message.day === state.currentDay)
        return `Stopped on ${date}: ${latest?.subject ?? 'an incident closed'}. Its debrief is ready.`
      }
      case 'objective-outcome': {
        const latest = state.inbox.messages.findLast((message) => message.type === 'business' && message.day === state.currentDay && /^(Missed|Delivered): /.test(message.subject))
        if (latest?.subject.startsWith('Missed: ')) return `Stopped on ${date}: ${latest.subject.slice(8)} missed its date.`
        if (latest) return `Stopped on ${date}: ${latest.subject.slice(11)} was delivered.`
        return `Stopped on ${date}: an objective was met or missed.`
      }
      case 'programme-complete': {
        const done = Object.values(state.programmes.programmes).find((programme) => programme.status === 'complete' && programme.completedDay === state.currentDay)
        return `Stopped on ${date}: ${done ? index.programme.get(done.id)?.name ?? 'a programme' : 'a programme'} is complete.`
      }
      case 'urgent-mail': {
        const latest = state.inbox.messages.findLast((message) => message.day === state.currentDay && message.type !== 'incident' && (message.type === 'board' || message.priority === 'urgent' || message.priority === 'critical'))
        return `Stopped on ${date}: ${latest ? `${latest.from.split(',')[0]} wrote: ${latest.subject}` : 'an urgent letter arrived'}.`
      }
      case 'board-briefing': {
        const due = Object.values(state.incidents.incidents).find((incident) => incident.phase !== 'closed' && incident.boardInformedDay === undefined && incident.responseStartedDay !== undefined)
        const name = due ? index.incidentFamily.get(due.familyId)?.name.toLowerCase() : undefined
        return `Stopped on ${date}: the board expects your briefing on the ${name ?? 'incident'} by tomorrow, before it hears elsewhere.`
      }
      case 'skip-limit':
        return `Stopped on ${date}: three weeks have passed with nothing that needed you.`
      case 'year-end':
        return `Stopped on ${date}: the last day of the year.`
      default:
        break
    }
  }
  return `Stopped on ${date}.`
}

export function applyAction(state: GameState, index: ContentIndex, action: PlayerAction): ActionResult {
  const rng = createRng(state.seed, state.rngCursor)
  const commit = () => {
    state.rngCursor = rng.cursor
    // Committed capacity is derived, so refresh it the moment the set of live
    // work changes. Otherwise a player could commission several investigations
    // in one day, each checked against a figure that predates the last.
    refreshCommittedCapacity(state, index)
    // Staffing is worked out at the start of each day's delivery, so a
    // programme started this morning read "Starved of people" and "Fragile"
    // until tomorrow, with its teams idle. Refreshing it here changes what
    // the screen says, not what the day computes.
    for (const programme of Object.values(state.programmes.programmes)) {
      if (programme.status === 'active' || programme.status === 'at-risk') programme.staffing = computeStaffing(state, index, programme)
    }
  }

  switch (action.type) {
    case 'setSpeed': {
      state.speed = action.speed
      state.paused = action.speed === 'paused'
      if (!state.paused) state.pauseReasons = []
      return { ok: true, message: '' }
    }

    case 'closeYear': {
      if (!closePlayedYear(state, index, action.allowUnanswered ?? false)) return fail('Finish the final day and answer pending decisions before closing, or explicitly acknowledge leaving them unanswered.')
      commit()
      return { ok: true, message: 'The year is closed. Final correspondence and the annual review are ready.' }
    }

    case 'advance': {
      if (state.finished) return fail('The campaign year is over.')
      if (action.stopOnUpdate) {
        const waiting = state.decisions.openIds.map((id) => state.decisions.decisions[id]).find((decision) => decision && decision.resolvedDay === undefined)
        if (waiting) {
          state.paused = true
          state.speed = 'paused'
          state.pauseReasons = ['pending-decision']
          return { ok: true, message: `Skip held: ${index.decision.get(waiting.defId)?.title ?? 'a decision'} is waiting. Review it before skipping ahead; choosing a speed still lets you deliberately let time pass.`, ticks: [] }
        }
        // A paper in its final week holds Skip as a decision does. It used to
        // pause once, two days out, and the next Skip carried the year past
        // the deadline: one 15-run playtest year missed two papers that way.
        const quarter = state.reviews.pendingQuarter
        const paperDue = quarter === undefined ? undefined : (quarter + 1) * DAYS_PER_QUARTER - 1
        if (quarter !== undefined && paperDue !== undefined && paperDue - state.currentDay <= 7) {
          state.paused = true
          state.speed = 'paused'
          state.pauseReasons = ['board-decision']
          return { ok: true, message: `Skip held: the Q${quarter} board paper is due ${paperDue === state.currentDay ? 'today' : `in ${paperDue - state.currentDay} days`}. Submit it before skipping ahead; choosing a speed still lets the deadline pass.`, ticks: [] }
        }
      }
      const ticks: TickResult[] = []
      for (let i = 0; i < action.days; i += 1) {
        if (state.currentDay >= CAMPAIGN_DAYS) break
        const result = tickDay(state, index, action.holdYearEnd)
        ticks.push(result)
        if (result.pauseReasons.length > 0) {
          // Skip ahead runs to the next thing that needs the player and says
          // what it was (owner's decision, 17 November: one rule in place of a
          // seven-day cap, mail and budget stops and weekly holds, which
          // players read as "does nothing" or "jumped six weeks").
          return { ok: true, message: action.stopOnUpdate ? describeStop(state, index, result.pauseReasons) : '', ticks }
        }
        // Three weeks at most: a 54-day Skip passed a missed objective and
        // fifteen letters (427b290 playtest, MJ-02; owner, 28 November).
        if (action.stopOnUpdate && i + 1 >= SKIP_LIMIT_DAYS && i + 1 < action.days && state.currentDay < CAMPAIGN_DAYS) {
          state.paused = true
          state.speed = 'paused'
          state.pauseReasons = ['skip-limit']
          result.shouldAutosave = true
          return { ok: true, message: describeStop(state, index, ['skip-limit']), ticks }
        }
        // A paper entering its final week is the one stop the clock itself does
        // not make.
        const pending = state.reviews.pendingQuarter
        if (action.stopOnUpdate && pending !== undefined && (pending + 1) * DAYS_PER_QUARTER - 1 - state.currentDay === 7) {
          state.paused = true
          state.speed = 'paused'
          state.pauseReasons = ['board-decision']
          result.shouldAutosave = true
          return { ok: true, message: `Stopped on ${dateOf(state.currentDay)}: the Q${pending} board paper is due in 7 days.`, ticks }
        }
      }
      return { ok: true, message: '', ticks }
    }

    case 'resolveDecision': {
      const decision = state.decisions.decisions[action.decisionId]
      if (!decision) return fail('That decision no longer exists.')
      if (decision.resolvedDay !== undefined) return fail('That decision has already been taken.')
      const def = index.decision.get(decision.defId)
      if (!def) return fail('That decision is missing from the campaign content.')
      const option = def.options.find((o) => o.id === action.optionId)
      if (!option) return fail('That option is not available.')

      const requirements = option.requirements
      if (requirements?.budget && state.resources.budgetRemaining < requirements.budget) {
        return fail('There is not enough budget left this year for that option.')
      }
      if (requirements?.condition && !evaluateCondition(state, index, requirements.condition)) {
        return fail(requirements.conditionUnmet ?? 'That option is not open to you as the year stands.')
      }
      const budgetBlocked = budgetBlockReason(state, option)
      if (budgetBlocked) return fail(budgetBlocked)
      if (requirements?.focus && state.resources.focusRemaining < requirements.focus) {
        return fail('You have no attention left this week for that.')
      }
      if (requirements?.minTrustStakeholderId && requirements.minTrust !== undefined) {
        const person = state.stakeholders.stakeholders[requirements.minTrustStakeholderId]
        if (!person || person.trust < requirements.minTrust) {
          const def2 = index.stakeholder.get(requirements.minTrustStakeholderId)
          return fail(`${def2?.name ?? 'That executive'} will not back you on this yet.`)
        }
      }
      if (def.requiresRationale && action.rationaleTagIds.length === 0) {
        return fail('Record why you are taking this decision.')
      }
      if (def.rationaleTagIds && action.rationaleTagIds.some((tagId) => !def.rationaleTagIds!.includes(tagId))) {
        return fail('That is not a reason this decision can be taken for.')
      }

      if (requirements?.budget) spendBudget(state, requirements.budget, def.title)
      if (requirements?.focus) spendFocus(state, requirements.focus)

      // Emergency spend is allowed to exceed the year's allocation — that is
      // what makes it an emergency — but the shortfall is carried rather than
      // absorbed by the floor on `budget.change`. Recorded before the effects
      // apply, while the remaining balance still says what could be met.
      if ((option.budgetTreatment ?? 'discretionary') === 'emergency') {
        const shortfall = round2(Math.max(0, optionBudgetCost(option) - state.resources.budgetRemaining))
        if (shortfall > 0) {
          state.resources.unfundedCommitment = round2(state.resources.unfundedCommitment + shortfall)
          // In the ledger too: it showed the repayments and never the
          // commitments, so the debt rose between them unexplained
          // (baf4cf9 playtest, MJ-11).
          state.history.entries.push({ day: state.currentDay, kind: 'budget', summary: `${def.title}: ${money(shortfall)} committed beyond the allocation; ${money(state.resources.unfundedCommitment)} now owed to finance.` })
          // Reported, as the option says it will be (19 November).
          const cfo = index.stakeholder.get('stk-cfo')
          pushMessage(state, {
            from: cfo ? `${cfo.name}, ${cfo.role}` : 'Finance',
            subject: `Unbudgeted: ${def.title}`,
            body: `${money(shortfall)} of this response goes beyond the cyber allocation. Finance will carry it as unbudgeted spend into next year's plan. I would rather hear about the next one before it is committed.`,
            type: 'executive',
            priority: 'notable',
            relatedNodeIds: [],
          })
        }
      }

      decision.selectedOptionId = option.id
      decision.resolvedDay = state.currentDay
      decision.rationaleTagIds = action.rationaleTagIds
      decision.note = action.note
      state.decisions.openIds = state.decisions.openIds.filter((id) => id !== action.decisionId)
      state.decisions.resolvedIds.push(action.decisionId)

      // A previous incident's review must not become a newer response's choice.
      const liveIncident = typeof decision.incidentId === 'string' && Object.hasOwn(state.incidents.incidents, decision.incidentId)
        ? state.incidents.incidents[decision.incidentId] : undefined
      if (liveIncident) {
        liveIncident.decisionsTaken.push({
          decisionId: action.decisionId,
          optionId: option.id,
          day: state.currentDay,
        })
      }

      for (const assumptionDefId of option.assumptionIds ?? []) {
        const id = recordAssumption(state, { index, rng, source: 'decision' }, assumptionDefId, action.decisionId)
        if (id) decision.assumptionIds.push(id)
      }

      applyEffects(state, effectsAsPaid(state, option), {
        index,
        rng,
        source: `decision:${def.id}`,
        decisionId: action.decisionId,
        linkedScenarioId: decision.scenarioId,
      })
      // "The function closest to breaking" means the one the decision was
      // about, so it is fixed when the choice is made. Resolved forty-five
      // days later, a push-through on engineering cost the SOC a person (AI
      // tablet playtest).
      const pressed = mostPressedFunction(state)
      const pin = (effect: GameEffect): GameEffect =>
        'fn' in effect && effect.fn === 'most-pressed' ? ({ ...effect, fn: pressed } as GameEffect) : effect
      for (const delayed of option.delayedEffects ?? []) {
        state.pendingEffects.push({
          id: `pending-${action.decisionId}-${delayed.dayOffset}`,
          day: scheduledEffectDay(state, delayed, action.decisionId),
          effects: delayed.effects.map(pin),
          note: delayed.note,
          source: `decision:${def.id}`,
          returnGroup: `${state.year ?? 1}:decision:${def.id}`,
        })
      }

      state.history.decisionsLog.push({
        day: state.currentDay,
        decisionId: action.decisionId,
        optionId: option.id,
        rationaleTagIds: action.rationaleTagIds,
      })
      state.history.entries.push({
        day: state.currentDay,
        kind: 'decision',
        summary: `${def.title}: ${option.label}`,
        refs: [action.decisionId],
      })
      // Answering clears the pause it caused.
      state.pauseReasons = state.pauseReasons.filter((r: PauseReason) => r !== 'decision-deadline')
      commit()
      // The option's label alone ("Grant the exceptions") read, a moment after
      // the dialog closed, as an instruction rather than a record of one.
      return { ok: true, message: `Decided: ${def.title} — ${option.label}.` }
    }

    case 'startInvestigation': {
      const def = index.investigation.get(action.investigationId)
      if (!def) return fail('That line of enquiry is not available.')
      if (!def.repeatable) {
        // A stopped enquiry can be commissioned again: "Stop something"
        // left one unrecoverable (46d1019 playtest, MN-83).
        const already = state.team.assignments.some((a) => a.refId === def.id && a.status !== 'abandoned')
        if (already) return fail('That work has already been commissioned.')
      }
      const leader = state.team.leaders[action.leaderId]
      if (!leader) return fail('That leader is not available.')
      if (!canAfford(state, def.capacityPerDay) && !roomForOneEnquiry(state, def.capacityPerDay, def.id)) {
        return fail('That team does not have the capacity. Something else has to give.')
      }
      if (state.resources.focusRemaining < def.focusCost) {
        return fail('You have no attention left this week to direct that work.')
      }
      if (state.resources.budgetRemaining < def.budgetCost) {
        return fail('There is not enough budget for that.')
      }
      spendFocus(state, def.focusCost)
      spendBudget(state, def.budgetCost, `Commissioned ${def.name}`)
      const assignment = startInvestigation(state, index, def, action.leaderId, rng)
      if (!assignment) return fail('That work could not be started.')
      state.history.entries.push({
        day: state.currentDay,
        kind: 'investigation',
        summary: `Commissioned ${def.name} (${index.leader.get(action.leaderId)?.name ?? action.leaderId}).`,
        refs: [assignment.id],
      })
      commit()
      // A hunt commissioned on 21 December promised "around 34 December"
      // (427b290 playtest, MN-49).
      return { ok: true, message: assignment.dueDay > YEAR_LAST_DAY
        ? `${def.name} commissioned. It will not report before the year ends; the result comes after 31 December.`
        : `${def.name} commissioned. Expect a result around ${dateOf(assignment.dueDay)}.` }
    }

    case 'createHypothesis': {
      const template = index.hypothesisTemplate.get(action.templateId)
      if (!template) return fail('That hypothesis template is not available.')
      if (Object.values(state.risks.hypotheses).some((hypothesis) => hypothesis.templateId === template.id && hypothesis.status !== 'rejected')) return fail('That working hypothesis is already recorded. Review it under Risk, Hypotheses.')
      if (state.resources.focusRemaining < 1) return fail('You have no attention left this week.')
      spendFocus(state, 1)
      state.risks.hypothesisCounter += 1
      const id = `hyp-${state.risks.hypothesisCounter}`
      const hypothesis: HypothesisRuntime = {
        id,
        templateId: template.id,
        title: template.title,
        statement: template.statement,
        createdDay: state.currentDay,
        supportingEvidenceIds: [],
        contradictingEvidenceIds: [],
        confidence: 'low',
        status: 'draft',
        note: action.note,
      }
      for (const evidenceId of action.evidenceIds) {
        if (!state.evidence.items[evidenceId]) continue
        const def = index.evidence.get(evidenceId)
        if (!def) continue
        const contradicts = def.tags.some((tag) => template.contradictingTags.includes(tag))
        if (contradicts) hypothesis.contradictingEvidenceIds.push(evidenceId)
        else hypothesis.supportingEvidenceIds.push(evidenceId)
        state.evidence.items[evidenceId]?.linkedHypothesisIds.push(id)
      }
      state.risks.hypotheses[id] = hypothesis
      state.history.entries.push({
        day: state.currentDay,
        kind: 'hypothesis',
        summary: `Formed a hypothesis: ${template.title}`,
        refs: [id],
      })
      commit()
      // A hypothesis is a draft. Two playtesters formed eight between them,
      // raised none, and the board never heard of the one their incident
      // later took.
      return { ok: true, message: 'Hypothesis recorded as a draft. Raise it as a risk scenario, under Risk, Hypotheses, to put it on the register; the board hears of it in a paper.' }
    }

    case 'attachEvidence': {
      const hypothesis = state.risks.hypotheses[action.hypothesisId]
      if (!hypothesis) return fail('That hypothesis no longer exists.')
      if (!state.evidence.items[action.evidenceId]) return fail('You do not hold that evidence.')
      const list =
        action.stance === 'supporting' ? hypothesis.supportingEvidenceIds : hypothesis.contradictingEvidenceIds
      if (!list.includes(action.evidenceId)) list.push(action.evidenceId)
      const other =
        action.stance === 'supporting' ? hypothesis.contradictingEvidenceIds : hypothesis.supportingEvidenceIds
      const index2 = other.indexOf(action.evidenceId)
      if (index2 >= 0) other.splice(index2, 1)
      return { ok: true, message: 'Evidence attached.' }
    }

    case 'detachEvidence': {
      const hypothesis = state.risks.hypotheses[action.hypothesisId]
      if (!hypothesis) return fail('That hypothesis no longer exists.')
      hypothesis.supportingEvidenceIds = hypothesis.supportingEvidenceIds.filter((id) => id !== action.evidenceId)
      hypothesis.contradictingEvidenceIds = hypothesis.contradictingEvidenceIds.filter(
        (id) => id !== action.evidenceId,
      )
      return { ok: true, message: 'Evidence detached.' }
    }

    case 'convertHypothesis': {
      const hypothesis = state.risks.hypotheses[action.hypothesisId]
      if (!hypothesis) return fail('That hypothesis no longer exists.')
      const template = index.hypothesisTemplate.get(hypothesis.templateId)
      if (!template) return fail('That hypothesis template is missing.')
      // The workspace hides the button once a hypothesis is raised, but the
      // rule belongs where it is decided: a second conversion charged
      // attention again, wrote a duplicate "raised from a hypothesis" note and
      // a second history entry, and reopened a scenario the player had since
      // accepted — discarding a recorded rationale without saying so.
      if (hypothesis.status === 'converted') return fail('That hypothesis has already been raised as a risk scenario.')
      if (hypothesis.status === 'rejected') return fail('You set that hypothesis aside.')
      if (hypothesis.supportingEvidenceIds.length === 0) {
        return fail('A risk scenario needs at least one piece of supporting evidence behind it.')
      }
      if (state.resources.focusRemaining < FOCUS_COSTS.deepRiskReview) {
        return fail('Working a hypothesis up into a risk scenario needs more attention than you have left this week.')
      }
      spendFocus(state, FOCUS_COSTS.deepRiskReview)
      hypothesis.status = 'converted'
      hypothesis.linkedScenarioId = template.linkedScenarioId
      applyEffects(state, [{ type: 'risk.open', scenarioId: template.linkedScenarioId }], {
        index,
        rng,
        source: 'hypothesis',
      })
      const scenario = state.risks.scenarios[template.linkedScenarioId]
      if (scenario) {
        scenario.notes.unshift(`Raised from a hypothesis on ${dateOf(state.currentDay)}.`)
        scenario.status = 'open'
      }
      state.history.entries.push({
        day: state.currentDay,
        kind: 'risk-opened',
        summary: `${hypothesis.title} became a formal risk scenario.`,
        refs: [template.linkedScenarioId],
      })
      commit()
      return { ok: true, message: 'The hypothesis is now a formal risk scenario.' }
    }

    case 'rejectHypothesis': {
      const hypothesis = state.risks.hypotheses[action.hypothesisId]
      if (!hypothesis) return fail('That hypothesis no longer exists.')
      hypothesis.status = 'rejected'
      return { ok: true, message: 'Hypothesis set aside.' }
    }

    case 'openRisk': {
      // Raising a named concern takes attention, as working a hypothesis up
      // does (2): it was free and instant beside a confirmed, costed path
      // (427b290 playtest, MN-50; owner, 28 November).
      const existing = state.risks.scenarios[action.scenarioId]
      if (existing && existing.status !== 'emerging') return fail('That risk has already been raised.')
      if (!spendFocus(state, FOCUS_COSTS.escalation)) return fail('Raising a risk takes attention, and none is left this week.')
      applyEffects(state, [{ type: 'risk.open', scenarioId: action.scenarioId }], { index, rng, source: 'player' })
      // Recorded as raising, as a hypothesis raised is: a risk raised from the
      // register on 2 January was still "nothing you did went near it"
      // (5033820 playtest, MJ-06).
      state.history.entries.push({
        day: state.currentDay,
        kind: 'risk-opened',
        summary: `${index.riskScenario.get(action.scenarioId)?.title ?? action.scenarioId} was raised as a risk scenario.`,
        refs: [action.scenarioId],
      })
      commit()
      return { ok: true, message: 'Risk scenario opened.' }
    }

    case 'acceptRisk': {
      const scenario = state.risks.scenarios[action.scenarioId]
      if (!scenario) return fail('That risk scenario is not open.')
      if (action.rationaleTagIds.length === 0) return fail('Record why you are accepting this risk.')
      scenario.status = 'accepted'
      scenario.acceptedUntilDay = state.currentDay + Math.max(30, action.days)
      scenario.nextReviewDay = scenario.acceptedUntilDay
      for (const assumptionDefId of action.assumptionDefIds) {
        const id = recordAssumption(state, { index, rng, source: 'risk-acceptance' }, assumptionDefId, undefined, action.scenarioId)
        if (id && !scenario.assumptionIds.includes(id)) scenario.assumptionIds.push(id)
      }
      const def = index.riskScenario.get(action.scenarioId)
      state.history.entries.push({
        day: state.currentDay,
        kind: 'risk-accepted',
        summary: `Accepted ${def?.title ?? action.scenarioId} for ${action.days} days.`,
        refs: [action.scenarioId, ...action.rationaleTagIds],
      })
      // The owner is told, and remembers.
      remember(state, scenario.ownerStakeholderId, `You accepted ${def?.title ?? 'a risk'} on ${dateOf(state.currentDay)}.`, 'neutral')
      answeredOnRiskScreen(state, action.scenarioId, 'opt-renewal-renew', action.rationaleTagIds)
      commit()
      return { ok: true, message: 'Risk accepted and recorded with its assumptions.' }
    }

    case 'treatRisk': {
      const scenario = state.risks.scenarios[action.scenarioId]
      if (!scenario) return fail('That risk scenario is not open.')
      const programme = state.programmes.programmes[action.programmeId]
      if (!programme) return fail('That programme does not exist.')
      if (programme.status === 'proposed') return fail('Start the programme before pointing a risk at it.')
      scenario.status = 'treated'
      scenario.nextReviewDay = state.currentDay + 60
      scenario.notes.unshift(`Treatment: ${index.programme.get(action.programmeId)?.name ?? action.programmeId}.`)
      answeredOnRiskScreen(state, action.scenarioId, 'opt-renewal-reassess', [])
      return { ok: true, message: 'Risk linked to its treatment programme.' }
    }

    // Telling the board about a live incident (owner, 19 November). Within
    // three days of the response it hears from the CISO first; after that it
    // has already heard elsewhere (src/game/incidents/board.ts).
    case 'briefBoard': {
      const incident = state.incidents.incidents[action.incidentId]
      if (!incident) return fail('That incident is not running.')
      if (!canBriefBoard(incident)) return fail(incident.boardInformedDay !== undefined ? 'The board has already been briefed on this incident.' : 'There is nothing confirmed to brief the board on yet.')
      if (!spendFocus(state, FOCUS_COSTS.escalation)) return fail('You have no attention left this week.')
      incident.boardInformedDay = state.currentDay
      incident.boardBriefingTone = action.tone ?? 'candid'
      const reassuring = incident.boardBriefingTone === 'reassuring'
      const name = index.incidentFamily.get(incident.familyId)?.name.toLowerCase() ?? 'incident'
      const late = !briefedInTime(incident)
      // The reply remembers earlier briefings: three "in hand" briefings in
      // one year drew the same letter three times (576dc10 playtest, MJ-09).
      const earlier = Object.values(state.incidents.incidents).filter((other) => other.id !== incident.id && other.boardInformedDay !== undefined && other.boardInformedDay < state.currentDay)
      const reassuranceFailed = earlier.some((other) => other.boardBriefingTone === 'reassuring' && other.phase === 'closed' && other.consequence >= BOARD_MATERIAL)
      const again = earlier.length > 0
      pushMessage(state, {
        from: BOARD_CHAIR,
        incidentId: incident.id,
        subject: `Briefing received: the ${name}`,
        body: late
          ? again
            ? 'Again the committee heard this from someone else before it heard from you. It has your account now, and asks why the first word keeps coming from elsewhere.'
            : 'The committee has your account now. It would have preferred to hear it from you first. Keep it informed as the response moves.'
          : reassuring
            ? reassuranceFailed
              ? 'The committee has your briefing. The last time it was told an incident was in hand, it was not, so it will ask for the facts behind the reassurance at its next meeting.'
              : again
                ? 'Thank you for coming early again. The committee notes that this is not the first incident this year it has been told is in hand, and will look at them together when the responses are over.'
                : 'Thank you for coming to the committee early. It is glad to hear the incident is in hand, and will hold you to that when the response is over.'
            : again
              ? 'Thank you for coming early again, with what is known and what is not. The committee will hold its questions, and will ask afterwards whether this incident and the last had anything in common.'
              : 'Thank you for coming to the committee early, before the facts are settled. It will hold its questions while the response needs you, and expects to hear when anything material changes.',
        type: 'board',
        priority: 'notable',
        relatedNodeIds: [],
      })
      state.history.entries.push({ day: state.currentDay, kind: 'board-briefing', summary: `Briefed the board on the ${name}.`, refs: [incident.id] })
      commit()
      return { ok: true, message: late ? 'Board briefed, after it had heard elsewhere. The chair’s reply is in your inbox.' : 'Board briefed. The chair’s reply is in your inbox.' }
    }

    case 'escalateRisk': {
      const scenario = state.risks.scenarios[action.scenarioId]
      if (!scenario) return fail('That risk scenario is not open.')
      if (!spendFocus(state, FOCUS_COSTS.escalation)) return fail('You have no attention left this week.')
      const person = state.stakeholders.stakeholders[action.stakeholderId]
      const def = index.riskScenario.get(action.scenarioId)
      const personDef = index.stakeholder.get(action.stakeholderId)
      if (!person || !personDef) return fail('That executive is not available.')

      // Escalating with evidence builds credibility; escalating everything does not.
      const recentEscalations = state.history.entries.filter(
        (e) => e.kind === 'escalation' && state.currentDay - e.day < 60,
      ).length
      const wellFounded = scenario.confidence !== 'limited'
      const delta = wellFounded ? 0.06 - recentEscalations * 0.015 : -0.03 - recentEscalations * 0.01
      applyEffects(
        state,
        [
          { type: 'stakeholder.trust', stakeholderId: action.stakeholderId, delta, reason: `You escalated ${def?.title ?? 'a risk'}.` },
          { type: 'stakeholder.understanding', stakeholderId: action.stakeholderId, delta: 0.04 },
        ],
        { index, rng, source: 'escalation' },
      )
      scenario.ownerStakeholderId = action.stakeholderId
      // Taken to the board's chair, the board has heard it. The flag was read
      // and never set, so "A material risk the board has not heard about"
      // came eleven days after a briefing (73ad569 playtest, MN-32).
      if (action.stakeholderId === 'stk-board') scenario.escalatedToBoard = true
      state.history.entries.push({
        day: state.currentDay,
        kind: 'escalation',
        summary: `Escalated ${def?.title ?? action.scenarioId} to ${personDef.name}.`,
        refs: [action.scenarioId],
      })
      commit()
      return {
        ok: true,
        message: wellFounded
          ? `${personDef.name} takes the ownership seriously.`
          : `${personDef.name} listens, but is unconvinced by how little you can show.`,
      }
    }

    case 'startProgramme': {
      const def = index.programme.get(action.programmeId)
      const programme = state.programmes.programmes[action.programmeId]
      if (!def || !programme) return fail('That programme does not exist.')
      if (programme.status !== 'proposed' && programme.status !== 'paused') {
        return fail('That programme is already under way.')
      }
      const budget = Math.max(0, Math.round(action.budget))
      if (!Number.isFinite(budget) || budget < minimumProgrammeFunding(def.budgetCost)) return fail(`A programme needs at least ${money(minimumProgrammeFunding(def.budgetCost))} to start.`)
      if (state.resources.focusRemaining < FOCUS_COSTS.programmeIntervention) return fail('Standing a programme up takes more attention than you have left this week.')
      if (!spendBudget(state, budget, `Started ${def.name}`)) return fail('There is not enough budget left this year.')
      spendFocus(state, FOCUS_COSTS.programmeIntervention)
      programme.budgetAllocated += budget
      programme.status = 'active'
      programme.startedDay ??= state.currentDay
      programme.sponsorId = action.sponsorId ?? def.preferredSponsorId
      if (programme.sponsorId) {
        remember(state, programme.sponsorId, `You asked them to sponsor ${def.name}.`, 'neutral')
      }
      state.history.entries.push({
        day: state.currentDay,
        kind: 'programme-started',
        summary: `Started ${def.name} with ${money(budget)}.`,
        refs: [def.id],
      })
      commit()
      return { ok: true, message: `${def.name} is under way.` }
    }

    case 'setProgrammeStatus': {
      const programme = state.programmes.programmes[action.programmeId]
      const def = index.programme.get(action.programmeId)
      if (!programme || !def) return fail('That programme does not exist.')
      if (!['active', 'at-risk', 'paused'].includes(programme.status)) return fail('Only a funded programme under way can be paused or resumed.')
      programme.status = action.status
      state.history.entries.push({
        day: state.currentDay,
        kind: 'programme-status',
        summary: `${def.name} ${action.status === 'paused' ? 'paused' : 'resumed'}.`,
        refs: [def.id],
      })
      // Pausing frees the people it was holding; resuming takes them back.
      commit()
      return { ok: true, message: action.status === 'paused' ? `${def.name} paused.` : `${def.name} resumed.` }
    }

    case 'accelerateProgramme': {
      const programme = state.programmes.programmes[action.programmeId]
      const def = index.programme.get(action.programmeId)
      if (!programme || !def) return fail('That programme does not exist.')
      if (programme.status !== 'active' && programme.status !== 'at-risk') {
        return fail('Only a live programme can be accelerated.')
      }
      // Once: a second press spent £175k more for nothing, the pace being a
      // flag (5033820 playtest, MJ-27).
      if (programme.accelerated) return fail('This programme is already accelerated.')
      if (!Number.isFinite(action.budget) || action.budget < programmeAccelerationCost(def.budgetCost)) return fail('Acceleration needs the quoted additional funding.')
      if (state.resources.focusRemaining < FOCUS_COSTS.programmeIntervention) return fail('You have no attention left this week to push that programme.')
      if (!spendBudget(state, action.budget, `Accelerated ${def.name}`)) return fail('There is not enough budget left this year.')
      spendFocus(state, FOCUS_COSTS.programmeIntervention)
      programme.budgetAllocated += action.budget
      programme.accelerated = true
      // Pushing delivery teams harder has a cost elsewhere.
      applyEffects(
        state,
        [
          { type: 'team.morale', delta: -0.03 },
          { type: 'operationalTolerance', delta: -0.04 },
        ],
        { index, rng, source: 'acceleration' },
      )
      commit()
      return { ok: true, message: `${def.name} accelerated. The delivery teams have noticed.` }
    }

    case 'resolveProgrammeBlocker': {
      const programme = state.programmes.programmes[action.programmeId]
      const def = index.programme.get(action.programmeId)
      if (!programme || !def) return fail('That programme does not exist.')
      const blockerDef = def.blockers.find((b) => b.id === action.blockerId)
      const active = programme.blockers.find((b) => b.id === action.blockerId && !b.resolved)
      if (!blockerDef || !active) return fail('That blocker is not active.')
      // Working round a priced blocker costs no money and gives up the last
      // stage instead: Identity sat at 99% to December behind a £120k shim
      // with £110k left (owner, 25 November: design issue G).
      if (action.descope) {
        if (!(blockerDef.resolution.budget && blockerDef.resolution.budget > 0)) return fail('Only a blocker with a price can be worked around this way.')
        applyEffects(state, [{ type: 'programme.resolveBlocker', programmeId: def.id, blockerId: action.blockerId, descope: true }], { index, rng, source: 'blocker' })
        commit()
        return { ok: true, message: `${def.name} goes on without it. It can finish, but its last stage will not be delivered.` }
      }
      if (blockerDef.resolution.focus && state.resources.focusRemaining < blockerDef.resolution.focus) return fail('Clearing that blocker needs attention you do not have this week.')
      if (blockerDef.resolution.budget && !spendBudget(state, blockerDef.resolution.budget, `Resolved ${blockerDef.name} for ${def.name}`)) {
        return fail('There is not enough budget to clear that blocker.')
      }
      if (blockerDef.resolution.focus && !spendFocus(state, blockerDef.resolution.focus)) {
        return fail('Clearing that blocker needs attention you do not have this week.')
      }
      applyEffects(state, [{ type: 'programme.resolveBlocker', programmeId: def.id, blockerId: action.blockerId }], {
        index,
        rng,
        source: 'blocker',
      })
      if (blockerDef.resolution.stakeholderId) {
        remember(state, blockerDef.resolution.stakeholderId, `You asked them to unblock ${def.name}.`, 'neutral')
        applyEffects(
          state,
          [{ type: 'stakeholder.trust', stakeholderId: blockerDef.resolution.stakeholderId, delta: -0.02 }],
          { index, rng, source: 'blocker' },
        )
      }
      commit()
      return { ok: true, message: blockerDef.resolution.description }
    }

    case 'meetStakeholder': {
      const person = state.stakeholders.stakeholders[action.stakeholderId]
      const def = index.stakeholder.get(action.stakeholderId)
      if (!person || !def) return fail('That executive is not available.')
      if (!spendFocus(state, FOCUS_COSTS.executiveIntervention)) {
        return fail('You have no attention left this week.')
      }
      const effects: GameEffect[] = []
      // Pressing works when trust is already there and costs you when it is not.
      const receptive = person.trust > 0.55
      const account = meetingAccount(state, index, def.id, action.approach, receptive)
      switch (action.approach) {
        case 'listen':
          effects.push({ type: 'stakeholder.trust', stakeholderId: def.id, delta: 0.05, reason: account.memory })
          break
        case 'brief':
          effects.push(
            { type: 'stakeholder.trust', stakeholderId: def.id, delta: 0.03, reason: account.memory },
            { type: 'stakeholder.understanding', stakeholderId: def.id, delta: 0.07 },
          )
          break
        default:
          effects.push({ type: 'stakeholder.trust', stakeholderId: def.id, delta: receptive ? 0.02 : -0.06, reason: account.memory })
          effects.push({ type: 'operationalTolerance', delta: receptive ? 0.03 : -0.03 })
          break
      }
      applyEffects(state, effects, { index, rng, source: 'meeting' })
      state.history.entries.push({
        day: state.currentDay,
        kind: 'meeting',
        summary: `Met ${def.name} (${action.approach}).`,
        refs: [def.id],
      })
      // What was said, kept where the player can find it again. It came only
      // as a toast, and a toast is gone before the next screen.
      pushMessage(state, {
        from: `${def.name}, ${def.role}`,
        subject: `Your meeting with ${def.name}`,
        body: account.message,
        type: def.id === 'stk-board' ? 'board' : 'executive',
        priority: 'routine',
        relatedNodeIds: [],
      }).read = true
      commit()
      return { ok: true, message: account.message }
    }

    case 'hire': {
      const fn = state.team.functions[action.fn]
      if (!fn) return fail('That function does not exist.')
      if (fn.vacancies <= 0) return fail('There is no open vacancy in that team.')
      const incoming = state.pendingEffects.flatMap((entry) => entry.effects).filter((effect) => effect.type === 'team.vacancyFilled' && effect.fn === action.fn).length
      if (incoming >= fn.vacancies) return fail('Recruitment already covers the remaining vacancies in that team.')
      const cost = HIRE_COST
      if (!spendBudget(state, cost, `Recruitment for ${functionName(action.fn)}`)) return fail('There is not enough budget to recruit.')
      state.pendingEffects.push({
        id: `hire-${action.fn}-${state.currentDay}`,
        day: state.currentDay + 60,
        effects: [
          { type: 'team.vacancyFilled', fn: action.fn },
          { type: 'team.morale', fn: action.fn, delta: 0.06 },
        ],
        note: `A new hire has joined the ${functionName(action.fn)} team.`,
        source: 'hiring',
      })
      commit()
      return { ok: true, message: 'Recruitment is under way. Expect about two months.' }
    }

    case 'markRead': {
      const message = state.inbox.messages.find((m) => m.id === action.messageId)
      if (message) message.read = true
      return { ok: true, message: '' }
    }

    // "Needs review" had no action behind it from May to December (AI tablet
    // playtest). Reviewing at your desk can only reaffirm: what breaks is
    // flagged as it breaks, and what was never true waits for an enquiry that
    // tests it, which the reply says.
    case 'reaffirmAssumption': {
      const assumption = state.assumptions.assumptions[action.assumptionId]
      if (!assumption || assumption.status === 'invalidated') return fail('That assumption is not under review.')
      if (!spendFocus(state, FOCUS_COSTS.escalation)) return fail('You have no attention left this week.')
      assumption.status = 'valid'
      assumption.reviewedDay = state.currentDay
      assumption.nextReviewDay = state.currentDay + 60
      commit()
      return {
        ok: true,
        message: 'Reaffirmed. Nothing you can see says otherwise; an enquiry that tests it is what would.',
      }
    }

    case 'markEvidenceRead': {
      const item = state.evidence.items[action.evidenceId]
      if (item) item.read = true
      return { ok: true, message: '' }
    }

    case 'completeQuarterReview': {
      // Only the paper that is pending. A second submission of the same
      // quarter (a double press, or the omission warning's own button) was
      // recorded again: the committee's reply came twice in the inbox and the
      // Board history, and the attention was spent twice (practitioner and
      // 15-run replay playtests, November).
      if (state.reviews.pendingQuarter !== action.quarter) return fail(`The Q${action.quarter} paper is not awaiting submission.`)
      if (!spendFocus(state, FOCUS_COSTS.boardPreparation)) {
        return fail('Board preparation takes attention you do not have this week.')
      }
      const review = buildQuarterReview(state, index, {
        quarter: action.quarter,
        topics: action.topics,
        recommendations: action.recommendations,
        communicateUncertainty: action.communicateUncertainty,
      })
      state.reviews.quarters.push(review)
      state.reviews.pendingQuarter = undefined
      applyEffects(state, review.effects, { index, rng, source: 'board' })
      // The committee's reading of the paper, kept. It came only as a toast,
      // gone in a moment: the one lesson the first quarter's board gives, and
      // a playtester who looked away lost it (AI panel, 2026-10-09).
      pushMessage(state, {
        // The reading speaks of "the chair" and "the board"; from the chair
        // himself it read as him writing about himself.
        from: 'Board Risk Committee',
        subject: `The committee on your Q${action.quarter} paper`,
        body: review.boardReaction,
        type: 'board',
        priority: 'notable',
        relatedNodeIds: [],
      })
      state.pauseReasons = state.pauseReasons.filter((r: PauseReason) => r !== 'quarter-end')
      commit()
      // The reply itself is in the inbox; the notification only says where.
      // Carrying the reply too, it sat over the inbox showing the same words,
      // and testers reported the committee answering twice (535a241 playtest).
      return { ok: true, message: `Q${action.quarter} paper submitted. The committee's reply is in your inbox.` }
    }

    case 'dismissPattern': {
      const dismissed = (state.risks.dismissedPatternIds ??= [])
      if (!dismissed.includes(action.templateId)) dismissed.push(action.templateId)
      return { ok: true, message: 'Noted. That one will not be raised again.' }
    }

    case 'dismissTutorial': {
      if (!state.tutorial.dismissed.includes(action.id)) state.tutorial.dismissed.push(action.id)
      return { ok: true, message: '' }
    }

    case 'finishCampaign': {
      // Closes the year. The review is written by `finishYear`
      // (src/game/debrief/review.ts), which loads with the review screen.
      state.finished = true
      return { ok: true, message: `Your ${yearWord(state.year)} year is complete.` }
    }

    default: {
      const exhaustive: never = action
      void exhaustive
      return fail('Unknown action.')
    }
  }
}

/** Convenience wrapper used by headless simulations and tests. */
export function runDays(state: GameState, index: ContentIndex, days: number): TickResult[] {
  const results: TickResult[] = []
  for (let i = 0; i < days; i += 1) {
    if (state.currentDay >= CAMPAIGN_DAYS) break
    results.push(tickDay(state, index))
  }
  return results
}

export function residualExposureAverage(state: GameState): number {
  const values = Object.values(state.risks.scenarios)
    .map((s) => s.lastAssessed?.residual)
    .filter((v): v is number => typeof v === 'number')
  if (values.length === 0) return 0
  return clamp01(values.reduce((sum, v) => sum + v, 0) / values.length)
}

/**
 * An acceptance that has run out can be answered on the Risk screen as well
 * as by its decision. A player who re-accepted there was later told the
 * decision had lapsed to "Let it sit on the open register", which also undid
 * the acceptance (second-year AI playtest). What they did on the Risk screen
 * is recorded as their answer, and the decision closes.
 */
function answeredOnRiskScreen(state: GameState, scenarioId: string, optionId: string, rationaleTagIds: string[]): void {
  for (const id of [...state.decisions.openIds]) {
    const decision = state.decisions.decisions[id]
    if (!decision || decision.defId !== 'dec-acceptance-renewal' || decision.scenarioId !== scenarioId) continue
    decision.selectedOptionId = optionId
    decision.resolvedDay = state.currentDay
    decision.rationaleTagIds = rationaleTagIds
    decision.note = 'Answered on the Risk screen.'
    state.decisions.openIds = state.decisions.openIds.filter((open) => open !== id)
    state.decisions.resolvedIds.push(id)
    state.history.decisionsLog.push({ day: state.currentDay, decisionId: id, optionId, rationaleTagIds })
  }
}

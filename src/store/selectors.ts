import { PAID_BLOCKER_HOLD } from '@/game/programmes/progression'
import { RESPONSE_DONE } from '@/game/incidents/thresholds'
import { briefingOwed, canBriefBoard, lastBriefingDay } from '@/game/incidents/board'
import { unreadUpdateCount } from '@/game/inbox/messages'
import { programmeDeliveryPercent } from '@/game/programmes/reporting'
import { discoveryCounts } from '@/game/knowledge/discovery'
import { boardPaperCounts } from '@/game/debrief/papers'
/**
 * Derived, player-facing views of the game state (plan §40).
 *
 * Simulation truth and UI formatting are kept apart: selectors convert internal
 * numbers into the bands, labels and orderings the screens render, and they
 * never leak a value the player should not see.
 */
import { messageReturnKind, type MessageReturnKind } from '@/game/inbox/returns'
import type {
  AssignmentState,
  ContentIndex,
  CyberFunction,
  EvidenceDef,
  GameState,
  PauseReason,
  HypothesisTemplateDef,
  InboxMessage,
  RiskBand,
} from '@/game/types'
import { CYBER_FUNCTIONS, DAYS_PER_QUARTER, clamp01, money } from '@/game/types'
import { consequenceBand, describeChange, exposureBand, residualBand } from '@/game/risk/bands'
import type { IconName } from '@/components/ui/icons'
import { imposedTake, optionBudgetCost } from '@/game/decisions/cost'
import { evaluateCondition } from '@/game/events/conditions'
import { knownContradiction } from '@/game/assumptions/validation'
import { DIFFICULTY_PROFILES } from '@/game/engine/setup'
import { calculateControlEffectiveness, controlBand } from '@/game/controls/effectiveness'
import { capacityBand, nextFunctionMorale, functionName, functionStrain, functionTitle, hiringUnderWay, moraleLabel, teamStrain } from '@/game/team/capacity'
import { boardConfidenceLabel, relationshipBand } from '@/game/stakeholders/relationships'
import { deliveryConfidence, deliveryConfidenceLabel } from '@/game/programmes/progression'
import { plural, statusLabel } from '@/lib/formatting/labels'
import { unexaminedMaterial } from '@/game/knowledge/discovery'
import { renderDecisionText } from '@/game/decisions/describe'
import { formatGameDate, yearWord } from '@/game/time'

export { formatGameDate }

export function currentQuarter(day: number): number {
  return Math.min(4, Math.floor(day / DAYS_PER_QUARTER) + 1)
}

export interface VisibleRisk {
  id: string
  title: string
  /** The hypothesis title it was raised under, when that differs (46d1019 playtest, MN-09). */
  raisedAs?: string
  statement: string
  status: string
  band: RiskBand
  exposureBand: RiskBand
  consequenceBand: RiskBand
  confidence: 'limited' | 'moderate' | 'strong'
  ownerName: string
  ownerRole: string
  reviewDue: boolean
  daysUntilReview: number
  affectedServices: string[]
  treatmentProgrammeIds: string[]
  assumptionIds: string[]
  hasInvalidatedAssumption: boolean
  /**
   * Whether the player has ever assessed this scenario. Missing assessments
   * used to default to 0 and come out of `residualBand` as `low`, so "we have not
   * looked at this" and "we looked, and it is fine" were the same row. The
   * bands below are only meaningful when this is true.
   */
  assessed: boolean
  /**
   * Which way the residual has moved since the scenario was first assessed, in
   * words. The game had `describeChange` and never showed it, so a player whose
   * programme helped a risk saw nothing: a finished programme moves its best
   * risk by about a third of a band. Measured over 80 seeds, an idle year's
   * risks read worsening 69% of the time and a finished recovery programme's
   * read improving or better 48%, which is the feedback the loop was missing.
   * Absent for the first fortnight, when every risk would read unchanged.
   */
  trend?: string
}

/** How long a risk has to have been watched before its movement means anything. */
export const TREND_AFTER_DAYS = 14

export function visibleRisks(state: GameState, index: ContentIndex): VisibleRisk[] {
  const out: VisibleRisk[] = []
  for (const runtime of Object.values(state.risks.scenarios)) {
    const def = index.riskScenario.get(runtime.id)
    if (!def) continue
    const assessed = runtime.lastAssessed
    const owner = index.stakeholder.get(runtime.ownerStakeholderId)
    const hasInvalidatedAssumption = runtime.assumptionIds.some(
      (id) => state.assumptions.assumptions[id]?.status === 'invalidated',
    )
    const raisedAs = Object.values(state.risks.hypotheses).find((hypothesis) => hypothesis.status === 'converted' && hypothesis.linkedScenarioId === runtime.id && hypothesis.title !== def.title)?.title
    out.push({
      id: runtime.id,
      title: def.title,
      raisedAs,
      statement: def.statement,
      status: runtime.status,
      band: residualBand(assessed?.residual ?? 0),
      exposureBand: exposureBand(assessed?.exposure ?? 0),
      consequenceBand: consequenceBand(assessed?.consequence ?? 0),
      confidence: runtime.confidence,
      ownerName: owner?.name ?? 'Unassigned',
      ownerRole: owner?.shortRole ?? '',
      reviewDue: state.currentDay >= runtime.nextReviewDay,
      daysUntilReview: runtime.nextReviewDay - state.currentDay,
      affectedServices: def.affectedServiceIds
        .map((serviceId) => index.service.get(serviceId)?.name)
        .filter((name): name is string => Boolean(name)),
      treatmentProgrammeIds: def.treatmentProgrammeIds,
      assumptionIds: runtime.assumptionIds,
      hasInvalidatedAssumption,
      assessed: Boolean(assessed),
      trend:
        assessed && runtime.firstAssessed && assessed.day - runtime.firstAssessed.day >= TREND_AFTER_DAYS
          ? describeChange(runtime.firstAssessed.residual, assessed.residual)
          : undefined,
    })
  }
  const order: Record<string, number> = { severe: 0, high: 1, elevated: 2, moderate: 3, low: 4 }
  // Within a band, the list is ordered by the assessment itself. The bands
  // are the words the player sees; the order is not a number and shows none,
  // but it is the one thing that separates ten "moderate" rows. Measured over
  // 20 campaigns per mode, 86% of the rows a player ever sees read moderate,
  // and sorted by band alone the list fell into content order — the scenario
  // the annual review then grades their prioritisation against was first in
  // the list in 1 to 4 campaigns of 20, whatever they did.
  const residualOf = (risk: VisibleRisk): number => state.risks.scenarios[risk.id]?.lastAssessed?.residual ?? 0
  // Unassessed last, but never folded in among the low ones: an absence of
  // evidence is not a low rating, and sorting it as one buries the thing the
  // player most needs to go and look at.
  return out.sort((a, b) => {
    if (a.assessed !== b.assessed) return a.assessed ? -1 : 1
    return (order[a.band] ?? 5) - (order[b.band] ?? 5) || residualOf(b) - residualOf(a)
  })
}

/**
 * What belongs in front of the player.
 *
 * Accepting a risk changes the decision record; it does not reduce the
 * exposure. Filtering `accepted` out meant a material risk vanished from "your
 * top concerns" precisely because the player had taken responsibility for it —
 * teaching that acceptance is a way to make something go away, which is the
 * opposite of the lesson. Accepted risks stay, and the view marks them as
 * carried rather than handled. Only closed ones drop off.
 */
export function topConcerns(state: GameState, index: ContentIndex, limit = 3): VisibleRisk[] {
  return visibleRisks(state, index)
    .filter((risk) => risk.status !== 'closed')
    .slice(0, limit)
}

export interface OpenDecisionView {
  id: string
  defId: string
  responseContext?: string
  title: string
  description: string
  context: string
  teaches?: string
  requiresRationale: boolean
  /** The reasons offered for this decision; undefined means the whole vocabulary. */
  rationaleTagIds?: string[]
  daysRemaining?: number
  urgent: boolean
  options: {
    id: string
    label: string
    description: string
    visibleKnownEffects: string[]
    /** What taking this option assumes, recorded with it when it is chosen. */
    assumes: string[]
    /** Of those, any that what the player has already found contradicts, with why. */
    assumesContradicted: string[]
    programmeCommitment?: { programmeId: string; reviewAfterDays: number }
    budgetCost?: number
    /** Attention the option spends this week, from its requirements. */
    focusCost?: number
    exceedsBudget: boolean
    /** An imposed cut the year cannot cover in full: what it will actually take. */
    takesOnly?: number
    affordable: boolean
    blockedReason?: string
  }[]
}

export function openDecisions(state: GameState, index: ContentIndex): OpenDecisionView[] {
  const views: OpenDecisionView[] = []
  for (const id of state.decisions.openIds) {
      const runtime = state.decisions.decisions[id]
      if (!runtime) continue
      const def = index.decision.get(runtime.defId)
      if (!def) continue
      const daysRemaining = runtime.deadlineDay === undefined ? undefined : runtime.deadlineDay - state.currentDay
      views.push({
        id,
        defId: def.id,
        responseContext: runtime.incidentId && state.incidents.incidents[runtime.incidentId] ? `Response to ${index.incidentFamily.get(state.incidents.incidents[runtime.incidentId]!.familyId)?.name ?? 'an incident'} beginning ${formatGameDate(state.incidents.incidents[runtime.incidentId]!.startedDay).label}` : undefined,
        title: def.title,
        description: renderDecisionText(def.description, state, index, runtime),
        context: renderDecisionText(def.context, state, index, runtime),
        teaches: DIFFICULTY_PROFILES[state.difficulty].showsDecisionCoaching ? def.teaches : undefined,
        requiresRationale: def.requiresRationale,
        rationaleTagIds: def.rationaleTagIds,
        daysRemaining,
        urgent: daysRemaining !== undefined && daysRemaining <= 2,
        options: def.options.map((option) => {
          const requirements = option.requirements
          // What it costs, derived from the option's own effects so the card
          // cannot disagree with what gets spent. A known price belongs on the
          // card: the uncertainty in this game is what an option will do, never
          // what the organisation already knows it charges.
          const budgetCost = optionBudgetCost(option)
          const treatment = option.budgetTreatment ?? 'discretionary'
          let blockedReason: string | undefined
          if (treatment === 'discretionary' && budgetCost > 0 && state.resources.budgetRemaining < budgetCost) {
            // "(£90k)" read as what was left, to a playtester with £50k left.
            // Only emergency incident spend may go past the allocation; saying
            // so answers "why could the ransom response overspend and this
            // not?" (playtest matrices, November).
            blockedReason = `Costs ${money(budgetCost)}, more than the ${money(Math.max(0, state.resources.budgetRemaining))} left this year. Only emergency incident spend can go past the allocation`
          } else if (requirements?.budget && state.resources.budgetRemaining < requirements.budget) {
            blockedReason = 'Not enough budget remains this year'
          } else if (requirements?.condition && !evaluateCondition(state, index, requirements.condition)) {
            blockedReason = requirements.conditionUnmet ?? 'Not open to you as the year stands'
          } else if (requirements?.focus && state.resources.focusRemaining < requirements.focus) {
            blockedReason = 'This takes attention, and none is left this week'
          } else if (requirements?.minTrustStakeholderId && requirements.minTrust !== undefined) {
            const person = state.stakeholders.stakeholders[requirements.minTrustStakeholderId]
            if (!person || person.trust < requirements.minTrust) {
              blockedReason = `${index.stakeholder.get(requirements.minTrustStakeholderId)?.name ?? 'That executive'} will not back this yet`
            }
          }
          return {
            id: option.id,
            label: option.label,
            description: renderDecisionText(option.description, state, index, runtime),
            // Every delay the option imposes is said, with its length: "20 days:
            // your decision on 'Finance asks for the cyber budget back'" came
            // after a refusal whose card mentioned none (57c9605 playtest, MJ-16).
            visibleKnownEffects: [
              ...option.visibleKnownEffects.map((text) => renderDecisionText(text, state, index, runtime)),
              ...[...option.immediateEffects, ...(option.delayedEffects ?? []).flatMap((delayed) => delayed.effects)]
                .flatMap((effect) => (effect.type === 'objective.delay' && index.objective.get(effect.objectiveId) ? [`${index.objective.get(effect.objectiveId)!.name} waits ${effect.days} days`] : [])),
            ],
            // An assumption the game records with a choice is shown on the
            // choice: a playtester read "an assumption you recorded" about one
            // they had never seen (427b290 playtest, MJ-30).
            assumes: (option.assumptionIds ?? []).flatMap((assumptionId) => index.assumption.get(assumptionId)?.statement ?? []),
            assumesContradicted: (option.assumptionIds ?? []).flatMap((assumptionId) => knownContradiction(state, index, assumptionId) ?? []),
            programmeCommitment: option.programmeCommitment,
            budgetCost: budgetCost > 0 ? budgetCost : undefined,
            focusCost: requirements?.focus || undefined,
            // Emergency spend is the one thing the year will let you commit
            // without the money, so the card says so before it is taken.
            exceedsBudget: budgetCost > 0 && treatment === 'emergency' && state.resources.budgetRemaining < budgetCost,
            takesOnly:
              treatment === 'imposed' && budgetCost > 0 && state.resources.budgetRemaining < budgetCost
                ? imposedTake(state, option)
                : undefined,
            affordable: !blockedReason,
            blockedReason,
          }
        }),
      })
  }
  return views.sort((a, b) => (a.daysRemaining ?? 99) - (b.daysRemaining ?? 99))
}

export interface EvidenceView {
  id: string
  title: string
  description: string
  source: string
  sourceLabel: string
  confidence: 'low' | 'medium' | 'high'
  day: number
  read: boolean
  tags: string[]
  affectedNames: string[]
  linkedHypothesisIds: string[]
}

export function evidenceList(state: GameState, index: ContentIndex): EvidenceView[] {
  const views: EvidenceView[] = []
  for (const id of state.evidence.order) {
      const runtime = state.evidence.items[id]
      const def = index.evidence.get(id)
      if (!runtime || !def) continue
      views.push({
        id,
        title: def.title,
        description: def.description,
        source: def.sourceType,
        sourceLabel: runtime.sourceLabel,
        confidence: def.confidence,
        day: runtime.discoveredDay,
        read: runtime.read,
        tags: def.tags,
        affectedNames: def.affectedNodeIds
          .map((nodeId) => index.node.get(nodeId)?.name)
          .filter((name): name is string => Boolean(name)),
        linkedHypothesisIds: runtime.linkedHypothesisIds,
      })
  }
  return views
}

export interface DiscoveredNodeView {
  id: string
  name: string
  type: string
  description: string
  criticality: string
  confidence: number
  /** True when the player established this themselves rather than inheriting it. */
  verified: boolean
  dependencies: { id: string; name: string; type: string; relationship: string; confidence: number }[]
  dependents: { id: string; name: string; relationship: string }[]
  controls: { id: string; name: string; band: string }[]
  serviceHealth?: number
  onKnownAttackPath: boolean
}

export function discoveredNodes(state: GameState, index: ContentIndex): DiscoveredNodeView[] {
  const pathNodeIds = new Set<string>()
  for (const scenario of Object.values(state.risks.scenarios)) {
    // Only scenarios the player has actually worked up reveal their attack
    // paths. An inherited "emerging" entry is a hint, not an understanding.
    if (scenario.status === 'closed' || scenario.status === 'emerging') continue
    const def = index.riskScenario.get(scenario.id)
    for (const pathId of def?.attackPathIds ?? []) {
      for (const step of index.attackPath.get(pathId)?.steps ?? []) pathNodeIds.add(step.nodeId)
    }
  }

  const out: DiscoveredNodeView[] = []
  for (const def of index.content.nodes) {
    const runtime = state.organisation.nodes[def.id]
    if (!runtime?.exists || !runtime.discovered) continue

    const dependencies = (index.outgoing.get(def.id) ?? [])
      .filter((edge) => state.organisation.edges[edge.id]?.exists && state.organisation.edges[edge.id]?.discovered)
      .map((edge) => ({
        id: edge.to,
        name: index.node.get(edge.to)?.name ?? edge.to,
        type: index.node.get(edge.to)?.type ?? 'application',
        relationship: edge.type.replace(/_/g, ' '),
        confidence: state.organisation.edges[edge.id]?.discoveryConfidence ?? 0,
      }))
    const dependents = (index.incoming.get(def.id) ?? [])
      .filter((edge) => state.organisation.edges[edge.id]?.exists && state.organisation.edges[edge.id]?.discovered)
      .map((edge) => ({
        id: edge.from,
        name: index.node.get(edge.from)?.name ?? edge.from,
        relationship: edge.type.replace(/_/g, ' '),
      }))
    const controls = index.content.controls
      .filter((control) => control.targetNodeIds.includes(def.id))
      .map((control) => {
        const runtimeControl = state.controls.controls[control.id]
        // The player sees what they believe, not the hidden truth.
        const believed = runtimeControl?.believed
        const value = believed
          ? calculateControlEffectiveness({ ...runtimeControl!, ...believed })
          : 0
        return { id: control.id, name: control.shortName, band: controlBand(value) }
      })
    const service = index.content.services.find((s) => s.nodeId === def.id)

    out.push({
      id: def.id,
      name: def.name,
      type: def.type,
      description: def.description,
      criticality: def.criticality,
      confidence: runtime.discoveryConfidence,
      verified: runtime.verified ?? false,
      dependencies,
      dependents,
      controls,
      serviceHealth: service ? state.business.serviceHealth[def.id] : undefined,
      onKnownAttackPath: pathNodeIds.has(def.id),
    })
  }
  return out
}

export function undiscoveredCount(state: GameState): { nodes: number; edges: number } {
  const counts = discoveryCounts(state)
  return { nodes: counts.systems.remaining, edges: counts.dependencies.remaining }
}

export interface ProgrammeView {
  id: string
  /** Already accelerated this year; a programme is accelerated once. */
  accelerated?: boolean
  /** Finished without its last stage, after a blocker was worked around. */
  descoped?: boolean
  name: string
  shortName: string
  description: string
  rationale: string
  status: string
  /** Delivered in an earlier year of the campaign. */
  finishedEarlier: boolean
  progressPercent: number
  budgetCost: number
  budgetAllocated: number
  sponsorName?: string
  staffingLabel: string
  confidenceLabel: string
  blockers: { id: string; name: string; description: string; resolution: string; budget?: number; focus?: number; progressNote: string }[]
  latestBlockerNote?: string
  milestones: { id: string; name: string; description: string; complete: boolean }[]
  controlImpact: string[]
  capacityDemand: { fn: string; days: number }[]
  durationDays: number
}

export function programmeViews(state: GameState, index: ContentIndex): ProgrammeView[] {
  return index.content.programmes.map((def) => {
    const runtime = state.programmes.programmes[def.id]!
    const activeBlockers = runtime.blockers.filter((blocker) => !blocker.resolved)
    return {
      id: def.id,
      accelerated: runtime.accelerated === true,
      descoped: runtime.descoped === true,
      name: def.name,
      shortName: def.shortName,
      description: def.description,
      rationale: def.rationale,
      status: runtime.status,
      finishedEarlier: runtime.status === 'complete' && (runtime.completedDay ?? 0) < 0,
      progressPercent: programmeDeliveryPercent(runtime),
      budgetCost: def.budgetCost,
      budgetAllocated: runtime.budgetAllocated,
      sponsorName: runtime.sponsorId ? index.stakeholder.get(runtime.sponsorId)?.name : undefined,
      staffingLabel:
        runtime.status === 'proposed'
          ? 'Not started'
          : runtime.staffing > 0.85
            ? 'Fully staffed'
            : runtime.staffing > 0.5
              ? 'Partly staffed'
              : 'Starved of people',
      confidenceLabel: deliveryConfidenceLabel(deliveryConfidence(runtime, index, state.currentDay)),
      latestBlockerNote: state.history.entries.findLast((entry) => entry.kind === 'programme-blocker' && entry.refs?.includes(def.id))?.summary,
      blockers: activeBlockers.map((blocker) => {
        const blockerDef = def.blockers.find((b) => b.id === blocker.id)
        return {
          id: blocker.id,
          name: blockerDef?.name ?? blocker.id,
          description: blockerDef?.description ?? '',
          resolution: blockerDef?.resolution.label ?? 'Resolve',
          budget: blockerDef?.resolution.budget,
          focus: blockerDef?.resolution.focus,
          progressNote: !blockerDef ? 'The delivery impact of this constraint is not recorded.' : blockerDef.progressMultiplier === 0 ? 'This constraint stops delivery until resolved.' : (blockerDef.resolution.budget ?? 0) > 0 ? (runtime.progress > PAID_BLOCKER_HOLD
                  // Arriving past the hold, it holds where it found the
                  // programme: "cannot pass 90%" sat over 99% (73ad569 playtest, MJ-22).
                  ? 'This constraint stops the programme finishing, or reaching its last milestone, until it is paid for.'
                  : `This constraint slows delivery, and the programme cannot finish, or reach its last milestone, past ${Math.round(PAID_BLOCKER_HOLD * 100)}% until it is paid for.`) : 'This constraint slows delivery. Other work continues, so the programme may still finish without buying this separate fix.',
        }
      }),
      milestones: def.milestones.map((milestone) => ({
        id: milestone.id,
        name: milestone.name,
        description: milestone.description,
        complete: runtime.completedMilestoneIds.includes(milestone.id),
      })),
      controlImpact: Array.from(
        new Set(
          def.milestones.flatMap((milestone) =>
            milestone.controlEffects.map((effect) => index.control.get(effect.controlId)?.shortName ?? effect.controlId),
          ),
        ),
      ),
      capacityDemand: Object.entries(def.capacityDemand).map(([fn, days]) => ({ fn, days: days ?? 0 })),
      durationDays: def.durationDays,
    }
  })
}

export interface TeamView {
  functions: {
    fn: string
    label: string
    capacity: number
    committed: number
    band: string
    moraleLabel: string
    vacancies: number
    hiring: boolean
    incoming: number
    arrivingDays: number[]
    workload: string[]
    recoveryNote: string
    capacityChange?: string
  }[]
  leaders: {
    id: string
    name: string
    role: string
    strengths: string[]
    weaknesses: string[]
    workloadLabel: string
    moraleLabel: string
    reliabilityLabel: string
    running: number
    completed: number
    late: number
  }[]
  assignments: (AssignmentState & { leaderName: string; daysRemaining: number })[]
  strainBand: string
  /** The worst function's morale in words, when it is below holding up. */
  healthNote?: string
  /** The same, as a clause for a sentence: "engineering is burning out". */
  healthClause?: string
}

const FUNCTION_LABELS: Record<string, string> = {
  soc: 'SOC and detection',
  engineering: 'Security engineering',
  architecture: 'Security architecture',
  grc: 'Cyber risk and governance',
  iam: 'Identity and access',
  'incident-response': 'Incident response',
}

export function teamView(state: GameState, index: ContentIndex): TeamView {
  return {
    functions: CYBER_FUNCTIONS.map((fn) => {
      const runtime = state.team.functions[fn]!
      return {
        fn,
        label: FUNCTION_LABELS[fn] ?? fn,
        capacity: runtime.capacity,
        committed: runtime.committed,
        band: capacityBand(functionStrain(state, fn)),
        moraleLabel:
          runtime.morale < 0.25
            ? 'Burning out'
            : runtime.morale < 0.45
              ? 'Strained'
              : runtime.morale < 0.65
                ? 'Holding up'
                : runtime.morale < 0.85
                  ? 'Steady'
                  : 'Energised',
        vacancies: runtime.vacancies,
        // A hire a decision already paid for is a hire under way: the Team
        // screen offered to recruit the same identity role again after
        // "Recruit properly", and a playtester nearly paid for it twice.
        hiring: hiringUnderWay(state, runtime.fn),
        incoming: state.pendingEffects.flatMap((pending) => pending.effects).filter((effect) => effect.type === 'team.vacancyFilled' && effect.fn === fn).length,
        arrivingDays: state.pendingEffects.filter((pending) => pending.effects.some((effect) => effect.type === 'team.vacancyFilled' && effect.fn === fn)).map((pending) => pending.day).sort((a, b) => a - b),
        workload: [
          ...Object.values(state.programmes.programmes)
            .filter((programme) => (programme.status === 'active' || programme.status === 'at-risk') && (index.programme.get(programme.id)?.capacityDemand[fn] ?? 0) > 0)
            .map((programme) => index.programme.get(programme.id)!.name),
          ...state.team.assignments.filter((assignment) => assignment.status === 'running' && (assignment.capacityPerDay[fn] ?? 0) > 0).map((assignment) => assignment.title),
          ...(runtime.surge ? ['Unplanned work (fades over time)'] : []),
        ],
        capacityChange: state.history.entries.findLast((entry) => entry.kind === 'capacity' && entry.refs?.includes(fn))?.summary,
        recoveryNote: state.finished ? 'Year-end snapshot; morale no longer changes this year.'
          : runtime.capacity <= 0 && runtime.committed > 0 ? 'This function has work assigned but no delivery capacity. Pause work or restore capacity; filled vacancies and available delivery time are separate.'
          : nextFunctionMorale(state, fn) > runtime.morale ? 'Recovering slowly at the current workload. Sustained relief takes time.'
            : nextFunctionMorale(state, fn) < runtime.morale ? `Morale is declining${runtime.vacancies > 0 ? ` with ${runtime.vacancies} unfilled ${runtime.vacancies === 1 ? 'vacancy' : 'vacancies'}, even when little work is committed` : ' under the current load'}. Reduce commitments or review staffing. Capacity purchases do not remove later workload or vacancy pressure.`
              : 'Morale is holding at the current workload and staffing. More capacity alone does not mean recovery.',
      }
    }),
    leaders: index.content.leaders.map((def) => {
      const runtime = state.team.leaders[def.id]!
      const running = state.team.assignments.filter((a) => a.leaderId === def.id && a.status === 'running').length
      return {
        id: def.id,
        name: def.name,
        role: def.role,
        strengths: def.strengths,
        weaknesses: def.weaknesses,
        workloadLabel: runtime.workload > 0.8 ? 'Overloaded' : runtime.workload > 0.55 ? 'Busy' : 'Has room',
        moraleLabel: runtime.morale > 0.7 ? 'Engaged' : runtime.morale > 0.45 ? 'Steady' : 'Struggling',
        reliabilityLabel: runtime.reliability > 0.75 ? 'Dependable' : runtime.reliability > 0.55 ? 'Usually reliable' : 'Unpredictable',
        running,
        completed: runtime.assignmentsCompleted,
        late: runtime.assignmentsLate,
      }
    }),
    assignments: state.team.assignments
      .filter((assignment) => assignment.status === 'running')
      .map((assignment) => ({
        ...assignment,
        leaderName: index.leader.get(assignment.leaderId)?.name ?? assignment.leaderId,
        daysRemaining: assignment.dueDay - state.currentDay,
      })),
    strainBand: capacityBand(teamStrain(state)),
    healthNote: teamHealthNote(state),
    healthClause: teamHealthClause(state),
  }
}

export interface BriefingView {
  dateLabel: string
  weekLabel: string
  /** "Second year", on a year that followed another; absent on the first. */
  yearLabel?: string
  quarter: number
  budgetRemaining: number
  budgetTotal: number
  focusRemaining: number
  focusPerWeek: number
  boardConfidence: string
  teamCapacity: string
  residualExposure: RiskBand
  recoveryConfidence: string
  openDecisions: number
  unreadMessages: number
  invalidatedAssumptions: number
  reviewsDue: number
  activeIncident?: { id: string; name: string; phase: string; servicesAffected: string[] }
  runningWork: number
  /**
   * The function whose morale is lowest, in words, when it is below holding
   * up. Capacity says what the team can carry this week; this says what it
   * is costing them. A playtest read available capacity as recovered health
   * and met "burning out" for the first time in the annual review.
   */
  teamHealthNote?: string
  /**
   * Beneath recovery confidence when recovery has been built since the player
   * last verified it. The reading rests on what was verified, and three
   * playtests read "100% delivered" beside *Limited* as a contradiction.
   */
  recoveryNote?: string
  understandingPercent: number
  /** How much of what the player could have checked themselves, they have. */
  examinedShare: number
}

function worstMorale(state: GameState): { fn: CyberFunction; morale: number } | undefined {
  const worst = CYBER_FUNCTIONS.map((fn) => ({ fn, morale: state.team.functions[fn]?.morale ?? 1 })).sort((a, b) => a.morale - b.morale)[0]
  return worst && worst.morale < 0.45 ? worst : undefined
}

/** The function whose morale is lowest, in words, when it is below holding up. */
function teamHealthNote(state: GameState): string | undefined {
  const worst = worstMorale(state)
  return worst && `${functionTitle(worst.fn)} ${moraleLabel(worst.morale).toLowerCase()}`
}

/**
 * The same as a clause. The Briefing's team card said "Your functions have
 * room to take on work" through a third quarter in which engineering was
 * burning out; the note sat under a different reading, and a playtest met
 * the burnout for the first time in the annual review.
 */
export function teamHealthClause(state: GameState): string | undefined {
  const worst = worstMorale(state)
  return worst && `${functionName(worst.fn)} is ${moraleLabel(worst.morale).toLowerCase()}`
}

/** Compact summaries name every struggling function, not just the worst one. */
export function teamWellbeingNotes(state: GameState): string[] {
  const notes = CYBER_FUNCTIONS.filter((fn) => (state.team.functions[fn]?.morale ?? 1) < 0.45)
    .map((fn) => { const runtime = state.team.functions[fn]!; const next = nextFunctionMorale(state, fn); return `${functionTitle(fn)} ${moraleLabel(runtime.morale).toLowerCase()} · ${next > runtime.morale ? 'recovering' : next < runtime.morale ? 'declining' : 'holding'} · ${runtime.committed}/${runtime.capacity} days committed · ${runtime.vacancies === 0 ? 'fully staffed' : `${runtime.vacancies} ${runtime.vacancies === 1 ? 'post' : 'posts'} empty here`}` })
  // The whole team's empty posts, as the review counts them: the sidebar said
  // "2 vacancies" beside a review's "5 posts empty" (46d1019 playtest, MN-89).
  const empty = CYBER_FUNCTIONS.reduce((sum, fn) => sum + (state.team.functions[fn]?.vacancies ?? 0), 0)
  // Said as the function's own posts and the whole team's, so "0 vacancies"
  // and "4 posts empty across the team" no longer read as a contradiction
  // (576dc10 playtest, MN-123).
  if (notes.length > 0 && empty > 0) notes.push(`${empty} ${empty === 1 ? 'post' : 'posts'} empty across the whole team`)
  return notes
}

/**
 * Recovery confidence in words, from the backup control as the player last
 * verified it. The cuts were 0.30 / 0.55 / 0.78, and the product the reading
 * takes (coverage, configuration, operation, exceptions) does not reach 0.55
 * in a real year: over 30 CISO years that built and tested recovery, the
 * reading ran 0.30 to 0.54 and the truth never passed 0.47, so a finished,
 * tested programme read *Partial* and *Reasonable* was unreachable. Limited is
 * unchanged, so an untouched or untested year reads as it did.
 */
export function recoveryConfidenceLabel(value: number): string {
  if (value < 0.3) return 'Limited'
  if (value < 0.36) return 'Partial'
  if (value < 0.55) return 'Reasonable'
  return 'Strong'
}

/**
 * What the quarter has produced so far, in counts of things that happened.
 * Progress showed only as a word changing in a chip, so a quarter of real
 * work and a quarter of nothing looked the same until the review. These are
 * events the player can point to, not scores.
 */
export function quarterProgress(state: GameState, index: ContentIndex): string[] {
  const start = (currentQuarter(state.currentDay) - 1) * DAYS_PER_QUARTER
  const returned = state.team.assignments.filter((a) => a.status === 'complete' && a.dueDay >= start).length
  const delivered = Object.values(state.programmes.programmes).filter(
    (p) => p.status === 'complete' && (p.completedDay ?? -1) >= start,
  ).length
  const checked = Object.values(state.controls.controls).filter(
    (c) => (c.believed?.assessedOnDay ?? -1) >= Math.max(0, start),
  ).length
  const improving = visibleRisks(state, index).filter((r) => r.trend === 'improving' || r.trend === 'materially improved').length
  return [
    returned > 0 ? `${plural(returned, 'enquiry', 'enquiries')} returned` : undefined,
    delivered > 0 ? `${plural(delivered, 'programme')} delivered` : undefined,
    checked > 0 ? `${plural(checked, 'control')} checked for yourself` : undefined,
    improving > 0 ? `${plural(improving, 'risk')} improving` : undefined,
  ].filter((line): line is string => Boolean(line))
}

/**
 * Recovery built since the backups were last verified. The programme's own
 * restore milestone is not the player's check: "not yet verified by a restore"
 * sat beside a milestone named "Restore tested outside production", and two
 * playtesters asked how both could be true.
 */
function recoveryNote(state: GameState, index: ContentIndex): string | undefined {
  const verifiedOn = state.controls.controls['ctl-backup']?.believed?.assessedOnDay ?? -Infinity
  const builtSince = index.content.programmes.some((def) => {
    const runtime = state.programmes.programmes[def.id]
    if (runtime?.status !== 'complete' || (runtime.completedDay ?? -Infinity) <= verifiedOn) return false
    return def.milestones.some((milestone) => milestone.controlEffects?.some((effect) => effect.controlId === 'ctl-backup'))
  })
  if (!builtSince) return undefined
  return Number.isFinite(verifiedOn)
    ? `Last independently checked ${formatGameDate(verifiedOn).label}. Recovery delivery completed later; delivery does not renew that assurance.`
    : 'Recovery delivered; no independent backup check is recorded.'
}

export function briefing(state: GameState, index: ContentIndex): BriefingView {
  const date = formatGameDate(state.currentDay)
  const residualValues = Object.values(state.risks.scenarios)
    .map((scenario) => scenario.lastAssessed?.residual)
    .filter((value): value is number => typeof value === 'number')
  const residual = residualValues.length
    ? residualValues.reduce((sum, value) => sum + value, 0) / residualValues.length
    : 0

  const backup = state.controls.controls['ctl-backup']
  const backupBelief = backup?.believed
  const recovery = backup && backupBelief ? calculateControlEffectiveness({ ...backup, ...backupBelief }) : 0

  const active = Object.values(state.incidents.incidents).find((incident) => incident.phase !== 'closed')

  return {
    dateLabel: date.label,
    weekLabel: date.weekLabel,
    ...((state.year ?? 1) > 1 ? { yearLabel: `${yearWord(state.year).replace(/^./, (c) => c.toUpperCase())} year` } : {}),
    quarter: currentQuarter(state.currentDay),
    budgetRemaining: Math.round(state.resources.budgetRemaining),
    budgetTotal: state.resources.budgetTotal,
    focusRemaining: state.resources.focusRemaining,
    focusPerWeek: state.resources.focusPerWeek,
    boardConfidence: boardConfidenceLabel(state.stakeholders.boardConfidence),
    teamCapacity: capacityBand(teamStrain(state)),
    residualExposure: residualBand(residual),
    recoveryConfidence: recoveryConfidenceLabel(recovery),
    recoveryNote: recoveryNote(state, index),
    openDecisions: openDecisions(state, index).length,
    unreadMessages: unreadUpdateCount(state, index),
    invalidatedAssumptions: Object.values(state.assumptions.assumptions).filter((a) => a.status === 'invalidated' && !a.acknowledged).length,
    reviewsDue: Object.values(state.risks.scenarios).filter(
      (scenario) => scenario.status !== 'closed' && state.currentDay >= scenario.nextReviewDay,
    ).length,
    activeIncident: active
      ? {
          id: active.id,
          name: index.incidentFamily.get(active.familyId)?.name ?? 'Incident',
          phase: active.phase,
          servicesAffected: active.affectedServiceIds
            .map((serviceId) => index.service.get(serviceId)?.name)
            .filter((name): name is string => Boolean(name)),
        }
      : undefined,
    runningWork: state.team.assignments.filter((assignment) => assignment.status === 'running').length,
    teamHealthNote: teamHealthNote(state),
    understandingPercent: Math.round(clamp01(state.organisation.understanding['overall'] ?? 0) * 100),
    examinedShare: (() => {
      const examined = unexaminedMaterial(state, index)
      return examined.reachable > 0 ? examined.examined / examined.reachable : 0
    })(),
  }
}

export function stakeholderViews(state: GameState, index: ContentIndex) {
  return index.content.stakeholders.map((def) => {
    const runtime = state.stakeholders.stakeholders[def.id]!
    return {
      id: def.id,
      name: def.name,
      role: def.role,
      shortRole: def.shortRole,
      priorities: (state.year ?? 1) > 1 && def.laterPriorities ? def.laterPriorities : def.priorities,
      voice: def.voice,
      band: relationshipBand(runtime.trust),
      understanding:
        runtime.cyberUnderstanding > 0.66 ? 'Fluent' : runtime.cyberUnderstanding > 0.4 ? 'Developing' : 'Limited',
      appetite: runtime.riskTolerance > 0.6 ? 'Tolerant' : runtime.riskTolerance > 0.4 ? 'Balanced' : 'Cautious',
      concerns: runtime.concerns,
      memory: runtime.memory.slice(0, 4),
    }
  })
}

export function inboxView(state: GameState): InboxMessage[] {
  return state.inbox.messages
}

export function assumptionViews(state: GameState) {
  return Object.values(state.assumptions.assumptions)
    .slice()
    .sort((a, b) => {
      const rank = (status: string) => (status === 'invalidated' ? 0 : status === 'uncertain' ? 1 : 2)
      return rank(a.status) - rank(b.status) || b.createdDay - a.createdDay
    })
}

const NTH = ['', 'first', 'second', 'third', 'fourth', 'fifth']

/**
 * An incident's name, numbered when it is not the year's first of its kind:
 * two "Ransomware" in one year with the same decisions read as a duplicate
 * (owner, 25 November: design issue Q).
 */
export function incidentName(state: GameState, index: ContentIndex, incident: { id: string; familyId: string; startedDay: number }): string {
  const name = index.incidentFamily.get(incident.familyId)?.name ?? 'Incident'
  const earlier = Object.values(state.incidents.incidents).filter((other) => other.familyId === incident.familyId && other.startedDay >= 0 && (other.startedDay < incident.startedDay || (other.startedDay === incident.startedDay && other.id < incident.id))).length
  return earlier === 0 ? name : `${name} (${NTH[earlier + 1] ?? 'another'} this year)`
}

export function incidentViews(state: GameState, index: ContentIndex) {
  return state.incidents.order
    .map((id) => {
      const incident = state.incidents.incidents[id]
      if (!incident) return undefined
      const family = index.incidentFamily.get(incident.familyId)
      return {
        id,
        name: incidentName(state, index, incident),
        headline: family?.headline ?? '',
        phase: incident.phase,
        startedDay: incident.startedDay,
        resolvedDay: incident.resolvedDay,
        servicesAffected: incident.affectedServiceIds
          .map((serviceId) => index.service.get(serviceId)?.name)
          .filter((name): name is string => Boolean(name)),
        reconstruction: incident.reconstruction,
        updates: state.inbox.messages.filter((message) => message.incidentId === incident.id).toSorted((a, b) => a.day - b.day),
        responseChoices: incident.decisionsTaken.flatMap((entry) => {
          const runtime = state.decisions.decisions[entry.decisionId]
          const def = runtime ? index.decision.get(runtime.defId) : undefined
          const option = def?.options.find((candidate) => candidate.id === entry.optionId)
          return def && option ? [{ day: entry.day, title: def.title, option: option.label }] : []
        }),
        severity: consequenceBand(incident.consequence),
      }
    })
    .filter((view): view is NonNullable<typeof view> => Boolean(view))
}

export interface IncidentCommandView {
  id: string
  name: string
  phase: string
  phaseLabel: string
  startedDay: number
  detectedDay?: number
  daysRunning: number
  /** Words, never the internal number: how far containment and recovery got. */
  containmentLabel: string
  recoveryLabel: string
  servicesAffected: string[]
  /** What the player has been told, in the order they were told it. */
  timeline: { day: number; text: string; messageId: string }[]
  /** Response choices waiting on the CISO right now. */
  awaiting: { decisionId: string; title: string }[]
  /** Choices already made in this incident, so the record is visible while it runs. */
  taken: { day: number; title: string; option: string }[]
  /** The board: briefed on a day, still to be told (and by when), or not yet a board matter. */
  board: { briefedDay?: number; heardElsewhere: boolean; canBrief: boolean; owed: boolean; expectedBy?: number; today: number; tone?: 'candid' | 'reassuring' }
}

/**
 * The live incident, assembled for a command view rather than a status line.
 *
 * Built only from what the player has been told — the incident messages in
 * their inbox and the choices they have made — rather than from the simulation's
 * own knowledge of the path. Reading the attack path here would put the hidden
 * graph on screen, which is the one thing the UI may never do.
 */
/** Every incident still open, oldest first, as the command view shows it. */
export function incidentCommands(state: GameState, index: ContentIndex): IncidentCommandView[] {
  return Object.values(state.incidents.incidents)
    .filter((candidate) => candidate.phase !== 'closed')
    .map((incident) => incidentCommand(state, index, incident.id)!)
}

export function incidentCommand(state: GameState, index: ContentIndex, incidentId?: string): IncidentCommandView | undefined {
  const incident = incidentId
    ? state.incidents.incidents[incidentId]
    : Object.values(state.incidents.incidents).find((candidate) => candidate.phase !== 'closed')
  if (!incident) return undefined

  const timeline = state.inbox.messages.toReversed()
    .filter((message) => message.incidentId === incident.id)
    .map((message) => ({ day: message.day, text: message.body || message.subject, messageId: message.id }))
    .sort((a, b) => a.day - b.day)

  const awaiting: IncidentCommandView['awaiting'] = []
  for (const decisionId of state.decisions.openIds) {
    const runtime = state.decisions.decisions[decisionId]
    const def = runtime ? index.decision.get(runtime.defId) : undefined
    if (!def || runtime?.incidentId !== incident.id || !def.id.startsWith('dec-inc-')) continue
    awaiting.push({ decisionId, title: def.title })
  }

  const taken: IncidentCommandView['taken'] = []
  for (const entry of incident.decisionsTaken) {
    const runtime = state.decisions.decisions[entry.decisionId]
    const def = runtime ? index.decision.get(runtime.defId) : undefined
    const option = def?.options.find((candidate) => candidate.id === entry.optionId)
    if (def) taken.push({ day: entry.day, title: def.title, option: option?.label ?? entry.optionId })
  }

  const progressLabel = (value: number, done: string, most: string, some: string, none: string): string =>
    value >= RESPONSE_DONE ? done : value >= 0.6 ? most : value >= 0.25 ? some : none

  return {
    id: incident.id,
    name: incidentName(state, index, incident),
    phase: incident.phase,
    phaseLabel: statusLabel(incident.phase),
    startedDay: incident.startedDay,
    detectedDay: incident.detectionDay,
    daysRunning: state.currentDay - incident.startedDay,
    containmentLabel: progressLabel(
      incident.containment,
      'Contained',
      'Mostly contained',
      'Partly contained',
      'Not yet contained',
    ),
    // "Not yet recovering" sat on the same line as a phase of "Recovery" and a
    // timeline entry saying restoration had begun, because recovery was 0.18
    // and the bottom word did not know the phase. Once the phase is recovery,
    // it has started, however little of it there is to show.
    recoveryLabel: progressLabel(
      incident.recovery,
      'Recovered',
      'Mostly recovered',
      'Recovering',
      incident.phase === 'recovery' ? 'Recovery just starting' : 'Not yet recovering',
    ),
    servicesAffected: incident.affectedServiceIds
      .map((serviceId) => index.service.get(serviceId)?.name)
      .filter((name): name is string => Boolean(name)),
    timeline,
    awaiting,
    taken: taken.sort((a, b) => a.day - b.day),
    board: {
      briefedDay: incident.boardInformedDay,
      today: state.currentDay,
      tone: incident.boardBriefingTone,
      heardElsewhere: incident.boardHeardElsewhereDay !== undefined,
      canBrief: canBriefBoard(incident),
      owed: (() => { const family = index.incidentFamily.get(incident.familyId); return family ? briefingOwed(incident, family) : false })(),
      expectedBy: lastBriefingDay(incident),
    },
  }
}

export interface CollisionView {
  objectiveId: string
  objectiveName: string
  ownerName?: string
  daysUntilTarget: number
  recordedDelayDays?: number
  /** The programme that would cover this objective's dependencies, if any. */
  programmeId?: string
  programmeName?: string
  milestoneName?: string
  /** Where the cover lands relative to the business date, in plain words. */
  verdict: 'covered' | 'close' | 'too-late' | 'not-started' | 'nothing-relevant'
  /**
   * Days to the next covering milestone, extrapolated from the rate the
   * programme has actually managed so far.
   *
   * Deliberately not presented as a date. The business date is a commitment and
   * can be stated; this is a projection off a rate that changes with staffing,
   * blockers and whatever else the player does next, so the interface draws it
   * as a band rather than a point. Absent when nothing is running to project
   * from.
   */
  daysToMilestone?: number
  /** Risks the player has already raised on the same dependencies. */
  exposedRisks: { id: string; title: string }[]
}

/**
 * Where the business clock, the programme clock and the threat picture meet
 * (plan §13). All three were simulated and shown separately, so the player had
 * to hold them in their head to notice that the control which would cover a
 * launch is not going to arrive until after it.
 *
 * Everything here is derived from what the player can already see: the
 * objective's own date, the progress their programme has actually made, and
 * risks they have raised themselves.
 */
export function collisions(state: GameState, index: ContentIndex, horizonDays = 120): CollisionView[] {
  const out: CollisionView[] = []

  for (const def of index.content.objectives) {
    const runtime = state.business.objectives[def.id]
    if (!runtime || runtime.status === 'achieved' || runtime.status === 'failed') continue
    const targetDay = runtime.targetDay
    const daysUntilTarget = targetDay - state.currentDay
    if (daysUntilTarget < 0 || daysUntilTarget > horizonDays) continue

    // What the objective rests on, plus what those things rest on in turn —
    // but only through dependencies the player has actually discovered. The
    // collision becomes visible as they map the organisation, which is the
    // right way round: you cannot see it coming if you never looked.
    const dependencies = new Set(def.dependencyNodeIds)
    for (const edgeDef of index.content.edges) {
      const edge = state.organisation.edges[edgeDef.id]
      if (!edge?.exists || !edge.discovered) continue
      if (dependencies.has(edgeDef.from)) dependencies.add(edgeDef.to)
      if (dependencies.has(edgeDef.to)) dependencies.add(edgeDef.from)
    }

    // Controls that actually sit on what this objective depends on.
    const relevantControls = new Set(
      index.content.controls
        .filter((control) => control.targetNodeIds.some((nodeId) => dependencies.has(nodeId)))
        .map((control) => control.id),
    )

    let best:
      | { programmeId: string; programmeName: string; milestoneName: string; verdict: CollisionView['verdict']; daysToMilestone?: number }
      | undefined

    for (const programme of index.content.programmes) {
      const covers = programme.milestones.some((milestone) =>
        milestone.controlEffects.some((effect) => relevantControls.has(effect.controlId)),
      )
      if (!covers) continue
      const programmeRuntime = state.programmes.programmes[programme.id]
      if (!programmeRuntime) continue

      const next = programme.milestones.find(
        (milestone) =>
          !programmeRuntime.completedMilestoneIds.includes(milestone.id) &&
          milestone.controlEffects.some((effect) => relevantControls.has(effect.controlId)),
      )
      if (!next) {
        best = {
          programmeId: programme.id,
          programmeName: programme.name,
          milestoneName: 'already delivered',
          verdict: 'covered',
        }
        break
      }
      if (programmeRuntime.status === 'proposed') {
        if (!best) {
          best = {
            programmeId: programme.id,
            programmeName: programme.name,
            milestoneName: next.name,
            verdict: 'not-started',
          }
        }
        continue
      }

      // Rate the programme has actually managed, not the rate it was sold at.
      const daysRunning = Math.max(1, state.currentDay - (programmeRuntime.startedDay ?? state.currentDay))
      const rate = programmeRuntime.progress / daysRunning
      const remaining = next.atProgress - programmeRuntime.progress
      const daysToMilestone = rate > 0 ? remaining / rate : Number.POSITIVE_INFINITY
      const verdict: CollisionView['verdict'] =
        daysToMilestone <= daysUntilTarget
          ? 'covered'
          : daysToMilestone <= daysUntilTarget * 1.3
            ? 'close'
            : 'too-late'
      const rank = { covered: 0, close: 1, 'too-late': 2, 'not-started': 3, 'nothing-relevant': 4 }
      if (!best || rank[verdict] < rank[best.verdict]) {
        best = {
          programmeId: programme.id,
          programmeName: programme.name,
          milestoneName: next.name,
          verdict,
          daysToMilestone: Number.isFinite(daysToMilestone) ? Math.round(daysToMilestone) : undefined,
        }
      }
    }

    const exposedRisks = Object.values(state.risks.scenarios)
      .filter((scenario) => scenario.status === 'open' || scenario.status === 'accepted')
      .map((scenario) => index.riskScenario.get(scenario.id))
      .filter((scenarioDef): scenarioDef is NonNullable<typeof scenarioDef> => Boolean(scenarioDef))
      .filter((scenarioDef) => scenarioDef.triggerNodeIds.some((nodeId) => dependencies.has(nodeId)))
      .map((scenarioDef) => ({ id: scenarioDef.id, title: scenarioDef.title }))

    // An objective nothing you could run would help is not a collision, it is
    // just a date. Saying so daily would teach the player to stop reading this.
    if (!best) continue

    out.push({
      objectiveId: def.id,
      objectiveName: def.name,
      ownerName: index.stakeholder.get(def.ownerStakeholderId)?.name,
      daysUntilTarget,
      recordedDelayDays: runtime.delayDays,
      programmeId: best?.programmeId,
      programmeName: best?.programmeName,
      milestoneName: best?.milestoneName,
      verdict: best?.verdict ?? 'nothing-relevant',
      daysToMilestone: best?.daysToMilestone,
      exposedRisks,
    })
  }

  // Soonest first: the collision that matters is the one arriving next.
  return out.sort((a, b) => a.daysUntilTarget - b.daysUntilTarget)
}

export interface PatternSuggestion {
  templateId: string
  title: string
  statement: string
  /** The evidence the player already holds that suggests it. */
  evidence: { id: string; title: string }[]
  /** When the most recent piece of that evidence arrived. */
  newestEvidenceDay: number
}

/**
 * Patterns the evidence in hand would support, offered rather than hunted for.
 *
 * The mechanic was sound and the interaction was not: forming a hypothesis
 * meant opening a dialog, reading a list of templates and matching them against
 * evidence by memory, which turns the most interesting moment in the game — the
 * moment something clicks — into filing. The game now says what it noticed and
 * names the evidence behind it. The judgement stays with the player: forming
 * one still costs attention, and dismissing one is a real answer.
 *
 * A pattern is offered when it has just become visible, not for as long as it
 * remains true. Offering every supported template every day put fourteen of
 * them on screen at once on 95% of days, which is a backlog rather than an
 * insight; tying the offer to the arrival of the evidence makes it a moment,
 * and one the player can miss.
 */
/**
 * A "contradicts-x" tag says what the evidence argues against, so the rule can
 * hold by construction rather than by an author remembering to repeat it.
 *
 * Listing it in each template's contradictingTags closed one case and left the
 * others open: only 2 of 14 templates name any, so the clean supplier
 * questionnaire was still cited under "what suggests it" by hyp-logistics, and
 * the claim that legacy is isolated by hyp-detection-gap — 817 offer-days
 * across 20 of 20 campaigns.
 */
function argues(tag: string, supportingTags: string[]): boolean {
  if (!tag.startsWith('contradicts-')) return false
  return supportingTags.includes(tag.slice('contradicts-'.length))
}

/**
 * How much a piece of evidence actually speaks to a proposition: the number
 * of the template's supporting tags it carries, plus one if it carries the
 * tag the template is about. One shared tag is a passing mention — "backup
 * shares administrative credentials" is tagged `privileged`, and `privileged`
 * supports five templates, so it was cited for the deployment pipeline and
 * for a supplier integration, which it says nothing about.
 */
function evidenceFit(def: EvidenceDef, template: HypothesisTemplateDef): number {
  const shared = def.tags.filter((tag) => template.supportingTags.includes(tag)).length
  return shared + (def.tags.some((tag) => template.requiresTags.includes(tag)) ? 1 : 0)
}

export function patternSuggestions(state: GameState, index: ContentIndex, freshDays = 12): PatternSuggestion[] {
  const dismissed = new Set(state.risks.dismissedPatternIds ?? [])
  const known = state.evidence.order
    .map((id) => index.evidence.get(id))
    .filter((def): def is NonNullable<typeof def> => Boolean(def))
  const knownTags = new Set(known.flatMap((def) => def.tags))
  const formed = new Set(Object.values(state.risks.hypotheses).map((hypothesis) => hypothesis.templateId))

  const out: PatternSuggestion[] = []
  for (const template of index.content.hypothesisTemplates) {
    if (dismissed.has(template.id) || formed.has(template.id)) continue
    if (!template.requiresTags.every((tag) => knownTags.has(tag))) continue
    // Only worth raising once the player holds something that actually speaks
    // to it; the required tag alone can be a single passing mention.
    // A piece can carry both a supporting and a contradicting tag — the clean
    // supplier questionnaire is tagged "supplier" and "contradicts-supplier",
    // because it is about suppliers and argues the other way. Matching on the
    // supporting tag alone listed "Supplier assurance questionnaire returned
    // clean" under "what suggests it", which cites reassurance as grounds for
    // alarm. What argues against a proposition is not evidence for it.
    // Evidence the content marks as noise is a red herring by design — the
    // printer alerts read "Benign. Worth fixing, not worth a programme." —
    // and counting it made the game offer "a material intrusion could
    // progress unnoticed" on the strength of a misconfigured print server.
    // Discriminating signal from noise is what the player is here to learn;
    // the game cannot do it for them and then get it wrong itself.
    const supporting = known.filter(
      (def) =>
        def.noise !== true &&
        def.tags.some((tag) => template.supportingTags.includes(tag)) &&
        !def.tags.some((tag) => template.contradictingTags.includes(tag)) &&
        !def.tags.some((tag) => argues(tag, template.supportingTags)),
    )
    if (supporting.length < 2) continue
    // Something in hand has to speak to the proposition itself, not merely
    // share a word with it. Measured over 20 campaigns per play style: this
    // costs 1.5% of offers and no template its reach, and it is what stopped
    // "the deployment pipeline is a privileged path" being offered on four
    // pieces none of which mention the pipeline.
    if (!supporting.some((def) => evidenceFit(def, template) >= 2)) continue

    const newestDay = supporting.reduce(
      (latest, def) => Math.max(latest, state.evidence.items[def.id]?.discoveredDay ?? 0),
      0,
    )
    if (state.currentDay - newestDay > freshDays) continue

    out.push({
      templateId: template.id,
      title: template.title,
      statement: template.statement,
      newestEvidenceDay: newestDay,
      evidence: supporting
        // Best fit first, then newest. Four propositions once listed the same
        // four pieces in the same order, because the list was ordered by
        // arrival and the newest piece was a generic one. What led here should
        // lead with what is actually about the proposition; the freshness gate
        // above already guarantees something recent is in the list.
        .slice()
        .sort(
          (a, b) =>
            evidenceFit(b, template) - evidenceFit(a, template) ||
            (state.evidence.items[b.id]?.discoveredDay ?? 0) - (state.evidence.items[a.id]?.discoveredDay ?? 0),
        )
        .slice(0, 4)
        .map((def) => ({ id: def.id, title: def.title })),
    })
  }
  // Freshest first, so what the player is shown is what just clicked.
  return out.sort((a, b) => b.newestEvidenceDay - a.newestEvidenceDay)
}

/* ------------------------------------------------------- the year timeline -- */

export interface TimelineMark {
  day: number
  /** What it was, in the words the player already saw. */
  label: string
  /** Absent means the thing did not happen — a decision taken by default. */
  present: boolean
}

export interface TimelineSpan {
  fromDay: number
  toDay: number
  label: string
  complete: boolean
  /** "completed", "still running", or "still running at year end". */
  ending: string
}

export interface TimelineLane {
  id: string
  label: string
  /** The count, read as a sentence rather than printed as a score. */
  summary: string
  icon: IconName
  /** A CSS custom property name, so light and dark are the same code path. */
  tone: string
  marks: TimelineMark[]
  spans: TimelineSpan[]
}

/**
 * A whole campaign as six lanes across 364 days (plan §26).
 *
 * Derived entirely from what the player already saw: their own decisions, the
 * work they commissioned, the papers they wrote, and what arrived anyway. It
 * reads no hidden state, so nothing here can leak the graph the simulation
 * reasons about — the attack path behind an incident is not in it, only the
 * day the incident reached the business.
 *
 * Identity is carried by the lane a mark sits in and by the icon on that lane's
 * label, never by its colour: six rows, six labels, six icons. Colour is the
 * second channel, which is what lets the whole figure survive being printed or
 * read by somebody who cannot separate the hues.
 */
export function yearTimeline(state: GameState, index: ContentIndex): TimelineLane[] {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

  const decisions = Object.values(state.decisions.decisions).filter((d) => d.resolvedDay !== undefined)
  const taken = decisions.filter((d) => !d.resolvedByDefault)
  const lapsed = decisions.filter((d) => d.resolvedByDefault)
  const decisionMarks: TimelineMark[] = decisions.map((d) => ({
    day: d.resolvedDay ?? 0,
    label: index.decision.get(d.defId)?.title ?? 'A decision',
    present: !d.resolvedByDefault,
  }))

  const spans: TimelineSpan[] = []
  for (const runtime of Object.values(state.programmes.programmes)) {
    if (runtime.startedDay === undefined) continue
    // A programme finished in an earlier year is that year's. A second year's
    // record read "Identity uplift: 1 Jan to 1 Jan, completed".
    if (runtime.completedDay !== undefined && runtime.completedDay < 0) continue
    const def = index.programme.get(runtime.id)
    const complete = runtime.status === 'complete'
    spans.push({
      fromDay: runtime.startedDay,
      toDay: runtime.completedDay ?? state.currentDay,
      label: def?.name ?? runtime.id,
      complete,
      ending: complete ? 'completed' : runtime.status === 'paused' ? (state.finished ? 'paused at year end' : 'paused') : state.finished ? 'still running at year end' : 'still running',
    })
  }
  const completed = spans.filter((s) => s.complete).length

  const enquiries = state.team.assignments.filter((a) => a.kind === 'investigation')
  const incidents = Object.values(state.incidents.incidents)
  const failedAssumptions = Object.values(state.assumptions.assumptions).filter(
    (a) => a.status === 'invalidated' && a.invalidatedDay !== undefined,
  )

  return [
    {
      id: 'decisions',
      label: 'Decisions',
      summary:
        lapsed.length === 0
          ? `${plural(taken.length, 'decision', 'decisions')}, all your own`
          : `${decisions.length} total · ${taken.length} taken by you, ${lapsed.length} decided for you`,
      icon: 'decision',
      tone: '--ink',
      marks: decisionMarks,
      spans: [],
    },
    {
      id: 'programmes',
      label: 'Programmes',
      summary:
        spans.length === 0
          ? 'none started'
          : `${plural(spans.length, 'started', 'started')}, ${completed} finished`,
      icon: 'programme',
      tone: '--chart-programme',
      marks: [],
      spans,
    },
    {
      id: 'enquiries',
      label: 'Enquiries',
      summary: enquiries.length === 0 ? 'none commissioned' : plural(enquiries.length, 'commissioned', 'commissioned'),
      icon: 'enquiry',
      tone: '--chart-enquiry',
      marks: enquiries.map((a) => ({ day: a.startedDay, label: a.title, present: true })),
      spans: [],
    },
    {
      id: 'board',
      label: 'Board papers',
      summary: (() => { const papers = boardPaperCounts(state); return `${papers.submitted} of ${papers.offered} offered papers submitted · ${papers.missed} missed${papers.awaiting ? ` · ${papers.awaiting} awaiting` : ''}` })(),
      icon: 'board',
      tone: '--chart-board',
      marks: [...new Map(state.reviews.quarters.filter((q) => q.completed).map((q) => [q.quarter, q])).values()].map((q) => ({ day: q.day, label: `Q${q.quarter} board paper`, present: true })),
      spans: [],
    },
    {
      id: 'assumptions',
      label: 'Assumptions',
      summary:
        failedAssumptions.length === 0
          ? 'none stopped holding'
          : `${plural(failedAssumptions.length, 'stopped', 'stopped')} holding`,
      icon: 'assumption',
      tone: '--band-high',
      marks: failedAssumptions.map((a) => ({ day: a.invalidatedDay ?? 0, label: a.statement, present: true })),
      spans: [],
    },
    {
      id: 'incidents',
      label: 'Incidents',
      summary:
        incidents.length === 0
          ? 'none reached the business'
          : `${plural(incidents.length, 'reached', 'reached')} the business`,
      icon: 'incident',
      tone: '--band-severe',
      marks: incidents.map((i) => ({
        day: i.startedDay,
        label: index.incidentFamily.get(i.familyId)?.name ?? 'Incident',
        present: true,
      })),
      spans: [],
    },
  ]
}

export interface CameBackItem {
  id: string
  day: number
  from: string
  subject: string
  kind: MessageReturnKind
  related: { id: string; subject: string }[]
}

export { messageReturnKind } from '@/game/inbox/returns'

/**
 * What the player's own actions sent back, unread: an enquiry that
 * returned, a callback to a choice, a decision the organisation took for
 * them, an acceptance that ran out, work that was pulled back. The first
 * observed playtest followed the briefing and Skip ahead and missed all of
 * these for weeks, because every one lived in an inbox it was not reading.
 * The briefing shows what needs an answer; this is what its answers did.
 */
export function cameBack(state: GameState, index: ContentIndex, limit = 4): CameBackItem[] {
  const out: CameBackItem[] = []
  const groups = new Map<string, CameBackItem>()
  for (const message of state.inbox.messages) {
    if (message.read || state.currentDay - message.day > 14) continue
    const kind = messageReturnKind(message, index)
    if (!kind) continue
    const key = typeof message.returnGroup === 'string' ? `${message.day}:${message.returnGroup}` : undefined
    const existing = key ? groups.get(key) : undefined
    if (existing) {
      existing.related.push({ id: message.id, subject: message.subject })
      continue
    }
    const item = { id: message.id, day: message.day, from: message.from, subject: message.subject, kind, related: [] }
    out.push(item)
    if (key) groups.set(key, item)
  }
  // Inbox messages are prepended, so this is already newest first.
  return out.slice(0, limit)
}

/**
 * The risks on the player's own list that an enquiry would speak to: those
 * whose trigger nodes it would reveal, or whose attack paths run through a
 * control it would assess. Only risks the player has, never the catalogue —
 * naming a scenario they have not met would hand them the hidden truth.
 * The opening playtest's newcomers could not connect a risk card to an
 * enquiry; this is the connection, on the card.
 */
export function enquirySpeaksTo(state: GameState, index: ContentIndex, investigationId: string): { id: string; title: string }[] {
  const def = index.investigation.get(investigationId)
  if (!def) return []
  const nodeIds = new Set(def.revealsNodeIds)
  const controlIds = new Set(def.assessesControlIds)
  // In the order the player's own list ranks them, so a card that names a
  // few of many names the ones that matter most.
  const out: { id: string; title: string }[] = []
  for (const risk of visibleRisks(state, index)) {
    if (risk.status === 'closed') continue
    const scenario = index.riskScenario.get(risk.id)
    if (!scenario) continue
    const byNode = scenario.triggerNodeIds.some((id) => nodeIds.has(id))
    const byControl = scenario.attackPathIds.some((pathId) =>
      index.attackPath.get(pathId)?.steps.some((step) => step.controlIds.some((id) => controlIds.has(id))),
    )
    if (byNode || byControl) out.push({ id: scenario.id, title: scenario.title })
  }
  return out
}

/**
 * What stopped the clock, as far as it still holds. The banner read "An
 * incident needs you" after the incident had closed, beside "Nothing is
 * waiting on you today", and "A programme is blocked" after the blocker was
 * cleared (AI second-year re-test): the reasons are kept until the clock runs
 * again, and the banner should not outlive them.
 */
/** How long a SOC warning stays on the Briefing without a hunt to answer it. */
export const SOC_WARNING_DAYS = 28

/**
 * SOC warnings from the last four weeks that no targeted hunt has answered
 * since. Read from what the player was sent, not from the campaign behind
 * it, so the Briefing reveals nothing the inbox did not.
 */
export function openSocWarnings(state: GameState, index: ContentIndex): { messageId: string; day: number; subject: string; where?: string }[] {
  const lastHunt = state.team.assignments
    .filter((assignment) => assignment.refId === 'inv-threat-hunt' && assignment.status !== 'abandoned')
    .reduce((day, assignment) => Math.max(day, assignment.startedDay), -1)
  return state.inbox.messages
    .filter((message) => message.signalCampaignId !== undefined && state.currentDay - message.day <= SOC_WARNING_DAYS && message.day > lastHunt)
    .sort((a, b) => a.day - b.day)
    .map((message) => {
      const nodeId = message.relatedNodeIds?.[0]
      const where = nodeId && state.organisation.nodes[nodeId]?.discovered ? index.node.get(nodeId)?.name : undefined
      return { messageId: message.id, day: message.day, subject: message.subject, where }
    })
}

export function livePauseReasons(state: GameState): PauseReason[] {
  return state.pauseReasons.filter((reason) => {
    switch (reason) {
      case 'pending-decision':
        return state.decisions.openIds.some((id) => state.decisions.decisions[id]?.resolvedDay === undefined)
      case 'incident':
        return Object.values(state.incidents.incidents).some((incident) => incident.phase !== 'closed')
      case 'programme-blocked':
        return Object.values(state.programmes.programmes).some(
          (programme) =>
            (programme.status === 'active' || programme.status === 'at-risk') && programme.blockers.some((b) => !b.resolved),
        )
      case 'decision-deadline':
        return state.decisions.openIds.length > 0
      // The paper's last-week stop is about the paper, not a decision: it
      // was filtered out when no decision was open, and the clock stopped at
      // 4x with no reason shown (576dc10 playtest, MN-111).
      case 'board-decision':
      case 'quarter-end':
        return state.reviews.pendingQuarter !== undefined
      default:
        return true
    }
  })
}

/**
 * How many things want the player on the Briefing: open decisions, a pending
 * board paper, blocked programmes and uncovered collisions. One count for the
 * masthead and the rail badge, which counted decisions alone and read 1 beside
 * "3 things need your attention" (4398537 playtest).
 */
export function wantsYouCount(state: GameState, index: ContentIndex): number {
  const blocked = programmeViews(state, index).filter((p) => p.blockers.length > 0 && (p.status === 'active' || p.status === 'at-risk')).length
  const pressing = collisions(state, index).filter((collision) => collision.verdict !== 'covered').length
  // A SOC warning card sits under "Waiting on you", so it counts: the brief
  // said "Nothing is waiting on you today" above one (427b290 playtest, CS-26).
  const warnings = openSocWarnings(state, index).length > 0 ? 1 : 0
  return openDecisions(state, index).length + (state.reviews.pendingQuarter !== undefined ? 1 : 0) + blocked + pressing + warnings
}

/**
 * What clears an objective's security check, in the player's terms: the
 * answers that satisfy it and the control that would. "Support the launch as
 * planned" read as "on time" and ended in a 45-day hold the card never
 * explained (576dc10 playtest, MN-118).
 */
export function gateClearsWith(state: GameState, index: ContentIndex, objectiveId: string): { options: string[]; holdsNow: boolean } | undefined {
  const gate = index.content.objectives.find((def) => def.id === objectiveId)?.gate
  if (!gate || DIFFICULTY_PROFILES[state.difficulty].gatePreview === 'who') return undefined
  const parts = gate.condition.kind === 'any' ? gate.condition.conditions : [gate.condition]
  const options: string[] = []
  for (const part of parts) {
    if (part.kind === 'decision.optionTaken') {
      const def = index.decision.get(part.decisionId)
      const label = def?.options.find((option) => option.id === part.optionId)?.label
      if (def && label) options.push(`you answered "${def.title}" with "${label}"`)
    } else if (part.kind === 'control.coverageAtLeast') {
      const control = index.control.get(part.controlId)
      if (control) options.push(`${control.name} covers at least ${Math.round(part.value * 100)}% of its scope`)
    }
  }
  if (options.length === 0) return undefined
  return { options, holdsNow: evaluateCondition(state, index, gate.condition) }
}

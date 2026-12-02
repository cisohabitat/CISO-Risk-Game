/**
 * The daily tick (plan §39).
 *
 * The order below is load-bearing and covered by a test: subsystems read each
 * other's output within a day, so reordering silently changes the simulation.
 * One tick = one in-game day. There is no real-time loop anywhere in the game.
 */
import type { ContentIndex, GameEffect, GameEventDef, GameState, PauseReason } from '../types'
import { CAMPAIGN_DAYS, DAYS_PER_QUARTER, DAYS_PER_WEEK, clamp01, money } from '../types'
import { createRng } from './rng'
import { DIFFICULTY_PROFILES } from './setup'
import { applyEffects, scheduledEffectDay } from './effects'
import { applyDrift } from '../controls/effectiveness'
import { maintainedControlIds, tickProgrammes } from '../programmes/progression'
import { checkObjectiveGates, recoverServiceHealth, tickObjectives } from '../business/objectives'
import { tickAssignments } from '../team/assignments'
import { enquiryFindings } from '../team/findings'
import { refreshCommittedCapacity, updateTeamWellbeing } from '../team/capacity'
import { tickRelationships } from '../stakeholders/relationships'
import { tickAssumptions } from '../assumptions/validation'
import { driftSectorPressure, tickThreats } from '../threats/engine'
import { tickIncidents } from '../incidents/engine'
import { tickEvents } from '../events/engine'
import { evaluateCondition } from '../events/conditions'
import { openDecision } from '../decisions/open'
import { renderDecisionText } from '../decisions/describe'
import { effectsAsPaid } from '../decisions/cost'
import { pushMessage } from '../inbox/messages'
import { recomputeUnderstanding } from '../knowledge/discovery'
import { refreshHypothesisConfidence, refreshScenarioAssessments } from '../risk/review'
import { activeIncidents, createIncident } from '../incidents/create'
import { huntBlockedReason } from '../threats/hunt'
import { briefingOwed, lastBriefingDay } from '../incidents/board'

export interface TickResult {
  day: number
  pauseReasons: PauseReason[]
  /** Short lines for the day's briefing. */
  highlights: string[]
  shouldAutosave: boolean
  quarterEnded?: number
  yearEnded?: boolean
}

export const TICK_ORDER = [
  'advance-date',
  'refresh-resources',
  'apply-pending-effects',
  'business-objectives',
  'cyber-programmes',
  'delegated-work',
  'team-wellbeing',
  'stakeholders',
  'assumptions',
  'threat-pressure',
  'attack-paths',
  'incidents',
  'events',
  'inbox',
  'derived-risk',
  'auto-pause',
  'autosave',
] as const

export function tickDay(state: GameState, index: ContentIndex, holdYearEnd = false): TickResult {
  const rng = createRng(state.seed, state.rngCursor)
  const highlights: string[] = []
  const pauseReasons = new Set<PauseReason>()
  const queued: GameEffect[] = []

  // 1. Advance the date.
  state.currentDay += 1
  const day = state.currentDay

  // 2. Weekly/quarterly resource boundaries.
  let quarterEnded: number | undefined
  if (day % DAYS_PER_WEEK === 0) {
    state.resources.weekIndex += 1
    state.resources.focusRemaining = state.resources.focusPerWeek
  }
  // A paper still unwritten when the next quarter closes, or when the year
  // does, means the committee met without one. It used to cost nothing: a
  // player who never went to the board ended the year where one who filed
  // every paper did.
  if (day % DAYS_PER_QUARTER === 0 && state.reviews.pendingQuarter !== undefined) {
    const again = state.reviews.missedQuarters ?? 0
    state.reviews.missedQuarters = again + 1
    queued.push({ type: 'board.confidence', delta: -0.08 })
    // On the last day the review says it; a letter hoping it will not happen
    // again would arrive after the year it hopes about.
    if (day < CAMPAIGN_DAYS) pushMessage(state, {
      from: 'Sir Alan Whitcombe, Chair, Board Risk Committee',
      subject: again === 0 ? 'The committee met without your paper' : 'Again, no paper',
      body:
        again === 0
          ? 'The committee met without a paper from you. We discussed cyber risk anyway, which is to say we discussed what we had read in the newspapers. I would rather that did not happen again.'
          : 'The committee has met again without a paper from you. I have stopped assuming there is a good reason, and so have my colleagues.',
      type: 'board',
      priority: 'notable',
      relatedNodeIds: [],
    })
    state.reviews.pendingQuarter = undefined
  }
  if (day % DAYS_PER_QUARTER === 0 && day < CAMPAIGN_DAYS) {
    quarterEnded = Math.floor(day / DAYS_PER_QUARTER)
    state.reviews.pendingQuarter = quarterEnded
    pauseReasons.add('quarter-end')
  }

  // Give the player a full final day to submit, without changing the lapse.
  if (state.reviews.pendingQuarter !== undefined && day === (state.reviews.pendingQuarter + 1) * DAYS_PER_QUARTER - 2) pauseReasons.add('board-decision')

  // 3. Delayed consequences scheduled by earlier decisions.
  const duePending = state.pendingEffects.filter((entry) => entry.day <= day)
  if (duePending.length > 0) {
    state.pendingEffects = state.pendingEffects.filter((entry) => entry.day > day)
    for (const entry of duePending) {
      const outcome = applyEffects(state, entry.effects, { index, rng, source: entry.source })
      if (entry.note) highlights.push(entry.note)
      // A choice's delayed consequence was a toast, gone in a moment at
      // speed: "somebody senior has resigned" among them. It stays in the
      // inbox now, named for the decision it follows from.
      const decisionDef = entry.note && entry.source.startsWith('decision:') ? index.decision.get(entry.source.slice('decision:'.length)) : undefined
      if (decisionDef && entry.note) {
        pushMessage(state, {
          from: 'Nexora Group',
          subject: `Followed up: ${decisionDef.title}`,
          returnGroup: entry.returnGroup,
          body: entry.note,
          type: 'executive',
          priority: 'notable',
        })
      }
      if (entry.source === 'hiring') {
        const capacity = state.history.entries.findLast((record) => record.kind === 'capacity' && record.day === day)
        pushMessage(state, { from: 'People team', subject: 'Recruitment update', body: capacity?.summary ?? 'No further vacancy was filled at this review.', type: 'people', priority: 'notable' })
      }
      for (const interrupt of outcome.interrupts) pauseReasons.add(interrupt as PauseReason)
    }
  }

  // 4. Business objectives move whether or not security is watching.
  const objectiveResult = tickObjectives(state, index)
  for (const id of objectiveResult.achieved) {
    const def = index.objective.get(id)
    if (!def) continue
    highlights.push(`${def.name} delivered.`)
    // Said in a letter as a miss is, so the stop has something to show.
    const owner = def.ownerStakeholderId ? index.stakeholder.get(def.ownerStakeholderId) : undefined
    pushMessage(state, {
      from: owner ? `${owner.name}, ${owner.role}` : 'Nexora Group',
      subject: `Delivered: ${def.name}`,
      body: `${def.name} has been delivered. The annual review will count it among the objectives met.`,
      type: 'business',
      priority: 'notable',
      relatedNodeIds: [],
    })
  }
  if (objectiveResult.achieved.length + objectiveResult.failed.length > 0) pauseReasons.add('objective-outcome')
  for (const id of objectiveResult.atRisk) {
    const def = index.objective.get(id)
    if (def) highlights.push(`${def.name} is slipping.`)
  }
  // A missed objective used to pass in silence: delivery and slipping were
  // announced, and the first a player heard of a failure was the review.
  for (const id of objectiveResult.failed) {
    const def = index.objective.get(id)
    if (!def) continue
    const owner = def.ownerStakeholderId ? index.stakeholder.get(def.ownerStakeholderId) : undefined
    highlights.push(`${def.name} missed its date.`)
    pushMessage(state, {
      from: owner ? `${owner.name}, ${owner.role}` : 'Nexora Group',
      subject: `Missed: ${def.name}`,
      body: `${def.name} has missed the date the business set for it. It carries into next year, and the annual review will count it among the objectives missed.`,
      type: 'business',
      priority: 'notable',
      relatedNodeIds: [],
    })
  }
  for (const check of checkObjectiveGates(state, index)) {
    const def = index.objective.get(check.objectiveId)
    const gate = def?.gate
    if (!def || !gate) continue
    const owner = index.stakeholder.get(def.ownerStakeholderId)
    const text = check.met ? gate.met : gate.unmet
    queued.push(...check.effects)
    // A check that costs an objective 45 days stops a Skip ahead: it passed
    // silently inside 40-day jumps in eight runs (16fe0ee playtest, M-02).
    pauseReasons.add('objective-check')
    highlights.push(check.met ? `${def.name}: security sign-off given.` : `${def.name}: security check not cleared; delivery paused.`)
    pushMessage(state, {
      from: owner ? `${owner.name}, ${owner.role}` : 'Nexora Group',
      subject: text.subject,
      body: text.body,
      type: 'business',
      priority: 'notable',
      relatedNodeIds: [],
    })
  }
  recoverServiceHealth(state, index)

  // 5. Cyber programmes.
  const programmeResult = tickProgrammes(state, index, rng)
  queued.push(...programmeResult.effects)
  for (const milestone of programmeResult.milestones) {
    const programme = index.programme.get(milestone.programmeId)
    highlights.push(`${programme?.shortName ?? milestone.programmeId}: ${milestone.name} reached.`)
    pushMessage(state, {
      from: programme?.name ?? 'Programme office',
      subject: `Milestone: ${milestone.name}`,
      returnGroup: `programme:${milestone.programmeId}`,
      body: `${programme?.name ?? 'The programme'} reached ${milestone.name}.${supersededNote(state, index, milestone.programmeId, milestone.name)} Review the delivery path in Programmes; further milestones may still be outstanding.`,
      type: 'programme', priority: 'notable',
    })
  }
  for (const hold of programmeResult.held) {
    const programme = index.programme.get(hold.programmeId)
    const named = hold.blockers.map((blocker) => `${blocker.name} (${blocker.label.toLowerCase()}, ${money(blocker.budget)})`).join('; ')
    highlights.push(`${programme?.shortName ?? hold.programmeId} is held short of completion.`)
    pushMessage(state, {
      from: programme?.name ?? 'Programme office',
      subject: `Held short of completion: ${programme?.name ?? hold.programmeId}`,
      returnGroup: `programme:${hold.programmeId}`,
      body: `The programme has done all it can around ${hold.blockers.length === 1 ? 'this' : 'these'}: ${named}. It cannot finish, and its last milestone will not land, until ${hold.blockers.length === 1 ? 'it is' : 'they are'} paid for on the Programmes screen.`,
      type: 'programme',
      priority: 'notable',
    })
  }
  // Enquiries announce themselves when they finish; a programme, the largest
  // thing a player builds, used to finish with a toast about its last
  // milestone and nothing in the inbox.
  if (programmeResult.completed.length > 0) pauseReasons.add('programme-complete')
  for (const programmeId of programmeResult.completed) {
    const programme = index.programme.get(programmeId)
    if (!programme) continue
    const closedConstraints = programmeResult.completedWithBlockers.find((item) => item.programmeId === programmeId)
    const completionNote = closedConstraints ? ` The programme reached completion with these unresolved constraints: ${closedConstraints.names.join('; ')}. They closed with the completed programme; completion did not purchase a separate blocker fix.` : ''
    if (completionNote) state.history.entries.push({ day, kind: 'programme-blocker', refs: [programmeId], summary: `${programme.name}:${completionNote}` })
    const strengthened = [...new Set(programme.milestones.flatMap((m) => (m.controlEffects ?? []).map((e) => e.controlId)))]
      .map((id) => index.control.get(id)?.name.toLowerCase())
      .filter((name): name is string => Boolean(name))
    // Several control names carry their own "and" ("backup and recovery"),
    // so a list of them is counted and separated rather than run together.
    const counted = ['', 'one', 'two', 'three', 'four', 'five'][strengthened.length] ?? String(strengthened.length)
    const list = strengthened.length > 1 ? `${counted} controls: ${strengthened.join('; ')}` : (strengthened[0] ?? '')
    highlights.push(`${programme.shortName} delivered.`)
    pushMessage(state, {
      from: programme.name,
      subject: `Delivered: ${programme.name}`,
      returnGroup: `programme:${programmeId}`,
      body: list
        ? `${programme.name} is delivered. It strengthened ${list}. Controls drift when nothing maintains them, and an assessment is still the only way to know how well they now work.${completionNote}`
        : `${programme.name} is delivered. An assessment is still the only way to know how well what it built now works.${completionNote}`,
      type: 'programme',
      priority: 'notable',
    })
  }
  for (const blocker of programmeResult.newBlockers) {
    // Skip ahead ran past blockers, and two second-year playtesters first
    // heard of one from the reminder a week later. A blocker waits on the
    // player, so the clock stops for it as it does for a decision.
    pauseReasons.add('programme-blocked')
    const programme = index.programme.get(blocker.programmeId)
    highlights.push(`${programme?.shortName ?? blocker.programmeId} has hit a blocker: ${blocker.name}.`)
    pushMessage(state, {
      from: programme?.name ?? 'Programme office',
      subject: `Blocker: ${blocker.name}`,
      body: blocker.description,
      type: 'programme',
      priority: 'notable',
    })
  }

  // 6. Delegated work returns.
  const assignmentResult = tickAssignments(state, index, rng)
  queued.push(...assignmentResult.effects)
  for (const completed of assignmentResult.completed) {
    const leader = index.leader.get(completed.leaderId)
    // Say what came back, not only how well. Every enquiry in a year read end
    // to end reported "answered part of the question and raised others" and
    // nothing else; the findings were on another screen.
    const findings = enquiryFindings(state, index, completed)
    const retained = state.team.assignments.find((assignment) => assignment.id === completed.assignmentId)
    if (retained) retained.resultSummary = `${completed.summary}${findings}`
    pushMessage(state, {
      from: leader ? `${leader.name}, ${leader.role}` : 'Cyber team',
      subject: `Completed: ${completed.title}`,
      body: `${completed.summary}${findings}`,
      type: 'discovery',
      priority: 'notable',
    })
    highlights.push(`${completed.title} came back.`)
  }
  for (const delayed of assignmentResult.delayed) {
    highlights.push(`${delayed.title} has slipped by ${delayed.days} day${delayed.days === 1 ? '' : 's'}.`)
  }

  // 7. Team workload and morale. Committed capacity is recomputed first, from
  // the work that actually exists, so strain reflects assignments and live
  // programmes competing for the same people.
  refreshCommittedCapacity(state, index)
  updateTeamWellbeing(state)

  // 8. Stakeholders.
  tickRelationships(state)

  // 9. Assumptions. Invalidation forces reassessment and stops the clock.
  const assumptionResult = tickAssumptions(state, index)
  for (const invalidated of assumptionResult.invalidated) {
    pauseReasons.add('assumption-invalidated')
    highlights.push(
      invalidated.wasNeverTrue
        ? `An assumption you relied on was never true: ${invalidated.statement}`
        : `Assumption no longer holds: ${invalidated.statement}`,
    )
    pushMessage(state, {
      from: 'Cyber risk',
      // The two cases teach different lessons, so they are never worded alike.
      subject: invalidated.wasNeverTrue
        ? 'Something you relied on was never the case'
        : 'An assumption behind a past decision no longer holds',
      body: invalidated.wasNeverTrue
        ? `${invalidated.statement}\n\n${invalidated.reason}\n\nNothing has changed: this is how it always was, and it has only now come to light. The decisions that rested on it were taken on a belief rather than on evidence. They need revisiting.`
        : `${invalidated.statement}\n\n${invalidated.reason}\n\nThe decisions and risks that relied on it need reassessment. Risk, Assumptions shows which they are.`,
      type: 'assumption',
      priority: 'urgent',
      pinned: true,
    })
  }

  // 10. Threat pressure and 11. attack path progression.
  driftSectorPressure(state, rng)
  const threatResult = tickThreats(state, index, rng)
  for (const signal of threatResult.signals) {
    const node = index.node.get(signal.nodeId)
    const alreadyReported = state.flags[`signal.${signal.campaignId}.${signal.stage}`]
    if (alreadyReported) continue
    state.flags[`signal.${signal.campaignId}.${signal.stage}`] = true
    pushMessage(state, {
      from: 'Sentinel SOC',
      subject: signal.strength === 'clear' ? 'Confirmed suspicious activity' : 'Low-confidence anomaly',
      body:
        signal.strength === 'clear'
          ? `Analysts have confirmed unexplained activity associated with ${node?.name ?? 'an internal system'}. It does not match known administrative behaviour.`
          : `A weak signal has been raised around ${node?.name ?? 'an internal system'}. The analyst notes it may be benign; telemetry coverage here is partial.`,
      type: 'threat',
      priority: signal.strength === 'clear' ? 'urgent' : 'routine',
      relatedNodeIds: [signal.nodeId],
      signalCampaignId: signal.campaignId,
    })
    pauseReasons.add('soc-warning')
    // Whether a hunt was possible when the warning came, so the review does
    // not blame a hunt nobody could have commissioned (MJ-25).
    if (huntBlockedReason(state, index)) state.flags[`unhuntable.${signal.campaignId}.${signal.stage}`] = true
    if (signal.strength === 'clear') highlights.push('The SOC has confirmed suspicious activity.')
  }
  for (const campaignId of threatResult.disrupted) {
    const campaign = state.threats.campaigns.find((c) => c.id === campaignId)
    // An actor that gave up against a control was not pushed out by anyone,
    // and a control that holds should not pass unremarked: the player saw the
    // activity start, so they hear that it stopped and why.
    if (campaign?.detected && campaign.heldAt) {
      const node = state.organisation.nodes[campaign.heldAt]?.discovered ? index.node.get(campaign.heldAt) : undefined
      pushMessage(state, {
        from: 'Sentinel SOC',
        subject: 'The attempt did not get through',
        body: `The activity we raised has stopped, at ${node?.name ?? 'an internal system'}. Nobody pushed them out: whatever they were trying there did not get through, and they appear to have given up on it.`,
        type: 'threat',
        priority: 'notable',
        relatedNodeIds: node ? [campaign.heldAt] : [],
      })
      highlights.push('Suspicious activity has stopped.')
    } else if (campaign?.detected) {
      highlights.push('Suspicious activity has stopped after intervention.')
    }
  }
  for (const breach of threatResult.breaches) {
    const campaign = state.threats.campaigns.find((c) => c.id === breach.campaignId)
    // A second campaign reaching the same kind of harm while the first is
    // still being handled joins that response rather than opening another:
    // two actors on the customer data two days apart asked every response
    // decision twice and spent a debrief on the copy (80611b8 playtest, MJ-13).
    const running = activeIncidents(state).find((i) => i.familyId === breach.familyId && i.phase !== 'debrief')
    if (running) {
      if (campaign) campaign.incidentId = running.id
      continue
    }
    const incident = createIncident(state, index, {
      familyId: breach.familyId,
      campaign,
      actorId: breach.actorId,
      pathId: breach.pathId,
      detected: campaign?.detected ?? false,
    })
    if (incident) {
      pauseReasons.add('incident')
      highlights.push('An incident has begun.')
    }
  }
  // An incident floor, part of the threat step (owner, 25 November: design
  // issue F). The live campaign furthest along breaks through; with none
  // live, a route is drawn from the seeded stream.
  // The day is spread over the two months before the floor, read from the
  // seed rather than drawn, so the seeded stream every other draw uses is
  // untouched: a fixed day put the first incident on 1 July in most years.
  // A situation can set one too: a Guided year after the breach had no
  // incident at all (427b290 playtest, MJ-21; owner, 28 November).
  const situationFloor = typeof state.flags['situation.incident-floor-day'] === 'number' ? state.flags['situation.incident-floor-day'] as number : undefined
  const profileFloor = DIFFICULTY_PROFILES[state.difficulty].incidentFloorDay
  const floor = profileFloor === undefined ? situationFloor : situationFloor === undefined ? profileFloor : Math.min(profileFloor, situationFloor)
  const floorDay = floor === undefined ? undefined : floor - (seedHash(`${state.seed}:${state.year ?? 1}`) % 61)
  if (floorDay !== undefined && day >= floorDay && state.flags['incident.floor'] !== true
    && !Object.values(state.incidents.incidents).some((incident) => incident.startedDay >= 0)) {
    state.flags['incident.floor'] = true
    const live = state.threats.campaigns
      .filter((campaign) => !campaign.disrupted && !campaign.incidentId && index.attackPath.has(campaign.pathId))
      .sort((a, b) => b.stepIndex - a.stepIndex || a.startedDay - b.startedDay)[0]
    const path = live ? index.attackPath.get(live.pathId)! : rng.pick(index.content.attackPaths)
    const incident = createIncident(state, index, {
      familyId: path.incidentFamilyId,
      campaign: live,
      actorId: live?.actorId,
      pathId: path.id,
      detected: live?.detected ?? false,
    })
    if (incident) {
      pauseReasons.add('incident')
      highlights.push('An incident has begun.')
    }
  }
  queued.push(...threatResult.effects)

  // 12. Incidents progress.
  const incidentResult = tickIncidents(state, index, rng)
  queued.push(...incidentResult.effects)
  for (const transition of incidentResult.transitions) {
    highlights.push(transition.note)
    const incident = state.incidents.incidents[transition.incidentId]
    const family = incident ? index.incidentFamily.get(incident.familyId) : undefined
    pushMessage(state, {
      from: 'Incident response',
      subject: `${family?.name ?? 'Incident'}: ${transition.phase}`,
      incidentId: transition.incidentId,
      body: transition.note,
      type: 'incident',
      priority: transition.phase === 'closed' ? 'notable' : 'critical',
      pinned: transition.phase !== 'closed',
    })
    if (transition.phase === 'closed') pauseReasons.add('incident-closed')
  }
  for (const finding of incidentResult.findings) {
    pushMessage(state, {
      from: finding.from,
      incidentId: finding.incidentId,
      subject: finding.subject,
      body: finding.body,
      type: finding.board ? 'board' : 'incident',
      priority: finding.board ? 'notable' : 'critical',
    })
  }
  for (const { decisionId, incidentId } of incidentResult.openDecisionIds) {
    const decision = openDecision(state, index, decisionId, { deadlineDays: 2, incidentId })
    if (decision) {
      // Stops the clock as every other decision does: an incident command
      // decision opened inside a 4x run and lapsed unseen two days later
      // (46d1019 playtest, MJ-45).
      pauseReasons.add('decision-deadline')
      const def = index.decision.get(decisionId)
      pushMessage(state, {
        from: 'Incident response',
        incidentId,
        subject: def?.title ?? 'Response decision required',
        body: def?.description ?? '',
        type: 'incident',
        priority: 'critical',
        decisionId: decision.id,
        pinned: true,
      })
    }
  }
  if (incidentResult.interrupts) pauseReasons.add('incident')

  // 13. Conditional events, and 14. the inbox traffic they generate.
  const eventResult = tickEvents(state, index, rng)
  for (const fired of eventResult.fired) {
    const outcome = applyEffects(state, fired.effects, { index, rng, source: `event:${fired.def.id}` })
    for (const interrupt of outcome.interrupts) pauseReasons.add(interrupt as PauseReason)

    // The latest closed incident this decision has not yet been asked about,
    // so a second incident gets its own reflection (19 November).
    const closed = fired.def.incidentContext === 'latest-closed'
      ? Object.values(state.incidents.incidents).filter((entry) => entry.phase === 'closed')
        .sort((a, b) => (b.resolvedDay ?? b.phaseEnteredDay) - (a.resolvedDay ?? a.phaseEnteredDay))
      : []
    const incident = closed.find((entry) => !Object.values(state.decisions.decisions).some((d) => d.defId === fired.def.decisionId && d.incidentId === entry.id)) ?? closed[0]
    const incidentId = incident?.id
    let decisionRuntimeId: string | undefined
    if (fired.def.decisionId) {
      const decision = openDecision(state, index, fired.def.decisionId, { eventId: fired.def.id, incidentId })
      decisionRuntimeId = decision?.id
      if (decision) pauseReasons.add('decision-deadline')
    }
    const wording = eventWording(fired.def, state.events.firedCount?.[fired.def.id] ?? 1)
    // A threat letter about a system a live intrusion is crossing is a
    // warning about that intrusion: it gets the SOC card and the debrief's
    // link, as the SOC's own signals do. Seven runs had SOC mail only in the
    // Inbox, and debriefs with "no exact warning link" (427b290 playtest,
    // MJ-04).
    const onRoute = fired.def.type === 'threat' && fired.def.relatedNodeIds.length > 0
      ? state.threats.campaigns.find((campaign) => !campaign.disrupted && !campaign.incidentId
        && index.attackPath.get(campaign.pathId)?.steps.some((step) => fired.def.relatedNodeIds.includes(step.nodeId)))
      : undefined
    if (onRoute) {
      state.flags[`signal.${onRoute.id}.event-${fired.def.id}`] = true
      if (huntBlockedReason(state, index)) state.flags[`unhuntable.${onRoute.id}.event-${fired.def.id}`] = true
      pauseReasons.add('soc-warning')
    }
    // Urgent threat mail stops the clock too, on a route or not: a supplier
    // compromise in the sector passed inside a 4x run, 63 days before the
    // supplier incident (57c9605 playtest, MJ-04).
    if (fired.def.type === 'threat' && (fired.def.priority === 'urgent' || fired.def.priority === 'critical')) pauseReasons.add('soc-warning')
    // The overload message comes from whoever runs the overloaded function; it
    // was signed by the SOC head while the decision it opened named engineering.
    pushMessage(state, {
      incidentId,
      from: renderDecisionText(fired.def.from, state, index),
      subject: wording.title,
      body: renderDecisionText(wording.body, state, index, { incidentId }),
      type: fired.def.type,
      priority: fired.def.priority,
      decisionId: decisionRuntimeId,
      relatedNodeIds: fired.def.relatedNodeIds,
      eventId: fired.def.id,
      signalCampaignId: onRoute?.id,
      returnGroup: fired.returnGroup,
      pinned: fired.def.priority === 'critical',
    })
    if (fired.def.priority === 'urgent' || fired.def.priority === 'critical') {
      highlights.push(fired.def.title)
    }
  }

  // Apply everything queued by subsystems through the one reducer.
  if (queued.length > 0) {
    const outcome = applyEffects(state, queued, { index, rng, source: 'tick' })
    for (const interrupt of outcome.interrupts) pauseReasons.add(interrupt as PauseReason)
  }

  // Control drift: unmaintained controls decay.
  const maintained = maintainedControlIds(state, index)
  for (const def of index.content.controls) {
    const runtime = state.controls.controls[def.id]
    if (runtime) applyDrift(runtime, def, maintained.has(def.id))
  }

  // 15. Derived risk information.
  recomputeUnderstanding(state, index)
  const reviewResult = refreshScenarioAssessments(state, index)
  refreshHypothesisConfidence(state)
  for (const worse of reviewResult.materiallyWorse) {
    const def = index.riskScenario.get(worse.scenarioId)
    if (def) highlights.push(`${def.title} has moved materially.`)
  }
  // A temporary acceptance that has run out is a decision arising from the
  // player's own position: renew it on the same assumptions, look again, or
  // let it sit. Opened here rather than by an event so it lands when the
  // period the player chose ends, which for a Q1 acceptance is the back half
  // of the year. One at a time: a second expiry while one is open waits for
  // its own review day rather than stacking.
  for (const scenarioId of reviewResult.expiredAcceptances) {
    const def = index.riskScenario.get(scenarioId)
    if (!def) continue
    const alreadyOpen = state.decisions.openIds.some((id) => state.decisions.decisions[id]?.defId === 'dec-acceptance-renewal')
    if (!alreadyOpen && index.decision.get('dec-acceptance-renewal')) {
      openDecision(state, index, 'dec-acceptance-renewal', { scenarioId, deadlineDays: 14 })
      pauseReasons.add('decision-deadline')
    }
    pushMessage(state, {
      from: 'Nexora Group',
      subject: `Your acceptance of ${def.title} has run out`,
      body: `You accepted it on a stated rationale and a set of assumptions. The period you gave it has ended; it is back on the register as open until you decide again.`,
      type: 'assumption',
      priority: 'urgent',
    })
    state.history.entries.push({
      day: state.currentDay,
      kind: 'acceptance-expired',
      summary: `The acceptance of ${def.title} ran out.`,
      refs: [scenarioId],
    })
  }

  // Decision deadlines: an unanswered decision resolves itself, badly.
  for (const decisionId of [...state.decisions.openIds]) {
    const decision = state.decisions.decisions[decisionId]
    if (!decision?.deadlineDay) continue
    if (day < decision.deadlineDay) {
      if (day === decision.deadlineDay - 1) pauseReasons.add('decision-deadline')
      continue
    }
    resolveByDefault(state, index, decisionId, rng)
    highlights.push('A decision was taken out of your hands by the deadline passing.')
  }

  // An incident briefing falling due stops the clock on its last day, as a
  // decision's deadline does. It was an inline line on the incident card and
  // lapsed inside a 1x run (576dc10 playtest, MJ-45).
  for (const incident of activeIncidents(state)) {
    const family = index.incidentFamily.get(incident.familyId)
    if (family && briefingOwed(incident, family) && lastBriefingDay(incident) === day) pauseReasons.add('board-briefing')
  }
  // Urgent letters and board letters stop the clock as urgent threat mail
  // does. December Skips ran to 31 December past both (576dc10, MN-127).
  if (pauseReasons.size === 0 && state.inbox.messages.some((message) => message.day === day
    && message.type !== 'incident' && (message.type === 'board' || message.priority === 'urgent' || message.priority === 'critical'))) pauseReasons.add('urgent-mail')

  // 16. Auto-pause and bookkeeping.
  if (day % DAYS_PER_WEEK === 0) {
    state.history.weekly.push({
      day,
      residualExposure: averageResidual(state),
      boardConfidence: state.stakeholders.boardConfidence,
      teamStrain: averageStrain(state),
      budgetRemaining: state.resources.budgetRemaining,
      programmeProgress: averageProgrammeProgress(state),
      threatPressure: state.threats.sectorPressure,
    })
    if (state.history.weekly.length > 80) state.history.weekly.shift()
  }
  // Receipts must not shorten the operational evidence used by the annual review.
  const checkpoints = state.history.entries.filter((entry) => entry.kind === 'programme-review')
  const resources = state.history.entries.filter((entry) => ['budget', 'capacity', 'programme-blocker'].includes(entry.kind))
  const operational = state.history.entries.filter((entry) => !['programme-review', 'budget', 'capacity', 'programme-blocker'].includes(entry.kind))
  if (operational.length > 600 || resources.length > 120) {
    state.history.entries = [
      ...checkpoints,
      ...resources.slice(-120),
      ...(operational.length > 600 ? operational.slice(-500) : operational),
    ].sort((a, b) => a.day - b.day)
  }

  let yearEnded = false
  if (day >= CAMPAIGN_DAYS) {
    yearEnded = true
    state.finished = !holdYearEnd
    pauseReasons.add('year-end')
  }

  state.rngCursor = rng.cursor
  const reasons = [...pauseReasons]
  if (reasons.length > 0) {
    state.paused = true
    state.speed = 'paused'
    state.pauseReasons = reasons
  } else {
    state.pauseReasons = []
  }

  return {
    day,
    pauseReasons: reasons,
    highlights: highlights.slice(0, 12),
    shouldAutosave: day % 7 === 0 || reasons.length > 0,
    quarterEnded,
    yearEnded,
  }
}

/** A decision left to expire takes the authored default, with a trust cost. */
function resolveByDefault(
  state: GameState,
  index: ContentIndex,
  decisionId: string,
  rng: ReturnType<typeof createRng>,
  yearClose = false,
): void {
  const decision = state.decisions.decisions[decisionId]
  if (!decision) return
  const def = index.decision.get(decision.defId)
  if (!def) return
  // The default has to be one the year allows: next year's priorities
  // defaulted to leading with the programmes you are running, for a player
  // who had run none.
  const open = (o: (typeof def.options)[number]) =>
    !o.requirements?.condition || evaluateCondition(state, index, o.requirements.condition)
  const authored = def.options.find((o) => o.id === def.defaultOptionId)
  const option = authored && open(authored) ? authored : (def.options.find(open) ?? authored ?? def.options[0])
  if (!option) return

  decision.selectedOptionId = option.id
  decision.resolvedDay = state.currentDay
  decision.resolvedByDefault = true
  state.decisions.openIds = state.decisions.openIds.filter((id) => id !== decisionId)
  state.decisions.resolvedIds.push(decisionId)

  applyEffects(state, effectsAsPaid(state, option), {
    index,
    rng,
    source: `decision-default:${def.id}`,
    decisionId,
    linkedScenarioId: decision.scenarioId,
  })
  for (const delayed of option.delayedEffects ?? []) {
    state.pendingEffects.push({
      id: `pending-${decisionId}-${delayed.dayOffset}`,
      day: scheduledEffectDay(state, delayed, decisionId),
      effects: delayed.effects,
      note: delayed.note,
      source: `decision:${def.id}`,
      returnGroup: `${state.year ?? 1}:decision:${def.id}`,
    })
  }
  state.history.decisionsLog.push({
    day: state.currentDay,
    decisionId,
    optionId: option.id,
    rationaleTagIds: [],
  })
  state.history.entries.push({
    day: state.currentDay,
    kind: 'decision-lapsed',
    summary: yearClose ? `${def.title} was left unanswered at year close; the organisation defaulted to "${option.label}".` : `${def.title} lapsed; the organisation defaulted to "${option.label}".`,
    refs: [decisionId],
  })

  // Tell the player, in the channel everything else arrives through. This was
  // a history line and nothing more: it appeared in the Briefing's four-item
  // "Recently" list and rolled off within days, so a player who missed a
  // deadline learned what the organisation had chosen for them on 31 December,
  // when the review counted it against them. A consequential thing with your
  // name on it is a message, not a footnote.
  pushMessage(state, {
    from: 'Nexora Group',
    subject: `Decided without you: ${def.title}`,
    body: `${yearClose ? 'You closed the year with this unanswered' : 'The deadline passed with no answer from you'}, so the organisation went with "${option.label}". ${option.description} It is recorded as your decision by default, and the annual review will read it that way.`,
    type: 'executive',
    priority: 'urgent',
    decisionId,
  })
}

function averageResidual(state: GameState): number {
  const values = Object.values(state.risks.scenarios)
    .map((s) => s.lastAssessed?.residual)
    .filter((v): v is number => typeof v === 'number')
  if (values.length === 0) return 0
  return clamp01(values.reduce((sum, v) => sum + v, 0) / values.length)
}

function averageStrain(state: GameState): number {
  let committed = 0
  let capacity = 0
  for (const fn of Object.values(state.team.functions)) {
    committed += fn.committed
    capacity += fn.capacity
  }
  return capacity > 0 ? clamp01(committed / capacity) : 0
}

function averageProgrammeProgress(state: GameState): number {
  const values = Object.values(state.programmes.programmes)
    .filter((p) => p.status !== 'proposed')
    .map((p) => p.progress)
  if (values.length === 0) return 0
  return clamp01(values.reduce((sum, v) => sum + v, 0) / values.length)
}

/** The words a recurring message uses on its nth firing, counting from one. */
export function eventWording(def: GameEventDef, occurrence: number): { title: string; body: string } {
  const texts = [{ title: def.title, body: def.body }, ...(def.variants ?? [])]
  const text = texts[(Math.max(1, occurrence) - 1) % texts.length]!
  return { title: text.title ?? def.title, body: text.body }
}

/** Close without another tick; acknowledged defaults retain their authored effects. */
export function closePlayedYear(state: GameState, index: ContentIndex, allowUnanswered: boolean): boolean {
  if (state.finished || state.currentDay !== CAMPAIGN_DAYS || (state.decisions.openIds.length > 0 && !allowUnanswered)) return false
  const rng = createRng(state.seed, state.rngCursor)
  for (const id of [...state.decisions.openIds]) resolveByDefault(state, index, id, rng, true)
  state.rngCursor = rng.cursor
  state.finished = true
  state.paused = true
  state.speed = 'paused'
  state.pauseReasons = ['year-end']
  return true
}

/** A stable number from a string, for spreading a fixed day without drawing from the stream. */
function seedHash(text: string): number {
  let hash = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

/** "This replaces your decision to leave it in place": a milestone that undoes an earlier choice says so. */
function supersededNote(state: GameState, index: ContentIndex, programmeId: string, milestoneName: string): string {
  const def = index.programme.get(programmeId)?.milestones.find((milestone) => milestone.name === milestoneName)
  const rule = def?.supersedes
  if (!rule) return ''
  const taken = Object.values(state.decisions.decisions).find((decision) => decision.defId === rule.decisionId && decision.selectedOptionId && rule.optionIds.includes(decision.selectedOptionId))
  if (!taken) return ''
  const decisionDef = index.decision.get(rule.decisionId)
  const option = decisionDef?.options.find((item) => item.id === taken.selectedOptionId)
  return ` It replaces what you chose in "${decisionDef?.title ?? rule.decisionId}" ("${option?.label ?? ''}"): the programme has done what that choice left undone.`
}

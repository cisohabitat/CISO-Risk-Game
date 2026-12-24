/**
 * Business objectives run whether or not the CISO helps (plan §20). Security
 * can protect, enable, delay or condition them — and the annual review reports
 * business outcomes alongside risk outcomes, so "block everything" loses.
 */
import { DIFFICULTY_PROFILES } from '../engine/setup'
import type { ContentIndex, GameEffect, GameState } from '../types'
import { clamp01 } from '../types'
import { evaluateCondition } from '../events/conditions'

/** Weight of the patience shortfall in delivery friction. Tuned on the ladder. */
const TOLERANCE_DRAG = 0.02
/**
 * How much each running security programme slows every objective, times its
 * own `businessFriction`. At 0.25, identity and ransomware together used up an
 * objective's whole schedule margin, so a player who built the usual two
 * programmes met 0–3 of 5 objectives at 87–97% delivered while a cost-cutter
 * met all five (15-run playtest, November). The funding preview uses the same daily cost
 * so it stays accurate when the balance changes.
 */
export function programmeDrag(businessFriction: number): number {
  return businessFriction * 0.08
}

export interface ObjectiveTickResult {
  achieved: string[]
  failed: string[]
  atRisk: string[]
}

/** How far an objective delivers before its security check has run. */
export const GATE_HOLD = 0.99

export function tickObjectives(state: GameState, index: ContentIndex): ObjectiveTickResult {
  const result: ObjectiveTickResult = { achieved: [], failed: [], atRisk: [] }

  for (const def of index.content.objectives) {
    const runtime = state.business.objectives[def.id]
    if (!runtime) continue
    if (runtime.status === 'achieved' || runtime.status === 'failed') continue

    // Delivery starts shortly after the year begins; these are the plans the
    // business already had when the CISO arrived.
    const startDay = Math.round(def.targetDay * 0.12)
    if (runtime.status === 'planned' && state.currentDay >= startDay) runtime.status = 'active'
    if (runtime.status === 'planned') continue

    if (state.currentDay > runtime.targetDay) {
      runtime.status = 'failed'
      result.failed.push(def.id)
      continue
    }

    const remaining = Math.max(1, runtime.targetDay - state.currentDay)
    const needed = 1 - runtime.progress
    const requiredRate = needed / remaining

    // Security friction. Live disruption, the drag of concurrent security
    // programmes, and an organisation that has run out of patience all slow
    // delivery. This is the mechanism that makes "secure everything" cost
    // something the business can see.
    let friction = 0
    for (const nodeId of def.dependencyNodeIds) {
      const health = state.business.serviceHealth[nodeId]
      if (health !== undefined) friction += (1 - health) * 0.8
    }
    for (const programme of Object.values(state.programmes.programmes)) {
      if (programme.status !== 'active' && programme.status !== 'at-risk') continue
      const programmeDef = index.programme.get(programme.id)
      if (!programmeDef) continue
      friction += programmeDrag(programmeDef.businessFriction)
    }
    // How much patience the organisation has left for security work, as a
    // standing drag rather than a cliff. The old term bit only below 0.45,
    // which sits between the three profiles' starting values, so it fired on
    // 0 days of 364 on two of the three modes and made the dial describe
    // nothing. Reading the shortfall from full patience makes it monotone
    // across the ladder, and small enough that difficulty is not bought by
    // punishing the business.
    friction += (1 - state.stakeholders.operationalTolerance) * TOLERANCE_DRAG
    const support = runtime.securitySupported ? 1.1 : 1
    // The nominal rate is set against the ORIGINAL target, so a delay pushes the
    // delivery date out rather than quietly making the objective easier.
    const span = Math.max(30, def.targetDay - startDay)
    const rate = (1 / (span * DIFFICULTY_PROFILES[state.difficulty].deliverySchedule)) * support * clamp01(1 - friction)
    // A delay owed from before there was progress to take it from.
    const owed = runtime.delayOwedDays ?? 0
    if (owed > 0) runtime.delayOwedDays = owed - 1
    else runtime.progress = clamp01(runtime.progress + rate)
    // An objective with a security check still to come waits for it. Idle
    // delivery finished the Kestrel join on day 206 and the Nordic launch on
    // day 230, before their checks on days 230 and 235, so the checks never
    // ran for the player they were written for (80611b8 playtest, MJ-03).
    if (def.gate && runtime.gate === undefined) runtime.progress = Math.min(runtime.progress, GATE_HOLD)

    if (runtime.progress >= 1) {
      runtime.status = 'achieved'
      result.achieved.push(def.id)
      continue
    }
    const wasAtRisk = runtime.status === 'at-risk'
    if (requiredRate > rate * 1.35) {
      runtime.status = 'at-risk'
      if (!wasAtRisk) result.atRisk.push(def.id)
    } else if (wasAtRisk) {
      runtime.status = 'active'
    }
  }
  return result
}

export interface GateCheck {
  objectiveId: string
  met: boolean
  effects: GameEffect[]
}

/**
 * Security gates on objectives (owner, 17 November). An idle year used to
 * meet every objective unless an incident landed, and was then rated
 * Difficult beside a 5/5: the business did not depend on security at all.
 * A gate is checked once, on its day, for an objective still in delivery;
 * the change goes through the effect reducer.
 */
export function checkObjectiveGates(state: GameState, index: ContentIndex): GateCheck[] {
  const checks: GateCheck[] = []
  for (const def of index.content.objectives) {
    const gate = def.gate
    const runtime = state.business.objectives[def.id]
    if (!gate || !runtime || runtime.gate !== undefined || state.currentDay < gate.checkDay) continue
    if (runtime.status !== 'active' && runtime.status !== 'at-risk') continue
    const met = evaluateCondition(state, index, gate.condition)
    runtime.gate = met ? 'met' : 'unmet'
    checks.push({
      objectiveId: def.id,
      met,
      effects: met
        ? [{ type: 'objective.progress', objectiveId: def.id, delta: gate.progress }]
        : [{ type: 'objective.delay', objectiveId: def.id, days: gate.delayDays, cause: `the security check by ${gate.by}` }],
    })
  }
  return checks
}

/** Service health recovers gradually once an incident stops suppressing it. */
export function recoverServiceHealth(state: GameState, index: ContentIndex): void {
  const suppressed = new Set<string>()
  for (const incident of Object.values(state.incidents.incidents)) {
    if (incident.phase === 'closed' || incident.phase === 'debrief') continue
    for (const serviceId of incident.affectedServiceIds) {
      const service = index.service.get(serviceId)
      if (service) suppressed.add(service.nodeId)
    }
  }
  for (const [nodeId, health] of Object.entries(state.business.serviceHealth)) {
    if (suppressed.has(nodeId)) {
      state.business.outageDays[nodeId] = (state.business.outageDays[nodeId] ?? 0) + (health < 0.85 ? 1 : 0)
      continue
    }
    if (health < 1) state.business.serviceHealth[nodeId] = clamp01(health + 0.06)
  }
}

export function objectiveStatusLabel(status: string): string {
  switch (status) {
    case 'planned':
      return 'Planned'
    case 'active':
      return 'In delivery'
    case 'at-risk':
      return 'At risk'
    case 'achieved':
      return 'Achieved'
    default:
      return 'Missed'
  }
}

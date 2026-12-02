/**
 * Shared primitive vocabulary for the simulation.
 *
 * Domain rule: the engine reasons in unit-interval numbers (0..1) and converts
 * to qualitative bands only at the presentation boundary. Nothing in the UI
 * should ever render a raw internal number as a "score" (plan §2.9).
 */

export type Unit = number // conventionally clamped to 0..1

export type RiskBand = 'low' | 'moderate' | 'elevated' | 'high' | 'severe'
export type Criticality = 'low' | 'medium' | 'high' | 'critical'
export type ConfidenceBand = 'low' | 'medium' | 'high'
export type ScenarioConfidence = 'limited' | 'moderate' | 'strong'
export type RelationshipBand = 'resistant' | 'cautious' | 'neutral' | 'supportive' | 'trusted'
export type CapacityBand = 'available' | 'committed' | 'stretched' | 'overloaded' | 'breaking'
export type Difficulty = 'guided' | 'ciso' | 'high-pressure'
export type GameSpeed = 'paused' | '1x' | '2x' | '4x'

export type CyberFunction =
  | 'soc'
  | 'engineering'
  | 'architecture'
  | 'grc'
  | 'iam'
  | 'incident-response'

export const CYBER_FUNCTIONS: CyberFunction[] = [
  'soc',
  'engineering',
  'architecture',
  'grc',
  'iam',
  'incident-response',
]

export type CapacityDemand = Partial<Record<CyberFunction, number>>

export type OrgNodeType =
  | 'objective'
  | 'service'
  | 'application'
  | 'infrastructure'
  | 'cloud-platform'
  | 'identity'
  | 'network-zone'
  | 'supplier'
  | 'data-set'
  | 'control'

export type OrgEdgeType =
  | 'depends_on'
  | 'authenticates_via'
  | 'hosted_on'
  | 'administered_by'
  | 'connected_to'
  | 'supplied_by'
  | 'processes_data_for'
  | 'protects'
  | 'monitors'

export type EvidenceSourceType =
  | 'vulnerability'
  | 'audit'
  | 'threat-intel'
  | 'recovery-test'
  | 'architecture'
  | 'unsupported-technology'
  | 'supplier'
  | 'soc-signal'
  | 'staff-observation'
  | 'control-test'
  | 'business'
  | 'incident'

export type ControlCategory =
  | 'identity'
  | 'privileged-access'
  | 'network'
  | 'endpoint'
  | 'detection'
  | 'recovery'
  | 'third-party'
  | 'vulnerability'
  | 'cloud'

export type AttackTechnique =
  | 'phishing'
  | 'credential-stuffing'
  | 'supplier-remote-access'
  | 'exploit-public-app'
  | 'privilege-abuse'
  | 'lateral-movement'
  | 'data-exfiltration'
  | 'encryption-impact'
  | 'persistence'

export type CampaignStage =
  | 'interest'
  | 'reconnaissance'
  | 'initial-access'
  | 'foothold'
  | 'lateral-movement'
  | 'target-access'
  | 'action-on-objective'

export const CAMPAIGN_STAGES: CampaignStage[] = [
  'interest',
  'reconnaissance',
  'initial-access',
  'foothold',
  'lateral-movement',
  'target-access',
  'action-on-objective',
]

export type EventType =
  | 'business'
  | 'threat'
  | 'programme'
  | 'people'
  | 'supplier'
  | 'executive'
  | 'board'
  | 'discovery'
  | 'incident'
  | 'assumption'

export type EventPriority = 'routine' | 'notable' | 'urgent' | 'critical'

export type IncidentPhase =
  | 'signal'
  | 'escalation'
  | 'response'
  | 'containment'
  | 'consequence'
  | 'recovery'
  | 'debrief'
  | 'closed'

export type PauseReason =
  | 'pending-decision'
  | 'incident'
  | 'board-decision'
  | 'decision-deadline'
  | 'assumption-invalidated'
  | 'programme-blocked'
  /** A business security check on an objective ran today (16fe0ee playtest, M-02). */
  | 'objective-check'
  /**
   * The SOC raised a warning today. Warnings were mail only, passed inside
   * long skips, and the review then asked why nobody hunted (owner,
   * 25 November: design issues A and B).
   */
  | 'soc-warning'
  /** An incident closed today, and its debrief is ready. */
  | 'incident-closed'
  /** An objective was met or missed today, or a programme finished: they
   * passed inside 30- and 50-day jumps in silence (427b290 playtest, MJ-02). */
  | 'objective-outcome'
  | 'programme-complete'
  /** An urgent letter, or one from the board, arrived today. Only urgent
   * threat mail stopped the clock, so December Skips ran to 31 December past
   * urgent engineering letters and board letters (576dc10 playtest, MN-127). */
  | 'urgent-mail'
  /** An incident's board briefing falls due tomorrow and nobody has given
   * it: the deadline lapsed inside a 1x run (576dc10 playtest, MJ-45). */
  | 'board-briefing'
  /** Skip ahead ran three weeks without anything stopping it. */
  | 'skip-limit'
  | 'quarter-end'
  | 'year-end'
  | 'player'

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  if (value < 0) return 0
  if (value > 1) return 1
  return value
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

/** Day 0 is the first day in post. The MVP campaign is one 364-day year. */
/**
 * Budget in the words the game uses. It lives here rather than in
 * `src/lib/formatting` because the engine needs it — an option that is refused
 * for cost has to say what the cost was — and that module reaches into
 * `@/components`, which engine code may not import. `labels.ts` re-exports this
 * one so there is still a single implementation.
 */
export function money(amount: number): string {
  // Two places where tenths would hide a change: a £60k refund read "£3.4m
  // available (was £3.4m)", and £2.38m read as £2.4m (80611b8 playtest, MN-01).
  if (Math.abs(amount) >= 1000) {
    const rounded = Math.round(amount / 10) * 10
    return `£${(rounded / 1000).toFixed(rounded % 1000 === 0 ? 0 : rounded % 100 === 0 ? 1 : 2)}m`
  }
  return `£${Math.round(amount)}k`
}

/** Rounds to pence, so repeated budget arithmetic cannot drift. */
export function round2(value: number): number {
  return Math.round(value * 100) / 100
}

export const CAMPAIGN_DAYS = 364
export const DAYS_PER_WEEK = 7
export const DAYS_PER_QUARTER = 91

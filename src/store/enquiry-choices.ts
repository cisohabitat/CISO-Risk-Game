import { availableCapacity, roomForOneEnquiry } from '@/game/team/capacity'
import { evaluateCondition } from '@/game/events/conditions'
import type { ContentIndex, CyberFunction, GameState, InvestigationDef } from '@/game/types'
import { enquirySpeaksTo, topConcerns } from './selectors'

/** The Briefing and Risk use the same shortlist and resource checks. */
export function enquiryChoices(state: GameState, index: ContentIndex) {
  const topConcern = topConcerns(state, index, 1)[0]?.id
  const available = index.content.investigations.filter((investigation) => {
    if (investigation.requiresCondition && !evaluateCondition(state, index, investigation.requiresCondition)) return false
    if (!investigation.repeatable && state.team.assignments.some((a) => a.refId === investigation.id && a.status !== 'abandoned')) return false
    return true
  })

  // One enquiry always fits: the team makes room for it (46d1019 playtest, MN-88).
  const capacityShort = (investigation: InvestigationDef) => !roomForOneEnquiry(state, investigation.capacityPerDay, investigation.id) &&
    Object.entries(investigation.capacityPerDay).some(
      ([fn, demand]) => (demand ?? 0) > availableCapacity(state, fn as CyberFunction),
    )

  const affordable = available.filter((investigation) => !capacityShort(investigation) && state.resources.focusRemaining >= investigation.focusCost && state.resources.budgetRemaining >= investigation.budgetCost)
  const linked = affordable.filter((investigation) => topConcern && enquirySpeaksTo(state, index, investigation.id).some((risk) => risk.id === topConcern))
  const next = [...linked, ...affordable].find((def) =>
    !state.team.assignments.some((work) => work.refId === def.id && work.status !== 'abandoned'))
  const starter = [...new Map([...(next ? [next] : []), ...linked, ...affordable, ...available].map((investigation) => [investigation.id, investigation])).values()].slice(0, 3)
  const concern = next && enquirySpeaksTo(state, index, next.id).find((risk) => risk.id === topConcern)
  return { topConcern, available, capacityShort, starter, next, concern }
}

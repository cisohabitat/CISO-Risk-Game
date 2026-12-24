import { enquiryChoices } from '@/store/enquiry-choices'
import { money } from '@/lib/formatting/labels'
import { Button } from '@/components/ui/primitives'
import { useCampaignIndex, useGameStore } from '@/store/game-store'
import { DIFFICULTY_PROFILES } from '@/game/engine/setup'
import { objectivePace } from '@/game/business/pace'
import { DAYS_PER_QUARTER } from '@/game/types'
import { formatGameDate } from '@/game/time'

export function DeliveryWatch() {
  const state = useGameStore((store) => store.state)
  const index = useCampaignIndex()
  if (!state || state.finished) return null
  const slipping = index.content.objectives.filter((def) => objectivePace(state, index, def.id)?.atRisk)
  if (slipping.length === 0) return null
  return <aside aria-label="Business delivery watch" className="rounded-lg border border-band-elevated/50 p-3 text-sm">
    <p className="font-medium">Business dates need a look</p>
    <p className="mt-1">At the average pace observed so far, these original dates look at risk: {slipping.map((def) => def.name).join('; ')}. This is a watchpoint, not a new decision. Pace can change; running more security work and imposing delays can use up delivery time.</p>
    <Button variant="secondary" size="sm" className="mt-2" onClick={() => { const tracker = document.getElementById('objective-tracker'); tracker?.scrollIntoView({ block: 'start' }); tracker?.focus({ preventScroll: true }) }}>Review business dates</Button>
  </aside>
}

export function GuidedExploration() {
  const index = useCampaignIndex()
  const state = useGameStore((store) => store.state)
  if (!state || state.finished) return null
  const guided = DIFFICULTY_PROFILES[state.difficulty].showsDecisionCoaching
  // Systems and dependencies counted apart, as the annual review and the
  // Briefing count them: one combined "72 visible systems and dependencies"
  // read as a third measure beside "1 of 38 systems" (576dc10, MN-125).
  const knownNodes = Object.values(state.organisation.nodes).filter((item) => item.exists && item.discovered)
  const knownEdges = Object.values(state.organisation.edges).filter((item) => item.exists && item.discovered)
  const uncheckedNodes = knownNodes.filter((item) => !item.verified).length
  const uncheckedEdges = knownEdges.filter((item) => !item.verified).length
  const unchecked = uncheckedNodes + uncheckedEdges
  const returned = state.team.assignments.filter((assignment) => assignment.kind === 'investigation' && assignment.status === 'complete').length
  const firstWeek = guided && state.currentDay < 7 && (state.year ?? 1) === 1
  const explore = (guided || state.currentDay >= 21) && unchecked > 0 && (guided || state.resources.focusRemaining > 0)
  const learning = guided && (state.year ?? 1) === 1 && state.currentDay < DAYS_PER_QUARTER * 2 && !state.reviews.quarters.some((q) => q.completed)
  const boardSoon = guided && state.currentDay >= 70 && state.currentDay < DAYS_PER_QUARTER
  if (!explore && !boardSoon && !learning) return null
  const { next, concern } = enquiryChoices(state, index)
  const running = state.team.assignments.find((work) => work.kind === 'investigation' && work.status === 'running')
  const raised = state.history.entries.some((entry) => entry.kind === 'risk-opened')
  const draft = Object.values(state.risks.hypotheses).some((h) => h.status !== 'rejected' && h.status !== 'converted')
  const answered = Object.values(state.decisions.decisions).some((d) => d.resolvedDay !== undefined && !d.resolvedByDefault)
  const step = !answered && state.decisions.openIds.length > 0 ? 'Start with the decision waiting above. Compare the effects and record your choice.'
    : raised ? 'Your risk is on the register. Select it for the next board paper if it matters to the committee.'
      : draft ? 'Open your draft. If the evidence supports it, raise it as a risk for the board.'
        : returned ? 'Read the report under Evidence, then use Hypotheses to describe what could go wrong.'
          : running ? 'An enquiry is underway. Check what you already know while you wait.'
            : 'Choose one enquiry below. Check the price and the lead’s workload before commissioning.'
  const store = useGameStore.getState()
  return <aside aria-label={guided ? 'Next checks on Guided' : 'Next checks'} className="rounded-lg border border-line p-3 text-sm">
    {explore && <p className="mb-2 text-sm text-ink-muted">{state.resources.focusRemaining} attention remains this week. Unused attention does not carry forward. An enquiry can check a concern; its quote shows the attention, budget and team capacity it needs.</p>}
    {learning && <div className="mb-2">
      <p className="font-medium">{firstWeek ? 'Your first week' : 'Your first board paper'}</p>
      <p>{step}</p>
      {(answered || state.decisions.openIds.length === 0) && (raised || draft || returned > 0 || running) &&
        <Button className="mt-2" size="sm" variant="secondary" onClick={() => {
          if (raised) store.setScreen('board')
          else {
            store.setScreen('risk')
            store.setUi({ riskTab: draft ? 'hypotheses' : 'evidence' })
          }
        }}>{raised ? 'Review the board agenda' : draft ? 'Review your draft' : 'Read the evidence'}</Button>}
    </div>}
    {explore && state.currentDay >= 21 && <><p className="font-medium">One report does not cover the whole organisation</p><p className="mt-1">{returned} {returned === 1 ? 'enquiry has' : 'enquiries have'} returned. Of what you know about, {uncheckedNodes} of {knownNodes.length} systems and {uncheckedEdges} of {knownEdges.length} dependencies have not been examined by your own work. Choose another area you are relying on. You do not need to commission every enquiry.</p></>}
    {explore && <>{running ? <p>Wait for {running.title} to return around {formatGameDate(running.dueDay).label}. Read the report in your Inbox before adding more work.</p>
      : next ? <p><strong>{next.name}</strong> · {next.focusCost} attention · {next.budgetCost ? money(next.budgetCost) : 'No budget needed'}. {concern ? `This checks your leading concern, ${concern.title}.` : next.description}</p>
        : <p>Review the evidence already gathered before repeating work or waiting for capacity.</p>}
      <Button variant="secondary" size="sm" className="mt-2" onClick={() => { useGameStore.getState().setScreen('risk'); useGameStore.getState().setUi({ riskTab: 'investigate' }) }}>Choose the next enquiry</Button></>}
    {boardSoon && <p className="mt-2">The first board paper opens after the 13-week reporting period, in Week 14 on {formatGameDate(DAYS_PER_QUARTER).label}. Use the time to assess and raise the risks you want to report.</p>}
  </aside>
}

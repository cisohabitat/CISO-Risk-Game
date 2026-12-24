import { useState } from 'react'
import { Button } from '@/components/ui/primitives'
import { useCampaignIndex, useGameStore } from '@/store/game-store'
import { teamView } from '@/store/selectors'
import { formatGameDate, monthsThrough } from '@/game/time'
import { DAYS_PER_QUARTER } from '@/game/types'
import { objectivePace } from '@/game/business/pace'
import { money, plural, shortDate } from '@/lib/formatting/labels'

/** Read dated records, so skipping a month or reloading never loses a report. */
export function ExecutiveBrief() {
  const state = useGameStore((store) => store.state)
  const index = useCampaignIndex()
  const [selected, select] = useState('')
  if (!state) return null
  const today = state.currentDay
  const month = formatGameDate(today).month
  const months = monthsThrough(today)
  const period = months.includes(selected) ? selected : month
  const during = (day?: number) => day !== undefined && day >= 0 && day <= today && formatGameDate(day).month === period
  const decisions = Object.values(state.decisions.decisions).filter((d) => during(d.resolvedDay))
  const missed = decisions.filter((d) => d.resolvedByDefault).length
  const papers = state.reviews.quarters.filter((q) => q.completed && during(q.day))
  const incidents = Object.values(state.incidents.incidents).filter((i) => during(i.startedDay))
  const delivered = Object.values(state.programmes.programmes).filter((p) => during(p.completedDay))
  const movements = state.history.entries.filter((e) => e.kind === 'budget' && during(e.day))
  const reports = state.team.assignments.filter((a) => a.kind === 'investigation' && a.status === 'complete' && during(a.dueDay))
  const objectives = Object.values(state.business.objectives)
  const upcoming = objectives.filter((o) => o.status !== 'achieved' && o.status !== 'failed').sort((a, b) => a.targetDay - b.targetDay)
  const next = upcoming[0]
  const slipping = upcoming.filter((o) => o.status === 'at-risk' || objectivePace(state, index, o.id)?.atRisk)
  const strained = teamView(state, index).functions.filter((f) => ['Burning out', 'Strained'].includes(f.moraleLabel))
  const check = index.content.objectives
    .filter((def) => def.gate && def.gate.checkDay >= today && upcoming.some((o) => o.id === def.id && o.gate === undefined))
    .sort((a, b) => a.gate!.checkDay - b.gate!.checkDay)[0]
  const half = today >= DAYS_PER_QUARTER * 2
  const remedial = strained.length ? 'team' : slipping.length ? 'programmes' : 'risk'
  return (
    <section aria-label="Executive summary" className="space-y-3 rounded-lg border border-line p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl">Monthly summary</h2>
        <select aria-label="Report month" className="rounded border border-line bg-surface p-2 text-ink" value={period === month ? '' : selected} onChange={(e) => select(e.target.value)}>
          <option value="">{month} so far</option>
          {months.slice(0, -1).reverse().map((m) => <option key={m}>{m}</option>)}
        </select>
      </div>
      <p aria-live="polite">{period} · {plural(decisions.length - missed, 'decision')} taken · {missed} lapsed · {plural(reports.length, 'report')} returned · {plural(delivered.length, 'programme')} delivered · {plural(incidents.length, 'incident')} began.</p>

      <details>
        <summary className="cursor-pointer font-medium">Decisions, deliveries and budget changes</summary>
        <ul className="mt-2 space-y-1 text-ink-muted">
          {papers.map((q) => <li key={q.quarter}>{shortDate(q.day)} · Q{q.quarter} paper submitted</li>)}
          {decisions.map((d) => <li key={d.id}>{shortDate(d.resolvedDay!)} · {index.decision.get(d.defId)?.title} {d.resolvedByDefault ? '(lapsed)' : '(answered)'}</li>)}
          {reports.map((a) => <li key={a.id}>{shortDate(a.dueDay)} · Report returned · {a.title}</li>)}
          {delivered.map((p) => <li key={p.id}>{shortDate(p.completedDay!)} · Delivered · {index.programme.get(p.id)?.name}</li>)}
          {movements.map((e, i) => <li key={i}>{shortDate(e.day)} · {e.summary}</li>)}
          {!papers.length && !decisions.length && !reports.length && !delivered.length && !movements.length && <li>No entries recorded for this month.</li>}
        </ul>
      </details>
      <div className="border-t border-line pt-3">
        <h3 className="font-medium">Coming up · {money(state.resources.budgetRemaining)} available today</h3>
        <p>{next ? `Next business deadline · ${index.objective.get(next.id)?.name}, ${shortDate(next.targetDay)}.` : 'All business deadlines have passed or been met.'}</p>
        {check?.gate && <p>Next security check · {check.name}, {shortDate(check.gate.checkDay)}.</p>}
      </div>
      {half && !state.finished && <div className="space-y-2 border-t border-line pt-3">
        <h3 className="font-display text-lg">Mid-year review · updated {shortDate(today)}</h3>
        <p>{objectives.filter((o) => o.status === 'achieved').length} of {objectives.length} objectives met so far · {objectives.filter((o) => o.status === 'failed').length} missed · {slipping.length} dates at risk.</p>
        <p>{strained.length ? `${strained.map((f) => f.label).join(', ')} under strain. Reassign work before adding another commitment.`
          : slipping.length ? `Review competing work before the deadline for ${index.objective.get(slipping[0]!.id)?.name}. Check for imposed delays before pausing a programme.`
            : 'Review the evidence behind your highest risks before the next board discussion.'}</p>
        <Button size="sm" variant="secondary" onClick={() => {
          const store = useGameStore.getState()
          store.setScreen(remedial)
          if (remedial === 'risk') store.setUi({ riskTab: 'evidence' })
        }}>
          {remedial === 'team' ? 'Review workloads' : remedial === 'programmes' ? 'Review competing work' : 'Review risk evidence'}
        </Button>
      </div>}
    </section>
  )
}

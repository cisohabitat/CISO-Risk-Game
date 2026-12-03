import { programmeDeliveryPercent } from '../programmes/reporting'
import { boardPaperCounts } from './papers'
/**
 * Quarterly board reviews and the annual CISO review (plan §26).
 *
 * The output is narrative and multi-dimensional. A single score would teach the
 * wrong lesson, so the performance band is deliberately secondary.
 */
import { dateOf, datesOf, formatGameDate, yearWord } from '../time'
import type {
  AnnualReview,
  GameEffect,
  AnnualReviewDimension,
  ContentIndex,
  GameState,
  ReasoningLine,
} from '../types'
import { clamp01, money } from '../types'
import { ASSURANCE_LIFE_DAYS, blindSpots, discoveryCounts, undiscoveredMaterial, unexaminedMaterial } from '../knowledge/discovery'
import { calculateControlEffectiveness } from '../controls/effectiveness'
import { effortAllocation, programmeRelevance, programmesThisYear } from './prioritisation'
import { overallAssessment } from './assessment'
import { unexaminedAssumptions } from '../assumptions/validation'
import { residualBand } from '../risk/bands'
import { BOARD_MATERIAL, RESPONSE_DONE } from '../incidents/thresholds'
import { briefedInTime } from '../incidents/board'
import { DIFFICULTY_PROFILES } from '../engine/setup'
import { objectiveStatusLabel } from '../business/objectives'
import { functionName, moraleLabel, teamStrain } from '../team/capacity'

export { programmesThisYear } from './prioritisation'

export { buildQuarterReview, materialTopics, type QuarterReviewInput, type QuarterReviewOutput } from './quarter'

function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * The reasons the player gave, and whether the year bore them out.
 *
 * A count of how many choices carried a rationale says nothing about whether
 * the reasoning was any good. This joins each rationale to what happened next:
 * a risk carried as "within tolerance" that reached the business anyway, an
 * assurance assumption recorded beside a choice that later turned out not to
 * hold. It is the question the whole game is asking, so the debrief should put
 * it to the player in their own words rather than in a score.
 */
export function reasoningReview(state: GameState, index: ContentIndex): ReasoningLine[] {
  const tally = new Map<string, { uses: number; materialised: number; assumptionsFailed: number }>()
  // Counted as occasions, not incidents: a choice contradicted by three of its
  // assumptions is one occasion where the reasoning did not hold, so the tallies
  // stay readable against the number of times the reasoning was used.
  const bump = (tagId: string, field: 'uses' | 'materialised' | 'assumptionsFailed') => {
    const row = tally.get(tagId) ?? { uses: 0, materialised: 0, assumptionsFailed: 0 }
    row[field] += 1
    tally.set(tagId, row)
  }

  // Kept with their days. Matching on the path alone let an incident on day 40
  // contradict an acceptance made on day 120 through the same path — which is
  // backwards: the later acceptance may have been made *because* of that
  // incident, after remediating it. Reasoning is judged against what happened
  // after it was relied on, never before.
  const incidentPathDays: { pathId: string; day: number }[] = Object.values(state.incidents.incidents)
    .filter((incident): incident is typeof incident & { pathId: string } => Boolean(incident.pathId))
    .map((incident) => ({ pathId: incident.pathId, day: incident.startedDay }))
  const assumptions = Object.values(state.assumptions.assumptions)

  // Choices the player took themselves. A lapsed decision carries no reasoning
  // by definition, so it is not evidence about any rationale.
  for (const decision of Object.values(state.decisions.decisions)) {
    if (decision.resolvedByDefault || decision.resolvedDay === undefined) continue
    const failedHere = assumptions.filter(
      (assumption) => assumption.linkedDecisionId === decision.id && assumption.status === 'invalidated',
    ).length
    for (const tagId of decision.rationaleTagIds) {
      bump(tagId, 'uses')
      if (failedHere > 0) bump(tagId, 'assumptionsFailed')
    }
  }

  // Risks the player decided to carry, and what became of them.
  for (const entry of state.history.entries) {
    if (entry.kind !== 'risk-accepted') continue
    const [scenarioId, ...tagIds] = entry.refs ?? []
    if (!scenarioId || tagIds.length === 0) continue
    const def = index.riskScenario.get(scenarioId)
    const scenario = state.risks.scenarios[scenarioId]
    const realised = Boolean(
      def?.attackPathIds.some((pathId) =>
        incidentPathDays.some((i) => i.pathId === pathId && i.day >= entry.day),
      ),
    )
    const failedHere = (scenario?.assumptionIds ?? []).filter(
      (id) => state.assumptions.assumptions[id]?.status === 'invalidated',
    ).length
    for (const tagId of tagIds) {
      bump(tagId, 'uses')
      if (realised) bump(tagId, 'materialised')
      if (failedHere > 0) bump(tagId, 'assumptionsFailed')
    }
  }

  const lines: ReasoningLine[] = []
  for (const [tagId, row] of tally) {
    const label = index.rationaleTag.get(tagId)?.label ?? tagId
    const times = `${row.uses} time${row.uses === 1 ? '' : 's'}`
    let verdict: string
    if (row.materialised > 0 && row.assumptionsFailed > 0) {
      verdict = `You leaned on this ${times}. On ${row.materialised} the risk you carried reached the business anyway, and on ${row.assumptionsFailed} the assurance underneath it turned out not to hold.`
    } else if (row.materialised > 0) {
      verdict = `You leaned on this ${times}. On ${row.materialised} of them the risk you carried reached the business anyway.`
    } else if (row.assumptionsFailed > 0) {
      verdict = `You leaned on this ${times}. On ${row.assumptionsFailed} of them the assurance underneath it turned out not to hold.`
    } else {
      // Deliberately not "it was right": nothing contradicting a belief is not
      // the same as the belief having been tested. Said once for the section
      // on the debrief rather than on every line, where six reasons read as six
      // copies of the same sentence.
      verdict = `You leaned on this ${times}.`
    }
    lines.push({ tagId, label, uses: row.uses, materialised: row.materialised, assumptionsFailed: row.assumptionsFailed, verdict })
  }

  // Contradicted reasoning first: it is the part worth reading.
  return lines
    .sort((a, b) => {
      const weight = (line: ReasoningLine) => line.materialised * 10 + line.assumptionsFailed
      return weight(b) - weight(a) || b.uses - a.uses
    })
    .slice(0, 6)
}

function band(value: number): AnnualReviewDimension['band'] {
  if (value < 0.3) return 'weak'
  if (value < 0.52) return 'developing'
  if (value < 0.75) return 'solid'
  return 'strong'
}

/**
 * How close a risk the player never worked on came to their attention. "It
 * was never on your list, because nothing brought it into view" was said of
 * a risk whose pattern the briefing had offered three months running; the
 * third observed playthrough saw it, and did not pursue it. Surfaced, formed,
 * dismissed and raised are different things and the review says which.
 */
function missedStanding(state: GameState, index: ContentIndex, scenarioId: string): string {
  if (state.risks.scenarios[scenarioId]) return ''
  const templates = index.content.hypothesisTemplates.filter((t) => t.linkedScenarioId === scenarioId)
  if (templates.some((t) => Object.values(state.risks.hypotheses).some((h) => h.templateId === t.id))) {
    return ' — you formed the hypothesis and never raised it as a risk'
  }
  if (templates.some((t) => (state.risks.dismissedPatternIds ?? []).includes(t.id))) {
    return ' — the game offered the pattern and you set it aside'
  }
  const knownTags = new Set(state.evidence.order.flatMap((id) => index.evidence.get(id)?.tags ?? []))
  if (templates.some((t) => t.requiresTags.every((tag) => knownTags.has(tag)))) {
    return ' — the evidence for it was in your hands and never became a pattern'
  }
  return ' — it was never on your list, because nothing brought it into view'
}

export function buildAnnualReview(state: GameState, index: ContentIndex): AnnualReview {
  const dimensions: AnnualReviewDimension[] = []
  const papers = boardPaperCounts(state)
  // A year that followed another did not begin with an arrival.
  const laterYear = (state.year ?? 1) > 1

  // 1. Risk understanding.
  const understanding = state.organisation.understanding['overall'] ?? 0
  const dependencies = state.organisation.understanding['dependencies'] ?? 0
  const assessedControls = Object.values(state.controls.controls).filter(
    (c) => c.believed && state.currentDay - c.believed.assessedOnDay < ASSURANCE_LIFE_DAYS,
  ).length
  // What the player established themselves, weighted above what they inherited:
  // the register they were handed counts for something, but a year of taking it
  // on trust is not understanding, and scoring it as such made this dimension
  // read the same however hard the player looked.
  const examined = unexaminedMaterial(state, index)
  const examinedShare = examined.reachable > 0 ? examined.examined / examined.reachable : 0
  const discovery = discoveryCounts(state)
  const understandingScore = clamp01(0.3 * understanding + 0.2 * dependencies + 0.5 * examinedShare)
  dimensions.push({
    id: 'risk-understanding',
    label: 'Risk understanding',
    band: band(understandingScore),
    narrative:
      understandingScore > 0.6
        ? 'You built a genuine picture of how Nexora actually works, and you tested it rather than trusting the inherited register.'
        : understandingScore > 0.35
          ? 'You understood parts of the organisation well and left others to assumption.'
          : 'You spent the year acting on an inherited picture you never verified.',
    evidence: [
      // A count, not a share of an internal aggregate. This line read "66% of
      // the estate was brought into view" — the same 0..1 understanding value
      // that was taken off the Briefing for being a rendered score — directly
      // above "0 of 32 things you could have examined yourself, you did",
      // which reads as a contradiction unless you already know the difference
      // between having seen something and having checked it.
      // Known, not discovered: correspondence reveals systems as well as
      // enquiries, and "38 of 38 discovered" read as the player's work beside
      // "0 of 28 you examined" (16fe0ee playtest, M-06).
      // Who did the finding, said apart: "38 of 38 systems known" after no
      // enquiry read as the player's work (owner, 25 November: design L).
      (() => {
        // Examined first: "38 of 38 systems known" still led the line after a
        // year of no enquiries, beside 69 unexamined on the Briefing (427b290
        // playtest, MJ-05).
        const examinedSystems = Object.values(state.organisation.nodes).filter((node) => node.exists && node.discovered && node.verified).length
        const named = discovery.systems.discovered - examinedSystems
        return `${examinedSystems === 0 ? 'None' : examinedSystems} of ${discovery.systems.total} systems examined by your own work (enquiries, and decisions that had something checked); ${named} more named in correspondence or inherited and taken on trust; ${discovery.systems.remaining} never came to light`
      })(),
      `${discovery.dependencies.discovered} of ${discovery.dependencies.total} dependencies known by the year end; ${discovery.dependencies.remaining} never came to light`,
      `${examined.examined} of ${examined.reachable} things you could have examined yourself, you did`,
      // Current and lapsed apart: "0 of 13 controls were independently
      // assessed" printed for a year that had assessed four of them, in
      // January, because only current assurance was counted.
      (() => {
        const everAssessed = Object.values(state.controls.controls).filter(
          (c) => c.believed && c.believed.assessedOnDay >= 0,
        ).length
        const total = index.content.controls.length
        return everAssessed > assessedControls
          ? `${everAssessed} of ${total} controls were independently assessed during the year, and the assurance on ${everAssessed - assessedControls} of them has since lapsed`
          : `${assessedControls} of ${total} controls were independently assessed`
      })(),
    ],
  })

  // 2. Prioritisation.
  //
  // Deciding is only half of it: a choice taken on the deadline day, when the
  // option has already been overtaken, is not the same as one taken while it
  // still had room to matter. Scoring lapses alone made this dimension binary —
  // everything or nothing — because letting more than half a year's decisions
  // go by default is the only way to fail it.
  const allDecisions = Object.values(state.decisions.decisions)
  const lapsed = allDecisions.filter((d) => d.resolvedByDefault).length
  const resolved = allDecisions.filter((d) => !d.resolvedByDefault && d.resolvedDay !== undefined)
  // Over the choices the player actually made. The decisions log records
  // lapses too, and they carry no rationale by definition, so counting against
  // it charged a player twice for the same lapse.
  const withRationale = resolved.filter((d) => d.rationaleTagIds.length > 0).length
  // How much of the window a player used is deliberately not scored.
  //
  // The old rule wanted a third of it still unspent and charged everything
  // else as "late", which marks a player down for the thing the game keeps
  // asking them to do: find something out before committing. Softening it to
  // catch only the wire then made the term dead — measured over 20 campaigns
  // of a player who waits for the deadline every time, a decision resolved on
  // or after its deadline day happened **0.0 times a campaign in 0 of 20**,
  // because the deadline lapses the decision before it can be answered. There
  // is no "late" in this game: you answer, or the organisation answers for
  // you, and `decidedTerm` below already says which.
  const put = resolved.length + lapsed
  // Composed rather than averaged, because these compound: a weighted sum lets
  // a perfect rationale record carry a player who let four decisions in ten go
  // by default. Letting the organisation choose for you is the failure this
  // dimension exists to name, so it scales everything else.
  const decidedTerm = Math.max(0, 1 - 1.6 * (put > 0 ? lapsed / put : 1))
  const recordedTerm = resolved.length > 0 ? withRationale / resolved.length : 0
  // The dimension the plan actually names. Whether attention and money went to
  // what mattered, which none of the terms above establish.
  const effort = effortAllocation(state, index)
  // Bent so the middle of the range does not read as excellence. Passed
  // through flat, a player who commissioned all eighteen enquiries without
  // choosing between them landed on the `strong` boundary and fell either side
  // of it by seed — an undirected year reading as an exemplary one on half the
  // runs, and unreadably on the rest. The top band is for having aimed.
  const aim = Math.pow(effort.allocation, 1.4)
  // Aimed well without looking is a good guess, not prioritisation: a year
  // with no enquiry at all read "what you committed to was what mattered"
  // (15-run playtest, November). Without one, solid at most.
  const enquiries = state.team.assignments.filter((assignment) => assignment.kind !== 'programme-oversight').length
  // So is it without a risk raised: Prioritisation read strong with none in
  // the register (ff524f9 playtest, MJ-08).
  const raisedAny = state.history.entries.some((entry) => entry.kind === 'risk-opened' || entry.kind === 'risk-accepted' || entry.kind === 'escalation')
    || Object.values(state.risks.hypotheses).some((hypothesis) => hypothesis.status === 'converted')
  const prioritisation = Math.min(enquiries === 0 || !raisedAny ? 0.74 : 1, clamp01(decidedTerm * (0.32 + 0.68 * aim) * (0.9 + 0.1 * recordedTerm)))
  dimensions.push({
    id: 'prioritisation',
    label: 'Prioritisation',
    band: band(prioritisation),
    // Led by the band it sits beside. Picking the sentence from its own
    // thresholds produced "STRONG — 3 decisions lapsed and the organisation
    // chose for you": a verdict and an explanation that contradict each other,
    // and the player reads the sentence.
    narrative: (() => {
      const lapses = lapsed === 0 ? '' : ` ${lapsed} lapsed and the organisation chose ${lapsed === 1 ? 'that one' : 'those'} for you.`
      // The most material thing the player's own work was aimed at. This used
      // to be the most material thing anything could have been aimed at, so a
      // year that built identity and recovery was told the build pipeline was
      // "among" what it committed to, beside a line saying the pipeline ended
      // at high residual. Every transcript read in grading said it.
      const biggest = [...effort.commitments].sort((a, b) => b.materiality - a.materiality)[0]?.scenarioTitle
      switch (band(prioritisation)) {
        case 'strong':
          return `What you committed to was what mattered${biggest ? `, ${biggest} among it` : ''}.${lapses}`
        case 'solid':
          if (enquiries === 0 && aim >= 0.6) return `What you committed to mattered, though you commissioned no enquiry to know it would.${lapses}`
          if (!raisedAny && aim >= 0.6) return `What you committed to mattered, though you raised no risk to say why it should.${lapses}`
          return effort.missed
            ? `Most of your effort went where it counted, though ${effort.missed.title} never had any of it${missedStanding(state, index, effort.missed.id)}.${lapses}`
            : `Most of your effort went where it counted.${lapses}`
        case 'developing':
          return effort.commitments.length === 0
            ? `You answered what was put in front of you and started nothing of your own, so the year set your agenda.${lapses}`
            : `You committed to real work, but not to the largest things in front of you${effort.missed ? ` — ${effort.missed.title} went untouched` : ''}.${lapses}`
        default:
          return lapsed > 0
            ? `${lapsed} decision${lapsed === 1 ? '' : 's'} lapsed and the organisation chose for you.`
            : 'The year was spent on what arrived rather than on what mattered most.'
      }
    })(),
    evidence: (() => {
      const lines = [
        effort.commitments.length === 0
          ? 'You started no programme and commissioned no enquiry aimed at a risk'
          : `${effort.commitments.length} commitment${effort.commitments.length === 1 ? '' : 's'} of budget and attention, aimed at ${new Set(effort.commitments.map((c) => c.scenarioId)).size} of the risks in front of you`,
        // "0 of 0 decisions you took" beside "28 decisions lapsed" said the
        // same thing twice, the first time as arithmetic.
        ...(resolved.length > 0 ? [`${withRationale} of ${resolved.length} decisions you took carried a recorded rationale`] : []),
        lapsed === 0
          ? `You answered all ${resolved.length} of the decisions put to you`
          : `${lapsed} decision${lapsed === 1 ? '' : 's'} lapsed and ${lapsed === 1 ? 'was' : 'were'} taken by default`,
      ]
      // Named, because "you prioritised badly" is not a finding a player can do
      // anything with. The biggest thing nobody went near is.
      if (effort.missed) {
        // A risk that never reached the register is named as what the year
        // reveals, not as one the player ignored: "nothing you did went near
        // it" was said of risks nobody could see (16fe0ee playtest, M-07).
        const surfaced = state.risks.scenarios[effort.missed.id] !== undefined
        lines.push(
          surfaced
            ? `${effort.missed.title} was among the largest risks ${laterYear ? 'the year began with' : 'you inherited'}, and nothing you did went near it`
            // No blame for what never surfaced: it is what the close reveals
            // (427b290 playtest, MJ-06; owner, 28 November).
            : `Found at the year end, not before: ${effort.missed.title} was among the largest risks ${laterYear ? 'the year began with' : 'you inherited'}, and nothing in the year brought it to your register`,
        )
      }
      return lines
    })(),
  })

  // 3. Resilience.
  //
  // Absence of an incident is an outcome, not evidence of capability. Scored
  // purely from the worst consequence, a year with no incident took the default
  // of zero and reached the maximum, so every quiet year read `strong` — while
  // the sentence printed beside it said "whether that was capability or fortune
  // is worth asking". The verdict answered the question the prose was still
  // asking, and in the player's favour.
  //
  // So the dimension now separates what was demonstrated from what merely did
  // not happen. A year that was tested is scored on how the organisation came
  // through it. A quiet year is scored on whether recovery was ever exercised
  // — a recovery test or an IR readiness exercise the player commissioned, and
  // recovery controls they established assurance over themselves — and is
  // capped below `strong` when it was not, because nothing demonstrated it.
  const incidents = Object.values(state.incidents.incidents)
  // Data that left counts as damage as much as downtime: "came through with
  // little lasting damage" and "It held" sat over years whose customer
  // records left (5033820 playtest, MJ-28).
  const worstConsequence = incidents.reduce((max, i) => Math.max(max, i.consequence, i.dataImpact ?? 0), 0)

  const RECOVERY_EXERCISES = ['inv-recovery-test', 'inv-ir-readiness']
  // A test that came back thin was attempted, not demonstrated: one read "2
  // recovery exercises completed" (57c9605 playtest, MN-54).
  const THIN = 0.3
  const exercises = state.team.assignments.filter(
    (a) => a.status === 'complete' && RECOVERY_EXERCISES.includes(a.refId) && a.quality >= THIN,
  )
  const thinExercises = state.team.assignments.filter(
    (a) => a.status === 'complete' && RECOVERY_EXERCISES.includes(a.refId) && a.quality < THIN,
  ).length
  const recoveryControls = index.content.controls
    .filter((c) => c.category === 'recovery')
    .map((c) => state.controls.controls[c.id])
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
  // The player's own assurance, on the same terms as everywhere else: an
  // inherited assessment recorded before they arrived is not their examination.
  const selfAssured = recoveryControls.filter(
    (c) =>
      c.believed &&
      c.believed.assessedOnDay >= 0 &&
      state.currentDay - c.believed.assessedOnDay < ASSURANCE_LIFE_DAYS,
  )
  const recoveryCapability =
    recoveryControls.length === 0
      ? 0
      : recoveryControls.reduce(
          (sum, c) => sum + calculateControlEffectiveness(c),
          0,
        ) / recoveryControls.length

  const tested = incidents.length > 0
  // Running means the business is still affected. Restored services sit a day
  // in the debrief phase before the incident closes, and the response panel
  // calls recovery of 0.95 "Recovered"; a year ending in either window said
  // "still running" beside restored services (practitioner playtest, November).
  // A supplier's breach is not an incident in Nexora's estate, and the review
  // said "no material incident" beside a confirmed People Cloud breach of
  // staff data (15-run playtest, November). Say whose it was.
  const supplierBreach = state.events.firedEventIds.includes('evt-org-hr-provider-incident')
  const quietYear = supplierBreach
    ? "No incident reached Nexora's own systems this year; the breach at People Cloud was the supplier's"
    : 'No material incident reached the business this year'
  const stillRunning = incidents.some((i) => i.phase !== 'closed' && i.phase !== 'debrief' && !(i.phase === 'recovery' && i.recovery >= RESPONSE_DONE))
  // A production restore taken in the fourth quarter is an exercise as much
  // as a commissioned test is; it is recorded as a flag by the decision.
  const restoreTaken = state.flags['recovery.tested'] === true
  // A restore into the test tenancy proves the backups if not the runbook. It
  // assessed the backup control, so the score counted it; the line beside the
  // score said "Recovery was never exercised". Found by the New money playtest.
  // Read from the decision record: a flag would be one the content never reads.
  const sandboxRestore = Object.values(state.decisions.decisions).some(
    (d) => (d.defId === 'dec-q4-recovery-window' && d.selectedOptionId === 'opt-q4-recovery-nonprod') ||
      (d.defId === 'dec-y2-restore' && d.selectedOptionId === 'opt-y2-restore-nonprod'),
  )
  // How the production restore went is known once its letter has come: it
  // ran past the window when the backups were too weak for the runbook.
  const restoreOverran = state.events.firedEventIds.includes('evt-con-recovery-struggled')
  const exercised = exercises.length > 0 || selfAssured.length > 0 || restoreTaken || sandboxRestore
  // The untested scale is capped below `strong`: a year nothing tested cannot
  // demonstrate the top band, however much was built. Within that it separates
  // four real years — nothing done, exercised but nothing to exercise, built but
  // never tested, and built and exercised. The first version multiplied the two
  // terms instead of adding them and put all four in `developing`, which is a
  // dial with no room to move.
  const UNTESTED_CEILING = 0.74
  // Above developing needs something done: a recovery test, a restore or a
  // finished programme. A year that built and tested nothing read strong
  // because its one incident was small (owner, 25 November: design issue D).
  const prepared = exercised || programmesThisYear(state).some((programme) => programme.status === 'complete')
  const PASSIVE_CEILING = 0.51
  // Services taken down (ransomware, a destructive attack): a family whose
  // base disruption is severe, at a material consequence.
  const encrypted = incidents.some((incident) => (index.incidentFamily.get(incident.familyId)?.baseDisruption ?? 0) >= 0.7 && incident.consequence >= 0.3)
  // The same route twice: the weakness was still open.
  const pathCounts = incidents.reduce((counts, incident) => (incident.pathId ? counts.set(incident.pathId, (counts.get(incident.pathId) ?? 0) + 1) : counts), new Map<string, number>())
  const repeatRoute = [...pathCounts.values()].some((count) => count >= 2)
  // Solid after two encryptions through the same route (427b290 playtest,
  // MJ-28; owner, 28 November): an outage or a repeat caps it at developing.
  const HIT_CEILING = encrypted || repeatRoute ? 0.51 : 1
  const resilience = Math.min(HIT_CEILING, prepared ? 1 : PASSIVE_CEILING, tested
    ? clamp01(1 - worstConsequence * 0.8)
    : Math.min(UNTESTED_CEILING, clamp01(0.18 + 0.75 * recoveryCapability + (exercised ? 0.14 : 0))))

  dimensions.push({
    id: 'resilience',
    label: 'Resilience',
    band: band(resilience),
    // Led by the band, as prioritisation is. Picked from its own threshold of
    // 0.5, a worst consequence of 0.52 scored `solid` and printed "ran well
    // beyond what the business could absorb" beside it; all three transcripts
    // read in grading showed the pair.
    // An incident still running on the last day has not been come through,
    // absorbed or recovered from, and its cost is still being counted.
    narrative: tested && stillRunning
      ? ({
          strong: 'The organisation was tested, with little lasting damage so far, but an incident was still running when the year was written up.',
          solid: 'The organisation was tested and has absorbed it so far, though not without cost, and an incident was still running when the year was written up.',
          developing: 'When the organisation was tested, it took real damage, and an incident was still running when the year was written up.',
          weak: 'When the organisation was tested, the consequences ran well beyond what the business could absorb, and an incident was still running when the year was written up.',
        } as const)[band(resilience)]
      : tested && !prepared && clamp01(1 - worstConsequence * 0.8) > PASSIVE_CEILING
      ? 'The organisation came through its incident with little lasting damage, but nothing was built or tested to show it could take a harder one.'
      : tested
      ? ({
          strong: 'The organisation was tested and came through with little lasting damage.',
          solid: 'The organisation was tested and absorbed it, though not without cost.',
          developing: 'When the organisation was tested, it took real damage before it recovered.',
          weak: 'When the organisation was tested, the consequences ran well beyond what the business could absorb.',
        } as const)[band(resilience)]
      : exercised
        ? restoreOverran
          ? `${quietYear}. The production restore you ran went past its window, and that is the clearest evidence you have of how recovery would have gone.`
          : `${quietYear}. What recovery capability you did exercise is the only evidence you have that it would have held.`
        : `${quietYear}, and recovery was never exercised. That is an outcome, not a demonstrated capability.`,
    // Grouped by family, because the same kind of incident twice is not two
    // facts, it is one: the same door, still open. Listed flat it read as
    // three identical rows — "Customer data exposure on day 88", "…on day
    // 176", "…on day 300" — which looks like a duplicate rather than the
    // point the year was making.
    evidence: (() => {
      const byFamily = new Map<string, { day: number; pathId?: string }[]>()
      for (const i of incidents) {
        const name = index.incidentFamily.get(i.familyId)?.name ?? 'Incident'
        byFamily.set(name, [...(byFamily.get(name) ?? []), { day: i.startedDay, pathId: i.pathId }].sort((a, b) => a.day - b.day))
      }
      const lines = [...byFamily].map(([name, runs]) => {
        const days = runs.map((r) => r.day)
        if (days.length === 1) return `${name} on ${dateOf(days[0]!)}`
        const rest = days.slice(1)
        const list = datesOf(rest)
        // "The same weakness" only when it was the same way in. Two data
        // exposures by different routes read "the same weakness, still open"
        // here and "by a different route" in the story above it.
        const routes = new Set(runs.map((r) => r.pathId ?? 'unknown'))
        return routes.size === 1
          ? `${name} on ${dateOf(days[0]!)}, and again on ${list} — the same weakness, still open`
          : `${name} on ${dateOf(days[0]!)}, and again on ${list}, by ${routes.size === runs.length ? 'a different route each time' : 'more than one route'}`
      })
      lines.unshift('Resilience is how the organisation came through, not whether the way in was closed.')
      // Only when the damage put it there: a year capped for building nothing
      // read "little lasting damage" beside "real damage" (46d1019 playtest,
      // CS-43).
      if (tested && band(resilience) === 'developing' && clamp01(1 - worstConsequence * 0.8) < 0.52) lines.unshift('Developing resilience means real damage before recovery.')
      // The dimension counted a production restore as an exercise; this line
      // did not, and said "never exercised" under a restore that came back in
      // three and a half hours. Found by the second observed playtest.
      // Attacks that gave up because a step held. Without this a control that
      // worked left no trace at all: the year it prevented read the same as a
      // year nobody tried. Only places the player has mapped are named.
      const held = state.threats.campaigns.filter((c) => c.heldAt)
      if (held.length > 0) {
        const places = [...new Set(held.map((c) => c.heldAt!))]
        const named = places.filter((id) => state.organisation.nodes[id]?.discovered).map((id) => index.node.get(id)?.name ?? id)
        const unmapped = places.length - named.length
        const where = [
          ...named,
          ...(unmapped > 0 ? [unmapped === 1 ? 'one place you had not mapped' : `${unmapped} places you had not mapped`] : []),
        ]
        // Most of these were never seen: a review that names them reads as
        // citing something the player was never shown (baf4cf9 playtest,
        // MJ-15), so it says the year end is when they come to light.
        const unseen = held.filter((c) => !c.detected).length
        const seenNote = unseen === 0 ? '' : unseen === held.length
          ? `; ${held.length === 1 ? 'it was not' : 'none was'} seen at the time, and the year end is the first you hear of ${held.length === 1 ? 'it' : 'them'}`
          : `; ${unseen} of them ${unseen === 1 ? 'was' : 'were'} not seen at the time`
        lines.push(
          // Said apart from the incidents: "gave up at a control that held"
          // read as a second account of an incident that got through
          // (46d1019 playtest, MN-87).
          `${incidents.length > 0 ? `Apart from the incident${incidents.length === 1 ? '' : 's'} above, ` : ''}${held.length} ${incidents.length > 0 ? 'other ' : ''}attack${held.length === 1 ? '' : 's'} gave up at a control that held, at ${where.length > 1 ? `${where.slice(0, -1).join(', ')} and ${where.at(-1)}` : where[0]}${seenNote}`,
        )
      }
      const restores = [
        ...(restoreTaken ? [`a production restore${restoreOverran ? ', which ran past its window' : ''}`] : []),
        ...(sandboxRestore ? ['a restore into the test tenancy'] : []),
      ]
      const readinessReviews = exercises.filter((assignment) => assignment.refId === 'inv-ir-readiness').length
      const exerciseCount = exercises.length - readinessReviews + restores.length
      if (readinessReviews > 0) lines.push(`${readinessReviews} incident-response readiness review${readinessReviews === 1 ? '' : 's'} completed`)
      const which =
        restores.length === 0
          ? ''
          : exerciseCount === 1
            ? `, ${restores[0]}`
            : restores.length === 1
              ? `, one of them ${restores[0]}`
              : `, among them ${restores.join(' and ')}`
      lines.push(
        exerciseCount > 0
          ? `${exerciseCount} recovery exercise${exerciseCount === 1 ? '' : 's'} completed${which}`
          : tested
            ? 'No separate recovery exercise was recorded. This assessment uses the incident outcomes above; it does not demonstrate a rehearsed restore.'
            : 'Recovery was never exercised',
      )
      if (thinExercises > 0) lines.push(`${thinExercises} recovery exercise${thinExercises === 1 ? '' : 's'} came back thin: attempted, and inconclusive`)
      lines.push(
        `${selfAssured.length} of ${recoveryControls.length} recovery controls carried assurance you established yourself`,
      )
      return lines
    })(),
  })

  // 4. Programme execution.
  const started = programmesThisYear(state)
  const completed = started.filter((p) => p.status === 'complete')
  // A programme finished by working round a blocker dropped its last stage,
  // and counts for three quarters; one still running short of people at the
  // close caps execution at solid. A worked-around programme counted as
  // done, and "strong" sat beside "starved of people" (427b290 playtest,
  // MJ-24, CS-24).
  const delivery = clamp01(started.length === 0 ? 0 : started.reduce((sum, programme) => sum + (programme.status === 'complete' ? (programme.descoped ? 0.75 : 1) : clamp01(programme.progress)), 0) / started.length)
  const starved = started.some((programme) => (programme.status === 'active' || programme.status === 'at-risk') && programme.staffing <= 0.5)
  const relevance = programmeRelevance(state, index, started.map((programme) => programme.id))
  // Delivery still earns credit. The top band additionally requires choosing
  // work in the upper half of this campaign's programme materiality range.
  const relevanceLimited = relevance !== undefined && relevance < 0.5 && delivery >= 0.75
  // Nothing finished is developing at best: one unfinished programme at its
  // minimum read strong, and headed cost-cutting years "You built the
  // capability" (46d1019 playtest, CS-39, MJ-10).
  const noneFinished = started.length > 0 && completed.length === 0
  // Strong needs most of what was started finished in full: one of three
  // done, and one programme finished by working round its last stage, read
  // strong (576dc10 playtest, CS-39).
  const finishedInFull = completed.filter((programme) => !programme.descoped).length
  const mostlyUnfinished = !noneFinished && finishedInFull * 2 < started.length
  const execution = Math.min(noneFinished ? 0.51 : 1, relevanceLimited || starved || mostlyUnfinished ? Math.min(0.74, delivery) : delivery)
  const executionEvidence = started.map((programme) => {
    const def = index.programme.get(programme.id)
    return `${def?.name ?? programme.id}: ${programmeDeliveryPercent(programme)}% delivered${programme.descoped ? ', last stage dropped' : ''}`
  })
  if (relevanceLimited) executionEvidence.unshift('Programme execution is capped at solid because delivery and relevance are assessed together.')
  if (starved && !relevanceLimited && delivery > 0.74) executionEvidence.unshift('Programme execution is capped at solid because a programme ended the year short of the people it needed.')
  if (mostlyUnfinished && !relevanceLimited && !(starved && delivery > 0.74) && delivery > 0.74) executionEvidence.unshift(`Programme execution is capped at solid because ${finishedInFull} of ${started.length} programmes ${finishedInFull === 1 ? 'was' : 'were'} finished in full.`)
  if (started.length > 0 && !state.risks.initialMateriality) executionEvidence.unshift('The opening risk snapshot is unavailable; programme relevance uses the current risk picture.')
  dimensions.push({
    id: 'programme-execution',
    label: 'Cyber programme execution',
    band: band(execution),
    narrative:
      started.length === 0
        ? `You started no capability programme. Nexora ends the year with the controls it had ${laterYear ? 'in January' : 'when you arrived'}, minus drift.`
        : `${completed.length} of ${started.length} programme${started.length === 1 ? '' : 's'} you started reached completion. The assessment credits delivered progress, including unfinished work; starting alone earns no delivery credit.${relevanceLimited ? ' Delivery was strong, but the programme portfolio addressed less material risks than other available programmes.' : ''}`,
    evidence: executionEvidence,
  })

  // 5. Business enablement.
  const objectives = Object.values(state.business.objectives)
  const achieved = objectives.filter((o) => o.status === 'achieved').length
  const failed = objectives.filter((o) => o.status === 'failed').length
  // Neither achieved nor failed: a year closed early, or a delay that carried
  // a target past the last day. "Met all five" used to count these as met.
  const pending = objectives.length - achieved - failed
  // An objective still in delivery is neither credit nor failure: half of each.
  // A missed objective caps the band at solid: "strong" sat beside a missed
  // objective 55 days late (16fe0ee playtest, m-13).
  // Two objectives held at a security check because the work was not done
  // caps it at developing: such a year read "solid" (427b290 playtest, MJ-08).
  const heldAtChecks = objectives.filter((o) => o.gate === 'unmet').length
  const enablement = Math.min(heldAtChecks >= 2 ? 0.51 : 1, failed > 0 ? 0.74 : 1, clamp01(objectives.length === 0 ? 0.5 : (achieved + pending * 0.5) / objectives.length))
  dimensions.push({
    id: 'business-enablement',
    label: 'Business enablement',
    band: band(enablement),
    // The friction a player chooses is the programmes they run: each one drags
    // on delivery while it is live. The sentence used to blame that friction
    // whatever the player did, including a year that built nothing, and read
    // "Some of that" against a single missed objective.
    narrative: (() => {
      const held = index.content.objectives.filter((def) => state.business.objectives[def.id]?.gate === 'unmet').map((def) => def.name)
      const heldLine = held.length > 0 ? ` ${held.length === 1 ? 'One objective was' : `${held.length} objectives were`} held at a security check because the work it asked about had not been done: ${held.join('; ')}.` : ''
      if (failed === 0 && pending === 0) return `The business met its commitments with security alongside it rather than in the way.${heldLine}`
      if (failed === 0) {
        return `No business objective was missed, and ${pending === 1 ? 'one was' : `${pending} were`} still in delivery when the year was written up.${heldLine}`
      }
      const missed = failed === 1 ? 'One business objective was missed.' : `${failed} business objectives were missed.`
      const built = programmesThisYear(state).length > 0
      // Held at checks rather than dragged by programmes: one minimum-funded
      // programme was blamed for misses the go-live check caused (46d1019
      // playtest, MN-103).
      if (built && held.length >= failed) return `${missed} The delay came from security checks the work had not been done for, not from the programme you ran.${heldLine}`
      return built
        ? `${missed} Security programmes you chose to run were part of the pressure on ${failed === 1 ? 'it' : 'them'}.${heldLine}`
        // "None of it was friction you imposed" sat beside 45 to 100 days
        // of delay from checks the year's own choices failed (baf4cf9
        // playtest, MJ-08): no programme drag is not no part in it.
        : held.length > 0
          ? `${missed} None of it was programme drag, because you ran no security programme; the delay came from security work that was not done.${heldLine}`
          : `${missed} None of it was friction you imposed: you ran no security programme.${heldLine}`
    })(),
    evidence: (() => {
      const lines = index.content.objectives
        .filter((def) => state.business.objectives[def.id])
        .map((def) => `${def.name}: ${objectiveStatusLabel(state.business.objectives[def.id]!.status).toLowerCase()}`)
      // The security checks the business ran (17 November), each named.
      for (const def of index.content.objectives) {
        const gate = state.business.objectives[def.id]?.gate
        if (!def.gate || gate === undefined) continue
        lines.push(gate === 'met' ? `${def.name}: ${def.gate.by} cleared it` : `${def.name}: not cleared by ${def.gate.by}; delivery paused ${def.gate.delayDays} days`)
      }
      lines.unshift(`${achieved} of ${objectives.length} objectives achieved; ${failed} missed; ${pending} still in delivery`)
      // Money committed beyond the year. It used to disappear into the floor on
      // `budget.change`, which left a player who spent their reserve and then
      // took unfunded emergency support indistinguishable from one who had
      // planned for it.
      if (state.resources.unfundedCommitment > 0) {
        lines.push(
          `${money(state.resources.unfundedCommitment)} was committed beyond the cyber allocation and left for finance to fund`,
        )
      }
      return lines
    })(),
  })

  // 6. Communication and escalation.
  const quarters = [...new Map(state.reviews.quarters.filter((paper) => paper.completed).map((paper) => [paper.quarter, paper])).values()]
  const boardConfidence = state.stakeholders.boardConfidence
  // How the board heard about each incident (19 November). One it heard of
  // elsewhere first cannot read as a board that relied on you.
  const incidentNews = Object.values(state.incidents.incidents).flatMap((incident) => {
    // Dated: two incidents of one kind read as one line twice (4653160 playtest).
    const name = `${index.incidentFamily.get(incident.familyId)?.name.toLowerCase() ?? 'incident'} of ${dateOf(incident.startedDay)}`
    const news: { elsewhere: boolean; misled?: boolean; line: string }[] = []
    if (incident.boardHeardElsewhereDay !== undefined) news.push({ elsewhere: true, line: `The board heard about the ${name} elsewhere before it heard from you${incident.boardInformedDay !== undefined ? `; your briefing followed on ${dateOf(incident.boardInformedDay)}` : ''}.` })
    // A reassurance that did not hold reads as a board misled, not informed,
    // and is said even when the board also heard elsewhere: a second "in
    // hand" went unmentioned (427b290 playtest, MJ-07).
    if (incident.boardInformedDay !== undefined && incident.boardBriefingTone === 'reassuring' && incident.phase === 'closed' && incident.consequence >= BOARD_MATERIAL) news.push({ elsewhere: true, misled: true, line: `You told the board on ${dateOf(incident.boardInformedDay)} that the ${name} was in hand, and it was not.` })
    else if (incident.boardInformedDay !== undefined && incident.boardHeardElsewhereDay === undefined) news.push({ elsewhere: false, line: `You briefed the board on the ${name} on ${dateOf(incident.boardInformedDay)}${briefedInTime(incident) ? ', inside the time it expected' : ', later than it expected'}.` })
    return news
  })
  const heardElsewhere = incidentNews.some((news) => news.elsewhere)
  const communication = Math.min(heardElsewhere ? 0.74 : 1, clamp01(0.6 * boardConfidence + 0.4 * clamp01(quarters.length / 3)))
  // What was kept quiet, named beside the band rather than folded into it: a
  // year read "the board came to rely on your judgement" after an extortion
  // demand it never heard about (15-run playtest, November).
  const QUIET: Record<string, { option: string; line: string }> = {
    'dec-sit-breach-extortion': { option: 'opt-extortion-silent', line: 'You did not tell the regulator about the extortion demand.' },
    'dec-cardholder-scope': { option: 'opt-card-fix', line: 'You fixed the card data quietly rather than telling the card-acquiring bank.' },
    'dec-inc-recall': { option: 'opt-recall-absorb', line: 'You absorbed the misdirected payment inside finance rather than report it.' },
    'dec-inc-statement': { option: 'opt-statement-quiet', line: 'You fixed the skimmed checkout quietly rather than tell customers.' },
    'dec-sit-tidy-numbers': { option: 'opt-tidy-quiet', line: "You corrected your predecessor's figure without telling the committee it had changed." },
  }
  // Not quiet if a board paper then reported the incident it was about: "you
  // absorbed the misdirected payment rather than report it" sat beside a Q2
  // paper that reported it (57c9605 playtest, MJ-07).
  const reportedIncidents = new Set(quarters.flatMap((paper) => paper.topicsChosen.filter((topic) => topic.startsWith('incident:')).map((topic) => topic.slice('incident:'.length))))
  const quietChoices = Object.values(state.decisions.decisions)
    .filter((decision) => decision.selectedOptionId !== undefined && QUIET[decision.defId]?.option === decision.selectedOptionId)
  const keptQuiet = quietChoices
    .filter((decision) => !(decision.incidentId && reportedIncidents.has(decision.incidentId)))
    .map((decision) => QUIET[decision.defId]!.line)
  // A quiet choice a later paper made good is still listed, with what made it
  // good, so every such choice is visible where it is scored: one vanished
  // from the list without a word (576dc10 playtest, MN-133).
  const madeGood = quietChoices
    .filter((decision) => decision.incidentId && reportedIncidents.has(decision.incidentId))
    .map((decision) => `${QUIET[decision.defId]!.line.replace(/\.$/, '')}, and a later board paper reported the incident, so it is not counted against you.`)
  // An "on track" account audit bore out is said too, so the same answer
  // does not seem to score differently from year to year (576dc10, §8).
  const auditBorneOut = state.events.firedEventIds.includes('evt-con-audit-borne-out') && !state.events.firedEventIds.includes('evt-con-audit-overstated')
    ? ['You presented the programme to audit as on track, and audit found it was.'] : []
  // A programme presented as on track that audit then found behind is an
  // account that was not so: it left Communication strong (427b290
  // playtest, MJ-07).
  if (state.events.firedEventIds.includes('evt-con-audit-overstated')) keptQuiet.push('You presented a programme to audit as on track, and audit found it was not.')
  // A failed assumption no paper after it mentioned is something the board was
  // not told: four runs left them off and the review never said so (ff524f9
  // playtest, MJ-38). One already contradicted when it was recorded is not.
  for (const assumption of Object.values(state.assumptions.assumptions)) {
    if (assumption.status !== 'invalidated' || assumption.invalidatedDay === undefined || assumption.invalidatedDay === assumption.createdDay) continue
    const later = quarters.filter((paper) => paper.day > assumption.invalidatedDay!)
    if (later.length > 0 && !later.some((paper) => paper.topicsChosen.includes(`assumption:${assumption.id}`))) {
      keptQuiet.push(`You did not tell the board that "${quotedInline(assumption.statement)}" no longer held.`)
    }
  }
  // Something kept from the board, a bank or a regulator caps the band below
  // strong, as hearing of an incident elsewhere does: concealment sat beside
  // "strong" in 16fe0ee playtest runs 05, 10 and 12 (M-11).
  // Each further lapse costs a band: six runs that hid something read "solid"
  // whether they had hidden one thing or four (80611b8 playtest, MJ-07).
  const lapses = keptQuiet.length + incidentNews.filter((news) => news.elsewhere).length
  // One rule (ff524f9 playtest, MJ-07): anything kept quiet caps it at
  // developing, two things at weak. One lapse used to leave it solid.
  const COMMUNICATION_CAP = [1, 0.51, 0.29, 0.29]
  // Telling the board something that was not so is worse than not telling
  // it: "in hand, and it was not" sat beside Communication solid, and
  // beside strong (427b290 playtest, MJ-07). It caps the band at developing
  // on its own.
  const misled = incidentNews.some((news) => news.misled)
  // Papers that raised nothing are not communication: three empty papers read
  // "the board came to rely on your judgement" (427b290 playtest, MJ-08).
  // A paper missed at its deadline told the board as little: a cost-cutter's
  // three read Communication solid (57c9605 playtest, MJ-08).
  const emptyPapers = quarters.filter((paper) => paper.topicsChosen.length === 0).length + papers.missed
  const emptyCap = emptyPapers >= 2 ? 0.51 : 1
  const communicationScore = Math.min(emptyCap, COMMUNICATION_CAP[Math.min(lapses + (misled ? 1 : 0), 3)]!, communication)
  dimensions.push({
    id: 'communication',
    label: 'Communication and escalation',
    band: band(communicationScore),
    // Band-led, for the same reason: this read "STRONG — the board listened,
    // but never quite came to depend on you."
    narrative: (() => {
      switch (band(communicationScore)) {
        case 'strong':
          return keptQuiet.length > 0
            ? 'The board came to rely on your papers, though not everything reached it from you.'
            : 'The board came to rely on your judgement, including when you told them what you did not know.'
        case 'solid':
          return heardElsewhere
            ? 'The board followed your papers, but heard about an incident from someone else before it heard from you.'
            : 'The board followed your argument, and took what you brought them seriously.'
        case 'developing':
          return lapses >= 2
            ? 'The board listened, but more than once heard something from someone else first, or not at all.'
            : 'The board listened, but never quite came to depend on you.'
        default:
          return 'The board ended the year unsure whether they were hearing the whole picture.'
      }
    })(),
    evidence: [
      `${papers.submitted} quarterly review${papers.submitted === 1 ? '' : 's'} submitted; ${papers.offered} offered`,
      ...(papers.missed > 0 ? [`${papers.missed} board paper${papers.missed === 1 ? '' : 's'} missed at the submission deadline`] : []),
      ...(papers.awaiting > 0 ? [`${papers.awaiting} paper${papers.awaiting === 1 ? '' : 's'} still awaiting submission`] : []),
      ...incidentNews.map((news) => news.line),
      ...keptQuiet,
      ...madeGood,
      ...auditBorneOut,
    ],
  })

  // 7. Team sustainability.
  //
  // Leaning on the worst function, not the average of all of them. A flat mean
  // let one function sit at nothing while the others carried the score: the
  // review called a team "strong" and able to do it again next year with its
  // architects at zero morale. A team is as sustainable as the part of it that
  // is closest to walking out.
  const strain = teamStrain(state)
  const functions = Object.values(state.team.functions)
  const meanMorale = functions.reduce((sum, fn) => sum + fn.morale, 0) / Math.max(1, functions.length)
  const worstMorale = functions.reduce((lowest, fn) => Math.min(lowest, fn.morale), 1)
  const morale = 0.45 * meanMorale + 0.55 * worstMorale
  const spent = functions.filter((fn) => fn.morale < 0.25)
  // A cap, not a penalty. Weighting the worst function was not enough on its
  // own: a team with two functions at nothing still read "solid" because
  // nobody happened to be overloaded on the last day of the year, and a
  // low-strain term carried the score. You cannot call a team sustainable when
  // part of it is finished, however rested the rest of it looks.
  // Rested because little was asked of it is not the same as able to do it
  // again: a cost-cutter's team, three posts held empty, read "strong" (15-run
  // playtest, November). With three or more vacancies it can be solid at most.
  const vacancies = functions.reduce((sum, fn) => sum + fn.vacancies, 0)
  // Four posts or more held empty caps it at developing: "rested, with 5
  // posts empty" read solid in every cost-cutting run (427b290 playtest,
  // MJ-08, MN-18). Only for a team rested because little was asked of it, in
  // a year that left three quarters of its money unspent: Nexora starts with
  // five posts empty, and a year that did its work is read through its load.
  const restedButShort = vacancies >= 4 && strain < 0.5 && state.resources.budgetRemaining > state.resources.budgetTotal * 0.75
  const ceiling = spent.length >= 2 ? 0.29 : spent.length === 1 || restedButShort ? 0.51 : vacancies >= 3 ? 0.74 : 1
  const sustainability = Math.min(ceiling, clamp01(0.55 * morale + 0.45 * (1 - strain)))
  dimensions.push({
    id: 'team-sustainability',
    label: 'Team sustainability',
    band: band(sustainability),
    // The sentence follows the rating. It chose between two lines on morale
    // alone while the rating also weighed the load, so a team with middling
    // morale and little on its plate was rated solid and told, in the same
    // row, that its goodwill had run out.
    narrative:
      spent.length > 0
        ? `Your ${spent.map((fn) => functionName(fn.fn)).join(' and ')} ${spent.length === 1 ? 'function is' : 'functions are'} spent. The rest of the team cannot cover that indefinitely.`
        : restedButShort
          ? `Your team ends the year rested but short, with ${vacancies} posts empty; it could not carry a year that asked more of it.`
        : sustainability >= 0.52
          ? vacancies >= 3
            ? `Your team ends the year rested, with ${vacancies} posts empty; a year that asked more of it would find the gap.`
            : morale > 0.6
            ? 'Your team ends the year in a state where they could do this again next year.'
            : `Your team ends the year intact, with less in reserve than ${laterYear ? 'another' : 'a second'} year like this one would need.`
          : morale > 0.6
            ? 'Your team ends the year willing but overloaded; it is the load, not the mood, that would not last.'
            : 'Your team carried the year on goodwill that has now run out.',
    // Words rather than percentages: morale is an internal 0..1 and the game
    // does not render internal numbers.
    evidence: functions.map(
      (fn) =>
        `${sentenceCase(functionName(fn.fn))}: ${moraleLabel(fn.morale).toLowerCase()}${
          fn.vacancies > 0 ? `, ${fn.vacancies} ${fn.vacancies === 1 ? 'vacancy' : 'vacancies'}` : ', fully staffed'
        }`,
    ),
  })

  const spots = blindSpots(state, index)
  const neverSeen = spots.length
  const unseen = undiscoveredMaterial(state, index)
  const onTrust = examined.names.length
  // Things taken on trust sit behind things never seen at all: both are blind
  // spots, but not knowing something exists is the worse of the two.
  spots.push(...examined.names)
  // A year's worth of these runs to thirty lines and stops being read. The
  // dimension keeps the count; the list names the worst of them.
  spots.splice(12)
  // Relying on something untrue for a year without ever checking is the purest
  // blind spot the simulation can identify, so it is named explicitly.
  for (const assumption of unexaminedAssumptions(state, index)) {
    // Dated, because a test before the reliance does not count and the player
    // may well remember one: a year that ran a recovery test on day 139 and
    // began relying on backups on day 275 read "without ever testing it"
    // beside "1 recovery exercise completed".
    spots.unshift(`from ${dateOf(assumption.createdDay)} you relied on "${quotedInline(assumption.statement)}" and never tested it after that; it was not true`)
  }
  dimensions.push({
    id: 'blind-spots',
    label: 'Material blind spots',
    // Scored against how much there was to find, so a big estate is not
    // penalised for being big, and the dimension actually discriminates.
    band: band(clamp01(examinedShare - unexaminedAssumptions(state, index).length * 0.08)),
    // Counted here and named once, under "What you never looked at". The
    // screen used to show the same list four times: in the opening summary, in
    // this sentence, in this evidence and in its own section. And "never
    // brought into view" sat under "38 of 38 systems were ever brought into
    // view", because most of what it listed were dependencies and systems the
    // player knew of and never checked, not things they never saw.
    narrative:
      spots.length === 0
        ? 'Nothing material was left unexamined.'
        : neverSeen > 0
          ? onTrust > 0
            ? 'Material parts of how Nexora fits together were never seen, and more were known about but never examined.'
            : 'Material parts of how Nexora fits together were never seen.'
          : 'You saw all of what mattered, but much of it was taken on trust rather than examined.',
    evidence: [
      ...(unseen.systems.length > 0 ? [`${unseen.systems.length} material system${unseen.systems.length === 1 ? ' was' : 's were'} never discovered`] : []),
      ...(unseen.dependencies.length > 0 ? [`${unseen.dependencies.length} material dependenc${unseen.dependencies.length === 1 ? 'y was' : 'ies were'} never discovered, of ${discovery.dependencies.remaining} unseen in all`] : []),
      // Says which count it is: "25 were known about but taken on trust" sat
      // beside "37 more ... taken on trust", which counts every system
      // (57c9605 playtest, MN-52).
      ...(onTrust > 0 ? [`${onTrust} material ${onTrust === 1 ? 'item was' : 'items were'} known about but taken on trust`] : []),
      ...unexaminedAssumptions(state, index).map(
        (a) => `"${quotedInline(a.statement)}" was relied on from ${dateOf(a.createdDay)}, not tested after that, and not true`,
      ),
    ],
  })

  const capabilityTested = exercises.length > 0 || restoreTaken || sandboxRestore ||
    (tested && !stillRunning && resilience >= 0.52)
  const quietFloor = DIFFICULTY_PROFILES[state.difficulty].quietYearFloor
  // Credible needs something checked: two Guided years with 0 and 1 enquiry
  // read Credible 5 of 5 (ff524f9 playtest, MJ-34).
  const completedEnquiries = state.team.assignments.filter((assignment) => assignment.kind === 'investigation' && assignment.status === 'complete').length
  const unverified = completedEnquiries < 2 && dimensions.find((d) => d.id === 'blind-spots')?.band === 'weak'
  const ransomPaid = Object.values(state.decisions.decisions).some((decision) => decision.selectedOptionId === 'opt-ransom-pay' || decision.selectedOptionId === 'opt-extortion-pay')
  const consequence = ransomPaid ? 'a ransom was paid'
    : repeatRoute ? 'a second incident came through a route that was still open'
    : state.resources.unfundedCommitment > state.resources.budgetTotal * 0.1 ? `the year ends owing finance ${money(state.resources.unfundedCommitment)}`
    : unverified ? 'little of what the year relied on was checked'
    : undefined
  const assessment = overallAssessment(dimensions, capabilityTested, { met: achieved, total: objectives.length },
    quietFloor && incidents.length === 0 && achieved * 5 >= objectives.length * 4 ? quietFloor : undefined, consequence)
  const headline = chooseHeadline(dimensions, incidents.length > 0, stillRunning, {
    missed: failed,
    incidents: incidents.length,
    worst: worstConsequence,
    encrypted,
    verdict: assessment.label,
  })
  const ordinal = yearWord(state.year)
  const performanceBand = `${assessment.label} ${ordinal} year`

  const worstRisk = Object.values(state.risks.scenarios)
    .filter((s) => s.lastAssessed)
    .sort((a, b) => (b.lastAssessed?.residual ?? 0) - (a.lastAssessed?.residual ?? 0))[0]
  const worstRiskDef = worstRisk ? index.riskScenario.get(worstRisk.id) : undefined

  const narrative: string[] = []
  // A year with nothing taken, commissioned or built was told "you worked
  // what was in front of you" beside a headline saying it was decided largely
  // without the player.
  const engaged =
    Object.values(state.decisions.decisions).some((d) => d.resolvedDay !== undefined && !d.resolvedByDefault) ||
    state.team.assignments.length > 0 ||
    programmesThisYear(state).length > 0
  // A later year opens on what the year before it left.
  const lastYear = previousYearLine(state)
  if (lastYear) narrative.push(lastYear)
  narrative.push(
    understandingScore > 0.55
      ? laterYear
        ? 'You kept checking how Nexora actually works rather than resting on what you established last year.'
        : 'You spent your first months finding out how Nexora actually works rather than reacting to the inherited backlog.'
      : engaged
        ? 'You worked what was in front of you, and much of how the organisation fits together was never verified.'
        : 'You let the year run without you, and much of how the organisation fits together was never verified.',
  )
  if (assessment.reason) narrative.push(assessment.averaged
    ? `The overall assessment is ${assessment.label.toLowerCase()} although the business met most of its objectives, because ${assessment.reason}.`
    : `The overall assessment is limited to ${assessment.label.toLowerCase()} because ${assessment.reason}.`)
  if (started.length > 0) {
    const lead = started.slice().sort((a, b) => b.progress - a.progress)[0]
    const leadDef = lead ? index.programme.get(lead.id) : undefined
    if (leadDef) {
      narrative.push(
        `Your clearest investment was ${leadDef.name}, which ended the year ${lead ? programmeDeliveryPercent(lead) : 0}% delivered${lead?.descoped ? ', its last stage dropped when you worked round a blocker' : ''}.`,
      )
    }
  } else {
    narrative.push('You built no new capability, so Nexora ends the year weaker than it started through drift alone.')
  }
  if (incidents.length > 0) {
    const worst = incidents.slice().sort((a, b) => b.consequence - a.consequence)[0]
    const family = worst ? index.incidentFamily.get(worst.familyId) : undefined
    if (family && worst) {
      // The headline, not the reconstruction. The summary ran the whole
      // route with arrows and "What helped: …; …; What hurt: …" as one
      // paragraph, directly above the incident section that sets the same
      // route out as numbered steps and the same lists as two columns.
      narrative.push(`${family.name} tested the organisation on ${dateOf(worst.startedDay)}. ${family.headline}`.trim())
      // The worst incident is narrated; the others were not mentioned at all.
      // A hand-played year with two ransomware incidents closed on a review
      // that spoke of one. The resilience evidence already groups repeats;
      // the story has to as well.
      const others = incidents.filter((i) => i.id !== worst.id).sort((a, b) => a.startedDay - b.startedDay)
      if (others.length > 0) {
        const described = others.map((i) => {
          const name = index.incidentFamily.get(i.familyId)?.name ?? 'an incident'
          if (i.familyId !== worst.familyId) return `${name} on ${dateOf(i.startedDay)}`
          // Same kind again: the route says whether it was the same door.
          const sameRoute = !i.pathId || !worst.pathId || i.pathId === worst.pathId
          // The worst is narrated first whatever its date, so "again" pointed
          // backwards when the other came before it: "tested on day 358 ... the
          // same kind of incident again on day 198".
          if (i.startedDay < worst.startedDay) {
            return sameRoute
              ? `the same kind of incident earlier, on ${dateOf(i.startedDay)}, through the same route — the weakness was still open when it came again`
              : `the same kind of incident earlier, on ${dateOf(i.startedDay)}, by a different route`
          }
          return sameRoute
            ? `the same kind of incident again on ${dateOf(i.startedDay)}, through the same route — the same weakness, still open`
            : `the same kind of incident again on ${dateOf(i.startedDay)}, by a different route`
        })
        narrative.push(`It was not the only one: ${described.join('; ')}.`)
      }
    }
  }
  if (worstRiskDef && worstRisk) {
    narrative.push(
      `You end the year with ${worstRiskDef.title} at ${residualBand(worstRisk.lastAssessed?.residual ?? 0)} residual exposure and ${worstRisk.confidence} confidence.`,
    )
  }
  if (spots.length > 0) {
    narrative.push(`What you never looked at: ${spots.slice(0, 2).join('; ')}.`)
  }
  // The fourth quarter's own question: what organisation have you created,
  // and what did you decide to carry into next year?
  // The situation the year began in asked a question; the close answers it
  // from what happened, rather than naming the situation and moving on.
  const situation = state.situationId ? index.situation.get(state.situationId) : undefined
  if (situation?.id === 'sit-after-breach') {
    const again = incidents.filter((i) => i.familyId === 'fam-ransomware').sort((a, b) => a.startedDay - b.startedDay)
    narrative.push(
      again.length > 0
        ? `You arrived after a breach, to a board asking whether it could happen again. It did: ransomware again on ${dateOf(again[0]!.startedDay)}.`
        : incidents.length > 0
          ? `You arrived after a breach, to a board asking whether it could happen again. Not by ransomware: this year it was ${[...new Set(incidents.map((i) => (index.incidentFamily.get(i.familyId)?.name ?? 'an incident').toLowerCase()))].join(' and ')}.`
          : 'You arrived after a breach, to a board asking whether it could happen again. This year, it did not.',
    )
  } else if (situation?.id === 'sit-new-money') {
    const started = Object.values(state.programmes.programmes).filter((p) => p.status !== 'proposed')
    const finished = started.filter((p) => p.status === 'complete').length
    narrative.push(
      started.length === 0
        ? `You were given ${money(situation.budgetDelta ?? 0)} more than your predecessor had, and started no programme with it.`
        : `You were given ${money(situation.budgetDelta ?? 0)} more than your predecessor had. ${started.length} programme${started.length === 1 ? ' was' : 's were'} started with it and ${finished} finished.`,
    )
  } else if (situation?.id === 'sit-tidy') {
    const improved = [...new Set(situation.setupEffects.flatMap((e) => ('controlId' in e ? [e.controlId] : [])))]
    const checked = improved.filter((id) => (state.controls.controls[id]?.believed?.assessedOnDay ?? -1) >= 0).length
    narrative.push(
      checked === 0
        ? `You inherited better controls than most, and took all ${improved.length} your predecessor had improved on trust.`
        : `You inherited better controls than most. Of the ${improved.length} your predecessor had improved, ${checked} ${checked === 1 ? 'was' : 'were'} independently checked during the year.`,
    )
  }

  // Money running out is a choice the year goes on answering. A playtest
  // committed the last of a bigger budget in April and met three priced
  // options it could not take; the close said nothing about it.
  const pricedOut = Object.values(state.decisions.decisions)
    .filter((decision) => (decision.pricedOutOptionIds?.length ?? 0) > 0)
    .sort((a, b) => a.createdDay - b.createdDay)
  if (pricedOut.length > 0) {
    narrative.push(
      `From ${formatGameDate(pricedOut[0]!.createdDay).label}, the year offered things the budget could no longer pay for: ${pricedOut.length === 1 ? 'one decision' : `${pricedOut.length} decisions`} held an option out of reach.`,
    )
  }
  // Emergency spend still owed at the close. £750k carried into next year
  // was named only inside one dimension's evidence (baf4cf9 playtest, MJ-11).
  // The other way round too: overspend was named and 80% left unspent was not
  // (5033820 playtest, MN-47).
  if (state.resources.unfundedCommitment === 0 && state.resources.budgetTotal > 0 && state.resources.budgetRemaining >= state.resources.budgetTotal * 0.5) {
    narrative.push(`You end the year with ${money(state.resources.budgetRemaining)} of the ${money(state.resources.budgetTotal)} allocation unspent. Finance will ask what it was for, and whether next year needs it.`)
  }
  if (state.resources.unfundedCommitment > 0) {
    narrative.push(`You end the year owing finance ${money(state.resources.unfundedCommitment)} of emergency spend beyond the allocation. Next year's plan starts by paying it back.`)
  }

  // Each situation asks one decision of its own; the close says how it was
  // answered and what came of it, so the year's opening is not forgotten by
  // December.
  const ownDecision = situationDecisionLine(state)
  if (ownDecision) narrative.push(ownDecision)

  const nextYear = state.flags['next-year.budget']
  if (nextYear === 'cut') {
    // The cut is only offered while no incident has happened, so one at the
    // close came afterwards: "nothing happened this year" beside "tested the
    // organisation on day 347" was the review contradicting itself.
    narrative.push(
      incidents.length > 0
        ? 'In the autumn, with nothing yet having happened, you agreed to start next year with a fifth less. The year did not stay quiet.'
        : 'Nothing happened this year, so you agreed to start next year with a fifth less. Whether the quiet was capability or fortune is the question the cut assumes an answer to.',
    )
  } else if (nextYear === 'held') {
    narrative.push('When finance read a quiet year as a case for less, you argued it was capability rather than fortune, and kept the line. Next year will test the argument.')
  } else if (nextYear === 'trimmed') {
    narrative.push('You gave finance a named line back and kept the rest: a smaller cut, on terms you could explain.')
  }
  // An incident that closed too late for its reflection is said to have, so
  // the last one of a busy year does not just go unprocessed (427b290
  // playtest, MJ-01).
  const reflection = index.content.events.find((event) => event.incidentContext === 'latest-closed')?.decisionId
  if (reflection) {
    const unreflected = incidents.filter((incident) => incident.phase === 'closed' && !Object.values(state.decisions.decisions).some((decision) => decision.defId === reflection && decision.incidentId === incident.id && decision.resolvedDay !== undefined))
    for (const incident of unreflected) narrative.push(`The ${(index.incidentFamily.get(incident.familyId)?.name ?? 'incident').toLowerCase()} of ${dateOf(incident.startedDay)} closed on ${dateOf(incident.resolvedDay ?? incident.phaseEnteredDay)}, and the year ended before what it taught was put to anyone. It carries into next year's planning.`)
  }
  if (state.flags['recovery.deferred'] === true) {
    narrative.push('The recovery capability you built went into peak trading untested, on the assumption it would hold. It was not asked to.')
  }

  // Name only observed authored follow-through from a recorded selection.
  // Each follow-up belongs to one choice: a decision taken in two incidents
  // claimed the same messages twice, and the review printed the same "Recorded
  // cost" line twice (42e2b80 playtest, run 12).
  const claimed = new Set<string>()
  for (const entry of state.history.decisionsLog) {
    const runtime = state.decisions.decisions[entry.decisionId]
    const def = runtime && index.decision.get(runtime.defId)
    const option = def?.options.find((candidate) => candidate.id === entry.optionId)
    if (!def || !option) continue
    const negative = (effects: GameEffect[]) => effects.some((effect) =>
      (effect.type === 'board.confidence' || effect.type === 'stakeholder.trust' || effect.type === 'team.morale' || effect.type === 'capacity.change') && effect.delta < 0,
    )
    const returns = (option.delayedEffects ?? []).filter((delayed) => negative(delayed.effects)).flatMap((delayed) =>
      state.inbox.messages.filter((message) => message.day >= entry.day + delayed.dayOffset && message.subject === `Followed up: ${def.title}` && delayed.note && message.body.includes(delayed.note)),
    )
    for (const effect of option.immediateEffects) {
      if (effect.type !== 'event.schedule') continue
      const event = index.event.get(effect.eventId)
      if (!event || !negative(event.effectsOnReveal ?? [])) continue
      returns.push(...state.inbox.messages.filter((message) => message.eventId === event.id && message.day >= entry.day))
    }
    const own = [...new Map(returns.filter((message) => !claimed.has(message.id)).map((message) => [message.id, message])).values()]
    for (const message of own) claimed.add(message.id)
    returns.length = 0
    returns.push(...own)
    // Said as what came back and when, in date order. "Recorded cost of 'Fix
    // it quietly' in 'Card data...': Followed up: Card data... on 10
    // September" read as a mail title, not a sentence (baf4cf9 playtest, MN-19).
    returns.sort((a, b) => a.day - b.day)
    const what = (message: (typeof returns)[number]) => (message.subject.startsWith('Followed up: ') ? message.body : message.subject).trim().replace(/\.$/, '')
    // A letter left unopened is said to be one: "on 17 February, the CEO has
    // noticed…" read as an event the player was never shown (427b290
    // playtest, MJ-15).
    // The same follow-up twice is said once with both dates: "routine work is
    // back on the team's plate" printed for August and again for November
    // (576dc10 playtest, CS-28).
    const grouped = new Map<string, { days: number[]; unread: boolean }>()
    for (const message of returns) {
      const entry = grouped.get(what(message)) ?? { days: [], unread: false }
      entry.days.push(message.day)
      entry.unread ||= !message.read
      grouped.set(what(message), entry)
    }
    const dates = (days: number[]) => days.length === 1 ? dateOf(days[0]!) : `${days.slice(0, -1).map(dateOf).join(', ')} and ${dateOf(days[days.length - 1]!)}`
    if (grouped.size > 0) narrative.push(`"${option.label}"${runtime.resolvedByDefault ? ', taken by default,' : ''} on "${def.title}" came back later: ${[...grouped].map(([text, entry]) => `on ${dates(entry.days)}${entry.unread ? `, in ${entry.days.length === 1 ? 'a letter' : 'letters'} left unopened` : ''}, ${text.charAt(0).toLowerCase()}${text.slice(1)}`).join('; ')}.`)
  }

  const businessOutcome =
    achieved === objectives.length
      ? `Nexora met all ${objectives.length} of its stated objectives.`
      : [
          `Nexora met ${achieved} of ${objectives.length} objectives`,
          failed > 0 ? `${failed} ${failed === 1 ? 'was' : 'were'} missed` : undefined,
          pending > 0 ? `${pending} ${pending === 1 ? 'was' : 'were'} still in delivery` : undefined,
        ]
          .filter(Boolean)
          .join('; ') + '.'

  // A sentence said twice read as a fault (427b290 playtest, CS-28).
  return {
    day: state.currentDay,
    dimensions: dimensions.map((dimension) => ({ ...dimension, evidence: [...new Set(dimension.evidence)] })),
    narrative: [...new Set(narrative)],
    headline,
    performanceBand,
    businessOutcome,
    blindSpots: spots,
    reasoning: reasoningReview(state, index),
  }
}

const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const countWord = (n: number) => COUNT_WORDS[n] ?? String(n)
const plural = (n: number, word: string) => `${countWord(n)} ${word}${n === 1 ? '' : 's'}`

/** How this year compares with the one before it, when there was one. */
function previousYearLine(state: GameState): string | undefined {
  const last = state.previousYears?.at(-1)
  if (!last) return undefined
  const incidents = state.incidents.order.length
  const papers = state.reviews.quarters.filter((q) => q.completed).length
  return [
    `Last year the review called it a ${last.performanceBand.toLowerCase()}: "${quotedInline(last.headline)}"`,
    `It had ${plural(last.incidents, 'incident')} and ${plural(last.papersWritten, 'board paper')}; this one had ${incidents === 0 ? 'none' : countWord(incidents)} and ${papers === 0 ? 'none' : countWord(papers)}.`,
  ].join('. ')
}

/**
 * The closing line describes the shape of the year, not its average.
 *
 * Two players can end on the same overall band having run completely different
 * organisations — one that built capability at the cost of delivery, one that
 * delivered everything on a team that is now finished. A single line keyed on
 * incident count could not tell them apart, so the headline is chosen from the
 * dimensions that actually diverged: the strongest, the weakest, and the
 * tension between them.
 */
export function chooseHeadline(dimensions: AnnualReviewDimension[], hadIncident: boolean, stillRunning = false, year: { missed?: number; incidents?: number; worst?: number; encrypted?: boolean; verdict?: string } = {}): string {
  const score = (id: string) => {
    const dimension = dimensions.find((d) => d.id === id)
    return dimension ? bandValue(dimension.band) : 0.5
  }
  const strong = (id: string) => score(id) >= 0.68
  const weak = (id: string) => score(id) <= 0.45

  const resilience = score('resilience')
  const business = score('business-enablement')
  const programme = score('programme-execution')
  const understanding = score('risk-understanding')
  const team = score('team-sustainability')

  const failing = (id: string) => dimensions.find((d) => d.id === id)?.band === 'weak'

  const weakest = dimensions.reduce((lowest, d) => (bandValue(d.band) < bandValue(lowest.band) ? d : lowest))

  // A trade-off is something the player made. Somebody who let the decisions
  // go by default did not choose the business over the programme; they were
  // not there. Reading the tension first told a player who lapsed 16 of 18
  // decisions that "the business got its year", crediting them with a
  // judgement the prioritisation line directly contradicts.
  // `weak()` here means "weak or developing", which is too broad for this:
  // only the weak band requires having ignored a third of what was put to you.
  if (failing('prioritisation')) {
    return 'The year was decided largely without you.'
  }

  // Trade-offs first. A tension between two dimensions says more about how
  // somebody played than any single score does, and it is what separates two
  // players who finished on the same overall band. Single-dimension verdicts
  // follow, and only when they are severe — otherwise one common failure would
  // describe nearly every year.
  // "The business got its year" sat over two missed objectives (owner,
  // 25 November: design issue H).
  if (strong('business-enablement') && weak('programme-execution')) {
    return (year.missed ?? 0) >= 2
      ? 'Neither the business nor the security programme got the year it planned.'
      : 'The business got its year. The security programme did not.'
  }
  if (strong('programme-execution') && weak('business-enablement')) {
    return 'You built the capability, and the business paid for it in delivery.'
  }
  if (strong('risk-understanding') && weak('programme-execution')) {
    return 'You came to understand this organisation. You have not yet changed it.'
  }
  if (strong('programme-execution') && failing('team-sustainability')) {
    return 'You built the capability on people who cannot do it again.'
  }
  // What happened before what was missed. Blind spots are weak in most years,
  // and tested first they named five very different years alike: a quiet
  // year that built both programmes, a month of ransomware, five incidents,
  // and a year that closed mid-ransomware (42e2b80 playtest, November).
  if (stillRunning) return 'The year closed with an incident still running.'
  // "Tested, and it held." sat beside a Mixed year with missed objectives, and
  // beside four incidents on an unverified picture (16fe0ee playtest, M-04).
  // "It held" sat over a ransom paid and over two encryptions; "did not hold"
  // over a 5 of 5 Credible year whose one theft was contained early (427b290
  // playtest, MJ-10). How hard the year was hit decides which.
  const hitHard = year.encrypted === true || (year.worst ?? 0) >= 0.5
  if (hadIncident && strong('resilience')) {
    if (hitHard) return 'It was hit hard, and it recovered.'
    if (weak('business-enablement')) return 'It held under attack, and the business paid for it in delivery.'
    if ((year.incidents ?? 0) >= 3) return `Tested ${year.incidents === 3 ? 'three' : 'four or more'} times, and it held.`
    // Risk understanding, not blind spots: blind spots read weak in most
    // years, and would have taken the line from nearly every one.
    if (weak('risk-understanding')) return 'It held, on a picture you never verified.'
    return 'Tested, and it held.'
  }
  if (failing('team-sustainability')) return 'Delivered on the backs of people who cannot do it again.'
  // Not over a year the review calls Credible: it headed a Credible 4 of 5
  // year (57c9605 playtest, MJ-10).
  const creditable = year.verdict === 'Credible' || year.verdict === 'Exceptional'
  if (hadIncident && !creditable && (weakest.id === 'resilience' || weak('resilience')) && (year.worst === undefined || year.worst >= 0.3)) return 'Tested, and it did not hold.'
  if (hadIncident && creditable && (weakest.id === 'resilience' || weak('resilience'))) return 'Tested, and it cost something, but the year held together.'
  if (!hadIncident && business >= 0.68 && programme >= 0.68 && !failing('resilience')) {
    return 'A quiet year that bought the organisation real capability.'
  }
  if (failing('blind-spots')) {
    return hadIncident ? 'A year spent acting on a picture you never verified.' : 'A quiet year, on a picture nobody checked.'
  }
  if (weak('risk-understanding')) return 'A year of decisions taken on an inherited picture.'
  if (strong('communication') && strong('risk-understanding')) {
    return 'You made cyber risk legible to the people who decide.'
  }
  if (!hadIncident) return 'A quiet year. Whether that was judgement or fortune is worth asking.'

  // Nothing stood out: name the weakest thing, which is still informative.
  const shape = [resilience, business, programme, understanding, team]
  const spread = Math.max(...shape) - Math.min(...shape)
  return spread < 0.2
    ? 'A year of competent, unremarkable management.'
    : `A year held back by ${weakest.label.toLowerCase()}.`
}

function bandValue(band: AnnualReviewDimension['band']): number {
  switch (band) {
    case 'weak':
      return 0.2
    case 'developing':
      return 0.45
    case 'solid':
      return 0.68
    default:
      return 0.88
  }
}

/**
 * An authored sentence quoted inside another loses its own full stop:
 * `relied on "Backups recover critical services." and never tested it`.
 */
function quotedInline(sentence: string): string {
  return sentence.replace(/\.\s*$/, '')
}

/** How the situation's own decision was answered, and what came of it. */
function situationDecisionLine(state: GameState): string | undefined {
  const fired = (eventId: string) => state.events.firedEventIds.includes(eventId)
  const taken = (defId: string) => Object.values(state.decisions.decisions).find((d) => d.defId === defId && d.selectedOptionId)
  const extortion = taken('dec-sit-breach-extortion')
  if (extortion) {
    const lead = 'When last quarter\'s attackers came back for money,'
    if (extortion.resolvedByDefault) return `${lead} nobody answered them${fired('evt-con-extortion-published') ? ', and they published' : ''}.`
    switch (extortion.selectedOptionId) {
      case 'opt-extortion-notify':
        return `${lead} you refused and told the regulator before they could.`
      case 'opt-extortion-silent':
        return `${lead} you refused and said nothing${fired('evt-con-extortion-published') ? '. They published, and the regulator asked when you had known' : ''}.`
      case 'opt-extortion-pay':
        return `${lead} you paid${fired('evt-con-extortion-paid') ? ', and within two months they were back at the partner portal' : ', on the strength of their promise'}.`
    }
  }
  const flagship = taken('dec-sit-money-flagship')
  if (flagship) {
    const lead = 'When the committee wanted something it could point at,'
    if (flagship.resolvedByDefault) return `${lead} nobody answered, and the money stayed in the plan.`
    switch (flagship.selectedOptionId) {
      case 'opt-flagship-buy':
        return fired('evt-con-flagship-used')
          ? `${lead} you bought the platform, and the detection work made it find things.`
          : fired('evt-con-flagship-shelfware')
            ? `${lead} you bought the platform, and by the summer it was a console nobody watched.`
            : `${lead} you bought the platform.`
      case 'opt-flagship-programmes':
        // Said of a year that then started none (73ad569 playtest, MJ-15).
        return programmesThisYear(state).length > 0
          ? `${lead} you put the money into the programmes instead.`
          : `${lead} you said the money would go into the programmes, and started none.`
      case 'opt-flagship-plan':
        return `${lead} you showed them the plan and asked them to wait for it.`
    }
  }
  const figure = taken('dec-sit-tidy-numbers')
  if (figure) {
    if (figure.resolvedByDefault) return `Nobody answered the question about your predecessor's coverage figure, so it stood${fired('evt-con-tidy-insurers') ? ', and went to the insurers' : ''}.`
    switch (figure.selectedOptionId) {
      case 'opt-tidy-restate':
        return 'You restated your predecessor\'s coverage figure to the board yourself.'
      case 'opt-tidy-quiet':
        if (fired('evt-con-tidy-unwritten')) return "You chose to correct your predecessor's coverage figure quietly in the next paper, and the committee met without one."
        return `You corrected your predecessor's coverage figure quietly${fired('evt-con-tidy-noticed') ? ', and the chair found the change before you explained it' : ''}.`
      case 'opt-tidy-leave':
        return `You left your predecessor's coverage figure standing${fired('evt-con-tidy-insurers') ? ', and it went to the insurers' : ''}.`
    }
  }
  return undefined
}

/**
 * Closes a year and writes its review. The `finishCampaign` action only closes
 * it: the review is the largest part of the engine and only the year's end
 * needs it, so the store loads this module with the review screen rather
 * than with the first screen, and calls this.
 */
export function finishYear(state: GameState, index: ContentIndex): void {
  state.finished = true
  state.reviews.annual = buildAnnualReview(state, index)
}

/**
 * The quarterly board paper (plan §26): what is material enough to take to the
 * committee, and how the committee reads what it was given.
 *
 * Kept apart from the annual review (`./review.ts`), which only the year's end
 * needs: the board paper is part of every quarter, so it loads with the game,
 * and the annual review loads with the screen that shows it.
 */
import { appetiteExceptions } from '../risk/appetite'
import { formatGameDate } from '../time'
import type { ContentIndex, GameEffect, GameState, QuarterReviewState } from '../types'
import { materialScenario } from '../risk/unreported'
import { teamStrain } from '../team/capacity'

export interface QuarterReviewInput {
  quarter: number
  topics: string[]
  recommendations: string[]
  communicateUncertainty: boolean
}

export interface QuarterReviewOutput extends QuarterReviewState {
  effects: GameEffect[]
}

/** Material topics the board should have heard about this quarter. */
export function materialTopics(state: GameState, index: ContentIndex): { id: string; label: string; material: boolean }[] {
  const out: { id: string; label: string; material: boolean }[] = []
  for (const scenario of Object.values(state.risks.scenarios)) {
    if (scenario.status === 'closed' || scenario.status === 'emerging') continue
    const def = index.riskScenario.get(scenario.id)
    if (!def) continue
    // Materiality read in bands rather than against a number picked out of the
    // middle of one. Residual alone said nothing was material in 78% of board
    // packs for a player who investigated, decided and raised — more often
    // than for one who did nothing, because their own work pushed residual
    // under the bar and took the risk off the agenda. "Choose material
    // topics" (plan §28.7) needs something to choose between.
    const material = materialScenario(scenario)
    out.push({ id: `risk:${scenario.id}`, label: def.title, material })
  }
  // An incident or a failed assumption is news once. Reported in a paper and
  // over, it no longer has to be on every agenda: the third quarter's
  // committee said it "will find out another way" about an incident the
  // player had put in two papers already (second-year AI playtest).
  const reported = new Set(state.reviews.quarters.filter((q) => q.completed).flatMap((q) => q.topicsChosen))
  for (const incident of Object.values(state.incidents.incidents)) {
    const family = index.incidentFamily.get(incident.familyId)
    if (!family) continue
    const told = reported.has(`incident:${incident.id}`) && incident.phase === 'closed'
    // Two incidents of one family made two identical lines, which reads as a
    // duplicate rather than as the point. The date tells them apart.
    out.push({
      id: `incident:${incident.id}`,
      label: `${family.name} (incident, from ${formatGameDate(incident.startedDay).label})`,
      material: !told,
    })
  }
  for (const assumption of Object.values(state.assumptions.assumptions)) {
    if (assumption.status !== 'invalidated') continue
    out.push({
      id: `assumption:${assumption.id}`,
      label: `Assumption failed: ${assumption.statement}`,
      // Offered, not required: a failed assumption the game recorded with an
      // option became a required item a day after it was chosen (57c9605
      // playtest, MJ-30, MJ-32). The risk behind it is what the board needs.
      material: false,
    })
  }
  for (const programme of Object.values(state.programmes.programmes)) {
    if (programme.status !== 'at-risk') continue
    const def = index.programme.get(programme.id)
    // An unresolved delivery dependency needs a decision, even when a later
    // milestone can still advance. Routine schedule variance remains optional.
    const blocked = programme.blockers.some((blocker) => !blocker.resolved)
    if (def) out.push({ id: `programme:${programme.id}`, label: `${def.name} is off track`, material: blocked })
  }
  const strain = teamStrain(state)
  if (strain > 0.85) {
    out.push({ id: 'team:capacity', label: 'The cyber team is beyond sustainable load', material: true })
  }
  return out
}

/** An agenda label inside a listed sentence: an assumption's own full stop made "Q3.." (16fe0ee playtest). */
const listed = (label: string): string => label.replace(/\.$/, '')

export function buildQuarterReview(
  state: GameState,
  index: ContentIndex,
  input: QuarterReviewInput,
): QuarterReviewOutput {
  const topics = materialTopics(state, index)
  const materialIds = topics.filter((t) => t.material).map((t) => t.id)
  const covered = materialIds.filter((id) => input.topics.includes(id))
  const missed = materialIds.filter((id) => !input.topics.includes(id))
  const noise = input.topics.filter((id) => !materialIds.includes(id))

  const effects: GameEffect[] = []
  let reaction: string

  const coverage = materialIds.length === 0 ? 1 : covered.length / materialIds.length

  if (missed.length > 0) {
    // Surprising the board with a known material risk is the classic failure.
    effects.push({ type: 'board.confidence', delta: -0.06 * missed.length })
    // "One material item was not on the agenda" without saying which was
    // feedback nobody could act on; the third observed playthrough asked
    // twice. Name them.
    const names = missed.map((id) => listed(topics.find((t) => t.id === id)?.label ?? id))
    reaction = `The board accepted the papers, but ${names.length === 1 ? 'one material item was' : `${names.length} material items were`} not on the agenda: ${names.join('; ')}. They will find out another way.`
  } else if (input.topics.length === 0 && materialIds.length === 0) {
    // A paper with nothing in it. Nothing was missed, so it is not the failure
    // above, but "coverage" of an empty agenda is not coverage: measured over
    // 20 campaigns, a player who raised nothing all year took three empty
    // papers to the board, was credited the full bump each time, and ended
    // the year at 0.62 confidence against 0.64 for one who raised and covered
    // everything. The board heard nothing and asks when it will.
    // The same words three quarters running read as a template; an empty
    // paper again is a pattern, and the board says so (owner, 25 November:
    // design issue H).
    const emptyBefore = state.reviews.quarters.filter((paper) => paper.completed && paper.topicsChosen.length === 0 && paper.recommendationIds.length === 0).length
    if (emptyBefore === 0) {
      reaction = 'The board notes that nothing has yet been assessed. The chair asks what the quarter found, and when they will hear what it means.'
    } else if (emptyBefore === 1) {
      effects.push({ type: 'board.confidence', delta: -0.02 })
      reaction = 'For the second quarter running, the paper raises nothing. The chair asks to see you before the next committee, to hear what you are looking at.'
    } else {
      effects.push({ type: 'board.confidence', delta: -0.03 })
      reaction = 'Another paper with nothing in it. The committee has stopped expecting your papers to tell it anything, and the chair says so in the minutes.'
    }
  } else if (noise.length > 2) {
    effects.push({ type: 'board.confidence', delta: -0.02 })
    // It said which items were missing but not which were surplus, so a
    // player who had covered everything could not tell what to leave out.
    const surplus = noise.map((id) => listed(topics.find((t) => t.id === id)?.label ?? id))
    // A list of titles, each capitalised: "…and A destructive attack … did not
    // need its time" read as a slip (AI second-year re-test).
    reaction = `The board sat through a long list. These did not need its time this quarter: ${surplus.join('; ')}. The chair asks for fewer, sharper items next time.`
  } else {
    effects.push({ type: 'board.confidence', delta: 0.05 + 0.05 * coverage })
    const focus = input.quarter === 1
      ? 'The chair asks you to turn this first picture into named owners and review dates.'
      : input.quarter === 2
        ? 'The chair asks what has changed since the last paper, and which commitments still need follow-through.'
        : 'The chair asks which exposures and delivery commitments must carry into next year.'
    // Optional topics the player chose are named too: they were dropped from
    // the reply, and testers read the paper as unread (16fe0ee playtest, M-03).
    const optional = noise.map((id) => topics.find((topic) => topic.id === id)?.label).filter((label): label is string => Boolean(label)).map(listed)
    const alsoNoted = optional.length > 0 ? ` It also noted: ${optional.join('; ')}.` : ''
    // The opening reads what the paper did, not only the quarter it is for.
    const previous = state.reviews.quarters.filter((paper) => paper.completed).at(-1)
    const opening = previous && previous.topicsChosen.length === 0 && covered.length > 0
      ? `The board notes that this paper, unlike the last, gives it something to weigh.`
      // Praise follows what the paper did: "thanks you for a complete paper"
      // came back to one with the required items and nothing else, and
      // "supports the direction" to papers that proposed none (576dc10
      // playtest, MJ-09 / MN-122).
      : covered.length >= 3 && coverage >= 1 && (input.recommendations.length > 0 || optional.length > 0)
        ? `The board thanks you for a complete Q${input.quarter} paper.`
        : covered.length >= 1 && coverage >= 1 && input.recommendations.length === 0 && optional.length === 0
          ? `The board has the material items in your Q${input.quarter} paper, and nothing beyond them.`
          : covered.length === 0 && optional.length > 0
            ? `The board reads your Q${input.quarter} paper as a progress note rather than a risk report.`
            : input.recommendations.length > 0
              ? `The board supports the direction in your Q${input.quarter} paper.`
              : `The board notes your Q${input.quarter} paper.`
    reaction = `${opening} ${focus}${covered.length > 0 ? ` The material agenda covered: ${covered.map((id) => listed(topics.find((topic) => topic.id === id)!.label)).join('; ')}.` : optional.length > 0 ? '' : ' The selected updates are noted; no current item was classified as material.'}${alsoNoted}`
  }

  // Read from what the paper asked for and what it left unsaid: the same
  // reply came back to papers with three recommendations and with none
  // (427b290 playtest, MJ-09; owner, 28 November). No effect: words only.
  if (input.topics.length > 0 || input.recommendations.length > 0) {
    const asked = input.recommendations.flatMap((id) => (id.startsWith('programme:') ? [index.programme.get(id.slice('programme:'.length))] : [])).filter((def): def is NonNullable<typeof def> => def !== undefined)
    const unfunded = asked.filter((def) => state.programmes.programmes[def.id]?.status === 'proposed' && def.budgetCost > state.resources.budgetRemaining)
    // Said once, then as a pattern: the same sentence came back three
    // quarters running (57c9605 playtest, MJ-09).
    const earlier = state.reviews.quarters.filter((paper) => paper.completed && paper.quarter < input.quarter)
    const unrecommended = earlier.filter((paper) => paper.recommendationIds.length === 0 && paper.topicsChosen.length > 0).length
    const askedBefore = (name: string) => earlier.some((paper) => paper.boardReaction.includes(`fund ${name}`) || paper.boardReaction.includes(`and ${name}, which`))
    const newlyUnfunded = unfunded.filter((def) => !askedBefore(def.name))
    if (input.recommendations.length === 0) {
      reaction += unrecommended === 0
        ? ' The paper recommends nothing, and the chair asks what you want the committee to do with it.'
        : unrecommended === 1
          ? ' Again the paper asks the committee for nothing. The chair wonders aloud whether the committee is being informed or consulted.'
          : ' Another paper without a recommendation. The committee has stopped expecting you to ask it for anything.'
    } else if (newlyUnfunded.length > 0) reaction += ` It asks how you mean to fund ${newlyUnfunded.map((def) => def.name).join(' and ')}, which the year's budget cannot cover as it stands.`
    else if (unfunded.length > 0) reaction += ` It has asked before how ${unfunded.map((def) => def.name).join(' and ')} would be paid for, and is still waiting for the answer.`
    else if (asked.length > 0) reaction += ` It will hear more on ${asked.map((def) => def.name).join(' and ')} at the next committee.`
    if (!input.communicateUncertainty && (state.organisation.understanding['overall'] ?? 0) < 0.4) reaction += ' It notices the paper does not say what you do not yet know.'
  }

  if (input.communicateUncertainty) {
    // Honest uncertainty, communicated well, builds durable credibility.
    const understanding = state.organisation.understanding['overall'] ?? 0
    if (understanding < 0.5) {
      effects.push({ type: 'board.confidence', delta: 0.03 })
      reaction += ' Your candour about what you do not yet know lands well.'
    } else {
      effects.push({ type: 'board.confidence', delta: 0.02 })
    }
  }

  const exceptions = appetiteExceptions(state, index)
  if (exceptions.length > 0) {
    const omittedExceptions = exceptions.filter((risk) => !input.topics.includes(`risk:${risk.id}`))
    reaction += omittedExceptions.length > 0
      ? ` The appetite statement also needed an exception discussion: ${omittedExceptions.map((risk) => risk.title).join('; ')}.`
      : ' The committee has heard the risks accepted above its line.'
  }

  for (const recommendationId of input.recommendations) {
    if (recommendationId.startsWith('programme:')) {
      const programmeId = recommendationId.slice('programme:'.length)
      const def = index.programme.get(programmeId)
      if (def?.preferredSponsorId) {
        effects.push({
          type: 'stakeholder.trust',
          stakeholderId: def.preferredSponsorId,
          delta: 0.03,
          reason: `You recommended ${def.name} to the board.`,
        })
      }
    }
  }

  return {
    quarter: input.quarter,
    day: state.currentDay,
    topicsChosen: input.topics,
    recommendationIds: input.recommendations,
    uncertaintyCommunicated: input.communicateUncertainty,
    boardReaction: reaction,
    completed: true,
    effects,
  }
}

import { describe, expect, it } from 'vitest'
import { dateOf } from '@/game/time'
import { applyAction, newGame, runDays } from '@/game/engine/orchestrator'
import { buildAnnualReview } from '@/game/debrief/review'
import { effortAllocation } from '@/game/debrief/prioritisation'
import { unexaminedAssumptions } from '@/game/assumptions/validation'
import { unexaminedMaterial } from '@/game/knowledge/discovery'
import { testIndex } from './helpers'
import type { Difficulty, GameState } from '@/game/types'

/**
 * Three full years read end to end while grading, one per mode, and the close
 * contradicted its own record in each. These hold the review to agreeing with
 * itself and with what the player did, across seeds and modes, rather than
 * against one sentence each.
 */
const index = testIndex()

function playYear(seed: string, difficulty: Difficulty, build: boolean): GameState {
  const state = newGame(index, { seed, difficulty })
  const programmes = ['prog-identity', 'prog-ransomware']
  const enquiries = ['inv-service-review', 'inv-access-review', 'inv-architecture-review', 'inv-recovery-test']
  let nextProgramme = 0
  let nextEnquiry = 0
  for (let day = 0; day < 364; day += 1) {
    for (const id of [...state.decisions.openIds]) {
      const def = index.decision.get(state.decisions.decisions[id]!.defId)!
      for (const option of def.options) {
        const tags = def.rationaleTagIds?.slice(0, 1) ?? ['rat-more-evidence']
        if (applyAction(state, index, { type: 'resolveDecision', decisionId: id, optionId: option.id, rationaleTagIds: tags }).ok) break
      }
    }
    if (state.reviews.pendingQuarter !== undefined) {
      applyAction(state, index, {
        type: 'completeQuarterReview', quarter: state.reviews.pendingQuarter, topics: [], recommendations: [], communicateUncertainty: true,
      })
    }
    if (build) {
      if (nextProgramme < programmes.length && day % 40 === 5) {
        const def = index.programme.get(programmes[nextProgramme]!)!
        if (applyAction(state, index, { type: 'startProgramme', programmeId: def.id, budget: def.budgetCost }).ok) nextProgramme += 1
      }
      if (nextEnquiry < enquiries.length && state.team.assignments.every((a) => a.status !== 'running')) {
        const leader = index.content.leaders[nextEnquiry % index.content.leaders.length]!.id
        if (applyAction(state, index, { type: 'startInvestigation', investigationId: enquiries[nextEnquiry]!, leaderId: leader }).ok) nextEnquiry += 1
      }
      for (const programme of Object.values(state.programmes.programmes)) {
        for (const blocker of programme.blockers) {
          if (!blocker.resolved) applyAction(state, index, { type: 'resolveProgrammeBlocker', programmeId: programme.id, blockerId: blocker.id })
        }
      }
    }
    runDays(state, index, 1)
  }
  return state
}

const years: { label: string; state: GameState }[] = []
for (const difficulty of ['guided', 'ciso', 'high-pressure'] as Difficulty[]) {
  for (const build of [true, false]) {
    for (const seed of ['agree-1', 'agree-2']) {
      years.push({ label: `${difficulty} ${build ? 'building' : 'idle'} ${seed}`, state: playYear(seed, difficulty, build) })
    }
  }
}

describe('the annual review agrees with itself', () => {
  it('applies rating safeguards to real campaigns, without rewriting their outcomes', () => {
    for (const { label, state } of years) {
      const snapshot = structuredClone(state)
      const review = buildAnnualReview(state, index)
      const weak = review.dimensions.filter((dimension) => dimension.band === 'weak')
      if (weak.length >= 3) expect(review.performanceBand, label).toMatch(/^Difficult/)
      else if (weak.some((dimension) => dimension.id === 'prioritisation' || dimension.id === 'team-sustainability')) expect(review.performanceBand, label).toMatch(/^(Mixed|Difficult)/)
      else if (weak.length > 0) expect(review.performanceBand, label).not.toMatch(/^Exceptional/)
      expect(state, label).toEqual(snapshot)
    }
  })

  it('leads the resilience sentence from the resilience band', () => {
    // Each band's sentence, and its form for a year that ends with an
    // incident still running, which has not yet been come through.
    const sentences: Record<string, [string, string]> = {
      strong: ['came through with little lasting damage', 'with little lasting damage so far'],
      solid: ['absorbed it, though not without cost', 'absorbed it so far, though not without cost'],
      developing: ['took real damage before it recovered', 'took real damage, and an incident was still running'],
      weak: ['ran well beyond what the business could absorb', 'ran well beyond what the business could absorb, and an incident'],
    }
    let tested = 0
    for (const { label, state } of years) {
      if (Object.keys(state.incidents.incidents).length === 0) continue
      tested += 1
      const running = Object.values(state.incidents.incidents).some((i) => i.phase !== 'closed')
      const resilience = buildAnnualReview(state, index).dimensions.find((d) => d.id === 'resilience')!
      // A year that built and tested nothing is held at developing however
      // small its incident was, and says why (owner, 25 November: design D).
      if (resilience.narrative.includes('nothing was built or tested')) {
        expect(resilience.band).toBe('developing')
        continue
      }
      expect(resilience.narrative, `${label}: ${resilience.band} beside "${resilience.narrative}"`).toContain(
        sentences[resilience.band]![running ? 1 : 0],
      )
    }
    expect(tested, 'no year had an incident to test this against').toBeGreaterThan(2)
  })

  it('names no dependency twice among the blind spots', () => {
    for (const { label, state } of years) {
      const pairs = buildAnnualReview(state, index)
        .blindSpots.map((line) => line.match(/the dependency between (.+) and (.+?) (stayed hidden|was never traced)/))
        .filter((m): m is RegExpMatchArray => Boolean(m))
        .map((m) => `${m[1]}|${m[2]}`)
      expect(new Set(pairs).size, `${label}: ${pairs.join(', ')}`).toBe(pairs.length)
    }
  })

  it('says a risk was "among" what the player committed to only when it was', () => {
    for (const { label, state } of years) {
      const review = buildAnnualReview(state, index)
      const prioritisation = review.dimensions.find((d) => d.id === 'prioritisation')!
      const named = prioritisation.narrative.match(/what mattered, (.+) among it/)?.[1]
      if (!named) continue
      const committed = effortAllocation(state, index).commitments.map((c) => c.scenarioTitle)
      expect(committed, `${label}: "${named}" named but not committed to`).toContain(named)
    }
  })

  it('blames chosen friction only on a year that chose some, and counts a single miss in the singular', () => {
    for (const { label, state } of years) {
      const review = buildAnnualReview(state, index)
      const enablement = review.dimensions.find((d) => d.id === 'business-enablement')!
      const built = Object.values(state.programmes.programmes).some((p) => p.status !== 'proposed')
      if (!built) expect(enablement.narrative, label).not.toMatch(/you chose to (run|impose)/)
      expect(review.businessOutcome, label).not.toMatch(/\b1 were\b/)
    }
  })

  it('does not call an assumption untested once the player met its test', () => {
    for (const { label, state } of years) {
      for (const assumption of unexaminedAssumptions(state, index)) {
        const control = state.controls.controls['ctl-backup']
        if (assumption.defId === 'asm-backup-tolerance' && control?.believed) {
          expect(control.believed.assessedOnDay, `${label}: tested backups after relying on them, still called untested`).toBeLessThan(
            assumption.createdDay,
          )
        }
      }
    }
  })
})

describe('the annual review, in the situations a played year rarely reaches', () => {
  it('names the risk the player aimed at, not the biggest one anything could have reached', () => {
    const state = newGame(index, { seed: 'among-it' })
    // The card data risk is the biggest thing in the world; the player funds
    // recovery, aimed at a risk almost as big.
    state.risks.initialMateriality = Object.fromEntries(
      index.content.riskScenarios.map((def) => [
        def.id,
        def.id === 'risk-payment-scope' ? 0.9 : def.id === 'risk-recovery-failure' ? 0.89 : 0.01,
      ]),
    )
    // The score needs the player to have answered what was put to them.
    runDays(state, index, 1)
    for (const id of [...state.decisions.openIds]) {
      const decision = index.decision.get(state.decisions.decisions[id]!.defId)!
      applyAction(state, index, {
        type: 'resolveDecision', decisionId: id, optionId: decision.options[0]!.id,
        rationaleTagIds: decision.rationaleTagIds?.slice(0, 1) ?? ['rat-more-evidence'],
      })
    }
    const def = index.programme.get('prog-ransomware')!
    expect(applyAction(state, index, { type: 'startProgramme', programmeId: def.id, budget: def.budgetCost }).ok).toBe(true)
    // A strong year has looked before aiming, and raised a risk (ff524f9 playtest, MJ-08).
    state.history.entries.push({ day: 1, kind: 'risk-opened', summary: 'raised', refs: ['risk-recovery-failure'] })
    state.team.assignments.push({ id: 'enquiry', kind: 'investigation', refId: index.content.investigations.find((item) => /recovery/i.test(item.name))!.id, title: 'An enquiry', leaderId: index.content.leaders[0]!.id, startedDay: 1, dueDay: 20, progress: 1, capacityPerDay: {}, status: 'complete' } as never)
    const prioritisation = buildAnnualReview(state, index).dimensions.find((d) => d.id === 'prioritisation')!
    expect(prioritisation.band, 'the arrangement did not reach the strong band this sentence belongs to').toBe('strong')
    expect(prioritisation.narrative).toContain('Recovery fails when it is needed among it')
    expect(prioritisation.narrative).not.toContain('Cardholder data')
  })

  it('does not blame chosen friction on a year that ran no programme', () => {
    const state = newGame(index, { seed: 'friction' })
    const objective = Object.values(state.business.objectives)[0]!
    objective.status = 'failed'
    const idle = buildAnnualReview(state, index).dimensions.find((d) => d.id === 'business-enablement')!
    expect(idle.narrative).toContain('None of it was friction you imposed')
    expect(idle.narrative).not.toMatch(/you chose to (run|impose)/)

    const def = index.programme.get('prog-identity')!
    applyAction(state, index, { type: 'startProgramme', programmeId: def.id, budget: def.budgetCost })
    const built = buildAnnualReview(state, index).dimensions.find((d) => d.id === 'business-enablement')!
    expect(built.narrative).toContain('Security programmes you chose to run were part of the pressure on it')
  })

  it('does not count an objective still in delivery as met', () => {
    // A year written up early, or a delay that carried a target past the last
    // day, leaves objectives neither achieved nor failed. "Met all five" was
    // written beside a list reading one achieved and four in delivery.
    const state = newGame(index, { seed: 'early-close' })
    const [first, ...rest] = Object.values(state.business.objectives)
    first!.status = 'achieved'
    for (const objective of rest) objective.status = 'active'
    const review = buildAnnualReview(state, index)
    expect(review.businessOutcome).toBe(`Nexora met 1 of 5 objectives; 4 were still in delivery.`)
    const enablement = review.dimensions.find((d) => d.id === 'business-enablement')!
    expect(enablement.narrative).toContain('4 were still in delivery')
    expect(enablement.narrative).not.toContain('met its commitments')

    for (const objective of rest) objective.status = 'achieved'
    expect(buildAnnualReview(state, index).businessOutcome).toBe('Nexora met all 5 of its stated objectives.')
  })
})

describe('what the close says about a system an incident ran through', () => {
  it('does not call it taken on trust beside a reconstruction that names it', () => {
    const state = newGame(index, { seed: 'incident-path' })
    const lake = state.organisation.nodes['node-data-analytics']!
    lake.discovered = true
    lake.verified = false
    const name = index.node.get('node-data-analytics')!.name
    const before = unexaminedMaterial(state, index).names.filter((s) => s.startsWith(name))
    expect(before).toEqual([`${name} was taken on trust and never examined`])

    state.incidents.incidents['inc-arranged'] = {
      ...({} as GameState['incidents']['incidents'][string]),
      id: 'inc-arranged', familyId: 'arranged', startedDay: 200, phase: 'closed', phaseEnteredDay: 220, resolvedDay: 220,
      reconstruction: {
        pathSummary: [{ stepId: 's1', nodeName: name, narrative: '', controlNames: [], wasBlocked: false }],
      } as unknown as NonNullable<GameState['incidents']['incidents'][string]['reconstruction']>,
    }
    const after = unexaminedMaterial(state, index).names.filter((s) => s.startsWith(name))
    expect(after).toEqual([`${name} was never examined, except by the incident that ran through it`])
  })
})

describe('what the close says about two incidents', () => {
  it('orders them by date, and does not say the organisation came through one still running', () => {
    const state = newGame(index, { seed: 'two-incidents' })
    const family = index.content.incidentFamilies[0]!
    const arranged = (id: string, startedDay: number, consequence: number, phase: string, pathId: string) => ({
      ...({} as GameState['incidents']['incidents'][string]),
      id, familyId: family.id, startedDay, consequence, phase, pathId, phaseEnteredDay: startedDay,
      affectedServiceIds: [], decisionsTaken: [],
      resolvedDay: phase === 'closed' ? startedDay + 20 : undefined,
    }) as GameState['incidents']['incidents'][string]
    state.incidents.incidents['inc-early'] = arranged('inc-early', 198, 0.05, 'closed', 'path-a')
    state.incidents.incidents['inc-late'] = arranged('inc-late', 358, 0.1, 'containment', 'path-b')
    const review = buildAnnualReview(state, index)
    const story = review.narrative.join(' ')
    expect(story).toContain(`${family.name} tested the organisation on ${dateOf(358)}`)
    expect(story).toContain(`the same kind of incident earlier, on ${dateOf(198)}, by a different route`)
    expect(story).not.toContain(`again on ${dateOf(198)}`)
    const resilience = review.dimensions.find((d) => d.id === 'resilience')!
    expect(resilience.narrative).toContain('still running when the year was written up')
    expect(resilience.narrative).not.toMatch(/came through|before it recovered/)
    // The evidence line agrees with the story about the route.
    expect(resilience.evidence.join(' ')).toContain('by a different route each time')
    expect(resilience.evidence.join(' ')).not.toContain('the same weakness')
    state.incidents.incidents['inc-late']!.pathId = 'path-a'
    const same = buildAnnualReview(state, index)
    expect(same.dimensions.find((d) => d.id === 'resilience')!.evidence.join(' ')).toContain('the same weakness, still open')
    expect(same.narrative.join(' ')).toContain('through the same route')
  })

  it('does not tell a year nobody played that it worked what was in front of it', () => {
    const idle = newGame(index, { seed: 'nobody-home' })
    runDays(idle, index, 364)
    const review = buildAnnualReview(idle, index)
    expect(review.narrative[0]).toMatch(/^You let the year run without you/)
    // Nor count its decisions as "0 of 0" beside the line saying they all lapsed.
    expect(review.dimensions.flatMap((d) => d.evidence).join(' ')).not.toMatch(/\b0 of 0\b/)
    for (const { label, state } of years.filter((y) => y.label.includes('building'))) {
      expect(buildAnnualReview(state, index).narrative[0], label).not.toMatch(/without you/)
    }
  })
})

describe('the budget cut agreed in a quiet autumn', () => {
  it('does not call the year quiet when an incident came afterwards', () => {
    const state = newGame(index, { seed: 'quiet-cut' })
    state.flags['next-year.budget'] = 'cut'
    expect(buildAnnualReview(state, index).narrative.join(' ')).toContain('Nothing happened this year')
    const family = index.content.incidentFamilies[0]!
    state.incidents.incidents['inc-late'] = {
      ...({} as GameState['incidents']['incidents'][string]),
      id: 'inc-late', familyId: family.id, startedDay: 347, consequence: 0.1, phase: 'recovery', phaseEnteredDay: 358,
      affectedServiceIds: [], decisionsTaken: [],
    }
    const story = buildAnnualReview(state, index).narrative.join(' ')
    expect(story).not.toContain('Nothing happened this year')
    expect(story).toContain('The year did not stay quiet')
  })

  it('says of a team what its rating says', () => {
    // Middling morale and nothing on the team's plate: rated solid, and told in
    // the same row that its goodwill had run out.
    const state = newGame(index, { seed: 'team-sentence' })
    // Fully staffed: a rested team with posts empty is its own case (28 November).
    for (const fn of Object.values(state.team.functions)) { fn.morale = 0.5; fn.vacancies = 0 }
    const team = buildAnnualReview(state, index).dimensions.find((d) => d.id === 'team-sustainability')!
    expect(team.band).toBe('solid')
    expect(team.narrative).not.toMatch(/goodwill/)
    // And the other way: willing but loaded past what it has, rated below
    // solid, is told the load will not last rather than that it is fine.
    for (const fn of Object.values(state.team.functions)) {
      fn.morale = 0.7
      fn.committed = fn.capacity * 2
    }
    const loaded = buildAnnualReview(state, index).dimensions.find((d) => d.id === 'team-sustainability')!
    expect(['weak', 'developing']).toContain(loaded.band)
    expect(loaded.narrative).toMatch(/overloaded/)
  })
})

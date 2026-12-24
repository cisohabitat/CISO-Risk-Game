// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ExecutiveBrief } from '@/components/game/ExecutiveBrief'
import { GuidedExploration } from '@/components/game/GuidedProgress'
import { useGameStore } from '@/store/game-store'

beforeEach(async () => { await useGameStore.getState().startNewGame('brief-calendar', 'guided') })
afterEach(cleanup)

it('keeps the last day of January separate from February after a skip', () => {
  const state = structuredClone(useGameStore.getState().state!)
  state.currentDay = 34
  state.history.entries.push({ day: 30, kind: 'budget', summary: 'January refund' }, { day: 31, kind: 'budget', summary: 'February purchase' })
  useGameStore.setState({ state })
  render(<ExecutiveBrief />)
  fireEvent.click(screen.getByText('Decisions, deliveries and budget changes'))
  expect(screen.getByText(/February purchase/)).toBeVisible()
  fireEvent.change(screen.getByLabelText('Report month'), { target: { value: 'January' } })
  expect(screen.getByText(/January refund/)).toBeVisible()
  expect(screen.queryByText(/February purchase/)).toBeNull()
  expect(screen.queryByText(/Mid-year review/)).toBeNull()
})
it('routes a strained mid-year team to workload review without grading the year', () => {
  const state = structuredClone(useGameStore.getState().state!)
  state.currentDay = 182
  state.team.functions.iam!.morale = 0.1
  useGameStore.setState({ state })
  render(<ExecutiveBrief />)
  expect(screen.getByText(/Mid-year review/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Review workloads' }))
  expect(useGameStore.getState().ui.screen).toBe('team')
  expect(state.reviews.annual).toBeUndefined()
})
it('resumes board guidance after a risk has been raised', () => {
  const state = structuredClone(useGameStore.getState().state!)
  state.currentDay = 15
  state.history.entries.push({ day: 14, kind: 'risk-opened', summary: 'Raised' })
  const decision = Object.values(state.decisions.decisions)[0]!
  decision.resolvedDay = 2
  useGameStore.setState({ state })
  render(<GuidedExploration />)
  fireEvent.click(screen.getByRole('button', { name: 'Review the board agenda' }))
  expect(useGameStore.getState().ui.screen).toBe('board')
})

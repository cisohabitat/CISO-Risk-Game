/**
 * Application root. Navigation is application state rather than URL routing:
 * this is a single-player shell, and avoiding a router keeps the static
 * deployment trivial (plan §32.2).
 */
import { Suspense, lazy, useEffect } from 'react'
import { AppShell } from '@/components/layout/AppShell'
import { ScreenBoundary } from '@/components/layout/ScreenBoundary'
import { StartScreen } from '@/screens/start/StartScreen'
import { HomeScreen } from '@/screens/home/HomeScreen'
import { RiskScreen } from '@/screens/risk/RiskScreen'
import { Glossary } from '@/components/game/Glossary'
import { Toasts } from '@/components/game/Toasts'
import { CampaignFeedback } from '@/components/game/CampaignFeedback'
import { IncidentCommand } from '@/components/game/IncidentCommand'
import { DecisionDeadlines } from '@/components/game/DecisionDeadlines'
import { YearEndUpdates } from '@/components/game/YearEndUpdates'
import { Onboarding } from '@/components/game/Onboarding'
import { useGameClock } from '@/components/game/useGameClock'
import { usePullToRefreshGuard } from '@/app/usePullToRefreshGuard'
import { useKeyboardShortcuts } from '@/app/useKeyboardShortcuts'
import { useGameStore } from '@/store/game-store'
import { Dialog, LoadingState } from '@/components/ui/primitives'

// The year view is opened a few times a year and read once at the close, so
// it stays out of what the first screen waits for. It is fetched in the
// background once a campaign is open, so the close never waits on it.
const loadInbox = () => import('@/screens/inbox/InboxScreen')
const InboxScreen = lazy(() => loadInbox().then((module) => ({ default: module.InboxScreen })))
const loadBoard = () => import('@/screens/board/BoardScreen')
const BoardScreen = lazy(() => loadBoard().then((module) => ({ default: module.BoardScreen })))
const loadDecision = () => import('@/components/decisions/DecisionDialog')
const DecisionDialog = lazy(() => loadDecision().then((m) => ({ default: m.DecisionDialog })))
// The workspaces a player opens after the Briefing, kept out of the first
// screen's download like the Inbox, and fetched as soon as a campaign opens
// (3 December: the first screen had 2 kB of a 223 kB budget left).
const loadOrganisation = () => import('@/screens/organisation/OrganisationScreen')
const OrganisationScreen = lazy(() => loadOrganisation().then((m) => ({ default: m.OrganisationScreen })))
const loadProgrammes = () => import('@/screens/programmes/ProgrammesScreen')
const ProgrammesScreen = lazy(() => loadProgrammes().then((m) => ({ default: m.ProgrammesScreen })))
const loadTeam = () => import('@/screens/team/TeamScreen')
const TeamScreen = lazy(() => loadTeam().then((m) => ({ default: m.TeamScreen })))
const loadDebrief = () => import('@/screens/debrief/DebriefScreen')
const DebriefScreen = lazy(() => loadDebrief().then((m) => ({ default: m.DebriefScreen })))

export function App() {
  const state = useGameStore((store) => store.state)
  const contentLoaded = useGameStore((store) => store.index !== null)
  const screen = useGameStore((store) => store.ui.screen)
  const openDecisionId = useGameStore((store) => store.ui.openDecisionId)
  const setUi = useGameStore((store) => store.setUi)
  const finishCampaign = useGameStore((store) => store.finishCampaign)

  useGameClock()
  useKeyboardShortcuts()

  const inCampaign = state !== null
  usePullToRefreshGuard(inCampaign && contentLoaded)
  useEffect(() => {
    if (inCampaign) {
      void loadInbox().catch(() => undefined)
      void loadBoard().catch(() => undefined)
      void loadDebrief().catch(() => undefined)
      void loadDecision().catch(() => undefined)
      void loadOrganisation().catch(() => undefined)
      void loadProgrammes().catch(() => undefined)
      void loadTeam().catch(() => undefined)
    }
  }, [inCampaign])

  // An incident subtly raises the temperature of the whole shell (plan §30).
  const incidentRunning = Boolean(
    state && Object.values(state.incidents.incidents).some((incident) => incident.phase !== 'closed'),
  )
  useEffect(() => {
    document.documentElement.dataset.incident = incidentRunning ? 'true' : 'false'
  }, [incidentRunning])

  useEffect(() => {
    if (state?.finished && !state.reviews.annual) void finishCampaign()
  }, [state?.finished, state?.reviews.annual, finishCampaign, state])

  // The campaign screens read the content; they are shown only once both the
  // campaign and its content are here, which the store opens in that order.
  if (!state || !contentLoaded) {
    return (
      <>
        <StartScreen />
        <Toasts />
      </>
    )
  }

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2"
      >
        Skip to content
      </a>
      <AppShell>
        <IncidentCommand />
        <DecisionDeadlines />
        <CampaignFeedback kind="decision" />
        {/* The Briefing places teaching below the work waiting on the player,
            keeping the first decision reachable on small screens. */}
        {screen !== 'home' && <Onboarding compact />}
        {/* Once the review is written, retain final correspondence until the
            player explicitly opens it. Finished saves retain their route. */}
        <YearEndUpdates />
        {/* Keyed by screen, so leaving a screen that failed clears the failure.
            The briefing is the way out unless it is the briefing that failed. */}
        <ScreenBoundary
          key={screen}
          leaveLabel={screen === 'home' ? 'Open the inbox' : 'Back to the briefing'}
          onLeave={() => useGameStore.getState().setScreen(screen === 'home' ? 'inbox' : 'home')}
        >
          {screen === 'home' && <HomeScreen />}
          {screen === 'inbox' && <Suspense fallback={<LoadingState label="Opening inbox…" />}><InboxScreen /></Suspense>}
          {screen === 'risk' && <RiskScreen />}
          {screen === 'organisation' && <Suspense fallback={<LoadingState label="Opening the organisation…" />}><OrganisationScreen /></Suspense>}
          {screen === 'programmes' && <Suspense fallback={<LoadingState label="Opening programmes…" />}><ProgrammesScreen /></Suspense>}
          {screen === 'team' && <Suspense fallback={<LoadingState label="Opening the team…" />}><TeamScreen /></Suspense>}
          {screen === 'board' && <Suspense fallback={<LoadingState label="Opening board…" />}><BoardScreen /></Suspense>}
          {screen === 'debrief' && (
            <Suspense fallback={<LoadingState label="Opening your year…" />}>
              <DebriefScreen />
            </Suspense>
          )}
        </ScreenBoundary>
      </AppShell>
      {openDecisionId && (
        <ScreenBoundary onLeave={() => setUi({ openDecisionId: undefined })} leaveLabel="Back to campaign">
          <Suspense fallback={<Dialog open title="Opening decision…" onClose={() => setUi({ openDecisionId: undefined })}><LoadingState label="Opening decision…" /></Dialog>}>
            <DecisionDialog decisionId={openDecisionId} onClose={() => setUi({ openDecisionId: undefined })} />
          </Suspense>
        </ScreenBoundary>
      )}
      <Glossary />
      <Toasts />
    </>
  )
}

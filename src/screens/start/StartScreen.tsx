/**
 * Entry point. The player must be able to start without an account, without
 * reading anything, and be making a real decision inside a minute (plan §6, §53).
 */
import { useEffect, useRef, useState } from 'react'
import { Badge, Button, Card, CardBody, Dialog, Disclosure } from '@/components/ui/primitives'
import { useGameStore } from '@/store/game-store'
import { situationChoices, situationName } from '@/lib/content/situations'
import { storageAvailable, type SaveSummary } from '@/store/persistence'
import { money, type Difficulty } from '@/game/types'
import { DIFFICULTY_PROFILES } from '@/game/engine/setup'
import { cn } from '@/lib/utils/cn'
import { playtestRequested, setRecording } from '@/store/session-recording'
import { formatGameDate, yearWord } from '@/game/time'
import { savedAtLabel } from '@/lib/formatting/saved-at'
import { readSeedLink, withoutSeedLink } from '@/lib/seed-link'
import { StartHero } from './StartHero'
import { APP_VERSION, APP_REVISION, RELEASE_NOTES_URL } from '@/lib/release'

const DIFFICULTIES: { id: Difficulty; label: string; description: string }[] = [
  {
    id: 'guided',
    label: 'Guided',
    description: 'More budget, more capacity, a calmer threat environment and plainer explanations of the mechanics.',
  },
  {
    id: 'ciso',
    label: 'CISO',
    description: 'The intended experience. Scarce attention, an incomplete picture and executives with their own priorities.',
  },
  {
    id: 'high-pressure',
    label: 'High pressure',
    description: 'Less of everything, more noise, an unforgiving board and a threat environment that is already moving.',
  },
]

function randomSeed(): string {
  const words = ['nexora', 'meridian', 'harbour', 'lattice', 'kestrel', 'corvus', 'sentinel', 'orbit', 'quarry', 'vellum']
  const word = words[Math.floor(Date.now() / 1000) % words.length]
  return `${word}-${Math.abs(Date.now() % 99991)}`
}

const YEAR_IN_THREE = [
  { title: 'Find out what is true', body: 'You inherit a picture. Commission the work that checks it.' },
  { title: 'Spend a week you cannot stretch', body: 'Five actions a week and a budget that does not refill.' },
  { title: 'Answer to the board', body: 'Every quarter, what they hear is your call, and so is what they do not.' },
]

export function StartScreen() {
  const startNewGame = useGameStore((store) => store.startNewGame)
  const loadGame = useGameStore((store) => store.loadGame)
  const loadImported = useGameStore((store) => store.loadImported)
  const ensureCampaign = useGameStore((store) => store.ensureCampaign)
  const deleteCampaign = useGameStore((store) => store.deleteCampaign)
  const deleteAllSaves = useGameStore((store) => store.deleteAllSaves)
  const refreshSaves = useGameStore((store) => store.refreshSaves)
  const pushToast = useGameStore((store) => store.pushToast)
  const saves = useGameStore((store) => store.ui.saves)
  const savesReady = useGameStore((store) => store.ui.savesReady)
  const campaignReady = useGameStore((store) => store.index !== null)
  const situations = situationChoices
  // A shared year: the start screen opens on what the link asked for.
  const [link] = useState(() => readSeedLink(window.location.search, situations.map((choice) => choice.id)))
  const [seed, setSeed] = useState(() => link.seed ?? randomSeed())
  const [difficulty, setDifficulty] = useState<Difficulty>(link.mode ?? 'ciso')
  // Chosen for this campaign, not remembered from the last one: the switch
  // stayed on in the browser, so a later campaign recorded without anybody
  // ticking anything (15-run playtest, November). A facilitator's link still
  // turns it on.
  const [recordThis, setRecordThis] = useState(playtestRequested)
  const [showAllSaves, setShowAllSaves] = useState(false)
  const [situation, setSituation] = useState<string>(link.situation ?? situations[0]?.id ?? 'surprise')
  // What the player has asked to delete: one campaign, or everything.
  const [pendingDelete, setPendingDelete] = useState<SaveSummary | 'all' | undefined>()
  const fileInput = useRef<HTMLInputElement>(null)
  // What is being opened. The campaign content is fetched while this screen is
  // up; on a slow connection a quick click can still wait a few seconds for
  // it (2.8 s on Slow 3G a second after the screen appeared), and a button
  // that did nothing for that long would read as broken.
  const [opening, setOpening] = useState<string | undefined>()
  const open = async (what: string, action: () => Promise<unknown>) => {
    setOpening(what)
    try {
      await action()
    } finally {
      setOpening(undefined)
    }
  }
  const latestSave = saves[0]
  const begin = () => void open('new', () => { setRecording(recordThis); if (link.seed) window.history.replaceState(window.history.state, '', withoutSeedLink(window.location.href)); return startNewGame(seed.trim() || randomSeed(), difficulty, situations.length > 0 ? situation : undefined) })
  const savingUnavailable = !storageAvailable()
  // The budget the year will open with, once the campaign (fetched while this
  // screen is up) says what the base is: it appeared only in the first
  // briefing (42e2b80 playtest, runs 6, 9 and 12). Read from the mode's
  // profile, as the engine does; "Surprise me" depends on what it picks.
  const baseBudget = useGameStore((store) => store.index?.content.meta.startingBudget)
  const chosenSituation = situationChoices.find((choice) => choice.id === situation)
  const openingBudget = baseBudget !== undefined && (chosenSituation || situations.length === 0)
    ? Math.round(baseBudget * DIFFICULTY_PROFILES[difficulty].budgetMultiplier) + (chosenSituation?.budgetDelta ?? 0)
    : undefined
  // Surprise me gives the range it can open on (576dc10 playtest, MN-22).
  const surpriseRange = baseBudget !== undefined && situationChoices.length > 0
    ? situationChoices.map((choice) => Math.round(baseBudget * DIFFICULTY_PROFILES[difficulty].budgetMultiplier) + (choice.budgetDelta ?? 0))
    : undefined
  const selectionLabel = `${DIFFICULTIES.find((option) => option.id === difficulty)?.label ?? difficulty} · ${situation === 'surprise' ? 'Surprise me' : situationName(situation) ?? 'The inherited mess'}`

  useEffect(() => {
    void refreshSaves()
  }, [refreshSaves])

  // The campaign is not part of what this screen waits for, but it is fetched
  // as soon as the screen is up, so starting or continuing does not wait on it.
  useEffect(() => {
    void ensureCampaign().catch(() => undefined)
  }, [ensureCampaign])

  const onImport = (file: File) =>
    open('import', async () => {
      try {
        const { readImportedSave } = await import('@/store/import-save')
        const save = await readImportedSave(file)
        if (await loadImported(save.state)) pushToast('Campaign imported.', 'success')
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'That file could not be read.', 'warning')
      }
    })

  return (
    <div className="min-h-[100dvh] bg-paper" data-saves-ready={savesReady} data-campaign-ready={campaignReady}>
      <StartHero
        disabled={opening !== undefined}
        checkingSaves={!savesReady && !savingUnavailable}
        beginning={opening === 'new'}
        continuing={Boolean(latestSave && opening === latestSave.key)}
        onBegin={begin}
        onContinue={latestSave ? () => void open(latestSave.key, () => loadGame(latestSave.key)) : undefined}
        resumeLabel={latestSave ? `Latest save · ${formatGameDate(latestSave.day).label} · ${latestSave.seed}` : undefined}
        selectionLabel={selectionLabel}
        savingUnavailable={savingUnavailable}
      />
      <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
        <section className="mb-10" aria-labelledby="your-first-year">
          <h2 id="your-first-year" className="font-display text-2xl">Your first year at Nexora</h2>
          <p className="mt-3 text-ink-muted text-pretty">
            You inherit 6,283 critical vulnerabilities, a risk register nobody trusts, four transformation programmes
            and a CEO who wants three answers in twenty-three minutes. You cannot fix everything. The job is to
            work out what matters, influence people you do not control, and live with the consequences.
          </p>
          <ol className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Your year">
            {YEAR_IN_THREE.map((step, position) => (
              <li key={step.title} className="border-t-2 border-accent/60 pt-3">
                <p className="font-display text-sm text-ink-faint">{['I', 'II', 'III'][position]}</p>
                <p className="mt-0.5 font-medium">{step.title}</p>
                <p className="mt-1 text-sm text-ink-muted text-pretty">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {saves.length > 0 && (
          <Card id="saved-campaigns" className="mb-6 scroll-mt-6">
            <CardBody>
              <h2 className="font-medium">Continue</h2>
              <ul className="mt-3 space-y-2">
                {/* All of them, four at first: a fifth looked evicted when it
                    was only hidden (46d1019 playtest, MN-81). */}
                {(showAllSaves ? saves : saves.slice(0, 4)).map((save) => (
                  <li key={save.key} className="flex items-stretch gap-2">
                    <button
                      type="button"
                      onClick={() => void open(save.key, () => loadGame(save.key))}
                      disabled={opening !== undefined}
                      aria-busy={opening === save.key}
                      className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2 px-4 py-3 text-left hover:border-line-strong"
                    >
                      <span>
                        <span className="block font-medium">
                          {opening === save.key ? 'Opening… ' : ''}
                          {formatGameDate(save.day).label} ·{' '}
                          {DIFFICULTIES.find((mode) => mode.id === save.difficulty)?.label ?? save.difficulty}
                          {save.situationId && situationName(save.situationId) ? ` · ${situationName(save.situationId)}` : ''}
                          {(save.year ?? 1) > 1 ? ` · ${yearWord(save.year)} year` : ''}
                        </span>
                        <span className="block text-sm text-ink-faint">
                          seed {save.seed} · saved {savedAtLabel(save.savedAtIso)}
                        </span>
                      </span>
                      {save.savedByPlayer && <Badge tone="neutral" glyph={false}>Saved by you</Badge>}
                    </button>
                    <Button
                      variant="quiet"
                      size="sm"
                      className="shrink-0 self-center"
                      aria-label={`Delete the campaign with seed ${save.seed}`}
                      onClick={() => setPendingDelete(save)}
                    >
                      Delete
                    </Button>
                  </li>
                ))}
              </ul>
              {saves.length > 4 && !showAllSaves && (
                <Button variant="quiet" size="sm" className="mt-3" onClick={() => setShowAllSaves(true)}>
                  Show {saves.length - 4} older {saves.length - 4 === 1 ? 'campaign' : 'campaigns'}
                </Button>
              )}
              {saves.length > 1 && (
                <Button variant="quiet" size="sm" className="mt-3" onClick={() => setPendingDelete('all')}>
                  Delete all saved campaigns
                </Button>
              )}
            </CardBody>
          </Card>
        )}

        {pendingDelete && (
          <Dialog
            open
            onClose={() => setPendingDelete(undefined)}
            title={pendingDelete === 'all' ? 'Delete every saved campaign?' : 'Delete this campaign?'}
            description={
              pendingDelete === 'all'
                ? 'Every campaign saved on this device goes. There is no undo; to keep one, open it and export it from Your year first.'
                : `The campaign with seed ${pendingDelete.seed} goes, at ${formatGameDate(pendingDelete.day).label}. There is no undo; to keep it, open it and export it from Your year first.`
            }
            footer={
              <>
                <Button variant="quiet" onClick={() => setPendingDelete(undefined)}>Keep it</Button>
                <Button
                  variant="danger"
                  onClick={() => {
                    const target = pendingDelete
                    setPendingDelete(undefined)
                    void (target === 'all' ? deleteAllSaves() : deleteCampaign(target.gameId))
                  }}
                >
                  {pendingDelete === 'all' ? 'Delete everything' : 'Delete the campaign'}
                </Button>
              </>
            }
          >
            <p className="text-sm text-ink-muted">
              {pendingDelete === 'all'
                ? `${saves.length} campaigns, and everything each of them reached.`
                : 'Everything this campaign reached: what you found, what you decided and what it cost.'}
            </p>
          </Dialog>
        )}

        <Card id="campaign-options" className="scroll-mt-6">
          <CardBody className="space-y-6">
            <div>
              <h2 className="font-medium">Start a new year</h2>
              <p className="mt-1 text-sm text-ink-muted">
                No account, no sign-in. Your campaign is saved on this device.
              </p>
              {link.seed && (
                <p className="mt-2 rounded-lg border border-accent/40 bg-accent-soft/40 p-3 text-sm text-pretty" data-testid="shared-year">
                  This link opens a particular year, seed <span className="font-medium">{link.seed}</span>: the same
                  Nexora for everyone who opens it. Change anything below to play a different one.
                </p>
              )}
            </div>

            <fieldset disabled={opening !== undefined}>
              <legend className="mb-2 text-sm font-semibold uppercase tracking-[0.12em] text-ink-faint">
                How hard should it be?
              </legend>
              <div className="space-y-2">
                {DIFFICULTIES.map((option) => (
                  <label
                    key={option.id}
                    className={cn(
                      'flex cursor-pointer gap-3 rounded-lg border p-3',
                      difficulty === option.id ? 'border-accent bg-accent-soft/40' : 'border-line bg-surface-2',
                    )}
                  >
                    <input
                      type="radio"
                      name="difficulty"
                      value={option.id}
                      checked={difficulty === option.id}
                      onChange={() => setDifficulty(option.id)}
                      className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]"
                      style={{ minHeight: 0 }}
                    />
                    <span>
                      <span className="block font-medium">{option.label}</span>
                      <span className="mt-0.5 block text-sm text-ink-muted text-pretty">{option.description}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            {situations.length > 0 && (
              <fieldset disabled={opening !== undefined}>
                <legend className="mb-2 text-sm font-semibold uppercase tracking-[0.12em] text-ink-faint">
                  What are you walking into?
                </legend>
                <div className="space-y-2">
                  {[...situations.map((s) => ({ id: s.id, label: s.name, description: s.summary })),
                    { id: 'surprise', label: 'Surprise me', description: 'Find out on your first morning, as a new CISO usually does.' }].map((option) => (
                    <label
                      key={option.id}
                      className={cn(
                        'flex cursor-pointer gap-3 rounded-lg border p-3',
                        situation === option.id ? 'border-accent bg-accent-soft/40' : 'border-line bg-surface-2',
                      )}
                    >
                      <input
                        type="radio"
                        name="situation"
                        value={option.id}
                        checked={situation === option.id}
                        onChange={() => setSituation(option.id)}
                        className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]"
                        style={{ minHeight: 0 }}
                      />
                      <span>
                        <span className="block font-medium">{option.label}</span>
                        <span className="mt-0.5 block text-sm text-ink-muted text-pretty">{option.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            {/*
              Folded away by default. The seed is a replay tool, not part of
              arriving as the new CISO, and a first-time player asked to choose
              one before they have started is being asked about the machinery.
            */}
            <details className="rounded-lg border border-line bg-surface-2/60 p-3" open={recordThis || Boolean(link.seed) || undefined}>
              <summary className="cursor-pointer text-sm font-medium">Replay settings</summary>
              <div className="mt-3">
                <label htmlFor="campaign-seed" className="mb-2 block text-sm font-semibold uppercase tracking-[0.12em] text-ink-faint">
                  Campaign seed
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    id="campaign-seed"
                    value={seed}
                    onChange={(event) => setSeed(event.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2.5 text-base"
                    aria-describedby="seed-help"
                  />
                  <Button variant="quiet" onClick={() => setSeed(randomSeed())}>New seed</Button>
                </div>
                <p id="seed-help" className="mt-2 text-sm text-ink-muted text-pretty">
                  The seed fixes this world's hidden configuration: which awkward dependencies exist, how good the
                  controls really are, and what the executives are like. The same seed always starts the same Nexora; what happens after depends on what you do, and when.
                  {' '}Keep the seed, opening situation and mode the same to explore a different strategy. Change the seed for a different starting world; your decisions still shape how the year unfolds.
                </p>
              </div>
              {/* For playtests (docs/PLAYTEST.md). Open by default when a
                  facilitator's link turned it on, so the player can see it. */}
              <label className="mt-4 flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={recordThis}
                  onChange={(event) => setRecordThis(event.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]"
                  style={{ minHeight: 0 }}
                  aria-describedby="recording-help"
                />
                <span>
                  <span className="block text-sm font-medium">Record this session for a playtest</span>
                  <span id="recording-help" className="mt-0.5 block text-sm text-ink-muted text-pretty">
                    Notes what you open and decide in this campaign, and when, on this device only. Nothing is sent anywhere; you export
                    the file and hand it over yourself. No names or typed notes are kept.
                  </span>
                </span>
              </label>
            </details>

            {/* The difficulty and the situation are separate choices; a player
                who picked a situation began at the default difficulty without
                noticing (fresh-build 15-run replay, run 3). Both, beside Begin. */}
            <p className="text-sm text-ink-muted" data-testid="begin-selection">You will begin: <span className="font-medium text-ink">{selectionLabel}</span>{openingBudget !== undefined ? <> · a cyber budget of <span className="font-medium text-ink">{money(openingBudget)}</span></> : situation === 'surprise' ? surpriseRange && surpriseRange.length > 0 ? <> · a cyber budget between <span className="font-medium text-ink">{money(Math.min(...surpriseRange))}</span> and <span className="font-medium text-ink">{money(Math.max(...surpriseRange))}</span>, depending on the situation</> : ' · the budget depends on the situation' : ''}</p>
            <Button
              variant="primary"
              size="lg"
              block
              onClick={begin}
              disabled={opening !== undefined}
              aria-busy={opening === 'new'}
            >
              {opening === 'new' ? 'Opening the campaign…' : 'Begin your first day'}
            </Button>

            {savingUnavailable && (
              <p className="rounded-lg border border-band-elevated/40 bg-band-elevated-soft/50 p-3 text-sm">
                This browser will not let the game store data, so your campaign cannot be saved. You can still play a
                full year in this tab.
              </p>
            )}

            <Disclosure summary="Import a saved campaign">
              <p className="mb-3 text-pretty">
                A campaign can be exported to a file from Your year, at any point in the year, and brought back here — useful if you
                clear your browser data or move device.
              </p>
              <input
                ref={fileInput}
                type="file"
                accept="application/json,.json"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) void onImport(file)
                }}
              />
              <Button variant="secondary" size="sm" disabled={opening !== undefined} onClick={() => fileInput.current?.click()}>
                Choose a save file
              </Button>
            </Disclosure>
          </CardBody>
        </Card>

        <p className="mt-3 text-center text-sm text-ink-muted">
          <a href="/about#release-and-build" className="underline underline-offset-2">v{APP_VERSION}</a> · <span data-testid="build-revision">build {APP_REVISION}</span>
          <span aria-hidden="true"> · </span>
          <a href={RELEASE_NOTES_URL} className="underline underline-offset-2">Release notes</a>
          <span aria-hidden="true"> · </span>
          <a href="/about" className="underline underline-offset-2">About this game</a>
          <span aria-hidden="true"> · </span>
          <a href="/accessibility" className="underline underline-offset-2">Accessibility</a>
        </p>
        <p className="mt-3 text-center text-sm text-ink-faint text-pretty">
          Nexora Group is fictional. Any resemblance to your own organisation is a coincidence you should probably act on.
        </p>
      </div>
    </div>
  )
}

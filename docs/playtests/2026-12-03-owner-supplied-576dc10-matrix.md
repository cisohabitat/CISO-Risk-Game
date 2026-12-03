# Owner-supplied 15-run matrix on 576dc10 (pass 17) — 3 December 2026

Fifteen campaigns on `576dc10` (0.1.0-rc.11). They covered three
difficulties, four situations and the newbie, expert and cost-cutter
personas, plus two Surprise me runs and a replay of run 07 with Record on.
Who played is not supplied, and the screenshots and session logs are on the
owner's computer. The report itself is the source for everything below.

## What the report confirmed

- The verdict follows the play. All 4 cost-cutter runs were Difficult, all
  5 newbie runs Mixed, and 4 of the 5 expert runs Credible.
- The seed replay matched run 07 exactly, for the second pass running.
- Every incident got its "After the incident" decision (21 of 21), and no
  queued decision lapsed.
- The quiet card-data fix failed the Nordic check in all 6 runs that chose
  it.
- The refunds were decisions in every run.

## Fixed

### Major

- **MJ-45 / CS-26: an incident's board briefing lapsed unseen.** Three
  things were wrong:
  - The briefing was an inline line on the incident card, not a stop.
  - The card named the deadline as the day the board *hears elsewhere*,
    which is one day too late.
  - "Nothing waits on you yet" sat above it.

  Now:
  - The clock stops on the last day the briefing reaches the board first
    (`board-briefing`), and the stop names the incident.
  - The card says "The board briefing waits on you, by …" while it is owed,
    and names the right last day.
  - Before the response starts, the card says the deadline is three days
    from then.
- **MN-118 (+MN-136): "on time" options ended in 45-day holds.**
  - "Support the launch as planned" now says the go-live review in May holds
    the launch for 45 days if checkout administrators still sign in with
    passwords alone.
  - "Connect on schedule" now says the auditors check the join in August,
    with the same hold.
  - Every objective with a check now says what clears it: the answers that
    satisfy it, or the control that would. It also says whether it would
    clear on what is in place today.
  - When the check fails, "Moved on by your decision on …" adds "then held
    by …, which that answer did not satisfy".
- **MN-145: the cloud migration's 30-day slip arrived unannounced.** It is
  now a decision (`dec-migration-slip`), so it stops the clock. It has three
  options:
  - accept the 30 days;
  - lend two engineers for six weeks, which loses 10 days instead;
  - pay £90k for contractors, which also loses 10 days instead.
- **MN-127 (+MN-142): Skip in December ran to 31 December past urgent
  letters.** Only urgent *threat* mail stopped the clock. Now any urgent
  letter, and any letter from the board, stops it (`urgent-mail`).
  Incident-phase letters do not, because the incident card covers them.
  When the final day is held, a count of unread urgent and board letters
  sits beside Close year and opens the Inbox, and the confirmation for
  unanswered decisions names them.

### Review honesty

- **MN-143: Mixed at 5 of 5 with no stated reason.** When the verdict is
  below Credible but at least three objectives were met, the review now
  says the eight dimensions together read that way, and lists the weak and
  developing ones.
- **CS-39: Execution strong with 1 of 3 programmes done.** Strong now needs
  at least half the started programmes finished in full. A worked-around
  programme does not count as finished in full. The cap is named in the
  evidence.
- **MN-133 and the 04 / 11 Communication difference.** The scoring was
  consistent: the audit "on track" answer counts only when audit found the
  programme behind it. What was missing was saying so. Now:
  - an "on track" account audit bore out is listed;
  - a quiet choice that a later board paper made good (the run 10 payment
    "absorbed quietly", then reported) is listed with why it does not count.
- **MN-126 (+129, 138, 140): the review's SOC warning count did not match
  its list.** Both now come from the same list. SOC warnings no longer age
  out of the Inbox, which is where February's had gone.
- **MN-112 (+MN-135): "What you have already found contradicts this" with
  no enquiries.** The evidence was on file from correspondence, not found.
  It now reads "Already on file, and it contradicts this, whether or not you
  went looking".
- **MJ-09 / MN-122: board replies.**
  - "Thanks you for a complete paper" needs a recommendation or an extra
    item, not just the required ones.
  - "Supports the direction" needs a recommendation.
  - Incident briefing replies remember earlier briefings this year, and an
    "in hand" that did not hold.
- **MN-139 (+MN-148): badge and Inbox counts.** The Inbox line gives both
  numbers: all unread, and how many of those are updates (what the badge
  counts).
- **MN-147: "taken on trust" listed systems the player had acted on.** A
  system that a decision the player took was about is no longer listed as
  taken on trust. It still does not count as examined.
- **MN-125: three different counts of systems and dependencies.** The Guided
  next-checks card counts systems and dependencies apart, as the Briefing
  and the review do.
- **MN-144: "Recruit properly" never delivered.** It did: the hire lands on
  day 60, and identity had two empty posts. The option and the starter's
  letter now say one post is filled and the others stay empty.

### Polish

- **CS-01 (+MN-131):** board paper deadlines are stated as a date ("submit
  by 1 Jul"), not "end of Q2".
- **MN-128:** the trade-off count links to the list under "What is about to
  collide".
- **MN-132:** the "incident debrief is available" card shows for four weeks
  after an incident closes, not for the rest of the year.
- **MN-123:** the team note says "fully staffed" or "N posts empty here" for
  a function, and "N posts empty across the whole team" for the team.
- **MN-111:** the board paper's last-week stop no longer hides its chip when
  no decision is open.
- **MN-116:** no new programme blocker arises in the last fortnight of the
  year.
- **MN-137:** zero-day delay rows are hidden.
- **MN-115:** a running programme reads "running since …" on the timeline.
- **MN-22:** Surprise me shows the budget range it can open with.

## Not changed, and why

- **MJ-21 (difficulty barely separates outcomes).** The report's 4–5 runs
  per level have personas spread unevenly; it has two newbies on Guided and
  two cost-cutters on High pressure. `pnpm ladder sweep 30` still separates
  the modes: incidents 1.03 / 1.53 / 1.83 and worst consequence
  0.36 / 0.43 / 0.50. The ladder is unchanged by this round.
- **MN-110 / MN-146 (two clicks to spend attention on a blocker).** This is
  the deliberate two-step confirm from pass 13, and the receipt already
  says what was spent.
- **MN-121 (Skip silent while a decision is open):** not reproduced in 06
  or 07. The held message is a toast.
- **MN-03 / MN-113, MN-09 (suggested-hypothesis counts and titles):** the
  count follows the evidence. Left for a human playtest.
- **CS-28 (a duplicated review sentence):** the report does not quote it
  closely enough to find.
- **Session-log budget, incident and message events:** a harness change,
  not a game change. Not started.
- **MN-127 item 19 (the replay stopped on 12 December, run 07 did not):**
  run 07 has no log, and the stop is a SOC warning on day 345 in the replay.

## Measured

- **Skip ahead.** A player who only skips and answers every decision stops
  68.5 times a year, against 52.1 before (20 CISO seeds). Urgent and board
  letters add 15.8 stops. Counting incident-phase letters too gave 73, so
  they were left out.
- **December.** On `lattice-69418`, Skip from 11 December now stops on 17
  December (the chief executive's notice) and 26 December (an urgent
  engineering letter). Before, it jumped to 31 December.
- **Ladder** (`pnpm ladder sweep 30`): identical before and after. The ladder
  accepts the migration slip, which is the old effect.
- **`scripts/tune.ts 25`, CISO.** Objectives met per style, before → after:

  | Style | Before | After |
  |---|---|---|
  | passive | 2.3 | 2.6 |
  | balanced | 1.9 | 2.6 |
  | relevant | 1.8 | 2.1 |
  | minor | 2.1 | 2.5 |
  | defensive | 3.4 | 3.4 |
  | business | 2.5 | 2.5 |

  The rise comes from the migration slip, the only change this round to
  what the simulation does besides late blockers. Not checked per style.
  Balanced Difficult years fall from 8 to 3 of 25.
- **Soak and coverage.**
  - `pnpm soak 300`: 0 crashes, 0 invariant failures.
  - `pnpm soak 60 --years 2`: the same.
  - `pnpm coverage 60 --years 2`: events 218/230 (95%), decisions 55/55.
- **Facilitator seeds.** `class-43` and `class-75` no longer gave their
  years once the slip became a decision. They are replaced by `class-89`
  (ransomware twice when idle) and `class-386` (a data exposure, then a
  destructive attack).

## Fix all (owner, 3 December, after 0.1.0-rc.12)

The owner asked for everything left over to be fixed: the items above under
"Not changed", and the measured weaknesses in `CLAUDE.md`.

### Fixed

- **MJ-21, difficulty and the business.** On the ladder, High pressure
  missed fewer objectives than CISO, because it builds fewer programmes.
  Each profile now sets how much of an objective's schedule delivery fills
  (`deliverySchedule`): 0.97 on High pressure, 0.9 on the others.
  `pnpm ladder sweep 30`, before → after:

  | Mode | Incidents | Objectives missed | Missed per programme |
  |---|---|---|---|
  | Guided | 1.03 → 1.03 | 0.57 → 0.57 | 0.22 → 0.22 |
  | CISO | 1.53 → 1.53 | 1.60 → 1.60 | 0.86 → 0.86 |
  | High pressure | 1.83 → 2.17 | 1.03 → 1.73 | 1.00 → 1.68 |

  High pressure is now hardest on both. On objectives the lead over CISO is
  small: about the size of the seed noise at 30 seeds.
- **MN-110 / MN-146, two presses to spend attention on a blocker.** A fix
  that costs only attention now names its cost on its one button and clears
  on one press. The receipt also shows as a toast. A fix that costs money
  keeps its confirm (MJ-27).
- **CS-28, a duplicated review sentence.** This was the "Let routine work
  wait" follow-up, printed once for each date it came back. Identical
  follow-ups now read once, with all their dates. Reproduced on four seeds
  before the fix.
- **MN-120, no Continue for a second after a reload.** The start screen now
  says "Looking for saved campaigns…" until the saves are read.
- **MN-03 / MN-113, a suggested-hypothesis count that moves on its own.** A
  suggestion lasts while its evidence is fresh, which is 12 days. The
  Briefing now says so, and that the number moves without the player.
- **MN-09, a raised risk appearing under another name.** The raise dialog
  and its receipt now name the register entry it goes into.
- **Session log.** It also records:
  - budget movements, from and to;
  - each incident's change of phase;
  - each letter that arrives (id, kind and priority);
  - each letter opened.

  `pnpm session` reports money in and out, each incident's days, and urgent
  or board letters never opened. Logs recorded before this say they have
  none of it.
- **June.** `dec-kestrel-prejoin` opens on day 172: Kestrel wants directory
  accounts before the July join. The options are:
  - give them, which helps delivery and widens identity exposure;
  - look at Kestrel first, which costs 1 attention and three weeks of
    architecture, and shows the estate before July;
  - wait.

  For a CISO player who answers everything, June decisions go from 1.9 to
  2.9, and the longest gap with nothing to decide falls from 50 to 42 days
  (30 seeds).
- **Situations ending alike.** Each situation now sets how fast its board
  warms and cools for the whole year:

  | Situation | Warming | Cooling |
  |---|---|---|
  | After the breach | 0.4 | 1.3 |
  | New money | 1 | 1.6 |
  | Tidy inheritance | 1.3 | 0.6 |

  The measure is a player who answers everything, builds what the budget
  allows and writes every paper, over 40 CISO seeds. Board confidence at
  year end, before → after:

  | Situation | Before | After |
  |---|---|---|
  | Inherited mess | 0.532 | 0.532 |
  | After the breach | 0.481 | 0.464 |
  | New money | 0.527 | 0.489 |
  | Tidy inheritance | 0.537 | 0.592 |

  The spread between situations goes from 0.056 to 0.128.
- **The first screen's download.** The Organisation, Programmes and Team
  screens now load on demand, and in the background once a campaign is open.
  The critical path falls from 221.0 to 214.2 kB (limit 223). The campaign
  chunk is 93.7 kB with the June decision, and its limit rises from 94 to
  96 kB.

### Measured, not changed

- **The second year is not busier than the first any more.** On the same
  15 seeds, first-year incidents are 1.07 / 1.47 / 1.80 and second-year
  1.07 / 1.40 / 1.80 (Guided, CISO, High pressure). The note in
  `CLAUDE.md` predates the incident floors.
- **Attackers turned away try elsewhere.** A campaign held by a control was
  made to cost the actor 45, then 90 days and some interest. Over 150 seeds
  (`scripts/efficacy.ts`), neither moved second-half incidents beyond one
  standard error (±0.06), so the change was reverted. Second-half incidents
  read:

  | Programme | Second-half incidents |
  |---|---|
  | Idle | 0.73 |
  | Detection | 0.47 |
  | Identity | 0.57 |
  | Cloud | 0.59 |
  | Third-party | 0.67 |
  | Segmentation | 0.71 |
  | Recovery | 0.76 |

  Recovery still acts on consequence rather than count: worst 0.41 against
  0.47.
- **MN-121, Skip silent with a decision open.** Run 05 got a silent Skip,
  but the report does not record which screen it was on. The "held for a
  waiting decision" banner is in the shell above every screen, and the hold
  is also a toast. Not reproduced.
- **September is now the thinnest month** for a player who answers
  everything: 0.3 decisions. That is left for a playtest to ask for.
- **Human playtests** remain Phase 0's gate.

### Measured after

- `pnpm soak 300` and `pnpm soak 60 --years 2`: 0 crashes, 0 invariant
  failures.
- `pnpm coverage 60 --years 2`: events 219/231 (95%), decisions 56/56.
- `scripts/tune.ts 25` (CISO), objectives met:

  | Style | Objectives met |
  |---|---|
  | passive | 2.6 |
  | defensive | 3.4 |
  | business | 2.5 |
  | balanced | 2.6 |
  | relevant | 2.1 |
  | minor | 2.5 |

  These are the same as before this pass; the June decision did not move
  them.
- Facilitator seeds: `class-89` and `class-386` moved with the June
  decision. They are replaced by `class-40` (ransomware twice when idle) and
  `class-238` (a data exposure, then a destructive attack). `class-5` and
  `class-8`'s idle years were corrected in the table.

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

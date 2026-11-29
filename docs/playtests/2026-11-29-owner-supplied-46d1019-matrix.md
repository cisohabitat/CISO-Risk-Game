# Owner-supplied 15-run matrix on 46d1019 (pass 16) — 29 November 2026

Fifteen fresh-seed campaigns on `46d1019` (0.1.0-rc.8): 3 difficulties × 4
situations, Surprise me on CISO and High pressure, and a replay of run 07.
Who played is not supplied. Notes and screenshots are on the owner's computer
and were not available to this session.

Confirmed by the report:
- the verdict follows the play: every cost-cutter Difficult, every newbie
  Mixed, four of five experts Credible;
- concealment drew Communication weak in 4 of 4 concealing runs, each named;
- the seed replay matched run 07 exactly, and the seed's promise is worded
  honestly;
- worked-around programmes read 90%, last stage dropped;
- difficulty orders incidents (4 / 9 / 11).

## What was checked and done

Fixed:
- **MJ-45: an incident command decision lapsed without being shown.**
  Incident response decisions were the one kind that opened without
  stopping the clock, so a two-day deadline could pass inside a 4x run.
  They now stop it on the day they open.
- **MN-01 / MN-85: the £90k and £60k credits arrived by themselves in every
  run.** Each is now a decision from procurement: keep the money in the
  cyber budget, or hand it back to finance for the CFO's trust. The letter
  asks where it should go, and the decision stops the clock.
- **CS-39 and MJ-10: one unfinished, minimum-funded programme read
  Execution strong, and headed cost-cutting years "You built the
  capability".** With nothing finished, Execution is developing at best.
- **MN-103: business misses blamed on "security programmes you chose to
  run" when the checks held them.** When the misses are covered by checks
  the work had not been done for, the review says so.
- **MN-93: "Standing access removed" completed after the player chose to
  leave access in place.** The milestone's letter now says it replaces that
  choice (`supersedes` on a milestone).
- **MN-90:** "Be explicit about what you do not yet know" is unticked by
  default.
- **MN-100:** "Take it to the board" is disabled, with the reason, when no
  attention is left.
- **MN-95:** the programme start dialog warns when the start will put a
  team past sustainable load, before the money is committed.
- **MN-106:** the timeline key shows "Lapsed decision" only when one lapsed.

Checked, not defects, or owner calls:
- **MN-92 / CS-12:** the 17 December letter is the chief executive's notice
  that the review is coming, not the review.
- **MJ-40 ("Monitoring coverage is sufficient"):** it fails in the review
  only because nothing in the year showed the player it was false; the
  review is where hidden truth is revealed.
- **MN-88 (expert capacity), MN-98, MN-102, MN-105 (clock behaviour),
  MN-81 (save cap), MN-94, MJ-06, MN-87 and the cosmetic items:** not
  changed this round.

## Measured

- A competent player (one enquiry) reads Mixed 21 / Difficult 4 of 25 CISO
  years; an expert-like one Credible 10 / Mixed 13 / Difficult 2.
- Ladder: incidents 0.67 / 1.33 / 1.80, objectives missed 0.53 / 1.60 /
  1.20. The refunds are now decisions the ladder answers, which moves the
  seeded draws.
- Soak clean over 300 years and 60 two-year campaigns; coverage 94% of
  events and 54 of 54 decisions.
- The facilitator table was re-picked: `class-4` (Guided, quiet when idle),
  `class-43` (ransomware twice) and `class-75` (a data exposure, then a
  destructive attack).

Tests: `tests/engine/pass16-fixes.test.ts`.

## Fix all (29 November)

The owner then asked for the rest to be fixed.

| Issue | Change |
|---|---|
| MN-88 | When no enquiry is running, one verification enquiry (the recovery test, the IR readiness review or a threat hunt) may start over capacity; its load still counts. Allowing any enquiry let a busy CISO year starve its programmes (finished 1.4 to 1.2 over 30 seeds), so it is verification only. |
| MN-107 | "Take the window now" clears the restore-window blocker, and the blocker does not arise after it. |
| MN-108, CS-41 | A blocker update about an earlier blocker is labelled "Earlier blocker update". |
| CS-43 | "Developing resilience means real damage before recovery" only when damage put it there. |
| MN-87 | An attack that gave up at a control is said apart from the year's incidents ("Apart from the incident above, 1 other attack gave up…"). |
| MN-94 | The acceptance renewal offers "Resource constraints require deferral". |
| MN-81 | No save was evicted: the start screen showed four. It now offers the older ones. |
| MN-09 | A risk raised from a hypothesis says what the player raised it as, in the register and on the risk. |
| MN-105 | The decision receipt says when the clock is paused. |
| CS-32 | "in a letter left unopened", not "you did not open". |
| MN-89 | The sidebar adds the team's empty posts, as the review counts them. |

Not changed:
- **MN-98, MN-102:** the Q1 paper stop is in the engine and held in eight of
  nine runs; the one-day hops in an incident are SOC warnings, each a stop.
- **CS-42:** the review and the Programmes screen use the same figure; the
  two readings were three weeks apart.
- **MN-92:** the 17 December letter is a notice, and its narration is keyed
  to its words.
- **MJ-19 / MN-86 (what "Stop something" stops), MJ-06, MJ-40:** design.

Measured: `pnpm ladder sweep 30` reads incidents 0.50 / 1.50 / 1.83 and
programmes finished 1.7 / 1.5 / 1.0, against 0.53 / 1.47 / 1.83 and
1.7 / 1.4 / 1.0 before. Soak clean over 300 years and 60 two-year
campaigns; coverage 94% of events, 54 of 54 decisions.

## The last of the list (29 November)

After rc.9 the owner asked for what remained, including the design calls.

| Issue | Change |
|---|---|
| MN-34 | The Nordic bank's check clears on telling the acquiring bank, or on egress control covering card data; a quiet fix no longer clears it. |
| MN-57 | A review that cannot load after a deploy says the game was updated and to reload. |
| MN-83, MN-58 | A stopped enquiry can be commissioned again; a finished repeatable one says when it last completed. |
| MN-69 | The systems line says "examined by your own work (enquiries, and decisions that had something checked)": decisions verify systems too. |
| MJ-19, MN-86 | "Stop something" stops the latest work running at least a fortnight, enquiries before programmes, before anything newer. |
| MJ-23 (Kestrel) | A free option, "Connect behind boundary rules your own team writes": 2 attention, an engineer for two months, 20 days of delay, and it satisfies the integration auditors. |
| Guide | `pnpm guide:shots` re-run; eleven pictures changed. |
| `CLAUDE.md` | Figures dated and re-measured: critical path 219.5 / 221 kB, campaign 92.4 / 94 kB. |

Not changed: MN-76 (the review dates when an assumption was relied on, the
card when it failed); a guaranteed Guided incident (the facilitator's quiet
year); the 17 December notice's title (its narration).

## And the three left (29 November)

| Issue | Change |
|---|---|
| Guided incident | Guided has a late incident floor (day 330, spread by the seed between late September and late November). Over 30 ladder seeds Guided incidents rise from 0.50 to 1.03 a year and worst consequence from 0.16 to 0.36; CISO and High pressure are unchanged. No soak year is now without one (was 17%). |
| Facilitator | `class-12` is the quiet year until 22 November; `class-8` (two different autumns) replaces `class-4`. |
| MN-76 | The risk's assumption list and the Briefing card show both dates: when it was recorded and when it stopped holding. |
| 17 December | The chief executive's notice is titled "Your year-end review is coming". Its narration reads only the body, so the recording stands. |

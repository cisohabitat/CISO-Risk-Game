# Owner-supplied 15-run matrix on ff524f9 (pass 15) — 28 November 2026

Fifteen fresh-seed campaigns on `ff524f9` (0.1.0-rc.7): 3 difficulties × 4
situations, Surprise me on CISO and High pressure, and a replay of run 07.
Who played is not supplied. Notes and screenshots are on the owner's computer
and were not available to this session.

Confirmed by the report:
- over-budget ordinary options are disabled with a reason, and emergency
  overspend is disclosed;
- the team gate no longer caps expert years (Team weak in 0 of 14; four of
  five experts Credible);
- contradiction warnings and failed-assumption cards appear;
- every incident has its reflection, and resilience is never above
  developing after a severe incident.

## What was checked and done

Fixed:
- **CS-24 (regressed): a worked-around programme read "100% delivered".**
  It reads 90%, "last stage dropped", in the review and as "the clearest
  investment".
- **MJ-07 (regressed) and MJ-38: concealment scored one band at a time, and
  failed assumptions left off every later paper went unnoticed.**
  - One thing kept quiet now caps Communication at developing, two at weak.
  - A failed assumption that no later paper mentioned is named: "You did not
    tell the board that … no longer held." One already contradicted when it
    was recorded is not.
- **MJ-40: the isolation assumption never failed while the Briefing said
  "legacy estate not isolated".** The firewall evidence that proves the
  route now fails it, as finding the route does.
- **MJ-34: Guided years with 0 or 1 enquiry read Credible 5 of 5.** A year
  with fewer than two finished enquiries and weak blind spots is capped at
  Mixed ("little of what the year relied on was checked").
- **MJ-08: Prioritisation strong with no risk raised.** Solid at most until
  a risk is raised, accepted or escalated.
- **MJ-44: "The same seed always produces the same Nexora".** True of the
  world, not the year: what happens depends on the day each action lands,
  and a real-time replay cannot land them on the same days. The start
  screen and glossary now say "starts the same Nexora; what happens after
  depends on what you do, and when". The engine is deterministic for the
  same actions on the same days, which the soak and replay tests check.

Checked, not defects, or owner calls:
- **MJ-06:** risks nobody could see are named as found at the year end and
  do not enter a score.
- **MN-01:** the credits are authored letters, now notable, and name
  themselves when they pay down debt (pass 14).
- **MJ-23 residue (Kestrel at a low balance), MJ-21, MJ-26:** balance and
  content; left for the owner.
- **MN-57 (review fails across a deploy), MN-58, MN-69, MN-76, MN-81 to
  MN-84 and the cosmetic items:** not changed this round.

## Measured

The shared harness's board papers now include up to two failed
assumptions, since leaving them off is scored.

A competent player (one enquiry, one programme, a raised risk) and an
expert-like one (two programmes, an enquiry a month), 25 years each,
Credible / Mixed / Difficult:

| Mode | Competent | Expert |
|---|---|---|
| Guided | 0 / 25 / 0 (was 25 / 0 / 0) | 23 / 2 / 0 |
| CISO | 0 / 23 / 2 (was 10 / 13 / 2) | 10 / 14 / 1 |
| High pressure | 0 / 23 / 2 | 9 / 12 / 4 |

The competent player's single enquiry is what the verification gate asks
for more of; the expert's are unchanged.

Ladder unchanged (incidents 0.60 / 1.40 / 2.20). Soak clean over 300 years
and 60 two-year campaigns; coverage 94% of events, 100% of decisions.

Tests: `tests/engine/pass15-fixes.test.ts`.

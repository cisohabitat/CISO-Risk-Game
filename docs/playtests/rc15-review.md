# RC.15 player experience review

## Matched campaigns

Ran `node --import tsx scripts/balance.ts 6 all` on the starting revision
6a54522. No tuning was applied. The funding preview shares the existing
delivery formula. Each row below averages 24 years with seeds balance-0
through balance-5 and four programme choices per seed. The policy reserves
£350k, attempts two enquiries, picks the first affordable option, attends
board meetings and addresses blockers when affordable.

| Opening | Mode | Objectives met out of five | Incidents | Longest decision gap in days, mean |
|---|---|---:|---:|---:|
| After the breach | Guided | 2.83 | 0.46 | 64.88 |
| After the breach | CISO | 2.62 | 1.33 | 59.46 |
| After the breach | High pressure | 2.12 | 1.38 | 63.00 |
| Inherited mess | Guided | 2.88 | 0.33 | 59.75 |
| Inherited mess | CISO | 2.83 | 1.00 | 60.96 |
| Inherited mess | High pressure | 2.08 | 1.88 | 57.12 |
| New money | Guided | 2.88 | 0.42 | 65.42 |
| New money | CISO | 2.75 | 0.79 | 60.12 |
| New money | High pressure | 2.08 | 1.75 | 61.00 |
| Tidy inheritance | Guided | 3.04 | 0.17 | 66.12 |
| Tidy inheritance | CISO | 2.92 | 1.08 | 61.83 |
| Tidy inheritance | High pressure | 2.21 | 1.92 | 52.83 |

All 288 campaigns completed without invariant violations or defaulted
decisions. The policy answers decisions daily. This cannot measure lapses
among readers. High pressure met fewer objectives and experienced more
incidents in every opening than CISO. Guided and CISO were close on
delivery, particularly in the inherited mess. Gaps between decisions
include weeks with other work. The monthly report creates a place to
review those weeks without interrupting the player.

## Three scripted Chromium sessions on the updated build

These are automated task walkthroughs using engine-prepared saves. They
do not measure human comprehension, enjoyment or full-year completion.

- **Newcomer** — rc15-welcome, Guided, day 1, 390 × 844. Answered the first
  decision and followed the suggested architecture and dependency review
  into Investigate. The Briefing linked it to supplier ransomware and
  quoted two attention and £40k. The page fit the phone width.
- **Product manager** — rc15-plan, High pressure, day 189. Opened Coming up,
  selected June from July, read three decisions and one incident, then
  followed the current recommendation to review competing work. The
  9 July checkpoint showed one missed objective and two at risk.
- **CISO** — rc15-portfolio, CISO, day 25. Compared full and minimum funding
  for Identity and committed the lower amount. The estimate stayed at
  0.8 days of normal delivery lost per 30 overlapping days. The warning
  changed to explain the longer overlap at partial funding.

For a human follow-up, ask whether players can distinguish the selected
month from the current review and explain why lower funding can cost
more delivery time. A past month's records do not reconstruct past
workloads or past projections.

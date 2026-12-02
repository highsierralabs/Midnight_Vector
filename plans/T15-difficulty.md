---
id: T15-difficulty
title: Difficulty - EASY, NORMAL and HARD, chosen on the start screen; NORMAL is today's game
status: done
owner: T15 executor, for the operator
depends_on: [T10, T11, T13, T14]
owns: [plans/T15-difficulty.md]
reads: [architecture.md, Agents.md, plans/**, src/**, tests/**, dev/**, scripts/**, package.json, playwright.config.ts]
updated: 2026-12-03T00:30Z
---

## 1. Purpose

The start screen gets a **DIFFICULTY** row, EASY, NORMAL and HARD, next to POV, HUD, SCREEN, MUSIC and FULL SCREEN. The choice
is remembered. LAUNCH locks it for the run, and each difficulty keeps its own bests.

- **NORMAL** is the game as it plays today, bit for bit: the same rings, hazards, speeds, camera and frames.
- **EASY** has fewer obstacles, and each ring sits closer to the one before it, sideways and in height, so the path between
  rings is gentler.
- **HARD** spreads the rings further apart: further left and right, and further up and down. The ship gets a higher ceiling
  so it can reach the high rings. Boost is 25% faster: 187.5 u/s against 150.

The operator asked for this on 2026-12-02 and chose these options: the start screen only, separate bests, and raise the ceiling
for HARD. Every number below is a starting value for the operator to play-test and retune.

What must stay true: with NORMAL chosen, the world's golden hashes, the sim's fuzz invariants, every reference image and every
gate in `npm run check` hold without being regenerated. Today's bests become NORMAL's bests. R1 holds in every difficulty.

## 2. Context and orientation

Working directory `C:\highsierralabs\Midnight_Vector`. Read `Agents.md` first, then `architecture.md` §5.8, §6.1, §7.1, §7.2,
§8 and §12.

- **Rings** are GATE item records. `src/world/items.ts` places one every 3 chunks (192 u, one bar at cruise) at the **lane**,
  `src/world/lanes.ts`. The lane's x is value noise between nodes, `LANE_AMP = 26`, so x is in [-26, 26]. Its height alternates
  between a low band [8, 10) and a high band [11, 13) (DI-118). Shards follow the lane between gates. A gate is threaded when
  the ship's centre is within its radius, 8 u.
- **Obstacles** are SPIKE, FENCE, DRONE and TRAFFIC. Each chunk's count is `floor(a + b * d + draw)`, where `d` ramps from 0 to
  1 over zones 0 to 12 (`DIFFICULTY_CAP_ZONE`). Every hazard keeps clear of the lane by construction, and the autopilot relies on
  that: `SPIKE_CLEAR`, `DRONE_CLEAR`, `SPIKE_X_MAX = 38`, `FENCE_LANE_MAX = 28`, `DRONE_X_LIMIT = 40`.
- **Boost** sets the speed target to `SPEED_MAX = 150` (`src/sim/rules.ts:132`). Four cosmetic readers normalise by
  `SPEED_MAX` and clamp to [0, 1]: `src/feel/feel.ts:77` (FOV), `src/render/fx/speedLineParams.ts:26`,
  `src/render/props/ship.ts:97` (engine glow) and `src/audio/engine.ts:392` (wind) [O: read 2026-12-02].
- **The play window** is `PLAY_Y_MIN = 2` and `PLAY_Y_MAX = 14` (frozen, `src/contracts/index.ts:33`). Its readers are the
  sim's clamp and absolute-input map (`src/sim/sim.ts:95`, `:116`), the autopilot's grid (`src/sim/autopilot.ts:221`, `:234`,
  `:278`), and the fence's drawn height `PLAY_Y_MAX + 1` (`src/render/props/items.ts:59`, `:67`). The chase camera sits at
  `CAMERA_Y = 7`, pitched down 0.05 rad, and follows ship y at `FOLLOW_Y = 0.15` (`src/app/follow.ts`). At y 20 the ship would
  be about 11 u above that camera at 14 u ahead, out of the top of the frame [I: geometry, not rendered], so HARD's ceiling
  needs a camera change.
- **The world is pure** in (seed, periodChunks), and boot builds it once (`src/app/boot.ts:40`). The sim and the props layer
  call `fillItems` themselves. A rebuild happens on `warpSerial`, but a warp also disqualifies bests
  (`src/ui/storage.ts:124`), so a difficulty change cannot reuse warp.
- Precedent: T14 (`plans/T14-crt.md`) was the same shape, a feature whose code is in other tasks' paths. This plan owns
  itself, and the code goes through each owner's plan as a lettered amendment (**DF**).

## 3. Scope

The code goes through these plans, each with an amendment DF entry (Progress, Decision log, revision note, `updated`):

| Owner | Paths | Change |
|---|---|---|
| T00 | `src/contracts/index.ts`, `src/testing/**` | Additive: `Difficulty`, `DIFFICULTY_SPEC`, `WorldOptions.difficulty?`, `SimState.difficulty`, `Sim.setDifficulty`, `UiCommands.setDifficulty`, fakes |
| T01 | `src/world/items.ts`, `src/world/lanes.ts`, `src/world/index.ts`, `tests/unit/world/**` | Lane amplitude and height bands per difficulty; hazard counts for EASY; hazard clearance for HARD's wider lane |
| T02 | `src/sim/**`, `tests/unit/sim/**` | Boost top speed, play-window ceiling and autopilot grid per difficulty; `setDifficulty` rebuilds item rows |
| T05 | `src/render/props/items.ts`, tests | Fence posts and beams reach HARD's ceiling without changing NORMAL's mesh |
| T08 | `src/ui/**`, `tests/unit/ui/**`, `tests/visual/ui.spec.ts` | DIFFICULTY row on the title; stored setting; bests per difficulty |
| T10 | `src/app/**`, `tests/e2e/**`, `tests/unit/app/**` | World per difficulty behind one `WorldSource`; layer rebuild on change; HARD camera follow; `?difficulty=` |
| Operator | `architecture.md` §7.1, §7.2, §12, §13 | The rules table, the start-screen paragraph, a T15 row and a decision-log row |

Not touched: T03 terrain, T04 sky, T06 post (speed lines already clamp), T07 audio (wind already clamps), T09 harness, T11's
tables. The cosmetic boost effects saturate at 150: HARD's extra speed shows as motion, not as a wider FOV. That is a
tuning choice for later, not part of this plan.

Non-goals: changing a difficulty mid-run, per-difficulty score multipliers or objectives, a fourth level, gamepad.

## 4. Interfaces

Additive to `src/contracts/index.ts`, filed as a contract change request in section 12 below:

```ts
export const Difficulty = { EASY: 0, NORMAL: 1, HARD: 2 } as const;
export type Difficulty = (typeof Difficulty)[keyof typeof Difficulty];
/** boostSpeed replaces SPEED_MAX as the boost target; yMax replaces PLAY_Y_MAX as the ship's ceiling. NORMAL is exactly today's. */
export const DIFFICULTY_SPEC: readonly { readonly boostSpeed: number; readonly yMax: number }[] = [
  { boostSpeed: 150, yMax: 14 },     // EASY
  { boostSpeed: 150, yMax: 14 },     // NORMAL
  { boostSpeed: 187.5, yMax: 20 },   // HARD
];
export interface WorldOptions { seed: number; periodChunks: number; difficulty?: Difficulty }   // omitted = NORMAL
// SimState gains: difficulty: Difficulty
// Sim gains: setDifficulty(d): from DEMO only, otherwise a silent no-op. Rebuilds its item rows, emits no event,
//   leaves tick, mode, score and warpSerial alone. The caller has already pointed the world at d.
// UiCommands gains: setDifficulty(d). Ui.mount calls it at once with the stored choice.
```

`SPEED_MAX` and `PLAY_Y_MAX` stay, unchanged, as NORMAL's values and as the cosmetic normalisers. The `ControlFrame` comment's
absolute map reads the difficulty's `yMax` in place of `PLAY_Y_MAX`; for EASY and NORMAL that is the same number.

## 5. Plan of work

Each milestone is checked on its own before the next starts.

**M1, contracts (T00).** Add the section 4 surface and update the fakes. Proof: `npm run typecheck`; `npm run check` unchanged
otherwise.

**M2, world (T01).** One table in `lanes.ts` and `items.ts`, indexed by difficulty, with NORMAL's row holding today's constants:

| | EASY | NORMAL | HARD |
|---|---|---|---|
| Lane amplitude, u | 16 | 26 | 34 |
| Low band, u | [9, 10) | [8, 10) | [8, 10) |
| High band, u | [10.5, 11.5) | [11, 13) | [15, 18) |
| Height step between rings, u | 0.5 to 2.5 | 1 to 5 | 5 to 10 |
| Largest sideways step between rings, u | about 15 | about 25 | about 33 |
| Spike, fence, drone, traffic counts | x 0.5 | x 1 | x 1 |

HARD's hazard rules are widened so the straight line between lane nodes still misses every hazard. Spikes and drones fall back
to the inner side when the outer side has no room. The fence gap's centre limit rises to 34. The fence is the HARD record's
`radius` span, unchanged. The 5.8 solvability property test runs on all three difficulties.
Proof: NORMAL's world golden hashes unchanged; new goldens for EASY and HARD; the property test passes on all three; a
negative control (HARD's lane with NORMAL's clearance rules) fails it.

**M3, sim (T02).** `rules.ts` reads `DIFFICULTY_SPEC[state.difficulty].boostSpeed`. `sim.ts` and `autopilot.ts` read `yMax`.
`setDifficulty` swaps both and rebuilds the item ring. Proof: the fuzz invariants on all three difficulties; NORMAL's step
hashes unchanged; HARD's boost settles at 187.5 within the existing acceleration; the autopilot threads at least as large a
share of HARD's gates over 50 zones as it does NORMAL's, or the shortfall is reported.

**M4, fence height (T05).** The fence meshes reach `yMax + 1` of the difficulty in force, by a uniform on the existing material,
so NORMAL's mesh, programs and draws are unchanged. Proof: props visual spec unchanged on NORMAL; a HARD screenshot shows posts
above a ship at y 20.

**M5, app (T10).** A `WorldSource` that forwards to one world per difficulty, built on first use. `setDifficulty` points it at
the new world, calls `sim.setDifficulty`, then rebuilds every layer the way a warp does, without touching `warpSerial`.
`?difficulty=easy|normal|hard` forces it, as `?crt` does. Under HARD the chase camera follows ship y harder, starting at 0.45,
so the ship at y 20 stays inside the frame. Proof: an e2e that switches EASY, HARD, NORMAL on the title and reads 0
`linkProgram` calls and 0 console errors; a HARD screenshot at y 20 with the whole ship in frame.

**M6, UI (T08).** The DIFFICULTY row on the title, laid out in the existing three-over-two grid, which becomes three over three
(and one column at 560 px or less). Bests stored as `mv.bests.v1` for NORMAL, which keeps today's records, and
`mv.bests.easy.v1` and `mv.bests.hard.v1`. The title shows the bests of the difficulty selected. Proof: the ui visual spec at
the three widths; a unit test that an old `mv.bests.v1` reads back as NORMAL's.

**M7, whole repo and look.** `npm run check`, `npm run test:smoke`, `npm run test:art` on NORMAL (unchanged) and on HARD
(measured and reported, not gated: a higher camera re-opens T11's far-terrain sparkle, S1far, which DI-118 lowered by keeping
the camera low).

## 6. Concrete steps

```powershell
cd C:\highsierralabs\Midnight_Vector
git status --short --branch
npm run plans:check
npm run check:task -- T01      # after M2; T02 after M3, and so on
npm run check
npm run test:smoke
npm run build; $env:TERRAIN_PORT = '5173'; $env:__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS = '<tailnet host name>,<machine name>'; npx vite preview --port 5173 --strictPort
```

The last line serves the build over the tailnet for the operator's play-test. It blocks, so run it in the background.

## 7. Validation and acceptance

1. `npm run check` exits 0, with NORMAL's goldens, hashes and reference images untouched (`git diff --stat tests` shows only
   additions).
2. World: the solvability property passes for EASY, NORMAL and HARD over 1,000 node intervals at three seeds; its negative
   control fails.
3. Sim: fuzz invariants (`speed >= 45`, travel strictly rising, `dt` unscaled) on all three; HARD top speed 187.5 +/- 0.01.
4. Counts over zones 12 to 62 at seed 155: EASY's hazards are 0.45 to 0.55 of NORMAL's; the mean sideways step between rings
   is less than NORMAL's on EASY and more on HARD, as is the mean height step.
5. Title: switching difficulty links no program, logs no error, and redraws the road for the new rings within one frame.
6. Screenshots viewed by the executor: the title with the new row at 1920, 640 and 400 px; HARD with the ship at y 20 in
   chase, cockpit and nose.
7. Bests: a NORMAL run raises only NORMAL's bests; a pre-T15 `mv.bests.v1` is NORMAL's.

**Human checks.** H-DF1: EASY feels easier and still fun. H-DF2: HARD's ring swings are hard but fair, at cruise and on boost.
H-DF3: HARD's boost at 187.5 feels right, or names a new number. H-DF4: HARD plays on the operator's Pixel phone without
hitches.

## 8. Idempotence and recovery

No step deletes anything. Every change is additive behind the difficulty switch, so reverting one owner's amendment leaves the
others compiling against the contract. Before commit, `git stash` or `git diff > ..\t15.patch` keeps the work; NORMAL's
unchanged goldens are the check that nothing leaked.

## 9. Progress

- [x] 2026-12-02T00:00Z Draft written from the operator's request and three answers (start screen only, bests per
  difficulty, raise the ceiling for HARD). No code yet.
- [x] 2026-12-02T01:00Z Approved: the operator, verbatim, "Ratified as recommended. Go." Status `in-progress`.
  `architecture.md` gained the T15 rows in §12 and §13 and the §7.1 and §7.2 text; `plans:check` 0 problems.
- [x] M1, contracts (T00 amendment DF): CR-DF1 as section 4, plus `DIFFICULTY_COUNT`, `DIFFICULTY_NAMES` and
  `FrameView.difficulty?`; mirrored in §8.1, `contracts:check` PASS. `SimState` did not gain `difficulty`: the app's
  view carries it (decision DF-6).
- [x] M2, world (T01 amendment DF): `LANE_SPEC`, `ITEM_DIFFICULTY`, the spike inner-side rule, `createWorld`'s option.
  NORMAL's `ITEM_GOLDEN` unchanged; EASY and HARD goldens `[74352070, 3375661718]`.
- [x] M3, sim (T02 amendment DF): boost to `boostSpeed`, the ceiling `yMax`, `setDifficulty`. `GOLDEN` unchanged.
- [x] M4, fence (T05 amendment DF): `uFenceScale`, exactly 1 on NORMAL.
- [x] M5, app (T10 amendment DF): `worlds.ts`, `setDifficulty` and `rebuildPending`, `?difficulty`, `FOLLOW_Y_HIGH`
  .55 (measured, not the planned .45).
- [x] M6, UI (T08 amendment DF): the DIFFICULTY row, three over three; labels over buttons up to 840 px; bests per
  difficulty. README paragraph (T12 amendment DF).
- [x] 2026-12-02T23:30Z M7 and acceptance, below. Status `done`; the four human checks stay open. Not committed.

## 10. Surprises and discoveries

- A gate is threaded anywhere within 8 u of its centre, so today's 1 to 5 u height steps barely change what the player must
  do. Height separation only bites once a step is a large share of 8 u, which is why HARD needed the ceiling raised.
- All four cosmetic readers of `SPEED_MAX` clamp, so HARD's boost cannot overflow them [O: source read].
- The plan's camera gain was wrong: at .45 the ship's top at y 20 projects to NDC 1.02, out of frame; .55 gives .82
  [O: `tests/unit/app/difficulty.test.ts`, the real ship body pitched +-.22].
- "Three over three" did not fit as drawn: from 661 to 820 px MUSIC's words ran 4 to 10 px past their buttons. Stacking
  labels to 900 px fixed that but lifted LAUNCH 21 px at 844 x 390, onto the edge of the phone tap point (422, 226) the
  e2e rows press. 840 px fixes the words and keeps LAUNCH where it was [O: `ui.spec.ts` MS-A6, MS-A7].
- Forcing NORMAL under `?harness`, copied from `?crt`, would have stopped an e2e row pressing the real row, and buys
  nothing: a fresh browser store is NORMAL already. Dropped (DF-7).
- HARD's raised camera raises far-terrain sparkle, the thing DI-118 lowered: S1far, cruise with props hidden, 0.11 to
  6.04% on NORMAL at the art pose (ship y 10.13) against 1.13 to 11.25% on HARD with the ship at y 17.38, worst in Cyber
  Canyon, over NORMAL's 7% gate there and at it on the Boulevard [O: `tests/art/difficulty.spec.ts`]. Reported, not gated.
- The fence screenshot looked short at first; measured through the live camera, its top is at 21 (uniform 1.4, NDC
  .163, where the picture shows it). A ship at 20 looks higher only because it is 14 u from the camera and the fence 44.6.

## 11. Decision log

| Decision | Rationale | Date | Author |
|---|---|---|---|
| Start screen only, locked at LAUNCH | Difficulty moves rings and hazards; changing it under a live run would rebuild the road in front of the player | 2026-12-02 | Operator |
| Bests per difficulty, today's become NORMAL's | An EASY run should not beat a HARD record | 2026-12-02 | Operator |
| HARD raises the ceiling to 20 | Height separation inside 14 cannot exceed a radius-8 gate's tolerance by much | 2026-12-02 | Operator |
| No reuse of `warpSerial` for the rebuild | A warp disqualifies bests (`storage.ts:124`) | 2026-12-02 | T15 |
| Cosmetic boost effects saturate at 150 | Keeps T06 and T07 untouched; revisit after H-DF3 | 2026-12-02 | T15 |
| DF-6: the difficulty lives in the app's view and `FrameView.difficulty?`, not `SimState` | No `SimState` literal in any fixture changes; the sim needs only its boost speed and ceiling | 2026-12-02 | T15 |
| DF-7: no `?difficulty` force under `?harness` | See section 10 | 2026-12-02 | T15 |
| DF-8: `FOLLOW_Y_HIGH` .55, labels stacked to 840 px | Measured; see section 10 | 2026-12-02 | T15 |
| DF-9: expected-value edits in existing tests, no threshold moved | The new row, field and method: `gates.test.ts` (16 rows), `motion.test.ts`'s key list, `params.test.ts`, `storage.test.ts`, `ui.spec.ts` (listed in T08's E9). Acceptance item 1 said tests would show only additions; that was wrong for these | 2026-12-02 | T15 |
| DF-10: HARD's boost 225, 50% over NORMAL | The operator, after playing 187.5 (H-DF3 answered with a new number). At 225 the gap between rings is .85 s, in which the ship can move 51 u sideways and 20 u in height, against HARD's largest steps of about 34 and 10 u; the real-world autopilot threads 100% of 319 HARD gates and hits .18% of hazards | 2026-12-02 | Operator, T15 |

## 12. Contract change requests

CR-DF1, approved 2026-12-02 with the plan and applied as T00 amendment DF. Additive only; `SPEED_MAX`, `PLAY_Y_MAX` and
every existing member keep their values and meaning for NORMAL.

## 13. Outcomes and retrospective

Result against section 1: the title has a DIFFICULTY row, remembered and fixed at LAUNCH, and each difficulty has its own
bests, NORMAL keeping the old ones. NORMAL is the game as before: world `ITEM_GOLDEN`, sim `GOLDEN`, the props, views,
UI and e2e suites all pass with no threshold or reference moved. EASY has 45 to 55% of NORMAL's hazards and gentler rings
(sideways reach 16, height steps 0.5 to 2.5 u). HARD swings rings to 34 sideways with height steps of 5 to 10 u, a ceiling
of 20 and boost at 187.5. The straight path between gates threads every gate and hits nothing on all three, and the DEMO
autopilot threads 100% of gates on the real EASY (279) and HARD (301) worlds.

Evidence, all on this machine, 2026-12-02:
- `npm run check`: exit 0, 129 files, 2202 passed, 2 skipped. `plans:check` 0 problems; `contracts:check` PASS.
- `tests/visual/ui.spec.ts` and `tests/e2e/difficulty.spec.ts` on `gpu`: 423 passed. `npm run test:smoke`: 69 passed,
  9 skipped. `tests/visual/props.spec.ts` and `tests/views`: 62 passed, 4 skipped. `tests/art/difficulty.spec.ts`: passed,
  numbers in section 10. The `software` project skips every row of the two UI files (423 skipped): nothing ran there.
- Screenshots viewed: the title at 1920 x 1080 (NORMAL and HARD pressed), 640 x 700 and 400 x 820; HARD at y 20 in chase,
  cockpit and nose; HARD at the floor; HARD's fence with the ship at 20; EASY in chase.

Not verified: whether any of it is fun or fair (H-DF1 to H-DF3); a phone or tablet (H-DF4); `test:forever`, `test:perf`,
the whole `test:art` and `test:software` suites; seeds other than 1985 and 155 for the world rows (acceptance item 2 named
three seeds; the rows ran one seed over 12,000 chunks per difficulty); HARD's frame time; Safari.

Human checks, open: H-DF1 EASY easier and still fun. H-DF2 HARD's swings hard but fair. H-DF3 the boost at 187.5, or a
new number (`DIFFICULTY_SPEC[2].boostSpeed`). H-DF4 HARD on the Pixel. Plus HARD's far sparkle in Cyber Canyon
(`plans/RECONCILIATION.md`, DI-131).

Lessons: two numbers in the draft (.45, three over three as drawn) were guesses and both failed their first measurement;
the existing layout and framing tests caught each one.

## 14. Revision notes

- 2026-12-02T01:00Z Approved by the operator; status `in-progress`.
- 2026-12-02T23:30Z Closed, status `done`: sections 9 to 13 written from the run; DF-6 to DF-9 recorded; T11 and T12 joined the
  owners (a report-only art row, a README paragraph). Not committed.
- 2026-12-03T00:30Z HARD's boost retuned from 187.5 to 225 on the operator's word (DF-10). Sections 1, 4 and 7 keep 187.5 as the planned value; `src/contracts/index.ts` is the current one. Not committed.

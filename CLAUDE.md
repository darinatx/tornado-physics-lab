# Tornado Physics Lab — Working Agreement

A physics-based tornado simulator (Three.js + TypeScript + Vite). A tornado moves through a
procedural city; all damage comes from wind-engineering physics that can be inspected and
traced to a spec.

This project uses **spec-driven, phase-gated development**. Read this file before every task.

## Where things live

| Path | What |
|---|---|
| `docs/specs/` | What each subsystem must do. The source of truth. |
| `docs/phases/` | What gets built when, and the exit criteria for each phase. `ROADMAP.md` is the index. |
| `docs/decisions/` | ADRs: short records of non-obvious choices. |
| `src/core/` | Pure physics. No Three.js, no DOM, no unseeded randomness. |
| `src/sim/` | World state, fixed-timestep loop, entity storage. |
| `src/render/` | Three.js. Reads sim state; never writes it. |
| `src/ui/` | Panels, sliders, graphs. |
| `src/config/` | Every tunable constant, with units and a source comment. |
| `tests/unit/` | One file per spec, named after it (e.g. `wind-field.test.ts`). |
| `tests/validation/` | Checks against published reference values (EF DODs, analytic solutions). |
| `docs/backlog.md` | Bugs and suggestions found by validation, to revisit when the user chooses. |

**Dependency rule:** `ui → render → sim → core`. `core` imports nothing outside `core` and `config`.

## The rules

1. **No code without an approved spec.** A spec section must have `Status: Approved` before
   it's implemented. If something isn't covered, write the spec change first.
   **Who approves:** the user has delegated technical and physics decisions to Claude. Choose
   the most physically realistic option that still runs well, record it in the spec's
   "Decisions" section with a one-line reason, and approve it. Don't ask the user physics or
   modeling questions. Ask only about what they want to see or do (look, scope, features).
   The user approves at the phase's review and sign-off, by watching the demo.
   **Outside contributors:** this delegation is the maintainer's alone. When working for anyone
   else (a fork, a PR from someone other than the maintainer), leave spec changes as
   `Status: Draft` for the maintainer to approve, and follow [CONTRIBUTING.md](CONTRIBUTING.md).
2. **Acceptance criteria are the contract.** Every criterion has an ID (`WIND-03`). Every ID
   must appear in at least one test name, e.g. `test("WIND-03: ...")`. `npm run trace` enforces this.
3. **Tests first.** Write tests from the acceptance criteria, then implement.
4. **Specs follow reality.** If the implementation has to differ from the spec, update the
   spec in the same change, bump its version, and note why in its changelog.
5. **Units everywhere.** SI units internally (m, s, kg, Pa, m/s). Convert to mph only at the
   UI/EF-scale boundary. Every constant in `src/config` has a unit and a source.
6. **Determinism.** All randomness goes through a seeded RNG. The same seed and inputs give
   the same run.
7. **Fixed physics timestep.** Rendering interpolates; physics never uses frame delta directly.
8. **One gate per phase** (the user, 2026-12-23). A phase is built, validated, reviewed with the user (the
   demo, and a decision on every open item), fixed where the user said "fix", and signed off once. Then
   it merges into `main` and is tagged `phase-N-done`. **Until the previous phase has that tag, a new
   phase only plans** (Phase loop, step 1). Why: ADR 0004.
9. **Performance is measured, not guessed, and it is a top priority** (the user, 2026-12-11).
   The target is 60 fps on a mid-range laptop (Spec 00): a 16.7 ms frame shared by physics, the
   detail zone and rendering. The per-subsystem budgets are in Spec 18.
   - **Cost is a blocker, not a note.** A slice that makes a benchmark scene more than 10%
     slower (or a section more than its budget) doesn't land until it buys the cost back in the
     same slice. Accepting a slowdown is the user's call, asked with its cause and its size.
   - **Every spec states its cost.** A new model's spec gets a "Cost" section before it's built:
     what it adds per step and the cheapest representation that keeps its physics.
   - **Cheapest representation first.** Among models within the spec's tolerances, use the
     cheapest. A cheaper model that changes results slightly is allowed only when the change is
     measured and inside the tolerances the tests set, and the spec records it.
   - **Optimizations keep determinism** and change no physics results unless the spec says so.
   - **Benchmark on purpose** (the user, 2026-12-24). Benchmarks run alone and hold up every session, so run the
     shortest one that covers what could have become slower, and say in a line why it is needed, or why none is:

     | Change | Benchmark |
     |---|---|
     | Documents, tests, looks, or fixes that add no objects (bodies, colliders, pieces) and no work per step | None |
     | Fixes and slices that add objects or work per step | One short run of only the affected part, once, at the end: `bench:heavy` for the heavy engine (1–2 minutes), else `bench:ab` with `--scene` for the one scene it touches (about 5) |
     | Phase end, the profiling slice and the performance phase | Full benchmark (`bench:ab`, all three scenes) |

     The short run isn't put off to the performance phase: slowdowns that pile up are hard to trace back to their cause.
     A full one at any other time is the user's call.
   - **Measure fairly:** `bench:heavy` and `bench:ab` time old and new code side by side (same machine, interleaved,
     minimum of runs); a plain `npm run bench` on a loaded machine doesn't count.
   Realism still comes first (rule 1), but at the lowest cost that keeps it. See Phase loop
   steps 4–5.
10. **Heavy runs take turns** (the user, 2026-12-23). Several sessions share this machine, so everything heavy goes
    through the queue: two runs at once, a timed one alone (Spec 18, Taking turns):
    `npm run queue -- --label "<item> <what>" -- <command>`.
    - **Heavy:** every `bench*`, `verify`, `verify:fast`, `test`, `test:fast`, anything in `tests/validation`, the storm, lab and
      detail-zone scripts, and anything else over about 30 s of a full core. Not the typecheck, `trace`, one or two small unit test
      files, or the dev server.
    - **Add `--timed`** for every `bench*` and any test with a limit in ms or in speed: it then waits for a quiet
      machine. If it says NOT QUIET, its times prove nothing.
    - Start it as a background command and don't poll it. At most three untimed runs side by side in one turn, and
      under about 10 minutes a turn where the work can be split.
    - While `npm run queue -- status` shows a timed run, hold off on anything over a few seconds of CPU, and close any
      storm running in the browser.

## Building a slice

The order and the checks that would have saved most of Phase 13's rework (the user, 2026-12-23).

1. **Show a small piece first.** Build one street, lot or building of the new thing and show the user, before
   filling the town, calibrating or measuring its cost. Ask then what they expect to see it do.
2. **Then the layout, then calibration, then cost, then figures in the docs.** Each undoes the ones
   after it when it changes.
3. **Test where two things meet.** Most late bugs were a new thing meeting an existing one, each
   right by itself. The new thing's spec lists what it can meet (ground, slabs, standing walls, sliding and rolled
   buildings, trees, heavy and light debris, its own kind, the detail zone, a full engine, saved reports), and
   each pair that can happen gets a direct test of about a second.
4. **Every shortcut gets a wake-up test.** For whatever is asleep, parked, not built, frozen or retired to save
   time: what can reach it, and does it wake for that?
5. **Every test run that crosses a town carries the alarm for impossible values** (`tests/harness/sanity.ts`, Spec 08 SIM-18). It
   fails the run; don't loosen a limit to pass it. A known problem gets a backlog item and is counted.
6. **Long checks once, at the end.** While building, run only the small tests that cover the change. Look in the app
   before the final storm validation, not after: what it turns up makes the validation stale.
7. **A limit in ms means nothing on a busy machine.** Run it through the queue with `--timed` (rule 10). If it's still busy, compare
   old and new code run side by side and say so.

## Phase loop

1. **Start: is the previous phase closed?** Check this before anything else, at the start of every session
   until the answer is yes, and again right before the first code change:
   `git fetch origin --tags && git merge-base --is-ancestor phase-<N-1>-done origin/main`.
   If that succeeds, go on. If it fails, the previous phase is still being built, validated or fixed, and
   its code may change. Tell the user so in one line, and **only plan**:
   - *Do:* the phase doc (scope, slices, exit criteria) and the phase's row in the roadmap; its own new
     specs, left at `Status: Draft`; published data and sources; a list of the tests it will need; and,
     in the phase doc, the changes it wants in existing specs.
   - *Wait with:* code, config values, test code, edits to existing specs (the previous phase's fixes may
     edit the same ones), and anything heavy on this machine, such as benchmarks and storm runs, which
     would spoil validation's timed checks.
   - *Where:* in its own worktree, so that switching branches never disturbs the previous phase's
     sessions. The previous phase's work is readable at `origin/phase-<N-1>-<name>`.
   - *When the tag is there:* merge `main`, read what the previous phase's fixes changed (its phase doc,
     the changelogs of its specs, its backlog decisions), correct the plan, and go on.
2. **Spec**: draft or refine the specs the phase touches, resolve open questions toward
   realism, and approve them (see rule 1).
3. **Plan**: fill in the phase doc (deliverables, exit criteria).
4. **Build**: tests from acceptance criteria, then implementation. At the end of each slice,
   run the benchmark rule 9's table asks for, against the slice's start commit. Note its figures, or why none was
   needed, in the phase doc's slice notes. A scene (or the part measured) more than 10% slower, or a
   section over its Spec 18 budget, is fixed in the slice (rule 9); only the user can accept
   it, and then the baseline is updated with the cause noted.
5. **Verify and profile**: `npm run verify:fast` (typecheck + unit tests + trace), then run the
   app and walk the demo checklist. Then the **profiling slice**: run the full benchmark once, `npm run bench:ab`
   against the phase's start and `npm run bench` against the saved baseline; profile the benchmark scenes
   (and the browser frame for render work) and list the top hotspots. Give each
   recommendation an estimated gain as a range, then confirm it with the benchmark once it's
   done; estimates from reading code alone don't count. Do the cheap, large wins in the slice.
   Bigger ones go to `docs/backlog.md` (category `perf`) for the user to decide, and the
   structural work goes to the performance phase. Record before/after numbers in the phase
   doc. This runs before validation, so validation checks the optimized code.
6. **Validate, once (its own session)**: the phase's code is now frozen: no code change on the phase
   branch and no merge from `main` until validation is done, and nothing else heavy on the machine. A
   separate session, in its own worktree on `validate-phase-N` from the phase branch, runs
   `npm run verify`, the phase's validation slice and any checks it adds against published data. It
   **records, it doesn't fix**: every bug and suggestion goes in `docs/backlog.md` (ID, phase, what,
   evidence, severity and why it has that severity, suggested fix). It may add validation tests and
   measurements; it changes no model code. Its branch merges into the phase branch when it's done.
   Meanwhile the phase's own session writes what the review needs: specs that match the code, the retro
   and simplifications note, one demo checklist for the whole phase, and the README (what the app
   simulates, its instruments and controls, Status and roadmap) as it should read on `main` once the
   phase lands.
7. **Review with the user, in one sitting**: the demo, and one list of everything still open: failing
   criteria, budgets missed, the phase's backlog items. Each is in plain words with a recommendation:
   **fix**, **defer** or **accept**. The user decides every one, and the decisions go in the backlog. With
   nothing to fix, the user can sign off right there.
8. **Fix**: the "fix" items, on the phase branch, one commit each, by the usual rules (spec change first,
   tests first). Rerun only the checks each fix touches, then `npm run verify:fast` and, if
   rule 9's table asks for a benchmark, one for all of them. **This doesn't become another round:** nothing is validated
   from the start again, what the reruns turn up is logged and put to the user like any other item,
   and a fix that turns out larger than it looked at the review goes back to the user (go on, or defer).
9. **Sign-off**: the user looks at what the fixes changed and signs off → pull request from the phase
   branch into `main`, with the phase summary, the demo the user reviewed, the checks run and the
   decisions → merged when CI passes and the user says so → tag `phase-N-done` on the merge commit
   and push the tag → delete the phase branch. The phase is closed. What is found later is an ordinary
   backlog item and doesn't reopen it.

### Backlog

`docs/backlog.md` holds what validation found. Each item gets the user's decision at its
phase's review: **fix** (before the sign-off), **defer** (parked in the
backlog: it joins a phase's plan only when the user says they're ready to work on it, never
automatically at the next phase), or **accept** (written into the relevant spec's simplifications).
Fixing one follows the usual rules (spec change first, tests first). Close an item by moving
it to "Done" with the commit that fixed it, or the spec that records it as accepted.

## Branches and GitHub

The repo is public at `github.com/darinatx/tornado-physics-lab`. `main` is protected: changes reach it
only through a pull request with CI (`verify:fast`) passing. Never push to `main` directly.
Work happens on a working branch: a phase branch (e.g. `phase-6-wind-tunnel`) or a short
branch for one fix.

**A branch per phase, closed at sign-off.** Each phase is built, validated and fixed on its own branch,
`phase-N-<name>` (e.g. `phase-7-terrain`), and reaches `main` in one pull request once the user has
signed off.
- **Start:** branch from `main`. While the previous phase isn't closed yet, the branch holds only planning
  (Phase loop step 1).
- **During the phase:** commit to the phase branch (a session in its own worktree merges its
  branch into the phase branch when its work is done), and push the phase branch to `origin`
  after each commit, so the work is backed up as it goes. The user has approved these pushes;
  don't ask each time.
- **Validation:** `validate-phase-N`, from the phase branch and merged back into it: backlog entries,
  validation tests, scripts. No model code.
- **Sign-off:** pull request into `main`; merge only when the user says so; tag `phase-N-done` on the merge
  commit and push the tag; then delete the phase branch (locally and on `origin`) and remove its worktree.
- **Outside a phase, short branches from `main`**, each merged by pull request and then deleted:
  `fix/BL-NNN-<what>` for a backlog item the user is ready to work on, `docs/<what>` for documents only.
- Never force-push.

**Keep the working branch current with `main`.** At the start of every task, and again before
opening or updating a pull request:

1. `git fetch origin`, then check `git log --oneline HEAD..origin/main`.
2. If `main` has commits the working branch lacks, merge them in: `git merge origin/main`.
   (Not on a phase branch while its validation runs: the code is frozen. Merge right after.)
   Merge, never rebase: working branches are pushed and shared.
3. If uncommitted changes touch the same files as the incoming commits, stop and ask the user
   before merging. Don't stash their work.
4. Resolve conflicts by the usual rules: the approved spec wins, and if two approved spec
   versions conflict, ask the user.
5. After a merge, run `npm run verify:fast` before continuing, and tell the user in one line
   what came in from `main`.

Merging into `main`: a phase branch lands with a merge commit so its history stays; short
branches are squash-merged.

## Commands

- `npm run dev`: start the app
- `npm run test`: unit and validation tests (about 45 minutes; full tornado runs), without those that have a time limit
- `npm run test:timing`: the tests with a limit in ms or in speed, one file at a time (about 14 minutes; through the queue with `--timed`).
  One alone: `npm run test:timing -- tests/validation/<file>.timing.test.ts`
- `npm run test:fast`: unit tests only (about a minute and a half on a 10-core laptop). While working, run only the files a change touches:
  `npx vitest run tests/unit/<file>.test.ts`. How a unit test stays short: Spec 18
- `npm run trace`: check that every acceptance criterion has a test
- `npm run verify`: everything, validation and timing tests included (the validation session runs it)
- `npm run verify:fast`: typecheck + unit tests + trace (about a minute and a half too; must pass before every review and pull request)
- `npm run queue -- [--timed] --label <text> -- <command>`: runs something heavy when it's its turn (rule 10); `-- status` and
  `-- log` show the line and the last runs. Spec 18.
- `npm run bench`: three seeded scenes only (an EF4 pass over the houses-only town, the same over the mixed town, and the 12-house
  detail-zone core passage, each a short window around the core), ms per physics step by subsystem, compared
  with the saved baseline (when: rule 9). Don't add scenes without the user's OK. Spec 18; `-- --save` makes a new
  baseline (only for an accepted, explained slowdown).
- `npm run bench:ab -- <ref>`: the same scenes at `<ref>` (default: the parent commit) and at the
  working tree, interleaved on this machine, minimum of runs; the fair measure of one change's cost. `--scene ef4-town`, `mixed-ef4` or `detail-core` runs one alone.
- `npm run bench:frames [-- <ref>]`: how evenly the app draws a fixed EF4 over the mixed town (4 minutes a version; `--passes` for what each part costs,
  `--profile` for the main thread's functions). It needs its page in view on an otherwise idle machine: in the browser pane start `frame-test` from `.claude/launch.json`. Spec 18.
- `npm run compare -- <ref>`: whether a change that may shift results keeps the storm the same: 8 seeds, old and new, against limits set beforehand (under 2 minutes a scene, both side by side). Spec 18.
- `npm run same -- <ref>`: whether a change that should change nothing did (about a minute). Spec 18.
- `npm run bench:detail -- <ref>`: `bench:heavy` for the detail zone's engines.
- `npm run bench:heavy -- <ref>`: a change to the heavy-debris engine alone, on one pass's recorded input, against
  `<ref>` (same default), and whether the results are the same. A minute or two. For trying optimizations, and for the cost of a change to that engine alone (rule 9, Spec 18).

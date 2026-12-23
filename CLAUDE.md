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
   The user approves at phase gates by watching the demo.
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
8. **Phase gates, in two steps.** **Preliminary sign-off** lets phase N+1 start: every
   preliminary exit criterion checked, the user signs off, tag `phase-N-prelim`, and the phase
   branch merges into `main` and closes. **Final
   sign-off** closes phase N: its validation has run and every backlog item from it has a
   decision from the user (fix, defer, or accept as a documented limitation), with the "fix"
   items fixed (each on its own short branch); tag `phase-N-done` on `main`. See Phase loop.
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
   - **Measure fairly:** `npm run bench:ab` (same machine, interleaved, minimum of runs) for a
     slice's cost; a plain `npm run bench` on a loaded machine doesn't count.
   Realism still comes first (rule 1), but at the lowest cost that keeps it. See Phase loop
   steps 3–4.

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
7. **A limit in ms means nothing on a busy machine.** Check the load first. If it's busy, compare old and
   new code run side by side and say so.

## Phase loop

1. **Spec**: draft or refine the specs the phase touches, resolve open questions toward
   realism, and approve them (see rule 1).
2. **Plan**: fill in the phase doc (deliverables, exit criteria).
3. **Build**: tests from acceptance criteria, then implementation. At the end of each slice,
   run `npm run bench:ab` against the slice's start commit and `npm run bench` against the saved
   baseline. Note both in the phase doc's slice notes. A scene more than 10% slower, or a
   section over its Spec 18 budget, is fixed in the slice (rule 9); only the user can accept
   it, and then the baseline is updated with the cause noted.
4. **Verify and profile**: `npm run verify:fast` (typecheck + unit tests + trace), then run the
   app and walk the demo checklist. Then the **profiling slice**: profile the benchmark scenes
   (and the browser frame for render work) and list the top hotspots. Give each
   recommendation an estimated gain as a range, then confirm it with the benchmark once it's
   done; estimates from reading code alone don't count. Do the cheap, large wins in the slice.
   Bigger ones go to `docs/backlog.md` (category `perf`) for the user to decide, and the
   structural work goes to the performance phase. Record before/after numbers in the phase
   doc. This runs before the preliminary gate, so the separate validation session checks the
   optimized code.
5. **Preliminary gate**: update specs to match, write the retro and simplifications note,
   and update the README (what the app simulates, its instruments and controls, Status and
   roadmap) so it describes `main` once the phase lands →
   user watches the demo and gives preliminary sign-off → tag `phase-N-prelim` → pull request
   from the phase branch into `main`, merged when the user says so; the phase branch is then
   deleted. Unit tests and the trace must pass (`npm run verify:fast`); validation tests don't
   block (bugs are fixed along the way in the phase's slices). The next phase starts on a new
   branch from `main`.
6. **Validate (its own session, alongside the next phase)**: a separate session, on its own
   short branch from the `phase-N-prelim` tag (`validate-phase-N`), runs the phase's
   validation against exactly what was signed off: `npm run verify`, the validation tests, the phase's validation slice
   and any checks it adds against published data. It **records, it doesn't fix**: every bug
   and suggestion goes in `docs/backlog.md` (ID, phase, what, evidence, severity and why it has that severity, suggested
   fix). It may add validation tests and measurements; it changes no model code, so it can't
   collide with the next phase's work. Its branch merges into `main` by pull request when it's
   done.
   **Code changes while validation runs.** Before phase N+1 makes its first code change while
   phase N's validation session is still running (and again before any later change in a
   riskier category than the last one asked about), stop and ask the user how to handle the
   in-progress validation: **continue**, **pause** it until the change lands, or **let it finish
   its current check, then pause**. Name the files the change touches, say whether they're code
   the validation exercises, and give a recommendation:
   - *Nothing validation exercises* (docs, specs, new tests, files the validation doesn't
     run): recommend **continue**.
   - *Low risk* (additive code behind a new option, UI/render-only changes, new modules not
     yet wired into the sim): recommend **continue**, and note any check that should be rerun
     later.
   - *Changes what validation measures* (`src/core`, `src/sim`, `src/config` values, or
     anything a validation test or script runs): recommend **pause** (or finish the current
     check, then pause), and say which checks to rerun once the change lands.
   If the validation session works in this same folder, edits reach it immediately, so weigh
   that in the recommendation; if it's in its own worktree, say its results will describe the
   old code. Don't ask when no validation session is running or the change touches no code.
7. **Final gate**: the user decides each open backlog item from the phase (fix, defer, or
   accept as a documented limitation in its spec); "fix" items are fixed (usual rules, each on
   its own short branch from `main`, merged by pull request), and any unfinished gate work
   gets its own branch the same way → final sign-off → tag `phase-N-done` on `main` → update
   the README's Status (phase N done) on a short `docs/` branch, merged by pull request.

### Backlog

`docs/backlog.md` holds what validation found. Each item gets the user's decision before its
phase's final gate: **fix** (before the final gate), **defer** (parked in the
backlog: it joins a phase's plan only when the user says they're ready to work on it, never
automatically at the next phase), or **accept** (written into the relevant spec's simplifications).
Fixing one follows the usual rules (spec change first, tests first). Close an item by moving
it to "Done" with the commit that fixed it, or the spec that records it as accepted.

## Branches and GitHub

The repo is public at `github.com/darinatx/tornado-physics-lab`. `main` is protected: changes reach it
only through a pull request with CI (`verify:fast`) passing. Never push to `main` directly.
Work happens on a working branch: a phase branch (e.g. `phase-6-wind-tunnel`) or a short
branch for one fix.

**A branch per phase, closed at preliminary sign-off.** Each phase is built on its own branch,
`phase-N-<name>` (e.g. `phase-7-terrain`), and reaches `main` in one pull request at its
preliminary sign-off. Work after that gets short branches.
- **Start:** branch from `main`. (The previous phase is already merged: it landed at its
  preliminary sign-off.)
- **During the phase:** commit to the phase branch (a session in its own worktree merges its
  branch into the phase branch when its work is done), and push the phase branch to `origin`
  after each commit, so the work is backed up as it goes. The user has approved these pushes;
  don't ask each time.
- **Preliminary sign-off:** tag `phase-N-prelim` on the phase branch and push the tag; open a
  pull request into `main` with the phase summary, the demo the user reviewed and the checks
  run. Merge only when the user says so; then delete the phase branch (locally and on
  `origin`) and remove its worktree.
- **After that, short branches from `main`**, each merged by pull request and then deleted:
  - `validate-phase-N`: phase N's validation (from the `phase-N-prelim` tag, so it measures
    what was signed off): backlog entries, validation tests, scripts. No model code.
  - `fix/BL-NNN-<what>`: one backlog item the user has decided to fix (or is ready to work on).
  - `phase-N-<what>`: gate work phase N still owes (e.g. Phase 6's benchmark slice).
- **Final gate:** once validation is merged, every backlog item is decided and the "fix" items
  are merged, tag `phase-N-done` on `main` and push the tag.
- Never force-push.

**Keep the working branch current with `main`.** At the start of every task, and again before
opening or updating a pull request:

1. `git fetch origin`, then check `git log --oneline HEAD..origin/main`.
2. If `main` has commits the working branch lacks, merge them in: `git merge origin/main`.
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
- `npm run test`: unit and validation tests (a few minutes; full tornado runs)
- `npm run test:fast`: unit tests only (seconds), for everyday work
- `npm run trace`: check that every acceptance criterion has a test
- `npm run verify`: everything, validation tests included (the validation session runs it)
- `npm run verify:fast`: typecheck + unit tests + trace (must pass at every gate)
- `npm run bench`: two seeded scenes only (an EF4 town pass and the 12-house detail-zone core
  passage, each a short window around the core), ms per physics step by subsystem, compared
  with the saved baseline (end of every slice). Don't add scenes without the user's OK. Spec 18; `-- --save` makes a new
  baseline (only for an accepted, explained slowdown).
- `npm run bench:ab -- <ref>`: the same scenes at `<ref>` (default: the parent commit) and at the
  working tree, interleaved on this machine, minimum of runs; the fair measure of one change's cost.
- `npm run bench:heavy -- <ref>`: a change to the heavy-debris engine alone, on one pass's recorded input, against
  `<ref>` (same default), and whether the results are the same. A minute or two. For trying optimizations; a slice's cost is still `bench:ab`'s (Spec 18).

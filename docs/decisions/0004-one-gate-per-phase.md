# ADR 0004 — One gate per phase, and the next phase only plans until it

Date: 2026-12-23
Status: Accepted (the user). In force from Phase 14; Phase 13 closes the old way.

## Context

Phases 6 to 13 had two sign-offs. The preliminary one merged the phase and let the next begin; validation ran beside
the next phase, and the final one came after the user had decided what it found. That was set up in Phase 6, where
validation had turned into open-ended fixing and held everything up.

It had its own costs:
- The user signed off before knowing what validation would find, and decided it afterwards. In Phase 12 that was seven more
  items.
- The next phase could change the code that was being validated. Each time it was about to, the user had to be asked whether
  to continue, pause or wait.
- Work on the same machine disturbs the timed checks.

## Decision

- One gate: build, validate, review with the user (the demo and every open item: fix, defer or accept), fix, sign off,
  merge, tag `phase-N-done`.
- Until that tag exists the next phase only plans. The tag is in the repository, so any session can check it without being told.
- Validation is one round. It records and doesn't fix; after the fixes only the checks they touch are run again, and a fix
  that turns out larger than expected goes back to the user. This is what keeps Phase 6's problem from returning.

## Consequences

- The next phase's code waits for validation (one and a half to two hours in Phase 12) and for the fixes the user
  chooses. Its plan, specs and sources can be written meanwhile.
- `main` only gets phases that have been validated.
- `phase-N-prelim` tags stay on Phases 6 to 13 as history.

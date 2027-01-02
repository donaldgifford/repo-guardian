---
id: DESIGN-0040
title: "Live conformance suite in the test org and a published compatibility matrix"
status: Draft
author: Donald Gifford
created: 2027-01-02
---

<!-- markdownlint-disable-file MD025 MD041 -->

# DESIGN-0040: Live conformance suite in the test org and a published compatibility matrix

<!--toc:start-->
<!-- markdownlint-capture -->
<!-- markdownlint-disable MD013 -->
- [Overview](#overview)
- [Goals and Non-Goals](#goals-and-non-goals)
  - [Goals](#goals)
  - [Non-Goals](#non-goals)
- [Background](#background)
- [Detailed Design](#detailed-design)
  - [Scenarios](#scenarios)
  - [Fixture repositories](#fixture-repositories)
  - [The CI canary](#the-ci-canary)
  - [The runner](#the-runner)
  - [The matrix](#the-matrix)
- [API / Interface Changes](#api--interface-changes)
- [Data Model](#data-model)
- [Testing Strategy](#testing-strategy)
- [Migration / Rollout Plan](#migration--rollout-plan)
- [Open Questions](#open-questions)
- [References](#references)
<!-- markdownlint-restore -->
<!--toc:end-->

<!--docz:overview:start-->
## Overview

A suite that runs repo-guardian against real repositories in the
`repo-guardian` test org, checks each control against a declared expected
outcome, and publishes the result as a compatibility matrix per release.
The same runs count the CI workflow runs repo-guardian's own writes start,
so a release that makes repositories burn CI minutes is caught before a
real org sees it.

<!--docz:overview:end-->

## Goals and Non-Goals

<!--docz:goals:start-->
### Goals

- Every control type, rule kind and apply mode has at least one scenario
  that ran against github.com, with the repo-guardian version and date
  recorded.
- The scenarios are data: a fixture state, a policy, the expected rule
  statuses and the expected writes. Adding a control means adding
  scenarios, not runner code.
- A generated `COMPATIBILITY.md` says, per release, which scenarios
  passed, failed or were not run.
- Each scenario records how many workflow runs repo-guardian's writes
  triggered in the fixture repository, by event, and fails when the count
  exceeds the scenario's budget.
- Fixture repositories are created and reset from the spec, so a run
  starts from a known state.

<!--docz:goals:end-->

<!--docz:non-goals:start-->
### Non-Goals

- A formal proof. The matrix says "this scenario produced this outcome on
  this version on this date against GitHub", which is a conformance
  record.
- Replacing the unit conformance suite (`control/controltest`) or the
  ghfake behaviour suite. Those stay the fast gate; this finds what a fake
  cannot, such as the `bypass_actors` question in INV-0027.
- Testing other people's repositories, GitHub Enterprise Server or org
  rulesets. The test org's plan has no org rulesets (INV-0022), so the
  inherited-ruleset path stays out until an org that has them exists.
- Load or scale testing.

<!--docz:non-goals:end-->

<!--docz:background:start-->
## Background

- The `repo-guardian` org exists (free plan, one public repository,
  `test`). The INV-0022 spikes ran there by hand in October 2026; IMPL-0028
  recorded a tool to provision and reset it as a follow-up.
- `examples/policy/homelab` (INV-0027) manages that org in `remediate`
  mode and assigns every built-in control type, `direct` and pull-request
  remediation, `replace`, `exclude` and two `repos` blocks. It is the
  policy the first scenarios run under.
- No homelab live check for the controls line is recorded as done
  (IMPL-0029 9.7 and 9.8, IMPL-0030 Phase 9).

What the code says about CI cost today, read on `main` at `4df720b8`. None
of it has been measured:

- The evaluator writes nothing, so a check alone cannot start a workflow.
- The remediator acts with an App installation token. Unlike
  `GITHUB_TOKEN`, events caused by an App token do start workflows.
- A commit to `repo-guardian/<slug>` starts `pull_request` (`opened`,
  `synchronize`) workflows, and `push` workflows with no branch filter.
- When a remediation run finds its branch behind the default branch it
  calls update-branch (`prRun.rebase`). That is a merge commit and one
  more `synchronize` run.
- The sticky comment is written without comparing it to what is there
  (`prRun.sticky`, `TODO(IMPL-0030 OQ9)`), so a repeated hold edits the
  comment again and starts any `issue_comment` workflow.
- The PR title and body are rewritten after each delta commit
  (`pull_request: edited`, a non-default trigger), labels are added when
  the PR opens (`labeled`), and direct label writes raise `label` events.

<!--docz:background:end-->

<!--docz:detailed-design:start-->
## Detailed Design

### Scenarios

One scenario is one fixture repository and one expectation:

```yaml
id: codeowners-missing-pr
covers: { type: codeowners, rule_kind: exists, remediation: pull_request }
fixture:
  repository: conf-codeowners-missing
  files: { README.md: "fixture\n" }      # no CODEOWNERS
expect:
  evaluation: { codeowners@1: { exists: fail } }
  remediation:
    pull_request: { head: repo-guardian/codeowners, files: [.github/CODEOWNERS] }
  after_merge:
    evaluation: { codeowners@1: { exists: pass } }
    pull_request: closed
  ci_budget: { pull_request: 1, push: 0, issue_comment: 0 }
```

`covers` is the matrix row. A scenario may have steps (merge the PR, push
to main, close the PR by hand, add a bypass actor) so the lifecycle and
each hold are scenarios too.

### Fixture repositories

Named `conf-<scenario>` in the test org, created and reset from the spec
by a fixture actor with admin on that org only. Reset restores files,
settings, rulesets, labels, custom properties and closes leftover pull
requests. The policy's `scratch-*`, `eval-*` and `bare-*` patterns are
exercised by repositories with those names.

### The CI canary

Every fixture repository carries one workflow that subscribes to every
event repo-guardian can cause (`push`, `pull_request` with all types,
`pull_request_target`, `issue_comment`, `label`, `create`) and does
nothing but name its run after the event, action and actor. The runner
lists the repository's workflow runs for the scenario's time window and
counts those whose actor is the Remediation App's bot. That count against
`ci_budget` is the CI-cost assertion. The canary job itself is a few
seconds on a public repository, so measuring costs nothing.

### The runner

1. Reset the scenario's fixture.
2. Ask the deployment under test to evaluate the repository
   (`POST /repositories/{id}/evaluate`) and wait for the result through
   the read API.
3. Compare rule statuses, then the GitHub state (pull request, files,
   ruleset, settings, labels, properties) with `expect`.
4. Run the scenario's steps, repeating 2 and 3.
5. Count canary runs and compare with `ci_budget`.
6. Write one result record: scenario id, `covers`, outcome, repo-guardian
   version (from `/status`), the chart version, the date, and the observed
   CI counts.

The runner talks only to repo-guardian's API and to GitHub. It does not
import the product's packages and does not reach Temporal or Postgres.

### The matrix

Result records are committed under `conformance/results/<version>.json`.
`COMPATIBILITY.md` is generated from them: one row per `covers` value, one
column per release, each cell passed, failed or not run, with the CI
counts in a second table. It is drift-gated like the controls reference.
A control type with no scenario shows as an empty row, which is the point.

<!--docz:detailed-design:end-->

<!--docz:api-changes:start-->
## API / Interface Changes

None to the product. New: the scenario spec, the runner's command line,
`conformance/results/` and `COMPATIBILITY.md`.

<!--docz:api-changes:end-->

<!--docz:data-model:start-->
## Data Model

No schema change. The result record is a JSON file per version.

<!--docz:data-model:end-->

<!--docz:testing:start-->
## Testing Strategy

- The runner's comparison and matrix generation are unit-tested against
  recorded results.
- Each assertion is shown to fail once: a scenario whose expectation is
  deliberately wrong must turn its cell red.
- The canary count is checked against a scenario with a known number of
  writes before any budget is trusted.

<!--docz:testing:end-->

<!--docz:rollout:start-->
## Migration / Rollout Plan

1. Install the homelab's two Apps on the test org and deploy
   `examples/policy/homelab`. Manual, before anything is built.
2. Fixture actor and reset for three scenarios (one pull-request control,
   one direct API control, one evaluate-only), run by hand.
3. The canary and the CI counts for those three.
4. The remaining scenarios, then the matrix and its drift gate.
5. Decide whether a release waits for it (OQ8).

<!--docz:rollout:end-->

<!--docz:open-questions:start-->
## Open Questions

**OQ1. Where does the repo-guardian under test run?**

- (a) ✅ recommended: **the homelab dev install**, after each rc or GA is
  deployed there. It is the real chart, both Apps and real webhooks, and
  the runner reaches it only through its API.
- (b) An ephemeral stack inside a GitHub Actions job (Temporal dev server
  and Postgres). Runs on every PR, but both App keys become CI secrets of
  a public repository and webhooks need a tunnel.
- (c) (a) now, (b) later for a small smoke subset.
- other:

**OQ2. Where does the runner live?**

- (a) ✅ recommended: **its own Go module under `tools/`**, like `rgctl`.
  It needs nothing from `internal/`, and a tool that validates the product
  should not compile against it.
- (b) Go tests behind a build tag in the product module. Less to set up,
  but it can import internals and stop being a black-box check.
- other:

**OQ3. How are fixtures reset?**

- (a) ✅ recommended: **in place**. Repository ids stay stable, so
  repo-guardian's own history for the repository survives between runs and
  the reset itself shows how it reacts to a force-pushed default branch.
- (b) Delete and recreate each run. Cleanest state and it exercises
  discovery and parking, but it churns ids and hits repository-creation
  limits.
- (c) In place by default, recreate for the scenarios about discovery.
- other:

**OQ4. Who resets the fixtures?**

- (a) ✅ recommended: **a third GitHub App installed only on the test
  org**, with Administration and Contents write. Its writes are
  distinguishable from the Remediation App's in the canary counts, and it
  holds nothing outside the test org.
- (b) A maintainer personal access token. Nothing to register, but its
  scope is every org the maintainer is in.
- other:

**OQ5. What is one row of the matrix?**

- (a) ✅ recommended: **control type, rule kind and remediation path**
  (`pull_request`, `direct`, `recommend`, `workflow`, none), plus rows for
  lifecycle behaviour (each hold, update-branch, close when compliant,
  withdrawal). About 40 rows today.
- (b) One row per control type. Readable, but "labels: passed" would hide
  that `absent` was never run.
- other:

**OQ6. Where is the matrix published?**

- (a) ✅ recommended: **`COMPATIBILITY.md` at the root of this
  repository**, generated and drift-gated, linked from the README.
- (b) The test org's profile README only. Visible next to the fixtures,
  but not versioned with the code it describes.
- (c) Both, the org's copy pushed by the runner.
- other:

**OQ7. Is the CI budget an assertion or a report?**

- (a) ✅ recommended: **an assertion with an exact expected count** per
  scenario. A new write that starts a workflow then fails the scenario
  that should have caught it.
- (b) Report only. Nothing fails, so growth is noticed only by someone
  reading the table.
- other:

**OQ8. Does a release wait for the suite?**

- (a) ✅ recommended: **no; record only**. A GA release without a run
  shows "not run" in its column. The suite depends on the homelab and on
  GitHub being up, which should not block a fix.
- (b) A GA tag needs a passing run on its last rc.
- other:

<!--docz:open-questions:end-->

<!--docz:references:start-->
## References

- INV-0027 (candidate controls, `examples/policy/homelab`), INV-0022
  (the spikes run in the test org)
- IMPL-0028 § Out of Scope (the test-org tool follow-up), IMPL-0029 9.7
  and 9.8, IMPL-0030 Phase 9 and OQ9
- `internal/activities/remediate_pr.go` (`rebase`, `sticky`,
  `commitDelta`), `internal/control/controltest`, `internal/github/ghfake`
- [Events that trigger workflows](https://docs.github.com/en/actions/writing-workflows/choosing-when-your-workflows-run/events-that-trigger-workflows)

<!--docz:references:end-->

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
- Each scenario records the GitHub mutations repo-guardian made, the
  workflow runs attributable to them and those runs' job time, as three
  separate measures. Counts are reported and calibrated first; a measured
  budget is enforced only on scenarios shown to be stable.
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
- Opening a remediation pull request is four writes (create the branch,
  commit, open, label), and each can start a workflow: `create`, `push`
  for the new ref and again for the commit, `pull_request: opened`,
  `labeled`. § CI observation has the full table.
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
  ci:
    mode: report                 # report | enforce, see CI observation
    predicted: { create: 1, push: 2, "pull_request/opened": 1 }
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

### Identities and permissions

Four identities take part. None holds another's key.

| Identity | What it is | Installed on |
|---|---|---|
| Evaluation App | the homelab's, read-only | every managed owner |
| Remediation App | the homelab's | every managed owner |
| Fixture App | new, for this suite | the test org only |
| Runner | a process holding the Fixture App's key and an OIDC client for repo-guardian's API | n/a |

Operations by identity. "Verified" says whether the permission has been
observed to be enough for that endpoint; nothing here has been verified
with an App token for this suite, and every "no" is a task for the first
rollout step.

| Operation | Identity | GitHub permission | Verified |
|---|---|---|---|
| Read files, settings, rulesets, labels, property values | Evaluation App | Metadata, Contents, Pull requests and Administration read | INV-0022, for the controls line |
| Read the org's property schema | Evaluation App | Custom properties (organization) read | INV-0022 |
| Read `bypass_actors` of a ruleset | Evaluation App | Administration read | **no**; INV-0027 Observation 3 |
| Branch, commit, open, edit, comment on and close pull requests | Remediation App | Contents and Pull requests write | IMPL-0030's unit suite only |
| Commit a workflow file | Remediation App | Workflows write | no |
| Apply a setting or a ruleset directly | Remediation App | Administration write | no |
| Create, change or delete a label | Remediation App | Issues write | no |
| Set a repository's property values | Remediation App | Custom properties write | no |
| Create or delete a fixture repository | Fixture App | Administration write | no; whether an App can create an org repository it is then installed on needs checking |
| Restore files, branches and tags | Fixture App | Contents write | no |
| Write the canary and any fixture workflow file | Fixture App | Workflows write, beside Contents | no |
| Restore settings; create, change and remove repository rulesets; switch Dependabot alerts | Fixture App | Administration write | no |
| Restore labels | Fixture App | Issues write (Pull requests write also serves the label endpoints) | no |
| Close leftover pull requests and delete their branches | Fixture App | Pull requests write, and Contents write for the ref | no |
| Restore a repository's property values | Fixture App | Custom properties write | no |
| List workflow runs and their jobs | Runner, with the Fixture App's token | Actions read | no |
| Read pull requests, timelines, commits, rulesets and settings to compare with `expect` | Runner, with the Fixture App's token | covered by the write permissions above | no |
| Trigger an evaluation and read results | Runner, as an OIDC client | repo-guardian's API, authorised for the `repo-guardian` org only | no |
| Read the same ruleset as each homelab App (Observation 3's check) | a maintainer, by hand | each App's own installation token | no |

Administration and Contents write alone do not cover a reset: the canary
needs Workflows, closing pull requests needs Pull requests, labels need
Issues, property values need Custom properties, and reading runs needs
Actions.

**Not the Fixture App's job.** The org's custom property *schema*
(`Owner`, `Component`, `JiraProject`) is created once by an org owner.
The Fixture App has no organization permission, so it can set a
repository's values and cannot change what properties exist. Installing
the homelab Apps on the test org and registering the Fixture App are also
done by hand.

**Confinement.** Two layers, because an App installed on an org can
otherwise reach every repository in it:

- *Installation.* The Fixture App is installed on the test org and on no
  other owner. Whether it can be limited to selected repositories and
  still create new ones is untested; if it cannot, it is installed on all
  repositories of the test org, which holds nothing but fixtures.
- *Allowlist.* The runner refuses to write to a repository unless its
  owner is the configured test org, it is named by a scenario in the
  spec, and its name matches the fixture patterns (`conf-*`, `bare-*`,
  `eval-*`, `scratch-*`). `test` and `.github` match none and are never
  touched. The check is in one function every write goes through, and a
  test shows it refuses.

**Restoring protected refs.** After a direct apply, a fixture's default
branch is protected by `repo-guardian/protect-main`, and after the tag
scenario `v*` tags cannot move. The Fixture App is deliberately not a
bypass actor on any ruleset: a bypass entry would change the very list
the bypass scenarios assert on. So a reset removes protection first:

1. close leftover pull requests;
2. delete every repository ruleset on the fixture (all of them: a fixture
   has none the spec did not declare);
3. restore the default branch, other branches and tags to the spec,
   deleting what the spec does not name;
4. restore settings, labels and property values;
5. create the rulesets the scenario's initial state declares, if any.

Between 2 and 5 the fixture is unprotected, which is acceptable for a
repository that holds only fixture content and is why no real repository
may ever match the allowlist.

### CI observation

Three things are measured and kept apart, because only the last one is
money:

| Measure | What it is | Where it comes from |
|---|---|---|
| GitHub mutations | every write repo-guardian made in the scenario: ref created, commit, pull request opened, edited, labelled, commented, closed, update-branch, label, ruleset, setting, property | the pull request's timeline, the branch's commits and, where the API exposes it, repo-guardian's own remediation record |
| Attributable workflow runs | runs of the canary workflow that one of those mutations started | the fixture repository's workflow runs |
| Elapsed job time | the time those runs' jobs took | the runs' jobs |

A mutation is not a run: most mutations start nothing in a repository
whose workflows do not subscribe to that event, and one mutation can
start several. The matrix reports all three per scenario.

**What the code predicts**, read from `internal/activities/remediate_pr.go`
and not yet measured, for the simplest case of one control opening one
pull request:

| Mutation | Call | Event a workflow can subscribe to |
|---|---|---|
| create the branch | `CreateRef` | `create`, and `push` for the new ref |
| commit the files | `Commit` (`createCommitOnBranch`) | `push` |
| open the pull request | `CreatePullRequest` | `pull_request: opened` |
| label it | `AddPRLabels`, when the control's `pr` block renders labels | `pull_request: labeled` per label, and `label: created` for a label the repository lacked |

and later in the pull request's life: a delta commit (`push`,
`pull_request: synchronize`) followed by a title and body rewrite
(`pull_request: edited`); update-branch (`push`, `synchronize`); the
sticky comment (`issue_comment: created`, then `edited` on every repeat,
because `prRun.sticky` does not compare before writing); a re-pointed
base (`pull_request: edited`); the close (`pull_request: closed`). Direct
API remediation raises `label`, and nothing for a setting, a property or
a ruleset that a workflow can subscribe to apart from
`repository_ruleset`, which is a webhook event only.

So a repository with an unfiltered `on: push` workflow is predicted to run
it **twice** when a remediation pull request opens, once for the new ref
and once for the commit, beside its `pull_request` run. Whether GitHub
delivers both is one of the first things the suite records.

**The canary.** Every fixture repository carries one workflow,
`.github/workflows/rg-canary.yml`, on the default branch:

- It subscribes to `push` (all branches and tags), `create`,
  `pull_request` with every activity type, `issue_comment` and `label`.
  It does not use `pull_request_target`.
- Its one job has `permissions: {}`, uses no secret, no action and no
  checkout, and runs a single `echo`. It executes nothing from a pull
  request.
- `run-name` carries the event, the action, the ref and the SHA, so a run
  can be matched to a mutation without opening its log.

Because `push` is unrestricted, the canary also runs for the fixture
actor's own pushes during a reset. That is why a run is never counted
unless it is attributed.

**Attribution.** A run counts for a scenario step when all of these hold:

1. it is a run of the canary, matched by workflow **id**, not name;
2. its actor and triggering actor are the Remediation App's bot, matched
   by the bot's user id (the same authority `prRun.isOwn` uses);
3. it was created inside the step's window, which opens when the step is
   triggered and closes when observation settles;
4. where the event carries one, its head SHA or pull request number is
   one the step produced.

Runs are deduplicated by run id. A rerun is the same run id with a higher
attempt: only attempt 1 is counted, and a scenario whose runs show a
later attempt is flagged, since nobody should be rerunning fixtures.
A run that passes 1 and 3 but not 2 is recorded as someone else's and
counted separately, so a fixture-actor push is visible and never silently
dropped.

**Settling.** Workflow runs appear seconds to minutes after the mutation.
After a step completes the runner polls until the attributed set has not
changed for a quiet period, up to a bound (defaults: 60 seconds quiet, 10
minutes at most; both per scenario). If the bound passes while a run is
still queued, or a mutation that must start a run has none, the
observation is **inconclusive**. Inconclusive is its own cell in the
matrix: it is neither a pass nor a zero.

**Job time.** The canary's job takes a few seconds, so its time says
nothing about cost; the count does. Elapsed job time is recorded for
completeness and becomes meaningful only in a scenario that gives the
fixture a workflow of known length.

**From report to budget.** Counts are reported first and asserted later:

1. *Report.* Every scenario records the three measures. Nothing fails on
   a count. A scenario's `ci` block carries `predicted`, from the table
   above, so a surprise is visible as a difference.
2. *Calibrate.* A scenario is stable when two consecutive runs of the
   suite give identical attributed counts with no inconclusive
   observation.
3. *Enforce.* A stable scenario gets a `budget` taken from its measured
   counts. An exact count is used only where the number of mutations is
   fixed by the scenario (one control, one pull request, no
   update-branch). Where it depends on timing, such as how often the
   default branch moves, the budget is an upper bound. Exceeding a budget
   fails the scenario; an inconclusive observation never does.

### The runner

1. Reset the scenario's fixture.
2. Ask the deployment under test to evaluate the repository
   (`POST /repositories/{id}/evaluate`) and wait for the result through
   the read API.
3. Compare rule statuses, then the GitHub state (pull request, files,
   ruleset, settings, labels, properties) with `expect`.
4. Run the scenario's steps, repeating 2 and 3.
5. Wait for CI observation to settle, then record mutations, attributed
   canary runs and job time. Compare with the scenario's `budget` only
   when its `ci.mode` is `enforce`.
6. Write one result record: scenario id, `covers`, outcome, repo-guardian
   version (from `/status`), the chart version, the date, and the three
   CI measures, or `inconclusive`.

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

- (a) ✅ recommended: **report and calibrate first, enforce later**.
  Every scenario reports mutations, attributed runs and job time. A
  scenario with two identical consecutive runs gets a measured budget:
  exact where the mutation count is fixed, an upper bound where it
  depends on timing. The first draft's exact counts were guesses, and its
  sample assumed zero pushes under an unrestricted `push` trigger.
- (b) An exact expected count per scenario from the start. Catches any
  new write at once, but fails on delivery delay and on counts nobody has
  measured.
- (c) Report only, for good. Nothing ever fails, so growth is noticed
  only by someone reading the table.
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

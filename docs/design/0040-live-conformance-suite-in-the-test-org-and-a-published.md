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
  - [Fixture repositories and reset](#fixture-repositories-and-reset)
  - [Identities and permissions](#identities-and-permissions)
  - [CI observation](#ci-observation)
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

A suite that runs repo-guardian on the homelab dev installation against
fixture repositories in the `repo-guardian` test org, checks each control
against a declared expected outcome, and publishes the results as a
compatibility matrix per release. The same runs record the GitHub writes
repo-guardian makes and the CI workflow runs those writes start, so a
release that makes repositories burn CI is seen before a real org runs
it. The suite is advisory at first.

This document is a draft. The eight questions it opened with were decided
in the PR #273 review and are recorded under Open Questions; the sections
below are written to those decisions. Nothing here is built.

<!--docz:overview:end-->

## Goals and Non-Goals

<!--docz:goals:start-->
### Goals

- Every control type, rule kind and apply mode has at least one scenario
  that ran against github.com, with the repo-guardian version and date
  recorded.
- The scenarios are data: a fixture state, steps, the expected rule
  statuses, the expected writes and the writes that must not happen.
  Adding a control means adding scenarios, not runner code.
- A scenario gives the same result twice in a row. Each one starts from a
  declared state in GitHub and a known history in repo-guardian.
- A generated `COMPATIBILITY.md` and the same table in the published docs
  say, per release, which rows passed, failed, were inconclusive or were
  not run. A release the suite never ran against stays visible as such.
- Each scenario records the GitHub mutations repo-guardian made, the
  workflow runs attributable to them and those runs' job time, as three
  separate measures. Counts are reported and calibrated first; a measured
  budget is enforced only on scenarios shown to be stable.
- Fixture repositories are created and reset from the spec by an
  identity that can touch nothing else.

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
- Gating releases, for now. The suite depends on the homelab and on
  GitHub being reachable.
- Building it in PR #273, or changing `branch_ruleset`. The runner and
  the evaluator change from INV-0027 Observation 3 are separate
  follow-ups.

<!--docz:non-goals:end-->

<!--docz:background:start-->
## Background

- The `repo-guardian` org exists (free plan, one public repository,
  `test`). The INV-0022 spikes ran there by hand in October 2026; IMPL-0028
  recorded a tool to provision and reset it as a follow-up.
- `examples/policy/homelab` (INV-0027) manages that org and assigns every
  built-in control type, `direct` and pull-request remediation,
  `replace`, `exclude` and a `repos` block. It is evaluate-only as
  shipped; a commented opt-in turns remediation on for `conf-*` and
  `bare-*` repositories only. It is the policy the scenarios run under,
  with the opt-in enabled.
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

A scenario is a fixture repository, its initial state, steps, and what is
expected after each step, **including what must not happen**.

```yaml
id: codeowners-missing-pr
kind: isolated
covers: { type: codeowners, rule_kind: exists, remediation: pull_request }
fixture:
  repository: conf-codeowners-missing
  base: compliant            # every assigned control passes
  deviate:
    delete: [.github/CODEOWNERS]
expect:
  evaluation:
    codeowners@1: { exists: fail }
    others: pass             # every other assigned control
  remediation:
    pull_requests:
      - { head: repo-guardian/codeowners, files: [.github/CODEOWNERS] }
    no_other_writes: true    # no second PR, no label, setting, ruleset or property write
steps:
  - merge: repo-guardian/codeowners
    expect:
      evaluation: { codeowners@1: { exists: pass } }
      pull_requests: []      # merged, none open
ci:
  mode: report
  predicted: { create: 1, push: 2, "pull_request/opened": 1 }
```

`covers` is the matrix row.

**Why `base: compliant`.** The first draft's fixture held only a README.
Under the test org's policy that repository also fails `renovate@1`,
`renovate_workflow@1` and `catalog_info@1`, all remediated by pull
request, under a cap of two. Which two open first is not the scenario's
to decide, so the CODEOWNERS pull request might never open, and whatever
did open would be counted as its CI. Every isolated scenario therefore
starts from the compliant base and removes exactly one thing.

The compliant base is one declared state, shared by every fixture: the
files each file control wants, the labels, the settings, both rulesets
and the property values the policy requires. It is itself the first
scenario, `baseline-compliant`: every control passes and repo-guardian
makes **no** write. If that scenario fails, no other result is trusted.

**Unexpected writes.** `no_other_writes` is checked from GitHub's side,
not repo-guardian's: after settling, the fixture has no pull request, no
branch, no commit, no comment and no changed label, setting, ruleset or
property beyond those the scenario lists. A scenario fails on any write
it did not expect, whether or not its own expectation was met.

**Kinds.**

| Kind | Fixture | History between runs | For |
|---|---|---|---|
| `isolated` | reused, reset to the compliant base plus one deviation | previous runs' closed pull requests, all ended by repo-guardian or by merge | one row of the matrix: a control type, rule kind and remediation path |
| `multi-control` | reused, several deviations at once | as isolated | the cap: three failing pull-request controls under `max_open_prs = 2` must open two and hold the third `pr_cap`; and ordering across controls |
| `lifecycle` | reused on purpose | **kept**: the scenario is about it | a pull request closed by a person and its cooldown, `stale_branch`, `conflict`, `foreign_branch`, update-branch, close when compliant, withdrawal |
| `fresh-discovery` | deleted and created each run | none, a new repository id | discovery, the first evaluation, the first remediation with no prior row, parking on archive and removal |

Two scenarios come straight from INV-0027 and need the fixture actor to
install a ruleset first, because the controls that declare them only
recommend: `ruleset-bypass-visibility` (Observation 3) and
`release-tag-immutability` (Observation 2). Their steps are in the
investigation.

### Fixture repositories and reset

Fixtures live in the test org and are named for the policy's patterns:
`conf-<scenario>` and `bare-<scenario>` are the ones the opt-in lets
repo-guardian write to; `eval-<scenario>` fixtures prove a repository
outside the opt-in is never written; `scratch-<scenario>` fixtures prove
an excluded repository gets no assignment at all.

**Initial GitHub state** is everything a control can read, declared in
the spec and restored by the reset: the default branch's tree and head,
other branches, tags, open pull requests (none), labels, repository
settings, repository rulesets, property values and Dependabot alerts. The
canary workflow is part of the tree.

**Retained product history.** Resetting GitHub does not reset
repo-guardian. Its database keeps, per repository id, the evaluation
generation, past remediation rows and their journals. Three leftovers
change what the next run does:

- a pull request the reset closed is `closed_by_user`, and repo-guardian
  will not open another until `reopen_after` passes (24h in the test
  org's policy) or the evaluation generation moves;
- a `repo-guardian/<slug>` branch left behind by such a row reads as
  `stale_branch` and holds;
- a branch left behind with no row reads as `foreign_branch`.

So a reset never closes repo-guardian's pull request by hand, except in
the lifecycle scenarios that are about exactly that.

**Reset ordering**, for a reused fixture:

1. *Let the product finish.* If the previous run left a remediation pull
   request open, make the default branch compliant and wait for
   repo-guardian to close it itself (`closed_compliant`, which has no
   cooldown). Only if that times out does the reset close it, and the
   scenario is then marked as starting from dirty history.
2. Delete leftover `repo-guardian/*` branches, once their rows are
   closed. repo-guardian never deletes a branch, so this is always the
   fixture actor's job.
3. Remove rulesets, restore refs, settings, labels and properties, and
   re-create declared rulesets, in the order § Identities and permissions
   gives.
4. Apply the scenario's deviation as the last push.

A `fresh-discovery` fixture is deleted and created instead, then waits to
be discovered.

**Webhook settling.** Every reset push is a delivery the evaluator may
act on, so the repository can be evaluated several times, mid-reset,
before the scenario begins. The runner does not race it: after the last
reset write it waits for the evidence below rather than for a fixed time.

**Evidence of a fresh evaluation.** A result counts only when the
repository's newest evaluation record has `evaluated_sha` equal to the
fixture's current default-branch head and `evaluated_at` later than the
last reset write. The runner asks for an evaluation
(`POST /repositories/{id}/evaluate`) once; that endpoint drops a repeat
within a minute on the same replica, so the runner waits on the record
and does not retry the request. API-only controls carry no commit, so
for them the `evaluated_at` condition is the whole test.

**Remediation completion.** After a fresh failing evaluation, the step is
complete when the remediation for each expected control has reached the
expected state and its acknowledged head equals its observed head, and CI
observation has settled. Where the expectation is that nothing is
written, completion is the same quiet period with no mutation by the
bot.

**Timeouts.** Each wait has a bound, per scenario: evaluation (default 5
minutes), remediation (15 minutes, above the hourly sweep only for the
scenarios that depend on it, which say so), CI settling (10 minutes). A
wait that expires is recorded as `timeout` with the last state seen. It
is a failure of the scenario, and distinct from an assertion that was
evaluated and did not hold.

**Cleanup.** A scenario ends by returning the fixture to the compliant
base, through step 1 above, so the next run's reset starts from history
repo-guardian itself closed. A run that is interrupted leaves fixtures
dirty; the next reset handles that, and records it.

**Repeatability.** The suite is not trusted until it has run twice in a
row, unattended, with every scenario giving the same outcome and the same
attributed CI counts both times. That demonstration is the exit criterion
of the first implementation phase, and it is repeated whenever a scenario
kind is added.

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

Its own Go module under `tools/`, like `rgctl`: it must not require or
replace the product module, and it reaches repo-guardian only through the
HTTP API. It never touches Temporal or Postgres, and it is not run from a
workstation against the cluster; it runs as a Job beside the dev
installation or from CI against the dev installation's API.

For each scenario:

1. Check the fixture against the allowlist, then reset it
   (§ Fixture repositories and reset).
2. Wait for a fresh evaluation and compare rule statuses with `expect`.
3. Wait for remediation to complete, then compare GitHub's state (pull
   requests, files, rulesets, settings, labels, properties) with
   `expect`, and check there is no write the scenario did not list.
4. Run the scenario's steps, repeating 2 and 3 after each.
5. Wait for CI observation to settle, then record mutations, attributed
   canary runs and job time. Compare with the scenario's `budget` only
   when its `ci.mode` is `enforce`.
6. Return the fixture to the compliant base.
7. Write one result record: scenario id, kind, `covers`, outcome
   (`passed`, `failed`, `timeout`, `inconclusive`), whether it started
   from dirty history, repo-guardian's version (from `/status`), the
   chart version, the policy version, the date, and the three CI
   measures.

A suite run is one repo-guardian version. Running it against an rc and
again against the GA built from it gives two columns.

### The matrix

Result records are committed under `conformance/results/<version>.json`.
One generator reads them and writes two outputs from the same data:
`COMPATIBILITY.md` at the root of this repository, and a page in the
published docs. `make lint` regenerates both and fails on a difference,
as it does for the controls reference, so neither can be edited by hand
or fall behind the other.

**Rows** are of two sorts:

- control type × rule kind × remediation path (`pull_request`, `direct`,
  `recommend`, `workflow`, or none for a rule that is only reported);
- lifecycle behaviour: each hold, update-branch, close when compliant,
  a pull request closed by a person, withdrawal, discovery, parking.

The row list is generated from `builtin.Registry()` for the first sort
and declared for the second, so a new control type or rule kind appears
as a row with no scenario the moment it is registered.

**Columns** are releases, newest first, rc and GA.

**Cells, when several scenarios cover one row.** The cell is the worst
outcome among them, in the order `failed`, `timeout`, `inconclusive`,
`passed`, and it carries the counts, for example `failed (1 of 3)`. A row
is `passed` only when every scenario covering it passed. Two states are
never folded into another:

- `no scenario`: nothing covers the row. Shown as such in every column.
- `not run`: scenarios exist but the suite did not run against that
  release, or a scenario was skipped. A release with no run at all has a
  column of `not run`, not a missing column.

A second table gives, per scenario and release, the mutations, the
attributed runs by event, the predicted counts and the budget where one
is enforced.

<!--docz:detailed-design:end-->

<!--docz:api-changes:start-->
## API / Interface Changes

None to the product's API, chart or policy format. New, all outside the
product module:

- the scenario spec and the compliant-base declaration;
- the runner under `tools/` and its command line;
- `conformance/results/`, `COMPATIBILITY.md` and the docs page generated
  from it, with a make target and a `make lint` drift check;
- a third GitHub App, registered by hand, installed on the test org only.

If the runner turns out to need something the read API does not expose
(a remediation's journal, to count mutations from the product's side),
that is an API change proposed on its own.

<!--docz:api-changes:end-->

<!--docz:data-model:start-->
## Data Model

No schema change. The result record is a JSON file per version.

<!--docz:data-model:end-->

<!--docz:testing:start-->
## Testing Strategy

- The runner's comparison, attribution, cell aggregation and matrix
  generation are unit-tested against recorded results and recorded
  workflow-run listings, with no network.
- The allowlist has a test showing a write to `test`, `.github`, another
  org and an unlisted `conf-*` name is refused.
- Each assertion is shown to fail once: a scenario whose expectation is
  deliberately wrong must turn its cell red, and a planted extra write
  must fail `no_other_writes`.
- Attribution is checked against a scenario with a known number of writes
  before any count is reported, and a fixture-actor push must show as
  someone else's run, not the bot's.
- Repeatability: two consecutive unattended runs with identical outcomes
  and counts, before the matrix is published.

<!--docz:testing:end-->

<!--docz:rollout:start-->
## Migration / Rollout Plan

Each step is done and read before the next starts. Steps 1 to 3 are by
hand and need no code.

1. **Evaluate-only.** Install the homelab's two Apps on the test org and
   deploy `examples/policy/homelab` as shipped. Confirm from GitHub's
   side that nothing was written to any repository of either owner.
2. **The two INV-0027 checks.** Run Observation 3's read of one ruleset
   with both Apps, and Observation 2's release-tag steps. Record the
   results in INV-0027. If the Evaluation App is not given
   `bypass_actors`, the `branch_ruleset` change lands before any scenario
   asserts on a bypass list.
3. **Register the Fixture App** and verify each row of the permission
   table against its endpoint, lowering any permission that proves
   unnecessary.
4. **First phase of the runner:** the allowlist, reset, the compliant
   base, `baseline-compliant`, and three isolated scenarios (one
   pull-request control, one direct API control, one on an `eval-*`
   fixture that must not be written). Enable the policy's opt-in. Exit:
   two consecutive identical runs.
5. **CI observation** for those scenarios, in report mode.
6. **The remaining scenarios**, kind by kind, repeating the
   two-run check for each new kind; then the matrix and its drift check.
7. **Budgets** for scenarios that have been stable, per § CI observation.
8. **A required smoke subset**, proposed once the record shows the suite
   is repeatable and the dev installation available enough to depend on:
   `baseline-compliant` and a handful of isolated scenarios, required on
   an rc before its GA. Until that proposal is accepted the suite blocks
   nothing.

<!--docz:rollout:end-->

<!--docz:open-questions:start-->
## Open Questions

All eight were decided on 2027-01-02 in the PR #273 review. Where the
decision differs from this draft's first recommendation, that is said.
The document stays Draft until the first rollout steps have been run.

**OQ1. Where does the repo-guardian under test run?**

**Decided: the homelab dev installation**, with the real Apps and real
webhooks, and a runner that uses only the API. An ephemeral stack in CI
would put both App keys in a public repository's secrets and need a
tunnel for webhooks.

**OQ2. Where does the runner live?**

**Decided: its own Go module under `tools/`**, independent of the
product's internals, as `rgctl` is. A check that compiles against what it
checks is not a black-box check.

**OQ3. How are fixtures reset?**

**Decided: hybrid**, which was option (c), not the first recommendation
of in-place only. A fixture is reused where its history is intended (the
lifecycle scenarios) or controlled (isolated and multi-control scenarios,
which end by letting repo-guardian close its own pull request). It is
deleted and created where the scenario needs clean history or is about
discovery. § Scenarios names the kind of each.

**OQ4. Who resets the fixtures?**

**Decided: a dedicated Fixture App on the test org**, with the scoped
permissions in § Identities and permissions and the runner's allowlist in
front of every write. A personal access token would reach every org its
owner is in.

**OQ5. What is one row of the matrix?**

**Decided: control type × rule kind × remediation path, plus lifecycle
rows.** When several scenarios cover a row the cell is the worst outcome
with its counts, and `no scenario` and `not run` are never folded into
another state (§ The matrix).

**OQ6. Where is the matrix published?**

**Decided: both**, generated from the same versioned results: a root
`COMPATIBILITY.md` and a page in the published docs, with one drift
check. The first recommendation was the root file alone.

**OQ7. Is the CI budget an assertion or a report?**

**Decided: report and calibrate first, enforce stable regression budgets
later.** The first recommendation, an exact count asserted from the
start, assumed numbers nobody had measured. § CI observation defines
stable, and keeps exact counts for scenarios whose mutation count is
fixed.

**OQ8. Does a release wait for the suite?**

**Decided: advisory at first.** A release without a run shows `not run`
and stays in the matrix. Once repeatability and availability are shown, a
required smoke subset is proposed as its own decision (rollout step 8).

**Still open.** These are findings to make, not choices:

- Whether GitHub returns `bypass_actors` to an App with Administration
  read (INV-0027 Observation 3).
- Whether an App can create an org repository and then act on it under a
  selected-repositories installation.
- The minimum permission each Fixture App operation needs.
- Whether creating a branch through the API starts a `push` workflow run
  as well as the first commit does.
- Whether the read API exposes enough of a remediation to count
  mutations without reading GitHub's timeline.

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

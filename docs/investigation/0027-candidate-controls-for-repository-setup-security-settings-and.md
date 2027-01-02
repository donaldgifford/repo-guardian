---
id: INV-0027
title: "Candidate controls for repository setup, security settings and backlog age"
status: Open
author: Donald Gifford
created: 2027-01-02
---

<!-- markdownlint-disable-file MD025 MD041 -->

# INV-0027: Candidate controls for repository setup, security settings and backlog age

<!--toc:start-->
<!-- markdownlint-capture -->
<!-- markdownlint-disable MD013 -->
- [Question](#question)
- [Hypothesis](#hypothesis)
- [Context](#context)
- [Approach](#approach)
- [Environment](#environment)
- [Findings](#findings)
  - [Observation 1: the summary](#observation-1-the-summary)
  - [Observation 2: the baseline that loads today](#observation-2-the-baseline-that-loads-today)
  - [Observation 3: bypass rules are checked only when declared, and a withheld list reads as drift](#observation-3-bypass-rules-are-checked-only-when-declared-and-a-withheld-list-reads-as-drift)
  - [Observation 4: gh-secure, check by check](#observation-4-gh-secure-check-by-check)
  - [Observation 5: backlog age needs a control type, a permission and one design decision](#observation-5-backlog-age-needs-a-control-type-a-permission-and-one-design-decision)
  - [Observation 6: other controls worth testing](#observation-6-other-controls-worth-testing)
  - [Observation 7: language rules have no way to apply to only some repositories](#observation-7-language-rules-have-no-way-to-apply-to-only-some-repositories)
- [Conclusion](#conclusion)
- [Recommendation](#recommendation)
- [References](#references)
<!-- markdownlint-restore -->
<!--toc:end-->

<!--docz:question:start-->
## Question

Which of these can repo-guardian check (and fix) with the control types it
ships today, and what does each of the others need?

1. A ruleset that protects the default branch.
2. Labels.
3. The checks [`gh-secure`](https://github.com/GitHubSecurityLab/gh-secure)
   makes.
4. Bypass rules on that ruleset.
5. Open issues and open pull requests older than 14 and 30 days.
6. Anything else worth putting on the homelab deployment.
7. Rules specific to Terraform, Go, TypeScript/React, Blood and Bazel
   monorepo repositories.

<!--docz:question:end-->

<!--docz:hypothesis:start-->
## Hypothesis

1, 2 and 4 are policy only: `branch_ruleset` and `labels` already exist.
3 is partly covered by `repo_settings`. 5 and 7 need code, because no
control type reads issues and the policy cannot select repositories by
what they contain.

<!--docz:hypothesis:end-->

<!--docz:context:start-->
## Context

The controls line (IMPL-0028 to IMPL-0030) shipped with eight control
types, all about onboarding files and a few settings. The homelab
deployment manages the `donaldgifford` account and needs a baseline worth
measuring before more orgs are added.

**Triggered by:** a request to test a wider baseline on the homelab.

<!--docz:context:end-->

<!--docz:approach:start-->
## Approach

1. Read each control type, `control.Reader` and the policy loader for what
   a catalogue definition can express.
2. Write the baseline as a real policy root, `examples/policy/homelab`,
   and load it through `policy.Load` with `builtin.Registry()`
   (`TestPolicyExamples_Summary`), and resolve it for one repository of
   each kind it names (`TestHomelabPolicy_Resolution`). Whatever does not
   load is not doable today.
3. Probe `branch_ruleset` for how it judges `bypass_actors`; the probe is
   kept as `TestMatches_BypassActors`.
4. Read the GitHub endpoints behind each `gh-secure` check and the two
   backlog searches against `donaldgifford/repo-guardian` with an admin
   token, to confirm they exist and what they return.

<!--docz:approach:end-->

<!--docz:environment:start-->
## Environment

| Component | Version / Value |
| --------- | --------------- |
| repo-guardian | `main` at `4df720b8` (v2.2.0) |
| Control types | `branch_ruleset`, `catalog_info`, `codeowners`, `custom_properties`, `dependency_updates`, `file`, `labels`, `repo_settings` |
| GitHub | github.com, REST `2022-11-28`, read on 2027-01-02 |
| Token for the endpoint reads | the maintainer's `gh` token (admin), **not** either App |

<!--docz:environment:end-->

<!--docz:findings:start-->
## Findings

### Observation 1: the summary

| # | Ask | Today | What it needs |
|---|---|---|---|
| 1 | Default-branch ruleset | Yes, `branch_ruleset` | nothing; see Observation 2 for how to name it |
| 1 | Release-tag ruleset | Yes, `branch_ruleset` with `target = "tag"`, `deletion` and `update` | nothing to declare it; enforcement is a live check (Observation 2) |
| 2 | Labels | Yes, `labels` (`present`, `absent`) | nothing |
| 3 | gh-secure: Dependabot alerts | Yes, `repo_settings` `vulnerability_alerts` | nothing |
| 3 | gh-secure: branch protection | Yes, by ruleset (row 1) | legacy branch protection is not read |
| 3 | gh-secure: secret scanning, push protection, Dependabot security updates | No | a small change: the Reader and Writer already carry `security_and_analysis`, `repo_settings` skips it (Observation 4) |
| 3 | gh-secure: code scanning default setup, private vulnerability reporting, immutable releases | No | three new Reader reads and writes (Observation 4) |
| 3 | gh-secure: security policy | Partly, `file` `exists` on `SECURITY.md` | one path only; GitHub also accepts `.github/` and `docs/` |
| 3 | gh-secure: build provenance in workflows | No | a control type that reads workflow files (Observation 6) |
| 4 | Bypass rules | Partly | verify on the homelab first (Observation 3) |
| 5 | Issues and pull requests older than 14 / 30 days | No | a new control type, a new Reader method and Issues read on the Evaluation App (Observation 5) |
| 7 | Language rules | No | a way to say "not applicable here" (Observation 7) |

### Observation 2: the baseline that loads today

`examples/policy/homelab` loads with no warning and nine controls:
`protect_main@1`, `protect_release_tags@1`, `labels@1`, `merge_settings@1`,
`security_settings@1`, `security_policy@1`, `license@1`, `codeowners@1`,
`renovate@1`. Its summary is pinned in
`examples/policy/testdata/homelab.summary.json`. Three things the loader
accepted that were not certain beforehand:

- `target = "tag"` with `refs/tags/v*`, so the type named `branch_ruleset`
  covers tag rulesets.
- Two `repo_settings` controls side by side, because they pin different
  properties.
- A `file` control with a non-remediable `exists` rule needs no template,
  so `SECURITY.md` and `LICENSE` are checked and never written.

Two things about the ruleset declaration that decide how it is written:

- **Give repo-guardian's ruleset its own name.** `matches` compares the
  `rules` list by length, and a `direct` apply upserts the whole ruleset
  by name. `donaldgifford/repo-guardian`'s ruleset `main` carries a
  `required_status_checks` rule with four contexts that belong to this
  repository. A control named `main` would fail `matches` there and a
  direct apply would remove those checks. The example names its rulesets
  `repo-guardian/protect-main` and `repo-guardian/protect-release-tags`;
  GitHub applies every matching ruleset, so the repository's own one keeps
  its status checks beside the baseline.
- **Required status checks are not a fleet baseline.** Check names differ
  per repository and a definition takes literals only. They stay in the
  repository's own ruleset.

**Release tags.** `protect_release_tags@1` declares `deletion` and
`update` for `refs/tags/v*` with an empty bypass list and no `creation`
rule. [Restrict updates](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#restrict-updates)
is the rule that says "what this ref points at does not change"; the
first version of the example used `non_fast_forward`, which stops a forced
retarget but leaves moving a tag forward to a descendant commit allowed.
This repository's own `release tags` ruleset uses `deletion` and
`non_fast_forward`, so by the rules' definitions it would accept such a
move; that has not been tried.

Loading proves the declaration is well formed, nothing more. The live
checks (DESIGN-0040, scenario `release-tag-immutability`), against a
fixture repository, each recording the push's result and GitHub's message:

| Step | Ref | Expected |
|---|---|---|
| Create a tag | `v0.0.1` at commit A | accepted |
| Move it to a descendant | `v0.0.1` to commit B, a child of A | rejected |
| Retarget it by force | `v0.0.1` to commit C, unrelated to A | rejected |
| Delete it | `v0.0.1` | rejected |
| Create, move and delete an unrelated tag | `nightly-1` | all accepted |

The control is `apply = "recommend"`, so repo-guardian does not install
this ruleset. Before the steps, the fixture actor creates the ruleset
from the definition through the rulesets API, reads it back, and
confirms `enforcement` is `active` and that repo-guardian's next
evaluation reports `exists` and `matches` as pass. The pushes are made by
an identity that is not a bypass actor and not an org admin using admin
bypass. Afterwards the fixture actor removes the ruleset before deleting
`v0.0.1`, which is also the only way the fixture can be reset.

**Nothing is written as shipped, for either owner.** The enterprise mode
is `evaluate` and no org or `repos` block overrides it.
`policy.requestedMode` takes a matching `repos` block's mode first, then
the org's, then the enterprise's, so an org-level `mode = "remediate"`
would switch on writes for every repository in that org whatever the
enterprise says. The first version of this example did exactly that for
the test org (PR #273 review, 273A); the org file now sets no mode.

The same root manages the `repo-guardian` test org
(`orgs/repo-guardian.hcl`, `catalogue/test_org.hcl`) with the types, rule
kinds and policy blocks the baseline does not use: `catalog_info`,
`custom_properties`, `file` `exact`, `labels` `absent`, `direct` applies
of a ruleset and of settings, `replace`, `exclude`, `exclude_repos` and a
`repos` block that excludes two controls on `bare-*`.

Remediation is a second, explicit step: uncommenting the block between
`# opt-in:begin` and `# opt-in:end` in the org file adds

```hcl
repos "fixtures" {
  match = ["conf-*", "bare-*"]
  mode  = "remediate"
}
```

After it, on those repositories only: labels are created and the retired
ones deleted, `protect_main@2` and `merge_settings@2` are applied
directly, the `@1` settings and tag-ruleset controls record
recommendations, and the file controls open pull requests under a cap of
two. Every other repository in the org stays evaluate-only.

`TestHomelabPolicy_Resolution` resolves the root with the Remediation App
able to reach every repository, as shipped and with the opt-in
uncommented from the shipped file:

| Repository | As shipped | Opt-in enabled |
|---|---|---|
| `donaldgifford/*` (a `conf-` name included) | evaluate, 9 baseline controls | evaluate |
| `repo-guardian/conf-*` | evaluate, 12 active, `license@1` excluded, two replaced | **remediate** |
| `repo-guardian/bare-*` | evaluate, 10 active, `renovate@1` and `renovate_workflow@1` also excluded | **remediate**, same exclusions |
| `repo-guardian/eval-*` | evaluate | evaluate |
| `repo-guardian/test` (unrelated) | evaluate | evaluate |
| `repo-guardian/.github`, `scratch-*` | excluded, no assignments | excluded |

The test fails when the org is given `mode = "remediate"` and when the
opt-in's `match` is widened to `*`; both were tried. It shows what the
policy resolves to. That the deployment then writes nothing is still to
be observed on the homelab.

### Observation 3: bypass rules are checked only when declared, and a withheld list reads as drift

`TestMatches_BypassActors` (`internal/controls/branch_ruleset`) keeps the
probe as a repeatable test. It pins what `matches` returns today, beside
the outcome proposed here:

| Declared `bypass_actors` | Observed | Today | Proposed |
|---|---|---|---|
| `[]` | `[]` | pass | pass |
| `[]` | one admin `RepositoryRole`, `always` | fail, `differs=[bypass_actors]` | fail |
| a list | the same list | pass | pass |
| not declared | one admin actor | pass, unchecked | pass, unchecked |
| not declared | field not returned | pass, unchecked | pass, unchecked |
| `[]` | field not returned | **fail**, `differs=[bypass_actors]` | **unknown{reason=permission}** |
| a list | field not returned | **fail**, `differs=[bypass_actors]` | **unknown{reason=permission}** |
| `[]` | field not returned, and the rules drifted | fail, `differs=[bypass_actors, rules]` | fail, `differs=[rules]` |

**What the code does today.** `differences` skips a raw field the API did
not return, then compares the missing value with the declared list, and a
missing value never matches a list. So a list GitHub withholds is
indistinguishable from a list that differs.

**Why that may matter.** GitHub's documentation for
[Get a repository ruleset](https://docs.github.com/en/rest/repos/rules#get-a-repository-ruleset)
says `bypass_actors` "is only returned if the user making the API request
has write access to the ruleset". The Evaluation App holds Administration
read and stays read-only. If GitHub withholds the field from it, every
repository whose definition declares a bypass list fails `matches` under
the evaluator for as long as the definition stands.

**What is not known.** Neither App's response has been read. The endpoint
reads in this investigation used an admin token, which got
`"bypass_actors": []`. The two rows in bold are a prediction from the
documentation, not an observation.

**Proposed outcomes**, for a follow-up change to `branch_ruleset` (not in
PR #273):

- A declared list with the field absent is `unknown{reason=permission}`
  for `matches`, with evidence saying the bypass list was not returned.
  It is never a fail on its own.
- Drift GitHub does show (enforcement, target, conditions, rules) stays a
  fail and stays remediable; the hidden list is left out of `differs`.
- `Remediate` never proposes a write whose only cause is a hidden list.
  `TestRemediate_WithheldBypassActorsProposeAWrite` pins that today it
  does, when handed such an evaluation. In a deployment the remediation
  run evaluates again through the Remediation App before writing, so this
  is reachable only if that App's read is withheld as well, which is one
  more thing the live check settles.
- An omitted list stays unchecked, and the examples say so. The shipped
  `protect_main` definitions (`full`, `enterprise`, `multi-org`) omit it
  and now carry a comment; the homelab example declares
  `bypass_actors = []`.

**The live check** (DESIGN-0040, scenario `ruleset-bypass-visibility`),
on one fixture repository with one repository ruleset:

1. The fixture actor creates the ruleset with `bypass_actors: []`.
2. Read `GET /repos/{owner}/{repo}/rulesets/{id}` with the Evaluation
   App's installation token, then with the Remediation App's. For each,
   record whether the key `bypass_actors` is present and its value.
3. Evaluate the repository and record `matches` and its evidence.
4. The fixture actor adds one known actor (the admin `RepositoryRole`,
   `always`). Repeat 2 and 3.
5. Record whether the Remediation App's fresh evaluation in a
   remediation run agrees with the evaluator's, and that no ruleset write
   follows when the only difference is the list.

The result is four field-presence cells (two Apps, two states) and the
evidence for each, and it decides whether the proposed outcome is needed
or the bold rows never occur.

The control also reads only the ruleset it names. A bypass on another
ruleset, on an inherited org ruleset or on legacy branch protection is
not seen. An "effective protection of the default branch" rule would need
`GET /repos/{owner}/{repo}/rules/branches/{branch}`.

**Which bypass actors to allow**, when a list is wanted rather than none:

- None on release-tag rulesets.
- Never `OrganizationAdmin` or the admin `RepositoryRole` with `always`.
  Emergency access is a temporary, recorded change to the ruleset.
- `bypass_mode = "pull_request"` lets an actor merge a pull request that
  does not meet the rules. It does not let the actor push to the branch.
  It suits release automation that opens a pull request (a changelog or
  version bump) and merges it itself.
- Automation that pushes commits straight to the protected branch needs
  `always` or `exempt`, which is the bypass this rule exists to prevent.
  Change the automation to open a pull request instead. This repository
  needs neither: `bump-version` pushes a tag, not a commit.
- The Remediation App needs no bypass: it only opens pull requests.

### Observation 4: gh-secure, check by check

Read against `donaldgifford/repo-guardian`:

| gh-secure | Endpoint | Returned | In repo-guardian |
|---|---|---|---|
| `dep` alerts | `GET .../vulnerability-alerts` | not read here | `repo_settings` `vulnerability_alerts` |
| `dep` updates | `security_and_analysis.dependabot_security_updates` | enabled | read by `RepoReader`, no property |
| `ss` | `security_and_analysis.secret_scanning_push_protection`, `.secret_scanning` | enabled, enabled | read by `RepoReader`, no property |
| `vr` | `GET .../private-vulnerability-reporting` | `{"enabled":true}` | not read |
| `cs` | `GET .../code-scanning/default-setup` | `state: configured`, six languages | not read |
| `ir` | `GET .../immutable-releases` | `{"enabled":false,"enforced_by_owner":false}` | not read |
| `bp` | rulesets | three active | `branch_ruleset` |
| `provenance` | workflow files on the default branch | n/a | not read |

`repo_settings` builds its property list from the scalar fields of
`control.RepositorySettings` and skips the `security_and_analysis` map on
purpose ("not a single setting"). The Reader already fills that map and
the Writer already writes it, so properties named
`security_and_analysis.<feature>` with the values `enabled`/`disabled` are
a change to one control type. A missing key is already "unknown, never
false", which is right for private repositories without the licence.

The other three are one Reader method and one Writer method each.
gh-secure's own guards are worth copying as rule outcomes:

- private vulnerability reporting is `not_applicable` on a non-public
  repository;
- a setting the owner enforces (`enforced_by_owner`, an org security
  configuration) is `unknown{reason=inherited}` and never written, as
  `branch_ruleset` does for an inherited ruleset;
- code scanning on a private repository without the licence is `unknown`,
  never a fail.

**Not verified:** which App permission each of the three endpoints needs.
Administration read is the expectation; the reads here used an admin
token.

### Observation 5: backlog age needs a control type, a permission and one design decision

On 2027-01-02 this repository had 10 open issues and 12 open pull
requests created before 2026-12-19 (14 days).

- **No Reader method lists issues or pull requests.** `PRObserver` lists
  pull requests by head prefix and its doc says no control uses it.
- **The Evaluation App has no Issues permission.** Pull requests read
  covers open pull requests; issues need Issues read added to
  `EvaluationPermissions`, which every installation's owner has to accept.
- **The shape that fits** is a type `backlog` with rule kinds
  `issues_older_than { days }` and `pull_requests_older_than { days }`,
  neither remediable, so a definition declares four rules (14 and 30 for
  each). Evidence is flat already: `count`, `oldest_days`, `threshold_days`.
  It is evaluated on the schedule, like the API controls.
- **The decision:** a fingerprint covers rule statuses and read digests.
  A digest over the raw list changes whenever anyone opens an issue, so
  every evaluation would count as a change. The read recorded for this
  type has to be the judged outcome (over or under each threshold), not
  the list.
- **What counts** has to be parameters from the start: draft pull
  requests, bot authors (Renovate) and repo-guardian's own remediation
  pull requests (`repo-guardian/` heads) would otherwise fail every
  repository that has a pending fix; a label such as `keep-open` should
  exempt an issue. "Older than" by creation date or by last update is the
  other parameter; creation date is what the ask says.
- It is a different kind of finding from the rest: nothing is
  misconfigured. It will sit in the same compliance percentage unless the
  control is reported apart, which is a UI question for the design.

### Observation 6: other controls worth testing

Possible with today's types (policy only):

- Merge settings: `delete_branch_on_merge`, `allow_update_branch`,
  `allow_auto_merge`, squash-only, `default_branch = "main"` as a
  check-only rule. Three of them are in the example.
- Release-tag ruleset. In the example.
- `LICENSE`, `SECURITY.md`, a pull request template, `.editorconfig` by
  `file` `exists`. The first two are in the example.
- `web_commit_signoff_required`, and `required_signatures` as a ruleset
  rule, where signing is wanted.

Need a new read, in rough order of value:

| Control | Endpoint | Why |
|---|---|---|
| Actions token and pinning | `GET .../actions/permissions` (`allowed_actions`, `sha_pinning_required`) and `.../actions/permissions/workflow` (`default_workflow_permissions`, `can_approve_pull_request_reviews`) | this repository returns `allowed_actions: all`, `sha_pinning_required: false`, `default_workflow_permissions: read`, `can_approve_pull_request_reviews: false`; a read-only default token and no self-approval are the two cheapest supply-chain settings |
| Workflow hygiene | workflow files, through the existing `ListDirectory` and `GetContents` | actions pinned to a SHA, a `permissions:` block, no `pull_request_target` with a checkout of the head; gh-secure's provenance check is one more rule of this type. No new permission |
| Effective default-branch protection | `GET .../rules/branches/{branch}` | answers "is it protected" across repository, org and enterprise rulesets |
| Open alert age | Dependabot, secret scanning and code scanning alerts | the security twin of Observation 5: critical alerts open longer than N days. Needs three more read permissions |
| Access | collaborators with admin, deploy keys with write | outside admins on a repository |
| Environments | `GET .../environments` | a `production` environment has required reviewers |

### Observation 7: language rules have no way to apply to only some repositories

A `repos` block selects by name glob (`match`) and nothing else:
`policy.Repository` is `{Org, Name, Active, Archived, Fork, ParkReason}`
and `Resolve` is pure over it. A Go rule assigned to the org is therefore
evaluated on every repository, and a Terraform repository fails it.

`control.NotApplicable` exists and `custom_properties` already returns it
(`user_account`, `not_component`). The smaller change is a definition-level
gate the control answers itself, for example

```hcl
applies_when {
  any_file = ["go.mod"]
}
```

(or `["workspace.blood"]`, `["MODULE.bazel"]`), with every rule
`not_applicable` when no marker is present, and the markers added to `Reads()` so a push that adds `go.mod` re-evaluates. The
alternative, selecting in the policy by custom property or topic, means
storing those at discovery and makes `Resolve` depend on repository
content. v1 had `when` gates and IMPL-0029 removed them with the engine,
so this is a design decision, not a patch.

Most of the rules also look inside a file, which the `file` type refuses
by design (D6: "anything that looks inside a file is a control type").
Candidates, each a small type or one `toolchain` type with a kind per
ecosystem:

| Repositories | Marker | Rules |
|---|---|---|
| Go | `go.mod` | `.golangci.yml` exists; the `go` directive is at least a floor; a `govulncheck` job exists; Renovate or Dependabot covers `gomod` |
| Terraform | `*.tf`, `.terraform.lock.hcl` | the lock file is committed; `required_version` and every provider are pinned; `.tflint.hcl` exists; no `*.tfstate` or `*.tfvars` in the tree; a plan or scan workflow exists |
| TypeScript / React | `package.json` | exactly one lock file; `packageManager` or `engines` is set; `tsconfig.json` has `strict: true`; no registry token in `.npmrc` |
| Blood workspace | `workspace.blood` | `toolchain` is pinned to an exact version; every `members` entry resolves to a directory, and a glob to at least one; the toolchain `mise.toml` installs is the one `workspace.blood` pins; a workflow builds and tests the workspace; dependencies are pinned and a Renovate config covers them; where the workspace is also a Bazel module, the Bazel rules below apply too |
| Bazel monorepo | `MODULE.bazel` | `.bazelversion` is pinned; `MODULE.bazel.lock` is committed; `CODEOWNERS` covers every top-level package (DESIGN-0034's ownership control); Renovate's `bazel-module` manager is on |

"No `*.tfstate` in the tree" is an `absent` rule over a tree prefix, which
no type has. On org-owned private repositories a push ruleset with
`file_extension_restriction` may do it better; whether `branch_ruleset`
accepts `target = "push"` was not tested, because the homelab account is
a user account.

The table lists candidate checks. None of them ships: no control type
reads `go.mod`, a `.tf` file, `package.json`, `workspace.blood` or
`MODULE.bazel` today.

**Blood.** The marker for a workspace is `workspace.blood` at the root,
read on 2027-01-02 in `donaldgifford/blood-vmm`, `blood-build` and
`blood-labs`. Each is one `Workspace` block with a `members` list (paths,
or globs such as `pkg/*`) and a pinned `toolchain` (`0.0.29` and `0.0.30`
across the three). All three also carry `mise.toml`, `justfile`,
`renovate.json5` and `catalog-info.yaml`. A standalone Blood package
outside a workspace has no confirmed marker (`blood-build` keeps some
under `spikes/`, deliberately not members); that needs its own look
before a rule can select one.

<!--docz:findings:end-->

<!--docz:conclusion:start-->
## Conclusion

**Answer:** Partly. Rulesets for the default branch and release tags,
labels, merge settings, Dependabot alerts and the community files are
policy only, and `examples/policy/homelab` is that policy. Bypass rules
are expressible but depend on one unverified GitHub behaviour. The rest of
gh-secure, backlog age and language rules each need code: in increasing
size, `security_and_analysis` properties, three security-setting reads, a
`backlog` type with a new App permission, and an applicability gate.

<!--docz:conclusion:end-->

<!--docz:recommendation:start-->
## Recommendation

1. Deploy `examples/policy/homelab` to the homelab as shipped, which is
   evaluate-only for both owners, and read the results for
   `donaldgifford/repo-guardian` first. Enable the opt-in only after the
   fixture repositories exist and their evaluate-mode results read right.
2. Run Observation 3's live check: the same ruleset read by both Apps,
   empty and then with a known actor. If the Evaluation App is not given
   the list, change `branch_ruleset` as proposed there before any org
   declares a bypass list; that change and its regression tests are a
   follow-up to PR #273.
3. Say in the controls reference that an omitted `bypass_actors` is not
   checked. The shipped examples now say it in a comment.
4. Build the live suite DESIGN-0040 describes as its own work, after
   steps 1 and 2. It is where the checks below stop being manual.
5. Write one DESIGN for the new control types, in this order:
   `security_and_analysis` properties on `repo_settings`; the three
   security-setting reads; Actions permissions; `backlog`; the
   applicability gate and the first language type. The backlog fingerprint
   and the gate are its two open decisions.
6. Record the App permission each new read needs by testing with the
   Evaluation App, not an admin token, before the design fixes
   `EvaluationPermissions`.

**Live verification still required.** Nothing in this investigation ran
against GitHub as either App or on the homelab:

| What | Where it is specified |
|---|---|
| The shipped policy writes nothing to either owner | Observation 2; `TestHomelabPolicy_Resolution` shows only what it resolves to |
| With the opt-in, only `conf-*` and `bare-*` are written | Observation 2 |
| Whether each App is given `bypass_actors`, empty and with a known actor, and what `matches` then reports | Observation 3 |
| Release tags: create accepted; move to a descendant, forced retarget and delete rejected; an unrelated tag unaffected | Observation 2 |
| A ruleset named `repo-guardian/...` coexists with a repository's own without changing it | Observation 2 |
| The permission each gh-secure endpoint needs for an App | Observation 4 |
| `custom_properties` on an org, once the schema defines `Owner`, `Component` and `JiraProject` | Observation 2 |

**Follow-ups outside PR #273:**

- `branch_ruleset`: `unknown{reason=permission}` for a declared bypass
  list GitHub withheld, with the two pinned tests updated (Observation 3).
- The conformance runner, the Fixture App and `COMPATIBILITY.md`
  (DESIGN-0040).
- The new control types in step 5.

<!--docz:recommendation:end-->

<!--docz:references:start-->
## References

- [gh-secure](https://github.com/GitHubSecurityLab/gh-secure)
- [REST: repository rulesets](https://docs.github.com/en/rest/repos/rules)
- DESIGN-0030 (policy model), DESIGN-0031 (control framework, D6),
  DESIGN-0032 (two Apps), DESIGN-0034 (CODEOWNERS ownership)
- DESIGN-0040 (the live conformance suite)
- `examples/policy/homelab`, `examples/homelab_test.go`,
  `internal/controls/branch_ruleset/bypass_actors_test.go`,
  `docs/usage/controls-reference.md`
- `internal/controls/branch_ruleset/branch_ruleset.go` (`contains`,
  `differences`), `internal/controls/repo_settings/repo_settings.go`
  (`properties`), `internal/control/permissions.go`
  (`EvaluationPermissions`)

<!--docz:references:end-->

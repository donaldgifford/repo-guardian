---
id: INV-0026
title: "Upgrade design-system from 0.3.2 to 0.7.0 and move to npmjs"
status: Concluded
author: Donald Gifford
created: 2026-12-31
---

<!-- markdownlint-disable-file MD025 MD041 -->

# INV-0026: Upgrade design-system from 0.3.2 to 0.7.0 and move to npmjs

<!--toc:start-->
<!-- markdownlint-capture -->
<!-- markdownlint-disable MD013 -->
- [Question](#question)
- [Hypothesis](#hypothesis)
- [Context](#context)
- [Approach](#approach)
- [Environment](#environment)
- [Findings](#findings)
  - [Observation 1: 0.7.0 installs from npmjs with no token](#observation-1-070-installs-from-npmjs-with-no-token)
  - [Observation 2: no source change is needed](#observation-2-no-source-change-is-needed)
  - [Observation 3: the bundle grows only in CSS](#observation-3-the-bundle-grows-only-in-css)
  - [Observation 4: the token plumbing to remove](#observation-4-the-token-plumbing-to-remove)
  - [Observation 5: upstream now ships parts this repository keeps locally](#observation-5-upstream-now-ships-parts-this-repository-keeps-locally)
  - [Observation 6: 0.7.0 has no npm provenance, 0.7.1-next.0 does](#observation-6-070-has-no-npm-provenance-071-next0-does)
  - [Observation 7: what was not verified](#observation-7-what-was-not-verified)
- [Conclusion](#conclusion)
- [Recommendation](#recommendation)
- [References](#references)
<!-- markdownlint-restore -->
<!--toc:end-->

<!--docz:question:start-->
## Question

Can the UI move from `@donaldgifford/design-system` 0.3.2 on GitHub Packages
to 0.7.0 on npmjs without source changes, and what in this repository exists
only because the package needed a registry token?

<!--docz:question:end-->

<!--docz:hypothesis:start-->
## Hypothesis

The bump needs source changes. The package is pre-1.0, four minor releases
have shipped since 0.3.2, and 0.5.0 reworked the tokens, the stylesheet
entries and the sidebar. The registry move itself should be mechanical: drop
the scoped registry from `ui/.npmrc` and regenerate the lockfile.

<!--docz:hypothesis:end-->

<!--docz:context:start-->
## Context

repo-guardian v2.1.1 pins the package at 0.3.2 (IMPL-0037). Upstream has
since released 0.4.0, 0.5.0, 0.6.0 and 0.7.0, and from 0.7.1 publishes to
npmjs, where a public package needs no token. 0.6.0 and 0.7.0 are already
on npmjs; 0.3.2 to 0.5.0 are not.

Nothing proposed the bump. Renovate has a rule for the package
(`renovate.json5`), but its Dependency Dashboard (issue #213) reports
`Failed to look up npm package @donaldgifford/design-system: no-result`:
it has no token for GitHub Packages, so it never saw a newer version.

**Triggered by:** the question, after v2.1.1, whether the newest
repo-guardian uses the newest design system. It does not.

<!--docz:context:end-->

<!--docz:approach:start-->
## Approach

1. Read the upstream release notes for 0.4.0 to 0.7.1-next.0 and the
   package's npmjs metadata.
2. List every place in this repository that names the registry or its
   token.
3. In a worktree with its own `ui/node_modules`: remove the two
   GitHub Packages lines from `ui/.npmrc`, set the pin to 0.7.0, run
   `bun install` with `NPM_TOKEN` unset.
4. Run `typecheck`, `lint`, `test`, `build`, `check:dist` and
   `check:tokens`, then `make test-ui-e2e` and `make test-ui-e2e-visual`,
   and compare the bundle with a build at 0.3.2 from the same worktree.
5. Revert the trial. This investigation commits no change under `ui/`.

<!--docz:approach:end-->

<!--docz:environment:start-->
## Environment

| Component | Version / Value |
| --------- | --------------- |
| repo-guardian | `main` at `0fe340a2` (v2.1.1 plus #264, #266) |
| design-system | 0.3.2 (GitHub Packages) and 0.7.0 (npmjs) |
| bun | 1.3.14 |
| Docker | 29.10.2 |
| Host | macOS, arm64 |

<!--docz:environment:end-->

<!--docz:findings:start-->
## Findings

### Observation 1: 0.7.0 installs from npmjs with no token

With the two `npm.pkg.github.com` lines removed from `ui/.npmrc` and
`NPM_TOKEN` unset, `bun install` succeeded. The lockfile changes in two
places only: the version, and the package entry, which loses its
`https://npm.pkg.github.com/download/...` URL and gains a `sha512`
integrity. The package's own dependencies are identical between 0.3.2 and
0.7.0, so no other package moves.

### Observation 2: no source change is needed

Against 0.7.0, with `ui/web`, `ui/server` and `ui/scripts` untouched:

| Check | Result |
| ----- | ------ |
| `bun run typecheck` | pass |
| `bun run lint` (includes the zod and radix import bans) | pass |
| `bun run test` | 354 pass, 0 fail |
| `bun run build`, `check:dist`, `check:tokens` | pass |
| `make test-ui-e2e` (includes the axe audits) | 48 passed, 4 skipped |
| `make test-ui-e2e-visual` (the 4 skipped: Status, Findings, Orgs, Remediations) | 4 passed |

The hypothesis is refuted. Upstream's notes agree with the result: each
release since 0.3.2 adds parts or optional props, and 0.5.0 states that a
flat sidebar navigation "renders the markup it did in 0.4.0" and that
`globals.css` "compiles to the CSS it did".

The screenshots pass at the configured tolerance (`maxDiffPixelRatio`
0.002) on a stack started from this worktree, so the 0.5.0 token
additions (`--border-strong`, `--surface-pressed`) do not move those four
pages past it. Hover and pressed states are not in the screenshots.

### Observation 3: the bundle grows only in CSS

| Asset | 0.3.2 | 0.7.0 | Change |
| ----- | ----- | ----- | ------ |
| JS | 1,186.85 kB (361.34 kB gzip) | 1,188.26 kB (361.83 kB gzip) | +1.41 kB |
| CSS | 103.17 kB (17.55 kB gzip) | 111.47 kB (19.18 kB gzip) | +8.30 kB |

The string `zod` does not occur in the built JS, so the design-system#11
arrangement still holds. The CSS grows because `globals.css` carries the
classes of every part in the package, and the package has more parts.
0.5.0 (`core.css` with `source(none)`) and 0.6.0 (a stylesheet per part
under `parts/`) exist to let an app take only what it uses.

### Observation 4: the token plumbing to remove

Everything below exists only to hand a token to GitHub Packages:

| Where | What |
| ----- | ---- |
| `ui/.npmrc` | the scoped registry and `_authToken` lines (the whole file) |
| `Makefile` | `UI_NPM_TOKEN`, used by `ui-install` and `docker-build-ui` |
| `ui/Dockerfile` | the `NPM_TOKEN` secret mount on `bun install` |
| `docker-bake.hcl` | the `NPM_TOKEN` secret on the UI targets |
| `.github/workflows/ci.yml` | `NPM_TOKEN` env in three jobs, each with `packages: read` |
| `.github/workflows/ghcr.yml` | `NPM_TOKEN` env on the UI image job |
| `.github/dependabot.yml` | the `github-packages-npm` registry and its use by the `bun` ecosystem |
| Dependabot secret | `GH_PACKAGES_READ_TOKEN`, a classic token, deletable afterwards |
| `ui/README.md` | the "Registry token" section |
| `CLAUDE.md` | the token paragraph under "The design system" |

`ghcr.yml`'s UI job keeps `packages: write` for the image push; only the
`NPM_TOKEN` env goes.

### Observation 5: upstream now ships parts this repository keeps locally

IMPL-0037's rule is that generic parts belong upstream. Three of the
local files it lists now have an upstream counterpart:

| Local | Upstream since |
| ----- | -------------- |
| `SegmentedTabs` | `blocks/segmented-control` (0.4.0) |
| `OptionRows` | `blocks/option-rows` (0.4.0) |
| `common` (`Loading` / `Empty`) | `blocks/inline-state` (0.4.0) |

Whether each is a full replacement was not tested. `SearchTabs` binds
`SegmentedTabs` to the router and would stay local either way.

### Observation 6: 0.7.0 has no npm provenance, 0.7.1-next.0 does

| Version on npmjs | Provenance |
| ---------------- | ---------- |
| 0.6.0 | none |
| 0.7.0 | none |
| 0.7.1-next.0 | SLSA provenance v1 |

Upstream's `release.yml` publishes through npm trusted publishing, and
the one version it has published, 0.7.1-next.0, carries an attestation.
0.6.0 and 0.7.0 reached npmjs on 2026-12-29, three days after 0.7.0's
GitHub release, without one. A published version cannot gain an
attestation afterwards, so the first pin that can be verified is 0.7.1.

### Observation 7: what was not verified

- **The npmjs 0.7.0 tarball against the GitHub Packages one.** Reading
  the GitHub Packages hash needs a token on the command line, which the
  session's permission check refused. The npmjs `dist.shasum` is
  `006be759eaa13802c7a18b1a94152b8c5c5e1b0f`.
- **Renovate after the move.** Removing the scoped registry should let
  the lookup succeed; this was not run.
- **The production image build** (`make docker-build-ui`) without the
  secret mount.

<!--docz:findings:end-->

<!--docz:conclusion:start-->
## Conclusion

**Answer:** Yes

0.7.0 from npmjs is a drop-in replacement for 0.3.2 from GitHub Packages:
one line in `ui/package.json`, two lines out of `ui/.npmrc`, a regenerated
lockfile, and every UI check passes, screenshots included. The work is in
removing the token plumbing (Observation 4), not in the bump.

The move also removes the reason the UI fell four releases behind: with
the package on the default registry, Renovate can see it.

<!--docz:conclusion:end-->

<!--docz:recommendation:start-->
## Recommendation

Do all of it in one pull request, pinned to 0.7.0. It is on npmjs and
tested here. 0.7.1 changes no code; what it adds is provenance
(Observation 6), which is tracked separately below and does not hold
the bump.

1. Pin 0.7.0, delete `ui/.npmrc`, regenerate `ui/bun.lock`.
2. Remove the token plumbing listed in Observation 4, and rewrite the
   two documentation sections to say the package is on npmjs.
3. Replace the three local components in Observation 5 with the upstream
   ones where they fit, per IMPL-0037's rule. One that does not fit stays
   local and says why in its `// Local, not in the design system:` block.
4. Move `ui/web/src/index.css` from `globals.css` to `core.css` plus the
   per-part stylesheets, to take back the 8 kB of CSS and stop it growing
   with each upstream release.
5. Build the UI image locally without the secret before merging, since
   CI's `Docker Build UI` is the only other check of it.
6. Label it by what the release line needs. The UI image changes, so
   `dont-release` would leave the bump unshipped until the next release.

Steps 3 and 4 change markup and CSS, which steps 1 and 2 do not, so the
screenshots and the axe audits are the check on them.

After it merges, delete the `GH_PACKAGES_READ_TOKEN` Dependabot secret
and confirm the lookup warning is gone from the Dependency Dashboard.

Provenance is tracked in two issues:

- **On `donaldgifford/design-system`:**
  [design-system#73](https://github.com/donaldgifford/design-system/issues/73), to
  guarantee provenance on every version from 0.7.1 on. 0.7.0 carries
  none and cannot gain one (Observation 6).
- **On this repository, once the 0.7.0 pull request has merged:** follow
  up on requiring provenance for the pin, linked to the upstream issue.
  It can only be acted on from a pin of 0.7.1 or later.

<!--docz:recommendation:end-->

<!--docz:references:start-->
## References

- [INV-0025](0025-migrating-the-ui-to-the-shared-donaldgifforddesign-system.md),
  [DESIGN-0039](../design/0039-adopting-donaldgifforddesign-system-in-the-ui.md) and
  [IMPL-0037](../impl/0037-adopt-donaldgifforddesign-system-in-the-ui-design-0039.md):
  the adoption of the package
- [design-system releases](https://github.com/donaldgifford/design-system/releases):
  0.4.0 to 0.7.0, and 0.7.1-next.0 (#70) for the move to npmjs
- [The package on npmjs](https://www.npmjs.com/package/@donaldgifford/design-system)
- [Issue #213](https://github.com/donaldgifford/repo-guardian/issues/213), the
  Renovate Dependency Dashboard, for the lookup failure
- [design-system#11](https://github.com/donaldgifford/design-system/issues/11):
  keeping zod out of the bundle

<!--docz:references:end-->

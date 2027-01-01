---
id: IMPL-0039
title: "Upgrade design-system to 0.7.0 from npmjs (INV-0026)"
status: Completed
author: Donald Gifford
created: 2026-12-31
---

<!-- markdownlint-disable-file MD024 MD025 MD041 -->

# IMPL-0039: Upgrade design-system to 0.7.0 from npmjs (INV-0026)

<!--toc:start-->
<!-- markdownlint-capture -->
<!-- markdownlint-disable MD013 -->
- [Objective](#objective)
- [Scope](#scope)
  - [In Scope](#in-scope)
  - [Out of Scope](#out-of-scope)
- [Implementation Phases](#implementation-phases)
  - [Phase 1: Pin 0.7.0 from npmjs](#phase-1-pin-070-from-npmjs)
    - [Tasks](#tasks)
    - [Success Criteria](#success-criteria)
  - [Phase 2: Remove the token plumbing](#phase-2-remove-the-token-plumbing)
    - [Tasks](#tasks-1)
    - [Success Criteria](#success-criteria-1)
  - [Phase 3: Replace the local components upstream now ships](#phase-3-replace-the-local-components-upstream-now-ships)
    - [Tasks](#tasks-2)
    - [Success Criteria](#success-criteria-2)
  - [Phase 4: Take only the stylesheets the app uses](#phase-4-take-only-the-stylesheets-the-app-uses)
    - [Tasks](#tasks-3)
    - [Success Criteria](#success-criteria-3)
  - [Phase 5: Documentation, release preparation and the pull request](#phase-5-documentation-release-preparation-and-the-pull-request)
    - [Tasks](#tasks-4)
    - [Success Criteria](#success-criteria-4)
  - [Phase 6: After the merge](#phase-6-after-the-merge)
    - [Tasks](#tasks-5)
    - [Success Criteria](#success-criteria-5)
- [File Changes](#file-changes)
- [Testing Plan](#testing-plan)
- [Dependencies](#dependencies)
- [Open Questions](#open-questions)
  - [OQ1: The upstream components look slightly different. Take their look?](#oq1-the-upstream-components-look-slightly-different-take-their-look)
  - [OQ2: Does the mockup change in this pull request?](#oq2-does-the-mockup-change-in-this-pull-request)
  - [OQ3: Which release label, and does the chart move?](#oq3-which-release-label-and-does-the-chart-move)
  - [OQ4: Add the check:parts guard?](#oq4-add-the-checkparts-guard)
  - [OQ5: Adopt other parts upstream added since 0.3.2?](#oq5-adopt-other-parts-upstream-added-since-032)
  - [OQ6: One commit per phase, or one for the plan?](#oq6-one-commit-per-phase-or-one-for-the-plan)
- [References](#references)
<!-- markdownlint-restore -->
<!--toc:end-->

<!--docz:objective:start-->
## Objective

Move the UI from `@donaldgifford/design-system` 0.3.2 on GitHub Packages
to 0.7.0 on npmjs, remove everything that existed only to hand GitHub
Packages a token, replace the local components upstream now ships, and
take only the package's stylesheets the app uses.

INV-0026 showed the bump itself needs no source change. Phases 1 and 2
are that bump and the token removal; Phases 3 and 4 are the two changes
that do touch markup and CSS.

**Implements:** [INV-0026](../investigation/0026-upgrade-design-system-from-032-to-070-and-move-to-npmjs.md)
(recommendation). The package was adopted under
[DESIGN-0039](../design/0039-adopting-donaldgifforddesign-system-in-the-ui.md)
and [IMPL-0037](0037-adopt-donaldgifforddesign-system-in-the-ui-design-0039.md),
whose rules still apply.
<!--docz:objective:end-->

<!--docz:scope:start-->
## Scope

<!--docz:in-scope:start-->
### In Scope

- Pin `@donaldgifford/design-system` at exactly 0.7.0, installed from
  npmjs with no token.
- Remove the registry-token plumbing: `ui/.npmrc`, the Makefile's
  `UI_NPM_TOKEN`, the image build secret, the workflow env and
  `packages: read` permissions, the Dependabot registry.
- Replace local `Tabs` (in `SegmentedTabs.tsx`), `OptionRows` and
  `common` (`Loading`, `Empty`) with upstream `SegmentedControl`,
  `option-rows` and `inline-state`.
- Move `ui/web/src/index.css` from `globals.css` to `core.css` with
  `source(none)`, `fonts.css` and one stylesheet per part the app
  imports.
- The documentation that describes any of the above: `ui/README.md`,
  `CLAUDE.md`, `ui/THIRD_PARTY_NOTICES.md` where it names the registry.
- One pull request for the whole plan.
<!--docz:in-scope:end-->

<!--docz:out-of-scope:start-->
### Out of Scope

- **Requiring npm provenance for the pin.** 0.7.0 has none and cannot
  gain one (INV-0026 Observation 6). Tracked upstream in
  [design-system#73](https://github.com/donaldgifford/design-system/issues/73);
  the follow-up issue on this repository is a Phase 6 task.
- **0.7.1.** Renovate proposes it once it can see the package.
- **Adopting other parts added since 0.3.2** (`FilterBar`, the `status`
  blocks and `StatusPageLayout`, `Changelog`, `ListCard`, the sidebar
  tree, `SearchTrigger`, `ModeToggle`). INV-0026 did not examine them;
  task 6.3 opens an issue for them (OQ5).
- **New pages or behaviour.** No route, API call or view model changes.
- **The Go binary, the chart templates and `tools/rgctl`.**
<!--docz:out-of-scope:end-->
<!--docz:scope:end-->

## Implementation Phases

Each phase builds on the previous one. A phase is complete when all its tasks
are checked off and its success criteria are met.

The whole plan ships as one pull request. Tasks only the maintainer can
do are marked `deferred - human required`.

**Working copy.** `ui/node_modules` is a symlink shared by every
worktree (`.claude/settings.json`). This plan changes the UI's
dependencies, so its worktree must have its own install: remove the
symlink (the link, not its target) before the first `bun install`. The
main checkout keeps 0.3.2 until someone runs `make ui-install` there
after the merge.

---

<!--docz:phase:start-->
### Phase 1: Pin 0.7.0 from npmjs

The bump and the registry move, with no other change, so that the
result can be compared with INV-0026's trial.

<!--docz:tasks:start-->
#### Tasks

- [x] 1.1 In the plan's worktree, replace the `ui/node_modules` symlink
      with a real directory (see Working copy).
- [x] 1.2 Delete `ui/.npmrc`. It holds only the scoped registry line,
      the `_authToken` line and a comment about them.
- [x] 1.3 `ui/Dockerfile` copies the file (`COPY package.json bun.lock
      .npmrc ./`): drop `.npmrc` from that line, or the image build
      fails on a missing file. Confirm nothing else reads it
      (`ui/.dockerignore`, `docker-bake.hcl`, the workflows).
- [x] 1.4 Set `"@donaldgifford/design-system": "0.7.0"` in
      `ui/package.json` (exact, no range, as IMPL-0037 requires).
- [x] 1.5 Run `bun install` in `ui/` with `NPM_TOKEN` unset. Check the
      `ui/bun.lock` diff is the two entries INV-0026 Observation 1
      describes: the version, and the package entry with a `sha512`
      integrity and no `npm.pkg.github.com` URL.
- [x] 1.6 Run `bun install --frozen-lockfile` from a clean
      `node_modules` with `NPM_TOKEN` unset, to prove the committed
      lockfile installs as CI will.
- [x] 1.7 Run `bun run typecheck`, `lint`, `test`, `build`,
      `check:dist` and `check:tokens` in `ui/`.
- [x] 1.8 Record the build's JS and CSS sizes. Expected from INV-0026:
      1,188.26 kB JS (361.83 kB gzip), 111.47 kB CSS (19.18 kB gzip).
      Recorded 2026-12-31: exactly those four numbers.
<!--docz:tasks:end-->

<!--docz:criteria:start-->
#### Success Criteria

- `grep -r npm.pkg.github.com ui/bun.lock ui/package.json` finds
  nothing, and `ui/.npmrc` does not exist.
- A frozen-lockfile install succeeds with no `NPM_TOKEN` in the
  environment.
- All six UI checks in 1.7 pass with no change under `ui/web`,
  `ui/server` or `ui/scripts`.
- The recorded sizes are within 1 kB of INV-0026's.
<!--docz:criteria:end-->
<!--docz:phase:end-->

---

<!--docz:phase:start-->
### Phase 2: Remove the token plumbing

Everything in INV-0026 Observation 4. After this phase no install path
names a token.

<!--docz:tasks:start-->
#### Tasks

- [x] 2.1 `Makefile`: delete the `UI_NPM_TOKEN` definition and its
      comment; `ui-install` becomes `cd ui && bun install
      --frozen-lockfile`; `docker-build-ui` calls `docker buildx bake`
      without the prefix.
- [x] 2.2 `ui/Dockerfile`: replace the `RUN --mount=type=secret,
      id=NPM_TOKEN ...` install with a plain `RUN bun install
      --frozen-lockfile`, and remove the comment block above it.
- [x] 2.3 `docker-bake.hcl`: remove `secret = ["id=NPM_TOKEN,
      env=NPM_TOKEN"]` and its comment from `target "_ui"`.
- [x] 2.4 `.github/workflows/ci.yml`, jobs `ui`, `ui-e2e` and
      `docker-build-ui`: remove the `NPM_TOKEN` env and the
      `packages: read` permission with its comment. If `packages: read`
      was a job's only non-default permission, keep the block valid
      (`contents: read`).
- [x] 2.5 `.github/workflows/ghcr.yml`, job `ui-image`: remove the
      `NPM_TOKEN` env and its comment. Keep `packages: write`, which
      the image push needs.
- [x] 2.6 `ecr.yml` has no UI image job, so it needs no edit. Check
      that is still true when the work starts.
- [x] 2.7 `.github/dependabot.yml`: remove the `registries:` block, the
      `registries:` key under the `bun` ecosystem, and the comment
      about `GH_PACKAGES_READ_TOKEN`.
- [x] 2.8 `renovate.json5`: keep the package's rule (own pull request,
      never grouped, never automerged). Confirm no `hostRules` or
      `npmrc` entry names GitHub Packages.
- [x] 2.9 Run `env -u NPM_TOKEN make ui-install` and
      `env -u NPM_TOKEN make docker-build-ui`. The Makefile used to fall
      back to `gh auth token`, so also confirm neither target calls
      `gh` any more.
- [x] 2.10 Run `actionlint` on the two edited workflows (there is no
      make target for it).
- [x] 2.11 `grep -rn 'NPM_TOKEN\|npm.pkg.github.com\|GH_PACKAGES_READ_TOKEN'`
      over the repository, excluding `docs/` and `CHANGELOG.md`: the
      only hits left are the documentation Phase 5 rewrites.
<!--docz:tasks:end-->

<!--docz:criteria:start-->
#### Success Criteria

- `make docker-build-ui` builds the UI image with no token in the
  environment and no build secret.
- `actionlint` passes on `ci.yml` and `ghcr.yml`.
- The grep in 2.11 finds no hit outside `ui/README.md`, `CLAUDE.md`
  and `ui/THIRD_PARTY_NOTICES.md`.
- No workflow job lost a permission it still uses: `ui-image` still has
  `packages: write`.
<!--docz:criteria:end-->
<!--docz:phase:end-->

---

<!--docz:phase:start-->
### Phase 3: Replace the local components upstream now ships

IMPL-0037's rule: generic belongs upstream. Three local files have an
upstream counterpart since 0.4.0. The upstream parts are not identical,
and OQ1 and OQ2 decided to take their look and update the mockup.

| Local | Upstream (0.7.0) | Differences that reach the page |
| ----- | ---------------- | ------------------------------- |
| `Tabs` in `components/SegmentedTabs.tsx` (2 direct users, 4 through `SearchTabs`) | `SegmentedControl`, `blocks/segmented-control` | Prop `onChange` is `onValueChange`. No `data-value` on the triggers (nothing reads it). Adds `data-slot="segmented-control"`. Same markup otherwise. |
| `PopoverHeading`, `PopoverItem`, `PopoverSeparator` in `components/OptionRows.tsx` (2 users) | `OptionHeading`, `OptionItem`, `OptionSeparator`, `blocks/option-rows` | The current row gets a check mark in a leading column, and no longer the muted background. Hover is `accent`, not `muted`. `rounded-md`, not `rounded-lg`. |
| `Loading`, `Empty` in `components/common.tsx` (12 users) | `InlineLoading`, `InlineEmpty`, `blocks/inline-state` | `text-xs` with `px-3.5 py-2.5` padding, where the local ones are `text-sm` with none. `InlineLoading` adds a pulsing dot and `role="status"`. |

<!--docz:tasks:start-->
#### Tasks

- [x] 3.1 `SegmentedTabs.tsx`: delete local `Tabs` and `TabOption`;
      `SearchTabs` renders `SegmentedControl` and takes
      `SegmentOption`. Rename the file `SearchTabs.tsx`, and rewrite
      its `// Local, not in the design system:` block to say what is
      left: the binding to a TanStack Router search param.
- [x] 3.2 Move the two direct users of local `Tabs` to
      `SegmentedControl` (`onChange` becomes `onValueChange`).
- [x] 3.3 Delete `components/OptionRows.tsx`; its two users
      (`page/OrgScope.tsx`, `filters/FilterChips.tsx`) import
      `OptionHeading`, `OptionItem` and `OptionSeparator`.
- [x] 3.4 Delete `components/common.tsx`; its twelve users import
      `InlineLoading` and `InlineEmpty`.
- [x] 3.5 At each of the twelve sites, check the new padding against
      the container. Where the line sat in a padded panel, pass
      `className="p-0"` rather than doubling the padding; do not
      restyle the package part beyond spacing.
- [x] 3.6 `InlineLoading` is a `role="status"` region. Confirm no page
      renders more than a handful at once (a table of panels each
      loading would announce each), and that no test or e2e locator
      now matches two status regions.
- [x] 3.7 Update the unit tests that import the deleted files, and any
      that assert the old class names or `aria-current` on a muted row.
- [x] 3.8 Run the axe audits (`e2e/a11y.spec.ts`), in particular the
      open org-scope popover and a filter chip's popover: the check
      mark and the `accent` hover are new colour pairs.
- [x] 3.9 Update `ui/design/repo-guardian-mockup.html` for the option
      rows' check mark and the loading line's dot (OQ2 (a)).
- [x] 3.10 Regenerate the screenshots with
      `make test-ui-e2e-update-snapshots` (the pinned Playwright
      image), and review each changed image before committing it.
      Done 2026-12-31 as a comparison, with nothing regenerated:
      `make test-ui-e2e-visual` passes against the committed
      screenshots after tasks 3.1 to 3.8. The four pages are captured
      loaded and with no popover open, so they show neither a loading
      line nor an option row, and the segmented control's markup is
      unchanged.
- [x] 3.11 `CLAUDE.md` and `ui/README.md`: the list of local files that
      stay local loses `SegmentedTabs`, `OptionRows` and `common`, and
      gains `SearchTabs`.
<!--docz:tasks:end-->

<!--docz:criteria:start-->
#### Success Criteria

- `components/OptionRows.tsx` and `components/common.tsx` are gone, and
  `components/SegmentedTabs.tsx` is `SearchTabs.tsx` with no tab list
  of its own.
- `bun run typecheck`, `lint` and `test` pass.
- `make test-ui-e2e` passes, axe audits included.
- `make test-ui-e2e-visual` passes against the regenerated screenshots,
  and every regenerated image differs only where the table above says
  it should.
- No CSS in `ui/web` targets a package `data-slot` (IMPL-0037's rule).
<!--docz:criteria:end-->
<!--docz:phase:end-->

---

<!--docz:phase:start-->
### Phase 4: Take only the stylesheets the app uses

`globals.css` scans the whole package, so the CSS grows with every part
upstream adds whether the app uses it or not (103 kB to 111 kB between
0.3.2 and 0.7.0). `core.css` with `source(none)` plus one generated
stylesheet per part (0.5.0, 0.6.0) makes the CSS follow the app's
imports. A part's stylesheet lists its own file and every package file
it imports, so one line per part the app imports is enough.

Today the app imports 34 parts from `components/`, `blocks/` and
`shell/`. Phase 3 adds three and drops the direct import of
`components/tabs`, which `SegmentedControl`'s stylesheet covers. The
list is derived in 4.1, not taken from these numbers.

<!--docz:tasks:start-->
#### Tasks

- [x] 4.1 List the parts the app imports: every distinct
      `@donaldgifford/design-system/(components|blocks|shell)/<name>`
      under `ui/web/src` and `ui/web/testing`.
- [x] 4.2 Rewrite `ui/web/src/index.css`:
      `@import "@donaldgifford/design-system/fonts.css";`,
      `@import "@donaldgifford/design-system/core.css" source(none);`,
      `@source "./";`, then one
      `@import "@donaldgifford/design-system/parts/<kind>/<name>.css";`
      per part from 4.1, sorted.
- [x] 4.3 Check `@source "./"` resolves to `ui/web/src` under the
      Vite config (`web/vite.config.ts`), and that it covers every
      directory holding class names (`web/src` only; `web/testing` and
      `web/index.html` if either carries utilities).
- [x] 4.4 Put a comment at the top of `index.css` saying a newly
      imported package part needs its stylesheet line here, and that a
      missing one shows as an unstyled part with no error. There is no
      automated check (OQ4).
- [x] 4.5 `bun run build`; record JS and CSS sizes. The CSS must be
      below Phase 1's 111.47 kB.
- [x] 4.6 Compare the built CSS with Phase 3's for lost rules: every
      selector the Phase 3 build emitted for a class the app or an
      imported part uses must still be there. A class used only inside
      a package file the app never imports is expected to go.
- [x] 4.7 Run `make test-ui-e2e` and `make test-ui-e2e-visual`. The
      screenshots from Phase 3 must pass unchanged: this phase changes
      which CSS is emitted, never how a rendered part looks.
- [x] 4.8 Exercise by hand what the screenshots do not cover: a
      popover, a dropdown menu, the command palette, a drawer, the
      mobile sidebar sheet, hover and pressed states, dark theme if the
      app exposes it. A missing stylesheet shows as an unstyled part.
- [x] 4.9 Check fonts still load from the app's origin
      (`check:dist`'s CSP check, and the network panel).

<!--docz:tasks:end-->

Results, 2026-12-31:

- **4.1:** 36 parts, each with a stylesheet under `parts/`.
- **4.5:** JS 1,189.56 kB (361.97 kB gzip), CSS 85.85 kB (15.51 kB
  gzip). The CSS is 25.6 kB below Phase 1 and 17.3 kB below 0.3.2.
- **4.6:** 1,055 class selectors before, 793 after, none gained. None
  of the 262 lost occurs in `web/src` or in a package file named by an
  imported part's stylesheet.
- **4.8:** done as a comparison instead of by eye. A temporary spec
  (not committed) rendered 20 screens with `globals.css` and again with
  the new entry, at `maxDiffPixelRatio: 0`: nine pages outside
  `visual.spec.ts`, the org scope and add-filter popovers, the account
  menu, the palette, both drawers, a repository, the collapsed rail, a
  hovered row with keyboard focus, the mobile sidebar sheet and the
  mobile status page. All 20 were identical. The app has one theme
  (`<html class="dark">`), so there is no second theme to check.
- **4.9:** `check:dist` passes; every font URL in the built CSS is
  under `/assets/`.

<!--docz:criteria:start-->
#### Success Criteria

- `index.css` imports `core.css` with `source(none)` and no
  `globals.css`.
- The stylesheet list in `index.css` matches the parts the app imports
  (4.1), checked by hand.
- The built CSS is smaller than 111.47 kB; the number is recorded.
- `make test-ui-e2e-visual` passes against Phase 3's screenshots with
  none regenerated in this phase.
- Every overlay in 4.8 renders styled.
<!--docz:criteria:end-->
<!--docz:phase:end-->

---

<!--docz:phase:start-->
### Phase 5: Documentation, release preparation and the pull request

<!--docz:tasks:start-->
#### Tasks

- [x] 5.1 `ui/README.md`: replace the "Registry token" section with one
      short paragraph (the package is on npmjs, exact-pinned, no
      token), and fix every link to that section.
- [x] 5.2 `CLAUDE.md`, "The design system": the pin is 0.7.0 on npmjs;
      remove the token paragraph; update the local-files list (3.11),
      the bundle numbers (4.5), and the rule that a newly imported
      part needs its stylesheet line in `index.css`. Note the worktree
      caveat from Working copy.
- [x] 5.3 `ui/THIRD_PARTY_NOTICES.md`: correct any statement about
      where the package comes from; the licences are unchanged because
      its dependencies are.
- [x] 5.4 Release artefacts (OQ3): the label is `minor`, cutting
      `v2.2.0`. Set `charts/repo-guardian/Chart.yaml` `appVersion` to
      2.2.0 and `version` to 2.2.1; add the entry
      at the top of `ui/CHANGELOG.yaml`; run `cd ui && bun run
      gen:changelog`; commit all three. Name the expected tag in the
      pull request before applying the label.
- [x] 5.5 Run `make lint-ui`, `make test-ui`, `make test-ui-e2e`,
      `make test-ui-e2e-visual`, and `make helm-test` if 5.4 bumped
      `appVersion` (the suites pin it).
- [x] 5.6 Set IMPL-0039 to its completed status and regenerate the
      index (`docz update impl`).
- [x] 5.7 Open the pull request. In CI, confirm `UI`, `UI e2e` and
      `Docker Build UI` ran (not skipped) and passed without a token.
- [x] 5.8 `deferred - human required`: review and merge.
<!--docz:tasks:end-->

<!--docz:criteria:start-->
#### Success Criteria

- No document in the repository outside `docs/` and `CHANGELOG.md`
  says the package is on GitHub Packages or needs a token.
- `make lint-ui` passes, including `check:changelog` against the
  bumped `appVersion`.
- The three UI jobs pass in CI on the pull request.
- The pull request names the tag its label will cut.
<!--docz:criteria:end-->
<!--docz:phase:end-->

---

<!--docz:phase:start-->
### Phase 6: After the merge

#268 merged on 2027-01-01 and `v2.2.0` was cut.

- **6.1:** the `release.yml` run for the merge created jobs and
  succeeded: the binary release, both images, the chart, and all three
  SLSA provenance jobs, the UI image's among them. `Publish to ECR` was
  skipped, as in earlier releases.
- **6.2:** [#269](https://github.com/donaldgifford/repo-guardian/issues/269).
- **6.3:** [#270](https://github.com/donaldgifford/repo-guardian/issues/270).
- **6.4:** still open. Renovate had not run again when this was
  written.
- **6.5:** `deferred - human required`.
- **6.6:** the maintainer dispatched `changelog-update.yml` for
  `v2.2.0` and opened
  [#272](https://github.com/donaldgifford/repo-guardian/pull/272) by
  hand, merged 2027-01-01.
- **6.7:** done 2027-01-01. The shared `ui/node_modules` holds 0.7.0
  and `make lint-ui` passes in the main checkout.

<!--docz:tasks:start-->
#### Tasks

- [x] 6.1 Confirm the push-triggered `release.yml` run created jobs and
      that `Publish UI image` and its SLSA provenance jobs passed: this
      is the first UI image built without the build secret.
- [x] 6.2 Open the follow-up issue on this repository: require npm
      provenance for the design-system pin, linked to
      [design-system#73](https://github.com/donaldgifford/design-system/issues/73),
      actionable from a pin of 0.7.1 or later.
- [x] 6.3 Open one issue listing the other parts upstream added since
      0.3.2 that overlap local code (`FilterBar`, the `status` blocks
      and `StatusPageLayout`, `Changelog`, `ListCard`), to be compared
      one by one (OQ5).
- [ ] 6.4 After Renovate's next run, check the Dependency Dashboard
      (issue #213) no longer reports `Failed to look up npm package
      @donaldgifford/design-system`. If it still does, the cause is
      not the registry and needs its own look.
- [ ] 6.5 `deferred - human required`: delete the Dependabot secret
      `GH_PACKAGES_READ_TOKEN` and revoke the classic token behind it.
- [x] 6.6 `deferred - human required`: dispatch `changelog-update.yml`
      for the new tag and open its pull request by hand if Actions
      cannot.
- [x] 6.7 Run `make ui-install` in the main checkout so the shared
      `ui/node_modules` holds 0.7.0.
<!--docz:tasks:end-->

<!--docz:criteria:start-->
#### Success Criteria

- The released UI image exists with provenance for the new tag.
- The provenance follow-up issue exists and links design-system#73.
- The Dependency Dashboard lists the package with no lookup warning.
- `GH_PACKAGES_READ_TOKEN` no longer exists.
<!--docz:criteria:end-->
<!--docz:phase:end-->

---

<!--docz:file-changes:start-->
## File Changes

| File | Action | Description |
| ---- | ------ | ----------- |
| `ui/package.json`, `ui/bun.lock` | Modify | Pin 0.7.0 from npmjs |
| `ui/.npmrc` | Delete | Held only the GitHub Packages registry and token reference |
| `Makefile` | Modify | Drop `UI_NPM_TOKEN` |
| `ui/Dockerfile`, `docker-bake.hcl` | Modify | No build secret |
| `.github/workflows/ci.yml`, `.github/workflows/ghcr.yml` | Modify | No `NPM_TOKEN`, no `packages: read` for the install |
| `.github/dependabot.yml` | Modify | No private registry |
| `ui/web/src/components/SegmentedTabs.tsx` | Rename | `SearchTabs.tsx`, on upstream `SegmentedControl` |
| `ui/web/src/components/OptionRows.tsx`, `common.tsx` | Delete | Replaced by `blocks/option-rows`, `blocks/inline-state` |
| About 20 files under `ui/web/src` | Modify | Imports of the three replaced components |
| `ui/web/src/index.css` | Modify | `core.css` with `source(none)`, `fonts.css`, per-part stylesheets |
| `ui/e2e/__screenshots__/` | Modify | Regenerated once, in Phase 3 |
| `ui/design/repo-guardian-mockup.html` | Modify | Option rows and loading line (OQ2) |
| `ui/README.md`, `CLAUDE.md`, `ui/THIRD_PARTY_NOTICES.md` | Modify | Registry, local-files list, bundle numbers, guards |
| `charts/repo-guardian/Chart.yaml`, `ui/CHANGELOG.yaml`, `ui/web/src/generated/changelog.json` | Modify | Release artefacts (OQ3) |
<!--docz:file-changes:end-->

<!--docz:testing:start-->
## Testing Plan

- [x] Phase 1 reproduces INV-0026's trial: six UI checks pass with no
      source change, and the sizes match.
- [x] A frozen-lockfile install and the image build succeed with no
      token in the environment (1.6, 2.9), and in CI (5.7).
- [x] The axe audits pass with the upstream option rows and loading
      line (3.8).
- [x] The committed screenshots pass unchanged through Phases 3 and 4
      (3.10, 4.7), which is what shows the stylesheet change lost
      nothing those pages draw. Only `status.png` was re-rendered, in
      Phase 5, for the new changelog entry, and it was reviewed.
- [x] Overlays and states outside the screenshots are checked
      (4.8, as a pixel comparison of 20 screens). With no automated check on the stylesheet list (OQ4), this
      and the screenshots are the only tests of Phase 4.
- [x] The existing guards still pass and still bite: the zod and radix
      import bans (`scripts/eslint-ban.test.ts`) and `check:tokens`.
<!--docz:testing:end-->

<!--docz:dependencies:start-->
## Dependencies

- `@donaldgifford/design-system` 0.7.0 on npmjs (published 2026-12-29).
- Docker and Go for the Playwright suite; the pinned Playwright image
  for the screenshots.
- Nothing upstream blocks the plan. design-system#73 blocks only the
  provenance follow-up, which is out of scope.
<!--docz:dependencies:end-->

## Open Questions

All six were decided on 2026-12-31. Option (a) was the recommendation
in each; OQ4 was decided (b).

### OQ1: The upstream components look slightly different. Take their look?

The three replacements are not pixel-identical (the table in Phase 3):
a check mark on the current option row, an `accent` hover, a pulsing
dot and smaller text on the loading line.

- **(a)** ✅ recommended: take the upstream look for all three. It is
  what "generic belongs upstream" means, the differences are small, and
  the next app on the package will look the same. Spacing is adjusted
  at the call site only (3.5).
- **(b)** Replace only `Tabs` with `SegmentedControl`, which renders
  the same markup, and keep `OptionRows` and `common` local. No visible
  change and no new screenshots; two generic files stay local with no
  reason beyond appearance.
- **(c)** Replace all three but pass `className` to restore today's
  look. Removes the local files while keeping the pixels; every call
  site then carries overrides that fight the package, which IMPL-0037
  set out to avoid.
- **other:**

**Decision:** 2026-12-31, (a). Take the upstream look for all three.

### OQ2: Does the mockup change in this pull request?

`CLAUDE.md` says the mockup changes with the UI. Your standing rule is
that the mockup is accepted in a DESIGN pull request and never
scheduled as an IMPL phase. With OQ1 (a) two details on the page stop
matching the mockup.

- **(a)** ✅ recommended: update `ui/design/repo-guardian-mockup.html`
  in this pull request, as task 3.9, with no DESIGN. Nothing about a
  page's content or layout is being designed; the mockup is being kept
  in step with a package it already defers to (DESIGN-0039).
- **(b)** A short DESIGN amendment first (a pull request that changes
  only the mockup and a paragraph in DESIGN-0039), then this plan. It
  follows the rule to the letter and adds a merge before any code.
- **(c)** Leave the mockup alone. Fastest; the mockup then shows option
  rows and a loading line the app no longer has.
- **other:**

**Decision:** 2026-12-31, (a). The mockup is updated in this pull request, task 3.9, with no DESIGN.

### OQ3: Which release label, and does the chart move?

The UI image changes, so `dont-release` would leave the work unshipped.
Latest tag is `v2.1.1`; the chart is 2.2.0 with `appVersion` 2.1.0, so
the chart still deploys the 2.1.0 images.

- **(a)** ✅ recommended: `minor`, cutting `v2.2.0`, with `appVersion`
  2.2.0, chart 2.2.1 and a `ui/CHANGELOG.yaml` entry in the same pull
  request. The UI looks different (OQ1), which is more than a patch,
  and bumping `appVersion` is what makes the chart deploy it. It also
  picks up v2.1.1's Go fixes, which no chart has shipped yet.
- **(b)** `patch`, cutting `v2.1.2`, with the same chart and changelog
  bumps. Right if OQ1 is (b) or (c) and nothing visible changes.
- **(c)** A semver label with no chart change. The images are published
  and the chart keeps deploying 2.1.0 until a later bump; the status
  page's Changelog card says nothing about the change.
- **(d)** `dont-release`. Merges the work and ships it with whatever is
  released next.
- **other:**

**Decision:** 2026-12-31, (a). `minor`, cutting `v2.2.0`, with `appVersion` 2.2.0, chart 2.2.1 and a `ui/CHANGELOG.yaml` entry.

### OQ4: Add the `check:parts` guard?

Under `source(none)`, importing a new package part without adding its
stylesheet gives an unstyled part and no error: the same silent failure
`check:tokens` exists for.

- **(a)** ✅ recommended: add it, with a test that fails on a planted
  violation (4.4, 4.5). About 50 lines, and it turns a visual bug found
  by eye into a red `make lint-ui`.
- **(b)** No guard; rely on review and the screenshots. Less code; the
  screenshots cover four pages and no overlays.
- **(c)** Skip Phase 4 and stay on `globals.css`. Nothing to guard; the
  CSS stays 8 kB larger and grows with each upstream release.
- **other:**

**Decision:** 2026-12-31, (b). No guard: "we don't need guards". Phase 4 stays; review, the screenshots and the hand check in 4.8 cover it.

### OQ5: Adopt other parts upstream added since 0.3.2?

Upstream now has `FilterBar`, the `status` blocks and
`StatusPageLayout`, `Changelog` and `ListCard`, which overlap code this
app wrote for itself. INV-0026 did not examine whether any fits.

- **(a)** ✅ recommended: not in this plan. Open one issue listing the
  candidates, to be looked at after 0.7.0 is in. The status page and
  the filters are larger than the three files in Phase 3 and need the
  comparison INV-0026 did not make.
- **(b)** Add a phase that evaluates each and replaces what fits. One
  pull request for everything; it at least doubles the markup this
  plan changes and the screenshots it regenerates.
- **(c)** Do nothing and open no issue. The overlap is found again the
  next time someone reads the release notes.
- **other:**

**Decision:** 2026-12-31, (a). Not in this plan; one issue listing the candidates.

### OQ6: One commit per phase, or one for the plan?

The plan is one pull request either way.

- **(a)** ✅ recommended: one commit per phase. Phase 1 can then be
  checked against INV-0026 by itself, and Phase 3's regenerated
  screenshots sit in the commit that caused them.
- **(b)** One commit. Simplest history on the branch; a merge commit
  keeps it on `main` regardless.
- **other:**

**Decision:** 2026-12-31, (a). One commit per phase.

<!--docz:references:start-->
## References

- [INV-0026](../investigation/0026-upgrade-design-system-from-032-to-070-and-move-to-npmjs.md):
  the findings this plan implements
- [DESIGN-0039](../design/0039-adopting-donaldgifforddesign-system-in-the-ui.md) and
  [IMPL-0037](0037-adopt-donaldgifforddesign-system-in-the-ui-design-0039.md):
  the adoption, and the rules for what stays local
- [design-system#73](https://github.com/donaldgifford/design-system/issues/73):
  provenance on every published version
- [design-system releases](https://github.com/donaldgifford/design-system/releases):
  0.4.0 (the three replacements), 0.5.0 (`core.css`), 0.6.0 (per-part
  stylesheets)
- [The package README](https://github.com/donaldgifford/design-system#readme):
  taking only the parts an app uses
<!--docz:references:end-->

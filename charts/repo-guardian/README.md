# repo-guardian

GitHub App that automates repository onboarding and compliance

repo-guardian 2.x evaluates every repository in your GitHub
organisations against a controls policy kept as a directory
(`enterprise.hcl`, `catalogue/`, `orgs/`, `templates/`), records who
is compliant with which control and why not, and, for assignments in
`mode = "remediate"`, opens one pull request per control or makes the
API change that fixes it. It runs as separate roles: `ingest` for the
webhooks, an `evaluator` holding the read-only Evaluation App, a
`remediator` holding the Remediation App, a read-only `api` and the
business UI, all on a Temporal cluster you run and a Postgres database
this chart can bake, manage through CloudNativePG or point at.

Chart 2.x is a fresh install: it refuses every 1.x value at render
time, naming the key and the migration section that replaces it. The
walk-through is
[Getting started](https://donaldgifford.github.io/repo-guardian/usage/getting-started/);
how to verify the chart and images is in
[Verifying releases](https://donaldgifford.github.io/repo-guardian/operations/verifying-releases/).

## Installation

The chart is published as an OCI artifact to two registries — pick
whichever you prefer. Both are signed with cosign keyless and ship
SLSA Level 3 provenance attestations.

**GHCR (public, anonymous pull):**

```bash
helm install repo-guardian \
  oci://ghcr.io/donaldgifford/charts/repo-guardian \
  --version 2.1.0 \
  --namespace repo-guardian \
  --create-namespace \
  -f values.yaml
```

**ECR (private; requires AWS auth):**

```bash
aws ecr get-login-password --region <region> | \
  helm registry login <account>.dkr.ecr.<region>.amazonaws.com \
    --username AWS --password-stdin

helm install repo-guardian \
  oci://<account>.dkr.ecr.<region>.amazonaws.com/repo-guardian-chart \
  --version 2.1.0 \
  --namespace repo-guardian \
  --create-namespace \
  -f values.yaml
```

## Prerequisites

- Kubernetes 1.28+
- Helm 3.14+ or 4.x (OCI support)
- A Temporal cluster the pods can reach (`temporal.address`); see
  `contrib/temporal/` for a pinned install
- An Evaluation App (read-only) and, to remediate, a Remediation App;
  the permission and event tables are in
  `docs/operations/v2-onboarding.md`. The Remediation App always needs
  Contents and Pull requests write. It needs **Workflows: write only
  when the policy has a control that writes under `.github/workflows/`**
  (an `apply = "workflow"` control, or a file control whose file lives
  there): GitHub refuses those commits on Contents write alone, and the
  remediator holds the control with `hold = permission`. The remediator
  logs the set its policy needs at startup (`Remediation App
  permissions required`).

## Quick Start

1. Create a values file with the Evaluation App and a policy directory:

```yaml
temporal:
  address: temporal-frontend.temporal.svc.cluster.local:7233

github:
  eval:
    appId: "YOUR_EVALUATION_APP_ID"
    # Secret with keys `private-key` and `webhook-secret`.
    existingSecret: repo-guardian-eval

policy:
  files:
    enterprise.hcl: |
      enterprise {}
    orgs:
      acme.hcl: |
        org "acme" {}
```

2. Install the chart:

```bash
helm install repo-guardian \
  oci://ghcr.io/donaldgifford/charts/repo-guardian \
  --version 2.1.0 \
  --namespace repo-guardian \
  --create-namespace \
  -f values.yaml
```

3. The evaluator only reads. Set `github.remediate.*` to run the
   remediator when you want repo-guardian to open pull requests.

## Choosing a deployment shape

Chart 2.0.0 runs repo-guardian as roles on Temporal (DESIGN-0026).
`topology` picks how the roles are packaged:

| Topology | Renders | Use when |
|----------|---------|----------|
| `split` (default) | `ingest` (webhooks, 2 replicas + PDB), `evaluator` and `remediator` (each when its App's `appId` is set, optional KEDA per queue), and with `api.enabled` an `api` Deployment (ClusterIP + PDB) | Production: each role scales and fails on its own, and each holds only its own credentials. |
| `all` | One Deployment running every role; the API listens on `api.port` | Homelab and small installs. |

Each role holds only what it needs: the Evaluation App's key goes to
`evaluator` and `all`, the Remediation App's to `remediator` and `all`,
both webhook secrets to `ingest` and `all`, the
Temporal credentials to every role that dials Temporal, and `api`
gets a read-only database login and nothing else.

Temporal authenticates one of two ways:

- **mTLS:** `temporal.tls.existingSecret` holds `tls.crt`, `tls.key`
  and optionally `ca.crt`.
- **OIDC bearer token** (Keycloak and the like):
  `temporal.auth.oidc.{tokenUrl, clientId, existingSecret}` runs an
  OAuth2 client-credentials grant, with the client secret mounted from
  the Secret's `client-secret` key. The token is cached and renewed a
  minute before expiry. The frontend is verified over TLS, against
  `temporal.tls.caSecret` (`ca.crt` only) or the system roots.
  `temporal.tls.disabled: true` allows a plaintext frontend, but the
  token is then readable on the wire. KEDA's temporal trigger cannot use
  OIDC, so `keda.trigger: temporal` is refused alongside it; the default
  `prometheus` trigger works with it.

The store is still Postgres, in one of three modes:

| Mode | Values | Use when |
|------|--------|----------|
| **Baked** (default) | `store.postgres.mode=baked` | No external operator dependencies. A single-pod Postgres StatefulSet with a generated password; homelab and dev clusters. |
| **CNPG** | `store.postgres.mode=cnpg` | You run [CloudNativePG](https://cloudnative-pg.io/) and want it to own Postgres lifecycle. Renders a `Cluster` CR and an optional `Pooler`. |
| **External** | `store.postgres.mode=external` + `existingSecret` | Managed Postgres (RDS, Cloud SQL). The chart renders no database. |

### The API's read-only role

The split `api` role reads through `repoguardian_ro` (DESIGN-0027):

- **baked:** an init script creates it on new volumes, and a
  `post-install,post-upgrade` hook Job creates it on existing ones,
  resets its password and re-runs the grants. With
  `store.postgres.baked.existingSecret`, put its password under
  `existingSecretROKey` (default `RO_PASSWORD`).
- **CNPG:** a managed role in `pg_read_all_data`. With one instance
  the API connects through `-rw`, since `-ro` has no endpoints.
- **external:** create the role yourself and set
  `api.roDsn.existingSecret`; the render fails without it.

In `all` the API reads with `STORE_DSN`.

### The UI

`ui.enabled` renders the business UI (DESIGN-0027): a Deployment,
Service and PDB running `ghcr.io/donaldgifford/repo-guardian-ui` at
the chart's `appVersion`. It proxies `/api` to the `api` Service and
signs users in against `api.auth.issuer`.

- **Requires** `api.enabled` and `api.auth.enabled`; the render fails
  otherwise.
- **Secret** `ui.existingSecret` with `oidc-client-secret` and
  `session-keys` (comma-separated, each at least 32 bytes; the first
  seals new sessions, any opens them, so rotate by prepending).
- **Ingress.** `ui.ingress.enabled` renders the chart's only Ingress,
  sending the whole `ui.ingress.host` to the UI. It fails render unless
  `api.auth.enabled`. The webhook route stays yours
  (`docs/operations/ingress.md`).
- The UI holds no GitHub, Temporal or database credential.
- **Identity providers.** Keycloak works on the defaults. For Okta,
  Entra ID or Auth0 set `api.auth.clientClaim`, `api.auth.groupsClaim`,
  `ui.oidc.tokenAuthMethod` and `ui.oidc.authorizationParams` as
  `docs/operations/identity-provider.md` describes per provider.

### Migrations

`migrate.enabled` (default `true`) runs `repo-guardian migrate` as a
hook Job: `post-install` (so a baked Postgres exists to connect to) and
`pre-upgrade` (so the schema lands before new pods roll). It applies
the controls chain to an empty database and never adopts an older
schema; see `docs/operations/v2-migration.md` for the fresh-install
cutover.

### External Postgres setup Job

On `store.postgres.mode: external` (Amazon RDS, Aurora, any Postgres the
chart does not run) the chart creates nothing in the database unless
`store.postgres.external.setup.enabled` is set. With it, one Job
connects as the instance's admin and creates the database if it is
missing, the controls roles, their passwords, and the grants, before
the migrate Job runs. Every password comes from a Secret you supply
(`username` and `password` keys); the chart generates none.

```yaml
store:
  postgres:
    mode: external
    existingSecret: repo-guardian-db-owner       # the owner's DSN, as before
    external:
      setup:
        enabled: true
        mode: argocd                             # or helm; required
        host: mydb.abc123.us-east-1.rds.amazonaws.com
        admin:      {existingSecret: repo-guardian-db-admin}
        owner:      {existingSecret: repo-guardian-db-owner-login}
        evaluator:  {existingSecret: repo-guardian-db-evaluator-login}
        remediator: {existingSecret: repo-guardian-db-remediator-login}
        readOnly:   {existingSecret: repo-guardian-db-ro-login}
  controls:
    enabled: true
```

`mode` has no default. `argocd` renders a plain resource in sync wave 1
whose name ends in a hash of its content, so Argo CD runs it once per
change and not on every sync; turn pruning on so a superseded Job is
removed. `helm` renders a `pre-install,pre-upgrade` hook. Neither sets a
TTL. After rotating a password, change `setup.revision` to run the Job
again, then restart the workloads.

`host` is the database instance's endpoint, never RDS Proxy. The DSN
Secrets (`store.postgres.existingSecret`, `store.controls.*`,
`api.roDsn`) are still required: the Job creates the users, the pods
connect with the DSNs. Baked and CNPG installs are unaffected and
refuse the setting. The full guide, with the External Secrets shapes
and what the Job needs from RDS, is
[docs/operations/aws.md](../../docs/operations/aws.md#database-setup-job).

### Mode-scoped secret knobs

Each `existingSecret` value is read by exactly one mode:
`store.postgres.existingSecret` only in `external` mode and
`store.postgres.baked.existingSecret` only in `baked` mode. Setting one
under any other mode fails the render with an error naming the right
knob.

### Schema validation

`values.schema.json` rejects removed values by name, before any pod
starts. The render-time `validateRemovedValues` guard repeats the check
for installs that skip schema validation.

For sizing, see [docs/operations/scaling.md](../../docs/operations/scaling.md).
For Postgres schema operations, see
[docs/operations/migrations.md](../../docs/operations/migrations.md).

## Upgrade notes

> [!WARNING]
> **History.** Chart 2.0.0 is a fresh install, and the notes below
> describe the 2.0.0 release candidates and the 1.x line as they
> shipped: values they name as replacements may since have been
> removed. The current removed-value tables are in
> [Migrating from v1 to v2](../../docs/operations/v2-migration.md).

### Upgrade notes (chart 2.0.0-rc.2) — worker versioning and Temporal alerts

- **Workers promote their own build.** rc.1 workers never became the
  worker deployment's current version, so Temporal dispatched them
  nothing. From rc.2 each worker promotes its build at startup (newest
  semver wins) and fails its `deployment` readiness check if it is still
  not current after 2 minutes.
- **`TEMPORAL_BUILD_ID` is chart-managed.** It is set from
  `worker.buildId`, then `image.tag`, then appVersion. `extraEnv` or
  `templating.vars` setting it now fails the render: move a pin to
  `worker.buildId`.
- **Temporal SDK latency histograms are usable.** They now use
  second-scale buckets; with the OTel defaults every latency under 5s
  fell in one bucket. Metric names are unchanged, and match Temporal's
  own SDK dashboard.
- **New `repo-guardian.temporal` alert group:**
  `RepoGuardianTemporalWorkflowTaskLatency`,
  `RepoGuardianTemporalActivityBacklog`,
  `RepoGuardianTemporalWorkerSlotsExhausted` and
  `RepoGuardianTemporalStickyCacheEvictions`, tunable under
  `prometheusRule.alerts.<name without the RepoGuardian prefix>`.
- **Temporal OIDC auth.** New `temporal.auth.oidc.*`,
  `temporal.tls.caSecret` and `temporal.tls.disabled` values (see
  *Choosing a deployment shape*). Nothing changes unless they are set.
- **`prometheusRule.alerts.<name>.enabled: false` now works.** Earlier
  charts ignored it for every alert (sprig's `default` turned `false`
  into `true`).

### Upgrade notes (chart 2.0.0) — Temporal runtime, breaking

- **Temporal replaces Valkey.** `queue.*`, `scheduler.*`,
  `staleSweep.*`, `posture.exportInterval` and
  `config.{workerCount,queueSize,scheduleInterval,maxJobAttempts}` are
  removed and fail the render. Use `worker.concurrency`,
  `checkInterval` and `migrate.freshness`. The baked Valkey StatefulSet
  is no longer rendered; delete its PVC once you have cut over.
- **`temporal.address` and a policy are required.** The worker will not
  start without `GUARDIAN_CONFIG`.
- **Roles.** The default `topology: split` replaces the single
  Deployment. The webhook Service keeps the release's full name, so
  ingress routes survive.
- **Pods roll on policy edits.** `checksum/policy` and
  `checksum/templates` annotations roll every role that reads the
  policy; the worker then spreads the re-check across
  `policyRolloutWindow`.

The full runbook is
[docs/operations/v2-migration.md](../../docs/operations/v2-migration.md).

### Upgrade notes (chart 1.0.0 / appVersion 1.14.0) — operator-owned ingress, breaking

IMPL-0024 (DESIGN-0023). The chart no longer ships any ingress
machinery — the baked Tailscale sidecar and the in-app webhook IP
allowlist are both gone. Source-IP enforcement belongs at the edge
layer you already operate (ALB security groups + the GitHub prefix
list, Tailscale ACLs, an ngrok traffic policy, a Cloudflare WAF
rule); HMAC signature validation is the app-layer defense.

- **Removed values:** the entire `tailscale.*` and
  `webhookIPAllowlist.*` blocks. A values file still setting either
  fails at render time with a migration message — delete the block
  and pick an ingress option from
  [docs/operations/ingress.md](../../docs/operations/ingress.md#migrating-from-the-baked-sidecar).
- **Removed env vars:** `WEBHOOK_IP_ALLOWLIST`,
  `WEBHOOK_IP_ALLOWLIST_FAIL_OPEN`, `TRUST_PROXY_HEADERS`. The
  binary warns at startup if they are still set (and ignores them);
  the `guardian {}` HCL attributes of the same names now fail policy
  load under the strict decode.
- **Metric repointed:** `webhook_rejected_total` now counts HMAC
  signature rejections (`reason="signature"`) — its only previous
  producer was the deleted allowlist. Dashboards keep working; the
  panel now answers "wrong or rotated webhook secret", not
  "unexpected source IP" (that signal lives at your edge layer).
- **Why the allowlist had to go, not just the sidecar:** it trusted
  the leftmost `X-Forwarded-For` entry, which the client controls —
  behind every documented proxy topology it was spoofable
  (INV-0016). Removing it is a security improvement, not a loss.

### Upgrade notes (chart 1.0.0-rc.12 / appVersion 1.13.0) — compliance posture

IMPL-0023. Compliance is now **state** rather than a set of counters,
and the observability surface is generated from your policy rather
than hand-maintained.

- **New posture gauges.** `repos_actionable{rule_name,org}`,
  `repos_tracked{org}` and `repos_unmeasurable{org,reason}` are
  published by the elected leader from the `rule_state` table. They
  answer "how many repositories are failing this rule right now",
  which no counter ever could: a counter only grows, so a repository
  fixed yesterday still shows in its rate.
- **Query them with `max by (...)`, never `sum`.** A demoted replica
  keeps serving its last values until it restarts, so `sum`
  double-counts through every failover. A fleet total is
  `sum(max by (org) (...))` — in that order; reversed it silently
  reports the largest org. See
  [scaling.md](../../docs/operations/scaling.md#compliance-posture-impl-0023-phases-12).
- **New values:** `posture.exportInterval` (default `60s`) and
  `posture.snapshotInterval` (default `24h`). The first is how stale
  the gauges may be; the second is the cadence of compliance-history
  rows for `repo-guardian report`. Neither costs GitHub API budget.
- **New alert `RepoGuardianPostureExportStalled`.** The one failure
  the compliance gauges cannot report about themselves — a frozen
  exporter keeps serving last week's numbers with total confidence.
- **`RepoGuardianNoSchedulerLeader` was fixed, not changed.** It
  watched `scheduler_is_leader{name="sweep"}`, a schedule deleted in
  IMPL-0015. An `== 0` comparison against an empty vector is empty, so
  it could not fire at all. It now watches `name="stale-sweep"`.
  **Expect it to start firing if your scheduler genuinely has no
  leader** — that is the alert working for the first time.
- **`RepoGuardianRepoAccessDenied` and
  `RepoGuardianPropertySchemaMissing` gained a second disjunct.**
  `increase()` cannot see a counter's first-ever increment, so a fleet
  where one repository loses access would never have alerted. Same
  fix, same reason: an alert that cannot fire reads as a healthy
  fleet.
- **Four metrics removed.** The unlabelled `properties_checked_total`,
  `properties_set_total`, `properties_already_correct_total` and
  `properties_prs_created_total` are gone. The last one **folded into
  `prs_created_total{org}`**, so a `github-action`-mode deployment
  will see that counter step up after upgrading — reconciler PRs were
  never counted there before, and should have been. Migration table in
  [contrib/README.md](../../contrib/README.md).
- **Dashboards are generated.** `repo-guardian monitoring generate
  --config guardian.hcl` emits four dashboards and the alerts your
  policy actually engages, as plain files or as grafana-operator CRs.
  The 61-panel hand-maintained dashboard is deleted.

### Upgrade notes (chart 1.0.0-rc.1) — breaking

- **Memory backends removed.** `store.backend=memory`,
  `queue.backend=memory`, and `scheduler.backend=ticker` are
  rejected by both `values.schema.json` and the binary's startup
  validation. Postgres + Valkey are required. See
  [migrations.md](../../docs/operations/migrations.md#removing-memory-backend)
  for the operator migration recipes (baked / cnpg / external).
- **Default deployment shape changed.** A fresh `helm install`
  with no values overrides now brings up baked Postgres + baked
  Valkey StatefulSets, where chart `0.7.x` brought up only the
  Deployment. Set `store.postgres.mode=external` +
  `queue.valkey.mode=external` if you're pointing at managed
  infra.
- **`STORE_BACKEND` / `QUEUE_BACKEND` / `SCHEDULER_BACKEND` env
  vars are required.** Empty values fail validation; previous
  chart releases supplied defaults that mapped to memory/ticker.

### Upgrade notes (chart 1.0.0-rc.6) — schema preflight alert

Non-breaking, chart-only addition (IMPL-0017 Phase 4). Pairs with the
`annotation_properties` custom-property feature; no action needed if you
don't use it.

- **New starter alert.** `RepoGuardianPropertySchemaMissing` fires when
  `repo_guardian_custom_property_missing_schema_total` (per `org`,
  `property`) is non-zero for 30+ minutes — a mapped
  `annotation_properties` target has no matching custom-property
  definition in the org's schema. Tune via
  `prometheusRule.alerts.PropertySchemaMissing.*`.
- **Loki matching contract documented.** The exact warn-log text and
  structured keys (`org`, `missing_properties`) an operator can build a
  LogQL rule from, without reading Go source, are in
  [docs/operations/scaling.md](../../docs/operations/scaling.md#custom-property-schema-preflight-impl-0017-phase-3).

### Upgrade notes (chart 0.5.0)

- **`terminationGracePeriodSeconds` raised to 60.** The Deployment
  now gives workers up to 60s to drain in-flight jobs on SIGTERM.
- **5 starter PrometheusRule alerts.** Set
  `prometheusRule.enabled=true` to render them; each is individually
  toggleable and threshold-tunable via
  `prometheusRule.alerts.<name>`.

### Upgrade notes (chart 0.6.0 / appVersion 1.7.0) — PR convergence

This release closes the INV-0005 drift gap. Existing repo-guardian
PRs that have every file rule satisfied on the default branch (e.g.
a maintainer hand-merged a CODEOWNERS file on a side branch) are
auto-closed on the next reconcile. The PR receives a final sticky
markdown-table comment summarising per-rule status, then closes,
then the reconcile branch is deleted.

- **Behaviour change opt-out.** Set `policy.autoClosePR: false` to
  preserve the legacy behaviour (PR stays open until a human closes
  it). Useful for compliance workflows that require manual
  PR-close attestation. The runtime override
  `AUTO_CLOSE_PR=false` (env on the Deployment) wins over the
  values file.
- **Sticky reconcile-log comment.** Every reconcile that touches an
  existing repo-guardian PR now posts (or edits) a sticky comment
  identified by the row-1 marker
  `<!-- repo-guardian:reconcile-log:v1 -->`. Operators can read
  the comment history to reconstruct what repo-guardian decided
  across the PR's lifetime.
- **Two new alerts.** `RepoGuardianStaleOpenPRs` fires when any
  PR has been open in the 30-day-plus bucket; `RepoGuardianPRDrift`
  fires when `pr_open_with_empty_actionable_total` rate is non-zero
  (indicates the convergence path failed). Both are starter alerts
  in the chart's PrometheusRule; tune via
  `prometheusRule.alerts.StaleOpenPRs.*` /
  `prometheusRule.alerts.PRDrift.*`.
- **Two new metrics.** `pr_orphan_left_total{org}` counts
  `Client.DeleteFile` failures during orphan cleanup;
  `prs_closed_total{org, reason="satisfied"}` counts auto-closures.
  PromQL recipes in
  [contrib/README.md](../../contrib/README.md).

For the operator-side upgrade runbook (smoke checks, opt-out,
rollback), see
[docs/operations/pr-convergence-migration.md](../../docs/operations/pr-convergence-migration.md).

## Verifying the chart

Every published version is signed with cosign (Sigstore keyless),
ships a SLSA Level 3 provenance attestation and an SPDX SBOM
attestation. The commands for the chart, both images and the binaries
are in
[Verifying releases](https://donaldgifford.github.io/repo-guardian/operations/verifying-releases/)
([source](../../docs/operations/verifying-releases.md)).

## Releasing

### Per-registry publish workflows

`release.yml` orchestrates publishing on every push to `main`: after
the semver bump + goreleaser jobs it always calls `ghcr.yml` (and
`ecr.yml`, when the `ECR_PUBLISH_ENABLED` repository variable is
`true`) as reusable workflows. Each registry workflow has the same
shape:

- an **image** job gated on a non-empty release tag (so container
  images only publish on actual binary releases), and
- a **chart** job that runs on every push and is idempotent via a
  `helm pull` precheck — it skips when the `Chart.yaml` version is
  already in the registry.

The chart job regenerates `CHANGELOG.md` via git-cliff filtered to
`charts/**` (so the published `.tgz` ships with a current changelog),
packages, pushes, signs with cosign keyless, and attaches a SLSA
provenance attestation.

To cut a chart release: bump `version` (and optionally `appVersion`)
in `charts/repo-guardian/Chart.yaml`, merge to `main`, and the chart
job handles the rest. Chart-only changes (PR labeled `dont-release`)
still publish the chart because the chart job does not gate on the
binary release.

Each registry workflow also exposes `workflow_dispatch` with `tag` +
`dry_run` inputs for ad-hoc republishes. For a manual smoke test on a
feature branch, dispatch with `dry_run: true` — the job packages and
uploads the `.tgz` as a run artifact but skips the push and signing
steps.

### Yanking a chart version

**Don't delete-and-resurrect.** The publish workflow's idempotency
check is keyed on "tag exists in registry," not "tag has ever
existed," so manually deleting a version from GHCR will silently
re-publish on the next merge to `main`.

If a published version has a critical bug, **roll forward**: bump the
chart version (e.g., `0.3.0` → `0.3.1`) and republish a fixed chart.
Consumers who pinned to the broken version stay broken until they
upgrade — same model as the rest of the project (binary releases,
deployments).

### Publishing to ECR

ECR publishing IS wired into this repo's CI via `ecr.yml`, but gated
off by default: set the `ECR_PUBLISH_ENABLED` repository variable to
`true` once the AWS-side prep (OIDC role, repositories, permissions)
in [docs/operations/ecr-publish-setup.md](../../docs/operations/ecr-publish-setup.md)
is complete. `ecr.yml` also remains directly invokable via
`workflow_dispatch` for standalone testing regardless of the gate.
For a manual / third-party-CI recipe, see
[`docs/publishing-to-ecr.md`](docs/publishing-to-ecr.md).

## Security considerations

### `templating.vars` and the `env` helper

`templating.vars` (added in chart 0.4.0) injects arbitrary key/value
pairs as environment variables on the binary's container. Combined
with the `env "VAR"` template helper, this gives operators a clean
way to thread per-deployment context (Jira project, owning team,
etc.) into PR titles and bodies.

**The `env` helper is unrestricted by design.** Any env var
visible to the binary's process — including chart-managed values
like `EVAL_GITHUB_APP_ID`, secret material like
`EVAL_WEBHOOK_SECRET`, and anything attached via `extraEnv` — is
readable from policy templates. The threat model assumes the
operator who writes the policy HCL is the same operator who
provisions runtime secrets, so reading those secrets back from
templates is not privilege escalation. **However**, rendered PR
text is visible to anyone with read access to the target
repository. Never reference secret env vars from PR templates:

```gotemplate
{{/* DON'T: */}}
deployed with {{ env "EVAL_WEBHOOK_SECRET" }}

{{/* DO: keep secrets out of rendered text entirely. */}}
Project: {{ env "JIRA_PROJECT" }}
```

The chart's reserved-name list (`_helpers.tpl`) blocks
`templating.vars` from re-declaring chart-managed env keys
(`EVAL_GITHUB_APP_ID`, `EVAL_INTERVAL`, `GUARDIAN_CONFIG`, etc.) at
helm-render time, but the `env` helper itself can read whatever
the OS gives it.

### Repository discovery and scheduling

Each repository has its own `EvaluationWorkflow` in Temporal: it
evaluates the repository's assigned controls, schedules its next
evaluation `evalInterval` later (jittered), and waits on a durable
timer. Webhooks signal it to re-check at once.
A per-installation `InstallationWorkflow` hands out the GitHub rate
budget; a check that finds the budget exhausted waits on a timer until
the reset rather than holding a worker. Discovery
(`discovery.interval`) enumerates installations and starts workflows
for repositories the webhooks missed.

### Editing the policy

`policy.files` is the controls policy directory (DESIGN-0030) as a
nested map: a string is a file, a map is a directory (`enterprise.hcl`,
`catalogue: {...}`, `orgs: {...}`, `templates: {...}`). The chart
renders one ConfigMap, its keys the paths joined with dots
(`catalogue.codeowners.hcl`), and mounts it at `GUARDIAN_CONFIG` on
ingest, the controls workers and the migrate Job, with each file back at
its path.
The policy version hashes the files and the templates they use. Editing
`policy.files` changes the pod checksum, so the roles roll, the
migrate Job activates the new version, and the evaluator re-evaluates
every repository at a random point inside `policyRolloutWindow`
(default `24h`). A ConfigMap you manage yourself
(`policy.existingConfigMap`) is mounted whole and is not hashed: roll
the pods after editing it.

### Upgrade notes (controls switch-over) — breaking

The rule engine and the single-App worker are gone (IMPL-0029).
`policy.config`, `templates.*`, `secrets.*`, `config.appId`,
`config.dryRun`, `config.skipForks`, `config.skipArchived`,
`policy.autoClosePR`, `policy.orphanCleanup`, `templating.strict`,
`worker.replicas`/`concurrency`/`resources`, `checkInterval` (now
`evalInterval`), `store.postgres.maxConns`, `migrate.freshness` and
`api.prStaleAfter` fail the render, naming
`docs/operations/v2-migration.md#controls-chart-values`.

## Values

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| affinity | object | `{}` | Affinity rules |
| api | object | `{"auth":{"audience":"repo-guardian-api","clientClaim":"azp","enabled":true,"groupsClaim":"groups","issuer":"","nameClaim":"preferred_username"},"authz":{"clients":{},"defaultOrgs":[],"groups":{}},"enabled":false,"pdb":{"enabled":true,"minAvailable":1},"port":8081,"replicas":2,"resources":{},"roDsn":{"existingSecret":"","existingSecretKey":"STORE_RO_DSN"},"status":{"public":true},"temporal":false}` | The api role: the read-only JSON API (DESIGN-0027). It holds only a read-only database credential: no App key, no webhook secret. |
| api.auth.audience | string | `"repo-guardian-api"` | Expected token audience. |
| api.auth.clientClaim | string | `"azp"` | Top-level claim naming a machine client for `authz.clients`: `azp` (Keycloak, Auth0), `cid` (Okta), `appid` (Entra ID v1). See docs/operations/identity-provider.md. |
| api.auth.enabled | bool | `true` | Require an OIDC bearer token on every data endpoint. |
| api.auth.groupsClaim | string | `"groups"` | Claim listing the caller's groups. |
| api.auth.issuer | string | `""` | OIDC issuer URL. Required when auth is enabled. |
| api.auth.nameClaim | string | `"preferred_username"` | Claim naming the caller in logs. |
| api.authz.clients | object | `{}` | Machine clients, by the claim `api.auth.clientClaim` names, → groups above, for IdPs that put no groups on client-credentials tokens. |
| api.authz.defaultOrgs | list | `[]` | Orgs granted to every authenticated caller. |
| api.authz.groups | object | `{}` | Group → org grants, rendered into the authz ConfigMap. Keys are group names; values list orgs (`["*"]` for every org). |
| api.enabled | bool | `false` | Render the api role (split) and its Service. In `all` the API always runs on `api.port`; this gates its Service and auth. |
| api.pdb.enabled | bool | `true` | Render a PodDisruptionBudget. |
| api.pdb.minAvailable | int | `1` | Pods kept through voluntary disruptions. |
| api.port | int | `8081` | API port beside other roles (`all`). The api role alone serves on `config.port`. |
| api.replicas | int | `2` | Replica count (split only). |
| api.resources | object | `{}` | Resources; empty falls back to `resources`. |
| api.roDsn.existingSecret | string | `""` | Secret holding STORE_RO_DSN. Required for `store.postgres.mode: external`; baked and cnpg derive it from the chart-managed `repoguardian_ro` role when empty. |
| api.roDsn.existingSecretKey | string | `"STORE_RO_DSN"` | Key inside existingSecret. |
| api.status.public | bool | `true` | Serve /status without a token. |
| api.temporal | bool | `false` | Give the api role (split) the `temporal.*` connection, so `POST /repositories/{id}/evaluate` can signal a re-evaluation and `/status` can probe both queues. Off, the POST answers 501 and the UI hides the button. The client only signals and describes queues; give it its own mTLS identity so its calls are attributable. `all` always dials. |
| checksRetention | string | `"2160h"` | How long check history is kept before SnapshotWorkflow prunes it. |
| config | object | `{"logLevel":"info","metricsPort":9090,"port":8080}` | repo-guardian application configuration (env vars) |
| config.logLevel | string | `"info"` | Log level (debug, info, warn, error) |
| config.metricsPort | int | `9090` | Metrics listen port |
| config.port | int | `8080` | Webhook listen port |
| discovery | object | `{"enabled":true,"interval":"1h"}` | Repository discovery. The discovery schedule enumerates every installation's repositories and starts a RepoWorkflow for each new one. Webhooks (`installation_repositories.added`, `repository.created`) are the primary on-ramp; this is the safety net for missed deliveries. |
| discovery.enabled | bool | `true` | Toggle the discovery schedule. When false, webhooks still discover repositories; only the periodic enumeration stops. |
| discovery.interval | string | `"1h"` | Cadence between discovery runs. Lower values spend more API budget on list_installation_repos; higher values delay discovery of repositories the webhook path missed. |
| evalInterval | string | `"24h"` | Each repository's evaluation cadence (EVAL_INTERVAL, Go duration). |
| evaluator | object | `{"concurrency":10,"dbPoolSize":0,"keda":{"enabled":false,"fallbackReplicas":null,"maxReplicas":4,"minReplicas":1,"query":"","targetQueueSize":"50"},"replicas":1,"resources":{}}` | The evaluator role: the controls evaluation worker on the `repo-guardian-eval` queue (IMPL-0028 Phase 4). Rendered in split when `github.eval.appId` is set; in `all` only when it is set. |
| evaluator.concurrency | int | `10` | Concurrent activities per pod (EVALUATOR_CONCURRENCY). |
| evaluator.dbPoolSize | int | `0` | Postgres pool size per pod (EVALUATOR_DB_POOL_SIZE). 0 keeps pgxpool's default. |
| evaluator.keda | object | `{"enabled":false,"fallbackReplicas":null,"maxReplicas":4,"minReplicas":1,"query":"","targetQueueSize":"50"}` | KEDA autoscaling on this role's queue backlog (split only). Requires the KEDA CRDs. The trigger is the shared `keda.trigger`. |
| evaluator.keda.enabled | bool | `false` | Render a ScaledObject. KEDA then owns the replica count. |
| evaluator.keda.fallbackReplicas | string | `nil` | Replicas KEDA holds when the trigger fails three polls in a row. null uses `evaluator.replicas`. |
| evaluator.keda.maxReplicas | int | `4` | Ceiling. Size it to the GitHub budget, not the backlog: checks are rate-limit bound, so pods past the budget only park more timers (INV-0018 Obs 7). |
| evaluator.keda.minReplicas | int | `1` | Floor. |
| evaluator.keda.query | string | `""` | Prometheus query (trigger `prometheus`). Empty builds the default from `temporal.namespace` and this role's queue. |
| evaluator.keda.targetQueueSize | string | `"50"` | Backlog per replica before KEDA scales out (either trigger). |
| evaluator.replicas | int | `1` | Replica count (split only). Ignored when `evaluator.keda.enabled`. |
| evaluator.resources | object | `{}` | Resources; empty falls back to `resources`. |
| extraEnv | list | `[]` | Additional environment variables |
| extraVolumeMounts | list | `[]` | Additional volume mounts |
| extraVolumes | list | `[]` | Additional volumes |
| fullnameOverride | string | `""` | Override the full release name |
| github | object | `{"eval":{"appId":"","existingSecret":"","privateKey":"","webhookSecret":""},"remediate":{"appId":"","existingSecret":"","privateKey":"","webhookSecret":""}}` | The two controls GitHub Apps (IMPL-0028 Phase 3, DESIGN-0032 § Two Apps). Each block is off until its appId is set. The private key is always mounted as a file. Keys go only to the roles that act as that App: the Evaluation App's to evaluator and `all` pods, the Remediation App's to remediator and `all` pods. Each webhook secret (and App id, for the app-mismatch check) goes to ingest and `all`. |
| github.eval.appId | string | `""` | The Evaluation App's numeric id. Empty disables the block. |
| github.eval.existingSecret | string | `""` | Existing Secret with keys `private-key` and `webhook-secret`. Empty: the chart creates `<release>-eval` from the two values below. |
| github.eval.privateKey | string | `""` | The Evaluation App's private key (PEM), when the chart creates the Secret. |
| github.eval.webhookSecret | string | `""` | The Evaluation App's webhook secret, when the chart creates the Secret. |
| github.remediate.appId | string | `""` | The Remediation App's numeric id. Empty disables the block. |
| github.remediate.existingSecret | string | `""` | Existing Secret with keys `private-key` and `webhook-secret`. Empty: the chart creates `<release>-remediate` from the two values below. |
| github.remediate.privateKey | string | `""` | The Remediation App's private key (PEM), when the chart creates the Secret. |
| github.remediate.webhookSecret | string | `""` | The Remediation App's webhook secret, when the chart creates the Secret. |
| image.pullPolicy | string | `"IfNotPresent"` | Image pull policy |
| image.repository | string | `"ghcr.io/donaldgifford/repo-guardian"` | Container image repository |
| image.tag | string | `""` | Overrides the image tag (default: appVersion) |
| imagePullSecrets | list | `[]` | Image pull secrets |
| ingest | object | `{"pdb":{"enabled":true,"minAvailable":1},"replicas":2,"resources":{}}` | The ingest role: receives webhooks and signals workflows. Stateless. |
| ingest.pdb.enabled | bool | `true` | Render a PodDisruptionBudget. |
| ingest.pdb.minAvailable | int | `1` | Pods kept through voluntary disruptions. |
| ingest.replicas | int | `2` | Replica count (split only). |
| ingest.resources | object | `{}` | Resources; empty falls back to `resources`. |
| keda | object | `{"prometheus":{"authenticationRef":"","namespaceLabel":"exported_namespace","serverAddress":""},"trigger":"prometheus"}` | Settings shared by the controls roles' ScaledObjects. |
| keda.prometheus.authenticationRef | string | `""` | An operator-owned TriggerAuthentication for that Prometheus. |
| keda.prometheus.namespaceLabel | string | `"exported_namespace"` | The label holding the Temporal namespace on `approximate_backlog_count`. A ServiceMonitor scrape (prometheus- operator) renames Temporal's `namespace` to `exported_namespace` because `namespace` is the pod's; use `namespace` with `honorLabels: true` or a scrape that keeps the original. |
| keda.prometheus.serverAddress | string | `""` | The Prometheus that scrapes the Temporal server. Required with `trigger: prometheus` once a role enables KEDA. |
| keda.trigger | string | `"prometheus"` | `prometheus` (default) scales on the Temporal server's `approximate_backlog_count` and works with `temporal.auth.oidc`; `temporal` asks the frontend directly and is refused with OIDC. |
| livenessProbe.httpGet.path | string | `"/healthz"` |  |
| livenessProbe.httpGet.port | string | `"http"` |  |
| livenessProbe.initialDelaySeconds | int | `5` |  |
| livenessProbe.periodSeconds | int | `15` |  |
| migrate.activeDeadlineSeconds | int | `600` | Upper bound on the Job's run time, in seconds. The v1 backfill is one transaction; raise this for very large fleets. |
| migrate.backoffLimit | int | `6` | Job retries before the release fails. |
| migrate.enabled | bool | `true` | Run `repo-guardian migrate` as a hook Job (v2 schema migrations and the one-time v1 backfill): post-install, so a baked Postgres exists to connect to, and pre-upgrade, so the schema lands before new pods roll. |
| migrate.resources | object | `{"limits":{"cpu":"500m","memory":"256Mi"},"requests":{"cpu":"100m","memory":"128Mi"}}` | Resources for the migrate container. |
| migrate.waitSeconds | int | `300` | How long `repo-guardian migrate` waits for the database to accept connections, in seconds (MIGRATE_WAIT). Under Argo CD the Job can start before Postgres does, even after the CNPG Cluster reports healthy. Must stay under `activeDeadlineSeconds`, so a database that never comes up fails with its last error rather than a killed pod. |
| nameOverride | string | `""` | Override the chart name |
| nodeSelector | object | `{}` | Node selector |
| podAnnotations | object | `{}` | Pod annotations |
| podLabels | object | `{}` | Pod labels |
| podSecurityContext | object | `{"runAsGroup":65534,"runAsNonRoot":true,"runAsUser":65534,"seccompProfile":{"type":"RuntimeDefault"}}` | Pod security context for every role and the migrate Job: non-root (nobody), the runtime's default seccomp profile. |
| policy | object | `{"existingConfigMap":"","files":{}}` | The controls policy directory (DESIGN-0030, IMPL-0029 7.9), mounted at GUARDIAN_CONFIG on ingest (push routing reads its watched paths), the controls workers and the migrate Job (which activates its version). |
| policy.existingConfigMap | string | `""` | An existing ConfigMap holding the policy root, mounted whole in place of `files` (flat keys only, unless the operator mounts it with its own items through extraVolumes). |
| policy.files | object | `{}` | The policy root as a nested map by directory (OQ11): a string is a file, a map is a directory, e.g. `enterprise.hcl: ...`, `catalogue: {codeowners.hcl: ...}`, `orgs: {acme.hcl: ...}`, `templates: {...}`. Rendered into one ConfigMap (keys joined with dots, `catalogue.codeowners.hcl`); the volume puts each file back at its path. |
| policyRolloutWindow | string | `"24h"` | Span a policy change is spread across: every repository is re-checked at a random point inside it, not all at once. |
| posture | object | `{"snapshotInterval":"24h"}` | Compliance history (IMPL-0023 / DESIGN-0022). SnapshotWorkflow writes one compliance_history row per org on this cadence. |
| posture.snapshotInterval | string | `"24h"` | Cadence between compliance-history snapshots, the rows `repo-guardian report --since` reads. This is not the posture gauges: Prometheus already keeps those for its retention window, typically weeks, and this table exists for "how compliant were we last quarter", which no operational metrics store can answer. Daily is already finer than any question the report asks, and the rows are permanent — there is no retention machinery — so shortening it accrues storage forever for resolution nobody requested. |
| prometheusRule | object | `{"alerts":{},"enabled":false,"labels":{}}` | Prometheus PrometheusRule with starter alerts (IMPL-0011 P6). |
| prometheusRule.alerts | object | `{}` | Per-alert overrides: each key under `alerts.<name>` accepts `for`, `severity`, `threshold`, and `enabled`. See the rendered PrometheusRule template for the canonical alert names. |
| prometheusRule.enabled | bool | `false` | Create PrometheusRule with starter alerts. |
| prometheusRule.labels | object | `{}` | Additional labels (e.g., to match Prometheus operator `ruleSelector`). |
| readinessProbe.httpGet.path | string | `"/readyz"` |  |
| readinessProbe.httpGet.port | string | `"http"` |  |
| readinessProbe.initialDelaySeconds | int | `5` |  |
| readinessProbe.periodSeconds | int | `10` |  |
| remediator | object | `{"concurrency":10,"dbPoolSize":0,"keda":{"enabled":false,"fallbackReplicas":null,"maxReplicas":4,"minReplicas":0,"query":"","targetQueueSize":"50"},"maintenanceBatch":200,"replicas":1,"reservationTTL":"1h","resources":{},"sweepBatch":500,"sweepSpacing":"30s"}` | The remediator role: the controls remediation worker on the `repo-guardian-remediate` queue. Rendered in split when `github.remediate.appId` is set. Zero replicas never blocks the evaluator's promotion: each role has its own worker deployment. |
| remediator.concurrency | int | `10` | Concurrent activities per pod (REMEDIATOR_CONCURRENCY). |
| remediator.dbPoolSize | int | `0` | Postgres pool size per pod (REMEDIATOR_DB_POOL_SIZE). 0 means concurrency + 4; the remediator refuses to start with fewer connections than `concurrency`, since every running remediation holds one for its row lock. |
| remediator.keda | object | `{"enabled":false,"fallbackReplicas":null,"maxReplicas":4,"minReplicas":0,"query":"","targetQueueSize":"50"}` | KEDA autoscaling on this role's queue backlog (split only). Requires the KEDA CRDs. The trigger is the shared `keda.trigger`. |
| remediator.keda.enabled | bool | `false` | Render a ScaledObject. KEDA then owns the replica count. |
| remediator.keda.fallbackReplicas | string | `nil` | Replicas KEDA holds when the trigger fails three polls in a row. null uses `remediator.replicas`. |
| remediator.keda.maxReplicas | int | `4` | Ceiling. Size it to the GitHub budget, not the backlog: checks are rate-limit bound, so pods past the budget only park more timers (INV-0018 Obs 7). |
| remediator.keda.minReplicas | int | `0` | Floor. 0 is allowed: promotion does not depend on a running remediator (DESIGN-0032 D28). |
| remediator.keda.query | string | `""` | Prometheus query (trigger `prometheus`). Empty builds the default from `temporal.namespace` and this role's queue. |
| remediator.keda.targetQueueSize | string | `"50"` | Backlog per replica before KEDA scales out (either trigger). |
| remediator.maintenanceBatch | int | `200` | Lifecycle candidates (expire, withdraw, supersede, close_compliant) one sweep handles (REMEDIATION_MAINTENANCE_BATCH). |
| remediator.replicas | int | `1` | Replica count (split only). Ignored when `remediator.keda.enabled`. |
| remediator.reservationTTL | string | `"1h"` | How long a reserved pull-request slot waits for its PR before the sweep's maintenance frees it (REMEDIATION_RESERVATION_TTL). |
| remediator.resources | object | `{}` | Resources; empty falls back to `resources`. |
| remediator.sweepBatch | int | `500` | Due remediations one hourly `remediation-sweep` starts (REMEDIATION_SWEEP_BATCH). |
| remediator.sweepSpacing | string | `"30s"` | Gap between two remediations one sweep starts on the same installation (REMEDIATION_SWEEP_SPACING). A pull request costs about four of GitHub's 500 content-creating requests an hour, so 30s (about 120 runs an hour) keeps a first enablement under the secondary rate limit; starts past the hour wait for the next sweep. "0s" starts them all at once. |
| replicaCount | int | `1` | Number of replicas |
| resources | object | `{"limits":{"cpu":"500m","memory":"256Mi"},"requests":{"cpu":"100m","memory":"128Mi"}}` | Container resource requests and limits |
| revisionHistoryLimit | int | `3` | Number of old ReplicaSets retained for rollback. Defaults to 3 to keep the kubectl `get rs` view tidy; bump if you need more rollback headroom. Kubernetes default is 10. |
| securityContext | object | `{"allowPrivilegeEscalation":false,"capabilities":{"drop":["ALL"]},"readOnlyRootFilesystem":true}` | Container security context for every role and the migrate Job |
| service.httpPort | int | `80` | Webhook HTTP port |
| service.metricsPort | int | `9090` | Metrics port |
| service.type | string | `"ClusterIP"` | Service type |
| serviceAccount.annotations | object | `{}` | Annotations for the ServiceAccount |
| serviceAccount.create | bool | `true` | Create a ServiceAccount |
| serviceAccount.name | string | `""` | Override the ServiceAccount name |
| serviceMonitor.enabled | bool | `false` | Create Prometheus ServiceMonitor |
| serviceMonitor.interval | string | `"30s"` | Scrape interval |
| serviceMonitor.labels | object | `{}` | Additional labels for ServiceMonitor |
| store | object | `{"backend":"postgres","controls":{"all":{"existingSecret":"","existingSecretKey":"STORE_DSN_ALL"},"enabled":false,"evaluator":{"existingSecret":"","existingSecretKey":"STORE_DSN_EVALUATOR"},"remediator":{"existingSecret":"","existingSecretKey":"STORE_DSN_REMEDIATOR"}},"postgres":{"baked":{"existingSecret":"","existingSecretKey":"POSTGRES_PASSWORD","existingSecretROKey":"RO_PASSWORD","image":"postgres:18.4","podSecurityContext":{"fsGroup":999,"fsGroupChangePolicy":"OnRootMismatch","runAsGroup":999,"runAsNonRoot":true,"runAsUser":999},"resources":{"limits":{"cpu":"1000m","memory":"1Gi"},"requests":{"cpu":"100m","memory":"256Mi"}},"storageClassName":"","storageSize":"10Gi"},"cnpg":{"imageName":"ghcr.io/cloudnative-pg/postgresql:18.4","instances":1,"pooler":{"enabled":false,"instances":1,"monitoring":{"enablePodMonitor":false},"pgbouncer":{"defaultPoolSize":25,"maxClientConnections":100,"parameters":{},"poolMode":"transaction"},"service":{"annotations":{},"enabled":false,"labels":{"bgp.cilium.io/advertise-service":"default","bgp.cilium.io/ip-pool":"default"},"type":"LoadBalancer"},"type":"rw"},"storage":{"size":"10Gi","storageClass":""}},"existingSecret":"","existingSecretKey":"STORE_DSN","external":{"setup":{"activeDeadlineSeconds":300,"admin":{"existingSecret":"","passwordKey":"password","usernameKey":"username"},"adminDatabase":"postgres","all":{"existingSecret":"","passwordKey":"password","usernameKey":"username"},"backoffLimit":6,"database":"repoguardian","enabled":false,"evaluator":{"existingSecret":"","passwordKey":"password","usernameKey":"username"},"host":"","image":"","mode":"","owner":{"existingSecret":"","passwordKey":"password","role":"rg_owner","usernameKey":"username"},"port":5432,"readOnly":{"existingSecret":"","passwordKey":"password","role":"rg_api_ro","usernameKey":"username"},"remediator":{"existingSecret":"","passwordKey":"password","usernameKey":"username"},"resources":{"limits":{"cpu":"500m","memory":"128Mi"},"requests":{"cpu":"50m","memory":"64Mi"}},"revision":"","sslmode":"require","waitSeconds":240}},"mode":"baked"}}` | Persistent state store (per-repo reconcile state). See DESIGN-0012 §Backend modes. The in-memory backend was removed in IMPL-0016 (chart 1.0); postgres is the only supported value. |
| store.backend | string | `"postgres"` | Backend implementation. Only "postgres" is supported. |
| store.controls | object | `{"all":{"existingSecret":"","existingSecretKey":"STORE_DSN_ALL"},"enabled":false,"evaluator":{"existingSecret":"","existingSecretKey":"STORE_DSN_EVALUATOR"},"remediator":{"existingSecret":"","existingSecretKey":"STORE_DSN_REMEDIATOR"}}` | The controls line's database roles (IMPL-0028 Phase 6, DESIGN-0032 D31): rg_evaluator, rg_remediator and rg_all, and in baked mode a non-superuser owner, rg_owner, for the migrate Job. |
| store.controls.all.existingSecret | string | `""` | External mode, `topology: all`: Secret holding rg_all's DSN. |
| store.controls.all.existingSecretKey | string | `"STORE_DSN_ALL"` | Key inside existingSecret. |
| store.controls.enabled | bool | `false` | Provision the roles, mount STORE_DSN_EVALUATOR / STORE_DSN_REMEDIATOR into the controls roles' pods (a split controls pod then gets no STORE_DSN), and point the migrate Job at the controls chain as the owner. Off until IMPL-0029's switch-over; enable it only against an empty database. |
| store.controls.evaluator.existingSecret | string | `""` | External mode: Secret holding rg_evaluator's DSN. |
| store.controls.evaluator.existingSecretKey | string | `"STORE_DSN_EVALUATOR"` | Key inside existingSecret. |
| store.controls.remediator.existingSecret | string | `""` | External mode: Secret holding rg_remediator's DSN. |
| store.controls.remediator.existingSecretKey | string | `"STORE_DSN_REMEDIATOR"` | Key inside existingSecret. |
| store.postgres | object | `{"baked":{"existingSecret":"","existingSecretKey":"POSTGRES_PASSWORD","existingSecretROKey":"RO_PASSWORD","image":"postgres:18.4","podSecurityContext":{"fsGroup":999,"fsGroupChangePolicy":"OnRootMismatch","runAsGroup":999,"runAsNonRoot":true,"runAsUser":999},"resources":{"limits":{"cpu":"1000m","memory":"1Gi"},"requests":{"cpu":"100m","memory":"256Mi"}},"storageClassName":"","storageSize":"10Gi"},"cnpg":{"imageName":"ghcr.io/cloudnative-pg/postgresql:18.4","instances":1,"pooler":{"enabled":false,"instances":1,"monitoring":{"enablePodMonitor":false},"pgbouncer":{"defaultPoolSize":25,"maxClientConnections":100,"parameters":{},"poolMode":"transaction"},"service":{"annotations":{},"enabled":false,"labels":{"bgp.cilium.io/advertise-service":"default","bgp.cilium.io/ip-pool":"default"},"type":"LoadBalancer"},"type":"rw"},"storage":{"size":"10Gi","storageClass":""}},"existingSecret":"","existingSecretKey":"STORE_DSN","external":{"setup":{"activeDeadlineSeconds":300,"admin":{"existingSecret":"","passwordKey":"password","usernameKey":"username"},"adminDatabase":"postgres","all":{"existingSecret":"","passwordKey":"password","usernameKey":"username"},"backoffLimit":6,"database":"repoguardian","enabled":false,"evaluator":{"existingSecret":"","passwordKey":"password","usernameKey":"username"},"host":"","image":"","mode":"","owner":{"existingSecret":"","passwordKey":"password","role":"rg_owner","usernameKey":"username"},"port":5432,"readOnly":{"existingSecret":"","passwordKey":"password","role":"rg_api_ro","usernameKey":"username"},"remediator":{"existingSecret":"","passwordKey":"password","usernameKey":"username"},"resources":{"limits":{"cpu":"500m","memory":"128Mi"},"requests":{"cpu":"50m","memory":"64Mi"}},"revision":"","sslmode":"require","waitSeconds":240}},"mode":"baked"}` | Postgres-specific configuration. Ignored when backend != postgres. |
| store.postgres.baked | object | `{"existingSecret":"","existingSecretKey":"POSTGRES_PASSWORD","existingSecretROKey":"RO_PASSWORD","image":"postgres:18.4","podSecurityContext":{"fsGroup":999,"fsGroupChangePolicy":"OnRootMismatch","runAsGroup":999,"runAsNonRoot":true,"runAsUser":999},"resources":{"limits":{"cpu":"1000m","memory":"1Gi"},"requests":{"cpu":"100m","memory":"256Mi"}},"storageClassName":"","storageSize":"10Gi"}` | Baked Postgres-only configuration. |
| store.postgres.baked.existingSecret | string | `""` | Operator-supplied Secret holding the Postgres password. When set, the chart does NOT generate its own password Secret; the baked StatefulSet reads the password from this Secret and the app assembles STORE_DSN at runtime via $(POSTGRES_PASSWORD). Use this for GitOps/ArgoCD: the chart's default `lookup`-based password preservation returns nothing under `helm template`, so the generated password rotates on every sync and drifts from the already-initialised data directory (auth failures). Password must be URL-safe (alphanumeric) — it is interpolated into the DSN URL. |
| store.postgres.baked.existingSecretKey | string | `"POSTGRES_PASSWORD"` | Key inside existingSecret holding the password. |
| store.postgres.baked.existingSecretROKey | string | `"RO_PASSWORD"` | Key inside existingSecret holding the api role's read-only password (`repoguardian_ro`). Read only for a split API with no `api.roDsn.existingSecret`. URL-safe, like the admin password. |
| store.postgres.baked.image | string | `"postgres:18.4"` | Pinned image. Bump intentionally. |
| store.postgres.baked.podSecurityContext | object | `{"fsGroup":999,"fsGroupChangePolicy":"OnRootMismatch","runAsGroup":999,"runAsNonRoot":true,"runAsUser":999}` | Pod securityContext. Runs Postgres as the image's built-in non-root user (uid/gid 999) so the entrypoint skips its root-only chown of PGDATA (which fails on clusters/storage that forbid chown, e.g. restrictive admission policies or NFS root_squash); fsGroup makes kubelet set volume group ownership instead. Set to `{}` to restore the image default (root entrypoint + chown). |
| store.postgres.baked.resources | object | `{"limits":{"cpu":"1000m","memory":"1Gi"},"requests":{"cpu":"100m","memory":"256Mi"}}` | Resource requests/limits for the Postgres container. |
| store.postgres.baked.storageClassName | string | `""` | StorageClass name. Empty → cluster default. |
| store.postgres.baked.storageSize | string | `"10Gi"` | Persistent volume size. |
| store.postgres.cnpg | object | `{"imageName":"ghcr.io/cloudnative-pg/postgresql:18.4","instances":1,"pooler":{"enabled":false,"instances":1,"monitoring":{"enablePodMonitor":false},"pgbouncer":{"defaultPoolSize":25,"maxClientConnections":100,"parameters":{},"poolMode":"transaction"},"service":{"annotations":{},"enabled":false,"labels":{"bgp.cilium.io/advertise-service":"default","bgp.cilium.io/ip-pool":"default"},"type":"LoadBalancer"},"type":"rw"},"storage":{"size":"10Gi","storageClass":""}}` | CloudNativePG-only configuration. |
| store.postgres.cnpg.imageName | string | `"ghcr.io/cloudnative-pg/postgresql:18.4"` | CNPG-managed Postgres image. |
| store.postgres.cnpg.instances | int | `1` | Number of CNPG instances. |
| store.postgres.cnpg.pooler | object | `{"enabled":false,"instances":1,"monitoring":{"enablePodMonitor":false},"pgbouncer":{"defaultPoolSize":25,"maxClientConnections":100,"parameters":{},"poolMode":"transaction"},"service":{"annotations":{},"enabled":false,"labels":{"bgp.cilium.io/advertise-service":"default","bgp.cilium.io/ip-pool":"default"},"type":"LoadBalancer"},"type":"rw"}` | Connection pooler (PgBouncer). Disabled by default. |
| store.postgres.cnpg.pooler.instances | int | `1` | Pooler replica count. |
| store.postgres.cnpg.pooler.monitoring.enablePodMonitor | bool | `false` | Render a `PodMonitor` for the pooler. Requires the Prometheus Operator CRD. |
| store.postgres.cnpg.pooler.pgbouncer.defaultPoolSize | int | `25` | PgBouncer `default_pool_size`. |
| store.postgres.cnpg.pooler.pgbouncer.maxClientConnections | int | `100` | PgBouncer `max_client_conn`. |
| store.postgres.cnpg.pooler.pgbouncer.parameters | object | `{}` | Extra `pgbouncer.ini` parameters (key-value pairs). |
| store.postgres.cnpg.pooler.pgbouncer.poolMode | string | `"transaction"` | PgBouncer pool mode: `session`, `transaction`, or `statement`. |
| store.postgres.cnpg.pooler.service.annotations | object | `{}` | Extra Service annotations. |
| store.postgres.cnpg.pooler.service.enabled | bool | `false` | Enable an external LoadBalancer Service in front of the pooler. |
| store.postgres.cnpg.pooler.service.labels | object | `{"bgp.cilium.io/advertise-service":"default","bgp.cilium.io/ip-pool":"default"}` | Service labels. Defaults wire Cilium BGP IP advertisement. |
| store.postgres.cnpg.pooler.service.type | string | `"LoadBalancer"` | Service `type` (usually `LoadBalancer`). |
| store.postgres.cnpg.pooler.type | string | `"rw"` | Pooler type: `rw` (primary) or `ro` (read-only replicas). |
| store.postgres.cnpg.storage | object | `{"size":"10Gi","storageClass":""}` | Storage block. |
| store.postgres.existingSecret | string | `""` | Operator-supplied secret holding STORE_DSN. Required when mode=external. |
| store.postgres.existingSecretKey | string | `"STORE_DSN"` | Key inside existingSecret holding the DSN. Default: STORE_DSN. |
| store.postgres.external | object | `{"setup":{"activeDeadlineSeconds":300,"admin":{"existingSecret":"","passwordKey":"password","usernameKey":"username"},"adminDatabase":"postgres","all":{"existingSecret":"","passwordKey":"password","usernameKey":"username"},"backoffLimit":6,"database":"repoguardian","enabled":false,"evaluator":{"existingSecret":"","passwordKey":"password","usernameKey":"username"},"host":"","image":"","mode":"","owner":{"existingSecret":"","passwordKey":"password","role":"rg_owner","usernameKey":"username"},"port":5432,"readOnly":{"existingSecret":"","passwordKey":"password","role":"rg_api_ro","usernameKey":"username"},"remediator":{"existingSecret":"","passwordKey":"password","usernameKey":"username"},"resources":{"limits":{"cpu":"500m","memory":"128Mi"},"requests":{"cpu":"50m","memory":"64Mi"}},"revision":"","sslmode":"require","waitSeconds":240}}` | External-Postgres-only configuration (IMPL-0038). |
| store.postgres.external.setup.activeDeadlineSeconds | int | `300` | Upper bound on the Job's run time, in seconds. |
| store.postgres.external.setup.admin.existingSecret | string | `""` | Secret holding the admin's credentials. Required. |
| store.postgres.external.setup.admin.passwordKey | string | `"password"` | Key holding the admin's password. |
| store.postgres.external.setup.admin.usernameKey | string | `"username"` | Key holding the admin's username. |
| store.postgres.external.setup.adminDatabase | string | `"postgres"` | The database the Job first connects to, to create roles and the application database. |
| store.postgres.external.setup.all.existingSecret | string | `""` | Secret holding rg_all's credentials. Required with `topology: all`; the role is created only there. |
| store.postgres.external.setup.all.passwordKey | string | `"password"` | Key holding the password. |
| store.postgres.external.setup.all.usernameKey | string | `"username"` | Key holding the username; must be `rg_all`. |
| store.postgres.external.setup.backoffLimit | int | `6` | Job retries before it is marked failed. |
| store.postgres.external.setup.database | string | `"repoguardian"` | The application database. Created when missing. |
| store.postgres.external.setup.enabled | bool | `false` | Render the setup Job. Off by default: external installs render exactly as before. |
| store.postgres.external.setup.evaluator.existingSecret | string | `""` | Secret holding rg_evaluator's credentials. Required when evaluator pods run (split with github.eval.appId). |
| store.postgres.external.setup.evaluator.passwordKey | string | `"password"` | Key holding the password. |
| store.postgres.external.setup.evaluator.usernameKey | string | `"username"` | Key holding the username; must be `rg_evaluator`. |
| store.postgres.external.setup.host | string | `""` | The database instance's endpoint. Point at the instance or cluster endpoint, never RDS Proxy: the Job runs CREATE DATABASE and role DDL. |
| store.postgres.external.setup.image | string | `""` | Image carrying psql and pg_isready. Empty uses `store.postgres.baked.image`. |
| store.postgres.external.setup.mode | string | `""` | How the Job is delivered. Required when enabled; there is no default. `argocd`: a plain resource in sync wave 1 whose name carries a hash of its spec, so it runs once per change and not on every sync. `helm`: a pre-install,pre-upgrade hook. |
| store.postgres.external.setup.owner.existingSecret | string | `""` | Secret holding the owner's credentials. Required. |
| store.postgres.external.setup.owner.passwordKey | string | `"password"` | Key holding the password. |
| store.postgres.external.setup.owner.role | string | `"rg_owner"` | The owner role: owns the database and runs `repo-guardian migrate`. NOSUPERUSER NOCREATEROLE. |
| store.postgres.external.setup.owner.usernameKey | string | `"username"` | Key holding the username. The Job refuses to run when it differs from `role`. |
| store.postgres.external.setup.port | int | `5432` | The instance's port. |
| store.postgres.external.setup.readOnly.existingSecret | string | `""` | Secret holding the read-only login's credentials. The role is created only when this is set; required for a split API. |
| store.postgres.external.setup.readOnly.passwordKey | string | `"password"` | Key holding the password. |
| store.postgres.external.setup.readOnly.role | string | `"rg_api_ro"` | The API's read-only login. Never `repoguardian_ro`: the migrations grant to that name when it exists. |
| store.postgres.external.setup.readOnly.usernameKey | string | `"username"` | Key holding the username. The Job refuses to run when it differs from `role`. |
| store.postgres.external.setup.remediator.existingSecret | string | `""` | Secret holding rg_remediator's credentials. Required when remediator pods run (split with github.remediate.appId). |
| store.postgres.external.setup.remediator.passwordKey | string | `"password"` | Key holding the password. |
| store.postgres.external.setup.remediator.usernameKey | string | `"username"` | Key holding the username; must be `rg_remediator`. |
| store.postgres.external.setup.resources | object | `{"limits":{"cpu":"500m","memory":"128Mi"},"requests":{"cpu":"50m","memory":"64Mi"}}` | Resources for the setup container. |
| store.postgres.external.setup.revision | string | `""` | Free-form value folded into the Job name's hash. Change it to re-run the Job with nothing else changed, e.g. after rotating a password in a role's Secret. |
| store.postgres.external.setup.sslmode | string | `"require"` | libpq sslmode for the Job's connection: `require` (encrypted; what RDS with rds.force_ssl=1 accepts) or `disable` (a database with no TLS). The Job mounts no CA bundle, so the verify modes are not offered. |
| store.postgres.external.setup.waitSeconds | int | `240` | How long the Job waits for the instance to accept connections, in seconds. Must be less than `activeDeadlineSeconds`. |
| store.postgres.mode | string | `"baked"` | Source of the Postgres deployment. One of: "baked"    — chart renders a single-pod Postgres Deployment; "cnpg"     — chart renders a CloudNativePG `Cluster` CR; "external" — operator provides DSN via existingSecret. |
| templating | object | `{"vars":{}}` | Environment for the policy templates' `env "VAR"` helper, set on every role that loads the policy. Values are NOT secrets: use `extraEnv` with valueFrom for secret material. The chart rejects keys that collide with chart-managed env vars. |
| templating.vars | object | `{}` | Map of env-var key to value. |
| temporal | object | `{"address":"","auth":{"oidc":{"audience":"","clientId":"","existingSecret":"","scopes":[],"tokenUrl":""}},"namespace":"repo-guardian","taskQueue":"repo-guardian","tls":{"caSecret":"","disabled":false,"existingSecret":"","serverName":""}}` | Temporal connection. Every role that dials Temporal (ingest, worker, all) gets these; api never does. |
| temporal.address | string | `""` | Frontend `host:port`. Required. |
| temporal.auth.oidc | object | `{"audience":"","clientId":"","existingSecret":"","scopes":[],"tokenUrl":""}` | Authenticate with a bearer token from an OAuth2 client-credentials grant (Keycloak and the like) instead of mTLS. The token is cached and renewed a minute before it expires. KEDA's temporal trigger cannot mint these, so use `keda.trigger: prometheus` with OIDC. |
| temporal.auth.oidc.audience | string | `""` | `audience` parameter, for IdPs that take one. Keycloak sets the audience with a client-scope mapper instead. |
| temporal.auth.oidc.clientId | string | `""` | OAuth2 client ID. |
| temporal.auth.oidc.existingSecret | string | `""` | Secret holding the client secret under `client-secret`. Mounted as a file, never an env var. |
| temporal.auth.oidc.scopes | list | `[]` | Scopes to request. |
| temporal.auth.oidc.tokenUrl | string | `""` | The IdP's token endpoint, e.g. `https://keycloak/realms/<realm>/protocol/openid-connect/token`. |
| temporal.namespace | string | `"repo-guardian"` | Temporal namespace. |
| temporal.taskQueue | string | `"repo-guardian"` | Task queue the worker polls and ingest signals through. |
| temporal.tls.caSecret | string | `""` | Secret with only `ca.crt`: verify the frontend's certificate without presenting one, for `auth.oidc` against a private CA. Empty with OIDC uses the system roots. |
| temporal.tls.disabled | bool | `false` | Plaintext to the frontend (TEMPORAL_TLS_DISABLED). Only for a cluster-internal frontend that serves no TLS; with `auth.oidc` the bearer token is then readable on the wire, and the worker logs a warning. |
| temporal.tls.existingSecret | string | `""` | Secret with `tls.crt`, `tls.key` and (optionally) `ca.crt` for mTLS. Mounted only into roles that dial Temporal. |
| temporal.tls.serverName | string | `""` | Server name to verify the frontend certificate against. |
| tolerations | list | `[]` | Tolerations |
| topology | string | `"split"` | Deployment shape (DESIGN-0026 § Chart 2.0.0). `split` renders one Deployment per role: `ingest` (webhooks), `evaluator` and `remediator` (each when its App is set) and, when `api.enabled`, `api`. `all` renders a single Deployment running every role, for small installs and the homelab. |
| ui | object | `{"docsUrl":"","enabled":false,"existingSecret":"","githubHost":"github.com","image":{"repository":"ghcr.io/donaldgifford/repo-guardian-ui","tag":""},"ingress":{"annotations":{},"className":"","enabled":false,"host":"","tls":[]},"oidc":{"authorizationParams":{},"clientId":"repo-guardian-ui","scopes":["openid","profile","email","offline_access"],"tokenAuthMethod":"client_secret_post"},"pdb":{"enabled":true,"minAvailable":1},"port":3000,"publicUrl":"","replicas":2,"resources":{"limits":{"memory":"256Mi"},"requests":{"cpu":"50m","memory":"96Mi"}},"sessionTTL":"8h"}` | The business UI (DESIGN-0027): a Bun BFF serving the SPA, proxying /api to the api Service and holding the OIDC session. Requires api.enabled and api.auth.enabled. |
| ui.docsUrl | string | `""` | https URL of the operator's documentation. When set the sidebar shows a Docs group linking to it; unset hides the group. |
| ui.enabled | bool | `false` | Render the ui Deployment, Service and PDB. |
| ui.existingSecret | string | `""` | Secret with keys `oidc-client-secret` and `session-keys` (comma-separated, at least 32 bytes each; the first seals). Required. |
| ui.githubHost | string | `"github.com"` | GitHub host PR and repository links point at. |
| ui.image.repository | string | `"ghcr.io/donaldgifford/repo-guardian-ui"` | UI image repository. |
| ui.image.tag | string | `""` | UI image tag; defaults to the chart's appVersion, because both images are released together from one tag. |
| ui.ingress.annotations | object | `{}` | Annotations for the Ingress. |
| ui.ingress.className | string | `""` | IngressClass name. |
| ui.ingress.enabled | bool | `false` | Render an Ingress sending the whole host to the ui Service. The only Ingress the chart renders; fails render unless api.auth.enabled. |
| ui.ingress.host | string | `""` | The UI's host name. |
| ui.ingress.tls | list | `[]` | TLS blocks, as in networking.k8s.io/v1 IngressTLS. |
| ui.oidc.authorizationParams | object | `{}` | Extra authorize-request parameters (string values), e.g. `{audience: "https://repo-guardian-api"}` for Auth0. May not set redirect_uri, scope, state, nonce, code_challenge, code_challenge_method, response_type or client_id. |
| ui.oidc.clientId | string | `"repo-guardian-ui"` | OIDC client ID (a confidential client). The issuer is api.auth.issuer: the UI and the API trust the same IdP. |
| ui.oidc.scopes | list | `["openid","profile","email","offline_access"]` | Scopes requested at login. No `groups` scope by default: Keycloak's audience and group mappers need none, and Okta's custom authorization servers reject a scope they do not define. Add it where your provider issues groups only for that scope. |
| ui.oidc.tokenAuthMethod | string | `"client_secret_post"` | How the client secret reaches the token endpoint: `client_secret_post` or `client_secret_basic`. |
| ui.pdb.enabled | bool | `true` | Render a PodDisruptionBudget. |
| ui.pdb.minAvailable | int | `1` | Pods kept through voluntary disruptions. |
| ui.port | int | `3000` | Container port the BFF listens on. |
| ui.publicUrl | string | `""` | Browser-facing origin (https://host). Defaults to https://<ui.ingress.host>; set it when the ingress is yours. |
| ui.replicas | int | `2` | Replica count. |
| ui.resources | object | `{"limits":{"memory":"256Mi"},"requests":{"cpu":"50m","memory":"96Mi"}}` | Resources for the ui container. |
| ui.sessionTTL | string | `"8h"` | Absolute session length; token refresh never extends it. |
| worker | object | `{"buildId":""}` | The controls workers' shared Temporal settings. |
| worker.buildId | string | `""` | Temporal worker build ID (TEMPORAL_BUILD_ID). Empty uses `image.tag`, then the chart's appVersion. Each worker promotes its build to the deployment's current version at startup, and the newest semver build wins, so it must change whenever the image does. Set it only for images whose tag is not a version. |


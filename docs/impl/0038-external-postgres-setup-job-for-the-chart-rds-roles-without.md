---
id: IMPL-0038
title: "External Postgres setup Job for the chart (RDS roles without hand-run SQL)"
status: Completed
author: Donald Gifford
created: 2026-12-03
---

<!-- markdownlint-disable-file MD024 MD025 MD041 -->

# IMPL-0038: External Postgres setup Job for the chart (RDS roles without hand-run SQL)

<!--toc:start-->
<!-- markdownlint-capture -->
<!-- markdownlint-disable MD013 -->
- [Objective](#objective)
- [Scope](#scope)
  - [In Scope](#in-scope)
  - [Out of Scope](#out-of-scope)
- [Pre-implementation audit](#pre-implementation-audit)
- [Design decisions the plan makes](#design-decisions-the-plan-makes)
- [How the phases are ordered](#how-the-phases-are-ordered)
- [Implementation Phases](#implementation-phases)
  - [Phase 1: Values, guards and the setup SQL](#phase-1-values-guards-and-the-setup-sql)
    - [Tasks](#tasks)
    - [Success Criteria](#success-criteria)
  - [Phase 2: Prove the SQL as a simulated RDS master](#phase-2-prove-the-sql-as-a-simulated-rds-master)
    - [Tasks](#tasks-1)
    - [Success Criteria](#success-criteria-1)
  - [Phase 3: The Job's shape](#phase-3-the-jobs-shape)
    - [Tasks](#tasks-2)
    - [Success Criteria](#success-criteria-2)
  - [Phase 4: helm-unittest and the no-diff proof](#phase-4-helm-unittest-and-the-no-diff-proof)
    - [Tasks](#tasks-3)
    - [Success Criteria](#success-criteria-3)
  - [Phase 5: Documentation](#phase-5-documentation)
    - [Tasks](#tasks-4)
    - [Success Criteria](#success-criteria-4)
  - [Phase 6: Release and the pull request](#phase-6-release-and-the-pull-request)
    - [Tasks](#tasks-5)
    - [Success Criteria](#success-criteria-5)
- [File Changes](#file-changes)
- [Testing Plan](#testing-plan)
- [Dependencies](#dependencies)
- [Open Questions](#open-questions)
  - [OQ1: Where do the values live and what are they called?](#oq1-where-do-the-values-live-and-what-are-they-called)
  - [OQ2: What is the default mode?](#oq2-what-is-the-default-mode)
  - [OQ3: What does the name hash cover?](#oq3-what-does-the-name-hash-cover)
  - [OQ4: Does the owner own the database, or only the schema?](#oq4-does-the-owner-own-the-database-or-only-the-schema)
  - [OQ5: Where do the owner's and the read-only login's names come from?](#oq5-where-do-the-owners-and-the-read-only-logins-names-come-from)
  - [OQ6: Which roles are created when?](#oq6-which-roles-are-created-when)
  - [OQ7: A failed ALTER ROLE ... PASSWORD can put the password in the server log](#oq7-a-failed-alter-role--password-can-put-the-password-in-the-server-log)
  - [OQ8: How much of rds-terraform-variables.md is rewritten here?](#oq8-how-much-of-rds-terraform-variablesmd-is-rewritten-here)
  - [OQ9: What is released, and under which label?](#oq9-what-is-released-and-under-which-label)
  - [OQ10: How does the integration test get the Job's script?](#oq10-how-does-the-integration-test-get-the-jobs-script)
  - [OQ11: Does this need a DESIGN document first?](#oq11-does-this-need-a-design-document-first)
- [References](#references)
<!-- markdownlint-restore -->
<!--toc:end-->

<!--docz:objective:start-->
## Objective

Add an opt-in setup Job to the chart that, on `store.postgres.mode:
external`, connects as the instance's admin (the RDS master user) and
creates or updates every database role repo-guardian needs, so nobody
runs the SQL in `docs/operations/v2-onboarding.md` and
`docs/operations/aws.md` by hand. The target environment is EKS with
Argo CD against Amazon RDS for PostgreSQL 18, with every credential
arriving as an existing Secret from External Secrets Operator.

**Implements:** no RFC or DESIGN. The source is the deployment brief
"Add an external-Postgres database setup Job to the repo-guardian and
boopd charts" (2026-12-03), repo-guardian half only. It extends
[DESIGN-0032](../design/0032-evaluation-and-remediation-workflows-change-driven-remediation.md)
D8/D31 (the controls database roles), which left external mode to
hand-run SQL.

Baseline: chart 2.1.0 / appVersion 2.1.0 (`v2.1.0`). Baked and CNPG
behaviour does not change.

<!--docz:objective:end-->

<!--docz:scope:start-->
## Scope

<!--docz:in-scope:start-->
### In Scope

- A setup Job rendered only with `store.postgres.mode: external` and
  the new opt-in value, off by default.
- Idempotent SQL: create the database if missing, create each role if
  missing, reset each password from its Secret on every run, apply
  ownership, grants and default privileges.
- Roles: the owner (default `rg_owner`), `rg_evaluator`,
  `rg_remediator`, `rg_all` for `topology: all`, and the API's
  read-only login (default `rg_api_ro`).
- Two modes: `argocd` (a plain resource in sync wave 1 with a content
  hash in its name, no TTL) and `helm` (a `pre-install,pre-upgrade`
  hook).
- A hardened pod: non-root, read-only root filesystem, all
  capabilities dropped, RuntimeDefault seccomp, no service account
  token, `backoffLimit`, `activeDeadlineSeconds`, a `pg_isready` wait.
- `values.yaml`, `values.schema.json`, render guards, helm-unittest
  suites.
- An integration test against `postgres:18` as a `NOSUPERUSER
  CREATEROLE CREATEDB` admin that runs the Job's real script.
- Docs: `aws.md`, `v2-onboarding.md`, `rds-terraform-variables.md`,
  the chart README template, `CLAUDE.md`.
- One pull request, labelled `dont-release`, with chart `version`
  2.2.0.

<!--docz:in-scope:end-->

<!--docz:out-of-scope:start-->
### Out of Scope

- The boopd chart. The brief covers both; this plan is repo-guardian
  only.
- Any change to baked or CNPG provisioning, their Secrets or their
  hook Jobs.
- Any change to the migrations, the binary or the role names the
  migrations fix (`rg_evaluator`, `rg_remediator`, `rg_all`).
- Creating the RDS instance, RDS Proxy, Secrets Manager secrets or the
  `ExternalSecret` objects. The chart reads Secrets that exist.
- NetworkPolicies. The chart renders none today (audit below), so
  there is no egress rule to add.
- Restarting workloads after a password rotation. The Job resets the
  database password; rolling the pods that hold the old DSN stays the
  operator's (documented).
- IAM database authentication.
- Adopting a database whose tables are owned by a role other than the
  configured owner. The Job targets an empty database or one this
  chart's owner already migrated.

<!--docz:out-of-scope:end-->
<!--docz:scope:end-->

## Pre-implementation audit

Verified against the tree at `cc97e3f` on 2026-12-03.

- **External mode provisions nothing.**
  `repo-guardian.controlsProvisioned` is true only for `baked` and
  `cnpg`. `tests/controls_store_test.yaml` has "external provisions
  nothing in the chart". `validateControlsStore` requires the per-role
  DSN Secrets on external, and `validateRoles` requires
  `api.roDsn.existingSecret` for split + api on external.
- **What baked has to reuse.** `templates/store-postgres-roles.yaml`
  renders the `<pg>-controls-roles` Job from
  `repo-guardian.controlsRolesSQL`, `controlsPasswordVars`,
  `controlsPasswordEnv` and `pgWaitScript`. All of the first three
  read `repo-guardian.controlsDBRoles`, which adds `rg_owner` only
  when `mode == "baked"`, and `controlsPasswordEnv` hard-codes the
  Secret name `<pg>-<role>` with key `password`. Reuse therefore means
  parameterising the role list and the Secret reference, not calling
  the helpers as they are.
- **The existing SQL does not use `DO` blocks, and must not start
  to.** It uses `SELECT ... AS missing \gset` + `\if :missing` and
  then `ALTER ROLE ... PASSWORD :'<role>_pw'`. psql does not expand
  `:'var'` inside a dollar-quoted `DO` body, so a `DO` block cannot
  take the password as a variable. The brief's "`DO` blocks" is met in
  intent (create if missing) by the `\gset`/`\if` pattern.
- **Hard-coded baked assumptions.** The baked Job connects to
  `PGDATABASE=repoguardian` as `PGUSER=repoguardian`; `roGrantsSQL`
  names the database `repoguardian` and `FOR ROLE repoguardian`. The
  external Job needs its own database name, admin database, host, port
  and `sslmode`.
- **The read-only login.** Baked and CNPG call it `repoguardian_ro`;
  `aws.md` and `pgtest.ReadOnlyRole` call the external one
  `rg_api_ro`. Migration `00001_core.sql` grants to `repoguardian_ro`
  when it exists and sets default privileges for it, so the external
  Job must refuse that name. `aws.md` has the owner run `ALTER DEFAULT
  PRIVILEGES` and `GRANT SELECT ON ALL TABLES` by hand after the first
  migration; the Job replaces both.
- **Both application roles must exist whichever Apps are configured.**
  The migrations grant to `rg_evaluator` and `rg_remediator` by name
  (`00001`, `00009`), so the Job creates both even when only one App
  is set, and `rg_all` is a member of both.
- **Argo ladder.** `_helpers.tpl` documents waves 0 (everything
  else), 1 (controls-roles Job), 2 (migrate), 3 (read-only role Job),
  4 (workloads). `argoHook` renders a `Sync` hook with
  `BeforeHookCreation`. The baked roles Job and the new Job are
  mutually exclusive by mode, so wave 1 is free on external.
- **Migrate Job on external.** It reads `STORE_DSN` from
  `store.postgres.existingSecret` (the owner's DSN) through
  `migrateDSNEnv`; hooks `post-install,pre-upgrade,pre-rollback`,
  weight 0. No change needed.
- **Pod security precedent.** The baked psql Jobs run with
  `store.postgres.baked.podSecurityContext` (uid/gid 999), drop all
  capabilities, RuntimeDefault seccomp, and are explicitly *not*
  read-only-root ("the image's shell may spool the SQL heredoc to
  /tmp"). The new Job mounts an `emptyDir` at `/tmp` to get a
  read-only root.
- **No NetworkPolicy** exists anywhere under `charts/repo-guardian`.
- **Nothing sets `ttlSecondsAfterFinished`**, and no template hashes
  content into a resource name yet (only `checksum/*` annotations in
  `deployment.yaml`).
- **Integration tests.** `pgtest.Start` runs `postgres:18.4-alpine`
  with a superuser `test`; `pgtest.ControlsRoles` creates the roles
  with its own Go statements ("Keep the statements in step with the
  chart's store-postgres-roles init script"). No Go test renders the
  chart today. The CI `test-integration` job installs Go only (no
  helm) and runs on the `go`, `sql` and `workflows` filters, not
  `helm`, so a chart-SQL test would neither run nor trigger there
  without a CI change.
- **`docs/operations/rds-terraform-variables.md` is v1 in six
  places**: requirements 1, 2 and 4 (in-process migrations, one DSN),
  § Pinning (golang-migrate; recommends
  `default_query_exec_mode=simple_protocol`), § Chart values
  (`store.postgres.maxConns`, which now fails the render),
  § Connection math, the verification checklist
  (`repo_state|schema_migrations`), and the "Migrations run in every
  replica" limitation. `simple_protocol` appears nowhere else in the
  repository.
- **Release.** `Chart.yaml` is 2.1.0 / "2.1.0". `ct.yaml` has
  `check-version-increment: false`. `check:changelog` requires a
  `ui/CHANGELOG.yaml` entry only when `appVersion` changes.

## Design decisions the plan makes

These follow from the brief and the audit. The ones with real
alternatives were settled in [Open Questions](#open-questions).

1. **One new template**, `templates/store-postgres-setup.yaml`, and
   one new helper section in `_helpers.tpl`. The baked template is not
   touched.
2. **Shared SQL through a parameterised helper.** The create-if-missing
   + `ALTER ROLE ... PASSWORD` block moves into a helper that takes a
   role list; `controlsRolesSQL` calls it with today's list so the
   baked render stays byte-identical (asserted in Phase 4).
3. **The script connects twice.** First to the admin database
   (`postgres`) for roles and `CREATE DATABASE ... \gexec`, then
   `\connect` to the application database for schema grants and
   default privileges.
4. **Owner-run statements use `SET ROLE`.** The admin runs `GRANT
   <owner> TO CURRENT_USER WITH SET TRUE, INHERIT FALSE`, then `SET
   ROLE <owner>` for `ALTER DEFAULT PRIVILEGES` and `GRANT SELECT ON
   ALL TABLES`, then `RESET ROLE`. An RDS master is not a superuser
   and cannot grant on another role's tables any other way.
5. **Passwords never enter SQL text or shell strings.** Each is an env
   var from its Secret, bound with `psql -v <role>_pw="$VAR"` and used
   as `:'<role>_pw'`. The script has no `set -x`, runs psql with
   `--no-psqlrc -v ON_ERROR_STOP=1 -v VERBOSITY=terse`, and never
   echoes a variable.
6. **Wave 1**, the baked roles Job's slot.
7. **`sslmode=require` by default** (`PGSSLMODE`), configurable for
   `verify-full`.
8. **The Job needs `store.controls.enabled`.** Without it the workers
   connect as the owner and the roles are unused; a guard says so.

## How the phases are ordered

The risk is Postgres 16+ role semantics under a non-superuser admin,
so the SQL is proven first: Phase 1 lands the values and the SQL with
a minimal Job, Phase 2 runs that Job's real script against
`postgres:18` as a simulated RDS master. Only then does Phase 3 finish
the Job's shape (name hash, modes, hardening), Phase 4 lock it with
helm-unittest, Phase 5 rewrite the docs against final value names, and
Phase 6 release. All six phases are one pull request
([[feedback-one-pr-per-impl]] in memory).

## Implementation Phases

Each phase builds on the previous one. A phase is complete when all its
tasks are checked off and its success criteria are met.

---

<!--docz:phase:start-->
### Phase 1: Values, guards and the setup SQL

The value surface, the render guards, and the SQL as a helper, with a
minimal Job that renders the script so Phase 2 has something real to
run. Value names per OQ1.

```yaml
store:
  postgres:
    external:
      setup:
        enabled: false
        mode: ""                  # argocd | helm; required when enabled
        revision: ""              # bump to force a re-run, e.g. on rotation
        host: ""                  # instance endpoint, never RDS Proxy
        port: 5432
        database: repoguardian
        adminDatabase: postgres
        sslmode: require
        image: ""                 # empty = store.postgres.baked.image
        admin:      {existingSecret: "", usernameKey: username, passwordKey: password}
        owner:      {role: rg_owner,  existingSecret: "", usernameKey: username, passwordKey: password}
        evaluator:  {existingSecret: "", usernameKey: username, passwordKey: password}
        remediator: {existingSecret: "", usernameKey: username, passwordKey: password}
        all:        {existingSecret: "", usernameKey: username, passwordKey: password}
        readOnly:   {role: rg_api_ro, existingSecret: "", usernameKey: username, passwordKey: password}
        backoffLimit: 6
        activeDeadlineSeconds: 300
        waitSeconds: 240
        resources: {}
```

<!--docz:tasks:start-->
#### Tasks

- [x] 1.1 Add the `store.postgres.external.setup` block to
  `values.yaml` with helm-docs comments on every key, including the
  "instance endpoint, never RDS Proxy" note on `host`.
- [x] 1.2 Add the block to `values.schema.json`: types, `mode` enum
  (`""`, `argocd`, `helm`), `sslmode` enum, integer bounds, and the
  identifier pattern `^[a-z_][a-z0-9_]{0,62}$` on `owner.role`,
  `readOnly.role`, `database` and `adminDatabase` (they are rendered
  into SQL as identifiers).
- [x] 1.3 Add `repo-guardian.externalSetupEnabled` and
  `repo-guardian.validateExternalSetup` to `_helpers.tpl`, included
  from the new template and from `deployment.yaml` beside the other
  guards. It fails the render when: `enabled` with `store.postgres.mode`
  other than `external`; `enabled` without `store.controls.enabled`;
  `setup.mode` empty or unknown;
  `host` empty; `admin.existingSecret` or `owner.existingSecret`
  empty; a role the topology needs has no Secret (per OQ6);
  `readOnly.role` or `owner.role` is `repoguardian_ro`; any two role
  names collide; `waitSeconds >= activeDeadlineSeconds`. Each message
  names the value and links
  `docs/operations/aws.md#database-setup-job`.
- [x] 1.4 Extract the create-if-missing + `ALTER ROLE ... PASSWORD`
  block from `controlsRolesSQL` into a helper taking a list of
  `{name, attrs, login}`; make `controlsRolesSQL` call it with today's
  list. Diff the baked render before and after: identical.
- [x] 1.5 Write `repo-guardian.externalSetupSQL`, in this order:
  (1) roles via the 1.4 helper, a role without a Secret created
  `NOLOGIN` and its password left alone (OQ6);
  (2) `GRANT rg_evaluator, rg_remediator TO rg_all` for `topology:
  all`;
  (3) `GRANT <owner> TO CURRENT_USER WITH SET TRUE, INHERIT FALSE`;
  (4) `SELECT format('CREATE DATABASE %I OWNER %I', ...) WHERE NOT
  EXISTS (...) \gexec`;
  (5) `ALTER DATABASE <db> OWNER TO <owner>` (OQ4), through `\gexec`
  only when the database's owner differs;
  (6) `\connect <db>`, then `SET ROLE <owner>`;
  (7) `GRANT ALL ON SCHEMA public TO <owner>`, `GRANT USAGE ON SCHEMA
  public TO rg_evaluator, rg_remediator`;
  (8) with a read-only login: `GRANT CONNECT ON DATABASE`, `GRANT
  USAGE ON SCHEMA public`, `ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT ON TABLES TO <ro>`, `GRANT SELECT ON ALL TABLES IN
  SCHEMA public TO <ro>`;
  (9) `RESET ROLE`.
  As built, two things differ from the first draft of this task, both
  because the admin holds the owner `INHERIT FALSE`: the re-own is
  conditional (once the owner owns the database the admin is no longer
  its owner, so an unconditional `ALTER DATABASE ... OWNER` fails on
  the second run), and every statement after `\connect` runs under
  `SET ROLE <owner>` (the admin cannot grant on the owner's database,
  schema or tables). `repo-guardian.externalSetupRoles` carries the
  role list (OQ6).
- [x] 1.6 Write `repo-guardian.externalSetupEnv` (PGHOST, PGPORT,
  PGDATABASE = admin database, PGSSLMODE, PGCONNECT_TIMEOUT, PGUSER and
  PGPASSWORD from the admin Secret's keys, one `<ROLE>_PASSWORD` and
  one `<ROLE>_USERNAME` per role with a Secret) and
  `repo-guardian.externalSetupPasswordVars` (the `-v` flags),
  following `controlsPasswordEnv`/`Vars`. As built, the expected name
  is a literal argument in the script (1.7), not a `<ROLE>_EXPECTED`
  env var: one less thing to wire.
- [x] 1.7 Write `repo-guardian.externalSetupScript`: `set -eu`; the
  username check (OQ5): for each role with a Secret, compare
  `<ROLE>_USERNAME` with the role's name (a literal in the script) and
  exit non-zero naming the role and both names, before any connection
  is made; the `pg_isready` wait sized from `waitSeconds`; then one
  `psql --no-psqlrc -v ON_ERROR_STOP=1 -v VERBOSITY=terse <vars>
  <<'SQL'`. As built, the wait is a sibling of `pgWaitScript`, not a
  parameter on it, so the baked render is untouched.
- [x] 1.8 Add `templates/store-postgres-setup.yaml` with a minimal Job
  (fixed name, the image, the script, the env, `namespace: {{
  .Release.Namespace }}`), gated on `externalSetupEnabled`.
- [x] 1.9 `make helm-lint` and `make helm-unittest` pass with no
  existing suite changed.

<!--docz:tasks:end-->

<!--docz:criteria:start-->
#### Success Criteria

- With default values, and with each of baked, cnpg and external
  values that do not set `setup.enabled`, `helm template` output is
  byte-identical to the same render at `v2.1.0`.
- With `setup.enabled`, the Job renders and its script contains no
  password, no Secret value and no `DO $$` block that reads a psql
  variable.
- Every guard in 1.3 fails the render with a message naming the value.
- `make helm-lint` and `make helm-unittest` pass.

<!--docz:criteria:end-->
<!--docz:phase:end-->

---

<!--docz:phase:start-->
### Phase 2: Prove the SQL as a simulated RDS master

An integration test that runs the Job's real script, taken from `helm
template`, against `postgres:18` as an admin created `NOSUPERUSER
CREATEROLE CREATEDB`. Nothing in this phase runs as the container's
superuser except creating that admin.

<!--docz:tasks:start-->
#### Tasks

- [x] 2.1 Add `pgtest.StartAsRDSAdmin(tb)`: start the container, then
  as the superuser create `rds_admin LOGIN NOSUPERUSER CREATEROLE
  CREATEDB` with a password containing shell- and SQL-hostile
  characters (`'`, `"`, `$`, `\`, backtick, space, `%`, `;`), and
  return its connection details. The container joins a Docker network
  so a second container can reach it by name.
- [x] 2.2 Add a test helper that runs `helm template` with a
  testdata values file (`--show-only
  templates/store-postgres-setup.yaml`), decodes the Job, and returns
  its image, script and env names. A missing `helm` binary fails the
  test, never skips it.
- [x] 2.3 Add a helper that runs that script in a container from the
  Job's image on the same network, with the Job's env filled from test
  values and the Job's security settings: uid 999, read-only root
  filesystem, tmpfs at `/tmp`, all capabilities dropped. It returns
  the exit code and combined output.
- [x] 2.4 `TestExternalSetup_FirstRunCreatesEverything` (database
  absent): the database exists and is owned by the owner; each role
  exists with the expected attributes (`rolsuper`, `rolcreaterole`,
  `rolcanlogin`); `rg_all` is a member of both application roles.
- [x] 2.5 `TestExternalSetup_DatabaseAlreadyExists`: the admin creates
  the database first (as RDS does with `database_name`), so it starts
  owned by the admin; the run succeeds and ownership moves.
- [x] 2.6 `TestExternalSetup_IsIdempotent`: run twice, second run
  exits 0, and a catalog snapshot (`pg_roles`, `pg_auth_members`,
  `pg_database.datdba`, `pg_default_acl`, schema ACL) is equal before
  and after.
- [x] 2.7 `TestExternalSetup_RotatesAPassword`: run, connect as
  `rg_evaluator`, change that role's password input, run again; the
  old password is refused and the new one connects. Passwords carry
  the hostile characters from 2.1.
- [x] 2.8 `TestExternalSetup_MigrationsRunAsOwner`: after the setup,
  apply the whole controls chain with `postgres.NewControlsMigrator`
  as the owner, then connect as each role and prove its boundary: the
  evaluator and remediator pass `RequireControlsSchema`; the read-only
  login can `SELECT` from a table the migrations created and is
  refused an `INSERT`; `rg_all` can do what both application roles
  can.
- [x] 2.9 `TestExternalSetup_ReadOnlySeesLaterTables`: after 2.8, the
  owner creates a new table; the read-only login can read it (the
  default privileges took).
- [x] 2.10 `TestExternalSetup_OutputHoldsNoPassword`: on a successful
  run and on a forced failure (an unreachable role membership, or a
  bad identifier), the container output contains none of the
  passwords.
- [x] 2.11 `TestExternalSetup_SplitTopologyHasNoRgAll` and the
  no-read-only-Secret case: the roles OQ6 says are not created are
  absent.
- [x] 2.11a `TestExternalSetup_RefusesAMismatchedUsername`: a role
  Secret whose `username` differs from the chart's role name makes the
  script exit non-zero before any SQL; no role and no database was
  created, and the output names the role.
- [x] 2.12 Fix whatever 2.4–2.11 find in the Phase 1 SQL, and record
  each Postgres 16+ finding (membership `SET`/`INHERIT` options, what
  `ALTER DATABASE OWNER` and `ALTER DEFAULT PRIVILEGES` needed) in the
  helper's comment.
  Findings, all recorded in `_helpers.tpl`:
  (i) the first run failed on `ALTER ROLE ... NOSUPERUSER` with
  "permission denied to alter role": on Postgres 16+ only a superuser
  may name the SUPERUSER attribute in `ALTER ROLE`, in either
  direction. The external role list names no `NOSUPERUSER` (the baked
  list, run by a superuser, is unchanged). The by-hand SQL in the
  docs uses `CREATE ROLE ... NOSUPERUSER`, which is allowed; 5.1 and
  5.5 keep it to `CREATE`.
  (ii) creating or re-owning the database needs `GRANT <owner> TO
  CURRENT_USER WITH SET TRUE`; without it both fail with "must be able
  to SET ROLE".
  (iii) the conditional re-own and the `SET ROLE <owner>` block from
  1.5 hold as written.
  The by-name test in 2.11 is
  `TestExternalSetup_CreatesOnlyTheRolesTheTopologyNeeds`, three
  subtests.
- [x] 2.13 Prove the suite is not vacuous
  ([[feedback-verify-test-non-vacuous]]): remove the `GRANT <owner> TO
  CURRENT_USER` line and confirm 2.5 fails; remove the `ALTER ROLE ...
  PASSWORD` line and confirm 2.7 fails; remove the default-privileges
  line and confirm 2.9 fails. Restore each.
  Done 2026-12-04. Without the self-grant every test that runs the
  Job fails ("must be able to SET ROLE"). With the password reset
  only on creation, `RotatesAPassword` fails ("the old password still
  logs in") and so does the forced-failure case of 2.10. Without the
  default privileges, `ReadOnlySeesLaterTables` and
  `MigrationsRunAsOwner` fail on "permission denied for table". One
  thing the suite does not prove: `VERBOSITY=terse` is not what keeps
  the password out of the output in 2.10's failure (psql prints no
  statement text for a permission error at default verbosity either);
  it stays as cover for errors that carry a position.
- [x] 2.14 CI: add `azure/setup-helm` to the `test-integration` job
  and add `needs.changes.outputs.helm == 'true'` to its `if:`, so a
  chart change runs the test.
- [x] 2.15 `make test-integration` passes locally.

<!--docz:tasks:end-->

<!--docz:criteria:start-->
#### Success Criteria

- Every test in 2.4–2.11 passes with the admin a non-superuser, and
  the test asserts `rolsuper = false` for the role it connects as
  before running anything.
- The three neutralised-fix checks in 2.13 each turned a test red.
- The `test-integration` job runs on a pull request that changes only
  `charts/**`.

<!--docz:criteria:end-->
<!--docz:phase:end-->

---

<!--docz:phase:start-->
### Phase 3: The Job's shape

Turn the minimal Job into the one the brief specifies: two modes, a
content hash in the name, no TTL, a hardened pod.

<!--docz:tasks:start-->
#### Tasks

- [x] 3.1 `repo-guardian.externalSetupHash`: the first 8 hex
  characters of a sha256 over the rendered script, `revision`, and
  every other value that reaches the Job's spec: image, host, port,
  admin database, `sslmode`, Secret names and keys, resources,
  deadlines (OQ3).
- [x] 3.2 `mode: argocd`: name `<fullname>-db-setup-<hash>`, annotation
  `argocd.argoproj.io/sync-wave: "1"`, no `argocd.argoproj.io/hook`,
  no `helm.sh/hook`, no `ttlSecondsAfterFinished`. A comment in the
  template says why each of the three is absent.
- [x] 3.3 `mode: helm`: name `<fullname>-db-setup`, `helm.sh/hook:
  pre-install,pre-upgrade`, weight `-5`, delete policy
  `before-hook-creation,hook-succeeded`, plus `argoHook "1"` so an
  Argo CD user who picks this mode still gets an ordered (every-sync)
  run instead of a PreSync one.
- [x] 3.4 Pod: `restartPolicy: Never`, `automountServiceAccountToken:
  false`, no `serviceAccountName`, `imagePullSecrets` from values,
  pod `securityContext` `runAsNonRoot: true`, uid/gid 999,
  `seccompProfile: RuntimeDefault`.
- [x] 3.5 Container: `readOnlyRootFilesystem: true`,
  `allowPrivilegeEscalation: false`, `capabilities.drop: [ALL]`, an
  `emptyDir` (`medium: Memory`, small `sizeLimit`) at `/tmp`,
  `resources` from values.
- [x] 3.6 `backoffLimit` and `activeDeadlineSeconds` from values.
- [x] 3.7 Labels: the chart labels plus
  `app.kubernetes.io/component: postgres-setup` on the Job and pod.
- [x] 3.8 Update the ladder comment above `argoHook` in
  `_helpers.tpl`: wave 1 is "the controls-roles Job (baked) or the
  external setup Job".
- [x] 3.9 Add the Job to `NOTES.txt` when enabled: its name, and that
  a rotation needs a `revision` bump and a workload restart.
- [x] 3.10 Re-run the Phase 2 suite; 2.3 already applies the same
  security settings, so the read-only root is proven against the real
  image.
- [x] 3.11 `helm template ... | grep -E '^kind:|^  namespace:'` shows
  the Job with the release namespace (the PR #67 rule).

<!--docz:tasks:end-->

<!--docz:criteria:start-->
#### Success Criteria

- In `argocd` mode two renders of the same values produce the same
  Job name; changing the SQL-affecting values or `revision` changes
  it.
- The Job carries no TTL in either mode.
- The Phase 2 suite passes against the hardened container.

<!--docz:criteria:end-->
<!--docz:phase:end-->

---

<!--docz:phase:start-->
### Phase 4: helm-unittest and the no-diff proof

<!--docz:tasks:start-->
#### Tasks

- [x] 4.1 New suite `tests/external_setup_test.yaml`. Off by default:
  the template renders no document with default values, with baked,
  with cnpg, and with external without `setup.enabled`.
- [x] 4.2 On, `argocd` mode: `isKind: Job`; name matches
  `^rg-repo-guardian-db-setup-[0-9a-f]{8}$`; wave `"1"`;
  `notExists` on `argocd.argoproj.io/hook`, `helm.sh/hook` and
  `spec.ttlSecondsAfterFinished`.
- [x] 4.3 On, `helm` mode: fixed name, the three Helm hook
  annotations, the Argo Sync hook in wave 1, no TTL.
- [x] 4.4 Secrets wiring, asserted by env **name** and by
  `secretKeyRef` name and key (the `secret_scoping_test.yaml` lesson:
  a `valueFrom`-only match passes vacuously): PGUSER and PGPASSWORD
  from the admin Secret's keys; one password env and one username env per
  configured role from that role's Secret and keys, with the expected
  name beside it as a literal; no env for a role with no Secret.
- [x] 4.5 Connection env: PGHOST, PGPORT, PGDATABASE (the admin
  database), PGSSLMODE default `require` and overridden.
- [x] 4.6 Pod security: every field from 3.4 and 3.5, the `/tmp`
  `emptyDir`, `automountServiceAccountToken: false`, `backoffLimit`,
  `activeDeadlineSeconds`.
- [x] 4.7 Script content (`matchRegex` on `args[0]`): the `pg_isready`
  wait; `\gexec`; the owner and read-only names from values; `rg_all`
  present for `topology: all` and absent for `split`; no `:'..._pw'`
  for a role without a Secret; the image defaults to
  `store.postgres.baked.image` and honours `setup.image`.
- [x] 4.8 The name changes when, and only when, it should. Pin the
  rendered name for a base values set as a literal, then assert: it is
  unchanged when an unrelated value changes (`evaluator.replicas`,
  `image.tag`, `resources` elsewhere); it differs when `revision`
  changes; it differs when a SQL-affecting value changes
  (`owner.role`, `database`, `topology`); and it differs when a
  connection input changes (`host`, `image`, a Secret name).
- [x] 4.9 One negative case per guard in 1.3 (`failedTemplate` with
  `errorPattern`), and a positive case beside each.
- [x] 4.10 Extend `tests/argo_sync_test.yaml`: the external setup Job
  sits in wave 1 as a plain resource, before migrate's wave 2; the
  baked roles Job does not render on external.
- [x] 4.11 Extend `tests/controls_store_test.yaml`: "external
  provisions nothing in the chart" still holds with the setup off,
  and baked's `controlsRolesSQL` output is pinned so the 1.4 refactor
  cannot drift.
- [x] 4.12 No-diff proof against `v2.1.0`: render the chart from the
  `v2.1.0` tag and from the branch for (i) external + controls values
  and (ii) baked with `baked.existingSecret` (the default baked render
  generates random passwords and cannot be diffed), filter the
  `helm.sh/chart` label, and `diff`. Record the commands and the empty
  result in the pull request.
- [x] 4.13 `make helm-test`, `make helm-ct-lint`, and
  `make lint-alerts` pass. `ci/ci-values.yaml` stays as it is (the
  setup is off, there is no external Postgres in kind).

<!--docz:tasks:end-->

<!--docz:criteria:start-->
#### Success Criteria

- `make helm-test` and `make helm-ct-lint` pass.
- The 4.12 diff is empty for both value sets.
- Each new negative guard test was seen to fail with the guard
  removed.

<!--docz:criteria:end-->
<!--docz:phase:end-->

---

<!--docz:phase:start-->
### Phase 5: Documentation

Written last so every value name is final.

<!--docz:tasks:start-->
#### Tasks

- [x] 5.1 `docs/operations/aws.md` § Database users: replace "create
  them yourself, before the first `helm install`" with a new
  § Database setup Job (anchor `database-setup-job`): what it does,
  the value block, the two modes and when to pick each, the
  `revision` bump on rotation, and that Argo CD needs pruning on to
  remove a superseded Job. Keep the by-hand SQL as a "without the
  Job" alternative, corrected to match what the Job runs.
- [x] 5.2 `aws.md` § Credentials via External Secrets Operator: add
  the `ExternalSecret` shape that yields a `username`/`password`
  Secret per role and for the admin, beside the existing DSN one, and
  state that both come from the same Secrets Manager secret.
- [x] 5.3 `aws.md` § Connection pooling: state that the setup Job,
  the migrate Job and the API connect to the instance endpoint
  directly and why (CREATE DATABASE and role DDL, goose's session
  advisory lock, the API's session `SET`s); the security-group list
  gains "EKS nodes → the database on 5432 (setup Job)".
- [x] 5.4 `aws.md`: RDS specifics the Job depends on: the master user
  is `rds_superuser`, not a superuser; `rds.force_ssl=1` and
  `sslmode=require`; the Postgres 16+ membership rule and what the Job
  grants itself; whether `database_name` was set makes no difference;
  and that `ALTER ROLE ... PASSWORD` reaches the server as a
  statement, so leave `log_statement` at `none` on this instance
  (OQ7).
- [x] 5.5 `docs/operations/v2-onboarding.md` § Controls database
  roles: the `external` bullet points at the Job first and the
  by-hand SQL second; add the read-only login to the SQL block, which
  omits it today.
- [x] 5.6 `docs/operations/rds-terraform-variables.md` (OQ8): rewrite
  the six v1 passages the audit lists for the controls line (the
  migrate Job and its owner DSN, per-role DSNs, `evaluator.dbPoolSize`
  / `remediator.dbPoolSize` in place of `maxConns`, the controls
  tables in the checklist), and note `database_name` may now be left
  unset when the setup Job is on.
- [x] 5.7 Same file, § Pinning: change the recommendation from
  `default_query_exec_mode=simple_protocol` to `exec`, with the
  reason: pgx's `simple_protocol` interpolates parameters into the SQL
  text, so large values exceed RDS Proxy's 16 KB pin threshold, and
  pgx's own documentation says to prefer `exec`. Verify both claims
  against the pinned pgx version's source and the RDS Proxy
  documentation before writing them.
- [x] 5.8 `charts/repo-guardian/README.md.gotmpl`: a short "External
  Postgres setup Job" section linking `aws.md`; run `make helm-docs`
  and commit the regenerated `README.md`. Never edit `README.md`
  directly.
- [x] 5.9 `docs/operations/v2-migration.md`: no removed value, so no
  table change; add one line under the chart values that external mode
  can now provision roles.
- [x] 5.10 `CLAUDE.md`: one paragraph under § Release, beside "Chart
  hooks under Argo CD": the external setup Job is the one Job that is
  *not* a hook under Argo CD and why (once per change, hashed name, no
  TTL), the `\gset`/`\if` rule (psql variables do not expand in `DO`
  bodies), and the non-superuser integration test.
- [x] 5.11 Update the comment in `pgtest.ControlsRoles` to name the
  setup Job as the third place the role statements live.
- [x] 5.12 `make lint-docs` passes (strict mkdocs build; the new
  anchor resolves from `v2-onboarding.md`).

<!--docz:tasks:end-->

<!--docz:criteria:start-->
#### Success Criteria

- No page tells an operator on external mode that hand-run SQL is the
  only way.
- `rds-terraform-variables.md` names no value that fails the render
  and no `simple_protocol` recommendation.
- `make lint-docs` passes and `git diff` on
  `charts/repo-guardian/README.md` is exactly what `make helm-docs`
  produced.

<!--docz:criteria:end-->
<!--docz:phase:end-->

---

<!--docz:phase:start-->
### Phase 6: Release and the pull request

A chart-only release (OQ9).

<!--docz:tasks:start-->
#### Tasks

- [x] 6.1 Bump `charts/repo-guardian/Chart.yaml` `version` to 2.2.0;
  `appVersion` stays "2.1.0", so there is no `ui/CHANGELOG.yaml`
  entry.
- [x] 6.2 Update any helm-unittest suite that pins the chart version
  label.
- [x] 6.3 `make ci`, `make helm-test`, `make helm-ct-lint`,
  `make test-integration`, `make lint-docs` all pass.
  Passed 2026-12-04, after the fixes from an independent chart review
  (`helm:chart-reviewer`) made between Phases 5 and 6: the username
  check no longer prints the value it found; the wait runs to a
  wall-clock deadline; the name fits 63 characters; guards for an RDS
  Proxy host, the admin or a template database, reserved role names
  and a null role Secret; `sslmode` narrowed to `require` | `disable`
  (the Job mounts no CA bundle, so 1.1's verify modes rendered a Job
  that could not connect); unknown `setup` keys fail the schema; and
  NOTES and `aws.md` say how to re-run a failed `argocd`-mode Job,
  which does not retry by itself. Left as documented limits: no
  certificate verification, a failed `ALTER ROLE ... PASSWORD` is
  logged by the server by default, and the image default follows
  `store.postgres.baked.image`.
- [x] 6.4 Commits follow the conventional-commit types `cliff.toml`
  and `charts/repo-guardian/cliff.toml` group (`feat(chart): ...`,
  `test(chart): ...`, `docs: ...`).
- [x] 6.5 Open one pull request from `feat/helm-chart-features`. Label
  it `dont-release`: no tag is cut, and the chart job publishes 2.2.0
  ([[feedback-check-release-label-effect]]).
- [x] 6.6 The description lists the exact values an operator sets for
  external mode, for the deploying repository to wire: the admin
  Secret (name, `username`/`password` keys), each role's Secret, host,
  port, database, `mode`, `revision`, the waves (setup 1, migrate 2,
  workloads 4), and the DSN Secrets that stay as they are
  (`store.postgres.existingSecret`, `store.controls.*`,
  `api.roDsn`).
- [x] 6.7 The description records the 4.12 no-diff commands and the
  Phase 2 findings.
- [x] 6.8 Set this document to `Completed` with `docz status set` and
  run `docz update impl`.
- [ ] 6.9 deferred - human required: after merge, confirm the
  push-triggered `release.yml` run created jobs and the chart
  published to GHCR at the new version.
- [ ] 6.10 deferred - human required: first sync on EKS against RDS:
  the Job completes once, a re-sync does not re-run it, a `revision`
  bump does.

<!--docz:tasks:end-->

<!--docz:criteria:start-->
#### Success Criteria

- CI is green on the pull request, including `helm-unittest`,
  `helm-test` and `test-integration`.
- The pull request carries `dont-release` and the operator
  value list.
- The chart is published at the new version with the Job template in
  it.

<!--docz:criteria:end-->
<!--docz:phase:end-->

---

<!--docz:file-changes:start-->
## File Changes

| File | Action | Description |
|------|--------|-------------|
| `charts/repo-guardian/templates/store-postgres-setup.yaml` | Create | The setup Job, both modes |
| `charts/repo-guardian/templates/_helpers.tpl` | Modify | `externalSetup*` helpers, the guard, the shared role-SQL helper, the ladder comment |
| `charts/repo-guardian/templates/deployment.yaml` | Modify | Include the new guard |
| `charts/repo-guardian/templates/NOTES.txt` | Modify | The Job's name and the rotation note |
| `charts/repo-guardian/values.yaml` | Modify | `store.postgres.external.setup` |
| `charts/repo-guardian/values.schema.json` | Modify | The same block |
| `charts/repo-guardian/tests/external_setup_test.yaml` | Create | The new suite |
| `charts/repo-guardian/tests/argo_sync_test.yaml` | Modify | Wave 1 on external |
| `charts/repo-guardian/tests/controls_store_test.yaml` | Modify | Pin baked's SQL |
| `charts/repo-guardian/Chart.yaml` | Modify | `version` |
| `charts/repo-guardian/README.md.gotmpl`, `README.md` | Modify | New section, regenerated |
| `internal/store/postgres/pgtest/pgtest.go` | Modify | `StartAsRDSAdmin`, the comment |
| `internal/store/postgres/externalsetup_integration_test.go` | Create | The Phase 2 suite |
| `internal/store/postgres/testdata/external-setup-values.yaml` | Create | Values the test renders |
| `.github/workflows/ci.yml` | Modify | helm in `test-integration`, the `helm` filter |
| `docs/operations/aws.md` | Modify | The Job replaces the by-hand step |
| `docs/operations/v2-onboarding.md` | Modify | External bullet, read-only login |
| `docs/operations/rds-terraform-variables.md` | Modify | v1 passages, `exec` |
| `docs/operations/v2-migration.md` | Modify | One line |
| `CLAUDE.md` | Modify | The setup Job paragraph |

<!--docz:file-changes:end-->

<!--docz:testing:start-->
## Testing Plan

- **helm-unittest** (Phase 4): off by default in all three modes; the
  Job's name, wave, hooks, TTL absence, Secret wiring by env name, pod
  security, script content; the name's stability and its changes; one
  negative and one positive case per guard.
- **No-diff** (4.12): rendered output against the `v2.1.0` tag for
  external and baked value sets.
- **Integration** (Phase 2, `integration` build tag, testcontainers):
  the Job's real script from `helm template`, run in the Job's image
  under the Job's security settings, against `postgres:18` as a
  `NOSUPERUSER CREATEROLE CREATEDB` admin: first run, pre-existing
  database, idempotence, rotation, real migrations as the owner, a
  connection as each role, later tables visible to the read-only
  login, no password in output.
- **Non-vacuous checks** (2.13, Phase 4 criteria): each fix
  neutralised once and the test seen to fail.
- **Not covered here:** a real RDS instance (`rds_superuser`,
  `rds.force_ssl`), and Argo CD's behaviour on re-sync. Both are task
  6.10, the maintainer's.

<!--docz:testing:end-->

<!--docz:dependencies:start-->
## Dependencies

- `helm` in the `test-integration` CI job (task 2.14).
- Docker for testcontainers, as the existing integration tests need.
- The deploying repository provides the ESO `ExternalSecret` objects
  and the Argo CD Application (pruning on).
- Nothing in the binary or the migrations.

## Open Questions

All eleven were decided on 2026-12-04. Option (a) was the
recommendation in each; OQ5 was decided (b).

### OQ1: Where do the values live and what are they called?

- **(a)** ✅ recommended: `store.postgres.external.setup.*`, as in the
  Phase 1 block. It sits beside `baked` and `cnpg` as the third
  mode-scoped block, and the per-role keys (`evaluator`, `remediator`,
  `all`) match `store.controls.*`.
- **(b)** `store.setup.*`, the shape the brief suggests for boopd.
  Shorter, and the same name in both charts; it reads as if it applied
  to baked and cnpg too.
- **(c)** Put the per-role password Secrets under the existing
  `store.controls.<role>` blocks (`passwordSecret`) and only the
  connection and admin settings under `external.setup`. Fewer new
  blocks; splits one feature across two places and leaves the owner
  and read-only login without a home.
- **other:**

**Decision:** 2026-12-04, (a). `store.postgres.external.setup.*`, the brief's own example.

### OQ2: What is the default `mode`?

Off by default either way; this is what an operator gets on setting
only `enabled: true`.

- **(a)** ✅ recommended: no default. `mode` is required when the Job
  is enabled and the guard names both choices. A plain-Helm user who
  got `argocd` by default would race the migrate hook against a plain
  Job; an Argo CD user who got `helm` would re-run it every sync.
  Neither is a safe silent default.
- **(b)** Default `argocd`. It is the environment this was written
  for; a plain-Helm user must know to change it.
- **(c)** Default `helm`. Matches every other Job in the chart (a hook
  with both annotation sets, which under Argo CD runs each sync and is
  idempotent); an Argo CD user must opt in to the once-per-change
  behaviour.
- **other:**

**Decision:** 2026-12-04, (a). No default: `setup.mode` is required when the Job is enabled.

### OQ3: What does the name hash cover?

A Job's pod template is immutable. If anything in it changes while the
name stays the same, Argo CD's apply fails on the immutable field. The
brief asks for "the rendered SQL plus `revision`", changing "only
then".

- **(a)** ✅ recommended: the rendered script (SQL and shell),
  `revision`, and every other value that reaches the Job's spec: image,
  host, port, admin database, `sslmode`, the Secret names and keys,
  resources, deadlines. Every one of them is a change to the Job, so
  every one must produce a new Job; "only then" becomes "only when the
  Job itself would differ". Changes elsewhere in the chart still leave
  the name alone.
- **(b)** Exactly the SQL and `revision`, as the brief words it. A
  change of host, image or Secret name then needs a `revision` bump by
  hand or the sync fails on an immutable field.
- **(c)** (b), plus `argocd.argoproj.io/sync-options: Replace=true` on
  the Job so a spec change replaces it. Keeps the brief's wording;
  replacing a completed Job re-runs it, which is the thing the hash
  exists to control.
- **other:**

**Decision:** 2026-12-04, (a). The hash covers the rendered script, `revision` and every
value that reaches the Job's spec. This departs from the brief's "SQL
plus revision, and only then" because the pod template is immutable.

### OQ4: Does the owner own the database, or only the schema?

- **(a)** ✅ recommended: both. `ALTER DATABASE <db> OWNER TO <owner>`
  (and `CREATE DATABASE ... OWNER` when it is missing), plus `GRANT ALL
  ON SCHEMA public TO <owner>`. On Postgres 15+ `public` belongs to
  `pg_database_owner`, so owning the database is what actually makes
  the owner the schema's owner and lets migration `00009`'s schema
  grant take; the explicit grant covers a database the Job could not
  re-own.
- **(b)** Schema grant only, as the documents say today. The master
  user keeps the database; the owner holds `ALL` on `public` without
  owning it, and `00009` warns and grants nothing (harmless, since the
  Job grants `USAGE` itself).
- **other:**

**Decision:** 2026-12-04, (a). The owner owns the database and holds `ALL` on `public`.

### OQ5: Where do the owner's and the read-only login's names come from?

The other three names are fixed by the migrations.

- **(a)** ✅ recommended: chart values (`owner.role`, `readOnly.role`,
  defaults `rg_owner` and `rg_api_ro`), validated by the schema and
  rendered into the SQL. The Secret's `username` key is not read for
  these roles; the operator keeps it equal to the value. The name is
  visible in the render and covered by the hash.
- **(b)** (a), and the Job also reads each role Secret's `username`
  and fails before any SQL when it differs from the value. Catches a
  mismatched Secret early; five more env vars and a shell loop.
- **(c)** The Secret's `username` is the only source, passed as a psql
  variable and quoted with `:"name"`. No name in values; the rendered
  SQL no longer shows which roles it touches and a wrong Secret
  creates a wrongly named role.
- **other:**

**Decision:** 2026-12-04, (b), not the recommendation. Names come from chart values, and the
Job also reads each role Secret's `username` and fails before any SQL
when it differs. Tasks 1.1, 1.6, 1.7, 2.11a and 4.4 carry it.

### OQ6: Which roles are created when?

- **(a)** ✅ recommended: the owner, `rg_evaluator` and
  `rg_remediator` always (the migrations grant to both by name);
  `rg_all` only with `topology: all`; the read-only login only when
  `readOnly.existingSecret` is set, and required when `topology:
  split` with `api.enabled`. A Secret is required for the owner and
  for each role whose pods run (evaluator with `github.eval.appId`,
  remediator with `github.remediate.appId`, `all` on `topology: all`).
  A role created without a Secret is `NOLOGIN` and its password is
  never touched.
- **(b)** Create all five every time and require all five Secrets.
  Simplest rule and SQL; the operator maintains Secrets for logins
  nothing uses.
- **(c)** Create only roles with a Secret. Fewest surprises about what
  exists; a single-App install then has no `rg_remediator` and the
  first migration fails on its grant.
- **other:**

**Decision:** 2026-12-04, (a). Owner, `rg_evaluator` and `rg_remediator` always; `rg_all` on
`topology: all`; the read-only login when its Secret is set; a role
without a Secret is `NOLOGIN`.

### OQ7: A failed `ALTER ROLE ... PASSWORD` can put the password in the server log

Postgres logs a failing statement (`log_min_error_statement`), and
`log_statement = ddl` or `all` logs every one; on RDS that goes to
CloudWatch. The baked Job has the same property today.

- **(a)** ✅ recommended: accept and document it. `aws.md` says to
  leave `log_statement` at `none` on this instance, and task 2.10
  proves the pod's own output stays clean. The statement only fails
  when the role is missing, which the preceding step rules out.
- **(b)** Send a SCRAM-SHA-256 verifier in place of the password,
  computed in the Job before psql runs. Nothing recoverable reaches
  the server; it needs a hashing tool the `postgres` image may not
  carry, and more shell to get wrong.
- **(c)** (a), plus `SET LOCAL log_min_error_statement = panic` around
  the statement where the admin is allowed to set it. Narrow extra
  cover; whether an `rds_superuser` may set it needs checking on real
  RDS, which the test cannot do.
- **other:**

**Decision:** 2026-12-04, (a). Accepted and documented (task 5.4).

### OQ8: How much of `rds-terraform-variables.md` is rewritten here?

- **(a)** ✅ recommended: fix the six v1 passages the audit lists and
  the `exec` recommendation, in this pull request. It is the page the
  deploying repository reads next to this Job, and two of the passages
  name a value that fails the render.
- **(b)** Fix only `simple_protocol` → `exec` and the `maxConns`
  block, and put a "partly v1" banner on the rest with an issue for
  the rewrite. Smaller diff; leaves known-wrong text published.
- **(c)** Banner and issue only; touch nothing but the `exec` line.
- **other:**

**Decision:** 2026-12-04, (a). All six v1 passages and the `exec` recommendation are fixed in
this pull request.

### OQ9: What is released, and under which label?

No binary change: templates, values, tests and documents.

- **(a)** ✅ recommended: chart `version` 2.2.0, `appVersion` stays
  2.1.0, pull request labelled `dont-release`. The chart job publishes
  on every merge, so 2.2.0 ships without a binary tag. No
  `ui/CHANGELOG.yaml` entry, because `appVersion` does not move. Ends
  the "chart tracks the app" pairing kept since 2.0.0.
- **(b)** Label `minor`: tag `v2.2.0`, chart and `appVersion` both
  2.2.0, a `ui/CHANGELOG.yaml` entry tagged `new` + `chart`. Keeps
  one number for operators; cuts a binary identical to 2.1.0.
- **(c)** Chart `version` 2.1.1 with `dont-release`. Says the app did
  not change; under-states a new feature as a patch.
- **other:**

**Decision:** 2026-12-04, (a). Chart `version` 2.2.0, `appVersion` stays 2.1.0, label
`dont-release`, no `ui/CHANGELOG.yaml` entry.

### OQ10: How does the integration test get the Job's script?

- **(a)** ✅ recommended: it runs `helm template` at test time and
  executes the rendered script in the Job's image. The test covers the
  artifact that ships; the cost is `helm` in the `test-integration`
  job and on the developer's path (mise already pins it).
- **(b)** A make target renders the SQL to a committed file with a
  drift gate, and the Go test reads the file. No helm in the Go test;
  one more generated file and gate, and the shell wrapper around the
  SQL goes untested.
- **(c)** A shell script under `scripts/` with its own make target and
  CI job, using `docker run`. No Go; a second integration harness
  beside testcontainers.
- **other:**

**Decision:** 2026-12-04, (a). The test runs `helm template` and executes the rendered script
in the Job's image.

### OQ11: Does this need a DESIGN document first?

- **(a)** ✅ recommended: no. The brief fixes the shape, the change is
  one opt-in template, and this plan's audit and decisions section
  carry what a design would.
- **(b)** A short DESIGN (the role model on external, the Argo CD
  once-per-change mechanism) accepted before the work starts, in its
  own `dont-release` pull request.
- **other:**

**Decision:** 2026-12-04, (a). No DESIGN document.

<!--docz:dependencies:end-->

<!--docz:references:start-->
## References

- [DESIGN-0032](../design/0032-evaluation-and-remediation-workflows-change-driven-remediation.md)
  D8, D31: the controls database roles.
- [INV-0022](../investigation/0022-controls-designs-against-the-v2-code-github-and-temporal.md)
  spike 6: why the migrate Job connects as a non-superuser owner.
- [Running repo-guardian on AWS](../operations/aws.md) § Database
  users, § Connection pooling.
- [Turning on repo-guardian v2](../operations/v2-onboarding.md)
  § Controls database roles.
- [External Postgres on RDS — Terraform variable reference](../operations/rds-terraform-variables.md).
- [`store-postgres-roles.yaml`](https://github.com/donaldgifford/repo-guardian/blob/main/charts/repo-guardian/templates/store-postgres-roles.yaml)
  and
  [`_helpers.tpl`](https://github.com/donaldgifford/repo-guardian/blob/main/charts/repo-guardian/templates/_helpers.tpl)
  (`controlsRolesSQL`, `argoHook`, `pgWaitScript`): the baked Job this
  reuses.
- [`00001_core.sql`](https://github.com/donaldgifford/repo-guardian/blob/main/internal/store/postgres/migrations_controls/00001_core.sql)
  and
  [`00009_role_schema_grants.sql`](https://github.com/donaldgifford/repo-guardian/blob/main/internal/store/postgres/migrations_controls/00009_role_schema_grants.sql):
  the grants that fix the role names.
- [`CLAUDE.md`](https://github.com/donaldgifford/repo-guardian/blob/main/CLAUDE.md)
  § Release: "Chart hooks under Argo CD", "Chart template namespace
  stamping".

<!--docz:references:end-->

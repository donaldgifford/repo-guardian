# Running repo-guardian on AWS

How to run repo-guardian v2 on EKS with the AWS-managed pieces around
it: RDS or Aurora for Postgres, Secrets Manager and the External
Secrets Operator (ESO) for credentials, and an AWS load balancer for
the webhook route. Nothing in the binary is AWS-aware. The work is in
provisioning the managed services and getting their credentials into
Kubernetes Secrets that the chart references.

Read [Turning on repo-guardian v2](v2-onboarding.md) first. This page
covers only what is different on AWS. [Scaling repo-guardian](scaling.md)
covers sizing.

If you provision with `libtftest-tf-modules/modules/rds/*`, the
variable-level companion to this page is
[External Postgres on RDS — Terraform variable reference](rds-terraform-variables.md):
settings for `instance` / `cluster` / `serverless`, each with and
without `proxy`.

> [!NOTE]
> Valkey (and ElastiCache with it) was removed in v2.
> There is no queue or scheduler backend: Temporal holds every workflow,
> timer and schedule.
> If you are coming from 1.x, delete the ElastiCache cluster once the
> cutover in [Moving to repo-guardian v2](v2-migration.md) is done.

## What runs where

| Piece | On AWS | Owned by |
| --- | --- | --- |
| `ingest`, `evaluator`, `remediator`, `api`, `ui` | EKS, one Deployment per role (`topology: split`) | this chart |
| Postgres (the controls database) | RDS for PostgreSQL or Aurora PostgreSQL, ideally behind RDS Proxy | you |
| Temporal | Temporal Cloud, or a self-hosted cluster (for example on EKS with its own RDS database) | you |
| Credentials | Secrets Manager, synced into Kubernetes Secrets by ESO | you |
| Webhook route | an ALB or NLB through the AWS Load Balancer Controller | you |
| Images and chart | GHCR (public), or the private ECR mirror | maintainers publish, you pull |

## Temporal

Temporal is required and is not part of this chart. repo-guardian is a
client of it: the workers dial the frontend, nothing more. Running
Temporal (its own persistence database, upgrades, retention) is the
operator's job, the same way the database is.

What repo-guardian needs from it is listed in
[2. A Temporal cluster](v2-onboarding.md#2-a-temporal-cluster): server
1.31 or newer, a namespace, reachability on port 7233 from the
repo-guardian namespace, and mTLS or OIDC credentials. On AWS that
usually means one more security-group rule (EKS nodes to the Temporal
frontend) and one more Secret.

KEDA's default trigger reads the Temporal **server's**
`approximate_backlog_count` from Prometheus. If your Prometheus does
not scrape the Temporal server (a managed Temporal, for example), use
`keda.trigger: temporal` with mTLS, or set `evaluator.keda.query` /
`remediator.keda.query` to a query your metrics can answer. See
[Autoscaling with KEDA](v2-onboarding.md#autoscaling-with-keda). For
Amazon Managed Service for Prometheus, point
`keda.prometheus.serverAddress` at its query endpoint and name your
SigV4 TriggerAuthentication in `keda.prometheus.authenticationRef`.

## Postgres on AWS

### Option matrix

| Service | Best for | Notes |
|---|---|---|
| **RDS for PostgreSQL** (provisioned) | Predictable steady-state load | Cheapest per hour for a known load. Manual instance-class sizing. Multi-AZ for HA. |
| **Aurora Serverless v2** | Spiky or idle load | ACU-based scaling. repo-guardian is mostly idle between evaluations, which suits it, but only with RDS Proxy in front. |
| **Aurora PostgreSQL** (provisioned) | HA and read scaling | Separate writer and reader endpoints. The api role's read-only DSN can use the reader endpoint (see [Reader endpoint for the API](#reader-endpoint-for-the-api)). |

All three speak plain Postgres, so `internal/store/postgres` works
unchanged. The decision is operational, not architectural.

**Version and parameter parity with the chart.** The chart's two
managed shapes both pin Postgres 18 (`store.postgres.baked.image:
postgres:18.4`, `store.postgres.cnpg.imageName: ...postgresql:18.4`).
Pin the RDS `engine_version` to the same major so dev and test on the
chart-managed shapes run the major production runs. Neither chart mode
sets custom Postgres parameters, so default parameter groups are
correct. Details:
[Parameter groups and engine version](rds-terraform-variables.md#parameter-groups-and-engine-version).

The database must be **empty** before the first migration: the controls
schema chain refuses a database that already holds an older schema.

### Database users

v2 does not connect as one user. Column-level grants are the boundary
between the evaluator and the remediator, so each role gets its own
login. Migrations grant to these users and never create them. On RDS the
chart's [database setup Job](#database-setup-job) creates them; the SQL
to run by hand instead is under [Without the Job](#without-the-job).

| User | Used by | Secret (chart value) | Env var in the pod |
| --- | --- | --- | --- |
| `rg_owner` | the migrate Job only: owns the database and its schema, runs `repo-guardian migrate` | `store.postgres.existingSecret` | `STORE_DSN` |
| `rg_evaluator` | evaluator pods | `store.controls.evaluator.existingSecret` | `STORE_DSN_EVALUATOR` |
| `rg_remediator` | remediator pods | `store.controls.remediator.existingSecret` | `STORE_DSN_REMEDIATOR` |
| `rg_all` | `topology: all` pods only (a member of both roles above) | `store.controls.all.existingSecret` | both of the above |
| a read-only login, here `rg_api_ro` | api pods | `api.roDsn.existingSecret` | `STORE_RO_DSN` |

The chart-managed shapes (`baked`, `cnpg`) create the same users for
you, and call the read-only one `repoguardian_ro`. On `external` the
owner's and the read-only login's names are yours
(`store.postgres.external.setup.owner.role`, `.readOnly.role`);
`rg_evaluator`, `rg_remediator` and `rg_all` are fixed, because the
migrations grant to them by name. Do not name a role `repoguardian_ro`
on `external`: the migrations grant to a role of that name when one
exists, and the chart refuses the value.

### Database setup Job

`store.postgres.external.setup` renders one Job that connects to the
instance as its admin (on RDS, the master user) and, in this order:

1. creates each role that is missing, and sets every login role's
   password to the one in its Secret;
2. creates the database when it is missing, owned by the owner role, and
   re-owns it when it exists under another owner;
3. in the database, as the owner: grants the application roles `USAGE`
   on `public`, and gives the read-only login `CONNECT`, `USAGE`,
   `SELECT` on every existing table and default privileges for the
   tables the migrations create later.

Every statement is safe to run again. The Job creates no table and runs
no migration; the migrate Job does that next, as the owner.

```yaml
store:
  postgres:
    mode: external
    external:
      setup:
        enabled: true
        mode: argocd                       # or helm; required, no default
        revision: ""                       # change it to run the Job again
        host: mydb.abc123.us-east-1.rds.amazonaws.com   # the instance, never RDS Proxy
        port: 5432
        database: repoguardian             # created when missing
        admin:
          existingSecret: repo-guardian-db-admin        # username, password
        owner:
          existingSecret: repo-guardian-db-owner-login  # username, password
        evaluator:
          existingSecret: repo-guardian-db-evaluator-login
        remediator:
          existingSecret: repo-guardian-db-remediator-login
        readOnly:
          existingSecret: repo-guardian-db-ro-login
        # all:                             # topology: all only
        #   existingSecret: repo-guardian-db-all-login
  controls:
    enabled: true                          # required by the setup Job
```

Each Secret holds two keys, `username` and `password` (rename them with
`usernameKey` / `passwordKey`). The chart generates no password and
reads none back from the cluster: every one comes from a Secret you
supply, normally the same Secrets Manager secret the role's DSN is built
from ([below](#credentials-via-external-secrets-operator)). The Job
passes each password to `psql` as a variable, so it is never part of the
SQL text or a shell string, and nothing prints it.

Before it connects, the Job compares each Secret's `username` with the
role the chart is about to create and stops when they differ. That
Secret also feeds the role's DSN, so a mismatch would otherwise set a
password on one role while the pods log in as another. The message
names the role and the Secret's key, not the value it found. It also
stops when the admin's own username is one of those roles.

The chart refuses to render a setup Job whose `host` is an RDS Proxy
endpoint, whose `database` is the admin database or a template, or
whose owner or read-only name is one Postgres or RDS reserves (`pg_*`,
`postgres`, `rds_superuser`, `public` and the like). A key it does not
know under `setup` fails too, so a mistyped `revision` cannot be
silently ignored.

Which roles the Job manages:

| Role | Created | Logs in |
| --- | --- | --- |
| the owner | always | always (its Secret is required) |
| `rg_evaluator`, `rg_remediator` | always: the migrations grant to both by name | when its Secret is set; required while that App's `appId` is set on `topology: split` |
| `rg_all` | `topology: all` only | always there (its Secret is required) |
| the read-only login | when `readOnly.existingSecret` is set; required while `api.enabled` on `topology: split` | always |

A role with no Secret is created `NOLOGIN` and then left alone.

#### Modes

`mode` has no default; the chart refuses to render the Job without one.

- **`argocd`**: the Job is a plain resource in sync wave 1, ahead of the
  migrate Job (wave 2) and the workloads (wave 4). It is deliberately
  not a hook: Argo CD runs a Sync hook on every sync. Instead the Job is
  named `<release>-repo-guardian-db-setup-<hash>`, where the hash covers
  the Job's whole spec (the SQL, the role and database names, the image,
  the host, every Secret name and key) and `revision`. An unchanged Job
  stays finished and in sync and does not run again; a change renders a
  new name, which Argo CD creates and runs. Turn on **pruning** for the
  application, or the superseded Job is left behind as an out-of-sync
  resource. The Job has no `ttlSecondsAfterFinished`: Argo CD would see
  the deleted Job as missing and run it again.
- **`helm`**: the Job is a `pre-install,pre-upgrade` hook with a fixed
  name, ahead of the migrate hook. It runs on every `helm install` and
  `helm upgrade`. The Secrets it reads must exist before the install,
  since a pre-install hook runs before the release's own resources.

Deleting the finished Job by hand is harmless in either mode; at worst
it runs again and changes nothing.

A chart upgrade that changes the Job itself (its SQL, or the Postgres
image it defaults to) renames it, so it runs once more on that sync and
sets every password to its Secret's current value. Set `setup.image` to
pin the image yourself.

#### When the Job fails

In `argocd` mode a failed Job stays failed. Its name changes only with
its content, so after you fix the cause (a Secret that had not synced
yet, a security group, a wrong host) the next sync renders the same
name, finds the same failed Job, and stops at wave 1 again: the migrate
Job and the workloads never start. To run it again, do one of:

- delete the Job (`kubectl delete job -l
  app.kubernetes.io/component=postgres-setup`) and sync; or
- change `setup.revision` and sync.

The usual first-install cause is ordering: the Job's pod cannot start
until every Secret it names exists, and it gives up after
`activeDeadlineSeconds`. Sync the `ExternalSecret` resources in an
earlier wave or a separate application.

In `helm` mode a failed hook fails the release, and the next
`helm upgrade` runs it again.

#### Rotating a password

The Job never sees a Secret's value at render time, so a rotated
password does not change its name. After the new password has reached
the Kubernetes Secret:

1. change `store.postgres.external.setup.revision` (any string; a date
   works) and sync. The Job runs and sets the role's password;
2. restart that role's workloads, which read their DSN at start
   ([Gaps and workarounds](#gaps-and-workarounds)).

The Job sets each password to whatever the Kubernetes Secret holds
when it runs. If a Secrets Manager rotation function also manages one
of these users, it changes the password in the database itself, so make
sure External Secrets has synced the new value before a sync that runs
the Job, or the Job puts the old password back.

#### What the Job depends on, on RDS

- **The master user is not a superuser.** It is a member of
  `rds_superuser` with `CREATEROLE` and `CREATEDB`, and the Job needs
  nothing more. On Postgres 16 and later a `CREATEROLE` user gets only
  `ADMIN` on a role it creates, and creating or re-owning a database
  for another role requires being able to `SET ROLE` to it. So the Job
  grants the admin the owner role `WITH SET TRUE, INHERIT FALSE`: the
  master can act as the owner when it says so, and holds none of the
  owner's privileges otherwise. Expect to see that membership on the
  master user.
- **An existing role must be one the admin may alter.** The Job runs
  `ALTER ROLE` on every role with a Secret. If a role of one of these
  names already exists and the admin has no right to alter it, the Job
  fails there; it does not work around it.
- **`database_name` in Terraform makes no difference.** With it set,
  the database exists and the Job re-owns it to the owner; without it,
  the Job creates it. Either way the Job first connects to
  `adminDatabase` (`postgres`), which every instance has.
- **TLS.** `sslmode` is `require` (the default) or `disable`. With
  `require` the connection is encrypted, which an instance with
  `rds.force_ssl=1` insists on, and the server's certificate is not
  verified: the admin password and the passwords the Job sets are safe
  from a passive listener, not from something that can impersonate the
  endpoint inside your VPC. The chart refuses `verify-ca` and
  `verify-full` because the Job mounts no CA bundle, and `allow` and
  `prefer` because they fall back to cleartext. `disable` exists for
  databases with no TLS at all; do not use it on RDS.
- **The image** is `store.postgres.baked.image` (the official
  `postgres` image, for `psql` and `pg_isready`) unless
  `setup.image` is set. Mirror it to ECR like the others.
- **Statement logging.** `ALTER ROLE ... PASSWORD` reaches the server
  as a statement with the password in it. Leave `log_statement` at
  `none` (the default) in this instance's parameter group, or the
  passwords land in the Postgres log and from there in CloudWatch.
  `log_min_duration_statement` and `pgaudit` can log statement text
  too; check both before enabling them. One case applies even with
  every default: a statement that **fails** is logged with its text
  (`log_min_error_statement` defaults to `error`). So if an
  `ALTER ROLE ... PASSWORD` is refused, that role's password is in the
  server log; rotate it once the cause is fixed. Postgres itself
  redacts nothing here.
- **Network.** The Job connects from a pod on the EKS nodes straight to
  the instance on 5432, so the database's security group must admit the
  nodes (or pods, with security groups for pods), not only the proxy.

The Job waits up to `waitSeconds` (240) for the instance to accept
connections, inside `activeDeadlineSeconds` (300), then fails; it
retries `backoffLimit` (6) times.

#### Without the Job

Leave `setup.enabled` off and run this yourself as the RDS master user,
before the first install. It is what the Job runs, with the passwords
written in. Run it in `psql`: `\connect` is a psql command.

```sql
-- The owner. Not a superuser, so the grants the migrations write bind.
CREATE ROLE rg_owner LOGIN PASSWORD '...' NOSUPERUSER NOCREATEROLE;

-- The application users. Create both even with one App configured: the
-- migrations grant to both by name.
CREATE ROLE rg_evaluator  LOGIN PASSWORD '...' NOSUPERUSER;
CREATE ROLE rg_remediator LOGIN PASSWORD '...' NOSUPERUSER;
-- Only for topology: all.
-- CREATE ROLE rg_all LOGIN PASSWORD '...' NOSUPERUSER IN ROLE rg_evaluator, rg_remediator;

-- The API's read-only login.
CREATE ROLE rg_api_ro LOGIN PASSWORD '...' NOSUPERUSER;

-- Postgres 16+: the master must be able to SET ROLE to the owner to
-- create or re-own a database for it.
GRANT rg_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;

-- One of the two: the database is missing, or Terraform created it.
CREATE DATABASE repoguardian OWNER rg_owner;
-- ALTER DATABASE repoguardian OWNER TO rg_owner;

\connect repoguardian
SET ROLE rg_owner;
GRANT ALL ON SCHEMA public TO rg_owner;
GRANT USAGE ON SCHEMA public TO rg_evaluator, rg_remediator;
GRANT CONNECT ON DATABASE repoguardian TO rg_api_ro;
GRANT USAGE ON SCHEMA public TO rg_api_ro;
-- As the owner, so the tables its migrations create later are covered.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO rg_api_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO rg_api_ro;
RESET ROLE;
```

`NOSUPERUSER` is written on `CREATE ROLE` only. On Postgres 16 and later
a non-superuser cannot name that attribute in `ALTER ROLE`, in either
direction, so `ALTER ROLE rg_owner NOSUPERUSER` fails for the RDS master
with "permission denied to alter role".

The row-level-security read policies on the controls tables are
`PUBLIC`, so plain `SELECT` is enough for the API to see every row.
Change `repoguardian` to your database's name.

### Chart values for external Postgres

```yaml
store:
  postgres:
    mode: external
    existingSecret: repo-guardian-db-owner          # rg_owner; the migrate Job
    existingSecretKey: STORE_DSN
  controls:
    enabled: true                                   # per-role users; off by default
    evaluator:
      existingSecret: repo-guardian-db-evaluator
      existingSecretKey: STORE_DSN_EVALUATOR
    remediator:
      existingSecret: repo-guardian-db-remediator
      existingSecretKey: STORE_DSN_REMEDIATOR

api:
  enabled: true
  roDsn:
    existingSecret: repo-guardian-db-ro             # required on external with split + api
    existingSecretKey: STORE_RO_DSN
```

These DSN Secrets are what the pods connect with, and they are needed
with or without the [database setup Job](#database-setup-job). The Job
reads a separate `username`/`password` Secret per user and never a DSN.

With `store.controls.enabled: true`, a split evaluator or remediator
pod gets only its own DSN and no `STORE_DSN`; only the migrate Job keeps
the owner's credentials. With it off, every controls pod falls back to
`STORE_DSN`, which on RDS means the workers run as the owner. Turn it on.

The chart refuses to render when a needed Secret is missing:
`store.controls.evaluator.existingSecret` while `github.eval.appId` is
set, `store.controls.remediator.existingSecret` while
`github.remediate.appId` is set (`store.controls.all.existingSecret`
under `topology: all`), and any `store.controls.*.existingSecret` set
outside `mode: external`.

Each controls worker logs which DSN it used at startup (`dsn_env` and
`db_user` on the "controls store" line). Check it after the first
deploy.

### Credentials via External Secrets Operator

Keep one Secrets Manager secret per database user, and one ESO
`ExternalSecret` per Kubernetes Secret. RDS Proxy needs a Secrets
Manager secret per user anyway, and a pod then can only ever be handed
its own credentials.

```text
Secrets Manager: rds/repo-guardian/evaluator
   ↓ ESO ExternalSecret
k8s Secret repo-guardian-db-evaluator (key STORE_DSN_EVALUATOR)
   ↓ store.controls.evaluator.existingSecret
evaluator pods
```

Example for the evaluator; repeat it for the owner (`STORE_DSN`), the
remediator (`STORE_DSN_REMEDIATOR`) and the API (`STORE_RO_DSN`):

```yaml
apiVersion: external-secrets.io/v1beta1
kind: ExternalSecret
metadata:
  name: repo-guardian-db-evaluator
  namespace: repo-guardian
spec:
  refreshInterval: 1h
  secretStoreRef:
    name: aws-secrets-manager
    kind: ClusterSecretStore
  target:
    name: repo-guardian-db-evaluator
    template:
      data:
        # urlquery percent-encodes reserved characters; the replace
        # re-maps space from "+" (query-string form) to %20 (userinfo
        # form). Without this, a password containing @ : / % or space
        # produces a DSN that fails to parse or authenticates with the
        # wrong password. ESO templates are Go text/template + Sprig,
        # so both functions are available.
        STORE_DSN_EVALUATOR: "postgres://{{ .username }}:{{ .password | urlquery | replace \"+\" \"%20\" }}@{{ .endpoint }}:5432/{{ .dbname }}?sslmode=require"
  data:
    - secretKey: username
      remoteRef:
        key: rds/repo-guardian/evaluator
        property: username
    - secretKey: password
      remoteRef:
        key: rds/repo-guardian/evaluator
        property: password
    - secretKey: endpoint
      remoteRef:
        key: rds/repo-guardian/evaluator
        property: endpoint
    - secretKey: dbname
      remoteRef:
        key: rds/repo-guardian/evaluator
        property: dbname
```

Point the worker DSNs at the **RDS Proxy endpoint**. The owner and API
DSNs can point elsewhere (below). Why the encoding matters, and how a
mis-encoded password fails:
[Building the DSN](rds-terraform-variables.md#building-the-dsn).

The [database setup Job](#database-setup-job) reads the same Secrets
Manager secret through a second `ExternalSecret`, as plain `username`
and `password` keys rather than a DSN. One source per user means the
password the Job sets is the password in that user's DSN:

```yaml
apiVersion: external-secrets.io/v1beta1
kind: ExternalSecret
metadata:
  name: repo-guardian-db-evaluator-login
  namespace: repo-guardian
spec:
  refreshInterval: 1h
  secretStoreRef:
    name: aws-secrets-manager
    kind: ClusterSecretStore
  target:
    name: repo-guardian-db-evaluator-login
  data:
    - secretKey: username
      remoteRef:
        key: rds/repo-guardian/evaluator
        property: username
    - secretKey: password
      remoteRef:
        key: rds/repo-guardian/evaluator
        property: password
```

Repeat it for the owner, the remediator and the read-only login, and
once for the admin from the master user's secret (with
`manage_master_user_password` RDS keeps that one in Secrets Manager
itself, as `username` and `password`). No encoding is needed here: the
Job hands the password to `psql` as a variable, not inside a URL. The
admin Secret is mounted only into the setup Job's pod.

The `username` in each role's secret must be the role the chart creates
(`rg_owner`, `rg_evaluator`, `rg_remediator`, your read-only name); the
Job checks and refuses a mismatch. These users are not created by RDS,
so create their Secrets Manager secrets yourself (Terraform's
`random_password` and `aws_secretsmanager_secret_version`) with at
least `username` and `password`.

### Connection pooling: RDS Proxy

Put RDS Proxy in front of any of the three Postgres variants for the
evaluator and remediator:

- It survives instance failovers without dropping client connections.
- It absorbs the reconnect burst when a KEDA scale-out or a rollout
  starts several pods at once.
- It is close to required with Serverless v2, where scaling events
  otherwise drop connections.
- It adds a few milliseconds per round trip, which does not matter at
  repo-guardian's query rate.

Register a Secrets Manager secret for each user that connects through
the proxy (`rg_evaluator`, `rg_remediator`). Size the proxy's
`max_connections_percent` to the sum of the worker pools; the math is
in [Connection math](scaling.md#connection-math).

Three things connect to the database directly, not through the proxy:

- **The setup Job** (`store.postgres.external.setup.host`) must be given
  the instance or cluster writer endpoint. It runs `CREATE DATABASE`
  and role DDL as the master user and reconnects to the new database
  mid-session. The proxy has no secret registered for the master user,
  and a one-off session gains nothing from a pool. The database's
  security group therefore admits the EKS nodes on 5432 as well as the
  proxy.
- **The owner (`STORE_DSN`)** is used only by the migrate Job, a few
  times per release. Goose holds a session-level advisory lock while it
  migrates, which pins a proxy connection for the duration. That is
  harmless, but with `store.controls.enabled` the owner DSN is its own
  Secret, so you can point it at the instance or cluster endpoint
  directly and skip the proxy.
- **The API (`STORE_RO_DSN`)** sets `default_transaction_read_only` and
  a 5s `statement_timeout` on every new session. Those `SET`s pin each
  connection to the proxy (at most 8 per api replica). Point it at the
  database or a reader endpoint directly instead.

### Reader endpoint for the API

The api role opens its own pool (8 connections per replica) on
`STORE_RO_DSN`, runs every read in a read-only transaction, and writes
nothing. On Aurora you can point `api.roDsn` at the **reader endpoint**
to keep dashboard and UI traffic off the writer. The workers must stay
on the writer: they write on every evaluation and remediation.

### Gaps and workarounds

- **No IAM database authentication.** The pools are built from static
  DSNs with no per-connection token hook, and IAM tokens expire after
  15 minutes. Use password auth through Secrets Manager. RDS Proxy can
  still use IAM between the proxy and the database.
- **Password rotation is not transparent.** A pod reads its DSN from
  the environment at start. When Secrets Manager rotates a password and
  ESO re-syncs the Kubernetes Secret, open connections keep working
  until they are recycled, but new ones fail until the pod restarts.
  RDS Proxy does not remove this: clients authenticate to the proxy with
  the same credentials it holds. Automate a rollout on Secret change
  (a reloader-style annotation), or rotate on your own schedule. Each
  user rotates separately, so only that role's pods restart.

## Webhook route

The chart ships no webhook Ingress. On EKS, the AWS Load Balancer
Controller with the Gateway API is the documented option:
[AWS LBC + Gateway API (EKS)](ingress.md#aws-lbc-gateway-api-eks). Route
both App paths, `/webhooks/github/eval` and `/webhooks/github/remediate`,
to the ingest Service. If you want to restrict source IPs to GitHub's
hook ranges, do it on the load balancer: the app checks only the HMAC
signature.

## Images, ECR and IAM

The public images and chart are on GHCR. Maintainers also publish to a
private ECR mirror (`repo-guardian` for the image, `repo-guardian-chart`
for the chart); pulling from it needs ECR read on the node role or the
pull identity. See
[Consumer-side install](ecr-publish-setup.md#consumer-side-install).

The repo-guardian pods need **no AWS permissions**: they speak Postgres,
Temporal and the GitHub API. The IAM role (IRSA or EKS Pod Identity)
belongs to ESO's ServiceAccount, with `secretsmanager:GetSecretValue`
on the repo-guardian secrets listed below. Leave
`serviceAccount.annotations` empty unless something else in your
cluster needs it.

## One busy organisation

At enterprise scale the question is what happens when one large
organisation has far more work than the rest. In v2 it is answered by
the rate budget, not by the infrastructure:

- Each App's installation has its own budget workflow,
  `installation/eval/<installation id>` and
  `installation/remediate/<installation id>`, tracking that
  installation's GitHub rate limit. A busy organisation that exhausts
  its budget makes its own evaluations wait for its own reset. It
  cannot spend another organisation's budget.
- A waiting evaluation is a durable Temporal timer, not a held worker
  slot, so other installations' work keeps flowing through the same
  pods.
- Every activity and workflow start carries the installation id as its
  Temporal fairness key.

There is no queue to partition and nothing to shard. The levers that
remain are the ones in
[The GitHub rate budget](scaling.md#the-github-rate-budget).

## End-to-end example

Values for a fleet of a few thousand repositories across tens of GitHub
Enterprise Cloud organisations, with remediation on:

```yaml
topology: split

temporal:
  address: temporal-frontend.temporal.svc:7233
  namespace: repo-guardian
  tls:
    existingSecret: repo-guardian-temporal-mtls

github:
  eval:
    appId: "123456"
    existingSecret: rg-eval-app            # private-key, webhook-secret
  remediate:
    appId: "234567"
    existingSecret: rg-remediate-app

ingest:
  replicas: 2

evaluator:
  concurrency: 10
  dbPoolSize: 12
  keda:
    enabled: true
    minReplicas: 1
    maxReplicas: 4

remediator:
  concurrency: 10
  dbPoolSize: 0                            # concurrency + 4 = 14
  keda:
    enabled: true
    minReplicas: 0
    maxReplicas: 2

keda:
  trigger: prometheus
  prometheus:
    serverAddress: http://prometheus.monitoring:9090

store:
  postgres:
    mode: external
    existingSecret: repo-guardian-db-owner
    external:
      setup:                               # creates the users and database
        enabled: true
        mode: argocd
        host: repo-guardian.cluster-abc123.us-east-1.rds.amazonaws.com
        admin:
          existingSecret: repo-guardian-db-admin
        owner:
          existingSecret: repo-guardian-db-owner-login
        evaluator:
          existingSecret: repo-guardian-db-evaluator-login
        remediator:
          existingSecret: repo-guardian-db-remediator-login
        readOnly:
          existingSecret: repo-guardian-db-ro-login
  controls:
    enabled: true
    evaluator:
      existingSecret: repo-guardian-db-evaluator
    remediator:
      existingSecret: repo-guardian-db-remediator

api:
  enabled: true
  replicas: 2
  roDsn:
    existingSecret: repo-guardian-db-ro
  auth:
    issuer: https://idp.example.com/realms/platform

# plus policy.files (or policy.existingConfigMap): see v2-onboarding.md
```

Companion AWS resources:

| Resource | Purpose | Sizing |
|---|---|---|
| Aurora PostgreSQL cluster (or RDS for PostgreSQL, Multi-AZ) | The controls database | `db.r6g.large` writer + 1 reader; storage auto-scaling |
| RDS Proxy | Pool for the evaluator and remediator | Fronts the writer; one auth secret per worker user; `max_connections_percent` 50–75 |
| Secrets Manager: `rds/repo-guardian/{owner,evaluator,remediator,api-ro}` | One secret per database user; each feeds that user's DSN Secret and its `username`/`password` Secret for the setup Job | Rotation on your schedule, see above |
| Secrets Manager: the master user's secret | The setup Job's admin login | Managed by RDS with `manage_master_user_password` |
| Secrets Manager: the two App keys and webhook secrets | `rg-eval-app`, `rg-remediate-app` | Keys rotate by adding a second key on the App registration |
| ESO ClusterSecretStore `aws-secrets-manager` | Secrets Manager to Kubernetes | IRSA or Pod Identity on ESO's ServiceAccount |
| Temporal | Workflows, timers, schedules | Yours: Temporal Cloud, or self-hosted with its own database |
| EKS namespace `repo-guardian` | Pod placement | Private subnets; egress to `api.github.com` and the Temporal frontend |
| ALB or NLB via the AWS Load Balancer Controller | Webhook route to ingest | Optionally restricted to GitHub's hook ranges |
| VPC endpoints | Secrets Manager, STS, ECR | Optional; cut NAT cost at scale |

Security-group rules:

- EKS nodes → RDS Proxy on 5432 (evaluator, remediator)
- EKS nodes → the database writer on 5432 (the setup Job, always; the
  migrate Job, if it skips the proxy)
- EKS nodes → the reader endpoint on 5432 (api, if it uses the reader)
- RDS Proxy → the database on 5432
- EKS nodes → the Temporal frontend on 7233

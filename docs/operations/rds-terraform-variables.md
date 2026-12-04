# External Postgres on RDS — Terraform variable reference

Concrete variable settings for running repo-guardian against
`libtftest-tf-modules/modules/rds/*`, for each of the six shapes:
`instance` / `cluster` / `serverless`, each with or without `proxy`.

[Running repo-guardian on AWS](aws.md) covers the *choice* between those
shapes and the surrounding wiring (External Secrets Operator, chart
values, the database users and the setup Job that creates them). This doc is the variable-level companion: what to
set, what the module defaults get wrong for this specific consumer, and
what breaks if you leave it alone.

<!--toc:start-->
- [What repo-guardian requires of any Postgres](#what-repo-guardian-requires-of-any-postgres)
- [Shape matrix](#shape-matrix)
- [Variables common to all three DB modules](#variables-common-to-all-three-db-modules)
  - [Parameter groups and engine version](#parameter-groups-and-engine-version)
- [`modules/rds/instance`](#modulesrdsinstance)
- [`modules/rds/cluster`](#modulesrdscluster)
- [`modules/rds/serverless`](#modulesrdsserverless)
- [`modules/rds/proxy`](#modulesrdsproxy)
- [Building the DSN](#building-the-dsn)
- [Chart values](#chart-values)
- [Verification checklist](#verification-checklist)
- [Known limitations](#known-limitations)
<!--toc:end-->

## What repo-guardian requires of any Postgres

Five requirements drive every setting below. They come from the code,
not from preference.

1. **An empty database, owned by a non-superuser.** The controls schema
   chain refuses a database that already holds an older schema. The
   chart's [database setup Job](aws.md#database-setup-job) creates the
   database when it is missing and hands it to the owner role, so the
   module's `database_name` may stay `null`. Without the Job, set
   `database_name` or create the database yourself: nothing else will,
   and the migrate Job fails on its first connection.
2. **One place runs DDL: the migrate Job, as the owner.** It runs
   `repo-guardian migrate --chain controls` with the owner's DSN
   (`STORE_DSN`) as a hook before new pods roll. Pods never migrate at
   startup; they check the schema version and refuse to start on an
   older one.
3. **A login per role.** Column-level grants separate the evaluator from
   the remediator, so the workers, the API and the migrate Job each
   connect as their own user with their own DSN:
   [Database users](aws.md#database-users). The RDS master user is used
   only by the setup Job.
4. **Static username/password DSNs.** Every pool is built with
   `pgxpool.ParseConfig(dsn)` and nothing else: no `BeforeConnect` hook,
   no credential refresh. This is what makes IAM auth unusable (below).
5. **Plain Postgres, default parameters.** No extension and no
   version-specific server setting is needed, so any supported engine
   version works, but run the **same major the chart runs** (18; both
   `store.postgres.baked.image: postgres:18.4` and
   `store.postgres.cnpg.imageName: ...postgresql:18.4`) so dev/test on
   the chart-managed shapes exercises the major prod runs on. The setup
   Job's SQL relies on Postgres 16 or later. Neither chart mode sets a
   single custom Postgres parameter, so RDS default-valued parameter
   groups are correct: see
   [Parameter groups](#parameter-groups-and-engine-version).

The evaluator and remediator write on every run and must reach the
writer. The API only reads and can use a reader endpoint.

## Shape matrix

| Shape | Module(s) | Endpoint the DSN points at | Use when |
|---|---|---|---|
| Instance, no proxy | `instance` | `endpoint` | Simplest. Dev, or single-replica prod. |
| Instance + proxy | `instance` + `proxy` | `proxy_endpoint` | **Recommended default.** Survives failover, absorbs replica restarts. |
| Cluster, no proxy | `cluster` | `cluster_endpoint` | HA without the proxy hop. |
| Cluster + proxy | `cluster` + `proxy` | `proxy_endpoint` | HA + connection stability. Best availability. |
| Serverless, no proxy | `serverless` | `cluster_endpoint` | Not recommended — scaling events cause connection storms. |
| Serverless + proxy | `serverless` + `proxy` | `proxy_endpoint` | **Recommended for spiky/idle workloads.** Proxy is close to mandatory here. |

repo-guardian's load shape is long idle stretches punctuated by
evaluation bursts, which suits Serverless v2 — but only with the proxy in front.

## Variables common to all three DB modules

### Composition plumbing (required, no defaults)

Identical across `instance`, `cluster`, and `serverless`. These locate
the VPC remote state; Terragrunt injects them in production.

| Variable | Notes |
|---|---|
| `region` | Deployment region. |
| `remote_state_bucket` | Bucket holding the VPC stack state. |
| `remote_state_bucket_region` | Region *of the bucket* — differs from `region` in multi-region setups. |
| `vpc_name` | Composed into the state key. |
| `account_name` | Prefix of the account-scoped state key. |
| `account_id` | 12-digit ID owning the bucket. |
| `deploy_role_name` | Role assumed for the cross-account state read. |
| `identifier_prefix` | Must match `^[a-z][a-z0-9-]{0,61}[a-z0-9]$`. |
| `engine` | Validated per module — see each section. |

### Must-set for repo-guardian (module defaults are wrong for us)

| Variable | Default | Set to | Why |
|---|---|---|---|
| `database_name` | `null` | `null` with the [setup Job](aws.md#database-setup-job), else `"repoguardian"` | The default creates no database. The setup Job creates it and makes the owner role its owner; with the Job on, a database Terraform created is re-owned instead, so either setting works. Without the Job and left `null`, the migrate Job fails on first install. |
| `allowed_consumer_sg_ids` | `[]` | EKS node SG, plus the proxy SG when there is one | Default is reachable from nowhere. The workers come through the proxy; the setup Job always, and the migrate Job and the API when their DSNs skip the proxy, come from the nodes. |
| `master_username` | `"admin"` | `"admin"` or `"repoguardian"` | Used only by the setup Job, from its admin Secret; it is in no pod's DSN. Pick before first apply: changing it later forces replacement. It must not be one of the role names (`rg_owner`, `rg_evaluator`, `rg_remediator`, `rg_all`, your read-only login). |

### Recommended

| Variable | Default | Recommendation |
|---|---|---|
| `engine_version` | `null` (module resolves major 18) | **Pin `"18"`** — the major the chart runs (`postgres:18.4` baked, CNPG `18.4`). Pinning matters even though the module's default is currently also 18: `default_major_map` is Renovate-bumped, so an unpinned prod DB changes major whenever the module updates. See [Parameter groups and engine version](#parameter-groups-and-engine-version). |
| `manage_master_user_password` | `true` | Keep `true` — but read [Known limitations](#known-limitations) on rotation, which is not free for this consumer. |
| `backup_retention_period` | `7` | `7` dev / `30` prod. |
| `deletion_protection` | `true` | Keep `true`. |
| `publicly_accessible` | `false` | Keep `false`. |
| `performance_insights_enabled` | `false` | `true` in prod: the cheapest way to see whether evaluation is DB-bound. |
| `skip_final_snapshot` | `false` | Keep `false`; supply `final_snapshot_identifier` at destroy time. |
| `iam_database_authentication_enabled` | `false` | **Keep `false`** — unusable, see limitations. |

### Parameter groups and engine version

The modules create parameter groups **unconditionally** — you never
create or attach one yourself, and there is nothing to configure inside
them today:

- `instance` creates one `aws_db_parameter_group`; `cluster` and
  `serverless` create the Aurora pair (`aws_rds_cluster_parameter_group`
  + `aws_db_parameter_group` for the instances).
- All are **deliberately empty** in module v1 ("No custom `parameter`
  blocks — per-parameter tuning is a later additive change"). They exist
  as rename-safe attachment points (`create_before_destroy`) so future
  tuning never forces instance replacement.
- The family auto-resolves from `engine` + `engine_version` via a static
  map: `postgres16/17/18` on `instance`, `aurora-postgresql14`–`18` on
  the Aurora shapes. `parameter_family` is an override for the rare case
  the map lags a new major — with `engine_version = "18"` it resolves to
  `postgres18` / `aurora-postgresql18` and you should leave it null.

**repo-guardian needs nothing custom in them.** This is verifiable on
both sides: the chart's baked mode runs stock `postgres:18.4` with no
`args` and no config file, the CNPG `Cluster` CR sets no
`postgresql.parameters` block, and the store itself needs no
non-default server behaviour (ordinary tables and indexes, row-level
security, parameterized queries via pgx, and a session advisory lock
for migrations, all default-on). So the empty default-valued groups the module creates are
not a gap to fill; they are the same "stock Postgres" contract the
chart-managed shapes already run.

Three parameter-adjacent facts still worth knowing:

- **`rds.force_ssl = 1` is the default on RDS for PostgreSQL 15+** —
  plaintext connections are rejected server-side. This is why
  `sslmode=require` in the DSN is mandatory on the `instance` shape, not
  just recommended. Aurora PostgreSQL does *not* force TLS by default;
  there the proxy's `require_tls = true` is what enforces it.
- **`max_connections` is a family default derived from instance
  memory** (`{DBInstanceClassMemory/9531392}` for Postgres — ≈112 on a
  `db.t4g.micro`). It bounds the
  [connection math](scaling.md#connection-math); size the sum of the
  pools against it, don't raise it in a parameter group.
- **Statement logging stays off.** The setup Job sets passwords with
  `ALTER ROLE ... PASSWORD`, which reaches the server as statement
  text. `log_statement` defaults to `none`; leave it, and check
  `log_min_duration_statement` and `pgaudit` before enabling either:
  [What the Job depends on, on RDS](aws.md#what-the-job-depends-on-on-rds).
- **If tuning is ever genuinely needed** (e.g.
  `log_min_duration_statement` while chasing a slow query), the module
  cannot express it today — no variable accepts parameter blocks. That's
  a module feature request, not a values tweak; and if a parameter turns
  out to matter for repo-guardian itself, mirror it into the chart's
  baked/CNPG shapes so all four deployment shapes keep running the same
  effective config.

## `modules/rds/instance`

Non-Aurora, single instance.

### Required beyond the common set

| Variable | Constraint | Suggested |
|---|---|---|
| `engine` | `postgres` or `mysql` | `"postgres"` |
| `instance_class` | — | `db.t4g.micro` dev / `db.t4g.medium` prod |
| `allocated_storage` | `>= 20` | `20`: a row per repository and control plus bounded history; storage is not the constraint |

### Instance-only optionals

| Variable | Default | Notes |
|---|---|---|
| `multi_az` | `false` | `true` for prod HA. The only HA lever this module has. |
| `max_allocated_storage` | `null` | Set above `allocated_storage` to enable autoscaling. Rarely needed here. |
| `storage_type` | `gp3` | Leave. |
| `iops` / `storage_throughput` | `null` | Leave. `iops` becomes required if you switch to `io2`. |
| `ca_cert_identifier` | `null` | Set only if pinning a specific RDS CA. |

```hcl
module "repo_guardian_db" {
  source = ".../modules/rds/instance"

  region                     = "us-east-1"
  remote_state_bucket        = var.remote_state_bucket
  remote_state_bucket_region = "us-east-1"
  vpc_name                   = "platform"
  account_name               = var.account_name
  account_id                 = var.account_id
  deploy_role_name           = var.deploy_role_name

  identifier_prefix = "repo-guardian"
  engine            = "postgres"
  engine_version    = "18" # match the chart's baked/CNPG major (postgres:18.4)
  instance_class    = "db.t4g.medium"
  allocated_storage = 20
  # parameter_family omitted — auto-resolves to "postgres18"; the module
  # creates the (empty, default-valued) parameter group itself.

  # database_name omitted: the chart's setup Job creates the database.
  # Without the Job, set database_name = "repoguardian".
  master_username         = "repoguardian"
  allowed_consumer_sg_ids = [module.eks.node_security_group_id]  # plus module.proxy.proxy_security_group_id with a proxy

  multi_az                     = true
  backup_retention_period      = 30
  performance_insights_enabled = true

  tags = local.tags
}
```

## `modules/rds/cluster`

Aurora provisioned. Same surface as `instance` minus the storage knobs,
plus cluster concerns.

### Required beyond the common set

| Variable | Constraint | Suggested |
|---|---|---|
| `engine` | `aurora-postgresql` or `aurora-mysql` | `"aurora-postgresql"` |
| `engine_version` | optional but pin it | `"18"` — chart-major parity, resolves family `aurora-postgresql18` |
| `instance_class` | — | `db.t4g.medium` / `db.r6g.large` |

Note there is **no `allocated_storage`** — Aurora storage is elastic.

### Cluster-only optionals

| Variable | Default | Notes |
|---|---|---|
| `backtrack_window` | — | Aurora-MySQL only in practice; leave unset for Postgres. |
| `enabled_cloudwatch_logs_exports` | — | `["postgresql"]` to ship logs. |
| `promotion_tier` | — | Failover priority. Single-instance clusters can ignore it. |

**Endpoint choice matters here.** The module emits both
`cluster_endpoint` (writer) and `reader_endpoint`. Use
**`cluster_endpoint`** — repo-guardian writes on every reconcile, and
pointing it at the reader produces read-only transaction errors on the
first write-back.

## `modules/rds/serverless`

Aurora Serverless v2.

### Required beyond the common set

| Variable | Constraint | Suggested |
|---|---|---|
| `engine` | `aurora-postgresql` or `aurora-mysql` | `"aurora-postgresql"` |
| `engine_version` | optional but pin it | `"18"` — chart-major parity, resolves family `aurora-postgresql18` |
| `min_acu` | `0.5` – `256` | `0.5` |
| `max_acu` | `0.5` – `256`, `>= min_acu` | `4` dev / `16` prod |

`min_acu = 0.5` still bills continuously (~$0.12/ACU-hour for Postgres
in us-east-1 at time of writing), so the floor is a cost decision, not a
performance one. repo-guardian idles between evaluations, which is precisely
the shape that makes a low floor worth it.

Same writer-endpoint rule as `cluster`: use `cluster_endpoint`.

**Pair this with the proxy.** Serverless v2 scaling events drop
connections; without a proxy, pgxpool sees them as connection errors
mid-evaluation.

## `modules/rds/proxy`

The proxy module reads the target's remote state rather than taking its
attributes as inputs, so its required surface is just pointers.

### Required

| Variable | Notes |
|---|---|
| `region`, `remote_state_bucket`, `remote_state_bucket_region`, `account_name`, `account_id`, `deploy_role_name` | Same plumbing as the DB modules. |
| `name` | `^[a-zA-Z][a-zA-Z0-9-]{0,58}[a-zA-Z0-9]$`. AWS additionally rejects `--`. |
| `target_type` | **`rds-instance`** \| **`aurora-cluster`** \| **`serverless`** — must match the module you deployed. Selects both the remote-state key shape and whether the target is keyed by instance or cluster identifier. |
| `target_identifier` | The DB's `identifier_prefix`. |

### Optionals that matter for repo-guardian

| Variable | Default | Set to | Why |
|---|---|---|---|
| `allowed_consumer_sg_ids` | `[]` | EKS node SG | Default is reachable from nowhere. |
| `require_tls` | `true` | `true` | Keep. Your DSN then needs `sslmode=require` or stricter. |
| `require_iam_auth` | `false` | **`false`** | `true` makes repo-guardian unable to connect at all. |
| `max_connections_percent` | `100` | `50`–`75` | Leaves headroom for admin sessions. |
| `max_idle_connections_percent` | `50` | `<= max_connections_percent` | Cross-bound is enforced by a precondition. |
| `connection_borrow_timeout` | `120` | `120` | Fine as-is at this QPS. |
| `idle_client_timeout` | `1800` | `1800` | Fine. Sweeps are far shorter than 30 min. |
| `session_pinning_filters` | `[]` | `["EXCLUDE_VARIABLE_SETS"]` | Reduces pinning. See the pinning note below. |
| `create_read_only_endpoint` | `false` | `false` | Aurora-only, and unusable until DESIGN-0016 lands. |
| `debug_logging` | `false` | `false` | Logs SQL to CloudWatch. |

### The two-apply security-group dance

The proxy sits between the app and the DB, so the SG wiring is *not*
symmetric and can't be done in one pass:

1. Apply the **DB** module with `allowed_consumer_sg_ids = []` (or just
   the nodes, temporarily).
2. Apply the **proxy** module with
   `allowed_consumer_sg_ids = [<EKS node SG>]`.
3. Re-apply the **DB** module with
   `allowed_consumer_sg_ids = [module.proxy.proxy_security_group_id]`.

The module documents this: `proxy_security_group_id` is emitted as an
output specifically "so it can be added to the DB module's
`allowed_consumer_sg_ids` on a subsequent apply." Keep the nodes in the
list beside the proxy: the setup Job connects to the instance directly,
and so do the migrate Job and the API when their DSNs skip the proxy.
The workers' DSNs name the proxy endpoint, which is what keeps their
traffic in the pool.

### Pinning

RDS Proxy falls back to a dedicated (pinned) connection when a session
carries state it can't safely multiplex. What repo-guardian does that
matters, per the proxy's
[pinning conditions](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/rds-proxy-pinning.html):

- **Migrations take a session-level advisory lock.** goose's Postgres
  session locker issues `SELECT pg_try_advisory_lock($1)`, which the
  proxy pins on. Only the migrate Job does this, with the owner's DSN,
  for the length of one migration run. It is harmless through the
  proxy and avoided entirely by pointing the owner's DSN at the
  instance.
- **The API sets session parameters.** Its pool runs
  `SET default_transaction_read_only = on` and `SET statement_timeout`
  on every new connection, and for PostgreSQL every `SET` pins. Point
  `api.roDsn` at the database or a reader endpoint, not the proxy.
- **The setup Job never goes through the proxy.** It runs
  `CREATE DATABASE` and role DDL as the master user and connects to the
  instance endpoint.
- **A statement over 16 KB of text pins**, for every engine.
- **pgx prepares and caches statements by default**
  (`cache_statement`), over the extended protocol. The workers use it
  as shipped.

None of this is a reason to avoid the proxy for the workers. If
`DatabaseConnectionsCurrentlySessionPinned` sits high in CloudWatch for
them, the lever is `default_query_exec_mode=exec` in the worker DSNs.
pgx reads that key from the connection string, so it needs no code
change. `exec` keeps the extended protocol and sends parameters
separately from the statement, with no statement cache and no named
prepared statement on the connection.

Do **not** use `default_query_exec_mode=simple_protocol`. pgx's simple
protocol interpolates every parameter into the SQL text on the client,
so a statement carrying a large value (an evidence blob, a list of
paths) grows past the proxy's 16 KB limit and pins the session it was
meant to free. pgx's own documentation says to prefer `exec` over
`simple_protocol` whenever possible, and to use the simple protocol
only with a proxy that does not support the extended one.
Either mode costs something (types are inferred from Go values rather
than described by the server), so measure before reaching for it.

## Building the DSN

One DSN per database user, never the master user's:

```text
postgres://<role>:<password>@<endpoint>:5432/<database>?sslmode=require
```

| DSN | Role | Chart value | Endpoint |
|---|---|---|---|
| `STORE_DSN` | `rg_owner` | `store.postgres.existingSecret` | the instance or cluster writer; the proxy also works |
| `STORE_DSN_EVALUATOR` | `rg_evaluator` | `store.controls.evaluator.existingSecret` | the proxy, when there is one |
| `STORE_DSN_REMEDIATOR` | `rg_remediator` | `store.controls.remediator.existingSecret` | the proxy, when there is one |
| `STORE_RO_DSN` | your read-only login | `api.roDsn.existingSecret` | the instance, or a reader endpoint; not the proxy |

`<database>` is `store.postgres.external.setup.database` when the setup
Job created it, otherwise the module's `database_name`. The setup Job
takes no DSN: it reads `host`, `port` and a `username`/`password`
Secret per user.

| Shape | `<endpoint>` from |
|---|---|
| instance, no proxy | `module.db.endpoint` (or `address` for host-only) |
| instance + proxy | `module.proxy.proxy_endpoint` |
| cluster / serverless, no proxy | `module.db.cluster_endpoint` ← writer, **not** `reader_endpoint` |
| cluster / serverless + proxy | `module.proxy.proxy_endpoint` |

`endpoint` on the instance module includes the port; `address` is
host-only. Check which you're interpolating so you don't end up with
`host:5432:5432`.

**Percent-encode the password.** Whatever generates the role passwords
(Terraform's `random_password`, Secrets Manager) can emit `%`, `+`, `:`
and `?` unless told otherwise, so encoding is required. There is no way to validate or transform the DSN at
the `secretKeyRef` (env injection is a byte copy), so correctness lives
at the producer: the [ESO example in aws.md](aws.md#credentials-via-external-secrets-operator)
assembles the DSN with `urlquery | replace "+" "%20"`. The replace is
load-bearing: pgx treats `+` in the password position as a **literal
plus**, so an encoder that maps space → `+` mints a wrong password.

How an unencoded password actually fails (verified against pgx v5.9.2;
the binary now pins a later v5):

- space, `/`, or a malformed `%`-escape → hard parse error; the pod
  crash-loops at startup before doing any work (password redacted in
  the error).
- raw `@`, `+`, `:` → tolerated; pgx recovers the correct password.
- `%` followed by two hex digits → **silently decodes to a different
  password** and presents as `password authentication failed` at
  startup. This is the diagnosis trap: with Secrets Manager rotation
  in the picture it looks exactly like a rotation problem. If auth
  fails right after a password change and the new password contains
  `%`, check encoding before chasing rotation.

Eyeballing the Secret is not a decisive check for the last case — the
Secret holds the *encoded* form and pgx uses the *decoded* form. To see
exactly the password the binary will present to Postgres:

```bash
kubectl get secret <name> -n <ns> -o jsonpath='{.data.STORE_DSN}' | base64 -d |
  python3 -c 'import sys
from urllib.parse import urlsplit, unquote
print(repr(unquote(urlsplit(sys.stdin.read().strip()).password)))'
```

(`unquote`, not `unquote_plus` — pgx treats `+` in the password as a
literal plus, and so does `unquote`.)

If that output doesn't match the real password, the DSN in the Secret
is mis-encoded, regardless of how correct it looks raw.

**`sslmode` is not optional in practice.** pgx defaults to `prefer`,
which silently accepts an unencrypted connection. RDS accepts TLS
everywhere and the proxy *requires* it when `require_tls = true`, so set
at least `sslmode=require`. For `verify-full` you must also mount the
RDS CA bundle and add `sslrootcert=`; `require` encrypts without
verifying the server certificate.

## Chart values

Identical for all six shapes; only the endpoints inside the Secrets
change:

```yaml
store:
  postgres:
    mode: external
    existingSecret: repo-guardian-db-owner          # STORE_DSN, rg_owner
    external:
      setup:                                        # optional: creates users + database
        enabled: true
        mode: argocd                                # or helm
        host: <module.db.address>                   # the instance, never the proxy
        admin:      {existingSecret: repo-guardian-db-admin}
        owner:      {existingSecret: repo-guardian-db-owner-login}
        evaluator:  {existingSecret: repo-guardian-db-evaluator-login}
        remediator: {existingSecret: repo-guardian-db-remediator-login}
        readOnly:   {existingSecret: repo-guardian-db-ro-login}
  controls:
    enabled: true
    evaluator:  {existingSecret: repo-guardian-db-evaluator}    # STORE_DSN_EVALUATOR
    remediator: {existingSecret: repo-guardian-db-remediator}   # STORE_DSN_REMEDIATOR

evaluator:
  dbPoolSize: 12        # per pod; 0 keeps pgxpool's default
remediator:
  dbPoolSize: 0         # 0 = concurrency + 4

api:
  enabled: true
  roDsn: {existingSecret: repo-guardian-db-ro}      # STORE_RO_DSN
```

The full walk-through, including the External Secrets shapes, is in
[Postgres on AWS](aws.md#postgres-on-aws).

Guards worth knowing: setting `store.postgres.existingSecret` while
`mode != external` fails the render deliberately
(`repo-guardian.validateBackendSecrets`), as does setting
`store.postgres.baked.existingSecret` outside baked mode. On `external`
with `store.controls.enabled`, a missing per-role DSN Secret fails the
render, and so does a setup Job without a `mode`, a `host` or a needed
role Secret. `store.postgres.maxConns` is a v1 value and fails the
render too; the pool sizes are the two `dbPoolSize` values.

**Connection math:** pools are per pod and per role:
`evaluator.dbPoolSize`, `remediator.dbPoolSize`, and 8 per api replica.
The ceiling is the sum over replicas at their KEDA maximum, worked
through in [Connection math](scaling.md#connection-math). Against a
`db.t4g.micro` (`max_connections` ≈ 112) a few pods already take a
large share. With a proxy, size `max_connections_percent` so the two
worker pools fit inside the proxy's share, and leave room outside it
for the API, the migrate Job and the setup Job, which connect directly.

## Verification checklist

```bash
# 1. The setup Job finished (when it is on)
kubectl get jobs -n repo-guardian -l app.kubernetes.io/component=postgres-setup

# 2. The database exists and the owner owns it
psql "$STORE_DSN" -c '\l repoguardian'

# 3. TLS is actually on
psql "$STORE_DSN" -c 'SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid();'

# 4. The controls chain applied
psql "$STORE_DSN" -c '\dt' | grep -E 'goose_controls_version|control_results'

# 5. Each role logs in with its own DSN, and is not a superuser
psql "$STORE_DSN_EVALUATOR" -c 'SELECT current_user, rolsuper FROM pg_roles WHERE rolname = current_user;'

# 6. From inside the cluster, not your laptop: SG rules differ
kubectl run pg-probe --rm -it --restart=Never -n repo-guardian \
  --image=postgres:18-alpine -- psql "$STORE_DSN" -c 'SELECT 1;'
```

Then confirm each worker connected as its own role:

```bash
kubectl logs -n repo-guardian deploy/repo-guardian-evaluator | grep 'controls store'
```

The line carries `dsn_env` and `db_user`; an evaluator reporting
`STORE_DSN` or `rg_owner` is running as the owner.

## Known limitations

- **IAM database authentication is unusable.** Not "discouraged" —
  unusable. `postgres.New` builds the pool from a static DSN with no
  `BeforeConnect` hook, and IAM tokens expire every 15 minutes, so the
  pool would authenticate once and then fail every subsequent
  connection. Leave `iam_database_authentication_enabled = false` on the
  DB and `require_iam_auth = false` on the proxy. Supporting it means a
  code change (a `BeforeConnect` that mints a token per connection).

- **Password rotation is not transparent, even with a proxy.** A pod
  reads its DSN from the environment at start, and clients authenticate
  to RDS Proxy with the *same* credentials the proxy holds in Secrets
  Manager, so a rotated role password needs the Kubernetes Secret
  re-synced, the setup Job re-run (bump
  `store.postgres.external.setup.revision`) and that role's pods
  restarted: [Rotating a password](aws.md#rotating-a-password). The
  master user is different: with `manage_master_user_password = true`
  AWS rotates it, and only the setup Job uses it, reading the Secret
  afresh on each run.

- **The workers have no reader/writer split.** They write on every run
  and need the writer. The API has its own DSN (`api.roDsn`) and can
  use an Aurora reader endpoint. The proxy's
  `create_read_only_endpoint` has nowhere to plug in, since the API
  should not go through the proxy.

- **`master_username` cannot change after the first apply** without
  replacing the instance. It is in no DSN, only in the setup Job's
  admin Secret.

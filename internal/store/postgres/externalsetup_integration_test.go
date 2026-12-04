//go:build integration

package postgres_test

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	osexec "os/exec"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/moby/moby/api/types/container"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/wait"
	"gopkg.in/yaml.v3"

	"github.com/donaldgifford/repo-guardian/internal/store/postgres"
	"github.com/donaldgifford/repo-guardian/internal/store/postgres/pgtest"
)

// The external setup Job (IMPL-0038, charts/repo-guardian/templates/
// store-postgres-setup.yaml) creates the controls roles on a database
// the chart does not run. These tests take the Job from `helm template`
// and run its real script, in its real image, under its real security
// settings, against Postgres 18 as an admin shaped like the RDS master:
// NOSUPERUSER CREATEROLE CREATEDB. A superuser would hide every
// Postgres 16+ membership rule the SQL exists to satisfy, so nothing
// under test ever connects as one.

const (
	setupChart    = "../../../charts/repo-guardian"
	setupValues   = "testdata/external-setup-values.yaml"
	setupTemplate = "templates/store-postgres-setup.yaml"
	setupDatabase = "repoguardian"
)

// setupJob is what the rendered Job would run.
type setupJob struct {
	Image  string
	Script string
	Env    []setupEnv
}

// setupEnv is one container env var: a literal, or a Secret reference.
type setupEnv struct {
	Name       string
	Value      string
	SecretName string
	SecretKey  string
}

// setupSecrets stands in for the cluster's Secrets: name → key → value.
type setupSecrets map[string]map[string]string

// Each role's password carries characters that break naive quoting in a
// shell string, a SQL literal or a URL.
func setupPassword(role string) string {
	return role + ` p'w"d $HOME\n` + "`id`" + ` %41;--`
}

func defaultSetupSecrets(admin *pgtest.RDSAdmin) setupSecrets {
	s := setupSecrets{"db-admin": {"username": admin.User, "password": admin.Password}}
	for secret, role := range map[string]string{
		"db-owner":      pgtest.OwnerRole,
		"db-evaluator":  pgtest.EvaluatorRole,
		"db-remediator": pgtest.RemediatorRole,
		"db-all":        pgtest.AllRole,
		"db-ro":         pgtest.ReadOnlyRole,
	} {
		s[secret] = map[string]string{"username": role, "password": setupPassword(role)}
	}

	return s
}

// renderSetupJob runs `helm template` and returns the setup Job's
// container. A missing helm fails the test: skipping would let a broken
// Job ship green.
func renderSetupJob(t *testing.T, sets ...string) setupJob {
	t.Helper()

	helm, err := osexec.LookPath("helm")
	if err != nil {
		t.Fatalf("helm is required to render the setup Job: %v", err)
	}

	args := make([]string, 0, 7+2*len(sets))
	args = append(args, "template", "rg", setupChart, "-f", setupValues, "--show-only", setupTemplate)

	for _, s := range sets {
		args = append(args, "--set", s)
	}

	var stderr bytes.Buffer

	cmd := osexec.CommandContext(t.Context(), helm, args...)
	cmd.Stderr = &stderr

	out, err := cmd.Output()
	if err != nil {
		t.Fatalf("helm template: %v\n%s", err, stderr.String())
	}

	var doc struct {
		Kind string `yaml:"kind"`
		Spec struct {
			Template struct {
				Spec struct {
					Containers []struct {
						Image string   `yaml:"image"`
						Args  []string `yaml:"args"`
						Env   []struct {
							Name      string `yaml:"name"`
							Value     string `yaml:"value"`
							ValueFrom struct {
								SecretKeyRef struct {
									Name string `yaml:"name"`
									Key  string `yaml:"key"`
								} `yaml:"secretKeyRef"`
							} `yaml:"valueFrom"`
						} `yaml:"env"`
					} `yaml:"containers"`
				} `yaml:"spec"`
			} `yaml:"template"`
		} `yaml:"spec"`
	}

	if err := yaml.Unmarshal(out, &doc); err != nil {
		t.Fatalf("decode rendered Job: %v", err)
	}

	if doc.Kind != "Job" || len(doc.Spec.Template.Spec.Containers) != 1 || len(doc.Spec.Template.Spec.Containers[0].Args) != 1 {
		t.Fatalf("rendered %s is not a one-container Job with one script argument:\n%s", setupTemplate, out)
	}

	c := doc.Spec.Template.Spec.Containers[0]
	job := setupJob{Image: c.Image, Script: c.Args[0]}

	for _, e := range c.Env {
		job.Env = append(job.Env, setupEnv{
			Name: e.Name, Value: e.Value,
			SecretName: e.ValueFrom.SecretKeyRef.Name, SecretKey: e.ValueFrom.SecretKeyRef.Key,
		})
	}

	return job
}

// runSetupJob runs the Job's script the way the pod would: the Job's
// image, the Job's env resolved from secrets, uid 999, a read-only root
// filesystem with a tmpfs at /tmp, every capability dropped. It returns
// the exit code and the combined output.
func runSetupJob(t *testing.T, admin *pgtest.RDSAdmin, job setupJob, secrets setupSecrets) (int, string) {
	t.Helper()

	env := map[string]string{}

	for _, e := range job.Env {
		if e.SecretName == "" {
			env[e.Name] = e.Value

			continue
		}

		v, ok := secrets[e.SecretName][e.SecretKey]
		if !ok {
			t.Fatalf("env %s references Secret %s key %s, which the test does not provide", e.Name, e.SecretName, e.SecretKey)
		}

		env[e.Name] = v
	}

	ctx := context.Background()

	c, err := testcontainers.GenericContainer(ctx, testcontainers.GenericContainerRequest{
		ContainerRequest: testcontainers.ContainerRequest{
			Image:      job.Image,
			Entrypoint: []string{"/bin/sh", "-c"},
			Cmd:        []string{job.Script},
			Env:        env,
			Networks:   []string{admin.Network.Name},
			ConfigModifier: func(cfg *container.Config) {
				cfg.User = "999:999"
			},
			HostConfigModifier: func(hc *container.HostConfig) {
				hc.ReadonlyRootfs = true
				hc.Tmpfs = map[string]string{"/tmp": "rw,size=16m"}
				hc.CapDrop = []string{"ALL"}
				hc.SecurityOpt = []string{"no-new-privileges"}
			},
			WaitingFor: wait.ForExit().WithExitTimeout(3 * time.Minute),
		},
		Started: true,
	})
	if c != nil {
		t.Cleanup(func() {
			if err := testcontainers.TerminateContainer(c); err != nil {
				t.Logf("terminate setup container: %v", err)
			}
		})
	}

	if err != nil {
		t.Fatalf("run setup container: %v", err)
	}

	state, err := c.State(ctx)
	if err != nil {
		t.Fatalf("setup container state: %v", err)
	}

	logs, err := c.Logs(ctx)
	if err != nil {
		t.Fatalf("setup container logs: %v", err)
	}

	defer logs.Close()
	out, err := io.ReadAll(logs)
	if err != nil {
		t.Fatalf("read setup container logs: %v", err)
	}

	return state.ExitCode, string(out)
}

// mustSetup runs the Job and fails the test unless it exits 0.
func mustSetup(t *testing.T, admin *pgtest.RDSAdmin, job setupJob, secrets setupSecrets) string {
	t.Helper()

	code, out := runSetupJob(t, admin, job, secrets)
	if code != 0 {
		t.Fatalf("setup Job exited %d:\n%s", code, out)
	}

	return out
}

// startRDS starts the database and proves the admin is what the suite
// claims: the whole point is lost if it is a superuser.
func startRDS(t *testing.T) *pgtest.RDSAdmin {
	t.Helper()

	admin := pgtest.StartAsRDSAdmin(t)

	var super, createRole, createDB bool

	setupQueryRow(t, admin.DSN(t, admin.User, admin.Password, "postgres"),
		"SELECT rolsuper, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = current_user",
		&super, &createRole, &createDB)

	if super || !createRole || !createDB {
		t.Fatalf("admin is superuser=%t createrole=%t createdb=%t; want false, true, true", super, createRole, createDB)
	}

	return admin
}

func setupQueryRow(t *testing.T, dsn, sql string, dest ...any) {
	t.Helper()

	conn, err := pgx.Connect(t.Context(), dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}

	defer conn.Close(context.Background())
	if err := conn.QueryRow(t.Context(), sql).Scan(dest...); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
}

func execSQL(t *testing.T, dsn, sql string) error {
	t.Helper()

	conn, err := pgx.Connect(t.Context(), dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}

	defer conn.Close(context.Background())
	_, err = conn.Exec(t.Context(), sql)

	return err
}

// dump renders a query's rows as text, for whole-catalog comparisons.
func dump(t *testing.T, dsn, sql string) string {
	t.Helper()

	conn, err := pgx.Connect(t.Context(), dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}

	defer conn.Close(context.Background())
	rows, err := conn.Query(t.Context(), sql)
	if err != nil {
		t.Fatalf("%s: %v", sql, err)
	}

	defer rows.Close()

	var b strings.Builder

	for rows.Next() {
		vals, err := rows.Values()
		if err != nil {
			t.Fatalf("%s: %v", sql, err)
		}

		fmt.Fprintln(&b, vals...)
	}

	if err := rows.Err(); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}

	return b.String()
}

func roleExists(t *testing.T, admin *pgtest.RDSAdmin, role string) bool {
	t.Helper()

	var exists bool

	setupQueryRow(t, admin.SuperDSN(t, "postgres"),
		"SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '"+role+"')", &exists)

	return exists
}

func databaseOwner(t *testing.T, admin *pgtest.RDSAdmin) string {
	t.Helper()

	var owner string

	setupQueryRow(t, admin.SuperDSN(t, "postgres"),
		"SELECT r.rolname FROM pg_database d JOIN pg_roles r ON r.oid = d.datdba WHERE d.datname = '"+setupDatabase+"'", &owner)

	return owner
}

// roleDSN connects as role, with the password the Secrets give it.
func roleDSN(t *testing.T, admin *pgtest.RDSAdmin, secrets setupSecrets, secret string) string {
	t.Helper()

	return admin.DSN(t, secrets[secret]["username"], secrets[secret]["password"], setupDatabase)
}

// migrateAsOwner applies the whole controls chain as the owner the Job
// created, which is what the chart's migrate Job does next.
func migrateAsOwner(t *testing.T, admin *pgtest.RDSAdmin, secrets setupSecrets) {
	t.Helper()

	db, err := postgres.OpenDB(roleDSN(t, admin, secrets, "db-owner"))
	if err != nil {
		t.Fatalf("open as owner: %v", err)
	}

	provider, err := postgres.NewControlsMigrator(db)
	if err != nil {
		t.Fatalf("controls migrator: %v", err)
	}

	defer provider.Close()
	if _, err := provider.Up(t.Context()); err != nil {
		t.Fatalf("apply the controls chain as the owner: %v", err)
	}
}

func requireSchemaAs(t *testing.T, dsn string) {
	t.Helper()

	pool, err := pgxpool.New(t.Context(), dsn)
	if err != nil {
		t.Fatalf("pool: %v", err)
	}

	defer pool.Close()

	if err := postgres.RequireControlsSchema(t.Context(), pool, postgres.ControlsSchemaVersion); err != nil {
		t.Fatalf("RequireControlsSchema: %v", err)
	}
}

func isPermissionDenied(err error) bool {
	var pgErr *pgconn.PgError

	return errors.As(err, &pgErr) && pgErr.Code == "42501"
}

func TestExternalSetup_FirstRunCreatesEverything(t *testing.T) {
	t.Parallel()

	admin := startRDS(t)
	secrets := defaultSetupSecrets(admin)

	mustSetup(t, admin, renderSetupJob(t), secrets)

	if got := databaseOwner(t, admin); got != pgtest.OwnerRole {
		t.Errorf("database owner = %q, want %q", got, pgtest.OwnerRole)
	}

	got := dump(t, admin.SuperDSN(t, "postgres"),
		`SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolcanlogin FROM pg_roles WHERE rolname LIKE 'rg\_%' ORDER BY 1`)
	want := "rg_api_ro false false false true\n" +
		"rg_evaluator false false false true\n" +
		"rg_owner false false false true\n" +
		"rg_remediator false false false true\n"

	if got != want {
		t.Errorf("roles (name super createrole createdb login):\n%s\nwant:\n%s", got, want)
	}

	// Every login role can log in to the application database with the
	// password from its Secret, hostile characters and all.
	for _, secret := range []string{"db-owner", "db-evaluator", "db-remediator", "db-ro"} {
		var one int

		setupQueryRow(t, roleDSN(t, admin, secrets, secret), "SELECT 1", &one)
	}
}

func TestExternalSetup_DatabaseAlreadyExists(t *testing.T) {
	t.Parallel()

	admin := startRDS(t)
	adminDSN := admin.DSN(t, admin.User, admin.Password, "postgres")

	// RDS creates the instance's database_name owned by the master user.
	if err := execSQL(t, adminDSN, "CREATE DATABASE "+setupDatabase); err != nil {
		t.Fatalf("create database as the admin: %v", err)
	}

	if got := databaseOwner(t, admin); got != admin.User {
		t.Fatalf("precondition: database owner = %q, want the admin %q", got, admin.User)
	}

	mustSetup(t, admin, renderSetupJob(t), defaultSetupSecrets(admin))

	if got := databaseOwner(t, admin); got != pgtest.OwnerRole {
		t.Errorf("database owner = %q, want %q", got, pgtest.OwnerRole)
	}
}

// setupSnapshot is everything the Job is supposed to leave alone on a
// second run. Password hashes are excluded: SCRAM salts change.
func setupSnapshot(t *testing.T, admin *pgtest.RDSAdmin) string {
	t.Helper()

	cluster := admin.SuperDSN(t, "postgres")
	app := admin.SuperDSN(t, setupDatabase)

	return strings.Join([]string{
		dump(
			t,
			cluster,
			`SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolcanlogin, rolinherit FROM pg_roles WHERE rolname LIKE 'rg\_%' ORDER BY 1`,
		),
		dump(t, cluster, `SELECT r.rolname, m.rolname, g.rolname, a.admin_option, a.inherit_option, a.set_option
			FROM pg_auth_members a
			JOIN pg_roles r ON r.oid = a.roleid JOIN pg_roles m ON m.oid = a.member JOIN pg_roles g ON g.oid = a.grantor
			WHERE r.rolname LIKE 'rg\_%' ORDER BY 1, 2, 3`),
		dump(
			t,
			cluster,
			`SELECT d.datname, r.rolname, d.datacl::text FROM pg_database d JOIN pg_roles r ON r.oid = d.datdba WHERE d.datname = '`+setupDatabase+`'`,
		),
		dump(t, app, `SELECT nspacl::text FROM pg_namespace WHERE nspname = 'public'`),
		dump(t, app, `SELECT defaclrole::regrole::text, defaclobjtype::text, defaclacl::text FROM pg_default_acl ORDER BY 1, 2`),
	}, "--\n")
}

func TestExternalSetup_IsIdempotent(t *testing.T) {
	t.Parallel()

	admin := startRDS(t)
	secrets := defaultSetupSecrets(admin)
	job := renderSetupJob(t)

	mustSetup(t, admin, job, secrets)
	first := setupSnapshot(t, admin)

	mustSetup(t, admin, job, secrets)
	second := setupSnapshot(t, admin)

	if first != second {
		t.Errorf("a second run changed the catalog.\nfirst:\n%s\nsecond:\n%s", first, second)
	}

	if !strings.Contains(first, pgtest.ReadOnlyRole) {
		t.Errorf("snapshot never mentions %s, so it would not notice a lost grant:\n%s", pgtest.ReadOnlyRole, first)
	}
}

func TestExternalSetup_RotatesAPassword(t *testing.T) {
	t.Parallel()

	admin := startRDS(t)
	secrets := defaultSetupSecrets(admin)
	job := renderSetupJob(t)

	mustSetup(t, admin, job, secrets)

	oldDSN := roleDSN(t, admin, secrets, "db-evaluator")

	var one int

	setupQueryRow(t, oldDSN, "SELECT 1", &one)

	secrets["db-evaluator"]["password"] = `rotated 'to" $this\ ` + "`one`" + ` %42`

	mustSetup(t, admin, job, secrets)

	if conn, err := pgx.Connect(t.Context(), oldDSN); err == nil {
		conn.Close(context.Background())
		t.Error("the old password still logs in after rotation")
	}

	setupQueryRow(t, roleDSN(t, admin, secrets, "db-evaluator"), "SELECT 1", &one)
}

func TestExternalSetup_MigrationsRunAsOwner(t *testing.T) {
	t.Parallel()

	admin := startRDS(t)
	secrets := defaultSetupSecrets(admin)

	mustSetup(t, admin, renderSetupJob(t), secrets)
	migrateAsOwner(t, admin, secrets)

	// The workers' startup probe, as each worker's own role.
	requireSchemaAs(t, roleDSN(t, admin, secrets, "db-evaluator"))
	requireSchemaAs(t, roleDSN(t, admin, secrets, "db-remediator"))

	// The read-only login reads what the migrations created and writes
	// nothing.
	ro := roleDSN(t, admin, secrets, "db-ro")

	var n int

	setupQueryRow(t, ro, "SELECT count(*) FROM repositories", &n)

	if err := execSQL(t, ro, "DELETE FROM repositories"); !isPermissionDenied(err) {
		t.Errorf("read-only DELETE: err = %v, want permission denied (42501)", err)
	}

	if err := execSQL(t, ro, "CREATE TABLE ro_made_this (id int)"); !isPermissionDenied(err) {
		t.Errorf("read-only CREATE TABLE: err = %v, want permission denied (42501)", err)
	}
}

func TestExternalSetup_ReadOnlySeesLaterTables(t *testing.T) {
	t.Parallel()

	admin := startRDS(t)
	secrets := defaultSetupSecrets(admin)

	mustSetup(t, admin, renderSetupJob(t), secrets)
	migrateAsOwner(t, admin, secrets)

	// A table a later migration adds, after the Job has run.
	if err := execSQL(t, roleDSN(t, admin, secrets, "db-owner"), "CREATE TABLE later_table (id int)"); err != nil {
		t.Fatalf("owner creates a later table: %v", err)
	}

	var n int

	setupQueryRow(t, roleDSN(t, admin, secrets, "db-ro"), "SELECT count(*) FROM later_table", &n)
}

func assertNoPasswords(t *testing.T, out string, secrets setupSecrets) {
	t.Helper()

	for name, s := range secrets {
		if strings.Contains(out, s["password"]) {
			t.Errorf("the Job's output contains the password from Secret %s:\n%s", name, out)
		}
	}
}

func TestExternalSetup_OutputHoldsNoPassword(t *testing.T) {
	t.Parallel()

	t.Run("on success", func(t *testing.T) {
		t.Parallel()

		admin := startRDS(t)
		secrets := defaultSetupSecrets(admin)

		assertNoPasswords(t, mustSetup(t, admin, renderSetupJob(t), secrets), secrets)
	})

	t.Run("when the password statement itself fails", func(t *testing.T) {
		t.Parallel()

		admin := startRDS(t)
		secrets := defaultSetupSecrets(admin)

		// A role the superuser created is one the admin holds no ADMIN
		// OPTION on, so the admin's ALTER ROLE ... PASSWORD is refused:
		// the failing statement is the one carrying the password.
		if err := execSQL(t, admin.SuperDSN(t, "postgres"), "CREATE ROLE "+pgtest.EvaluatorRole); err != nil {
			t.Fatalf("pre-create role: %v", err)
		}

		code, out := runSetupJob(t, admin, renderSetupJob(t), secrets)
		if code == 0 {
			t.Fatalf("setup Job succeeded; the precondition did not make ALTER ROLE fail:\n%s", out)
		}

		if !strings.Contains(out, "ERROR") {
			t.Errorf("output does not show psql's error, so this did not fail where intended:\n%s", out)
		}

		assertNoPasswords(t, out, secrets)
	})
}

func TestExternalSetup_CreatesOnlyTheRolesTheTopologyNeeds(t *testing.T) {
	t.Parallel()

	const setup = "store.postgres.external.setup."

	t.Run("split has no rg_all", func(t *testing.T) {
		t.Parallel()

		admin := startRDS(t)

		mustSetup(t, admin, renderSetupJob(t), defaultSetupSecrets(admin))

		if roleExists(t, admin, pgtest.AllRole) {
			t.Errorf("%s exists on topology=split", pgtest.AllRole)
		}
	})

	t.Run("no read-only Secret, no read-only login", func(t *testing.T) {
		t.Parallel()

		admin := startRDS(t)

		mustSetup(t, admin, renderSetupJob(t, "api.enabled=false", setup+"readOnly.existingSecret="), defaultSetupSecrets(admin))

		if roleExists(t, admin, pgtest.ReadOnlyRole) {
			t.Errorf("%s exists with no read-only Secret configured", pgtest.ReadOnlyRole)
		}
	})

	t.Run("all creates rg_all over two NOLOGIN application roles", func(t *testing.T) {
		t.Parallel()

		admin := startRDS(t)
		secrets := defaultSetupSecrets(admin)

		job := renderSetupJob(t,
			"topology=all",
			"store.controls.all.existingSecret=db-all-dsn",
			setup+"all.existingSecret=db-all",
			setup+"evaluator.existingSecret=",
			setup+"remediator.existingSecret=",
		)

		mustSetup(t, admin, job, secrets)

		got := dump(t, admin.SuperDSN(t, "postgres"),
			`SELECT rolname, rolcanlogin FROM pg_roles WHERE rolname IN ('rg_all', 'rg_evaluator', 'rg_remediator') ORDER BY 1`)
		want := "rg_all true\nrg_evaluator false\nrg_remediator false\n"

		if got != want {
			t.Errorf("roles (name login):\n%s\nwant:\n%s", got, want)
		}

		migrateAsOwner(t, admin, secrets)

		// rg_all inherits both application roles' grants.
		requireSchemaAs(t, roleDSN(t, admin, secrets, "db-all"))
	})
}

func TestExternalSetup_RefusesAMismatchedUsername(t *testing.T) {
	t.Parallel()

	admin := startRDS(t)
	secrets := defaultSetupSecrets(admin)
	// The likeliest way to get here is a usernameKey pointed at the
	// password, so the value under that key is treated as a secret: the
	// message names the role and the key, never what the key held.
	const held = "not-the-role-and-maybe-a-password"

	secrets["db-evaluator"]["username"] = held

	code, out := runSetupJob(t, admin, renderSetupJob(t), secrets)
	if code == 0 {
		t.Fatalf("setup Job succeeded with a mismatched username:\n%s", out)
	}

	for _, want := range []string{pgtest.EvaluatorRole, `key "username"`} {
		if !strings.Contains(out, want) {
			t.Errorf("output does not name %q:\n%s", want, out)
		}
	}

	if strings.Contains(out, held) {
		t.Errorf("output prints the value the Secret held under its username key:\n%s", out)
	}

	// Refused before any SQL: nothing was created.
	if roleExists(t, admin, pgtest.OwnerRole) {
		t.Errorf("%s was created before the username check stopped the Job", pgtest.OwnerRole)
	}

	var exists bool

	setupQueryRow(t, admin.SuperDSN(t, "postgres"),
		"SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = '"+setupDatabase+"')", &exists)

	if exists {
		t.Errorf("database %s was created before the username check stopped the Job", setupDatabase)
	}
}

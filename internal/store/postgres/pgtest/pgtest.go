// Package pgtest provisions throwaway Postgres databases for the store's
// integration tests: one container per test, plus helpers that put the
// database into a known v1 or v2 state. It is imported only from tests
// behind the `integration` build tag.
package pgtest

import (
	"context"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/testcontainers/testcontainers-go"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
	"github.com/testcontainers/testcontainers-go/network"
	"github.com/testcontainers/testcontainers-go/wait"

	"github.com/donaldgifford/repo-guardian/internal/store/postgres"
)

// Image is the Postgres image tests run against: the same major as the
// chart's baked StatefulSet.
const Image = "postgres:18.4-alpine"

// Start runs a fresh Postgres container for tb and returns its DSN. The
// container is terminated when tb finishes.
func Start(tb testing.TB) string {
	tb.Helper()

	ctx := context.Background()

	container, err := tcpostgres.Run(ctx, Image,
		tcpostgres.WithDatabase("repoguardian_test"),
		tcpostgres.WithUsername("test"),
		tcpostgres.WithPassword("test"),
		testcontainers.WithWaitStrategy(
			// The server logs "ready" twice: once for the init run and
			// once for the real start. Waiting for the second avoids
			// connecting to the init-only instance.
			wait.ForLog("database system is ready to accept connections").
				WithOccurrence(2).
				WithStartupTimeout(60*time.Second),
		),
	)
	if err != nil {
		tb.Fatalf("pgtest: start postgres: %v", err)
	}

	tb.Cleanup(func() {
		if err := testcontainers.TerminateContainer(container); err != nil {
			tb.Logf("pgtest: terminate postgres: %v", err)
		}
	})

	dsn, err := container.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		tb.Fatalf("pgtest: connection string: %v", err)
	}

	return dsn
}

// RDSAdminPassword is the simulated RDS master's password. It carries
// the characters a generated password can and that break naive quoting
// in a shell string, a SQL literal or a URL.
const RDSAdminPassword = `p'w"d $x\y` + "`z` %41;--"

// RDSAdmin is a database reachable two ways: from the test process
// through the mapped port, and from another container on Network by the
// alias Host.
type RDSAdmin struct {
	// Network is the Docker network the database is attached to.
	Network *testcontainers.DockerNetwork
	// Host and Port address the database from inside Network.
	Host string
	Port string
	// User and Password are the admin's: NOSUPERUSER CREATEROLE CREATEDB.
	User     string
	Password string
	// superDSN is the container's superuser, for assertions only.
	superDSN string
}

// DSN connects from the test process as user to database.
func (a *RDSAdmin) DSN(tb testing.TB, user, password, database string) string {
	tb.Helper()

	u, err := url.Parse(a.superDSN)
	if err != nil {
		tb.Fatalf("pgtest: parse dsn: %v", err)
	}

	u.User = url.UserPassword(user, password)
	u.Path = "/" + database

	return u.String()
}

// SuperDSN connects as the container's superuser to database. Tests use
// it only to read catalogs or to arrange a precondition, never to run
// the code under test.
func (a *RDSAdmin) SuperDSN(tb testing.TB, database string) string {
	tb.Helper()

	u, err := url.Parse(a.superDSN)
	if err != nil {
		tb.Fatalf("pgtest: parse dsn: %v", err)
	}

	u.Path = "/" + database

	return u.String()
}

// StartAsRDSAdmin runs a fresh Postgres on its own Docker network and
// creates an admin shaped like the Amazon RDS master user: not a
// superuser, with CREATEROLE and CREATEDB (IMPL-0038). A second
// container on the same network reaches the database at Host:Port.
//
// What it cannot simulate: membership in rds_superuser and
// rds.force_ssl. The role semantics that matter to the chart's setup Job
// (Postgres 16+ membership options under a non-superuser CREATEROLE
// user) are the server's own and are the same here.
func StartAsRDSAdmin(tb testing.TB) *RDSAdmin {
	tb.Helper()

	ctx := context.Background()

	nw, err := network.New(ctx)
	if err != nil {
		tb.Fatalf("pgtest: create network: %v", err)
	}

	tb.Cleanup(func() {
		if err := nw.Remove(context.Background()); err != nil {
			tb.Logf("pgtest: remove network: %v", err)
		}
	})

	const alias = "db"

	container, err := tcpostgres.Run(ctx, Image,
		tcpostgres.WithDatabase("repoguardian_test"),
		tcpostgres.WithUsername("test"),
		tcpostgres.WithPassword("test"),
		network.WithNetwork([]string{alias}, nw),
		testcontainers.WithWaitStrategy(
			wait.ForLog("database system is ready to accept connections").
				WithOccurrence(2).
				WithStartupTimeout(60*time.Second),
		),
	)
	if err != nil {
		tb.Fatalf("pgtest: start postgres: %v", err)
	}

	tb.Cleanup(func() {
		if err := testcontainers.TerminateContainer(container); err != nil {
			tb.Logf("pgtest: terminate postgres: %v", err)
		}
	})

	dsn, err := container.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		tb.Fatalf("pgtest: connection string: %v", err)
	}

	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		tb.Fatalf("pgtest: connect: %v", err)
	}

	defer conn.Close(ctx) //nolint:errcheck // test cleanup; nothing to recover

	const user = "rds_admin"

	// CREATE ROLE takes no bind parameter for the password; quote it as
	// a literal the way the server expects.
	stmt := "CREATE ROLE " + user + " LOGIN NOSUPERUSER CREATEROLE CREATEDB PASSWORD '" +
		strings.ReplaceAll(RDSAdminPassword, "'", "''") + "'"
	if _, err := conn.Exec(ctx, stmt); err != nil {
		tb.Fatalf("pgtest: create rds admin: %v", err)
	}

	return &RDSAdmin{Network: nw, Host: alias, Port: "5432", User: user, Password: RDSAdminPassword, superDSN: dsn}
}

// The controls roles (DESIGN-0032 D8, D31). Each logs in with its name
// as its password; the chart's init script and the external-mode SQL in
// docs/operations/v2-onboarding.md create the same roles.
const (
	// OwnerRole owns the schema and runs the controls chain. It holds no
	// CREATEROLE: in baked mode the image's POSTGRES_USER is a superuser,
	// so the migrate Job connects as this role instead (INV-0022 spike 6).
	OwnerRole = "rg_owner"
	// EvaluatorRole and RemediatorRole are the two application roles.
	EvaluatorRole  = "rg_evaluator"
	RemediatorRole = "rg_remediator"
	// AllRole is the `all` topology's role: a member of both.
	AllRole = "rg_all"
	// ReadOnlyRole is the api role's: SELECT on every table and nothing
	// else, the chart's repoguardian_ro. It does not bypass row-level
	// security, so API tests read as it.
	ReadOnlyRole = "rg_api_ro"
)

// ControlsDSNs connects as each controls role.
type ControlsDSNs struct {
	Owner      string
	Evaluator  string
	Remediator string
	All        string
	ReadOnly   string
}

// ControlsRoles provisions the controls roles the way the chart and the
// external-database docs do, then returns a DSN for each. Migrations
// grant to the application roles and never create them, so this runs
// before any migration, as the admin in dsn. The role statements live in
// three places; keep them in step: here, the chart's baked
// store-postgres-roles init script and hook Job, and the chart's
// external setup Job (repo-guardian.externalSetupSQL, IMPL-0038), which
// TestExternalSetup_* runs against a non-superuser admin.
func ControlsRoles(tb testing.TB, dsn string) ControlsDSNs {
	tb.Helper()

	ctx := context.Background()

	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		tb.Fatalf("pgtest: connect: %v", err)
	}

	defer conn.Close(ctx) //nolint:errcheck // test cleanup; nothing to recover

	for _, stmt := range []string{
		"CREATE ROLE " + OwnerRole + " LOGIN PASSWORD '" + OwnerRole + "' NOSUPERUSER NOCREATEROLE",
		"GRANT ALL ON SCHEMA public TO " + OwnerRole,
		"CREATE ROLE " + EvaluatorRole + " LOGIN PASSWORD '" + EvaluatorRole + "' NOSUPERUSER",
		"CREATE ROLE " + RemediatorRole + " LOGIN PASSWORD '" + RemediatorRole + "' NOSUPERUSER",
		"CREATE ROLE " + AllRole + " LOGIN PASSWORD '" + AllRole + "' NOSUPERUSER IN ROLE " + EvaluatorRole + ", " + RemediatorRole,
		"GRANT USAGE ON SCHEMA public TO " + EvaluatorRole + ", " + RemediatorRole,
		"CREATE ROLE " + ReadOnlyRole + " LOGIN PASSWORD '" + ReadOnlyRole + "' NOSUPERUSER",
		"GRANT USAGE ON SCHEMA public TO " + ReadOnlyRole,
	} {
		if _, err := conn.Exec(ctx, stmt); err != nil {
			tb.Fatalf("pgtest: %s: %v", stmt, err)
		}
	}

	as := func(role string) string {
		u, err := url.Parse(dsn)
		if err != nil {
			tb.Fatalf("pgtest: parse dsn: %v", err)
		}

		u.User = url.UserPassword(role, role)

		return u.String()
	}

	return ControlsDSNs{
		Owner: as(OwnerRole), Evaluator: as(EvaluatorRole), Remediator: as(RemediatorRole), All: as(AllRole), ReadOnly: as(ReadOnlyRole),
	}
}

// ControlsDB starts a fresh database, provisions the controls roles and
// applies the whole controls chain as the owner. Tests then connect as
// an application role, never as the owner: an owner cannot fail on a
// missing grant.
func ControlsDB(tb testing.TB) ControlsDSNs {
	tb.Helper()

	dsns := ControlsRoles(tb, Start(tb))

	db, err := postgres.OpenDB(dsns.Owner)
	if err != nil {
		tb.Fatalf("pgtest: %v", err)
	}

	provider, err := postgres.NewControlsMigrator(db)
	if err != nil {
		tb.Fatalf("pgtest: %v", err)
	}

	defer provider.Close() //nolint:errcheck // closes db; nothing to recover

	if _, err := provider.Up(context.Background()); err != nil {
		tb.Fatalf("pgtest: apply controls chain: %v", err)
	}

	// The chart's read-only-role hook re-grants after every migration.
	if _, err := db.ExecContext(context.Background(), "GRANT SELECT ON ALL TABLES IN SCHEMA public TO "+ReadOnlyRole); err != nil {
		tb.Fatalf("pgtest: grant read-only role: %v", err)
	}

	return dsns
}

package examples_test

import (
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/donaldgifford/repo-guardian/internal/controls/builtin"
	"github.com/donaldgifford/repo-guardian/internal/policy"
)

// The markers around the commented opt-in in
// policy/homelab/orgs/repo-guardian.hcl.
const (
	optInBegin = "# opt-in:begin"
	optInEnd   = "# opt-in:end"
)

// homelabRoot returns the homelab policy root: as shipped, or a copy
// with the documented opt-in uncommented, so the test exercises the
// block an operator would enable and the comment cannot drift from a
// policy that loads.
func homelabRoot(t *testing.T, optIn bool) string {
	t.Helper()

	src := filepath.Join(examplesDir(), "policy", "homelab")
	if !optIn {
		return src
	}

	dst := t.TempDir()
	if err := os.CopyFS(dst, os.DirFS(src)); err != nil {
		t.Fatal(err)
	}

	orgFile := filepath.Join(dst, "orgs", "repo-guardian.hcl")

	raw, err := os.ReadFile(orgFile)
	if err != nil {
		t.Fatal(err)
	}

	var (
		out    []string
		inside bool
		lines  int
	)

	for line := range strings.SplitSeq(string(raw), "\n") {
		switch trimmed := strings.TrimSpace(line); {
		case trimmed == optInBegin:
			inside = true
		case trimmed == optInEnd:
			inside = false
		case inside:
			line = strings.Replace(line, "# ", "", 1)
			lines++
		}

		out = append(out, line)
	}

	if lines == 0 || inside {
		t.Fatalf("%s: no opt-in block between %q and %q", orgFile, optInBegin, optInEnd)
	}

	if err := os.WriteFile(orgFile, []byte(strings.Join(out, "\n")), 0o600); err != nil {
		t.Fatal(err)
	}

	return dst
}

// TestHomelabPolicy_Resolution resolves the homelab root for one
// repository of every kind it names, with the Remediation App able to
// reach each one, as shipped and with the opt-in enabled (PR #273
// review, 273A). As shipped nothing may resolve to remediate; with the
// opt-in only conf-* and bare-* may.
func TestHomelabPolicy_Resolution(t *testing.T) {
	const (
		org       = "repo-guardian"
		evaluate  = policy.ModeEvaluate
		remediate = policy.ModeRemediate
	)

	type want struct {
		state policy.State
		// shipped and optedIn are the effective mode of every active
		// assignment; unused for an excluded repository.
		shipped, optedIn policy.Mode
		active           int
		excluded         []string
		replaced         map[string]string
	}

	baseline := want{state: policy.StateManaged, shipped: evaluate, optedIn: evaluate, active: 9}
	testOrg := func(optedIn policy.Mode) want {
		return want{
			state: policy.StateManaged, shipped: evaluate, optedIn: optedIn, active: 12,
			excluded: []string{"license@1"},
			replaced: map[string]string{"protect_main@2": "protect_main@1", "merge_settings@2": "merge_settings@1"},
		}
	}
	bare := testOrg(remediate)
	bare.active, bare.excluded = 10, []string{"license@1", "renovate@1", "renovate_workflow@1"}

	cases := []struct {
		org, name string
		want      want
	}{
		{"donaldgifford", "repo-guardian", baseline},
		{"donaldgifford", "conf-looks-like-a-fixture", baseline},
		{org, "conf-codeowners-missing", testOrg(remediate)},
		{org, "eval-a", testOrg(evaluate)},
		{org, "bare-a", bare},
		{org, "test", testOrg(evaluate)},
		{org, ".github", want{state: policy.StateExcluded}},
		{org, "scratch-1", want{state: policy.StateExcluded}},
	}

	for _, optIn := range []bool{false, true} {
		name := "as shipped"
		if optIn {
			name = "opt-in enabled"
		}

		t.Run(name, func(t *testing.T) {
			snap, err := policy.Load(homelabRoot(t, optIn), builtin.Registry(), slog.New(slog.DiscardHandler))
			if err != nil {
				t.Fatal(err)
			}

			for _, tc := range cases {
				t.Run(tc.org+"/"+tc.name, func(t *testing.T) {
					res := snap.Resolve(
						policy.Repository{Org: tc.org, Name: tc.name, Active: true},
						policy.AppAccess{Evaluable: true, Remediable: true},
					)

					if res.State != tc.want.state {
						t.Fatalf("state = %s, want %s", res.State, tc.want.state)
					}

					if res.State == policy.StateExcluded {
						if len(res.Assignments) != 0 {
							t.Errorf("an excluded repository has %d assignments", len(res.Assignments))
						}

						return
					}

					mode := tc.want.shipped
					if optIn {
						mode = tc.want.optedIn
					}

					var (
						active   int
						excluded []string
					)

					for _, a := range res.Assignments {
						id := a.Control.String()

						if a.State == policy.AssignmentExcluded {
							excluded = append(excluded, id)

							continue
						}

						active++

						if a.EffectiveMode != mode {
							t.Errorf("%s: effective mode = %s (from %s), want %s", id, a.EffectiveMode, a.ModeSource, mode)
						}

						if from, ok := tc.want.replaced[id]; ok && a.Replaced != from {
							t.Errorf("%s: replaced = %q, want %q", id, a.Replaced, from)
						}
					}

					if active != tc.want.active {
						t.Errorf("active assignments = %d, want %d", active, tc.want.active)
					}

					if strings.Join(excluded, ",") != strings.Join(tc.want.excluded, ",") {
						t.Errorf("excluded = %v, want %v", excluded, tc.want.excluded)
					}

					if tc.org == org && res.MaxOpenPRs != 2 {
						t.Errorf("max open PRs = %d, want the test org's cap of 2", res.MaxOpenPRs)
					}
				})
			}
		})
	}
}

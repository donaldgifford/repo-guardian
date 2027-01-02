package branch_ruleset

import (
	"context"
	"encoding/json"
	"slices"
	"testing"

	"github.com/donaldgifford/repo-guardian/internal/control"
	"github.com/donaldgifford/repo-guardian/internal/control/controltest"
)

// adminBypass is one bypass actor as the API returns it: the repository
// admin role, always.
const adminBypass = `[{"actor_id":5,"actor_type":"RepositoryRole","bypass_mode":"always"}]`

// declaredAdminBypass is the same actor as HCL decodes it.
func declaredAdminBypass() []any {
	return []any{map[string]any{"actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always"}}
}

// bypassCase is one state of the declared and the observed bypass list.
// current is what matches returns today and is what the test asserts.
// proposed is the outcome INV-0027 Observation 3 argues for; where the
// two differ the case is a known gap.
type bypassCase struct {
	name string
	// declared is the definition's bypass_actors; nil leaves the field
	// out of the declaration.
	declared []any
	// observed is the API's bypass_actors; nil is a field GitHub did not
	// return, which it documents for a caller without write access to
	// the ruleset.
	observed json.RawMessage
	// approvals is the observed review count; the declaration wants 1.
	approvals int

	current        control.RuleStatus
	currentDiffers []string
	proposed       control.RuleStatus
}

// bypassCases are the INV-0027 probe (PR #273 review, 273B), kept as a
// repeatable test.
//
// TODO(INV-0027 273B): when matches reports a declared list GitHub
// withheld as unknown{reason=permission}, set current to proposed in the
// three "withheld" cases and drop bypass_actors from their differs. The
// runtime change is a follow-up to PR #273, not part of it.
func bypassCases() []bypassCase {
	p, f, u := control.Pass, control.Fail, control.Unknown
	withheld := json.RawMessage(nil)

	return []bypassCase{
		{
			name: "declared empty, observed empty", declared: []any{}, observed: json.RawMessage(`[]`), approvals: 1,
			current: p, proposed: p,
		},
		{
			name: "declared empty, observed an unexpected actor", declared: []any{}, observed: json.RawMessage(adminBypass), approvals: 1,
			current: f, currentDiffers: []string{fieldBypassActors}, proposed: f,
		},
		{
			name: "declared empty, list withheld", declared: []any{}, observed: withheld, approvals: 1,
			current: f, currentDiffers: []string{fieldBypassActors}, proposed: u,
		},
		{
			name: "declared a list, list withheld", declared: declaredAdminBypass(), observed: withheld, approvals: 1,
			current: f, currentDiffers: []string{fieldBypassActors}, proposed: u,
		},
		{
			name: "not declared, observed an actor: unchecked", declared: nil, observed: json.RawMessage(adminBypass), approvals: 1,
			current: p, proposed: p,
		},
		{
			name: "not declared, list withheld: unchecked", declared: nil, observed: withheld, approvals: 1,
			current: p, proposed: p,
		},
		{
			name: "declared a list, observed the same list", declared: declaredAdminBypass(), observed: json.RawMessage(adminBypass), approvals: 1,
			current: p, proposed: p,
		},
		{
			// Drift GitHub does show stays a failure whatever the bypass
			// list's visibility.
			name: "list withheld, rules drifted", declared: []any{}, observed: withheld, approvals: 2,
			current: f, currentDiffers: []string{fieldBypassActors, fieldRules}, proposed: f,
		},
	}
}

func bypassDefinition(declaredBypass []any, remediate bool) control.Definition {
	def := definition(remediate)
	rs := declared()

	if declaredBypass != nil {
		rs[fieldBypassActors] = declaredBypass
	}

	def.Params[ParamRuleset] = rs

	return def
}

func bypassRepo(tc *bypassCase) *controltest.FakeRepo {
	rs := observed(7, EnforcementActive, tc.approvals)
	rs.BypassActors = tc.observed

	return &controltest.FakeRepo{Rulesets: []control.Ruleset{rs}}
}

// TestMatches_BypassActors pins how matches judges bypass_actors today.
func TestMatches_BypassActors(t *testing.T) {
	t.Parallel()

	for _, tc := range bypassCases() {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			c, err := (Type{}).Build(bypassDefinition(tc.declared, false), control.BuildEnv{})
			if err != nil {
				t.Fatal(err)
			}

			ev, err := c.Evaluate(context.Background(), control.EvalInput{Reader: bypassRepo(&tc)})
			if err != nil {
				t.Fatal(err)
			}

			for _, res := range ev.Results {
				if res.RuleID == "exists" {
					if res.Status != control.Pass {
						t.Errorf("exists = %s, want pass: the bypass list never decides it", res.Status)
					}

					continue
				}

				if res.Status != tc.current {
					t.Errorf("matches = %s, want %s", res.Status, tc.current)
				}

				var differs []string
				if d, ok := res.Evidence["differs"].([]string); ok {
					differs = d
				}

				if !slices.Equal(differs, tc.currentDiffers) {
					t.Errorf("differs = %v, want %v", differs, tc.currentDiffers)
				}

				if tc.current != tc.proposed {
					t.Logf("known gap (INV-0027 Observation 3): matches is %s, proposed %s", tc.current, tc.proposed)
				}
			}
		})
	}
}

// TestRemediate_WithheldBypassActorsProposeAWrite pins the consequence
// of the gap: given an evaluation whose only difference is a bypass
// list GitHub withheld, Remediate proposes an upsert. In a deployment
// the remediation run evaluates again through the Remediation App,
// which has write access and is expected to see the list, so this is
// reachable only if that App's read is withheld too. The proposed
// behaviour is Blocked and no write.
//
// TODO(INV-0027 273B): when matches reports unknown for a withheld
// list, this becomes "no API change, both rules Blocked or passing".
func TestRemediate_WithheldBypassActorsProposeAWrite(t *testing.T) {
	t.Parallel()

	tc := bypassCase{declared: []any{}, observed: nil, approvals: 1}
	repo := bypassRepo(&tc)

	c, err := (Type{}).Build(bypassDefinition(tc.declared, true), control.BuildEnv{})
	if err != nil {
		t.Fatal(err)
	}

	ev, err := c.Evaluate(context.Background(), control.EvalInput{Reader: repo})
	if err != nil {
		t.Fatal(err)
	}

	cs, err := c.Remediate(context.Background(), control.RemediationInput{EvalInput: control.EvalInput{Reader: repo}, Evaluation: ev})
	if err != nil {
		t.Fatal(err)
	}

	if len(cs.API) != 1 || len(cs.Blocked) != 0 {
		t.Errorf("API changes = %d, blocked = %v; the pinned current behaviour is one upsert and nothing blocked", len(cs.API), cs.Blocked)
	}
}

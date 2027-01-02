# homelab: the baseline INV-0027 tests on the homelab deployment. Every
# control here loads with the built-in control types as they ship; the
# checks INV-0027 found no type for (secret scanning, code scanning,
# issue and pull request age, language rules) are not in it.
#
# Two owners, and nothing is written as shipped: the enterprise mode is
# "evaluate" and neither owner overrides it. donaldgifford is a user
# account. repo-guardian is the test org: orgs/repo-guardian.hcl adds
# what a user account cannot exercise, and carries a commented opt-in
# that turns remediation on for named fixture repositories only.
enterprise {
  orgs = ["donaldgifford", "repo-guardian"]
  mode = "evaluate"
  controls = [
    "protect_main@1",
    "protect_release_tags@1",
    "labels@1",
    "merge_settings@1",
    "security_settings@1",
    "security_policy@1",
    "license@1",
    "codeowners@1",
    "renovate@1",
  ]

  remediation {
    max_open_prs = 2
    reopen_after = "336h"
  }
}

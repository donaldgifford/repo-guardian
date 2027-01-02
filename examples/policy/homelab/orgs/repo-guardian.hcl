# The test org: everything here writes. Each block is one thing no
# other owner on the homelab exercises.
org "repo-guardian" {
  mode = "remediate"

  # Control types and rule kinds the baseline does not use.
  controls = [
    "catalog_info@1",
    "custom_properties@1",
    "renovate_workflow@1",
    "retired_labels@1",
  ]

  # replace, and a ruleset written directly instead of recommended.
  replace "protect_main@1" {
    with   = "protect_main@2"
    reason = "the test org applies the ruleset directly"
  }

  # replace, and settings written directly.
  replace "merge_settings@1" {
    with   = "merge_settings@2"
    reason = "the test org applies settings directly"
  }

  # exclude at the org.
  exclude "license@1" {
    reason = "test repositories carry no licence"
  }

  # An org-level repository exclusion.
  exclude_repos {
    match  = [".github", "scratch-*"]
    reason = "org configuration and throwaway repositories"
  }

  # A repos block that narrows the mode: evaluated, never written.
  repos "evaluate-only" {
    match = ["eval-*"]
    mode  = "evaluate"
  }

  # A repos block that excludes one control.
  repos "no-renovate" {
    match = ["bare-*"]

    exclude "renovate@1" {
      reason = "fixtures with nothing to update"
    }

    exclude "renovate_workflow@1" {
      reason = "fixtures with nothing to update"
    }
  }

  # A low cap, so three failing pull-request controls on one repository
  # show the pr_cap hold.
  remediation {
    max_open_prs = 2
    reopen_after = "24h"
  }
}

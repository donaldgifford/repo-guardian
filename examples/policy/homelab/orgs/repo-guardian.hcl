# The test org. As shipped this file writes nothing: it sets no mode, so
# every repository takes the enterprise's "evaluate". An org mode would
# win over the enterprise mode for every repository in the org, which is
# why remediation is not switched on here.
#
# Each block is one thing no other owner on the homelab exercises.
org "repo-guardian" {
  # Control types and rule kinds the baseline does not use.
  controls = [
    "catalog_info@1",
    "custom_properties@1",
    "renovate_workflow@1",
    "retired_labels@1",
  ]

  # replace, and a ruleset that is written directly once remediated.
  replace "protect_main@1" {
    with   = "protect_main@2"
    reason = "the test org applies the ruleset directly"
  }

  # replace, and settings that are written directly once remediated.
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

  # A repos block that excludes controls.
  repos "bare" {
    match = ["bare-*"]

    exclude "renovate@1" {
      reason = "fixtures with nothing to update"
    }

    exclude "renovate_workflow@1" {
      reason = "fixtures with nothing to update"
    }
  }

  # The opt-in, the second and explicit step. Uncomment the block
  # between the markers to let repo-guardian write to the fixture
  # repositories, and only to them: conf-* and bare-* by name. Every
  # other repository in the org, eval-* and unrelated ones included,
  # stays evaluate-only. Once on, retired_labels deletes labels and
  # protect_main@2 and merge_settings@2 are applied directly on those
  # repositories. It goes after "bare" so bare-* keeps its exclusions
  # and takes this block's mode.
  #
  # opt-in:begin
  # repos "fixtures" {
  #   match = ["conf-*", "bare-*"]
  #   mode  = "remediate"
  # }
  # opt-in:end

  # A low cap, so three failing pull-request controls on one fixture
  # show the pr_cap hold.
  remediation {
    max_open_prs = 2
    reopen_after = "24h"
  }
}

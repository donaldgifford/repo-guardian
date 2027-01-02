# Release tags are never moved or deleted: a moved tag breaks every
# consumer that verified the old one.
control "protect_release_tags" {
  version     = 1
  type        = "branch_ruleset"
  title       = "Release tag ruleset"
  description = "v* tags cannot be deleted or moved"
  name        = "repo-guardian/protect-release-tags"

  ruleset = {
    target = "tag"
    conditions = {
      ref_name = {
        include = ["refs/tags/v*"]
        exclude = []
      }
    }
    rules = [
      { type = "deletion" },
      { type = "non_fast_forward" },
    ]
    bypass_actors = []
  }

  rule "exists" {
    remediate = true
  }

  rule "matches" {
    remediate = true
  }

  remediation {
    apply = "recommend"
  }
}

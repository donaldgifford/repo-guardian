# Release tags are immutable: a v* tag can be created, and after that it
# can be neither moved nor deleted. A moved tag breaks every consumer
# that verified the old one.
#
# "update" is GitHub's "restrict updates": nobody without bypass may
# change what a matching ref points at, forward or forced, and the
# bypass list is empty. There is no "creation" rule, so releases can
# still be tagged. That this loads says nothing about what GitHub
# enforces; INV-0027 lists the live checks.
control "protect_release_tags" {
  version     = 1
  type        = "branch_ruleset"
  title       = "Release tag ruleset"
  description = "v* tags can be created, and then never moved or deleted"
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
      { type = "update" },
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

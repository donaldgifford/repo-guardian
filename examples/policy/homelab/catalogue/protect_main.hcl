# The default branch takes changes by pull request only, cannot be
# deleted or force-pushed, and nobody bypasses that. bypass_actors = []
# is the bypass rule: declared empty, so an actor added by hand fails
# "matches". Zero approvals because a sole maintainer cannot approve
# their own pull request; an org with reviewers raises the count in a
# protect_main@2.
control "protect_main" {
  version     = 1
  type        = "branch_ruleset"
  title       = "Default branch ruleset"
  description = "The default branch is changed by pull request only, with no bypass"
  name        = "repo-guardian/protect-main"

  ruleset = {
    conditions = {
      ref_name = {
        include = ["~DEFAULT_BRANCH"]
        exclude = []
      }
    }
    rules = [
      { type = "deletion" },
      { type = "non_fast_forward" },
      {
        type = "pull_request"
        parameters = {
          required_approving_review_count   = 0
          dismiss_stale_reviews_on_push     = true
          require_last_push_approval        = false
          require_code_owner_review         = false
          required_review_thread_resolution = true
        }
      },
    ]
    bypass_actors = []
  }

  rule "exists" {
    title     = "The ruleset exists and is active"
    remediate = true
  }

  rule "matches" {
    title     = "The ruleset matches the declaration, bypass list included"
    remediate = true
  }

  remediation {
    apply = "recommend"
  }
}

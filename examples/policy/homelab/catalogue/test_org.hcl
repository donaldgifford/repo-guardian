# Definitions only the test org assigns (orgs/repo-guardian.hcl).

# protect_main@1 with apply = "direct": repo-guardian writes the ruleset.
control "protect_main" {
  version     = 2
  type        = "branch_ruleset"
  title       = "Default branch ruleset"
  description = "The default branch is changed by pull request only, with no bypass; applied directly"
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
    remediate = true
  }

  rule "matches" {
    remediate = true
  }

  remediation {
    apply = "direct"
  }
}

# merge_settings@1 with apply = "direct".
control "merge_settings" {
  version     = 2
  type        = "repo_settings"
  title       = "Merge settings"
  description = "Merged branches are deleted and branches can be updated; applied directly"

  rule "delete-branch-on-merge" {
    kind      = "equals"
    property  = "delete_branch_on_merge"
    value     = true
    remediate = true
  }

  rule "allow-update-branch" {
    kind      = "equals"
    property  = "allow_update_branch"
    value     = true
    remediate = true
  }

  rule "default-branch-main" {
    kind     = "equals"
    title    = "The default branch is main (reported, never renamed)"
    property = "default_branch"
    value    = "main"
  }

  remediation {
    apply = "direct"
  }
}

# labels' other rule kind: a label that must not exist is deleted.
control "retired_labels" {
  version     = 1
  type        = "labels"
  title       = "Retired labels"
  description = "Labels the org no longer uses are gone"

  rule "no-wontfix" {
    kind      = "absent"
    name      = "wontfix"
    remediate = true
  }

  rule "no-invalid" {
    kind      = "absent"
    name      = "invalid"
    remediate = true
  }

  remediation {
    apply = "direct"
  }
}

# file's other rule kind: the file equals the rendered template. A
# workflow file, so the Remediation App needs Workflows write.
control "renovate_workflow" {
  version     = 1
  type        = "file"
  title       = "Renovate workflow"
  description = "The self-hosted Renovate workflow matches the template"
  template    = "renovate-workflow"
  path        = ".github/workflows/renovate.yml"

  rule "exact" {
    remediate = true
  }
}

# Every catalog_info rule kind; the last three are reported only.
control "catalog_info" {
  version     = 1
  type        = "catalog_info"
  title       = "Backstage catalog entry"
  description = "catalog-info.yaml is a Component with its owner and system filled in"
  template    = "catalog-info"

  rule "exists" {
    remediate = true
  }

  rule "kind" {
    title     = "The entity is a Component"
    remediate = true
  }

  rule "system-set" {
    kind  = "field_set"
    title = "spec.system is set"
    field = "spec.system"
  }

  rule "jira-project" {
    kind       = "annotation_set"
    title      = "The Jira project annotation is set"
    annotation = "jira/project-key"
  }

  rule "no-placeholders" {
    kind  = "no_placeholders"
    title = "No TODO placeholders remain"
  }
}

# Needs an org: every rule is not_applicable on a user account. The org
# schema must define Owner, Component and JiraProject, or "defined"
# fails, which is itself worth seeing once.
control "custom_properties" {
  version     = 1
  type        = "custom_properties"
  title       = "Custom properties"
  description = "Repository custom properties match catalog-info.yaml"

  annotation_properties = {
    "jira/project-key" = "JiraProject"
  }

  properties = {
    Owner = {
      pattern = "^[a-z0-9-]+$"
    }
  }

  rule "matches" {
    remediate = true
  }

  rule "value_pattern" {
    title = "Every value matches its pattern"
  }

  rule "defined" {
    title = "The org schema defines every property"
  }

  remediation {
    apply = "direct"
  }
}

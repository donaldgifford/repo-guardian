control "merge_settings" {
  version     = 1
  type        = "repo_settings"
  title       = "Merge settings"
  description = "Merged branches are deleted, branches can be updated, the default branch is main"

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
    apply = "recommend"
  }
}

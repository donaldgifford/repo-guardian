# The labels the release and labeler workflows need: the four semver
# labels release.yml reads, and the five branch-type labels.
control "labels" {
  version     = 1
  type        = "labels"
  title       = "Labels"
  description = "The release and branch-type labels exist"

  rule "major" {
    kind        = "present"
    name        = "major"
    color       = "d73a4a"
    description = "Breaking changes - increment major version (x.0.0)"
    remediate   = true
  }

  rule "minor" {
    kind        = "present"
    name        = "minor"
    color       = "0e8a16"
    description = "New features - increment minor version (0.x.0)"
    remediate   = true
  }

  rule "patch" {
    kind        = "present"
    name        = "patch"
    color       = "fef2c0"
    description = "Bug fixes - increment patch version (0.0.x)"
    remediate   = true
  }

  rule "dont-release" {
    kind        = "present"
    name        = "dont-release"
    color       = "d4c5f9"
    description = "No release needed for this PR"
    remediate   = true
  }

  rule "feature" {
    kind        = "present"
    name        = "feature"
    color       = "a2eeef"
    description = "New feature or enhancement"
    remediate   = true
  }

  rule "fix" {
    kind        = "present"
    name        = "fix"
    color       = "d73a4a"
    description = "Bug fix"
    remediate   = true
  }

  rule "chore" {
    kind        = "present"
    name        = "chore"
    color       = "fef2c0"
    description = "Maintenance, cleanup, refactoring"
    remediate   = true
  }

  rule "docs" {
    kind        = "present"
    name        = "docs"
    color       = "0075ca"
    description = "Documentation only"
    remediate   = true
  }

  rule "bug" {
    kind        = "present"
    name        = "bug"
    color       = "d73a4a"
    description = "Something isn't working"
    remediate   = true
  }

  remediation {
    apply = "direct"
  }
}

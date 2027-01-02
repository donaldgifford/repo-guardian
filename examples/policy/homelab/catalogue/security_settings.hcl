# gh-secure's "dep" check. Its secret scanning, code scanning, private
# vulnerability reporting and immutable release checks have no property
# yet (INV-0027).
control "security_settings" {
  version     = 1
  type        = "repo_settings"
  title       = "Security settings"
  description = "Dependabot alerts are on"

  rule "vulnerability-alerts" {
    kind      = "equals"
    property  = "vulnerability_alerts"
    value     = true
    remediate = true
  }

  remediation {
    apply = "recommend"
  }
}

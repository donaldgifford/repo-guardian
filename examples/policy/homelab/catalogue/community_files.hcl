# Checked, not written: a security policy and a licence are a person's
# decision, so neither rule is remediable and neither needs a template.
control "security_policy" {
  version     = 1
  type        = "file"
  title       = "Security policy"
  description = "SECURITY.md says how to report a vulnerability"
  path        = "SECURITY.md"

  rule "exists" {}
}

control "license" {
  version     = 1
  type        = "file"
  title       = "Licence"
  description = "The repository carries a LICENSE file"
  path        = "LICENSE"

  rule "exists" {}
}

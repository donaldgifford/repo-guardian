# Design Documents

This directory contains detailed design documents for feature implementation.

## What are Design Documents?

Design documents describe **how a feature or system will be built**. Each design
document includes:

- **Overview**: What is being designed and why
- **Goals and Non-Goals**: Scope boundaries
- **Detailed Design**: Architecture, APIs, data models
- **Testing Strategy**: How the design will be validated
- **Migration Plan**: How to roll out the changes

## Creating a New Design Document

```bash
docz create design "Your Design Title"
```

## Design Status

- **Draft**: Initial draft, still being written
- **In Review**: Ready for review and feedback
- **Approved**: Approved and ready for implementation
- **Implemented**: Design has been fully implemented
- **Abandoned**: Design was not pursued

<!-- BEGIN DOCZ AUTO-GENERATED -->
## All Design

<!-- markdownlint-capture -->
<!-- markdownlint-disable MD013 -->
| ID | Title | Status | Date | Author | Link |
| --- | --- | --- | --- | --- | --- |
| DESIGN-0001 | Custom Properties from Backstage | Approved | 2026-03-01 | Donald Gifford | [0001-custom-properties-from-backstage.md](0001-custom-properties-from-backstage.md) |
| DESIGN-0002 | GitHub API Rate Limit Handling | Implemented | 2026-03-01 | Donald Gifford | [0002-github-api-rate-limit-handling.md](0002-github-api-rate-limit-handling.md) |
| DESIGN-0003 | Tailscale Integration Research | Superseded | 2026-03-01 | Donald Gifford | [0003-tailscale-integration-research.md](0003-tailscale-integration-research.md) |
| DESIGN-0004 | GitHub Webhook IP Allowlist Middleware | Superseded | 2026-03-14 | Donald Gifford | [0004-github-webhook-ip-allowlist-middleware.md](0004-github-webhook-ip-allowlist-middleware.md) |
| DESIGN-0005 | Helm Chart for repo-guardian | Implemented | 2026-03-14 | Donald Gifford | [0005-helm-chart-for-repo-guardian.md](0005-helm-chart-for-repo-guardian.md) |
| DESIGN-0006 | HCL Policy Configuration and Rule Engine | Implemented | 2026-03-15 | Donald Gifford | [0006-hcl-policy-configuration-and-rule-engine.md](0006-hcl-policy-configuration-and-rule-engine.md) |
| DESIGN-0007 | Reconciler Interface and Push Event Handler | Implemented | 2026-03-15 | Donald Gifford | [0007-reconciler-interface-and-push-event-handler.md](0007-reconciler-interface-and-push-event-handler.md) |
| DESIGN-0008 | Additional Rule Types and Ignore Lists | Implemented | 2026-03-15 | Donald Gifford | [0008-additional-rule-types-and-ignore-lists.md](0008-additional-rule-types-and-ignore-lists.md) |
| DESIGN-0009 | Distributed Renovate via Per-Repo GitHub Actions | Approved | 2026-03-15 | Donald Gifford | [0009-distributed-renovate-via-per-repo-github-actions.md](0009-distributed-renovate-via-per-repo-github-actions.md) |
| DESIGN-0010 | Per-org rule scoping and observability | Implemented | 2026-04-25 | Donald Gifford | [0010-per-org-rule-scoping-and-observability.md](0010-per-org-rule-scoping-and-observability.md) |
| DESIGN-0011 | Publish Helm chart via OCI registry | Implemented | 2026-05-02 | Donald Gifford | [0011-publish-helm-chart-via-oci-registry.md](0011-publish-helm-chart-via-oci-registry.md) |
| DESIGN-0012 | Persistent reconcile state and multi-replica coordination | Implemented | 2026-05-02 | Donald Gifford | [0012-persistent-reconcile-state-and-multi-replica-coordination.md](0012-persistent-reconcile-state-and-multi-replica-coordination.md) |
| DESIGN-0013 | Customizable PR templates and extensible template ConfigMap | Implemented | 2026-05-03 | Donald Gifford | [0013-customizable-pr-templates-and-extensible-template-configmap.md](0013-customizable-pr-templates-and-extensible-template-configmap.md) |
| DESIGN-0014 | Remove legacy engine path and deprecated overlays | Implemented | 2026-05-28 | Donald Gifford | [0014-remove-legacy-engine-path-and-deprecated-overlays.md](0014-remove-legacy-engine-path-and-deprecated-overlays.md) |
| DESIGN-0015 | Per-installation Valkey queue partitioning | Draft | 2026-06-22 | Donald Gifford | [0015-per-installation-valkey-queue-partitioning.md](0015-per-installation-valkey-queue-partitioning.md) |
| DESIGN-0016 | Separate Postgres read and write endpoints | Draft | 2026-06-22 | Donald Gifford | [0016-separate-postgres-read-and-write-endpoints.md](0016-separate-postgres-read-and-write-endpoints.md) |
| DESIGN-0017 | Stale-sweep cutover and repository discovery | Approved | 2026-06-22 | Donald Gifford | [0017-stale-sweep-cutover-and-repository-discovery.md](0017-stale-sweep-cutover-and-repository-discovery.md) |
| DESIGN-0018 | Deprecate memory backend | Approved | 2026-06-22 | Donald Gifford | [0018-deprecate-memory-backend.md](0018-deprecate-memory-backend.md) |
| DESIGN-0019 | Configurable annotation-sourced custom properties | Implemented | 2026-07-19 | Donald Gifford | [0019-configurable-annotation-sourced-custom-properties.md](0019-configurable-annotation-sourced-custom-properties.md) |
| DESIGN-0020 | Absent check mode and conditional file rules | Implemented | 2026-07-23 | Donald Gifford | [0020-absent-check-mode-and-conditional-file-rules.md](0020-absent-check-mode-and-conditional-file-rules.md) |
| DESIGN-0021 | Delayed-requeue job contract and rate-limit consolidation | Implemented | 2026-07-26 | Donald Gifford | [0021-delayed-requeue-job-contract-and-rate-limit-consolidation.md](0021-delayed-requeue-job-contract-and-rate-limit-consolidation.md) |
| DESIGN-0022 | Compliance posture state, dashboard suite, and OTEL-first observability | Implemented | 2026-08-02 | Donald Gifford | [0022-compliance-posture-state-dashboard-suite-and-otel-first.md](0022-compliance-posture-state-dashboard-suite-and-otel-first.md) |
| DESIGN-0023 | Operator-owned ingress: remove the Tailscale sidecar and IP-allowlist middleware | Implemented | 2026-08-15 | Donald Gifford | [0023-operator-owned-ingress-remove-the-tailscale-sidecar-and-ip.md](0023-operator-owned-ingress-remove-the-tailscale-sidecar-and-ip.md) |
| DESIGN-0025 | v2 findings model and v1 data migration | Superseded | 2026-09-24 | Donald Gifford | [0025-v2-findings-model-and-v1-data-migration.md](0025-v2-findings-model-and-v1-data-migration.md) |
| DESIGN-0026 | v2 Temporal control plane and role split | Implemented | 2026-09-24 | Donald Gifford | [0026-v2-temporal-control-plane-and-role-split.md](0026-v2-temporal-control-plane-and-role-split.md) |
| DESIGN-0027 | v2 read-only API, business UI, and status page | Implemented | 2026-09-24 | Donald Gifford | [0027-v2-read-only-api-business-ui-and-status-page.md](0027-v2-read-only-api-business-ui-and-status-page.md) |
| DESIGN-0028 | Temporal client auth: OIDC over mTLS with OpenBao-issued certificates, and KEDA scaling from server metrics | Draft | 2026-10-01 | Donald Gifford | [0028-temporal-client-auth-oidc-over-mtls-with-openbao-issued.md](0028-temporal-client-auth-oidc-over-mtls-with-openbao-issued.md) |
| DESIGN-0029 | Controls and policies: opinionated compliance with separate evaluation and remediation | Implemented | 2026-10-02 | Donald Gifford | [0029-controls-and-policies-opinionated-compliance-with-separate.md](0029-controls-and-policies-opinionated-compliance-with-separate.md) |
| DESIGN-0030 | Policy model: enterprise and org policies and control assignment | Implemented | 2026-10-02 | Donald Gifford | [0030-policy-model-enterprise-and-org-policies-and-control-assignment.md](0030-policy-model-enterprise-and-org-policies-and-control-assignment.md) |
| DESIGN-0031 | Control framework: controls, control rules and file controls | Implemented | 2026-10-02 | Donald Gifford | [0031-control-framework-controls-control-rules-and-file-controls.md](0031-control-framework-controls-control-rules-and-file-controls.md) |
| DESIGN-0032 | Evaluation and remediation workflows: change-driven remediation with per-control PRs | Implemented | 2026-10-02 | Donald Gifford | [0032-evaluation-and-remediation-workflows-change-driven-remediation.md](0032-evaluation-and-remediation-workflows-change-driven-remediation.md) |
| DESIGN-0033 | fwsync as inspiration: shared HCL concepts and whether to reuse it | Draft | 2026-10-02 | Donald Gifford | [0033-fwsync-as-inspiration-shared-hcl-concepts-and-whether-to-reuse.md](0033-fwsync-as-inspiration-shared-hcl-concepts-and-whether-to-reuse.md) |
| DESIGN-0034 | CODEOWNERS ownership control | Draft | 2026-10-04 | Donald Gifford | [0034-codeowners-ownership-control.md](0034-codeowners-ownership-control.md) |
| DESIGN-0035 | rgctl: a standalone CLI to inspect v1 policy and find or close repo-guardian pull requests | Implemented | 2026-10-05 | Donald Gifford | [0035-rgctl-a-standalone-cli-to-inspect-v1-policy-and-find-or-close.md](0035-rgctl-a-standalone-cli-to-inspect-v1-policy-and-find-or-close.md) |
| DESIGN-0036 | Frontend design cleanup and refresh for the v2 UI | Implemented | 2026-10-15 | Donald Gifford | [0036-frontend-design-cleanup-and-refresh-for-the-v2-ui.md](0036-frontend-design-cleanup-and-refresh-for-the-v2-ui.md) |
| DESIGN-0037 | Controls UI: org tree, findings, fleet panels and status changelog | Implemented | 2026-10-18 | Donald Gifford | [0037-controls-ui-org-tree-findings-fleet-panels-and-status-changelog.md](0037-controls-ui-org-tree-findings-fleet-panels-and-status-changelog.md) |
| DESIGN-0038 | v2.0.0 GA cutover and identity-provider portability | In Review | 2026-10-24 | Donald Gifford | [0038-v200-ga-cutover-and-identity-provider-portability.md](0038-v200-ga-cutover-and-identity-provider-portability.md) |
| DESIGN-0039 | Adopting @donaldgifford/design-system in the UI | Implemented | 2026-11-16 | Donald Gifford | [0039-adopting-donaldgifforddesign-system-in-the-ui.md](0039-adopting-donaldgifforddesign-system-in-the-ui.md) |
| DESIGN-0040 | Live conformance suite in the test org and a published compatibility matrix | Draft | 2027-01-02 | Donald Gifford | [0040-live-conformance-suite-in-the-test-org-and-a-published.md](0040-live-conformance-suite-in-the-test-org-and-a-published.md) |
<!-- markdownlint-restore -->
<!-- END DOCZ AUTO-GENERATED -->

# Implementation Plans

This directory contains implementation plans with concrete tasks and milestones.

## What are Implementation Plans?

Implementation plans describe **the concrete steps to build a feature or system**.
Each plan includes:

- **Objective**: What is being implemented and which RFC/design it implements
- **Scope**: What is in and out of scope
- **Implementation Steps**: Ordered tasks with checkboxes
- **File Changes**: Key files that will be created or modified
- **Testing Plan**: How the implementation will be validated

## Creating a New Implementation Plan

```bash
docz create impl "Your Implementation Title"
```

## Implementation Status

- **Draft**: Plan is being written
- **In Progress**: Implementation is underway
- **Completed**: Implementation is finished
- **Paused**: Work is temporarily stopped
- **Cancelled**: Plan was abandoned

<!-- BEGIN DOCZ AUTO-GENERATED -->
## All Implementation Plans

<!-- markdownlint-capture -->
<!-- markdownlint-disable MD013 -->
| ID | Title | Status | Date | Author | Link |
| --- | --- | --- | --- | --- | --- |
| IMPL-0001 | Repo Guardian Implementation Plan | Completed | 2026-02-06 | Donald Gifford | [0001-repo-guardian-implementation-plan.md](0001-repo-guardian-implementation-plan.md) |
| IMPL-0002 | Custom Properties Implementation Plan | Completed | 2026-03-01 | Donald Gifford | [0002-custom-properties-implementation-plan.md](0002-custom-properties-implementation-plan.md) |
| IMPL-0003 | GitHub Webhook IP Allowlist Middleware | Completed | 2026-03-14 | Donald Gifford | [0003-github-webhook-ip-allowlist-middleware.md](0003-github-webhook-ip-allowlist-middleware.md) |
| IMPL-0004 | Helm Chart for repo-guardian | Completed | 2026-03-14 | Donald Gifford | [0004-helm-chart-for-repo-guardian.md](0004-helm-chart-for-repo-guardian.md) |
| IMPL-0005 | HCL Policy Configuration and Rule Engine | Completed | 2026-03-15 | Donald Gifford | [0005-hcl-policy-configuration-and-rule-engine.md](0005-hcl-policy-configuration-and-rule-engine.md) |
| IMPL-0006 | Reconciler Interface and Push Event Handler | Completed | 2026-03-15 | Donald Gifford | [0006-reconciler-interface-and-push-event-handler.md](0006-reconciler-interface-and-push-event-handler.md) |
| IMPL-0007 | Additional Rule Types and Ignore Lists | Completed | 2026-03-15 | Donald Gifford | [0007-additional-rule-types-and-ignore-lists.md](0007-additional-rule-types-and-ignore-lists.md) |
| IMPL-0008 | Distributed Renovate via Per-Repo GitHub Actions | Completed | 2026-03-15 | Donald Gifford | [0008-distributed-renovate-via-per-repo-github-actions.md](0008-distributed-renovate-via-per-repo-github-actions.md) |
| IMPL-0009 | Per-org rule scoping and observability | Completed | 2026-04-25 | Donald Gifford | [0009-per-org-rule-scoping-and-observability.md](0009-per-org-rule-scoping-and-observability.md) |
| IMPL-0010 | Publish Helm chart via OCI registry | Completed | 2026-05-02 | Donald Gifford | [0010-publish-helm-chart-via-oci-registry.md](0010-publish-helm-chart-via-oci-registry.md) |
| IMPL-0011 | Persistent reconcile state and multi-replica coordination | Implemented | 2026-05-03 | Donald Gifford | [0011-persistent-reconcile-state-and-multi-replica-coordination.md](0011-persistent-reconcile-state-and-multi-replica-coordination.md) |
| IMPL-0012 | Customizable PR templates and extensible template ConfigMap | Completed | 2026-05-03 | Donald Gifford | [0012-customizable-pr-templates-and-extensible-template-configmap.md](0012-customizable-pr-templates-and-extensible-template-configmap.md) |
| IMPL-0013 | Reconcile open PRs when file rules become satisfied | Implemented | 2026-05-28 | Donald Gifford | [0013-reconcile-open-prs-when-file-rules-become-satisfied.md](0013-reconcile-open-prs-when-file-rules-become-satisfied.md) |
| IMPL-0014 | Remove legacy engine path and deprecated overlays | Implemented | 2026-05-30 | Donald Gifford | [0014-remove-legacy-engine-path-and-deprecated-overlays.md](0014-remove-legacy-engine-path-and-deprecated-overlays.md) |
| IMPL-0015 | Stale-sweep cutover and repository discovery | In Progress | 2026-06-23 | Donald Gifford | [0015-stale-sweep-cutover-and-repository-discovery.md](0015-stale-sweep-cutover-and-repository-discovery.md) |
| IMPL-0016 | Deprecate memory backend | Completed | 2026-06-23 | Donald Gifford | [0016-deprecate-memory-backend.md](0016-deprecate-memory-backend.md) |
| IMPL-0017 | Configurable annotation-sourced custom properties | Completed | 2026-07-20 | Donald Gifford | [0017-configurable-annotation-sourced-custom-properties.md](0017-configurable-annotation-sourced-custom-properties.md) |
| IMPL-0018 | Fix silently ignored operator config | Completed | 2026-07-20 | Donald Gifford | [0018-fix-silently-ignored-operator-config.md](0018-fix-silently-ignored-operator-config.md) |
| IMPL-0019 | Absent check mode and conditional file rules | Completed | 2026-07-23 | Donald Gifford | [0019-absent-check-mode-and-conditional-file-rules.md](0019-absent-check-mode-and-conditional-file-rules.md) |
| IMPL-0020 | Pre-IMPL-0019 high-severity fixes (INV-0011 Group A High) | Completed | 2026-07-23 | Donald Gifford | [0020-pre-impl-0019-high-severity-fixes-inv-0011-group-a-high.md](0020-pre-impl-0019-high-severity-fixes-inv-0011-group-a-high.md) |
| IMPL-0021 | Post-IMPL-0019 hardening and structural cleanup (INV-0011 Group A Medium + Group B) | Completed | 2026-07-23 | Donald Gifford | [0021-post-impl-0019-hardening-and-structural-cleanup-inv-0011-group.md](0021-post-impl-0019-hardening-and-structural-cleanup-inv-0011-group.md) |
| IMPL-0022 | Delayed-requeue job contract and rate-limit consolidation | Completed | 2026-08-02 | Donald Gifford | [0022-delayed-requeue-job-contract-and-rate-limit-consolidation.md](0022-delayed-requeue-job-contract-and-rate-limit-consolidation.md) |
| IMPL-0023 | Compliance posture state, dashboard suite, and OTEL-first observability | Completed | 2026-08-02 | Donald Gifford | [0023-compliance-posture-state-dashboard-suite-and-otel-first.md](0023-compliance-posture-state-dashboard-suite-and-otel-first.md) |
| IMPL-0024 | Operator-owned ingress: remove the Tailscale sidecar and IP-allowlist middleware | Completed | 2026-08-15 | Donald Gifford | [0024-operator-owned-ingress-remove-the-tailscale-sidecar-and-ip.md](0024-operator-owned-ingress-remove-the-tailscale-sidecar-and-ip.md) |
| IMPL-0025 | v2: findings model, Temporal control plane, read-only API and UI | Completed | 2026-09-25 | Donald Gifford | [0025-v2-findings-model-temporal-control-plane-read-only-api-and-ui.md](0025-v2-findings-model-temporal-control-plane-read-only-api-and-ui.md) |
| IMPL-0026 | Temporal client auth: credential reload and OpenBao-issued certificates | Draft | 2026-10-01 | Donald Gifford | [0026-temporal-client-auth-credential-reload-keda-prometheus-trigger.md](0026-temporal-client-auth-credential-reload-keda-prometheus-trigger.md) |
| IMPL-0027 | rgctl: standalone CLI in tools/rgctl to inspect v1 policy and find or close repo-guardian PRs | Completed | 2026-10-05 | Donald Gifford | [0027-rgctl-standalone-cli-in-toolsrgctl-to-inspect-v1-policy-and.md](0027-rgctl-standalone-cli-in-toolsrgctl-to-inspect-v1-policy-and.md) |
| IMPL-0028 | Controls foundations: v1 runtime removal, client split, two Apps, two queues and the fresh schema | Completed | 2026-10-07 | Donald Gifford | [0028-controls-foundations-v1-runtime-removal-client-split-two-apps.md](0028-controls-foundations-v1-runtime-removal-client-split-two-apps.md) |
| IMPL-0029 | Controls evaluation: policy model, control framework and evaluation workflow | Completed | 2026-10-07 | Donald Gifford | [0029-controls-evaluation-policy-model-control-framework-and.md](0029-controls-evaluation-policy-model-control-framework-and.md) |
| IMPL-0030 | Controls remediation: per-control PRs, remediation workflow and the v2.0.0 fresh install | Completed | 2026-10-07 | Donald Gifford | [0030-controls-remediation-per-control-prs-remediation-workflow-and.md](0030-controls-remediation-per-control-prs-remediation-workflow-and.md) |
| IMPL-0031 | Frontend design refresh for the v2 UI | Completed | 2026-10-16 | Donald Gifford | [0031-frontend-design-refresh-for-the-v2-ui.md](0031-frontend-design-refresh-for-the-v2-ui.md) |
| IMPL-0032 | Controls UI: findings, org tree, fleet panels, changelog and rc.11 fixes | Completed | 2026-10-18 | Donald Gifford | [0032-controls-ui-findings-org-tree-fleet-panels-changelog-and-rc11.md](0032-controls-ui-findings-org-tree-fleet-panels-changelog-and-rc11.md) |
| IMPL-0033 | Identity-provider portability for the API and UI (DESIGN-0038 Part B) | Draft | 2026-10-25 | Donald Gifford | [0033-identity-provider-portability-for-the-api-and-ui-design-0038.md](0033-identity-provider-portability-for-the-api-and-ui-design-0038.md) |
| IMPL-0034 | v2.0.0 GA cutover with security tier 1 (DESIGN-0038 Part A) | In Progress | 2026-10-25 | Donald Gifford | [0034-v200-ga-cutover-with-security-tier-1-design-0038-part-a.md](0034-v200-ga-cutover-with-security-tier-1-design-0038-part-a.md) |
| IMPL-0035 | Public docs site on Astro Starlight (DESIGN-0038 Part C) | Draft | 2026-10-25 | Donald Gifford | [0035-public-docs-site-on-astro-starlight-design-0038-part-c.md](0035-public-docs-site-on-astro-starlight-design-0038-part-c.md) |
| IMPL-0036 | Supply-chain hardening (DESIGN-0038 Part D tiers 2-3) | Draft | 2026-10-25 | Donald Gifford | [0036-supply-chain-hardening-design-0038-part-d-tiers-2-3.md](0036-supply-chain-hardening-design-0038-part-d-tiers-2-3.md) |
| IMPL-0037 | Adopt @donaldgifford/design-system in the UI (DESIGN-0039) | Completed | 2026-11-17 | Donald Gifford | [0037-adopt-donaldgifforddesign-system-in-the-ui-design-0039.md](0037-adopt-donaldgifforddesign-system-in-the-ui-design-0039.md) |
| IMPL-0038 | External Postgres setup Job for the chart (RDS roles without hand-run SQL) | Completed | 2026-12-03 | Donald Gifford | [0038-external-postgres-setup-job-for-the-chart-rds-roles-without.md](0038-external-postgres-setup-job-for-the-chart-rds-roles-without.md) |
| IMPL-0039 | Upgrade design-system to 0.7.0 from npmjs (INV-0026) | Completed | 2026-12-31 | Donald Gifford | [0039-upgrade-design-system-to-070-from-npmjs-inv-0026.md](0039-upgrade-design-system-to-070-from-npmjs-inv-0026.md) |
<!-- markdownlint-restore -->
<!-- END DOCZ AUTO-GENERATED -->

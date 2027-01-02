# Investigations

Time-boxed research spikes and validation experiments. Use an investigation
doc to answer a specific question before committing to a design or
implementation — e.g. proving a library can handle a requirement, reproducing
a bug, or validating a performance assumption.

Design docs, plans, and implementation docs can reference investigations by ID
(e.g. `INV-0001`) to document how open questions were resolved.

<!-- BEGIN DOCZ AUTO-GENERATED -->
## All Investigations

<!-- markdownlint-capture -->
<!-- markdownlint-disable MD013 -->
| ID | Title | Status | Date | Author | Link |
| --- | --- | --- | --- | --- | --- |
| INV-0001 | Tailscale Funnel for Webhook Testing | Concluded | 2026-03-14 | Donald Gifford | [0001-tailscale-funnel-for-webhook-testing.md](0001-tailscale-funnel-for-webhook-testing.md) |
| INV-0002 | Multi-org and Forgejo support for repo-guardian | Open | 2026-04-25 | Donald Gifford | [0002-multi-org-and-forgejo-support-for-repo-guardian.md](0002-multi-org-and-forgejo-support-for-repo-guardian.md) |
| INV-0003 | Pre-existing branch 422 on subsequent reconciles | Resolved | 2026-05-02 | Donald Gifford | [0003-pre-existing-branch-422-on-subsequent-reconciles.md](0003-pre-existing-branch-422-on-subsequent-reconciles.md) |
| INV-0004 | Forge interface and package refactor for Forgejo backend | Resolved | 2026-05-03 | Donald Gifford | [0004-forge-interface-and-package-refactor-for-forgejo-backend.md](0004-forge-interface-and-package-refactor-for-forgejo-backend.md) |
| INV-0005 | Stale PRs when file rules become satisfied on main | Open | 2026-05-26 | Donald Gifford | [0005-stale-prs-when-file-rules-become-satisfied-on-main.md](0005-stale-prs-when-file-rules-become-satisfied-on-main.md) |
| INV-0006 | Per-org GitHub App credentials | Deferred | 2026-05-26 | Donald Gifford | [0006-per-org-github-app-credentials.md](0006-per-org-github-app-credentials.md) |
| INV-0007 | GitLab provider backend support | Open | 2026-05-29 | Donald Gifford | [0007-gitlab-forge-backend-support.md](0007-gitlab-forge-backend-support.md) |
| INV-0008 | Annotation-sourced custom properties should be configurable, not hardcoded | Resolved | 2026-07-19 | Donald Gifford | [0008-annotation-sourced-custom-properties-should-be-configurable-not.md](0008-annotation-sourced-custom-properties-should-be-configurable-not.md) |
| INV-0009 | Read-only status API and web UI options | Open | 2026-07-19 | Donald Gifford | [0009-read-only-status-api-and-web-ui-options.md](0009-read-only-status-api-and-web-ui-options.md) |
| INV-0010 | Silently ignored operator config: auto_close_pr HCL attribute and cross-mode existingSecret | Resolved | 2026-07-20 | Donald Gifford | [0010-silently-ignored-operator-config-autoclosepr-hcl-attribute-and.md](0010-silently-ignored-operator-config-autoclosepr-hcl-attribute-and.md) |
| INV-0011 | Tech debt cleanup inventory post IMPL-0019 | Open | 2026-07-23 | Donald Gifford | [0011-tech-debt-cleanup-inventory-post-impl-0019.md](0011-tech-debt-cleanup-inventory-post-impl-0019.md) |
| INV-0012 | Inert BudgetTracker and untrustworthy alert pack | Concluded | 2026-07-25 | Donald Gifford | [0012-inert-budgettracker-and-untrustworthy-alert-pack.md](0012-inert-budgettracker-and-untrustworthy-alert-pack.md) |
| INV-0013 | State-vs-event metrics, dashboard suite, and system observability | Concluded | 2026-08-01 | Donald Gifford | [0013-state-vs-event-metrics-dashboard-suite-and-system-observability.md](0013-state-vs-event-metrics-dashboard-suite-and-system-observability.md) |
| INV-0014 | Orphan cleanup deletes files the default branch legitimately owns | Concluded | 2026-08-03 | Donald Gifford | [0014-orphan-cleanup-deletes-files-the-default-branch-legitimately.md](0014-orphan-cleanup-deletes-files-the-default-branch-legitimately.md) |
| INV-0016 | Retire the baked Tailscale sidecar for operator-managed ingress | Concluded | 2026-08-14 | Donald Gifford | [0016-retire-the-baked-tailscale-sidecar-for-operator-managed-ingress.md](0016-retire-the-baked-tailscale-sidecar-for-operator-managed-ingress.md) |
| INV-0018 | repo-guardian v2: role split, business state, and a platform UI | Open | 2026-09-23 | Donald Gifford | [0018-repo-guardian-v2-role-split-business-state-and-a-platform-ui.md](0018-repo-guardian-v2-role-split-business-state-and-a-platform-ui.md) |
| INV-0019 | Temporal as the repo-guardian control plane | Open | 2026-09-23 | Donald Gifford | [0019-temporal-as-the-repo-guardian-control-plane.md](0019-temporal-as-the-repo-guardian-control-plane.md) |
| INV-0020 | KEDA worker autoscaling cannot authenticate to Temporal | Open | 2026-10-01 | Donald Gifford | [0020-keda-worker-autoscaling-cannot-authenticate-to-temporal.md](0020-keda-worker-autoscaling-cannot-authenticate-to-temporal.md) |
| INV-0021 | Controls model assumptions A1 to A23 against the v2 code | Concluded | 2026-10-04 | Donald Gifford | [0021-controls-model-assumptions-a1-to-a23-against-the-v2-code.md](0021-controls-model-assumptions-a1-to-a23-against-the-v2-code.md) |
| INV-0022 | Controls designs against the v2 code, GitHub and Temporal | Concluded | 2026-10-06 | Donald Gifford | [0022-controls-designs-against-the-v2-code-github-and-temporal.md](0022-controls-designs-against-the-v2-code-github-and-temporal.md) |
| INV-0023 | rc.11 follow-ups: rule-status badges, repository page and release verification | Concluded | 2026-10-18 | Donald Gifford | [0023-rc11-follow-ups-rule-status-badges-repository-page-and-release.md](0023-rc11-follow-ups-rule-status-badges-repository-page-and-release.md) |
| INV-0024 | Icon set for the UI | Concluded | 2026-10-21 | Donald Gifford | [0024-icon-set-for-the-ui.md](0024-icon-set-for-the-ui.md) |
| INV-0025 | Migrating the UI to the shared @donaldgifford/design-system package | Concluded | 2026-11-16 | Donald Gifford | [0025-migrating-the-ui-to-the-shared-donaldgifforddesign-system.md](0025-migrating-the-ui-to-the-shared-donaldgifforddesign-system.md) |
| INV-0026 | Upgrade design-system from 0.3.2 to 0.7.0 and move to npmjs | Concluded | 2026-12-31 | Donald Gifford | [0026-upgrade-design-system-from-032-to-070-and-move-to-npmjs.md](0026-upgrade-design-system-from-032-to-070-and-move-to-npmjs.md) |
| INV-0027 | Candidate controls for repository setup, security settings and backlog age | Open | 2027-01-02 | Donald Gifford | [0027-candidate-controls-for-repository-setup-security-settings-and.md](0027-candidate-controls-for-repository-setup-security-settings-and.md) |
<!-- markdownlint-restore -->
<!-- END DOCZ AUTO-GENERATED -->
<!-- BEGIN DOCZ AUTO-GENERATED -->
<!-- END DOCZ AUTO-GENERATED -->

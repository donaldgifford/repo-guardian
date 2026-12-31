import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import type { Schemas } from "../api/client";
import { pageItems, useEvaluate, useEvaluateUnsupported, useRemediationEnabled, useRepositories, useRepository, useRepositoryControls, useRepositoryEvaluations, useRepositoryEvents, useUIConfig } from "../api/queries";
import { HoldBadge, RemediationBadge, RuleStatusBadge, StatusBadge } from "../components/badges";
import { InlineLoading } from "@donaldgifford/design-system/blocks/inline-state";
import { ExportButton } from "@donaldgifford/design-system/blocks/export-button";
import { NOT_ENABLED } from "../components/GatedPanel";
import { LoadMore } from "@donaldgifford/design-system/blocks/load-more";
import { useCrumbLabel } from "../components/page/Breadcrumbs";
import { PageHeader } from "../components/page/PageHeader";
import { BucketBadge, DecisionBadge, EvidenceText, ExternalLink } from "../components/posture";
import { Time } from "@donaldgifford/design-system/blocks/time";
import { Badge } from "@donaldgifford/design-system/components/badge";
import { Button } from "@donaldgifford/design-system/components/button";
import { Panel } from "../components/Panel";
import { DataTable, type DataTableColumn } from "@donaldgifford/design-system/blocks/data-table";
import { DetailsGrid } from "@donaldgifford/design-system/blocks/details-grid";
import { SearchTabs } from "../components/SearchTabs";
import type { CsvColumns } from "@donaldgifford/design-system/lib/csv";
import { useDebounced } from "../lib/hooks";
import { humanize } from "../lib/format";
import { holdSentence } from "../lib/holds";
import { patchSearch } from "../lib/search";
import { remediationOf } from "./findings/drawer";
import { StepsJournal } from "./remediations/drawer";
import { openSearch } from "./remediations/model";

// RepositoriesSearch is the list's filter, kept in the URL.
export interface RepositoriesSearch {
  org?: string;
  q?: string;
  policy_state?: string;
}

const policyStates = ["managed", "unmanaged", "excluded", "parked"] as const;

export function parseRepositoriesSearch(s: Record<string, unknown>): RepositoriesSearch {
  const str = (v: unknown) => (typeof v === "string" && v !== "" ? v : undefined);
  const out: RepositoriesSearch = {};
  const org = str(s.org);
  const q = str(s.q);
  const state = str(s.policy_state);
  if (org) out.org = org;
  if (q) out.q = q;
  if (state) out.policy_state = state;
  return out;
}

const listRoute = getRouteApi("/app/repositories");

// RepositoriesView lists the caller's repositories, filtered by org,
// name and policy state.
export function RepositoriesView() {
  const search = listRoute.useSearch();
  const navigate = useNavigate();
  const [q, setQ] = useState(search.q ?? "");
  const settled = useDebounced(q, 250);
  const { q: _urlQ, ...rest } = search;
  const repos = useRepositories(settled ? { ...rest, q: settled } : rest);
  const items = pageItems(repos.data);
  const setFilter = (patch: Record<string, string | undefined>) => void navigate({ to: ".", search: (prev: RepositoriesSearch) => patchSearch(prev, patch) });
  return (
    <>
      <PageHeader
        title="Repositories"
        description={
          <>
            {search.org ? `In ${search.org} · ` : ""}
            <code>GET /repositories</code>
          </>
        }
        actions={
          <>
            <input
              aria-label="Search repositories"
              placeholder="Search by name"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onBlur={() => setFilter({ q: q || undefined })}
              className="h-7 rounded-lg border border-border bg-card px-2.5 text-xs"
            />
            <select
              aria-label="Policy state"
              value={search.policy_state ?? ""}
              onChange={(e) => setFilter({ policy_state: e.target.value || undefined })}
              className="h-7 rounded-lg border border-border bg-card px-2 text-xs"
            >
              <option value="">any policy state</option>
              {policyStates.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </>
        }
      />
      <Panel title="Repositories" bodyClassName="p-0" right={<ExportButton name="repositories" filename="repo-guardian-repositories" filter={{ ...rest, q: settled }} columns={repositoriesCsv} rows={items} />}>
        {items ? (
          <>
            <DataTable manual bare columns={repositoryColumns} data={items} getRowId={(r) => String(r.id)} empty="No repository matches." label="Repositories" />
            <LoadMore loaded={items.length} hasMore={repos.hasNextPage} loading={repos.isFetchingNextPage} onMore={() => void repos.fetchNextPage()} noun="repositories" />
          </>
        ) : (
          <InlineLoading />
        )}
      </Panel>
    </>
  );
}

function policyStateBadge(r: Schemas["Repository"]) {
  if (!r.active) return <Badge variant="warning">parked</Badge>;
  return <Badge variant={r.policy_state === "managed" ? "success" : "muted"}>{r.policy_state ?? "unresolved"}</Badge>;
}

const repositoriesCsv: CsvColumns<Schemas["Repository"]> = {
  head: ["org", "repository", "active", "park_reason", "policy_state", "last_evaluated_at"],
  row: (r) => [r.org, r.name, r.active, r.park_reason ?? "", r.policy_state ?? "", r.last_evaluated_at ?? ""],
};

const repositoryColumns: DataTableColumn<Schemas["Repository"]>[] = [
  {
    id: "name",
    header: "Repository",
    cell: ({ row: { original: r } }) => (
      <Link to="/repositories/$id" params={{ id: String(r.id) }} className="font-mono font-medium hover:text-primary">
        {r.org}/{r.name}
      </Link>
    ),
  },
  { id: "state", header: "Policy", cell: ({ row }) => policyStateBadge(row.original) },
  { id: "evaluated", header: "Last evaluated", cell: ({ row: { original: r } }) => (r.last_evaluated_at ? <Time iso={r.last_evaluated_at} style="relative" /> : <span className="text-muted-foreground">never</span>), meta: { hideBelow: "md" } },
];

const route = getRouteApi("/app/repositories/$id");

type Tab = "controls" | "evaluations" | "events";

const tabs = [
  { value: "controls", label: "Controls" },
  { value: "evaluations", label: "Evaluation log" },
  { value: "events", label: "Events" },
] as const;

// RepositoryView is one repository: its facts, its controls with rule
// results and evidence, its evaluation log and its events.
export function RepositoryView() {
  const { id } = route.useParams();
  const { tab } = route.useSearch();
  const repoId = Number(id);
  const detail = useRepository(repoId);
  const config = useUIConfig();
  const named = detail.data?.repository;
  useCrumbLabel(id, named ? `${named.org}/${named.name}` : undefined);
  if (!detail.data) {
    return <InlineLoading className="p-0" />;
  }
  const r = detail.data.repository;
  const href = config.data ? `https://${config.data.github_host}/${r.org}/${r.name}` : undefined;
  const current: Tab = tab ?? "controls";
  return (
    <>
      <PageHeader
        title={`${r.org}/${r.name}`}
        meta={policyStateBadge(r)}
        description={
          <>
            evaluated {r.last_evaluated_at ? <Time iso={r.last_evaluated_at} style="relative" /> : "never"} · <code>GET /repositories/{r.id}</code>
          </>
        }
        actions={
          <>
            {r.active ? <EvaluateButton id={r.id} /> : null}
            {href ? <ExternalLink href={href}>Open on GitHub</ExternalLink> : null}
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <SearchTabs param="tab" defaultValue="controls" options={tabs} label="Repository sections" />
          {current === "controls" ? <Controls id={repoId} /> : current === "evaluations" ? <Evaluations id={repoId} /> : <Events id={repoId} />}
        </div>
        <Panel title="Repository">
          <Facts repository={r} />
        </Panel>
      </div>
    </>
  );
}

export function parseRepositorySearch(s: Record<string, unknown>): { tab?: Tab } {
  return s.tab === "evaluations" || s.tab === "events" ? { tab: s.tab } : {};
}

// EvaluateButton asks for an evaluation now. It is hidden once the API
// answers 501 (no Temporal client on this replica).
export function EvaluateButton({ id }: { id: number }) {
  const unsupported = useEvaluateUnsupported();
  const evaluate = useEvaluate(id);
  if (unsupported) return null;
  return (
    <span className="inline-flex items-center gap-2">
      <Button variant="outline" onClick={() => evaluate.mutate()} disabled={evaluate.isPending}>
        Re-evaluate
      </Button>
      {evaluate.data === "accepted" ? <span className="text-xs text-muted-foreground">requested</span> : null}
      {evaluate.error ? <span className="text-xs text-destructive">{evaluate.error.message}</span> : null}
    </span>
  );
}

function Facts({ repository: r }: { repository: Schemas["Repository"] }) {
  const rows = [
    { label: "state", value: r.active ? <Badge variant="success">active</Badge> : <Badge variant="warning">parked · {humanize(r.park_reason ?? "unknown")}</Badge> },
    { label: "policy state", value: <span className="font-mono">{r.policy_state ?? "unresolved"}</span> },
    ...(r.policy_reason ? [{ label: "policy reason", value: r.policy_reason }] : []),
    { label: "evaluable", value: r.evaluable ? "yes" : "no" },
    {
      label: "remediable",
      // INV-0023 F4: "no" here is about App access, while a rule's
      // "Remediable rule" is about the rule, so say which one this is.
      value: r.remediable ? (
        "yes"
      ) : (
        <span>
          no<span className="block text-xs text-muted-foreground">Remediation App has no access to this repository</span>
        </span>
      ),
    },
    { label: "discovered", value: <Time iso={r.discovered_at} style="date" /> },
    { label: "next due", value: r.next_due_at ? <Time iso={r.next_due_at} style="relative" /> : "—" },
  ];
  return <DetailsGrid layout="list" items={rows} />;
}

function Controls({ id }: { id: number }) {
  const controls = useRepositoryControls(id);
  if (!controls.data) return <InlineLoading className="p-0" />;
  if (controls.data.items.length === 0) {
    return <p className="text-sm text-muted-foreground">No control is assigned to this repository.</p>;
  }
  return (
    <div className="space-y-3">
      {controls.data.items.map((c) => (
        <ControlCard key={c.control_id} control={c} />
      ))}
    </div>
  );
}

function ControlCard({ control: c }: { control: Schemas["RepositoryControl"] }) {
  return (
    <Panel
      title={
        <Link to="/controls/$id" params={{ id: c.control_id }} className="font-mono hover:text-primary">
          {c.control_id}
        </Link>
      }
      subtitle={`v${c.version} · ${c.effective_mode} (${c.mode_source}) · from ${c.source}${c.source_block ? ` ${c.source_block}` : ""}`}
      right={
        <span className="inline-flex items-center gap-2">
          <DecisionBadge decision={c.decision} />
          <BucketBadge bucket={c.bucket} />
        </span>
      }
      bodyClassName="p-0"
      data-control={c.control_id}
    >
      {c.reason || c.error || c.hold ? (
        <p className="border-b border-border px-3.5 py-2 text-xs text-muted-foreground">
          {[c.reason, c.error, c.hold ? `hold: ${c.hold}` : undefined].filter(Boolean).join(" · ")}
        </p>
      ) : null}
      <DataTable sortable={false} bare columns={ruleColumns} data={c.rules} getRowId={(r) => r.rule_id} empty="Not evaluated yet." label={`${c.control_id} rules`} />
      <RemediationPanel control={c} />
    </Panel>
  );
}

// RemediationPanel is the control card's remediation (IMPL-0032 6.6):
// the state badge, the hold sentence, the apply steps when there are
// any, and "details →" to the Remediations drawer. Gated on the
// Remediation App; with it and no remediation yet, nothing is shown.
function RemediationPanel({ control: c }: { control: Schemas["RepositoryControl"] }) {
  const enabled = useRemediationEnabled();
  const r = c.remediation;
  const hold = r?.hold ?? c.hold;
  if (enabled === false) {
    return (
      <p className="border-t border-border px-3.5 py-2 text-xs text-muted-foreground" data-gated="not_enabled">
        {NOT_ENABLED}
      </p>
    );
  }
  if (enabled === undefined || (!r && !hold)) return null;
  return (
    <div className="space-y-1.5 border-t border-border px-3.5 py-2 text-xs" data-remediation={c.control_id} data-gated="content">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground">Remediation</span>
        {r ? <RemediationBadge remediation={remediationOf(c)} /> : null}
        {hold ? (
          <>
            <HoldBadge hold={hold} />
            <span className="text-muted-foreground">{holdSentence(hold)}</span>
          </>
        ) : null}
        {r ? (
          <Link to="/remediations" search={{ open: openSearch(r) }} className="ml-auto text-primary hover:underline">
            details →
          </Link>
        ) : null}
      </div>
      {r && r.steps.length > 0 ? <StepsJournal steps={r.steps} /> : null}
    </div>
  );
}

const ruleColumns: DataTableColumn<Schemas["RuleResult"]>[] = [
  { id: "rule", header: "Rule", cell: ({ row: { original: r } }) => <span className="font-mono">{r.rule_id}</span> },
  { id: "status", header: "Status", cell: ({ row: { original: r } }) => <RuleStatusBadge status={r.status} /> },
  { id: "evidence", header: "Evidence", cell: ({ row: { original: r } }) => <EvidenceText evidence={r.evidence} /> },
  { id: "remediate", header: "Remediable rule", cell: ({ row: { original: r } }) => (r.remediate ? "yes" : "no"), meta: { hideBelow: "md" } },
];

function outcomeTone(outcome: string): "success" | "destructive" | "muted" {
  if (outcome === "error") return "destructive";
  if (outcome === "success") return "success";
  return "muted";
}

const evaluationColumns: DataTableColumn<Schemas["Evaluation"]>[] = [
  { id: "time", header: "Time", cell: ({ row: { original: e } }) => <Time iso={e.started_at} style="relative" />, meta: { className: "whitespace-nowrap" } },
  { id: "trigger", header: "Trigger", cell: ({ row: { original: e } }) => humanize(e.trigger) },
  { id: "outcome", header: "Outcome", cell: ({ row: { original: e } }) => <Badge variant={outcomeTone(e.outcome)}>{e.outcome}</Badge> },
  { id: "duration", header: "Duration", cell: ({ row: { original: e } }) => (e.duration_seconds === undefined ? "" : `${e.duration_seconds.toFixed(1)}s`), meta: { numeric: true } },
  { id: "error", header: "Error", cell: ({ row: { original: e } }) => (e.error ? <span className="font-mono text-xs break-all">{e.error}</span> : <span className="text-muted-foreground">—</span>), meta: { hideBelow: "md" } },
];

const evaluationsCsv: CsvColumns<Schemas["Evaluation"]> = {
  head: ["started_at", "trigger", "outcome", "duration_seconds", "error"],
  row: (e) => [e.started_at, e.trigger, e.outcome, e.duration_seconds, e.error ?? ""],
};

function Evaluations({ id }: { id: number }) {
  const evaluations = useRepositoryEvaluations(id);
  return (
    <Panel title="Evaluation log" subtitle="The last 20 evaluations, newest first." bodyClassName="p-0" right={<ExportButton name="evaluations" filename="repo-guardian-evaluations" filter={{ repository: id }} columns={evaluationsCsv} rows={evaluations.data?.items} />}>
      {evaluations.data ? <DataTable sortable={false} bare columns={evaluationColumns} data={evaluations.data.items} getRowId={(e) => String(e.id)} empty="No evaluation yet." label="Evaluation log" /> : <InlineLoading />}
    </Panel>
  );
}

const eventColumns: DataTableColumn<Schemas["Event"]>[] = [
  { id: "time", header: "Time", cell: ({ row: { original: e } }) => <Time iso={e.occurred_at} style="relative" />, meta: { className: "whitespace-nowrap" } },
  {
    id: "what",
    header: "Event",
    cell: ({ row: { original: e } }) =>
      e.kind ? (
        <span className="font-mono">{humanize(e.kind)}</span>
      ) : (
        <span className="font-mono">
          {e.control_id}
          {e.rule_id ? `/${e.rule_id}` : ""}
        </span>
      ),
  },
  {
    id: "change",
    header: "Change",
    cell: ({ row: { original: e } }) =>
      e.to_status || e.from_status ? (
        <span className="inline-flex items-center gap-1.5">
          {e.from_status ? <EventStatus event={e} status={e.from_status} /> : <span className="text-muted-foreground">new</span>}→
          {e.to_status ? <EventStatus event={e} status={e.to_status} /> : <span className="text-muted-foreground">cleared</span>}
        </span>
      ) : null,
  },
];

// EventStatus tones a rule-level event (one with a rule_id) by the rule
// row and a control-level event by the control status row.
function EventStatus({ event, status }: { event: Schemas["Event"]; status: string }) {
  return event.rule_id ? <RuleStatusBadge status={status} /> : <StatusBadge status={status} />;
}

const eventsCsv: CsvColumns<Schemas["Event"]> = {
  head: ["occurred_at", "source", "kind", "control", "rule", "from_status", "to_status"],
  row: (e) => [e.occurred_at, e.source, e.kind ?? "", e.control_id ?? "", e.rule_id ?? "", e.from_status ?? "", e.to_status ?? ""],
};

function Events({ id }: { id: number }) {
  const events = useRepositoryEvents(id);
  return (
    <Panel title="Events" subtitle="Result changes and repository events, newest first." bodyClassName="p-0" right={<ExportButton name="events" filename="repo-guardian-events" filter={{ repository: id }} columns={eventsCsv} rows={events.data?.items} />}>
      {events.data ? <DataTable sortable={false} bare columns={eventColumns} data={events.data.items} getRowId={(e) => `${e.source}/${e.id}`} empty="No events yet." label="Events" /> : <InlineLoading />}
    </Panel>
  );
}

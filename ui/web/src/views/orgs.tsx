import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";

import type { Schemas } from "../api/client";
import { pageItems, useComplianceHistory, useOpenPullRequests, useOrg, useOrgs, useRemediationEnabled, useRepositories } from "../api/queries";
import { TrendChart, trendTable } from "@donaldgifford/design-system/blocks/trend-chart";
import { ChartCard } from "@donaldgifford/design-system/blocks/chart-card";
import { InlineEmpty, InlineLoading } from "@donaldgifford/design-system/blocks/inline-state";
import { ExportButton } from "@donaldgifford/design-system/blocks/export-button";
import { GatedPanel, NOT_ENABLED } from "../components/GatedPanel";
import { OrgScope, useOrgScope } from "../components/page/OrgScope";
import { PageHeader } from "../components/page/PageHeader";
import { RangeTabs, useRangeDays } from "../components/page/RangeTabs";
import { CoverageText, DecisionBadge, PostureMeter } from "../components/posture";
import { Time } from "@donaldgifford/design-system/blocks/time";
import { Badge } from "@donaldgifford/design-system/components/badge";
import { Button } from "@donaldgifford/design-system/components/button";
import { Panel } from "../components/Panel";
import { DataTable, type DataTableColumn } from "@donaldgifford/design-system/blocks/data-table";
import { type GridCell, GridChildRows, type GridColumn, GroupGrid } from "@donaldgifford/design-system/blocks/group-grid";
import { Kpi } from "@donaldgifford/design-system/blocks/kpi";
import { SearchTabs } from "../components/SearchTabs";
import type { CsvColumns } from "@donaldgifford/design-system/lib/csv";
import { humanize } from "../lib/format";
import { useDebounced } from "../lib/hooks";
import { historySeries, type Posture, postureCsvHead, postureCsvRow } from "../lib/posture";
import { patchSearch } from "../lib/search";
import { orgsCsv } from "./fleet";
import { countByRepository, joinOpen, matchesFilter, measuredOf, openOrgs, type OrgPRActivity, ORGS_TABS, type OrgsTab, prActivity, staleAfterDays, sumOrgs, toggleOpen } from "./orgs/tree";
import { formatPercent } from "@donaldgifford/design-system/lib/percent";

const listRoute = getRouteApi("/app/orgs");

const compact = (n: number) => n.toLocaleString();

// gatedCount is an open-PR cell: the count with the Remediation App, a
// dash carrying the not-enabled reason without it (or while /status
// still loads).
function gatedCount(n: number, remediation: boolean | undefined): GridCell {
  return remediation ? n : (
    <span className="text-muted-foreground" title={NOT_ENABLED} data-gated="not_enabled">
      —
    </span>
  );
}

// complianceColumns hold one figure each. Assigned, Compliant and
// Non-compliant count control assignments (repository × control) on
// every row; Compliance is compliant ÷ (compliant + non-compliant) as a
// meter and its percentage. A cell with a count and a share side by side
// read as two unlabelled numbers.
const complianceColumns: GridColumn[] = [
  { key: "assigned", header: "Assigned", tone: "muted" },
  { key: "compliant", header: "Compliant", tone: "success" },
  { key: "non_compliant", header: "Non-compliant", tone: "destructive" },
  { key: "compliance", header: "Compliance", tone: "muted", align: "left" },
  { key: "open_prs", header: "Open PRs", tone: "info" },
  { key: "parked", header: "Parked", tone: "warning" },
];

// CountText is a count cell: zero muted, a non-zero non-compliant count
// in the bad tone so the rows that need work stand out.
function CountText({ n, bad = false }: { n: number; bad?: boolean }) {
  if (n === 0) return <span className="text-muted-foreground">0</span>;
  return <span className={bad ? "text-destructive" : undefined}>{n.toLocaleString()}</span>;
}

// postureRow is a row's compliance columns. Nothing measured reads "no
// data" in the Compliance cell, never 0%.
function postureRow(p: Posture): Record<string, GridCell> {
  const measured = measuredOf(p) > 0;
  return {
    assigned: p.assigned,
    compliant: <CountText n={p.compliant} />,
    non_compliant: <CountText n={p.non_compliant} bad />,
    compliance: measured ? (
      <PostureMeter posture={p} label="Compliance" />
    ) : (
      <span className="text-muted-foreground" data-measured="false">
        no data
      </span>
    ),
  };
}

const parkedColumns: GridColumn[] = [
  { key: "reason", header: "Reason", tone: "warning", align: "left" },
  { key: "parked_at", header: "Parked", tone: "muted", align: "left" },
];

// OrgsView is the orgs tree (DESIGN-0037 OQ4): each org a row that
// expands to its repositories in the same grid, with Compliance, Parked
// and PR activity tabs, a repository filter over the loaded children,
// KPI chips and Export. Counts are assignments (repository × control).
export function OrgsView() {
  const search = listRoute.useSearch();
  const navigate = useNavigate();
  const scope = useOrgScope();
  const remediation = useRemediationEnabled();
  const orgs = useOrgs();
  const tab: OrgsTab = search.tab ?? "compliance";
  const [q, setQ] = useState(search.q ?? "");
  const settled = useDebounced(q, 250);
  const patch = (p: Record<string, string | undefined>) => void navigate({ to: ".", search: (prev: Record<string, unknown>) => patchSearch(prev, p) });
  useEffect(() => {
    if ((settled || undefined) !== search.q) patch({ q: settled || undefined });
    // The URL follows the settled input; the input never follows the URL
    // back, so typing is not interrupted by a round trip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);
  const visible = useMemo(() => (orgs.data?.items ?? []).filter((o) => !scope || o.org === scope), [orgs.data, scope]);
  const open = openOrgs(search.open);
  const allOpen = visible.length > 0 && visible.every((o) => open.includes(o.org));
  const total = sumOrgs(visible);
  const filter = search.q;
  return (
    <>
      <PageHeader
        title="Orgs"
        description={
          <>
            Each org expands to its repositories. Assigned, compliant and non-compliant count control assignments (repository × control); compliance is compliant ÷ (compliant + non-compliant), and the footer sums the rows · <code>GET /orgs</code>
          </>
        }
        actions={
          <>
            <OrgScope />
            <ExportButton name="orgs" filename="repo-guardian-orgs" filter={{ org: scope }} columns={orgsCsv} rows={orgs.data ? visible : undefined} />
          </>
        }
      />
      <Panel bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5" aria-label="Orgs toolbar" role="toolbar">
          <span className="text-xs text-muted-foreground">Repositories</span>
          <Badge variant="muted">{compact(total.tracked)}</Badge>
          <span className="text-xs text-muted-foreground">Non-compliant</span>
          <Badge variant="destructive">{compact(total.compliance.non_compliant)}</Badge>
          <span className="text-xs text-muted-foreground">Parked</span>
          <Badge variant="warning">{compact(total.parked)}</Badge>
          <span className="flex-1" />
          {tab !== "pr" ? <input aria-label="Filter repositories" placeholder="Filter repositories…" value={q} onChange={(e) => setQ(e.target.value)} className="h-7 rounded-lg border border-border bg-card px-2.5 text-xs" /> : null}
          <SearchTabs param="tab" defaultValue="compliance" options={ORGS_TABS} label="Orgs tabs" />
          {tab !== "pr" ? (
            <Button variant="outline" size="sm" onClick={() => patch({ open: joinOpen(allOpen ? [] : visible.map((o) => o.org)) })} disabled={visible.length === 0}>
              {allOpen ? "Collapse all" : "Expand all"}
            </Button>
          ) : null}
        </div>
        {!orgs.data ? (
          <InlineLoading className="p-0" />
        ) : tab === "pr" ? (
          <PRActivity orgs={visible} />
        ) : tab === "parked" ? (
          <GroupGrid
            heading="Org / repository"
            columns={parkedColumns}
            rows={visible.map((o) => ({ key: o.org, label: orgLink(o.org), sub: `${compact(o.parked)} parked`, cells: {} }))}
            heat={[]}
            open={open}
            onToggle={(k) => patch({ open: joinOpen(toggleOpen(open, k)) })}
            footer={{ label: `${visible.length} orgs`, cells: { reason: `${compact(total.parked)} parked` } }}
            label="Parked repositories by org"
          >
            {(row) => <ParkedChildren key={`${row.key}/children`} org={row.key} total={visible.find((o) => o.org === row.key)?.parked ?? 0} filter={filter} />}
          </GroupGrid>
        ) : (
          <GroupGrid
            heading="Org / repository"
            columns={complianceColumns}
            rows={visible.map((o) => ({
              key: o.org,
              label: orgLink(o.org),
              sub: `${compact(o.tracked)} repositories · ${compact(o.parked)} parked`,
              cells: { ...postureRow(o.compliance), open_prs: gatedCount(o.open_prs, remediation), parked: o.parked },
            }))}
            heat={[]}
            open={open}
            onToggle={(k) => patch({ open: joinOpen(toggleOpen(open, k)) })}
            footer={{
              label: `${visible.length} orgs`,
              cells: { ...postureRow(total.compliance), open_prs: gatedCount(total.open_prs, remediation), parked: total.parked },
            }}
            label="Orgs"
          >
            {(row) => <ComplianceChildren key={`${row.key}/children`} org={row.key} total={visible.find((o) => o.org === row.key)?.tracked ?? 0} filter={filter} remediation={remediation} />}
          </GroupGrid>
        )}
      </Panel>
    </>
  );
}

const orgLink = (org: string) => (
  <Link to="/orgs/$org" params={{ org }} className="hover:text-primary">
    {org}
  </Link>
);

const repoLink = (r: Schemas["Repository"]) => (
  <Link to="/repositories/$id" params={{ id: String(r.id) }} className="hover:text-primary">
    {r.name}
  </Link>
);

// childFooter is the "showing N of M · Load more" line under an
// expanded org; with a filter it counts the loaded rows that match.
function childFooter(shown: number, loaded: number, total: number, filter: string | undefined, repos: ReturnType<typeof useRepositories>, noun: string) {
  const more = repos.hasNextPage ? (
    <Button variant="ghost" size="sm" className="ml-2 h-6" onClick={() => void repos.fetchNextPage()} disabled={repos.isFetchingNextPage}>
      {repos.isFetchingNextPage ? "Loading…" : "Load more"}
    </Button>
  ) : null;
  if (filter) {
    return (
      <>
        {compact(shown)} of {compact(loaded)} loaded {noun} match
        {more}
      </>
    );
  }
  if (!repos.hasNextPage && loaded >= total) return undefined;
  return (
    <>
      showing {compact(loaded)} of {compact(total)}
      {more}
    </>
  );
}

// ComplianceChildren is an expanded org on the Compliance tab: its
// active repositories by page, each with its own posture, and its open
// pull requests counted per repository with the Remediation App.
function ComplianceChildren({ org, total, filter, remediation }: { org: string; total: number; filter: string | undefined; remediation: boolean | undefined }) {
  const repos = useRepositories({ org, active: true });
  const prs = useOpenPullRequests(org, remediation === true);
  const loaded = pageItems(repos.data) ?? [];
  const byRepo = countByRepository(prs.data?.rows ?? []);
  const shown = loaded.filter((r) => matchesFilter(r.name, filter));
  return (
    <GridChildRows
      parent={org}
      loading={!repos.data}
      empty={filter ? "No loaded repository matches." : "No active repository."}
      rows={shown.map((r) => ({
        key: `${org}/${r.name}`,
        label: repoLink(r),
        badge: r.policy_state && r.policy_state !== "managed" ? <Badge variant="muted">{humanize(r.policy_state)}</Badge> : undefined,
        cells: { ...postureRow(r.compliance), open_prs: remediation ? (prs.data ? byRepo.get(r.id) ?? 0 : "…") : gatedCount(0, remediation), parked: "" },
      }))}
      {...(repos.data ? { footer: childFooter(shown.length, loaded.length, total, filter, repos, "repositories") } : {})}
    />
  );
}

// ParkedChildren is an expanded org on the Parked tab: its parked
// repositories with the reason and when.
function ParkedChildren({ org, total, filter }: { org: string; total: number; filter: string | undefined }) {
  const repos = useRepositories({ org, active: false });
  const loaded = pageItems(repos.data) ?? [];
  const shown = loaded.filter((r) => matchesFilter(r.name, filter));
  return (
    <GridChildRows
      parent={org}
      loading={!repos.data}
      empty={filter ? "No loaded repository matches." : "Nothing parked."}
      rows={shown.map((r) => ({
        key: `${org}/${r.name}`,
        label: repoLink(r),
        cells: { reason: <Badge variant="warning">{humanize(r.park_reason ?? "unknown")}</Badge>, parked_at: <Time iso={r.parked_at} style="relative" /> },
      }))}
      {...(repos.data ? { footer: childFooter(shown.length, loaded.length, total, filter, repos, "repositories") } : {})}
    />
  );
}

const prColumns: DataTableColumn<OrgPRActivity>[] = [
  {
    id: "org",
    header: "Org",
    cell: ({ row: { original: r } }) => (
      <Link to="/findings" search={{ org: r.org, pr_stale: true }} className="font-mono font-medium hover:text-primary">
        {r.org}
      </Link>
    ),
  },
  { id: "open", header: "Open PRs", cell: ({ row: { original: r } }) => compact(r.open), meta: { numeric: true } },
  { id: "stale", header: `Stale (${staleAfterDays}d+)`, cell: ({ row: { original: r } }) => compact(r.stale), meta: { numeric: true } },
  { id: "oldest", header: "Oldest", cell: ({ row: { original: r } }) => (r.oldestDays === null ? <span className="text-muted-foreground">—</span> : `${r.oldestDays}d`), meta: { numeric: true } },
];

// PRActivity is the PR activity tab: open pull requests per org with
// how many are stale and the oldest's age, gated on the Remediation
// App. A row opens the org's stale findings.
function PRActivity({ orgs }: { orgs: readonly Schemas["OrgSummary"][] }) {
  const remediation = useRemediationEnabled();
  const prs = useOpenPullRequests(undefined, remediation === true);
  const rows = prActivity(orgs, prs.data?.rows ?? []);
  return (
    <GatedPanel isEmpty={prs.data !== undefined && prs.data.rows.length === 0} empty={<InlineEmpty className="p-0">No open pull requests.</InlineEmpty>}>
      {prs.data ? <DataTable sortable={false} bare columns={prColumns} data={rows} getRowId={(r) => r.org} empty="No org is visible to you." label="PR activity" /> : <InlineLoading className="p-0" />}
    </GatedPanel>
  );
}

const route = getRouteApi("/app/orgs/$org");

// OrgView is one org: the enterprise baseline against what the org
// added, its controls with the worst first, and its exclusions.
export function OrgView() {
  const { org } = route.useParams();
  const days = useRangeDays();
  const detail = useOrg(org);
  const history = useComplianceHistory({ days, aggregate: "org", org });
  const series = useMemo(() => historySeries(history.data?.items ?? []), [history.data]);
  if (!detail.data) {
    return <InlineLoading className="p-0" />;
  }
  const o = detail.data;
  return (
    <>
      <PageHeader
        title={o.org}
        description={
          <>
            {o.tracked.toLocaleString()} repositories · {o.parked.toLocaleString()} parked · <code>GET /orgs/{o.org}</code>
          </>
        }
        actions={
          <>
            <RangeTabs />
            <Link to="/repositories" search={{ org: o.org }} className="text-xs text-primary hover:underline">
              Repositories →
            </Link>
          </>
        }
      />
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Kpi label="Baseline compliance" value={formatPercent(o.baseline.percent)} hint={`coverage ${formatPercent(o.baseline.coverage)}`} />
          <Kpi label="Org-added compliance" value={formatPercent(o.org_added.percent)} hint={`coverage ${formatPercent(o.org_added.coverage)}`} />
          <Kpi label="Baseline assignments" value={o.baseline.assigned.toLocaleString()} />
          <Kpi label="Org-added assignments" value={o.org_added.assigned.toLocaleString()} />
        </div>
        <ChartCard
          title={`Compliance (${days}d)`}
          description={
            <>
              <code>aggregate=org</code>, every control in {o.org}.
            </>
          }
          table={trendTable(series, "compliance %", { head: "Snapshot", noun: "snapshots" })}
        >
          {history.data ? <TrendChart points={series} series="compliance %" rangeDays={days} height={180} label={`${o.org} compliance over time`} /> : <InlineLoading className="p-0" />}
        </ChartCard>
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel
            title="Controls"
            subtitle="Baseline, replaced and org-added."
            bodyClassName="p-0"
            className="lg:col-span-2"
            right={<ExportButton name="org controls" filename="repo-guardian-org controls" filter={{ org: o.org }} columns={orgControlsCsv} rows={o.controls} />}
          >
            <DataTable sortable={false} bare columns={controlColumns} data={o.controls} getRowId={(c) => `${c.control_id}/${c.decision}`} empty="No control is assigned here." label="Org controls" />
          </Panel>
          <Panel title="Worst controls" subtitle="Lowest measured compliance." bodyClassName="p-0" right={<ExportButton name="worst controls" filename="repo-guardian-worst controls" filter={{ org: o.org }} columns={orgControlsCsv} rows={o.worst_controls} />}>
            <DataTable sortable={false} bare columns={worstColumns} data={o.worst_controls} getRowId={(c) => `${c.control_id}/${c.decision}`} empty="Nothing measured yet." label="Worst controls" />
          </Panel>
        </div>
        <Panel
          title="Exclusions"
          subtitle="Repositories or controls the policy leaves out, and why."
          bodyClassName="p-0"
          right={<ExportButton name="exclusions" filename="repo-guardian-exclusions" filter={{ org: o.org }} columns={exclusionsCsv} rows={o.exclusions} />}
        >
          <DataTable sortable={false} bare columns={exclusionColumns} data={o.exclusions} getRowId={(e) => `${e.repository}/${e.control_id ?? ""}`} empty="No exclusions." label="Exclusions" />
        </Panel>
      </div>
    </>
  );
}

const controlLink = (c: Schemas["OrgControl"]) => (
  <Link to="/controls/$id" params={{ id: c.control_id }} className="font-mono font-medium hover:text-primary">
    {c.control_id}
  </Link>
);

const orgControlsCsv: CsvColumns<Schemas["OrgControl"]> = {
  head: ["control", "decision", ...postureCsvHead],
  row: (c) => [c.control_id, c.decision, ...postureCsvRow(c.compliance)],
};

export const exclusionsCsv: CsvColumns<Schemas["Exclusion"]> = {
  head: ["repository", "control", "state", "reason", "excluded_by"],
  row: (e) => [e.repository, e.control_id ?? "", e.state, e.reason, e.excluded_by ?? ""],
};

const controlColumns: DataTableColumn<Schemas["OrgControl"]>[] = [
  { id: "control", header: "Control", cell: ({ row }) => controlLink(row.original) },
  { id: "decision", header: "Decision", cell: ({ row: { original: c } }) => <DecisionBadge decision={c.decision} /> },
  { id: "compliance", header: "Compliance", cell: ({ row: { original: c } }) => <PostureMeter posture={c.compliance} label={`${c.control_id} compliance`} />, meta: { className: "w-[35%]" } },
  { id: "coverage", header: "Coverage", cell: ({ row: { original: c } }) => <CoverageText posture={c.compliance} />, meta: { numeric: true } },
];

const worstColumns: DataTableColumn<Schemas["OrgControl"]>[] = [
  { id: "control", header: "Control", cell: ({ row }) => controlLink(row.original) },
  { id: "compliance", header: "Compliance", cell: ({ row: { original: c } }) => <PostureMeter posture={c.compliance} label={`${c.control_id} compliance`} />, meta: { className: "w-[55%]" } },
];

export const exclusionColumns: DataTableColumn<Schemas["Exclusion"]>[] = [
  { id: "repository", header: "Repository", cell: ({ row: { original: e } }) => <span className="font-mono">{e.repository}</span> },
  { id: "control", header: "Control", cell: ({ row: { original: e } }) => (e.control_id ? <span className="font-mono">{e.control_id}</span> : <span className="text-muted-foreground">every control</span>) },
  { id: "state", header: "State", cell: ({ row: { original: e } }) => <Badge variant="muted">{humanize(e.state)}</Badge> },
  { id: "reason", header: "Reason", cell: ({ row: { original: e } }) => e.reason },
  { id: "by", header: "Excluded by", cell: ({ row: { original: e } }) => <span className="font-mono text-xs">{e.excluded_by ?? "—"}</span>, meta: { hideBelow: "md" } },
];

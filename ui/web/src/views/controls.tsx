import { getRouteApi, Link } from "@tanstack/react-router";
import { useMemo } from "react";

import type { Schemas } from "../api/client";
import { pageItems, useComplianceHistory, useControl, useControls, useResults } from "../api/queries";
import { BarList, type BarListItem } from "@donaldgifford/design-system/blocks/bar-list";
import { TrendChart, trendTable } from "@donaldgifford/design-system/blocks/trend-chart";
import { ChartCard } from "@donaldgifford/design-system/blocks/chart-card";
import { InlineEmpty, InlineLoading } from "@donaldgifford/design-system/blocks/inline-state";
import { ExportButton } from "@donaldgifford/design-system/blocks/export-button";
import { OrgScope, useOrgScope } from "../components/page/OrgScope";
import { PageHeader } from "../components/page/PageHeader";
import { RangeTabs, useRangeDays } from "../components/page/RangeTabs";
import { CoverageText, DecisionBadge, PostureBar, PostureMeter } from "../components/posture";
import { Badge } from "@donaldgifford/design-system/components/badge";
import { buttonVariants } from "@donaldgifford/design-system/components/button";
import { Panel } from "../components/Panel";
import { DataTable, type DataTableColumn } from "@donaldgifford/design-system/blocks/data-table";
import { Kpi } from "@donaldgifford/design-system/blocks/kpi";
import { DeltaText } from "../components/DeltaText";
import type { CsvColumns } from "@donaldgifford/design-system/lib/csv";
import { rangeDelta } from "../lib/fleet";
import { ageDays } from "../lib/format";
import { addPosture, emptyPosture, historySeries, postureCsvHead, postureCsvRow } from "../lib/posture";
import { findingKey } from "./findings/drawer";
import { controlColumns, controlsCsv } from "./fleet";
import { formatPercent } from "@donaldgifford/design-system/lib/percent";

// ControlsView lists every control assigned in the caller's orgs.
export function ControlsView() {
  const org = useOrgScope();
  const controls = useControls(org);
  return (
    <>
      <PageHeader
        title="Controls"
        description={
          <>
            {org ? `Every control assigned in ${org}` : "Every control assigned in the orgs you can see"} · <code>GET /controls</code>
          </>
        }
        actions={<OrgScope />}
      />
      <Panel bodyClassName="p-0" title="Controls" right={<ExportButton name="controls" filename="repo-guardian-controls" filter={{ org }} columns={controlsCsv} rows={controls.data?.items} />}>
        {controls.data ? <DataTable sortable={false} bare columns={controlColumns} data={controls.data.items} getRowId={(c) => c.id} empty="No control is assigned yet." label="Controls" /> : <InlineLoading />}
      </Panel>
    </>
  );
}

const route = getRouteApi("/app/controls/$id");

// ruleCounts tallies the loaded findings by failing rule, the bar list's
// rows; a finding failing two rules counts under both.
export function ruleCounts(rows: readonly Schemas["ResultRow"][]): BarListItem[] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    for (const rule of r.failing_rules) counts.set(rule, (counts.get(rule) ?? 0) + 1);
  }
  return [...counts.entries()].map(([label, value]) => ({ label, value }));
}

const oldestCount = 10;

// ControlView is one control (DESIGN-0037 §Control detail): its posture
// in scope with the move over the range, compliance over time at
// aggregate=control, each org and lineage with the versions it carries,
// its findings by failing rule and the ten longest-failing findings.
export function ControlView() {
  const { id } = route.useParams();
  const org = useOrgScope();
  const days = useRangeDays();
  const control = useControl(id);
  const scoped = org ? { org } : {};
  const history = useComplianceHistory({ days, aggregate: "control", control: id, ...scoped });
  const findings = useResults({ bucket: "non_compliant", control: id, sort: "since_asc", ...scoped });
  const series = useMemo(() => historySeries(history.data?.items ?? []), [history.data]);
  if (!control.data) {
    return <InlineLoading className="p-0" />;
  }
  const c = control.data;
  // GET /controls/{id} takes no org: the by-org table and the posture
  // are narrowed here, summing the org's lineages.
  const orgRows = org ? c.orgs.filter((o) => o.org === org) : c.orgs;
  const posture = org ? orgRows.reduce((p, o) => addPosture(p, o.compliance), emptyPosture()) : c.compliance;
  const rows = pageItems(findings.data) ?? [];
  const total = findings.data?.pages[0]?.total ?? rows.length;
  const oldest = rows.slice(0, oldestCount);
  const first = oldest[0];
  const findingsSearch = { control: c.id, ...scoped };
  return (
    <>
      <PageHeader
        title={c.id}
        meta={<Badge variant="outline">{c.type}</Badge>}
        description={
          <>
            {c.title ? `${c.title} · ` : ""}
            <code>GET /controls/{c.id}</code>
          </>
        }
        actions={
          <>
            <OrgScope />
            <RangeTabs />
            <Link to="/findings" search={findingsSearch} className={buttonVariants({ variant: "outline", size: "sm" })}>
                Findings for this control
            </Link>
          </>
        }
      />
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Kpi label="Compliance" value={formatPercent(posture.percent)} {...(history.data ? { hint: <><DeltaText delta={rangeDelta(series)} /> over {days}d</> } : {})} />
          <Kpi label="Compliant" value={posture.compliant.toLocaleString()} hint="assignments" />
          <Kpi label="Non-compliant" value={posture.non_compliant.toLocaleString()} {...(first ? { hint: `oldest: ${ageDays(first.last_changed_at)} days` } : findings.data ? { hint: "no findings in scope" } : {})} />
          <Kpi label="Coverage" value={formatPercent(posture.coverage)} hint={`${posture.not_applicable.toLocaleString()} n/a · ${posture.unknown.toLocaleString()} unknown`} />
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <ChartCard
              title={`Compliance (${days}d)`}
              description={
                <>
                  <code>aggregate=control</code> over the orgs in scope.
                </>
              }
              table={trendTable(series, "compliance %", { head: "Snapshot", noun: "snapshots" })}
            >
              {history.data ? <TrendChart points={series} series="compliance %" rangeDays={days} height={180} label={`${c.id} compliance over time`} /> : <InlineLoading className="p-0" />}
            </ChartCard>
            <Panel
              title="By org"
              subtitle="Each org and lineage, with the versions it carries."
              bodyClassName="p-0"
              right={<ExportButton name="control orgs" filename="repo-guardian-control orgs" filter={{ control: c.id, org }} columns={controlOrgsCsv} rows={orgRows} />}
            >
              <DataTable sortable={false} bare columns={orgColumns} data={orgRows} getRowId={(o) => `${o.org}/${o.decision}`} empty="No org carries this control." label="Orgs" />
            </Panel>
            <Panel title="Assignments" subtitle="By bucket, now.">
              <PostureBar posture={posture} label={`${c.id} assignments by bucket`} />
            </Panel>
          </div>
          <div className="space-y-4">
            <Panel title="Top failing rules" subtitle={total > rows.length ? `Findings by failing rule over the ${rows.length} oldest of ${total.toLocaleString()}. A row filters the findings page.` : "Findings by failing rule. A row filters the findings page."}>
              {!findings.data ? (
                <InlineLoading className="p-0" />
              ) : rows.length === 0 ? (
                <InlineEmpty className="p-0">No findings in scope.</InlineEmpty>
              ) : (
                <BarList
                  label={`${c.id} findings by failing rule`}
                  items={ruleCounts(rows).map((it) => ({
                    ...it,
                    render: (label) => (
                      <Link to="/findings" search={{ ...findingsSearch, rule: label }} className="hover:text-primary">
                        {label}
                      </Link>
                    ),
                  }))}
                />
              )}
            </Panel>
            <Panel title="Oldest findings" subtitle="Longest failing first; a row opens the finding." bodyClassName="p-0">
              {!findings.data ? (
                <InlineLoading />
              ) : oldest.length === 0 ? (
                <InlineEmpty>No findings in scope.</InlineEmpty>
              ) : (
                <ul className="divide-y divide-border text-[13px]" aria-label="Oldest findings">
                  {oldest.map((f) => (
                    <li key={findingKey(f)}>
                      <Link to="/findings" search={{ ...findingsSearch, open: findingKey(f) }} className="flex items-baseline justify-between gap-3 px-3.5 py-1.5 hover:bg-muted">
                        <span className="min-w-0">
                          <span className="block truncate font-mono">
                            {f.org}/{f.repository}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">{f.failing_rules.join(", ")}</span>
                        </span>
                        <span className="flex-none font-mono text-xs text-muted-foreground tabular-nums">{ageDays(f.last_changed_at)}d</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      </div>
    </>
  );
}

const controlOrgsCsv: CsvColumns<Schemas["ControlOrg"]> = {
  head: ["org", "decision", "versions", ...postureCsvHead],
  row: (o) => [o.org, o.decision, o.versions.map((v) => `v${v.version} ${v.revision.slice(0, 12)} (${v.repositories})`).join("; "), ...postureCsvRow(o.compliance)],
};

const orgColumns: DataTableColumn<Schemas["ControlOrg"]>[] = [
  {
    id: "org",
    header: "Org",
    cell: ({ row: { original: o } }) => (
      <Link to="/orgs/$org" params={{ org: o.org }} className="font-mono font-medium hover:text-primary">
        {o.org}
      </Link>
    ),
  },
  { id: "decision", header: "Decision", cell: ({ row: { original: o } }) => <DecisionBadge decision={o.decision} /> },
  {
    id: "versions",
    header: "Versions",
    cell: ({ row: { original: o } }) =>
      o.versions.length === 0 ? (
        <span className="text-muted-foreground">—</span>
      ) : (
        <ul className="space-y-0.5">
          {o.versions.map((v) => (
            <li key={`${v.version}/${v.revision}`} className="font-mono text-xs">
              v{v.version} <span className="text-muted-foreground">{v.revision.slice(0, 12)}</span> · {v.repositories.toLocaleString()} repos
            </li>
          ))}
        </ul>
      ),
  },
  { id: "compliance", header: "Compliance", cell: ({ row: { original: o } }) => <PostureMeter posture={o.compliance} label={`${o.org} compliance`} />, meta: { className: "w-[30%]" } },
  { id: "coverage", header: "Coverage", cell: ({ row: { original: o } }) => <CoverageText posture={o.compliance} />, meta: { numeric: true } },
];

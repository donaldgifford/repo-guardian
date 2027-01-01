import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useRef } from "react";

import type { Schemas } from "../api/client";
import { exportCap, fetchAllResults, pageItems, type ResultsFilter, useControls, useOrgs, useRemediationEnabled, useResults } from "../api/queries";
import { RemediationBadge } from "../components/badges";
import { InlineEmpty, InlineLoading } from "@donaldgifford/design-system/blocks/inline-state";
import { ExportButton } from "@donaldgifford/design-system/blocks/export-button";
import { FilterChips, type FilterValues } from "../components/filters";
import { NOT_ENABLED } from "../components/GatedPanel";
import { LoadMore } from "@donaldgifford/design-system/blocks/load-more";
import { OrgScope, useOrgScope } from "../components/page/OrgScope";
import { PageHeader } from "../components/page/PageHeader";
import { Time } from "@donaldgifford/design-system/blocks/time";
import { Badge } from "@donaldgifford/design-system/components/badge";
import { Panel } from "../components/Panel";
import { DataTable, type DataTableColumn } from "@donaldgifford/design-system/blocks/data-table";
import { SegmentedControl } from "@donaldgifford/design-system/blocks/segmented-control";
import type { CsvColumns } from "@donaldgifford/design-system/lib/csv";
import { humanize } from "../lib/format";
import { patchSearch } from "../lib/search";
import { DETAIL_INLINE_QUERY } from "@donaldgifford/design-system/shell/detail-panel";
import { useMediaQuery } from "@donaldgifford/design-system/hooks/use-media-query";
import { cn } from "@donaldgifford/design-system/lib/utils";
import { FindingDrawer, findingKey } from "./findings/drawer";

export type FindingsSort = NonNullable<ResultsFilter["sort"]>;

// FindingsSearch is the findings filter, kept in the URL (each key is a
// /results query parameter), plus `sort` and `open`, the drawer's
// finding as <repository_id>/<control>.
export interface FindingsSearch extends FilterValues {
  sort?: FindingsSort;
  open?: string;
}

const textFilters = ["control", "rule", "org", "decision", "open"] as const;
const sorts: readonly FindingsSort[] = ["since_asc", "since_desc", "pr_age"];

// defaultSort is oldest first: a findings page is a worklist.
export const defaultSort: FindingsSort = "since_asc";

export function parseFindingsSearch(s: Record<string, unknown>): FindingsSearch {
  const out: FindingsSearch = {};
  for (const k of textFilters) {
    const v = s[k];
    if (typeof v === "string" && v !== "") out[k] = v;
  }
  if (s.pr_stale === true || s.pr_stale === "true") out.pr_stale = true;
  if (s.pr_stale === false || s.pr_stale === "false") out.pr_stale = false;
  if (typeof s.sort === "string" && (sorts as readonly string[]).includes(s.sort) && s.sort !== defaultSort) out.sort = s.sort as FindingsSort;
  return out;
}

// resultsFilter is the /results request for a search: always the
// non-compliant bucket (a finding is a non-compliant result), the
// scope's org when the chips name none, and the sort made explicit.
export function resultsFilter(search: FindingsSearch, scopeOrg: string | undefined): ResultsFilter {
  const { open: _open, sort, ...filters } = search;
  const f: ResultsFilter = { bucket: "non_compliant", sort: sort ?? defaultSort };
  for (const k of ["control", "rule", "org", "decision"] as const) {
    const v = filters[k];
    if (v) f[k] = v;
  }
  if (!f.org && scopeOrg) f.org = scopeOrg;
  if (filters.pr_stale !== undefined) f.pr_stale = filters.pr_stale;
  return f;
}

// controlRules lists the rule ids seen failing for the chosen control
// in the loaded rows: /results is the only API that names a control's
// rules, and a rule that never fails yields no finding to filter to.
export function controlRules(rows: readonly Schemas["ResultRow"][], control: string | undefined): string[] {
  if (!control) return [];
  return [...new Set(rows.filter((r) => r.control_id === control).flatMap((r) => r.failing_rules))].sort();
}

const route = getRouteApi("/app/findings");

export const findingsCsv: CsvColumns<Schemas["ResultRow"]> = {
  head: ["org", "repository", "control", "version", "decision", "failing_rules", "reason", "remediation_state", "pr_number", "pr_url", "since"],
  row: (r) => [r.org, r.repository, r.control_id, r.control_version, r.decision, r.failing_rules.join(" "), r.reason ?? "", r.remediation?.state ?? "", r.remediation?.pr_number, r.remediation?.pr_url ?? "", r.last_changed_at],
};

// findingColumns is the findings table (DESIGN-0037 §Findings). The
// Remediation column reads "—" with the not-enabled reason without the
// Remediation App. Since hides when the drawer shares the row.
export function findingColumns(remediation: boolean | undefined): DataTableColumn<Schemas["ResultRow"]>[] {
  return [
    {
      id: "repository",
      header: "Repository",
      cell: ({ row: { original: r } }) => (
        <>
          <Link to="/repositories/$id" params={{ id: String(r.repository_id) }} className="font-mono font-medium hover:text-primary">
            {r.repository}
          </Link>
          <span className="block text-xs text-muted-foreground">{r.org}</span>
        </>
      ),
    },
    {
      id: "control",
      header: "Control",
      cell: ({ row: { original: r } }) => (
        <>
          <span className="font-mono">{r.control_id}</span>
          <span className="block text-xs text-muted-foreground">
            v{r.control_version}
            {r.decision !== "baseline" ? ` · ${humanize(r.decision)}` : ""}
          </span>
        </>
      ),
    },
    {
      id: "rules",
      header: "Failing rules",
      // `reason` is the first failing rule's evidence headline, as
      // describeEvidence would print it; ResultRow carries no evidence.
      cell: ({ row: { original: r } }) => (
        <div className="max-w-[380px] space-y-1 whitespace-normal">
          <div className="flex flex-wrap gap-1">
            {r.failing_rules.map((rule) => (
              <Badge key={rule} variant="destructive">
                {rule}
              </Badge>
            ))}
          </div>
          {r.reason ? <div className="font-mono text-[11px] text-muted-foreground">{r.reason}</div> : null}
        </div>
      ),
    },
    {
      id: "remediation",
      header: "Remediation",
      cell: ({ row: { original: r } }) =>
        remediation === false ? (
          <span className="text-muted-foreground" title={NOT_ENABLED} data-gated="not_enabled">
            —
          </span>
        ) : (
          <RemediationBadge remediation={r.remediation} />
        ),
    },
    { id: "since", header: "Since", cell: ({ row: { original: r } }) => <Time iso={r.last_changed_at} style="relative" />, meta: { hideBelow: "compact", className: "whitespace-nowrap" } },
  ];
}

const sortOptions = (remediation: boolean | undefined) => [
  { value: "since_asc" as const, label: "oldest first" },
  { value: "since_desc" as const, label: "newest first" },
  ...(remediation ? [{ value: "pr_age" as const, label: "PR age" }] : []),
];

// FindingsView lists non-compliant results: a control that failed on a
// repository (DESIGN-0037 §Findings). Filters map 1:1 to /results
// query parameters and live in the URL; the drawer is `?open=`.
export function FindingsView() {
  const search = route.useSearch();
  const { open } = search;
  const scopeOrg = useOrgScope();
  const navigate = useNavigate();
  const remediation = useRemediationEnabled();
  const filter = resultsFilter(search, scopeOrg);
  const results = useResults(filter);
  const controls = useControls(filter.org);
  const orgs = useOrgs();
  const items = pageItems(results.data);
  const total = results.data?.pages[0]?.total;
  const columns = findingColumns(remediation);
  const patch = (p: Record<string, string | boolean | undefined>) => void navigate({ to: ".", search: (prev: Record<string, unknown>) => patchSearch(prev, p) });
  const openFinding = (key: string | undefined) => patch({ open: key });
  const sideBySide = useMediaQuery(DETAIL_INLINE_QUERY);
  const tableRef = useRef<HTMLDivElement>(null);
  const inline = sideBySide && open !== undefined;
  const rowFor = (key: string | undefined) => (key === undefined ? null : tableRef.current?.querySelector<HTMLElement>(`tr[data-row-id="${CSS.escape(key)}"]`));
  const { open: _o, ...filterValues } = search;
  const sort = search.sort ?? defaultSort;

  return (
    <>
      <PageHeader
        title="Findings"
        description={
          <>
            Non-compliant results: a control that failed on a repository. Filters map 1:1 to <code>GET /results</code>.
          </>
        }
        actions={
          <>
            <OrgScope />
            <ExportButton name="findings" filename="repo-guardian-findings" filter={{ control: filter.control, org: filter.org, rule: filter.rule }} columns={findingsCsv} rows={items} all={{ fetch: () => fetchAllResults(filter), cap: exportCap }} />
          </>
        }
      />
      <div className={cn("grid gap-4", inline && "grid-cols-[minmax(0,1fr)_var(--sheet-width-wide)]")} data-layout={inline ? "side-by-side" : "stacked"}>
        <div ref={tableRef} className="min-w-0 space-y-3">
          <Panel className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
            <FilterChips values={filterValues} onChange={patch} options={{ controls: (controls.data?.items ?? []).map((c) => c.id), rules: controlRules(items ?? [], search.control), orgs: (orgs.data?.items ?? []).map((o) => o.org) }} remediation={remediation} />
            <span className="flex-1" />
            <SegmentedControl label="Sort" options={sortOptions(remediation)} value={sort} onValueChange={(next) => patch({ sort: next === defaultSort ? undefined : next })} />
          </Panel>
          <Panel bodyClassName="p-0" title="Findings" subtitle={total !== undefined ? `${(items ?? []).length.toLocaleString()} loaded of ${total.toLocaleString()}` : undefined}>
            {!items ? (
              <InlineLoading />
            ) : items.length === 0 ? (
              <InlineEmpty>No findings match.</InlineEmpty>
            ) : (
              <>
                <DataTable manual bare columns={columns} data={items} getRowId={findingKey} selectedId={open} onRowClick={(r) => openFinding(findingKey(r))} compact={inline} label="Findings" />
                <LoadMore loaded={items.length} total={total} hasMore={results.hasNextPage} loading={results.isFetchingNextPage} onMore={() => void results.fetchNextPage()} noun="findings" />
              </>
            )}
          </Panel>
        </div>
        {open !== undefined ? <FindingDrawer open={open} inline={inline} onClose={() => openFinding(undefined)} returnFocusTo={() => rowFor(open)} /> : null}
      </div>
    </>
  );
}

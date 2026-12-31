import type { Schemas } from "../api/client";
import { usePolicies } from "../api/queries";
import { InlineLoading } from "@donaldgifford/design-system/blocks/inline-state";
import { PageHeader } from "../components/page/PageHeader";
import { Time } from "@donaldgifford/design-system/blocks/time";
import { Badge } from "@donaldgifford/design-system/components/badge";
import { Panel } from "../components/Panel";
import { DataTable, type DataTableColumn } from "@donaldgifford/design-system/blocks/data-table";
import { DetailsGrid } from "@donaldgifford/design-system/blocks/details-grid";

// PolicyView is the active policy as the caller may see it: the
// enterprise baseline (all-org callers only), each visible org's layer,
// and the catalogue entries those reference.
export function PolicyView() {
  const policies = usePolicies();
  if (!policies.data) {
    return <InlineLoading className="p-0" />;
  }
  const p = policies.data;
  return (
    <>
      <PageHeader
        title="Policy"
        description={
          <>
            The active policy version · <code>GET /policies</code>
          </>
        }
      />
      <div className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Version">
            <DetailsGrid
              layout="list"
              items={[
                { label: "version", value: <span className="font-mono text-xs break-all">{p.version}</span> },
                { label: "first seen", value: <Time iso={p.first_seen_at} /> },
                { label: "activated", value: <Time iso={p.activated_at} /> },
                { label: "rollout", value: p.rollout_completed_at ? <>complete <Time iso={p.rollout_completed_at} style="relative" /></> : "in progress" },
              ]}
            />
          </Panel>
          {p.enterprise ? (
            <Panel title="Enterprise baseline">
              <DetailsGrid
                layout="list"
                items={[
                  { label: "mode", value: <Badge variant="outline">{p.enterprise.mode}</Badge> },
                  { label: "orgs", value: <span className="font-mono text-xs">{p.enterprise.orgs.join(", ") || "—"}</span> },
                  { label: "controls", value: <span className="font-mono text-xs">{p.enterprise.controls.join(", ") || "—"}</span> },
                ]}
              />
            </Panel>
          ) : null}
        </div>
        {p.orgs.map((o) => (
          <OrgLayer key={o.org} org={o} />
        ))}
        <Panel title="Catalogue" subtitle="The controls this policy references." bodyClassName="p-0">
          <DataTable sortable={false} bare columns={catalogueColumns} data={p.controls} getRowId={(c) => c.id} empty="No control is referenced." label="Catalogue" />
        </Panel>
      </div>
    </>
  );
}

function changes(list: readonly Schemas["PolicyChange"][]) {
  if (list.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <ul className="space-y-0.5">
      {list.map((c) => (
        <li key={`${c.control}/${c.with ?? ""}`} className="font-mono text-xs">
          {c.control}
          {c.with ? ` → ${c.with}` : ""}
          {c.reason ? <span className="text-muted-foreground"> · {c.reason}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function OrgLayer({ org: o }: { org: Schemas["PolicyOrg"] }) {
  return (
    <Panel title={<span className="font-mono">{o.org}</span>} right={o.mode ? <Badge variant="outline">{o.mode}</Badge> : undefined} data-org={o.org}>
      <DetailsGrid
        layout="list"
        items={[
          { label: "added", value: changes(o.added) },
          { label: "replaced", value: changes(o.replaced) },
          { label: "excluded", value: changes(o.excluded) },
          {
            label: "excluded repos",
            value:
              o.excluded_repos.length === 0 ? (
                <span className="text-muted-foreground">—</span>
              ) : (
                <ul className="space-y-0.5">
                  {o.excluded_repos.map((e) => (
                    <li key={e.match.join(",")} className="font-mono text-xs">
                      {e.match.join(", ")} <span className="text-muted-foreground">· {e.reason}</span>
                    </li>
                  ))}
                </ul>
              ),
          },
          {
            label: "repo groups",
            value:
              o.repos.length === 0 ? (
                <span className="text-muted-foreground">—</span>
              ) : (
                <ul className="space-y-0.5">
                  {o.repos.map((r) => (
                    <li key={r.label} className="font-mono text-xs">
                      {r.label}: {r.match.join(", ")}
                      {r.mode ? <span className="text-muted-foreground"> · {r.mode}</span> : null}
                    </li>
                  ))}
                </ul>
              ),
          },
        ]}
      />
    </Panel>
  );
}

const catalogueColumns: DataTableColumn<Schemas["PolicyControl"]>[] = [
  { id: "id", header: "Control", cell: ({ row: { original: c } }) => <span className="font-mono font-medium">{c.id}</span> },
  { id: "title", header: "Title", cell: ({ row: { original: c } }) => c.title ?? "" },
  { id: "type", header: "Type", cell: ({ row: { original: c } }) => <span className="font-mono text-xs text-muted-foreground">{c.type}</span> },
  { id: "revision", header: "Revision", cell: ({ row: { original: c } }) => <span className="font-mono text-xs">{c.revision.slice(0, 12)}</span>, meta: { hideBelow: "md" } },
];

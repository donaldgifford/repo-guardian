import { useNavigate, useSearch } from "@tanstack/react-router";

import { SegmentedControl, type SegmentOption } from "@donaldgifford/design-system/blocks/segmented-control";

import { patchSearch } from "../lib/search";

// Local, not in the design system: the binding of the package's
// SegmentedControl to a TanStack Router search param. The control
// itself is the package's; the package knows no router (DESIGN-0039
// D§1).

// SearchTabs mirrors the selected segment to `?<param>=`, dropping the
// key when the default is chosen so the URL stays short. A value in the
// URL the options do not know falls back to the default rather than
// rendering no segment selected.
export function SearchTabs<V extends string>({
  param,
  defaultValue,
  options,
  ...rest
}: {
  param: string;
  defaultValue: V;
  options: readonly SegmentOption<V>[];
  label: string;
  className?: string;
}) {
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  const navigate = useNavigate();
  const raw = search[param];
  const value = options.some((o) => o.value === raw) ? (raw as V) : defaultValue;
  return (
    <SegmentedControl
      {...rest}
      options={options}
      value={value}
      onValueChange={(next) => void navigate({ to: ".", search: (prev: Record<string, unknown>) => patchSearch(prev, { [param]: next === defaultValue ? undefined : next }) })}
    />
  );
}

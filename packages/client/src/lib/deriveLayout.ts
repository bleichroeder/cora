import type { BrainEvent } from '@cora/shared';

// by kind, shell last
const KIND_ORDER = ['web', 'browser', 'mcp', 'files', 'shell'];
const kindOf = (r: string) => r.split(':')[0];

/** Most-touched resources, then ordered by kind so the list doesn't shuffle as counts change. */
export function topResources(events: BrainEvent[], max = 7): string[] {
  const count = new Map<string, number>();
  const last = new Map<string, number>();
  for (const e of events) {
    const r = e.kind === 'tool' && e.phase === 'start' ? e.tool?.resource : undefined;
    if (!r) continue;
    count.set(r, (count.get(r) ?? 0) + 1);
    last.set(r, Math.max(last.get(r) ?? 0, e.ts));
  }
  return [...count]
    .sort((a, b) => b[1] - a[1] || last.get(b[0])! - last.get(a[0])! || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([r]) => r)
    .sort((a, b) => KIND_ORDER.indexOf(kindOf(a)) - KIND_ORDER.indexOf(kindOf(b)) || a.localeCompare(b));
}

export function resourceLabel(id: string): string {
  const [kind, rest] = [kindOf(id), id.slice(id.indexOf(':') + 1)];
  if (!id.includes(':')) return id;
  if (kind === 'files') return `${rest}/`;
  if (kind === 'web') return rest === 'search' ? 'web search' : rest;
  if (kind === 'mcp') return `${rest} · mcp`;
  return id;
}

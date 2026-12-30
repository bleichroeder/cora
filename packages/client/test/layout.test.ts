import { describe, expect, it } from 'vitest';
import type { BrainEvent } from '@cora/shared';
import { resourceLabel, topResources } from '../src/lib/deriveLayout';

describe('resources', () => {
  const ev = (resource: string, ts = 1): BrainEvent => ({ id: Math.random() + '', seq: 1, sessionId: 's', agentId: 'main', ts, kind: 'tool', phase: 'start', icon: { name: 'x', family: 'look' }, source: 'hook', tool: { name: 'Read', input: {}, summary: '', resource } });
  it('ranks by touch count, max N, then sorts by kind for a stable column', () => {
    // files:src touched most; among single touches, shell and web are the most recent
    const evs = [ev('files:src'), ev('files:src'), ev('files:docs', 2), ev('mcp:github', 3), ev('shell', 5), ev('web:code.claude.com', 6)];
    expect(topResources(evs, 3)).toEqual(['web:code.claude.com', 'files:src', 'shell']);
  });
  it('labels', () => {
    expect(resourceLabel('files:src')).toBe('src/');
    expect(resourceLabel('files')).toBe('files');
    expect(resourceLabel('web:code.claude.com')).toBe('code.claude.com');
    expect(resourceLabel('web:search')).toBe('web search');
    expect(resourceLabel('mcp:ops')).toBe('ops · mcp');
    expect(resourceLabel('browser')).toBe('browser');
  });
});

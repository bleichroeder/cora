import { describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { simProjectsDir } from '../src/config';
import { listHistory } from '../src/history';

describe("a simulation's own session history", () => {
  it('is an empty folder under its data, so its Resume dialog lists none of this PC’s sessions', async () => {
    const data = mkdtempSync(join(tmpdir(), 'cora-sim-'));
    try {
      const dir = simProjectsDir(data);
      expect(dir.startsWith(data)).toBe(true);
      expect(readdirSync(dir)).toEqual([]);
      expect(await listHistory(dir, 50)).toEqual([]);
      // asked for again: the same folder, still there
      expect(simProjectsDir(data)).toBe(dir);
    } finally {
      rmSync(data, { recursive: true, force: true });
    }
  });
});

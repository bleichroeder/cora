import { describe, expect, it } from 'vitest';
import { repoOf } from '../src/orchestrator/repos';

describe('which of your repos a folder is in', () => {
  const repos = ['C:\\code\\api', 'C:\\code\\web\\'];

  it('the repo itself and anything under it, whatever the slashes or case', () => {
    expect(repoOf('C:\\code\\api', repos)).toBe('C:\\code\\api');
    expect(repoOf('c:/Code/API/src/routes', repos)).toBe('C:\\code\\api');
    expect(repoOf('C:\\code\\web\\.claude\\worktrees\\fix', repos)).toBe('C:\\code\\web\\');
  });

  it('not a folder beside it, one that only starts the same, or one reached back out of it', () => {
    expect(repoOf('C:\\code', repos)).toBeNull();
    expect(repoOf('C:\\code\\api-old', repos)).toBeNull();
    expect(repoOf('C:\\code\\api\\..\\other', repos)).toBeNull();
    expect(repoOf('C:\\code\\api', [])).toBeNull();
  });
});

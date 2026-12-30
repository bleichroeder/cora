import { resolve } from 'node:path';

// resolved first, so `repo/../elsewhere` is elsewhere
const norm = (p: string) => resolve(p).replace(/[\\/]+/g, '/').replace(/\/+$/, '').toLowerCase();
const inside = (p: string, root: string) => {
  const a = norm(p);
  const b = norm(root);
  return a === b || a.startsWith(`${b}/`);
};

/** The repo of yours (Cora's settings) a folder is in: the repo itself or anything under it. */
export const repoOf = (cwd: string, repos: string[]) => repos.find((r) => inside(cwd, r)) ?? null;

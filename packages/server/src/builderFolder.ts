import { join } from 'node:path';

/**
 * The team builder is gone, and its sessions with it. What it left behind stays Cora's own: the sessions it ran in
 * `<data>/builder/<project>` (and their transcripts under ~/.claude/projects) are never listed, heard, resumed or
 * shown to a guest, as when the builder ran them. Nothing here writes or deletes: the folders are the user's to remove.
 */
const builderRoot = (dataDir: string) => join(dataDir, 'builder');

export const normDir = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/** Is this folder one of the old builder's own (a builder session's cwd)? */
export function inBuilderFolder(dataDir: string, cwd: string | null | undefined): boolean {
  return !!cwd && normDir(cwd).startsWith(`${normDir(builderRoot(dataDir))}/`);
}

/** Is this ~/.claude/projects/<slug> an old builder folder's (its sessions' transcripts)? */
export function isBuilderSlug(slug: string, dataDir: string): boolean {
  return slug.toLowerCase().startsWith(`${builderRoot(dataDir).replace(/[^a-zA-Z0-9]/g, '-').toLowerCase()}-`);
}

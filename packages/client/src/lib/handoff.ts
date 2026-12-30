import type { SessionInfo } from '@cora/shared';
import { sessionName } from './format';

type From = Pick<SessionInfo, 'id' | 'alias' | 'autoName' | 'title' | 'project' | 'ticket' | 'transcriptPath' | 'waiting'>;

const where = (s: From) => (s.waiting?.said ? [`Where it is: ${s.waiting.said}`] : []);
const transcript = (s: From) => (s.transcriptPath ? [`Its transcript, when you need its detail: ${s.transcriptPath}`] : []);

/**
 * The first message of a session started beside another one in the same folder: who its neighbour is and where that
 * one stands, that it works in a worktree of its own, and a place for the task (you type it before it starts).
 */
export function alongsideBrief(s: From): string {
  return [`You work alongside another session in this folder, "${sessionName(s)}". It carries on with its own task.`, ...where(s), ...transcript(s), 'Make your changes in a worktree of your own, so the two of you do not edit the same files.', '', 'Your task: '].join('\n');
}

/**
 * The first message of a session that takes over from one that has run long: where that one stopped, what it asked
 * last, and where to read the rest (its transcript's end, the journal).
 */
export function continueBrief(s: From): string {
  return [
    `Carry on the work of an earlier session, "${sessionName(s)}", which has run long. It stops here; you take over.`,
    ...(s.waiting?.said ? [`Where it stopped: ${s.waiting.said}`] : []),
    ...(s.waiting?.ask ? [`It ended by asking: ${s.waiting.ask}`] : []),
    ...(s.transcriptPath ? [`Its transcript: ${s.transcriptPath}. Read its last part before you start; do not read all of it.`] : []),
    'The journal has its milestones (journal_search).',
    '',
    'What to do next: ',
  ].join('\n');
}

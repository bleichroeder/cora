import { useState } from 'react';
import { useGone } from '../state/gone';
import { useBrain } from '../state/store';
import { launchTerminal } from '../state/ws';
import { sessionName } from '../lib/format';
import { continueBrief } from '../lib/handoff';
import { Dialog, openNewSession } from './Launchers';
import { Icon } from './Icon';

/**
 * You resumed a session whose folder is gone (a git worktree that was removed, mostly). Claude Code resumes a session
 * only from the folder it ran in, so there are two ways on: make the worktree again where it was (when its branch is
 * still in the repository) and resume, or carry on in a new session in the repository, told where the old one is.
 */
export function GoneFolderDialog() {
  const ask = useGone((g) => g.ask);
  const s = useBrain((b) => (ask ? b.sessions[ask.sessionId] : undefined));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!ask) return null;
  const { gone, sessionId, mode } = ask;
  const close = () => (useGone.setState({ ask: null }), setErr(null), setBusy(false));
  const restore = async () => {
    setBusy(true);
    setErr(null);
    const r = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/restore-folder`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cwd: gone.cwd }) }).catch(() => null);
    if (!r?.ok) {
      setBusy(false);
      return setErr(((await r?.json().catch(() => ({}))) as { error?: string } | undefined)?.error ?? 'Cora could not make the worktree again.');
    }
    useGone.setState({ ask: null });
    setBusy(false);
    const l = await launchTerminal({ mode, sessionId, cwd: gone.cwd });
    if (l.ok) useBrain.getState().setModal(null);
    else if (!useGone.getState().ask) setErr(l.error);
  };
  const fresh = () => {
    const brief = s
      ? continueBrief(s)
      : `Carry on the work of an earlier session (${sessionId}) whose worktree folder was removed: ${gone.cwd}${gone.branch ? `, on branch ${gone.branch}` : ''}.\nIts transcript is under ~/.claude/projects. Read its last part before you start; do not read all of it.\n\nWhat to do next: `;
    close();
    openNewSession(gone.repo, 'blank', { brief });
  };
  return (
    <Dialog
      title="Its folder is gone"
      icon="FolderX"
      className="gone"
      onClose={close}
      footer={
        <>
          <span className="spacer" />
          <button className="btn ghost" onClick={close}>
            Cancel
          </button>
          <button className={`btn ${gone.canRestore ? 'ghost' : 'allow'}`} onClick={fresh} disabled={busy || !gone.repo} title={gone.repo ? `A new session in ${gone.repo}, told where the old one stopped` : 'Its repository is not on this PC'}>
            <Icon name="StepForward" size={12} /> Continue in a new session
          </button>
          {gone.canRestore ? (
            <button className="btn allow" onClick={() => void restore()} disabled={busy}>
              <Icon name={busy ? 'LoaderCircle' : 'FolderSync'} size={12} /> {busy ? 'Making the worktree…' : `Restore and ${mode === 'fork' ? 'fork' : 'resume'}`}
            </button>
          ) : null}
        </>
      }
    >
      <p className="gone-p">
        {s ? <b>{sessionName(s)}</b> : 'This session'} ran in <code>{gone.cwd}</code>, which is no longer on disk. Claude Code can only resume a session from the folder it ran in.
      </p>
      {gone.canRestore ? (
        <p className="gone-p">
          It was a worktree of <code>{gone.repo}</code> on <code>{gone.branch}</code>, and that branch is still there. <b>Restore</b> makes the worktree again in the same place and resumes the session with its history. Anything that was not committed when the worktree was removed is not brought back.
        </p>
      ) : (
        <p className="gone-p">It cannot be made again: {gone.why ?? 'not enough is known of it.'}</p>
      )}
      {err ? <div className="ny-err">{err}</div> : null}
    </Dialog>
  );
}

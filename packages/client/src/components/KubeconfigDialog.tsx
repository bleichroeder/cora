import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { closeKubePaste, declineKubeAsk, renameCluster, saveKubeconfig, useEnvs } from '../state/envs';
import { Icon } from './Icon';
import './dialogs.css';
import './kube.css';

const NEW = '';

/**
 * The box a kubeconfig is pasted into: for a cluster Cora knows (its file is replaced), or a new one under a name
 * you give it. Opened from Settings › Environments, the network menu, or a session's request. It is written to
 * ~/.kube on the PC and goes nowhere else: no session sees its text.
 */
export function KubeconfigDialog() {
  const paste = useEnvs((e) => e.paste);
  const envs = useEnvs((e) => e.environments).filter((e) => e.label !== 'local');
  const ask = useEnvs((e) => (paste?.askId ? e.asks.find((a) => a.id === paste.askId) : undefined));
  const first = paste?.fresh ? NEW : (paste?.envId ?? ask?.envId ?? NEW);
  const [id, setId] = useState(first);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = paste ? `${paste.askId ?? ''}|${paste.envId ?? ''}|${paste.fresh ?? ''}` : '';
  // opened (or for another cluster): start clean. Nothing typed here is kept once it closes
  useEffect(() => {
    setId(first);
    setName(first ? (envs.find((e) => e.id === first)?.name ?? '') : ask && !ask.envId ? ask.cluster : '');
    setText('');
    setErr(null);
    setBusy(false);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!paste) return null;
  const env = envs.find((e) => e.id === id);
  const pick = (v: string) => {
    setId(v);
    setName(v ? (envs.find((e) => e.id === v)?.name ?? '') : '');
    setErr(null);
  };
  const n = name.trim();
  // an existing cluster, a new name and nothing pasted: only its name changes
  const rename = !text.trim() && !!env && !!n && n !== env.name && !paste.askId;
  const save = async () => {
    setBusy(true);
    const e = rename
      ? await renameCluster(env!.id, n)
      : await saveKubeconfig({ text, ...(id ? { id } : {}), ...(n && n !== env?.name ? { name: n } : {}), ...(paste.askId ? { askId: paste.askId } : {}) });
    setBusy(false);
    if (e) return setErr(e);
    closeKubePaste();
  };
  const notNow = async () => {
    if (paste.askId) await declineKubeAsk(paste.askId);
    closeKubePaste();
  };
  return createPortal(
    <div className="modal-bg" onMouseDown={closeKubePaste} onKeyDown={(e) => e.key === 'Escape' && closeKubePaste()}>
      <div className="modal dlg kube-dlg" role="dialog" aria-label="Kubeconfig" onMouseDown={(e) => e.stopPropagation()}>
        <div className="dlg-h">
          <span className="dlg-t">
            <Icon name="KeyRound" size={15} />
            {ask ? 'A session needs a kubeconfig' : env ? `Kubeconfig for ${env.name}` : 'Add a cluster'}
          </span>
          <span className="spacer" />
          <button className="dlg-x" title="Close" aria-label="Close" onClick={closeKubePaste}>
            <Icon name="X" size={14} />
          </button>
        </div>
        <div className="dlg-b">
          {ask ? (
            <div className="kube-ask">
              <div>
                <b>{ask.session}</b> asks for <b>{ask.cluster}</b>
              </div>
              <span>{ask.why}</span>
            </div>
          ) : null}
          <div className="kube-row">
            <label className="kube-f">
              <span>Cluster</span>
              <select value={id} onChange={(e) => pick(e.target.value)}>
                {envs.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} ({e.label})
                  </option>
                ))}
                <option value={NEW}>A new cluster</option>
              </select>
            </label>
            <label className="kube-f">
              <span>Name in Cora</span>
              <input value={name} maxLength={40} spellCheck={false} placeholder={id ? '' : 'e.g. mgmt-east'} onChange={(e) => setName(e.target.value)} />
            </label>
          </div>
          <label className="kube-f grow">
            <span>Kubeconfig</span>
            <textarea
              value={text}
              autoFocus
              spellCheck={false}
              autoComplete="off"
              placeholder="Paste the kubeconfig file's text (YAML)"
              onChange={(e) => (setText(e.target.value), setErr(null))}
              onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === 'Enter' && (text.trim() || rename) && !busy && void save()}
            />
          </label>
          <p className="kube-note">
            {env?.kubeconfig ? `Replaces ${env.kubeconfig}.` : 'Saved as a new file in ~/.kube on this PC.'} Sessions are told where the file is, never what is in it.
          </p>
          {err ? <div className="ny-err">{err}</div> : null}
        </div>
        <div className="dlg-f">
          {ask ? (
            <button className="btn ghost" onClick={() => void notNow()} title="Tell the session you won't give it one now">
              Not now
            </button>
          ) : null}
          <span className="spacer" />
          <button className="btn ghost" onClick={closeKubePaste}>
            Cancel
          </button>
          <button className="btn allow" disabled={busy || (!text.trim() && !rename)} onClick={() => void save()}>
            {busy ? 'Saving…' : rename ? 'Rename' : 'Save'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

import { useEffect, useState } from 'react';
import { Cloud, UserRound } from 'lucide-react';
import type { CloudCommand, CloudConflict, CloudStatus } from '../shared/cloud.js';
import './cloud.css';

const names: Record<string,string> = {
  projects: 'Project', tasks: 'Task', breadcrumbs: 'Resume note',
  daily_plan_items: 'Daily priorities', focus_sessions: 'Focus history'
};

function Comparison({ conflict, choose, busy }: {
  conflict: CloudConflict; choose: (use: 'local' | 'remote') => void; busy: boolean;
}) {
  const local = JSON.parse(conflict.local);
  const remote = JSON.parse(conflict.remote);
  const fields = [...new Set([...Object.keys(local ?? {}), ...Object.keys(remote ?? {})])]
    .filter(key => JSON.stringify(local?.[key]) !== JSON.stringify(remote?.[key]));
  const record = local ?? remote;
  return <details>
    <summary>{names[conflict.kind]} · {record?.title ?? record?.name ?? record?.task_title ?? record?.text ?? conflict.id}</summary>
    <p>Choose one version to keep on all devices. This replaces the other version.</p>
    <div className="cloud-comparison">
      {(['local', 'remote'] as const).map(source => {
        const current = source === 'local' ? local : remote;
        const label = source === 'local' ? 'This device' : 'Cloud';
        if (source === 'local' && conflict.localIssue) return <div key={source}>
          <strong>{label}</strong>
          <p>{conflict.localIssue} Correct this record before keeping the local version, or use the cloud version to replace it.</p>
        </div>;
        return <div key={source}>
          <strong>{label}</strong>
          {!current ? <p>Deleted</p> : <dl>{fields.map(field => <div key={field}>
            <dt>{field.replaceAll('_', ' ')}</dt>
            <dd>{typeof current[field] === 'object' ? JSON.stringify(current[field], null, 2) : String(current[field])}</dd>
          </div>)}</dl>}
          <button disabled={busy} onClick={() => choose(source)}>{current ? 'Keep ' + label.toLowerCase() + ' version' : 'Keep deletion'}</button>
        </div>;
      })}
    </div>
  </details>;
}

export function CloudSettings() {
  const [info, setInfo] = useState<CloudStatus>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [photo, setPhoto] = useState<string | null>();
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    if (busy) return;
    let current = true;
    const refresh = () => {
      if (document.hidden) return;
      void window.cys.cloud({ type: 'status' }).then(result => {
        if (current) setInfo(result);
      }).catch(() => {
        if (current) setError('Could not check sync. Reopen settings or sign in again.');
      });
    };
    refresh();
    const timer = window.setInterval(refresh, info?.syncing ? 1000 : 8000);
    return () => { current = false; window.clearInterval(timer); };
  }, [busy, info?.syncing]);

  async function send(command: CloudCommand) {
    setBusy(true);
    setError('');
    try {
      const result = await window.cys.cloud(command);
      setInfo(result);
      if (result.avatar !== undefined) setPhoto(result.avatar);
    } catch {
      setError(command.type === 'avatar' ? 'Could not update the photo. Check the photo service, connection and file size.' :
        'Could not apply this change. Review the latest sync details and try again.');
    } finally {
      setBusy(false);
      setConfirmRemove(false);
    }
  }

  return <section className="cloud-settings" aria-label="Personal cloud">
    <div className="cloud-settings-row">
      <Cloud size={23} aria-hidden />
      <div>
        <h3>Sync work across devices</h3>
        <p>Share projects, tasks, daily priorities, finished focus sessions and resume notes with your account.
          Launch instructions, activity logs and Scout memories stay on this device.</p>
        <p role="status">{info && (info.enabled ?
          (info.syncing ? 'Syncing…' : info.lastSync ? 'Last checked ' + new Date(info.lastSync).toLocaleString() : 'Waiting for the first sync.') +
          ' ' + info.pending + ' pending.' : 'Sync is off. Existing cloud copies stay in your account.')}</p>
      </div>
      <div className="cloud-actions">
        <button className="cloud-primary" disabled={busy || !info} onClick={() => send({ type: 'enable', enabled: !info?.enabled })}>
          {info?.enabled ? 'Pause sync' : 'Enable sync'}
        </button>
        {info?.enabled && <button disabled={busy || info.syncing} onClick={() => send({ type: 'sync' })}>Sync now</button>}
      </div>
    </div>
    {info?.issue && <p role="alert">{info.issue}</p>}
    {info?.enabled && info.blocked.length > 0 && <div>
      <h3>Some records need attention</h3>
      <p>These changes are saved only on this device. Other changes can still sync.</p>
      <ul>{info.blocked.map(({kind,id,reason}, i) =>
        <li key={kind + id + i}><strong>{names[kind] ?? 'Record'}</strong> · {id} · {reason}</li>
      )}</ul>
      <p>Correct the original record or import a corrected copy from Trends &amp; export. Edits retry automatically. Choose Sync now to recheck pending changes.</p>
    </div>}
    {info?.enabled && info.conflicts.length > 0 && <div>
      <h3>Review changes</h3>
      <p>These records changed on more than one device. Scout kept both versions for review.</p>
      {info.conflicts.map(conflict => {
        const { kind, id, revision, mutation } = conflict;
        return <Comparison key={kind + id + revision + mutation} conflict={conflict} busy={busy}
          choose={use => send({ type: 'resolve', kind, id, revision, mutation, use })} />;
      })}
    </div>}
    <div className="cloud-settings-row">
      {photo ? <img src={photo} alt="Account profile" /> : <UserRound size={23} aria-hidden />}
      <div>
        <h3>Account photo</h3>
        <p>Upload a JPEG or PNG up to 5 MB. Scout sends a smaller copy to private Cloudinary storage. Uploading replaces your current photo.</p>
        {photo === null && <p role="status">You have no profile photo.</p>}
      </div>
      <div className="cloud-actions">
        {photo === undefined && <button disabled={busy} onClick={() => send({ type: 'avatar', action: 'load' })}>View photo</button>}
        {!confirmRemove && <button disabled={busy} onClick={() => send({ type: 'avatar', action: 'choose' })}>Upload photo</button>}
        {photo && (confirmRemove ? <>
          <button disabled={busy} onClick={() => send({ type: 'avatar', action: 'remove' })}>Delete photo from account</button>
          <button disabled={busy} onClick={() => setConfirmRemove(false)}>Cancel</button>
        </> : <button disabled={busy} onClick={() => setConfirmRemove(true)}>Remove</button>)}
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
  </section>;
}

import { createContext, lazy, Suspense, useContext, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Scout } from './Scout.js';
import type { AccountStatus } from '../shared/account.js';
import './account.css';

const CloudSettings = lazy(() => import('./CloudSettings.js').then(module => ({ default: module.CloudSettings })));
const Profile = createContext<AccountStatus | null>(null);

export function AccountGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AccountStatus | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let alive = true;
    window.cys.account({ action: 'status' }).then(
      response => { if (alive) setState(response); },
      () => { if (alive) setUnavailable(true); }
    );
    return () => { alive = false; };
  }, []);
  if (unavailable) return <main className="account-gate"><p role="alert">Account access failed. Restart CaughtYouSlacking to try again.</p></main>;
  if (!state || state.mode === 'switching') return <main className="account-gate" aria-busy="true" />;
  if (state.mode === 'locked') return <SignIn initial={state} />;
  return <Profile.Provider value={state}>{children}</Profile.Provider>;
}

function SignIn({ initial }: { initial: AccountStatus }) {
  const [register, setRegister] = useState(false);
  const [status, setStatus] = useState(initial);
  const [pending, setPending] = useState(false);

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      const form = event?.currentTarget;
      const fields = form && new FormData(form);
      const result = await window.cys.account(fields ? {
        action: register ? 'signUp' : 'signIn',
        email: String(fields.get('email')), password: String(fields.get('password'))
      } : { action: 'openLocal' });
      if (result.notice) {
        setRegister(false);
        const password = form?.elements.namedItem('password');
        if (password instanceof HTMLInputElement) password.value = '';
      }
      setStatus(result);
      if (result.mode !== 'switching') setPending(false);
    } catch {
      setStatus({ ...initial, error: 'Could not reach the account service. Try again.' });
      setPending(false);
    }
  }

  return <main className="account-gate">
    <div className="account-welcome">
      <div className="account-greeting">
        <Scout size={184} mood="happy" />
        <h1>Hi, I’m Scout.</h1>
        <p>Pick up where you left off, get ready to focus, or talk through your next step with me.</p>
      </div>
      <section className="account-access" aria-labelledby="account-title">
        {initial.configured ? <>
          <h2 id="account-title">{register ? 'Create your account' : 'Sign in to CaughtYouSlacking'}</h2>
          <form onSubmit={submit} aria-busy={pending}>
            <label>Email address<input name="email" type="email" required autoComplete="email" maxLength={254} /></label>
            <label>Password<input name="password" type="password" required minLength={register ? 8 : 1} maxLength={1024}
              autoComplete={register ? 'new-password' : 'current-password'} /></label>
            {register && <p>Use at least 8 characters. We’ll email you a confirmation link.</p>}
            <button className="account-submit" type="submit" disabled={pending}>
              {pending ? 'Please wait…' : register ? 'Create account' : 'Sign in'}
            </button>
            <button className="account-link" type="button" disabled={pending}
              onClick={() => { setRegister(!register); setStatus(initial); }}>
              {register ? 'I already have an account' : 'Create an account'}
            </button>
          </form>
          <p className="account-privacy"><ShieldCheck size={19} aria-hidden="true" /> After sign-in, you can work offline on this Windows profile. Sign out before sharing your computer.</p>
        </> : <>
          <h2 id="account-title">Sign-in needs setup</h2>
          <p>This copy of CaughtYouSlacking is missing its account connection. Install a configured build to sign in.</p>
          <details><summary>Developer setup</summary>
            <p>In the app’s .env file, set MAIN_VITE_SUPABASE_URL and MAIN_VITE_SUPABASE_PUBLISHABLE_KEY. Enable email confirmation in Supabase and rebuild the desktop app.</p>
          </details>
        </>}
        {status.notice && <p role="status">{status.notice}</p>}
        {status.error && <p role="alert">{status.error}</p>}
        {initial.hasLocal && <button className="account-link" type="button" disabled={pending} onClick={() => void submit()}>
          Open existing device profile
        </button>}
      </section>
    </div>
  </main>;
}

export function AccountSettings() {
  const profile = useContext(Profile);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  if (!profile) return null;
  const local = profile.mode === 'local';
  const signOut = async () => {
    setPending(true);
    try {
      const result = await window.cys.account({ action: 'signOut' });
      if (result.mode === 'switching') return;
      setError(result.error || 'Could not change profiles.');
    } catch { setError('Could not change profiles. Check your connection and try again.'); }
    setPending(false);
  };
  return <>
    <section className="panel account-settings" aria-labelledby="profile-account">
      <div>
        <h3 id="profile-account">{local ? 'Device profile' : profile.email}</h3>
        <p>{local ? 'Your original data stays on this computer. Signing in opens a separate profile.' :
          'Your work stays available offline on this Windows profile. Signing out pauses your session and restarts the app.'}</p>
        {!profile.configured && <p>Account access requires a build with Supabase configured.</p>}
        {error && <p role="alert">{error}</p>}
      </div>
      {profile.configured && <button type="button" className="account-submit" disabled={pending} onClick={signOut}>
        {pending ? 'Restarting…' : local ? 'Go to sign-in' : 'Sign out'}
      </button>}
    </section>
    {!local && <Suspense fallback={<p role="status">Checking sync…</p>}><CloudSettings /></Suspense>}
  </>;
}

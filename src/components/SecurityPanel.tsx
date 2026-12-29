import React from 'react';
import { api, ApiError, AdminSessionInfo } from '../api/client';

/**
 * Server Admin > Security (v0.15.0): the owner's two-step verification (authenticator app,
 * with one-time backup codes for a lost phone), and the sessions signed in to this login,
 * which can be signed out from here.
 */
const card = 'bg-white border border-stone-200 rounded-xl p-5 space-y-3 shadow-sm';
const h3 = 'text-sm font-display font-bold text-stone-850 uppercase tracking-wide';
const btn = 'px-3 py-2 rounded-lg bg-[#3F1C1A] text-[#EDD7A1] text-xs font-tech font-bold uppercase tracking-wider cursor-pointer disabled:opacity-40';
const btn2 = 'px-3 py-2 rounded-lg border border-stone-300 text-xs font-tech font-bold uppercase tracking-wider text-stone-700 cursor-pointer disabled:opacity-40';
const input = 'bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs';

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Could not reach the server. Check the internet connection.');

/** "Chrome on Windows" from the browser's description. */
function deviceName(ua: string): string {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  if (/; wv\)/.test(ua) || /Capacitor/.test(ua)) return `KDS app${os ? ` on ${os}` : ''}`;
  return os ? `${browser} on ${os}` : browser;
}
const when = (iso: string) => {
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  return d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export function SecurityPanel({ hidden }: { hidden: boolean }) {
  const [tf, setTf] = React.useState<{ available: boolean; enabled: boolean; backupCodesLeft: number } | null>(null);
  const [sessions, setSessions] = React.useState<AdminSessionInfo[] | null>(null);
  const [idleMinutes, setIdleMinutes] = React.useState<number | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [msg, setMsg] = React.useState<{ tf?: string; sessions?: string }>({});
  // Two-step set-up and changes
  const [mode, setMode] = React.useState<'idle' | 'password' | 'scan' | 'codes' | 'newcodes' | 'off'>('idle');
  const [password, setPassword] = React.useState('');
  const [code, setCode] = React.useState('');
  const [setup, setSetup] = React.useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [codes, setCodes] = React.useState<string[] | null>(null);

  const load = React.useCallback(async () => {
    try { setTf(await api.get2fa()); } catch (e) { setMsg(m => ({ ...m, tf: errText(e) })); }
    try { const r = await api.listSessions(); setSessions(r.sessions); setIdleMinutes(r.idleMinutes); } catch (e) { setMsg(m => ({ ...m, sessions: errText(e) })); }
  }, []);
  // Loaded when the section is opened, so the list is current.
  React.useEffect(() => { if (!hidden) load(); }, [hidden, load]);

  const run = async (key: 'tf' | 'sessions', fn: () => Promise<string | void>) => {
    setBusy(key);
    setMsg(m => ({ ...m, [key]: undefined }));
    try { const r = await fn(); if (r) setMsg(m => ({ ...m, [key]: r })); }
    catch (e) { setMsg(m => ({ ...m, [key]: errText(e) })); }
    finally { setBusy(null); }
  };
  const reset = () => { setMode('idle'); setPassword(''); setCode(''); setSetup(null); };

  return (
    <div hidden={hidden} className="space-y-4" id="security-section">
      {tf?.available && (
        <div className={card} id="two-step-card">
          <h3 className={h3}>Two-step verification</h3>
          <p className="text-xs text-stone-600">
            After the password, the owner login also asks for a 6-digit code from an authenticator app on your phone
            (Google Authenticator, Microsoft Authenticator or similar). Backup codes let you in if the phone is lost.
          </p>
          <p className="text-xs font-bold text-stone-800" id="two-step-status">
            {tf.enabled ? `On. ${tf.backupCodesLeft} backup code${tf.backupCodesLeft === 1 ? '' : 's'} left.` : 'Off.'}
          </p>

          {!tf.enabled && mode === 'idle' && (
            <button type="button" id="btn-2fa-start" className={btn} onClick={() => { setMode('password'); setMsg(m => ({ ...m, tf: undefined })); }}>Turn on</button>
          )}
          {!tf.enabled && mode === 'password' && (
            <div className="flex flex-wrap items-center gap-2">
              <input id="input-2fa-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" className={input} autoFocus />
              <button type="button" id="btn-2fa-continue" className={btn} disabled={busy === 'tf' || !password}
                onClick={() => run('tf', async () => { const r = await api.setup2fa(password); setSetup({ secret: r.secret, qrDataUrl: r.qrDataUrl }); setPassword(''); setMode('scan'); })}>
                Continue
              </button>
              <button type="button" className={btn2} onClick={reset}>Cancel</button>
            </div>
          )}
          {!tf.enabled && mode === 'scan' && setup && (
            <div className="space-y-2" id="two-step-scan">
              <p className="text-xs text-stone-700">1. In the authenticator app, add an account and scan this code.</p>
              <img src={setup.qrDataUrl} alt="QR code for the authenticator app" className="h-44 w-44 border border-stone-200 rounded-lg bg-white" id="img-2fa-qr" />
              <p className="text-[11px] text-stone-500">Can't scan? Type this key into the app instead: <span className="font-mono font-bold text-stone-800 select-all" id="text-2fa-secret">{setup.secret}</span></p>
              <p className="text-xs text-stone-700">2. Enter the 6-digit code the app shows.</p>
              <div className="flex flex-wrap items-center gap-2">
                <input id="input-2fa-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="6-digit code" inputMode="numeric" autoComplete="one-time-code" className={`${input} font-mono tracking-widest`} />
                <button type="button" id="btn-2fa-enable" className={btn} disabled={busy === 'tf' || code.trim().length < 6}
                  onClick={() => run('tf', async () => { const r = await api.enable2fa(code.trim()); setCodes(r.backupCodes); setCode(''); setSetup(null); setMode('codes'); setTf(await api.get2fa()); })}>
                  Turn on
                </button>
                <button type="button" className={btn2} onClick={reset}>Cancel</button>
              </div>
            </div>
          )}
          {(mode === 'codes' || mode === 'newcodes') && codes && (
            <div className="space-y-2 border border-amber-200 bg-amber-50 rounded-lg p-3" id="two-step-backup-codes">
              <p className="text-xs font-bold text-stone-800">Your backup codes</p>
              <p className="text-[11px] text-stone-600">Each one works once, in place of the app's code. Save them somewhere safe now: they won't be shown again.</p>
              <div className="grid grid-cols-2 gap-1 font-mono text-xs text-stone-900 select-all" id="list-backup-codes">
                {codes.map(c => <span key={c}>{c}</span>)}
              </div>
              <button type="button" id="btn-2fa-codes-done" className={btn} onClick={() => { setCodes(null); reset(); }}>I've saved them</button>
            </div>
          )}
          {tf.enabled && mode === 'idle' && (
            <div className="flex flex-wrap gap-2">
              <button type="button" id="btn-2fa-new-codes" className={btn2} onClick={() => { setMode('newcodes'); setCodes(null); setMsg(m => ({ ...m, tf: undefined })); }}>New backup codes</button>
              <button type="button" id="btn-2fa-off" className={btn2} onClick={() => { setMode('off'); setMsg(m => ({ ...m, tf: undefined })); }}>Turn off</button>
            </div>
          )}
          {tf.enabled && mode === 'newcodes' && !codes && (
            <div className="flex flex-wrap items-center gap-2">
              <input id="input-2fa-newcodes-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code from the app" inputMode="numeric" className={`${input} font-mono tracking-widest`} autoFocus />
              <button type="button" id="btn-2fa-newcodes" className={btn} disabled={busy === 'tf' || code.trim().length < 6}
                onClick={() => run('tf', async () => { const r = await api.newBackupCodes(code.trim()); setCode(''); setCodes(r.backupCodes); setTf(await api.get2fa()); return 'The old backup codes no longer work.'; })}>
                Make new codes
              </button>
              <button type="button" className={btn2} onClick={reset}>Cancel</button>
            </div>
          )}
          {tf.enabled && mode === 'off' && (
            <div className="flex flex-wrap items-center gap-2">
              <input id="input-2fa-off-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" className={input} autoFocus />
              <input id="input-2fa-off-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code or backup code" className={`${input} font-mono`} />
              <button type="button" id="btn-2fa-off-confirm" className={btn} disabled={busy === 'tf' || !password || !code.trim()}
                onClick={() => run('tf', async () => { await api.disable2fa(password, code.trim()); reset(); setTf(await api.get2fa()); return 'Two-step verification is off. The login asks for the password only.'; })}>
                Turn off
              </button>
              <button type="button" className={btn2} onClick={reset}>Cancel</button>
            </div>
          )}
          {msg.tf && <p className="text-xs font-mono text-stone-700" id="two-step-message">{msg.tf}</p>}
        </div>
      )}

      <div className={card} id="sessions-card">
        <h3 className={h3}>Signed in</h3>
        <p className="text-xs text-stone-600">
          Where this login is signed in right now. Sign out anything you don't recognise.
          {idleMinutes ? ` A session ends by itself after ${idleMinutes} minutes with no activity.` : ''}
        </p>
        <div className="space-y-1.5" id="list-sessions">
          {(sessions || []).map(x => (
            <div key={x.id} className="flex items-center justify-between gap-2 bg-stone-50 border border-stone-200 rounded-lg px-3 py-2 text-xs" id={`session-${x.id}`}>
              <div>
                <p className="font-bold text-stone-800">{deviceName(x.userAgent)}{x.current ? ' · this session' : ''}</p>
                <p className="text-[10px] text-stone-500">Active {when(x.lastSeenAt)} · signed in {when(x.createdAt)}{x.ip ? ` · ${x.ip}` : ''}</p>
              </div>
              {!x.current && (
                <button type="button" id={`btn-session-revoke-${x.id}`} className={btn2} disabled={busy === 'sessions'}
                  onClick={() => run('sessions', async () => { await api.revokeSession(x.id); await load(); return 'Signed out.'; })}>
                  Sign out
                </button>
              )}
            </div>
          ))}
        </div>
        <button type="button" id="btn-logout-others" className={btn} disabled={busy === 'sessions' || !(sessions || []).some(x => !x.current)}
          onClick={() => run('sessions', async () => { const r = await api.logoutOthers(); await load(); return `Signed out everywhere else (${r.signedOut}).`; })}>
          Sign out everywhere else
        </button>
        <p className="text-[11px] text-stone-500">Kitchen screens don't use this login: unpair a screen under Screens to stop it.</p>
        {msg.sessions && <p className="text-xs font-mono text-stone-700" id="sessions-message">{msg.sessions}</p>}
      </div>
    </div>
  );
}

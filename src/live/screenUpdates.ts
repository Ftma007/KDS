// Screen updates without a new APK (Android app only).
// 1. Tells the app the screens are up. The app undoes a new copy that never gets this far.
// 2. Now and then reads the update list on the live site. A build made for this same server
//    and newer than the one running is downloaded and checked by the app, and used the next
//    time the app starts. Nothing changes while the screens are in use.
// In a browser, or in an app without the update helper, this does nothing.

export interface UpdateManifest {
  format: number;
  id: string;
  builtAt: number;
  apiUrl: string;
  files: { path: string; sha256: string; size: number }[];
}

const FIRST_CHECK_MS = 60_000;      // after the screens settle
// Sufra's screens are published on its live site. Built into the code (not just the APK build), so every
// copy, including one downloaded from the live site, keeps checking. Other servers: VITE_UPDATE_URL.
const SUFRA_API = 'https://sufra-kds-backend.onrender.com/api';
const SUFRA_UPDATES = 'https://sufra-kds-live.onrender.com/update/manifest.json';

export function updateUrlFor(apiUrl: string, configured?: string): string {
  if (configured) return configured;
  return apiUrl === SUFRA_API ? SUFRA_UPDATES : '';
}
const CHECK_EVERY_MS = 30 * 60_000;

/** True when remote is a usable, newer build for this same server than the one running. */
export function isNewerUsable(local: UpdateManifest | null, remote: any, apiUrl: string): remote is UpdateManifest {
  if (!local || !apiUrl) return false;
  if (!remote || remote.format !== 1 || typeof remote.id !== 'string' || !/^[a-f0-9]{16,64}$/.test(remote.id)) return false;
  if (remote.apiUrl !== apiUrl || local.apiUrl !== apiUrl) return false;
  if (typeof remote.builtAt !== 'number' || !(remote.builtAt > local.builtAt)) return false;
  if (remote.id === local.id) return false;
  if (!Array.isArray(remote.files) || !remote.files.some((f: any) => f && f.path === 'index.html')) return false;
  return true;
}

let started = false;

export function startScreenUpdates() {
  if (started) return;
  started = true;
  const up = (window as any).Capacitor?.Plugins?.KdsUpdate;
  if (!up || typeof up.ready !== 'function' || typeof up.check !== 'function' || typeof up.download !== 'function') return;
  up.ready().catch(() => { /* nothing to confirm */ });

  const apiUrl = import.meta.env.VITE_API_URL || '';
  const url = updateUrlFor(apiUrl, import.meta.env.VITE_UPDATE_URL);
  if (!/^https:\/\//.test(url) || !apiUrl) return;

  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      const local: UpdateManifest | null = await fetch('/update/manifest.json', { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : null)).catch(() => null);
      const { text } = await up.check({ url });
      const remote = JSON.parse(text);
      if (!isNewerUsable(local, remote, apiUrl)) return;
      const status = typeof up.status === 'function' ? await up.status().catch(() => null) : null;
      if (status && status.stagedId === remote.id) return;
      await up.download({ baseUrl: new URL('../', url).href, id: remote.id, files: remote.files, manifest: text });
    } catch {
      /* offline, not published yet, or refused: try again later */
    } finally {
      busy = false;
    }
  };
  window.setTimeout(run, FIRST_CHECK_MS);
  window.setInterval(run, CHECK_EVERY_MS);
}

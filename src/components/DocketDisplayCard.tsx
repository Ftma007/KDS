import React from 'react';
import { DocketDisplay } from '../types';

/**
 * Server Admin > Docket display (v0.17.0): the client's Lightspeed screen settings, for every
 * screen of this venue. Docket colour alerts, the pre-order delay, and how dockets are laid out.
 */
const card = 'bg-white border border-stone-200 rounded-xl p-5 space-y-4 shadow-sm';
const h3 = 'text-sm font-display font-bold text-stone-850 uppercase tracking-wide';
const btn = 'px-3 py-2 rounded-lg bg-[#3F1C1A] text-[#EDD7A1] text-xs font-tech font-bold uppercase tracking-wider cursor-pointer disabled:opacity-40';
const input = 'bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs w-20';
const select = 'bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs';
const row = 'flex flex-wrap items-center justify-between gap-3 py-2 border-t border-stone-100';
const label = 'text-xs font-bold text-stone-800';
const help = 'text-[11px] text-stone-500 max-w-[560px]';

export function DocketDisplayCard({ hidden, value, onSave }: { hidden: boolean; value: DocketDisplay; onSave: (next: DocketDisplay) => Promise<string> }) {
  const [d, setD] = React.useState<DocketDisplay>(value);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<string | null>(null);
  // Picks up the saved values (another device may change them).
  React.useEffect(() => { setD(value); }, [value]);
  const set = <K extends keyof DocketDisplay>(k: K, v: DocketDisplay[K]) => { setD(prev => ({ ...prev, [k]: v })); setMsg(null); };
  const num = (k: keyof DocketDisplay, max: number) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const n = Math.max(0, Math.min(max, Math.round(Number(e.target.value) || 0)));
    set(k, n as never);
  };
  const toggle = (k: 'preorderDelayEnabled' | 'longDockets' | 'bumpAllButton', id: string) => (
    <button type="button" id={id} onClick={() => set(k, !d[k])}
      className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${d[k] ? 'bg-emerald-50 text-emerald-700 border-emerald-300' : 'bg-white text-stone-600 border-stone-300'}`}>
      {d[k] ? 'On' : 'Off'}
    </button>
  );
  const alertsOk = !(d.docketAlert1Minutes && d.docketAlert2Minutes && d.docketAlert2Minutes <= d.docketAlert1Minutes);

  return (
    <div hidden={hidden} className="space-y-4" id="docket-display-section">
      <div className={card} id="docket-alerts-card">
        <h3 className={h3}>Docket colour alerts</h3>
        <p className={help}>A docket starts blue, turns amber at the first alert and red (urgent) at the second. 0 turns an alert off.</p>
        <div className={row}>
          <span className={label}>Minutes to the first alert (amber)</span>
          <input id="input-alert1-minutes" type="number" min={0} max={240} value={d.docketAlert1Minutes} onChange={num('docketAlert1Minutes', 240)} className={input} />
        </div>
        <div className={row}>
          <span className={label}>Minutes to the second alert (red)</span>
          <input id="input-alert2-minutes" type="number" min={0} max={240} value={d.docketAlert2Minutes} onChange={num('docketAlert2Minutes', 240)} className={input} />
        </div>
        {!alertsOk && <p className="text-xs font-bold text-rose-600" id="alerts-order-error">The second alert must come after the first.</p>}
      </div>

      <div className={card} id="preorder-card">
        <h3 className={h3}>Pre-orders</h3>
        <p className={help}>
          Online orders scheduled for a later pickup stay off the screens until shortly before pickup. Orders for now are not affected.
          The docket's timer starts when it appears.
        </p>
        <div className={row}>
          <span className={label}>Pre-order delay</span>
          {toggle('preorderDelayEnabled', 'btn-preorder-delay')}
        </div>
        <div className={row}>
          <span>
            <span className={label}>Minutes before pickup it appears</span>
            <span className={`${help} block`}>E.g. 120: an order for 1:00 PM appears at 11:00 AM.</span>
          </span>
          <input id="input-preorder-minutes" type="number" min={0} max={1440} value={d.preorderMinutes} onChange={num('preorderMinutes', 1440)} className={input} disabled={!d.preorderDelayEnabled} />
        </div>
        <div className={row}>
          <span>
            <span className={label}>Extra seconds per docket already on screen</span>
            <span className={`${help} block`}>A busy screen sees pre-orders earlier: 10 dockets on screen with 30 seconds each adds 5 minutes.</span>
          </span>
          <input id="input-preorder-seconds" type="number" min={0} max={600} value={d.preorderSecondsPerDocket} onChange={num('preorderSecondsPerDocket', 600)} className={input} disabled={!d.preorderDelayEnabled} />
        </div>
      </div>

      <div className={card} id="screen-layout-card">
        <h3 className={h3}>Screen layout</h3>
        <div className={row}>
          <span>
            <span className={label}>Dockets across the screen</span>
            <span className={`${help} block`}>Fewer dockets means wider dockets. "As many as fit" is how screens work now.</span>
          </span>
          <select id="select-dockets-per-screen" value={d.docketsPerScreen} onChange={(e) => set('docketsPerScreen', Number(e.target.value))} className={select}>
            <option value={0}>As many as fit</option>
            {[2, 3, 4, 5, 6, 7, 8].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
        <div className={row}>
          <span>
            <span className={label}>Long dockets</span>
            <span className={`${help} block`}>On: one docket per column, using the full screen height (one row of dockets at a time). Off: dockets stack in each column.</span>
          </span>
          {toggle('longDockets', 'btn-long-dockets')}
        </div>
        <div className={row}>
          <span>
            <span className={label}>Group items by</span>
            <span className={`${help} block`}>Station is how dockets show now. Category uses the Square categories.</span>
          </span>
          <select id="select-group-items-by" value={d.groupItemsBy} onChange={(e) => set('groupItemsBy', e.target.value as DocketDisplay['groupItemsBy'])} className={select}>
            <option value="station">Station</option>
            <option value="category">Category</option>
            <option value="none">None</option>
          </select>
        </div>
        <div className={row}>
          <span className={label}>Product font size</span>
          <select id="select-product-font" value={d.productFontSize} onChange={(e) => set('productFontSize', e.target.value as DocketDisplay['productFontSize'])} className={select}>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </select>
        </div>
        <div className={row}>
          <span>
            <span className={label}>Note font size</span>
            <span className={`${help} block`}>Order notes and item modifiers.</span>
          </span>
          <select id="select-note-font" value={d.noteFontSize} onChange={(e) => set('noteFontSize', e.target.value as DocketDisplay['noteFontSize'])} className={select}>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </select>
        </div>
        <div className={row}>
          <span>
            <span className={label}>Bump all button</span>
            <span className={`${help} block`}>An item with more than one unit gets a "Bump all" button (Packing &amp; Pass: "Pack all") that does every remaining unit in one tap.</span>
          </span>
          {toggle('bumpAllButton', 'btn-bump-all-setting')}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button type="button" id="btn-save-docket-display" className={btn} disabled={busy || !alertsOk}
          onClick={async () => {
            setBusy(true); setMsg(null);
            try { setMsg(await onSave(d)); } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
          }}>
          Save docket display
        </button>
        {msg && <p className="text-xs font-mono text-stone-700" id="docket-display-message">{msg}</p>}
      </div>
    </div>
  );
}

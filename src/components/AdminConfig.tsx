import React from 'react';
import { KDSConfig, KDSStation, Printer, MenuItem, isPackingStationObj, categoryStationIds, routingValue } from '../types';
import { Settings, Save, AlertTriangle, Plus, Trash2, Printer as PrinterIcon, RefreshCw, Eye, Link2, ListChecks, ChevronDown, ChevronRight } from 'lucide-react';

interface AdminConfigProps {
  config: KDSConfig;
  printers: Printer[];
  menuItems: MenuItem[];
  onConfigChange: (newConfig: KDSConfig) => void;
  onPrinterAdd: (printer: Printer) => void;
  onPrinterDelete: (printerId: string) => void;
  venueName?: string | null; // live only
  onVenueNameSave?: (name: string) => void; // live only: shown only when provided
  square?: {
    status: { configured: boolean; configProblem?: string | null; connected: boolean; environment?: string; businessName?: string;
      locationId?: string | null; locationName?: string | null; locations?: { id: string; name: string }[] } | null;
    busy: boolean;
    link: string | null;
    message: string | null;
    onConnect: () => void;
    onRefresh: () => void;
    onImport: () => void;
    onDisconnect: () => void;
    onSetLocation: (id: string) => void;
  }; // live only
  stationMenu?: {
    onSave: (routing: Record<string, string | string[]>, items: { id: string; stationIds: string[] }[]) => Promise<string>;
  }; // live only: what each station shows (categories and single items)
  itemRouting?: {
    onPreview: (text: string) => Promise<{ name: string; stationId: string | null; stationName: string | null; matched: string[]; unknownItems: string[] }[]>;
    onApply: (text: string, createMissingStations: boolean) => Promise<string>;
  }; // live only
  allowDeleteStations?: boolean; // live only: Delete button on each station except Packing & Pass
  onClearActiveOrders?: () => Promise<string>; // live only
  liveExtras?: {
    stockSync: { enabled: boolean; connected: boolean; writeAccess: boolean; onToggle: (on: boolean) => Promise<string>; onAllowWrite?: () => Promise<{ message: string; url: string }>; onCheck?: () => Promise<string> };
    printing?: { everyItem: boolean; wholeOrder: boolean; onChange: (patch: { everyItem?: boolean; wholeOrder?: boolean }) => Promise<string> };
    combos: { current: string[]; onPreview: (text: string) => Promise<{ matched: string[]; unknown: string[] }>; onSave: (text: string) => Promise<string> };
    onChangePassword: (currentPassword: string, newPassword: string) => Promise<string>;
    venues?: {
      role: 'owner' | 'manager';
      platformAdmin: boolean;
      list: { id: string; name: string }[];
      currentId: string | null;
      onAdd: (name: string) => Promise<string>;
      onConnectBusiness: () => Promise<string>;
      onRefreshVenues: () => Promise<string>;
      loadLogins: () => Promise<{ id: string; name: string; email: string; role: 'owner' | 'manager'; venueIds: string[]; active: boolean }[]>;
      onAddManager: (b: { name: string; email: string; password: string; venueIds: string[] }) => Promise<string>;
      onUpdateManager: (id: string, b: { venueIds?: string[]; active?: boolean; password?: string }) => Promise<string>;
      loadCompanies: () => Promise<{ id: string; name: string; venues: number; ownerEmail: string | null; mine: boolean }[]>;
      onAddCompany: (b: { name: string; venueName: string; ownerName: string; ownerEmail: string; ownerPassword: string }) => Promise<string>;
    };
    screens: { load: () => Promise<{ id: string; label: string; role: string; station: string; status: string; lastSeenAt?: string }[]>; onUnpair: (id: string) => Promise<void>; onRename: (id: string, label: string) => Promise<void> };
    alerts: {
      enabled: boolean; emails: string[]; emailReady: boolean;
      sender: { email: string; passwordSet: boolean; host: string; port: number };
      onSaveSender: (body: { alertFromEmail: string; alertFromPassword?: string; alertSmtpHost: string; alertSmtpPort: number }) => Promise<string>;
      stations: { id: string; name: string; minutes: number }[];
      onSave: (enabled: boolean, emails: string, minutes: Record<string, number>) => Promise<string>;
      onTest: (emails: string) => Promise<string>;
    };
  }; // live only
  printerSetup?: {
    printers: Printer[];
    canTestPrint: boolean;
    onSave: (id: string, body: { ipAddress: string; port: number; paperWidthMm: 58 | 80; commandMode: 'starprnt' | 'stargraphic' }) => Promise<string>;
    onTestPrint: (printer: Printer) => Promise<string>;
  }; // live only
}

export const AdminConfig: React.FC<AdminConfigProps> = ({
  config,
  printers,
  menuItems,
  onConfigChange,
  onPrinterAdd,
  venueName,
  onVenueNameSave,
  square,
  itemRouting,
  stationMenu,
  allowDeleteStations,
  onClearActiveOrders,
  liveExtras,
  printerSetup,
  onPrinterDelete,
}) => {
  const [stations, setStations] = React.useState<KDSStation[]>(config.stations);
  const [routing, setRouting] = React.useState<Record<string, string | string[]>>(config.categoryRouting);
  const [menuStationId, setMenuStationId] = React.useState<string>('');
  const [openCategories, setOpenCategories] = React.useState<Record<string, boolean>>({});
  const [menuBusy, setMenuBusy] = React.useState(false);
  const [menuMessage, setMenuMessage] = React.useState<string | null>(null);
  const [venueNameDraft, setVenueNameDraft] = React.useState<string>(venueName || '');
  const [irText, setIrText] = React.useState('');
  const [clearBusy, setClearBusy] = React.useState(false);
  const [clearMsg, setClearMsg] = React.useState<string | null>(null);
  const [irPreview, setIrPreview] = React.useState<{ name: string; stationId: string | null; stationName: string | null; matched: string[]; unknownItems: string[] }[] | null>(null);
  const [irBusy, setIrBusy] = React.useState(false);
  const [irCreate, setIrCreate] = React.useState(true);
  const [irMessage, setIrMessage] = React.useState<string | null>(null);
  React.useEffect(() => { setVenueNameDraft(venueName || ''); }, [venueName]);
  const [undoGracePeriod, setUndoGracePeriod] = React.useState<number>(
    config.undoGracePeriodSeconds !== undefined ? config.undoGracePeriodSeconds : 5
  );
  const [fadeEmptyStationOrders, setFadeEmptyStationOrders] = React.useState<boolean>(
    config.fadeEmptyStationOrders !== undefined ? config.fadeEmptyStationOrders : true
  );
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);

  // Sync state if config prop updates externally
  React.useEffect(() => {
    setStations(config.stations);
    setRouting(config.categoryRouting);
    setUndoGracePeriod(config.undoGracePeriodSeconds !== undefined ? config.undoGracePeriodSeconds : 5);
    setFadeEmptyStationOrders(config.fadeEmptyStationOrders !== undefined ? config.fadeEmptyStationOrders : true);
  }, [config]);

  // New Category form states
  const [newStationName, setNewStationName] = React.useState('');
  const [newStationColor, setNewStationColor] = React.useState('orange');
  const [newStationError, setNewStationError] = React.useState<string | null>(null);

  // New Printer form states
  const [newPrinterName, setNewPrinterName] = React.useState('');
  const [newPrinterType, setNewPrinterType] = React.useState<'label' | 'receipt'>('label');

  const handleMoveStation = (index: number, direction: 'up' | 'down') => {
    const newStations = [...stations];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= newStations.length) return;

    const temp = newStations[index];
    newStations[index] = newStations[targetIndex];
    newStations[targetIndex] = temp;

    setStations(newStations);
    onConfigChange({
      ...config,
      stations: newStations,
      categoryRouting: routing,
      displayOrder: newStations.map(s => s.id),
      undoGracePeriodSeconds: undoGracePeriod,
      fadeEmptyStationOrders,
    });
  };

  // The stations an item goes to right now: its own item routing if it has one, otherwise its
  // category's stations (read from the routing on screen, so it updates as boxes are ticked).
  const itemStationIds = (item: MenuItem): string[] =>
    item.hasItemRouting && item.stationIds ? item.stationIds : categoryStationIds(routing, item.category);

  const saveRouting = (updated: Record<string, string | string[]>) => {
    setRouting(updated);
    onConfigChange({
      ...config,
      stations,
      categoryRouting: updated,
      displayOrder: stations.map(s => s.id),
      undoGracePeriodSeconds: undoGracePeriod,
      fadeEmptyStationOrders,
    });
  };

  // Ticks or unticks a station for a whole category (a category can go to several stations).
  // Single items of that category with their own routing follow the tick too, so the category
  // box means "all of it". New items in a ticked category join that station automatically.
  const toggleCategoryStation = async (category: string, stationId: string, turnOn?: boolean) => {
    const current = categoryStationIds(routing, category);
    const on = turnOn !== undefined ? turnOn : !current.includes(stationId);
    const nextIds = on ? [...current, stationId] : current.filter(id => id !== stationId);
    const updated = { ...routing, [category]: routingValue(nextIds) };
    if (!stationMenu) { saveRouting(updated); return; }
    const items = menuItems
      .filter(m => m.category === category && m.hasItemRouting && m.stationIds)
      .map(m => {
        const ids = m.stationIds!.filter(id => id !== stationId);
        return { id: m.id, stationIds: on ? [...ids, stationId] : ids };
      });
    setRouting(updated);
    setMenuBusy(true); setMenuMessage(null);
    try { setMenuMessage(await stationMenu.onSave(updated, items)); }
    catch (e) { setMenuMessage(e instanceof Error ? e.message : 'Not saved.'); setRouting(config.categoryRouting); }
    finally { setMenuBusy(false); }
  };

  // Ticks or unticks one item for a station (live only).
  const toggleItemStation = async (item: MenuItem, stationId: string) => {
    if (!stationMenu) return;
    const current = itemStationIds(item);
    const nextIds = current.includes(stationId) ? current.filter(id => id !== stationId) : [...current, stationId];
    setMenuBusy(true); setMenuMessage(null);
    try { setMenuMessage(await stationMenu.onSave(routing, [{ id: item.id, stationIds: nextIds }])); }
    catch (e) { setMenuMessage(e instanceof Error ? e.message : 'Not saved.'); }
    finally { setMenuBusy(false); }
  };

  // Add a station: as many as the venue needs. New stations go just before Packing &
  // Pass (which stays last), start with Label Printing Off and "Show other stations'
  // items" On, like the existing ones. Names must be unique (pasted lists match by name).
  const handleAddStationSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newStationName.trim().replace(/\s+/g, ' ');
    if (!name) return;
    if (stations.some(s => s.name.trim().toLowerCase() === name.toLowerCase())) {
      setNewStationError(`There is already a station called "${name}".`);
      return;
    }
    const newStation: KDSStation = {
      id: `st-${Date.now()}`,
      name,
      color: newStationColor,
      printerId: '',
      labelPrintingEnabled: false,
      showOtherStationItems: true,
      independentBumping: true,
    };
    const packIdx = stations.findIndex(s => isPackingStationObj(s));
    const updatedStations = packIdx >= 0
      ? [...stations.slice(0, packIdx), newStation, ...stations.slice(packIdx)]
      : [...stations, newStation];
    setStations(updatedStations);
    onConfigChange({
      ...config,
      stations: updatedStations,
      categoryRouting: routing,
      displayOrder: updatedStations.map(s => s.id),
      undoGracePeriodSeconds: undoGracePeriod,
      fadeEmptyStationOrders,
    });
    setNewStationName('');
    setNewStationError(null);
    setSuccessMessage(`Station "${name}" added.`);
    setTimeout(() => setSuccessMessage(null), 2500);
  };

  const handleSave = () => {
    onConfigChange({
      ...config,
      stations,
      categoryRouting: routing,
      displayOrder: stations.map(s => s.id),
      undoGracePeriodSeconds: undoGracePeriod,
      fadeEmptyStationOrders,
    });
    setSuccessMessage('KDS Configuration & Timing parameters saved securely!');
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  const handleAddPrinterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPrinterName.trim()) return;

    const newPrinter: Printer = {
      id: `pr-${Math.random().toString(36).substr(2, 5)}`,
      name: newPrinterName.trim(),
      type: newPrinterType,
      status: 'online',
    };

    onPrinterAdd(newPrinter);
    setNewPrinterName('');
  };

  // Server Admin sections (redesign). Only sections this system has are listed.
  const adminGroups: { name: string; items: { key: string; label: string; blurb: string }[] }[] = [
    { name: 'BUSINESS', items: [
      ...(liveExtras?.venues ? [{ key: 'venues', label: 'Venues', blurb: 'Connect a Square business and each of its locations becomes a venue, with its menu. Refresh venues adds new locations.' }] : []),
      ...(liveExtras?.venues && liveExtras.venues.role === 'owner' ? [{ key: 'managers', label: 'Manager logins', blurb: 'A manager only sees the venues you tick. Switching a login off locks it out straight away.' }] : []),
      ...(liveExtras?.venues?.platformAdmin ? [{ key: 'companies', label: 'Companies', blurb: 'Another business using the KDS gets its own owner login, venues and managers, completely separate.' }] : []),
      ...(liveExtras ? [{ key: 'password', label: 'Change admin password', blurb: 'At least 10 characters.' }] : []),
    ] },
    { name: 'SQUARE', items: [
      ...(square ? [{ key: 'square', label: 'Square', blurb: 'Connect this venue\u2019s Square business so its orders come straight to the screens.' }] : []),
      ...(liveExtras ? [{ key: 'oos', label: 'Out of stock in Square', blurb: 'When on, marking an item out of stock on the KDS also marks it sold out in Square, and back in stock makes it available again.' }] : []),
      ...(liveExtras ? [{ key: 'combos', label: 'Combo items', blurb: 'Combos made in Square are picked up automatically. This list is only for deals made with modifiers.' }] : []),
    ] },
    { name: 'KITCHEN', items: [
      { key: 'stations', label: 'Kitchen stations', blurb: 'Station names, printer, colour, label printing, other stations\u2019 items, independent bumping, and order on screen.' },
      { key: 'routing', label: 'Routing', blurb: 'Which stations each category goes to (new items added in Square follow their category), and single-item choices for each station. An item can go to more than one station. Packing & Pass always shows every item.' },
      { key: 'timing', label: 'Timing & undo', blurb: 'How long a bump can be undone before anything prints and the customer screen updates.' },
      { key: 'empty', label: 'Empty orders', blurb: 'How orders with nothing for a station show on that station\u2019s screen.' },
      ...(onClearActiveOrders ? [{ key: 'orders', label: 'Current orders', blurb: 'Clear every order on the screens without printing anything.' }] : []),
    ] },
    { name: 'PRINTING', items: [
      ...(liveExtras?.printing ? [{ key: 'printing', label: 'Printing', blurb: 'What the Packing & Pass printer prints when items are bumped there: each item\u2019s docket, the whole-order docket on the last item, or both.' }] : []),
      ...(printerSetup ? [{ key: 'printerconn', label: 'Printer connection', blurb: 'Where the Packing & Pass app prints: each printer\u2019s network address and paper.' }] : []),
      { key: 'printers', label: 'Printers', blurb: 'The printers this venue has, and which kind each one is.' },
    ] },
    ...(liveExtras ? [
      { name: 'ALERTS', items: [{ key: 'alerts', label: 'Make-time alerts', blurb: 'Email someone when an order takes too long at a station, and the account the alerts are sent from.' }] },
      { name: 'SCREENS', items: [{ key: 'screens', label: 'Screens', blurb: 'The screens paired to this venue. Unpair one to stop it showing orders.' }] },
    ] : []),
  ].filter(g => g.items.length > 0);
  const allSections = adminGroups.flatMap(g => g.items);
  const [section, setSection] = React.useState<string>(() => (square ? 'square' : 'stations'));
  const currentSection = allSections.find(x => x.key === section) || allSections[0];
  const inSection = (k: string | string[]) => ([] as string[]).concat(k).includes(currentSection.key);
  const venueLabel = liveExtras?.venues?.list.find(x => x.id === liveExtras.venues!.currentId)?.name || '';

  return (
    <div className="flex gap-0 -m-6 min-h-[calc(100vh)]" id="server-admin">
      {/* Server Admin sections (redesign): every setting kept, grouped like Square's Dashboard */}
      <div className="w-[240px] shrink-0 border-r px-2.5 py-[18px] overflow-y-auto" style={{ borderColor: 'var(--c-line)' }} id="admin-sections">
        <div className="text-xl font-extrabold px-2 pb-2.5">Server Admin</div>
        {adminGroups.map(g => (
          <div key={g.name}>
            <div className="text-[11px] font-extrabold tracking-[.05em] px-2 pt-2.5 pb-1" style={{ color: 'var(--c-sub)' }}>{g.name}</div>
            {g.items.map(it => (
              <button
                key={it.key}
                type="button"
                id={`btn-admin-section-${it.key}`}
                onClick={() => setSection(it.key)}
                className="block w-full text-left h-9 px-2 rounded-md text-[13px] font-semibold cursor-pointer"
                style={{ background: section === it.key ? 'var(--c-on)' : 'transparent', color: 'var(--c-text)' }}
              >
                {it.label}
              </button>
            ))}
          </div>
        ))}
      </div>

      <div className="flex-1 min-w-0 px-7 py-[22px] space-y-4 max-w-[820px]">
        <div>
          {venueLabel && <div className="text-xs mb-1" style={{ color: 'var(--c-sub)' }} id="admin-section-venue">Applies to {venueLabel} only</div>}
          <h1 className="text-[26px] font-extrabold leading-tight" id="admin-section-title">{currentSection.label}</h1>
          <p className="text-sm mt-1 leading-relaxed max-w-[640px]" style={{ color: 'var(--c-sub)' }}>{currentSection.blurb}</p>
        </div>

      {successMessage && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3.5 rounded-xl text-xs font-mono text-center shadow-xs font-bold">
          {successMessage}
        </div>
      )}

      {/* Square connection (live system only) */}
      {square && (
        <div hidden={!inSection('square')} className="bg-white border border-stone-200 rounded-xl p-5 space-y-3 shadow-sm" id="square-card">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-display font-bold text-stone-850 uppercase tracking-wide">Square</h3>
            <span className={`text-[9px] font-mono font-black px-1.5 py-0.5 rounded border uppercase ${
              square.status?.connected ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-stone-100 text-stone-600 border-stone-300'
            }`}>
              {square.status?.connected ? `Connected${square.status.environment === 'sandbox' ? ' (sandbox)' : ''}` : 'Not connected'}
            </span>
          </div>

          {square.status && !square.status.configured && (
            <p className="text-xs text-rose-700 font-mono" id="square-config-problem">Server not ready for Square: {square.status.configProblem}</p>
          )}

          {square.status?.connected ? (
            <>
              <p className="text-xs text-stone-600">
                Orders come from <strong>{square.status.businessName || 'your Square business'}</strong>
                {square.status.locationName ? <> at <strong>{square.status.locationName}</strong></> : null}.
              </p>
              {!square.status.locationId && square.status.locations && (
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono font-bold text-stone-500 uppercase">Location:</span>
                  <select
                    id="select-square-location"
                    defaultValue=""
                    onChange={(e) => e.target.value && square.onSetLocation(e.target.value)}
                    className="bg-white border border-stone-200 text-xs rounded-lg px-2.5 py-1 text-stone-700 font-semibold"
                  >
                    <option value="">Choose this venue's location</option>
                    {square.status.locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button id="btn-square-import-menu" type="button" disabled={square.busy} onClick={square.onImport}
                  className="px-3 py-2 rounded-lg bg-[#3F1C1A] text-[#EDD7A1] text-xs font-tech font-bold uppercase tracking-wider cursor-pointer disabled:opacity-40">
                  Import menu from Square
                </button>
                <button id="btn-square-disconnect" type="button" disabled={square.busy} onClick={square.onDisconnect}
                  className="px-3 py-2 rounded-lg border border-stone-300 text-xs font-tech font-bold uppercase tracking-wider text-stone-600 cursor-pointer disabled:opacity-40">
                  Disconnect
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-xs text-stone-600">Connect this venue's Square business so its orders come straight to the screens. You'll sign in on Square's own page and choose the business.</p>
              <div className="flex flex-wrap gap-2">
                <button id="btn-square-connect" type="button" disabled={square.busy || !square.status?.configured} onClick={square.onConnect}
                  className="px-3 py-2 rounded-lg bg-[#3F1C1A] text-[#EDD7A1] text-xs font-tech font-bold uppercase tracking-wider cursor-pointer disabled:opacity-40">
                  Connect Square
                </button>
                <button id="btn-square-refresh" type="button" disabled={square.busy} onClick={square.onRefresh}
                  className="px-3 py-2 rounded-lg border border-stone-300 text-xs font-tech font-bold uppercase tracking-wider text-stone-600 cursor-pointer disabled:opacity-40">
                  Check connection
                </button>
              </div>
              {square.link && (
                <div className="text-[11px] text-stone-600 bg-stone-50 border border-stone-200 rounded-lg p-2.5 space-y-1.5" id="square-link-box">
                  <p>If Square didn't open, open this link in any browser (it works once, for 10 minutes), then press Check connection:</p>
                  <div className="flex gap-2 items-center">
                    <input readOnly value={square.link} className="flex-1 bg-white border border-stone-200 rounded px-2 py-1 font-mono text-[10px]" onFocus={(e) => e.target.select()} />
                    <button type="button" onClick={() => navigator.clipboard?.writeText(square.link!)} className="px-2 py-1 rounded border border-stone-300 text-[10px] font-bold uppercase cursor-pointer">Copy</button>
                  </div>
                </div>
              )}
            </>
          )}
          {square.message && <p className="text-xs font-mono text-stone-700" id="square-message">{square.message}</p>}
        </div>
      )}

      {/* Printer connection (live system only): where the Packing & Pass app prints */}
      {printerSetup && (
        <div hidden={!inSection('printerconn')} className="bg-white border border-stone-200 rounded-xl p-5 space-y-3 shadow-sm" id="printer-connection-card">
          <h3 className="text-sm font-display font-bold text-stone-850 uppercase tracking-wide">Printer Connection</h3>
          <p className="text-xs text-stone-600">
            The Packing & Pass screen prints stickers and order tickets straight to this printer over the shop network.
            {!printerSetup.canTestPrint && ' Test print works from the Android app on the screen (a browser cannot reach printers).'}
          </p>
          {printerSetup.printers.map(p => (
            <React.Fragment key={p.id}>
              <PrinterConnectionRow printer={p} canTestPrint={printerSetup.canTestPrint} onSave={printerSetup.onSave} onTestPrint={printerSetup.onTestPrint} />
            </React.Fragment>
          ))}
        </div>
      )}

      {liveExtras?.venues && <VenueCards v={liveExtras.venues} section={section} />}
      {liveExtras && <LiveExtrasCards extras={liveExtras} section={section} />}

      {/* Current orders (live system only): clear everything on the screens without printing */}
      {onClearActiveOrders && (
        <div hidden={!inSection('orders')} className="bg-white border border-stone-200 rounded-xl p-5 space-y-3 shadow-sm" id="clear-orders-card">
          <h3 className="text-sm font-display font-bold text-stone-850 uppercase tracking-wide">Current Orders</h3>
          <p className="text-xs text-stone-600">
            Clears every current order from all screens without printing anything, and cancels anything still waiting to print.
            For setup and while Square's own KDS is still in use. Orders stay in History.
          </p>
          <button id="btn-clear-active-orders" type="button" disabled={clearBusy}
            onClick={async () => {
              if (!window.confirm('Clear all current orders from every screen?\n\nNothing will print, and anything waiting to print is cancelled. Orders stay in History.')) return;
              setClearBusy(true); setClearMsg(null);
              try { setClearMsg(await onClearActiveOrders()); } catch (e) { setClearMsg(e instanceof Error ? e.message : 'Not cleared.'); } finally { setClearBusy(false); }
            }}
            className="px-3 py-2 rounded-lg border border-rose-300 text-rose-700 bg-rose-50 text-xs font-tech font-bold uppercase tracking-wider cursor-pointer disabled:opacity-40">
            Clear all current orders
          </button>
          {clearMsg && <p className="text-xs font-mono text-stone-700" id="clear-orders-message">{clearMsg}</p>}
        </div>
      )}

      {/* Item routing: the old pasted section lists were replaced by the station tick list (Item routing section). */}

      <div className="space-y-6">
        {/* Left Card: KDS Stations & Printing Assignment */}
        <div hidden={!inSection('stations')} className="bg-white border border-stone-200 rounded-xl p-5 space-y-4 shadow-sm" id="stations-card">
          <h3 className="text-sm font-display font-bold text-stone-850 uppercase tracking-wide">
            Kitchen Station Settings
          </h3>
          <p className="text-xs text-stone-500 leading-relaxed">
            Configure display station aliases. Rename these screens depending on your seasonal shift constraints.
          </p>

          {/* Venue name (live system): shown on the Customer Display, set per venue */}
          {onVenueNameSave && (
            <div className="bg-stone-50/50 p-3 rounded-xl border border-stone-200 shadow-xs flex items-end gap-2" id="venue-name-card">
              <div className="flex-1">
                <label className="block text-[10px] font-mono font-bold text-stone-500 uppercase tracking-wide mb-1" htmlFor="input-venue-name">
                  Venue Name
                </label>
                <input
                  id="input-venue-name"
                  type="text"
                  maxLength={60}
                  value={venueNameDraft}
                  onChange={(e) => setVenueNameDraft(e.target.value)}
                  className="w-full bg-white border border-stone-200 text-xs rounded-lg p-2 text-stone-800 focus:outline-hidden"
                />
              </div>
              <button
                id="btn-save-venue-name"
                type="button"
                disabled={!venueNameDraft.trim() || venueNameDraft.trim() === (venueName || '')}
                onClick={() => onVenueNameSave(venueNameDraft.trim())}
                className="px-3 py-2 rounded-lg bg-[#3F1C1A] text-[#EDD7A1] text-xs font-tech font-bold uppercase tracking-wider cursor-pointer disabled:opacity-40 disabled:cursor-default"
              >
                Save
              </button>
            </div>
          )}

          <div className="space-y-3.5">
            {stations.map((st, index) => (
              <div key={st.id} className="bg-stone-50/50 border border-stone-200 p-4 rounded-xl space-y-3 shadow-xs">
                <div className="flex justify-between items-center gap-3">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => handleMoveStation(index, 'up')}
                      className="p-1 text-stone-500 hover:text-stone-900 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-stone-200 rounded text-xs font-bold"
                      title="Move Up on KDS Display"
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      disabled={index === stations.length - 1}
                      onClick={() => handleMoveStation(index, 'down')}
                      className="p-1 text-stone-500 hover:text-stone-900 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-stone-200 rounded text-xs font-bold"
                      title="Move Down on KDS Display"
                    >
                      ▼
                    </button>
                  </div>
                  <input
                    id={`input-station-name-${st.id}`}
                    type="text"
                    value={st.name}
                    onChange={(e) => {
                      const name = e.target.value;
                      setStations(prev => prev.map(s => s.id === st.id ? { ...s, name } : s));
                    }}
                    className="flex-1 bg-white border border-stone-200 text-xs text-stone-850 px-2.5 py-1.5 rounded-lg focus:outline-hidden focus:border-brand-orange font-semibold"
                  />
                  <span className="text-[10px] font-mono text-stone-400 font-bold">POS Pos #{index + 1}</span>
                  {allowDeleteStations && !isPackingStationObj(st) && (
                    <button
                      type="button"
                      id={`btn-delete-station-${st.id}`}
                      title={`Delete ${st.name}`}
                      aria-label={`Delete ${st.name}`}
                      onClick={() => {
                        if (!window.confirm(`Delete "${st.name}"?\n\nIts items will go to Packing & Pass until you assign them to another station, and any unfinished items there now move to Packing & Pass, ready to pack. Screens set up as "${st.name}" will need setting up again.`)) return;
                        const updatedStations = stations.filter(s => s.id !== st.id);
                        setStations(updatedStations);
                        onConfigChange({
                          ...config,
                          stations: updatedStations,
                          categoryRouting: routing,
                          displayOrder: updatedStations.map(s => s.id),
                          undoGracePeriodSeconds: undoGracePeriod,
                          fadeEmptyStationOrders,
                        });
                      }}
                      className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-md transition-all cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="space-y-1">
                    <span className="text-[10px] text-stone-400 uppercase font-mono font-bold">Assigned Printer</span>
                    <select
                      id={`select-station-printer-${st.id}`}
                      value={st.printerId}
                      onChange={(e) => {
                        setStations(prev => prev.map(s => s.id === st.id ? { ...s, printerId: e.target.value } : s));
                      }}
                      className="w-full bg-white border border-stone-200 text-[11px] rounded-lg p-1.5 text-stone-700 focus:outline-hidden"
                    >
                      {printers.map(p => (
                        <option key={p.id} value={p.id}>{p.name} ({p.type === 'label' ? 'Sticky' : 'Receipt'})</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[10px] text-stone-400 uppercase font-mono font-bold">Border Glow Theme</span>
                    <select
                      id={`select-station-color-${st.id}`}
                      value={st.color}
                      onChange={(e) => {
                        setStations(prev => prev.map(s => s.id === st.id ? { ...s, color: e.target.value } : s));
                      }}
                      className="w-full bg-white border border-stone-200 text-[11px] rounded-lg p-1.5 text-stone-700 focus:outline-hidden"
                    >
                      <option value="orange">Orange Glow</option>
                      <option value="red">Red Crimson</option>
                      <option value="blue">Ice Blue</option>
                      <option value="emerald">Emerald Green</option>
                      <option value="indigo">Deep Indigo</option>
                    </select>
                  </div>
                </div>

                {/* Per-Station Label Printing Toggle (On/Off) */}
                <div className="pt-2 border-t border-stone-200/80 flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <PrinterIcon className="h-3.5 w-3.5 text-stone-600" />
                      <span className="text-[11px] font-tech font-bold text-stone-800 uppercase tracking-wide">
                        Label Printing:
                      </span>
                      <span className={`text-[9px] font-mono font-black px-1.5 py-0.2 rounded border uppercase ${
                        st.labelPrintingEnabled
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                          : 'bg-stone-100 text-stone-600 border-stone-300'
                      }`}>
                        {st.labelPrintingEnabled ? 'On' : 'Off'}
                      </span>
                    </div>
                    <p className="text-[10px] text-stone-500 font-mono mt-0.5">
                      {st.labelPrintingEnabled
                        ? (isPackingStationObj(st)
                            ? 'Sticky item labels & final packing docket reprint active on pass.'
                            : 'Sticky label print/reprint controls enabled for this station\'s items.')
                        : 'No print or reprint controls rendered on this kiosk screen.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    id={`btn-toggle-label-printing-${st.id}`}
                    onClick={() => {
                      const updatedEnabled = !st.labelPrintingEnabled;
                      const updatedStations = stations.map(s => s.id === st.id ? { ...s, labelPrintingEnabled: updatedEnabled } : s);
                      setStations(updatedStations);
                      onConfigChange({
                        ...config,
                        stations: updatedStations,
                        categoryRouting: routing,
                        displayOrder: updatedStations.map(s => s.id),
                        undoGracePeriodSeconds: undoGracePeriod,
                        fadeEmptyStationOrders,
                      });
                      setSuccessMessage(`${st.name}: Label printing set to ${updatedEnabled ? 'on' : 'off'}`);
                      setTimeout(() => setSuccessMessage(null), 2500);
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                      st.labelPrintingEnabled ? 'bg-emerald-600' : 'bg-stone-300'
                    }`}
                    title={`Toggle Label Printing for ${st.name}`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                        st.labelPrintingEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* Per-Station: show other stations' items (Packing & Pass always sees everything) */}
                {!isPackingStationObj(st) && (() => {
                  const showOthers = st.showOtherStationItems !== false;
                  return (
                    <div className="pt-2 border-t border-stone-200/80 flex items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <Eye className="h-3.5 w-3.5 text-stone-600" />
                          <span className="text-[11px] font-tech font-bold text-stone-800 uppercase tracking-wide">
                            Show Other Stations' Items:
                          </span>
                          <span className={`text-[9px] font-mono font-black px-1.5 py-0.2 rounded border uppercase ${
                            showOthers
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : 'bg-stone-100 text-stone-600 border-stone-300'
                          }`}>
                            {showOthers ? 'On' : 'Off'}
                          </span>
                        </div>
                        <p className="text-[10px] text-stone-500 font-mono mt-0.5">
                          {showOthers
                            ? 'Tickets also show other stations\' items, for context.'
                            : 'This screen shows only its own items and orders.'}
                        </p>
                      </div>

                      <button
                        type="button"
                        id={`btn-toggle-show-others-${st.id}`}
                        onClick={() => {
                          const updatedShow = !showOthers;
                          const updatedStations = stations.map(s => s.id === st.id ? { ...s, showOtherStationItems: updatedShow } : s);
                          setStations(updatedStations);
                          onConfigChange({
                            ...config,
                            stations: updatedStations,
                            categoryRouting: routing,
                            displayOrder: updatedStations.map(s => s.id),
                            undoGracePeriodSeconds: undoGracePeriod,
                            fadeEmptyStationOrders,
                          });
                          setSuccessMessage(`${st.name}: Show other stations' items set to ${updatedShow ? 'on' : 'off'}`);
                          setTimeout(() => setSuccessMessage(null), 2500);
                        }}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                          showOthers ? 'bg-emerald-600' : 'bg-stone-300'
                        }`}
                        title={`Toggle showing other stations' items for ${st.name}`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            showOthers ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })()}

                {/* Per-Station: independent bumping (like Lightspeed's "Device independent bumping") */}
                {isPackingStationObj(st) && (
                  <p className="pt-2 border-t border-stone-200/80 text-[10px] text-stone-500 font-mono" id={`packing-options-note-${st.id}`}>
                    Packing &amp; Pass always shows every item from every station, and its Pack button only confirms its own step, so "Show other stations' items" and "Independent bumping" don't apply here. What prints is set in Printing.
                  </p>
                )}

                {!isPackingStationObj(st) && (() => {
                  const independent = st.independentBumping !== false;
                  return (
                    <div className="pt-2 border-t border-stone-200/80 flex items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <Link2 className="h-3.5 w-3.5 text-stone-600" />
                          <span className="text-[11px] font-tech font-bold text-stone-800 uppercase tracking-wide">
                            Independent Bumping:
                          </span>
                          <span className={`text-[9px] font-mono font-black px-1.5 py-0.2 rounded border uppercase ${
                            independent
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : 'bg-stone-100 text-stone-600 border-stone-300'
                          }`}>
                            {independent ? 'On' : 'Off'}
                          </span>
                        </div>
                        <p className="text-[10px] text-stone-500 font-mono mt-0.5">
                          {independent
                            ? 'A bump here clears only this station\'s copy of an item shared with other stations.'
                            : 'A bump here also clears a shared item on the other stations that have this off.'}
                        </p>
                      </div>

                      <button
                        type="button"
                        id={`btn-toggle-independent-${st.id}`}
                        onClick={() => {
                          const updated = !independent;
                          const updatedStations = stations.map(s => s.id === st.id ? { ...s, independentBumping: updated } : s);
                          setStations(updatedStations);
                          onConfigChange({
                            ...config,
                            stations: updatedStations,
                            categoryRouting: routing,
                            displayOrder: updatedStations.map(s => s.id),
                            undoGracePeriodSeconds: undoGracePeriod,
                            fadeEmptyStationOrders,
                          });
                          setSuccessMessage(`${st.name}: Independent bumping set to ${updated ? 'on' : 'off'}`);
                          setTimeout(() => setSuccessMessage(null), 2500);
                        }}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                          independent ? 'bg-emerald-600' : 'bg-stone-300'
                        }`}
                        title={`Toggle independent bumping for ${st.name}`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            independent ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })()}
              </div>
            ))}
          </div>

          {/* Form to Add New Station (as many as the venue needs) */}
          <form onSubmit={handleAddStationSubmit} className="space-y-3.5 border-t border-stone-150 pt-3" id="add-station-form">
            <p className="text-[10px] font-mono text-stone-500 uppercase tracking-wider font-extrabold flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5 text-brand-orange" /> Add New Station:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <input
                id="input-new-station-name"
                type="text"
                required
                maxLength={40}
                placeholder="E.g., Cafe Section, BBQ Shish..."
                value={newStationName}
                onChange={(e) => { setNewStationName(e.target.value); setNewStationError(null); }}
                className="bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-stone-850 focus:outline-hidden focus:border-brand-orange font-medium"
              />
              <select
                id="select-new-station-color"
                value={newStationColor}
                onChange={(e) => setNewStationColor(e.target.value)}
                className="bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-stone-700 focus:outline-hidden focus:border-brand-orange font-medium"
              >
                <option value="orange">Glow: Orange Glow</option>
                <option value="red">Glow: Red Crimson</option>
                <option value="blue">Glow: Ice Blue</option>
                <option value="emerald">Glow: Emerald Green</option>
                <option value="indigo">Glow: Deep Indigo</option>
              </select>
            </div>
            {newStationError && <p className="text-xs text-rose-700 font-bold" id="add-station-error">{newStationError}</p>}
            <button
              id="btn-add-new-station"
              type="submit"
              className="w-full py-2 bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs uppercase tracking-wider"
            >
              <Plus className="h-4 w-4" /> Add Station
            </button>
          </form>

          <button
            id="btn-save-kds-config"
            onClick={handleSave}
            className="w-full py-2.5 bg-brand-orange hover:bg-orange-600 text-white text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs"
          >
            <Save className="h-4 w-4" /> Save Configuration
          </button>
        </div>

        {/* Right Column: Menu Category Router & Printer Installer */}
        <div className="space-y-6 empty:hidden">
          {/* Menu Category Routing Table */}
          <div hidden={!inSection('routing')} id="category-routing-card" className="bg-white border border-stone-200 rounded-xl p-5 space-y-4 shadow-sm">
            <h3 className="text-sm font-display font-bold text-stone-850 flex items-center gap-2 uppercase tracking-wide">
              <RefreshCw className="h-4 w-4 text-indigo-600" />
              Category Routing Rules
            </h3>
            <p className="text-xs text-stone-500 leading-relaxed">
              When webhooks are pushed from Square with product catalog category identifiers, route those lines automatically to designated stations.
            </p>

            <div className="space-y-2 border-t border-stone-150 pt-3">
              {Object.keys(routing).map((category) => {
                const routed = categoryStationIds(routing, category);
                return (
                <div key={category} id={`select-route-category-${category}`} className="bg-stone-50/50 p-3 rounded-xl border border-stone-200 shadow-xs space-y-2">
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-xs font-extrabold text-stone-800 capitalize font-display">
                      {category === 'pizza' ? 'Woodfired Pizza' : category === 'kitchen' ? 'Kitchen Grill & Mains' : category === 'drinks' ? 'Drinks Bar' : category === 'desserts' ? 'Sweet Desserts' : `${category.replace('_', ' ')}`}
                    </span>
                    <span className="text-[10px] font-mono text-stone-400 font-bold">
                      {routed.length === 0 ? 'Not set' : routed.length === 1 ? 'Goes to 1 station' : `Goes to ${routed.length} stations`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {stations.map(st => {
                      const on = routed.includes(st.id);
                      return (
                        <button
                          key={st.id}
                          type="button"
                          id={`chip-route-${category}-${st.id}`}
                          aria-pressed={on}
                          disabled={menuBusy}
                          onClick={() => toggleCategoryStation(category, st.id)}
                          className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border transition-colors cursor-pointer disabled:opacity-60 ${
                            on ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400'
                          }`}
                        >
                          {st.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
                );
              })}
            </div>

            {/* Categories come only from Square (the client asked for no manual add) */}
            <p className="text-[11px] text-stone-500 border-t border-stone-150 pt-3">
              Categories come from Square. Import menu adds new ones and removes any deleted in Square.
            </p>

            <p className="text-[10px] font-mono text-amber-800 bg-amber-50 p-3 rounded-xl border border-amber-200/80 flex items-start gap-1.5 shadow-xs">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                <strong>Engine Rule:</strong> Unassigned categories default to general kitchen station displays to ensure zero order loss.
              </span>
            </p>
          </div>

          {/* What each station shows: categories and single items (like the Lightspeed filter) */}
          {(() => {
            const choices = stations.filter(st => !isPackingStationObj(st));
            const sid = choices.some(st => st.id === menuStationId) ? menuStationId : choices[0]?.id || '';
            const categories = Object.keys(routing);
            if (!sid || categories.length === 0) return null;
            return (
              <div hidden={!inSection('routing')} className="bg-white border border-stone-200 rounded-xl p-5 space-y-4 shadow-sm" id="station-menu-card">
                <h3 className="text-sm font-display font-bold text-stone-850 flex items-center gap-2 uppercase tracking-wide">
                  <ListChecks className="h-4 w-4 text-indigo-600" />
                  What Each Station Shows
                </h3>
                <p className="text-xs text-stone-500 leading-relaxed">
                  Pick a station, then tick what it makes. A ticked category also takes new items added to it in Square.
                  {stationMenu ? ' Open a category to tick or untick single items.' : ''} The same category or item can go to more than one station.
                </p>
                <select
                  id="select-station-menu"
                  value={sid}
                  onChange={(e) => { setMenuStationId(e.target.value); setMenuMessage(null); }}
                  className="w-full bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs text-stone-700 focus:outline-hidden focus:border-brand-orange font-semibold"
                >
                  {choices.map(st => <option key={st.id} value={st.id}>{st.name}</option>)}
                </select>
                <div className="space-y-1.5 border-t border-stone-150 pt-3">
                  {categories.map(category => {
                    const items = menuItems.filter(m => m.category === category);
                    const onCount = items.filter(m => itemStationIds(m).includes(sid)).length;
                    // Fully ticked: the category goes to this station and so does every item in it.
                    // Half-ticked: only some items. Clicking a box that is not fully ticked ticks it all.
                    const catOn = categoryStationIds(routing, category).includes(sid);
                    const allOn = catOn && onCount === items.length;
                    const open = !!openCategories[category];
                    return (
                      <div key={category} className="rounded-lg border border-stone-200 bg-stone-50/50" id={`station-menu-category-${category}`}>
                        <div className="flex items-center gap-2 px-3 py-2">
                          <input
                            type="checkbox"
                            id={`chk-station-category-${category}`}
                            checked={allOn}
                            disabled={menuBusy}
                            ref={(el) => { if (el) el.indeterminate = !allOn && onCount > 0; }}
                            onChange={() => toggleCategoryStation(category, sid, !allOn)}
                            className="h-4 w-4 cursor-pointer accent-stone-900"
                          />
                          <button
                            type="button"
                            id={`btn-open-station-category-${category}`}
                            disabled={!stationMenu || items.length === 0}
                            onClick={() => setOpenCategories(prev => ({ ...prev, [category]: !open }))}
                            className="flex-1 flex items-center justify-between gap-2 text-left cursor-pointer disabled:cursor-default"
                          >
                            <span className="text-xs font-bold text-stone-800">{category}</span>
                            <span className="flex items-center gap-1 text-[10px] font-mono text-stone-500">
                              <span id={`station-category-count-${category}`}>{onCount} of {items.length}</span>
                              {stationMenu && items.length > 0 && (open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />)}
                            </span>
                          </button>
                        </div>
                        {stationMenu && open && (
                          <div className="border-t border-stone-200 px-3 py-2 space-y-1">
                            {items.map(m => (
                              <label key={m.id} className="flex items-center gap-2 text-xs text-stone-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  id={`chk-station-item-${m.id}`}
                                  checked={itemStationIds(m).includes(sid)}
                                  disabled={menuBusy}
                                  onChange={() => toggleItemStation(m, sid)}
                                  className="h-3.5 w-3.5 cursor-pointer accent-stone-900"
                                />
                                <span>{m.name}</span>
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                {menuMessage && <p className="text-xs font-mono text-stone-700" id="station-menu-message">{menuMessage}</p>}
              </div>
            );
          })()}

          {/* Printer Hardware Installer */}
          <div hidden={!inSection('printers')} id="printers-card" className="bg-white border border-stone-200 rounded-xl p-5 space-y-4 shadow-sm">
            <h3 className="text-sm font-display font-bold text-stone-850 flex items-center gap-2 uppercase tracking-wide">
              <PrinterIcon className="h-4 w-4 text-emerald-600" />
              Thermal Hardware Spoolers
            </h3>

            {/* List existing printers */}
            <div className="space-y-1.5 max-h-[140px] overflow-y-auto pr-1">
              {printers.map((pr) => (
                <div key={pr.id} className="flex justify-between items-center bg-stone-50/50 p-2.5 rounded-xl text-xs border border-stone-200 shadow-xs">
                  <div>
                    <span className="font-bold text-stone-800">{pr.name}</span>
                    <span className="text-[10px] font-mono block text-stone-400 capitalize font-semibold">{pr.type} format</span>
                  </div>
                  {/* Prevent deleting default printers for demo stability, but support deleting custom ones */}
                  {!['pr-pizza', 'pr-kitchen', 'pr-drinks', 'pr-desserts', 'pr-packing'].includes(pr.id) ? (
                    <button
                      id={`btn-delete-printer-${pr.id}`}
                      onClick={() => onPrinterDelete(pr.id)}
                      className="p-1 hover:bg-rose-50 text-rose-500 hover:text-rose-700 rounded border border-transparent hover:border-rose-200 transition-all cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <span className="text-[9px] font-mono text-stone-500 bg-stone-100/80 border border-stone-200 px-1.5 py-0.5 rounded uppercase font-bold">SYSTEM</span>
                  )}
                </div>
              ))}
            </div>

            {/* Installer Form */}
            <form onSubmit={handleAddPrinterSubmit} className="space-y-3.5 border-t border-stone-150 pt-3">
              <p className="text-[10px] font-mono text-stone-400 uppercase tracking-wider font-bold">Install New LAN Printer:</p>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <input
                  id="input-new-printer-name"
                  type="text"
                  required
                  placeholder="E.g., Star TSP650"
                  value={newPrinterName}
                  onChange={(e) => setNewPrinterName(e.target.value)}
                  className="bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-stone-850"
                />
                <select
                  id="select-new-printer-type"
                  value={newPrinterType}
                  onChange={(e) => setNewPrinterType(e.target.value as 'label' | 'receipt')}
                  className="bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-stone-700 focus:outline-hidden"
                >
                  <option value="label">Label Sticky Format</option>
                  <option value="receipt">Standard Receipt Docket</option>
                </select>
              </div>
              <button
                id="btn-add-printer-hardware"
                type="submit"
                className="w-full py-2 bg-stone-50 hover:bg-stone-100 border border-stone-200 hover:border-brand-orange text-stone-700 hover:text-brand-orange text-xs font-bold rounded-lg flex items-center justify-center gap-1 transition-all cursor-pointer shadow-xs"
              >
                <Plus className="h-4 w-4" /> Register New Printer
              </button>
            </form>
          </div>

          {/* Workflow & Undo Timing Settings */}
          <div hidden={!inSection(['timing', 'empty'])} className="bg-white border border-stone-200 rounded-xl p-5 space-y-4 shadow-sm" id="timing-settings-card">
            <h3 className="text-sm font-display font-bold text-stone-850 flex items-center gap-2 uppercase tracking-wide">
              <Settings className="h-4 w-4 text-amber-600" />
              KDS Timing & Grace Period Rules
            </h3>
            
            <div className="space-y-4 text-xs">
              {/* Grace Period Selector */}
              <div hidden={!inSection('timing')} className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <label className="font-tech font-bold text-stone-700 uppercase tracking-wide">
                    Undo Bump Grace Period Window:
                  </label>
                  <span className="font-mono font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                    {undoGracePeriod === 0 ? 'Disabled (0s)' : `${undoGracePeriod} Seconds`}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {[0, 3, 5, 10].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      id={`btn-grace-${sec}s`}
                      onClick={() => {
                        setUndoGracePeriod(sec);
                        onConfigChange({
                          ...config,
                          stations,
                          categoryRouting: routing,
                          displayOrder: stations.map(s => s.id),
                          undoGracePeriodSeconds: sec,
                          fadeEmptyStationOrders,
                        });
                      }}
                      className={`py-2 rounded-lg font-tech font-black text-xs border transition-all cursor-pointer uppercase ${
                        undoGracePeriod === sec
                          ? 'bg-[#3F1C1A] border-[#3F1C1A] text-[#EDD7A1] shadow-xs'
                          : 'bg-stone-50 border-stone-200 text-stone-700 hover:bg-stone-100'
                      }`}
                    >
                      {sec === 0 ? '0s (Immediate)' : `${sec} Seconds`}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] font-mono text-stone-500 mt-1 leading-relaxed">
                  When enabled (&gt;0s), bumping items or packing orders triggers an on-screen countdown banner. During this window, cooks can click Undo. Physical label/docket printing and Customer Ready flips are held until grace expiry.
                </p>
              </div>

              {/* Empty Station Fading Toggle */}
              <div hidden={!inSection('empty')} className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <div>
                    <span className="font-tech font-bold text-stone-700 uppercase tracking-wide block">
                      Fade & Compact Empty Station Orders
                    </span>
                    <span className="text-[10px] text-stone-500 font-mono">
                      Orders without items for a station render faded and collapsible.
                    </span>
                  </div>
                  <button
                    type="button"
                    id="btn-toggle-fade-empty"
                    onClick={() => {
                      const nextVal = !fadeEmptyStationOrders;
                      setFadeEmptyStationOrders(nextVal);
                      onConfigChange({
                        ...config,
                        stations,
                        categoryRouting: routing,
                        displayOrder: stations.map(s => s.id),
                        undoGracePeriodSeconds: undoGracePeriod,
                        fadeEmptyStationOrders: nextVal,
                      });
                    }}
                    className={`px-3 py-1.5 rounded-lg font-tech font-black text-xs border transition-all cursor-pointer uppercase ${
                      fadeEmptyStationOrders
                        ? 'bg-emerald-600 border-emerald-500 text-white'
                        : 'bg-stone-200 border-stone-300 text-stone-600'
                    }`}
                  >
                    {fadeEmptyStationOrders ? 'On' : 'Off'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
};

/** One printer's network settings, with Save and Test print (live system only). */
function PrinterConnectionRow({ printer, canTestPrint, onSave, onTestPrint }: {
  printer: Printer;
  canTestPrint: boolean;
  onSave: (id: string, body: { ipAddress: string; port: number; paperWidthMm: 58 | 80; commandMode: 'starprnt' | 'stargraphic' }) => Promise<string>;
  onTestPrint: (printer: Printer) => Promise<string>;
}) {
  const [ip, setIp] = React.useState(printer.ipAddress || '');
  const [port, setPort] = React.useState(String(printer.port || 9100));
  const [width, setWidth] = React.useState<58 | 80>(printer.paperWidthMm === 58 ? 58 : 80);
  const [mode, setMode] = React.useState<'starprnt' | 'stargraphic'>(printer.commandMode === 'stargraphic' ? 'stargraphic' : 'starprnt');
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<string | null>(null);
  const ipOk = /^(\d{1,3}\.){3}\d{1,3}$/.test(ip.trim()) || /^[a-zA-Z0-9.-]+$/.test(ip.trim());
  const portNum = Number(port);
  const valid = ip.trim() !== '' && ipOk && Number.isInteger(portNum) && portNum > 0 && portNum < 65536;
  const current = { ...printer, ipAddress: ip.trim(), port: portNum, paperWidthMm: width, commandMode: mode };
  const run = async (fn: () => Promise<string>) => { setBusy(true); setMsg(null); try { setMsg(await fn()); } catch (e) { setMsg(e instanceof Error ? e.message : 'Failed.'); } finally { setBusy(false); } };
  return (
    <div className="bg-stone-50 border border-stone-200 rounded-lg p-3 space-y-2" id={`printer-conn-${printer.id}`}>
      <p className="text-xs font-bold text-stone-800">{printer.name}</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <input id={`input-printer-ip-${printer.id}`} value={ip} onChange={(e) => setIp(e.target.value)} placeholder="192.168.20.31"
          className="bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 font-mono" />
        <input id={`input-printer-port-${printer.id}`} value={port} onChange={(e) => setPort(e.target.value.replace(/[^0-9]/g, ''))} placeholder="9100"
          className="bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 font-mono" />
        <select id={`select-printer-width-${printer.id}`} value={width} onChange={(e) => setWidth(Number(e.target.value) === 58 ? 58 : 80)}
          className="bg-white border border-stone-200 rounded-lg px-2.5 py-1.5">
          <option value={80}>Paper: 80 mm</option>
          <option value={58}>Paper: 58 mm</option>
        </select>
        <select id={`select-printer-mode-${printer.id}`} value={mode} onChange={(e) => setMode(e.target.value === 'stargraphic' ? 'stargraphic' : 'starprnt')}
          className="bg-white border border-stone-200 rounded-lg px-2.5 py-1.5">
          <option value="starprnt">Commands: StarPRNT</option>
          <option value="stargraphic">Commands: Star Graphic</option>
        </select>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" id={`btn-printer-save-${printer.id}`} disabled={busy || !valid}
          onClick={() => run(() => onSave(printer.id, { ipAddress: ip.trim(), port: portNum, paperWidthMm: width, commandMode: mode }))}
          className="px-3 py-1.5 rounded-lg bg-[#3F1C1A] text-[#EDD7A1] text-xs font-tech font-bold uppercase tracking-wider cursor-pointer disabled:opacity-40">
          Save
        </button>
        <button type="button" id={`btn-printer-test-${printer.id}`} disabled={busy || !valid || !canTestPrint}
          onClick={() => run(() => onTestPrint(current))}
          className="px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-tech font-bold uppercase tracking-wider text-stone-700 cursor-pointer disabled:opacity-40">
          Test print
        </button>
      </div>
      {msg && <p className="text-xs font-mono text-stone-700" id={`printer-msg-${printer.id}`}>{msg}</p>}
    </div>
  );
}

type LiveExtras = NonNullable<AdminConfigProps['liveExtras']>;

/** Live-only Admin cards: stock sync with Square, combo items, password, and screens. */
function LiveExtrasCards({ extras, section }: { extras: LiveExtras; section: string }) {
  const card = 'bg-white border border-stone-200 rounded-xl p-5 space-y-3 shadow-sm';
  const h3 = 'text-sm font-display font-bold text-stone-850 uppercase tracking-wide';
  const btn = 'px-3 py-2 rounded-lg bg-[#3F1C1A] text-[#EDD7A1] text-xs font-tech font-bold uppercase tracking-wider cursor-pointer disabled:opacity-40';
  const btn2 = 'px-3 py-2 rounded-lg border border-stone-300 text-xs font-tech font-bold uppercase tracking-wider text-stone-700 cursor-pointer disabled:opacity-40';
  const input = 'bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs';

  const [busy, setBusy] = React.useState<string | null>(null);
  const [msg, setMsg] = React.useState<Record<string, string | null>>({});
  const run = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key); setMsg(m => ({ ...m, [key]: null }));
    try { const r = await fn(); if (r) setMsg(m => ({ ...m, [key]: r })); }
    catch (e) { setMsg(m => ({ ...m, [key]: e instanceof Error ? e.message : 'Failed.' })); }
    finally { setBusy(null); }
  };

  const [stockLink, setStockLink] = React.useState<string | null>(null);
  const [comboText, setComboText] = React.useState(extras.combos.current.join('\n'));
  const [alertOn, setAlertOn] = React.useState(extras.alerts.enabled);
  const [sender, setSender] = React.useState({ email: extras.alerts.sender.email, password: '', host: extras.alerts.sender.host || 'smtp.gmail.com', port: String(extras.alerts.sender.port || 465) });
  const [alertEmails, setAlertEmails] = React.useState(extras.alerts.emails.join(', '));
  const [alertMins, setAlertMins] = React.useState<Record<string, string>>(() => Object.fromEntries(extras.alerts.stations.map(s => [s.id, String(s.minutes)])));
  const [comboPreview, setComboPreview] = React.useState<{ matched: string[]; unknown: string[] } | null>(null);
  const [pw, setPw] = React.useState({ current: '', next: '', confirm: '' });
  const [screens, setScreens] = React.useState<Awaited<ReturnType<LiveExtras['screens']['load']>> | null>(null);
  const loadScreens = () => run('screens', async () => { setScreens(await extras.screens.load()); });
  React.useEffect(() => { loadScreens(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  return (
    <>
      <div hidden={section !== 'oos'} className={card} id="stock-sync-card">
        <div className="flex items-center justify-between gap-3">
          <h3 className={h3}>Out of Stock in Square</h3>
          <button type="button" id="toggle-stock-sync" disabled={busy === 'stock'}
            onClick={() => run('stock', () => extras.stockSync.onToggle(!extras.stockSync.enabled))}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${extras.stockSync.enabled ? 'bg-emerald-500' : 'bg-stone-300'}`}>
            <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${extras.stockSync.enabled ? 'translate-x-6' : 'translate-x-1'}`} />
          </button>
        </div>
        <p className="text-xs text-stone-600">
          When On, marking an item Out of Stock on the KDS also marks it sold out in Square (POS and online), and back in stock makes it available again.
          Square only allows this through its stock tracking, so the item's stock tracking is switched on while it is out, then off again.
          Items marked sold out in Square always show as Out of Stock here.
        </p>
        {extras.stockSync.enabled && extras.stockSync.connected && !extras.stockSync.writeAccess && (
          <div className="rounded-lg p-3 space-y-2 bg-amber-50 border border-amber-300" id="stock-sync-reconnect">
            <p className="text-xs font-bold text-amber-800">
              Square hasn't allowed stock updates for this business yet. Tap the button and approve in Square. Your connection, menu and orders stay as they are.
            </p>
            <div className="flex flex-wrap gap-2">
              {extras.stockSync.onAllowWrite && (
                <button type="button" id="btn-allow-stock-updates" disabled={busy === 'stockwrite'}
                  onClick={() => run('stockwrite', async () => { const r = await extras.stockSync.onAllowWrite!(); setStockLink(r.url); return r.message; })}
                  className="h-9 px-3 rounded-lg bg-stone-900 text-white text-xs font-bold cursor-pointer disabled:opacity-50">
                  Allow stock updates in Square
                </button>
              )}
              {extras.stockSync.onCheck && (
                <button type="button" id="btn-check-stock-updates" disabled={busy === 'stockwrite'}
                  onClick={() => run('stockwrite', () => extras.stockSync.onCheck!())}
                  className="h-9 px-3 rounded-lg bg-white border border-stone-300 text-stone-800 text-xs font-bold cursor-pointer disabled:opacity-50">
                  Check again
                </button>
              )}
            </div>
            {stockLink && <p className="text-xs text-stone-600">If no tab opened, <a href={stockLink} target="_blank" rel="noreferrer" className="underline font-semibold">open Square here</a>.</p>}
            {msg.stockwrite && <p className="text-xs text-stone-700">{msg.stockwrite}</p>}
          </div>
        )}
        {extras.stockSync.enabled && extras.stockSync.connected && extras.stockSync.writeAccess && (
          <p className="text-xs font-semibold text-emerald-700" id="stock-sync-allowed">Square allows stock updates for this business.</p>
        )}
        {msg.stock && <p className="text-xs font-mono text-stone-700">{msg.stock}</p>}
      </div>

      {extras.printing && (
        <div hidden={section !== 'printing'} className={card} id="printing-options-card">
          <h3 className={h3}>When bumped at Packing &amp; Pass</h3>
          <p className="text-xs text-stone-600">Printing happens only at Packing &amp; Pass, when items are bumped there. Kitchen bumps never print. The two options are independent: use either one, or both.</p>
          {([
            ['wholeOrder', 'Whole order', 'The bump on the order\u2019s last item also prints the whole-order docket.'],
            ['everyItem', 'Every item', 'Each item bumped at Packing & Pass prints its item docket (one per unit; a combo prints one docket when its last choice is bumped).'],
          ] as const).map(([key, label, help]) => (
            <label key={key} className="flex items-start gap-3 py-2.5 border-t border-stone-150 cursor-pointer">
              <input
                type="checkbox"
                id={`chk-print-${key}`}
                checked={extras.printing![key]}
                disabled={busy === 'printing'}
                onChange={(e) => run('printing', () => extras.printing!.onChange({ [key]: e.target.checked }))}
                className="h-5 w-5 mt-0.5 cursor-pointer accent-stone-900"
              />
              <span>
                <span className="block text-sm font-bold text-stone-800">{label}</span>
                <span className="block text-xs text-stone-600">{help}</span>
              </span>
            </label>
          ))}
          <p className="text-xs text-stone-500">Both need Label Printing On for Packing &amp; Pass (Kitchen stations). Reprint label and Reprint docket always work.</p>
          {msg.printing && <p className="text-xs font-mono text-stone-700">{msg.printing}</p>}
        </div>
      )}

      <div hidden={section !== 'alerts'} className={card} id="alerts-card">
        <div className="flex items-center justify-between gap-3">
          <h3 className={h3}>Make-Time Alerts</h3>
          <button type="button" id="toggle-alerts" onClick={() => setAlertOn(v => !v)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${alertOn ? 'bg-emerald-500' : 'bg-stone-300'}`}>
            <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${alertOn ? 'translate-x-6' : 'translate-x-1'}`} />
          </button>
        </div>
        <p className="text-xs text-stone-600">
          An email when a ticket takes longer than its station's time limit, counted from when the order arrived. One email per ticket per station,
          never repeated. Keep this Off while staff still bump on Square's own KDS, otherwise every order counts as late.
        </p>
        {!extras.alerts.emailReady && (
          <p className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-300 rounded-lg p-2.5" id="alerts-email-not-ready">
            No sending email account is set yet: fill in "Send alerts from" below, then Send test email.
          </p>
        )}
        <input id="input-alert-emails" value={alertEmails} onChange={(e) => setAlertEmails(e.target.value)} placeholder="you@example.com, manager@example.com" className={`${input} w-full`} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {extras.alerts.stations.map(s => (
            <label key={s.id} className="flex items-center justify-between gap-2 bg-stone-50 border border-stone-200 rounded-lg px-3 py-1.5 text-xs">
              <span className="font-bold text-stone-800">{s.name}</span>
              <span className="flex items-center gap-1.5">
                <input id={`input-alert-min-${s.id}`} value={alertMins[s.id] ?? ''} onChange={(e) => setAlertMins(m => ({ ...m, [s.id]: e.target.value.replace(/[^0-9]/g, '') }))}
                  className="w-14 bg-white border border-stone-200 rounded px-1.5 py-0.5 text-right font-mono" />
                <span className="text-stone-500">min</span>
              </span>
            </label>
          ))}
        </div>
        <p className="text-[10px] text-stone-500">0 = no alerts for that station.</p>
        <div className="border-t border-stone-150 pt-3 space-y-2" id="alerts-sender">
          <p className="text-[10px] font-mono text-stone-500 uppercase tracking-wider font-extrabold">Send alerts from</p>
          <p className="text-[11px] text-stone-600">The email account that sends the alerts. For Gmail, use an App Password (Google account, Security, App passwords), not the normal password.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input id="input-sender-email" value={sender.email} onChange={(e) => setSender({ ...sender, email: e.target.value })} placeholder="alerts@gmail.com" className={input} />
            <input id="input-sender-password" type="password" value={sender.password} onChange={(e) => setSender({ ...sender, password: e.target.value })}
              placeholder={extras.alerts.sender.passwordSet ? 'Saved (leave blank to keep)' : 'App password'} className={input} />
            <input id="input-sender-host" value={sender.host} onChange={(e) => setSender({ ...sender, host: e.target.value })} placeholder="smtp.gmail.com" className={input} />
            <input id="input-sender-port" value={sender.port} onChange={(e) => setSender({ ...sender, port: e.target.value.replace(/[^0-9]/g, '') })} placeholder="465" className={input} />
          </div>
          <button type="button" id="btn-sender-save" className={btn2} disabled={busy === 'alerts' || !sender.email.trim()}
            onClick={() => run('alerts', async () => { const r = await extras.alerts.onSaveSender({ alertFromEmail: sender.email.trim(), alertFromPassword: sender.password || undefined, alertSmtpHost: sender.host.trim() || 'smtp.gmail.com', alertSmtpPort: Number(sender.port || 465) }); setSender(s => ({ ...s, password: '' })); return r; })}>
            Save sender
          </button>
        </div>
        <div className="flex gap-2">
          <button type="button" id="btn-alerts-save" className={btn} disabled={busy === 'alerts'}
            onClick={() => run('alerts', () => extras.alerts.onSave(alertOn, alertEmails, Object.fromEntries(Object.entries(alertMins).map(([k, v]) => [k, Number(v || 0)]))))}>Save</button>
          <button type="button" id="btn-alerts-test" className={btn2} disabled={busy === 'alerts' || !extras.alerts.emailReady}
            onClick={() => run('alerts', () => extras.alerts.onTest(alertEmails))}>Send test email</button>
        </div>
        {msg.alerts && <p className="text-xs font-mono text-stone-700" id="alerts-message">{msg.alerts}</p>}
      </div>

      <div hidden={section !== 'combos'} className={card} id="combo-items-card">
        <h3 className={h3}>Combo Items</h3>
        <p className="text-xs text-stone-700 font-semibold">
          Combos made in Square (Item type: Combo) are picked up automatically when the menu is imported. Nothing needs adding here for them.
        </p>
        <p className="text-xs text-stone-600">
          Only for a deal built in Square as a normal item with choices (modifiers): one menu item name per line. When a combo is ordered, each of its choices that is a menu item becomes its own item at its own station,
          shown under the combo, and the combo is done when every choice is bumped. Other dishes always keep their extras as extras.
        </p>
        <textarea id="input-combo-items" rows={4} value={comboText} onChange={(e) => { setComboText(e.target.value); setComboPreview(null); }}
          placeholder={'Family Deal'} className="w-full bg-white border border-stone-200 text-xs rounded-lg p-2.5 font-mono" />
        <div className="flex gap-2">
          <button type="button" id="btn-combo-preview" className={btn2} disabled={busy === 'combo'}
            onClick={() => run('combo', async () => { setComboPreview(await extras.combos.onPreview(comboText)); })}>Preview</button>
          <button type="button" id="btn-combo-save" className={btn} disabled={busy === 'combo' || !comboPreview}
            onClick={() => run('combo', async () => { const r = await extras.combos.onSave(comboText); setComboPreview(null); return r; })}>Save</button>
        </div>
        {comboPreview && (
          <div className="text-[11px] bg-stone-50 border border-stone-200 rounded-lg p-2.5" id="combo-preview">
            <p className="font-bold text-stone-800">{comboPreview.matched.length ? `Combos: ${comboPreview.matched.join(', ')}` : 'No combo items.'}</p>
            {comboPreview.unknown.length > 0 && <p className="text-rose-700 mt-0.5">Not found in the menu: {comboPreview.unknown.join(', ')}</p>}
          </div>
        )}
        {msg.combo && <p className="text-xs font-mono text-stone-700" id="combo-message">{msg.combo}</p>}
      </div>

      <div hidden={section !== 'password'} className={card} id="change-password-card">
        <h3 className={h3}>Change Admin Password</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input id="input-pw-current" type="password" placeholder="Current password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} className={input} />
          <input id="input-pw-new" type="password" placeholder="New password (10+ characters)" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} className={input} />
          <input id="input-pw-confirm" type="password" placeholder="Repeat new password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} className={input} />
        </div>
        <button type="button" id="btn-change-password" className={btn}
          disabled={busy === 'pw' || !pw.current || pw.next.length < 10 || pw.next !== pw.confirm}
          onClick={() => run('pw', async () => { const r = await extras.onChangePassword(pw.current, pw.next); setPw({ current: '', next: '', confirm: '' }); return r; })}>
          Change password
        </button>
        {pw.next && pw.confirm && pw.next !== pw.confirm && <p className="text-xs text-rose-700">The new passwords don't match.</p>}
        {msg.pw && <p className="text-xs font-mono text-stone-700" id="password-message">{msg.pw}</p>}
      </div>

      <div hidden={section !== 'screens'} className={card} id="screens-card">
        <div className="flex items-center justify-between">
          <h3 className={h3}>Screens</h3>
          <button type="button" className={btn2} onClick={loadScreens} disabled={busy === 'screens'}>Refresh</button>
        </div>
        <p className="text-xs text-stone-600">Every screen set up for this venue. Unpair a screen that is lost, replaced or no longer used; it returns to "Set up this screen".</p>
        <div className="space-y-1.5">
          {(screens || []).filter(d => d.status === 'active').map(d => (
            <div key={d.id} className="flex items-center justify-between gap-2 bg-stone-50 border border-stone-200 rounded-lg px-3 py-2 text-xs" id={`screen-${d.id}`}>
              <div>
                <p className="font-bold text-stone-800">{d.role === 'customer_display' ? 'Customer Display' : d.station}</p>
                <p className="text-[10px] text-stone-500 font-mono">{d.label}{d.lastSeenAt ? ` · last seen ${new Date(d.lastSeenAt).toLocaleString()}` : ''}</p>
              </div>
              <div className="flex gap-1.5">
              <button type="button" id={`btn-rename-${d.id}`} className="px-2.5 py-1 rounded-md border border-stone-300 text-stone-700 text-[10px] font-bold uppercase cursor-pointer"
                onClick={() => { const name = window.prompt('Name this screen (e.g. Grill tablet):', d.label); if (name && name.trim()) run('screens', async () => { await extras.screens.onRename(d.id, name.trim()); setScreens(await extras.screens.load()); }); }}>
                Rename
              </button>
              <button type="button" id={`btn-unpair-${d.id}`} className="px-2.5 py-1 rounded-md border border-rose-300 text-rose-700 text-[10px] font-bold uppercase cursor-pointer"
                onClick={() => { if (window.confirm('Unpair this screen? It will go back to "Set up this screen".')) run('screens', async () => { await extras.screens.onUnpair(d.id); setScreens(await extras.screens.load()); }); }}>
                Unpair
              </button>
              </div>
            </div>
          ))}
          {screens && screens.filter(d => d.status === 'active').length === 0 && <p className="text-xs text-stone-500">No screens set up yet.</p>}
        </div>
        {msg.screens && <p className="text-xs font-mono text-stone-700">{msg.screens}</p>}
      </div>
    </>
  );
}

type VenueProps = NonNullable<NonNullable<AdminConfigProps['liveExtras']>['venues']>;

/** Multi-venue Admin cards: venues (owner), manager logins (owner), companies (main account). */
function VenueCards({ v, section }: { v: VenueProps; section: string }) {
  const card = 'bg-white border border-stone-200 rounded-xl p-5 space-y-3 shadow-sm';
  const h3 = 'text-sm font-display font-bold text-stone-850 uppercase tracking-wide';
  const btn = 'px-3 py-2 rounded-lg bg-[#3F1C1A] text-[#EDD7A1] text-xs font-tech font-bold uppercase tracking-wider cursor-pointer disabled:opacity-40';
  const btn2 = 'px-2.5 py-1 rounded-md border border-stone-300 text-stone-700 text-[10px] font-bold uppercase cursor-pointer disabled:opacity-40';
  const input = 'bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs';
  const [busy, setBusy] = React.useState<string | null>(null);
  const [msg, setMsg] = React.useState<Record<string, string | null>>({});
  const run = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key); setMsg(m => ({ ...m, [key]: null }));
    try { const r = await fn(); if (r) setMsg(m => ({ ...m, [key]: r })); }
    catch (e) { setMsg(m => ({ ...m, [key]: e instanceof Error ? e.message : 'Failed.' })); }
    finally { setBusy(null); }
  };
  const [newVenue, setNewVenue] = React.useState('');
  const [logins, setLogins] = React.useState<Awaited<ReturnType<VenueProps['loadLogins']>> | null>(null);
  const [mgr, setMgr] = React.useState({ name: '', email: '', password: '', venueIds: [] as string[] });
  const [companies, setCompanies] = React.useState<Awaited<ReturnType<VenueProps['loadCompanies']>> | null>(null);
  const [co, setCo] = React.useState({ name: '', venueName: '', ownerName: '', ownerEmail: '', ownerPassword: '' });
  const loadLogins = () => run('logins', async () => { setLogins(await v.loadLogins()); });
  const loadCompanies = () => run('companies', async () => { setCompanies(await v.loadCompanies()); });
  React.useEffect(() => {
    if (v.role === 'owner') loadLogins();
    if (v.platformAdmin) loadCompanies();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.role, v.platformAdmin, v.list.length]);
  const venueName = (id: string) => v.list.find(x => x.id === id)?.name || 'Venue';
  const current = v.list.find(x => x.id === v.currentId);

  return (
    <>
      <div hidden={section !== 'venues'} className={card} id="venues-card">
        <h3 className={h3}>Venues</h3>
        <p className="text-xs text-stone-600">
          You are working on <strong id="venues-current">{current?.name || 'this venue'}</strong>. Everything below (Square, stations, routing, printer, alerts) applies to this venue only.
          Switch venue at the top of the screen.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {v.list.map(x => (
            <span key={x.id} className={`px-2 py-0.5 rounded border text-[10px] font-bold ${x.id === v.currentId ? 'bg-[#3F1C1A] text-[#EDD7A1] border-[#3F1C1A]' : 'bg-stone-50 text-stone-700 border-stone-200'}`}>{x.name}</span>
          ))}
        </div>
        {v.role === 'owner' && (
          <div className="space-y-2 border-t border-stone-100 pt-3">
            <p className="text-xs text-stone-600">
              Connect a Square business and every one of its locations is added here as a venue, with its menu and categories.
              Do it once for each business (Square approves one business at a time). When a new location opens, tap Refresh venues.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" id="btn-connect-business" className={btn} disabled={busy === 'venue'}
                onClick={() => run('venue', v.onConnectBusiness)}>Connect a Square business</button>
              <button type="button" id="btn-refresh-venues" className={btn2} disabled={busy === 'venue'}
                onClick={() => run('venue', v.onRefreshVenues)}>Refresh venues</button>
            </div>
          </div>
        )}
        {v.role === 'owner' && (
          <div className="flex gap-2">
            <input id="input-new-venue" value={newVenue} onChange={(e) => setNewVenue(e.target.value)} placeholder="New venue, e.g. The Last Slice 2" className={`${input} flex-1`} />
            <button type="button" id="btn-add-venue" className={btn} disabled={busy === 'venue' || !newVenue.trim()}
              onClick={() => run('venue', async () => { const r = await v.onAdd(newVenue.trim()); setNewVenue(''); return r; })}>Add venue</button>
          </div>
        )}
        {msg.venue && <p className="text-xs font-mono text-stone-700" id="venue-message">{msg.venue}</p>}
      </div>

      {v.role === 'owner' && (
        <div hidden={section !== 'managers'} className={card} id="managers-card">
          <h3 className={h3}>Manager Logins</h3>
          <p className="text-xs text-stone-600">A manager can only see and change the venues you tick. Switching a login off locks it out straight away.</p>
          <div className="space-y-1.5">
            {(logins || []).map(l => (
              <div key={l.id} className="bg-stone-50 border border-stone-200 rounded-lg px-3 py-2 text-xs space-y-1.5" id={`login-${l.id}`}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-stone-800">{l.name} <span className="text-[10px] text-stone-500 font-mono">{l.email}</span></p>
                    <p className="text-[10px] text-stone-500">{l.role === 'owner' ? 'Owner: all venues' : l.venueIds.map(venueName).join(', ')}{!l.active ? ' · switched off' : ''}</p>
                  </div>
                  {l.role === 'manager' && (
                    <button type="button" id={`btn-login-toggle-${l.id}`} className={btn2} disabled={busy === 'logins'}
                      onClick={() => run('logins', async () => { const r = await v.onUpdateManager(l.id, { active: !l.active }); setLogins(await v.loadLogins()); return r; })}>
                      {l.active ? 'Switch off' : 'Switch on'}
                    </button>
                  )}
                </div>
                {l.role === 'manager' && (
                  <div className="flex flex-wrap gap-2">
                    {v.list.map(x => (
                      <label key={x.id} className="flex items-center gap-1 text-[11px] text-stone-700">
                        <input type="checkbox" id={`chk-login-${l.id}-${x.id}`} checked={l.venueIds.includes(x.id)}
                          onChange={(e) => {
                            const next = e.target.checked ? [...l.venueIds, x.id] : l.venueIds.filter(id => id !== x.id);
                            run('logins', async () => { const r = await v.onUpdateManager(l.id, { venueIds: next }); setLogins(await v.loadLogins()); return r; });
                          }} />
                        {x.name}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="border-t border-stone-150 pt-3 space-y-2" id="add-manager">
            <p className="text-[10px] font-mono text-stone-500 uppercase tracking-wider font-extrabold">Add a manager</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input id="input-mgr-name" value={mgr.name} onChange={(e) => setMgr({ ...mgr, name: e.target.value })} placeholder="Name" className={input} />
              <input id="input-mgr-email" value={mgr.email} onChange={(e) => setMgr({ ...mgr, email: e.target.value })} placeholder="Email" className={input} />
              <input id="input-mgr-password" type="password" value={mgr.password} onChange={(e) => setMgr({ ...mgr, password: e.target.value })} placeholder="Password (10+ characters)" className={input} />
            </div>
            <div className="flex flex-wrap gap-2">
              {v.list.map(x => (
                <label key={x.id} className="flex items-center gap-1 text-[11px] text-stone-700">
                  <input type="checkbox" id={`chk-mgr-${x.id}`} checked={mgr.venueIds.includes(x.id)}
                    onChange={(e) => setMgr({ ...mgr, venueIds: e.target.checked ? [...mgr.venueIds, x.id] : mgr.venueIds.filter(id => id !== x.id) })} />
                  {x.name}
                </label>
              ))}
            </div>
            <button type="button" id="btn-add-manager" className={btn}
              disabled={busy === 'logins' || !mgr.name.trim() || !mgr.email.trim() || mgr.password.length < 10 || !mgr.venueIds.length}
              onClick={() => run('logins', async () => { const r = await v.onAddManager({ ...mgr, name: mgr.name.trim(), email: mgr.email.trim() }); setMgr({ name: '', email: '', password: '', venueIds: [] }); setLogins(await v.loadLogins()); return r; })}>
              Add manager
            </button>
          </div>
          {msg.logins && <p className="text-xs font-mono text-stone-700" id="logins-message">{msg.logins}</p>}
        </div>
      )}

      {v.platformAdmin && (
        <div hidden={section !== 'companies'} className={card} id="companies-card">
          <h3 className={h3}>Companies</h3>
          <p className="text-xs text-stone-600">
            For another business using the KDS (e.g. a friend's restaurant): it gets its own owner login, venues and managers, completely separate.
            You only see its name here, never its venues, screens or orders.
          </p>
          <div className="space-y-1">
            {(companies || []).map(c => (
              <p key={c.id} className="text-xs text-stone-700 bg-stone-50 border border-stone-200 rounded px-2.5 py-1.5" id={`company-${c.id}`}>
                <strong>{c.name}</strong>{c.mine ? ' (yours)' : ''} · {c.venues} venue{c.venues === 1 ? '' : 's'}{c.ownerEmail ? ` · owner ${c.ownerEmail}` : ''}
              </p>
            ))}
          </div>
          <div className="border-t border-stone-150 pt-3 space-y-2" id="add-company">
            <p className="text-[10px] font-mono text-stone-500 uppercase tracking-wider font-extrabold">Add a company</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input id="input-co-name" value={co.name} onChange={(e) => setCo({ ...co, name: e.target.value })} placeholder="Company name" className={input} />
              <input id="input-co-venue" value={co.venueName} onChange={(e) => setCo({ ...co, venueName: e.target.value })} placeholder="First venue name" className={input} />
              <input id="input-co-owner" value={co.ownerName} onChange={(e) => setCo({ ...co, ownerName: e.target.value })} placeholder="Owner's name" className={input} />
              <input id="input-co-email" value={co.ownerEmail} onChange={(e) => setCo({ ...co, ownerEmail: e.target.value })} placeholder="Owner's email (their login)" className={input} />
              <input id="input-co-password" type="password" value={co.ownerPassword} onChange={(e) => setCo({ ...co, ownerPassword: e.target.value })} placeholder="Owner's first password (10+)" className={input} />
            </div>
            <button type="button" id="btn-add-company" className={btn}
              disabled={busy === 'companies' || !co.name.trim() || !co.venueName.trim() || !co.ownerName.trim() || !co.ownerEmail.trim() || co.ownerPassword.length < 10}
              onClick={() => run('companies', async () => { const r = await v.onAddCompany(co); setCo({ name: '', venueName: '', ownerName: '', ownerEmail: '', ownerPassword: '' }); setCompanies(await v.loadCompanies()); return r; })}>
              Add company
            </button>
          </div>
          {msg.companies && <p className="text-xs font-mono text-stone-700" id="companies-message">{msg.companies}</p>}
        </div>
      )}
    </>
  );
}

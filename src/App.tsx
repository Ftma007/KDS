import React from 'react';
import { Order, OrderItem, KDSStation, Printer, PrintJob, AuditLog, KDSConfig, UserRole, MenuItem, PendingBump, isPackingStationObj, DocketDisplay, DEFAULT_DOCKET_DISPLAY, docketDisplayFrom, withStock } from './types';
import { api, getAdminToken, setAdminToken, getAdminVenueId, setAdminVenueId, setDeviceCredential, getDeviceCredential, ApiError, BACKEND_CONFIGURED, checkServerHealth, SquareStatus, AdminLoginResult, setAdminSessionEndedHandler } from './api/client';
import { mapStations, mapMenuItem, mapOrder, mapPrinter, applyServerConfig, mapAuditLog } from './live/mappers';
import { startPrintRunner, canPrintHere, buildPrintData, sendToPrinter, testPrintPayload, RunnerState } from './print/runner';
import { connectSocket, getSocket } from './api/socket';
import {
  INITIAL_MENU,
  INITIAL_STATIONS,
  INITIAL_PRINTERS,
  DEFAULT_CONFIG,
  INITIAL_ORDERS,
} from './data';
import {
  formatTime,
  generateLabelPrintContent,
  generatePackingDocketContent,
  createRandomId,
} from './utils';
import { POSSimulator } from './components/POSSimulator';
import { KDSStationView, KDSStatusLine } from './components/KDSStationView';
import { ExpeditorView } from './components/ExpeditorView';
import { PrintersLog } from './components/PrintersLog';
import { AdminConfig } from './components/AdminConfig';
import { AuditLogs } from './components/AuditLogs';
import { StockManager } from './components/StockManager';
import { KitchenDashboard } from './components/KitchenDashboard';
import { CustomerDisplay } from './components/CustomerDisplay';

import {
  Wifi,
  WifiOff,
  User,
  LayoutGrid,
  Settings,
  Database,
  Printer as PrinterIcon,
  Tag,
  MonitorPlay,
  Play,
  TrendingUp,
  PackageCheck,
  RotateCcw,
  BookOpen,
  Sparkles,
  Undo2,
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
} from 'lucide-react';

function AdminLockNotice({ onLoginClick, label }: { onLoginClick: () => void; label: string }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-16 px-6" id="admin-lock-notice">
      <div className="w-12 h-12 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center mb-3">
        <Lock className="h-5 w-5 text-amber-600" />
      </div>
      <h3 className="text-sm font-tech font-bold uppercase tracking-wider text-stone-900">Admin Login Required</h3>
      <p className="text-xs text-stone-500 mt-1.5 max-w-sm">
        This device is paired to a kitchen station with no login, by design. Access to {label} requires an Admin to log in on this device first.
      </p>
      <button
        id="btn-admin-lock-login"
        onClick={onLoginClick}
        className="mt-4 px-4 py-2 bg-brand-orange text-white rounded-lg text-xs font-bold uppercase cursor-pointer hover:bg-orange-600"
      >
        Admin Login
      </button>
    </div>
  );
}

export default function App() {
  // --- CORE KDS STATES & PERSISTENCE ---
  // Live builds (the Android app) start empty and fill from the server: never demo data.
  const [orders, setOrders] = React.useState<Order[]>(BACKEND_CONFIGURED ? [] : INITIAL_ORDERS);
  const [menuItems, setMenuItems] = React.useState<MenuItem[]>(BACKEND_CONFIGURED ? [] : INITIAL_MENU);
  
  // Production-Grade Persistent Station Config
  const [config, setConfig] = React.useState<KDSConfig>(() => {
    if (BACKEND_CONFIGURED) return { ...DEFAULT_CONFIG, stations: [], displayOrder: [], categoryRouting: {} };
    try {
      const saved = localStorage.getItem('sufra_kds_config_v2');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...DEFAULT_CONFIG,
          ...parsed,
          undoGracePeriodSeconds: parsed.undoGracePeriodSeconds !== undefined ? parsed.undoGracePeriodSeconds : 5,
          fadeEmptyStationOrders: parsed.fadeEmptyStationOrders !== undefined ? parsed.fadeEmptyStationOrders : true,
        };
      }
    } catch (e) {
      console.warn('Failed to load saved KDS config, using defaults:', e);
    }
    return DEFAULT_CONFIG;
  });

  React.useEffect(() => {
    if (BACKEND_CONFIGURED) return; // live settings live on the server
    try {
      localStorage.setItem('sufra_kds_config_v2', JSON.stringify(config));
    } catch (e) {
      console.error('Failed to persist KDS config:', e);
    }
  }, [config]);

  const [printers, setPrinters] = React.useState<Printer[]>(BACKEND_CONFIGURED ? [] : INITIAL_PRINTERS);
  const [printJobs, setPrintJobs] = React.useState<PrintJob[]>([]);
  
  // 5-Second Undo Grace Period Buffer State
  const [pendingBumps, setPendingBumps] = React.useState<PendingBump[]>([]);

  // Live builds show the server's real audit record (loaded in the log tab); the demo keeps its sample entries.
  const [auditLogs, setAuditLogs] = React.useState<AuditLog[]>(BACKEND_CONFIGURED ? [] : [
    {
      id: 'log-init',
      timestamp: new Date(Date.now() - 30 * 60000).toISOString(),
      userId: 'system',
      userRole: 'administrator',
      action: 'Server Boot',
      details: 'Local KDS Node provisioned with 5-second Undo Grace Period and production persistent configuration.',
    },
    {
      id: 'log-pos-connected',
      timestamp: new Date(Date.now() - 29 * 60000).toISOString(),
      userId: 'system',
      userRole: 'administrator',
      action: 'Square POS Sync',
      details: 'Secure SSL link established with Square Orders, Catalog, and Inventory endpoints.',
    },
  ]);

  // --- DEVICE IDENTITY MODEL ---
  // No individual staff login exists anywhere. A device is either paired to a
  // station and usable by anyone on shift with no login, or temporarily in
  // Admin Mode for configuration — which does require real Admin credentials
  // against the backend below.
  const [isAdminMode, setIsAdminMode] = React.useState(false);
  const [showAdminLogin, setShowAdminLogin] = React.useState(false);
  const [adminEmailInput, setAdminEmailInput] = React.useState('');
  const [adminPasswordInput, setAdminPasswordInput] = React.useState('');
  const [showAdminPassword, setShowAdminPassword] = React.useState(false);
  // The password always starts hidden each time the login opens.
  React.useEffect(() => { if (!showAdminLogin) setShowAdminPassword(false); }, [showAdminLogin]);
  const [adminLoginError, setAdminLoginError] = React.useState<string | null>(null);
  // Security (v0.15.0): two-step code, forgot / reset password, and why the last session ended.
  const SIGNED_OUT_KEY = 'sufra_signed_out_reason';
  const [loginStep, setLoginStep] = React.useState<'login' | 'code' | 'forgot' | 'reset'>(() =>
    BACKEND_CONFIGURED && new URLSearchParams(window.location.search).get('reset') ? 'reset' : 'login'
  );
  const [loginChallenge, setLoginChallenge] = React.useState<string | null>(null);
  const [loginCode, setLoginCode] = React.useState('');
  const [loginInfo, setLoginInfo] = React.useState<string | null>(() => {
    try { const r = sessionStorage.getItem(SIGNED_OUT_KEY); if (r) sessionStorage.removeItem(SIGNED_OUT_KEY); return r; } catch { return null; }
  });
  const [resetPw, setResetPw] = React.useState('');
  const [resetPw2, setResetPw2] = React.useState('');
  const [loginBusy, setLoginBusy] = React.useState(false);
  const [adminIdleMinutes, setAdminIdleMinutes] = React.useState<number>(30);
  const lastActivityRef = React.useRef<number>(Date.now());
  // Open the login straight away for a reset link, or to say why the Admin was signed out.
  // (Never pops up over a kitchen screen: there the message shows the next time the login opens.)
  React.useEffect(() => {
    if (BACKEND_CONFIGURED && (loginStep === 'reset' || (loginInfo && !getDeviceCredential() && !isStationApp))) setShowAdminLogin(true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const currentUserRole: UserRole = isAdminMode ? 'administrator' : 'station_device';

  // --- BACKEND CONNECTIVITY ---
  // True once the real backend has been reached at least once. Until then (no
  // deployment exists yet, or the backend is unreachable), the app runs on its
  // local in-memory demo data exactly as before — this is a graceful fallback,
  // not a silent failure, and is always visible in the header.
  const [isBackendConnected, setIsBackendConnected] = React.useState(false);
  const [backendVenueId, setBackendVenueId] = React.useState<string | null>(null);
  const [activeStationId, setActiveStationId] = React.useState<string>(() => {
    return localStorage.getItem('sufra_kds_station_id') || 'st-grill';
  });

  React.useEffect(() => {
    if (activeStationId) {
      localStorage.setItem('sufra_kds_station_id', activeStationId);
    }
  }, [activeStationId]);

  const [activeWorkspaceTab, setActiveWorkspaceTab] = React.useState<'split' | 'single' | 'dashboard' | 'customer'>('split');

  // --- ANDROID APP: STATION MODE ---
  // On a kitchen screen the app opens straight into its own station (or the
  // Customer Display), full screen, with no console. The web version is unchanged.
  // ?station-mode=1 shows the same view in a browser, for checking only.
  const isStationApp = React.useMemo(() => {
    const w = window as any;
    try {
      if (w.Capacitor && typeof w.Capacitor.isNativePlatform === 'function' && w.Capacitor.isNativePlatform()) return true;
    } catch { /* not the Android app */ }
    if (window.location.protocol === 'https:' && window.location.hostname === 'localhost') return true;
    return new URLSearchParams(window.location.search).get('station-mode') === '1';
  }, []);
  const [isScreenPaired, setIsScreenPaired] = React.useState<boolean>(() =>
    BACKEND_CONFIGURED ? !!getDeviceCredential() : localStorage.getItem('sufra_kds_station_id') !== null
  );
  const [screenRole, setScreenRole] = React.useState<'station' | 'customer'>(() =>
    localStorage.getItem('sufra_kds_screen_role') === 'customer' ? 'customer' : 'station'
  );
  const [stationAppConsoleOpen, setStationAppConsoleOpen] = React.useState(false);
  const [showScreenSetup, setShowScreenSetup] = React.useState(false);
  const [openSetupAfterLogin, setOpenSetupAfterLogin] = React.useState(false);

  React.useEffect(() => {
    localStorage.setItem('sufra_kds_screen_role', screenRole);
  }, [screenRole]);
  // Console Light / Dark (redesign), remembered on this device.
  const [consoleTheme, setConsoleTheme] = React.useState<'light' | 'dark'>(() => {
    try { return localStorage.getItem('sufra_console_theme') === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
  });
  React.useEffect(() => { try { localStorage.setItem('sufra_console_theme', consoleTheme); } catch { /* storage unavailable */ } }, [consoleTheme]);
  const [singleViewTab, setSingleViewTab] = React.useState<'kds' | 'expeditor' | 'pos' | 'printers' | 'stock' | 'admin' | 'logs' | 'dashboard'>('kds');
  
  // Internet status (Section 10: Offline Operation and Recovery)
  const [isOffline, setIsOffline] = React.useState(false);
  const [offlineBufferQueue, setOfflineBufferQueue] = React.useState<Order[]>([]);

  // --- ADMIN LOGIN / LOGOUT (the only login in the whole system) ---
  // Demo credentials used only when the real backend isn't reachable yet —
  // matches the backend's own seed script so the same login works either way
  // once the backend is actually deployed.
  const DEMO_ADMIN_EMAIL = 'admin@sufra.example';
  const DEMO_ADMIN_PASSWORD = 'ChangeMe123!';

  React.useEffect(() => {
    if (openSetupAfterLogin && isAdminMode) {
      setOpenSetupAfterLogin(false);
      setShowScreenSetup(true);
    }
  }, [openSetupAfterLogin, isAdminMode]);

  const loginErrorText = (err: unknown, wrong: string) =>
    err instanceof ApiError
      ? (err.status === 401 && !/took too long|Log in again/.test(err.message) ? wrong : err.message)
      : 'Could not reach the backend server.';

  /** Signed in (password, and the code when two-step verification is on). */
  const completeAdminLogin = (r: AdminLoginResult) => {
    const { token, admin } = r;
    if (!token) return;
    setAdminToken(token);
    if (r.idleMinutes) setAdminIdleMinutes(r.idleMinutes);
    lastActivityRef.current = Date.now();
    setIsAdminMode(true);
    setShowAdminLogin(false);
    setAdminEmailInput('');
    setAdminPasswordInput('');
    setLoginStep('login');
    setLoginChallenge(null);
    setLoginCode('');
    setLoginInfo(null);
    writeLog('Admin Login', 'Admin authenticated on this device.', 'admin', 'administrator');
    // A browser that isn't a paired screen (Admin from anywhere): follow the venue live
    // and load today's orders, so every station can be viewed remotely.
    const remoteAdmin = !getDeviceCredential() && !isStationApp && !!admin?.venueId;
    setAdminVenues(admin?.venues || []);
    setAdminRole(admin?.role === 'manager' ? 'manager' : 'owner');
    setPlatformAdmin(!!admin?.platformAdmin);
    // Start on this screen's own venue when it is paired (and the Admin may manage it), otherwise the Admin's home venue.
    const startVenue = deviceVenueId && (admin?.venues || []).some(v => v.id === deviceVenueId) ? deviceVenueId : admin?.venueId || null;
    setAdminVenueId(startVenue);
    if (remoteAdmin && startVenue) setLiveVenueId(startVenue);
    loadLiveData(remoteAdmin).catch(() => {}); // stations for "Set up this screen" (and orders when remote)
  };

  const handleLoginCode = async () => {
    if (!loginChallenge) { setLoginStep('login'); return; }
    setAdminLoginError(null);
    setLoginBusy(true);
    try {
      completeAdminLogin(await api.adminLogin2fa(loginChallenge, loginCode.trim()));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && /took too long|Log in again/.test(err.message)) {
        setLoginStep('login'); setLoginChallenge(null);
      }
      setAdminLoginError(loginErrorText(err, 'That code is not right. Check the app and try again.'));
    } finally {
      setLoginBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    setAdminLoginError(null);
    setLoginBusy(true);
    try {
      const r = await api.forgotPassword(adminEmailInput.trim());
      setLoginInfo(r.message);
      setLoginStep('login');
    } catch (err) {
      setAdminLoginError(err instanceof ApiError ? err.message : 'Could not reach the backend server.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleResetPassword = async () => {
    setAdminLoginError(null);
    if (resetPw.length < 10) { setAdminLoginError('The new password must be at least 10 characters.'); return; }
    if (resetPw !== resetPw2) { setAdminLoginError('The two passwords are not the same.'); return; }
    const token = new URLSearchParams(window.location.search).get('reset') || '';
    setLoginBusy(true);
    try {
      await api.resetPassword(token, resetPw);
      setResetPw(''); setResetPw2('');
      try { const u = new URL(window.location.href); u.searchParams.delete('reset'); window.history.replaceState(null, '', u.toString()); } catch { /* ignore */ }
      setLoginInfo('Password changed. Log in with the new password.');
      setLoginStep('login');
    } catch (err) {
      setAdminLoginError(err instanceof ApiError ? err.message : 'Could not reach the backend server.');
    } finally {
      setLoginBusy(false);
    }
  };

  const closeAdminLogin = () => {
    setShowAdminLogin(false); setAdminEmailInput(''); setAdminPasswordInput(''); setAdminLoginError(null);
    setLoginCode(''); setLoginChallenge(null); setResetPw(''); setResetPw2(''); setLoginInfo(null);
    if (loginStep !== 'reset') setLoginStep('login');
  };

  const handleAdminLoginAttempt = async () => {
    setAdminLoginError(null);

    if (BACKEND_CONFIGURED) {
      setLoginBusy(true);
      try {
        const r = await api.adminLogin(adminEmailInput.trim(), adminPasswordInput);
        if (r.twoFactorRequired && r.challenge) {
          // Password right: now the code from the authenticator app.
          setLoginChallenge(r.challenge);
          setLoginCode('');
          setAdminPasswordInput('');
          setLoginInfo(null);
          setLoginStep('code');
          return;
        }
        completeAdminLogin(r);
      } catch (err) {
        setAdminLoginError(loginErrorText(err, 'Incorrect email or password.'));
      } finally {
        setLoginBusy(false);
      }
      return;
    }

    // No live backend yet — fall back to local demo credentials so Admin
    // features remain fully testable on the standalone prototype.
    if (adminEmailInput.trim().toLowerCase() === DEMO_ADMIN_EMAIL && adminPasswordInput === DEMO_ADMIN_PASSWORD) {
      setIsAdminMode(true);
      setShowAdminLogin(false);
      setAdminEmailInput('');
      setAdminPasswordInput('');
      writeLog('Admin Login', 'Admin authenticated on this device (local demo mode — no backend connected).', 'admin', 'administrator');
    } else {
      setAdminLoginError(`Incorrect email or password. (Demo login: ${DEMO_ADMIN_EMAIL} / ${DEMO_ADMIN_PASSWORD})`);
    }
  };

  const handleAdminLogout = (reason?: string) => {
    // Ends the session on the server too (unless the server already ended it).
    if (BACKEND_CONFIGURED && getAdminToken() && !reason) api.adminLogout().catch(() => {});
    if (reason) { try { sessionStorage.setItem(SIGNED_OUT_KEY, reason); } catch { /* ignore */ } }
    setAdminToken(null);
    setAdminVenueId(null);
    setAdminVenues([]);
    setIsAdminMode(false);
    // Live: start completely fresh, so the next person who logs in never sees the
    // previous login's venues, orders or settings. A paired screen reopens as its own
    // station; a browser goes back to the login.
    if (BACKEND_CONFIGURED) { window.location.reload(); return; }
    writeLog('Admin Logout', 'Admin session ended. Device returned to its paired station, no login required.', 'admin', 'administrator');
  };
  // Security (v0.15.0): back to the login when the server ends the session (signed out
  // remotely, timed out, or a token from before this update), or after the set time
  // with no activity on this screen.
  const logoutRef = React.useRef(handleAdminLogout);
  logoutRef.current = handleAdminLogout;
  React.useEffect(() => {
    setAdminSessionEndedHandler((message) => { if (getAdminToken()) logoutRef.current(message); });
    return () => setAdminSessionEndedHandler(null);
  }, []);
  React.useEffect(() => {
    if (!BACKEND_CONFIGURED || !isAdminMode) return;
    const touch = () => { lastActivityRef.current = Date.now(); };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    events.forEach(e => window.addEventListener(e, touch, { passive: true }));
    const timer = window.setInterval(() => {
      if (getAdminToken() && Date.now() - lastActivityRef.current > adminIdleMinutes * 60 * 1000) {
        api.adminLogout().catch(() => {});
        logoutRef.current(`Signed out after ${adminIdleMinutes} minutes with no activity. Please log in again.`);
      }
    }, 5000);
    return () => { events.forEach(e => window.removeEventListener(e, touch)); window.clearInterval(timer); };
  }, [isAdminMode, adminIdleMinutes]);


  // --- LIVE CONNECTION (Android app) ---
  // Demo builds (the web demo) never connect: they run on demo data exactly as
  // approved. Live builds load everything from the server, keep screens in step
  // over Socket.IO, and never fall back to demo data.
  const [liveStatus, setLiveStatus] = React.useState<'demo' | 'connecting' | 'ready' | 'offline'>(BACKEND_CONFIGURED ? 'connecting' : 'demo');
  const [liveNotice, setLiveNotice] = React.useState<string | null>(null);
  const [liveVenueId, setLiveVenueId] = React.useState<string | null>(null);
  // Multi-venue: the venues this Admin can manage, and the venue this screen is paired to.
  const [adminVenues, setAdminVenues] = React.useState<{ id: string; name: string }[]>([]);
  const [adminRole, setAdminRole] = React.useState<'owner' | 'manager'>('owner');
  const [platformAdmin, setPlatformAdmin] = React.useState(false);
  const [deviceVenueId, setDeviceVenueId] = React.useState<string | null>(null);
  const liveVenueRef = React.useRef<string | null>(null);
  React.useEffect(() => { liveVenueRef.current = liveVenueId; }, [liveVenueId]);
  const [venueName, setVenueName] = React.useState<string | null>(null);

  const showLiveNotice = (msg: string) => {
    setLiveNotice(msg);
    window.setTimeout(() => setLiveNotice(cur => (cur === msg ? null : cur)), 6000);
  };
  const liveErrorMessage = (err: unknown) =>
    err instanceof ApiError ? err.message : 'Could not reach the server. Check the internet connection.';

  const loadLiveData = async (withOrders: boolean) => {
    const [st, cf, mn, pr] = await Promise.all([api.getStations(), api.getConfig(), api.getMenu(), api.getPrinters()]);
    setSyncStockToSquare(!!cf.config?.syncStockToSquare);
    setPrintOpts({ everyItem: cf.config?.printItemOnPack !== false, wholeOrder: cf.config?.printOrderOnPack !== false });
    setDocketDisplay(docketDisplayFrom(cf.config));
    setAlertSettings({ enabled: !!cf.config?.alertsEnabled, emails: cf.config?.alertEmails || [], emailReady: !!(cf as any).emailReady,
      sender: { email: cf.config?.alertFromEmail || '', passwordSet: !!cf.config?.alertFromPasswordSet, host: cf.config?.alertSmtpHost || 'smtp.gmail.com', port: cf.config?.alertSmtpPort || 465 } });
    const stations = mapStations(st.stations);
    setConfig(prev => applyServerConfig(prev, stations, cf.config));
    // Live: if the selected station doesn't exist on the server (e.g. a demo station), show the first one.
    setActiveStationId(prev => (stations.some(x => x.id === prev) ? prev : stations[0]?.id || prev));
    setVenueName((cf as any).venue?.name || null);
    setMenuItems(mn.items.map(mapMenuItem));
    setPrinters(pr.printers.map(mapPrinter));
    if (withOrders && (getDeviceCredential() || getAdminToken())) {
      const od = await api.getOrders({ filter: 'today' });
      setOrders(od.orders.map(mapOrder));
    }
    setIsBackendConnected(true);
    setLiveStatus('ready');
  };

  const upsertLiveOrder = (serverOrder: any) => {
    if (!serverOrder) return;
    if (serverOrder.venueId && liveVenueRef.current && String(serverOrder.venueId) !== liveVenueRef.current) return; // another venue's order
    if (serverOrder.cancelledAt) { // cancelled in Square: off every screen
      const cid = String(serverOrder._id);
      setOrders(prev => prev.filter(x => x.id !== cid));
      return;
    }
    const o = mapOrder(serverOrder);
    setOrders(prev => {
      const i = prev.findIndex(x => x.id === o.id);
      if (i === -1) return [o, ...prev];
      const next = prev.slice();
      next[i] = o;
      return next;
    });
  };

  // Boot: a paired screen checks its key with the server and loads its data.
  React.useEffect(() => {
    if (!BACKEND_CONFIGURED) return;
    let cancelled = false;
    let retry: number | undefined;
    async function boot() {
      if (!getDeviceCredential()) {
        setIsScreenPaired(false);
        setLiveStatus((await checkServerHealth()) ? 'ready' : 'offline');
        return;
      }
      try {
        const me = await api.whoAmI();
        setDeviceVenueId(me.venueId);
        if (cancelled) return;
        setLiveVenueId(me.venueId);
        setScreenRole(me.role === 'customer_display' ? 'customer' : 'station');
        if (me.role === 'station') setActiveStationId(me.stationId);
        setIsScreenPaired(true);
        await loadLiveData(true);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 409)) {
          // Unpaired, or its station was removed: an Admin sets it up again.
          setDeviceCredential(null);
          setIsScreenPaired(false);
          setLiveStatus('ready');
          showLiveNotice('This screen needs to be set up again by an Admin.');
          return;
        }
        setLiveStatus('offline');
        retry = window.setTimeout(boot, 10000);
      }
    }
    boot();
    return () => {
      cancelled = true;
      if (retry) window.clearTimeout(retry);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live updates: every screen in the venue hears every change.
  React.useEffect(() => {
    if (!BACKEND_CONFIGURED || !liveVenueId) return;
    const socket = connectSocket(liveVenueId);
    const onOrder = ({ orderId }: { orderId: string }) => {
      if (liveInFlight.current[orderId]) return; // our own actions still on their way; final refetch covers it
      api.getOrder(orderId).then(r => upsertLiveOrder(r.order)).catch(() => {});
    };
    const onConfig = () => { loadLiveData(false).catch(() => {}); };
    const reloadOrders = () => {
      if (!getDeviceCredential()) return;
      api.getOrders({ filter: 'today' })
        .then(r => { setOrders(r.orders.map(mapOrder)); setLiveStatus('ready'); })
        .catch(() => setLiveStatus('offline'));
    };
    socket.on('order:updated', onOrder);
    socket.on('config:updated', onConfig);
    socket.on('connect', reloadOrders); // catches up on anything missed while disconnected
    const safety = window.setInterval(reloadOrders, 30000); // belt and braces if an event is ever missed
    return () => {
      socket.off('order:updated', onOrder);
      socket.off('config:updated', onConfig);
      socket.off('connect', reloadOrders);
      window.clearInterval(safety);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveVenueId]);

  // Live printing: the Packing & Pass screen runs the print runner and shows
  // "Check This Label" for any print with an uncertain result.
  const [printState, setPrintState] = React.useState<RunnerState>({ status: 'idle' });
  const [uncertainJobs, setUncertainJobs] = React.useState<any[]>([]);
  const pairedStationForPrint = config.stations.find(s => s.id === activeStationId);
  const isLivePackingScreen = BACKEND_CONFIGURED && isStationApp && isScreenPaired && screenRole === 'station'
    && !!pairedStationForPrint && isPackingStationObj(pairedStationForPrint);
  React.useEffect(() => {
    if (!isLivePackingScreen || !liveVenueId) return;
    const refresh = () => { api.listPrintJobs(['uncertain']).then(r => setUncertainJobs(r.jobs)).catch(() => {}); };
    refresh();
    const poll = window.setInterval(refresh, 5000);
    const runner = canPrintHere() ? startPrintRunner(setPrintState) : null;
    const socket = connectSocket(liveVenueId);
    const onJob = () => { runner?.kick(); refresh(); };
    socket.on('printjob:updated', onJob);
    return () => { window.clearInterval(poll); runner?.stop(); socket.off('printjob:updated', onJob); };
  }, [isLivePackingScreen, liveVenueId]);
  const resolveUncertain = (jobId: string, action: 'reprint' | 'mark_printed') => {
    api.resolvePrintJob(jobId, action)
      .then(() => api.listPrintJobs(['uncertain']).then(r => setUncertainJobs(r.jobs)))
      .catch(err => showLiveNotice(liveErrorMessage(err)));
  };

  // Multi-venue: switch which venue this Admin is working on. Only that venue's
  // stations, menu, settings and orders load; changes apply to that venue only.
  const switchAdminVenue = async (venueId: string) => {
    if (!venueId || venueId === getAdminVenueId()) return;
    setAdminVenueId(venueId);
    setOrders([]);
    setPendingBumps([]);
    setLiveVenueId(venueId);
    liveVenueRef.current = venueId;
    try { await loadLiveData(true); } catch (err) { showLiveNotice(liveErrorMessage(err)); }
  };
  const refreshAdminVenues = async (selectId?: string) => {
    const r = await api.listVenues();
    setAdminVenues(r.venues);
    if (selectId) await switchAdminVenue(selectId);
    return r.venues;
  };
  const currentAdminVenue = adminVenues.find(v => v.id === getAdminVenueId()) || null;

  // Live: Square connection, managed from Admin.
  const [squareStatus, setSquareStatus] = React.useState<SquareStatus | null>(null);
  const [syncStockToSquare, setSyncStockToSquare] = React.useState(false);
  // Printing "When bumped" options (live): Every item = stickers, Whole order = docket once all are bumped.
  const [printOpts, setPrintOpts] = React.useState<{ everyItem: boolean; wholeOrder: boolean }>({ everyItem: true, wholeOrder: true });
  const [alertSettings, setAlertSettings] = React.useState<{ enabled: boolean; emails: string[]; emailReady: boolean; sender: { email: string; passwordSet: boolean; host: string; port: number } }>({ enabled: false, emails: [], emailReady: false, sender: { email: '', passwordSet: false, host: 'smtp.gmail.com', port: 465 } });
  const [squareBusy, setSquareBusy] = React.useState(false);
  const [squareLink, setSquareLink] = React.useState<string | null>(null);
  const [squareMessage, setSquareMessage] = React.useState<string | null>(null);
  const refreshSquare = async () => {
    try { setSquareStatus(await api.squareStatus()); if (squareLink) setSquareLink(null); }
    catch (err) { setSquareMessage(liveErrorMessage(err)); }
  };
  React.useEffect(() => {
    if (BACKEND_CONFIGURED && isAdminMode && singleViewTab === 'admin') refreshSquare();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdminMode, singleViewTab, liveVenueId]);
  const squareRun = async (fn: () => Promise<void>) => {
    setSquareBusy(true); setSquareMessage(null);
    try { await fn(); } catch (err) { setSquareMessage(liveErrorMessage(err)); } finally { setSquareBusy(false); }
  };
  const squarePanel = BACKEND_CONFIGURED ? {
    status: squareStatus, busy: squareBusy, link: squareLink, message: squareMessage,
    onConnect: () => squareRun(async () => {
      const { url } = await api.squareConnectLink();
      setSquareLink(url);
      window.open(url, '_blank');
    }),
    onRefresh: () => squareRun(refreshSquare),
    onImport: () => squareRun(async () => {
      const r = await api.squareImportMenu();
      setSquareMessage(`${r.imported} menu items imported.${r.combos ? ` ${r.combos} combo${r.combos === 1 ? '' : 's'} picked up from Square.` : ''}${r.newCategories ? ` ${r.newCategories} new categories need a station in Category Routing.` : ''}`);
      await loadLiveData(false);
    }),
    onDisconnect: () => squareRun(async () => {
      if (!window.confirm('Disconnect Square? New orders will stop coming to the screens until it is connected again.')) return;
      await api.squareDisconnect();
      setSquareMessage('Square disconnected.');
      await refreshSquare();
    }),
    onSetLocation: (id: string) => squareRun(async () => { await api.squareSetLocation(id); await refreshSquare(); }),
  } : undefined;

  // Live: the audit log tab shows the server's record (oldest first; the screen shows newest at the top).
  React.useEffect(() => {
    if (!BACKEND_CONFIGURED || !isAdminMode || singleViewTab !== 'logs') return;
    api.getAuditLogs()
      .then(r => setAuditLogs(r.logs.map(mapAuditLog).reverse()))
      .catch(err => showLiveNotice(liveErrorMessage(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdminMode, singleViewTab, liveVenueId]);

  // Live actions: the server decides; the screen shows the result and the undo countdown.
  const liveRun = async <T,>(p: Promise<T>): Promise<T | null> => {
    try { return await p; } catch (err) { showLiveNotice(liveErrorMessage(err)); return null; }
  };
  // --- Smooth live actions ---
  // A tap changes the screen instantly (the same counting rules as the server);
  // the server confirms in the background. Each item's actions reach the server
  // strictly in the order they were tapped, and while an order has actions on
  // their way, intermediate updates for it are ignored so nothing flickers. When
  // the last one is confirmed, the screen takes the server's final state. If the
  // server refuses something, the screen corrects itself and says why.
  const liveQueues = React.useRef<Record<string, Promise<unknown>>>({});
  const liveInFlight = React.useRef<Record<string, number>>({});
  const enqueueLive = <T,>(key: string, fn: () => Promise<T>): Promise<T> => {
    const next = (liveQueues.current[key] || Promise.resolve()).catch(() => {}).then(fn);
    liveQueues.current[key] = next.catch(() => {});
    return next;
  };
  const beginLive = (orderId: string) => { liveInFlight.current[orderId] = (liveInFlight.current[orderId] || 0) + 1; };
  const endLive = (orderId: string) => {
    const n = (liveInFlight.current[orderId] || 1) - 1;
    if (n > 0) { liveInFlight.current[orderId] = n; return; }
    delete liveInFlight.current[orderId];
    api.getOrder(orderId).then(r => upsertLiveOrder(r.order)).catch(() => {});
  };
  const applyLiveCount = (kind: 'item_prep' | 'item_pack', orderId: string, itemId: string, delta: 1 | -1) => {
    setOrders(prev => prev.map(o => {
      if (o.id !== orderId) return o;
      const items = o.items.map(it => {
        if (it.id !== itemId) return it;
        if (kind === 'item_prep') {
          const next = Math.max(0, Math.min(it.quantity, it.completedQuantity + delta));
          return { ...it, completedQuantity: next, status: (next >= it.quantity ? 'completed' : next > 0 ? 'preparing' : it.recalledAt ? 'recalled' : 'pending') as OrderItem['status'] };
        }
        return { ...it, packedQuantity: Math.max(0, Math.min(it.completedQuantity, it.packedQuantity + delta)) };
      });
      if (o.status === 'completed') return { ...o, items };
      const allPrepared = items.every(i => i.completedQuantity >= i.quantity);
      const anyStarted = items.some(i => i.completedQuantity > 0);
      return { ...o, items, status: (allPrepared ? 'ready_to_pack' : anyStarted ? 'preparing' : 'received') as Order['status'] };
    }));
  };
  const liveBump = (kind: 'item_prep' | 'item_pack', orderId: string, itemId: string) => {
    if (!getDeviceCredential()) { showLiveNotice('View only: bumping happens on the kitchen screens.'); return; }
    const item = orders.find(o => o.id === orderId)?.items.find(i => i.id === itemId);
    if (!item) return;
    if (kind === 'item_prep' && item.completedQuantity >= item.quantity) return;
    if (kind === 'item_pack' && item.packedQuantity >= item.completedQuantity) return;

    applyLiveCount(kind, orderId, itemId, 1);
    const tempId = `live-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const secs = config.undoGracePeriodSeconds;
    if (secs > 0) {
      setPendingBumps(prev => [{
        id: tempId, orderId, itemId, bumpType: kind,
        itemPreviousQty: { completed: 0, packed: 0, status: 'pending' }, orderPreviousStatus: 'preparing',
        scheduledPrintJobs: [], willCompleteOrder: false,
        secondsRemaining: secs, totalSeconds: secs, startTime: Date.now(),
      }, ...prev]);
    }
    beginLive(orderId);
    enqueueLive(`${orderId}:${itemId}`, () => (kind === 'item_prep' ? api.prepareItem(orderId, itemId) : api.packItem(orderId, itemId)))
      .then(r => {
        // Keep the same countdown, now tied to the server's undo window.
        setPendingBumps(prev => (r.pendingActionId ? prev.map(b => (b.id === tempId ? { ...b, id: r.pendingActionId! } : b)) : prev.filter(b => b.id !== tempId)));
      })
      .catch(err => {
        setPendingBumps(prev => prev.filter(b => b.id !== tempId));
        showLiveNotice(liveErrorMessage(err));
      })
      .finally(() => endLive(orderId));
  };
  const liveUndo = (bump: PendingBump) => {
    if (!getDeviceCredential()) { showLiveNotice('View only: bumping happens on the kitchen screens.'); return; }
    setPendingBumps(prev => prev.filter(b => b.id !== bump.id));
    if (!bump.itemId) return;
    const itemId = bump.itemId;
    const kind = bump.bumpType === 'item_pack' ? 'item_pack' : 'item_prep';
    applyLiveCount(kind, bump.orderId, itemId, -1);
    beginLive(bump.orderId);
    enqueueLive(`${bump.orderId}:${itemId}`, () => (kind === 'item_pack' ? api.undoPack(bump.orderId, itemId) : api.undoPrepare(bump.orderId, itemId)))
      .catch(err => showLiveNotice(liveErrorMessage(err)))
      .finally(() => endLive(bump.orderId));
  };

  // --- LOGGING HELPER ---
  const writeLog = (action: string, details: string, userId = 'staff', role: UserRole = currentUserRole, orderId?: string) => {
    const newLog: AuditLog = {
      id: createRandomId('log'),
      timestamp: new Date().toISOString(),
      userId,
      userRole: role,
      action,
      details,
      orderId,
    };
    setAuditLogs(prev => [...prev, newLog]);
  };

  // --- ORDER SUBMISSION HANDLER (SQUARE WEBHOOK SIMULATOR) ---
  const handleOrderSubmit = (newOrder: Order) => {
    if (BACKEND_CONFIGURED) {
      // Live orders come from Square. Admin can still send a test order when the server allows it.
      if (!isAdminMode) { showLiveNotice('Orders come from Square on the live system.'); return; }
      const items = newOrder.items.map(i => ({ name: i.name, category: menuItems.find(m => m.id === i.menuItemId)?.category || '', quantity: i.quantity, modifiers: i.modifiers }));
      liveRun(api.createTestOrder({ customerName: newOrder.customerName, tableNumber: newOrder.tableNumber, comboName: newOrder.comboName, notes: newOrder.notes, items }))
        .then(r => r && upsertLiveOrder(r.order));
      return;
    }
    if (isOffline) {
      // Buffer the order in simulated "Square cloud buffer"
      setOfflineBufferQueue(prev => [...prev, newOrder]);
      writeLog(
        'Square Webhook Queued',
        `Internet outage in progress. Order ${newOrder.id} successfully queued on Square Cloud buffers.`,
        'square_api',
        'administrator',
        newOrder.id
      );
      return;
    }

    // Standard immediate ingest
    setOrders(prev => [newOrder, ...prev]);
    writeLog(
      'Square Webhook Received',
      `New order from ${newOrder.customerName} (${newOrder.tableNumber || 'Takeaway'}) successfully ingested and routed.`,
      'square_api',
      'administrator',
      newOrder.id
    );
  };

  // --- INTERNET RECOVERY SIMULATION ---
  const handleToggleInternet = () => {
    if (BACKEND_CONFIGURED) { showLiveNotice('The offline simulator is for the demo only.'); return; }
    if (isOffline) {
      // Reconnecting!
      setIsOffline(false);
      writeLog(
        'Network Recovered',
        'Local server internet link re-established. Synchronising missed orders from Square Cloud API buffers...',
        'system',
        'administrator'
      );

      // Ingest backlogged orders
      if (offlineBufferQueue.length > 0) {
        setTimeout(() => {
          setOrders(prev => [...offlineBufferQueue, ...prev]);
          offlineBufferQueue.forEach(order => {
            writeLog(
              'Backlog Synchronised',
              `Autorecover: Missed order ${order.id} for ${order.customerName} successfully pulled down and routed.`,
              'square_api',
              'administrator',
              order.id
            );
          });
          setOfflineBufferQueue([]);
        }, 1500);
      }
    } else {
      // Going offline
      setIsOffline(true);
      writeLog(
        'Network Disrupted',
        'Internet outage simulated. Local network communication remains ACTIVE. Webhooks from Square are buffered.',
        'system',
        'administrator'
      );
    }
  };

  // --- PEAK RUSH SIMULATOR ---
  const handleSimulateRush = () => {
    if (BACKEND_CONFIGURED) { showLiveNotice('The rush simulator is for the demo only.'); return; }
    const customerNames = [
      'Sarah Jenkins', 'Michael Chang', 'Emma Watson', 'Liam Neeson', 
      'Sophia Loren', 'James Bond', 'Olivia Wilde', 'David Beckham'
    ];
    const sources: Array<'Square POS' | 'Online Store'> = ['Square POS', 'Online Store'];
    
    const newSimulatedOrders: Order[] = [];
    
    for (let i = 0; i < 5; i++) {
      const orderId = createRandomId('ord');
      const randomCustomer = customerNames[Math.floor(Math.random() * customerNames.length)];
      const randomSource = sources[Math.floor(Math.random() * sources.length)];
      const tableNum = randomSource === 'Square POS' ? String(Math.floor(Math.random() * 20) + 1) : undefined;
      
      // select 1-3 random menu items
      const selectedItems: MenuItem[] = [];
      const count = Math.floor(Math.random() * 3) + 1;
      while (selectedItems.length < count) {
        const item = menuItems[Math.floor(Math.random() * menuItems.length)];
        if (item.inStock && !selectedItems.some(si => si.id === item.id)) {
          selectedItems.push(item);
        }
      }
      
      const orderItems: OrderItem[] = selectedItems.map(menuItem => {
        const qty = Math.floor(Math.random() * 2) + 1;
        const mods: string[] = [];
        // FIX: previously compared against 'pizza'/'kitchen'/'drinks'/'desserts'
        // — stale categories from an earlier demo menu that no real Sufra item
        // ever has, so Simulate Rush never generated any modifiers at all.
        if (menuItem.category === 'From Our Grill' || menuItem.category === 'Mains') {
          const options = ['EXTRA MEAT', 'WELL DONE', 'MEDIUM', 'EXTRA RICE', 'SAUCE ON SIDE'];
          if (Math.random() > 0.45) mods.push(options[Math.floor(Math.random() * options.length)]);
        } else if (menuItem.category === 'Hot Mezze' || menuItem.category === 'Cold Mezze' || menuItem.category === 'Salads & Dips') {
          const options = ['NO ONIONS', 'SESAME ALLERGY — TAHINI-FREE', 'EXTRA CRISPY', 'PINE NUTS ADD-ON'];
          if (Math.random() > 0.45) mods.push(options[Math.floor(Math.random() * options.length)]);
        } else if (menuItem.category === 'Coffee & Hot Drinks' || menuItem.category === 'Cold Drinks') {
          const options = ['OAT MILK', 'EXTRA SHOT', 'NO ICE', 'ADD LEMON SLICE'];
          if (Math.random() > 0.6) mods.push(options[Math.floor(Math.random() * options.length)]);
        } else if (menuItem.category === 'Pancakes & French Toast') {
          const options = ['ALLERGY: NUTS', 'EXTRA MASCARPONE', 'SUB MAPLE FOR HONEY'];
          if (Math.random() > 0.6) mods.push(options[Math.floor(Math.random() * options.length)]);
        }
        
        return {
          id: createRandomId('itm-inst'),
          menuItemId: menuItem.id,
          name: menuItem.name,
          quantity: qty,
          completedQuantity: 0,
          packedQuantity: 0,
          status: 'pending' as const,
          stationId: menuItem.stationId,
          reprintCount: 0,
          modifiers: mods.length > 0 ? mods : undefined,
        };
      });
      
      const newOrder: Order = {
        id: orderId,
        customerName: randomCustomer,
        tableNumber: tableNum,
        createdAt: new Date().toISOString(),
        status: 'preparing',
        items: orderItems,
        source: randomSource,
      };
      
      newSimulatedOrders.push(newOrder);
    }
    
    // Ingest all
    setOrders(prev => [...newSimulatedOrders, ...prev]);
    
    // Logs
    writeLog(
      'Peak Rush Simulated',
      `Injected 5 active multi-station orders to simulate critical load on kitchen.`,
      'system',
      'administrator'
    );
  };

  // --- PRINTER ACTIONS ---
  const queuePrintJob = (printerId: string, title: string, content: string, orderId?: string) => {
    const printer = printers.find(p => p.id === printerId);
    const newJob: PrintJob = {
      id: createRandomId('print-job'),
      printerId,
      title,
      content,
      timestamp: new Date().toISOString(),
      status: 'pending',
      attempts: 1,
    };

    if (!printer) return;

    if (printer.status === 'online') {
      newJob.status = 'printed';
      setPrintJobs(prev => [...prev, newJob]);
      writeLog(
        'Print Successful',
        `Printed: "${title}" on printer "${printer.name}"`,
        'local_printer_spooler',
        currentUserRole,
        orderId
      );
    } else {
      newJob.status = 'failed';
      newJob.errorMessage = printer.status === 'offline' ? 'Printer Offline (No ping)' : 'Paper Jam Detected';
      setPrintJobs(prev => [...prev, newJob]);
      writeLog(
        'Print Failure',
        `Failed to print: "${title}" on "${printer.name}" - ${newJob.errorMessage}`,
        'local_printer_spooler',
        currentUserRole,
        orderId
      );
    }
  };

  // --- AUTOMATIC RE-SPOOLER / RE-TRY THREAD (Section 8: Printer Failures & Duplicate prevention) ---
  React.useEffect(() => {
    const failedOrPendingJobs = printJobs.filter(j => j.status === 'failed' || j.status === 'pending');
    if (failedOrPendingJobs.length === 0) return;

    // Check if any failed jobs have their printers now restored to online
    const jobsToRetry = failedOrPendingJobs.filter(job => {
      const printer = printers.find(p => p.id === job.printerId);
      return printer && printer.status === 'online';
    });

    if (jobsToRetry.length === 0) return;

    // Trigger automatic reprint retry thread
    const timer = setTimeout(() => {
      setPrintJobs(prev => prev.map(job => {
        const printer = printers.find(p => p.id === job.printerId);
        if (job.status === 'failed' && printer && printer.status === 'online') {
          writeLog(
            'Print Retry Success',
            `Auto-Retry: Spooler printed backlogged "${job.title}" on printer "${printer.name}" after hardware recovery.`,
            'local_printer_spooler',
            currentUserRole
          );
          return { ...job, status: 'printed', attempts: job.attempts + 1, errorMessage: undefined };
        }
        return job;
      }));
    }, 1200);

    return () => clearTimeout(timer);
  }, [printers, printJobs]);

  const togglePrinterStatus = (printerId: string, status: 'online' | 'offline' | 'jammed') => {
    setPrinters(prev => prev.map(p => p.id === printerId ? { ...p, status } : p));
    const printer = printers.find(p => p.id === printerId);
    writeLog(
      'Printer State Changed',
      `Diagnostic status for printer "${printer?.name}" set to ${status.toUpperCase()}`,
      'hardware_monitor',
      currentUserRole
    );
  };

  const retryAllFailedJobs = () => {
    setPrintJobs(prev => prev.map(job => {
      const printer = printers.find(p => p.id === job.printerId);
      if (job.status === 'failed' && printer && printer.status === 'online') {
        return { ...job, status: 'printed', attempts: job.attempts + 1, errorMessage: undefined };
      }
      return job;
    }));
    writeLog('Print Manual Retry', 'Staff requested manual reprint on all spooler failure buffers.', 'staff');
  };

  // --- 5-SECOND UNDO BUMP GRACE PERIOD TICKER ---
  React.useEffect(() => {
    if (pendingBumps.length === 0) return;

    const interval = setInterval(() => {
      setPendingBumps(prevBumps => {
        const remainingBumps: PendingBump[] = [];
        // Oldest first, so bumps that end in the same second print in the order they were made
        // (the whole-order docket after the item dockets).
        const oldestFirst = [...prevBumps].sort((a, b) => a.startTime - b.startTime);

        oldestFirst.forEach(bump => {
          const nextSeconds = bump.secondsRemaining - 1;

          if (nextSeconds <= 0) {
            // GRACE PERIOD EXPIRED -> FINALIZE BUMP, DISPATCH PRINT JOBS & COMPLETE STATUS
            bump.scheduledPrintJobs.forEach(job => {
              queuePrintJob(job.printerId, job.title, job.content, job.orderId);
            });

            if (bump.willCompleteOrder) {
              setOrders(prevOrders => prevOrders.map(order => {
                if (order.id !== bump.orderId) return order;
                return {
                  ...order,
                  status: 'completed',
                  completedAt: new Date().toISOString(),
                };
              }));

              writeLog(
                'Order Completed (Finalized)',
                `Grace period elapsed for Order ${bump.orderId}. Final docket printed and order transitioned to Ready for Pickup.`,
                'expeditor',
                currentUserRole,
                bump.orderId
              );
            } else {
              writeLog(
                'Bump Finalized',
                `Grace period elapsed for Order ${bump.orderId}.`,
                'expeditor',
                currentUserRole,
                bump.orderId
              );
            }
          } else {
            remainingBumps.push({
              ...bump,
              secondsRemaining: nextSeconds,
            });
          }
        });

        // Keep the list newest first, as before.
        return remainingBumps.sort((a, b) => b.startTime - a.startTime);
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [pendingBumps, currentUserRole]);

  // --- UNDO BUMP ACTION (Cancels delayed prints, resets quantities, keeps order state) ---
  const handleUndoBump = (pendingBumpId: string) => {
    const targetBump = pendingBumps.find(b => b.id === pendingBumpId);
    if (!targetBump) return;
    if (BACKEND_CONFIGURED) { liveUndo(targetBump); return; }

    // 1. Revert order items and order status
    setOrders(prevOrders => prevOrders.map(order => {
      if (order.id !== targetBump.orderId) return order;

      if (targetBump.itemId) {
        const updatedItems = order.items.map(item => {
          if (item.id !== targetBump.itemId) return item;
          return {
            ...item,
            completedQuantity: targetBump.itemPreviousQty.completed,
            packedQuantity: targetBump.itemPreviousQty.packed,
            status: targetBump.itemPreviousQty.status as any,
          };
        });

        return {
          ...order,
          items: updatedItems,
          status: targetBump.orderPreviousStatus,
          completedAt: targetBump.orderPreviousStatus === 'completed' ? order.completedAt : undefined,
        };
      }

      return {
        ...order,
        status: targetBump.orderPreviousStatus,
        completedAt: targetBump.orderPreviousStatus === 'completed' ? order.completedAt : undefined,
      };
    }));

    // 2. Remove from pending bumps (aborts delayed label printing & docket printing)
    setPendingBumps(prev => prev.filter(b => b.id !== pendingBumpId));

    // 3. Log the undo
    writeLog(
      'Bump Undone (Grace Period)',
      `Operator cancelled bump for order ${targetBump.orderId} within ${targetBump.totalSeconds}s grace window. Scheduled label/docket printing cancelled.`,
      'kitchen_staff',
      currentUserRole,
      targetBump.orderId
    );
  };

  // --- BUMPING EVENT HANDLERS (With Configurable 0/3/5/10s Grace Period) ---
  // Docket display settings for every screen of the venue (Admin, Docket display).
  const [docketDisplay, setDocketDisplay] = React.useState<DocketDisplay>(DEFAULT_DOCKET_DISPLAY);

  // Bump all: the same as tapping Bump (or Pack) once per remaining unit, one after another,
  // so every unit keeps its own undo and server step exactly as before.
  const bumpRefs = React.useRef<{ prep: (o: string, i: string) => void; pack: (o: string, i: string) => void } | null>(null);
  const handleBumpAll = (orderId: string, itemId: string, kind: 'item_prep' | 'item_pack', units: number) => {
    for (let k = 0; k < units; k++) {
      window.setTimeout(() => {
        const r = bumpRefs.current;
        if (!r) return;
        if (kind === 'item_prep') r.prep(orderId, itemId); else r.pack(orderId, itemId);
      }, k * 80);
    }
  };

  const handleItemBump = (orderId: string, itemId: string) => {
    if (BACKEND_CONFIGURED) { liveBump('item_prep', orderId, itemId); return; }
    const targetOrder = orders.find(o => o.id === orderId);
    const targetItem = targetOrder?.items.find(i => i.id === itemId);
    if (!targetOrder || !targetItem) return;

    const previousItemCompleted = targetItem.completedQuantity;
    const previousItemPacked = targetItem.packedQuantity;
    const previousItemStatus = targetItem.status;
    const previousOrderStatus = targetOrder.status;

    const nextCompletedQty = Math.min(targetItem.quantity, targetItem.completedQuantity + 1);
    const isLineFinished = nextCompletedQty === targetItem.quantity;

    // Optimistically update item
    setOrders(prevOrders => prevOrders.map(order => {
      if (order.id !== orderId) return order;

      const updatedItems = order.items.map(item => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          completedQuantity: nextCompletedQty,
          status: isLineFinished ? 'completed' : 'preparing',
          lastBumpedAt: new Date().toISOString(),
        };
      });

      const allPrepared = updatedItems.every(i => i.completedQuantity === i.quantity);
      const nextStatus = allPrepared ? 'ready_to_pack' : 'preparing';

      return {
        ...order,
        items: updatedItems,
        status: order.status === 'completed' ? 'completed' : (nextStatus as any),
      };
    }));

    // Kitchen bumps never print: printing happens only on Pack bumps at Packing & Pass (client).
    const labelJob = null as { printerId: string; title: string; content: string; orderId: string } | null;

    const graceSeconds = config.undoGracePeriodSeconds;

    if (graceSeconds > 0) {
      // Register Pending Bump with Undo window
      const bumpId = `bump-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
      const newPendingBump: PendingBump = {
        id: bumpId,
        orderId,
        itemId,
        bumpType: 'item_prep',
        itemPreviousQty: {
          completed: previousItemCompleted,
          packed: previousItemPacked,
          status: previousItemStatus,
        },
        orderPreviousStatus: previousOrderStatus,
        scheduledPrintJobs: labelJob ? [labelJob] : [],
        willCompleteOrder: false,
        secondsRemaining: graceSeconds,
        totalSeconds: graceSeconds,
        startTime: Date.now(),
      };
      setPendingBumps(prev => [newPendingBump, ...prev]);

      writeLog(
        'Item Unit Prepared (Grace Window Active)',
        `Station prepared unit ${nextCompletedQty}/${targetItem.quantity} of "${targetItem.name}". ${graceSeconds}s Undo grace period active.`,
        'kitchen_staff',
        currentUserRole,
        orderId
      );
    } else {
      if (labelJob) queuePrintJob(labelJob.printerId, labelJob.title, labelJob.content, labelJob.orderId);
      writeLog(
        'Item Unit Prepared',
        `Station prepared unit ${nextCompletedQty}/${targetItem.quantity} of "${targetItem.name}". Sticker sent to Packing & Pass.`,
        'kitchen_staff',
        currentUserRole,
        orderId
      );
    }
  };

  const handlePackingItemBump = (orderId: string, itemId: string) => {
    if (BACKEND_CONFIGURED) { liveBump('item_pack', orderId, itemId); return; }
    const targetOrder = orders.find(o => o.id === orderId);
    const targetItem = targetOrder?.items.find(i => i.id === itemId);
    if (!targetOrder || !targetItem) return;

    const previousItemCompleted = targetItem.completedQuantity;
    const previousItemPacked = targetItem.packedQuantity;
    const previousItemStatus = targetItem.status;
    const previousOrderStatus = targetOrder.status;

    const nextPackedQty = Math.min(targetItem.completedQuantity, targetItem.packedQuantity + 1);
    const bumpedItemName = targetItem.name;
    const currentPackedQty = nextPackedQty;
    const totalQty = targetItem.quantity;

    // Printing happens only here, on Pack bumps, with two independent options (client, like Lightspeed):
    // Every item: this bump prints the item's docket. Whole order: the last bump also prints the order docket.
    const packingStationForPrint = config.stations.find(st => st.id === 'st-packing');
    const canPrint = !packingStationForPrint || packingStationForPrint.labelPrintingEnabled !== false;
    const itemJob = canPrint && printOpts.everyItem ? {
      printerId: packingStationForPrint?.printerId || 'pr-packing',
      title: `Item docket (${currentPackedQty}/${totalQty}): ${bumpedItemName}`,
      content: generateLabelPrintContent(targetOrder, { ...targetItem, packedQuantity: nextPackedQty }),
      orderId,
    } : null;

    // Check if ALL items in order will now be fully packed
    const updatedItemsPreview = targetOrder.items.map(i => i.id === itemId ? { ...i, packedQuantity: nextPackedQty } : i);
    const allPacked = updatedItemsPreview.every(i => i.packedQuantity === i.quantity);

    let docketJob: { printerId: string; title: string; content: string; orderId: string } | null = null;
    if (allPacked && canPrint && printOpts.wholeOrder) {
      const docketContent = generatePackingDocketContent({ ...targetOrder, items: updatedItemsPreview });
      docketJob = {
        printerId: 'pr-packing',
        title: `Complete Order Receipt: ${targetOrder.id}`,
        content: docketContent,
        orderId,
      };
    }

    const graceSeconds = config.undoGracePeriodSeconds;

    if (graceSeconds > 0) {
      // Optimistically update packedQuantity but hold the final completed status & prints in pending buffer
      setOrders(prevOrders => prevOrders.map(order => {
        if (order.id !== orderId) return order;
        return {
          ...order,
          items: updatedItemsPreview,
          // Keep status as 'ready_to_pack' or 'preparing' so Customer Display does not prematurely flip!
          status: order.status === 'completed' ? 'completed' : 'ready_to_pack',
        };
      }));

      const bumpId = `bump-pack-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
      const newPendingBump: PendingBump = {
        id: bumpId,
        orderId,
        itemId,
        bumpType: 'item_pack',
        itemPreviousQty: {
          completed: previousItemCompleted,
          packed: previousItemPacked,
          status: previousItemStatus,
        },
        orderPreviousStatus: previousOrderStatus,
        scheduledPrintJobs: [itemJob, docketJob].filter((j): j is NonNullable<typeof j> => !!j),
        willCompleteOrder: allPacked,
        secondsRemaining: graceSeconds,
        totalSeconds: graceSeconds,
        startTime: Date.now(),
      };
      setPendingBumps(prev => [newPendingBump, ...prev]);

      writeLog(
        'Item Unit Packed (Grace Window Active)',
        `Packing & Pass confirmed unit ${nextPackedQty}/${totalQty} of "${bumpedItemName}".${itemJob || docketJob ? ` Prints after the ${graceSeconds}s grace window.` : ''}`,
        'expeditor',
        currentUserRole,
        orderId
      );
    } else {
      // Instant execution (0s grace period)
      setOrders(prevOrders => prevOrders.map(order => {
        if (order.id !== orderId) return order;
        return {
          ...order,
          items: updatedItemsPreview,
          status: allPacked ? 'completed' : 'preparing',
          completedAt: allPacked ? new Date().toISOString() : order.completedAt,
        };
      }));

      if (itemJob) queuePrintJob(itemJob.printerId, itemJob.title, itemJob.content, itemJob.orderId);
      if (docketJob) {
        queuePrintJob(docketJob.printerId, docketJob.title, docketJob.content, docketJob.orderId);
      }

      writeLog(
        'Item Unit Packed',
        `Packing & Pass confirmed unit ${nextPackedQty}/${totalQty} of "${bumpedItemName}".${docketJob ? ' Order ticket printed.' : ''}`,
        'expeditor',
        currentUserRole,
        orderId
      );
    }
  };

  // Latest bump handlers for Bump all (each call sees the current orders).
  bumpRefs.current = { prep: handleItemBump, pack: handlePackingItemBump };

  const handleOrderComplete = (orderId: string) => {
    if (BACKEND_CONFIGURED) { showLiveNotice('On the live system an order completes by itself when its last item is confirmed at Packing & Pass.'); return; }
    const targetOrder = orders.find(o => o.id === orderId);
    if (!targetOrder) return;

    const previousOrderStatus = targetOrder.status;
    const docketContent = generatePackingDocketContent(targetOrder);
    const docketJob = {
      printerId: 'pr-packing',
      title: `Final Packing Docket: ${targetOrder.id}`,
      content: docketContent,
      orderId,
    };

    const graceSeconds = config.undoGracePeriodSeconds;

    if (graceSeconds > 0) {
      const bumpId = `bump-ord-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
      const newPendingBump: PendingBump = {
        id: bumpId,
        orderId,
        bumpType: 'order_complete',
        itemPreviousQty: { completed: 0, packed: 0, status: 'completed' },
        orderPreviousStatus: previousOrderStatus,
        scheduledPrintJobs: [docketJob],
        willCompleteOrder: true,
        secondsRemaining: graceSeconds,
        totalSeconds: graceSeconds,
        startTime: Date.now(),
      };
      setPendingBumps(prev => [newPendingBump, ...prev]);

      writeLog(
        'Order Complete Initiated (Grace Window Active)',
        `Order ${orderId} marked complete. ${graceSeconds}s Undo grace period active before final docket print & customer display update.`,
        'expeditor',
        currentUserRole,
        orderId
      );
    } else {
      // Instant execution
      setOrders(prevOrders => prevOrders.map(order => {
        if (order.id !== orderId) return order;
        return {
          ...order,
          status: 'completed',
          completedAt: new Date().toISOString(),
        };
      }));

      queuePrintJob(docketJob.printerId, docketJob.title, docketJob.content, docketJob.orderId);

      writeLog(
        'Order Handoff Dispatched',
        `Order ${orderId} completed and bumped from Packing Station. Final docket tape printed.`,
        'expeditor',
        currentUserRole,
        orderId
      );
    }
  };

  // --- RECALL / REMAKE EVENT HANDLERS (Section 13: Recalling and Remaking Completed Items) ---
  const handleItemRecall = (orderId: string, itemId: string) => {
    if (BACKEND_CONFIGURED) { if (!getDeviceCredential()) { showLiveNotice('View only: recalls and reprints happen on the kitchen screens.'); return; } liveRun(api.recallItem(orderId, itemId)).then(r => r && upsertLiveOrder(r.order)); return; }
    setOrders(prevOrders => {
      return prevOrders.map(order => {
        if (order.id !== orderId) return order;

        const updatedItems = order.items.map(item => {
          if (item.id !== itemId) return item;

          writeLog(
            'Item Recalled for Remake',
            `Item "${item.name}" RECALLED back to active kitchen queue for remake.`,
            'kitchen_staff',
            currentUserRole || 'kitchen_staff',
            orderId
          );

          return {
            ...item,
            completedQuantity: 0,
            packedQuantity: 0,
            status: 'recalled' as const,
            recalledAt: new Date().toISOString(),
          };
        });

        return {
          ...order,
          items: updatedItems,
          status: 'preparing', // reverts from ready_to_pack or completed back to active cooking!
          completedAt: undefined,
        };
      });
    });
  };

  const handleOrderRecall = (orderId: string) => {
    if (BACKEND_CONFIGURED) { if (!getDeviceCredential()) { showLiveNotice('View only: recalls and reprints happen on the kitchen screens.'); return; } liveRun(api.recallEntireOrder(orderId)).then(r => r && upsertLiveOrder(r.order)); return; }
    setOrders(prevOrders => {
      return prevOrders.map(order => {
        if (order.id !== orderId) return order;

        writeLog(
          'Full Order Recall',
          `Entire Order ${order.id} RECALLED for remake across all kitchen stations.`,
          'kitchen_staff',
          currentUserRole || 'expeditor',
          orderId
        );

        const updatedItems = order.items.map(item => ({
          ...item,
          completedQuantity: 0,
          packedQuantity: 0,
          status: 'recalled' as const,
          recalledAt: new Date().toISOString(),
        }));

        return {
          ...order,
          items: updatedItems,
          status: 'preparing',
          completedAt: undefined,
        };
      });
    });
  };

  const handleReprintDocket = (orderId: string) => {
    if (BACKEND_CONFIGURED) { if (!getDeviceCredential()) { showLiveNotice('View only: recalls and reprints happen on the kitchen screens.'); return; } liveRun(api.reprintTicket(orderId)).then(r => r && showLiveNotice('Order ticket sent to print.')); return; }
    const order = orders.find(o => o.id === orderId);
    if (!order) return;

    writeLog(
      'Manual Docket Reprint',
      `Manual final packing docket reprint requested for order ${order.id}.`,
      'staff',
      currentUserRole,
      orderId
    );

    const docketContent = generatePackingDocketContent(order);
    queuePrintJob('pr-packing', `Reprint Final Docket: ${order.id}`, docketContent, orderId);
  };

  const handleManualReprint = (orderId: string, itemId: string, actingStationId: string = 'st-packing') => {
    if (BACKEND_CONFIGURED) { if (!getDeviceCredential()) { showLiveNotice('View only: recalls and reprints happen on the kitchen screens.'); return; } liveRun(api.reprintLabel(orderId, itemId)).then(r => r && showLiveNotice('Sticker sent to print.')); return; }
    const order = orders.find(o => o.id === orderId);
    const item = order?.items.find(i => i.id === itemId);
    if (!order || !item) return;

    // Trigger reprint logs & jobs
    writeLog(
      'Manual Label Reprint',
      `Manual sticky label reprint requested for item "${item.name}".`,
      'staff',
      currentUserRole,
      orderId
    );

    const labelContent = generateLabelPrintContent(order, item);
    // FIX: route to the ACTING station's own printer (wherever the reprint was
    // actually triggered from), never the item's owning production station —
    // those have no printer hardware at all in this deployment.
    const assignedPrinterId = config.stations.find(st => st.id === actingStationId)?.printerId || 'pr-packing';
    queuePrintJob(assignedPrinterId, `Reprint Label: 1x ${item.name}`, labelContent, orderId);

    // Increment reprint count
    setOrders(prev => prev.map(o => {
      if (o.id !== orderId) return o;
      return {
        ...o,
        items: o.items.map(it => it.id === itemId ? { ...it, reprintCount: it.reprintCount + 1 } : it),
      };
    }));
  };

  // --- MENU STOCK TOGGLES ---
  const handleStockToggle = (itemId: string, inStock?: boolean, variationId?: string) => {
    if (BACKEND_CONFIGURED) {
      const current = menuItems.find(m => m.id === itemId);
      if (!current) return;
      const curVar = variationId ? current.variations?.find(v => v.id === variationId) : undefined;
      if (variationId && !curVar) return;
      const next = inStock !== undefined ? inStock : !(curVar ? curVar.inStock : current.inStock);
      setMenuItems(prev => prev.map(m => (m.id === itemId ? withStock(m, next, variationId) : m)));
      liveRun(api.setStock(itemId, next, variationId)).then(r => { if (!r) setMenuItems(prev => prev.map(m => (m.id === itemId ? current : m))); });
      return;
    }
    let newInStockState = false;
    setMenuItems(prev => prev.map(item => {
      if (item.id === itemId) {
        newInStockState = inStock !== undefined ? inStock : !item.inStock;
        return { ...item, inStock: newInStockState };
      }
      return item;
    }));
    writeLog(
      'Catalog Inventory Sync',
      `Item "${menuItems.find(i => i.id === itemId)?.name}" marked ${newInStockState ? 'IN-STOCK' : 'OUT-OF-STOCK'}. Square POS updated.`,
      'manager',
      currentUserRole
    );
  };

  // --- SYSTEM LOG CLEARS ---
  const handleClearLogs = () => {
    setAuditLogs([]);
  };

  const handleClearPrintJobs = () => {
    setPrintJobs([]);
  };

  // --- CONFIG CHANGES ---
  // Live: send only what changed to the server, then reload so the screen shows what was saved.
  const syncConfigToServer = async (prev: KDSConfig, next: KDSConfig) => {
    const jobs: Promise<unknown>[] = [];
    if (
      next.undoGracePeriodSeconds !== prev.undoGracePeriodSeconds ||
      JSON.stringify(next.categoryRouting) !== JSON.stringify(prev.categoryRouting)
    ) {
      jobs.push(api.updateConfig({ undoGracePeriodSeconds: next.undoGracePeriodSeconds, categoryRouting: next.categoryRouting }));
    }
    const prevById = new Map(prev.stations.map((st, i) => [st.id, { st, i }]));
    next.stations.forEach((st, i) => {
      const old = prevById.get(st.id);
      if (!old) {
        jobs.push(api.createStation({ name: st.name, color: st.color, displayOrder: i }));
        return;
      }
      const body: Record<string, unknown> = {};
      if (st.name !== old.st.name) body.name = st.name;
      if (st.color !== old.st.color) body.color = st.color;
      if ((st.printerId || '') !== (old.st.printerId || '')) body.printerId = st.printerId || null;
      if (!!st.labelPrintingEnabled !== !!old.st.labelPrintingEnabled) body.labelPrintingEnabled = !!st.labelPrintingEnabled;
      if ((st.showOtherStationItems !== false) !== (old.st.showOtherStationItems !== false)) body.showOtherStationItems = st.showOtherStationItems !== false;
      if ((st.independentBumping !== false) !== (old.st.independentBumping !== false)) body.independentBumping = st.independentBumping !== false;
      if (i !== old.i) body.displayOrder = i;
      if (Object.keys(body).length) jobs.push(api.updateStation(st.id, body));
    });
    const nextIds = new Set(next.stations.map(st => st.id));
    prev.stations.forEach(st => { if (!nextIds.has(st.id)) jobs.push(api.deleteStation(st.id)); });

    const results = await Promise.allSettled(jobs);
    const failed = results.find(r => r.status === 'rejected') as PromiseRejectedResult | undefined;
    if (failed) showLiveNotice(`Not saved: ${liveErrorMessage(failed.reason)}`);
    else if (jobs.length) showLiveNotice('Settings saved.');
    await loadLiveData(false).catch(() => {});
  };

  const handleConfigChange = (newConfig: KDSConfig) => {
    if (BACKEND_CONFIGURED) {
      const prev = config;
      setConfig(newConfig);
      void syncConfigToServer(prev, newConfig);
      return;
    }
    setConfig(newConfig);
    writeLog(
      'KDS Config Updated',
      'Local stations, category routers, and printer mappings updated successfully.',
      'administrator',
      'administrator'
    );
  };

  const handlePrinterAdd = (newPrinter: Printer) => {
    if (BACKEND_CONFIGURED) { liveRun(api.createPrinter({ name: newPrinter.name, type: newPrinter.type })).then(r => { if (r) loadLiveData(false).catch(() => {}); }); return; }
    setPrinters(prev => [...prev, newPrinter]);
    writeLog(
      'Hardware Registered',
      `New thermal printer "${newPrinter.name}" successfully integrated to local subnet.`,
      'administrator',
      'administrator'
    );
  };

  const handlePrinterDelete = (printerId: string) => {
    if (BACKEND_CONFIGURED) { liveRun(api.deletePrinter(printerId)).then(r => { if (r) loadLiveData(false).catch(() => {}); }); return; }
    setPrinters(prev => prev.filter(p => p.id !== printerId));
    writeLog(
      'Hardware Deregistered',
      `Thermal printer with ID "${printerId}" removed from network interface.`,
      'administrator',
      'administrator'
    );
  };

  const liveBanner = (
    <>
      {liveStatus === 'offline' && (
        <div className="fixed top-0 inset-x-0 z-[60] bg-rose-700 text-white text-xs font-tech font-bold uppercase tracking-wider text-center py-2" id="live-offline-banner">
          No connection to the server. Retrying...
        </div>
      )}
      {liveNotice && (
        <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-[60] max-w-md bg-[#3F1C1A] text-[#EDD7A1] text-xs font-tech font-bold px-4 py-2.5 rounded-xl shadow-xl text-center" id="live-notice">
          {liveNotice}
        </div>
      )}
    </>
  );

  const adminLoginModal = showAdminLogin ? (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" id="admin-login-modal">
          <div className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-sm space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-brand-orange" />
              <h3 className="font-tech font-bold text-sm uppercase tracking-wider text-stone-900">Admin Login</h3>
            </div>
            <p className="text-xs text-stone-500">
              Kitchen staff never log in. Admin login is only for configuration, stock, and audit access.
            </p>
            {/* Demo builds only: the live app always checks the login with the server and never shows demo details. */}
            {!BACKEND_CONFIGURED && !isBackendConnected && (
              <p className="text-[10px] font-mono font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-2">
                Backend not connected — using local demo login. Use: admin@sufra.example / ChangeMe123!
              </p>
            )}
            {loginInfo && <p className="text-xs text-stone-700 bg-stone-50 border border-stone-200 rounded-lg px-2.5 py-2" id="login-info">{loginInfo}</p>}
            {loginStep === 'login' && (<>
            <input
              id="input-admin-email"
              type="email"
              value={adminEmailInput}
              onChange={(e) => setAdminEmailInput(e.target.value)}
              placeholder={BACKEND_CONFIGURED ? 'Email' : 'admin@sufra.example'}
              className="w-full border border-stone-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:border-brand-orange"
              autoFocus
            />
            <div className="relative">
            <input
              id="input-admin-password"
              type={showAdminPassword ? 'text' : 'password'}
              value={adminPasswordInput}
              onChange={(e) => setAdminPasswordInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !loginBusy && handleAdminLoginAttempt()}
              placeholder="Password"
              className="w-full border border-stone-300 rounded-lg pl-3 pr-10 py-2 text-sm font-mono focus:outline-none focus:border-brand-orange"
            />
            <button
              type="button"
              id="btn-toggle-admin-password"
              onClick={() => setShowAdminPassword(v => !v)}
              aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
              title={showAdminPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 cursor-pointer"
            >
              {showAdminPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
            </div>
            </>)}
            {loginStep === 'code' && (<>
              <p className="text-xs text-stone-600">Enter the 6-digit code from your authenticator app. Lost your phone? Enter one of your backup codes instead.</p>
              <input
                id="input-admin-code"
                value={loginCode}
                onChange={(e) => setLoginCode(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !loginBusy && loginCode.trim() && handleLoginCode()}
                placeholder="Code"
                inputMode="text"
                autoComplete="one-time-code"
                className="w-full border border-stone-300 rounded-lg px-3 py-2 text-sm font-mono tracking-widest focus:outline-none focus:border-brand-orange"
                autoFocus
              />
            </>)}
            {loginStep === 'forgot' && (<>
              <p className="text-xs text-stone-600">Enter your login email. If it has a login, we will email a link to choose a new password.</p>
              <input
                id="input-forgot-email"
                type="email"
                value={adminEmailInput}
                onChange={(e) => setAdminEmailInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !loginBusy && adminEmailInput.trim() && handleForgotPassword()}
                placeholder="Email"
                className="w-full border border-stone-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:border-brand-orange"
                autoFocus
              />
            </>)}
            {loginStep === 'reset' && (<>
              <p className="text-xs text-stone-600">Choose a new password (at least 10 characters). Every device signed in to this login will be signed out.</p>
              <input id="input-reset-password" type="password" value={resetPw} onChange={(e) => setResetPw(e.target.value)} placeholder="New password"
                className="w-full border border-stone-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:border-brand-orange" autoFocus />
              <input id="input-reset-password2" type="password" value={resetPw2} onChange={(e) => setResetPw2(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !loginBusy && handleResetPassword()} placeholder="New password again"
                className="w-full border border-stone-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:border-brand-orange" />
            </>)}
            {adminLoginError && <p className="text-xs text-rose-600 font-bold" id="admin-login-error">{adminLoginError}</p>}
            <div className="flex gap-2">
              <button
                id="btn-admin-login-submit"
                disabled={loginBusy || (loginStep === 'code' && !loginCode.trim()) || (loginStep === 'forgot' && !adminEmailInput.trim())}
                onClick={loginStep === 'code' ? handleLoginCode : loginStep === 'forgot' ? handleForgotPassword : loginStep === 'reset' ? handleResetPassword : handleAdminLoginAttempt}
                className="flex-1 bg-brand-orange text-white rounded-lg py-2 text-xs font-bold uppercase cursor-pointer hover:bg-orange-600 disabled:opacity-50"
              >
                {loginStep === 'code' ? 'Verify' : loginStep === 'forgot' ? 'Email me a link' : loginStep === 'reset' ? 'Save new password' : 'Log In'}
              </button>
              <button
                id="btn-admin-login-cancel"
                onClick={() => {
                  if (loginStep === 'code' || loginStep === 'forgot') { setLoginStep('login'); setLoginChallenge(null); setLoginCode(''); setAdminLoginError(null); return; }
                  closeAdminLogin();
                }}
                className="flex-1 bg-stone-100 text-stone-700 rounded-lg py-2 text-xs font-bold uppercase cursor-pointer hover:bg-stone-200"
              >
                {loginStep === 'code' || loginStep === 'forgot' ? 'Back' : 'Cancel'}
              </button>
            </div>
            {BACKEND_CONFIGURED && loginStep === 'login' && (
              <button type="button" id="btn-forgot-password" onClick={() => { setLoginStep('forgot'); setAdminLoginError(null); setLoginInfo(null); }}
                className="text-[11px] text-stone-500 underline cursor-pointer hover:text-stone-800">
                Forgot password?
              </button>
            )}
          </div>
        </div>
  ) : null;

  // Thin status line on every kitchen screen (redesign): same facts the metrics bar showed.
  const kdsStatusLine: KDSStatusLine = {
    venueName: BACKEND_CONFIGURED ? venueName : undefined,
    online: !isOffline && liveStatus !== 'offline',
    backendText: !BACKEND_CONFIGURED ? 'Demo' : liveStatus === 'ready' ? 'Backend live' : liveStatus === 'offline' ? 'Backend offline' : 'Connecting',
    printersText: `Printers ${printers.filter(p => p.status === 'online').length}/${printers.length}`,
    offlineQueue: offlineBufferQueue.length,
  };

  // --- STATION MODE (Android app): only this screen's own station, full screen ---
  if (isStationApp && !stationAppConsoleOpen) {
    const pairedStation = config.stations.find(s => s.id === activeStationId);
    const openScreenSetup = () => {
      if (isAdminMode) {
        setShowScreenSetup(true);
      } else {
        setOpenSetupAfterLogin(true);
        setShowAdminLogin(true);
      }
    };
    const pairScreen = async (role: 'station' | 'customer', stationId?: string) => {
      if (BACKEND_CONFIGURED) {
        // Admin pairs this screen on the server; the screen keeps its own key from then on.
        const station = config.stations.find(s => s.id === stationId);
        let oldDeviceId: string | null = null;
        if (getDeviceCredential()) {
          try { oldDeviceId = (await api.whoAmI()).deviceId; } catch { /* old key already invalid */ }
        }
        try {
          const res = await api.pairDevice(
            role === 'customer'
              ? { role: 'customer_display', deviceLabel: 'Customer Display screen' }
              : { stationId: stationId!, deviceLabel: `${station?.name || 'Station'} screen` }
          );
          setDeviceCredential(res.credential);
          if (oldDeviceId && oldDeviceId !== res.deviceId) api.unpairDevice(oldDeviceId).catch(() => {});
          const me = await api.whoAmI();
          setLiveVenueId(me.venueId);
          setDeviceVenueId(me.venueId);
          if (role === 'station' && stationId) setActiveStationId(stationId);
          setScreenRole(role);
          setIsScreenPaired(true);
          setShowScreenSetup(false);
          await loadLiveData(true);
          writeLog('Screen Paired', role === 'customer' ? 'Admin set this screen as the Customer Display.' : `Admin paired this screen to ${station?.name || stationId}.`, 'admin', 'administrator');
        } catch (err) {
          showLiveNotice(liveErrorMessage(err));
        }
        return;
      }
      if (role === 'station' && stationId) setActiveStationId(stationId);
      setScreenRole(role);
      setIsScreenPaired(true);
      localStorage.setItem('sufra_kds_station_id', stationId || activeStationId);
      setShowScreenSetup(false);
      writeLog(
        'Screen Paired',
        role === 'customer'
          ? 'Admin set this screen as the Customer Display.'
          : `Admin paired this screen to ${config.stations.find(s => s.id === stationId)?.name || stationId}.`,
        'admin',
        'administrator'
      );
    };

    return (
      <div className="console min-h-screen" data-theme="light" style={{ background: '#000000' }} id="station-app">
        {!isScreenPaired ? (
          <div className="min-h-screen flex items-center justify-center p-6" style={{ background: '#000000' }}>
            <div className="w-full max-w-md text-center" style={{ color: '#FFFFFF' }}>
              <h2 className="text-[33px] font-extrabold leading-tight">Set up this screen</h2>
              <p className="text-[17px] mt-3 leading-relaxed" style={{ color: '#BDBDBD' }}>This screen isn't paired to a station yet. An Admin needs to log in once to choose it.</p>
              <button
                id="btn-station-app-setup"
                onClick={openScreenSetup}
                className="mt-6 h-[52px] px-7 rounded-[10px] text-[17px] font-bold cursor-pointer"
                style={{ background: '#FFFFFF', color: '#111111' }}
              >
                Admin login
              </button>
            </div>
          </div>
        ) : BACKEND_CONFIGURED && liveStatus !== 'ready' && config.stations.length === 0 ? (
          <div className="min-h-screen flex items-center justify-center p-6" id="station-app-connecting">
            <p className="text-sm font-tech font-bold uppercase tracking-widest text-[#EDD7A1]/70">
              {liveStatus === 'offline' ? 'Waiting for the server...' : 'Connecting...'}
            </p>
          </div>
        ) : screenRole === 'customer' ? (
          <CustomerDisplay orders={orders} venueName={BACKEND_CONFIGURED ? venueName : undefined} />
        ) : pairedStation ? (
          <KDSStationView
            fullScreen
            statusLine={kdsStatusLine}
            alerts={isLivePackingScreen && (uncertainJobs.length > 0 || printState.status === 'offline') ? (
              <div id="print-alerts" className="space-y-2">
                {uncertainJobs.map(j => (
                  <div key={j._id} id={`check-label-${j._id}`} className="bg-white text-[#111] rounded-[10px] shadow-[0_8px_30px_rgba(0,0,0,.4)] px-4 py-3.5" style={{ borderTop: '6px solid #B3141B' }}>
                    <p className="text-base font-extrabold" style={{ color: '#B3141B' }}>Check this label</p>
                    <p className="text-[13px] leading-snug mt-1 mb-3">{j.title}: the printer didn't confirm this printed. Check the printer, then choose.</p>
                    <div className="flex gap-2">
                      <button type="button" id={`btn-label-reprint-${j._id}`} onClick={() => resolveUncertain(j._id, 'reprint')}
                        className="flex-1 h-[42px] rounded-lg bg-[#111] text-white text-sm font-bold cursor-pointer">Reprint</button>
                      <button type="button" id={`btn-label-mark-printed-${j._id}`} onClick={() => resolveUncertain(j._id, 'mark_printed')}
                        className="flex-1 h-[42px] rounded-lg border border-[#ccc] text-[#111] text-sm font-bold cursor-pointer">Mark as printed</button>
                    </div>
                  </div>
                ))}
                {printState.status === 'offline' && printState.message && (
                  <div id="printer-status" className="bg-white text-[#111] rounded-[10px] shadow-[0_8px_30px_rgba(0,0,0,.4)] px-4 py-3 text-[13px] font-semibold" style={{ borderTop: '6px solid #F2CB61' }}>{printState.message}</div>
                )}
              </div>
            ) : undefined}
            menuExtras={
              <button
                type="button"
                id="btn-station-app-admin"
                onClick={openScreenSetup}
                className="w-full h-12 px-3 rounded-lg flex items-center text-[15px] font-semibold cursor-pointer text-left"
              >
                Admin
              </button>
            }
            station={pairedStation}
            orders={orders}
            menuItems={menuItems}
            onToggleStock={handleStockToggle}
            onItemBump={handleItemBump}
            onPackingItemBump={handlePackingItemBump}
            display={docketDisplay}
            onBumpAll={handleBumpAll}
            onOrderComplete={handleOrderComplete}
            onOrderRecall={handleOrderRecall}
            onItemRecall={handleItemRecall}
            onReprintDocket={handleReprintDocket}
            onManualReprint={handleManualReprint}
            currentUserRole={currentUserRole}
            allStations={config.stations}
            pendingBumps={pendingBumps}
            onUndoBump={handleUndoBump}
            config={config}
          />
        ) : (
          <div className="min-h-screen flex items-center justify-center p-6" style={{ background: '#000000' }}>
            <div className="w-full max-w-md text-center" style={{ color: '#FFFFFF' }}>
              <h2 className="text-[33px] font-extrabold leading-tight">Station not found</h2>
              <p className="text-[17px] mt-3 leading-relaxed" style={{ color: '#BDBDBD' }}>The station this screen was paired to no longer exists. An Admin needs to choose another one.</p>
              <button onClick={openScreenSetup} className="mt-6 h-[52px] px-7 rounded-[10px] text-[17px] font-bold cursor-pointer" style={{ background: '#FFFFFF', color: '#111111' }}>
                Admin login
              </button>
            </div>
          </div>
        )}

        {/* Small, out-of-the-way Admin access. Staff never need it. */}
        {isScreenPaired && !(screenRole === 'station' && pairedStation) && (
          <button
            id="btn-station-app-admin"
            onClick={openScreenSetup}
            aria-label="Admin"
            className="fixed bottom-3 right-3 z-40 p-2 rounded-full bg-black/30 text-white/40 hover:text-white hover:bg-black/60 transition-all cursor-pointer"
          >
            <ShieldCheck className="h-4 w-4" />
          </button>
        )}

        {/* SET UP THIS SCREEN (Admin only) */}
        {showScreenSetup && isAdminMode && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" id="screen-setup-modal">
            <div className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-sm space-y-4 max-h-[90vh] overflow-y-auto">
              <div>
                <h2 className="text-lg font-display font-extrabold uppercase tracking-wider text-[#3F1C1A]">Set up this screen</h2>
                <p className="text-xs text-stone-500 mt-1">Choose what this screen shows. It stays this way, even after a restart.</p>
              </div>
              {BACKEND_CONFIGURED && adminVenues.length > 1 && (
                <label className="block space-y-1" id="setup-venue">
                  <span className="text-[10px] font-mono font-bold text-stone-500 uppercase">Venue</span>
                  <select
                    id="select-setup-venue"
                    value={getAdminVenueId() || ''}
                    onChange={(e) => switchAdminVenue(e.target.value)}
                    className="w-full bg-white border border-[#EDD7A1] rounded-lg px-3 py-2 text-xs font-bold text-[#3F1C1A]"
                  >
                    {adminVenues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                </label>
              )}
              <div className="space-y-2">
                {config.stations.map(st => {
                  const isCurrent = isScreenPaired && screenRole === 'station' && st.id === activeStationId && (!deviceVenueId || deviceVenueId === (getAdminVenueId() || deviceVenueId));
                  return (
                    <button
                      key={st.id}
                      id={`btn-pair-${st.id}`}
                      onClick={() => pairScreen('station', st.id)}
                      className={`w-full text-left px-4 py-2.5 rounded-lg border text-xs font-tech font-bold uppercase tracking-wider cursor-pointer ${
                        isCurrent ? 'bg-[#3F1C1A] text-[#EDD7A1] border-[#3F1C1A]' : 'bg-white text-[#3F1C1A] border-[#EDD7A1] hover:bg-[#EDD7A1]/20'
                      }`}
                    >
                      {st.name}{isCurrent ? ' (this screen)' : ''}
                    </button>
                  );
                })}
                <button
                  id="btn-pair-customer-display"
                  onClick={() => pairScreen('customer')}
                  className={`w-full text-left px-4 py-2.5 rounded-lg border text-xs font-tech font-bold uppercase tracking-wider cursor-pointer ${
                    isScreenPaired && screenRole === 'customer' ? 'bg-[#3F1C1A] text-[#EDD7A1] border-[#3F1C1A]' : 'bg-white text-[#3F1C1A] border-[#EDD7A1] hover:bg-[#EDD7A1]/20'
                  }`}
                >
                  Customer Display{isScreenPaired && screenRole === 'customer' ? ' (this screen)' : ''}
                </button>
              </div>
              <div className="flex flex-col gap-2 border-t border-stone-200 pt-3">
                <button
                  id="btn-station-app-open-console"
                  onClick={() => { setShowScreenSetup(false); setStationAppConsoleOpen(true); }}
                  className="w-full px-4 py-2 rounded-lg border border-stone-300 text-xs font-tech font-bold uppercase tracking-wider text-stone-600 cursor-pointer"
                >
                  Open full console (Admin)
                </button>
                <div className="flex gap-2">
                  <button
                    onClick={() => { setShowScreenSetup(false); handleAdminLogout(); }}
                    className="flex-1 px-4 py-2 rounded-lg border border-stone-300 text-xs font-tech font-bold uppercase tracking-wider text-stone-600 cursor-pointer"
                  >
                    Log out
                  </button>
                  <button
                    onClick={() => setShowScreenSetup(false)}
                    className="flex-1 px-4 py-2 rounded-lg bg-[#3F1C1A] text-[#EDD7A1] text-xs font-tech font-bold uppercase tracking-wider cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {adminLoginModal}
        {liveBanner}
      </div>
    );
  }

  // Console (redesign): one menu down the left side, like Square's Dashboard. Same screens as the old tabs.
  type NavKey = 'kds' | 'dashboard' | 'expeditor' | 'pos' | 'printers' | 'stock' | 'admin' | 'logs' | 'customer' | 'split';
  const navActive: NavKey = activeWorkspaceTab === 'single' ? (singleViewTab === 'dashboard' ? 'dashboard' : singleViewTab) : activeWorkspaceTab;
  const goNav = (k: NavKey) => {
    if (k === 'split' || k === 'customer' || k === 'dashboard') { setActiveWorkspaceTab(k); return; }
    setActiveWorkspaceTab('single');
    setSingleViewTab(k);
  };
  const navItems: { key: NavKey; id: string; label: string }[] = [
    { key: 'kds', id: 'btn-single-kds', label: 'Kitchen screens' },
    { key: 'dashboard', id: 'btn-tab-dashboard', label: 'Operations dashboard' },
    { key: 'expeditor', id: 'btn-single-expeditor', label: 'Expeditor' },
    { key: 'printers', id: 'btn-single-printers', label: 'Printers' },
    { key: 'stock', id: 'btn-single-stock', label: 'Menu & stock' },
    { key: 'admin', id: 'btn-single-admin', label: 'Server Admin' },
    { key: 'logs', id: 'btn-single-logs', label: 'Audit logs' },
    { key: 'customer', id: 'btn-tab-customer', label: 'Customer display' },
    { key: 'split', id: 'btn-tab-split', label: 'Side-by-side simulator' },
  ];

  return (
    <div className="console h-screen flex overflow-hidden" data-theme={consoleTheme} id="app-viewport">
      {/* Left menu */}
      <aside className="w-[232px] shrink-0 h-full flex flex-col border-r overflow-y-auto" style={{ background: 'var(--c-side)', borderColor: 'var(--c-line)' }} id="header">
        <div className="px-[18px] pt-[18px] pb-2.5">
          <div className="text-[17px] font-extrabold leading-tight" style={{ color: 'var(--c-text)' }}>
            {BACKEND_CONFIGURED && venueName ? `${venueName} KDS` : 'Kitchen Display'}
          </div>
          {isAdminMode && BACKEND_CONFIGURED && adminVenues.length > 0 && (
            <label className="block mt-3">
              <span className="block text-[11px] font-bold tracking-[.05em] mb-1" style={{ color: 'var(--c-sub)' }}>VENUE</span>
              <select
                id="select-admin-venue"
                value={getAdminVenueId() || ''}
                onChange={(e) => switchAdminVenue(e.target.value)}
                title="Venue you are working on: changes apply to this venue only"
                className="w-full h-10 rounded-lg px-2.5 text-sm font-semibold cursor-pointer border"
                style={{ background: 'var(--c-surface)', color: 'var(--c-text)', borderColor: 'var(--c-line)' }}
              >
                {adminVenues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </label>
          )}
        </div>
        <nav className="px-2.5 flex flex-col gap-0.5" id="workspace-controls">
          {navItems.map(item => (
            <button
              key={item.key}
              type="button"
              id={item.id}
              onClick={() => goNav(item.key)}
              className="h-11 px-3 rounded-lg text-left text-[15px] font-semibold cursor-pointer"
              style={{ background: navActive === item.key ? 'var(--c-on)' : 'transparent', color: 'var(--c-text)' }}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="mt-auto px-[18px] pt-4 pb-4 space-y-1.5 text-xs" style={{ color: 'var(--c-sub)' }} id="metrics-bar">
          <button
            type="button"
            id="btn-toggle-internet"
            onClick={handleToggleInternet}
            title={BACKEND_CONFIGURED ? 'Internet connection' : 'Demo: simulate losing the internet (orders are buffered)'}
            className="flex items-center gap-1.5 cursor-pointer text-left"
          >
            <span className="w-2 h-2 rounded-full" style={{ background: isOffline ? '#B3141B' : '#22a35a' }} />
            <span>{isOffline ? 'Offline (buffered)' : 'Online'}</span>
            <span>·</span>
            <span id="backend-connection-status" title={isBackendConnected ? 'Connected to the live backend, using real data.' : 'Backend not reachable, running on local demo data.'}>
              {isBackendConnected ? 'Backend live' : 'Demo data'}
            </span>
          </button>
          <div>Printers {printers.filter(p => p.status === 'online').length}/{printers.length} · Offline queue {offlineBufferQueue.length}</div>
          <div>{orders.filter(o => o.status !== 'completed').length} active · {orders.filter(o => o.status === 'completed').length} completed</div>
          <div className="flex gap-1.5 pt-1.5">
            <button
              type="button"
              id="btn-console-theme"
              onClick={() => setConsoleTheme(th => th === 'dark' ? 'light' : 'dark')}
              className="flex-1 h-9 rounded-lg text-[13px] font-semibold cursor-pointer"
              style={{ background: 'var(--c-chip)', color: 'var(--c-text)' }}
            >
              {consoleTheme === 'dark' ? 'Light' : 'Dark'}
            </button>
            {isAdminMode ? (
              <button
                type="button"
                id="btn-admin-logout"
                onClick={() => handleAdminLogout()}
                className="flex-1 h-9 rounded-lg text-[13px] font-semibold cursor-pointer"
                style={{ background: 'var(--c-chip)', color: 'var(--c-text)' }}
              >
                Log out
              </button>
            ) : (
              <button
                type="button"
                id="btn-admin-login-open"
                onClick={() => setShowAdminLogin(true)}
                className="flex-1 h-9 rounded-lg text-[13px] font-semibold cursor-pointer"
                style={{ background: 'var(--c-primary)', color: 'var(--c-on-primary)' }}
              >
                Admin Login
              </button>
            )}
          </div>
          <div className="pt-0.5">
            {isAdminMode ? (BACKEND_CONFIGURED && adminRole === 'manager' ? 'Manager' : 'Admin mode, full access') : 'This device: no login required'}
          </div>
        </div>
      </aside>

      {/* ADMIN LOGIN MODAL — the only login screen in the whole system */}
      {adminLoginModal}
      {liveBanner}

      <div className="flex-1 min-w-0 h-full overflow-y-auto" style={{ background: 'var(--c-bg)', color: 'var(--c-text)' }}>
      {/* 4. MAIN WORKSPACE CONTAINER */}
      <main className={activeWorkspaceTab === 'single' && singleViewTab === 'kds' ? 'p-0' : 'p-6'} id="workspace-viewport">
        
        {/* --- PERSPECTIVE A: SPLIT SCREEN (EXCELLENT FOR INSTANT DEMOING) --- */}
        {activeWorkspaceTab === 'split' && (
          <div className="space-y-4" id="side-by-side-simulator">
            <div>
              <h1 className="text-[26px] font-extrabold leading-tight">Side-by-side simulator</h1>
              <p className="text-sm mt-1" style={{ color: 'var(--c-sub)' }}>Register, print queue and a station screen together, for testing. Demo only.</p>
            </div>
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(240px,0.42fr)_minmax(0,1fr)] gap-3 items-start">
              <div className="space-y-3">
                <div className="rounded-xl border p-4" style={{ background: 'var(--c-surface)', borderColor: 'var(--c-line)' }}>
                  <h2 className="text-base font-bold mb-1">Register</h2>
                  {BACKEND_CONFIGURED ? (
                    <p className="text-[15px]" style={{ color: 'var(--c-sub)' }} id="live-orders-from-square">Orders come in from Square on live venues. The register is part of the demo only.</p>
                  ) : (
                    <POSSimulator menuItems={menuItems} onOrderSubmit={handleOrderSubmit} isOffline={isOffline} compact />
                  )}
                </div>
                <div className="rounded-xl border p-4" style={{ background: 'var(--c-surface)', borderColor: 'var(--c-line)' }}>
                  <h2 className="text-base font-bold mb-1">Print queue</h2>
                  {printJobs.length === 0 ? (
                    <p className="text-[15px]" style={{ color: 'var(--c-sub)' }}>0 slips. Bumps and completed orders print here.</p>
                  ) : (
                    <div className="max-h-44 overflow-y-auto">
                      {printJobs.slice().reverse().map(job => (
                        <div key={job.id} className="flex justify-between items-center gap-2 py-1.5 border-b text-sm" style={{ borderColor: 'var(--c-line)' }}>
                          <span className="font-semibold">{job.title}</span>
                          <span className="text-[11px] font-bold px-2 py-[2px] rounded-full" style={job.status === 'printed' ? { background: 'var(--c-ok-bg)', color: 'var(--c-ok)' } : { background: 'var(--c-bad-bg)', color: 'var(--c-bad)' }}>
                            {job.status === 'printed' ? 'Printed' : job.status === 'failed' ? 'Failed' : 'Waiting'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap gap-1.5">
                  {config.stations.map((st) => (
                    <button
                      id={`btn-station-tab-${st.id}`}
                      key={st.id}
                      onClick={() => setActiveStationId(st.id)}
                      className="h-8 px-3 rounded-full text-[13px] font-semibold cursor-pointer"
                      style={activeStationId === st.id ? { background: 'var(--c-primary)', color: 'var(--c-on-primary)' } : { background: 'var(--c-chip)', color: 'var(--c-text)' }}
                    >
                      {st.name.replace(' Station', '')}
                    </button>
                  ))}
                </div>
                {config.stations.find(s => s.id === activeStationId) && (
                  <KDSStationView
                    station={config.stations.find(s => s.id === activeStationId)!}
                    orders={orders}
                    menuItems={menuItems}
                    onToggleStock={handleStockToggle}
                    onItemBump={handleItemBump}
                    onPackingItemBump={handlePackingItemBump}
                    display={docketDisplay}
                    onBumpAll={handleBumpAll}
                    onOrderComplete={handleOrderComplete}
                    onOrderRecall={handleOrderRecall}
                    onItemRecall={handleItemRecall}
                    onReprintDocket={handleReprintDocket}
                    onManualReprint={handleManualReprint}
                    currentUserRole={currentUserRole}
                    allStations={config.stations}
                    pendingBumps={pendingBumps}
                    onUndoBump={handleUndoBump}
                    config={config}
                    statusLine={kdsStatusLine}
                  />
                )}
              </div>
            </div>
          </div>
        )}

        {/* --- PERSPECTIVE B: SINGLE FULLSCREEN SIMULATION --- */}
        {activeWorkspaceTab === 'single' && (
          <div>
            
            {/* Render single panel content */}
            <div className={singleViewTab === 'kds' ? '' : 'console-panel'}>
              {singleViewTab === 'dashboard' && (
                <KitchenDashboard
                  orders={orders}
                  stations={config.stations}
                  menuItems={menuItems}
                  onSimulateRush={handleSimulateRush}
                  consoleTheme={consoleTheme}
                  isOffline={isOffline}
                  currentUserRole={currentUserRole}
                />
              )}

              {singleViewTab === 'pos' && (BACKEND_CONFIGURED ? (
                <div className="space-y-3">
                  <h1 className="text-[26px] font-extrabold leading-tight">Order entry</h1>
                  <div className="rounded-xl border px-4 py-3.5 text-[15px]" style={{ background: 'var(--c-surface)', borderColor: 'var(--c-line)' }} id="live-orders-from-square">
                    <strong>Live venues: orders come in from Square.</strong> The register only appears in the demo, for trying the screens without Square.
                  </div>
                </div>
              ) : (
                <POSSimulator
                  menuItems={menuItems}
                  onOrderSubmit={handleOrderSubmit}
                  isOffline={isOffline}
                />
              ))}

              {singleViewTab === 'kds' && (
                <div>
                  {config.stations.find(s => s.id === activeStationId) && (
                    <KDSStationView
                      station={config.stations.find(s => s.id === activeStationId)!}
                      orders={orders}
                      menuItems={menuItems}
                      onToggleStock={handleStockToggle}
                      onItemBump={handleItemBump}
                      onPackingItemBump={handlePackingItemBump}
                      display={docketDisplay}
                      onBumpAll={handleBumpAll}
                      onOrderComplete={handleOrderComplete}
                      onOrderRecall={handleOrderRecall}
                      onItemRecall={handleItemRecall}
                      onReprintDocket={handleReprintDocket}
                      onManualReprint={handleManualReprint}
                      currentUserRole={currentUserRole}
                      allStations={config.stations}
                      pendingBumps={pendingBumps}
                      onUndoBump={handleUndoBump}
                      config={config}
                      statusLine={kdsStatusLine}
                      fullScreen
                      menuExtras={
                        <>
                          <div className="px-3 pt-1 pb-1 text-[11px] font-bold tracking-[.05em] opacity-70">STATION</div>
                          {config.stations.map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              id={`btn-single-station-${st.id}`}
                              onClick={() => setActiveStationId(st.id)}
                              className="w-full h-11 px-3 rounded-lg flex items-center justify-between text-[15px] font-semibold cursor-pointer text-left"
                              style={activeStationId === st.id ? { background: 'rgba(127,127,127,.18)' } : undefined}
                            >
                              <span>{st.name}</span>
                              {activeStationId === st.id && <span className="text-[13px] font-medium opacity-70">Showing</span>}
                            </button>
                          ))}
                        </>
                      }
                    />
                  )}
                </div>
              )}

              {singleViewTab === 'expeditor' && (
                <ExpeditorView
                  orders={orders}
                  stations={config.stations}
                  onItemRecall={handleItemRecall}
                  onOrderRecall={handleOrderRecall}
                  onReprintDocket={handleReprintDocket}
                  onManualReprint={handleManualReprint}
                  onOrderComplete={handleOrderComplete}
                  currentUserRole={currentUserRole}
                />
              )}

              {singleViewTab === 'printers' && (
                <PrintersLog
                  printers={printers}
                  printJobs={printJobs}
                  togglePrinterStatus={togglePrinterStatus}
                  clearPrintJobs={handleClearPrintJobs}
                  retryAllFailedJobs={retryAllFailedJobs}
                />
              )}

              {singleViewTab === 'stock' && (
                isAdminMode ? (
                  <StockManager
                    menuItems={menuItems}
                    onStockToggle={handleStockToggle}
                    currentUserRole={currentUserRole}
                  />
                ) : (
                  <AdminLockNotice onLoginClick={() => setShowAdminLogin(true)} label="stock and out-of-stock controls" />
                )
              )}

              {singleViewTab === 'admin' && (
                isAdminMode ? (
                <AdminConfig
                  config={config}
                  printers={printers}
                  menuItems={menuItems}
                  onConfigChange={handleConfigChange}
                  onPrinterAdd={handlePrinterAdd}
                  onPrinterDelete={handlePrinterDelete}
                  venueName={BACKEND_CONFIGURED ? venueName : undefined}
                  square={squarePanel}
                  printerSetup={BACKEND_CONFIGURED ? {
                    printers,
                    canTestPrint: canPrintHere(),
                    onSave: async (id: string, body: { ipAddress: string; port: number; paperWidthMm: 58 | 80; commandMode: 'starprnt' | 'stargraphic' | 'escpos' }) => {
                      try { await api.updatePrinter(id, body); await loadLiveData(false); return 'Saved.'; }
                      catch (err) { throw new Error(liveErrorMessage(err)); }
                    },
                    onTestPrint: async (printer: { ipAddress?: string | null; port?: number; paperWidthMm?: number; commandMode?: string }) => {
                      const r = await sendToPrinter(printer, buildPrintData({ payload: testPrintPayload() }, printer));
                      return r.ok ? 'Sent to the printer. Check it printed clearly and was cut.' : `Not printed: ${r.error}`;
                    },
                  } : undefined}
                  allowDeleteStations={BACKEND_CONFIGURED}
                  liveExtras={BACKEND_CONFIGURED ? {
                    stockSync: {
                      enabled: syncStockToSquare,
                      connected: !!squareStatus?.connected,
                      writeAccess: !!squareStatus?.writeAccess,
                      onToggle: async (on: boolean) => {
                        try { await api.updateConfig({ syncStockToSquare: on }); setSyncStockToSquare(on); await refreshSquare(); }
                        catch (err) { throw new Error(liveErrorMessage(err)); }
                        return on ? 'On.' : 'Off. Out of stock now stays on the KDS only.';
                      },
                      // Re-approve the venue's Square business with stock permission. Nothing else changes.
                      onAllowWrite: async () => {
                        try {
                          const { url } = await api.squareStockLink();
                          window.open(url, '_blank');
                          return { message: 'Square opened in a new tab. Approve there, then come back and tap Check again.', url };
                        } catch (err) { throw new Error(liveErrorMessage(err)); }
                      },
                      onCheck: async () => { await refreshSquare(); return 'Checked.'; },
                    },
                    display: {
                      value: docketDisplay,
                      onSave: async (next: DocketDisplay) => {
                        try {
                          await api.updateConfig(next as any);
                          setDocketDisplay(next);
                          return 'Saved. Every screen of this venue updates in a few seconds.';
                        } catch (err) { throw new Error(liveErrorMessage(err)); }
                      },
                    },
                    printing: {
                      everyItem: printOpts.everyItem,
                      wholeOrder: printOpts.wholeOrder,
                      onChange: async (patch: { everyItem?: boolean; wholeOrder?: boolean }) => {
                        const next = { ...printOpts, ...patch };
                        try {
                          await api.updateConfig({ printItemOnPack: next.everyItem, printOrderOnPack: next.wholeOrder });
                          setPrintOpts(next);
                          return 'Saved.';
                        } catch (err) { throw new Error(liveErrorMessage(err)); }
                      },
                    },
                    combos: {
                      current: menuItems.filter(m => m.isCombo).map(m => m.name),
                      onPreview: async (text: string) => { try { return await api.menuCombosPreview(text); } catch (err) { throw new Error(liveErrorMessage(err)); } },
                      onSave: async (text: string) => {
                        try { const r = await api.menuCombosApply(text); await loadLiveData(false); return r.combos.length ? `Saved. Combos: ${r.combos.join(', ')}.` : 'Saved. No combo items.'; }
                        catch (err) { throw new Error(liveErrorMessage(err)); }
                      },
                    },
                    alerts: {
                      ...alertSettings,
                      stations: config.stations.map(s => ({ id: s.id, name: s.name, minutes: s.alertMinutes ?? 15 })),
                      onSave: async (enabled: boolean, emails: string, minutes: Record<string, number>) => {
                        try {
                          for (const [id, m] of Object.entries(minutes)) {
                            const cur = config.stations.find(s => s.id === id)?.alertMinutes ?? 15;
                            if (m !== cur) await api.updateStation(id, { alertMinutes: m });
                          }
                          await api.updateConfig({ alertsEnabled: enabled, alertEmails: emails });
                          await loadLiveData(false);
                          return enabled ? 'Saved. Alerts are On.' : 'Saved. Alerts are Off.';
                        } catch (err) { throw new Error(liveErrorMessage(err)); }
                      },
                      onSaveSender: async (body: { alertFromEmail: string; alertFromPassword?: string; alertSmtpHost: string; alertSmtpPort: number }) => {
                        try { await api.updateConfig(body); await loadLiveData(false); return 'Sender saved.'; }
                        catch (err) { throw new Error(liveErrorMessage(err)); }
                      },
                      onTest: async (emails: string) => {
                        try { await api.updateConfig({ alertEmails: emails }); const r = await api.sendTestAlert(); return `Test email sent to ${r.sentTo.join(', ')}.`; }
                        catch (err) { throw new Error(liveErrorMessage(err)); }
                      },
                    },
                    venues: {
                      role: adminRole,
                      platformAdmin,
                      list: adminVenues,
                      currentId: getAdminVenueId(),
                      onAdd: async (name: string) => {
                        try { const r = await api.createVenue(name); await refreshAdminVenues(); return `Venue "${r.venue.name}" added. Pick it at the top to set it up.`; }
                        catch (err) { throw new Error(liveErrorMessage(err)); }
                      },
                      onConnectBusiness: async () => {
                        try { const { url } = await api.squareCompanyLink(); window.open(url, '_blank'); return 'Square opened in a new tab. Approve it there, then come back and tap Refresh venues.'; }
                        catch (err) { throw new Error(liveErrorMessage(err)); }
                      },
                      onRefreshVenues: async () => {
                        try {
                          const r = await api.squareSyncVenues(); await refreshAdminVenues();
                          if (r.created.length) return `Added: ${r.created.join(', ')}.`;
                          return 'Venues are up to date.';
                        } catch (err) { throw new Error(liveErrorMessage(err)); }
                      },
                      loadLogins: async () => { try { return (await api.listAdmins()).admins; } catch (err) { throw new Error(liveErrorMessage(err)); } },
                      onAddManager: async (b) => { try { await api.createManager(b); return `Manager ${b.email} added.`; } catch (err) { throw new Error(liveErrorMessage(err)); } },
                      onUpdateManager: async (id, b) => { try { await api.updateManager(id, b); return 'Saved.'; } catch (err) { throw new Error(liveErrorMessage(err)); } },
                      loadCompanies: async () => { try { return (await api.listCompanies()).companies; } catch (err) { throw new Error(liveErrorMessage(err)); } },
                      onAddCompany: async (b) => {
                        try { const r = await api.createCompany(b); return `Company "${r.company.name}" added. Its owner logs in with ${b.ownerEmail}.`; }
                        catch (err) { throw new Error(liveErrorMessage(err)); }
                      },
                    },
                    onChangePassword: async (current: string, next: string) => {
                      try { await api.changePassword(current, next); return 'Password changed. Use the new password from now on.'; }
                      catch (err) { throw new Error(liveErrorMessage(err)); }
                    },
                    screens: {
                      load: async () => {
                        const r = await api.listDevices();
                        return r.devices.map((d: any) => ({ id: String(d._id), label: d.deviceLabel || '', role: d.role, station: d.stationId?.name || 'Station', status: d.status, lastSeenAt: d.lastSeenAt }));
                      },
                      onUnpair: async (id: string) => { try { await api.unpairDevice(id); } catch (err) { throw new Error(liveErrorMessage(err)); } },
                      onRename: async (id: string, label: string) => { try { await api.renameDevice(id, label); } catch (err) { throw new Error(liveErrorMessage(err)); } },
                    },
                  } : undefined}
                  onClearActiveOrders={BACKEND_CONFIGURED ? async () => {
                    try {
                      const r = await api.clearActiveOrders();
                      await loadLiveData(false);
                      return `Cleared ${r.cleared} order(s). ${r.printsCancelled} queued print(s) cancelled. Nothing was printed.`;
                    } catch (err) { throw new Error(liveErrorMessage(err)); }
                  } : undefined}
                  stationMenu={BACKEND_CONFIGURED ? {
                    // Category stations save first, then any single items, so the server compares each
                    // item with its category's new stations (an item that matches follows its category again).
                    onSave: async (routing: Record<string, string | string[]>, items: { id: string; stationIds: string[] }[]) => {
                      try {
                        await api.updateConfig({ categoryRouting: routing });
                        for (const it of items) await api.setItemStations(it.id, it.stationIds);
                        await loadLiveData(false);
                        return 'Saved.';
                      } catch (err) {
                        await loadLiveData(false).catch(() => {});
                        throw new Error(liveErrorMessage(err));
                      }
                    },
                  } : undefined}
                  itemRouting={BACKEND_CONFIGURED ? {
                    onPreview: async (text: string) => {
                      try { return (await api.menuRoutingPreview(text)).sections; }
                      catch (err) { throw new Error(liveErrorMessage(err)); }
                    },
                    onApply: async (text: string, createMissingStations: boolean) => {
                      try {
                        const r = await api.menuRoutingApply(text, createMissingStations);
                        await loadLiveData(false);
                        const created = r.createdStations.length ? ` New stations: ${r.createdStations.join(', ')}.` : '';
                        const skipped = r.skippedSections.length ? ` Skipped (no station): ${r.skippedSections.join(', ')}.` : '';
                        return `Saved. ${r.sections.map(s => `${s.stationName}: ${s.items} items`).join('; ')}.${created}${skipped}`;
                      } catch (err) { throw new Error(liveErrorMessage(err)); }
                    },
                  } : undefined}
                  onVenueNameSave={BACKEND_CONFIGURED ? (name: string) => {
                    liveRun(api.updateConfig({ venueName: name })).then(r => {
                      if (r) { setVenueName((r as any).venue?.name || name); showLiveNotice('Venue name saved.'); }
                    });
                  } : undefined}
                />
                ) : (
                  <AdminLockNotice onLoginClick={() => setShowAdminLogin(true)} label="stations, routing, printers and venue configuration" />
                )
              )}

              {singleViewTab === 'logs' && (
                isAdminMode ? (
                  <AuditLogs
                    logs={auditLogs}
                    onClearLogs={handleClearLogs}
                  />
                ) : (
                  <AdminLockNotice onLoginClick={() => setShowAdminLogin(true)} label="the audit log" />
                )
              )}
            </div>
          </div>
        )}

        {/* --- PERSPECTIVE C: TOP-LEVEL OPERATIONS DASHBOARD --- */}
        {activeWorkspaceTab === 'dashboard' && (
          <div>
            <KitchenDashboard
              orders={orders}
              stations={config.stations}
              menuItems={menuItems}
              onSimulateRush={handleSimulateRush}
                  consoleTheme={consoleTheme}
              isOffline={isOffline}
              currentUserRole={currentUserRole}
            />
          </div>
        )}

        {/* --- PERSPECTIVE D: CUSTOMER ORDER PROGRESS DISPLAY --- */}
        {activeWorkspaceTab === 'customer' && (
          <CustomerDisplay orders={orders} venueName={BACKEND_CONFIGURED ? venueName : undefined} />
        )}
      </main>

      {isStationApp && stationAppConsoleOpen && (
        <button
          id="btn-back-to-station-screen"
          onClick={() => { setStationAppConsoleOpen(false); if (deviceVenueId && getAdminVenueId() !== deviceVenueId) switchAdminVenue(deviceVenueId); }}
          className="fixed bottom-3 right-3 z-40 px-4 py-2 rounded-full bg-[#3F1C1A] text-[#EDD7A1] text-xs font-tech font-bold uppercase tracking-wider shadow-lg cursor-pointer"
        >
          Back to station screen
        </button>
      )}

      </div>
    </div>
  );
}

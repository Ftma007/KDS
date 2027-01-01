// Talks to the real Sufra KDS backend (sufra-kds-backend). Handles the two
// auth identities from FS Section 8: an Admin bearer token, or a persistent
// device credential — never both, and the backend rejects anything without
// one or the other on protected routes.

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';

/**
 * Live mode: this build was given a server address (the Android app's build
 * sets VITE_API_URL). A live build NEVER falls back to demo data, so a kitchen
 * screen can never show or bump fake orders. Builds without it (the web demo)
 * keep running on demo data exactly as approved.
 */
export const BACKEND_CONFIGURED = !!import.meta.env.VITE_API_URL;

/** The server's public health check (no login needed). */
export async function checkServerHealth(): Promise<boolean> {
  try {
    const res = await fetch(API_BASE_URL.replace(/\/api$/, '') + '/health');
    return res.ok;
  } catch {
    return false;
  }
}

const ADMIN_TOKEN_KEY = 'sufra_admin_token';
const DEVICE_CREDENTIAL_KEY = 'sufra_device_credential';

// Multi-venue: the venue an Admin is working on. Sent with every Admin request, so a
// change only ever applies to that venue.
const ADMIN_VENUE_KEY = 'sufra_admin_venue';
export function getAdminVenueId(): string | null {
  try { return localStorage.getItem(ADMIN_VENUE_KEY); } catch { return null; }
}
export function setAdminVenueId(id: string | null) {
  try { if (id) localStorage.setItem(ADMIN_VENUE_KEY, id); else localStorage.removeItem(ADMIN_VENUE_KEY); } catch { /* ignore */ }
}

// Security (v0.15.0): the Admin login token is kept in memory only, never written to the
// browser's storage, so it can't be picked up later from this device. (A reload already
// logs the Admin out, so nothing changes for staff.) Tokens saved by older versions are removed.
let adminTokenInMemory: string | null = null;
try { localStorage.removeItem(ADMIN_TOKEN_KEY); } catch { /* storage unavailable */ }
export function getAdminToken(): string | null {
  return adminTokenInMemory;
}
export function setAdminToken(token: string | null) {
  adminTokenInMemory = token;
}

// Called when the server ends the Admin session (signed out remotely, timed out, or a
// token from an older version). App.tsx returns the screen to the login.
let onAdminSessionEnded: ((message: string) => void) | null = null;
export function setAdminSessionEndedHandler(fn: ((message: string) => void) | null) {
  onAdminSessionEnded = fn;
}

export function getDeviceCredential(): string | null {
  return localStorage.getItem(DEVICE_CREDENTIAL_KEY);
}
export function setDeviceCredential(credential: string | null) {
  if (credential) localStorage.setItem(DEVICE_CREDENTIAL_KEY, credential);
  else localStorage.removeItem(DEVICE_CREDENTIAL_KEY);
}

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  // Force which identity to send, when a request must be one or the other
  // regardless of what's currently stored (e.g. admin login itself sends
  // neither). Defaults to "whichever we have" — Admin token takes priority
  // if both somehow exist, mirroring requireAdminOrDevice on the backend.
  auth?: 'admin' | 'device' | 'none';
  keepalive?: boolean; // lets a request finish while the page reloads (log out)
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };

  const authMode = options.auth ?? 'auto';
  let sentAdmin = false;
  if (authMode !== 'none') {
    const adminToken = getAdminToken();
    const deviceCredential = getDeviceCredential();
    if ((authMode === 'admin' || authMode === 'auto') && adminToken) {
      sentAdmin = true;
      headers['Authorization'] = `Bearer ${adminToken}`;
      const venue = getAdminVenueId();
      if (venue) headers['X-Venue-Id'] = venue;
    } else if ((authMode === 'device' || authMode === 'auto') && deviceCredential) {
      headers['X-Device-Credential'] = deviceCredential;
    }
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    keepalive: options.keepalive,
  });

  const data = await res.json().catch(() => ({}));

  if (res.status === 401 && sentAdmin && typeof data.code === 'string' && data.code.startsWith('session_') && onAdminSessionEnded) {
    onAdminSessionEnded(data.error || 'You were signed out. Please log in again.');
  }

  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  }

  return data as T;
}

export type AdminLoginResult = {
  token?: string;
  idleMinutes?: number;
  twoFactorRequired?: boolean;
  challenge?: string;
  admin?: { id: string; name: string; email: string; venueId?: string; role?: 'owner' | 'manager'; platformAdmin?: boolean; venues?: { id: string; name: string }[]; twoFactorEnabled?: boolean };
};
export type AdminSessionInfo = { id: string; current: boolean; createdAt: string; lastSeenAt: string; userAgent: string; ip: string };

export type AdminLogin = { id: string; name: string; email: string; role: 'owner' | 'manager'; venueIds: string[]; active: boolean };

export type SquareStatus = {
  configured: boolean; configProblem?: string | null; connected: boolean; environment?: string;
  businessName?: string; locationId?: string | null; locationName?: string | null;
  locations?: { id: string; name: string }[]; expiresAt?: string; writeAccess?: boolean;
};

type ServerOrderAction = { order: any; item?: any; pendingActionId?: string; undoSeconds?: number };

export const api = {
  // --- Auth ---
  adminLogin: (email: string, password: string) =>
    request<AdminLoginResult>('/auth/admin/login', {
      method: 'POST',
      body: { email, password },
      auth: 'none',
    }),
  /** Second step when two-step verification is on: the app's code, or a backup code. */
  adminLogin2fa: (challenge: string, code: string) =>
    request<AdminLoginResult>('/auth/admin/login/2fa', { method: 'POST', body: { challenge, code }, auth: 'none' }),
  adminLogout: () => request<{ ok: true }>('/auth/admin/logout', { method: 'POST', auth: 'admin', keepalive: true }),
  forgotPassword: (email: string) => request<{ ok: true; message: string }>('/auth/admin/forgot', { method: 'POST', body: { email }, auth: 'none' }),
  resetPassword: (token: string, newPassword: string) => request<{ ok: true; twoFactorEnabled: boolean }>('/auth/admin/reset', { method: 'POST', body: { token, newPassword }, auth: 'none' }),
  listSessions: () => request<{ idleMinutes: number; sessions: AdminSessionInfo[] }>('/auth/admin/sessions', { auth: 'admin' }),
  revokeSession: (id: string) => request<{ ok: true }>(`/auth/admin/sessions/${id}/revoke`, { method: 'POST', auth: 'admin' }),
  logoutOthers: () => request<{ ok: true; signedOut: number }>('/auth/admin/logout-others', { method: 'POST', auth: 'admin' }),
  get2fa: () => request<{ available: boolean; enabled: boolean; backupCodesLeft: number }>('/auth/admin/2fa', { auth: 'admin' }),
  setup2fa: (password: string) => request<{ secret: string; otpauthUrl: string; qrDataUrl: string }>('/auth/admin/2fa/setup', { method: 'POST', body: { password }, auth: 'admin' }),
  enable2fa: (code: string) => request<{ ok: true; backupCodes: string[] }>('/auth/admin/2fa/enable', { method: 'POST', body: { code }, auth: 'admin' }),
  newBackupCodes: (code: string) => request<{ ok: true; backupCodes: string[] }>('/auth/admin/2fa/backup-codes', { method: 'POST', body: { code }, auth: 'admin' }),
  disable2fa: (password: string, code: string) => request<{ ok: true }>('/auth/admin/2fa/disable', { method: 'POST', body: { password, code }, auth: 'admin' }),
  managerLogoutAll: (id: string) => request<{ ok: true; signedOut: number }>(`/venues/admins/${id}/logout-all`, { method: 'POST', auth: 'admin' }),
  /** Admin pairs this screen to a station, or as the Customer Display (role customer_display). */
  pairDevice: (body: { stationId?: string; deviceLabel: string; role?: 'station' | 'customer_display' }) =>
    request<{ deviceId: string; credential: string; role: 'station' | 'customer_display'; stationId: string | null; stationName: string }>(
      '/auth/devices/pair',
      { method: 'POST', body, auth: 'admin' }
    ),
  unpairDevice: (deviceId: string) =>
    request<{ ok: true }>(`/auth/devices/${deviceId}/unpair`, { method: 'POST', auth: 'admin' }),
  listDevices: () => request<{ devices: any[] }>('/auth/devices', { auth: 'admin' }),
  whoAmI: () =>
    request<{
      deviceId: string; venueId: string; role: 'station' | 'customer_display';
      stationId: string; stationName: string; labelPrintingEnabled: boolean; isDocketHandlingStation: boolean; isPackingStation: boolean;
    }>('/auth/devices/me', { auth: 'device' }),

  // --- Stations (screens and Admin can read; Admin manages) ---
  getStations: () => request<{ stations: any[] }>('/stations'),
  createStation: (body: any) => request<{ station: any }>('/stations', { method: 'POST', body, auth: 'admin' }),
  updateStation: (id: string, body: any) => request<{ station: any }>(`/stations/${id}`, { method: 'PATCH', body, auth: 'admin' }),
  deleteStation: (id: string) => request<{ ok: true }>(`/stations/${id}`, { method: 'DELETE', auth: 'admin' }),

  // --- Printers ---
  getPrinters: () => request<{ printers: any[] }>('/printers'),
  createPrinter: (body: any) => request<{ printer: any }>('/printers', { method: 'POST', body, auth: 'admin' }),
  updatePrinter: (id: string, body: { name?: string; ipAddress?: string; port?: number; paperWidthMm?: 58 | 80; commandMode?: 'starprnt' | 'stargraphic' | 'escpos' }) =>
    request<{ printer: any }>(`/printers/${id}`, { method: 'PATCH', body, auth: 'admin' }),
  deletePrinter: (id: string) => request<{ ok: true }>(`/printers/${id}`, { method: 'DELETE', auth: 'admin' }),

  // --- Config ---
  getConfig: () => request<{ config: any }>('/config'),
  updateConfig: (body: any) => request<{ config: any }>('/config', { method: 'PATCH', body, auth: 'admin' }),

  // --- Menu (a station marks its own items out of stock; Packing & Pass and Admin any) ---
  getMenu: () => request<{ items: any[] }>('/menu'),
  setStock: (itemId: string, inStock: boolean, variationId?: string) =>
    request<{ item: any }>(`/menu/${itemId}/stock`, { method: 'PATCH', body: variationId ? { inStock, variationId } : { inStock } }),

  // --- Orders ---
  getOrders: (params?: { filter?: string; q?: string }) => {
    const qs = new URLSearchParams(params as Record<string, string>).toString();
    return request<{ orders: any[] }>(`/orders${qs ? `?${qs}` : ''}`); // a paired screen, or Admin from anywhere
  },
  getOrder: (orderId: string) => request<{ order: any }>(`/orders/${orderId}`),
  prepareItem: (orderId: string, itemId: string) =>
    request<ServerOrderAction>(`/orders/${orderId}/items/${itemId}/prepare`, { method: 'POST', auth: 'device' }),
  undoPrepare: (orderId: string, itemId: string) =>
    request<ServerOrderAction>(`/orders/${orderId}/items/${itemId}/undo-prepare`, { method: 'POST', auth: 'device' }),
  packItem: (orderId: string, itemId: string) =>
    request<ServerOrderAction>(`/orders/${orderId}/items/${itemId}/pack`, { method: 'POST', auth: 'device' }),
  undoPack: (orderId: string, itemId: string) =>
    request<ServerOrderAction>(`/orders/${orderId}/items/${itemId}/undo-pack`, { method: 'POST', auth: 'device' }),
  recallItem: (orderId: string, itemId: string) =>
    request<ServerOrderAction>(`/orders/${orderId}/items/${itemId}/recall`, { method: 'POST', auth: 'device' }),
  recallEntireOrder: (orderId: string) =>
    request<{ order: any }>(`/orders/${orderId}/recall-entire-order`, { method: 'POST', auth: 'device' }),
  reprintLabel: (orderId: string, itemId: string, unit?: number) =>
    request<{ ok: true; printJobId: string }>(`/orders/${orderId}/items/${itemId}/reprint-label`, { method: 'POST', body: { unit }, auth: 'device' }),
  reprintTicket: (orderId: string) =>
    request<{ ok: true; printJobId: string }>(`/orders/${orderId}/reprint-ticket`, { method: 'POST', auth: 'device' }),
  /** Admin-only test orders, refused unless the server allows them (ALLOW_TEST_ORDERS). */
  createTestOrder: (body: { customerName: string; tableNumber?: string; comboName?: string; notes?: string; items: { name: string; category: string; quantity?: number; modifiers?: string[] }[] }) =>
    request<{ order: any }>('/orders/test', { method: 'POST', body, auth: 'admin' }),

  // --- Print queue (the Packing & Pass app) ---
  listPrintJobs: (statuses?: string[]) =>
    request<{ jobs: any[] }>(`/print-jobs${statuses && statuses.length ? `?status=${statuses.join(',')}` : ''}`),
  claimPrintJobs: (limit = 10) =>
    request<{ reclaimed: any[]; jobs: any[] }>('/print-jobs/claim', { method: 'POST', body: { limit }, auth: 'device' }),
  reportPrintResult: (jobId: string, outcome: 'printed' | 'failed' | 'uncertain', error?: string) =>
    request<{ job: any }>(`/print-jobs/${jobId}/result`, { method: 'POST', body: { outcome, error }, auth: 'device' }),
  resolvePrintJob: (jobId: string, action: 'reprint' | 'mark_printed') =>
    request<{ job: any }>(`/print-jobs/${jobId}/resolve`, { method: 'POST', body: { action }, auth: 'device' }),

  // --- Item routing (Admin): paste section lists ---
  menuRoutingPreview: (text: string) =>
    request<{ sections: { name: string; stationId: string | null; stationName: string | null; matched: string[]; unknownItems: string[] }[] }>(
      '/menu/routing/preview', { method: 'POST', body: { text }, auth: 'admin' }),
  setItemStations: (itemId: string, stationIds: string[]) =>
    request<{ item: any }>(`/menu/${itemId}/stations`, { method: 'PATCH', body: { stationIds }, auth: 'admin' }),
  menuRoutingApply: (text: string, createMissingStations: boolean) =>
    request<{ changed: number; createdStations: string[]; sections: { name: string; stationName: string; items: number; unknownItems: string[] }[]; skippedSections: string[] }>(
      '/menu/routing/apply', { method: 'POST', body: { text, createMissingStations }, auth: 'admin' }),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: true }>('/auth/admin/password', { method: 'POST', body: { currentPassword, newPassword }, auth: 'admin' }),
  menuCombosPreview: (text: string) => request<{ matched: string[]; unknown: string[] }>('/menu/combos/preview', { method: 'POST', body: { text }, auth: 'admin' }),
  menuCombosApply: (text: string) => request<{ combos: string[]; unknown: string[]; changed: number }>('/menu/combos/apply', { method: 'POST', body: { text }, auth: 'admin' }),
  renameDevice: (deviceId: string, deviceLabel: string) => request<{ ok: true }>(`/auth/devices/${deviceId}`, { method: 'PATCH', body: { deviceLabel }, auth: 'admin' }),
  sendTestAlert: () => request<{ ok: true; sentTo: string[] }>('/config/test-alert', { method: 'POST', auth: 'admin' }),
  // --- Venues, managers, companies (multi-venue) ---
  listVenues: () => request<{ role: 'owner' | 'manager'; platformAdmin: boolean; homeVenueId: string; currentVenueId: string; venues: { id: string; name: string }[] }>('/venues', { auth: 'admin' }),
  createVenue: (name: string) => request<{ venue: { id: string; name: string } }>('/venues', { method: 'POST', body: { name }, auth: 'admin' }),
  listAdmins: () => request<{ admins: AdminLogin[] }>('/venues/admins', { auth: 'admin' }),
  createManager: (body: { name: string; email: string; password: string; venueIds: string[] }) => request<{ admin: AdminLogin }>('/venues/admins', { method: 'POST', body, auth: 'admin' }),
  updateManager: (id: string, body: { venueIds?: string[]; active?: boolean; password?: string; name?: string }) => request<{ admin: AdminLogin }>(`/venues/admins/${id}`, { method: 'PATCH', body, auth: 'admin' }),
  listCompanies: () => request<{ companies: { id: string; name: string; venues: number; ownerEmail: string | null; mine: boolean }[] }>('/venues/companies', { auth: 'admin' }),
  createCompany: (body: { name: string; venueName: string; ownerName: string; ownerEmail: string; ownerPassword: string }) => request<{ company: { id: string; name: string } }>('/venues/companies', { method: 'POST', body, auth: 'admin' }),

  clearActiveOrders: () => request<{ cleared: number; printsCancelled: number }>('/orders/clear-active', { method: 'POST', auth: 'admin' }),

  // --- Square (Admin) ---
  squareStatus: () => request<SquareStatus>('/square/status', { auth: 'admin' }),
  squareCompanyLink: () => request<{ url: string; expiresInMinutes: number }>('/square/oauth/company-ticket', { method: 'POST', auth: 'admin' }),
  squareSyncVenues: () => request<{ created: string[]; linked: string[]; skipped: string[] }>('/square/sync-venues', { method: 'POST', auth: 'admin' }),
  squareConnectLink: () => request<{ url: string; expiresInMinutes: number }>('/square/oauth/ticket', { method: 'POST', auth: 'admin' }),
  squareStockLink: () => request<{ url: string; expiresInMinutes: number }>('/square/oauth/stock-ticket', { method: 'POST', auth: 'admin' }),
  squareSetLocation: (locationId: string) => request<{ ok: true }>('/square/location', { method: 'POST', body: { locationId }, auth: 'admin' }),
  squareImportMenu: () => request<{ imported: number; categories: string[]; newCategories: number; combos?: number }>('/square/import-menu', { method: 'POST', auth: 'admin' }),
  squareDisconnect: () => request<{ ok: true }>('/square/disconnect', { method: 'POST', auth: 'admin' }),

  // --- Audit ---
  getAuditLogs: (q?: string) => request<{ logs: any[] }>(`/audit${q ? `?q=${encodeURIComponent(q)}` : ''}`, { auth: 'admin' }),
};

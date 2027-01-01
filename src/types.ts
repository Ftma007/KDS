export type UserRole = 'administrator' | 'manager' | 'kitchen_staff' | 'expeditor' | 'station_device';

export interface MenuItem {
  id: string;
  name: string;
  category: string;
  price: number;
  stationId: string; // which station prepares it
  inStock: boolean;
  stationIds?: string[]; // live: every station that makes this item (item routing, else its category's station)
  hasItemRouting?: boolean;
  isCombo?: boolean; // live: Admin marked this item as a combo
  variations?: MenuVariation[]; // live: sizes / bases from Square, each with its own stock
}

export interface MenuVariation {
  id: string;
  name: string;
  price: number;
  inStock: boolean;
}

/** Variations worth listing: an item with one variation ("Regular") is just the item. */
export const listedVariations = (m: MenuItem): MenuVariation[] => (m.variations && m.variations.length > 1 ? m.variations : []);

/** The item after marking one variation, or the whole item with every variation, in or out of stock. */
export function withStock(m: MenuItem, inStock: boolean, variationId?: string): MenuItem {
  if (variationId) {
    const variations = (m.variations || []).map(v => (v.id === variationId ? { ...v, inStock } : v));
    return { ...m, variations, inStock: variations.some(v => v.inStock) };
  }
  return { ...m, inStock, variations: m.variations?.map(v => ({ ...v, inStock })) };
}

export interface KDSStation {
  id: string;
  name: string;
  color: string; // Tailwind border/bg color code
  printerId: string;
  labelPrintingEnabled?: boolean; // Per-station Label Printing (On/Off)
  isPackingStation?: boolean; // live data: set by the server (demo: id 'st-packing')
  isDocketHandlingStation?: boolean;
  alertMinutes?: number; // live: make-time alert limit (0 = off)
  showOtherStationItems?: boolean; // On (default): tickets also show other stations' items for context. Off: only this station's own items and orders. Packing & Pass always sees everything.
  independentBumping?: boolean; // On (default): a bump clears only this station's copy of a shared item. Off: it also clears it on other stations that have this off.
}

export interface OrderItem {
  id: string; // unique instance ID for this order line
  menuItemId: string;
  name: string;
  quantity: number;
  completedQuantity: number; // For quantity-based preparation bumping at Prep Station
  packedQuantity: number; // For quantity-based packing at Packing Station
  status: 'pending' | 'preparing' | 'completed' | 'recalled';
  stationId: string; // assigned station
  reprintCount: number;
  lastBumpedAt?: string;
  recalledAt?: string;
  modifiers?: string[];
  comboName?: string; // live: this item is a choice of a combo
  comboGroup?: string; // live: which combo on the order (two deals never mix)
  splitGroup?: string; // live: one item made by several stations shares this (shown once at Packing & Pass)
  sharedStationIds?: string[]; // Packing & Pass only: every station making this shared item
}

export interface Order {
  id: string; // unique key. Demo: SQ-1001. Live: the server's id
  displayId?: string; // the number shown on screen when it differs from id (live: Square's ticket number)
  source: string; // e.g. Square POS, Online Store, Uber Eats
  customerName: string;
  tableNumber?: string;
  createdAt: string;
  completedAt?: string;
  status: 'received' | 'preparing' | 'ready_to_pack' | 'completed';
  comboName?: string; // E.g., 'Afghan Feast Combo'
  items: OrderItem[];
  notes?: string;
  dueAt?: string; // live: pickup / delivery time from Square
  scheduled?: boolean; // live: a pre-order (pickup scheduled for later, not ASAP)
}

export interface Printer {
  id: string;
  name: string;
  type: 'label' | 'receipt';
  status: 'online' | 'offline' | 'jammed';
  stationId?: string; // which station owns it
  ipAddress?: string | null; // live: network printer address
  port?: number;
  paperWidthMm?: 58 | 80;
  commandMode?: 'starprnt' | 'stargraphic' | 'escpos';
}

export interface PrintJob {
  id: string;
  printerId: string;
  title: string;
  content: string; // Text mockup
  timestamp: string;
  status: 'pending' | 'printed' | 'failed';
  attempts: number;
  errorMessage?: string;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  userId: string;
  userRole: UserRole;
  action: string;
  station?: string;
  orderId?: string;
  details: string;
}

export interface KDSConfig {
  stations: KDSStation[];
  categoryRouting: Record<string, string | string[]>; // category -> stationId, or several stationIds
  displayOrder: string[]; // stationIds order
  undoGracePeriodSeconds: 0 | 3 | 5 | 10; // 5-Second Undo Grace Period
  fadeEmptyStationOrders: boolean; // Empty-station order display
  storageVersion?: string;
}

export interface PendingBump {
  id: string;
  orderId: string;
  itemId?: string;
  bumpType: 'item_prep' | 'item_pack' | 'order_complete';
  itemPreviousQty: { completed: number; packed: number; status: string };
  orderPreviousStatus: 'received' | 'preparing' | 'ready_to_pack' | 'completed';
  scheduledPrintJobs: Array<{ printerId: string; title: string; content: string; orderId?: string }>;
  willCompleteOrder?: boolean;
  secondsRemaining: number;
  totalSeconds: number;
  startTime: number;
}

/** The order number to show people. Live orders show Square's number; demo orders their id. */
export const orderLabel = (o: { id: string; displayId?: string }): string => o.displayId || o.id;

/** Packing & Pass: the server's flag on live data, the 'st-packing' id on demo data. */
export const isPackingStationObj = (st?: { id: string; isPackingStation?: boolean } | null): boolean =>
  !!st && (st.isPackingStation === true || st.id === 'st-packing');

/** The station(s) a category goes to (older settings hold one id; a category can now go to several). */
export function categoryStationIds(routing: Record<string, string | string[]> | undefined, category: string): string[] {
  const v = routing ? routing[category] : '';
  const list = Array.isArray(v) ? v : v ? [v] : [];
  return [...new Set(list.filter(Boolean))];
}

/** One id stays a string, several become a list, none is "" (the shape the server stores). */
export function routingValue(ids: string[]): string | string[] {
  const list = [...new Set(ids.filter(Boolean))];
  return list.length > 1 ? list : list[0] || '';
}

/** Docket display settings for every screen of a venue (v0.17.0, the client's Lightspeed settings). */
export interface DocketDisplay {
  docketAlert1Minutes: number; // header turns amber (0 = never)
  docketAlert2Minutes: number; // header turns red, urgent (0 = never)
  preorderDelayEnabled: boolean; // scheduled online orders stay off the screens until shortly before pickup
  preorderMinutes: number; // how far ahead of pickup they appear
  preorderSecondsPerDocket: number; // extra lead for every docket already on that screen
  docketsPerScreen: number; // columns across the screen (0 = as many as fit)
  longDockets: boolean; // one docket per column, the full height
  groupItemsBy: 'station' | 'category' | 'none';
  productFontSize: 'medium' | 'large';
  noteFontSize: 'medium' | 'large';
  bumpAllButton: boolean;
}

/** Same as the server's defaults. */
export const DEFAULT_DOCKET_DISPLAY: DocketDisplay = {
  docketAlert1Minutes: 5, docketAlert2Minutes: 8,
  preorderDelayEnabled: true, preorderMinutes: 120, preorderSecondsPerDocket: 30,
  docketsPerScreen: 0, longDockets: false, groupItemsBy: 'station',
  productFontSize: 'medium', noteFontSize: 'medium', bumpAllButton: false,
};

/** Settings from the server, each checked, falling back to the default. */
export function docketDisplayFrom(c: any): DocketDisplay {
  const d = DEFAULT_DOCKET_DISPLAY;
  const n = (v: any, def: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : def);
  return {
    docketAlert1Minutes: n(c?.docketAlert1Minutes, d.docketAlert1Minutes),
    docketAlert2Minutes: n(c?.docketAlert2Minutes, d.docketAlert2Minutes),
    preorderDelayEnabled: typeof c?.preorderDelayEnabled === 'boolean' ? c.preorderDelayEnabled : d.preorderDelayEnabled,
    preorderMinutes: n(c?.preorderMinutes, d.preorderMinutes),
    preorderSecondsPerDocket: n(c?.preorderSecondsPerDocket, d.preorderSecondsPerDocket),
    docketsPerScreen: n(c?.docketsPerScreen, d.docketsPerScreen),
    longDockets: typeof c?.longDockets === 'boolean' ? c.longDockets : d.longDockets,
    groupItemsBy: ['station', 'category', 'none'].includes(c?.groupItemsBy) ? c.groupItemsBy : d.groupItemsBy,
    productFontSize: c?.productFontSize === 'large' ? 'large' : 'medium',
    noteFontSize: c?.noteFontSize === 'large' ? 'large' : 'medium',
    bumpAllButton: typeof c?.bumpAllButton === 'boolean' ? c.bumpAllButton : d.bumpAllButton,
  };
}

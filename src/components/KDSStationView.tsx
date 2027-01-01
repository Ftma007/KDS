import React from 'react';
import { Order, OrderItem, KDSStation, UserRole, MenuItem, PendingBump, KDSConfig, orderLabel, isPackingStationObj, DocketDisplay, DEFAULT_DOCKET_DISPLAY, listedVariations } from '../types';
import { Check, Printer, Search, X, ChevronLeft, ChevronRight, Menu as MenuIcon } from 'lucide-react';
import { formatTime, getDurationMinutes } from '../utils';

// Square-style redesign (client approved). Only the look changed: every rule about what a station
// sees, bumping, packing, undo, recall and reprint is the same as before.

/** Connection details for the thin status line at the top of the screen. */
export interface KDSStatusLine {
  venueName?: string;
  online: boolean;
  backendText: string; // e.g. "Backend live", "Demo"
  printersText: string; // e.g. "Printers 1/1"
  offlineQueue: number;
}

interface KDSStationViewProps {
  station: KDSStation;
  orders: Order[];
  menuItems?: MenuItem[];
  onToggleStock?: (itemId: string, inStock?: boolean, variationId?: string) => void;
  onItemBump: (orderId: string, itemId: string) => void;
  onPackingItemBump?: (orderId: string, itemId: string) => void;
  onOrderComplete: (orderId: string) => void; // for packing station fallback
  onOrderRecall?: (orderId: string) => void;
  onItemRecall?: (orderId: string, itemId: string) => void;
  onReprintDocket?: (orderId: string) => void;
  onManualReprint?: (orderId: string, itemId: string, actingStationId?: string) => void;
  currentUserRole: UserRole;
  allStations: KDSStation[];
  pendingBumps?: PendingBump[];
  onUndoBump?: (pendingBumpId: string) => void;
  config?: KDSConfig;
  onConfigChange?: (newConfig: KDSConfig) => void;
  statusLine?: KDSStatusLine;
  /** Pop-ups shown over the tickets, bottom right (Check this label, printer status). */
  alerts?: React.ReactNode;
  /** Extra menu entries supplied by the app (station switch, venue, admin mode, log out). */
  menuExtras?: React.ReactNode;
  /** Fill the whole window (station app). Otherwise a fixed-height panel inside the console. */
  fullScreen?: boolean;
  /** Venue's docket display settings (alerts, pre-orders, layout, fonts, bump all). */
  display?: DocketDisplay;
  /** Bump (or at Packing & Pass, pack) every remaining unit of an item in one tap. */
  onBumpAll?: (orderId: string, itemId: string, kind: 'item_prep' | 'item_pack', units: number) => void;
}

// Modifier presentation (client request): additions first, removals second, allergies last.
type ModifierKind = 'addition' | 'removal' | 'allergy';

function classifyModifier(mod: string): ModifierKind {
  const upper = mod.toUpperCase();
  if (upper.includes('ALLERGY') || mod.includes('🚨')) return 'allergy';
  if (/^(NO |WITHOUT |REMOVE|HOLD |LIGHT |EASY )/.test(upper)) return 'removal';
  return 'addition'; // EXTRA, ADD, WITH, OAT MILK, etc. — anything not explicitly a removal
}

function sortModifiersForDisplay(mods: string[]): string[] {
  const rank: Record<ModifierKind, number> = { addition: 0, removal: 1, allergy: 2 };
  return [...mods].sort((a, b) => rank[classifyModifier(a)] - rank[classifyModifier(b)]);
}

// Colours from the approved mockup.
const THEMES = {
  dark: { bg: '#000000', strip: '#A3A3A3', bar: '#141414', barLine: '#262626', barText: '#F5F5F5', btn: '#262626', seg: '#262626', segOn: '#4A4A4A', segOnText: '#FFFFFF', segOff: '#BDBDBD', card: '#ECECEC', cardText: '#111111', sub: '#555555', line: '#CFCFCF', panel: '#1C1C1C', panelText: '#F5F5F5', panelSub: '#A3A3A3', panelLine: '#333333' },
  light: { bg: '#E4E4E4', strip: '#555555', bar: '#FFFFFF', barLine: '#D4D4D4', barText: '#111111', btn: '#EFEFEF', seg: '#EFEFEF', segOn: '#FFFFFF', segOnText: '#111111', segOff: '#555555', card: '#FFFFFF', cardText: '#111111', sub: '#555555', line: '#E2E2E2', panel: '#FFFFFF', panelText: '#111111', panelSub: '#666666', panelLine: '#E2E2E2' },
};
const MOD_RED = '#C4111F';
const DONE_GREY = '#6E6E6E';
const TICKET_MIN_WIDTH = 280;
const COLUMN_GAP = 8;

/** "7:16 PM", as in the design (no seconds). */
function shortTime(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? formatTime(iso) : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** Ticket header colour by age: blue, yellow at 5 min, red at 10 min (same timings as before). */
function headerColours(mins: number, firstAlert = 5, secondAlert = 10): [string, string] {
  // Docket colour alerts (Admin, Docket display): amber at the first alert, red (urgent) at the second.
  if (secondAlert > 0 && mins >= secondAlert) return ['#B3141B', '#FFFFFF'];
  if (firstAlert > 0 && mins >= firstAlert) return ['#F2CB61', '#111111'];
  return ['#8CC4EE', '#111111'];
}

export const KDSStationView: React.FC<KDSStationViewProps> = ({
  station,
  orders,
  menuItems = [],
  onToggleStock,
  onItemBump,
  onPackingItemBump,
  onOrderComplete,
  onOrderRecall,
  onItemRecall,
  onReprintDocket,
  onManualReprint,
  currentUserRole,
  allStations,
  pendingBumps = [],
  onUndoBump,
  config,
  onConfigChange,
  statusLine,
  alerts,
  menuExtras,
  fullScreen = false,
  display,
  onBumpAll,
}) => {
  const isPackingStation = isPackingStationObj(station);
  // Admin option per station. Packing & Pass always sees every item and order.
  const showOtherStationItems = isPackingStation || station.showOtherStationItems !== false;
  const isStationLabelPrintingEnabled = station.labelPrintingEnabled ?? false;

  const [kdsTheme, setKdsTheme] = React.useState<'dark' | 'light'>('dark');
  const [showStockModal, setShowStockModal] = React.useState(false);
  const [stockSearchQuery, setStockSearchQuery] = React.useState('');
  const [collapsedEmptyOrders, setCollapsedEmptyOrders] = React.useState<Record<string, boolean>>({});

  // History / Completed Orders State
  const [showHistoryModal, setShowHistoryModal] = React.useState(false);
  const [historyFilter, setHistoryFilter] = React.useState<'15m' | '1h' | 'today' | 'all'>('15m');
  const [historySearchQuery, setHistorySearchQuery] = React.useState('');
  const [feedbackToast, setFeedbackToast] = React.useState<string | null>(null);

  const showToast = (msg: string) => {
    setFeedbackToast(msg);
    setTimeout(() => setFeedbackToast(null), 3000);
  };

  const toggleOrderCollapse = (orderId: string) => {
    setCollapsedEmptyOrders(prev => ({
      ...prev,
      [orderId]: !prev[orderId]
    }));
  };

  // Dynamic real-time ticker to update elapsed time visual warnings on screen
  const [_, setTick] = React.useState(0);
  React.useEffect(() => {
    const interval = setInterval(() => {
      setTick(t => t + 1);
    }, 10000);
    return () => clearInterval(interval);
  }, []);

  // FIX (workflow issue): previously every station's "active" list was
  // governed by the WHOLE order's status, so a production station kept
  // showing a ticket until Packing & Pass finished everything else. Per the
  // client: a production station should clear a ticket from its own active
  // queue once ITS OWN items are done, independent of other stations or
  // Packing & Pass — the order stays fully accessible via this station's own
  // History for Recall/Remake. Packing & Pass's own view is unaffected: its
  // job genuinely is order-level completion, so it keeps the old rule.
  const hasPendingBumpForStation = React.useCallback(
    (order: Order) =>
      pendingBumps.some(pb => {
        if (pb.orderId !== order.id) return false;
        const item = order.items.find(i => i.id === pb.itemId);
        return item?.stationId === station.id;
      }),
    [pendingBumps, station.id]
  );

  const stationHasOutstandingWork = React.useCallback(
    (order: Order) =>
      order.items.some(i => i.stationId === station.id && i.completedQuantity < i.quantity) ||
      hasPendingBumpForStation(order),
    [station.id, hasPendingBumpForStation]
  );

  const disp: DocketDisplay = display || DEFAULT_DOCKET_DISPLAY;
  // Show all active orders across all stations
  const openOrders = orders.filter(order => {
    if (order.status === 'completed') return false;
    if (isPackingStation) return true; // order-level completion still governs Packing & Pass
    const hasAnyItemForStation = order.items.some(i => i.stationId === station.id);
    if (!hasAnyItemForStation) return showOtherStationItems; // nothing routed here: shown faded for context only when the station's option is On
    return stationHasOutstandingWork(order); // clears once this station's own work here is actually done
  });
  // Pre-order delay (Admin, Docket display): a scheduled online order appears this many minutes
  // before its pickup time, plus extra seconds for every docket already on this screen, so a busy
  // screen sees it earlier. Until then it stays off this screen. Its timer starts when it appears.
  const nowMs = Date.now();
  const isWaitingPreorder = (o: Order) => !!(o.scheduled && o.dueAt) && disp.preorderDelayEnabled;
  const onScreenCount = openOrders.filter(o => !isWaitingPreorder(o) || new Date(o.dueAt!).getTime() - disp.preorderMinutes * 60000 <= nowMs).length;
  const preorderShowAt = (o: Order) =>
    new Date(o.dueAt!).getTime() - (disp.preorderMinutes * 60 + disp.preorderSecondsPerDocket * onScreenCount) * 1000;
  const activeOrders = openOrders.filter(o => !isWaitingPreorder(o) || nowMs >= preorderShowAt(o));
  /** When this docket's timer starts: when it was placed, or for a pre-order, when it appeared. */
  const timerStart = (o: Order) => {
    if (!isWaitingPreorder(o)) return o.createdAt;
    const shown = preorderShowAt(o);
    return new Date(Math.max(new Date(o.createdAt).getTime(), Math.min(shown, nowMs))).toISOString();
  };
  const completedOrders = orders.filter(order => order.status === 'completed');

  // History orders relevant to this station (completed orders or active orders with completed/bumped items)
  const stationHistoryOrders = React.useMemo(() => {
    return orders.filter(order => {
      if (order.status === 'completed') return true;
      if (isPackingStation) {
        return order.items.some(i => i.packedQuantity > 0 || i.completedQuantity > 0);
      }
      return order.items.some(i => i.stationId === station.id && i.completedQuantity > 0);
    });
  }, [orders, isPackingStation, station.id]);

  // Filtered completed history
  const filteredHistoryOrders = React.useMemo(() => {
    return stationHistoryOrders.filter(order => {
      const completionTime = order.completedAt || order.createdAt;
      const elapsedMins = getDurationMinutes(completionTime);

      if (historyFilter === '15m' && elapsedMins > 15) return false;
      if (historyFilter === '1h' && elapsedMins > 60) return false;

      if (historySearchQuery.trim()) {
        const q = historySearchQuery.toLowerCase();
        const matchId = order.id.toLowerCase().includes(q) || orderLabel(order).toLowerCase().includes(q);
        const matchCustomer = order.customerName.toLowerCase().includes(q);
        const matchTable = (order.tableNumber || '').toLowerCase().includes(q);
        const matchCombo = (order.comboName || '').toLowerCase().includes(q);
        const matchItem = order.items.some(it => 
          it.name.toLowerCase().includes(q) || 
          (it.modifiers && it.modifiers.some(m => m.toLowerCase().includes(q)))
        );
        if (!matchId && !matchCustomer && !matchTable && !matchCombo && !matchItem) {
          return false;
        }
      }

      return true;
    });
  }, [stationHistoryOrders, historyFilter, historySearchQuery]);

  // Calculate All-Day Aggregate Counts for items pending preparation at this station (or ready to pack)
  const allDayCounts = React.useMemo(() => {
    const counts: Record<string, { id: string; name: string; qty: number }> = {};
    
    activeOrders.forEach(order => {
      order.items.forEach(item => {
        const matchesStation = isPackingStation || item.stationId === station.id;
        
        if (isPackingStation) {
          const readyToPack = item.completedQuantity - item.packedQuantity;
          if (readyToPack > 0) {
            if (!counts[item.menuItemId]) {
              counts[item.menuItemId] = { id: item.menuItemId, name: item.name, qty: 0 };
            }
            counts[item.menuItemId].qty += readyToPack;
          }
        } else if (matchesStation) {
          const remainingQty = item.quantity - item.completedQuantity;
          if (remainingQty > 0) {
            if (!counts[item.menuItemId]) {
              counts[item.menuItemId] = { id: item.menuItemId, name: item.name, qty: 0 };
            }
            counts[item.menuItemId].qty += remainingQty;
          }
        }
      });
    });
    
    return Object.values(counts).sort((a, b) => b.qty - a.qty);
  }, [activeOrders, station.id, isPackingStation]);

  // ---------- Screen state for the new layout ----------
  const [showAllDay, setShowAllDay] = React.useState(false);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const t = THEMES[kdsTheme];

  // Completed view replaces the old History pop-up (same filters, search and actions).
  const view: 'open' | 'completed' = showHistoryModal ? 'completed' : 'open';
  const openCompleted = () => setShowHistoryModal(true);
  const openTickets = () => setShowHistoryModal(false);

  // Paging, like Square: tickets flow down columns; the arrows move one screen width.
  const pagerRef = React.useRef<HTMLDivElement>(null);
  const [cols, setCols] = React.useState(4);
  const [pageWidth, setPageWidth] = React.useState(0);
  const [page, setPage] = React.useState(0);
  const [pageCount, setPageCount] = React.useState(1);
  const [tallTickets, setTallTickets] = React.useState<string>('');
  React.useLayoutEffect(() => {
    const el = pagerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      // Number of dockets across the screen (Admin, Docket display), else as many as fit.
      const n = disp.docketsPerScreen > 0 ? disp.docketsPerScreen : Math.max(1, Math.floor((w + COLUMN_GAP) / (TICKET_MIN_WIDTH + COLUMN_GAP)));
      setCols(n);
      setPageWidth(w);
      const pages = Math.max(1, Math.round((el.scrollWidth + COLUMN_GAP) / (w + COLUMN_GAP)));
      setPageCount(pages);
      setPage((p) => Math.min(p, pages - 1));
      // A ticket taller than the screen continues in the next column (otherwise it would be cut off).
      const tall = (Array.from(el.querySelectorAll('[data-ticket]')) as HTMLElement[])
        .filter((n) => n.scrollHeight > el.clientHeight - 4)
        .map((n) => n.dataset.ticket)
        .join(',');
      setTallTickets((prev) => (prev === tall ? prev : tall));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const inner = el.firstElementChild;
    if (inner) ro.observe(inner);
    return () => ro.disconnect();
  });
  React.useEffect(() => {
    const el = pagerRef.current;
    if (el) el.scrollLeft = page * (pageWidth + COLUMN_GAP);
  }, [page, pageWidth, cols]);

  const pendingFor = (item: OrderItem, kind: 'item_prep' | 'item_pack') =>
    pendingBumps.find(pb => pb.itemId === item.id && pb.bumpType === kind);

  const undoButton = (pb: PendingBump) => (
    <button
      key={pb.id}
      type="button"
      id={`btn-undo-bump-${pb.id}`}
      onClick={() => { onUndoBump?.(pb.id); showToast('Bump cancelled'); }}
      className="min-h-9 py-1 px-3 rounded-md text-xs font-extrabold leading-tight text-center cursor-pointer active:scale-95 transition-transform"
      style={{ background: '#F2CB61', color: '#111111' }}
    >
      Undo ({pb.secondsRemaining}s)
    </button>
  );

  const pill = (text: string, bg: string, fg: string, id?: string) => (
    <span id={id} className="text-[11px] font-bold px-[7px] py-[2px] rounded-full whitespace-nowrap" style={{ background: bg, color: fg }}>{text}</span>
  );

  const stationNameOf = (stationId: string) => allStations.find(s => s.id === stationId)?.name || 'Kitchen Station';

  // Packing & Pass: an item made by several stations is one item, so it shows once (client).
  // Its progress is the slowest part's, and packing it confirms every part (as on the server).
  const onePerSharedItem = (items: OrderItem[]): OrderItem[] => {
    const out: OrderItem[] = [];
    const seen = new Map<string, number>();
    for (const it of items) {
      if (!it.splitGroup) { out.push(it); continue; }
      const at = seen.get(it.splitGroup);
      if (at === undefined) {
        seen.set(it.splitGroup, out.length);
        out.push({ ...it, sharedStationIds: [it.stationId] });
      } else {
        const m = out[at];
        out[at] = {
          ...m,
          completedQuantity: Math.min(m.completedQuantity, it.completedQuantity),
          packedQuantity: Math.min(m.packedQuantity, it.packedQuantity),
          status: m.status === 'recalled' || it.status === 'recalled' ? 'recalled' : m.status,
          sharedStationIds: [...(m.sharedStationIds || []), it.stationId],
        };
      }
    }
    return out;
  };

  // Kitchen station showing other stations' items: an item shared with other stations is one item,
  // shown once, as this station's (client: "one unique item on all screens, it shouldn't double
  // up"). Items made elsewhere also show once, even when several other stations share them.
  const oneOfEachItemHere = (items: OrderItem[]): OrderItem[] => {
    const mine = new Set(items.filter(i => i.stationId === station.id && i.splitGroup).map(i => i.splitGroup));
    return onePerSharedItem(items.filter(i => i.stationId === station.id || !(i.splitGroup && mine.has(i.splitGroup))));
  };

  // One item row: quantity, name, modifiers in red, and the action or status on the right.
  const bigProduct = disp.productFontSize === 'large';
  const renderItem = (order: Order, item: OrderItem) => {
    const isMyStationItem = item.stationId === station.id;
    const isPrepCompleted = item.completedQuantity >= item.quantity;
    const isPackedCompleted = item.packedQuantity >= item.quantity;
    const isRecalled = item.status === 'recalled';
    const readyToPackQty = item.completedQuantity - item.packedQuantity;
    let done = false;
    let right: React.ReactNode = null;

    if (!isPackingStation) {
      if (isMyStationItem) {
        const pb = pendingFor(item, 'item_prep');
        const bump = !isPrepCompleted ? (
          <button
            type="button"
            id={`btn-bump-${order.id}-${item.id}`}
            onClick={() => onItemBump(order.id, item.id)}
            className="min-h-9 py-1 px-3 rounded-md text-xs font-extrabold leading-tight text-center cursor-pointer active:scale-95 transition-transform"
            style={{ background: '#1F8A4C', color: '#FFFFFF' }}
          >
            {item.quantity > 1 ? `Bump one · ${item.completedQuantity} of ${item.quantity} done` : 'Bump'}
          </button>
        ) : null;
        done = isPrepCompleted && !pb;
        const left = item.quantity - item.completedQuantity;
        // Bump all (Admin, Docket display): every remaining unit of this item in one tap.
        const all = disp.bumpAllButton && onBumpAll && left > 1 ? (
          <button
            type="button"
            id={`btn-bump-all-${order.id}-${item.id}`}
            onClick={() => onBumpAll(order.id, item.id, 'item_prep', left)}
            className="min-h-9 py-1 px-3 rounded-md text-xs font-extrabold leading-tight text-center cursor-pointer active:scale-95 transition-transform"
            style={{ background: '#14633A', color: '#FFFFFF' }}
          >
            {`Bump all ${left}`}
          </button>
        ) : null;
        // Bump stays on top and Undo sits under it, so repeated taps on Bump never hit Undo (client request).
        right = <>{bump}{all}{pb && undoButton(pb)}</>;
      } else {
        done = isPrepCompleted;
        right = isPrepCompleted ? null : pill(`Cooking ${item.completedQuantity}/${item.quantity}`, '#E0E0E0', '#444444');
      }
    } else {
      const pb = pendingFor(item, 'item_pack');
      const pack = readyToPackQty > 0 ? (
        <button
          type="button"
          id={`btn-pack-bump-${order.id}-${item.id}`}
          onClick={() => onPackingItemBump?.(order.id, item.id)}
          className="min-h-9 py-1 px-3 rounded-md text-xs font-extrabold leading-tight text-center cursor-pointer active:scale-95 transition-transform"
          style={{ background: '#2456C9', color: '#FFFFFF' }}
        >
          {item.quantity > 1 ? `Pack one · ${item.packedQuantity} of ${item.quantity} done` : 'Pack item'}
        </button>
      ) : null;
      done = isPackedCompleted && !pb;
      const packAll = disp.bumpAllButton && onBumpAll && readyToPackQty > 1 ? (
        <button
          type="button"
          id={`btn-pack-all-${order.id}-${item.id}`}
          onClick={() => onBumpAll(order.id, item.id, 'item_pack', readyToPackQty)}
          className="min-h-9 py-1 px-3 rounded-md text-xs font-extrabold leading-tight text-center cursor-pointer active:scale-95 transition-transform"
          style={{ background: '#173E96', color: '#FFFFFF' }}
        >
          {`Pack all ${readyToPackQty}`}
        </button>
      ) : null;
      right = (
        <>
          {pack}
          {packAll}
          {pb && undoButton(pb)}
          {!pb && !pack && !isPackedCompleted && pill(`Cooking ${item.completedQuantity}/${item.quantity}`, '#FBE7B5', '#5C4100')}
        </>
      );
    }

    const grey = done || (!isPackingStation && !isMyStationItem);
    return (
      <div key={item.id} className="flex items-start gap-2.5 px-2.5 py-[5px] min-h-[34px]" style={{ breakInside: 'avoid', color: grey ? DONE_GREY : t.cardText }}>
        <span className={`${bigProduct ? 'w-[24px] text-[19px] leading-7' : 'w-[18px] text-[15px] leading-6'} font-bold shrink-0`}>{item.quantity}</span>
        <span className={`flex-1 min-w-[42%] ${bigProduct ? 'leading-7' : 'leading-6'}`}>
          <span className={`block ${bigProduct ? 'text-[19px]' : 'text-[15px]'} font-semibold break-words`}>{item.name}</span>
          {isPackingStation && item.sharedStationIds && item.sharedStationIds.length > 1 && (
            <span className="block text-[11px] leading-4" style={{ color: DONE_GREY }} data-shared-item>
              Made by {item.sharedStationIds.map(stationNameOf).join(' and ')}
            </span>
          )}
          {item.modifiers && item.modifiers.length > 0 && sortModifiersForDisplay(item.modifiers).map((mod, i) => (
            <span
              key={i}
              className={`block ${disp.noteFontSize === 'large' ? 'text-[17px] leading-6' : 'text-sm leading-5'} break-words ${classifyModifier(mod) === 'allergy' ? 'font-extrabold uppercase' : ''}`}
              style={{ color: grey ? DONE_GREY : MOD_RED }}
            >
              {mod}
            </span>
          ))}
        </span>
        <span className="flex items-center gap-1.5 shrink max-w-[56%] flex-wrap justify-end">
          {isRecalled && !isPrepCompleted && pill('Recalled', '#FAD4D6', '#8A0F15')}
          <span className="flex flex-col items-stretch gap-1.5 empty:hidden">{right}</span>
          {done && <Check className="h-4 w-4 mt-1" style={{ color: DONE_GREY }} strokeWidth={2.6} aria-label="Done" />}
        </span>
      </div>
    );
  };

  // Group products by (Admin, Docket display): station (as approved), category, or none.
  const categoryOf = (item: OrderItem) => menuItems.find(m => m.id === item.menuItemId)?.category || 'Other';
  const renderSections = (order: Order, items: OrderItem[]) => {
    if (disp.groupItemsBy === 'none') {
      return items.length ? (
        <div style={{ borderTop: `1px solid ${t.line}` }} className="pt-1">{items.map((item) => renderItem(order, item))}</div>
      ) : null;
    }
    if (disp.groupItemsBy === 'category') {
      const byCat = new Map<string, OrderItem[]>();
      items.forEach((item) => { const c = categoryOf(item); if (!byCat.has(c)) byCat.set(c, []); byCat.get(c)!.push(item); });
      return Array.from(byCat.entries()).map(([cat, groupItems]) => (
        <div key={cat} data-category-group={cat}>
          <div className="flex justify-between items-center px-2.5 pt-[7px] pb-[3px]" style={{ borderTop: `1px solid ${t.line}` }}>
            <span className="text-sm font-bold" style={{ color: t.cardText }}>{cat}</span>
            {pill(`${groupItems.length} ${groupItems.length === 1 ? 'item' : 'items'}`, '#E0E0E0', '#333333')}
          </div>
          {groupItems.map((item) => renderItem(order, item))}
        </div>
      ));
    }
    return renderStationSections(order, items);
  };

  // A group of items under its station name ("This station" / "Other station", or item count at Packing & Pass).
  const renderStationSections = (order: Order, items: OrderItem[]) => {
    const groupMap = new Map<string, OrderItem[]>();
    items.forEach((item) => {
      if (!groupMap.has(item.stationId)) groupMap.set(item.stationId, []);
      groupMap.get(item.stationId)!.push(item);
    });
    const ids: string[] = [];
    allStations.forEach((st) => { if (groupMap.has(st.id)) ids.push(st.id); });
    groupMap.forEach((_v, id) => { if (!ids.includes(id)) ids.push(id); });
    ids.sort((a, b) => (a === station.id ? -1 : b === station.id ? 1 : 0)); // this station first
    return ids.map((id) => {
      const groupItems = groupMap.get(id)!;
      const isCurrent = id === station.id;
      const other = !isPackingStation && !isCurrent;
      return (
        <div key={id}>
          <div className="flex justify-between items-center px-2.5 pt-[7px] pb-[3px]" style={{ borderTop: `1px solid ${t.line}` }}>
            <span className="text-sm font-bold" style={{ color: other ? DONE_GREY : t.cardText }}>{stationNameOf(id)}</span>
            {isPackingStation
              ? pill(`${groupItems.length} ${groupItems.length === 1 ? 'item' : 'items'}`, '#E0E0E0', '#333333')
              : isCurrent
              ? pill('This station', '#111111', '#FFFFFF')
              : pill('Other station', '#DADADA', '#555555')}
          </div>
          {groupItems.map((item) => renderItem(order, item))}
        </div>
      );
    });
  };

  const comboStrip = (key: string, name: string, comboItems: OrderItem[]) => {
    const total = comboItems.reduce((n, i) => n + i.quantity, 0);
    const done = comboItems.reduce((n, i) => n + Math.min(i.completedQuantity, i.quantity), 0);
    return (
      <div key={`strip-${key}`} className="mx-2 mb-1 mt-1 px-2 py-1.5 rounded text-xs font-bold flex justify-between gap-2" style={{ background: '#FBE7B5', color: '#3d2c00' }}>
        <span>Combo: 1x {name}</span>
        <span>{done >= total ? 'All done' : `${done}/${total} done`}</span>
      </div>
    );
  };

  const renderTicket = (order: Order, index = 0) => {
    const elapsedMins = getDurationMinutes(timerStart(order));
    const [hbg, hfg] = headerColours(elapsedMins, disp.docketAlert1Minutes, disp.docketAlert2Minutes);
    const visibleItems = isPackingStation
      ? onePerSharedItem(order.items)
      : showOtherStationItems ? oneOfEachItemHere(order.items) : order.items.filter(i => i.stationId === station.id);

    // Combos inside a mixed order: each combo gets its strip with its own progress.
    const comboCards: { key: string; name: string; items: OrderItem[] }[] = [];
    if (!order.comboName) {
      const byGroup = new Map<string, { key: string; name: string; items: OrderItem[] }>();
      visibleItems.forEach((it) => {
        if (!it.comboGroup || !it.comboName) return;
        let g = byGroup.get(it.comboGroup);
        if (!g) { g = { key: it.comboGroup, name: it.comboName, items: [] }; byGroup.set(it.comboGroup, g); comboCards.push(g); }
        g.items.push(it);
      });
    }
    const looseItems = comboCards.length ? visibleItems.filter((it) => !(it.comboGroup && it.comboName)) : visibleItems;

    const hasMyStationItems = isPackingStation || order.items.some(i => i.stationId === station.id);
    const isFadedEmpty = !hasMyStationItems && config?.fadeEmptyStationOrders !== false;
    // Faded orders open compact (as in the design); "Show items" expands them as before.
    const isExpanded = Boolean(isFadedEmpty && collapsedEmptyOrders[order.id]);
    const isCompact = isFadedEmpty && !isExpanded;
    const otherStationNames = [...new Set(order.items.map(i => stationNameOf(i.stationId)))].join(', ');
    const orderPending = pendingBumps.filter(pb => pb.orderId === order.id && !order.items.some(i => i.id === pb.itemId && (i.stationId === station.id || isPackingStation)));

    return (
      <div
        key={order.id}
        id={`kds-ticket-${order.id}`}
        data-ticket={order.id}
        className="rounded-md overflow-hidden mb-2"
        style={{
          breakInside: tallTickets.split(',').includes(order.id) ? 'auto' : 'avoid',
          // Long dockets (Admin, Docket display): one docket per column, using the full height.
          ...(disp.longDockets && index > 0 ? { breakBefore: 'column' as const } : {}),
          background: t.card, color: t.cardText, opacity: isFadedEmpty ? 0.72 : 1,
        }}
      >
        <div className="px-2.5 pt-2 pb-[7px]" style={{ background: hbg, color: hfg }}>
          <div className="flex justify-between items-baseline gap-2">
            <span className="text-[19px] font-extrabold leading-tight">{orderLabel(order)}</span>
            <span className="text-sm font-bold text-right break-words min-w-0">{order.customerName}</span>
          </div>
          <div className="flex justify-between text-xs font-medium mt-0.5 gap-2">
            <span>{elapsedMins}m · {shortTime(order.createdAt)}{order.scheduled && order.dueAt ? ` · Pickup ${shortTime(order.dueAt)}` : ''}</span>
            <span>{order.source}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 px-2.5 py-1.5 text-[13px] font-semibold" style={{ color: t.sub }}>
          <span className="flex-1 h-px" style={{ background: t.line }} />
          {order.tableNumber || 'Takeaway'}
          <span className="flex-1 h-px" style={{ background: t.line }} />
        </div>

        {order.notes && (
          <div className={`px-2.5 pt-0.5 pb-1.5 font-bold ${disp.noteFontSize === 'large' ? 'text-[17px] leading-6' : 'text-[13px]'}`} style={{ color: '#B3141B' }}>Note: {order.notes}</div>
        )}

        {!hasMyStationItems && (
          <div className="px-2.5 pt-1 pb-2.5 text-[13px] flex items-start justify-between gap-2" style={{ color: t.sub }}>
            <span>Nothing for {station.name}. {onePerSharedItem(order.items).length} {onePerSharedItem(order.items).length === 1 ? 'item' : 'items'} at {otherStationNames}.</span>
            {isFadedEmpty && showOtherStationItems && (
              <button type="button" onClick={() => toggleOrderCollapse(order.id)} className="text-xs font-semibold underline shrink-0 cursor-pointer">
                {isCompact ? 'Show items' : 'Compact'}
              </button>
            )}
          </div>
        )}

        {!isCompact && (
          <>
            {order.comboName ? (
              <>
                {comboStrip(order.id, order.comboName, visibleItems)}
                {renderSections(order, visibleItems)}
              </>
            ) : (
              <>
                {comboCards.map((g) => (
                  <React.Fragment key={g.key}>
                    {comboStrip(g.key, g.name, g.items)}
                    {renderSections(order, g.items)}
                  </React.Fragment>
                ))}
                {renderSections(order, looseItems)}
              </>
            )}
          </>
        )}

        {orderPending.length > 0 && (
          <div className="flex justify-end gap-1.5 px-2.5 py-2" style={{ borderTop: `1px solid ${t.line}` }}>
            {orderPending.map(undoButton)}
          </div>
        )}

        {isPackingStation && isStationLabelPrintingEnabled && (
          <div className="flex justify-center" style={{ borderTop: `1px solid ${t.line}` }}>
            <button
              type="button"
              id={`btn-ticket-reprint-docket-${order.id}`}
              aria-label="Reprint docket"
              onClick={() => { onReprintDocket?.(order.id); showToast(`Docket ${orderLabel(order)} sent to the printer`); }}
              className="h-9 px-4 flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
              style={{ color: t.sub }}
            >
              <Printer className="h-4 w-4" /> Reprint docket
            </button>
          </div>
        )}
      </div>
    );
  };

  // ---------- Completed view (was the History pop-up) ----------
  const historyFilters: { key: '15m' | '1h' | 'today' | 'all'; label: string }[] = [
    { key: '15m', label: 'Last 15 mins' },
    { key: '1h', label: 'Last 1 hour' },
    { key: 'today', label: 'Today' },
    { key: 'all', label: `All (${stationHistoryOrders.length})` },
  ];

  const renderCompleted = () => (
    <div className="flex-1 min-h-0 overflow-y-auto p-3" style={{ color: t.panelText }} id="kds-completed-view">
      <div className="flex flex-wrap gap-2 items-center mb-3">
        {historyFilters.map((f) => (
          <button
            key={f.key}
            type="button"
            id={`btn-history-filter-${f.key}`}
            onClick={() => setHistoryFilter(f.key)}
            className="h-10 px-4 rounded-lg text-[13px] font-semibold cursor-pointer"
            style={historyFilter === f.key ? { background: t.segOn, color: t.segOnText } : { background: t.btn, color: t.barText }}
          >
            {f.label}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 h-10 px-3 rounded-lg w-full sm:w-[300px]" style={{ background: t.card, color: t.cardText }}>
          <Search className="h-4 w-4 shrink-0" />
          <span className="sr-only">Search completed orders</span>
          <input
            type="text"
            placeholder="Search order, name, table or item"
            value={historySearchQuery}
            onChange={e => setHistorySearchQuery(e.target.value)}
            className="bg-transparent border-0 outline-none text-[13px] flex-1 min-w-0"
            style={{ color: t.cardText }}
          />
          {historySearchQuery && (
            <button type="button" onClick={() => setHistorySearchQuery('')} aria-label="Clear search" className="cursor-pointer"><X className="h-4 w-4" /></button>
          )}
        </label>
      </div>

      {filteredHistoryOrders.length === 0 ? (
        <div className="text-[15px] px-2 py-10" style={{ color: t.strip }}>
          No completed orders or items in this time range. Try a wider range or clear the search.
        </div>
      ) : (
        <div className="grid gap-2 items-start" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${TICKET_MIN_WIDTH}px, 1fr))` }}>
          {filteredHistoryOrders.map(order => {
            const completedAgoMins = getDurationMinutes(order.completedAt || order.createdAt);
            return (
              <div key={order.id} className="rounded-md overflow-hidden" style={{ background: t.card, color: t.cardText }} id={`history-order-${order.id}`}>
                <div className="px-2.5 py-2" style={{ background: '#D6D6D6', color: '#111111' }}>
                  <div className="flex justify-between gap-2">
                    <span className="text-[17px] font-extrabold">{orderLabel(order)}</span>
                    <span className="text-[13px] font-bold text-right">{order.customerName}</span>
                  </div>
                  <div className="text-xs mt-0.5 flex justify-between gap-2">
                    <span>{order.status === 'completed' ? `Completed ${shortTime(order.completedAt || order.createdAt)} (${completedAgoMins}m ago)` : `Started ${shortTime(order.createdAt)}`}</span>
                    <span className="font-semibold">{order.status === 'completed' ? 'Order completed' : 'In progress'}</span>
                  </div>
                  <div className="text-xs mt-0.5" style={{ color: '#333' }}>
                    {[order.tableNumber || 'Takeaway', order.type, order.comboName ? `Combo: ${order.comboName}` : ''].filter(Boolean).join(' · ')}
                  </div>
                </div>
                {order.items.map(item => {
                  const isOwnStationItem = item.stationId === station.id;
                  const canRecallThisItem = isPackingStation || isOwnStationItem;
                  const itemStationName = allStations.find(s => s.id === item.stationId)?.name;
                  return (
                    <div key={item.id} className="flex items-center gap-2 px-2.5 py-1.5 text-sm" style={{ borderTop: `1px solid ${t.line}` }}>
                      <span className="font-bold w-5 shrink-0">{item.quantity}</span>
                      <span className="flex-1 min-w-0">
                        <span className="font-semibold block break-words">
                          {item.name}
                          {item.status === 'recalled' && <span className="ml-1.5 align-middle">{pill('Recalled', '#FAD4D6', '#8A0F15')}</span>}
                        </span>
                        {item.modifiers && item.modifiers.length > 0 && (
                          <span className="block text-xs" style={{ color: MOD_RED }}>{item.modifiers.join(', ')}</span>
                        )}
                        <span className="block text-[11px]" style={{ color: t.sub }}>{itemStationName || 'Kitchen'}{isOwnStationItem && !isPackingStation ? ' · this station' : ''}</span>
                      </span>
                      {isStationLabelPrintingEnabled && (isPackingStation || isOwnStationItem) && (
                        <button
                          type="button"
                          id={`btn-reprint-label-${order.id}-${item.id}`}
                          onClick={() => { onManualReprint?.(order.id, item.id, station.id); showToast(`Reprinted label for ${item.name}`); }}
                          title="Reprint item label without recall"
                          className="h-8 px-2.5 rounded-md text-xs font-semibold cursor-pointer shrink-0"
                          style={{ border: `1px solid ${t.line}`, color: t.cardText }}
                        >
                          Label
                        </button>
                      )}
                      {canRecallThisItem ? (
                        <button
                          type="button"
                          id={`btn-recall-item-${order.id}-${item.id}`}
                          onClick={() => {
                            onItemRecall?.(order.id, item.id);
                            showToast(`Recalled ${item.name} to ${itemStationName || 'its station'}`);
                            openTickets();
                          }}
                          title={`Recall ${item.name} for remake`}
                          className="h-8 px-2.5 rounded-md text-xs font-bold cursor-pointer shrink-0"
                          style={{ background: '#111111', color: '#FFFFFF' }}
                        >
                          Recall
                        </button>
                      ) : (
                        <span className="text-[11px] font-semibold shrink-0" style={{ color: t.sub }} title={`Routed to ${itemStationName || 'another station'}. Recall it there or at Packing & Pass.`}>
                          {itemStationName ? `${itemStationName.replace(' Station', '')} only` : 'Other station'}
                        </span>
                      )}
                    </div>
                  );
                })}
                {order.notes && (
                  <div className="px-2.5 py-1.5 text-xs font-bold" style={{ borderTop: `1px solid ${t.line}`, color: '#B3141B' }}>Note: {order.notes}</div>
                )}
                <div className="px-2.5 py-2 flex gap-1.5 flex-wrap" style={{ borderTop: `1px solid ${t.line}` }}>
                  {isPackingStation ? (
                    <>
                      <button
                        type="button"
                        id={`btn-recall-order-${order.id}`}
                        onClick={() => {
                          onOrderRecall?.(order.id);
                          showToast(`Order ${orderLabel(order)} recalled to the kitchen`);
                          openTickets();
                        }}
                        className="h-9 px-2.5 rounded-md text-xs font-bold cursor-pointer"
                        style={{ background: '#B3141B', color: '#FFFFFF' }}
                      >
                        Recall entire order
                      </button>
                      {isStationLabelPrintingEnabled && (
                        <button
                          type="button"
                          id={`btn-reprint-docket-${order.id}`}
                          onClick={() => { onReprintDocket?.(order.id); showToast(`Docket ${orderLabel(order)} sent to the ${station.name} printer`); }}
                          className="h-9 px-2.5 rounded-md text-xs font-semibold cursor-pointer"
                          style={{ border: `1px solid ${t.line}`, color: t.cardText }}
                        >
                          Reprint docket
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-xs" style={{ color: t.sub }}>Whole-order recall is done at Packing &amp; Pass</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-xs mt-3" style={{ color: t.strip }}>Showing {filteredHistoryOrders.length} of {stationHistoryOrders.length} orders ({completedOrders.length} completed)</p>
    </div>
  );

  // ---------- Layout ----------
  const drawerButton = (id: string, label: string, onClick: () => void, value?: string) => (
    <button
      type="button"
      id={id}
      onClick={onClick}
      className="w-full h-12 px-3 rounded-lg flex items-center justify-between text-[15px] font-semibold cursor-pointer text-left"
      style={{ color: t.panelText }}
    >
      <span>{label}</span>
      {value && <span className="text-[13px] font-medium" style={{ color: t.panelSub }}>{value}</span>}
    </button>
  );

  return (
    <div
      className={`relative overflow-hidden flex flex-col font-[family-name:var(--font-ui)] ${fullScreen ? 'h-screen' : 'h-[780px] rounded-xl'}`}
      style={{ background: t.bg }}
      id="kds-station-screen"
      data-theme={kdsTheme}
    >
      {/* Thin status line */}
      <div className="h-[30px] shrink-0 flex items-center justify-between gap-3 px-3.5 text-xs font-medium" style={{ color: t.strip }} id="kds-status-line">
        <span className="truncate">{station.name}{statusLine?.venueName ? ` · ${statusLine.venueName}` : ''}</span>
        {statusLine && (
          <span className="flex items-center gap-4 shrink-0">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ background: statusLine.online ? '#22a35a' : '#B3141B' }} />
              {statusLine.online ? 'Online' : 'Offline'}
            </span>
            <span className="hidden sm:inline">{statusLine.backendText}</span>
            <span className="hidden sm:inline">{statusLine.printersText}</span>
            <span className="hidden md:inline">Offline queue {statusLine.offlineQueue}</span>
          </span>
        )}
      </div>

      {/* Top bar */}
      <div className="h-14 shrink-0 flex items-center gap-2 px-2.5" style={{ background: t.bar, borderBottom: `1px solid ${t.barLine}` }}>
        <button
          type="button"
          id="btn-kds-menu"
          aria-label="Menu"
          onClick={() => setDrawerOpen(true)}
          className="w-11 h-11 rounded-lg flex items-center justify-center cursor-pointer shrink-0"
          style={{ background: t.btn, color: t.barText }}
        >
          <MenuIcon className="h-5 w-5" strokeWidth={2.2} />
        </button>
        <button
          type="button"
          id="btn-kds-all-day"
          onClick={() => setShowAllDay(v => !v)}
          className="h-11 px-3.5 rounded-lg text-sm font-semibold cursor-pointer shrink-0"
          style={showAllDay ? (kdsTheme === 'dark' ? { background: t.segOn, color: t.segOnText } : { background: '#111111', color: '#FFFFFF' }) : { background: t.btn, color: t.barText }}
        >
          All day
        </button>
        <div className="flex-1 flex justify-center min-w-0">
          <div className="flex rounded-lg p-[3px]" style={{ background: t.seg }}>
            <button
              type="button"
              id="btn-kds-history"
              onClick={openCompleted}
              className="h-[38px] w-[110px] sm:w-[170px] rounded-md text-sm font-semibold cursor-pointer"
              style={view === 'completed' ? { background: t.segOn, color: t.segOnText } : { background: 'transparent', color: t.segOff }}
            >
              Completed
            </button>
            <button
              type="button"
              id="btn-kds-open"
              onClick={openTickets}
              className="h-[38px] w-[110px] sm:w-[170px] rounded-md text-sm font-semibold cursor-pointer"
              style={view === 'open' ? { background: t.segOn, color: t.segOnText } : { background: 'transparent', color: t.segOff }}
            >
              {activeOrders.length} open
            </button>
          </div>
        </div>
        <div className="flex items-center gap-1 rounded-lg p-[3px] shrink-0" style={{ background: t.btn }}>
          <button type="button" id="btn-kds-page-prev" aria-label="Previous page" disabled={page === 0 || view !== 'open'} onClick={() => setPage(p => Math.max(0, p - 1))} className="w-10 h-[38px] flex items-center justify-center cursor-pointer disabled:opacity-40" style={{ color: t.barText }}>
            <ChevronLeft className="h-4 w-4" strokeWidth={2.4} />
          </button>
          <span className="min-w-[28px] text-center text-sm font-semibold" style={{ color: t.barText }} id="kds-page-number">{page + 1}</span>
          <button type="button" id="btn-kds-page-next" aria-label="Next page" disabled={page >= pageCount - 1 || view !== 'open'} onClick={() => setPage(p => Math.min(pageCount - 1, p + 1))} className="w-10 h-[38px] flex items-center justify-center cursor-pointer disabled:opacity-40" style={{ color: t.barText }}>
            <ChevronRight className="h-4 w-4" strokeWidth={2.4} />
          </button>
        </div>
      </div>

      {view === 'completed' ? renderCompleted() : (
        <div className="flex-1 min-h-0 flex">
          <div className="flex-1 min-w-0 p-2 flex">
            <div ref={pagerRef} className="flex-1 min-w-0 overflow-hidden" id="kds-ticket-pages">
              <div className="h-full" style={{ columnCount: cols, columnGap: COLUMN_GAP, columnFill: 'auto' }}>
                {activeOrders.map(renderTicket)}
                {activeOrders.length === 0 && (
                  <div className="text-[15px] p-8" style={{ color: t.strip, columnSpan: 'all' }}>
                    No open tickets. New orders from Square show up here straight away.
                  </div>
                )}
              </div>
            </div>
          </div>
          {showAllDay && (
            <div className="w-[280px] shrink-0 p-4 overflow-y-auto" style={{ background: t.panel, color: t.panelText, borderLeft: `1px solid ${t.panelLine}` }} id="all-day-counts-panel">
              <div className="flex justify-between items-center">
                <span className="text-[17px] font-extrabold">All day</span>
                <button type="button" aria-label="Close all day" onClick={() => setShowAllDay(false)} className="w-9 h-9 flex items-center justify-center cursor-pointer" style={{ color: t.panelText }}>
                  <X className="h-[18px] w-[18px]" strokeWidth={2.4} />
                </button>
              </div>
              <div className="text-xs mt-0.5 mb-3" style={{ color: t.panelSub }}>
                {isPackingStation ? 'Ready to pack at Packing & Pass' : `Still to make at ${station.name}`}
              </div>
              {allDayCounts.length === 0 ? (
                <div className="text-sm" style={{ color: t.panelSub }}>Nothing waiting.</div>
              ) : allDayCounts.map((a) => (
                <div key={a.id} className="flex gap-3 py-[9px] text-[15px]" style={{ borderBottom: `1px solid ${t.panelLine}` }}>
                  <span className="font-extrabold w-7 shrink-0">{a.qty}</span>
                  <span className="font-semibold">{a.name}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Toast */}
      {feedbackToast && (
        <div className="absolute left-1/2 top-24 -translate-x-1/2 z-40 rounded-[10px] px-[18px] py-3 text-sm font-semibold shadow-lg" style={{ background: '#1F1F1F', color: '#FFFFFF' }}>
          {feedbackToast}
        </div>
      )}

      {/* Pop-ups from the app (Check this label, printer status) */}
      {alerts && <div className="absolute right-4 bottom-4 z-30 w-[340px] max-w-[calc(100%-2rem)] space-y-2">{alerts}</div>}

      {/* Menu */}
      {drawerOpen && (
        <div className="absolute inset-0 z-40 flex" id="kds-menu-drawer">
          <div className="w-[300px] max-w-[85%] h-full overflow-y-auto p-3 flex flex-col gap-1" style={{ background: t.panel, color: t.panelText }}>
            <div className="flex items-center justify-between px-2 pb-2">
              <span className="text-[17px] font-extrabold">{station.name}</span>
              <button type="button" aria-label="Close menu" id="btn-kds-menu-close" onClick={() => setDrawerOpen(false)} className="w-9 h-9 flex items-center justify-center cursor-pointer" style={{ color: t.panelText }}>
                <X className="h-[18px] w-[18px]" strokeWidth={2.4} />
              </button>
            </div>
            {drawerButton('btn-kds-menu-all-day', 'All day', () => { setShowAllDay(true); setDrawerOpen(false); })}
            {drawerButton('btn-kds-quick-stock', 'Out of stock', () => { setShowStockModal(true); setDrawerOpen(false); })}
            {config && onConfigChange && drawerButton(
              'btn-toggle-fade-empty',
              'Orders with nothing for this station',
              () => {
                const currentVal = config.fadeEmptyStationOrders ?? true;
                onConfigChange({ ...config, fadeEmptyStationOrders: !currentVal });
                showToast(currentVal ? 'Orders with nothing for this station: full' : 'Orders with nothing for this station: faded');
              },
              config.fadeEmptyStationOrders !== false ? 'Faded' : 'Full'
            )}
            {drawerButton('btn-toggle-kds-theme', 'Appearance', () => setKdsTheme(th => th === 'dark' ? 'light' : 'dark'), kdsTheme === 'dark' ? 'Dark' : 'Light')}
            {menuExtras && (
              <div className="mt-auto pt-3 flex flex-col gap-1" style={{ borderTop: `1px solid ${t.panelLine}` }} onClick={() => setDrawerOpen(false)}>
                {menuExtras}
              </div>
            )}
          </div>
          <button type="button" aria-label="Close menu" className="flex-1 h-full cursor-default" style={{ background: 'rgba(0,0,0,.45)' }} onClick={() => setDrawerOpen(false)} />
        </div>
      )}

      {/* Out of stock */}
      {showStockModal && (
        <div className="absolute inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,.55)' }} id="kds-stock-modal">
          <div className="w-[540px] max-w-full rounded-xl p-[18px] max-h-full flex flex-col" style={{ background: t.panel, color: t.panelText }}>
            <div className="flex justify-between items-center">
              <span className="text-lg font-extrabold">Out of stock</span>
              <button type="button" aria-label="Close" id="btn-close-stock-modal" onClick={() => setShowStockModal(false)} className="w-10 h-10 flex items-center justify-center cursor-pointer" style={{ color: t.panelText }}>
                <X className="h-[18px] w-[18px]" strokeWidth={2.4} />
              </button>
            </div>
            <p className="text-xs mt-0.5" style={{ color: t.panelSub }}>Mark items out of stock from the kitchen screen. Out-of-stock items show greyed out.</p>
            <label className="flex items-center gap-2 h-[42px] px-3 my-2.5 rounded-lg" style={{ border: `1px solid ${t.panelLine}` }}>
              <Search className="h-4 w-4 shrink-0" />
              <span className="sr-only">Search menu</span>
              <input
                type="text"
                placeholder="Search menu items"
                value={stockSearchQuery}
                onChange={e => setStockSearchQuery(e.target.value)}
                className="bg-transparent border-0 outline-none flex-1 min-w-0 text-sm"
                style={{ color: t.panelText }}
              />
            </label>
            <div className="overflow-y-auto max-h-[380px]">
              {/* Grouped under the Square categories, like Menu & stock; sizes / bases listed under their item (client). */}
              {(() => {
                const mine = menuItems
                  .filter(i => isPackingStation || (i.stationIds && i.stationIds.length ? i.stationIds.includes(station.id) : i.stationId === station.id)) // each station: only items it makes; Packing & Pass: all
                  .filter(i => i.name.toLowerCase().includes(stockSearchQuery.toLowerCase()) || i.category.toLowerCase().includes(stockSearchQuery.toLowerCase()));
                const groups = new Map<string, MenuItem[]>();
                for (const i of mine) { const c = i.category || 'Other'; if (!groups.has(c)) groups.set(c, []); groups.get(c)!.push(i); }
                const btnStyle = (inStock: boolean) => (inStock ? { border: `1px solid ${t.panelLine}`, color: t.panelText } : { background: '#1F8A4C', color: '#FFFFFF' });
                return Array.from(groups.entries()).map(([cat, items]) => (
                  <div key={cat} data-kds-stock-category={cat}>
                    <div className="text-xs font-extrabold uppercase tracking-wide pt-3 pb-1" style={{ color: t.panelSub, borderBottom: `1px solid ${t.panelLine}` }}>{cat}</div>
                    {items.map(item => (
                      <div key={item.id} className="py-2.5" style={{ borderBottom: `1px solid ${t.panelLine}` }}>
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <span className="block text-[15px] font-semibold">{item.name}</span>
                            <span className="block text-xs" style={{ color: t.panelSub }}>{item.category} · ${item.price.toFixed(2)}{item.inStock ? '' : ' · Out of stock'}</span>
                          </div>
                          <button
                            type="button"
                            id={`btn-kds-toggle-stock-${item.id}`}
                            onClick={() => onToggleStock && onToggleStock(item.id)}
                            className="h-10 px-3.5 rounded-lg text-[13px] font-bold whitespace-nowrap cursor-pointer shrink-0"
                            style={btnStyle(item.inStock)}
                          >
                            {item.inStock ? 'Mark out of stock' : 'Restore in stock'}
                          </button>
                        </div>
                        {listedVariations(item).map(v => (
                          <div key={v.id} className="flex items-center justify-between gap-3 pl-3 pt-2" data-kds-stock-variation={v.id}>
                            <span className="text-[13px] min-w-0" style={{ color: v.inStock ? t.panelText : '#E0575E' }}>
                              {v.name || 'Variation'} · ${v.price.toFixed(2)}{v.inStock ? '' : ' · Out of stock'}
                            </span>
                            <button
                              type="button"
                              id={`btn-kds-toggle-stock-${item.id}-${v.id}`}
                              onClick={() => onToggleStock && onToggleStock(item.id, undefined, v.id)}
                              className="h-9 px-3 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer shrink-0"
                              style={btnStyle(v.inStock)}
                            >
                              {v.inStock ? 'Mark out' : 'Restore'}
                            </button>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                ));
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

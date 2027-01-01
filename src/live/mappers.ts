// Turns the server's data into exactly the shapes the approved screens already
// use, so the screens themselves don't change between demo and live.
import { Order, OrderItem, KDSStation, MenuItem, Printer, KDSConfig, AuditLog } from '../types';

// The "Border glow theme" choices in Admin. The server's first-time setup stored
// hex colours, so anything that isn't one of these names gets one by position.
const GLOW_NAMES = ['orange', 'red', 'blue', 'emerald', 'indigo'];

export function mapStations(server: any[]): KDSStation[] {
  return server.map((s, i) => ({
    id: String(s._id),
    name: s.name,
    color: GLOW_NAMES.includes(s.color) ? s.color : s.isPackingStation ? 'indigo' : GLOW_NAMES[i % 4],
    printerId: s.printerId ? String(s.printerId) : '',
    labelPrintingEnabled: !!s.labelPrintingEnabled,
    isPackingStation: !!s.isPackingStation,
    isDocketHandlingStation: !!s.isDocketHandlingStation,
    showOtherStationItems: s.showOtherStationItems !== false,
    independentBumping: s.independentBumping !== false,
    alertMinutes: typeof s.alertMinutes === 'number' ? s.alertMinutes : 15,
  }));
}

export function mapMenuItem(m: any): MenuItem {
  return {
    id: String(m._id),
    name: m.name,
    category: m.category,
    price: Number(m.price || 0),
    stationId: m.stationId ? String(m.stationId) : '',
    stationIds: Array.isArray(m.stationIds) ? m.stationIds.map(String) : undefined,
    hasItemRouting: !!m.hasItemRouting,
    isCombo: !!m.isCombo,
    inStock: m.inStock !== false,
    variations: Array.isArray(m.variations)
      ? m.variations.map((v: any) => ({ id: String(v.id), name: String(v.name || ''), price: Number(v.price || 0), inStock: v.inStock !== false }))
      : undefined,
  };
}

export function mapOrder(o: any): Order {
  return {
    id: String(o._id),
    displayId: o.displayId,
    source: o.source || 'Square POS',
    customerName: o.customerName,
    // Real orders carry just the number; the approved screens read "Table 4".
    tableNumber: o.tableNumber ? (/^\d+$/.test(String(o.tableNumber).trim()) ? `Table ${String(o.tableNumber).trim()}` : String(o.tableNumber)) : undefined,
    createdAt: o.createdAt,
    completedAt: o.completedAt || undefined,
    status: o.status,
    comboName: o.comboName || undefined,
    notes: o.notes || undefined,
    dueAt: o.dueAt || undefined,
    scheduled: !!o.scheduled,
    items: (o.items || []).map(
      (i: any): OrderItem => ({
        id: i.itemId,
        menuItemId: i.menuItemId ? String(i.menuItemId) : '',
        name: i.name,
        quantity: i.quantity,
        completedQuantity: i.completedQuantity,
        packedQuantity: i.packedQuantity,
        status: i.status,
        stationId: String(i.stationId),
        reprintCount: i.reprintCount || 0,
        lastBumpedAt: i.lastBumpedAt || undefined,
        recalledAt: i.recalledAt || undefined,
        modifiers: i.modifiers && i.modifiers.length ? i.modifiers : undefined,
        comboName: i.comboName || undefined,
        comboGroup: i.comboGroup || undefined,
        splitGroup: i.splitGroup || undefined,
      })
    ),
  };
}

export function mapPrinter(p: any): Printer {
  return {
    id: String(p._id),
    name: p.name,
    type: p.type === 'label' ? 'label' : 'receipt',
    status: p.status === 'offline' || p.status === 'jammed' ? p.status : 'online',
    ipAddress: p.ipAddress || null,
    port: p.port || 9100,
    paperWidthMm: p.paperWidthMm === 58 ? 58 : 80,
    commandMode: p.commandMode === 'stargraphic' || p.commandMode === 'escpos' ? p.commandMode : 'starprnt',
  };
}

export function applyServerConfig(prev: KDSConfig, stations: KDSStation[], serverConfig: any): KDSConfig {
  const grace = [0, 3, 5, 10].includes(serverConfig?.undoGracePeriodSeconds) ? serverConfig.undoGracePeriodSeconds : 5;
  return {
    ...prev,
    stations,
    displayOrder: stations.map((s) => s.id),
    categoryRouting: serverConfig?.categoryRouting || {},
    undoGracePeriodSeconds: grace,
  };
}

/** The server's audit record (who did what: Admin or a station screen, never a person). */
export function mapAuditLog(l: any): AuditLog {
  const isAdmin = l.actorType === 'admin';
  return {
    id: String(l._id),
    timestamp: l.timestamp || l.createdAt,
    userId: isAdmin ? 'Admin' : l.stationName || 'Station screen',
    userRole: isAdmin ? 'administrator' : 'station_device',
    action: l.action,
    station: l.stationName || undefined,
    orderId: l.orderId ? String(l.orderId) : undefined,
    details: l.details,
  };
}

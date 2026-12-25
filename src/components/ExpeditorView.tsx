import React from 'react';
import { Order, KDSStation, UserRole, orderLabel } from '../types';
import { Search } from 'lucide-react';
import { formatTime, getDurationMinutes } from '../utils';

interface ExpeditorViewProps {
  orders: Order[];
  stations: KDSStation[];
  onItemRecall: (orderId: string, itemId: string) => void;
  onOrderRecall?: (orderId: string) => void;
  onReprintDocket?: (orderId: string) => void;
  onManualReprint: (orderId: string, itemId: string) => void;
  onOrderComplete?: (orderId: string) => void;
  currentUserRole: UserRole;
}

export const ExpeditorView: React.FC<ExpeditorViewProps> = ({
  orders,
  stations,
  onItemRecall,
  onOrderRecall,
  onReprintDocket,
  onManualReprint,
  onOrderComplete,
  currentUserRole,
}) => {
  const activeOrders = orders.filter(o => o.status !== 'completed');
  const completedOrders = orders.filter(o => o.status === 'completed');

  const [activeTab, setActiveTab] = React.useState<'active' | 'history'>('active');
  const [selectedOrder, setSelectedOrder] = React.useState<Order | null>(null);
  const [permissionError, setPermissionError] = React.useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = React.useState<'15m' | '1h' | 'today' | 'all'>('15m');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [toastMessage, setToastMessage] = React.useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleRecallClick = (orderId: string, itemId: string) => {
    onItemRecall(orderId, itemId);
    showToast('Item recalled for remake');
  };

  const handleFullOrderRecall = (orderId: string) => {
    onOrderRecall?.(orderId);
    showToast(`Order #${orderId.slice(-4).toUpperCase()} recalled`);
  };

  const filteredHistoryOrders = React.useMemo(() => {
    return completedOrders.filter(order => {
      const completionTime = order.completedAt || order.createdAt;
      const elapsedMins = getDurationMinutes(completionTime);

      if (historyFilter === '15m' && elapsedMins > 15) return false;
      if (historyFilter === '1h' && elapsedMins > 60) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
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
  }, [completedOrders, historyFilter, searchQuery]);

  const displayedOrders = activeTab === 'active' ? activeOrders : filteredHistoryOrders;

  const getStationColor = (stationId: string) => {
    const s = stations.find(st => st.id === stationId);
    if (!s) return 'bg-stone-100 border-stone-200 text-stone-600';
    if (s.id === 'st-grill') return 'bg-orange-50 border border-orange-200 text-orange-700';
    if (s.id === 'st-kitchen') return 'bg-red-50 border border-red-200 text-red-700';
    if (s.id === 'st-hotmezze') return 'bg-amber-50 border border-amber-200 text-amber-800';
    if (s.id === 'st-coldmezze') return 'bg-emerald-50 border border-emerald-200 text-emerald-800';
    if (s.id === 'st-drinks') return 'bg-sky-50 border border-sky-200 text-sky-800';
    if (s.id === 'st-desserts') return 'bg-pink-50 border border-pink-200 text-pink-800';
    return 'bg-stone-50 border border-stone-200 text-stone-600';
  };

  return (
    <div className="space-y-6">
      {/* Header (redesign): title with an Active / Completed switch */}
      <div className="flex flex-wrap items-center gap-4">
        <div>
          <h1 className="text-[26px] font-extrabold leading-tight">Expeditor</h1>
          <p className="text-sm text-stone-500 mt-1">Check every station's progress, reprint labels, recall items and finish orders at the pass.</p>
        </div>
        <div className="ml-auto flex rounded-lg p-[3px] bg-stone-100">
          <button
            id="tab-exp-active"
            onClick={() => setActiveTab('active')}
            className={`h-9 px-4 rounded-md text-sm font-semibold cursor-pointer ${activeTab === 'active' ? 'bg-white text-stone-900' : 'text-stone-500'}`}
          >
            Active ({activeOrders.length})
          </button>
          <button
            id="tab-exp-history"
            onClick={() => setActiveTab('history')}
            className={`h-9 px-4 rounded-md text-sm font-semibold cursor-pointer ${activeTab === 'history' ? 'bg-white text-stone-900' : 'text-stone-500'}`}
          >
            Completed ({completedOrders.length})
          </button>
        </div>
      </div>

      {/* Toast */}
      {toastMessage && (
        <div className="fixed left-1/2 top-24 -translate-x-1/2 z-50 rounded-[10px] px-[18px] py-3 text-sm font-semibold shadow-lg" style={{ background: '#1F1F1F', color: '#FFFFFF' }}>
          {toastMessage}
        </div>
      )}

      {permissionError && (
        <div className="rounded-xl px-4 py-3 text-sm font-semibold" style={{ background: 'var(--c-bad-bg)', color: 'var(--c-bad)' }}>{permissionError}</div>
      )}

      {/* Redesign (page 9): ticket table on the left, the chosen ticket on the right */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,1fr)] gap-3">
        <div className="rounded-xl border overflow-hidden min-h-[560px]" style={{ background: 'var(--c-surface)', borderColor: 'var(--c-line)' }}>
          {activeTab === 'history' && (
            <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
              {([['15m', 'Last 15 mins'], ['1h', 'Last 1 hour'], ['today', 'Today'], ['all', 'All']] as const).map(([k, label]) => (
                <button key={k} type="button" onClick={() => setHistoryFilter(k)} className="h-8 px-3 rounded-full text-[13px] font-semibold cursor-pointer"
                  style={historyFilter === k ? { background: 'var(--c-primary)', color: 'var(--c-on-primary)' } : { background: 'var(--c-chip)', color: 'var(--c-text)' }}>
                  {label}
                </button>
              ))}
              <label className="ml-auto flex items-center gap-2 h-8 px-3 rounded-full border w-full sm:w-[220px]" style={{ borderColor: 'var(--c-line)' }}>
                <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--c-sub)' }} />
                <span className="sr-only">Search completed orders</span>
                <input type="text" placeholder="Search" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="flex-1 min-w-0 bg-transparent border-0 text-[13px]" style={{ outline: 'none' }} />
              </label>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-[11px] font-bold tracking-[.05em]" style={{ color: 'var(--c-sub)' }}>
                  <th className="py-2.5 px-4 font-bold">TICKET</th>
                  <th className="py-2.5 px-3 font-bold">CUSTOMER</th>
                  <th className="py-2.5 px-3 font-bold">COMBO</th>
                  <th className="py-2.5 px-3 font-bold">TIME</th>
                  <th className="py-2.5 px-3 font-bold">PROGRESS</th>
                  <th className="py-2.5 px-3"><span className="sr-only">Inspect</span></th>
                </tr>
              </thead>
              <tbody>
                {(activeTab === 'active' ? activeOrders : completedOrders).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm" style={{ color: 'var(--c-sub)' }}>
                      {activeTab === 'active' ? 'No active tickets.' : 'No completed tickets.'}
                    </td>
                  </tr>
                ) : (
                  (activeTab === 'active' ? activeOrders : completedOrders).map((order) => {
                    const elapsed = getDurationMinutes(order.createdAt);
                    const completedLines = order.items.filter(i => i.status === 'completed' || i.completedQuantity === i.quantity).length;
                    const totalLines = order.items.length;
                    const isSelected = selectedOrder?.id === order.id;
                    const pct = totalLines ? Math.round((completedLines / totalLines) * 100) : 0;
                    return (
                      <tr
                        key={order.id}
                        className="border-t cursor-pointer"
                        style={{ borderColor: 'var(--c-line)', background: isSelected ? 'var(--c-on)' : undefined }}
                        onClick={() => setSelectedOrder(order)}
                      >
                        <td className="py-3 px-4 text-[17px] font-extrabold whitespace-nowrap">{orderLabel(order)}</td>
                        <td className="py-3 px-3">
                          <div className="text-[15px] font-bold leading-tight">{order.customerName}</div>
                          <div className="text-[13px]" style={{ color: 'var(--c-sub)' }}>{order.tableNumber || 'Takeaway'}</div>
                        </td>
                        <td className="py-3 px-3 text-[15px] leading-tight">{order.comboName || 'Standard order'}</td>
                        <td className="py-3 px-3 text-[15px] font-bold whitespace-nowrap">
                          {order.completedAt ? (
                            <span style={{ color: 'var(--c-ok)' }}>Ready</span>
                          ) : (
                            <span style={{ color: elapsed >= 10 ? 'var(--c-bad)' : elapsed >= 5 ? 'var(--c-warn)' : 'var(--c-text)' }}>{elapsed}m</span>
                          )}
                        </td>
                        <td className="py-3 px-3 min-w-[130px]">
                          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--c-chip)' }}>
                            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: '#1F8A4C' }} />
                          </div>
                          <div className="text-xs mt-1" style={{ color: 'var(--c-sub)' }}>{completedLines}/{totalLines} lines done</div>
                        </td>
                        <td className="py-3 px-3 text-right">
                          <button
                            id={`btn-view-details-${order.id}`}
                            className="h-9 px-5 rounded-lg text-sm font-semibold border cursor-pointer"
                            style={{ background: isSelected ? 'var(--c-chip)' : 'var(--c-surface)', color: 'var(--c-text)', borderColor: 'var(--c-line)' }}
                          >
                            Inspect
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border p-4 flex flex-col min-h-[560px]" style={{ background: 'var(--c-surface)', borderColor: 'var(--c-line)' }} id="expeditor-detail">
          {selectedOrder ? (
            <>
              <div className="flex justify-between items-baseline gap-3">
                <span className="text-[23px] font-extrabold">{orderLabel(selectedOrder)}</span>
                <span className="text-[17px] font-bold text-right">{selectedOrder.customerName} · {selectedOrder.tableNumber || 'Takeaway'}</span>
              </div>
              <div className="text-[13px] mt-0.5 flex flex-wrap gap-x-2" style={{ color: 'var(--c-sub)' }}>
                <span>{formatTime(selectedOrder.createdAt)}</span>
                <span>· {selectedOrder.status === 'completed' ? 'Completed' : selectedOrder.status.replace(/_/g, ' ')}</span>
                {selectedOrder.comboName && <span>· Combo: {selectedOrder.comboName}</span>}
              </div>
              {selectedOrder.notes && (
                <div className="text-[13px] font-bold mt-2" style={{ color: '#B3141B' }}>Note: {selectedOrder.notes}</div>
              )}

              <div className="mt-3 flex-1 overflow-y-auto">
                {selectedOrder.items.map((item) => {
                  const isCompleted = item.status === 'completed' || item.completedQuantity === item.quantity;
                  const isRecalled = item.status === 'recalled';
                  const stationName = stations.find(s => s.id === item.stationId)?.name.replace(' Station', '') || 'Kitchen';
                  const mods = item.modifiers ? [...item.modifiers].sort((a, b) => {
                    const rank = (mod: string) => {
                      const upper = mod.toUpperCase();
                      if (upper.includes('ALLERGY') || mod.includes('🚨')) return 2;
                      if (/^(NO |WITHOUT |REMOVE|HOLD |LIGHT |EASY )/.test(upper)) return 1;
                      return 0;
                    };
                    return rank(a) - rank(b);
                  }) : [];
                  return (
                    <div key={item.id} className="flex items-center gap-2 py-2.5 border-b" style={{ borderColor: 'var(--c-line)' }}>
                      <div className="flex-1 min-w-0">
                        <div className="text-[15px] font-bold">{item.quantity}x {item.name}</div>
                        {mods.length > 0 && <div className="text-[13px]" style={{ color: 'var(--c-mod)' }}>{mods.join(', ')}</div>}
                        <div className="text-xs" style={{ color: 'var(--c-sub)' }}>{stationName} · {item.completedQuantity}/{item.quantity} made</div>
                      </div>
                      <span className="text-[11px] font-bold px-2 py-[3px] rounded-full whitespace-nowrap"
                        style={isRecalled ? { background: 'var(--c-bad-bg)', color: 'var(--c-bad)' } : isCompleted ? { background: 'var(--c-ok-bg)', color: 'var(--c-ok)' } : { background: 'var(--c-warn-bg)', color: 'var(--c-warn)' }}>
                        {isRecalled ? 'Recalled' : isCompleted ? 'Ready' : 'Cooking'}
                      </span>
                      <button
                        id={`btn-manual-reprint-${selectedOrder.id}-${item.id}`}
                        onClick={() => onManualReprint(selectedOrder.id, item.id)}
                        className="h-9 px-3 rounded-lg text-sm font-semibold border cursor-pointer"
                        style={{ background: 'var(--c-surface)', color: 'var(--c-text)', borderColor: 'var(--c-line)' }}
                        title="Reprint sticky label"
                      >
                        Label
                      </button>
                      {isCompleted && (
                        <button
                          id={`btn-recall-${selectedOrder.id}-${item.id}`}
                          onClick={() => handleRecallClick(selectedOrder.id, item.id)}
                          className="h-9 px-3 rounded-lg text-sm font-bold cursor-pointer"
                          style={{ background: 'var(--c-primary)', color: 'var(--c-on-primary)' }}
                          title="Recall item to its station for remake"
                        >
                          Recall
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="pt-3 space-y-2">
                {selectedOrder.status !== 'completed' && onOrderComplete && (
                  <button
                    id={`btn-expeditor-complete-order-${selectedOrder.id}`}
                    onClick={() => {
                      onOrderComplete(selectedOrder.id);
                      setSelectedOrder(prev => prev ? { ...prev, status: 'completed' } : null);
                      showToast('Order completed and docket printed');
                    }}
                    className="w-full h-12 rounded-lg text-[17px] font-bold cursor-pointer"
                    style={{ background: '#1F8A4C', color: '#FFFFFF' }}
                  >
                    Bump order complete &amp; print docket
                  </button>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    id={`btn-expeditor-reprint-docket-${selectedOrder.id}`}
                    onClick={() => { onReprintDocket?.(selectedOrder.id); showToast('Docket sent to the packing printer'); }}
                    className="h-[42px] rounded-lg text-[17px] font-bold border cursor-pointer"
                    style={{ background: 'var(--c-surface)', color: 'var(--c-text)', borderColor: 'var(--c-line)' }}
                  >
                    Reprint docket
                  </button>
                  <button
                    id={`btn-expeditor-recall-order-${selectedOrder.id}`}
                    onClick={() => handleFullOrderRecall(selectedOrder.id)}
                    className="h-[42px] rounded-lg text-[17px] font-bold cursor-pointer"
                    style={{ background: '#B3141B', color: '#FFFFFF' }}
                  >
                    Recall order
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-4">
              <p className="text-[15px] font-bold">No ticket chosen</p>
              <p className="text-[13px] mt-1 max-w-[240px]" style={{ color: 'var(--c-sub)' }}>Tap Inspect on a ticket to see its items, reprint labels or recall them.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

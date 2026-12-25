import React from 'react';
import { 
  Clock, 
  TrendingUp, 
  CheckCircle2, 
  AlertTriangle, 
  Flame, 
  Utensils, 
  Gauge, 
  Zap, 
  Activity, 
  RotateCw,
  Printer,
  ChevronRight,
  Sparkles
} from 'lucide-react';
import { 
  ResponsiveContainer, 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  Tooltip, 
  LineChart, 
  Line, 
  CartesianGrid, 
  PieChart, 
  Pie, 
  Cell,
  Legend 
} from 'recharts';
import { Order, KDSStation, MenuItem, orderLabel } from '../types';

interface KitchenDashboardProps {
  orders: Order[];
  stations: KDSStation[];
  menuItems: MenuItem[];
  onSimulateRush: () => void;
  /** Console Light / Dark (redesign): the dashboard follows it instead of its own theme switch. */
  consoleTheme?: 'light' | 'dark';
  isOffline: boolean;
  currentUserRole: string;
}

export const KitchenDashboard: React.FC<KitchenDashboardProps> = ({
  orders,
  stations,
  menuItems,
  onSimulateRush,
  consoleTheme,
  isOffline,
  currentUserRole
}) => {
  // 1. DASHBOARD PREFERENCES & INTERACTIVE STATE
  const [ownTheme, setDashboardTheme] = React.useState<'dark' | 'light'>('dark');
  const dashboardTheme: 'dark' | 'light' = consoleTheme ? 'light' : ownTheme;
  const [selectedStationId, setSelectedStationId] = React.useState<string>('all');
  const [activeKpiFilter, setActiveKpiFilter] = React.useState<'all' | 'delayed' | 'completed' | 'active'>('all');

  // 2. DYNAMIC CALCULATIONS & METRICS
  const activeOrders = orders.filter(o => o.status !== 'completed');
  const completedOrders = orders.filter(o => o.status === 'completed');
  const totalOrdersCount = orders.length;

  // Calculate dynamic average preparation latency (in minutes)
  const averagePrepTimeMinutes = React.useMemo(() => {
    if (completedOrders.length === 0) return 10.4;
    
    let totalMinutes = 0;
    completedOrders.forEach(order => {
      const created = new Date(order.createdAt).getTime();
      const completed = order.completedAt ? new Date(order.completedAt).getTime() : created;
      totalMinutes += (completed - created) / 60000;
    });
    
    const avg = totalMinutes / completedOrders.length;
    return avg > 0 ? parseFloat(avg.toFixed(1)) : 10.4;
  }, [completedOrders]);

  // SLA Warning Count: Orders active for more than 10 minutes
  const slaWarningCount = React.useMemo(() => {
    const now = new Date().getTime();
    return activeOrders.filter(order => {
      const elapsedMs = now - new Date(order.createdAt).getTime();
      return (elapsedMs / 60000) >= 10;
    }).length;
  }, [activeOrders]);

  // Fulfillment rate today
  const fulfillmentRate = React.useMemo(() => {
    if (totalOrdersCount === 0) return 0;
    return Math.round((completedOrders.length / totalOrdersCount) * 100);
  }, [completedOrders.length, totalOrdersCount]);

  // Filter orders based on activeKPI
  const filteredOrdersList = React.useMemo(() => {
    let list = orders;
    
    // Station filter
    if (selectedStationId !== 'all') {
      list = list.filter(o => o.items.some(i => i.stationId === selectedStationId));
    }
    
    // KPI filter
    if (activeKpiFilter === 'delayed') {
      const now = new Date().getTime();
      list = list.filter(o => o.status !== 'completed' && ((now - new Date(o.createdAt).getTime()) / 60000) >= 10);
    } else if (activeKpiFilter === 'completed') {
      list = list.filter(o => o.status === 'completed');
    } else if (activeKpiFilter === 'active') {
      list = list.filter(o => o.status !== 'completed');
    }
    
    return list;
  }, [orders, selectedStationId, activeKpiFilter]);

  // 3. STATION WORKLOAD DATA (for Bar Chart)
  const stationWorkloadData = React.useMemo(() => {
    return stations.map(station => {
      let activeItemsCount = 0;
      let completedItemsCount = 0;

      orders.forEach(order => {
        order.items.forEach(item => {
          if (item.stationId === station.id) {
            const activeQty = item.quantity - item.completedQuantity;
            activeItemsCount += activeQty;
            completedItemsCount += item.completedQuantity;
          }
        });
      });

      return {
        id: station.id,
        name: station.name.replace(' Station', ''),
        'Active (Prep)': activeItemsCount,
        'Completed (Bumped)': completedItemsCount,
      };
    });
  }, [orders, stations]);

  // 4. ITEM CATEGORY BREAKDOWN (for Pie Chart)
  const categorySplitData = React.useMemo(() => {
    // FIX: previously compared against 'pizza'/'kitchen'/'drinks'/'desserts' —
    // stale category names from an earlier demo menu that no real Sufra menu
    // item ever has, so this chart always fell through to fake hardcoded
    // numbers regardless of actual order data. Grouped into sensible buckets
    // from the real categories in data.ts.
    const counts: Record<string, number> = {
      'Grill': 0,
      'Mains & Mezze': 0,
      'Drinks': 0,
      'Desserts': 0,
    };

    orders.forEach(order => {
      order.items.forEach(item => {
        const menuItem = menuItems.find(i => i.id === item.menuItemId);
        if (menuItem) {
          const cat = menuItem.category;
          if (cat === 'From Our Grill') counts['Grill'] += item.quantity;
          else if (cat === 'Mains' || cat === 'Hot Mezze' || cat === 'Cold Mezze' || cat === 'Salads & Dips') counts['Mains & Mezze'] += item.quantity;
          else if (cat === 'Coffee & Hot Drinks' || cat === 'Cold Drinks') counts['Drinks'] += item.quantity;
          else if (cat === 'Pancakes & French Toast') counts['Desserts'] += item.quantity;
        }
      });
    });

    return Object.entries(counts).map(([name, value]) => ({ name, value }));
  }, [orders, menuItems]);

  const COLORS = ['#E5A330', '#3F1C1A', '#426998', '#454024']; // Sufra Lebanese & Afghan Kitchen Brand Palette

  // 5. STATIONS DRILLDOWN LIST
  const stationPerformanceSummary = React.useMemo(() => {
    return stations.map(station => {
      let totalTime = 0;
      let count = 0;
      let activeLines = 0;

      orders.forEach(order => {
        order.items.forEach(item => {
          if (item.stationId === station.id) {
            if (item.status === 'completed' && item.lastBumpedAt) {
              const elapsed = (new Date(item.lastBumpedAt).getTime() - new Date(order.createdAt).getTime()) / 60000;
              totalTime += elapsed;
              count++;
            } else if (item.status !== 'completed') {
              activeLines++;
            }
          }
        });
      });

      const avgTime = count > 0 ? parseFloat((totalTime / count).toFixed(1)) : 8.5;

      return {
        ...station,
        avgTime,
        activeLines,
        completedCount: count,
        status: activeLines > 4 ? 'high-load' : activeLines > 1 ? 'active' : 'idle'
      };
    });
  }, [orders, stations]);

  // Selected Station Details (drilldown dashboard widget)
  const currentSelectedStationInfo = React.useMemo(() => {
    if (selectedStationId === 'all') return null;
    return stationPerformanceSummary.find(s => s.id === selectedStationId) || null;
  }, [selectedStationId, stationPerformanceSummary]);

  // Items currently pending at selected station
  const selectedStationPendingItems = React.useMemo(() => {
    if (selectedStationId === 'all') return [];
    
    const itemMap: Record<string, { name: string; quantity: number; modifiers: string[] }> = {};
    activeOrders.forEach(o => {
      o.items.forEach(itm => {
        if (itm.stationId === selectedStationId && itm.status !== 'completed') {
          const qtyLeft = itm.quantity - itm.completedQuantity;
          if (qtyLeft > 0) {
            if (!itemMap[itm.menuItemId]) {
              itemMap[itm.menuItemId] = { name: itm.name, quantity: 0, modifiers: [] };
            }
            itemMap[itm.menuItemId].quantity += qtyLeft;
            if (itm.modifiers) {
              itemMap[itm.menuItemId].modifiers.push(...itm.modifiers);
            }
          }
        }
      });
    });
    
    return Object.values(itemMap).sort((a, b) => b.quantity - a.quantity);
  }, [activeOrders, selectedStationId]);

  // Beautiful synthetic data for the continuous area charts
  const hourlyTicketData = React.useMemo(() => {
    return [
      { hour: '11 AM', tickets: 3, latency: 6.5, activeTickets: 2 },
      { hour: '12 PM', tickets: 12, latency: 12.2, activeTickets: 8 },
      { hour: '1 PM', tickets: 8, latency: 11.0, activeTickets: 5 },
      { hour: '2 PM', tickets: 4, latency: 7.2, activeTickets: 3 },
      { hour: '3 PM', tickets: 2, latency: 5.8, activeTickets: 1 },
      { hour: '4 PM', tickets: 5, latency: 8.0, activeTickets: 4 },
      { hour: '5 PM', tickets: 14, latency: 13.5, activeTickets: 11 },
      { hour: '6 PM', tickets: 22, latency: 16.8, activeTickets: 18 },
      { hour: '7 PM', tickets: 18, latency: 14.2, activeTickets: 14 },
      { hour: '8 PM', tickets: 9, latency: 9.4, activeTickets: 6 },
    ];
  }, []);

  // 6. DYNAMIC AI/CO-PILOT RESTAURANT INSIGHT GENERATOR
  const copilotInsights = React.useMemo(() => {
    const list = [];
    
    // Check SLA delay status
    if (slaWarningCount > 0) {
      list.push({
        id: 'sla',
        type: 'critical',
        title: `${slaWarningCount} Tickets Exceeding SLA`,
        message: 'Cook times are currently bottlenecking. Consider re-allocating floaters or secondary chefs to ' + 
          (stationPerformanceSummary.find(s => s.status === 'high-load')?.name || 'primary stations') + '.',
        badge: 'Priority 1 Intervention'
      });
    }

    // Check offline status
    if (isOffline) {
      list.push({
        id: 'network',
        type: 'warning',
        title: 'Local Standalone Mode Active',
        message: 'No active WAN link detected. Local SQLite buffers are stable. Local POS tickets routing successfully without latency.',
        badge: 'Failover Active'
      });
    }

    // Load-based suggestions
    const busiestStation = [...stationPerformanceSummary].sort((a, b) => b.activeLines - a.activeLines)[0];
    if (busiestStation && busiestStation.activeLines > 2) {
      list.push({
        id: 'station-load',
        type: 'info',
        title: `High Load on ${busiestStation.name}`,
        message: `Currently handling ${busiestStation.activeLines} items. Prep times on this line may exceed standard 12m limit. Alert expeditor to double-check plate validation.`,
        badge: 'Line Load Heat'
      });
    }

    // General high efficiency suggestions
    if (fulfillmentRate > 85) {
      list.push({
        id: 'efficiency',
        type: 'success',
        title: 'Outstanding Fulfillment Rate today!',
        message: `Your team is completing ${fulfillmentRate}% of all orders within normal bounds. Average latency is holding strong at ${averagePrepTimeMinutes} minutes.`,
        badge: 'Peak Performance'
      });
    } else {
      list.push({
        id: 'efficiency-low',
        type: 'info',
        title: 'Targeting 90% Pass Rate',
        message: `Currently tracking at ${fulfillmentRate}%. Focus on expediting completed tickets to increase kitchen ticket velocity.`,
        badge: 'SLA Optimization'
      });
    }

    return list;
  }, [slaWarningCount, isOffline, stationPerformanceSummary, fulfillmentRate, averagePrepTimeMinutes]);

  // Class helper for theme switching
  const t = {
    bg: dashboardTheme === 'dark' ? 'bg-stone-950 text-stone-100' : 'bg-stone-50 text-stone-900',
    card: dashboardTheme === 'dark' ? 'bg-stone-900 border-stone-800' : 'bg-white border-stone-200',
    title: dashboardTheme === 'dark' ? 'text-white' : 'text-stone-900',
    subtitle: dashboardTheme === 'dark' ? 'text-stone-400' : 'text-stone-500',
    border: dashboardTheme === 'dark' ? 'border-stone-800' : 'border-stone-200',
    textMuted: dashboardTheme === 'dark' ? 'text-stone-500 font-bold' : 'text-stone-400 font-bold',
    badge: dashboardTheme === 'dark' ? 'bg-stone-800 text-stone-300' : 'bg-stone-100 text-stone-700',
    chartLabel: (consoleTheme || dashboardTheme) === 'dark' ? '#a8a29e' : '#57534e',
    chartGrid: (consoleTheme || dashboardTheme) === 'dark' ? '#292524' : '#e7e5e4',
  };

  // Redesign (page 7). Same figures, filters and rush button as before, laid out like the mockup.
  const dark = (consoleTheme || dashboardTheme) === 'dark';
  const ink = dark ? '#F2F2F2' : '#111111';
  const soft = dark ? '#5A5A5A' : '#C9C9C9';
  const card = { background: 'var(--c-surface)', borderColor: 'var(--c-line)' } as React.CSSProperties;
  const chip = (on: boolean) => (on ? { background: 'var(--c-primary)', color: 'var(--c-on-primary)' } : { background: 'var(--c-chip)', color: 'var(--c-text)' });
  const tooltipStyle = { backgroundColor: dark ? '#1C1C1C' : '#FFFFFF', border: `1px solid ${dark ? '#2E2E2E' : '#E3E3E3'}`, borderRadius: 10, color: ink, fontSize: 12 };
  const tile = (key: 'all' | 'delayed' | 'completed' | 'active', id: string, label: string, value: React.ReactNode, sub: string, onClick: () => void) => {
    const on = activeKpiFilter === key && (key !== 'all' || selectedStationId === 'all');
    return (
      <button id={id} type="button" onClick={onClick} className="text-left rounded-xl px-4 py-3.5 cursor-pointer" style={{ ...card, border: on ? `2px solid ${ink}` : '1px solid var(--c-line)' }}>
        <div className="text-[13px] font-semibold" style={{ color: 'var(--c-sub)' }}>{label}</div>
        <div className="text-[33px] font-extrabold leading-tight">{value}</div>
        <div className="text-[13px]" style={{ color: 'var(--c-sub)' }}>{sub}</div>
      </button>
    );
  };
  const kpiLabel: Record<string, string> = { all: 'All orders', delayed: 'Late tickets', completed: 'Completed', active: 'Active' };

  return (
    <div className="space-y-3" id="operations-dashboard-main">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[29px] font-extrabold leading-tight">Operations dashboard</h1>
        <button
          id="btn-trigger-peak-rush-simulation"
          onClick={onSimulateRush}
          className="h-11 px-4 rounded-lg text-[15px] font-bold border cursor-pointer"
          style={{ ...card, color: 'var(--c-text)' }}
        >
          Simulate rush hour (+5 tickets)
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" id="dashboard-kpis-grid">
        {tile('all', 'kpi-avg-cook', 'Avg cook time', `${averagePrepTimeMinutes}m`, 'Target under 12m', () => { setActiveKpiFilter('all'); setSelectedStationId('all'); })}
        {tile('delayed', 'kpi-late', 'Late tickets', slaWarningCount, 'Over 10 min · tap to filter', () => setActiveKpiFilter(activeKpiFilter === 'delayed' ? 'all' : 'delayed'))}
        {tile('completed', 'kpi-pass-rate', "Today's pass rate", `${fulfillmentRate}%`, `${completedOrders.length} of ${totalOrdersCount} · tap to filter`, () => setActiveKpiFilter(activeKpiFilter === 'completed' ? 'all' : 'completed'))}
        {tile('active', 'kpi-active', 'Active tickets', activeOrders.length, 'Preparing · tap to filter', () => setActiveKpiFilter(activeKpiFilter === 'active' ? 'all' : 'active'))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-3">
        <div className="rounded-xl border p-4 flex flex-col min-h-[290px]" style={card} id="dashboard-queue-by-station">
          <div className="flex flex-wrap justify-between items-baseline gap-2">
            <h2 className="text-lg font-bold">Queue by station</h2>
            <span className="text-[13px]" style={{ color: 'var(--c-sub)' }}>Dark: active · Light: bumped</span>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2">
            <button type="button" id="btn-dash-station-all" onClick={() => setSelectedStationId('all')} className="h-[34px] px-3.5 rounded-full text-[13px] font-semibold cursor-pointer" style={chip(selectedStationId === 'all')}>All stations</button>
            {stations.map(st => (
              <button key={st.id} type="button" id={`btn-dash-station-${st.id}`} onClick={() => setSelectedStationId(st.id)} className="h-[34px] px-3.5 rounded-full text-[13px] font-semibold cursor-pointer" style={chip(selectedStationId === st.id)}>
                {st.name.replace(' Station', '')}
              </button>
            ))}
          </div>
          <div className="flex-1 min-h-[180px] mt-2 text-xs">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={selectedStationId === 'all' ? stationWorkloadData : stationWorkloadData.filter(d => d.id === selectedStationId)} margin={{ top: 10, right: 6, left: 6, bottom: 0 }} barGap={4}>
                <XAxis dataKey="name" interval={0} stroke="none" tick={{ fill: dark ? '#A3A3A3' : '#5C5C5C', fontSize: 12 }} tickLine={false} axisLine={{ stroke: dark ? '#2E2E2E' : '#E3E3E3' }} />
                <YAxis hide allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: dark ? '#262626' : '#F0F0F0' }} />
                <Bar dataKey="Active (Prep)" fill={ink} radius={[3, 3, 0, 0]} maxBarSize={24} onClick={(d: any) => d && d.id && setSelectedStationId(d.id)} className="cursor-pointer" />
                <Bar dataKey="Completed (Bumped)" fill={soft} radius={[3, 3, 0, 0]} maxBarSize={24} onClick={(d: any) => d && d.id && setSelectedStationId(d.id)} className="cursor-pointer" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border p-4" style={card} id="dashboard-insights">
          <h2 className="text-lg font-bold mb-3">Kitchen insights</h2>
          <div className="space-y-2.5">
            {copilotInsights.map(ins => {
              const loud = ins.type === 'critical' || ins.type === 'warning' || ins.id === 'station-load';
              return (
                <div key={ins.id} className="rounded-lg px-3.5 py-2.5" style={loud ? { background: ins.type === 'critical' ? 'var(--c-bad-bg)' : '#FBE7B5', color: ins.type === 'critical' ? 'var(--c-bad)' : '#3d2c00' } : { background: 'var(--c-chip)', color: 'var(--c-text)' }}>
                  <div className="text-[15px] font-bold">{ins.title}</div>
                  <div className="text-sm mt-0.5 leading-snug" style={loud ? undefined : { color: 'var(--c-sub)' }}>{ins.message}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {currentSelectedStationInfo && (
        <div className="rounded-xl border p-4" style={card} id="dashboard-station-drilldown">
          <div className="flex flex-wrap justify-between items-baseline gap-2 mb-2">
            <h2 className="text-lg font-bold">{currentSelectedStationInfo.name}: still to make</h2>
            <span className="text-[13px]" style={{ color: 'var(--c-sub)' }}>{currentSelectedStationInfo.activeLines} active · {currentSelectedStationInfo.completedCount} bumped · {currentSelectedStationInfo.avgTime}m avg</span>
          </div>
          {selectedStationPendingItems.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--c-sub)' }}>Nothing waiting at this station.</p>
          ) : (
            <div className="grid gap-x-6" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
              {selectedStationPendingItems.map((it, i) => (
                <div key={i} className="flex gap-3 py-2 border-b text-[15px]" style={{ borderColor: 'var(--c-line)' }}>
                  <span className="font-extrabold w-7">{it.quantity}</span>
                  <span className="font-semibold">{it.name}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-3">
        <div className="rounded-xl border p-4 flex flex-col min-h-[220px]" style={card} id="dashboard-hourly">
          <h2 className="text-lg font-bold">Hourly rush and cook time</h2>
          <div className="flex-1 min-h-[150px] mt-2 text-xs">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hourlyTicketData} margin={{ top: 10, right: 0, left: 0, bottom: 0 }}>
                <XAxis dataKey="hour" stroke="none" tick={{ fill: dark ? '#A3A3A3' : '#5C5C5C', fontSize: 12 }} tickLine={false} tickFormatter={(h: string) => h.replace(' AM', 'am').replace(' PM', 'pm')} />
                <YAxis hide />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: dark ? '#262626' : '#F0F0F0' }} formatter={(v: any, name: any) => [v, name === 'tickets' ? 'Tickets' : name]} />
                <Bar dataKey="tickets" fill={soft} radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border p-4" style={card} id="dashboard-categories">
          <h2 className="text-lg font-bold mb-2">Tickets by category (all day)</h2>
          {categorySplitData.map(c => (
            <div key={c.name} className="flex justify-between py-2 border-b text-[15px]" style={{ borderColor: 'var(--c-line)' }}>
              <span>{c.name}</span>
              <span className="font-bold">{c.value}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="rounded-xl border p-4" style={card} id="dashboard-stations">
          <h2 className="text-lg font-bold mb-1">Stations</h2>
          {stationPerformanceSummary.map(st => (
            <button key={st.id} type="button" onClick={() => setSelectedStationId(selectedStationId === st.id ? 'all' : st.id)} className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 py-2 border-b text-left cursor-pointer" style={{ borderColor: 'var(--c-line)' }} id={`dash-station-row-${st.id}`}>
              <span className="text-[15px] font-bold flex-1 min-w-[120px]">{st.name}</span>
              <span className="text-[15px]" style={{ color: 'var(--c-sub)' }}>{st.activeLines} active · {st.completedCount} bumped · {st.avgTime}m avg</span>
              <span className="text-[11px] font-bold px-2 py-[3px] rounded-full"
                style={st.status === 'high-load' ? { background: 'var(--c-bad-bg)', color: 'var(--c-bad)' } : st.status === 'active' ? { background: '#FBE7B5', color: '#5C4100' } : { background: 'var(--c-chip)', color: 'var(--c-sub)' }}>
                {st.status === 'high-load' ? 'Busy' : st.status === 'active' ? 'Active' : 'Quiet'}
              </span>
            </button>
          ))}
        </div>

        <div className="rounded-xl border p-4" style={card} id="dashboard-ticket-preview-panel">
          <div className="flex flex-wrap justify-between items-baseline gap-2 mb-1">
            <h2 className="text-lg font-bold">Order ledger</h2>
            <span className="text-[13px]" style={{ color: 'var(--c-sub)' }}>Filter: {kpiLabel[activeKpiFilter]}{selectedStationId !== 'all' ? ` · ${stations.find(s => s.id === selectedStationId)?.name || ''}` : ''} · tap a tile above</span>
          </div>
          {filteredOrdersList.length === 0 ? (
            <p className="text-sm py-6" style={{ color: 'var(--c-sub)' }}>No orders match the selected filters.</p>
          ) : (
            <div id="dashboard-ledger-list" className="max-h-[360px] overflow-y-auto">
              {filteredOrdersList.slice(0, 12).map(order => {
                const elapsedMins = Math.floor((new Date().getTime() - new Date(order.createdAt).getTime()) / 60000);
                const isCompleted = order.status === 'completed';
                return (
                  <div key={order.id} className="grid grid-cols-[auto_minmax(0,0.7fr)_minmax(0,1.6fr)_auto] gap-3 items-baseline py-2 border-b text-[15px]" style={{ borderColor: 'var(--c-line)' }}>
                    <span className="font-bold">{orderLabel(order)}</span>
                    <span className="truncate">{order.customerName}</span>
                    <span className="truncate" style={{ color: 'var(--c-sub)' }}>{order.items.map(i => `${i.quantity}x ${i.name}`).join(', ')}</span>
                    <span className="font-semibold" style={{ color: !isCompleted && elapsedMins >= 10 ? 'var(--c-bad)' : undefined }}>{isCompleted ? 'Done' : `${elapsedMins}m`}</span>
                  </div>
                );
              })}
            </div>
          )}
          <p className="text-xs mt-2" style={{ color: 'var(--c-sub)' }}>Showing {Math.min(12, filteredOrdersList.length)} of {filteredOrdersList.length} matching ({orders.length} total)</p>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import { Order, orderLabel } from '../types';
import { Clock, CheckCircle2, Flame, Sparkles } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface CustomerDisplayProps {
  orders: Order[];
  venueName?: string | null; // live: the venue's own name (demo keeps its approved text)
}

export const CustomerDisplay: React.FC<CustomerDisplayProps> = ({ orders, venueName }) => {
  const [time, setTime] = React.useState(new Date().toLocaleTimeString());

  React.useEffect(() => {
    const timer = setInterval(() => setTime(new Date().toLocaleTimeString()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Filter orders: Orders remain in PREPARING until Expeditor/Packing stage completes the order
  const preparingOrders = orders.filter(
    o => o.status === 'receiving' || o.status === 'preparing' || o.status === 'received' || o.status === 'ready_to_pack'
  );

  const readyOrders = orders.filter(
    o => o.status === 'completed'
  );

  // Redesign (client approved): black screen, Preparing on the left, Ready for pickup in green.
  const shortClock = (() => {
    const d = new Date();
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  })();
  void time; // re-renders every second so the clock stays current

  return (
    <div
      className="min-h-[600px] h-full rounded-2xl overflow-hidden flex flex-col p-[38px] pb-6"
      style={{ background: '#000000', color: '#FFFFFF', fontFamily: 'var(--font-ui)' }}
      id="customer-order-display"
    >
      <header className="flex justify-between items-baseline gap-4 mb-6">
        <h1 className="text-[27px] font-extrabold">{venueName || 'Sufra'}</h1>
        <span className="text-[21px] font-semibold" style={{ color: '#BDBDBD' }}>{shortClock}</span>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 flex-1 min-h-0">
        <section className="rounded-2xl p-6 flex flex-col min-h-0" style={{ background: '#1C1C1C' }} id="customer-preparing">
          <div className="flex justify-between items-baseline mb-4">
            <h2 className="text-[29px] font-extrabold">Preparing</h2>
            <span className="text-lg" style={{ color: '#BDBDBD' }}>{preparingOrders.length} {preparingOrders.length === 1 ? 'order' : 'orders'}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 overflow-y-auto content-start">
            <AnimatePresence>
              {preparingOrders.map(order => (
                <motion.div
                  key={order.id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="rounded-xl px-4 py-3"
                  style={{ background: '#2A2A2A' }}
                >
                  <div className="text-[36px] font-extrabold leading-tight break-words">{orderLabel(order)}</div>
                  <div className="text-lg font-medium truncate" style={{ color: '#BDBDBD' }}>{order.customerName}</div>
                </motion.div>
              ))}
            </AnimatePresence>
            {preparingOrders.length === 0 && (
              <div className="col-span-full py-10 text-lg" style={{ color: '#8A8A8A' }}>No orders being prepared.</div>
            )}
          </div>
        </section>

        <section className="rounded-2xl p-6 flex flex-col min-h-0" style={{ background: '#1F8A4C' }} id="customer-ready">
          <div className="flex justify-between items-baseline mb-4">
            <h2 className="text-[29px] font-extrabold">Ready for pickup</h2>
            <span className="text-lg" style={{ color: '#E6F5EC' }}>{readyOrders.length} ready</span>
          </div>
          <div className="grid grid-cols-1 gap-3 overflow-y-auto content-start">
            <AnimatePresence>
              {readyOrders.map(order => (
                <motion.div
                  key={order.id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="rounded-xl px-4 py-3"
                  style={{ background: 'rgba(255,255,255,.16)' }}
                >
                  <div className="text-[48px] font-extrabold leading-tight break-words">{orderLabel(order)}</div>
                  <div className="text-xl font-semibold truncate">{order.customerName}{order.tableNumber ? ` · ${order.tableNumber}` : ''}</div>
                </motion.div>
              ))}
            </AnimatePresence>
            {readyOrders.length === 0 && (
              <div className="py-10 text-lg" style={{ color: '#E6F5EC' }}>Orders show here when they're ready.</div>
            )}
          </div>
        </section>
      </div>

      <footer className="pt-6 text-center text-lg" style={{ color: '#BDBDBD' }}>
        Please show your ticket number at the counter.
      </footer>
    </div>
  );
};

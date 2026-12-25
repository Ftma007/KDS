import React from 'react';
import { MenuItem, UserRole } from '../types';
import { RefreshCw, Search } from 'lucide-react';

interface StockManagerProps {
  menuItems: MenuItem[];
  onStockToggle: (itemId: string, inStock: boolean) => void;
  currentUserRole: UserRole;
}

export const StockManager: React.FC<StockManagerProps> = ({
  menuItems,
  onStockToggle,
  currentUserRole,
}) => {
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);
  const [permissionError, setPermissionError] = React.useState<string | null>(null);
  const [isSyncing, setIsSyncing] = React.useState(false);
  const isAuthorized = currentUserRole === 'administrator';

  const handleToggle = (itemId: string, currentInStock: boolean) => {
    if (!isAuthorized) {
      setPermissionError('Admin login is required to modify item availability.');
      setTimeout(() => setPermissionError(null), 4000);
      return;
    }

    // Toggle stock state in KDS
    onStockToggle(itemId, !currentInStock);

    // Simulate instant synchronisation to Square POS Catalog
    setIsSyncing(true);
    setSuccessMessage(`Updating stock...`);
    
    setTimeout(() => {
      setIsSyncing(false);
      const updatedItem = menuItems.find(i => i.id === itemId);
      setSuccessMessage(`${updatedItem?.name} is now ${!currentInStock ? 'in stock' : 'out of stock'}.`);
      setTimeout(() => setSuccessMessage(null), 3000);
    }, 1200);
  };

  // Redesign (page 10): title, search, one card per item with its stock state and button.
  const [query, setQuery] = React.useState('');
  const shown = menuItems.filter(i => !query.trim() || i.name.toLowerCase().includes(query.toLowerCase()) || i.category.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="space-y-4" id="menu-stock">
      <div>
        <h1 className="text-[26px] font-extrabold leading-tight">Menu &amp; stock</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--c-sub)' }}>Out-of-stock items show on every screen straight away. Admin login is needed to change them.</p>
      </div>

      {!isAuthorized && (
        <div className="rounded-xl px-4 py-3 text-sm font-semibold" style={{ background: 'var(--c-bad-bg)', color: 'var(--c-bad)' }}>
          Admin login is required to change item availability.
        </div>
      )}
      {permissionError && (
        <div className="rounded-xl px-4 py-3 text-sm font-semibold" style={{ background: 'var(--c-bad-bg)', color: 'var(--c-bad)' }}>{permissionError}</div>
      )}
      {successMessage && (
        <div className="rounded-xl px-4 py-3 text-sm font-semibold flex items-center gap-2" style={{ background: 'var(--c-ok-bg)', color: 'var(--c-ok)' }}>
          {isSyncing && <RefreshCw className="h-4 w-4 animate-spin" />}
          <span>{successMessage}</span>
        </div>
      )}

      <label className="flex items-center gap-2.5 h-11 px-3.5 rounded-lg border w-full max-w-[375px]" style={{ background: 'var(--c-surface)', borderColor: 'var(--c-line)' }}>
        <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--c-text)' }} />
        <span className="sr-only">Search menu items</span>
        <input
          id="input-stock-search"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search menu items"
          className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[15px]"
          style={{ outline: 'none' }}
        />
      </label>

      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
        {shown.map((item) => (
          <div key={item.id} className="rounded-xl border p-3.5 space-y-3" style={{ background: 'var(--c-surface)', borderColor: 'var(--c-line)' }} id={`stock-item-${item.id}`}>
            <div className="flex justify-between items-start gap-2">
              <div className="min-w-0">
                <div className="text-base font-bold leading-tight break-words">{item.name}</div>
                <div className="text-[13px]" style={{ color: 'var(--c-sub)' }}>{item.category} · ${item.price.toFixed(2)}</div>
              </div>
              <span
                className="text-[11px] font-bold px-2 py-[3px] rounded-full whitespace-nowrap"
                style={item.inStock ? { background: 'var(--c-ok-bg)', color: 'var(--c-ok)' } : { background: 'var(--c-bad-bg)', color: 'var(--c-bad)' }}
              >
                {item.inStock ? 'In stock' : 'Out of stock'}
              </span>
            </div>
            <button
              id={`btn-stock-toggle-${item.id}`}
              onClick={() => handleToggle(item.id, item.inStock)}
              disabled={!isAuthorized}
              className="w-full h-[42px] rounded-lg text-sm font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 border"
              style={item.inStock
                ? { background: 'var(--c-surface)', color: 'var(--c-text)', borderColor: 'var(--c-line)' }
                : { background: '#1F8A4C', color: '#FFFFFF', borderColor: '#1F8A4C' }}
            >
              {item.inStock ? 'Mark out of stock' : 'Restore in stock'}
            </button>
          </div>
        ))}
        {shown.length === 0 && <p className="text-sm" style={{ color: 'var(--c-sub)' }}>No items match.</p>}
      </div>
    </div>
  );
};

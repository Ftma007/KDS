import React from 'react';
import { MenuItem, UserRole, listedVariations } from '../types';
import { RefreshCw, Search } from 'lucide-react';

interface StockManagerProps {
  menuItems: MenuItem[];
  onStockToggle: (itemId: string, inStock: boolean, variationId?: string) => void;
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

  const handleToggle = (itemId: string, currentInStock: boolean, variationId?: string) => {
    if (!isAuthorized) {
      setPermissionError('Admin login is required to modify item availability.');
      setTimeout(() => setPermissionError(null), 4000);
      return;
    }

    // Toggle stock state in KDS
    onStockToggle(itemId, !currentInStock, variationId);

    // Simulate instant synchronisation to Square POS Catalog
    setIsSyncing(true);
    setSuccessMessage(`Updating stock...`);
    
    setTimeout(() => {
      setIsSyncing(false);
      const updatedItem = menuItems.find(i => i.id === itemId);
      const v = variationId ? updatedItem?.variations?.find(x => x.id === variationId) : undefined;
      setSuccessMessage(`${updatedItem?.name}${v ? ` (${v.name})` : ''} is now ${!currentInStock ? 'in stock' : 'out of stock'}.`);
      setTimeout(() => setSuccessMessage(null), 3000);
    }, 1200);
  };

  // Redesign (page 10): title, search, one card per item with its stock state and button.
  const [query, setQuery] = React.useState('');
  const shown = menuItems.filter(i => !query.trim() || i.name.toLowerCase().includes(query.toLowerCase()) || i.category.toLowerCase().includes(query.toLowerCase()));
  // Categories in the order the menu came from Square; items keep their order inside each.
  const groups = React.useMemo(() => {
    const m = new Map<string, MenuItem[]>();
    for (const i of shown) { const c = i.category || 'Other'; if (!m.has(c)) m.set(c, []); m.get(c)!.push(i); }
    return Array.from(m.entries());
  }, [shown]);
  const [foldedCats, setFoldedCats] = React.useState<string[]>([]);
  // Sizes / bases from Square: each has its own stock; the card's button still covers the whole item.
  const outCount = (m: MenuItem) => listedVariations(m).filter(v => !v.inStock).length;
  const priceText = (m: MenuItem) => {
    const prices = listedVariations(m).map(v => v.price);
    if (!prices.length) return `$${m.price.toFixed(2)}`;
    const lo = Math.min(...prices), hi = Math.max(...prices);
    return lo === hi ? `$${lo.toFixed(2)}` : `$${lo.toFixed(2)} - $${hi.toFixed(2)}`;
  };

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

      {/* Grouped under the Square categories, like the Routing page (client). A category can be folded away. */}
      <div className="space-y-5" id="stock-categories">
        {groups.map(([cat, items]) => {
          const out = items.filter(i => !i.inStock || outCount(i) > 0).length;
          const folded = !query.trim() && foldedCats.includes(cat);
          return (
            <section key={cat} id={`stock-category-${cat.replace(/[^A-Za-z0-9]+/g, '-')}`} data-stock-category={cat}>
              <button
                type="button"
                onClick={() => setFoldedCats(f => (f.includes(cat) ? f.filter(c => c !== cat) : [...f, cat]))}
                className="w-full flex items-center justify-between gap-3 pb-2 mb-3 border-b text-left cursor-pointer"
                style={{ borderColor: 'var(--c-line)' }}
                aria-expanded={!folded}
              >
                <span className="text-lg font-extrabold">{cat}</span>
                <span className="text-[13px] font-semibold" style={{ color: out ? 'var(--c-bad)' : 'var(--c-sub)' }}>
                  {items.length} {items.length === 1 ? 'item' : 'items'}{out ? ` · ${out} out of stock` : ''} {folded ? '\u25B8' : '\u25BE'}
                </span>
              </button>
              {!folded && (
                <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
                  {items.map((item) => (
              <div key={item.id} className="rounded-xl border p-3.5 space-y-3" style={{ background: 'var(--c-surface)', borderColor: 'var(--c-line)' }} id={`stock-item-${item.id}`}>
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <div className="text-base font-bold leading-tight break-words">{item.name}</div>
                    <div className="text-[13px]" style={{ color: 'var(--c-sub)' }}>{priceText(item)}</div>
                  </div>
                  <span
                    className="text-[11px] font-bold px-2 py-[3px] rounded-full whitespace-nowrap"
                    style={item.inStock && !outCount(item) ? { background: 'var(--c-ok-bg)', color: 'var(--c-ok)' } : { background: 'var(--c-bad-bg)', color: 'var(--c-bad)' }}
                  >
                    {!item.inStock ? 'Out of stock' : outCount(item) ? `${outCount(item)} of ${listedVariations(item).length} out` : 'In stock'}
                  </span>
                </div>
                {listedVariations(item).length > 0 && (
                  <div className="space-y-1.5" data-stock-variations={item.id}>
                    {listedVariations(item).map(v => (
                      <div key={v.id} className="flex items-center justify-between gap-2" data-stock-variation={v.id}>
                        <span className="text-[13px] min-w-0 break-words" style={{ color: v.inStock ? 'var(--c-text)' : 'var(--c-bad)' }}>
                          {v.name || 'Variation'} · ${v.price.toFixed(2)}{v.inStock ? '' : ' · Out of stock'}
                        </span>
                        <button
                          id={`btn-stock-var-${item.id}-${v.id}`}
                          onClick={() => handleToggle(item.id, v.inStock, v.id)}
                          disabled={!isAuthorized}
                          className="h-8 px-2.5 rounded-md text-xs font-bold whitespace-nowrap cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 border shrink-0"
                          style={v.inStock
                            ? { background: 'var(--c-surface)', color: 'var(--c-text)', borderColor: 'var(--c-line)' }
                            : { background: '#1F8A4C', color: '#FFFFFF', borderColor: '#1F8A4C' }}
                        >
                          {v.inStock ? 'Mark out' : 'Restore'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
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
                </div>
              )}
            </section>
          );
        })}
        {shown.length === 0 && <p className="text-sm" style={{ color: 'var(--c-sub)' }}>No items match.</p>}
      </div>
    </div>
  );
};

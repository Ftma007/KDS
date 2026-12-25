import React from 'react';
import { MenuItem, Order } from '../types';
import { Plus, Trash2, SlidersHorizontal, Check, X, AlertCircle } from 'lucide-react';
import { createRandomId } from '../utils';

interface POSSimulatorProps {
  menuItems: MenuItem[];
  onOrderSubmit: (order: Order) => void;
  isOffline: boolean;
  /** Inside the side-by-side simulator: no page title or banner. */
  compact?: boolean;
}

export interface CartLine {
  cartId: string;
  menuItemId: string;
  name: string;
  price: number;
  stationId: string;
  category: string;
  modifiers: string[];
}

export const POSSimulator: React.FC<POSSimulatorProps> = ({ menuItems, onOrderSubmit, isOffline, compact = false }) => {
  const [customerName, setCustomerName] = React.useState('');
  const [tableNumber, setTableNumber] = React.useState('Table 3');
  const [notes, setNotes] = React.useState('');
  const [activeComboName, setActiveComboName] = React.useState<string | null>(null);
  const [cart, setCart] = React.useState<CartLine[]>([]);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);

  // Custom Modifier Modal State
  const [selectedMenuItem, setSelectedMenuItem] = React.useState<MenuItem | null>(null);
  const [activeModifiers, setActiveModifiers] = React.useState<string[]>([]);

  const tableOptions = ['Table 1', 'Table 3', 'Table 5', 'Table 7', 'Table 12', 'Takeaway', 'Delivery UberEats'];

  // Categories & Modifier Presets
  const getCategoryModifiers = (category: string): string[] => {
    switch (category) {
      case 'Coffee & Hot Drinks':
        return ['OAT MILK', 'ALMOND MILK', 'SKIM MILK', 'EXTRA HOT', 'DECAF', 'DOUBLE SHOT', 'SOY MILK'];
      case 'Cold Drinks':
        return ['NO ICE', 'EXTRA ICE', 'ADD LEMON SLICE', 'EASY SUGAR'];
      case 'From Our Grill':
        return ['RICE: KABULI PALAW', 'RICE: CHALAW', 'EXTRA TOUM GARLIC', 'EXTRA SIRMAST DIP', 'NO ONIONS', 'SIDE NAAN BREAD'];
      case 'Mains':
        return ['EXTRA BARBERRIES', 'EXTRA NUTS', 'GRAVY ON SIDE', 'EXTRA NAAN BREAD', 'MILD SPICE'];
      case 'Hot Mezze':
      case 'Cold Mezze':
      case 'Salads & Dips':
        return ['EXTRA TAHINI', 'EXTRA POMEGRANATE MOLASSES', 'CRISPY BREAD ON SIDE', 'SAUCE ON SIDE'];
      case 'Pancakes & French Toast':
        return ['EXTRA MASCARPONE', 'MAPLE SYRUP ON SIDE', 'EXTRA FRESH BERRIES', 'EXTRA BISCOFF CRUMBLE'];
      default:
        return ['EXTRA SAUCE', 'NO ONIONS', 'TAKEAWAY PACKAGING'];
    }
  };

  const handleOpenCustomize = (item: MenuItem) => {
    if (!item.inStock) return;
    setSelectedMenuItem(item);
    setActiveModifiers([]);
  };

  const toggleModifier = (mod: string) => {
    setActiveModifiers(prev =>
      prev.includes(mod) ? prev.filter(m => m !== mod) : [...prev, mod]
    );
  };

  const addCustomizedToCart = () => {
    if (!selectedMenuItem) return;
    
    const newCartLine: CartLine = {
      cartId: createRandomId('cart-line'),
      menuItemId: selectedMenuItem.id,
      name: selectedMenuItem.name,
      price: selectedMenuItem.price,
      stationId: selectedMenuItem.stationId,
      category: selectedMenuItem.category,
      modifiers: [...activeModifiers],
    };

    setCart(prev => [...prev, newCartLine]);
    setSelectedMenuItem(null);
    setActiveModifiers([]);
  };

  const quickAddNoMods = (item: MenuItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!item.inStock) return;

    const newCartLine: CartLine = {
      cartId: createRandomId('cart-line'),
      menuItemId: item.id,
      name: item.name,
      price: item.price,
      stationId: item.stationId,
      category: item.category,
      modifiers: [],
    };

    setCart(prev => [...prev, newCartLine]);
  };

  const removeFromCart = (cartId: string) => {
    setCart(prev => prev.filter(line => line.cartId !== cartId));
  };

  const clearCart = () => {
    setCart([]);
    setNotes('');
    setActiveComboName(null);
  };

  const getCartTotal = () => {
    return cart.reduce((sum, item) => sum + item.price, 0);
  };

  // Pre-made quick orders based on Sufra Lebanese & Afghan Kitchen menu
  const loadQuickCombo = (type: 'sufra_multi_royal' | 'afghan_feast' | 'lebanese_grill' | 'mezze_dumplings' | 'pancakes_coffee') => {
    clearCart();

    if (type === 'sufra_multi_royal') {
      // MULTI-STATION COMBO REQUESTED BY CLIENT: Grill + Hot Mezze + Drink + Dessert
      const royalLines: CartLine[] = [
        {
          cartId: createRandomId('cart'),
          menuItemId: 'leb-mixed-plate',
          name: 'Lebanese Mixed Plate',
          price: 38.0,
          stationId: 'st-grill',
          category: 'From Our Grill',
          modifiers: ['RICE: KABULI PALAW', 'EXTRA TOUM GARLIC'],
        },
        {
          cartId: createRandomId('cart'),
          menuItemId: 'mantu-dumplings',
          name: 'Mantu (12 Lamb Dumplings)',
          price: 26.0,
          stationId: 'st-hotmezze',
          category: 'Hot Mezze',
          modifiers: ['EXTRA YOGHURT SAUCE'],
        },
        {
          cartId: createRandomId('cart'),
          menuItemId: 'fresh-lemonade-330ml',
          name: 'Refreshing Lemonade 330ml',
          price: 5.0,
          stationId: 'st-drinks',
          category: 'Cold Drinks',
          modifiers: ['LESS ICE'],
        },
        {
          cartId: createRandomId('cart'),
          menuItemId: 'biscoff-french-toast',
          name: 'Biscoff French Toast',
          price: 24.0,
          stationId: 'st-desserts',
          category: 'Pancakes & French Toast',
          modifiers: ['EXTRA MASCARPONE'],
        },
      ];
      setCart(royalLines);
      setCustomerName('Mustafa Al-Hashimi');
      setTableNumber('Table 5');
      setNotes('VIP Multi-Station Combo: Deliver hot items together upon prep signoff');
      setActiveComboName('Sufra Royal Multi-Station Combo');
    } else if (type === 'afghan_feast') {
      const lines: CartLine[] = [
        { cartId: createRandomId('c'), menuItemId: 'afghan-mix', name: 'Afghan Mixed Plate', price: 38.0, stationId: 'st-grill', category: 'From Our Grill', modifiers: ['RICE: KABULI PALAW', 'EXTRA SIRMAST'] },
        { cartId: createRandomId('c'), menuItemId: 'mantu-dumplings', name: 'Mantu (12 Lamb Dumplings)', price: 26.0, stationId: 'st-hotmezze', category: 'Hot Mezze', modifiers: [] },
        { cartId: createRandomId('c'), menuItemId: 'chutney', name: 'Afghan Green Chutney', price: 10.0, stationId: 'st-coldmezze', category: 'Salads & Dips', modifiers: [] },
        { cartId: createRandomId('c'), menuItemId: 'dough-drink', name: 'Dough Yoghurt Drink (Jug)', price: 10.0, stationId: 'st-drinks', category: 'Cold Drinks', modifiers: [] },
      ];
      setCart(lines);
      setCustomerName('Farhad Rahimi');
      setTableNumber('Table 4');
      setNotes('Extra green chutney & fresh warm naan bread');
      setActiveComboName('Afghan Feast Combo');
    } else if (type === 'lebanese_grill') {
      const lines: CartLine[] = [
        { cartId: createRandomId('c'), menuItemId: 'leb-mixed-plate', name: 'Lebanese Mixed Plate', price: 38.0, stationId: 'st-grill', category: 'From Our Grill', modifiers: ['EXTRA TOUM GARLIC'] },
        { cartId: createRandomId('c'), menuItemId: 'hummus-dip', name: 'Hummus Dip', price: 13.0, stationId: 'st-coldmezze', category: 'Cold Mezze', modifiers: [] },
        { cartId: createRandomId('c'), menuItemId: 'fattoush', name: 'Fattoush Salad', price: 10.0, stationId: 'st-coldmezze', category: 'Salads & Dips', modifiers: ['EXTRA CRISPY BREAD'] },
        { cartId: createRandomId('c'), menuItemId: 'coke-330ml', name: 'Cola 330ml', price: 5.0, stationId: 'st-drinks', category: 'Cold Drinks', modifiers: [] },
      ];
      setCart(lines);
      setCustomerName('Zainab Al-Hassan');
      setTableNumber('Table 7');
      setNotes('Toum garlic on side, extra crispy bread for fattoush');
      setActiveComboName('Lebanese Grill Combo');
    } else if (type === 'mezze_dumplings') {
      const lines: CartLine[] = [
        { cartId: createRandomId('c'), menuItemId: 'mantu-dumplings', name: 'Mantu (12 Lamb Dumplings)', price: 26.0, stationId: 'st-hotmezze', category: 'Hot Mezze', modifiers: [] },
        { cartId: createRandomId('c'), menuItemId: 'ashak', name: 'Ashak (12 Veg Dumplings)', price: 24.0, stationId: 'st-hotmezze', category: 'Hot Mezze', modifiers: [] },
        { cartId: createRandomId('c'), menuItemId: 'cheese-sambousek', name: 'Cheese Sambousek (4pc)', price: 16.0, stationId: 'st-hotmezze', category: 'Hot Mezze', modifiers: [] },
        { cartId: createRandomId('c'), menuItemId: 'tabouli', name: 'Tabouli Salad', price: 10.0, stationId: 'st-coldmezze', category: 'Salads & Dips', modifiers: [] },
      ];
      setCart(lines);
      setCustomerName('Tariq Mansour');
      setTableNumber('Takeaway');
      setNotes('Pack tahini dip & yoghurt sauces separately');
      setActiveComboName('Mezze & Dumplings Combo');
    } else {
      // 3 Cappuccinos test case with distinct modifiers as requested by client
      const lines: CartLine[] = [
        { cartId: createRandomId('c'), menuItemId: 'cappuccino', name: 'Cappuccino', price: 4.5, stationId: 'st-drinks', category: 'Coffee & Hot Drinks', modifiers: ['OAT MILK', 'EXTRA HOT'] },
        { cartId: createRandomId('c'), menuItemId: 'cappuccino', name: 'Cappuccino', price: 4.5, stationId: 'st-drinks', category: 'Coffee & Hot Drinks', modifiers: ['ALMOND MILK', 'DECAF'] },
        { cartId: createRandomId('c'), menuItemId: 'cappuccino', name: 'Cappuccino', price: 4.5, stationId: 'st-drinks', category: 'Coffee & Hot Drinks', modifiers: ['SKIM MILK', 'DOUBLE SHOT'] },
        { cartId: createRandomId('c'), menuItemId: 'berry-pancakes', name: 'Berry Pancakes', price: 24.0, stationId: 'st-desserts', category: 'Pancakes & French Toast', modifiers: ['EXTRA MASCARPONE'] },
      ];
      setCart(lines);
      setCustomerName('Layla Abboud');
      setTableNumber('Table 1');
      setNotes('Each cappuccino has unique milk & temperature modifiers');
      setActiveComboName('3x Cappuccino + Pancakes Combo');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;

    const sqOrderId = `SQ-${Math.floor(1000 + Math.random() * 9000)}`;

    // FIX (regression): cart lines with the SAME item AND identical modifiers
    // must stack into one line with quantity > 1 — only a DIFFERING modifier
    // combination gets its own separate line. Previously every cart line
    // became its own quantity:1 item unconditionally, so "4x Afghan Mixed
    // Plate" with no modifier differences rendered as 4 separate 1x lines
    // instead of a single 4x stack.
    const groupKey = (line: (typeof cart)[number]) =>
      `${line.menuItemId}::${[...line.modifiers].sort().join('|')}`;

    const grouped = new Map<string, { menuItemId: string; name: string; stationId: string; modifiers: string[]; quantity: number }>();
    cart.forEach((line) => {
      const key = groupKey(line);
      const existing = grouped.get(key);
      if (existing) {
        existing.quantity += 1;
      } else {
        grouped.set(key, {
          menuItemId: line.menuItemId,
          name: line.name,
          stationId: line.stationId,
          modifiers: line.modifiers,
          quantity: 1,
        });
      }
    });

    const newOrder: Order = {
      id: sqOrderId,
      source: tableNumber.includes('UberEats') ? 'Online Store' : 'Square POS',
      customerName: customerName.trim() || 'Guest Customer',
      tableNumber: tableNumber,
      createdAt: new Date().toISOString(),
      status: 'preparing',
      comboName: activeComboName || undefined,
      items: Array.from(grouped.values()).map(group => ({
        id: createRandomId('itm-inst'),
        menuItemId: group.menuItemId,
        name: group.name,
        quantity: group.quantity, // stacked count of identical item+modifier lines
        completedQuantity: 0,
        packedQuantity: 0,
        status: 'pending' as const,
        stationId: group.stationId,
        reprintCount: 0,
        modifiers: group.modifiers.length > 0 ? group.modifiers : undefined,
      })),
      notes: notes.trim() || undefined,
    };

    onOrderSubmit(newOrder);

    // Reset Form
    setSuccessMessage(`Order ${sqOrderId} sent to the kitchen.`);
    setCart([]);
    setCustomerName('');
    setNotes('');
    setActiveComboName(null);
    
    setTimeout(() => {
      setSuccessMessage(null);
    }, 4000);
  };

  // Redesign (page 6): category chips, item cards, and the current order on the right.
  const categories = Array.from(new Set<string>(menuItems.map(i => i.category)));
  const [category, setCategory] = React.useState<string>('');
  const activeCategory = categories.includes(category) ? category : categories[0] || '';
  const card = { background: 'var(--c-surface)', borderColor: 'var(--c-line)' } as React.CSSProperties;
  const chip = (on: boolean) => (on ? { background: 'var(--c-primary)', color: 'var(--c-on-primary)' } : { background: 'var(--c-chip)', color: 'var(--c-text)' });
  const presets: { id: string; label: string; type: Parameters<typeof loadQuickCombo>[0] }[] = [
    { id: 'btn-combo-royal', label: 'Multi-Station Royal Combo', type: 'sufra_multi_royal' },
    { id: 'btn-combo-3caps', label: '3x Cappuccino + Modifiers Test', type: 'pancakes_coffee' },
    { id: 'btn-combo-afghan', label: 'Afghan Feast', type: 'afghan_feast' },
    { id: 'btn-combo-lebanese', label: 'Lebanese Grill', type: 'lebanese_grill' },
    { id: 'btn-combo-mezze', label: 'Mezze & Dumplings', type: 'mezze_dumplings' },
  ];

  return (
    <div className="space-y-3" id="order-entry">
      {!compact && (
        <>
          <h1 className="text-[26px] font-extrabold leading-tight">Order entry</h1>
          <div className="rounded-xl border px-4 py-3.5 flex items-center gap-3 text-[15px]" style={card}>
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span><strong>Live venues: orders come in from Square.</strong> This register only appears in the demo, for trying the screens without Square.</span>
          </div>
        </>
      )}

      <div className={`grid grid-cols-1 gap-3 ${compact ? '' : 'lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.7fr)]'}`}>
        {/* Menu */}
        <div className="space-y-3 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5" id="order-entry-presets">
            <span className="text-xs font-semibold mr-1" style={{ color: 'var(--c-sub)' }}>Test orders:</span>
            {presets.map(pr => (
              <button key={pr.id} id={pr.id} type="button" onClick={() => loadQuickCombo(pr.type)} className="h-8 px-3 rounded-full text-xs font-semibold cursor-pointer border" style={{ ...card, color: 'var(--c-text)' }}>
                {pr.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {categories.map(cat => (
              <button key={cat} type="button" id={`btn-pos-category-${cat.replace(/\W+/g, '-')}`} onClick={() => setCategory(cat)} className="h-[38px] px-4 rounded-full text-sm font-semibold cursor-pointer" style={chip(cat === activeCategory)}>
                {cat}
              </button>
            ))}
          </div>
          <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))' }}>
            {menuItems.filter(i => i.category === activeCategory).map(item => (
              <div
                key={item.id}
                onClick={() => handleOpenCustomize(item)}
                className={`rounded-xl border p-3 min-h-[100px] flex flex-col justify-between gap-2 ${item.inStock ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'}`}
                style={card}
                id={`pos-item-${item.id}`}
              >
                <div className="text-base font-bold leading-tight break-words">{item.name}</div>
                <div className="flex items-end justify-between gap-2">
                  <span className="text-[13px]" style={{ color: item.inStock ? 'var(--c-sub)' : 'var(--c-bad)' }}>
                    {item.inStock ? `${item.category} · $${item.price.toFixed(2)}` : 'Out of stock'}
                  </span>
                  {item.inStock && (
                    <span className="flex gap-1">
                      <button id={`btn-customize-${item.id}`} type="button" onClick={(e) => { e.stopPropagation(); handleOpenCustomize(item); }} title="Add with options" className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer" style={{ background: 'var(--c-chip)', color: 'var(--c-text)' }}>
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                      </button>
                      <button id={`btn-quick-add-${item.id}`} type="button" onClick={(e) => quickAddNoMods(item, e)} title="Quick add" className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer" style={{ background: 'var(--c-chip)', color: 'var(--c-text)' }}>
                        <Plus className="h-4 w-4" />
                      </button>
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Current order */}
        <form onSubmit={handleSubmit} className="rounded-xl border p-4 flex flex-col gap-3 min-h-[460px]" style={card} id="current-order">
          <div className="flex justify-between items-center">
            <h2 className="text-lg font-bold">Current order</h2>
            {cart.length > 0 && (
              <button id="btn-clear-cart" type="button" onClick={clearCart} className="text-[13px] font-semibold underline cursor-pointer" style={{ color: 'var(--c-sub)' }}>Clear</button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="block text-[13px] mb-1" style={{ color: 'var(--c-sub)' }}>Customer name</span>
              <input id="input-customer-name" type="text" placeholder="Name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="w-full h-10 rounded-lg border px-3 text-sm" />
            </label>
            <label className="block">
              <span className="block text-[13px] mb-1" style={{ color: 'var(--c-sub)' }}>Table or takeaway</span>
              <select id="select-table-number" value={tableNumber} onChange={(e) => setTableNumber(e.target.value)} className="w-full h-10 rounded-lg border px-2.5 text-sm cursor-pointer">
                {tableOptions.map(opt => <option key={opt} value={opt}>{opt}</option>)}
              </select>
            </label>
          </div>
          {activeComboName && (
            <div className="rounded px-2.5 py-1.5 text-xs font-bold flex items-center justify-between" style={{ background: '#FBE7B5', color: '#3d2c00' }}>
              <span>Combo: {activeComboName}</span>
              <button type="button" aria-label="Remove combo name" onClick={() => setActiveComboName(null)} className="cursor-pointer"><X className="h-3.5 w-3.5" /></button>
            </div>
          )}
          <label className="block">
            <span className="block text-[13px] mb-1" style={{ color: 'var(--c-sub)' }}>Order note</span>
            <textarea id="input-order-notes" placeholder="e.g. Nut allergy" value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full h-14 rounded-lg border px-3 py-2 text-sm resize-none" />
          </label>

          <div className="flex-1 overflow-y-auto max-h-[260px] -mx-1 px-1">
            {cart.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--c-sub)' }}>Tap items to add them.</p>
            ) : cart.map(line => (
              <div key={line.cartId} className="flex justify-between items-start gap-2 py-2 border-b" style={{ borderColor: 'var(--c-line)' }}>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold">1 {line.name} <span className="text-[13px] font-normal" style={{ color: 'var(--c-sub)' }}>${line.price.toFixed(2)}</span></div>
                  {line.modifiers.map(mod => <div key={mod} className="text-[13px]" style={{ color: 'var(--c-mod)' }}>{mod}</div>)}
                </div>
                <button id={`btn-remove-line-${line.cartId}`} type="button" onClick={() => removeFromCart(line.cartId)} title="Remove item" className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer shrink-0" style={{ background: 'var(--c-chip)', color: 'var(--c-text)' }}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-between items-center text-[15px]">
            <span style={{ color: 'var(--c-sub)' }}>Total</span>
            <span className="font-extrabold text-lg">${getCartTotal().toFixed(2)}</span>
          </div>
          {isOffline && (
            <div className="rounded-lg px-3 py-2 text-[13px]" style={{ background: 'var(--c-warn-bg)', color: 'var(--c-warn)' }}>
              <strong>Offline:</strong> the order is kept here and sent when the internet is back.
            </div>
          )}
          {successMessage && (
            <div className="rounded-lg px-3 py-2 text-[13px] font-semibold" style={{ background: 'var(--c-ok-bg)', color: 'var(--c-ok)' }}>{successMessage}</div>
          )}
          <button
            id="btn-place-square-order"
            type="submit"
            disabled={cart.length === 0}
            className="w-full h-[50px] rounded-lg text-[17px] font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
            style={{ background: 'var(--c-primary)', color: 'var(--c-on-primary)' }}
          >
            {isOffline ? 'Keep order until online' : 'Send to kitchen'}
          </button>
        </form>
      </div>

      {/* Options for one item */}
      {selectedMenuItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,.55)' }}>
          <div className="rounded-xl w-full max-w-md p-[18px] space-y-3" style={{ background: 'var(--c-surface)', color: 'var(--c-text)' }}>
            <div className="flex justify-between items-start">
              <div>
                <div className="text-lg font-extrabold">{selectedMenuItem.name}</div>
                <div className="text-[13px]" style={{ color: 'var(--c-sub)' }}>{selectedMenuItem.category} · ${selectedMenuItem.price.toFixed(2)}</div>
              </div>
              <button type="button" aria-label="Close" onClick={() => setSelectedMenuItem(null)} className="w-9 h-9 flex items-center justify-center cursor-pointer"><X className="h-[18px] w-[18px]" /></button>
            </div>
            <div className="text-sm font-semibold">Options</div>
            <div className="grid grid-cols-2 gap-2 max-h-[240px] overflow-y-auto">
              {getCategoryModifiers(selectedMenuItem.category).map(mod => {
                const isChecked = activeModifiers.includes(mod);
                return (
                  <button key={mod} type="button" onClick={() => toggleModifier(mod)} className="min-h-[42px] px-3 rounded-lg text-left text-[13px] font-semibold flex items-center justify-between gap-2 cursor-pointer" style={chip(isChecked)}>
                    <span className="break-words">{mod}</span>
                    {isChecked && <Check className="h-4 w-4 shrink-0" />}
                  </button>
                );
              })}
            </div>
            <button id="btn-add-customized-cart" type="button" onClick={addCustomizedToCart} className="w-full h-[46px] rounded-lg text-[15px] font-bold cursor-pointer" style={{ background: 'var(--c-primary)', color: 'var(--c-on-primary)' }}>
              Add to order{activeModifiers.length ? ` (${activeModifiers.length} option${activeModifiers.length > 1 ? 's' : ''})` : ''}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

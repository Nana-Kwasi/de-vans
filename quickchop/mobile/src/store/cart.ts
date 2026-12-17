import { create } from "zustand";
import { MenuItem } from "@/api/types";
import { currentConfig } from "./config";

export interface CartLine {
  item: MenuItem;
  quantity: number;
  addOns?: string;
  /** Added from the extras sheet (not the customer's main pick). Main picks decide which
   *  extras are offered, so a drink added as an extra doesn't hide the Drinks tab. */
  extra?: boolean;
}

/** Yes/no choices the customer makes for the whole order (sent to the kitchen). */
export type PrefKey = "hotSauce" | "shito";
export type Prefs = Partial<Record<PrefKey, boolean>>;

export const PREF_OPTIONS: { key: PrefKey; label: string; emoji: string; yes: string; no: string }[] = [
  { key: "hotSauce", label: "Hot sauce", emoji: "🌶️", yes: "Yes, add it", no: "No hot sauce" },
  { key: "shito", label: "Shito", emoji: "🫙", yes: "Yes please", no: "No shito" },
];

/** "Hot sauce: Yes · Shito: No" — only the questions the customer answered. */
export function prefsNote(prefs: Prefs): string {
  return PREF_OPTIONS.filter((o) => prefs[o.key] !== undefined)
    .map((o) => `${o.label}: ${prefs[o.key] ? "Yes" : "No"}`)
    .join(" · ");
}

interface CartState {
  lines: CartLine[];
  /** Extra salad portions, priced from the admin setting extraSaladPrice. */
  extraSalad: number;
  prefs: Prefs;
  /** The extras sheet pops up once per cart; reset when the cart is cleared. */
  extrasPrompted: boolean;
  setExtrasPrompted: () => void;
  add: (item: MenuItem, quantity: number, addOns?: string, opts?: { extra?: boolean }) => void;
  updateQty: (menuItemId: string, quantity: number) => void;
  remove: (menuItemId: string) => void;
  setExtraSalad: (n: number) => void;
  setPref: (key: PrefKey, value: boolean) => void;
  clear: () => void;
  saladTotal: () => number;
  subtotal: () => number;
  count: () => number;
}

export const useCart = create<CartState>((set, get) => ({
  lines: [],
  extraSalad: 0,
  prefs: {},
  extrasPrompted: false,
  setExtrasPrompted: () => set({ extrasPrompted: true }),
  add: (item, quantity, addOns, opts) =>
    set((state) => {
      const existing = state.lines.find((l) => l.item.id === item.id);
      if (existing) {
        return {
          lines: state.lines.map((l) =>
            l.item.id === item.id
              // Adding it as a main pick (from the menu) makes it a main item.
              ? { ...l, quantity: l.quantity + quantity, addOns: addOns ?? l.addOns, extra: opts?.extra ? l.extra : false }
              : l
          ),
        };
      }
      return { lines: [...state.lines, { item, quantity, addOns, extra: opts?.extra }] };
    }),
  updateQty: (menuItemId, quantity) =>
    set((state) => ({
      lines: state.lines
        .map((l) => (l.item.id === menuItemId ? { ...l, quantity } : l))
        .filter((l) => l.quantity > 0),
    })),
  remove: (menuItemId) =>
    set((state) => ({ lines: state.lines.filter((l) => l.item.id !== menuItemId) })),
  setExtraSalad: (n) => set({ extraSalad: Math.max(0, Math.min(20, n)) }),
  setPref: (key, value) => set((state) => ({ prefs: { ...state.prefs, [key]: value } })),
  clear: () => set({ lines: [], extraSalad: 0, prefs: {}, extrasPrompted: false }),
  saladTotal: () => {
    const price = currentConfig().extraSaladPrice ?? 0;
    return price > 0 ? price * get().extraSalad : 0;
  },
  subtotal: () =>
    get().lines.reduce((sum, l) => sum + l.item.price * l.quantity, 0) + get().saladTotal(),
  count: () => get().lines.reduce((sum, l) => sum + l.quantity, 0) + get().extraSalad,
}));

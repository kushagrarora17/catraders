import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { MAX_ITEM_QUANTITY, MAX_QUOTE_ITEMS, quoteItemQuantitySchema } from "../schema";

export interface QuoteItem {
  productId: string;
  title: string;
  sku?: string;
  slug: string;
  quantity: number;
}

interface QuoteStore {
  items: QuoteItem[];
  addItem: (item: QuoteItem) => string | null;
  removeItem: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearQuote: () => void;
}

export const useQuoteStore = create<QuoteStore>()(
  persist(
    (set, get) => ({
      items: [],
      addItem: (newItem) => {
        const { items } = get();
        const existing = items.find((item) => item.productId === newItem.productId);
        if (!existing && items.length >= MAX_QUOTE_ITEMS) {
          return `A quote can include up to ${MAX_QUOTE_ITEMS} products. Remove one before adding another.`;
        }
        const quantity = (existing?.quantity ?? 0) + newItem.quantity;
        if (!quoteItemQuantitySchema.safeParse(quantity).success) {
          return `Enter a whole quantity from 1 to ${MAX_ITEM_QUANTITY.toLocaleString("en-CA")} per product, including units already in your quote.`;
        }
        set({
          items: existing ? items.map((item) => item === existing ? { ...item, quantity } : item) : [...items, newItem],
        });
        return null;
      },
      removeItem: (productId) =>
        set((state) => ({
          items: state.items.filter((i) => i.productId !== productId),
        })),
      updateQuantity: (productId, quantity) => {
        const validQuantity = Math.min(MAX_ITEM_QUANTITY, Math.max(1, Math.trunc(quantity) || 1));
        set((state) => ({
          items: state.items.map((i) =>
            i.productId === productId ? { ...i, quantity: validQuantity } : i
          ),
        }));
      },
      clearQuote: () => set({ items: [] }),
    }),
    {
      name: "automotive-quote-basket",
      storage: createJSONStorage(() => localStorage),
    }
  )
);

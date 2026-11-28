import { beforeEach, describe, expect, test } from "bun:test";
import { MAX_ITEM_QUANTITY, MAX_QUOTE_ITEMS } from "../schema";
import { useQuoteStore } from "./useQuoteStore";

const oil = { productId: "p1", title: "Synthetic 5W-30", sku: "EO-5W30-4L", slug: "synthetic-5w-30", quantity: 2 };
const coolant = { productId: "p2", title: "OAT Coolant", slug: "oat-coolant", quantity: 1 };

describe("useQuoteStore", () => {
  beforeEach(() => useQuoteStore.getState().clearQuote());

  test("adds items and merges quantities for the same product", () => {
    const { addItem } = useQuoteStore.getState();
    addItem(oil);
    addItem(coolant);
    addItem({ ...oil, quantity: 3 });
    expect(useQuoteStore.getState().items).toEqual([{ ...oil, quantity: 5 }, coolant]);
  });

  test("updates quantity and removes items", () => {
    const { addItem, updateQuantity, removeItem } = useQuoteStore.getState();
    addItem(oil);
    addItem(coolant);
    updateQuantity("p2", 7);
    removeItem("p1");
    expect(useQuoteStore.getState().items).toEqual([{ ...coolant, quantity: 7 }]);
  });

  test("rejects a new product at the limit and accepts it after removal", () => {
    const { addItem, removeItem } = useQuoteStore.getState();
    for (let i = 0; i < MAX_QUOTE_ITEMS; i++) {
      expect(addItem({ ...oil, productId: `product-${i}` })).toBeNull();
    }
    expect(addItem(coolant)).toContain(`up to ${MAX_QUOTE_ITEMS} products`);
    expect(useQuoteStore.getState().items).toHaveLength(MAX_QUOTE_ITEMS);
    removeItem("product-0");
    expect(addItem(coolant)).toBeNull();
  });

  test("accepts the maximum quantity and leaves it intact after a rejected addition", () => {
    const { addItem } = useQuoteStore.getState();
    expect(addItem({ ...oil, quantity: MAX_ITEM_QUANTITY - 1 })).toBeNull();
    expect(addItem({ ...oil, quantity: 1 })).toBeNull();
    expect(addItem({ ...oil, quantity: 1 })).toContain("including units already in your quote");
    expect(useQuoteStore.getState().items).toEqual([{ ...oil, quantity: MAX_ITEM_QUANTITY }]);
  });

  test("persists under the namespaced localStorage key", () => {
    useQuoteStore.getState().addItem(oil);
    const stored = JSON.parse(localStorage.getItem("automotive-quote-basket")!);
    expect(stored.state.items).toEqual([oil]);
  });
});

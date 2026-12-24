"use client";

import Link from "next/link";
import { useLayoutEffect, useState } from "react";
import { MAX_ITEM_QUANTITY } from "../schema";
import { type QuoteItem, useQuoteStore } from "../store/useQuoteStore";

export function AddToQuote({ product }: { product: Omit<QuoteItem, "quantity"> }) {
  const addItem = useQuoteStore((s) => s.addItem);
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Next keeps recent pages mounted but hidden, so clear the result when the shopper leaves.
  useLayoutEffect(() => () => {
    setQuantity(1);
    setAdded(false);
    setError(null);
  }, []);

  return (
    <form
      className="flex flex-wrap items-center gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const error = addItem({ ...product, quantity });
        setError(error);
        setAdded(!error);
      }}
    >
      <label className="flex items-center gap-2 text-sm">
        Qty
        <input
          type="number"
          min={1}
          max={MAX_ITEM_QUANTITY}
          value={quantity}
          onChange={(e) => setQuantity(Math.min(MAX_ITEM_QUANTITY, Math.max(1, Number(e.target.value) || 1)))}
          className="w-20 rounded-xs border border-border bg-transparent px-2 py-1"
        />
      </label>
      <button type="submit" className="rounded-xs bg-primary px-3 py-1 text-primary-foreground hover:bg-primary-hover">
        Add to quote
      </button>
      {added && (
        <Link href="/quote" className="text-sm text-highlight hover:underline">
          Added — view quote
        </Link>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </form>
  );
}

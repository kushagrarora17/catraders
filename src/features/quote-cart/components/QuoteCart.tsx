"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useState } from "react";
import { useHydrated } from "@/lib/useHydrated";
import { type AvailabilityResponse, MAX_ITEM_QUANTITY, MAX_QUOTE_ITEMS, quoteItemQuantitySchema } from "../schema";
import { type QuoteItem, useQuoteStore } from "../store/useQuoteStore";
import { QuoteForm } from "./QuoteForm";

type Availability = Record<string, { exists: boolean; inStock: boolean }>;

/** A response that arrives after the shopper left and added more must not hide the new cart. */
const showsConfirmation = (referenceNumber: string | null, items: QuoteItem[]) => referenceNumber && !items.length;

export function QuoteCart({ turnstileSiteKey }: { turnstileSiteKey?: string }) {
  const hydrated = useHydrated();
  const items = useQuoteStore((s) => s.items);
  const updateQuantity = useQuoteStore((s) => s.updateQuantity);
  const removeItem = useQuoteStore((s) => s.removeItem);
  const clearQuote = useQuoteStore((s) => s.clearQuote);

  const [availability, setAvailability] = useState<Availability>({});
  const [referenceNumber, setReferenceNumber] = useState<string | null>(null);

  // Next keeps recent pages mounted but hidden. Without this, coming back with new products would
  // show the previous confirmation instead of the cart.
  useLayoutEffect(() => () => setReferenceNumber(null), []);

  // Re-check stock whenever the set of products changes; the CMS may have
  // removed a product or changed its stock since it was added.
  const tooManyProducts = items.length > MAX_QUOTE_ITEMS;
  const idsKey = items.map((i) => i.productId).sort().join(",");
  useEffect(() => {
    if (!idsKey || tooManyProducts) return;
    const controller = new AbortController();
    fetch(`/api/availability?ids=${encodeURIComponent(idsKey)}`, { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<AvailabilityResponse>) : null))
      .then((data) => {
        if (data) setAvailability(Object.fromEntries(data.products.map((p) => [p.id, p])));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [idsKey, tooManyProducts]);

  if (showsConfirmation(referenceNumber, items)) {
    return (
      <div className="space-y-2">
        <p>
          Thanks! Your quote request <strong>{referenceNumber}</strong> has been submitted. We&apos;ll be in touch soon.
        </p>
        <Link href="/products" className="text-highlight hover:underline">
          Continue browsing
        </Link>
      </div>
    );
  }

  if (!hydrated) return <p className="text-muted-foreground">Loading your quote…</p>;

  if (!items.length) {
    return (
      <p className="text-muted-foreground">
        Your quote is empty.{" "}
        <Link href="/products" className="text-highlight hover:underline">
          Browse products
        </Link>
      </p>
    );
  }

  const unavailableReason = (productId: string) => {
    const status = availability[productId];
    if (!status) return null;
    return status.exists ? null : "No longer available";
  };
  const hasUnavailable = items.some((i) => unavailableReason(i.productId));
  const cartIssues = quoteCartIssues(items, tooManyProducts, hasUnavailable);

  return (
    <div className="space-y-8">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-muted-foreground">
            <th className="py-2">Product</th>
            <th className="py-2">SKU</th>
            <th className="py-2">Qty</th>
            <th className="py-2" />
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const reason = unavailableReason(item.productId);
            return (
              <tr key={item.productId} className="border-b border-border">
                <td className="py-2">
                  <Link href={`/products/${item.slug}`} className="hover:text-highlight">
                    {item.title}
                  </Link>
                  <ItemStatus reason={reason} status={availability[item.productId]} />
                </td>
                <td className="py-2 text-muted-foreground">{item.sku ?? "—"}</td>
                <td className="py-2">
                  <input
                    type="number"
                    min={1}
                    max={MAX_ITEM_QUANTITY}
                    value={item.quantity}
                    aria-label={`Quantity for ${item.title}`}
                    onChange={(e) => updateQuantity(item.productId, Number(e.target.value))}
                    className="w-20 rounded-xs border border-border bg-transparent px-2 py-1"
                  />
                </td>
                <td className="py-2 text-right">
                  <button type="button" onClick={() => removeItem(item.productId)} className="text-muted-foreground hover:text-highlight">
                    Remove
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Your details</h2>
        {cartIssues.map((issue) => <p key={issue} role="alert" className="text-sm text-destructive">{issue}</p>)}
        <QuoteForm
          turnstileSiteKey={turnstileSiteKey}
          items={items}
          disabled={cartIssues.length > 0}
          onSubmitted={(ref) => {
            setReferenceNumber(ref);
            clearQuote();
          }}
          onUnavailable={(ids) =>
            setAvailability((prev) => ({
              ...prev,
              ...Object.fromEntries(ids.map((id) => [id, { exists: false, inStock: false }])),
            }))
          }
        />
      </section>
    </div>
  );
}

function quoteCartIssues(items: QuoteItem[], tooManyProducts: boolean, hasUnavailable: boolean) {
  const issues: string[] = [];
  if (hasUnavailable) issues.push("Remove unavailable products before submitting.");
  if (tooManyProducts) issues.push(`Remove products until your quote has ${MAX_QUOTE_ITEMS} or fewer.`);
  if (items.some((item) => !quoteItemQuantitySchema.safeParse(item.quantity).success)) {
    issues.push(`Set each quantity to a whole number from 1 to ${MAX_ITEM_QUANTITY.toLocaleString("en-CA")}.`);
  }
  return issues;
}

function ItemStatus({reason, status}: {reason: string | null; status: Availability[string] | undefined}) {
  if (reason) return <span className="ml-2 text-destructive">— {reason}, please remove</span>;
  if (status?.inStock === false) return <span className="ml-1 text-muted-foreground">(out of stock)</span>;
  return null;
}

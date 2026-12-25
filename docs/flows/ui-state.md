# UI state and persistence

Sources: `src/features/quote-cart/`, `src/features/inquiry/components/InquiryForm.tsx`, `src/features/catalog/components/FacetFilters.tsx`, `src/features/site/components/`, `src/components/Turnstile.tsx` and `src/lib/useHydrated.ts`.

- [Where state lives](#where-state-lives)
- [Quote store](#quote-store)
- [How the cart is saved and restored](#how-the-cart-is-saved-and-restored)
- [Cart in two tabs](#cart-in-two-tabs)
- [Form states](#form-states)
- [Catalog filter states](#catalog-filter-states)
- [Small UI states](#small-ui-states)

## Where state lives

The app has one Zustand store and no React context.

```mermaid
flowchart LR
  subgraph saved ["Survives a reload"]
    LS[("localStorage<br/>automotive-quote-basket")]
    URL["URL<br/>search, category, filters, page"]
  end
  subgraph memory ["Lost on reload"]
    Z["Zustand useQuoteStore<br/>items"]
    CS["Component state<br/>forms, menus, filter draft,<br/>availability, RFQ reference"]
  end
  LS <-->|"persist middleware"| Z
  Z --> UI["Quote list page and<br/>header count"]
  CS --> UI2["The component<br/>that owns it"]
  URL -->|"read by the server"| CAT["Catalog page"]
  CAT -->|"initial filter values"| CS
```

| State | Kept in | After a reload | In other tabs |
| --- | --- | --- | --- |
| Products in the cart | Zustand and localStorage | Kept | Seen after a page load |
| Applied search, filters and page | URL | Kept | Separate |
| Filter choices not applied yet | Component state | Lost | Separate |
| Typed form details and errors | Form fields and component state | Lost | Separate |
| Product availability | Component state | Checked again | Separate |
| RFQ or INQ reference | Component state | Lost | Separate |

## Quote store

`items` is the only data. Each item holds the product ID, title, SKU, slug and quantity.

```mermaid
flowchart LR
  ADD["AddToQuote<br/>product page"] -->|"addItem"| S["useQuoteStore<br/>items"]
  CART["QuoteCart<br/>/quote"] -->|"updateQuantity, removeItem"| S
  DONE["Quote accepted"] -->|"clearQuote"| S
  S -->|"every change"| LS[("localStorage")]
  S -->|"items"| CART
  S -->|"number of products"| LINK["QuoteCartLink<br/>header"]
  ADD -.->|"over a limit"| ERR["Error message, store unchanged"]
```

The states the cart goes through are in [Quote cart states](leads.md#quote-cart-states).

## How the cart is saved and restored

`useHydrated` is false on the server and in the first browser render, so both produce the same HTML before the saved cart appears.

```mermaid
stateDiagram-v2
  state "Server HTML: no count, loading text" as Server
  state "Read localStorage" as Read
  state "Saved items" as Saved
  state "Empty cart" as Empty
  state "Shown on screen" as Shown

  [*] --> Server
  Server --> Read: script loads
  Read --> Saved: valid entry
  Read --> Empty: missing or unreadable
  Saved --> Shown: hydrated
  Empty --> Shown: hydrated
  Shown --> Shown: change, then save
  Shown --> Server: reload or later visit
```

- An unreadable entry, or one from another store version, is ignored and replaced at the next change. No migration is defined, so raising the store version would empty saved carts.
- Item contents are not validated when read. The form and the server validate them on submit.
- If the browser blocks localStorage, the cart works in memory until the page is reloaded.
- Clearing site data deletes the cart. It never expires otherwise.

## Cart in two tabs

Tabs do not sync. Each writes its whole list, so the last write wins and can drop a product added in the other tab.

```mermaid
sequenceDiagram
  participant A as Tab 1
  participant L as localStorage
  participant B as Tab 2

  A->>L: Page load, read empty cart
  B->>L: Page load, read empty cart
  A->>L: Add oil, save oil
  Note over B: Still shows an empty cart
  B->>L: Add coolant, save coolant
  Note over L: Only coolant is saved
  A->>L: Reload, read coolant
  Note over A: Oil is gone
```

## Form states

The quote and inquiry forms share these states. Nothing typed is saved in the browser.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Loading
  Loading --> Editing: hydrated
  Editing --> Invalid: local check fails
  Invalid --> Editing: correct it
  Editing --> Sending: submit
  Sending --> Failed: error
  Failed --> Editing: correct or retry
  Sending --> Success: accepted
  Success --> Editing: inquiry only
```

| State | What the visitor sees |
| --- | --- |
| Loading | Inquiry: button says Loading. Quote: "Loading your quote" |
| Editing | Fields enabled. The quote button is disabled while the cart is blocked |
| Invalid | Messages on the fields, or a request to complete the verification |
| Sending | Button disabled |
| Failed | Error message, typed values kept, new Turnstile check |
| Success | The reference replaces the form. Inquiry offers "Send another inquiry"; the quote list is cleared |

Retrying unchanged data reuses the same Idempotency-Key, held in memory, so the lead is not saved twice.

## Catalog filter states

The URL holds the applied filters. The checkboxes are a draft until Apply is pressed.

```mermaid
stateDiagram-v2
  state "Up to date: draft matches URL" as Clean
  state "Unapplied changes: draft differs" as Dirty

  [*] --> Clean: page loads from the URL
  Clean --> Dirty: change a checkbox
  Dirty --> Clean: change it back
  Dirty --> Clean: Apply, full page load
  Clean --> Dirty: remove an applied chip
```

Removing a chip updates the URL and products without reloading the page, so its checkbox stays ticked in the draft. Pressing Apply then adds the filter back.

## Small UI states

All of these live in their component and reset on reload.

| Component | States | Changes when |
| --- | --- | --- |
| Mobile menu | closed, open | Button, link, Escape, or resize to desktop |
| Mobile filter drawer | closed, open | Filters button, close button, Escape or backdrop. Closing discards the draft |
| Filter group | first 6 values, all values, searched | Show all or Show less, search box |
| Add to quote | idle, added, error | Submit within or over the limits |
| Navigation progress bar | hidden, visible | Shown on an internal link click, hidden when the page changes or after 30 seconds |
| Turnstile | loading, ready, error | Cloudflare script loads or fails |

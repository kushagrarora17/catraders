import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const quoteStatus = pgEnum("quote_status", [
  "pending",
  "under_review",
  "quoted",
  "closed",
  "rejected",
]);

export const quoteRequests = pgTable("quote_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  referenceNumber: varchar("reference_number", { length: 20 }).notNull().unique(),
  customerName: varchar("customer_name", { length: 255 }).notNull(),
  customerEmail: varchar("customer_email", { length: 255 }).notNull(),
  customerPhone: varchar("customer_phone", { length: 50 }).notNull(),
  // Nullable: rows from before the city field was added have none.
  city: varchar("city", { length: 100 }),
  companyName: varchar("company_name", { length: 255 }),
  notes: text("notes"),
  // Client-generated per submission, so retries and double-submits don't create duplicates.
  idempotencyKey: uuid("idempotency_key").unique(),
  status: quoteStatus("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
}, (table) => [index("idx_quote_requests_created_at").on(table.createdAt)]);

/** Catalog details captured at submission time, so later CMS edits don't rewrite history. */
export interface SpecificationsSnapshot {
  categoryPath: string[];
  attributes: { attribute: string; values: string[] }[];
  /** Missing on quotes submitted before out-of-stock products could be quoted. */
  inStock?: boolean;
}

export const quoteItems = pgTable(
  "quote_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    quoteRequestId: uuid("quote_request_id")
      .notNull()
      .references(() => quoteRequests.id, { onDelete: "cascade" }),
    sanityProductId: varchar("sanity_product_id", { length: 255 }).notNull(),
    productTitle: varchar("product_title", { length: 255 }).notNull(),
    sku: varchar("sku", { length: 100 }),
    quantity: integer("quantity").notNull(),
    specificationsSnapshot: jsonb("specifications_snapshot").$type<SpecificationsSnapshot>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("quote_items_quantity_positive", sql`${table.quantity} > 0`),
    index("idx_quote_items_request").on(table.quoteRequestId),
  ],
);

/** General inquiries from the landing-page contact form (no products attached). */
export const inquiries = pgTable(
  "inquiries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    referenceNumber: varchar("reference_number", { length: 20 }).notNull().unique(),
    name: varchar("name", { length: 255 }).notNull(),
    businessName: varchar("business_name", { length: 255 }).notNull(),
    city: varchar("city", { length: 100 }),
    email: varchar("email", { length: 255 }).notNull(),
    phone: varchar("phone", { length: 50 }),
    category: varchar("category", { length: 100 }),
    message: text("message"),
    idempotencyKey: uuid("idempotency_key").unique(),
    status: quoteStatus("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_inquiries_created_at").on(table.createdAt)],
);

/**
 * Watermark for the daily lead digest. One row: leads with `created_at` before
 * `coveredThrough` were included in a digest whose email was accepted.
 */
export const leadDigestCursor = pgTable(
  "lead_digest_cursor",
  {
    id: integer("id").primaryKey(),
    coveredThrough: timestamp("covered_through", { withTimezone: true }).notNull(),
  },
  (table) => [check("lead_digest_cursor_singleton", sql`${table.id} = 1`)],
);

/** OAuth clients registered through dynamic client registration (CIMD clients are fetched, not stored). */
export const oauthClients = pgTable("oauth_clients", {
  clientId: varchar("client_id", { length: 64 }).primaryKey(),
  clientName: varchar("client_name", { length: 255 }),
  redirectUris: jsonb("redirect_uris").$type<string[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const oauthLoginStates = pgTable("oauth_login_states", {
  stateHash: varchar("state_hash", { length: 64 }).primaryKey(),
  nonce: varchar("nonce", { length: 64 }).notNull(),
  provider: varchar("provider", { length: 16 }).notNull(),
  authorization: jsonb("authorization").$type<Record<string, string>>().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (table) => [index("idx_oauth_login_states_expires_at").on(table.expiresAt)]);

function oauthGrantColumns() {
  return {
    clientId: text("client_id").notNull(),
    resource: text("resource").notNull(),
    /** Verified operator identity; null grants issued by the retired shared-password flow are rejected. */
    operatorEmail: varchar("operator_email", { length: 320 }),
    operatorRevision: varchar("operator_revision", { length: 128 }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  };
}

/** One-time authorization codes for the MCP server's OAuth flow. Only the SHA-256 of the code is stored. */
export const oauthCodes = pgTable("oauth_codes", {
  codeHash: varchar("code_hash", { length: 64 }).primaryKey(),
  ...oauthGrantColumns(),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: varchar("code_challenge", { length: 128 }).notNull(),
});

/** Rotating refresh tokens. Only the SHA-256 of the token is stored. */
export const oauthRefreshTokens = pgTable("oauth_refresh_tokens", {
  tokenHash: varchar("token_hash", { length: 64 }).primaryKey(),
  ...oauthGrantColumns(),
});

/**
 * MCP operator allowlist. Maintainers edit it with `bun run mcp:operator`; the app role can only read it.
 * A trigger replaces `revision` on every update, which invalidates every grant issued for the old value.
 */
export const mcpOperators = pgTable("mcp_operators", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Normalized (trimmed, NFKC, lowercase) address. */
  email: varchar("email", { length: 320 }).notNull().unique(),
  enabled: boolean("enabled").notNull().default(true),
  googleIssuer: varchar("google_issuer", { length: 255 }),
  googleSubject: varchar("google_subject", { length: 255 }),
  microsoftIssuer: varchar("microsoft_issuer", { length: 255 }),
  microsoftSubject: varchar("microsoft_subject", { length: 255 }),
  revision: uuid("revision").notNull().defaultRandom(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("uq_mcp_operators_microsoft_identity").on(table.microsoftIssuer, table.microsoftSubject),
  check("mcp_operators_email_normalized", sql`${table.email} = lower(btrim(${table.email}))`),
  check("mcp_operators_google_binding", sql`(${table.googleIssuer} IS NULL) = (${table.googleSubject} IS NULL)`),
  check("mcp_operators_microsoft_binding", sql`(${table.microsoftIssuer} IS NULL) = (${table.microsoftSubject} IS NULL)`),
]);

/** Write-ahead audit records for administrative MCP tool calls. */
export const mcpAuditEvents = pgTable("mcp_audit_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  correlationId: uuid("correlation_id").notNull(),
  operatorEmail: varchar("operator_email", { length: 320 }).notNull(),
  action: varchar("action", { length: 128 }).notNull(),
  target: varchar("target", { length: 255 }).notNull(),
  outcome: varchar("outcome", { length: 16 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("idx_mcp_audit_events_created_at").on(table.createdAt)]);

export type QuoteRequestRow = typeof quoteRequests.$inferSelect;
export type NewQuoteItem = typeof quoteItems.$inferInsert;

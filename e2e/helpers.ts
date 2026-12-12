import { createHash, randomBytes } from "node:crypto";
import { Pool } from "pg";
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { encodeSignatureHeader, SIGNATURE_HEADER_NAME } from "@sanity/webhook";
import { MOCK_URL, MCP_TEST_OPERATOR_EMAIL, SITE_URL, WEBHOOK_SECRET } from "./env";

// Never contacted: the browser test intercepts the redirect. (Chrome refuses "unsafe" ports like 9.)
export const REDIRECT_URI = "http://127.0.0.1:47123/callback";

const octet = () => Math.floor(Math.random() * 254) + 1;
/** A random client IP, so the per-IP rate limits of the OAuth endpoints don't carry across tests. */
export const freshIp = () => `10.${octet()}.${octet()}.${octet()}`;

/** Posts a body exactly as given (Playwright would JSON-encode a string passed as `data`). */
export function postRaw(request: APIRequestContext, url: string, body: string, headers: Record<string, string> = {}) {
  return request.post(url, { headers: { "content-type": "application/json", ...headers }, data: Buffer.from(body) });
}

export async function retryableSubmission(page: Page, path: string, status: number) {
  const keys: (string | undefined)[] = [];
  await page.route(path, async (route) => {
    keys.push(route.request().headers()["idempotency-key"]);
    if (keys.length === 1) {
      await route.fulfill({ status, headers: { "Retry-After": "1" }, json: {
        success: false, error: status === 429 ? "RATE_LIMITED" : "UNAVAILABLE", message: "Please retry.",
      } });
    } else {
      await route.continue();
    }
  });
  return keys;
}

export async function loseFirstSubmissionResponse(page: Page, path: string) {
  const attempts: { key?: string; status: number; referenceNumber: string }[] = [];
  await page.route(path, async (route) => {
    const response = await route.fetch();
    const { referenceNumber } = await response.json();
    attempts.push({ key: route.request().headers()["idempotency-key"], status: response.status(), referenceNumber });
    if (attempts.length === 1) await route.abort();
    else await route.fulfill({ response });
  });
  return attempts;
}

export function expectSubmissionRetry(
  attempts: Awaited<ReturnType<typeof loseFirstSubmissionResponse>>,
  edited: boolean,
  referencePattern: RegExp,
) {
  expect(attempts).toHaveLength(2);
  const [first, retry] = attempts;
  expect(first).toMatchObject({ status: 201, referenceNumber: expect.stringMatching(referencePattern) });
  expect(first.key).toBeTruthy();
  expect(retry.key).toBeTruthy();
  if (edited) {
    expect(retry.status).toBe(201);
    expect(retry.key).not.toBe(first.key);
    expect(retry.referenceNumber).not.toBe(first.referenceNumber);
    expect(retry.referenceNumber).toMatch(referencePattern);
  } else {
    expect(retry).toEqual({ ...first, status: 200 });
  }
  return retry.referenceNumber;
}

export async function expectVerificationRequired(page: Page, submit: Locator) {
  await submit.click();
  await expect(page.locator("form").getByRole("alert")).toHaveText("Please complete the verification before submitting.");
}

export async function expectCreatedReference(response: import("@playwright/test").APIResponse, pattern: RegExp) {
  expect(response.status()).toBe(201);
  const { referenceNumber } = await response.json();
  expect(referenceNumber).toMatch(pattern);
  return referenceNumber as string;
}

/** Sends a correctly signed Sanity webhook. */
export async function sendWebhook(request: APIRequestContext, body: string) {
  const signature = await encodeSignatureHeader(body, Date.now(), WEBHOOK_SECRET);
  return postRaw(request, "/api/webhooks/sanity", body, { [SIGNATURE_HEADER_NAME]: signature });
}

export async function setOperatorEnabled(enabled: boolean) {
  await e2eDatabase.query("UPDATE mcp_operators SET enabled = $1 WHERE email = $2", [enabled, MCP_TEST_OPERATOR_EMAIL]);
}

/** Makes the allowlist unreadable (as if the database were unavailable for it) until switched back. */
export async function setOperatorLookupFailure(enabled: boolean) {
  await e2eDatabase.query(enabled
    ? "ALTER TABLE mcp_operators RENAME TO mcp_operators_offline"
    : "ALTER TABLE mcp_operators_offline RENAME TO mcp_operators");
}

/** Restores the seed content and expires the app's cached copies of it. */
export async function resetContent(request: APIRequestContext) {
  await request.post(`${MOCK_URL}/__reset`);
  for (const _type of ["product", "testimonial", "serviceArea"]) await sendWebhook(request, JSON.stringify({ _type }));
}

/** Reads one document straight from the mock Sanity dataset (drafts included). */
export async function mockDoc(request: APIRequestContext, id: string) {
  return (await request.get(`${MOCK_URL}/__docs/${encodeURIComponent(id)}`)).json();
}

export function pkcePair() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

const e2eDatabase = new Pool({ connectionString: process.env.E2E_DATABASE_URL ?? "postgres://catraders:catraders@localhost:5432/catraders", max: 1 });

export async function registerClient(request: APIRequestContext, name = "E2E client") {
  const res = await request.post("/oauth/register", {
    headers: { "x-forwarded-for": freshIp() },
    data: { client_name: name, redirect_uris: [REDIRECT_URI] },
  });
  return ((await res.json()) as { client_id: string }).client_id;
}

export function authorizeParams(clientId: string, challenge: string, extra: Record<string, string> = {}) {
  return {
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "xyz",
    resource: `${SITE_URL}/api/mcp`,
    scope: "mcp",
    ...extra,
  };
}

async function operatorRevision() {
  const { rows } = await e2eDatabase.query<{ revision: string }>("SELECT revision FROM mcp_operators WHERE email = $1", [MCP_TEST_OPERATOR_EMAIL]);
  return rows[0]?.revision ?? "missing";
}

/** Seeds a short-lived authorization code for the test operator, bypassing only third-party OIDC. */
export async function authorizationCode(request: APIRequestContext, clientId: string, challenge: string) {
  void request;
  const code = randomBytes(32).toString("base64url");
  const codeHash = createHash("sha256").update(code).digest("hex");
  await e2eDatabase.query(
    `INSERT INTO oauth_codes (code_hash, client_id, redirect_uri, code_challenge, resource, operator_email, operator_revision, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW() + INTERVAL '5 minutes')`,
    [codeHash, clientId, REDIRECT_URI, challenge, `${SITE_URL}/api/mcp`, MCP_TEST_OPERATOR_EMAIL, await operatorRevision()],
  );
  return code;
}

export async function getTokens(request: APIRequestContext) {
  const clientId = await registerClient(request);
  const { verifier, challenge } = pkcePair();
  const code = await authorizationCode(request, clientId, challenge);
  const res = await request.post("/oauth/token", {
    form: { grant_type: "authorization_code", client_id: clientId, code, code_verifier: verifier, redirect_uri: REDIRECT_URI },
  });
  const body = (await res.json()) as { access_token: string; refresh_token: string };
  return { clientId, accessToken: body.access_token, refreshToken: body.refresh_token };
}

let rpcId = 0;

/** A JSON-RPC call to /api/mcp; returns the parsed message from the SSE response. */
export async function mcpRpc(request: APIRequestContext, token: string, method: string, params: unknown = {}) {
  const res = await request.post("/api/mcp", {
    headers: { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream" },
    data: { jsonrpc: "2.0", id: ++rpcId, method, params },
  });
  const text = await res.text();
  const data = text
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => line.slice(6))
    .join("");
  return JSON.parse(data || text) as { result?: Record<string, unknown>; error?: { message: string } };
}

interface ToolResult {
  isError: boolean;
  text: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  json: any;
}

/** Calls an MCP tool and decodes its text content (JSON for successful calls). */
export async function callTool(
  request: APIRequestContext,
  token: string,
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolResult> {
  const message = await mcpRpc(request, token, "tools/call", { name, arguments: args });
  if (message.error) return { isError: true, text: message.error.message, json: undefined };
  const result = message.result as { isError?: boolean; content: { text: string }[] };
  const text = result.content[0]?.text ?? "";
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { isError: !!result.isError, text, json };
}

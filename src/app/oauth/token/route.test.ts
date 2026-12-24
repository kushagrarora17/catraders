import { afterAll, beforeAll, expect, test } from "bun:test";
import { closeDb } from "@/server/db";
import { POST } from "./route";

const saved = { DATABASE_URL: process.env.DATABASE_URL, MCP_JWT_SECRET: process.env.MCP_JWT_SECRET };

beforeAll(async () => {
  await closeDb();
  // Nothing listens on port 1, so every query fails to connect.
  process.env.DATABASE_URL = "postgres://nobody@127.0.0.1:1/none";
  process.env.MCP_JWT_SECRET = "test-secret-that-is-at-least-32-characters";
});

afterAll(async () => {
  await closeDb();
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

test.each(["refresh_token", "authorization_code"])("returns 503 for a %s grant when the database is down", async (grantType) => {
  const response = await POST(new Request("http://localhost/oauth/token", {
    method: "POST",
    body: new URLSearchParams({ grant_type: grantType, client_id: "client", refresh_token: "token", code: "code" }),
  }));
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ error: "server_error" });
});

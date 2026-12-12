import { describe, expect, test } from "bun:test";
import { captureAuditEvent, operatorDistinctId } from "./audit-analytics";

const base = { correlationId: "c1", operatorEmail: "Op@Example.com", action: "set_stock", targets: ["id:a"], outcome: "completed" as const };

describe("MCP audit analytics", () => {
  test("sends a pseudonymous operator ID and no email", () => {
    const sent: unknown[] = [];
    captureAuditEvent(base, () => ({ capture: (m: unknown) => void sent.push(m) }) as never);
    const json = JSON.stringify(sent);
    expect(json).toContain("mcp_audit_event");
    expect(json).toContain("c1");
    expect(json).not.toContain("example.com");
    expect(operatorDistinctId("op@example.com")).toBe(operatorDistinctId(" Op@Example.com "));
  });

  test("never throws when PostHog fails and caps targets", () => {
    expect(() => captureAuditEvent(base, () => { throw new Error("down"); })).not.toThrow();
    const sent: { properties: { targets: string[]; target_count: number } }[] = [];
    captureAuditEvent({ ...base, targets: Array.from({ length: 80 }, (_, i) => `id:${i}`) }, () => ({ capture: (m: never) => void sent.push(m) }) as never);
    expect(sent[0].properties.targets).toHaveLength(50);
    expect(sent[0].properties.target_count).toBe(80);
  });
});

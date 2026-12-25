import "server-only";
import { sendAnalytics } from "./analytics";

export function captureServerError(error: unknown, route: string, routeType: string) {
  return sendAnalytics([{
    event: "server_error",
    distinctId: "system:web",
    properties: { error_name: error instanceof Error ? error.name : "unknown", route, route_type: routeType },
  }]);
}

const START_TIMEOUT_MS = 60_000;

export const captureServerStart = () =>
  sendAnalytics([{ event: "server_started", distinctId: "system:web", properties: {} }], fetch, START_TIMEOUT_MS);

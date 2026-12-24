import "server-only";
import { sendAnalytics } from "./analytics";

/**
 * Counts a server failure by route and error class. The message and stack stay in the
 * App Service logs: database errors can quote the submitted customer details.
 */
export function captureServerError(error: unknown, route: string, routeType: string) {
  return sendAnalytics([{
    event: "server_error",
    distinctId: "system:web",
    properties: { error_name: error instanceof Error ? error.name : "unknown", route, route_type: routeType },
  }]);
}

/** One per process start: deployments, platform restarts and crashes all show up here. */
export const captureServerStart = () =>
  sendAnalytics([{ event: "server_started", distinctId: "system:web", properties: {} }]);

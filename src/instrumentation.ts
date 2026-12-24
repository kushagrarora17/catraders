import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const { captureServerStart } = await import("@/server/error-analytics");
  // Not awaited: the server must not wait for PostHog before it accepts requests.
  void captureServerStart();
}

export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const { captureServerError } = await import("@/server/error-analytics");
  // Not awaited: Next.js waits for this hook before it finishes the error response.
  void captureServerError(error, context.routePath, context.routeType);
};

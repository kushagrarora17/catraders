import { createHash } from "node:crypto";

/** A UUID derived from `key`, so sending the same occurrence twice produces the same event. */
export function eventUuid(key: string) {
  const hex = createHash("sha256").update(key).digest("hex");
  const variant = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

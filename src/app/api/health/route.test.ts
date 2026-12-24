import { afterEach, expect, test } from "bun:test";
import { GET } from "./route";

const saved = process.env.RELEASE_SHA;
afterEach(() => {
  if (saved === undefined) delete process.env.RELEASE_SHA;
  else process.env.RELEASE_SHA = saved;
});

test("reports the release only when the image was built with one", async () => {
  delete process.env.RELEASE_SHA;
  expect(await GET().json()).toEqual({ status: "ok" });
  process.env.RELEASE_SHA = "abc";
  expect(await GET().json()).toEqual({ status: "ok", release: "abc" });
});

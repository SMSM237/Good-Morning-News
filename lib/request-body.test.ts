import { describe, expect, it } from "vitest";

import { PayloadTooLargeError, readJsonBodyWithLimit } from "./request-body";

describe("readJsonBodyWithLimit", () => {
  it("parses a JSON request whose body is within the byte limit", async () => {
    const request = new Request("https://example.test/api", {
      method: "POST",
      body: JSON.stringify({ ok: true }),
      headers: { "content-type": "application/json" },
    });

    await expect(readJsonBodyWithLimit(request, 100)).resolves.toEqual({ ok: true });
  });

  it("stops a body without Content-Length as soon as the byte limit is crossed", async () => {
    const request = new Request("https://example.test/api", {
      method: "POST",
      body: JSON.stringify({ text: "1234567890" }),
      headers: { "content-type": "application/json" },
    });

    await expect(readJsonBodyWithLimit(request, 10)).rejects.toBeInstanceOf(PayloadTooLargeError);
  });
});

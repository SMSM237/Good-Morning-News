export class PayloadTooLargeError extends Error {
  constructor() {
    super("요청 본문이 너무 큽니다.");
    this.name = "PayloadTooLargeError";
  }
}

export async function readJsonBodyWithLimit(
  request: Request,
  maximumBytes: number,
): Promise<unknown> {
  if (!request.body) {
    throw new SyntaxError("JSON 본문이 필요합니다.");
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maximumBytes) {
        await reader.cancel("payload too large");
        throw new PayloadTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

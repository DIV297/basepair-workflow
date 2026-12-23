import type { Executor } from "./index.ts";

const MAX_BODY_BYTES = 4096;

export const http: Executor<"http"> = async ({ method, url, body }, { signal }) => {
  const hasBody = Boolean(body) && method !== "GET";
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      signal,
      body: hasBody ? body : undefined,
      headers: hasBody ? { "content-type": isJson(body!) ? "application/json" : "text/plain" } : {},
    });
  } catch (error) {
    signal.throwIfAborted();
    throw new Error(`${method} ${url} failed: ${networkReason(error)}`);
  }

  const result = `HTTP ${response.status} ${response.statusText}`.trim();
  const text = await readStart(response);
  if (!response.ok) throw new Error(text ? `${result}\n${text}` : result);
  return text ? `${result}\n${text}` : result;
};

/** Reads only the start of the body, so a huge response cannot exhaust memory. */
async function readStart(response: Response): Promise<string> {
  if (!response.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > MAX_BODY_BYTES) break;
  }
  const text = Buffer.concat(chunks).subarray(0, MAX_BODY_BYTES).toString("utf8");
  return size > MAX_BODY_BYTES ? `${text}… (truncated)` : text;
}

function networkReason(error: unknown): string {
  // fetch() reports only "fetch failed"; the useful part is in the cause.
  const cause = error instanceof Error ? error.cause : undefined;
  if (cause instanceof Error) {
    return cause.message || String((cause as NodeJS.ErrnoException).code ?? cause.name);
  }
  return error instanceof Error ? error.message : String(error);
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

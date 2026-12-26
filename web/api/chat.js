import { runAgent, UpstreamError } from "../agent/agent.js";

const MAX_MESSAGES = 12;
const MAX_LENGTH = 2000;
const MAX_QUESTION = 500;
const PER_MINUTE = 8;

// shortcut: counted per server instance, move to a shared store if the free Gemini quota gets abused.
const hits = new Map();

function limited(ip) {
  const now = Date.now();
  for (const [key, times] of hits) if (now - times.at(-1) > 60_000) hits.delete(key);
  const recent = (hits.get(ip) ?? []).filter((time) => now - time < 60_000);
  if (recent.length >= PER_MINUTE) return true;
  hits.set(ip, [...recent, now]);
  return false;
}

/** Only this site's own page may spend the quota. */
function sameSite(request) {
  const origin = request.headers.get("origin");
  return URL.canParse(origin) && new URL(origin).host === request.headers.get("host");
}

function validMessages(messages) {
  return (
    Array.isArray(messages) &&
    messages.length > 0 &&
    messages.length <= MAX_MESSAGES &&
    messages.every(
      (message) =>
        (message?.role === "user" || message?.role === "assistant") &&
        typeof message.content === "string" &&
        message.content.trim() &&
        message.content.length <= (message.role === "user" ? MAX_QUESTION : MAX_LENGTH),
    ) &&
    messages[0].role === "user" &&
    messages.at(-1).role === "user"
  );
}

export async function POST(request) {
  const fail = (status, error) => Response.json({ error }, { status });

  if (!sameSite(request)) return fail(403, "origin");
  const messages = await request.json().then((body) => body?.messages, () => null);
  if (!validMessages(messages)) return fail(400, "invalid");
  if (limited(request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown")) return fail(429, "busy");

  const apiKey = process.env.GOOGLE_API_KEY;
  if (!apiKey) return fail(503, "unconfigured");

  try {
    const model = process.env.GEMINI_MODEL || "gemini-flash-lite-latest";
    return Response.json(await runAgent(messages, { apiKey, model }));
  } catch (error) {
    console.error(error);
    return error instanceof UpstreamError && error.status === 429 ? fail(429, "busy") : fail(502, "upstream");
  }
}

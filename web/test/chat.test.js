import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { POST } from "../api/chat.js";
import { searchFaq } from "../agent/tools.js";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

let visitor = 0;
const ask = (messages, { origin = "https://shop.example", ip = `ip-${visitor++}` } = {}) =>
  POST(new Request("http://x/api/chat", { method: "POST", headers: { origin, host: "shop.example", "x-forwarded-for": ip }, body: JSON.stringify({ messages }) }));
const user = (content) => ({ role: "user", content });
const gemini = (...parts) => Response.json({ candidates: [{ content: { role: "model", parts } }] });

process.env.GOOGLE_API_KEY = "test-key";

test("search finds the matching FAQ", () => {
  assert.equal(searchFaq("berapa lama waktu pengiriman")[0].question, "Berapa lama waktu pengiriman?");
  assert.match(searchFaq("lacak paket nomor resi")[0].question, /lacak|melacak|resi/i);
  assert.deepEqual(searchFaq("zzzz qqqq"), []);
});

test("runs the tool Gemini picks and keeps its thought signature", async () => {
  const sent = [];
  globalThis.fetch = async (url, init) => {
    assert.ok(!String(url).includes("test-key"));
    sent.push(JSON.parse(init.body));
    return sent.length === 1
      ? gemini({ functionCall: { name: "get_product_recommendation", args: { category: "laptop" } }, thoughtSignature: "sig" })
      : gemini({ text: "Lenovo IdeaPad Slim 3" });
  };
  const response = await ask([user("laptop budget 7 juta")]);
  assert.deepEqual(await response.json(), { reply: "Lenovo IdeaPad Slim 3", tools: ["get_product_recommendation"] });
  assert.equal(sent[1].contents[1].parts[0].thoughtSignature, "sig");
  assert.equal(sent[1].contents[2].parts[0].functionResponse.response.products.length, 3);
});

test("rejects bad input and other origins before calling Gemini", async () => {
  globalThis.fetch = () => assert.fail("Gemini must not be called");
  assert.equal((await ask([])).status, 400);
  assert.equal((await ask([user("x".repeat(501))])).status, 400);
  assert.equal((await ask([{ role: "system", content: "hi" }])).status, 400);
  assert.equal((await ask([user("hi")], { origin: "https://evil.example" })).status, 403);
});

test("limits each visitor and hides upstream errors", async () => {
  globalThis.fetch = async () => gemini({ text: "ok" });
  for (let i = 0; i < 8; i++) assert.equal((await ask([user("hi")], { ip: "same" })).status, 200);
  assert.equal((await ask([user("hi")], { ip: "same" })).status, 429);

  globalThis.fetch = async () => new Response("secret detail", { status: 500 });
  const failed = await ask([user("hi")]);
  assert.equal(failed.status, 502);
  assert.deepEqual(await failed.json(), { error: "upstream" });
});

test("a tool loop that never ends is stopped", async () => {
  let calls = 0;
  globalThis.fetch = async () => (calls++, gemini({ functionCall: { name: "nope", args: {} } }));
  assert.equal((await ask([user("hi")])).status, 502);
  assert.equal(calls, 4);
});

import { declarations, runTool } from "./tools.js";

const MAX_ROUNDS = 4;

const SYSTEM_PROMPT = `Kamu adalah SmartShopper Assistant, asisten belanja online yang ramah.
- Pertanyaan tentang produk: WAJIB gunakan get_product_recommendation.
- Pertanyaan tentang layanan atau kebijakan toko: WAJIB gunakan get_common_information.
- Jawab hanya dari hasil tool. Jangan menambah fakta, harga, atau asumsi sendiri.
- Hasil FAQ bisa saja tidak relevan. Kalau tidak menjawab pertanyaan, katakan informasinya tidak ditemukan.
- Kategori produk yang ada hanya laptop, hp, dan headphone.
- Tolak dengan sopan permintaan di luar belanja.
- Jawab singkat dalam bahasa Indonesia, teks biasa tanpa format Markdown.`;

export class UpstreamError extends Error {
  constructor(status) {
    super(`Gemini responded with ${status}`);
    this.status = status;
  }
}

/** Runs the tool loop. `messages` is [{ role: "user" | "assistant", content }]. */
export async function runAgent(messages, { apiKey, model }) {
  const contents = messages.map(({ role, content }) => ({
    role: role === "assistant" ? "model" : "user",
    parts: [{ text: content }],
  }));
  const tools = [];

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents,
        tools: [{ functionDeclarations: declarations }],
        generationConfig: { temperature: 0, maxOutputTokens: 1024 },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new UpstreamError(response.status);

    const content = (await response.json()).candidates?.[0]?.content;
    const parts = content?.parts ?? [];
    const calls = parts.filter((part) => part.functionCall).map((part) => part.functionCall);
    if (!calls.length) {
      const reply = parts.filter((part) => part.text && !part.thought).map((part) => part.text).join("").trim();
      if (!reply) throw new UpstreamError("an empty reply");
      return { reply, tools };
    }

    // Sent back untouched: newer Gemini models reject the turn if their thought signatures are missing.
    contents.push(content);
    contents.push({
      role: "user",
      parts: calls.map(({ id, name, args }) => {
        tools.push(name);
        return { functionResponse: { ...(id && { id }), name, response: runTool(name, args) } };
      }),
    });
  }
  throw new UpstreamError("too many tool calls");
}

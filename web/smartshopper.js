import { startChat } from "./chat.js";

startChat({
  label: { waiting: "Mencari jawaban", failed: "Jawaban gagal dimuat. Coba lagi sebentar lagi." },
  ask: async (history) => {
    // The server takes at most 12 messages, starting with the visitor's.
    const messages = history.slice(-11).map(({ role, content }) => ({ role, content: content.slice(0, 2000) }));
    if (messages[0].role === "assistant") messages.shift();
    const response = await fetch("api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
    });
    if (response.status === 429) {
      throw Object.assign(new Error("rate limited"), { userMessage: "Pertanyaannya terlalu banyak. Tunggu satu menit, lalu kirim lagi." });
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()).reply;
  },
});

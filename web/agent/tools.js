import faq from "./faq.json" with { type: "json" };

// Same catalogue as tools/product_tool.py.
const CATALOG = {
  laptop: [
    "ASUS VivoBook 15 - Rp 7.500.000 (Ryzen 5, 8GB RAM)",
    "Lenovo IdeaPad Slim 3 - Rp 6.800.000 (Intel i5, 8GB RAM)",
    "Acer Aspire 5 - Rp 8.200.000 (Intel i5, 16GB RAM)",
  ],
  hp: ["Samsung Galaxy A55 - Rp 4.500.000", "Xiaomi Redmi Note 13 - Rp 2.800.000", "iPhone 15 - Rp 14.000.000"],
  headphone: [
    "Sony WH-1000XM5 - Rp 4.200.000 (Noise Cancelling)",
    "JBL Tune 770NC - Rp 1.500.000",
    "Anker Soundcore Q45 - Rp 700.000",
  ],
};

const STOPWORDS = new Set(
  "yang di ke dari dan atau apa apakah bagaimana cara saya aku kamu bisa untuk dengan ini itu ada jika kalau adalah berapa kapan mana dalam pada tidak akan sudah".split(" "),
);

const tokenize = (text) =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((word) => !STOPWORDS.has(word))
    .map((word) => (word.length > 5 ? word.replace(/(nya|kah|lah)$/, "") : word));

// The question counts twice: it says what the entry is about, the answer adds synonyms.
const docs = faq.map((item) => ({ item, words: tokenize(`${item.question} ${item.question} ${item.answer}`) }));
const averageLength = docs.reduce((sum, doc) => sum + doc.words.length, 0) / docs.length;
const documentCount = new Map();
for (const { words } of docs) for (const word of new Set(words)) documentCount.set(word, (documentCount.get(word) ?? 0) + 1);

/** BM25 keyword search. shortcut: no synonyms beyond shared words, switch to embeddings if the FAQ outgrows it. */
export function searchFaq(query, limit = 3) {
  const terms = [...new Set(tokenize(query))];
  return docs
    .map(({ item, words }) => {
      let score = 0;
      for (const term of terms) {
        const count = words.filter((word) => word === term).length;
        if (!count) continue;
        const seenIn = documentCount.get(term);
        const rarity = Math.log(1 + (docs.length - seenIn + 0.5) / (seenIn + 0.5));
        score += (rarity * count * 2.2) / (count + 1.2 * (0.25 + (0.75 * words.length) / averageLength));
      }
      return { item, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ item }) => item);
}

export const declarations = [
  {
    name: "get_product_recommendation",
    description: "Daftar produk yang dijual beserta harga dan spesifikasinya, per kategori.",
    parameters: {
      type: "OBJECT",
      properties: { category: { type: "STRING", enum: Object.keys(CATALOG) } },
      required: ["category"],
    },
  },
  {
    name: "get_common_information",
    description: "Cari FAQ toko: pengiriman, pembayaran, pengembalian, akun, promo, garansi, dan kebijakan lain.",
    parameters: {
      type: "OBJECT",
      properties: { query: { type: "STRING", description: "Pertanyaan pengguna dengan kata kunci lengkap dalam bahasa Indonesia" } },
      required: ["query"],
    },
  },
];

export function runTool(name, args = {}) {
  if (name === "get_product_recommendation") {
    return Object.hasOwn(CATALOG, args.category) ? { products: CATALOG[args.category] } : { error: "Kategori tidak tersedia." };
  }
  if (name === "get_common_information") {
    const results = searchFaq(String(args.query ?? ""));
    return results.length ? { results } : { error: "Informasi tidak ditemukan." };
  }
  return { error: "Tool tidak dikenal." };
}

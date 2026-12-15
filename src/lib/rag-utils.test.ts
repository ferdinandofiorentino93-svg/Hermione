import { describe, expect, it } from "vitest";
import { chunkDocumentText, cosineSimilarity, extractPageHint, lexicalScore, rankLexically } from "./rag-utils";

describe("RAG utilities", () => {
  it("splits text into chunks while preserving source page numbers", () => {
    const input = "[Pagina 2]\n" + "Biodiversità e habitat. ".repeat(120) + "\n[Pagina 3]\nIl campionamento misura la ricchezza specifica.";
    const chunks = chunkDocumentText(input, 180, 30);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((chunk) => chunk.content.length <= 181)).toBe(true);
    expect(chunks[0].pageNumber).toBe(2);
    expect(chunks[chunks.length - 1].pageNumber).toBe(3);
  });

  it("does not produce chunks for empty pages", () => {
    expect(chunkDocumentText("[Pagina 1]\n\n[Pagina 2]\n   ")).toEqual([]);
  });

  it("recognizes an explicitly requested page number", () => {
    expect(extractPageHint("Spiegami il passaggio a pagina 283")).toBe(283);
    expect(extractPageHint("Confronta pag. 12 con il capitolo")).toBe(12);
    expect(extractPageHint("Spiegami il capitolo")).toBeNull();
  });

  it("computes cosine similarity and rejects mismatched vectors", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1], [1, 0])).toBe(0);
  });

  it("ranks relevant material above unrelated material", () => {
    const items = [
      { id: 1, content: "La fotosintesi clorofilliana converte energia luminosa in energia chimica." },
      { id: 2, content: "La tettonica delle placche descrive il movimento delle zolle." }
    ];
    expect(lexicalScore("fotosintesi energia luminosa", items[0].content)).toBeGreaterThan(0);
    expect(rankLexically("fotosintesi energia luminosa", items)[0].item.id).toBe(1);
  });
});

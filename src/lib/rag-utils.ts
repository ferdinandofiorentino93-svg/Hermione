export interface TextChunk {
  pageNumber: number;
  chunkIndex: number;
  content: string;
}

export interface ScoredChunk<T extends { content: string }> {
  item: T;
  score: number;
}

export function chunkDocumentText(text: string, maxChars = 1100, overlapChars = 160): TextChunk[] {
  const pageParts = text.split(/(?=\[Pagina\s+\d+\])/i).map((part) => part.trim()).filter(Boolean);
  const pages = pageParts.length ? pageParts : [text];
  const chunks: TextChunk[] = [];
  let chunkIndex = 0;

  for (const pagePart of pages) {
    const marker = pagePart.match(/^\[Pagina\s+(\d+)\]/i);
    const pageNumber = marker ? Number(marker[1]) : 1;
    const body = pagePart.replace(/^\[Pagina\s+\d+\]\s*/i, "").trim();
    if (!body) continue;

    if (body.length <= maxChars) {
      chunks.push({ pageNumber, chunkIndex: chunkIndex++, content: body });
      continue;
    }

    let start = 0;
    while (start < body.length) {
      let end = Math.min(start + maxChars, body.length);
      if (end < body.length) {
        const boundary = Math.max(
          body.lastIndexOf("\n", end),
          body.lastIndexOf(". ", end),
          body.lastIndexOf("; ", end)
        );
        if (boundary > start + maxChars * 0.62) end = boundary + 1;
      }
      const content = body.slice(start, end).trim();
      if (content) chunks.push({ pageNumber, chunkIndex: chunkIndex++, content });
      if (end >= body.length) break;
      start = Math.max(start + 1, end - overlapChars);
    }
  }
  return chunks;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (!normA || !normB) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function extractPageHint(query: string): number | null {
  const match = query.match(/\\b(?:pagina|pag\\.?|p\\.)\\s*(\\d{1,4})\\b/i);
  if (!match) return null;
  const page = Number(match[1]);
  return Number.isSafeInteger(page) && page > 0 ? page : null;
}

function normalizeWords(text: string): string[] {
  return text.toLocaleLowerCase("it-IT")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2);
}

export function lexicalScore(query: string, content: string): number {
  const queryWords = [...new Set(normalizeWords(query))];
  if (!queryWords.length) return 0;
  const contentWords = normalizeWords(content);
  if (!contentWords.length) return 0;
  const counts = new Map<string, number>();
  for (const word of contentWords) counts.set(word, (counts.get(word) ?? 0) + 1);
  let score = 0;
  for (const word of queryWords) {
    const count = counts.get(word) ?? 0;
    if (count) score += 1 + Math.log(1 + count);
  }
  return score / Math.sqrt(contentWords.length);
}

export function rankLexically<T extends { content: string }>(query: string, items: T[]): ScoredChunk<T>[] {
  return items
    .map((item) => ({ item, score: lexicalScore(query, item.content) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
}

import { invoke } from "@tauri-apps/api/core";
import type Database from "@tauri-apps/plugin-sql";
import { chunkDocumentText, cosineSimilarity, extractPageHint, lexicalScore, rankLexically, type TextChunk } from "./rag-utils";

export const EMBEDDING_MODEL = "nomic-embed-text:latest";

export interface StoredChunk extends TextChunk {
  id: number;
  documentId: number;
  documentName: string;
  embedding: string | null;
  embeddingModel: string | null;
}

export interface RetrievedChunk extends StoredChunk {
  score: number;
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  return invoke<number[][]>("embed_texts", { modelName: EMBEDDING_MODEL, texts });
}

export async function hasEmbeddingModel(): Promise<boolean> {
  try {
    const models = await invoke<{ name: string }[]>("list_ollama_models");
    return models.some((model) => model.name === EMBEDDING_MODEL || model.name.startsWith("nomic-embed-text:"));
  } catch {
    return false;
  }
}

export async function indexDocumentChunks(
  db: Database,
  documentId: number,
  text: string,
  onProgress?: (completed: number, total: number) => void
): Promise<{ chunks: number; embedded: boolean }> {
  const chunks = chunkDocumentText(text);
  await db.execute("DELETE FROM document_chunks WHERE document_id = $1", [documentId]);
  if (!chunks.length) return { chunks: 0, embedded: false };

  const canEmbed = await hasEmbeddingModel();
  const batchSize = 12;
  let completed = 0;
  let embedded = canEmbed;
  for (let offset = 0; offset < chunks.length; offset += batchSize) {
    const batch = chunks.slice(offset, offset + batchSize);
    let vectors: number[][] | null = null;
    if (canEmbed) {
      try {
        vectors = await embedTexts(batch.map((chunk) => chunk.content));
        if (vectors.length !== batch.length) throw new Error("Numero di vettori non coerente con i blocchi.");
      } catch {
        vectors = null;
        embedded = false;
      }
    }

    for (let i = 0; i < batch.length; i += 1) {
      const chunk = batch[i];
      const vector = vectors?.[i];
      await db.execute(
        "INSERT INTO document_chunks (document_id, page_number, chunk_index, content, embedding, embedding_model, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [
          documentId,
          chunk.pageNumber,
          chunk.chunkIndex,
          chunk.content,
          vector ? JSON.stringify(vector) : null,
          vector ? EMBEDDING_MODEL : null,
          new Date().toISOString()
        ]
      );
    }
    completed += batch.length;
    onProgress?.(completed, chunks.length);
  }

  return { chunks: chunks.length, embedded };
}

export async function retrieveRelevantChunks(
  db: Database,
  query: string,
  documentIds: number[] = [],
  topK = 5
): Promise<RetrievedChunk[]> {
  const pageHint = extractPageHint(query);
  const placeholders = documentIds.map((_, index) => "$" + (index + 1)).join(", ");
  const documentFilter = documentIds.length ? "WHERE c.document_id IN (" + placeholders + ")" : "";
  const sql = "SELECT c.id, c.document_id, d.name AS document_name, c.page_number, c.chunk_index, c.content, c.embedding, c.embedding_model " +
    "FROM document_chunks c JOIN documents d ON d.id = c.document_id " +
    documentFilter + " ORDER BY c.document_id, c.chunk_index";
  const rows = await db.select<Array<{
    id: number;
    document_id: number;
    document_name: string;
    page_number: number;
    chunk_index: number;
    content: string;
    embedding: string | null;
    embedding_model: string | null;
  }>>(sql, documentIds);

  if (!rows.length) return [];

  let queryVector: number[] | null = null;
  // A precise page reference can be resolved directly from the indexed page chunks;
  // avoid loading the embedding model for that request.
  if (pageHint === null && rows.some((row) => row.embedding && row.embedding_model === EMBEDDING_MODEL)) {
    try {
      queryVector = (await embedTexts([query]))[0] ?? null;
    } catch {
      queryVector = null;
    }
  }

  const candidates = rows.map((row) => {
    const item: StoredChunk = {
      id: row.id,
      documentId: row.document_id,
      documentName: row.document_name,
      pageNumber: row.page_number,
      chunkIndex: row.chunk_index,
      content: row.content,
      embedding: row.embedding,
      embeddingModel: row.embedding_model
    };
    let score = 0;
    if (queryVector && row.embedding && row.embedding_model === EMBEDDING_MODEL) {
      try {
        score = cosineSimilarity(queryVector, JSON.parse(row.embedding) as number[]);
      } catch {
        score = 0;
      }
    }
    // Preserve the explicitly requested page even when semantic ranking places it lower.
    if (pageHint !== null && row.page_number === pageHint) score += 1.5;
    return { item, score };
  });

  if (queryVector && candidates.some((item) => item.score > 0)) {
    const ranked = candidates.sort((a, b) => b.score - a.score);
    if (pageHint === null) return ranked.slice(0, topK).map(({ item, score }) => ({ ...item, score }));

    // Reserve room for related passages outside the requested page.
    const pageChunks = ranked.filter((entry) => entry.item.pageNumber === pageHint).slice(0, 2);
    const pageIds = new Set(pageChunks.map((entry) => entry.item.id));
    const relatedChunks = ranked.filter((entry) => !pageIds.has(entry.item.id));
    return [...pageChunks, ...relatedChunks].slice(0, topK).map(({ item, score }) => ({ ...item, score }));
  }

  const lexical = rankLexically(query, candidates.map((candidate) => candidate.item))
    .map(({ item, score }) => ({ ...item, score }));
  if (pageHint === null) return lexical.slice(0, topK);

  const requestedPage = rows
    .filter((row) => row.page_number === pageHint)
    .slice(0, 2)
    .map((row) => {
      const item: StoredChunk = {
        id: row.id,
        documentId: row.document_id,
        documentName: row.document_name,
        pageNumber: row.page_number,
        chunkIndex: row.chunk_index,
        content: row.content,
        embedding: row.embedding,
        embeddingModel: row.embedding_model
      };
      return { ...item, score: lexicalScore(query, item.content) + 1.5 };
    });
  const pageIds = new Set(requestedPage.map((item) => item.id));
  return [...requestedPage, ...lexical.filter((item) => !pageIds.has(item.id))].slice(0, topK);
}

export function buildSourceContext(
  chunks: RetrievedChunk[],
  maxChunks = 8,
  maxCharsPerChunk = 1100
): string {
  return chunks.slice(0, maxChunks).map((chunk) => {
    const content = chunk.content.trim();
    let excerpt = content;
    if (content.length > maxCharsPerChunk) {
      let end = content.lastIndexOf(" ", maxCharsPerChunk);
      if (end < maxCharsPerChunk * 0.7) end = maxCharsPerChunk;
      excerpt = content.slice(0, end).trimEnd() + " …";
    }
    return "[Fonte: " + chunk.documentName + ", pagina " + chunk.pageNumber + "]\n" + excerpt;
  }).join("\n\n---\n\n");
}

export async function reindexAllDocuments(
  db: Database,
  onProgress?: (name: string, completed: number, total: number) => void
) {
  const documents = await db.select<Array<{ id: number; name: string; extracted_text: string }>>(
    "SELECT id, name, extracted_text FROM documents ORDER BY id"
  );
  let indexed = 0;
  for (const document of documents) {
    const result = await indexDocumentChunks(
      db,
      document.id,
      document.extracted_text,
      (done, total) => onProgress?.(document.name, done, total)
    );
    indexed += result.chunks;
  }
  return { documents: documents.length, chunks: indexed };
}

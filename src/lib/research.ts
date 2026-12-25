import { invoke } from "@tauri-apps/api/core";
import type { ChatMessage } from "./ollama";

export interface ResearchSource {
  id: string;
  title: string;
  authors: string[];
  year: number | null;
  journal: string;
  publisher: string;
  doi: string;
  url: string;
  abstract_text: string;
  cited_by_count: number | null;
  verification: string;
}

export interface RemoteTutorConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export async function searchVerifiedSources(query: string, limit = 6): Promise<ResearchSource[]> {
  return invoke<ResearchSource[]>("search_verified_sources", {
    query,
    limit: Math.max(1, Math.min(6, limit))
  });
}

export async function askRemoteTutor(
  config: RemoteTutorConfig,
  messages: ChatMessage[]
): Promise<string> {
  return invoke<string>("ask_remote_tutor", {
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    model: config.model,
    messages
  });
}

export function formatResearchContext(sources: ResearchSource[]): string {
  if (!sources.length) return "";
  return sources.map((source) => {
    const authors = source.authors.length ? source.authors.join(", ") : "Autori non indicati nei metadati";
    const abstract = source.abstract_text.slice(0, 6000);
    return [
      "[" + source.id + "]",
      "Titolo: " + source.title,
      "Autori: " + authors,
      "Anno: " + (source.year ?? "non indicato"),
      "Rivista: " + source.journal,
      "Editore: " + source.publisher,
      "DOI: " + source.doi,
      "Citazioni registrate da Crossref: " + (source.cited_by_count ?? "non disponibili"),
      "Abstract: " + abstract,
      "Verifica: " + source.verification
    ].join("\n");
  }).join("\n\n---\n\n");
}

export function formatResearchReferences(sources: ResearchSource[]): string {
  if (!sources.length) {
    return "\n\n---\n\n### Fonti online\nNon sono state trovate fonti accademiche con DOI, metadati corrispondenti e abstract disponibile per questa domanda. Non presentare le informazioni come una ricerca web verificata.";
  }
  const lines = sources.map((source) => {
    const authorList = source.authors.length ? source.authors.slice(0, 3).join(", ") : "Autori non disponibili";
    const suffix = source.authors.length > 3 ? " et al." : "";
    const year = source.year ? " (" + source.year + ")" : "";
    return "- **[" + source.id + "] " + authorList + suffix + year + ".** " +
      source.title + ". *" + source.journal + "*. " + source.publisher +
      ". [DOI: " + source.doi + "](" + source.url + ")\n  - Verifica: DOI e corrispondenza dei metadati confermati interrogando direttamente Crossref. Il record non segnala una ritrattazione; la peer review e la qualità metodologica non sono certificate da questa verifica.";
  });
  return "\n\n---\n\n### Fonti consultate e verificate\n" + lines.join("\n\n") +
    "\n\n*La sintesi online usa gli abstract disponibili e i metadati bibliografici: non implica che sia stato letto o verificato integralmente il testo completo di ogni articolo.*";
}

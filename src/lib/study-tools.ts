import type Database from "@tauri-apps/plugin-sql";
import { askLocalTutor, type ChatMessage } from "./ollama";
import { chunkDocumentText } from "./rag-utils";

interface DocumentRow {
  id: number;
  name: string;
  extracted_text: string;
}

function sourcePages(chunks: Array<{ pageNumber: number; content: string }>) {
  return chunks.map((chunk) => "[Pagina " + chunk.pageNumber + "]\\n" + chunk.content).join("\\n\\n");
}

export async function generateDocumentSummary(
  db: Database,
  documentId: number,
  model: string,
  onProgress?: (completed: number, total: number) => void
): Promise<string> {
  const documents = await db.select<DocumentRow[]>(
    "SELECT id, name, extracted_text FROM documents WHERE id = $1 LIMIT 1",
    [documentId]
  );
  const document = documents[0];
  if (!document) throw new Error("Documento non trovato.");

  const chunks = chunkDocumentText(document.extracted_text, 6500, 0);
  if (!chunks.length) throw new Error("Il documento non contiene testo sufficiente per un riassunto.");

  const batches: Array<typeof chunks> = [];
  for (let i = 0; i < chunks.length; i += 4) batches.push(chunks.slice(i, i + 4));

  const partialSummaries: string[] = [];
  for (let i = 0; i < batches.length; i += 1) {
    const source = sourcePages(batches[i]);
    const messages: ChatMessage[] = [
      {
        role: "system",
        content: "Sei un assistente didattico. Rielabora il materiale senza aggiungere nozioni non presenti nella fonte. Scrivi in italiano semplice ma preciso. Mantieni i termini tecnici, chiariscili e cita i numeri di pagina tra parentesi quadre. Distingui fatti, esempi e definizioni. Se una parte è illeggibile o incompleta, dichiaralo."
      },
      {
        role: "user",
        content: "Rielabora questa parte del documento "" + document.name + "". Produci: 1) sintesi ragionata; 2) concetti e definizioni fondamentali; 3) esempi e collegamenti presenti; 4) possibili punti da approfondire. Non trasformare supposizioni in fatti. Indica le pagine di ogni informazione importante.\\n\\n" + source
      }
    ];
    partialSummaries.push(await askLocalTutor(model, messages));
    onProgress?.(i + 1, batches.length);
  }

  const finalMessages: ChatMessage[] = [
    {
      role: "system",
      content: "Sei un tutor universitario esperto nella didattica. Devi sintetizzare esclusivamente le note fornite, senza inventare contenuti. Scrivi in italiano, in Markdown chiaro e leggibile. Conserva i riferimenti di pagina quando disponibili. Non ripetere gli stessi concetti."
    },
    {
      role: "user",
      content: "Unisci e riorganizza queste sintesi del documento "" + document.name + "". Crea un riassunto finale con: titolo e quadro generale, capitoli/temi principali, concetti chiave, definizioni da conoscere, collegamenti logici, 5 cose da ricordare e 5 domande utili per verificare la comprensione. Segnala esplicitamente le parti che non sono ricostruibili con certezza.\\n\\n" + partialSummaries.map((summary, index) => "## Parte " + (index + 1) + "\\n" + summary).join("\\n\\n")
    }
  ];
  const summary = await askLocalTutor(model, finalMessages);

  await db.execute(
    "INSERT INTO document_summaries (document_id, model, summary, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT(document_id) DO UPDATE SET model = excluded.model, summary = excluded.summary, created_at = excluded.created_at",
    [documentId, model, summary, new Date().toISOString()]
  );
  return summary;
}

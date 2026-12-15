import { useEffect, useRef, useState } from "react";
import { createWorker } from "tesseract.js";
import {
  FileText, FileUp, LoaderCircle, MessageCircle, Search, Sparkles,
  RefreshCw, Trash2, BookOpenText, SearchCheck
} from "lucide-react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { getDatabase } from "../lib/database";
import { indexDocumentChunks, retrieveRelevantChunks, reindexAllDocuments, hasEmbeddingModel, type RetrievedChunk } from "../lib/rag";
import { generateDocumentSummary } from "../lib/study-tools";
import type { LocalModel } from "../lib/ollama";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

interface DocumentRecord {
  id: number;
  name: string;
  page_count: number;
  extracted_text: string;
  created_at: string;
  chunk_count: number;
  summary: string | null;
}

interface Props {
  models: LocalModel[];
  onAskTutor: (name: string, documentId: number, prompt: string) => void;
  onOpenSettings: () => void;
}

export default function Library({ models, onAskTutor, onOpenSettings }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [searchText, setSearchText] = useState("");
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchResults, setSearchResults] = useState<RetrievedChunk[]>([]);
  const [reindexBusy, setReindexBusy] = useState(false);
  const [embeddingReady, setEmbeddingReady] = useState(false);
  const [summaryBusyId, setSummaryBusyId] = useState<number | null>(null);
  const [summaryProgress, setSummaryProgress] = useState("");

  const generatorModel = models.find((model) => !model.name.startsWith("nomic-embed-text:"))?.name;

  async function loadDocuments() {
    try {
      const db = await getDatabase();
      const rows = await db.select<DocumentRecord[]>(
        "SELECT d.id, d.name, d.page_count, d.extracted_text, d.created_at, (SELECT COUNT(*) FROM document_chunks c WHERE c.document_id = d.id) AS chunk_count, (SELECT s.summary FROM document_summaries s WHERE s.document_id = d.id LIMIT 1) AS summary FROM documents d ORDER BY d.created_at DESC"
      );
      setDocuments(rows);
      setEmbeddingReady(await hasEmbeddingModel());
    } catch (error) {
      setMessage("Archivio non disponibile: " + String(error));
    }
  }

  useEffect(() => { void loadDocuments(); }, []);

  async function extractPdf(file: File): Promise<{ text: string; pages: number; ocrPages: number }> {
    const buffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
    const pages: string[] = [];
    let ocrPages = 0;
    let worker: Awaited<ReturnType<typeof createWorker>> | null = null;

    try {
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        setMessage("Lettura PDF: pagina " + pageNumber + " di " + pdf.numPages + "...");
        const page = await pdf.getPage(pageNumber);
        const pageContent = await page.getTextContent();
        let pageText = pageContent.items.map((item) => ("str" in item ? item.str : "")).join(" ").trim();

        if (pageText.replace(/\s/g, "").length < 35) {
          if (!worker) {
            setMessage("Il PDF contiene pagine scansionate. Avvio OCR in italiano...");
            worker = await createWorker("ita", 1, {
              logger: (event) => {
                if (event.status === "recognizing text") {
                  const percent = Math.round((event.progress ?? 0) * 100);
                  setMessage("OCR in corso: pagina " + pageNumber + " di " + pdf.numPages + " (" + percent + "%)...");
                }
              }
            });
          }
          const viewport = page.getViewport({ scale: 1.8 });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Impossibile creare l'immagine temporanea per l'OCR.");
          await page.render({ canvas, canvasContext: context, viewport }).promise;
          const recognition = await worker.recognize(canvas);
          const ocrText = recognition.data.text.trim();
          pageText = [pageText, ocrText].filter(Boolean).join(" ");
          canvas.width = 0;
          canvas.height = 0;
          if (pageText) ocrPages += 1;
        }
        pages.push("[Pagina " + pageNumber + "]\n" + pageText);
      }
    } finally {
      if (worker) await worker.terminate();
    }

    return { text: pages.join("\n\n").trim(), pages: pdf.numPages, ocrPages };
  }

  async function handleFile(file?: File) {
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setMessage("Per ora è supportata l'importazione di file PDF.");
      return;
    }
    setBusy(true);
    setMessage("Preparazione del documento...");
    try {
      const extracted = await extractPdf(file);
      if (!extracted.text) throw new Error("Non è stato possibile estrarre testo dal PDF, nemmeno tramite OCR.");
      const db = await getDatabase();
      const createdAt = new Date().toISOString();
      await db.execute(
        "INSERT INTO documents (name, page_count, extracted_text, created_at) VALUES ($1, $2, $3, $4)",
        [file.name, extracted.pages, extracted.text, createdAt]
      );
      const inserted = await db.select<Array<{ id: number }>>(
        "SELECT id FROM documents WHERE name = $1 AND created_at = $2 ORDER BY id DESC LIMIT 1",
        [file.name, createdAt]
      );
      const documentId = inserted[0]?.id;
      if (!documentId) throw new Error("Documento salvato ma identificativo non recuperabile.");

      setMessage("Documento salvato. Creazione dell'indice di ricerca...");
      const indexed = await indexDocumentChunks(db, documentId, extracted.text, (done, total) => {
        setMessage("Indicizzazione del documento: " + done + " di " + total + " blocchi...");
      });
      const ocrMessage = extracted.ocrPages ? " OCR usato in " + extracted.ocrPages + " pagine." : "";
      const searchMessage = indexed.embedded
        ? " Ricerca semantica pronta."
        : " Ricerca per parole chiave pronta. Installa il modello embedding nelle impostazioni per la ricerca semantica.";
      setMessage("PDF importato: " + extracted.pages + " pagine, " + indexed.chunks + " blocchi." + ocrMessage + searchMessage);
      await loadDocuments();
    } catch (error) {
      setMessage("Importazione non riuscita: " + String(error));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function indexExistingDocument(document: DocumentRecord) {
    setBusy(true);
    setMessage("Aggiorno l'indice di " + document.name + "...");
    try {
      const db = await getDatabase();
      const result = await indexDocumentChunks(db, document.id, document.extracted_text, (done, total) => {
        setMessage("Indicizzazione: " + done + " di " + total + " blocchi...");
      });
      setMessage(result.embedded
        ? "Indice semantico aggiornato per " + document.name + "."
        : "Indice lessicale aggiornato. Installa il modello embedding per la ricerca semantica.");
      await loadDocuments();
    } catch (error) {
      setMessage("Indicizzazione non riuscita: " + String(error));
    } finally {
      setBusy(false);
    }
  }

  async function runReindex() {
    if (!embeddingReady) {
      setMessage("Installa prima nomic-embed-text dalle impostazioni AI.");
      onOpenSettings();
      return;
    }
    setReindexBusy(true);
    try {
      const db = await getDatabase();
      const result = await reindexAllDocuments(db, (name, done, total) => {
        setMessage("Indicizzazione semantica di " + name + ": " + done + "/" + total);
      });
      setMessage("Indice aggiornato: " + result.documents + " documenti e " + result.chunks + " blocchi.");
      await loadDocuments();
    } catch (error) {
      setMessage("Reindicizzazione non riuscita: " + String(error));
    } finally {
      setReindexBusy(false);
    }
  }

  async function searchLibrary() {
    if (!searchText.trim()) return;
    setSearchBusy(true);
    try {
      const db = await getDatabase();
      const results = await retrieveRelevantChunks(db, searchText.trim(), [], 10);
      setSearchResults(results);
      if (!results.length) setMessage("Nessun passaggio pertinente trovato. Prova con parole diverse o importa altri documenti.");
    } catch (error) {
      setMessage("Ricerca non riuscita: " + String(error));
    } finally {
      setSearchBusy(false);
    }
  }

  async function createSummary(document: DocumentRecord) {
    if (!generatorModel) {
      setMessage("Installa prima un modello conversazionale nelle impostazioni AI.");
      onOpenSettings();
      return;
    }
    setSummaryBusyId(document.id);
    setSummaryProgress("Preparazione del documento...");
    try {
      const db = await getDatabase();
      const summary = await generateDocumentSummary(db, document.id, generatorModel, (completed, total) => {
        setSummaryProgress("Rielaborazione delle sezioni " + completed + " di " + total + "...");
      });
      setMessage("Riassunto creato e salvato localmente.");
      await loadDocuments();
      setDocuments((current) => current.map((item) => item.id === document.id ? { ...item, summary } : item));
    } catch (error) {
      setMessage("Riassunto non riuscito: " + String(error));
    } finally {
      setSummaryBusyId(null);
      setSummaryProgress("");
    }
  }

  async function deleteDocument(document: DocumentRecord) {
    if (!window.confirm('Eliminare "' + document.name + '" e i relativi riassunti e indici locali?')) return;
    try {
      const db = await getDatabase();
      await db.execute("DELETE FROM document_chunks WHERE document_id = $1", [document.id]);
      await db.execute("DELETE FROM document_summaries WHERE document_id = $1", [document.id]);
      await db.execute("DELETE FROM documents WHERE id = $1", [document.id]);
      setMessage("Documento eliminato dall'archivio locale.");
      setSearchResults([]);
      await loadDocuments();
    } catch (error) {
      setMessage("Eliminazione non riuscita: " + String(error));
    }
  }

  return (
    <div className="page-stack">
      <section className="page-heading">
        <div><p className="eyebrow">MATERIALI DIDATTICI</p><h1>La tua biblioteca</h1><p className="page-subtitle">Importa dispense, appunti e PDF: Hermione estrae il testo, indicizza i contenuti e li prepara per il tutor e i riassunti.</p></div>
        <div className="library-actions">
          <button className="button button-secondary" disabled={reindexBusy || documents.length === 0} onClick={() => void runReindex()}>{reindexBusy ? <LoaderCircle className="spin" size={16} /> : <RefreshCw size={16} />} Aggiorna indice</button>
          <button className="button button-primary" disabled={busy} onClick={() => inputRef.current?.click()}>{busy ? <LoaderCircle className="spin" size={16} /> : <FileUp size={16} />} {busy ? "Elaborazione..." : "Importa PDF"}</button>
          <input ref={inputRef} className="visually-hidden" type="file" accept=".pdf,application/pdf" onChange={(event) => void handleFile(event.target.files?.[0])} />
        </div>
      </section>

      <div className="privacy-note"><Search size={17} /><span><strong>Elaborazione sul computer.</strong> PDF, testo estratto, embeddings e riassunti sono conservati nel database locale. Per la prima esecuzione OCR, Tesseract.js scarica i dati linguistici italiani; il contenuto del PDF non viene inviato a servizi remoti.</span></div>

      {!embeddingReady && <div className="inline-notice embedding-hint"><SearchCheck size={16} /><span>La ricerca per parole chiave è attiva. Per attivare la ricerca semantica, installa <strong>nomic-embed-text</strong> nelle impostazioni AI e poi aggiorna l'indice.</span><button className="text-button" onClick={onOpenSettings}>Apri impostazioni →</button></div>}
      {message && <div className="inline-notice" role="status">{message}</div>}
      {summaryProgress && <div className="inline-notice" role="status">{summaryProgress}</div>}

      <section className="panel library-search">
        <div className="section-title-row compact"><div><h2>Ricerca intelligente nei materiali</h2><p>Trova i passaggi più pertinenti anche quando non usi esattamente le stesse parole del documento.</p></div></div>
        <form className="library-search-form" onSubmit={(event) => { event.preventDefault(); void searchLibrary(); }}>
          <Search size={18} />
          <input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Es. quali fattori influenzano la biodiversità?" />
          <button className="button button-primary" type="submit" disabled={!searchText.trim() || searchBusy}>{searchBusy ? <LoaderCircle className="spin" size={15} /> : <Search size={15} />} Cerca</button>
        </form>
        {searchResults.length > 0 && <div className="search-results">
          <div className="search-results-heading"><strong>{searchResults.length} passaggi pertinenti</strong><button className="text-button" onClick={() => setSearchResults([])}>Chiudi</button></div>
          {searchResults.map((result) => <article className="search-result" key={result.id}><div><strong>{result.documentName}</strong><span>Pagina {result.pageNumber} · rilevanza {Math.min(100, Math.max(0, result.score * 100)).toFixed(0)}%</span></div><p>{result.content}</p><button className="text-button" onClick={() => onAskTutor(result.documentName, result.documentId, "Spiegami il passaggio a pagina " + result.pageNumber + " e collegalo al resto del documento.")}>Approfondisci con il tutor →</button></article>)}
        </div>}
      </section>

      <section className="panel">
        <div className="section-title-row compact"><div><h2>Documenti importati</h2><p>Apri i riassunti, reindicizza o interroga i materiali con il tutor.</p></div><span className="count-pill">{documents.length} documenti</span></div>
        {documents.length === 0 ? <div className="empty-library"><div className="empty-icon"><FileText size={25} /></div><h3>La biblioteca è ancora vuota</h3><p>Importa una dispensa o un PDF per iniziare a costruire il tuo archivio di studio.</p><button className="button button-secondary" onClick={() => inputRef.current?.click()}><FileUp size={15} /> Scegli un PDF</button></div> : (
          <div className="document-list">
            {documents.map((document) => <article className="document-card" key={document.id}>
              <div className="document-row">
                <div className="document-icon"><FileText size={20} /></div>
                <div className="document-copy"><strong>{document.name}</strong><span>{document.page_count} pagine · {document.chunk_count} blocchi indicizzati · {new Date(document.created_at).toLocaleDateString("it-IT")}</span></div>
                <div className="document-actions">
                  <button className="button button-secondary small" onClick={() => void indexExistingDocument(document)} disabled={busy}><RefreshCw size={14} /> Reindicizza</button>
                  <button className="button button-secondary small" onClick={() => onAskTutor(document.name, document.id, 'Aiutami a studiare il documento "' + document.name + '". Individua gli argomenti principali e chiedimi quale vorrei approfondire.')}><MessageCircle size={14} /> Tutor</button>
                  <button className="icon-button danger" title={"Elimina " + document.name} onClick={() => void deleteDocument(document)}><Trash2 size={16} /></button>
                </div>
              </div>
              <div className="document-secondary-actions">
                <button className="text-button" disabled={summaryBusyId === document.id} onClick={() => void createSummary(document)}>
                  {summaryBusyId === document.id ? <LoaderCircle className="spin" size={14} /> : <Sparkles size={14} />}
                  {document.summary ? "Rigenera riassunto" : "Genera riassunto automatico"}
                </button>
                {document.summary && <details className="summary-details"><summary><BookOpenText size={14} /> Visualizza riassunto</summary><div className="summary-content">{document.summary}</div></details>}
              </div>
            </article>)}
          </div>
        )}
      </section>
      <p className="fine-print">L'OCR viene usato sulle pagine con poco o nessun testo selezionabile. La ricerca semantica usa un modello di embedding locale; senza quel modello resta disponibile la ricerca lessicale. I riferimenti di pagina sono mantenuti per aiutare a risalire alla fonte.</p>
    </div>
  );
}

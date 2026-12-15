import { useEffect, useRef, useState } from "react";
import { FileText, FileUp, LoaderCircle, MessageCircle, Search } from "lucide-react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { getDatabase } from "../lib/database";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

interface DocumentRecord {
  id: number;
  name: string;
  page_count: number;
  extracted_text: string;
  created_at: string;
}

interface Props {
  onAskTutor: (name: string, text: string, prompt: string) => void;
}

export default function Library({ onAskTutor }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function loadDocuments() {
    try {
      const db = await getDatabase();
      const rows = await db.select<DocumentRecord[]>("SELECT id, name, page_count, extracted_text, created_at FROM documents ORDER BY created_at DESC");
      setDocuments(rows);
    } catch (error) {
      setMessage("Archivio non disponibile: " + String(error));
    }
  }

  useEffect(() => { void loadDocuments(); }, []);

  async function handleFile(file?: File) {
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setMessage("Per ora è supportata l'importazione di file PDF.");
      return;
    }
    setBusy(true);
    setMessage("Lettura del PDF in corso...");
    try {
      const buffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
      const pages: string[] = [];
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        const text = content.items.map((item) => ("str" in item ? item.str : "")).join(" ");
        pages.push("[Pagina " + pageNumber + "]\n" + text);
      }
      const extracted = pages.join("\n\n").trim();
      if (!extracted) {
        throw new Error("Non è stato trovato testo selezionabile. Il PDF potrebbe essere una scansione: il supporto OCR verrà aggiunto in una fase successiva.");
      }
      const db = await getDatabase();
      await db.execute(
        "INSERT INTO documents (name, page_count, extracted_text, created_at) VALUES ($1, $2, $3, $4)",
        [file.name, pdf.numPages, extracted, new Date().toISOString()]
      );
      setMessage("Documento importato: " + pdf.numPages + " pagine. Il testo è stato salvato localmente.");
      await loadDocuments();
    } catch (error) {
      setMessage("Importazione non riuscita: " + String(error));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="page-stack">
      <section className="page-heading">
        <div><p className="eyebrow">MATERIALI DIDATTICI</p><h1>La tua biblioteca</h1><p className="page-subtitle">Raccogli dispense e PDF. Il testo viene estratto e archiviato sul tuo computer per poterci studiare.</p></div>
        <button className="button button-primary" disabled={busy} onClick={() => inputRef.current?.click()}>{busy ? <LoaderCircle className="spin" size={16} /> : <FileUp size={16} />} {busy ? "Importazione..." : "Importa PDF"}</button>
        <input ref={inputRef} className="visually-hidden" type="file" accept=".pdf,application/pdf" onChange={(event) => void handleFile(event.target.files?.[0])} />
      </section>

      <div className="privacy-note"><Search size={17} /><span><strong>Elaborazione locale.</strong> In questa versione vengono importati i PDF con testo selezionabile. I PDF scansionati richiederanno il modulo OCR, previsto in una fase successiva.</span></div>

      {message && <div className="inline-notice" role="status">{message}</div>}

      <section className="panel">
        <div className="section-title-row compact"><div><h2>Documenti importati</h2><p>Seleziona un documento per interrogarlo con il tutor.</p></div><span className="count-pill">{documents.length} documenti</span></div>
        {documents.length === 0 ? <div className="empty-library"><div className="empty-icon"><FileText size={25} /></div><h3>La biblioteca è ancora vuota</h3><p>Importa una dispensa o un PDF per iniziare a costruire il tuo archivio di studio.</p><button className="button button-secondary" onClick={() => inputRef.current?.click()}><FileUp size={15} /> Scegli un PDF</button></div> : (
          <div className="document-list">
            {documents.map((document) => <article className="document-row" key={document.id}><div className="document-icon"><FileText size={20} /></div><div className="document-copy"><strong>{document.name}</strong><span>{document.page_count} pagine · importato il {new Date(document.created_at).toLocaleDateString("it-IT")} · testo estratto</span></div><button className="button button-secondary small" onClick={() => onAskTutor(document.name, document.extracted_text, "Aiutami a studiare il documento \"" + document.name + "\". Inizia individuando gli argomenti principali e chiedimi quale vorrei approfondire.")}><MessageCircle size={15} /> Studia con il tutor</button></article>)}
          </div>
        )}
      </section>
      <p className="fine-print">Nota: questa prima versione conserva il testo estratto, non una copia binaria del PDF originale. L'indicizzazione per capitoli, la ricerca semantica tra più documenti e i riassunti con citazioni di pagina più precise sono in programma.</p>
    </div>
  );
}

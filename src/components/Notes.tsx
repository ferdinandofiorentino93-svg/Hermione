import { useEffect, useState } from "react";
import { BookOpen, Check, Plus, Save } from "lucide-react";
import { getDatabase } from "../lib/database";

interface NoteRecord {
  id: number;
  title: string;
  topic: string;
  cues: string;
  notes: string;
  summary: string;
  created_at: string;
}

export default function Notes() {
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [cues, setCues] = useState("");
  const [notes, setNotes] = useState("");
  const [summary, setSummary] = useState("");
  const [saved, setSaved] = useState<NoteRecord[]>([]);
  const [message, setMessage] = useState("");

  async function loadNotes() {
    try {
      const db = await getDatabase();
      const rows = await db.select<NoteRecord[]>("SELECT * FROM notes ORDER BY created_at DESC LIMIT 30");
      setSaved(rows);
    } catch (error) {
      setMessage("Archivio non disponibile: " + String(error));
    }
  }

  useEffect(() => { void loadNotes(); }, []);

  async function saveNote() {
    if (!title.trim() || !notes.trim()) {
      setMessage("Inserisci almeno un titolo e gli appunti principali.");
      return;
    }
    try {
      const db = await getDatabase();
      await db.execute(
        "INSERT INTO notes (title, topic, cues, notes, summary, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
        [title.trim(), topic.trim(), cues.trim(), notes.trim(), summary.trim(), new Date().toISOString()]
      );
      setTitle(""); setTopic(""); setCues(""); setNotes(""); setSummary("");
      setMessage("Appunto salvato sul computer.");
      await loadNotes();
    } catch (error) {
      setMessage("Non è stato possibile salvare: " + String(error));
    }
  }

  return (
    <div className="page-stack">
      <section className="page-heading">
        <div><p className="eyebrow">METODO DI STUDIO</p><h1>Il tuo quaderno</h1><p className="page-subtitle">Impara a selezionare, organizzare e rielaborare le informazioni con il metodo Cornell.</p></div>
        <span className="method-chip"><BookOpen size={15} /> Metodo Cornell</span>
      </section>

      <section className="method-intro">
        <div className="method-step"><span>01</span><div><strong>Ascolta e seleziona</strong><p>Annota idee, dati ed esempi con parole tue. Non trascrivere tutto.</p></div></div>
        <div className="method-step"><span>02</span><div><strong>Formula domande</strong><p>Nella colonna dei richiami scrivi parole chiave e domande che ti aiutino a recuperare le idee.</p></div></div>
        <div className="method-step"><span>03</span><div><strong>Rielabora</strong><p>Chiudi gli appunti e prova a riassumere l'argomento senza copiarlo.</p></div></div>
      </section>

      <section className="panel notes-editor">
        <div className="editor-heading"><div><p className="eyebrow">NUOVO APPUNTO</p><h2>Organizza ciò che hai imparato</h2></div><span className="muted-label">Salvataggio locale</span></div>
        <label className="field-label">Titolo della lezione<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Es. Introduzione alla genetica" /></label>
        <label className="field-label">Corso o argomento<input value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="Es. Biologia molecolare" /></label>
        <div className="cornell-grid">
          <label className="field-label cues-field">Parole chiave e domande<textarea value={cues} onChange={(event) => setCues(event.target.value)} placeholder="Quali sono i concetti da ricordare? Quali domande posso farmi?" rows={10} /></label>
          <label className="field-label notes-field">Appunti principali<textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Scrivi con parole tue le informazioni essenziali, gli esempi e i collegamenti..." rows={10} /></label>
        </div>
        <label className="field-label summary-field">Sintesi finale<textarea value={summary} onChange={(event) => setSummary(event.target.value)} placeholder="In 3–5 frasi: qual è il messaggio centrale della lezione?" rows={4} /></label>
        <div className="editor-footer"><span className="hint-text">Suggerimento: prova a completare la sintesi a libro chiuso.</span><button className="button button-primary" onClick={() => void saveNote()}><Save size={16} /> Salva appunto</button></div>
        {message && <p className="form-message" role="status">{message}</p>}
      </section>

      <section className="panel">
        <div className="section-title-row compact"><div><h2>Appunti recenti</h2><p>Il tuo archivio personale, conservato sul dispositivo.</p></div><span className="count-pill">{saved.length}</span></div>
        {saved.length === 0 ? <div className="empty-state"><Plus size={18} /><span>Non hai ancora salvato appunti. Inizia dalla scheda qui sopra.</span></div> : (
          <div className="notes-list">
            {saved.map((note) => <details className="note-item" key={note.id}><summary><div><strong>{note.title}</strong><span>{note.topic || "Senza corso"} · {new Date(note.created_at).toLocaleDateString("it-IT")}</span></div><Check size={16} /></summary><div className="note-preview"><h4>Parole chiave e domande</h4><p>{note.cues || "—"}</p><h4>Appunti</h4><p>{note.notes}</p><h4>Sintesi</h4><p>{note.summary || "—"}</p></div></details>)}
          </div>
        )}
      </section>
    </div>
  );
}

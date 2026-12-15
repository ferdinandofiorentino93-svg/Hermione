import { useEffect, useMemo, useState } from "react";
import { BookOpen, Check, Plus, Save, Sparkles, Copy, LoaderCircle } from "lucide-react";
import { getDatabase } from "../lib/database";
import { askLocalTutor, type LocalModel } from "../lib/ollama";

interface NoteRecord {
  id: number;
  title: string;
  topic: string;
  cues: string;
  notes: string;
  original_notes: string;
  summary: string;
  reworked_notes: string;
  created_at: string;
}

interface Props {
  models: LocalModel[];
  onOpenSettings: () => void;
}

export default function Notes({ models, onOpenSettings }: Props) {
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [cues, setCues] = useState("");
  const [notes, setNotes] = useState("");
  const [originalNotes, setOriginalNotes] = useState("");
  const [summary, setSummary] = useState("");
  const [reworkedNotes, setReworkedNotes] = useState("");
  const [saved, setSaved] = useState<NoteRecord[]>([]);
  const [message, setMessage] = useState("");
  const [reworking, setReworking] = useState(false);

  const textModels = useMemo(
    () => models.filter((model) => !model.name.startsWith("nomic-embed-text:")),
    [models]
  );
  const model = textModels[0]?.name;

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

  async function reworkNotes() {
    if (!notes.trim()) {
      setMessage("Scrivi prima alcuni appunti da rielaborare.");
      return;
    }
    if (!model) {
      setMessage("Per rielaborare gli appunti devi installare un modello conversazionale locale.");
      onOpenSettings();
      return;
    }

    setReworking(true);
    setMessage("Hermione sta riorganizzando i tuoi appunti...");
    try {
      const response = await askLocalTutor(model, [
        {
          role: "system",
          content: [
            "Sei un tutor universitario e un editor didattico.",
            "Il tuo compito è migliorare la chiarezza e l'organizzazione degli appunti senza sostituire il lavoro intellettuale dello studente.",
            "Usa esclusivamente le informazioni fornite: non aggiungere fatti, definizioni, formule, esempi o citazioni che non siano presenti.",
            "Se una frase è ambigua, incompleta o contraddittoria, segnala il dubbio invece di inventare una soluzione.",
            "Mantieni nomi propri, termini tecnici, date, dati numerici e unità esattamente come forniti.",
            "Scrivi in italiano chiaro e mantieni un livello adeguato al corso universitario."
          ].join("\n")
        },
        {
          role: "user",
          content: [
            "Rielabora i seguenti appunti per renderli più chiari, ordinati e utili allo studio.",
            "Restituisci queste sezioni in Markdown:",
            "1. Appunti riorganizzati: testo ordinato con titoli e punti elenco dove utili, senza perdere informazioni.",
            "2. Concetti e definizioni presenti: solo quelli effettivamente ricavabili dagli appunti.",
            "3. Collegamenti logici: esplicita i collegamenti già contenuti nel materiale, senza crearne di nuovi.",
            "4. Punti da chiarire: elenca passaggi incompleti o ambigui e formula una domanda per ciascuno.",
            "5. Sintesi finale: un breve riepilogo fedele alla fonte.",
            "Non rispondere ai punti da chiarire e non svolgere esercizi al posto dello studente.",
            "",
            "TITOLO: " + (title.trim() || "Appunti senza titolo"),
            "CORSO/ARGOMENTO: " + (topic.trim() || "Non specificato"),
            "PAROLE CHIAVE E DOMANDE:",
            cues.trim() || "(Nessuna indicata)",
            "",
            "APPUNTI ORIGINALI:",
            notes.trim(),
            "",
            "SINTESI SCRITTA DALLO STUDENTE:",
            summary.trim() || "(Non presente)"
          ].join("\n")
        }
      ]);
      setReworkedNotes(response);
      setMessage("Rielaborazione pronta. Controllala, modifica il testo se necessario e poi salva l'appunto.");
    } catch (error) {
      setMessage("Non è stato possibile rielaborare gli appunti: " + String(error));
    } finally {
      setReworking(false);
    }
  }

  function useReworkedNotes() {
    if (!reworkedNotes.trim()) return;
    if (!originalNotes.trim()) setOriginalNotes(notes);
    setNotes(reworkedNotes.trim());
    setMessage("La rielaborazione è ora negli appunti principali. Gli appunti originali resteranno salvati a parte.");
  }

  async function saveNote() {
    if (!title.trim() || !notes.trim()) {
      setMessage("Inserisci almeno un titolo e gli appunti principali.");
      return;
    }
    try {
      const db = await getDatabase();
      await db.execute(
        "INSERT INTO notes (title, topic, cues, notes, summary, reworked_notes, original_notes, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
        [title.trim(), topic.trim(), cues.trim(), notes.trim(), summary.trim(), reworkedNotes.trim(), originalNotes.trim() || notes.trim(), new Date().toISOString()]
      );
      setTitle("");
      setTopic("");
      setCues("");
      setNotes("");
      setOriginalNotes("");
      setSummary("");
      setReworkedNotes("");
      setMessage("Appunto e rielaborazione salvati sul computer.");
      await loadNotes();
    } catch (error) {
      setMessage("Non è stato possibile salvare: " + String(error));
    }
  }

  return (
    <div className="page-stack">
      <section className="page-heading">
        <div><p className="eyebrow">METODO DI STUDIO</p><h1>Il tuo quaderno</h1><p className="page-subtitle">Impara a selezionare, organizzare e rielaborare le informazioni con il metodo Cornell. L'AI può aiutarti a migliorare la forma, ma sarai tu a controllare e approvare il risultato.</p></div>
        <span className="method-chip"><BookOpen size={15} /> Metodo Cornell</span>
      </section>

      <section className="method-intro">
        <div className="method-step"><span>01</span><div><strong>Ascolta e seleziona</strong><p>Annota idee, dati ed esempi con parole tue. Non trascrivere tutto.</p></div></div>
        <div className="method-step"><span>02</span><div><strong>Formula domande</strong><p>Nella colonna dei richiami scrivi parole chiave e domande che ti aiutino a recuperare le idee.</p></div></div>
        <div className="method-step"><span>03</span><div><strong>Rielabora e verifica</strong><p>Chiedi al tutor di migliorare l'organizzazione, controlla il risultato e prova a rispiegare l'argomento senza copiarlo.</p></div></div>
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
        <div className="editor-footer">
          <span className="hint-text">Prova a scrivere prima con parole tue; la rielaborazione è un aiuto da controllare, non una soluzione da accettare automaticamente.</span>
          <div className="notes-editor-actions">
            <button className="button button-secondary" disabled={reworking || !notes.trim()} onClick={() => void reworkNotes()}>
              {reworking ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
              {reworking ? "Rielaborazione..." : "Rielabora con AI"}
            </button>
            <button className="button button-primary" onClick={() => void saveNote()}><Save size={16} /> Salva appunto</button>
          </div>
        </div>

        {reworkedNotes && <section className="reworked-notes">
          <div className="reworked-heading"><div><Sparkles size={16} /><strong>Rielaborazione proposta da Hermione</strong></div><span className="muted-label">Controlla prima di usare</span></div>
          <textarea aria-label="Rielaborazione proposta" rows={14} value={reworkedNotes} onChange={(event) => setReworkedNotes(event.target.value)} />
          <div className="reworked-footer"><span className="hint-text">Verifica che termini, dati e passaggi siano fedeli ai tuoi appunti originali.</span><button className="button button-secondary small" onClick={useReworkedNotes}><Copy size={14} /> Usa come appunti principali</button></div>
        </section>}
        {message && <p className="form-message" role="status">{message}</p>}
      </section>

      <section className="panel">
        <div className="section-title-row compact"><div><h2>Appunti recenti</h2><p>Il tuo archivio personale, conservato sul dispositivo.</p></div><span className="count-pill">{saved.length}</span></div>
        {saved.length === 0 ? <div className="empty-state"><Plus size={18} /><span>Non hai ancora salvato appunti. Inizia dalla scheda qui sopra.</span></div> : (
          <div className="notes-list">
            {saved.map((note) => <details className="note-item" key={note.id}><summary><div><strong>{note.title}</strong><span>{note.topic || "Senza corso"} · {new Date(note.created_at).toLocaleDateString("it-IT")}</span></div><Check size={16} /></summary><div className="note-preview"><h4>Parole chiave e domande</h4><p>{note.cues || "—"}</p><h4>Appunti originali</h4><p>{note.original_notes || note.notes}</p><h4>Appunti principali salvati</h4><p>{note.notes}</p><h4>Sintesi dello studente</h4><p>{note.summary || "—"}</p>{note.reworked_notes && <><h4>Rielaborazione approvata</h4><p>{note.reworked_notes}</p></>}</div></details>)}
          </div>
        )}
      </section>
      <p className="fine-print">La rielaborazione usa il modello locale selezionato. Il modello può omettere o interpretare male alcuni passaggi: controlla sempre la versione proposta prima di adottarla.</p>
    </div>
  );
}

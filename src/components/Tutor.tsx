import { FormEvent, useEffect, useRef, useState } from "react";
import { Bot, BookOpen, CornerDownLeft, LoaderCircle, MessageCircle, Sparkles, UserRound } from "lucide-react";
import { askLocalTutor, type ChatMessage, type LocalModel } from "../lib/ollama";
import { getDatabase } from "../lib/database";
import { buildSourceContext, retrieveRelevantChunks } from "../lib/rag";

interface Props {
  models: LocalModel[];
  documentId: number | null;
  documentName: string;
  initialPrompt: string;
  onOpenSettings: () => void;
}

export default function Tutor({ models, documentId, documentName, initialPrompt, onOpenSettings }: Props) {
  const [model, setModel] = useState(models.find((item) => !item.name.startsWith("nomic-embed-text:"))?.name ?? "");
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: "assistant", content: "Ciao! Sono il tuo tutor di studio. Non sono qui per fare i compiti al posto tuo: ti aiuto a comprendere, ragionare e verificare quello che hai imparato. Puoi chiedermi una spiegazione, un esempio oppure provare a spiegarmi un concetto con parole tue." }
  ]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [retrievalLabel, setRetrievalLabel] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const generative = models.find((item) => !item.name.startsWith("nomic-embed-text:"));
    if (generative && (!model || model.startsWith("nomic-embed-text:"))) setModel(generative.name);
  }, [models, model]);
  useEffect(() => { if (initialPrompt) setDraft(initialPrompt); }, [initialPrompt]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, busy]);

  async function sendMessage(event?: FormEvent) {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || !model || busy) return;
    const updated = [...messages, { role: "user" as const, content: text }];
    setMessages(updated);
    setDraft("");
    setBusy(true);
    setRetrievalLabel("Cerco i passaggi pertinenti nei tuoi materiali...");
    try {
      const db = await getDatabase();
      const relevant = await retrieveRelevantChunks(db, text, documentId ? [documentId] : [], 8);
      const sourceContext = buildSourceContext(relevant);
      setRetrievalLabel(relevant.length
        ? relevant.length + " passaggi recuperati da " + new Set(relevant.map((chunk) => chunk.documentId)).size + " documenti"
        : "Nessun passaggio trovato nell'archivio; risposta basata su conoscenze generali");

      const systemPrompt = [
        "Sei Hermione, un tutor didattico che insegna a studiare in modo attivo.",
        "Spiega in italiano chiaro e progressivo. Definisci i termini tecnici, usa esempi e analogie quando utili.",
        "Non sostituirti allo studente: fai domande di controllo, proponi indizi graduali e incoraggia la rielaborazione personale.",
        "Quando usi i materiali recuperati, cita sempre il documento e la pagina nel formato [Documento, p. N]. Non inventare pagine o citazioni.",
        "Distingui chiaramente le informazioni provenienti dai documenti dalle conoscenze generali. Se le fonti non bastano o sono in conflitto, dichiaralo.",
        sourceContext
          ? "PASSAGGI RECUPERATI DALL'ARCHIVIO LOCALE:\\n\\n" + sourceContext
          : "Nessun passaggio pertinente è stato recuperato dall'archivio. Rispondi usando conoscenze generali e chiarisci che non stai citando un documento specifico."
      ].join("\\n\\n");

      const history = updated.slice(-24);
      const response = await askLocalTutor(model, [
        { role: "system", content: systemPrompt },
        ...history
      ]);
      setMessages((current) => [...current, { role: "assistant", content: response }]);
    } catch (error) {
      setMessages((current) => [...current, { role: "assistant", content: "Non riesco a completare la richiesta. Controlla che Ollama sia avviato, che il modello conversazionale sia installato e che il database sia disponibile.\\n\\nDettaglio: " + String(error) }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tutor-layout">
      <section className="tutor-main panel">
        <div className="tutor-topbar">
          <div className="tutor-identity"><div className="avatar tutor-avatar"><Bot size={19} /></div><div><strong>Tutor didattico</strong><span>{documentId ? "Materiale selezionato: " + documentName : "Ricerca su tutta la biblioteca locale"}</span></div></div>
          {models.filter((item) => !item.name.startsWith("nomic-embed-text:")).length > 0 && <select aria-label="Modello AI" value={model} onChange={(event) => setModel(event.target.value)}>{models.filter((item) => !item.name.startsWith("nomic-embed-text:")).map((item) => <option value={item.name} key={item.name}>{item.name}</option>)}</select>}
        </div>
        {documentId && <div className="context-banner"><BookOpen size={15} /><span>Stai studiando: <strong>{documentName}</strong> · le risposte recuperano i passaggi più pertinenti del documento.</span></div>}
        <div className="chat-messages">
          {messages.map((message, index) => <div className={"chat-line " + (message.role === "user" ? "from-user" : "from-assistant")} key={index}><div className={"avatar " + (message.role === "user" ? "user-avatar" : "tutor-avatar")}>{message.role === "user" ? <UserRound size={16} /> : <Bot size={17} />}</div><div className="chat-bubble"><span className="message-author">{message.role === "user" ? "Tu" : "Hermione"}</span><p>{message.content}</p></div></div>)}
          {busy && <div className="chat-line from-assistant"><div className="avatar tutor-avatar"><Bot size={17} /></div><div className="chat-bubble loading-bubble"><LoaderCircle className="spin" size={17} /> {retrievalLabel || "Sto ragionando sul tuo messaggio..."}</div></div>}
          <div ref={endRef} />
        </div>
        {models.filter((item) => !item.name.startsWith("nomic-embed-text:")).length === 0 ? <div className="no-model-panel"><Sparkles size={20} /><div><strong>Prima installa un modello AI conversazionale</strong><p>Apri le impostazioni per controllare Ollama e scaricare un modello compatibile con il computer.</p><button className="button button-primary small" onClick={onOpenSettings}>Configura AI locale</button></div></div> : (
          <form className="chat-composer" onSubmit={(event) => void sendMessage(event)}>
            <textarea value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Fai una domanda, chiedi un esempio o prova a spiegare un concetto..." rows={2} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }} />
            <button className="send-button" type="submit" disabled={!draft.trim() || busy}><CornerDownLeft size={17} /></button>
            <span className="composer-hint">Invio per inviare · Maiusc + Invio per andare a capo</span>
          </form>
        )}
      </section>
      <aside className="tutor-aside">
        <div className="panel tutor-tip"><div className="tip-icon"><Sparkles size={18} /></div><p className="eyebrow">STUDIA ATTIVAMENTE</p><h3>Prova a spiegare con parole tue</h3><p>Una buona domanda non è soltanto “qual è la risposta?”, ma anche “perché succede?” e “come lo spiegherei a un compagno?”.</p></div>
        <div className="panel tutor-prompts"><h3>Puoi chiedermi di...</h3>{["Spiegarmi questo concetto con un esempio", "Farmi tre domande per verificare se ho capito", "Confrontare due concetti simili", "Aiutarmi a trovare gli errori nel mio ragionamento"].map((item) => <button key={item} onClick={() => setDraft(item)}><MessageCircle size={14} /> {item}</button>)}</div>
        <p className="fine-print">Il tutor usa un modello locale e recupera soltanto i passaggi pertinenti dall'archivio. Se non trova una fonte, segnala che sta rispondendo con conoscenze generali.</p>
      </aside>
    </div>
  );
}

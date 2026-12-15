import { FormEvent, useEffect, useRef, useState } from "react";
import { Bot, BookOpen, CornerDownLeft, LoaderCircle, MessageCircle, Sparkles, UserRound } from "lucide-react";
import { askLocalTutorStream, type ChatMessage, type LocalModel } from "../lib/ollama";
import { getDatabase } from "../lib/database";
import { buildSourceContext, retrieveRelevantChunks } from "../lib/rag";

interface Props {
  models: LocalModel[];
  documentId: number | null;
  documentName: string;
  initialPrompt: string;
  onOpenSettings: () => void;
}

function getDefaultTutorModel(models: LocalModel[]): string {
  return models
    .filter((item) => !item.name.startsWith("nomic-embed-text:"))
    .sort((a, b) => (a.size || Number.MAX_SAFE_INTEGER) - (b.size || Number.MAX_SAFE_INTEGER))[0]?.name ?? "";
}

export default function Tutor({ models, documentId, documentName, initialPrompt, onOpenSettings }: Props) {
  const [model, setModel] = useState(() => getDefaultTutorModel(models));
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: "assistant", content: "Ciao! Sono il tuo tutor di studio. Non sono qui per fare i compiti al posto tuo: ti aiuto a comprendere, ragionare e verificare quello che hai imparato. Puoi chiedermi una spiegazione, un esempio oppure provare a spiegarmi un concetto con parole tue." }
  ]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [retrievalLabel, setRetrievalLabel] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const generative = getDefaultTutorModel(models);
    const modelIsInstalled = models.some((item) => item.name === model && !item.name.startsWith("nomic-embed-text:"));
    if (generative && !modelIsInstalled) setModel(generative);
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
    let responsePlaceholder = false;
    setRetrievalLabel("Cerco i passaggi pertinenti nei tuoi materiali...");
    try {
      const db = await getDatabase();
      // Only a few high-relevance passages are sent to the model.
      const relevant = await retrieveRelevantChunks(db, text, documentId ? [documentId] : [], 4);
      const sourceContext = buildSourceContext(relevant, 4, 850);
      setRetrievalLabel(relevant.length
        ? relevant.length + " passaggi pertinenti trovati. Preparo una risposta sintetica..."
        : "Nessun passaggio trovato. Preparo una risposta basata su conoscenze generali...");

      const systemPrompt = [
        "Sei Hermione, un tutor didattico per lo studio universitario.",
        "Rispondi in italiano, in modo diretto, chiaro e didattico. Apri subito con la risposta, senza lunghi preamboli.",
        "Di norma non superare 180 parole. Usa pochi punti solo quando rendono la spiegazione più chiara; approfondisci se lo studente lo chiede.",
        "Usa soprattutto i passaggi recuperati. Non riassumere l'intero documento se la domanda riguarda un singolo concetto.",
        "Se lo studente cita una pagina, parti da quella pagina e collegala agli altri passaggi pertinenti recuperati.",
        "Quando usi i materiali, cita il documento e la pagina nel formato [Documento, p. N]. Non inventare pagine o citazioni.",
        "Distingui i contenuti delle fonti dalle conoscenze generali. Se le fonti non bastano, dillo chiaramente.",
        "Non aggiungere domande finali o esercizi non richiesti.",
        sourceContext
          ? "PASSAGGI RECUPERATI DALL'ARCHIVIO LOCALE:\n\n" + sourceContext
          : "Nessun passaggio pertinente è stato recuperato dall'archivio. Rispondi usando conoscenze generali e chiarisci che non stai citando un documento specifico."
      ].join("\n\n");

      // Keep at most three recent turns and trim older text; the newest question stays intact.
      const history = updated.slice(-6).map((message, index, list) => ({
        ...message,
        content: index === list.length - 1 ? message.content : message.content.slice(-800)
      }));
      setRetrievalLabel("Contesto pronto. La risposta apparirà qui man mano che viene generata...");
      responsePlaceholder = true;
      setMessages((current) => [...current, { role: "assistant", content: "" }]);
      const response = await askLocalTutorStream(
        model,
        [
          { role: "system", content: systemPrompt },
          ...history
        ],
        (chunk) => {
          setMessages((current) => {
            const lastIndex = current.length - 1;
            const lastMessage = current[lastIndex];
            if (!lastMessage || lastMessage.role !== "assistant") {
              return [...current, { role: "assistant", content: chunk }];
            }
            const next = [...current];
            next[lastIndex] = { ...lastMessage, content: lastMessage.content + chunk };
            return next;
          });
        }
      );
      setMessages((current) => {
        const lastIndex = current.length - 1;
        if (lastIndex >= 0 && current[lastIndex].role === "assistant") {
          const next = [...current];
          next[lastIndex] = { ...next[lastIndex], content: response };
          return next;
        }
        return [...current, { role: "assistant", content: response }];
      });
    } catch (error) {
      const detail = String(error);
      const timeout = /timeout|timed out|superato il limite/i.test(detail);
      const message = timeout
        ? "La risposta ha impiegato troppo tempo. Prova il modello più leggero disponibile in Impostazioni AI oppure riduci la domanda a un singolo passaggio."
        : "Non riesco a completare la richiesta. Controlla che Ollama sia avviato e che il modello conversazionale sia installato.\n\nDettaglio: " + detail;
      setMessages((current) => {
        const lastIndex = current.length - 1;
        if (responsePlaceholder && lastIndex >= 0 && current[lastIndex].role === "assistant") {
          const next = [...current];
          next[lastIndex] = { ...next[lastIndex], content: message };
          return next;
        }
        return [...current, { role: "assistant", content: message }];
      });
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
          {messages.map((message, index) => (
            <div className={"chat-line " + (message.role === "user" ? "from-user" : "from-assistant")} key={index}>
              <div className={"avatar " + (message.role === "user" ? "user-avatar" : "tutor-avatar")}>
                {message.role === "user" ? <UserRound size={16} /> : <Bot size={17} />}
              </div>
              <div className="chat-bubble">
                <span className="message-author">{message.role === "user" ? "Tu" : "Hermione"}</span>
                <p>{message.content}</p>
                {busy && index === messages.length - 1 && message.role === "assistant" && (
                  <small className="streaming-status"><LoaderCircle className="spin" size={12} /> Sto scrivendo...</small>
                )}
              </div>
            </div>
          ))}
          {busy && messages[messages.length - 1]?.role !== "assistant" && (
            <div className="chat-line from-assistant">
              <div className="avatar tutor-avatar"><Bot size={17} /></div>
              <div className="chat-bubble loading-bubble"><LoaderCircle className="spin" size={17} /> {retrievalLabel || "Sto ragionando sul tuo messaggio..."}</div>
            </div>
          )}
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

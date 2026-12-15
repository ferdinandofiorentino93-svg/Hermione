import { FormEvent, useEffect, useRef, useState } from "react";
import { Bot, BookOpen, CornerDownLeft, LoaderCircle, MessageCircle, Sparkles, UserRound } from "lucide-react";
import { askLocalTutorStream, type ChatMessage, type LocalModel } from "../lib/ollama";
import { getDatabase } from "../lib/database";
import { buildSourceContext, retrieveRelevantChunks } from "../lib/rag";
import { getDefaultTutorModelName, getTutorOutputTokenLimit } from "../lib/tutor-utils";

interface Props {
  models: LocalModel[];
  documentId: number | null;
  documentName: string;
  initialPrompt: string;
  onOpenSettings: () => void;
}




function renderTutorInline(text: string) {
  const parts = text.split(/(\\*\\*[^*]+\\*\\*|\\x60[^\\x60]+\\x60)/g).filter(Boolean);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("\x60") && part.endsWith("\x60")) {
      return <code key={index}>{part.slice(1, -1)}</code>;
    }
    return <span key={index}>{part}</span>;
  });
}

function renderTutorMessage(content: string) {
  return content.split(/\\r?\\n/).map((line, index) => {
    if (!line.trim()) return <div className="tutor-message-gap" key={index} />;
    if (line.trim() === "---") return <hr className="tutor-message-divider" key={index} />;

    const heading = line.match(/^#{1,3}\\s+(.+)$/);
    if (heading) {
      return <h4 className="tutor-message-heading" key={index}>{renderTutorInline(heading[1])}</h4>;
    }

    const listItem = line.match(/^\\s*(?:(\\d+)[.)]|[-*])\\s+(.+)$/);
    if (listItem) {
      return (
        <div className="tutor-message-list-item" key={index}>
          <span className="tutor-list-marker">{listItem[1] ?? "•"}</span>
          <span>{renderTutorInline(listItem[2])}</span>
        </div>
      );
    }

    return <p className="tutor-message-paragraph" key={index}>{renderTutorInline(line)}</p>;
  });
}

export default function Tutor({ models, documentId, documentName, initialPrompt, onOpenSettings }: Props) {
  const [model, setModel] = useState(() => getDefaultTutorModelName(models));
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: "assistant", content: "Ciao! Sono il tuo tutor di studio. Non sono qui per fare i compiti al posto tuo: ti aiuto a comprendere, ragionare e verificare quello che hai imparato. Puoi chiedermi una spiegazione, un esempio oppure provare a spiegarmi un concetto con parole tue." }
  ]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [retrievalLabel, setRetrievalLabel] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const generative = getDefaultTutorModelName(models);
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
    let streamedAnswer = "";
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
        "Sii completo ma proporzionato: per domande semplici bastano pochi paragrafi; per richieste ampie come 'parlami di' prepara una spiegazione strutturata con contesto, cause o passaggi principali e conseguenze.",
        "Non imporre un limite fisso di parole. Per una panoramica ampia punta indicativamente a 250-350 parole; arriva a 350-450 solo quando lo studente chiede esplicitamente un approfondimento. Non allungare con ripetizioni.",
        "Concludi il ragionamento e chiudi le frasi: non lasciare sezioni o periodi a metà. Se il limite di generazione non basta, riprendi dal punto esatto senza ripetere quanto già detto.",
        "Usa Markdown semplice per titoli, grassetto ed elenchi; non mostrare i marcatori Markdown come testo letterale.",
        "Usa soprattutto i passaggi recuperati. Non riassumere l'intero documento se la domanda riguarda un singolo concetto.",
        "Se lo studente cita una pagina, parti da quella pagina e collegala agli altri passaggi pertinenti recuperati.",
        "Quando usi i materiali, cita il documento e la pagina nel formato [Documento, p. N]. Non inventare pagine o citazioni.",
        "Distingui i contenuti delle fonti dalle conoscenze generali. Se le fonti non bastano, dillo chiaramente.",
        "Non aggiungere domande finali o esercizi non richiesti.",
        sourceContext
          ? "PASSAGGI RECUPERATI DALL'ARCHIVIO LOCALE:\n\n" + sourceContext
          : "Nessun passaggio pertinente è stato recuperato dall'archivio. Rispondi usando conoscenze generali e chiarisci che non stai citando un documento specifico."
      ].join("\n\n");

      // A compact recent history reduces prompt processing time without losing the current turn.
      const history = updated.slice(-4).map((message, index, list) => ({
        ...message,
        content: index === list.length - 1 ? message.content : message.content.slice(-600)
      }));
      const outputTokenLimit = getTutorOutputTokenLimit(text);
      setRetrievalLabel("Contesto pronto. La risposta apparirà qui man mano che viene generata...");
      responsePlaceholder = true;
      setMessages((current) => [...current, { role: "assistant", content: "" }]);
      const requestMessages = [
        { role: "system" as const, content: systemPrompt },
        ...history
      ];
      const appendChunk = (chunk: string) => {
        streamedAnswer += chunk;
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
      };

      let response = "";
      try {
        response = await askLocalTutorStream(model, requestMessages, appendChunk, outputTokenLimit);
      } catch (streamError) {
        const streamDetail = String(streamError);
        const canContinue = /STREAM_INCOMPLETE|OUTPUT_LIMIT/.test(streamDetail) && streamedAnswer.trim().length >= 100;
        if (!canContinue) throw streamError;

        setRetrievalLabel("Completo la risposta dal punto in cui si è interrotta...");
        const continuationMessages: ChatMessage[] = [
          {
            role: "system",
            content: systemPrompt + "\n\nLa risposta precedente è stata interrotta. Continua esattamente dal punto in cui si ferma il testo dell'assistente: non ripetere introduzione, titoli o concetti già esposti. Completa le sezioni mancanti e termina con una conclusione."
          },
          ...history,
          { role: "assistant", content: streamedAnswer },
          { role: "user", content: "Continua la risposta dal punto esatto in cui si è interrotta e portala a termine senza ripetizioni." }
        ];

        try {
          await askLocalTutorStream(
            model,
            continuationMessages,
            appendChunk,
            Math.min(512, outputTokenLimit)
          );
          response = streamedAnswer;
        } catch (continuationError) {
          const partialMessage = streamedAnswer +
            "\n\n⚠️ La risposta è rimasta parziale perché Ollama ha interrotto anche il completamento. Controlla che il modello sia ancora attivo e riprova.";
          setMessages((current) => {
            const lastIndex = current.length - 1;
            if (lastIndex >= 0 && current[lastIndex].role === "assistant") {
              const next = [...current];
              next[lastIndex] = { ...next[lastIndex], content: partialMessage };
              return next;
            }
            return [...current, { role: "assistant", content: partialMessage }];
          });
          return;
        }
      }

      const completedResponse = response || streamedAnswer;
      setMessages((current) => {
        const lastIndex = current.length - 1;
        if (lastIndex >= 0 && current[lastIndex].role === "assistant") {
          const next = [...current];
          next[lastIndex] = { ...next[lastIndex], content: completedResponse };
          return next;
        }
        return [...current, { role: "assistant", content: completedResponse }];
      });
    } catch (error) {
      const detail = String(error);
      const timeout = /timeout|timed out|superato il limite/i.test(detail);
      const message = timeout
        ? "La risposta ha impiegato troppo tempo. Prova il modello più leggero disponibile in Impostazioni AI oppure riduci la domanda a un singolo passaggio."
        : "Non riesco a completare la richiesta. Controlla che Ollama sia avviato e che il modello conversazionale sia installato.\n\nDettaglio: " + detail;
      const visibleError = streamedAnswer.trim()
        ? streamedAnswer + "\n\n⚠️ La risposta si è interrotta prima del completamento. Il testo sopra è parziale: riprova la richiesta oppure scegli un modello più adatto in Impostazioni AI."
        : message;
      setMessages((current) => {
        const lastIndex = current.length - 1;
        if (responsePlaceholder && lastIndex >= 0 && current[lastIndex].role === "assistant") {
          const next = [...current];
          next[lastIndex] = { ...next[lastIndex], content: visibleError };
          return next;
        }
        return [...current, { role: "assistant", content: visibleError }];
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
                <div className="tutor-message-content">{renderTutorMessage(message.content)}</div>
                {busy && index === messages.length - 1 && message.role === "assistant" && (
                  <small className="streaming-status"><LoaderCircle className="spin" size={12} /> {retrievalLabel || "Sto scrivendo..."}</small>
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

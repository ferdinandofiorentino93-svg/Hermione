import { FormEvent, useEffect, useRef, useState } from "react";
import { Bot, BookOpen, CornerDownLeft, LoaderCircle, MessageCircle, Sparkles, UserRound, Globe2, Focus, Settings2, ShieldCheck } from "lucide-react";
import { askLocalTutorStream, type ChatMessage, type LocalModel } from "../lib/ollama";
import { getDatabase } from "../lib/database";
import { buildSourceContext, retrieveRelevantChunks } from "../lib/rag";
import { getDefaultTutorModelName, getTutorOutputTokenLimit } from "../lib/tutor-utils";
import { askRemoteTutor, formatResearchContext, formatResearchReferences, searchVerifiedSources, type RemoteTutorConfig, type ResearchSource } from "../lib/research";

interface Props {
  models: LocalModel[];
  documentId: number | null;
  documentName: string;
  initialPrompt: string;
  mobile?: boolean;
  onOpenSettings: () => void;
}




function renderTutorInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|\x60[^\x60]+\x60|\[[^\]]+\]\(https:\/\/[^)]+\))/g).filter(Boolean);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("\x60") && part.endsWith("\x60")) {
      return <code key={index}>{part.slice(1, -1)}</code>;
    }
    const link = part.match(/^\[([^\]]+)\]\((https:\/\/[^)]+)\)$/);
    if (link) {
      return <a key={index} href={link[2]} target="_blank" rel="noopener noreferrer">{link[1]}</a>;
    }
    return <span key={index}>{part}</span>;
  });
}

function renderTutorMessage(content: string) {
  return content.split(/\r?\n/).map((line, index) => {
    if (!line.trim()) return <div className="tutor-message-gap" key={index} />;
    if (line.trim() === "---") return <hr className="tutor-message-divider" key={index} />;

    const heading = line.match(/^#{1,3}\s+(.+)$/);
    if (heading) {
      return <h4 className="tutor-message-heading" key={index}>{renderTutorInline(heading[1])}</h4>;
    }

    const listItem = line.match(/^\s*(?:(\d+)[.)]|[-*])\s+(.+)$/);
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

const REMOTE_CONFIG_KEY = "hermione.remoteTutor.v1";

function readRemoteConfig(): RemoteTutorConfig {
  const fallback: RemoteTutorConfig = { baseUrl: "https://api.openai.com/v1", apiKey: "", model: "" };
  try {
    const saved = localStorage.getItem(REMOTE_CONFIG_KEY);
    if (!saved) return fallback;
    const parsed = JSON.parse(saved) as Partial<RemoteTutorConfig>;
    return {
      baseUrl: typeof parsed.baseUrl === "string" ? parsed.baseUrl : fallback.baseUrl,
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
      model: typeof parsed.model === "string" ? parsed.model : ""
    };
  } catch {
    return fallback;
  }
}

export default function Tutor({ models, documentId, documentName, initialPrompt, mobile = false, onOpenSettings }: Props) {
  const [model, setModel] = useState(() => getDefaultTutorModelName(models));
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: "assistant", content: "Ciao! Sono il tuo tutor di studio. Non sono qui per fare i compiti al posto tuo: ti aiuto a comprendere, ragionare e verificare quello che hai imparato. Puoi chiedermi una spiegazione, un esempio oppure provare a spiegarmi un concetto con parole tue." }
  ]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [retrievalLabel, setRetrievalLabel] = useState("");
  const [researchMode, setResearchMode] = useState(true);
  const [focusMode, setFocusMode] = useState(false);
  const [remoteConfig, setRemoteConfig] = useState<RemoteTutorConfig>(() => readRemoteConfig());
  const [showRemoteConfig, setShowRemoteConfig] = useState(mobile);
  const [configMessage, setConfigMessage] = useState("");
  const remoteReady = Boolean(remoteConfig.baseUrl.trim() && remoteConfig.apiKey.trim() && remoteConfig.model.trim());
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
    if (!text || (!model && !remoteReady) || busy) return;
    const updated = [...messages, { role: "user" as const, content: text }];
    setMessages(updated);
    setDraft("");
    setBusy(true);
    let responsePlaceholder = false;
    let streamedAnswer = "";
    setRetrievalLabel(researchMode
      ? "Cerco nei tuoi PDF e verifico fonti scientifiche sul web..."
      : "Cerco i passaggi pertinenti nei tuoi materiali...");
    try {
      const db = await getDatabase();
      // Recover only a small number of the most relevant local passages.
      const relevant = await retrieveRelevantChunks(db, text, documentId ? [documentId] : [], 5);
      const sourceContext = buildSourceContext(relevant, 5, 950);
      let researchSources: ResearchSource[] = [];
      let researchError = "";
      if (researchMode) {
        try {
          researchSources = await searchVerifiedSources(text, 3);
        } catch (error) {
          researchError = String(error);
        }
      }
      const researchContext = formatResearchContext(researchSources);
      const evidenceContext = [
        sourceContext ? "PASSAGGI DAI PDF PERSONALI:\n" + sourceContext : "",
        researchContext ? "ARTICOLI ACCADEMICI CON DOI VERIFICATO:\n" + researchContext : ""
      ].filter(Boolean).join("\n\n====================\n\n");
      setRetrievalLabel(
        (relevant.length ? relevant.length + " passaggi nei PDF" : "nessun passaggio nei PDF") +
        (researchMode ? " · " + researchSources.length + " articoli verificati" : "") +
        ". Preparo la risposta..."
      );

      const systemPrompt = [
        "Sei Hermione, un tutor didattico per lo studio universitario.",
        "Rispondi in italiano, in modo diretto, chiaro e didattico. Apri subito con la risposta, senza lunghi preamboli.",
        "Sii completo ma proporzionato: per domande semplici bastano pochi paragrafi; per richieste ampie come 'parlami di' prepara una spiegazione strutturata con contesto, cause o passaggi principali e conseguenze.",
        "Non imporre un limite fisso di parole. Per una panoramica ampia punta indicativamente a 250-350 parole; arriva a 350-450 solo quando lo studente chiede esplicitamente un approfondimento. Non allungare con ripetizioni.",
        "Concludi il ragionamento e chiudi le frasi: non lasciare sezioni o periodi a metà. Se il limite di generazione non basta, riprendi dal punto esatto senza ripetere quanto già detto.",
        "Usa Markdown semplice per titoli, grassetto ed elenchi; non mostrare i marcatori Markdown come testo letterale.",
        "Usa soltanto le prove realmente presenti nel contesto fornito per le affermazioni presentate come documentate. Distingui sempre i PDF personali dagli articoli trovati online.",
        "Quando usi i PDF, cita il documento e la pagina nel formato [Documento, p. N]. Non inventare pagine o citazioni.",
        "Quando usi un articolo accademico online, cita solo il suo identificativo [S1], [S2] ecc. e solo se il contenuto fornito sostiene davvero l'affermazione.",
        "Non inventare autori, titoli, riviste, date, DOI, URL, risultati o citazioni. Non citare fonti non incluse nel contesto.",
        "La verifica Crossref conferma corrispondenza del DOI, titolo e rivista nel record diretto e controlla che non vi sia una ritrattazione segnalata. NON dimostra peer review, qualità metodologica o assenza di conflitti: non dichiarare queste proprietà come verificate.",
        "Se le fonti sono insufficienti, indirette o discordanti, evidenzia i limiti e non colmare le lacune con supposizioni. Se non trovi fonti adeguate, dillo chiaramente.",
        "Per risposte scientifiche ampie struttura: risposta, spiegazione, evidenze, limiti/incertezze e collegamenti tra fonti. Non inventare una bibliografia.",
        "Non aggiungere domande finali o esercizi non richiesti.",
        evidenceContext
          ? evidenceContext
          : "Nessun passaggio di documenti o articolo verificato è stato recuperato. Non simulare una ricerca riuscita: dichiara che le fonti disponibili non bastano a fornire una risposta verificata."
        ,researchError ? "AVVISO DI RICERCA: la ricerca esterna non è riuscita: " + researchError + ". Non fingere che sia stata completata." : ""
      ].join("\n\n");

      // A compact recent history reduces prompt processing time without losing the current turn.
      const history = updated.slice(-4).map((message, index, list) => ({
        ...message,
        content: index === list.length - 1 ? message.content : message.content.slice(-600)
      }));
      if (researchMode && relevant.length === 0 && researchSources.length === 0) {
        const noEvidence = researchError
          ? "Non posso formulare una risposta verificata: la ricerca esterna non è riuscita e non ho trovato passaggi pertinenti nella tua biblioteca. Dettaglio tecnico: " + researchError
          : "Non posso formulare una risposta verificata: non ho trovato articoli accademici con DOI e abstract verificabili né passaggi pertinenti nei PDF. Non invento fonti o riferimenti.";
        setRetrievalLabel(researchError ? "Ricerca non disponibile." : "Nessuna fonte verificabile trovata.");
        setMessages((current) => [...current, {
          role: "assistant",
          content: noEvidence + (researchError ? "" : formatResearchReferences([]))
        }]);
        return;
      }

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
      if (remoteReady) {
        setRetrievalLabel("Invio il contesto verificato al modello AI online...");
        response = await askRemoteTutor(remoteConfig, requestMessages);
      } else {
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
        } catch {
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
      }

      const completedResponse = (response || streamedAnswer) + (researchMode ? formatResearchReferences(researchSources) : "");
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
        ? "La risposta ha impiegato troppo tempo. Prova un modello remoto più rapido oppure riduci la domanda a un singolo passaggio."
        : "Non riesco a completare la richiesta. Verifica la connessione, l'endpoint AI e il modello configurato oppure controlla che Ollama sia avviato.\n\nDettaglio: " + detail;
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
    <div className={"tutor-layout" + (focusMode ? " focus-mode" : "")}>
      <section className="tutor-main panel">
        <div className="tutor-topbar">
          <div className="tutor-identity"><div className="avatar tutor-avatar"><Bot size={19} /></div><div><strong>Tutor didattico</strong><span>{documentId ? "Materiale selezionato: " + documentName : "Ricerca su tutta la biblioteca locale"}</span></div></div>
          <div className="tutor-controls">
            <button type="button" className={"tutor-mode-button" + (researchMode ? " selected" : "")} onClick={() => setResearchMode((value) => !value)} title="Attiva o disattiva la ricerca accademica verificata">
              <Globe2 size={15} /> <span>Ricerca verificata</span><strong>{researchMode ? "ON" : "OFF"}</strong>
            </button>
            <button type="button" className={"tutor-mode-button" + (focusMode ? " selected" : "")} onClick={() => setFocusMode((value) => !value)} title="Attiva o disattiva la modalità Focus">
              <Focus size={15} /> <span>Focus</span>
            </button>
            <button type="button" className="tutor-mode-button" onClick={() => setShowRemoteConfig((value) => !value)} title="Configura il modello AI online">
              <Settings2 size={15} /> <span>IA online</span>
            </button>
          </div>
          {models.filter((item) => !item.name.startsWith("nomic-embed-text:")).length > 0 && <select aria-label="Modello AI locale" value={model} onChange={(event) => setModel(event.target.value)}>{models.filter((item) => !item.name.startsWith("nomic-embed-text:")).map((item) => <option value={item.name} key={item.name}>{item.name}</option>)}</select>}
        </div>
        {researchMode && <div className="research-quality-note"><ShieldCheck size={14} /><span>Ricerca bibliografica: Crossref ed Europe PMC. Verifico DOI e corrispondenza dei metadati, escludo le ritrattazioni segnalate e richiedo un abstract; questo controllo non certifica la peer review né sostituisce la lettura del testo integrale.</span></div>}
        {showRemoteConfig && <section className="remote-ai-config">
          <div className="remote-ai-heading"><div><strong>Configura il Tutor IA online</strong><span>Usa un endpoint compatibile con le API OpenAI. Necessari endpoint, modello e chiave API del servizio scelto.</span></div></div>
          <div className="remote-ai-fields">
            <label>Endpoint API<input value={remoteConfig.baseUrl} onChange={(event) => setRemoteConfig((current) => ({ ...current, baseUrl: event.target.value }))} placeholder="https://api.openai.com/v1" autoComplete="url" /></label>
            <label>Nome modello<input value={remoteConfig.model} onChange={(event) => setRemoteConfig((current) => ({ ...current, model: event.target.value }))} placeholder="Nome del modello del provider" /></label>
            <label className="remote-key-field">Chiave API<input type="password" value={remoteConfig.apiKey} onChange={(event) => setRemoteConfig((current) => ({ ...current, apiKey: event.target.value }))} placeholder="Incolla la chiave API" autoComplete="off" /></label>
          </div>
          <div className="remote-ai-actions">
            <button className="button button-primary small" type="button" onClick={() => {
              if (!remoteConfig.baseUrl.trim() || !remoteConfig.model.trim() || !remoteConfig.apiKey.trim()) {
                setConfigMessage("Completa endpoint, modello e chiave API.");
                return;
              }
              try {
                localStorage.setItem(REMOTE_CONFIG_KEY, JSON.stringify(remoteConfig));
                setConfigMessage("Configurazione salvata su questo dispositivo.");
                setShowRemoteConfig(false);
              } catch {
                setConfigMessage("Non è stato possibile salvare la configurazione sul dispositivo.");
              }
            }}>Salva configurazione</button>
            <button className="button button-secondary small" type="button" onClick={() => {
              localStorage.removeItem(REMOTE_CONFIG_KEY);
              setRemoteConfig({ baseUrl: "https://api.openai.com/v1", apiKey: "", model: "" });
              setConfigMessage("Chiave e configurazione rimosse da questo dispositivo.");
            }}>Rimuovi chiave</button>
            {configMessage && <span role="status">{configMessage}</span>}
          </div>
          <p>La chiave resta nelle preferenze locali dell'app e viene inviata solo all'endpoint configurato. In questa versione lo spazio di archiviazione locale WebView non è cifrato: usa una chiave dedicata e revocabile, non una password personale.</p>
        </section>}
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
        {models.filter((item) => !item.name.startsWith("nomic-embed-text:")).length === 0 && !remoteReady ? <div className="no-model-panel"><Sparkles size={20} /><div><strong>Configura un modello AI per iniziare</strong><p>{mobile ? "Sul tablet il tutor utilizza un servizio AI online. Inserisci endpoint, modello e chiave API." : "Puoi usare Ollama in locale oppure configurare un servizio AI online."}</p><button className="button button-primary small" onClick={() => setShowRemoteConfig(true)}>Configura Tutor IA online</button>{!mobile && <button className="button button-secondary small" onClick={onOpenSettings}>Configura AI locale</button>}</div></div> : (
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

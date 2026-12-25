import { useEffect, useMemo, useState } from "react";
import { Cpu, Download, RefreshCw, Search as SearchIcon, ShieldCheck, Trash2, Wifi, WifiOff, MemoryStick, Monitor } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import type { LocalModel } from "../lib/ollama";

interface HardwareProfile {
  os_name: string;
  cpu_name: string;
  logical_cores: number;
  total_ram_gb: number;
  available_ram_gb: number;
  gpu_name: string | null;
  gpu_vram_gb: number | null;
  recommended_model: string;
  recommendation_reason: string;
}

interface Props {
  available: boolean;
  version: string | null;
  models: LocalModel[];
  onRefresh: () => Promise<void>;
}

const catalog = [
  { name: "Qwen 3.5 0.8B", tag: "qwen3.5:0.8b", size: "1,2–1,3 GB", tier: "Molto leggero", note: "Per PC con risorse limitate" },
  { name: "Qwen 3.5 2B", tag: "qwen3.5:2b", size: "2,7–3,1 GB", tier: "Leggero", note: "Primo modello da provare" },
  { name: "Qwen 3.5 4B", tag: "qwen3.5:4b", size: "3,3–4,0 GB", tier: "Intermedio", note: "Più capacità, richiede più memoria" },
  { name: "Qwen 3.5 9B", tag: "qwen3.5:9b", size: "6,6–7,6 GB", tier: "Impegnativo", note: "Per computer più prestanti" },
  { name: "Gemma 4 E2B", tag: "gemma4:e2b", size: "4,6–7,5 GB", tier: "Intermedio", note: "Alternativa multimodale" }
];

function formatSize(bytes: number) {
  if (!bytes) return "Dimensione non disponibile";
  return (bytes / (1024 ** 3)).toFixed(1) + " GB";
}

export default function ModelSettings({ available, version, models, onRefresh }: Props) {
  const [selected, setSelected] = useState("qwen3.5:2b");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [embeddingBusy, setEmbeddingBusy] = useState(false);
  const [hardware, setHardware] = useState<HardwareProfile | null>(null);
  const [hardwareBusy, setHardwareBusy] = useState(false);
  const [hardwareError, setHardwareError] = useState("");
  const isAndroid = /Android/i.test(navigator.userAgent);
  const ollamaDownloadUrl = "https://ollama.com/download";
  const installed = useMemo(() => new Set(models.map((model) => model.name)), [models]);
  const embeddingInstalled = installed.has("nomic-embed-text:latest") || [...installed].some((name) => name.startsWith("nomic-embed-text:"));

  async function refreshHardware() {
    setHardwareBusy(true);
    setHardwareError("");
    try {
      const profile = await invoke<HardwareProfile>("get_hardware_profile");
      setHardware(profile);
    } catch (error) {
      setHardwareError(String(error));
    } finally {
      setHardwareBusy(false);
    }
  }

  useEffect(() => {
    void refreshHardware();
  }, []);

  async function handleInstall() {
    setBusy(true);
    setMessage("Download in corso. Il modello può occupare diversi gigabyte...");
    try {
      await invoke<string>("pull_ollama_model", { modelName: selected });
      await onRefresh();
      setMessage("Modello installato correttamente.");
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleInstallEmbedding() {
    setEmbeddingBusy(true);
    setMessage("Download del modello per la ricerca semantica in corso...");
    try {
      await invoke<string>("pull_ollama_model", { modelName: "nomic-embed-text:latest" });
      await onRefresh();
      setMessage("Modello di embedding installato. Ora puoi indicizzare i PDF dalla Biblioteca.");
    } catch (error) {
      setMessage(String(error));
    } finally {
      setEmbeddingBusy(false);
    }
  }

  async function handleDelete(modelName: string) {
    if (!window.confirm("Vuoi eliminare il modello " + modelName + " dal computer?")) return;
    try {
      await invoke("delete_ollama_model", { modelName });
      await onRefresh();
      setMessage("Modello eliminato.");
    } catch (error) {
      setMessage(String(error));
    }
  }

  return (
    <div className="page-stack">
      <section className="page-heading">
        <div>
          <p className="eyebrow">PERSONALIZZAZIONE</p>
          <h1>Modelli AI locali</h1>
          <p className="page-subtitle">{isAndroid ? "Il tablet può usare Hermione con un servizio AI online. Per usare Ollama, installalo su un computer Windows, macOS o Linux che farà da server." : "Scegli il modello che il tuo computer può eseguire. I modelli restano sul tuo dispositivo."}</p>
        </div>
        <button className="button button-secondary" onClick={() => void onRefresh()}><RefreshCw size={16} /> Controlla</button>
      </section>

      <section className="panel hardware-card">
        <div className="section-title-row compact">
          <div><h2>Analisi del computer</h2><p>Hermione usa questi dati per suggerire un modello iniziale più adatto alle risorse disponibili.</p></div>
          <button className="button button-secondary small" disabled={hardwareBusy} onClick={() => void refreshHardware()}>{hardwareBusy ? <RefreshCw className="spin" size={14} /> : <RefreshCw size={14} />} Rileva di nuovo</button>
        </div>
        {hardwareBusy && !hardware ? <p className="empty-state">Rilevamento di RAM e processore...</p> : hardware ? (
          <>
            <div className="hardware-specs">
              <div><MemoryStick size={17} /><span>RAM totale</span><strong>{hardware.total_ram_gb.toFixed(1)} GB</strong><small>{hardware.available_ram_gb.toFixed(1)} GB disponibili ora</small></div>
              <div><Cpu size={17} /><span>Processore</span><strong>{hardware.logical_cores} core logici</strong><small>{hardware.cpu_name}</small></div>
              <div><Monitor size={17} /><span>Scheda grafica</span><strong>{hardware.gpu_name ?? "Non rilevata"}</strong><small>{hardware.gpu_vram_gb === null ? "VRAM non disponibile" : hardware.gpu_vram_gb.toFixed(1) + " GB VRAM NVIDIA"}</small></div>
            </div>
            <div className="hardware-recommendation">
              <div>
                <span>Modello consigliato per iniziare</span>
                <strong>{catalog.find((model) => model.tag === hardware.recommended_model)?.name ?? hardware.recommended_model}</strong>
                <p>{hardware.recommendation_reason}</p>
              </div>
              <button className="button button-primary small" onClick={() => setSelected(hardware.recommended_model)}>Seleziona questo modello</button>
            </div>
            <p className="fine-print hardware-footnote">Rilevamento GPU dedicato limitato a NVIDIA quando nvidia-smi è disponibile. Per GPU AMD/Apple il suggerimento usa soprattutto RAM e CPU. La velocità effettiva dipende anche dal contesto, dalla quantizzazione e dai programmi aperti.</p>
          </>
        ) : <div className="inline-notice">{hardwareError || "Non è stato possibile leggere le caratteristiche del computer."}</div>}
      </section>

      <section className={"connection-card " + (available ? "connected" : "disconnected")}>
        <div className="connection-icon">{available ? <Wifi size={20} /> : <WifiOff size={20} />}</div>
        <div className="connection-copy">
          <strong>{available ? "Ollama è collegato" : isAndroid ? "Installa Ollama su un computer" : "Ollama non è raggiungibile"}</strong>
          <span>{available
            ? "Versione " + (version ?? "rilevata") + " · server locale 127.0.0.1:11434"
            : isAndroid
              ? "Ollama non dispone di un'app Android ufficiale. Apri la pagina ufficiale e scaricalo sul computer Windows, macOS o Linux che userai come server AI."
              : "Scarica Ollama per il tuo sistema operativo. Dopo l'installazione, avvialo e torna qui per premere «Controlla»."}</span>
        </div>
        {!available && <a className="button button-primary" href={ollamaDownloadUrl} target="_blank" rel="noopener noreferrer" aria-label="Apri la pagina ufficiale per scaricare Ollama"><Download size={16} /> {isAndroid ? "Vai al download di Ollama" : "Scarica Ollama"}</a>}
      </section>

      <div className="section-title-row">
        <div><h2>Modelli disponibili</h2><p>Le dimensioni sono indicative e possono variare in base alla quantizzazione.</p></div>
        <span className="count-pill">{models.length} installati</span>
      </div>

      <div className="model-grid">
        {catalog.map((model) => {
          const isInstalled = installed.has(model.tag);
          return (
            <button key={model.tag} className={"model-card " + (selected === model.tag ? "selected" : "")} onClick={() => setSelected(model.tag)}>
              <div className="model-card-top"><span className="model-tier">{model.tier}</span>{isInstalled && <span className="installed-label"><ShieldCheck size={13} /> Installato</span>}</div>
              <strong>{model.name}</strong>
              <span className="model-tag">{model.tag}</span>
              <p>{model.note}</p>
              <span className="model-size"><Download size={13} /> {model.size}</span>
            </button>
          );
        })}
      </div>

      <section className="panel embedding-panel">
        <div className="panel-icon"><SearchIcon size={20} /></div>
        <div className="install-copy">
          <h3>Ricerca semantica nei documenti</h3>
          <p>nomic-embed-text:latest · circa 274 MB</p>
          <span>È un modello leggero dedicato alla ricerca per significato. Non sostituisce il modello conversazionale.</span>
        </div>
        <button className="button button-secondary" disabled={!available || embeddingBusy || embeddingInstalled} onClick={() => void handleInstallEmbedding()}>
          {embeddingBusy ? <RefreshCw className="spin" size={16} /> : <Download size={16} />}
          {embeddingBusy ? "Download..." : embeddingInstalled ? "Installato" : "Installa ricerca"}
        </button>
      </section>

      <section className="panel install-panel">
        <div className="panel-icon"><Cpu size={21} /></div>
        <div className="install-copy">
          <h3>Gestisci il modello selezionato</h3>
          <p>{selected} · {catalog.find((model) => model.tag === selected)?.size}</p>
          <span>Il download richiede una connessione Internet. Dopo l'installazione, l'inferenza avviene localmente.</span>
        </div>
        <button className="button button-primary" disabled={!available || busy || installed.has(selected)} onClick={() => void handleInstall()}>
          {busy ? <RefreshCw className="spin" size={16} /> : <Download size={16} />}
          {busy ? "Download..." : installed.has(selected) ? "Già installato" : "Scarica modello"}
        </button>
      </section>

      {message && <div className="inline-notice" role="status">{message}</div>}

      <section className="panel">
        <div className="section-title-row compact"><div><h2>Modelli già presenti sul computer</h2><p>Spazio occupato dai modelli gestiti da Ollama.</p></div></div>
        {models.length === 0 ? <p className="empty-state">Non risultano modelli installati. Selezionane uno qui sopra per iniziare.</p> : (
          <div className="installed-list">
            {models.map((model) => (
              <div className="installed-row" key={model.name}>
                <div><strong>{model.name}</strong><span>{formatSize(model.size)}</span></div>
                <button className="icon-button danger" title={"Elimina " + model.name} onClick={() => void handleDelete(model.name)}><Trash2 size={16} /></button>
              </div>
            ))}
          </div>
        )}
      </section>
      <p className="fine-print">La dimensione del download non coincide con la RAM necessaria durante l'esecuzione. Il suggerimento hardware usa RAM e CPU e, quando disponibile, la VRAM delle GPU NVIDIA. Per AMD e Apple la VRAM non viene ancora letta: verifica sempre il modello con una prova pratica sul tuo computer.</p>
    </div>
  );
}

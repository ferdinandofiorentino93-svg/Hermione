import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  BookOpen, BookOpenCheck, BrainCircuit, FileText, GraduationCap,
  LayoutDashboard, LibraryBig, Settings2, Sparkles, PanelLeftClose, PanelLeftOpen, CalendarDays
} from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import Notes from "./components/Notes";
import Library from "./components/Library";
import Tutor from "./components/Tutor";
import ModelSettings from "./components/ModelSettings";
import Assessment from "./components/Assessment";
import StudyPlan from "./components/StudyPlan";
import Notifications from "./components/Notifications";
import { getStudyStats } from "./lib/database";
import { checkOllama, getLocalModels, type LocalModel } from "./lib/ollama";

type View = "home" | "notes" | "library" | "tutor" | "studyPlan" | "practice" | "exams" | "settings";
type Stats = { notes: number; documents: number; quizzes: number };

const nav = [
  { id: "home" as const, label: "Panoramica", icon: LayoutDashboard, group: "workspace" },
  { id: "notes" as const, label: "Appunti", icon: BookOpen, group: "workspace" },
  { id: "library" as const, label: "Biblioteca", icon: LibraryBig, group: "workspace" },
  { id: "tutor" as const, label: "Tutor AI", icon: BrainCircuit, group: "learning" },
  { id: "studyPlan" as const, label: "Piano di Studio", icon: CalendarDays, group: "learning" },
  { id: "practice" as const, label: "Quiz e allenamento", icon: BookOpenCheck, group: "learning" },
  { id: "exams" as const, label: "Simulatore d'esame", icon: GraduationCap, group: "learning" },
  { id: "settings" as const, label: "Impostazioni AI", icon: Settings2, group: "system" }
];

function App() {
  const [view, setView] = useState<View>("home");
  const [models, setModels] = useState<LocalModel[]>([]);
  const [ollamaVersion, setOllamaVersion] = useState<string | null>(null);
  const [ollamaAvailable, setOllamaAvailable] = useState(false);
  const [desktop, setDesktop] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [stats, setStats] = useState<Stats>({ notes: 0, documents: 0, quizzes: 0 });
  const [tutorDocumentId, setTutorDocumentId] = useState<number | null>(null);
  const [tutorDocumentName, setTutorDocumentName] = useState("");
  const [tutorPrompt, setTutorPrompt] = useState("");

  const refreshModels = useCallback(async () => {
    try {
      const version = await checkOllama();
      const localModels = await getLocalModels();
      setOllamaVersion(version);
      setOllamaAvailable(true);
      setModels(localModels);
    } catch {
      setOllamaVersion(null);
      setOllamaAvailable(false);
      setModels([]);
    }
  }, []);

  const refreshStats = useCallback(async () => {
    try {
      const current = await getStudyStats();
      setStats(current);
    } catch {
      // The app can still display its shell while the local database initializes.
    }
  }, []);

  useEffect(() => {
    const runningInTauri = isTauri();
    const runningOnAndroid = /Android/i.test(navigator.userAgent);
    setDesktop(runningInTauri);
    setMobile(runningOnAndroid);
    if (runningOnAndroid) setSidebarCollapsed(true);
    if (runningInTauri) {
      void refreshStats();
      if (!runningOnAndroid) {
        void refreshModels();
      } else {
        // Ollama runs on a desktop host, not inside the Android tablet app.
        setOllamaAvailable(false);
        setOllamaVersion(null);
        setModels([]);
      }
    }
  }, [refreshModels, refreshStats]);

  function openTutor(name = "", documentId: number | null = null, prompt = "") {
    setTutorDocumentName(name);
    setTutorDocumentId(documentId);
    setTutorPrompt(prompt);
    setView("tutor");
  }

  const pageTitle = nav.find((item) => item.id === view)?.label ?? "Hermione";

  return (
    <div className={"app-shell" + (mobile ? " mobile-app" : "")}>
      <aside className={"sidebar " + (sidebarCollapsed ? "collapsed" : "")}>
        <div className="brand-lockup">
          <div className="brand-mark"><span>H</span><Sparkles size={12} /></div>
          {!sidebarCollapsed && <div className="brand-copy"><strong>Hermione</strong><span>STUDIA CON METODO</span></div>}
          <button className="collapse-button" onClick={() => setSidebarCollapsed((value) => !value)} title={sidebarCollapsed ? "Espandi menu" : "Comprimi menu"}>{sidebarCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}</button>
        </div>
        {!sidebarCollapsed && <div className="sidebar-label">IL TUO SPAZIO</div>}
        {nav.filter((item) => item.group === "workspace").map((item) => <NavItem key={item.id} item={item} active={view === item.id} collapsed={sidebarCollapsed} onClick={() => setView(item.id)} />)}
        {!sidebarCollapsed && <div className="sidebar-label learning-label">IMPARA</div>}
        {nav.filter((item) => item.group === "learning").map((item) => <NavItem key={item.id} item={item} active={view === item.id} collapsed={sidebarCollapsed} onClick={() => setView(item.id)} />)}
        <div className="sidebar-spacer" />
        {!sidebarCollapsed && <div className="local-status"><span className={"status-dot " + (ollamaAvailable ? "online" : "offline")} /><div><strong>{ollamaAvailable ? "AI locale collegata" : "AI locale non collegata"}</strong><span>{models.length} modelli installati</span></div></div>}
        <NavItem item={nav[7]} active={view === "settings"} collapsed={sidebarCollapsed} onClick={() => setView("settings")} />
        {!sidebarCollapsed && <div className="sidebar-footer">Hermione · Versione 0.2.0</div>}
      </aside>
      {mobile && <nav className="mobile-nav" aria-label="Navigazione principale">
        {nav.map((item) => {
          const Icon = item.icon;
          return <button key={item.id} className={view === item.id ? "active" : ""} onClick={() => setView(item.id)}>
            <Icon size={18} strokeWidth={view === item.id ? 2.2 : 1.8} /><span>{item.label}</span>
          </button>;
        })}
      </nav>}

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><span>Hermione</span><span className="breadcrumb-separator">/</span><strong>{pageTitle}</strong></div>
          <div className="topbar-right">
            <Notifications desktop={desktop} onOpenStudyPlan={() => setView("studyPlan")} />
            <span className="privacy-indicator"><span className="status-dot online" /> {mobile ? "PDF locali · ricerca web verificata" : "Elaborazione locale"}</span>
            <div className="user-avatar">S</div>
          </div>
        </header>
        <div className="page-content">
          {!desktop && <div className="browser-warning">Stai visualizzando l'anteprima web. Per database, PDF e AI locale avvia Hermione come applicazione desktop con il comando di sviluppo.</div>}
          {view === "home" && <Dashboard stats={stats} models={models} ollamaAvailable={ollamaAvailable} onNavigate={setView} />}
          {view === "notes" && <Notes models={models} onOpenSettings={() => setView("settings")} />}
          {view === "library" && <Library models={models} onAskTutor={openTutor} onAskTutorAll={() => openTutor("Biblioteca completa", null, "Confronta e integra tutti i PDF della mia biblioteca. Individua concetti comuni, differenze, eventuali contraddizioni e collegamenti tra gli argomenti. Per ogni passaggio cita il documento e la pagina. Concludi con una sintesi integrata e una mappa dei collegamenti.")} onOpenSettings={() => setView("settings")} />}
          {view === "tutor" && <Tutor models={models} documentId={tutorDocumentId} documentName={tutorDocumentName} initialPrompt={tutorPrompt} mobile={mobile} onOpenSettings={() => setView("settings")} />}
          {view === "studyPlan" && <StudyPlan models={models} desktop={desktop} onOpenSettings={() => setView("settings")} onNotificationsChanged={() => window.dispatchEvent(new Event("hermione:notifications-changed"))} />}
          {view === "practice" && <Assessment mode="quiz" models={models} onOpenLibrary={() => setView("library")} onOpenSettings={() => setView("settings")} />}
          {view === "exams" && <Assessment mode="exam" models={models} onOpenLibrary={() => setView("library")} onOpenSettings={() => setView("settings")} />}
          {view === "settings" && <ModelSettings available={ollamaAvailable} version={ollamaVersion} models={models} onRefresh={refreshModels} />}
        </div>
      </main>
    </div>
  );
}

interface NavItemProps {
  item: typeof nav[number];
  active: boolean;
  collapsed: boolean;
  onClick: () => void;
}

function NavItem({ item, active, collapsed, onClick }: NavItemProps) {
  const Icon = item.icon;
  return <button className={"nav-item " + (active ? "active" : "")} onClick={onClick} title={collapsed ? item.label : undefined}><Icon size={18} strokeWidth={active ? 2.2 : 1.8} /><span>{item.label}</span></button>;
}

function Dashboard({ stats, models, ollamaAvailable, onNavigate }: { stats: Stats; models: LocalModel[]; ollamaAvailable: boolean; onNavigate: (view: View) => void }) {
  return (
    <div className="page-stack dashboard">
      <section className="welcome-panel">
        <div className="welcome-copy"><p className="eyebrow">IL TUO SPAZIO DI APPRENDIMENTO</p><h1>Studia meglio.<br /><em>Con il tuo metodo.</em></h1><p>Organizza le idee, comprendi i concetti e allenati a ricordare. Hermione ti accompagna, ma il protagonista dello studio resti tu.</p><div className="welcome-actions"><button className="button button-light" onClick={() => onNavigate("notes")}><BookOpen size={16} /> Inizia a prendere appunti</button><button className="welcome-link" onClick={() => onNavigate("tutor")}>Parla con il tutor <span>→</span></button></div></div>
        <div className="welcome-illustration"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="book-graphic"><BookOpen size={66} strokeWidth={1.15} /><Sparkles className="book-spark" size={24} /></div><span className="float-note note-one">Comprendi</span><span className="float-note note-two">Rielabora</span><span className="float-note note-three">Ricorda</span></div>
      </section>

      <section className="stats-grid">
        <StatCard label="Appunti creati" value={stats.notes} detail="Le tue lezioni rielaborate" icon={<BookOpen size={18} />} />
        <StatCard label="Documenti" value={stats.documents} detail="PDF nella tua biblioteca" icon={<FileText size={18} />} />
        <StatCard label="Quiz completati" value={stats.quizzes} detail="Allenamenti registrati" icon={<BookOpenCheck size={18} />} />
        <StatCard label="Modelli locali" value={models.length} detail={ollamaAvailable ? "Ollama collegato" : "Configura il motore AI"} icon={<BrainCircuit size={18} />} />
      </section>

      <div className="section-title-row"><div><h2>Il tuo metodo, passo dopo passo</h2><p>Gli strumenti per trasformare lo studio in apprendimento attivo.</p></div></div>
      <section className="module-grid">
        <ModuleCard icon={<BookOpen size={20} />} number="01" title="Prendi appunti" text="Impara a selezionare e organizzare le informazioni con il metodo Cornell." action="Apri il quaderno" onClick={() => onNavigate("notes")} />
        <ModuleCard icon={<LibraryBig size={20} />} number="02" title="Rielabora i documenti" text="Importa i PDF e crea una biblioteca personale consultabile dal tutor." action="Vai alla biblioteca" onClick={() => onNavigate("library")} />
        <ModuleCard icon={<BrainCircuit size={20} />} number="03" title="Comprendi i concetti" text="Fai domande, chiedi esempi e verifica se hai davvero capito." action="Apri il tutor" onClick={() => onNavigate("tutor")} />
        <ModuleCard icon={<CalendarDays size={20} />} number="04" title="Organizza il tuo studio" text="Crea obiettivi, programma le sessioni e lascia che Hermione adatti ripassi e verifiche." action="Apri il Piano di Studio" onClick={() => onNavigate("studyPlan")} />
        <ModuleCard icon={<GraduationCap size={20} />} number="05" title="Allenati per l'esame" text="Crea quiz e simulazioni d'esame basati sui PDF e verifica ciò che hai imparato." action="Allenati adesso" onClick={() => onNavigate("practice")} />
      </section>
      <section className="bottom-callout"><div className="callout-icon"><Sparkles size={19} /></div><div><strong>Un consiglio per iniziare</strong><p>Alla fine di una lezione, prova a scrivere tre idee importanti e una domanda a cui non sai ancora rispondere.</p></div><button className="text-button" onClick={() => onNavigate("notes")}>Prova ora <span>→</span></button></section>
    </div>
  );
}

function StatCard({ label, value, detail, icon }: { label: string; value: number; detail: string; icon: ReactNode }) {
  return <article className="stat-card"><div className="stat-icon">{icon}</div><strong className="stat-value">{value}</strong><span className="stat-label">{label}</span><span className="stat-detail">{detail}</span></article>;
}

function ModuleCard({ icon, number, title, text, action, onClick }: { icon: ReactNode; number: string; title: string; text: string; action: string; onClick: () => void }) {
  return <article className="module-card"><div className="module-card-top"><div className="module-icon">{icon}</div><span>{number}</span></div><h3>{title}</h3><p>{text}</p><button className="text-button" onClick={onClick}>{action} <span>→</span></button></article>;
}

export default App;

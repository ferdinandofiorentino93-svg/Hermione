import { BookOpenCheck, ClipboardList, GraduationCap, Sparkles } from "lucide-react";

interface Props {
  kind: "practice" | "exams";
}

export default function ComingSoon({ kind }: Props) {
  const isExam = kind === "exams";
  return (
    <div className="page-stack">
      <section className="page-heading"><div><p className="eyebrow">APPRENDIMENTO ATTIVO</p><h1>{isExam ? "Simulatore d'esame" : "Allenamento e quiz"}</h1><p className="page-subtitle">{isExam ? "Costruisci prove personalizzate a partire dai tuoi materiali." : "Trasforma gli argomenti in esercizi che ti aiutano a ricordare e ragionare."}</p></div></section>
      <section className="coming-hero panel">
        <div className="coming-symbol">{isExam ? <GraduationCap size={31} /> : <BookOpenCheck size={31} />}</div>
        <span className="status-pill">In sviluppo</span>
        <h2>{isExam ? "Un esame costruito sul tuo programma" : "Allenati, ricevi feedback, riprova"}</h2>
        <p>{isExam ? "La funzione permetterà di scegliere documenti, capitoli, numero e tipologia di domande, difficoltà e tempo a disposizione. La valutazione dovrà spiegare gli errori e indicare cosa ripassare." : "Il generatore proporrà quiz, domande aperte, vero o falso, esercizi e flashcard. Le correzioni saranno ragionate e orientate alla comprensione."}</p>
        <div className="coming-features">
          <span><Sparkles size={15} /> Domande basate sui documenti</span>
          <span><ClipboardList size={15} /> Feedback e spiegazione degli errori</span>
          <span><BookOpenCheck size={15} /> Ripasso mirato</span>
        </div>
      </section>
      <p className="fine-print">Questa schermata anticipa il modulo previsto nella roadmap; non genera ancora prove o valutazioni.</p>
    </div>
  );
}

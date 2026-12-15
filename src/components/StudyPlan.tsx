import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, AlertTriangle, ArrowLeft, BarChart3, BookOpen, CalendarDays, Check,
  CheckCircle2, ChevronDown, FileText, GraduationCap, ListChecks, LoaderCircle,
  Mic, MicOff, Plus, RefreshCw, Save, Settings2, Sparkles, Target, Volume2, X
} from "lucide-react";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { getDatabase } from "../lib/database";
import { askLocalTutor, type LocalModel } from "../lib/ollama";
import { buildSourceContext, retrieveRelevantChunks } from "../lib/rag";
import {
  addStudyTopic, archiveStudyGoal, buildSchedulePreview, createStudyGoal, createStudySession,
  createResultNotification, createSuggestionNotification, flattenLeafTopics, judgmentForScore,
  listDocuments, listStudyAttempts, listStudyGoals, listStudySessions, listStudyTopics,
  loadStudyPreferences, nextReviewDate, recoveryOptions, rescheduleStudySession,
  saveSessionLesson, saveSessionNotes, saveStudyAttempt, saveStudyPreferences, saveTopicOutline,
  updateSessionStatus, updateStudyTopic, updateTopicAfterLesson, updateTopicFromAssessment,
  type DocumentOption, type GoalType, type SessionKind, type StudyAttempt, type StudyGoal,
  type StudyPreferences, type StudySession, type StudyTopic, type TopicDraft
} from "../lib/study-plan";

interface Props { models: LocalModel[]; desktop: boolean; onOpenSettings: () => void; onNotificationsChanged: () => void }
interface LessonBundle {
  lesson: string; summary: string; mindMap: string; examples: string;
  activities: Array<{ question: string; expectedAnswer: string }>;
  questions: string[]; sourceSummary: string;
}
interface GoalForm {
  title: string; subject: string; goalType: GoalType; targetDate: string;
  sourceMode: "library" | "external" | "mixed"; documentIds: number[]; days: number[];
  sessionsPerWeek: number; sessionMinutes: number; preferredTime: string;
  style: string; depth: string; support: string;
}
const weekdays = [{ id: 1, label: "Lun" }, { id: 2, label: "Mar" }, { id: 3, label: "Mer" }, { id: 4, label: "Gio" }, { id: 5, label: "Ven" }, { id: 6, label: "Sab" }, { id: 0, label: "Dom" }];
const dateKey = (date: Date) => date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
const todayKey = () => dateKey(new Date());
const defaultForm = (): GoalForm => ({ title: "", subject: "", goalType: "exam", targetDate: "", sourceMode: "library", documentIds: [], days: [1,2,3,4,5], sessionsPerWeek: 4, sessionMinutes: 60, preferredTime: "18:00", style: "mixed", depth: "university", support: "moderate" });

function parseJson(raw: string): unknown {
  const cleaned = raw.replace(/^\x60{3}(?:json)?/i, "").replace(/\x60{3}$/i, "").trim();
  const start = cleaned.indexOf("{"), end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Il tutor non ha restituito un oggetto JSON valido.");
  return JSON.parse(cleaned.slice(start, end + 1));
}
function normalizeOutline(value: unknown): TopicDraft[] {
  const source = value as { topics?: unknown };
  if (!source || !Array.isArray(source.topics)) throw new Error("Nel programma generato manca l'elenco degli argomenti.");
  const topics = source.topics.slice(0, 12).map((entry) => {
    const item = entry as Record<string, unknown>;
    const chapters = Array.isArray(item.chapters) ? item.chapters.slice(0, 8).map((value) => {
      const row = value as Record<string, unknown>;
      return { title: String(row.title ?? "").trim(), description: String(row.description ?? "").trim(), estimatedMinutes: Math.min(360, Math.max(15, Number(row.estimatedMinutes) || 60)) };
    }).filter((chapter) => chapter.title) : [];
    return { title: String(item.title ?? "").trim(), description: String(item.description ?? "").trim(), estimatedMinutes: Math.min(720, Math.max(30, Number(item.estimatedMinutes) || 120)), chapters };
  }).filter((topic) => topic.title);
  if (!topics.length) throw new Error("Il tutor non ha prodotto argomenti utilizzabili.");
  return topics;
}
function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("it-IT", { dateStyle: "medium", timeStyle: "short" });
}
function scoreTone(score: number | null) { return score === null ? "neutral" : score < 60 ? "weak" : score < 80 ? "steady" : "strong"; }
function plainText(value: string) { return value.replace(/[#*_\x60>-]/g, " ").replace(/\n{2,}/g, ". "); }

export default function StudyPlan({ models, desktop, onOpenSettings, onNotificationsChanged }: Props) {
  const [goals, setGoals] = useState<StudyGoal[]>([]);
  const [documents, setDocuments] = useState<DocumentOption[]>([]);
  const [selectedGoalId, setSelectedGoalId] = useState<number | null>(null);
  const [topics, setTopics] = useState<StudyTopic[]>([]);
  const [sessions, setSessions] = useState<StudySession[]>([]);
  const [attempts, setAttempts] = useState<StudyAttempt[]>([]);
  const [preferences, setPreferences] = useState<StudyPreferences | null>(null);
  const [screen, setScreen] = useState<"goals" | "create" | "preview" | "detail" | "session" | "oral">("goals");
  const [pendingGoal, setPendingGoal] = useState<StudyGoal | null>(null);
  const [pendingOutline, setPendingOutline] = useState<TopicDraft[]>([]);
  const [tab, setTab] = useState<"program" | "calendar" | "assessments" | "statistics">("program");
  const [form, setForm] = useState<GoalForm>(defaultForm);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [lessonTab, setLessonTab] = useState<"lesson" | "summary" | "map" | "examples" | "activities" | "notes">("lesson");
  const [lesson, setLesson] = useState<LessonBundle | null>(null);
  const [lessonBusy, setLessonBusy] = useState(false);
  const [studentNotes, setStudentNotes] = useState("");
  const [assessmentAnswers, setAssessmentAnswers] = useState<string[]>([]);
  const [assessmentResult, setAssessmentResult] = useState<{ score: number; judgment: string; strengths: string[]; gaps: string[]; feedback: string } | null>(null);
  const [oralQuestions, setOralQuestions] = useState<string[]>([]);
  const [oralAnswers, setOralAnswers] = useState<string[]>([]);
  const [oralIndex, setOralIndex] = useState(0);
  const [oralDraft, setOralDraft] = useState("");
  const [oralResult, setOralResult] = useState<{ score: number; judgment: string; strengths: string[]; gaps: string[]; feedback: string } | null>(null);
  const [oralBusy, setOralBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [showPreferences, setShowPreferences] = useState(false);
  const [scheduleWarning, setScheduleWarning] = useState("");
  const activeModel = models.find((model) => !model.name.startsWith("nomic-embed-text"))?.name ?? "";

  const selectedGoal = goals.find((goal) => goal.id === selectedGoalId) ?? null;
  const selectedSession = sessions.find((session) => session.id === selectedSessionId) ?? null;
  const topicById = useMemo(() => new Map(topics.map((topic) => [topic.id, topic])), [topics]);
  const rootTopics = topics.filter((topic) => topic.parent_id === null);
  const leafTopics = flattenLeafTopics(topics);
  const completedTopics = leafTopics.filter((topic) => topic.status === "mastered" || (topic.mastery_score !== null && topic.mastery_score >= 60)).length;
  const progress = leafTopics.length ? Math.round(completedTopics / leafTopics.length * 100) : 0;
  const nextSession = sessions.find((session) => session.status === "planned" && new Date(session.scheduled_at).getTime() >= Date.now());
  const averageScore = attempts.length ? Math.round(attempts.reduce((sum, item) => sum + item.score, 0) / attempts.length) : null;
  const weakTopics = leafTopics.filter((topic) => topic.status === "needs_review" || (topic.mastery_score !== null && topic.mastery_score < 60));

  const refreshGoals = useCallback(async () => {
    if (!desktop) return;
    const db = await getDatabase();
    const [goalRows, documentRows, prefs] = await Promise.all([listStudyGoals(db), listDocuments(db), loadStudyPreferences(db)]);
    setGoals(goalRows); setDocuments(documentRows); setPreferences(prefs);
  }, [desktop]);

  const refreshSelected = useCallback(async (goalId: number) => {
    if (!desktop) return;
    const db = await getDatabase();
    const [topicRows, sessionRows, attemptRows] = await Promise.all([listStudyTopics(db, goalId), listStudySessions(db, goalId), listStudyAttempts(db, goalId)]);
    setTopics(topicRows); setSessions(sessionRows); setAttempts(attemptRows);
  }, [desktop]);

  useEffect(() => { void refreshGoals().catch((error) => setMessage("Caricamento non riuscito: " + String(error))); }, [refreshGoals]);
  useEffect(() => { if (selectedGoalId !== null) void refreshSelected(selectedGoalId).catch((error) => setMessage(String(error))); }, [selectedGoalId, refreshSelected]);
  useEffect(() => {
    if (!selectedSession) return;
    setStudentNotes(selectedSession.student_notes || "");
    setAssessmentAnswers([]); setAssessmentResult(null); setLessonTab("lesson");
    if (selectedSession.lesson_json) { try { setLesson(JSON.parse(selectedSession.lesson_json) as LessonBundle); } catch { setLesson(null); } }
    else setLesson(null);
  }, [selectedSessionId]);

  function updateForm<K extends keyof GoalForm>(key: K, value: GoalForm[K]) { setForm((current) => ({ ...current, [key]: value })); }
  function toggleDay(day: number) { setForm((current) => ({ ...current, days: current.days.includes(day) ? current.days.filter((item) => item !== day) : [...current.days, day] })); }
  function toggleDocument(id: number) { setForm((current) => ({ ...current, documentIds: current.documentIds.includes(id) ? current.documentIds.filter((item) => item !== id) : [...current.documentIds, id] })); }

  async function generateOutline(goal: StudyGoal): Promise<TopicDraft[]> {
    if (!activeModel) throw new Error("Non è installato un modello AI conversazionale. Puoi creare manualmente gli argomenti.");
    const db = await getDatabase();
    let sourceText = "";
    if (goal.source_mode !== "external" && goal.source_document_ids.length) {
      const placeholders = goal.source_document_ids.map((_, index) => "$" + (index + 1)).join(",");
      const rows = await db.select<Array<{ name: string; extracted_text: string }>>("SELECT name, extracted_text FROM documents WHERE id IN (" + placeholders + ")", goal.source_document_ids);
      sourceText = rows.map((row) => "DOCUMENTO: " + row.name + "\n" + row.extracted_text.slice(0, 9000)).join("\n\n").slice(0, 24000);
    }
    const instruction = goal.source_mode === "library"
      ? "Usa come base esclusiva i documenti personali. Non inventare macroargomenti non supportati; segnala se il programma appare incompleto."
      : goal.source_mode === "mixed"
        ? "Usa i documenti come base principale e completa con conoscenze generali, distinguendo gli elementi da verificare sul programma ufficiale."
        : "Usa conoscenze generali. Non dichiarare di aver consultato il web o fonti esterne: questa modalità non effettua ricerca web in tempo reale.";
    const response = await askLocalTutor(activeModel, [
      { role: "system", content: "Sei un progettista didattico universitario. Rispondi solo con JSON valido, senza markdown. " + instruction + " Crea da 4 a 10 macroargomenti, ognuno con 2-6 capitoli; stima 30-180 minuti per capitolo. Schema: {\"topics\":[{\"title\":\"...\",\"description\":\"...\",\"estimatedMinutes\":180,\"chapters\":[{\"title\":\"...\",\"description\":\"...\",\"estimatedMinutes\":60}]}]}." },
      { role: "user", content: "Obiettivo: " + goal.title + "\nMateria: " + goal.subject + "\nTipo: " + goal.goal_type + "\nData: " + goal.target_date + "\nProfondità: " + goal.depth + "\nStile: " + goal.style + "\n\nDocumenti personali:\n" + (sourceText || "Nessun documento selezionato.") + "\n\nCrea un programma progressivo e ordinato." }
    ], true);
    return normalizeOutline(parseJson(response));
  }

  async function createGoal(event: FormEvent) {
    event.preventDefault();
    if (!form.title.trim() || !form.subject.trim() || !form.targetDate) { setMessage("Completa titolo, materia e data del traguardo."); return; }
    if (form.targetDate < todayKey()) { setMessage("La data deve essere oggi o successiva."); return; }
    if ((form.sourceMode === "library" || form.sourceMode === "mixed") && !form.documentIds.length) { setMessage("Seleziona almeno un documento o scegli Conoscenze generali."); return; }
    if (!form.days.length) { setMessage("Seleziona almeno un giorno disponibile."); return; }
    setBusy(true); setMessage("Creo l'obiettivo e preparo il programma...");
    try {
      const db = await getDatabase();
      const goal = await createStudyGoal(db, {
        title: form.title.trim(), subject: form.subject.trim(), goal_type: form.goalType, target_date: form.targetDate,
        source_mode: form.sourceMode, source_document_ids: form.documentIds, days_of_week: form.days,
        sessions_per_week: form.sessionsPerWeek, session_minutes: form.sessionMinutes, preferred_time: form.preferredTime,
        style: form.style, depth: form.depth, support: form.support
      });
      setGoals((current) => [...current, goal]);
      setSelectedGoalId(goal.id);
      setPendingGoal(goal);
      setPendingOutline([]);
      setScreen("preview");
      try {
        const outline = await generateOutline(goal);
        setPendingOutline(outline);
        setMessage("Ho preparato una bozza del programma. Controllala e modificala prima di attivare il calendario.");
      } catch (error) {
        setMessage("Obiettivo salvato, ma non sono riuscito a generare il programma automaticamente: " + String(error) + " Puoi costruirlo manualmente qui sotto.");
      }
      await refreshGoals();
      setForm(defaultForm());
    } catch (error) { setMessage("Creazione non riuscita: " + String(error)); }
    finally { setBusy(false); }
  }

  async function addManualTopic() {
    if (!selectedGoal) return;
    const title = window.prompt("Titolo del nuovo macroargomento:");
    if (!title?.trim()) return;
    try {
      const db = await getDatabase();
      await addStudyTopic(db, selectedGoal.id, { title: title.trim(), estimatedMinutes: selectedGoal.session_minutes });
      await refreshSelected(selectedGoal.id); setMessage("Macroargomento aggiunto.");
    } catch (error) { setMessage("Aggiunta non riuscita: " + String(error)); }
  }

  async function addManualChapter(parent: StudyTopic) {
    if (!selectedGoal) return;
    const title = window.prompt("Titolo del nuovo capitolo per " + parent.title + ":");
    if (!title?.trim()) return;
    try {
      const db = await getDatabase();
      await addStudyTopic(db, selectedGoal.id, { parentId: parent.id, title: title.trim(), estimatedMinutes: selectedGoal.session_minutes });
      await refreshSelected(selectedGoal.id); setMessage("Capitolo aggiunto a " + parent.title + ".");
    } catch (error) { setMessage("Aggiunta del capitolo non riuscita: " + String(error)); }
  }

  async function editTopic(topic: StudyTopic) {
    const title = window.prompt("Modifica il titolo dell'argomento:", topic.title);
    if (!title?.trim() || title.trim() === topic.title) return;
    try {
      const db = await getDatabase();
      await updateStudyTopic(db, topic.id, { title: title.trim() });
      if (selectedGoal) await refreshSelected(selectedGoal.id);
      setMessage("Programma aggiornato.");
    } catch (error) { setMessage("Modifica non riuscita: " + String(error)); }
  }

  function updateOutlineItem(macroIndex: number, chapterIndex: number | null, field: "title" | "description" | "estimatedMinutes", value: string | number) {
    setPendingOutline((current) => current.map((macro, index) => {
      if (index !== macroIndex) return macro;
      if (chapterIndex === null) return { ...macro, [field]: value };
      return { ...macro, chapters: macro.chapters.map((chapter, childIndex) => childIndex === chapterIndex ? { ...chapter, [field]: value } : chapter) };
    }));
  }

  function addOutlineMacro() {
    const title = window.prompt("Titolo del nuovo macroargomento:");
    if (title?.trim()) setPendingOutline((current) => [...current, { title: title.trim(), description: "", estimatedMinutes: 120, chapters: [] }]);
  }

  function addOutlineChapter(macroIndex: number) {
    const title = window.prompt("Titolo del nuovo capitolo:");
    if (title?.trim()) setPendingOutline((current) => current.map((macro, index) => index === macroIndex
      ? { ...macro, chapters: [...macro.chapters, { title: title.trim(), description: "", estimatedMinutes: 60 }] }
      : macro));
  }

  function removeOutlineMacro(macroIndex: number) {
    setPendingOutline((current) => current.filter((_, index) => index !== macroIndex));
  }

  function removeOutlineChapter(macroIndex: number, chapterIndex: number) {
    setPendingOutline((current) => current.map((macro, index) => index === macroIndex
      ? { ...macro, chapters: macro.chapters.filter((_, childIndex) => childIndex !== chapterIndex) }
      : macro));
  }

  async function cancelProgramPreview() {
    if (!pendingGoal) { setScreen("goals"); return; }
    if (!window.confirm("Annullare questa bozza? L'obiettivo verrà archiviato, ma non verranno create sessioni.")) return;
    try {
      const db = await getDatabase();
      await archiveStudyGoal(db, pendingGoal.id);
      setPendingGoal(null);
      setPendingOutline([]);
      setSelectedGoalId(null);
      setScreen("goals");
      await refreshGoals();
    } catch (error) { setMessage("Non è stato possibile annullare la bozza: " + String(error)); }
  }

  async function confirmProgram() {
    if (!pendingGoal || !pendingOutline.length) {
      setMessage("Aggiungi almeno un macroargomento prima di confermare il programma.");
      return;
    }
    setBusy(true);
    setMessage("Salvo il programma e preparo il calendario...");
    try {
      const db = await getDatabase();
      const cleanOutline = pendingOutline
        .map((macro) => ({
          ...macro,
          title: macro.title.trim(),
          chapters: macro.chapters.filter((chapter) => chapter.title.trim()).map((chapter) => ({ ...chapter, title: chapter.title.trim() }))
        }))
        .filter((macro) => macro.title);
      if (!cleanOutline.length) throw new Error("Il programma deve contenere almeno un macroargomento con un titolo.");
      setPendingOutline(cleanOutline);
      const topicRows = await saveTopicOutline(db, pendingGoal.id, cleanOutline);
      const preview = buildSchedulePreview(pendingGoal, topicRows);
      for (const item of preview.sessions) {
        await createStudySession(db, { goalId: pendingGoal.id, topicId: item.topicId, title: item.title, kind: item.kind, scheduledAt: item.scheduledAt, durationMinutes: item.durationMinutes });
      }
      setScheduleWarning(preview.feasible ? "" : "Il tempo disponibile non basta per tutto il programma. Alcuni argomenti non sono pianificabili: puoi modificare la disponibilità e riprogrammare le sessioni.");
      const note = preview.feasible
        ? "Programma confermato: " + topicRows.length + " voci e " + preview.sessions.length + " sessioni."
        : "Programma confermato con una criticità: " + preview.unscheduledTopics.length + " argomenti non entrano nel tempo disponibile.";
      setMessage(note);
      await createSuggestionNotification(db, pendingGoal.id, "Il programma di studio è attivo", note, preview.feasible ? "normal" : "high");
      setPendingGoal(null);
      setPendingOutline([]);
      setScreen("detail");
      await refreshSelected(pendingGoal.id);
      await refreshGoals();
      onNotificationsChanged();
    } catch (error) {
      setMessage("Non è stato possibile attivare il programma: " + String(error));
    } finally { setBusy(false); }
  }

  async function createSessionForTopic(topic: StudyTopic, kind: SessionKind = "lesson") {
    if (!selectedGoal) return;
    try {
      const db = await getDatabase(); const start = new Date(); start.setDate(start.getDate() + 1);
      const days = new Set(selectedGoal.days_of_week); while (!days.has(start.getDay())) start.setDate(start.getDate() + 1);
      const [hour, minute] = selectedGoal.preferred_time.split(":").map(Number); start.setHours(Number.isFinite(hour) ? hour : 18, Number.isFinite(minute) ? minute : 0, 0, 0);
      const session = await createStudySession(db, { goalId: selectedGoal.id, topicId: topic.id, title: (kind === "review" ? "Ripasso: " : "Lezione: ") + topic.title, kind, scheduledAt: start.toISOString(), durationMinutes: selectedGoal.session_minutes });
      await refreshSelected(selectedGoal.id); setSelectedSessionId(session.id); setScreen("session");
    } catch (error) { setMessage("Creazione sessione non riuscita: " + String(error)); }
  }

  async function startSession(session: StudySession) {
    setSelectedSessionId(session.id); setScreen("session");
    if (session.status === "planned") { const db = await getDatabase(); await updateSessionStatus(db, session.id, "in_progress"); if (selectedGoalId !== null) await refreshSelected(selectedGoalId); }
  }

  async function generateLesson() {
    if (!selectedGoal || !selectedSession) return;
    if (!activeModel) { setMessage("Installa un modello conversazionale nelle Impostazioni AI."); onOpenSettings(); return; }
    const topic = selectedSession.topic_id ? topicById.get(selectedSession.topic_id) : null;
    const topicName = topic?.title ?? selectedSession.title; setLessonBusy(true); setMessage("Hermione sta preparando la lezione...");
    try {
      const db = await getDatabase();
      const relevant = selectedGoal.source_mode === "external" ? [] : await retrieveRelevantChunks(db, topicName + " " + (topic?.description ?? ""), selectedGoal.source_document_ids, 9);
      const context = relevant.length ? buildSourceContext(relevant) : "";
      const adaptiveContext = topic
        ? (topic.mastery_score === null
          ? "Non esiste ancora una valutazione precedente. Parti dai concetti fondamentali e verifica gradualmente la comprensione."
          : "Ultima valutazione: " + topic.mastery_score + "/100. Lacune registrate: " + (topic.weakness_notes || "nessuna specifica") + ". Calibra il livello: riprendi con più gradualità i concetti deboli; se il risultato è alto, aumenta profondità, collegamenti e applicazioni.")
        : "Adatta il livello alle risposte che riceverai durante la sessione.";
      const reviewContext = selectedSession.kind === "review"
        ? "Questa è una sessione di RIPASSO INTELLIGENTE. Parti con richiamo attivo e domande senza appunti, riprendi gli errori precedenti e crea collegamenti con gli argomenti vicini. Non ripetere semplicemente la lezione da zero."
        : "Questa è una nuova sessione di apprendimento: costruisci le basi e aumenta gradualmente la complessità.";
      const instruction = selectedGoal.source_mode === "library"
        ? "Attieniti ai passaggi recuperati. Se non bastano, dichiara cosa manca e non colmare i vuoti con affermazioni attribuite ai documenti."
        : selectedGoal.source_mode === "mixed"
          ? "Usa i passaggi recuperati come base e completa con conoscenze generali, distinguendo chiaramente le due fonti."
          : "Usa conoscenze generali. Non dichiarare di aver consultato il web o fonti esterne in tempo reale.";
      const raw = await askLocalTutor(activeModel, [
        { role: "system", content: "Sei Hermione, tutor universitario. Genera un'unica base di conoscenza coerente. " + instruction + " " + reviewContext + " " + adaptiveContext + " Restituisci solo JSON valido con: lesson (spiegazione approfondita Markdown), summary, mindMap (schema gerarchico testuale), examples, activities (array di {question, expectedAnswer}), questions (array di 5 domande aperte). Scrivi in italiano, con definizioni, esempi e collegamenti. Cita documento e pagina solo se indicati nei passaggi recuperati, formato [Documento, p. N]. Non inventare citazioni." },
        { role: "user", content: "Obiettivo: " + selectedGoal.title + "\nMateria: " + selectedGoal.subject + "\nArgomento: " + topicName + "\nDescrizione: " + (topic?.description ?? "") + "\nProfondità: " + selectedGoal.depth + "\nSupporto: " + selectedGoal.support + "\nAdattamento alla preparazione: " + adaptiveContext + "\n\nPASSAGGI DAI MATERIALI PERSONALI:\n" + (context || "Nessun passaggio recuperato; non attribuire informazioni a documenti personali.") }
      ], true);
      const parsed = parseJson(raw) as Record<string, unknown>;
      const bundle: LessonBundle = {
        lesson: String(parsed.lesson ?? ""), summary: String(parsed.summary ?? ""), mindMap: String(parsed.mindMap ?? ""), examples: String(parsed.examples ?? ""),
        activities: Array.isArray(parsed.activities) ? parsed.activities.slice(0, 8).map((item) => { const row = item as Record<string, unknown>; return { question: String(row.question ?? ""), expectedAnswer: String(row.expectedAnswer ?? "") }; }).filter((item) => item.question) : [],
        questions: Array.isArray(parsed.questions) ? parsed.questions.filter((item): item is string => typeof item === "string").slice(0, 8) : [],
        sourceSummary: relevant.length ? relevant.map((item) => item.documentName + ", p. " + item.pageNumber).filter((value, index, list) => list.indexOf(value) === index).join(" · ") : selectedGoal.source_mode === "external" ? "Conoscenze generali del modello; nessuna ricerca web in tempo reale." : "Nessun passaggio pertinente trovato nei documenti selezionati."
      };
      if (!bundle.lesson && !bundle.summary) throw new Error("La lezione generata è vuota.");
      await saveSessionLesson(db, selectedSession.id, bundle); setLesson(bundle); setMessage("Lezione pronta: riassunto, mappa, esempi ed esercizi condividono la stessa base.");
    } catch (error) { setMessage("Generazione non riuscita: " + String(error)); }
    finally { setLessonBusy(false); }
  }

  async function saveNotes() {
    if (!selectedSession) return;
    try { const db = await getDatabase(); await saveSessionNotes(db, selectedSession.id, studentNotes); setMessage("Appunti salvati nella sessione."); }
    catch (error) { setMessage("Salvataggio appunti non riuscito: " + String(error)); }
  }

  async function completeLesson() {
    if (!selectedSession || !selectedGoal) return;
    const db = await getDatabase(); if (selectedSession.topic_id) await updateTopicAfterLesson(db, selectedSession.topic_id);
    await updateSessionStatus(db, selectedSession.id, "completed"); await refreshSelected(selectedGoal.id);
    setMessage("Sessione completata. Hermione ha programmato un primo ripasso."); setScreen("detail");
  }

  async function evaluateQuickCheck() {
    if (!selectedGoal || !selectedSession || !lesson || !activeModel) return;
    if (!lesson.questions.length || assessmentAnswers.filter((answer) => answer.trim()).length !== lesson.questions.length) { setMessage("Rispondi a tutte le domande prima di chiedere la valutazione."); return; }
    setBusy(true);
    try {
      const db = await getDatabase();
      const raw = await askLocalTutor(activeModel, [
        { role: "system", content: "Valuta una verifica formativa universitaria. Restituisci solo JSON valido con score (0-100), strengths (array), gaps (array), feedback (testo). Valuta correttezza, comprensione, completezza e collegamenti. Sii rigoroso ma costruttivo. Non attribuire un voto ufficiale." },
        { role: "user", content: "Argomento: " + selectedSession.title + "\n" + lesson.questions.map((question, index) => (index + 1) + ". " + question + "\nRisposta: " + assessmentAnswers[index]).join("\n\n") }
      ], true);
      const result = parseJson(raw) as Record<string, unknown>;
      const score = Math.max(0, Math.min(100, Math.round(Number(result.score) || 0)));
      const strengths = Array.isArray(result.strengths) ? result.strengths.filter((item): item is string => typeof item === "string") : [];
      const gaps = Array.isArray(result.gaps) ? result.gaps.filter((item): item is string => typeof item === "string") : [];
      const judgment = judgmentForScore(score); const feedback = String(result.feedback ?? "");
      setAssessmentResult({ score, judgment, strengths, gaps, feedback });
      await saveStudyAttempt(db, { goalId: selectedGoal.id, topicId: selectedSession.topic_id, sessionId: selectedSession.id, mode: "chapter_check", score, judgment, strengths, gaps, feedback, answers: assessmentAnswers });
      if (selectedSession.topic_id) await updateTopicFromAssessment(db, selectedSession.topic_id, score, gaps, "continue");
      await refreshSelected(selectedGoal.id);
      if (preferences?.notify_results) { await createResultNotification(db, selectedGoal.id, "Verifica valutata: " + score + "/100", "Giudizio: " + judgment + ". " + (gaps[0] ?? "Consulta il feedback della verifica."), score < 60 ? "high" : "normal"); onNotificationsChanged(); }
    } catch (error) { setMessage("Valutazione non riuscita: " + String(error)); }
    finally { setBusy(false); }
  }

  async function applyRecoveryChoice(choice: "recover" | "repeat" | "continue") {
    if (!selectedGoal || !selectedSession?.topic_id || !assessmentResult) return;
    const db = await getDatabase();
    await updateTopicFromAssessment(db, selectedSession.topic_id, assessmentResult.score, assessmentResult.gaps, choice);
    if (choice === "recover" || choice === "repeat") {
      const topic = topicById.get(selectedSession.topic_id);
      if (topic) await createSessionForTopic(topic, choice === "recover" ? "review" : "lesson");
    } else { await refreshSelected(selectedGoal.id); setMessage("Hai scelto di proseguire. La lacuna resta registrata e tornerà nei ripassi."); }
  }

  async function startOralSimulation() {
    if (!selectedGoal || !activeModel) { setMessage("Installa un modello conversazionale per avviare l'interrogazione."); onOpenSettings(); return; }
    setOralBusy(true); setOralResult(null); setOralAnswers([]); setOralDraft(""); setOralIndex(0);
    try {
      const db = await getDatabase(); const leaves = flattenLeafTopics(topics);
      const relevant = selectedGoal.source_mode === "external" ? [] : await retrieveRelevantChunks(db, selectedGoal.subject + " " + leaves.map((item) => item.title).join(" "), selectedGoal.source_document_ids, 12);
      const raw = await askLocalTutor(activeModel, [
        { role: "system", content: "Sei un docente universitario. Restituisci solo JSON valido {\"questions\":[...]} con 5 domande orali aperte progressive, da quelle fondamentali a quelle complesse, che richiedano spiegazione, collegamenti e applicazione. Non mostrare le risposte attese." },
        { role: "user", content: "Obiettivo: " + selectedGoal.title + "\nMateria: " + selectedGoal.subject + "\nProgramma: " + leaves.map((item) => item.title + ": " + item.description).join("\n") + "\nFonti:\n" + (buildSourceContext(relevant) || "Conoscenze generali del modello; nessuna ricerca web in tempo reale.") }
      ], true);
      const parsed = parseJson(raw) as { questions?: unknown };
      const questions = Array.isArray(parsed.questions) ? parsed.questions.filter((item): item is string => typeof item === "string").slice(0, 5) : [];
      if (questions.length < 3) throw new Error("Non sono state generate abbastanza domande.");
      setOralQuestions(questions); setScreen("oral");
    } catch (error) { setMessage("Interrogazione non avviata: " + String(error)); }
    finally { setOralBusy(false); }
  }

  async function finishOralSimulation() {
    const answers = [...oralAnswers, oralDraft];
    if (!selectedGoal || !activeModel || answers.length !== oralQuestions.length || answers.some((item) => !item.trim())) { setMessage("Completa tutte le risposte prima di concludere."); return; }
    setOralBusy(true);
    try {
      const raw = await askLocalTutor(activeModel, [
        { role: "system", content: "Valuta una simulazione orale universitaria. Restituisci solo JSON valido con score (0-100), strengths (array), gaps (array), feedback (testo). Considera correttezza, completezza, linguaggio, collegamenti e applicazione. Spiega il punteggio. Il voto è simulato, non ufficiale." },
        { role: "user", content: oralQuestions.map((question, index) => "Domanda " + (index + 1) + ": " + question + "\nRisposta: " + answers[index]).join("\n\n") }
      ], true);
      const parsed = parseJson(raw) as Record<string, unknown>;
      const score = Math.max(0, Math.min(100, Math.round(Number(parsed.score) || 0)));
      const strengths = Array.isArray(parsed.strengths) ? parsed.strengths.filter((item): item is string => typeof item === "string") : [];
      const gaps = Array.isArray(parsed.gaps) ? parsed.gaps.filter((item): item is string => typeof item === "string") : [];
      const judgment = judgmentForScore(score), feedback = String(parsed.feedback ?? "");
      setOralResult({ score, judgment, strengths, gaps, feedback });
      const db = await getDatabase();
      await saveStudyAttempt(db, { goalId: selectedGoal.id, mode: "oral_simulation", score, judgment, strengths, gaps, feedback, answers });
      await refreshSelected(selectedGoal.id);
      if (preferences?.notify_results) { await createResultNotification(db, selectedGoal.id, "Interrogazione simulata conclusa", "Risultato: " + score + "/100 · " + judgment, score < 60 ? "high" : "normal"); onNotificationsChanged(); }
    } catch (error) { setMessage("Valutazione non riuscita: " + String(error)); }
    finally { setOralBusy(false); }
  }

  function dictate(onText: (value: string) => void) {
    type RecognitionLike = { lang: string; interimResults: boolean; maxAlternatives: number; onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: (() => void) | null; onend: (() => void) | null; start: () => void };
    const speechWindow = window as Window & { SpeechRecognition?: new () => RecognitionLike; webkitSpeechRecognition?: new () => RecognitionLike };
    const Speech = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!Speech) { setMessage("La dettatura non è disponibile in questa versione di WebView2. Puoi rispondere scrivendo; l'ascolto vocale resta disponibile."); return; }
    const recognition = new Speech(); recognition.lang = "it-IT"; recognition.interimResults = false; recognition.maxAlternatives = 1; setListening(true);
    recognition.onresult = (event) => { onText(event.results[0]?.[0]?.transcript ?? ""); setListening(false); };
    recognition.onerror = () => { setListening(false); setMessage("Riconoscimento vocale interrotto. Puoi continuare scrivendo."); };
    recognition.onend = () => setListening(false); recognition.start();
  }
  function speak(text: string) {
    if (!("speechSynthesis" in window)) { setMessage("Sintesi vocale non disponibile."); return; }
    window.speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(plainText(text)); utterance.lang = "it-IT"; window.speechSynthesis.speak(utterance);
  }

  async function toggleSystemNotifications(enabled: boolean) {
    if (!preferences) return;
    if (!enabled) { const db = await getDatabase(); const next = { ...preferences, system_notifications: false }; await saveStudyPreferences(db, next); setPreferences(next); return; }
    try {
      let granted = await isPermissionGranted(); if (!granted) granted = (await requestPermission()) === "granted";
      if (!granted) { setMessage("Permesso Windows non concesso. Le notifiche interne restano disponibili."); return; }
      const db = await getDatabase(); const next = { ...preferences, system_notifications: true }; await saveStudyPreferences(db, next); setPreferences(next);
      sendNotification({ title: "Hermione", body: "Le notifiche desktop sono attive." });
    } catch (error) { setMessage("Attivazione notifiche Windows non riuscita: " + String(error)); }
  }
  async function savePreferences(next: StudyPreferences) {
    const db = await getDatabase(); await saveStudyPreferences(db, next); setPreferences(next); setMessage("Preferenze salvate.");
  }
  async function reschedule(session: StudySession, date: string) {
    if (!date) return;
    const db = await getDatabase(); const time = selectedGoal?.preferred_time || "18:00";
    await rescheduleStudySession(db, session.id, new Date(date + "T" + time + ":00").toISOString());
    if (selectedGoal) await refreshSelected(selectedGoal.id); setMessage("Sessione riprogrammata.");
  }
  async function archiveGoal() {
    if (!selectedGoal || !window.confirm("Archiviare questo obiettivo? Risultati e appunti resteranno nel database locale.")) return;
    const db = await getDatabase(); await archiveStudyGoal(db, selectedGoal.id); setSelectedGoalId(null); setScreen("goals"); await refreshGoals();
  }

  if (!desktop) return <div className="page-stack"><section className="page-heading"><div><p className="eyebrow">APPRENDIMENTO GUIDATO</p><h1>Piano di Studio</h1><p className="page-subtitle">Il tutor adattivo organizza gli obiettivi e adatta i ripassi ai risultati.</p></div></section><div className="inline-notice">Il Piano di Studio usa il database SQLite locale. Avvia Hermione come applicazione desktop Windows per creare e salvare gli obiettivi.</div></div>;

  if (screen === "create") return (
    <div className="page-stack study-plan">
      <section className="page-heading"><div><button className="text-button" onClick={() => setScreen("goals")}><ArrowLeft size={14} /> Torna agli obiettivi</button><p className="eyebrow">NUOVO TRAGUARDO</p><h1>Crea un obiettivo di studio</h1><p className="page-subtitle">Indica cosa devi preparare: Hermione costruirà un programma modificabile e un calendario realistico.</p></div></section>
      {message && <div className="inline-notice" role="status">{message}</div>}
      <form className="panel study-form" onSubmit={(event) => void createGoal(event)}>
        <div className="study-form-section"><h2><Target size={17} /> Obiettivo</h2><div className="study-form-grid"><label className="field-label">Nome dell'obiettivo<input required value={form.title} onChange={(event) => updateForm("title", event.target.value)} placeholder="Es. Preparazione esame di Ecologia" /></label><label className="field-label">Materia<input required value={form.subject} onChange={(event) => updateForm("subject", event.target.value)} placeholder="Es. Biologia dell'ambiente" /></label><label className="field-label">Tipo<select value={form.goalType} onChange={(event) => updateForm("goalType", event.target.value as GoalType)}><option value="exam">Esame universitario</option><option value="test">Verifica / prova</option></select></label><label className="field-label">Data del traguardo<input required type="date" min={todayKey()} value={form.targetDate} onChange={(event) => updateForm("targetDate", event.target.value)} /></label></div></div>
        <div className="study-form-section"><h2><FileText size={17} /> Fonti di studio</h2><div className="study-source-options"><label className={form.sourceMode === "library" ? "study-source selected" : "study-source"}><input type="radio" name="sourceMode" checked={form.sourceMode === "library"} onChange={() => updateForm("sourceMode", "library")} /><strong>Biblioteca personale</strong><small>Usa dispense e PDF importati come riferimento principale.</small></label><label className={form.sourceMode === "external" ? "study-source selected" : "study-source"}><input type="radio" name="sourceMode" checked={form.sourceMode === "external"} onChange={() => updateForm("sourceMode", "external")} /><strong>Conoscenze generali</strong><small>Programma costruito dal modello locale; non è una ricerca web aggiornata.</small></label><label className={form.sourceMode === "mixed" ? "study-source selected" : "study-source"}><input type="radio" name="sourceMode" checked={form.sourceMode === "mixed"} onChange={() => updateForm("sourceMode", "mixed")} /><strong>Modalità mista</strong><small>Documenti personali integrati con conoscenze generali, distinguendo le due basi.</small></label></div>{(form.sourceMode === "library" || form.sourceMode === "mixed") && <div className="study-document-picker">{documents.length ? documents.map((document) => <label className="study-document-option" key={document.id}><input type="checkbox" checked={form.documentIds.includes(document.id)} onChange={() => toggleDocument(document.id)} /><span><strong>{document.name}</strong><small>{document.page_count} pagine · Biblioteca locale</small></span></label>) : <div className="empty-inline">La Biblioteca è vuota. Importa prima un PDF o scegli Conoscenze generali.</div>}</div>}</div>
        <div className="study-form-section"><h2><CalendarDays size={17} /> Disponibilità</h2><label className="field-label">Giorni in cui puoi studiare<div className="study-days">{weekdays.map((day) => <label key={day.id} className={form.days.includes(day.id) ? "study-day selected" : "study-day"}><input type="checkbox" checked={form.days.includes(day.id)} onChange={() => toggleDay(day.id)} />{day.label}</label>)}</div></label><div className="study-form-grid three"><label className="field-label">Sessioni a settimana<select value={form.sessionsPerWeek} onChange={(event) => updateForm("sessionsPerWeek", Number(event.target.value))}>{[1,2,3,4,5,6,7].map((n) => <option value={n} key={n}>{n}</option>)}</select></label><label className="field-label">Durata sessione<select value={form.sessionMinutes} onChange={(event) => updateForm("sessionMinutes", Number(event.target.value))}>{[30,45,60,75,90,120,150].map((n) => <option value={n} key={n}>{n} minuti</option>)}</select></label><label className="field-label">Orario preferito<input type="time" value={form.preferredTime} onChange={(event) => updateForm("preferredTime", event.target.value)} /></label></div></div>
        <div className="study-form-section"><h2><Sparkles size={17} /> Preferenze di apprendimento</h2><div className="study-form-grid three"><label className="field-label">Stile<select value={form.style} onChange={(event) => updateForm("style", event.target.value)}><option value="mixed">Misto: lettura, visuale e pratica</option><option value="reading">Prevalenza lettura</option><option value="visual">Prevalenza schemi e mappe</option><option value="practice">Prevalenza esercizi</option></select></label><label className="field-label">Profondità<select value={form.depth} onChange={(event) => updateForm("depth", event.target.value)}><option value="essential">Essenziale</option><option value="intermediate">Intermedia</option><option value="university">Universitaria</option><option value="advanced">Approfondita</option></select></label><label className="field-label">Supporto tutor<select value={form.support} onChange={(event) => updateForm("support", event.target.value)}><option value="high">Molto guidato</option><option value="moderate">Moderato</option><option value="low">Minimo</option></select></label></div><p className="fine-print">Le preferenze sono modificabili e non diventano etichette fisse: Hermione le adatterà osservando i risultati.</p></div>
        <div className="study-form-footer"><span className="fine-print">Il programma generato potrà essere modificato prima e durante lo studio.</span><button className="button button-primary" type="submit" disabled={busy}>{busy ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />}{busy ? "Creo il programma..." : "Crea obiettivo e programma"}</button></div>
      </form>
    </div>
  );

  if (screen === "preview" && pendingGoal) {
    const previewTopics: StudyTopic[] = pendingOutline.flatMap((macro, index) => {
      const rootId = 100000 + index;
      const root: StudyTopic = { id: rootId, goal_id: pendingGoal.id, parent_id: null, title: macro.title, description: macro.description, estimated_minutes: macro.estimatedMinutes, position: index, mastery_score: null, last_studied_at: null, next_review_at: null, weakness_notes: "", status: "not_started" };
      const chapters = macro.chapters.map((chapter, childIndex): StudyTopic => ({
        id: 200000 + index * 100 + childIndex, goal_id: pendingGoal.id, parent_id: rootId,
        title: chapter.title, description: chapter.description, estimated_minutes: chapter.estimatedMinutes,
        position: childIndex, mastery_score: null, last_studied_at: null, next_review_at: null,
        weakness_notes: "", status: "not_started"
      }));
      return [root, ...chapters];
    });
    const preview = buildSchedulePreview(pendingGoal, previewTopics);
    return (
      <div className="page-stack study-plan">
        <section className="page-heading"><div><button className="text-button" onClick={() => void cancelProgramPreview()}><ArrowLeft size={14} /> Annulla bozza</button><p className="eyebrow">ANTEPRIMA · PRIMA DELL'ATTIVAZIONE</p><h1>Rivedi il programma</h1><p className="page-subtitle">{pendingGoal.title} · {pendingGoal.subject} · Traguardo {new Date(pendingGoal.target_date + "T12:00:00").toLocaleDateString("it-IT")}</p></div><button className="button button-primary" disabled={busy || !pendingOutline.length} onClick={() => void confirmProgram()}>{busy ? <LoaderCircle className="spin" size={15} /> : <CheckCircle2 size={15} />} Conferma programma e calendario</button></section>
        {message && <div className="inline-notice" role="status">{message}</div>}
        <section className="study-goal-overview panel"><div><span>Carico stimato</span><strong>{Math.round(preview.workloadMinutes / 60 * 10) / 10} ore</strong><small>Tempo stimato sui capitoli inseriti</small></div><div><span>Capacità disponibile</span><strong className="study-overview-secondary">{Math.round(preview.capacityMinutes / 60 * 10) / 10} ore</strong><small>{pendingGoal.sessions_per_week} sessioni/settimana · {pendingGoal.session_minutes} min/sessione</small></div><div><span>Fattibilità</span><strong className="study-overview-secondary">{pendingOutline.length ? (preview.feasible ? "Compatibile" : "Da rivedere") : "Da completare"}</strong><small>{pendingOutline.length ? (preview.feasible ? preview.sessions.length + " sessioni pianificabili" : preview.unscheduledTopics.length + " argomenti da redistribuire") : "Aggiungi almeno un argomento"}</small></div></section>
        {pendingOutline.length > 0 && !preview.feasible && <div className="inline-notice warning"><AlertTriangle size={15} /> Il carico supera il tempo disponibile. Non attiverò un calendario che finga di coprire tutto: puoi ridurre il programma oppure confermare sapendo che alcune voci resteranno senza sessione.</div>}
        <section className="panel"><div className="section-title-row compact"><div><h2>Programma proposto</h2><p>Modifica titoli e durata, aggiungi o rimuovi macroargomenti e capitoli. Nulla viene attivato finché non confermi.</p></div><button className="button button-secondary small" onClick={addOutlineMacro}><Plus size={14} /> Aggiungi macroargomento</button></div>
          {!pendingOutline.length && <div className="empty-inline">La generazione automatica non ha prodotto una bozza. Puoi creare manualmente il primo macroargomento.</div>}
          <div className="study-topic-tree">{pendingOutline.map((macro, macroIndex) => <article className="study-macro-topic" key={macroIndex}><div className="study-macro-heading"><div className="study-outline-fields"><input aria-label="Titolo macroargomento" value={macro.title} onChange={(event) => updateOutlineItem(macroIndex, null, "title", event.target.value)} /><textarea aria-label="Descrizione macroargomento" rows={2} value={macro.description} onChange={(event) => updateOutlineItem(macroIndex, null, "description", event.target.value)} placeholder="Descrizione e obiettivi di apprendimento" /><label>Minuti stimati<input type="number" min={15} max={720} step={15} value={macro.estimatedMinutes} onChange={(event) => updateOutlineItem(macroIndex, null, "estimatedMinutes", Math.max(15, Number(event.target.value) || 15))} /></label></div><button className="icon-button danger" title="Rimuovi macroargomento" onClick={() => removeOutlineMacro(macroIndex)}><X size={15} /></button></div><div className="study-outline-chapters">{macro.chapters.map((chapter, chapterIndex) => <div className="study-outline-chapter" key={chapterIndex}><input aria-label="Titolo capitolo" value={chapter.title} onChange={(event) => updateOutlineItem(macroIndex, chapterIndex, "title", event.target.value)} /><input aria-label="Minuti capitolo" type="number" min={15} max={360} step={15} value={chapter.estimatedMinutes} onChange={(event) => updateOutlineItem(macroIndex, chapterIndex, "estimatedMinutes", Math.max(15, Number(event.target.value) || 15))} /><button className="icon-button danger" title="Rimuovi capitolo" onClick={() => removeOutlineChapter(macroIndex, chapterIndex)}><X size={14} /></button></div>)}<button className="text-button" onClick={() => addOutlineChapter(macroIndex)}><Plus size={13} /> Aggiungi capitolo</button></div></article>)}</div>
        </section>
        <div className="study-form-footer"><span className="fine-print">La conferma salva il programma e crea le sessioni nel calendario. Potrai spostarle in seguito.</span><button className="button button-primary" disabled={busy || !pendingOutline.some((macro) => macro.title.trim())} onClick={() => void confirmProgram()}>{busy ? <LoaderCircle className="spin" size={15} /> : <CheckCircle2 size={15} />} Conferma e attiva</button></div>
      </div>
    );
  }

  if (screen === "session" && selectedGoal && selectedSession) {
    const topic = selectedSession.topic_id ? topicById.get(selectedSession.topic_id) : null;
    const lessonText = lessonTab === "summary" ? lesson?.summary : lessonTab === "map" ? lesson?.mindMap : lessonTab === "examples" ? lesson?.examples : lesson?.lesson;
    return (
      <div className="page-stack study-plan">
        <section className="page-heading"><div><button className="text-button" onClick={() => setScreen("detail")}><ArrowLeft size={14} /> Torna al programma</button><p className="eyebrow">SESSIONE DI STUDIO · {selectedSession.kind.toUpperCase()}</p><h1>{topic?.title ?? selectedSession.title}</h1><p className="page-subtitle">{selectedGoal.subject} · {selectedSession.duration_minutes} minuti · {dateLabel(selectedSession.scheduled_at)}</p></div><button className="button button-secondary" onClick={() => void completeLesson()}><CheckCircle2 size={15} /> Completa sessione</button></section>
        {message && <div className="inline-notice" role="status">{message}</div>}
        <div className="study-session-layout"><aside className="panel study-session-index"><h3>Strumenti della lezione</h3>{(["lesson","summary","map","examples","activities","notes"] as const).map((key) => <button key={key} className={lessonTab === key ? "study-tool active" : "study-tool"} onClick={() => setLessonTab(key)}>{key === "lesson" ? <BookOpen size={15} /> : key === "summary" ? <ListChecks size={15} /> : key === "map" ? <Activity size={15} /> : key === "examples" ? <Sparkles size={15} /> : key === "activities" ? <Check size={15} /> : <FileText size={15} />}{key === "lesson" ? "Lezione" : key === "summary" ? "Riassunto" : key === "map" ? "Mappa concettuale" : key === "examples" ? "Esempi e confronti" : key === "activities" ? "Attività e verifica" : "Appunti personali"}</button>)}<div className="study-index-foot"><span>Fonti della lezione</span><small>{lesson?.sourceSummary ?? "Non ancora recuperate"}</small></div></aside>
          <section className="panel study-lesson-panel"><div className="study-lesson-heading"><div><span className="count-pill">{selectedSession.kind === "review" ? "Ripasso attivo" : "Lezione strutturata"}</span><h2>{lessonTab === "lesson" ? "Comprendi il contenuto" : lessonTab === "summary" ? "Riassunto" : lessonTab === "map" ? "Mappa concettuale" : lessonTab === "examples" ? "Esempi e collegamenti" : lessonTab === "activities" ? "Verifica la comprensione" : "I tuoi appunti"}</h2></div><div className="study-lesson-actions">{lesson && lessonTab !== "notes" && <button className="icon-button" title="Ascolta" onClick={() => speak(lessonText || lesson?.questions.join(". ") || "")}><Volume2 size={16} /></button>}{!lesson && <button className="button button-primary small" disabled={lessonBusy} onClick={() => void generateLesson()}>{lessonBusy ? <LoaderCircle className="spin" size={14} /> : <Sparkles size={14} />} Genera lezione</button>}</div></div>
            {!lesson && <div className="study-empty-lesson"><div className="empty-icon"><BookOpen size={25} /></div><h3>La sessione è pronta</h3><p>Hermione preparerà spiegazione, riassunto, mappa, esempi e attività dalla stessa base di conoscenza.</p><button className="button button-primary" disabled={lessonBusy} onClick={() => void generateLesson()}>{lessonBusy ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />} Prepara la lezione</button></div>}
            {lesson && lessonTab !== "notes" && lessonTab !== "activities" && <div className="study-markdown">{lessonText || "Sezione non disponibile."}</div>}
            {lesson && lessonTab === "activities" && <div className="study-activities"><h3>Attività di comprensione</h3>{lesson.activities.map((item, index) => <details className="study-activity" key={index}><summary>{item.question}</summary><p>{item.expectedAnswer || "Rielabora la risposta con il tutor."}</p></details>)}<h3>Verifica rapida</h3><p>Rispondi alle domande aperte. Hermione valuterà conoscenza, comprensione, completezza e collegamenti.</p>{lesson.questions.map((question, index) => <label className="field-label" key={index}>{index + 1}. {question}<textarea rows={3} value={assessmentAnswers[index] ?? ""} onChange={(event) => setAssessmentAnswers((current) => { const next = [...current]; next[index] = event.target.value; return next; })} /></label>)}<button className="button button-primary" disabled={busy || !lesson.questions.length} onClick={() => void evaluateQuickCheck()}>{busy ? <LoaderCircle className="spin" size={14} /> : <GraduationCap size={14} />} Valuta le risposte</button>
              {assessmentResult && <div className="study-assessment-result"><div className="study-score"><strong>{assessmentResult.score}/100</strong><span>{assessmentResult.judgment}</span></div><p>{assessmentResult.feedback}</p><div className="study-feedback-grid"><div><strong>Punti solidi</strong>{assessmentResult.strengths.map((item, index) => <span key={index}>+ {item}</span>)}</div><div><strong>Da consolidare</strong>{assessmentResult.gaps.map((item, index) => <span key={index}>• {item}</span>)}</div></div>{assessmentResult.score < 60 && <div className="study-recovery"><strong>Come vuoi procedere?</strong><p>Le lacune restano registrate in ogni caso. Sei tu a decidere se recuperare o continuare.</p>{recoveryOptions(assessmentResult.score).map((option) => <button key={option.id} className="study-recovery-option" onClick={() => void applyRecoveryChoice(option.id)}><strong>{option.title}</strong><small>{option.description}</small></button>)}</div>}{assessmentResult.score >= 60 && <button className="button button-secondary small" onClick={() => void applyRecoveryChoice("continue")}>Continua il programma</button>}</div>}
            </div>}
            {lessonTab === "notes" && <div className="study-notes-editor"><p>Annota dubbi, collegamenti e concetti da ricordare. Gli appunti vengono salvati nella sessione.</p><textarea value={studentNotes} onChange={(event) => setStudentNotes(event.target.value)} placeholder="Scrivi i tuoi appunti..." rows={14} /><button className="button button-secondary" onClick={() => void saveNotes()}><Save size={14} /> Salva appunti</button></div>}
          </section></div>
      </div>
    );
  }

  if (screen === "oral" && selectedGoal) return (
    <div className="page-stack study-plan"><section className="page-heading"><div><button className="text-button" onClick={() => setScreen("detail")}><ArrowLeft size={14} /> Torna all'obiettivo</button><p className="eyebrow">SIMULAZIONE D'ESAME</p><h1>Interrogazione orale</h1><p className="page-subtitle">{selectedGoal.title} · Puoi alternare dettatura vocale e risposta scritta.</p></div></section>
      {message && <div className="inline-notice" role="status">{message}</div>}{oralBusy && <div className="inline-notice"><LoaderCircle className="spin" size={14} /> Hermione sta valutando...</div>}
      {!oralResult && oralQuestions.length > 0 && <section className="panel oral-simulation"><div className="oral-progress"><span>Domanda {oralIndex + 1} di {oralQuestions.length}</span><div><i style={{ width: ((oralIndex + 1) / oralQuestions.length * 100) + "%" }} /></div></div><h2>{oralQuestions[oralIndex]}</h2><div className="oral-answer-tools"><button className="button button-secondary small" onClick={() => speak(oralQuestions[oralIndex])}><Volume2 size={14} /> Ascolta domanda</button><button className="button button-secondary small" disabled={listening} onClick={() => dictate(setOralDraft)}>{listening ? <MicOff size={14} /> : <Mic size={14} />}{listening ? "In ascolto..." : "Detta risposta"}</button></div><textarea rows={7} value={oralDraft} onChange={(event) => setOralDraft(event.target.value)} placeholder="Rispondi come se fossi davanti al docente..." /><div className="study-form-footer"><span className="fine-print">Puoi parlare oppure scrivere, anche alternando le modalità.</span>{oralIndex < oralQuestions.length - 1 ? <button className="button button-primary" disabled={!oralDraft.trim()} onClick={() => { setOralAnswers((current) => [...current, oralDraft]); setOralDraft(""); setOralIndex((current) => current + 1); }}>Prossima domanda <ChevronDown size={14} /></button> : <button className="button button-primary" disabled={!oralDraft.trim() || oralBusy} onClick={() => void finishOralSimulation()}><GraduationCap size={14} /> Concludi e valuta</button>}</div></section>}
      {oralResult && <section className="panel study-assessment-result"><div className="study-score"><strong>{oralResult.score}/100</strong><span>{oralResult.judgment}</span></div><h2>Valutazione della simulazione</h2><p>{oralResult.feedback}</p><div className="study-feedback-grid"><div><strong>Punti solidi</strong>{oralResult.strengths.map((item, index) => <span key={index}>+ {item}</span>)}</div><div><strong>Da consolidare</strong>{oralResult.gaps.map((item, index) => <span key={index}>• {item}</span>)}</div></div><p className="fine-print">Valutazione orientativa del modello, non garanzia del voto reale e non giudizio ufficiale.</p><button className="button button-primary" onClick={() => setScreen("detail")}>Torna all'obiettivo</button></section>}
    </div>
  );

  if (screen === "detail" && selectedGoal) return (
    <div className="page-stack study-plan">
      <section className="page-heading"><div><button className="text-button" onClick={() => setScreen("goals")}><ArrowLeft size={14} /> Tutti gli obiettivi</button><p className="eyebrow">{selectedGoal.goal_type === "exam" ? "PREPARAZIONE ESAME" : "PREPARAZIONE VERIFICA"}</p><h1>{selectedGoal.title}</h1><p className="page-subtitle">{selectedGoal.subject} · Traguardo {new Date(selectedGoal.target_date + "T12:00:00").toLocaleDateString("it-IT")} · {sessions.length} sessioni pianificate</p></div><div className="study-heading-actions"><button className="button button-secondary" onClick={() => void startOralSimulation()} disabled={oralBusy || !topics.length}><GraduationCap size={15} /> Interrogazione simulata</button><button className="icon-button" title="Archivia obiettivo" onClick={() => void archiveGoal()}><X size={16} /></button></div></section>
      {message && <div className="inline-notice" role="status">{message}</div>}{scheduleWarning && <div className="inline-notice warning"><AlertTriangle size={15} /> {scheduleWarning}</div>}
      <section className="study-goal-overview panel"><div><span>Avanzamento del programma</span><strong>{progress}%</strong><div className="study-progress-track"><i style={{ width: progress + "%" }} /></div><small>{completedTopics} capitoli consolidati su {leafTopics.length}</small></div><div><span>Prossima sessione</span><strong className="study-overview-secondary">{nextSession ? dateLabel(nextSession.scheduled_at) : "Nessuna in programma"}</strong><small>{nextSession?.title ?? "Aggiungi un argomento o genera una sessione."}</small></div><div><span>Media verifiche</span><strong className="study-overview-secondary">{averageScore === null ? "—" : averageScore + "/100"}</strong><small>{attempts.length} valutazioni registrate</small></div></section>
      <div className="study-tabs">{(["program","calendar","assessments","statistics"] as const).map((key) => <button key={key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>{key === "program" ? "Programma" : key === "calendar" ? "Calendario" : key === "assessments" ? "Verifiche" : "Statistiche"}</button>)}</div>
      {tab === "program" && <section className="panel"><div className="section-title-row compact"><div><h2>Programma gerarchico</h2><p>Apri una sessione, aggiungi argomenti e controlla le lacune.</p></div><button className="button button-secondary small" onClick={() => void addManualTopic()}><Plus size={14} /> Aggiungi argomento</button></div>
        {!topics.length ? <div className="empty-library"><div className="empty-icon"><ListChecks size={24} /></div><h3>Programma ancora da completare</h3><p>Installa un modello AI o aggiungi manualmente i macroargomenti e i capitoli.</p><button className="button button-primary" onClick={() => void addManualTopic()}><Plus size={15} /> Aggiungi il primo argomento</button></div> : <div className="study-topic-tree">{rootTopics.map((root) => <article className="study-macro-topic" key={root.id}><div className="study-macro-heading"><div><span className={"study-topic-status " + scoreTone(root.mastery_score)} /><div><strong>{root.title}</strong><small>{root.description}</small></div></div><div className="study-chapter-actions"><button className="button button-secondary small" onClick={() => void editTopic(root)}>Modifica</button><button className="button button-secondary small" onClick={() => void addManualChapter(root)}><Plus size={13} /> Aggiungi capitolo</button><button className="text-button" onClick={() => void createSessionForTopic(root)}>Avvia sessione →</button></div></div>{topics.filter((topic) => topic.parent_id === root.id).map((chapter) => <div className="study-chapter" key={chapter.id}><div className="study-chapter-copy"><span className={"study-topic-status " + scoreTone(chapter.mastery_score)} /><div><strong>{chapter.title}</strong><small>{chapter.status === "mastered" ? "Consolidato" : chapter.status === "needs_review" ? "Da recuperare" : chapter.status === "in_progress" ? "In studio" : "Da iniziare"}{chapter.mastery_score !== null ? " · " + chapter.mastery_score + "/100" : ""}{chapter.next_review_at ? " · Ripasso " + new Date(chapter.next_review_at).toLocaleDateString("it-IT") : ""}</small></div></div><div className="study-chapter-actions"><button className="button button-secondary small" onClick={() => void editTopic(chapter)}>Modifica</button><button className="button button-secondary small" onClick={() => void createSessionForTopic(chapter)}><BookOpen size={13} /> Lezione</button><button className="button button-secondary small" onClick={() => void createSessionForTopic(chapter, "review")}><RefreshCw size={13} /> Ripasso</button></div></div>)}</article>)}</div>}</section>}
      {tab === "calendar" && <section className="panel"><div className="section-title-row compact"><div><h2>Calendario dinamico</h2><p>Sposta le sessioni quando serve. Le attività completate restano nello storico.</p></div></div>{sessions.length ? <div className="study-calendar-list">{sessions.map((session) => <div className="study-calendar-row" key={session.id}><div className="study-calendar-date"><strong>{new Date(session.scheduled_at).toLocaleDateString("it-IT", { day: "2-digit", month: "short" })}</strong><small>{new Date(session.scheduled_at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}</small></div><div className="study-calendar-copy"><strong>{session.title}</strong><small>{session.duration_minutes} min · {session.kind === "review" ? "Ripasso" : "Lezione"} · {session.status === "completed" ? "Completata" : session.status === "in_progress" ? "In corso" : "Pianificata"}</small></div><div className="study-calendar-actions">{session.status !== "completed" && <input aria-label="Sposta sessione" type="date" min={todayKey()} value={session.scheduled_at.slice(0, 10)} onChange={(event) => void reschedule(session, event.target.value)} />}<button className="button button-primary small" onClick={() => void startSession(session)}>{session.status === "completed" ? "Riapri" : "Apri"}</button></div></div>)}</div> : <div className="empty-inline">Non ci sono ancora sessioni. Aggiungi un capitolo al programma.</div>}</section>}
      {tab === "assessments" && <section className="panel"><div className="section-title-row compact"><div><h2>Registro delle valutazioni</h2><p>Verifiche e simulazioni orali con lacune e punti di forza.</p></div></div>{attempts.length ? <div className="study-attempt-list">{attempts.map((attempt) => <article className="study-attempt" key={attempt.id}><div className="study-score compact"><strong>{attempt.score}/100</strong><span>{attempt.judgment}</span></div><div><strong>{attempt.mode === "oral_simulation" ? "Interrogazione simulata" : "Verifica di capitolo"}</strong><small>{dateLabel(attempt.created_at)}</small><p>{attempt.feedback}</p>{attempt.gaps.length > 0 && <small className="weakness-text">Da consolidare: {attempt.gaps.join(" · ")}</small>}</div></article>)}</div> : <div className="empty-inline">Nessuna verifica completata. Svolgi una verifica rapida o avvia un'interrogazione simulata.</div>}</section>}
      {tab === "statistics" && <section className="panel"><div className="section-title-row compact"><div><h2>Andamento della preparazione</h2><p>Il voto delle singole prove è distinto dalla stima della preparazione complessiva.</p></div></div><div className="study-stat-grid"><div><span>Media delle prove</span><strong>{averageScore === null ? "—" : averageScore + "/100"}</strong></div><div><span>Argomenti da recuperare</span><strong>{weakTopics.length}</strong></div><div><span>Sessioni completate</span><strong>{sessions.filter((item) => item.status === "completed").length}/{sessions.length}</strong></div><div><span>Tempo pianificato</span><strong>{sessions.reduce((sum, item) => sum + item.duration_minutes, 0)} min</strong></div></div>{weakTopics.length > 0 && <div className="study-weak-list"><h3>Argomenti che richiedono attenzione</h3>{weakTopics.map((topic) => <div key={topic.id}><strong>{topic.title}</strong><small>{topic.weakness_notes || "Preparazione da consolidare"} · ripasso {topic.next_review_at ? new Date(topic.next_review_at).toLocaleDateString("it-IT") : "da programmare"}</small></div>)}</div>}<p className="fine-print">La preparazione complessiva è una stima orientativa basata su copertura, verifiche e lacune aperte; non predice con certezza il voto reale.</p></section>}
      {showPreferences && <StudyPreferencePanel preferences={preferences} onSave={(value) => void savePreferences(value)} onToggleSystem={(enabled) => void toggleSystemNotifications(enabled)} onClose={() => setShowPreferences(false)} />}
      <div className="study-detail-footer"><button className="text-button" onClick={() => setShowPreferences((value) => !value)}><Settings2 size={14} /> Preferenze tutor e notifiche</button><span className="fine-print">Le proposte del tutor non modificano il programma senza una tua scelta.</span></div>
    </div>
  );

  return (
    <div className="page-stack study-plan">
      <section className="page-heading"><div><p className="eyebrow">IL TUO PERCORSO, CON UN TUTOR ADATTIVO</p><h1>Piano di Studio</h1><p className="page-subtitle">Definisci un traguardo. Hermione organizza le tappe, segue i progressi e sceglie quando proporti un ripasso, lasciando a te le decisioni.</p></div><button className="button button-primary" onClick={() => { setMessage(""); setScreen("create"); }}><Plus size={16} /> Nuovo obiettivo</button></section>
      {message && <div className="inline-notice" role="status">{message}</div>}
      <section className="study-dashboard-grid"><article className="study-dashboard-card"><span>Obiettivi attivi</span><strong>{goals.length}</strong><small>Esami e verifiche in preparazione</small></article><article className="study-dashboard-card"><span>Sessioni da completare</span><strong>{goals.length ? goals.reduce((sum, goal) => sum + (goal.id === selectedGoalId ? sessions.filter((item) => item.status !== "completed").length : 0), 0) : 0}</strong><small>Attività dell'obiettivo aperto</small></article><article className="study-dashboard-card"><span>Modello AI</span><strong className="study-model-value">{activeModel || "Non installato"}</strong><small>{activeModel ? "Pronto a generare programmi e lezioni" : "Apri Impostazioni AI per installarlo"}</small></article></section>
      {goals.length ? <section className="panel"><div className="section-title-row compact"><div><h2>I tuoi obiettivi</h2><p>Ogni traguardo ha un programma, un calendario e uno storico distinti.</p></div><span className="count-pill">{goals.length} attivi</span></div><div className="study-goal-list">{goals.map((goal) => <StudyGoalCard key={goal.id} goal={goal} onOpen={() => { setSelectedGoalId(goal.id); setScreen("detail"); setTab("program"); setMessage(""); }} />)}</div></section> : <section className="panel study-empty-goals"><div className="empty-icon"><Target size={25} /></div><h2>Il tuo primo obiettivo inizia qui</h2><p>Crea un esame o una verifica. Potrai scegliere i PDF, il tempo disponibile e il tipo di supporto.</p><button className="button button-primary" onClick={() => setScreen("create")}><Plus size={15} /> Crea il primo obiettivo</button></section>}
      <section className="panel study-adaptive-card"><div className="study-adaptive-icon"><Sparkles size={19} /></div><div><strong>Come lavora Hermione</strong><p>Il tutor usa i risultati per adattare i ripassi. Una verifica insufficiente non blocca automaticamente il programma: propone recupero mirato, ripetizione del capitolo o prosecuzione. Se scegli di proseguire, la lacuna rimane registrata.</p></div><button className="text-button" onClick={() => setShowPreferences((value) => !value)}><Settings2 size={14} /> Preferenze</button></section>
      {showPreferences && <StudyPreferencePanel preferences={preferences} onSave={(value) => void savePreferences(value)} onToggleSystem={(enabled) => void toggleSystemNotifications(enabled)} onClose={() => setShowPreferences(false)} />}
    </div>
  );
}

function StudyGoalCard({ goal, onOpen }: { goal: StudyGoal; onOpen: () => void }) {
  return <article className="study-goal-card"><div className="study-goal-card-icon"><GraduationCap size={20} /></div><div className="study-goal-card-copy"><div className="study-goal-card-heading"><strong>{goal.title}</strong><span>{goal.goal_type === "exam" ? "Esame" : "Verifica"}</span></div><small>{goal.subject} · Scadenza {new Date(goal.target_date + "T12:00:00").toLocaleDateString("it-IT")}</small><div className="study-goal-meta"><span>{goal.source_mode === "library" ? "Biblioteca personale" : goal.source_mode === "mixed" ? "Fonti miste" : "Conoscenze generali"}</span><span>{goal.sessions_per_week} sessioni/settimana</span></div></div><button className="button button-secondary small" onClick={onOpen}>Apri obiettivo →</button></article>;
}

function StudyPreferencePanel({ preferences, onSave, onToggleSystem, onClose }: {
  preferences: StudyPreferences | null; onSave: (value: StudyPreferences) => void; onToggleSystem: (enabled: boolean) => void; onClose: () => void;
}) {
  const [draft, setDraft] = useState<StudyPreferences>(preferences ?? { in_app_notifications: true, system_notifications: false, quiet_hours_enabled: true, quiet_hours_start: "22:00", quiet_hours_end: "08:00", notify_sessions: true, notify_reviews: true, notify_results: true, notify_suggestions: true });
  useEffect(() => { if (preferences) setDraft(preferences); }, [preferences]);
  function update<K extends keyof StudyPreferences>(key: K, value: StudyPreferences[K]) { setDraft((current) => ({ ...current, [key]: value })); }
  return <section className="panel study-preferences"><div className="section-title-row compact"><div><h2>Preferenze del tutor e notifiche</h2><p>La dashboard resta il centro di controllo; le notifiche desktop sono facoltative.</p></div><button className="icon-button" onClick={onClose}><X size={15} /></button></div><div className="study-preference-grid"><label><input type="checkbox" checked={draft.in_app_notifications} onChange={(event) => update("in_app_notifications", event.target.checked)} /> Centro notifiche interno</label><label><input type="checkbox" checked={draft.notify_sessions} onChange={(event) => update("notify_sessions", event.target.checked)} /> Sessioni in arrivo</label><label><input type="checkbox" checked={draft.notify_reviews} onChange={(event) => update("notify_reviews", event.target.checked)} /> Ripassi intelligenti</label><label><input type="checkbox" checked={draft.notify_results} onChange={(event) => update("notify_results", event.target.checked)} /> Risultati verifiche</label><label><input type="checkbox" checked={draft.notify_suggestions} onChange={(event) => update("notify_suggestions", event.target.checked)} /> Suggerimenti del tutor</label></div><div className="study-preference-native"><div><strong>Notifiche di Windows</strong><small>Possono comparire anche quando Hermione è ridotta a icona. Su Windows richiedono l'app installata; in sviluppo possono avere un aspetto diverso.</small></div><button className="button button-secondary small" onClick={() => onToggleSystem(!draft.system_notifications)}>{draft.system_notifications ? "Disattiva" : "Attiva"}</button></div><label className="study-preference-quiet"><input type="checkbox" checked={draft.quiet_hours_enabled} onChange={(event) => update("quiet_hours_enabled", event.target.checked)} /> Rispetta gli orari di silenzio</label>{draft.quiet_hours_enabled && <div className="study-form-grid two"><label className="field-label">Dalle<input type="time" value={draft.quiet_hours_start} onChange={(event) => update("quiet_hours_start", event.target.value)} /></label><label className="field-label">Alle<input type="time" value={draft.quiet_hours_end} onChange={(event) => update("quiet_hours_end", event.target.value)} /></label></div>}<div className="study-form-footer"><span className="fine-print">Le notifiche desktop rispettano gli orari di silenzio. Le attività restano nel calendario.</span><button className="button button-primary" onClick={() => onSave(draft)}><Save size={14} /> Salva preferenze</button></div></section>;
}

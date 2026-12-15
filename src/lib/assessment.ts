export type QuestionType = "single_choice" | "multiple_choice" | "true_false" | "open";
export type AnswerValue = string | string[];
export interface AssessmentOption { id: string; label: string }
export interface AssessmentQuestion {
  id: string; type: QuestionType; prompt: string; options: AssessmentOption[];
  correctAnswers: string[]; expectedAnswer: string; rubric: string[];
  explanation: string; sourcePages: number[];
}
export interface GeneratedAssessment { title: string; questions: AssessmentQuestion[] }
export interface QuestionResult { questionId: string; score: number; feedback: string; correct: boolean }

export const questionLabels: Record<QuestionType, string> = {
  single_choice: "Risposta multipla singola",
  multiple_choice: "Risposta multipla con più soluzioni",
  true_false: "Vero o falso",
  open: "Risposta aperta"
};

export function parseAssistantJson(raw: string): unknown {
  const cleaned = raw.replace(/^\x60{3}(?:json)?/i, "").replace(/\x60{3}$/i, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Il modello non ha restituito un oggetto JSON valido.");
  return JSON.parse(cleaned.slice(start, end + 1));
}

export function normalizeAssessment(raw: unknown, allowedPages: Set<number>): GeneratedAssessment {
  if (!raw || typeof raw !== "object") throw new Error("Formato prova non valido.");
  const source = raw as { title?: unknown; questions?: unknown };
  if (!Array.isArray(source.questions)) throw new Error("Nel risultato manca l'elenco delle domande.");
  const questions: AssessmentQuestion[] = [];

  source.questions.forEach((value, index) => {
    const item = value as Record<string, unknown>;
    if (!item || typeof item.prompt !== "string" || !item.prompt.trim()) return;
    const type = item.type as QuestionType;
    if (!["single_choice", "multiple_choice", "true_false", "open"].includes(type)) return;
    const options = Array.isArray(item.options)
      ? item.options.map((option, optionIndex) => {
          const entry = option as Record<string, unknown>;
          return { id: typeof entry.id === "string" ? entry.id : String.fromCharCode(65 + optionIndex), label: typeof entry.label === "string" ? entry.label : "" };
        }).filter((option) => option.label.trim())
      : [];
    const correctAnswers = Array.isArray(item.correctAnswers) ? item.correctAnswers.filter((answer): answer is string => typeof answer === "string") : [];
    const expectedAnswer = typeof item.expectedAnswer === "string" ? item.expectedAnswer : "";
    const optionIds = options.map((option) => option.id);
    if (new Set(optionIds).size !== optionIds.length) return;
    if (new Set(correctAnswers).size !== correctAnswers.length) return;
    if (type === "single_choice" && (options.length < 3 || options.length > 5 || correctAnswers.length !== 1 || !options.some((option) => correctAnswers.includes(option.id)))) return;
    if (type === "multiple_choice" && (options.length < 3 || options.length > 5 || correctAnswers.length < 2 || correctAnswers.length > 3 || !correctAnswers.every((answer) => options.some((option) => option.id === answer)))) return;
    if (type === "true_false" && (
      options.length !== 2 ||
      !["TRUE", "FALSE"].every((id) => options.some((option) => option.id === id)) ||
      correctAnswers.length !== 1 ||
      !["TRUE", "FALSE"].includes(correctAnswers[0])
    )) return;
    if (type === "open" && !expectedAnswer.trim()) return;
    const pages = Array.isArray(item.sourcePages) ? item.sourcePages.map(Number).filter((page) => Number.isInteger(page) && allowedPages.has(page)) : [];
    questions.push({
      id: typeof item.id === "string" ? item.id : "q" + (index + 1),
      type, prompt: item.prompt.trim(), options, correctAnswers, expectedAnswer,
      rubric: Array.isArray(item.rubric) ? item.rubric.filter((entry): entry is string => typeof entry === "string") : [],
      explanation: typeof item.explanation === "string" ? item.explanation : "",
      sourcePages: [...new Set(pages)]
    });
  });
  if (!questions.length) throw new Error("Non è stato possibile validare le domande generate. Prova un altro modello o riduci il numero.");
  return { title: typeof source.title === "string" && source.title.trim() ? source.title.trim() : "Prova di studio", questions };
}

export function sameAnswers(actual: string[], expected: string[]) {
  const a = [...actual].sort();
  const b = [...expected].sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function formatTime(seconds: number) {
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}

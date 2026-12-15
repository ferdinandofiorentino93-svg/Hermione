import { describe, expect, it } from "vitest";
import {
  formatTime,
  normalizeAssessment,
  parseAssistantJson,
  sameAnswers
} from "./assessment";

describe("assessment utilities", () => {
  it("parses JSON responses wrapped in a Markdown fence", () => {
    const fence = String.fromCharCode(96).repeat(3);
    const raw = fence + "json\n{\"title\":\"Test\",\"questions\":[]}\n" + fence;
    expect(parseAssistantJson(raw)).toEqual({ title: "Test", questions: [] });
  });

  it("validates a single-choice question and keeps only allowed source pages", () => {
    const result = normalizeAssessment({
      title: "Ecologia",
      questions: [{
        id: "q1",
        type: "single_choice",
        prompt: "Che cos'è una nicchia ecologica?",
        options: [
          { id: "A", label: "Il ruolo di una specie nell'ecosistema" },
          { id: "B", label: "La sola area geografica occupata" },
          { id: "C", label: "La dimensione di una popolazione" },
          { id: "D", label: "Una relazione esclusivamente trofica" }
        ],
        correctAnswers: ["A"],
        expectedAnswer: "",
        rubric: [],
        explanation: "La nicchia descrive il ruolo e le condizioni di vita della specie.",
        sourcePages: [3, 99]
      }]
    }, new Set([3, 4]));

    expect(result.questions).toHaveLength(1);
    expect(result.questions[0].correctAnswers).toEqual(["A"]);
    expect(result.questions[0].sourcePages).toEqual([3]);
  });

  it("rejects malformed closed questions instead of grading them", () => {
    expect(() => normalizeAssessment({
      title: "Invalid",
      questions: [{
        id: "q1",
        type: "single_choice",
        prompt: "Domanda non valida",
        options: [{ id: "A", label: "A" }],
        correctAnswers: ["A"]
      }]
    }, new Set([1]))).toThrow(/non è stato possibile validare/i);
  });

  it("rejects duplicated option IDs and more than three keyed answers", () => {
    const duplicated = {
      questions: [{
        id: "q1",
        type: "single_choice",
        prompt: "Domanda con ID duplicati",
        options: [
          { id: "A", label: "Prima" },
          { id: "A", label: "Seconda" },
          { id: "C", label: "Terza" }
        ],
        correctAnswers: ["A"]
      }]
    };
    expect(() => normalizeAssessment(duplicated, new Set([1]))).toThrow();

    const tooManyAnswers = {
      questions: [{
        id: "q2",
        type: "multiple_choice",
        prompt: "Domanda con troppe risposte",
        options: [
          { id: "A", label: "Uno" },
          { id: "B", label: "Due" },
          { id: "C", label: "Tre" },
          { id: "D", label: "Quattro" }
        ],
        correctAnswers: ["A", "B", "C", "D"]
      }]
    };
    expect(() => normalizeAssessment(tooManyAnswers, new Set([1]))).toThrow();
  });

  it("requires the explicit TRUE and FALSE values for true-false questions", () => {
    const invalid = {
      questions: [{
        id: "q1",
        type: "true_false",
        prompt: "La fotosintesi avviene nei cloroplasti.",
        options: [
          { id: "A", label: "Vero" },
          { id: "B", label: "Falso" }
        ],
        correctAnswers: ["A"]
      }]
    };
    expect(() => normalizeAssessment(invalid, new Set([1]))).toThrow();

    const valid = {
      questions: [{
        id: "q2",
        type: "true_false",
        prompt: "La fotosintesi avviene nei cloroplasti.",
        options: [
          { id: "TRUE", label: "Vero" },
          { id: "FALSE", label: "Falso" }
        ],
        correctAnswers: ["TRUE"]
      }]
    };
    expect(normalizeAssessment(valid, new Set([1])).questions).toHaveLength(1);
  });

  it("validates open questions only when a model answer exists", () => {
    const result = normalizeAssessment({
      questions: [{
        id: "q1",
        type: "open",
        prompt: "Spiega il processo.",
        options: [],
        correctAnswers: [],
        expectedAnswer: "Risposta di riferimento",
        rubric: ["Descrive i passaggi"],
        explanation: "",
        sourcePages: [2]
      }]
    }, new Set([2]));
    expect(result.questions[0].type).toBe("open");
    expect(result.questions[0].rubric).toEqual(["Descrive i passaggi"]);
  });

  it("compares multi-select answers independently of selection order", () => {
    expect(sameAnswers(["B", "A"], ["A", "B"])).toBe(true);
    expect(sameAnswers(["A"], ["A", "B"])).toBe(false);
  });

  it("formats exam timer consistently", () => {
    expect(formatTime(0)).toBe("00:00");
    expect(formatTime(125)).toBe("02:05");
  });
});

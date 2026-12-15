import { describe, expect, it } from "vitest";
import {
  buildSchedulePreview,
  judgmentForScore,
  recoveryOptions,
  reviewIntervalDays,
  type StudyGoal,
  type StudyTopic
} from "./study-plan";

const goal: StudyGoal = {
  id: 1,
  title: "Esame di Ecologia",
  subject: "Ecologia",
  goal_type: "exam",
  target_date: "2030-01-14",
  source_mode: "external",
  source_document_ids: [],
  days_of_week: [1, 3, 5],
  sessions_per_week: 3,
  session_minutes: 60,
  preferred_time: "18:00",
  style: "mixed",
  depth: "university",
  support: "moderate",
  status: "active",
  created_at: "2030-01-01T00:00:00.000Z"
};

function topic(id: number, title: string, minutes: number): StudyTopic {
  return {
    id,
    goal_id: 1,
    parent_id: null,
    title,
    description: "",
    estimated_minutes: minutes,
    position: id,
    mastery_score: null,
    last_studied_at: null,
    next_review_at: null,
    weakness_notes: "",
    status: "not_started"
  };
}

describe("valutazione del Piano di Studio", () => {
  it("assegna i giudizi qualitativi alle fasce concordate", () => {
    expect(judgmentForScore(20)).toBe("Gravemente insufficiente");
    expect(judgmentForScore(45)).toBe("Insufficiente");
    expect(judgmentForScore(55)).toBe("Preparazione debole");
    expect(judgmentForScore(65)).toBe("Sufficiente");
    expect(judgmentForScore(75)).toBe("Discreta");
    expect(judgmentForScore(85)).toBe("Buona");
    expect(judgmentForScore(95)).toBe("Ottima");
  });

  it("allunga gli intervalli di ripasso quando i risultati migliorano", () => {
    expect(reviewIntervalDays(30)).toBe(1);
    expect(reviewIntervalDays(45)).toBe(2);
    expect(reviewIntervalDays(55)).toBe(2);
    expect(reviewIntervalDays(65)).toBe(3);
    expect(reviewIntervalDays(75)).toBe(7);
    expect(reviewIntervalDays(85)).toBe(14);
    expect(reviewIntervalDays(95)).toBe(30);
    expect(reviewIntervalDays(null)).toBe(1);
  });

  it("lascia allo studente la scelta quando una verifica è insufficiente", () => {
    expect(recoveryOptions(45).map((option) => option.id)).toEqual(["recover", "repeat", "continue"]);
    expect(recoveryOptions(75).map((option) => option.id)).toEqual(["continue"]);
  });

  it("crea sessioni sui giorni disponibili entro la data obiettivo", () => {
    const preview = buildSchedulePreview(goal, [topic(1, "Biodiversità", 120), topic(2, "Popolazioni", 60)], new Date("2030-01-01T08:00:00"));
    expect(preview.feasible).toBe(true);
    expect(preview.sessions).toHaveLength(3);
    expect(preview.capacityMinutes).toBeGreaterThanOrEqual(preview.workloadMinutes);
    for (const session of preview.sessions) {
      expect([1, 3, 5]).toContain(new Date(session.scheduledAt).getDay());
      expect(new Date(session.scheduledAt).getTime()).toBeLessThanOrEqual(new Date("2030-01-14T23:59:59").getTime());
    }
  });

  it("segnala esplicitamente quando il carico non entra nel tempo disponibile", () => {
    const shortGoal = { ...goal, target_date: "2030-01-03" };
    const preview = buildSchedulePreview(shortGoal, [topic(1, "Ecologia delle comunità", 180)], new Date("2030-01-01T08:00:00"));
    expect(preview.feasible).toBe(false);
    expect(preview.unscheduledTopics).toContain("Ecologia delle comunità");
  });
});

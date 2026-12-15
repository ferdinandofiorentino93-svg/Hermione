import type Database from "@tauri-apps/plugin-sql";

export type GoalType = "exam" | "test";
export type SourceMode = "library" | "external" | "mixed";
export type SessionKind = "lesson" | "review" | "practice" | "oral";
export type SessionStatus = "planned" | "in_progress" | "completed" | "skipped";
export type TopicStatus = "not_started" | "in_progress" | "needs_review" | "mastered";

export interface StudyGoal {
  id: number;
  title: string;
  subject: string;
  goal_type: GoalType;
  target_date: string;
  source_mode: SourceMode;
  source_document_ids: number[];
  days_of_week: number[];
  sessions_per_week: number;
  session_minutes: number;
  preferred_time: string;
  style: string;
  depth: string;
  support: string;
  status: string;
  created_at: string;
}

export interface StudyTopic {
  id: number;
  goal_id: number;
  parent_id: number | null;
  title: string;
  description: string;
  estimated_minutes: number;
  position: number;
  mastery_score: number | null;
  last_studied_at: string | null;
  next_review_at: string | null;
  weakness_notes: string;
  status: TopicStatus;
}

export interface StudySession {
  id: number;
  goal_id: number;
  topic_id: number | null;
  title: string;
  kind: SessionKind;
  scheduled_at: string;
  duration_minutes: number;
  status: SessionStatus;
  lesson_json: string;
  student_notes: string;
  completed_at: string | null;
}

export interface StudyAttempt {
  id: number;
  goal_id: number;
  topic_id: number | null;
  session_id: number | null;
  mode: string;
  score: number;
  judgment: string;
  strengths: string[];
  gaps: string[];
  feedback: string;
  answers: string[];
  created_at: string;
}

export interface StudyNotification {
  id: number;
  goal_id: number | null;
  type: string;
  title: string;
  message: string;
  priority: string;
  dedupe_key: string;
  read_at: string | null;
  created_at: string;
}

export interface StudyPreferences {
  in_app_notifications: boolean;
  system_notifications: boolean;
  quiet_hours_enabled: boolean;
  quiet_hours_start: string;
  quiet_hours_end: string;
  notify_sessions: boolean;
  notify_reviews: boolean;
  notify_results: boolean;
  notify_suggestions: boolean;
}

export interface DocumentOption { id: number; name: string; page_count: number }

export interface TopicDraft {
  title: string;
  description: string;
  estimatedMinutes: number;
  chapters: Array<{ title: string; description: string; estimatedMinutes: number }>;
}

export interface SchedulePreview {
  sessions: Array<{ topicId: number; title: string; scheduledAt: string; durationMinutes: number; kind: SessionKind }>;
  capacityMinutes: number;
  workloadMinutes: number;
  feasible: boolean;
  unscheduledTopics: string[];
}

const DEFAULT_PREFERENCES: StudyPreferences = {
  in_app_notifications: true,
  system_notifications: false,
  quiet_hours_enabled: true,
  quiet_hours_start: "22:00",
  quiet_hours_end: "08:00",
  notify_sessions: true,
  notify_reviews: true,
  notify_results: true,
  notify_suggestions: true
};

function parseJsonArray<T>(value: string | null | undefined, fallback: T[] = []): T[] {
  try {
    const parsed: unknown = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed as T[] : fallback;
  } catch {
    return fallback;
  }
}

function mapGoal(row: Record<string, unknown>): StudyGoal {
  return {
    id: Number(row.id),
    title: String(row.title ?? ""),
    subject: String(row.subject ?? ""),
    goal_type: row.goal_type === "test" ? "test" : "exam",
    target_date: String(row.target_date ?? ""),
    source_mode: row.source_mode === "external" || row.source_mode === "mixed" ? row.source_mode : "library",
    source_document_ids: parseJsonArray<number>(String(row.source_document_ids ?? "[]")),
    days_of_week: parseJsonArray<number>(String(row.days_of_week ?? "[1,2,3,4,5]")),
    sessions_per_week: Number(row.sessions_per_week ?? 4),
    session_minutes: Number(row.session_minutes ?? 60),
    preferred_time: String(row.preferred_time ?? "18:00"),
    style: String(row.style ?? "mixed"),
    depth: String(row.depth ?? "university"),
    support: String(row.support ?? "moderate"),
    status: String(row.status ?? "active"),
    created_at: String(row.created_at ?? "")
  };
}

function mapTopic(row: Record<string, unknown>): StudyTopic {
  return {
    id: Number(row.id),
    goal_id: Number(row.goal_id),
    parent_id: row.parent_id == null ? null : Number(row.parent_id),
    title: String(row.title ?? ""),
    description: String(row.description ?? ""),
    estimated_minutes: Number(row.estimated_minutes ?? 60),
    position: Number(row.position ?? 0),
    mastery_score: row.mastery_score == null ? null : Number(row.mastery_score),
    last_studied_at: row.last_studied_at == null ? null : String(row.last_studied_at),
    next_review_at: row.next_review_at == null ? null : String(row.next_review_at),
    weakness_notes: String(row.weakness_notes ?? ""),
    status: (String(row.status ?? "not_started") as TopicStatus)
  };
}

function mapSession(row: Record<string, unknown>): StudySession {
  return {
    id: Number(row.id),
    goal_id: Number(row.goal_id),
    topic_id: row.topic_id == null ? null : Number(row.topic_id),
    title: String(row.title ?? ""),
    kind: (String(row.kind ?? "lesson") as SessionKind),
    scheduled_at: String(row.scheduled_at ?? ""),
    duration_minutes: Number(row.duration_minutes ?? 60),
    status: (String(row.status ?? "planned") as SessionStatus),
    lesson_json: String(row.lesson_json ?? ""),
    student_notes: String(row.student_notes ?? ""),
    completed_at: row.completed_at == null ? null : String(row.completed_at)
  };
}

function mapAttempt(row: Record<string, unknown>): StudyAttempt {
  return {
    id: Number(row.id),
    goal_id: Number(row.goal_id),
    topic_id: row.topic_id == null ? null : Number(row.topic_id),
    session_id: row.session_id == null ? null : Number(row.session_id),
    mode: String(row.mode ?? ""),
    score: Number(row.score ?? 0),
    judgment: String(row.judgment ?? ""),
    strengths: parseJsonArray<string>(String(row.strengths_json ?? "[]")),
    gaps: parseJsonArray<string>(String(row.gaps_json ?? "[]")),
    feedback: String(row.feedback ?? ""),
    answers: parseJsonArray<string>(String(row.answers_json ?? "[]")),
    created_at: String(row.created_at ?? "")
  };
}

function mapNotification(row: Record<string, unknown>): StudyNotification {
  return {
    id: Number(row.id),
    goal_id: row.goal_id == null ? null : Number(row.goal_id),
    type: String(row.type ?? "suggestion"),
    title: String(row.title ?? ""),
    message: String(row.message ?? ""),
    priority: String(row.priority ?? "normal"),
    dedupe_key: String(row.dedupe_key ?? ""),
    read_at: row.read_at == null ? null : String(row.read_at),
    created_at: String(row.created_at ?? "")
  };
}

export async function listStudyGoals(db: Database): Promise<StudyGoal[]> {
  const rows = await db.select<Record<string, unknown>[]>(
    "SELECT * FROM study_goals WHERE status != 'archived' ORDER BY target_date ASC, created_at DESC"
  );
  return rows.map(mapGoal);
}

export async function getStudyGoal(db: Database, goalId: number): Promise<StudyGoal | null> {
  const rows = await db.select<Record<string, unknown>[]>("SELECT * FROM study_goals WHERE id = $1 LIMIT 1", [goalId]);
  return rows[0] ? mapGoal(rows[0]) : null;
}

export async function listDocuments(db: Database): Promise<DocumentOption[]> {
  return db.select<DocumentOption[]>("SELECT id, name, page_count FROM documents ORDER BY created_at DESC");
}

export async function createStudyGoal(db: Database, input: Omit<StudyGoal, "id" | "created_at" | "status">): Promise<StudyGoal> {
  const createdAt = new Date().toISOString();
  await db.execute(
    "INSERT INTO study_goals (title, subject, goal_type, target_date, source_mode, source_document_ids, days_of_week, sessions_per_week, session_minutes, preferred_time, style, depth, support, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'active',$14,$14)",
    [input.title, input.subject, input.goal_type, input.target_date, input.source_mode, JSON.stringify(input.source_document_ids), JSON.stringify(input.days_of_week), input.sessions_per_week, input.session_minutes, input.preferred_time, input.style, input.depth, input.support, createdAt]
  );
  const rows = await db.select<Record<string, unknown>[]>("SELECT * FROM study_goals WHERE created_at = $1 ORDER BY id DESC LIMIT 1", [createdAt]);
  if (!rows[0]) throw new Error("Obiettivo creato ma non è stato possibile rileggerlo.");
  return mapGoal(rows[0]);
}

export async function archiveStudyGoal(db: Database, goalId: number): Promise<void> {
  await db.execute("UPDATE study_goals SET status = 'archived', updated_at = $1 WHERE id = $2", [new Date().toISOString(), goalId]);
}

export async function updateGoalDates(db: Database, goalId: number, targetDate: string): Promise<void> {
  await db.execute("UPDATE study_goals SET target_date = $1, updated_at = $2 WHERE id = $3", [targetDate, new Date().toISOString(), goalId]);
}

export async function listStudyTopics(db: Database, goalId: number): Promise<StudyTopic[]> {
  const rows = await db.select<Record<string, unknown>[]>("SELECT * FROM study_topics WHERE goal_id = $1 ORDER BY position ASC, id ASC", [goalId]);
  return rows.map(mapTopic);
}

export async function addStudyTopic(
  db: Database,
  goalId: number,
  input: { parentId?: number | null; title: string; description?: string; estimatedMinutes?: number }
): Promise<StudyTopic> {
  const createdAt = new Date().toISOString();
  const count = await db.select<{ total: number }[]>("SELECT COUNT(*) AS total FROM study_topics WHERE goal_id = $1", [goalId]);
  await db.execute(
    "INSERT INTO study_topics (goal_id, parent_id, title, description, estimated_minutes, position, status, created_at) VALUES ($1,$2,$3,$4,$5,$6,'not_started',$7)",
    [goalId, input.parentId ?? null, input.title.trim(), input.description ?? "", input.estimatedMinutes ?? 60, count[0]?.total ?? 0, createdAt]
  );
  const rows = await db.select<Record<string, unknown>[]>("SELECT * FROM study_topics WHERE goal_id = $1 AND created_at = $2 ORDER BY id DESC LIMIT 1", [goalId, createdAt]);
  if (!rows[0]) throw new Error("Argomento non salvato.");
  return mapTopic(rows[0]);
}

export async function saveTopicOutline(db: Database, goalId: number, outline: TopicDraft[]): Promise<StudyTopic[]> {
  const existing = await listStudyTopics(db, goalId);
  if (existing.length) return existing;
  for (let i = 0; i < outline.length; i += 1) {
    const macro = outline[i];
    const parent = await addStudyTopic(db, goalId, { title: macro.title, description: macro.description, estimatedMinutes: macro.estimatedMinutes });
    for (let j = 0; j < macro.chapters.length; j += 1) {
      const chapter = macro.chapters[j];
      await addStudyTopic(db, goalId, { parentId: parent.id, title: chapter.title, description: chapter.description, estimatedMinutes: chapter.estimatedMinutes });
    }
  }
  return listStudyTopics(db, goalId);
}

export async function updateStudyTopic(
  db: Database,
  topicId: number,
  changes: { title?: string; description?: string; estimatedMinutes?: number }
): Promise<void> {
  const rows = await db.select<Record<string, unknown>[]>( "SELECT * FROM study_topics WHERE id = $1 LIMIT 1", [topicId]);
  if (!rows[0]) throw new Error("Argomento non trovato.");
  const current = mapTopic(rows[0]);
  const title = changes.title === undefined ? current.title : changes.title.trim();
  if (!title) throw new Error("Il titolo dell'argomento non può essere vuoto.");
  await db.execute(
    "UPDATE study_topics SET title = $1, description = $2, estimated_minutes = $3 WHERE id = $4",
    [title, changes.description ?? current.description, changes.estimatedMinutes ?? current.estimated_minutes, topicId]
  );
}

export async function updateTopicProgress(
  db: Database,
  topicId: number,
  changes: { status?: TopicStatus; masteryScore?: number | null; weaknessNotes?: string; lastStudiedAt?: string | null; nextReviewAt?: string | null }
): Promise<void> {
  const currentRows = await db.select<Record<string, unknown>[]>("SELECT * FROM study_topics WHERE id = $1 LIMIT 1", [topicId]);
  if (!currentRows[0]) return;
  const current = mapTopic(currentRows[0]);
  await db.execute(
    "UPDATE study_topics SET status = $1, mastery_score = $2, weakness_notes = $3, last_studied_at = $4, next_review_at = $5 WHERE id = $6",
    [changes.status ?? current.status, changes.masteryScore === undefined ? current.mastery_score : changes.masteryScore, changes.weaknessNotes ?? current.weakness_notes, changes.lastStudiedAt === undefined ? current.last_studied_at : changes.lastStudiedAt, changes.nextReviewAt === undefined ? current.next_review_at : changes.nextReviewAt, topicId]
  );
}

export async function listStudySessions(db: Database, goalId: number): Promise<StudySession[]> {
  const rows = await db.select<Record<string, unknown>[]>("SELECT * FROM study_sessions WHERE goal_id = $1 ORDER BY scheduled_at ASC, id ASC", [goalId]);
  return rows.map(mapSession);
}

export async function createStudySession(
  db: Database,
  input: { goalId: number; topicId?: number | null; title: string; kind: SessionKind; scheduledAt: string; durationMinutes: number }
): Promise<StudySession> {
  const existing = await db.select<Record<string, unknown>[]>(
    "SELECT * FROM study_sessions WHERE goal_id = $1 AND topic_id IS $2 AND title = $3 AND scheduled_at = $4 AND status != 'skipped' ORDER BY id DESC LIMIT 1",
    [input.goalId, input.topicId ?? null, input.title, input.scheduledAt]
  );
  if (existing[0]) return mapSession(existing[0]);
  const createdAt = new Date().toISOString();
  await db.execute(
    "INSERT INTO study_sessions (goal_id, topic_id, title, kind, scheduled_at, duration_minutes, status, lesson_json, student_notes, created_at) VALUES ($1,$2,$3,$4,$5,$6,'planned','','',$7)",
    [input.goalId, input.topicId ?? null, input.title, input.kind, input.scheduledAt, input.durationMinutes, createdAt]
  );
  const rows = await db.select<Record<string, unknown>[]>(
    "SELECT * FROM study_sessions WHERE goal_id = $1 AND title = $2 AND scheduled_at = $3 AND created_at = $4 ORDER BY id DESC LIMIT 1",
    [input.goalId, input.title, input.scheduledAt, createdAt]
  );
  if (!rows[0]) throw new Error("Sessione non salvata.");
  return mapSession(rows[0]);
}

export async function updateSessionStatus(db: Database, sessionId: number, status: SessionStatus): Promise<void> {
  const completedAt = status === "completed" ? new Date().toISOString() : null;
  await db.execute("UPDATE study_sessions SET status = $1, completed_at = $2 WHERE id = $3", [status, completedAt, sessionId]);
}

export async function rescheduleStudySession(db: Database, sessionId: number, scheduledAt: string): Promise<void> {
  await db.execute("UPDATE study_sessions SET scheduled_at = $1 WHERE id = $2 AND status != 'completed'", [scheduledAt, sessionId]);
}

export async function saveSessionLesson(db: Database, sessionId: number, lesson: unknown): Promise<void> {
  await db.execute("UPDATE study_sessions SET lesson_json = $1 WHERE id = $2", [JSON.stringify(lesson), sessionId]);
}

export async function saveSessionNotes(db: Database, sessionId: number, notes: string): Promise<void> {
  await db.execute("UPDATE study_sessions SET student_notes = $1 WHERE id = $2", [notes, sessionId]);
}

export async function listStudyAttempts(db: Database, goalId: number): Promise<StudyAttempt[]> {
  const rows = await db.select<Record<string, unknown>[]>("SELECT * FROM study_attempts WHERE goal_id = $1 ORDER BY created_at DESC", [goalId]);
  return rows.map(mapAttempt);
}

export async function saveStudyAttempt(
  db: Database,
  input: { goalId: number; topicId?: number | null; sessionId?: number | null; mode: string; score: number; judgment: string; strengths: string[]; gaps: string[]; feedback: string; answers: string[] }
): Promise<StudyAttempt> {
  const createdAt = new Date().toISOString();
  await db.execute(
    "INSERT INTO study_attempts (goal_id, topic_id, session_id, mode, score, judgment, strengths_json, gaps_json, feedback, answers_json, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
    [input.goalId, input.topicId ?? null, input.sessionId ?? null, input.mode, input.score, input.judgment, JSON.stringify(input.strengths), JSON.stringify(input.gaps), input.feedback, JSON.stringify(input.answers), createdAt]
  );
  const rows = await db.select<Record<string, unknown>[]>("SELECT * FROM study_attempts WHERE goal_id = $1 AND created_at = $2 ORDER BY id DESC LIMIT 1", [input.goalId, createdAt]);
  if (!rows[0]) throw new Error("Valutazione non salvata.");
  return mapAttempt(rows[0]);
}

export function judgmentForScore(score: number): string {
  if (score < 40) return "Gravemente insufficiente";
  if (score < 50) return "Insufficiente";
  if (score < 60) return "Preparazione debole";
  if (score < 70) return "Sufficiente";
  if (score < 80) return "Discreta";
  if (score < 90) return "Buona";
  return "Ottima";
}

export function reviewIntervalDays(score: number | null): number {
  if (score === null || score < 40) return 1;
  if (score < 60) return 2;
  if (score < 70) return 3;
  if (score < 80) return 7;
  if (score < 90) return 14;
  return 30;
}

export function nextReviewDate(score: number | null, from = new Date()): string {
  const date = new Date(from);
  date.setDate(date.getDate() + reviewIntervalDays(score));
  return date.toISOString();
}

export function recoveryOptions(score: number): Array<{ id: "recover" | "repeat" | "continue"; title: string; description: string }> {
  if (score >= 60) return [{ id: "continue", title: "Prosegui", description: "Continua con il programma e mantieni il ripasso già programmato." }];
  return [
    { id: "recover", title: "Recupero mirato", description: "Rivedi soltanto i concetti e gli errori che hanno creato difficoltà." },
    { id: "repeat", title: "Ripeti il capitolo", description: "Riparti dalla lezione completa e svolgi una nuova verifica." },
    { id: "continue", title: "Continua comunque", description: "Prosegui con il programma: la lacuna resterà registrata e tornerà nei ripassi." }
  ];
}

export function flattenLeafTopics(topics: StudyTopic[]): StudyTopic[] {
  const parents = new Set(topics.map((topic) => topic.parent_id).filter((value): value is number => value !== null));
  return topics.filter((topic) => !parents.has(topic.id)).sort((a, b) => a.position - b.position);
}

function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return year + "-" + month + "-" + day;
}

function localWeekKey(date: Date): string {
  const monday = new Date(date);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return localDateKey(monday);
}

export function buildSchedulePreview(goal: StudyGoal, topics: StudyTopic[], from = new Date()): SchedulePreview {
  const leaves = flattenLeafTopics(topics);
  const target = new Date(goal.target_date + "T23:59:59");
  const days = new Set(goal.days_of_week);
  const slotDays: Date[] = [];
  const cursor = new Date(from);
  cursor.setHours(0, 0, 0, 0);
  cursor.setDate(cursor.getDate() + 1);
  while (cursor <= target && slotDays.length < 500) {
    if (days.has(cursor.getDay())) slotDays.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }

  const sessions: SchedulePreview["sessions"] = [];
  const minutesPerSession = Math.max(15, goal.session_minutes);
  const weeklyLimit = Math.max(1, goal.sessions_per_week);
  let weekKey = "";
  let usedThisWeek = 0;
  let slotIndex = 0;
  let workloadMinutes = 0;
  const unscheduledTopics: string[] = [];

  for (const topic of leaves) {
    const total = Math.max(15, topic.estimated_minutes || 60);
    workloadMinutes += total;
    let remaining = total;
    let block = 0;
    while (remaining > 0) {
      let slot: Date | undefined;
      while (slotIndex < slotDays.length) {
        const candidate = slotDays[slotIndex++];
        const candidateWeek = localWeekKey(candidate);
        if (candidateWeek !== weekKey) { weekKey = candidateWeek; usedThisWeek = 0; }
        if (usedThisWeek < weeklyLimit) {
          usedThisWeek += 1;
          slot = candidate;
          break;
        }
      }
      if (!slot) { unscheduledTopics.push(topic.title); break; }
      const duration = Math.min(minutesPerSession, remaining);
      const [hour, minute] = goal.preferred_time.split(":").map(Number);
      slot.setHours(Number.isFinite(hour) ? hour : 18, Number.isFinite(minute) ? minute : 0, 0, 0);
      sessions.push({
        topicId: topic.id,
        title: block === 0 ? "Lezione: " + topic.title : "Approfondimento: " + topic.title,
        scheduledAt: slot.toISOString(),
        durationMinutes: duration,
        kind: "lesson"
      });
      remaining -= duration;
      block += 1;
    }
  }

  let capacityMinutes = 0;
  let capacityWeekKey = "";
  let usedCapacityThisWeek = 0;
  for (const day of slotDays) {
    const key = localWeekKey(day);
    if (key !== capacityWeekKey) { capacityWeekKey = key; usedCapacityThisWeek = 0; }
    if (usedCapacityThisWeek < weeklyLimit) {
      capacityMinutes += minutesPerSession;
      usedCapacityThisWeek += 1;
    }
  }
  return { sessions, capacityMinutes, workloadMinutes, feasible: unscheduledTopics.length === 0, unscheduledTopics: [...new Set(unscheduledTopics)] };
}

export async function updateTopicFromAssessment(
  db: Database,
  topicId: number,
  score: number,
  gaps: string[],
  choice: "recover" | "repeat" | "continue"
): Promise<void> {
  const now = new Date().toISOString();
  const next = nextReviewDate(score, new Date());
  const status: TopicStatus = score >= 80 ? "mastered" : score >= 60 ? "in_progress" : "needs_review";
  const notes = gaps.length ? gaps.join(" · ") : "";
  await updateTopicProgress(db, topicId, {
    status: choice === "repeat" ? "needs_review" : status,
    masteryScore: score,
    weaknessNotes: notes,
    lastStudiedAt: now,
    nextReviewAt: next
  });
}

export async function updateTopicAfterLesson(db: Database, topicId: number): Promise<void> {
  const now = new Date().toISOString();
  const rows = await db.select<Record<string, unknown>[]>( "SELECT mastery_score FROM study_topics WHERE id = $1 LIMIT 1", [topicId]);
  const score = rows[0]?.mastery_score == null ? null : Number(rows[0].mastery_score);
  const next = nextReviewDate(score, new Date());
  await updateTopicProgress(db, topicId, {
    status: score !== null && score >= 80 ? "mastered" : "in_progress",
    lastStudiedAt: now,
    nextReviewAt: next
  });
}

export async function loadStudyPreferences(db: Database): Promise<StudyPreferences> {
  const rows = await db.select<Array<{ key: string; value: string }>>("SELECT key, value FROM study_preferences");
  const values = new Map(rows.map((row) => [row.key, row.value]));
  const result = { ...DEFAULT_PREFERENCES };
  (Object.keys(result) as Array<keyof StudyPreferences>).forEach((key) => {
    const value = values.get(key);
    if (value !== undefined) (result[key] as boolean | string) = key.endsWith("_enabled") || key.startsWith("notify_") || key === "in_app_notifications" || key === "system_notifications" ? value === "true" : value;
  });
  return result;
}

export async function saveStudyPreferences(db: Database, preferences: StudyPreferences): Promise<void> {
  for (const [key, value] of Object.entries(preferences)) {
    await db.execute("INSERT INTO study_preferences (key, value, updated_at) VALUES ($1,$2,$3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", [key, String(value), new Date().toISOString()]);
  }
}

export async function listNotifications(db: Database, limit = 30): Promise<StudyNotification[]> {
  const rows = await db.select<Record<string, unknown>[]>("SELECT * FROM study_notifications ORDER BY created_at DESC LIMIT $1", [limit]);
  return rows.map(mapNotification);
}

export async function markNotificationRead(db: Database, id: number): Promise<void> {
  await db.execute("UPDATE study_notifications SET read_at = $1 WHERE id = $2", [new Date().toISOString(), id]);
}

export async function markAllNotificationsRead(db: Database): Promise<void> {
  await db.execute("UPDATE study_notifications SET read_at = $1 WHERE read_at IS NULL", [new Date().toISOString()]);
}

function isInQuietHours(now: Date, start: string, end: string): boolean {
  const parse = (value: string) => {
    const [hour, minute] = value.split(":").map(Number);
    return (hour || 0) * 60 + (minute || 0);
  };
  const current = now.getHours() * 60 + now.getMinutes();
  const from = parse(start);
  const to = parse(end);
  if (from === to) return false;
  return from < to ? current >= from && current < to : current >= from || current < to;
}

async function insertNotification(
  db: Database,
  input: { goalId: number | null; type: string; title: string; message: string; priority: string; dedupeKey: string }
): Promise<StudyNotification | null> {
  const createdAt = new Date().toISOString();
  await db.execute(
    "INSERT OR IGNORE INTO study_notifications (goal_id, type, title, message, priority, dedupe_key, read_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,NULL,$7)",
    [input.goalId, input.type, input.title, input.message, input.priority, input.dedupeKey, createdAt]
  );
  const rows = await db.select<Record<string, unknown>[]>("SELECT * FROM study_notifications WHERE dedupe_key = $1 AND created_at = $2 LIMIT 1", [input.dedupeKey, createdAt]);
  return rows[0] ? mapNotification(rows[0]) : null;
}

export async function createSuggestionNotification(
  db: Database,
  goalId: number,
  title: string,
  message: string,
  priority: "low" | "normal" | "high" = "normal"
): Promise<StudyNotification | null> {
  const prefs = await loadStudyPreferences(db);
  if (!prefs.notify_suggestions) return null;
  const day = localDateKey(new Date());
  return insertNotification(db, { goalId, type: "suggestion", title, message, priority, dedupeKey: "suggestion:" + goalId + ":" + day + ":" + title.slice(0, 40) });
}

export async function createResultNotification(
  db: Database,
  goalId: number,
  title: string,
  message: string,
  priority: "low" | "normal" | "high" = "normal"
): Promise<StudyNotification | null> {
  const prefs = await loadStudyPreferences(db);
  if (!prefs.notify_results) return null;
  const day = localDateKey(new Date());
  return insertNotification(db, { goalId, type: "result", title, message, priority, dedupeKey: "result:" + goalId + ":" + day + ":" + title.slice(0, 40) });
}

export async function generateDueNotifications(db: Database): Promise<{ notifications: StudyNotification[]; preferences: StudyPreferences; allowSystem: boolean }> {
  const prefs = await loadStudyPreferences(db);
  if (!prefs.in_app_notifications && !prefs.system_notifications) return { notifications: [], preferences: prefs, allowSystem: false };
  const now = new Date();
  const nowIso = now.toISOString();
  const upcoming = new Date(now.getTime() + 30 * 60 * 1000).toISOString();
  const made: StudyNotification[] = [];

  if (prefs.notify_sessions) {
    const sessions = await db.select<Array<{ id: number; goal_id: number; title: string; scheduled_at: string }>>(
      "SELECT id, goal_id, title, scheduled_at FROM study_sessions WHERE status = 'planned' AND scheduled_at >= $1 AND scheduled_at <= $2 ORDER BY scheduled_at ASC",
      [nowIso, upcoming]
    );
    for (const session of sessions) {
      const item = await insertNotification(db, {
        goalId: session.goal_id, type: "session", title: "Sessione in arrivo",
        message: session.title + " è prevista entro 30 minuti.",
        priority: "normal", dedupeKey: "session:" + session.id
      });
      if (item) made.push(item);
    }
  }

  if (prefs.notify_reviews) {
    const reviews = await db.select<Array<{ id: number; goal_id: number; title: string; next_review_at: string }>>(
      "SELECT id, goal_id, title, next_review_at FROM study_topics WHERE next_review_at IS NOT NULL AND next_review_at <= $1 ORDER BY next_review_at ASC LIMIT 20",
      [nowIso]
    );
    for (const topic of reviews) {
      const item = await insertNotification(db, {
        goalId: topic.goal_id, type: "review", title: "Ripasso intelligente",
        message: "È il momento di riprendere: " + topic.title + ". Rivedi soprattutto i punti che avevi trovato difficili.",
        priority: "high", dedupeKey: "review:" + topic.id + ":" + topic.next_review_at.slice(0, 10)
      });
      if (item) made.push(item);
    }
  }

  const quiet = prefs.quiet_hours_enabled && isInQuietHours(now, prefs.quiet_hours_start, prefs.quiet_hours_end);
  return { notifications: made, preferences: prefs, allowSystem: prefs.system_notifications && !quiet };
}

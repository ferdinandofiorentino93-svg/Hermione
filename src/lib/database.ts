import Database from "@tauri-apps/plugin-sql";

let databasePromise: Promise<Database> | null = null;

export function getDatabase(): Promise<Database> {
  if (!databasePromise) {
    databasePromise = Database.load("sqlite:hermione.db").catch((error) => {
      databasePromise = null;
      throw error;
    });
  }
  return databasePromise;
}

export async function getStudyStats() {
  const db = await getDatabase();
  const notes = await db.select<{ total: number }[]>("SELECT COUNT(*) AS total FROM notes");
  const documents = await db.select<{ total: number }[]>("SELECT COUNT(*) AS total FROM documents");
  const quizzes = await db.select<{ total: number }[]>("SELECT COUNT(*) AS total FROM quiz_attempts");
  return {
    notes: notes[0]?.total ?? 0,
    documents: documents[0]?.total ?? 0,
    quizzes: quizzes[0]?.total ?? 0
  };
}

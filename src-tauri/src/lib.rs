use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;
use tauri_plugin_sql::{Migration, MigrationKind};

const OLLAMA_URL: &str = "http://127.0.0.1:11434";

#[derive(Debug, Serialize, Deserialize)]
struct LocalModel {
    name: String,
    #[serde(default)]
    size: u64,
    #[serde(default)]
    modified_at: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TagsResponse {
    #[serde(default)]
    models: Vec<LocalModel>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
struct ChatMessage {
    role: String,
    content: String,
}

#[derive(Debug, Deserialize)]
struct ChatResponse {
    message: ChatMessage,
}

#[derive(Debug, Deserialize)]
struct EmbedResponse {
    embeddings: Vec<Vec<f32>>,
}

fn ollama_client(timeout: Duration) -> Result<Client, String> {
    Client::builder()
        .timeout(timeout)
        .build()
        .map_err(|error| format!("Impossibile inizializzare il client HTTP: {error}"))
}

#[tauri::command]
async fn ollama_status() -> Result<String, String> {
    let client = ollama_client(Duration::from_secs(8))?;
    let response = client
        .get(format!("{OLLAMA_URL}/api/version"))
        .send()
        .await
        .map_err(|error| format!("Ollama non è raggiungibile su 127.0.0.1:11434. Verifica che sia installato e avviato. Dettaglio: {error}"))?;

    if !response.status().is_success() {
        return Err(format!("Ollama ha risposto con stato HTTP {}", response.status()));
    }

    let payload: Value = response.json().await.map_err(|error| format!("Risposta Ollama non valida: {error}"))?;
    Ok(payload.get("version").and_then(Value::as_str).unwrap_or("versione non indicata").to_string())
}

#[tauri::command]
async fn list_ollama_models() -> Result<Vec<LocalModel>, String> {
    let client = ollama_client(Duration::from_secs(12))?;
    let response = client
        .get(format!("{OLLAMA_URL}/api/tags"))
        .send()
        .await
        .map_err(|error| format!("Impossibile leggere i modelli locali: {error}"))?;

    if !response.status().is_success() {
        return Err(format!("Ollama ha risposto con stato HTTP {}", response.status()));
    }

    let payload: TagsResponse = response.json().await.map_err(|error| format!("Elenco modelli non valido: {error}"))?;
    Ok(payload.models)
}

#[tauri::command]
async fn pull_ollama_model(model_name: String) -> Result<String, String> {
    let trimmed = model_name.trim();
    if trimmed.is_empty() || trimmed.len() > 160 {
        return Err("Nome del modello non valido.".to_string());
    }

    let client = ollama_client(Duration::from_secs(1800))?;
    let response = client
        .post(format!("{OLLAMA_URL}/api/pull"))
        .json(&json!({ "name": trimmed, "stream": false }))
        .send()
        .await
        .map_err(|error| format!("Download del modello non riuscito: {error}"))?;

    let status = response.status();
    let body = response.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!("Ollama non ha completato il download (HTTP {status}): {body}"));
    }
    Ok(body)
}

#[tauri::command]
async fn delete_ollama_model(model_name: String) -> Result<(), String> {
    let trimmed = model_name.trim();
    if trimmed.is_empty() || trimmed.len() > 160 {
        return Err("Nome del modello non valido.".to_string());
    }

    let client = ollama_client(Duration::from_secs(60))?;
    let response = client
        .delete(format!("{OLLAMA_URL}/api/delete"))
        .json(&json!({ "name": trimmed }))
        .send()
        .await
        .map_err(|error| format!("Eliminazione del modello non riuscita: {error}"))?;

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        return Err(format!("Ollama ha rifiutato l'eliminazione (HTTP {status}): {body}"));
    }
    Ok(())
}

#[tauri::command]
async fn embed_texts(model_name: String, texts: Vec<String>) -> Result<Vec<Vec<f32>>, String> {
    let model = model_name.trim();
    if model.is_empty() || model.len() > 160 {
        return Err("Nome del modello di embedding non valido.".to_string());
    }
    if texts.is_empty() || texts.len() > 32 {
        return Err("Invia da 1 a 32 testi per ogni richiesta di embedding.".to_string());
    }
    if texts.iter().any(|text| text.trim().is_empty() || text.len() > 12000) {
        return Err("Ogni testo deve contenere da 1 a 12.000 caratteri.".to_string());
    }

    let client = ollama_client(Duration::from_secs(180))?;
    let response = client
        .post(format!("{OLLAMA_URL}/api/embed"))
        .json(&json!({
            "model": model,
            "input": texts,
            "truncate": false
        }))
        .send()
        .await
        .map_err(|error| format!("Il modello di embedding non ha risposto: {error}"))?;

    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(format!("Errore durante la creazione degli embedding (HTTP {status}): {body}"));
    }

    let payload: EmbedResponse = response
        .json()
        .await
        .map_err(|error| format!("Risposta embedding non valida: {error}"))?;

    if payload.embeddings.len() != texts.len() {
        return Err("Il modello ha restituito un numero inatteso di embedding.".to_string());
    }
    Ok(payload.embeddings)
}

#[tauri::command]
async fn chat_with_ollama(
    model: String,
    messages: Vec<ChatMessage>,
    json_mode: Option<bool>,
) -> Result<String, String> {
    if model.trim().is_empty() {
        return Err("Seleziona un modello locale.".to_string());
    }
    if messages.is_empty() {
        return Err("La conversazione è vuota.".to_string());
    }

    let client = ollama_client(Duration::from_secs(300))?;
    let mut request_body = json!({
        "model": model,
        "messages": messages,
        "stream": false
    });
    if json_mode.unwrap_or(false) {
        request_body["format"] = json!("json");
    }

    let response = client
        .post(format!("{OLLAMA_URL}/api/chat"))
        .json(&request_body)
        .send()
        .await
        .map_err(|error| format!("Il modello locale non ha risposto: {error}"))?;

    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(format!("Errore Ollama (HTTP {status}): {body}"));
    }

    let payload: ChatResponse = response
        .json()
        .await
        .map_err(|error| format!("Risposta del modello non valida: {error}"))?;

    Ok(payload.message.content)
}

pub fn run() {
    let migrations = vec![
        Migration {
            version: 1,
            description: "create_notes_table",
            sql: "CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, topic TEXT NOT NULL DEFAULT '', cues TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "create_documents_table",
            sql: "CREATE TABLE IF NOT EXISTS documents (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, page_count INTEGER NOT NULL DEFAULT 0, extracted_text TEXT NOT NULL, created_at TEXT NOT NULL);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "create_chat_messages_table",
            sql: "CREATE TABLE IF NOT EXISTS chat_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "create_quiz_attempts_table",
            sql: "CREATE TABLE IF NOT EXISTS quiz_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, score REAL, total_questions INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "create_document_chunks_table",
            sql: "CREATE TABLE IF NOT EXISTS document_chunks (id INTEGER PRIMARY KEY AUTOINCREMENT, document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE, page_number INTEGER NOT NULL DEFAULT 1, chunk_index INTEGER NOT NULL, content TEXT NOT NULL, embedding TEXT, embedding_model TEXT, created_at TEXT NOT NULL);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "index_document_chunks_by_document",
            sql: "CREATE INDEX IF NOT EXISTS idx_document_chunks_document_id ON document_chunks(document_id);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "create_document_summaries_table",
            sql: "CREATE TABLE IF NOT EXISTS document_summaries (id INTEGER PRIMARY KEY AUTOINCREMENT, document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE, model TEXT NOT NULL, summary TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(document_id));",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "create_assessment_sessions_table",
            sql: "CREATE TABLE IF NOT EXISTS assessment_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, mode TEXT NOT NULL, title TEXT NOT NULL, questions_json TEXT NOT NULL, answers_json TEXT, results_json TEXT, score REAL, duration_seconds INTEGER, created_at TEXT NOT NULL);",
            kind: MigrationKind::Up,
        },
    ];

    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:hermione.db", migrations)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            ollama_status,
            list_ollama_models,
            pull_ollama_model,
            delete_ollama_model,
            embed_texts,
            chat_with_ollama
        ])
        .run(tauri::generate_context!())
        .expect("errore durante l'avvio di Hermione");
}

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
async fn chat_with_ollama(model: String, messages: Vec<ChatMessage>) -> Result<String, String> {
    if model.trim().is_empty() {
        return Err("Seleziona un modello locale.".to_string());
    }
    if messages.is_empty() {
        return Err("La conversazione è vuota.".to_string());
    }

    let client = ollama_client(Duration::from_secs(300))?;
    let response = client
        .post(format!("{OLLAMA_URL}/api/chat"))
        .json(&json!({
            "model": model,
            "messages": messages,
            "stream": false
        }))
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
            description: "create_local_study_tables",
            sql: "
                CREATE TABLE IF NOT EXISTS notes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    topic TEXT NOT NULL DEFAULT '',
                    cues TEXT NOT NULL DEFAULT '',
                    notes TEXT NOT NULL,
                    summary TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS documents (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    page_count INTEGER NOT NULL DEFAULT 0,
                    extracted_text TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS chat_messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS quiz_attempts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    score REAL,
                    total_questions INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );
            ",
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
            chat_with_ollama
        ])
        .run(tauri::generate_context!())
        .expect("errore durante l'avvio di Hermione");
}

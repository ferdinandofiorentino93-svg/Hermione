use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::process::Command;
use std::time::Duration;
use sysinfo::{CpuRefreshKind, MemoryRefreshKind, RefreshKind, System};
use tauri::{AppHandle, Emitter};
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
struct ChatStreamResponse {
    #[serde(default)]
    message: Option<ChatMessage>,
    #[serde(default)]
    done: bool,
    #[serde(default)]
    done_reason: Option<String>,
    error: Option<String>,
}

fn forward_ollama_stream_line(
    app: &AppHandle,
    event_name: &str,
    line: &[u8],
    answer: &mut String,
    done_reason: &mut Option<String>,
) -> Result<bool, String> {
    let line = line.strip_suffix(b"\n").unwrap_or(line);
    let line = line.strip_suffix(b"\r").unwrap_or(line);
    if line.is_empty() {
        return Ok(false);
    }

    let payload: ChatStreamResponse = serde_json::from_slice(line)
        .map_err(|error| format!("Blocco di risposta Ollama non valido: {error}"))?;
    if let Some(error) = payload.error {
        return Err(format!("Ollama ha interrotto la risposta: {error}"));
    }

    if payload.done {
        *done_reason = payload.done_reason.clone();
    }

    if let Some(message) = payload.message {
        if !message.content.is_empty() {
            answer.push_str(&message.content);
            app.emit(event_name, message.content)
                .map_err(|error| format!("Impossibile aggiornare la risposta in Hermione: {error}"))?;
        }
    }

    Ok(payload.done)
}

#[derive(Debug, Deserialize)]
struct EmbedResponse {
    embeddings: Vec<Vec<f32>>,
}

#[derive(Debug, Serialize)]
struct HardwareProfile {
    os_name: String,
    cpu_name: String,
    logical_cores: usize,
    total_ram_gb: f64,
    available_ram_gb: f64,
    gpu_name: Option<String>,
    gpu_vram_gb: Option<f64>,
    recommended_model: String,
    recommendation_reason: String,
}

fn detect_nvidia_gpu() -> (Option<String>, Option<f64>) {
    let output = match Command::new("nvidia-smi")
        .args([
            "--query-gpu=name,memory.total",
            "--format=csv,noheader,nounits",
        ])
        .output()
    {
        Ok(output) if output.status.success() => output,
        _ => return (None, None),
    };

    let stdout = String::from_utf8_lossy(&output.stdout);
    let Some(line) = stdout.lines().next() else {
        return (None, None);
    };
    let Some((name, memory)) = line.rsplit_once(',') else {
        return (None, None);
    };
    let Ok(memory_mib) = memory.trim().parse::<f64>() else {
        return (None, None);
    };

    (Some(name.trim().to_string()), Some((memory_mib / 1024.0 * 10.0).round() / 10.0))
}

#[tauri::command]
fn get_hardware_profile() -> Result<HardwareProfile, String> {
    let refresh = RefreshKind::nothing()
        .with_cpu(CpuRefreshKind::everything())
        .with_memory(MemoryRefreshKind::everything());
    let system = System::new_with_specifics(refresh)
        .map_err(|error| format!("Impossibile rilevare le risorse del computer: {error}"))?;

    let total_ram_gb = system.total_memory() as f64 / 1024_f64.powi(3);
    let available_ram_gb = system.available_memory() as f64 / 1024_f64.powi(3);
    let logical_cores = system.cpus().len();
    let cpu_name = system
        .cpus()
        .first()
        .map(|cpu| cpu.brand().trim().to_string())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "CPU non identificata".to_string());
    let os_name = match std::env::consts::OS {
        "windows" => "Windows",
        "macos" => "macOS",
        "linux" => "Linux",
        other => other,
    }
    .to_string();
    let (gpu_name, gpu_vram_gb) = detect_nvidia_gpu();

    let (recommended_model, recommendation_reason) = if gpu_vram_gb.unwrap_or(0.0) >= 10.0 && total_ram_gb >= 16.0 {
        (
            "qwen3.5:9b".to_string(),
            "La GPU NVIDIA rilevata dispone di almeno 10 GB di VRAM e il computer ha almeno 16 GB di RAM: puoi provare un modello da 9B, verificando comunque l'uso di memoria durante l'esecuzione.".to_string(),
        )
    } else if gpu_vram_gb.unwrap_or(0.0) >= 5.0 {
        (
            "qwen3.5:4b".to_string(),
            "La GPU NVIDIA rilevata ha una dotazione intermedia di VRAM: un modello da 4B è un punto di partenza più prudente.".to_string(),
        )
    } else if total_ram_gb >= 32.0 && logical_cores >= 8 {
        (
            "qwen3.5:4b".to_string(),
            "RAM e numero di core consentono di provare un modello da 4B anche senza una GPU NVIDIA rilevata; su CPU la generazione può essere più lenta.".to_string(),
        )
    } else if total_ram_gb >= 12.0 && available_ram_gb >= 5.0 {
        (
            "qwen3.5:2b".to_string(),
            "La RAM disponibile suggerisce di iniziare da un modello da 2B, più leggero e adatto a una prima prova locale.".to_string(),
        )
    } else {
        (
            "qwen3.5:0.8b".to_string(),
            "Per contenere l'uso di memoria, il modello da 0.8B è il punto di partenza più prudente. La qualità delle risposte può essere più limitata.".to_string(),
        )
    };

    Ok(HardwareProfile {
        os_name,
        cpu_name,
        logical_cores,
        total_ram_gb: (total_ram_gb * 10.0).round() / 10.0,
        available_ram_gb: (available_ram_gb * 10.0).round() / 10.0,
        gpu_name,
        gpu_vram_gb,
        recommended_model,
        recommendation_reason,
    })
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
            "truncate": false,
            "keep_alive": "10m"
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

    let client = ollama_client(Duration::from_secs(180))?;
    let mut request_body = json!({
        "model": model,
        "messages": messages,
        "stream": false,
        "think": false,
        "options": {
            "num_ctx": 4096,
            "num_predict": 320,
            "temperature": 0.25
        }
    });
    if json_mode.unwrap_or(false) {
        request_body["format"] = json!("json");
    }

    let response = client
        .post(format!("{OLLAMA_URL}/api/chat"))
        .json(&request_body)
        .send()
        .await
        .map_err(|error| {
            if error.is_timeout() {
                "Ollama ha superato il limite di 180 secondi. Prova un modello più leggero o una domanda più breve.".to_string()
            } else {
                format!("Il modello locale non ha risposto: {error}")
            }
        })?;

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


#[tauri::command]
async fn chat_with_ollama_stream(
    app: AppHandle,
    request_id: String,
    model: String,
    messages: Vec<ChatMessage>,
    num_predict: Option<u32>,
    json_mode: Option<bool>,
) -> Result<String, String> {
    if model.trim().is_empty() {
        return Err("Seleziona un modello locale.".to_string());
    }
    if messages.is_empty() {
        return Err("La conversazione è vuota.".to_string());
    }
    if request_id.is_empty()
        || request_id.len() > 128
        || !request_id.chars().all(|character| character.is_ascii_alphanumeric() || character == '-' || character == '_')
    {
        return Err("Identificativo della richiesta non valido.".to_string());
    }

    let event_name = format!("hermione:tutor-stream:{request_id}");
    let client = ollama_client(Duration::from_secs(180))?;
    let max_output_tokens = num_predict.unwrap_or(448).clamp(128, 1024);
    let mut request_body = json!({
        "model": model,
        "messages": messages,
        "stream": true,
        "think": false,
        "keep_alive": "10m",
        "options": {
            "num_ctx": 4096,
            "num_predict": max_output_tokens,
            "temperature": 0.25
        }
    });
    if json_mode.unwrap_or(false) {
        request_body["format"] = json!("json");
    }

    let mut response = client
        .post(format!("{OLLAMA_URL}/api/chat"))
        .json(&request_body)
        .send()
        .await
        .map_err(|error| {
            if error.is_timeout() {
                "Ollama non ha iniziato a rispondere entro il limite di 180 secondi.".to_string()
            } else {
                format!("Il modello locale non ha risposto: {error}")
            }
        })?;

    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(format!("Errore Ollama (HTTP {status}): {body}"));
    }

    let mut answer = String::new();
    let mut pending = Vec::<u8>::new();
    let mut stream_done = false;
    let mut done_reason: Option<String> = None;

    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| format!("Errore durante la ricezione della risposta Ollama: {error}"))?
    {
        pending.extend_from_slice(&chunk);

        while let Some(newline) = pending.iter().position(|byte| *byte == b'\n') {
            let line: Vec<u8> = pending.drain(..=newline).collect();
            if forward_ollama_stream_line(&app, &event_name, &line, &mut answer, &mut done_reason)? {
                stream_done = true;
                break;
            }
        }

        if stream_done {
            break;
        }
    }

    if !stream_done && !pending.is_empty() {
        stream_done = forward_ollama_stream_line(&app, &event_name, &pending, &mut answer, &mut done_reason)?;
    }

    if !stream_done {
        return Err("STREAM_INCOMPLETE: Ollama ha chiuso il flusso prima del segnale di completamento. La risposta potrebbe essere parziale.".to_string());
    }
    if done_reason.as_deref() == Some("length") {
        return Err("OUTPUT_LIMIT: È stato raggiunto il limite di token. Completa la risposta dal punto in cui si è interrotta.".to_string());
    }
    if answer.trim().is_empty() {
        return Err("Ollama ha terminato senza produrre testo. Prova un modello conversazionale differente.".to_string());
    }

    Ok(answer)
}



#[derive(Debug, Serialize)]
struct ResearchSource {
    id: String,
    title: String,
    authors: Vec<String>,
    year: Option<i64>,
    journal: String,
    publisher: String,
    doi: String,
    url: String,
    abstract_text: String,
    cited_by_count: Option<i64>,
    verification: String,
}

fn crossref_first_string(value: &Value, key: &str) -> Option<String> {
    value.get(key)
        .and_then(Value::as_array)
        .and_then(|items| items.first())
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(ToOwned::to_owned)
}

fn crossref_year(value: &Value) -> Option<i64> {
    for key in ["published", "published-print", "published-online", "issued"] {
        if let Some(year) = value.get(key)
            .and_then(|date| date.get("date-parts"))
            .and_then(Value::as_array)
            .and_then(|parts| parts.first())
            .and_then(Value::as_array)
            .and_then(|parts| parts.first())
            .and_then(Value::as_i64)
        {
            return Some(year);
        }
    }
    None
}

fn normalize_source_text(value: &str) -> String {
    value.chars()
        .filter(|character| character.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

fn crossref_marks_retraction(value: &Value) -> bool {
    let update_to_mentions_retraction = value.get("update-to")
        .and_then(Value::as_array)
        .map(|items| items.iter().any(|item| {
            item.to_string().to_lowercase().contains("retract")
        }))
        .unwrap_or(false);
    let relation_mentions_retraction = value.get("relation")
        .map(|relation| relation.to_string().to_lowercase().contains("retract"))
        .unwrap_or(false);
    update_to_mentions_retraction || relation_mentions_retraction
}


fn clean_abstract_markup(value: &str) -> String {
    let mut output = String::with_capacity(value.len());
    let mut inside_tag = false;
    for character in value.chars() {
        match character {
            '<' => inside_tag = true,
            '>' => {
                inside_tag = false;
                output.push(' ');
            }
            _ if !inside_tag => output.push(character),
            _ => {}
        }
    }
    output
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

async fn lookup_europe_pmc_abstract(client: &Client, doi: &str) -> Option<String> {
    let query = format!("DOI:\"{}\"", doi);
    let response = client.get("https://www.ebi.ac.uk/europepmc/webservices/rest/search")
        .query(&[
            ("query", query.as_str()),
            ("format", "json"),
            ("pageSize", "1"),
            ("resultType", "core"),
        ])
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let payload: Value = response.json().await.ok()?;
    let result = payload.get("resultList")
        .and_then(|list| list.get("result"))
        .and_then(Value::as_array)
        .and_then(|items| items.first())?;
    let abstract_text = result.get("abstractText").and_then(Value::as_str)?;
    let cleaned = clean_abstract_markup(abstract_text);
    if cleaned.chars().count() < 120 { None } else { Some(cleaned) }
}

#[tauri::command]
async fn search_verified_sources(query: String, limit: Option<usize>) -> Result<Vec<ResearchSource>, String> {
    let query = query.trim();
    if query.len() < 3 || query.len() > 500 {
        return Err("La ricerca bibliografica deve contenere da 3 a 500 caratteri.".to_string());
    }

    let max_results = limit.unwrap_or(6).clamp(1, 6);
    let client = Client::builder()
        .timeout(Duration::from_secs(35))
        .user_agent("HermioneStudy/0.1 (academic-source-verification)")
        .build()
        .map_err(|error| format!("Impossibile inizializzare la ricerca bibliografica: {error}"))?;

    let response = client.get("https://api.crossref.org/works")
        .query(&[
            ("query.bibliographic", query),
            ("filter", "type:journal-article"),
            ("rows", "14"),
            ("select", "DOI,title,author,published,published-print,published-online,issued,container-title,publisher,type,relation,update-to,is-referenced-by-count,abstract"),
        ])
        .send()
        .await
        .map_err(|error| format!("Ricerca bibliografica non raggiungibile: {error}"))?;

    if !response.status().is_success() {
        return Err(format!("Crossref ha risposto con stato HTTP {}.", response.status()));
    }

    let payload: Value = response.json().await
        .map_err(|error| format!("Risposta bibliografica non valida: {error}"))?;
    let items = payload.get("message")
        .and_then(|message| message.get("items"))
        .and_then(Value::as_array)
        .ok_or_else(|| "Crossref non ha restituito un elenco di lavori.".to_string())?;

    let mut verified_sources = Vec::new();

    for candidate in items {
        if verified_sources.len() >= max_results {
            break;
        }
        if crossref_marks_retraction(candidate) {
            continue;
        }

        let Some(doi) = candidate.get("DOI").and_then(Value::as_str)
            .map(str::trim).filter(|value| !value.is_empty()).map(ToOwned::to_owned) else {
            continue;
        };
        let Some(title) = crossref_first_string(candidate, "title") else {
            continue;
        };
        let Some(journal) = crossref_first_string(candidate, "container-title") else {
            continue;
        };
        let publisher = candidate.get("publisher")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim()
            .to_string();
        if publisher.is_empty() {
            continue;
        }

        // Do not trust the search result alone: resolve the DOI through a second,
        // direct Crossref lookup and compare the bibliographic identity.
        let mut verification_url = match reqwest::Url::parse("https://api.crossref.org/works/") {
            Ok(url) => url,
            Err(_) => continue,
        };
        match verification_url.path_segments_mut() {
            Ok(mut segments) => {
                segments.push(&doi);
            }
            Err(_) => continue,
        }
        let verification_response = match client.get(verification_url).send().await {
            Ok(response) if response.status().is_success() => response,
            _ => continue,
        };
        let verification_payload: Value = match verification_response.json().await {
            Ok(payload) => payload,
            Err(_) => continue,
        };
        let verified_record = match verification_payload.get("message") {
            Some(record) => record,
            None => continue,
        };

        if crossref_marks_retraction(verified_record) {
            continue;
        }

        let verified_doi = verified_record.get("DOI")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        let verified_title = crossref_first_string(verified_record, "title").unwrap_or_default();
        let verified_journal = crossref_first_string(verified_record, "container-title").unwrap_or_default();

        let doi_matches = verified_doi.eq_ignore_ascii_case(&doi);
        let title_matches = normalize_source_text(&title) == normalize_source_text(&verified_title);
        let journal_matches = normalize_source_text(&journal) == normalize_source_text(&verified_journal);
        if !(doi_matches && title_matches && journal_matches) {
            continue;
        }

        let mut abstract_text = verified_record.get("abstract")
            .and_then(Value::as_str)
            .map(clean_abstract_markup)
            .unwrap_or_default();
        if abstract_text.chars().count() < 120 {
            abstract_text = lookup_europe_pmc_abstract(&client, &doi).await.unwrap_or_default();
        }
        // Metadata without an abstract is not enough evidence for an explanatory answer.
        if abstract_text.chars().count() < 120 {
            continue;
        }

        let authors = verified_record.get("author")
            .and_then(Value::as_array)
            .map(|list| list.iter().filter_map(|author| {
                let given = author.get("given").and_then(Value::as_str).unwrap_or("").trim();
                let family = author.get("family").and_then(Value::as_str).unwrap_or("").trim();
                let name = format!("{given} {family}").trim().to_string();
                if name.is_empty() { None } else { Some(name) }
            }).take(8).collect::<Vec<_>>())
            .unwrap_or_default();

        let verified_publisher = verified_record.get("publisher")
            .and_then(Value::as_str)
            .unwrap_or(&publisher)
            .trim()
            .to_string();
        let cited_by_count = verified_record.get("is-referenced-by-count").and_then(Value::as_i64);

        verified_sources.push(ResearchSource {
            id: format!("S{}", verified_sources.len() + 1),
            title,
            authors,
            year: crossref_year(verified_record).or_else(|| crossref_year(candidate)),
            journal,
            publisher: verified_publisher,
            doi: doi.clone(),
            url: format!("https://doi.org/{doi}"),
            abstract_text,
            cited_by_count,
            verification: "DOI risolto e corrispondenza di DOI, titolo e rivista confermata con una seconda interrogazione diretta a Crossref. Il record non segnala una ritrattazione. Crossref non certifica da solo peer review, qualità metodologica o assenza di conflitti di interesse.".to_string(),
        });
    }

    Ok(verified_sources)
}

#[tauri::command]
async fn ask_remote_tutor(
    base_url: String,
    api_key: String,
    model: String,
    messages: Vec<ChatMessage>,
) -> Result<String, String> {
    let base_url = base_url.trim().trim_end_matches('/');
    let api_key = api_key.trim();
    let model = model.trim();

    if base_url.is_empty() || base_url.len() > 500 || api_key.is_empty() || api_key.len() > 2048
        || model.is_empty() || model.len() > 160 {
        return Err("Configura indirizzo del servizio, chiave API e modello nelle impostazioni del tutor.".to_string());
    }
    if messages.is_empty() || messages.len() > 30 {
        return Err("La conversazione remota non è valida.".to_string());
    }
    if !(base_url.starts_with("https://")
        || base_url.starts_with("http://127.0.0.1")
        || base_url.starts_with("http://localhost")) {
        return Err("Per sicurezza, il servizio AI deve usare HTTPS (HTTP è ammesso solo per localhost).".to_string());
    }

    let endpoint = if base_url.ends_with("/chat/completions") {
        base_url.to_string()
    } else {
        format!("{}/chat/completions", base_url)
    };

    let client = Client::builder()
        .timeout(Duration::from_secs(150))
        .build()
        .map_err(|error| format!("Impossibile inizializzare il servizio AI: {error}"))?;

    let response = client.post(endpoint)
        .bearer_auth(api_key)
        .json(&json!({
            "model": model,
            "messages": messages,
            "stream": false,
            "temperature": 0.2,
            "max_tokens": 1500
        }))
        .send()
        .await
        .map_err(|error| {
            if error.is_timeout() {
                "Il servizio AI ha superato il limite di 150 secondi. Riprova con una domanda più mirata.".to_string()
            } else {
                format!("Il servizio AI non ha risposto: {error}")
            }
        })?;

    let status = response.status();
    let payload: Value = response.json().await
        .map_err(|error| format!("Il servizio AI ha restituito una risposta non valida: {error}"))?;
    if !status.is_success() {
        let detail = payload.get("error")
            .and_then(|error| error.get("message"))
            .and_then(Value::as_str)
            .unwrap_or("errore non dettagliato");
        return Err(format!("Il servizio AI ha rifiutato la richiesta (HTTP {status}): {}", detail.chars().take(700).collect::<String>()));
    }

    payload.get("choices")
        .and_then(Value::as_array)
        .and_then(|choices| choices.first())
        .and_then(|choice| choice.get("message"))
        .and_then(|message| message.get("content"))
        .and_then(Value::as_str)
        .map(str::to_string)
        .filter(|content| !content.trim().is_empty())
        .ok_or_else(|| "Il servizio AI non ha restituito testo. Controlla che il modello scelto supporti la chat.".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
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
        Migration {
            version: 9,
            description: "add_reworked_notes_column",
            sql: "ALTER TABLE notes ADD COLUMN reworked_notes TEXT NOT NULL DEFAULT '';",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 10,
            description: "add_original_notes_column",
            sql: "ALTER TABLE notes ADD COLUMN original_notes TEXT NOT NULL DEFAULT '';",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 11,
            description: "create_study_goals_table",
            sql: "CREATE TABLE IF NOT EXISTS study_goals (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, subject TEXT NOT NULL, goal_type TEXT NOT NULL, target_date TEXT NOT NULL, source_mode TEXT NOT NULL, source_document_ids TEXT NOT NULL DEFAULT '[]', days_of_week TEXT NOT NULL DEFAULT '[1,2,3,4,5]', sessions_per_week INTEGER NOT NULL DEFAULT 4, session_minutes INTEGER NOT NULL DEFAULT 60, preferred_time TEXT NOT NULL DEFAULT '18:00', style TEXT NOT NULL DEFAULT 'mixed', depth TEXT NOT NULL DEFAULT 'university', support TEXT NOT NULL DEFAULT 'moderate', status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 12,
            description: "create_study_topics_table",
            sql: "CREATE TABLE IF NOT EXISTS study_topics (id INTEGER PRIMARY KEY AUTOINCREMENT, goal_id INTEGER NOT NULL REFERENCES study_goals(id) ON DELETE CASCADE, parent_id INTEGER REFERENCES study_topics(id) ON DELETE CASCADE, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', estimated_minutes INTEGER NOT NULL DEFAULT 60, position INTEGER NOT NULL DEFAULT 0, mastery_score REAL, last_studied_at TEXT, next_review_at TEXT, weakness_notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'not_started', created_at TEXT NOT NULL);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 13,
            description: "create_study_sessions_table",
            sql: "CREATE TABLE IF NOT EXISTS study_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, goal_id INTEGER NOT NULL REFERENCES study_goals(id) ON DELETE CASCADE, topic_id INTEGER REFERENCES study_topics(id) ON DELETE SET NULL, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'lesson', scheduled_at TEXT NOT NULL, duration_minutes INTEGER NOT NULL DEFAULT 60, status TEXT NOT NULL DEFAULT 'planned', lesson_json TEXT NOT NULL DEFAULT '', student_notes TEXT NOT NULL DEFAULT '', completed_at TEXT, created_at TEXT NOT NULL);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 14,
            description: "create_study_attempts_table",
            sql: "CREATE TABLE IF NOT EXISTS study_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, goal_id INTEGER NOT NULL REFERENCES study_goals(id) ON DELETE CASCADE, topic_id INTEGER REFERENCES study_topics(id) ON DELETE SET NULL, session_id INTEGER REFERENCES study_sessions(id) ON DELETE SET NULL, mode TEXT NOT NULL, score REAL NOT NULL, judgment TEXT NOT NULL, strengths_json TEXT NOT NULL DEFAULT '[]', gaps_json TEXT NOT NULL DEFAULT '[]', feedback TEXT NOT NULL DEFAULT '', answers_json TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 15,
            description: "create_study_notifications_table",
            sql: "CREATE TABLE IF NOT EXISTS study_notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, goal_id INTEGER REFERENCES study_goals(id) ON DELETE CASCADE, type TEXT NOT NULL, title TEXT NOT NULL, message TEXT NOT NULL, priority TEXT NOT NULL DEFAULT 'normal', dedupe_key TEXT NOT NULL UNIQUE, read_at TEXT, created_at TEXT NOT NULL, delivered_system_at TEXT);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 16,
            description: "create_study_preferences_table",
            sql: "CREATE TABLE IF NOT EXISTS study_preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 17,
            description: "index_study_topics_goal",
            sql: "CREATE INDEX IF NOT EXISTS idx_study_topics_goal ON study_topics(goal_id, position);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 18,
            description: "index_study_sessions_due",
            sql: "CREATE INDEX IF NOT EXISTS idx_study_sessions_due ON study_sessions(status, scheduled_at);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 19,
            description: "index_study_attempts_goal",
            sql: "CREATE INDEX IF NOT EXISTS idx_study_attempts_goal ON study_attempts(goal_id, created_at);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 20,
            description: "index_study_notifications_created",
            sql: "CREATE INDEX IF NOT EXISTS idx_study_notifications_created ON study_notifications(created_at);",
            kind: MigrationKind::Up,
        },
    ];

    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:hermione.db", migrations)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            get_hardware_profile,
            ollama_status,
            list_ollama_models,
            pull_ollama_model,
            delete_ollama_model,
            embed_texts,
            chat_with_ollama,
            chat_with_ollama_stream,
            search_verified_sources,
            ask_remote_tutor
        ])
        .run(tauri::generate_context!())
        .expect("errore durante l'avvio di Hermione");
}

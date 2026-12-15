# Hermione

Hermione è un'applicazione desktop per imparare a studiare meglio. Non sostituisce lo studente: lo guida nella presa di appunti, nella comprensione dei materiali e nell'allenamento.

## Obiettivi

- Tutor didattico basato su modelli AI eseguiti localmente tramite Ollama.
- Importazione di PDF ed estrazione locale del testo.
- Appunti guidati secondo il metodo Cornell.
- Archivio locale di documenti e appunti tramite SQLite.
- Quiz, esercizi e simulazioni d'esame costruiti sui materiali dello studente.
- Distribuzione per Windows, macOS e Linux tramite GitHub Releases.

## Stato attuale

La prima base desktop comprende Tauri 2 + React + TypeScript, collegamento Rust alle API locali di Ollama, archivio SQLite, importazione PDF con testo selezionabile, editor Cornell e schermate iniziali per quiz ed esami.

L'indicizzazione semantica dei documenti (RAG), la generazione strutturata di quiz, la valutazione delle prove e il rilevamento hardware avanzato sono ancora da implementare.

## Requisiti

- Node.js 22 o successivo e npm.
- Rust stable e toolchain per la piattaforma.
- Prerequisiti di sistema Tauri 2.
- Ollama installato per usare il tutor AI.

Guide ufficiali:
- Tauri: https://v2.tauri.app/start/prerequisites/
- Ollama: https://ollama.com/download

## Avvio in sviluppo

1. Clona il repository.
2. Installa le dipendenze con **npm install**.
3. Genera le icone con **npm run icons** e avvia l'app desktop con **npm run desktop:dev**.

Per scaricare un modello puoi usare la sezione Impostazioni di Hermione. Come primo test leggero è disponibile Qwen 3.5 2B; il modello più adatto dipende dalla memoria e dalla GPU del computer.

## Build locale

- Frontend: **npm run build**
- Applicazione desktop: **npm run desktop:build**

I pacchetti generati da Tauri si trovano in src-tauri/target/release/bundle.

## Privacy

I PDF vengono elaborati sul computer. Il testo estratto, gli appunti e i dati dell'app sono archiviati nel database SQLite locale. Le richieste al tutor vengono inviate al server Ollama locale su 127.0.0.1; questa base non invia documenti a servizi AI remoti.

## Distribuzione

Le GitHub Actions sono predisposte per compilare l'app sui principali sistemi desktop. I tag nel formato v* avviano il flusso di creazione di una GitHub Release in bozza con gli installer prodotti.

## Principio didattico

Hermione deve aiutare a costruire un metodo di studio attivo. Deve incoraggiare lo studente a formulare, rielaborare, spiegare e verificare ciò che ha imparato, offrendo suggerimenti graduali invece di svolgere il lavoro al suo posto.

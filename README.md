# Hermione

Hermione è un'applicazione desktop per imparare a studiare meglio. Non sostituisce lo studente: lo guida nella presa di appunti, nella comprensione dei materiali e nella verifica di ciò che ha imparato.

## Funzioni presenti nella prima versione

- **Tutor didattico locale**: chat con modelli Ollama installati sul computer. Il tutor spiega concetti, propone esempi e cerca nei documenti caricati prima di rispondere.
- **Piano di Studio adattivo**: obiettivi multipli per esami e verifiche, programma gerarchico generato dall'AI, calendario modificabile, lezioni strutturate, mappe, riassunti, attività e appunti per sessione.
- **Verifiche e interrogazioni simulate**: controlli di capitolo con voto numerico e giudizio qualitativo, feedback dettagliato, simulazioni orali con dettatura quando WebView2 la supporta e sintesi vocale.
- **Ripasso intelligente**: intervalli adattati ai risultati, registro delle lacune e scelta dello studente tra recupero mirato, ripetizione del capitolo o prosecuzione.
- **Centro notifiche**: dashboard notifiche per sessioni, ripassi, risultati e suggerimenti; notifiche native Windows facoltative e orari di silenzio.
- **Biblioteca PDF**: importazione dei PDF, estrazione del testo pagina per pagina e OCR in italiano per le pagine scansionate.
- **Ricerca documentale**: suddivisione in blocchi con riferimento alla pagina, ricerca semantica con embeddings locali e ricerca lessicale di riserva.
- **Riassunti automatici**: sintesi per parti e riepilogo finale con concetti chiave, definizioni, collegamenti e domande di ripasso.
- **Appunti Cornell e rielaborazione AI**: quaderno con richiami/domande, appunti principali e sintesi; il modello locale propone una riorganizzazione didattica modificabile e conserva gli appunti originali anche quando si adotta la versione rielaborata.
- **Quiz ed esami**: prove costruite sui documenti selezionati, con difficoltà, numero e tipi di domanda configurabili; gli esami includono un timer.
- **Correzione e archivio**: correzione delle domande chiuse, feedback del tutor per le risposte aperte e salvataggio locale dei risultati.

## Architettura

- Tauri 2 + React + TypeScript per l'app desktop.
- Rust per i comandi locali e l'integrazione con Ollama.
- Ollama per chat ed embeddings sul computer.
- SQLite per appunti, documenti, blocchi indicizzati, riassunti, obiettivi, programma, sessioni, valutazioni e notifiche.
- Plugin notifiche Tauri per notifiche native Windows su installazione.
- PDF.js per estrazione e rendering dei PDF.
- Tesseract.js con dati linguistici italiani per OCR.

## Requisiti di sviluppo

- Node.js 22 o successivo e npm.
- Rust stable e i prerequisiti di sistema Tauri 2.
- Ollama installato e avviato per usare tutor, riassunti, ricerca semantica e generazione delle prove.

Guide:
- Tauri: https://v2.tauri.app/start/prerequisites/
- Ollama: https://ollama.com/download

## Avvio in sviluppo

1. Clona la repository.
2. Installa le dipendenze: `npm install`.
3. Genera le icone e avvia l'app: `npm run desktop:dev`.

Per compilare l'applicazione: `npm run desktop:build`.

Per eseguire i test di utilità: `npm test`.

## Modelli AI

Dalle impostazioni dell'app puoi scaricare un modello conversazionale e il modello leggero `nomic-embed-text` per la ricerca semantica. La ricerca lessicale resta disponibile anche senza embeddings.

Hermione rileva localmente RAM, memoria disponibile, processore e core logici; quando è installato `nvidia-smi`, rileva anche nome e VRAM della prima GPU NVIDIA. Sulla base di questi dati propone un modello iniziale tra 0.8B, 2B, 4B e 9B. Il suggerimento è prudenziale, non una garanzia di velocità o compatibilità: l'utente può scegliere un modello diverso. La VRAM di GPU AMD e Apple non è ancora rilevata direttamente.

## OCR e connessione Internet

I PDF sono analizzati localmente. Al primo utilizzo dell'OCR Tesseract.js deve però scaricare i dati linguistici italiani; il contenuto del PDF non viene caricato su un servizio esterno. Dopo il download, i dati linguistici sono memorizzati nella cache gestita dal browser/runtime.

Il download iniziale dei modelli Ollama e dei dati OCR richiede una connessione Internet. Dopo averli installati, l'inferenza AI e l'elaborazione dei documenti avvengono sul dispositivo.

## Limiti da verificare

- Le domande generate da un modello locale possono contenere errori: le fonti e le soluzioni devono essere verificate dallo studente.
- La valutazione delle risposte aperte è un feedback didattico automatico, non un voto ufficiale.
- L'OCR può commettere errori con immagini sfocate, impaginazioni complesse, formule e tabelle.
- La ricerca semantica dipende dalla qualità del modello di embedding e dei blocchi estratti.
- La rilevazione GPU dedicata al momento copre NVIDIA tramite `nvidia-smi`; per AMD la raccomandazione usa RAM e CPU.
- Il percorso “Conoscenze generali” del Piano di Studio usa il modello Ollama locale e non esegue ricerche web in tempo reale.
- La dettatura vocale delle risposte orali dipende dal supporto di riconoscimento vocale offerto da WebView2/Windows; la risposta testuale e la sintesi vocale restano disponibili come alternative.
- Le notifiche di sistema Windows richiedono il permesso dell'utente e un'app installata; il centro notifiche interno resta consultabile nell'app.
- Updater integrato e firma degli installer non sono ancora implementati.

## CI e distribuzione

GitHub Actions esegue test e build desktop per Windows. Il workflow di release può essere usato successivamente per pubblicare un installer Windows. Una build verde su GitHub non sostituisce il test finale sul computer reale dell'utente.

## Principio didattico

Hermione deve aiutare a costruire un metodo di studio attivo. Incoraggia lo studente a formulare, rielaborare, spiegare e verificare ciò che ha imparato, offrendo suggerimenti graduali invece di svolgere il lavoro al suo posto.

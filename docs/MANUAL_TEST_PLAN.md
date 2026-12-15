# Piano di collaudo manuale — Hermione

Questa checklist completa la CI: verifica l'app in esecuzione su un computer reale con Ollama e modelli locali.

## Preparazione

- [ ] Installare Hermione dal pacchetto della propria piattaforma.
- [ ] Installare e avviare Ollama.
- [ ] Aprire Impostazioni AI e verificare che lo stato di Ollama risulti collegato.
- [ ] Scaricare un modello conversazionale leggero, ad esempio \`qwen3.5:0.8b\` o \`qwen3.5:2b\`.
- [ ] Verificare che il modello compaia nell'elenco dei modelli installati.

## Profilo hardware e scelta del modello

- [ ] Aprire Impostazioni AI e controllare RAM totale, RAM disponibile, CPU e core logici.
- [ ] Verificare che il modello consigliato venga selezionato senza avviare automaticamente il download.
- [ ] Su un PC con NVIDIA e driver installati, verificare che compaiano nome GPU e VRAM.
- [ ] Su un computer senza NVIDIA, verificare che la GPU risulti non rilevata e che il suggerimento resti disponibile in base a RAM/CPU.
- [ ] Cambiare manualmente modello e verificare che la scelta manuale prevalga sul suggerimento.

## Appunti

- [ ] Creare un appunto con titolo, corso, richiami, appunti e sintesi.
- [ ] Chiudere e riaprire la sezione: l'appunto deve restare nell'archivio.
- [ ] Verificare che i campi Cornell siano leggibili e che la sintesi sia separata dagli appunti.
- [ ] Scrivere appunti e premere “Rielabora con AI”.
- [ ] Verificare che il tutor distingua appunti riorganizzati, concetti presenti, collegamenti e punti da chiarire senza aggiungere fatti.
- [ ] Modificare la proposta e salvarla.
- [ ] Usare la proposta come appunti principali e verificare che la versione originale resti disponibile separatamente.

## PDF e OCR

- [ ] Importare un PDF con testo selezionabile.
- [ ] Verificare il numero di pagine e il completamento dell'indicizzazione.
- [ ] Importare un PDF scansionato in italiano.
- [ ] Alla prima esecuzione OCR, verificare che i dati linguistici italiani vengano scaricati e che il testo riconosciuto sia salvato.
- [ ] Verificare che le pagine mantengano il numero di pagina corretto.
- [ ] Eliminare un documento e verificare che spariscano anche indice e riassunto associati.

## Ricerca e tutor RAG

- [ ] Installare \`nomic-embed-text:latest\` dalle Impostazioni AI.
- [ ] Dalla Biblioteca, aggiornare l'indice dei PDF già importati.
- [ ] Cercare una domanda parafrasata rispetto al testo del PDF.
- [ ] Verificare che i risultati mostrino documento, pagina e passaggio.
- [ ] Aprire il tutor da un risultato di ricerca.
- [ ] Porre una domanda sul passaggio: il tutor deve usare i brani pertinenti e indicare documento/pagina.
- [ ] Disinstallare temporaneamente il modello embedding (solo se si vuole verificare il fallback) e controllare che la ricerca lessicale resti disponibile.

## Riassunti automatici

- [ ] Generare un riassunto di un PDF breve.
- [ ] Verificare che compaiano quadro generale, temi, definizioni, collegamenti e domande di ripasso.
- [ ] Controllare i riferimenti di pagina.
- [ ] Generare un riassunto di una dispensa lunga e verificare che la sintesi proceda per gruppi senza superare il contesto del modello.
- [ ] Chiudere e riaprire Hermione: il riassunto deve rimanere salvato.

## Quiz

- [ ] Selezionare uno o più PDF.
- [ ] Creare un quiz con argomento, difficoltà, numero di domande e tipi differenti.
- [ ] Completare domande a risposta singola, multi-selezione, vero/falso e aperte.
- [ ] Consegnare: le risposte chiuse devono essere corrette automaticamente.
- [ ] Verificare che le risposte aperte ricevano un commento formativo e un punteggio.
- [ ] Controllare che spiegazioni e riferimenti alle fonti siano mostrati.
- [ ] Verificare che la sessione e il punteggio siano salvati.

## Simulatore d'esame

- [ ] Configurare una prova con timer.
- [ ] Verificare che il timer parta quando la prova viene generata.
- [ ] Consegnare prima della scadenza.
- [ ] Ripetere la prova lasciando scadere il tempo: l'app deve consegnarla e correggerla automaticamente.
- [ ] Verificare il risultato finale e la presenza della sessione nell'archivio.

## Privacy e uso offline

- [ ] Dopo aver scaricato i modelli, scollegare temporaneamente Internet.
- [ ] Verificare che tutor e ricerca semantica funzionino ancora se Ollama e i modelli sono già disponibili.
- [ ] Verificare che note, PDF importati, indice e riassunti siano presenti anche dopo il riavvio.
- [ ] Ricordare che il primo download dei modelli Ollama e dei dati OCR italiani richiede Internet.

## Criteri di accettazione

- Nessun crash durante importazione, ricerca, sintesi, quiz o esame.
- Gli errori di Ollama e del PDF/OCR devono essere visibili e comprensibili.
- Ogni informazione recuperata dai PDF deve restare collegata alla propria fonte.
- Nessun PDF o appunto deve essere inviato a un servizio AI remoto.
- I test unitari e le build multipiattaforma GitHub Actions devono risultare verdi.

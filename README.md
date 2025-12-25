# Dott. Geminiano - Il commercialista AI

🇬🇧 **[Read in English](README.en.md)**

TL;DR: Un "commercialista autonomo" open-source e local-first pensato per i forfettari italiani. Ti aiuta a importare ed emettere fatture, tenere traccia degli incassi e stimare le tasse grazie a un agente AI che lavora sotto la tua supervisione.

Nota: Questo progetto non fornisce consulenza fiscale o legale ufficiale. Verifica sempre i risultati con il tuo commercialista di fiducia.

## A chi è rivolto?

- Freelance e ditte individuali in **Regime Forfettario**.
- Sviluppatori interessati a creare agenti AI trasparenti e verificabili.
- Chiunque voglia un "secondo parere" AI da confrontare con il proprio commercialista.

## Perché questo progetto

L'idea nasce dal [Project Vend](https://www.anthropic.com/research/project-vend-2) di Anthropic: un esperimento per vedere se un'AI potesse gestire un negozio autonomamente. Volevo testare la stessa autonomia su un caso reale e verificabile, quindi ho scelto la mia Partita IVA. L'obiettivo? Confrontare l'operato dell'agente con quello del mio commercialista in carne ed ossa.

### Project Vend: Il Contesto

Nel "Project Vend", Anthropic ha creato un negozio gestito interamente da un'AI di nome "Claudius". I risultati sono stati interessanti ma imperfetti: l'AI faticava a decidere i prezzi, si faceva manipolare dai clienti (che ottenevano sconti assurdi) e aveva persino crisi d'identità. Nella fase due, con strumenti migliori e un "CEO AI" a supervisionarlo, le cose sono migliorate, ma la tendenza dell'AI a _compiacere l'utente_ rimaneva un punto debole.

La lezione è chiara: c'è ancora un grosso divario tra un'AI "capace" e una "robusta", specialmente quando servono negoziazione e giudizio critico.

### Un approccio diverso: Adempimenti Fiscali vs. Vendita

Geminiano affronta un problema diverso: la **conformità fiscale** (compliance). A differenza della vendita al dettaglio, dove i prezzi fluttuano e si negozia, le tasse in Italia seguono regole rigide e **deterministiche**:

| Aspetto            | Project Vend (Retail)          | Geminiano (Fisco Italiano)         |
| ------------------ | ------------------------------ | ---------------------------------- |
| Prezzi             | Discrezionali / Mercato        | Fissi (in base alla fattura)       |
| Regole             | Buon senso / Euristiche        | Legge (L. 190/2014 e succ.)        |
| Obiettivo          | Profitto                       | Correttezza (zero errori)          |
| Rischio abusi      | Clienti che "tirano" il prezzo | Minimo (è un tool per uso proprio) |
| Conseguenze errori | Perdita di soldi               | Sanzioni fiscali                   |

La domanda quindi cambia: non "l'AI sa fare business?", ma **"qual è il giusto equilibrio tra l'intelligenza spesso imprevedibile dell'AI e la rigidità ferrea delle leggi fiscali?"**

L'agente deve essere flessibile per:

- Capire richieste naturali ("fammi una fattura per la Rossi Srl per il lavoro di gennaio")
- Guidarti passo-passo nelle procedure
- Spiegare regole oscure in modo semplice

Ma deve essere **rigido** e **deterministico** quando:

- Fa i calcoli (mai "a mente", usa sempre la calcolatrice)
- Controlla i limiti (soglia 85k, marca da bollo, diciture obbligatorie)
- Applica le regole (valida tutto contro un "rulepack" ufficiale)

Il risultato è un sistema ibrido: l'LLM (l'intelligenza artificiale) gestisce il dialogo, ma sono gli strumenti software (il codice) a garantire che le regole siano rispettate.

## Funzionalità principali

- **Chat Intelligente**: Interagisci in linguaggio naturale, ma approvi manualmente ogni operazione critica (fatture, pagamenti).
- **Fattura Elettronica**: Importa i tuoi XML (FatturaPA) o creane di nuovi con un'anteprima chiara.
- **Controllo Requisiti**: Verifica automatica di soglie, marche da bollo e diciture di legge.
- **Situazione Fiscale**: Traccia incassi, contributi INPS e stima le tasse (saldo e acconti) in tempo reale.
- **Privacy Totale**: I tuoi dati (ledger, profilo, clienti) restano sul tuo computer nella cartella `data/`.

---

## Come funziona "sotto il cofano"

Geminiano usa un agente centrale chiamato **ChatConductor** che orchestra tutto. È basato su Gemini 3 Flash e usa il pattern `ToolLoopAgent` di [AI SDK v6](https://ai-sdk.dev/).

### I Principi di Design

1.  **Un solo "cervello"**: Un unico agente gestisce tutto, dalle domande generiche all'emissione delle fatture.
2.  **Niente calcoli a mente**: L'AI non "immagina" i numeri. Usa strumenti specifici per ogni calcolo, garantendo precisione assoluta.
3.  **Tu hai l'ultima parola**: L'AI prepara il lavoro, ma per le operazioni che modificano i dati (es. emettere una fattura) serve sempre il tuo "OK".
4.  **Regole codificate**: Tutte le operazioni sono verificate contro un file di configurazione ("rulepack") che contiene le regole del regime forfettario.

### Modalità Operative

L'agente cambia "cappello" in base a cosa deve fare:

| Modalità  | Scopo                                                        | Strumenti Disponibili                                 |
| --------- | ------------------------------------------------------------ | ----------------------------------------------------- |
| `general` | Rispondere a domande, calcolare tasse, mostrare la dashboard | Tutti                                                 |
| `invoice` | Creare una nuova fattura                                     | Ricerca clienti, anteprima fattura, emissione fattura |
| `import`  | Importare file XML esistenti                                 | Importazione XML, controllo stato                     |

---

## Gli Strumenti (Tools)

L'agente non "sa" le cose, le "chiede" a degli strumenti specializzati. Questi si dividono in tre categorie:

### 1. Strumenti di Lettura (Sicuri)

Leggono i dati senza toccare nulla. L'agente può usarli liberamente.

| Strumento                 | Cosa fa                                                     |
| ------------------------- | ----------------------------------------------------------- |
| `get_state`               | Ti dice quanto hai fatturato e incassato quest'anno         |
| `get_dashboard`           | Genera il riassunto che vedi in home                        |
| `get_rulepack`            | Consulta le regole del forfettario (limiti, aliquote, ecc.) |
| `get_profile`             | Legge i tuoi dati (P.IVA, ATECO, ecc.)                      |
| `profile_readiness_check` | Controlla se hai configurato tutto il necessario            |
| `clients_list/search`     | Cerca nella tua rubrica clienti                             |

### 2. Strumenti di Calcolo (Deterministici)

Fanno i conti. Sono precisi al centesimo e non sbagliano mai.

| Strumento              | Cosa fa                                                   |
| ---------------------- | --------------------------------------------------------- |
| `tax_calc_forfettario` | Calcola l'imposta sostitutiva (le tasse da pagare)        |
| `invoice_preview`      | Simula una fattura: controlla bollo, limiti e numerazione |
| `inps_due`             | Calcola i contributi INPS dovuti                          |
| `tax_schedule`         | Genera lo scadenziario (quando pagare cosa)               |

### 3. Strumenti di Scrittura (Con Approvazione)

Modificano i tuoi dati. **Richiedono sempre la tua conferma esplicita.**

| Strumento             | Cosa fa                                     |
| --------------------- | ------------------------------------------- |
| `invoice_issue`       | Emette una fattura (assegna numero e salva) |
| `import_invoice_xml`  | Importa una fattura elettronica esistente   |
| `record_payment`      | Registra un incasso (su una fattura emessa) |
| `record_tax_payment`  | Registra un pagamento F24 (tasse)           |
| `record_inps_payment` | Registra un pagamento F24 (INPS)            |
| `upsert_profile`      | Modifica i tuoi dati o quelli dei clienti   |

Questi strumenti hanno una doppia sicurezza:

1.  **UX Gate**: Ti mostrano un'anteprima e aspettano il tuo click.
2.  **Correctness Gate**: Il server ricontrolla tutto prima di salvare, per evitare errori anche se tu clicchi OK.

---

## Il "Rulepack" (Le Regole del Gioco)

L'AI non impara le leggi a memoria (potrebbe allucinare). Legge un file JSON (`config/rules/forfettario.rulepack.json`) che contiene le regole aggiornate:

- **Soglie**: Limite 85.000€ (se superi esci l'anno dopo) e 100.000€ (se superi esci subito).
- **Fatturazione**: Codici obbligatori (RF19, N2.2), regole sul bollo (2€ se > 77,47€).
- **Tasse**: Aliquote (5% start-up o 15% standard) e deducibilità INPS.
- **INPS**: Aliquote Gestione Separata aggiornate anno per anno.

Il sistema controlla anche la "freschezza" delle regole e ti avvisa se sono vecchie di più di 6 mesi.

---

## I Dati (Data Flow)

Tutto ciò che succede viene salvato in un file CSV (`data/ledger/journal.csv`). È come un libro mastro: non si cancella mai nulla, si aggiungono solo righe.

Da questo file, il sistema ricostruisce in ogni momento la tua situazione aggiornata (`state.json`): fatturato annuo, incassato, tasse pagate, ecc.

---

## Per iniziare (Quickstart)

1.  Installa le dipendenze:

    ```bash
    bun install
    ```

2.  Crea il file `.env.local` con la tua chiave API:

    ```bash
    GOOGLE_GENERATIVE_AI_API_KEY="LA_TUA_CHIAVE_GOOGLE_AI_STUDIO"
    ```

3.  Avvia il server:
    ```bash
    bun run dev
    ```

## Gestione Dati e Privacy

I tuoi dati sono solo tuoi, salvati nella cartella `data/`. Questa cartella è ignorata da Git, quindi non rischi di pubblicarla per sbaglio.

Se vuoi fare pulizia:

| Comando                 | Cosa fa                            | Cosa mantiene                                 |
| :---------------------- | :--------------------------------- | :-------------------------------------------- |
| `bun run data:wipe`     | Cancella movimenti, log e bozze    | **Mantiene** il tuo profilo e le impostazioni |
| `bun run data:wipe:all` | **Cancella tutto** (Factory Reset) | Niente                                        |

Usa `data:wipe` se vuoi cancellare tutte le fatture di prova ma non vuoi reinserire i tuoi dati personali.

## Codici Errore Comuni

Il sistema usa codici standard per spiegarti perché blocca un'operazione:

| Codice               | Cosa significa                                                                        |
| :------------------- | :------------------------------------------------------------------------------------ |
| `THRESHOLD_HARD_CAP` | Stai superando i 100k€. Ti fermiamo perché usciresti dal forfettario istantaneamente. |
| `THRESHOLD_SOFT_CAP` | Hai superato gli 85k€. Puoi continuare, ma dall'anno prossimo sarai in ordinario.     |
| `MISSING_BOLLO`      | Manca la marca da bollo su una fattura superiore a 77,47€.                            |
| `WRONG_REGIME`       | Stai usando un codice regime sbagliato (devi usare RF19).                             |
| `OUT_OF_SCOPE`       | Operazione complessa (es. estero, dipendenti) che richiede un commercialista vero.    |

## Cosa NON fa (Limiti)

Geminiano è ottimizzato per il caso standard. Alza le mani e ti manda dal commercialista se:

- Fai operazioni con l'estero (Intrastat, VIES, ecc.).
- Hai dipendenti.
- Compri/vendi immobili o fai trading finanziario.

## Contribuire

Le Pull Request sono benvenute! Leggi `CONTRIBUTING.md` prima di iniziare.

## Licenza

MIT (vedi `package.json`).

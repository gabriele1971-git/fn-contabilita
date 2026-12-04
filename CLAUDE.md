# FN Contabilità — istruzioni per Claude

Gestionale contabile di FN Prime S.r.l. (holding mista, pochi movimenti l'anno). Interfaccia e testi in **italiano**, l'utente non è uno sviluppatore: spiegazioni semplici, niente gergo.

## Come è fatta
- App statica senza build: `index.html`, `app.js` (tutta la logica), `style.css`, `assets/` (logo, icona, `lib/exceljs.min.js` per l'Excel, `lib/logo-xlsx.js`).
- **Pubblicazione:** GitHub Pages dal branch `main`, cartella root. Ogni push su `main` aggiorna l'app online in 1-2 minuti. Dopo un push di' all'utente di ricaricare con Cmd+Maiusc+R.
- **I dati NON stanno nel repository** (che è pubblico). Mai committare dati, PDF, nomi di clienti o importi reali.

## Dove sono i dati
- Nel OneDrive personale dell'utente (Microsoft 365, cartella privata), cartella `FN-Prime-Contabilita/dati/`:
  - `FNPrime-dati.json` — archivio unico (clienti, fornitori, offerte, ordini, fatture, passive, spese, partecipazioni, dividendi, movbanca, ricorrenti, settings…)
  - `allegati/<anno>/` — PDF e foto collegati ai documenti (`allegato: {name, key, store:'dir', size, type}`, `key` = percorso relativo a `dati/`)
  - `backup/` — copia giornaliera automatica fatta dall'app
- L'app nel browser accede alla cartella sincronizzata sul Mac (File System Access API); Claude ci accede con il connettore Microsoft 365 (trovare la cartella con la ricerca cartelle `FN-Prime-Contabilita`).

## Scrivere nei dati (es. registrare un documento che l'utente manda)
1. Leggi `FNPrime-dati.json` aggiornato. Aggiungi/modifica solo le registrazioni necessarie, con `id` univoci; non toccare il resto.
2. Imposta `meta.updated` all'ora attuale (ISO, UTC) e `meta.writer = "claude"`. L'app vede il cambio entro 20 s e **unisce** le modifiche (merge a tre vie per id e per campo), quindi non serve che l'app sia chiusa.
3. Subito prima di scrivere, ricontrolla che il file non sia cambiato (dimensione/`meta.updated`); se è cambiato, rileggi e riapplica.
4. Carica il file per riferimento al file locale (`sha256:<hash>:<percorso>`) con `expectedBytes` esatto: niente contenuti ricopiati a mano.
5. Allegati: caricali in `dati/allegati/<anno>/` e collegali con `store:'dir'`.

## Regole di dominio già implementate (non rompere)
- Fatture fornitori: `docTipo` 'Fattura' | 'Pro forma' (il pro forma non entra in IVA né rendiconto; azione «Ricevuta la fattura»), `natura` per IVA 0% (es. escluso art. 15), `detr` % IVA detraibile (40% auto).
- IVA: liquidazione trimestrale/mensile per data documento, interessi 1% trimestrali, minimo 25,82 €.
- Dividendi: regime PEX (95% esente, IRES 24% sul 5% = 1,2%); criterio anno: utile / delibera (competenza) / incasso (cassa).
- Conto corrente: movimenti manuali + automatici dai documenti; carta = un addebito al mese.
- Abbonamenti ricorrenti generano spese/fatture alla scadenza; sospendibili.
- Rendiconto Excel (.xlsx) per il commercialista con ExcelJS.
- Panoramica (`controllo`): agenda scadenze, cassa a 30 giorni, cose da sistemare, stato sezioni.
- `window.__FNBF_DEMO__` serve solo per la copia di prova pubblicata come artifact su claude.ai.

## Prima di pubblicare
- `node --check app.js`
- Prova rapida nel browser headless (Playwright): aprire `index.html`, navigare le sezioni, nessun errore in console.
- Stile grafico "Executive Navy" già definito in `style.css`: riusare classi e variabili esistenti.

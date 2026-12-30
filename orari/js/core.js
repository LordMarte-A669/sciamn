// @ts-check
/* Sciamn — logica pura (nessun DOM, nessun fetch): testabile da Node, riusata dal browser. */
(function (root, factory) {
  // CONFIG (atenei) e CATALOGO (calendari dei corsi, generato) vivono in config.js e catalogo.js,
  // caricati prima di questo file nel browser e richiesti qui in Node: stessi dati per app e test.
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./config.js'), require('./catalogo.js'));
  else root.Core = factory(root.UniPlannerConfig, root.UniPlannerCatalogo || { calendari: [] });
})(typeof self !== 'undefined' ? self : this, function (CONFIG, CATALOGO) {
  'use strict';

  const TIPI = {
    LEZ: { label: 'Lezione', sigla: 'LEZ' },
    ESE: { label: 'Esercitazione', sigla: 'ESE' },
    LAB: { label: 'Laboratorio', sigla: 'LAB' }
  };

  /* ---------- date (sempre locali: l'app vive in Italia) ---------- */

  const pad = (n) => String(n).padStart(2, '0');

  function dayKey(d) {
    const x = d instanceof Date ? d : new Date(d);
    return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
  }

  function parseDayKey(k) {
    const [y, m, d] = k.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function addDays(d, n) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() + n);
    return x;
  }

  // Lunedì della settimana che contiene d, alle 00:00 locali.
  function startOfWeek(d) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return addDays(x, -((x.getDay() + 6) % 7));
  }

  function fmtTime(iso) {
    const d = new Date(iso);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  // Giorni/mesi abbreviati in italiano, indicizzati come getDay()/getMonth() (0 = domenica / gennaio).
  const GIORNI_ABBR = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
  const MESI_ABBR = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  // Sono l'unica copia dei nomi brevi: core.js non può importare app/date.js (modulo ES), i moduli ES li
  // leggono da qui attraverso C. "28 set"; la settimana "28 set — 4 ott 2026" (l'anno solo della fine).
  const dataBreve = (d) => d.getDate() + ' ' + MESI_ABBR[d.getMonth()];
  const fmtSettimana = (inizio) => {
    const fine = addDays(inizio, 6);
    return dataBreve(inizio) + ' — ' + dataBreve(fine) + ' ' + fine.getFullYear();
  };

  // Singolare con 1, plurale con tutto il resto (0 compreso): "1 lezione", "0 lezioni", "2 lezioni".
  // Solo la parola: il numero lo scrive chi chiama, che a volte non è il solo numero ("Primi 5 di 12").
  const plurale = (n, singolare, plurali) => (n === 1 ? singolare : plurali);

  /* ---------- corsi e calendari ---------- */

  // Un "calendario" è un link pubblico Cineca UP: per UniBA di solito un corso intero, per il
  // Politecnico un corso + anno (+ gruppo di cognomi o percorso). Chiavi:
  //   'uniba:7749', 'poliba:LT17::2:cognome-a-l'  → voce del catalogo (stabili tra un anno e l'altro)
  //   'itps', 'informatica'                         → chiavi fino alla 1.2.x, via CONFIG.alias
  //   'link:uniba:<linkCalendarioId>'               → link incollato dall'utente (corso non in catalogo)
  const PER_CHIAVE = new Map((CATALOGO.calendari || []).map((c) => [c.k, c]));
  const LINK_RE = /^link:([a-z]+):([0-9a-f]{24})$/;
  const own = (o, k) => Object.hasOwn(o, k);

  function chiaveCorso(key) {
    return key && own(CONFIG.alias, key) ? CONFIG.alias[key] : key;
  }

  // Tutto quello che serve di un calendario, o null se la chiave non porta a niente (voce tolta dal
  // catalogo, ateneo sconosciuto). `personali` = { chiave: { n } } per i link incollati.
  function calendario(key, personali) {
    const k = chiaveCorso(key);
    if (!k || typeof k !== 'string') return null;
    const c = PER_CHIAVE.get(k);
    if (c) return { ...c };
    const m = LINK_RE.exec(k);
    if (m && own(CONFIG.atenei, m[1])) {
      const p = personali && own(personali, k) ? personali[k] : null;
      return { k, a: m[1], l: m[2], n: (p && p.n) || 'Calendario personalizzato', personale: true };
    }
    return null;
  }

  // Calendari risolti (alias → catalogo), senza doppioni e senza chiavi morte, nell'ordine dato.
  function calendariValidi(keys, personali) {
    const out = [];
    for (const key of keys || []) {
      const c = calendario(key, personali);
      if (c && !out.some((x) => x.k === c.k)) out.push(c);
    }
    return out;
  }

  // "Ingegneria informatica e dell'automazione · 2° anno · Cognome A-L"
  function etichettaCalendario(c) {
    if (!c) return '';
    return [c.n, c.s, c.y && c.y + '° anno', c.g].filter(Boolean).join(' · ');
  }

  const senzaAccenti = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  // Distanza di modifica con scambio di lettere vicine ("infromatica" è a 1 da "informatica").
  function distanza(a, b) {
    const d = [];
    for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        d[i][j] = costoCella(a, b, d, i, j);
      }
    }
    return d[a.length][b.length];
  }

  function costoCella(a, b, d, i, j) {
    const v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? Math.min(v, d[i - 2][j - 2] + 1) : v;
  }

  // La parola cercata compare nel testo, anche con un refuso? Si confronta con ogni parola del testo
  // e col suo inizio della stessa lunghezza (si scrive "infor" prima di "informatica"). Tolleranza:
  // niente sotto le 4 lettere, 1 errore fino a 6, 2 oltre; mai sulle cifre (i codici corso).
  function parolaTrovata(w, tokens) {
    const tol = /\d/.test(w) || w.length < 4 ? 0 : w.length <= 6 ? 1 : 2;
    if (!tol) return false;
    return tokens.some((t) => Math.abs(t.length - w.length) <= tol + 4 && Math.min(distanza(w, t), distanza(w, t.slice(0, w.length))) <= tol);
  }

  // Dipartimento (UniBA e Poliba) e pagina UniBA di un corso (CATALOGO.pag, chiave = voce senza anno né
  // gruppo): 'uniba:7749', 'uniba:8174TA:taranto', 'poliba:LT17'. Un corso senza dati non ha dipartimento.
  const chiaveVoce = (k) => String(k).split(':').slice(0, 3).join(':').replace(/:+$/, '');
  const DIPARTIMENTI = CATALOGO.dip || [];
  const PAGINE = CATALOGO.pag || {};

  const TIPI_ORDINE = ['Triennale', 'Magistrale', 'Ciclo unico', 'Professionalizzante'];

  // I tipi di corso che l'ateneo ha davvero (per i filtri), nell'ordine di TIPI_ORDINE.
  function tipiCorsi(ateneo) {
    const ci = new Set((CATALOGO.calendari || []).filter((c) => c.a === ateneo && c.t).map((c) => c.t));
    return TIPI_ORDINE.filter((t) => ci.has(t));
  }

  // Indici in DIPARTIMENTI dei dipartimenti che hanno almeno un corso dell'ateneo (l'elenco è unico per
  // UniBA e Poliba, il filtro mostra solo quelli dell'ateneo scelto).
  function dipartimentiCorsi(ateneo) {
    const ci = new Set();
    for (const c of CATALOGO.calendari || []) {
      const p = c.a === ateneo && PAGINE[chiaveVoce(c.k)];
      if (p) ci.add(p[0]);
    }
    return DIPARTIMENTI.map((_, i) => i).filter((i) => ci.has(i));
  }

  // Il dipartimento del corso di un calendario, '' se il catalogo non lo sa (un calendario incollato): con questo
  // rete.js sceglie il calendario accademico del Politecnico, Architettura-Design o Ingegneria (#62).
  function dipartimentoCalendario(k) {
    const p = PAGINE[chiaveVoce(k)];
    return (p && DIPARTIMENTI[p[0]]) || '';
  }

  // Corsi del catalogo (un corso = le sue varianti per anno/gruppo), per ateneo, tipo e ricerca. Ogni
  // parola cercata deve comparire in nome, tipo, sede o codice ("ing inf" trova Ingegneria
  // informatica), anche con un refuso; chi la contiene giusta viene prima di chi la contiene sbagliata.
  // Ordine alfabetico; a pari nome prima Bari, poi le altre sedi. Con una ricerca il chiamante non
  // passa ateneo e tipo: cercare scavalca i filtri.
  function cercaCorsi(query, ateneo, tipo, dip) {
    const words = senzaAccenti(query).split(/[^a-z0-9]+/).filter(Boolean);
    const out = [];
    for (const g of gruppiCatalogo(ateneo, tipo, dip).values()) {
      const refusi = refusiDelGruppo(g, words);
      if (refusi >= 0) out.push(Object.assign(g, { approssimato: refusi > 0 }));
    }
    return out.sort((x, y) => (x.approssimato ? 1 : 0) - (y.approssimato ? 1 : 0) || x.n.localeCompare(y.n, 'it') || (x.s ? 1 : 0) - (y.s ? 1 : 0) || x.s.localeCompare(y.s) || x.t.localeCompare(y.t));
  }

  // Il calendario passa i filtri di ateneo, tipo e dipartimento (`pagina` = la sua voce in PAGINE)?
  const passaFiltriCorso = (c, pagina, ateneo, tipo, dip) => !(ateneo && c.a !== ateneo) && !(tipo && (c.t || '') !== tipo) && (dip == null || dip === '' || (!!pagina && pagina[0] === Number(dip)));

  // I calendari che passano i filtri, raggruppati per corso (ateneo, nome, tipo, sede).
  function gruppiCatalogo(ateneo, tipo, dip) {
    const gruppi = new Map();
    for (const c of CATALOGO.calendari || []) {
      const pagina = PAGINE[chiaveVoce(c.k)];
      if (!passaFiltriCorso(c, pagina, ateneo, tipo, dip)) continue;
      const g = [c.a, c.n, c.t || '', c.s || ''].join('|');
      if (!gruppi.has(g)) gruppi.set(g, nuovoGruppo(g, c, pagina));
      gruppi.get(g).varianti.push(c);
    }
    return separaOmonimi(gruppi);
  }

  // Due corsi diversi con lo stesso nome, tipo e sede (Farmacia 8173 e 8174, #106) in un gruppo solo darebbero ogni anno
  // due volte, indistinguibile. Si riconoscono da lì, due codici con lo stesso anno e gruppo, e si separano per codice
  // (`cod`, con la nota di Cineca `x` se c'è); codici diversi su anni diversi restano un corso solo.
  const codiceVoce = (c) => c.k.split(':')[1];
  function separaOmonimi(gruppi) {
    const out = new Map();
    for (const [id, g] of gruppi) {
      const etichette = new Set(g.varianti.map((c) => [c.y || '', c.g || ''].join('|')));
      if (etichette.size === g.varianti.length) { out.set(id, g); continue; }
      for (const cod of uniq(g.varianti.map(codiceVoce))) {
        const varianti = g.varianti.filter((c) => codiceVoce(c) === cod);
        out.set(id + '|' + cod, { ...nuovoGruppo(id + '|' + cod, varianti[0], PAGINE[chiaveVoce(varianti[0].k)]), cod, x: varianti[0].x || '', varianti });
      }
    }
    return out;
  }
  const nuovoGruppo = (id, c, pagina) => ({ id, a: c.a, n: c.n, t: c.t || '', s: c.s || '', d: pagina ? pagina[0] : -1, u: (pagina && pagina[1]) || '', varianti: [] });

  // La sigla di un corso: le iniziali delle parole che contano ("Informatica e tecnologie per la produzione del
  // software" → "itps"), come la chiamano gli studenti; articoli, preposizioni e congiunzioni non contano.
  const PAROLE_VUOTE = new Set(['e', 'ed', 'di', 'del', 'dello', 'della', 'dei', 'degli', 'delle', 'dell', 'per', 'la', 'il', 'lo', 'le', 'l',
    'i', 'gli', 'in', 'nel', 'nella', 'nell', 'a', 'al', 'alla', 'all', 'con', 'da', 'd', 'tra', 'fra', 'su', 'and', 'of', 'the', 'for']);
  function siglaCorso(nome) {
    const parole = senzaAccenti(nome).split(/[^a-z0-9]+/).filter((w) => w && !PAROLE_VUOTE.has(w));
    return parole.length > 1 ? parole.map((w) => w[0]).join('') : '';
  }

  // Quante parole cercate il gruppo contiene solo con un refuso; -1 se ne manca una. Conta anche la sigla ("itps").
  function refusiDelGruppo(g, words) {
    const hay = senzaAccenti([g.n, g.t, g.s, g.varianti[0].k.split(':')[1], siglaCorso(g.n)].join(' '));
    const tokens = hay.split(/[^a-z0-9]+/).filter(Boolean);
    const mancanti = words.filter((w) => !hay.includes(w));
    return mancanti.every((w) => parolaTrovata(w, tokens)) ? mancanti.length : -1;
  }

  // Nella scelta del corso si vedono solo i primi MAX_RISULTATI gruppi di cercaCorsi: per gli altri si
  // cerca o si stringe coi filtri. Il conto dice quanto è lunga la lista vera (e che la ricerca guarda
  // dappertutto); se nessun nome combacia giusto, i risultati sono quelli più somiglianti.
  const MAX_RISULTATI = 5;
  // "Primi 5 di 12" quando la lista è tagliata, altrimenti solo il numero
  const quantiScelta = (n) => (n > MAX_RISULTATI ? 'Primi ' + MAX_RISULTATI + ' di ' + n : String(n));

  function contoRicerca(gruppi) {
    const n = gruppi.length;
    return quantiScelta(n) + ' ' + plurale(n, 'risultato', 'risultati') + ' in tutti i corsi' +
      (gruppi.every((g) => g.approssimato) ? ' · nomi simili' : '');
  }

  function contoCorsi(n) {
    return quantiScelta(n) + ' ' + plurale(n, 'corso', 'corsi') + (n > MAX_RISULTATI ? ' · cerca o filtra per vederne altri' : '');
  }

  function risultatiScelta(gruppi, cerca) {
    if (!gruppi.length) return { conto: 'Nessun corso trovato. Se il tuo pubblica l\'orario su Cineca, incolla il link qui sotto.', gruppi: [] };
    return { conto: cerca ? contoRicerca(gruppi) : contoCorsi(gruppi.length), gruppi: gruppi.slice(0, MAX_RISULTATI) };
  }

  // Anni da filtrare appena scelti i calendari. Un calendario di un anno solo contiene già solo
  // quello (col filtro "1° anno" di default un calendario del 2° sembrerebbe vuoto); uno di tutto
  // il corso parte dal 1°. [] = nessun filtro.
  // Pagina del corso sul sito UniBA, o '' se non la conosciamo.
  const paginaCorso = (g) => (g && g.u ? 'https://www.uniba.it/it/corsi/' + g.u : '');

  function anniPerCalendari(cals) {
    if (cals.length && cals.every((c) => c.y)) return Array.from(new Set(cals.map((c) => c.y))).sort((a, b) => a - b);
    return [1];
  }

  // Il corso di un calendario: ateneo, codice e sede, senza anno né gruppo ('uniba:7749::2' → 'uniba:7749',
  // 'poliba:LT16:taranto:1' → 'poliba:LT16:taranto'). Due anni dello stesso corso sono lo stesso corso.
  const corsoDelCalendario = (k) => chiaveVoce(k || '');

  // Gli anni dell'orario coi calendari scelti (`anniScelti`: settings.anni, la scelta per i calendari di tutto il
  // corso). La copia salvata ha tutti gli anni di ogni corso (#77): `anniCorsi` dà a ogni corso i suoi, così «A al
  // 2° anno» più «B al 1°» non mostra A al 1° né B al 2°. `anni`, l'unione, vale per le lezioni senza calendario.
  // `corsi`: i corsi nell'ordine dei calendari scelti, per scegliere la copia di una lezione in comune (unaPerLezione).
  function filtroAnni(cals, anniScelti) {
    const perCorso = Map.groupBy(cals, (c) => corsoDelCalendario(c.k));
    const anniDi = (cs) => (cs.every((c) => c.y) ? anniPerCalendari(cs) : anniScelti);
    const anniCorsi = Object.fromEntries([...perCorso].map(([k, cs]) => [k, anniDi(cs)]));
    return { anni: cals.length ? anniDi(cals) : anniScelti, anniCorsi, corsi: [...perCorso.keys()] };
  }

  // I calendari degli altri anni dei corsi scelti, dove ognuno è di un anno solo (`y`) e si chiede da sé (senza `c`, che
  // porta già tutto il corso): il Politecnico (#104). Se un anno ha il gruppo scelto («Cognome A-K») basta quello.
  function calendariAltriAnni(cals) {
    const out = [];
    for (const [corso, scelti] of Map.groupBy(cals.filter((c) => c.y && !c.c), (c) => corsoDelCalendario(c.k))) {
      const altri = (CATALOGO.calendari || []).filter((c) => c.y && !c.c && corsoDelCalendario(c.k) === corso && !scelti.some((s) => s.y === c.y));
      for (const perAnno of Map.groupBy(altri, (c) => c.y).values()) {
        const mio = perAnno.filter((c) => c.g && scelti.some((s) => s.g === c.g));
        out.push(...(mio.length ? mio : perAnno).map((c) => ({ ...c })));
      }
    }
    return out;
  }

  const endpoint = (ateneo) => 'https://' + CONFIG.atenei[ateneo].host + '/api/Impegni/getImpegniCalendarioPubblico';

  /* ---------- richiesta all'API ---------- */

  // La settimana che contiene weekStart: lunedì 00:00 → domenica 23:59:59.999 locali, in ISO.
  // Nota: costruisce sempre nuovi Date, non muta l'argomento (nel doc originale
  // moment().startOf/endOf modificavano le date dello stato).
  function intervalloSettimana(weekStart) {
    const from = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate(), 0, 0, 0, 0);
    const last = addDays(from, 6);
    const to = new Date(last.getFullYear(), last.getMonth(), last.getDate(), 23, 59, 59, 999);
    return { da: from.toISOString(), a: to.toISOString() };
  }

  function corpoRichiesta(cal, r) {
    return {
      mostraImpegniAnnullati: true,
      mostraIndisponibilitaTotali: true,
      filtroSfondoId: null,
      linkCalendarioId: cal.l,
      clienteId: CONFIG.atenei[cal.a].clienteId,
      pianificazioneTemplate: false,
      dataInizio: r.da,
      dataFine: r.a
    };
  }
  const buildRequestBody = (weekStart, cal) => corpoRichiesta(cal, intervalloSettimana(weekStart));

  /* ---------- nuova API pubblica (UniBA, docs/cineca-nuova.md) ---------- */

  // Oltre questo numero di risultati Cineca tronca in silenzio, e non per data (ordina per id).
  const TETTO_PUBBLICA = 150;

  // Le lezioni di un corso, per id. Mai annoCorso: perderebbe le lezioni con l'anno nullo
  // (calendari con anniCorso [2, "assente"]); l'anno lo filtra l'app.
  function urlPubblico(ateneo, corsoId, r) {
    return 'https://' + CONFIG.atenei[ateneo].hostPubblico + '/api/Impegni/getImpegniPublic?ricerca=attivitaDidattica&corso=' +
      encodeURIComponent(corsoId) + '&dataInizio=' + encodeURIComponent(r.da) + '&dataFine=' + encodeURIComponent(r.a);
  }

  // Il piano di un'aula: la nuova API non lo mette nell'evento.
  function urlAula(ateneo, aulaId) {
    return 'https://' + CONFIG.atenei[ateneo].hostPubblico + '/api/Aule/getByIdPublic?id=' + encodeURIComponent(aulaId);
  }

  // Le due metà di un intervallo, per richiedere di nuovo quando una risposta tocca il tetto.
  function dimezza(r) {
    const m = new Date((new Date(r.da).getTime() + new Date(r.a).getTime()) / 2).toISOString();
    return [{ da: r.da, a: m }, { da: m, a: r.a }];
  }

  // Aule delle risposte grezze di cui non si conosce ancora il piano.
  function auleDaChiedere(raws, piani) {
    const ids = new Set();
    for (const raw of raws || []) for (const a of (raw && raw.aule) || []) if (a.id && !own(piani || {}, a.id)) ids.add(a.id);
    return Array.from(ids);
  }

  // La nuova API scarica tutto il corso (l'anno non si chiede, vedi urlPubblico): un calendario di un
  // anno tiene quell'anno e le lezioni senza anno, così due calendari di anni diversi non si mescolano.
  function eventiDelCalendario(events, cal) {
    return cal && cal.y ? events.filter((e) => e.anno == null || anniDi(e).includes(cal.y)) : events;
  }

  // Lezioni della copia salvata che nella risposta nuova non ci sono più.
  // Per id: una lezione in comune che non arriva più da un corso ma arriva ancora dall'altro non è sparita (la nuova API
  // la manda), quindi non si ricontrolla sulla vecchia e la copia vecchia non torna: si vede quella che arriva.
  function sparite(prev, next) {
    const ora = new Set((next || []).map((e) => e.id));
    return (prev || []).filter((e) => !ora.has(e.id));
  }

  // Id da ricontrollare sulla vecchia API: le sparite che non erano già sospese (quelle si riportano
  // dalla copia salvata, senza rifare la richiesta a ogni aggiornamento).
  // `corsiVecchi`: i corsi con calendari vecchi (conSospese); delle altre copie la vecchia non sa niente.
  function daRicontrollare(prev, next, corsiVecchi) {
    return sparite(prev, next).filter((e) => !e.sospesa && haVecchia(e, corsiVecchi)).map((e) => e.id);
  }

  // Chi può confermare una copia sparita: la vecchia API del suo corso, se il corso ha calendari vecchi (`ls`;
  // `corsiVecchi` le chiavi dei corsi, senza = tutti). Una copia da un calendario incollato (`link:`) viene dalla
  // vecchia stessa: se sparisce, l'ha tolta la fonte, e nessuno la può confermare.
  const daLinkIncollato = (e) => String(e.cal || '').startsWith('link:');
  const haVecchia = (e, corsiVecchi) => !daLinkIncollato(e) && (!corsiVecchi || corsiVecchi.includes(corsoDelCalendario(e.cal)));

  // Le sospese la nuova API non le manda. Una copia sparita torna solo se il suo corso ha una vecchia API
  // (haVecchia) e quella non la smentisce (/tmp/rev7):
  // - `vecchie` un elenco = la vecchia ha risposto: torna se la dà sospesa (il diff dice "annullata" invece di
  //   "rimossa"); una già vista sospesa che la vecchia non manda più sparisce;
  // - `vecchie` null = vecchia irraggiungibile: le sparite restano com'erano, meglio una lezione in più per un
  //   aggiornamento che una notifica "rimossa" sbagliata e la lezione persa per sempre;
  // - `vecchie` undefined = non chiesta (nessuna sparita nuova da ricontrollare): le già viste sospese restano, senza
  //   rifare la richiesta (fino a 12 s) a ogni aggiornamento solo per riconfermarle.
  // Da un calendario incollato una copia sparita è rimossa. Una già sospesa resta finché la vecchia non la smentisce,
  // anche senza vecchia API del suo corso; una che sparisce ora, senza vecchia API del suo corso, torna solo se la
  // vecchia di un altro corso ha risposto e la dà sospesa (vale come «sospesa altrove»). Della vecchia conta solo lo stato: nome e
  // codice sono quelli del primo dettaglio didattico, di un altro corso in una lezione in comune; la copia resta la
  // salvata, e la usa così anche il Worker (worker/src/cambi.js).
  // Ogni copia di una lezione in comune torna con la vecchia del suo corso (chiaveCopia): per id ne restava una sola,
  // magari del corso che il filtro dell'anno nasconde. Se il suo corso non ha un calendario vecchio vale la sospensione
  // vista da un altro, sulla copia del suo corso (anno, nome e codice restano i suoi).
  // Una copia sparita mentre un'altra copia della stessa lezione arriva sospesa (corso del catalogo e calendario incollato
  // della vecchia API) è sospesa anche lei: torna così, senza chiedere la vecchia API. Se l'altra copia arriva valida
  // (spostata, cambiata) la sparita non torna: si vede quella che arriva.
  function conSospese(events, prev, vecchie, corsiVecchi) {
    const presenti = new Set(events.map(chiaveCopia));
    const sospesaOra = new Map(events.filter((e) => e.sospesa).map((e) => [e.id, e]));
    const sospeseAltrove = (prev || []).filter((e) => !presenti.has(chiaveCopia(e)) && sospesaOra.has(e.id) && !daLinkIncollato(e))
      .map((e) => ({ ...e, sospesa: true, annullato: sospesaOra.get(e.id).annullato }));
    const sospese = (vecchie || []).filter((e) => e.sospesa);
    const perCopia = new Map(sospese.map((e) => [chiaveCopia(e), e]));
    const perId = new Map(sospese.map((e) => [e.id, e]));
    // la copia salvata con lo stato della vecchia, se la vecchia la dà sospesa
    const sospesaDa = (e, v) => (v ? { ...e, sospesa: true, annullato: v.annullato } : null);
    // senza risposta della vecchia (non chiesta, o irraggiungibile): una già sospesa resta, anche senza vecchia del suo
    // corso (confermata da quella di un altro, non tornava più all'aggiornamento dopo: /tmp/rev9); con la vecchia
    // irraggiungibile restano anche le altre dei corsi che ce l'hanno. Senza vecchia del suo corso la sospesa non resta
    // se sparisce anche la copia del calendario incollato: è la vecchia API, e l'ha smentita
    const smentite = new Set(sparite(prev, events).filter(daLinkIncollato).map((e) => e.id));
    const restaSospesa = (e) => e.sospesa && (haVecchia(e, corsiVecchi) || !smentite.has(e.id));
    const senzaRisposta = (e) => (restaSospesa(e) || (vecchie === null && haVecchia(e, corsiVecchi)) ? e : null);
    // con la risposta: la sospensione del suo corso, o di un altro (per id: «sospesa altrove»)
    const conRisposta = (e) => sospesaDa(e, (haVecchia(e, corsiVecchi) && perCopia.get(chiaveCopia(e))) || perId.get(e.id));
    const torna = (e) => {
      if (daLinkIncollato(e)) return null;
      return Array.isArray(vecchie) ? conRisposta(e) : senzaRisposta(e);
    };
    const tornano = sparite(prev, events).map(torna).filter(Boolean);
    return mergeEvents([events, tornano, sospeseAltrove]);
  }

  /* ---------- normalizzazione ---------- */

  const VOCALI_ACCENTATE = { A: 'à', E: 'è', I: 'ì', O: 'ò', U: 'ù' };

  // "MODELLI E METODI PER LA QUALITA' DEL SOFTWARE" -> "Modelli e metodi per la qualità del software"
  function prettyName(s) {
    if (!s) return '';
    let t = String(s).trim().toLowerCase();
    // vocale + apostrofo a fine parola = accento scritto male ("qualita'")
    t = t.replace(/([aeiou])'(?=\s|$|[^a-zà-ÿ])/g, (_, v) => VOCALI_ACCENTATE[v.toUpperCase()]);
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  function titleCase(s) {
    return String(s || '').trim().toLowerCase().replace(/(^|[\s'-])([a-zà-ÿ])/g, (_, a, b) => a + b.toUpperCase());
  }

  // "Iniziali cognome A-K" -> "A-K"
  function cleanPartizione(text) {
    return String(text || '').replace(/Iniziali cognome\s*/i, '').trim();
  }

  function uniq(arr) {
    return Array.from(new Set(arr.filter(Boolean)));
  }

  const percorsoComune = (p) => /^PDS0/i.test(String(p.codice || '')) || /^comune$/i.test(String(p.descrizione || '').replace(/\s+/g, ''));

  // Indirizzi (curricula/percorsi) di una lista di dettagli didattici, senza i comuni: un
  // insegnamento del piano comune (percorso "PDS0…" o "COMUNE") non appartiene a un indirizzo.
  // Nomi come gli altri testi (prettyName), senza doppioni.
  function indirizziDa(dettagli) {
    const out = [];
    for (const d of dettagli || []) {
      const p = d && d.percorso;
      if (!p || percorsoComune(p)) continue;
      const nome = prettyName(p.descrizione);
      if (nome && !out.includes(nome)) out.push(nome);
    }
    return out;
  }

  // I corsi di una risposta della vecchia API, che non dice per quale corso è il calendario: i `corsoId` presenti in
  // tutte le lezioni (uno nei calendari di corso, 4–8 in quelli comuni del Politecnico; docs/cineca-nuova.md). Con meno
  // di due lezioni ogni corso sarebbe «in tutte»: vuoto, e valgono tutti i dettagli.
  function corsiComuni(lezioni) {
    const insiemi = lezioni.map((raw) => new Set(((raw.evento && raw.evento.dettagliDidattici) || []).map((d) => d.corsoId).filter(Boolean))).filter((x) => x.size);
    if (insiemi.length < 2) return [];
    return Array.from(insiemi[0]).filter((id) => insiemi.every((x) => x.has(id)));
  }

  // I dettagli didattici del proprio corso: quelli degli altri corsi di una lezione in comune hanno un altro anno e un
  // altro codice. Corso non riconosciuto: meglio tutti.
  function mieiDettagli(raw, corsoIds) {
    const tutti = (raw.evento && raw.evento.dettagliDidattici) || [];
    const miei = tutti.filter((d) => (corsoIds || []).includes(d.corsoId));
    return miei.length ? miei : tutti;
  }

  // La chiave della materia (#104): il `codiceAF` dell'attività didattica, l'esame sul libretto. Il `codice` è quello
  // dell'unità didattica dentro l'esame, e spesso è solo il suo numero («UD-1» vale per decine di materie): senza
  // `codiceAF` un numero così prende anche il nome. Niente `:` né `|`: separano le azioni (materie.gestisci) e le regole
  // «ogni settimana» (modifiche.chiaveSempre).
  const UNITA_GENERICA = /^UD\s*-?\s*\d+$/i;
  function chiaveMateria(codiceAF, unita, nome) {
    const chiave = codiceAF || (UNITA_GENERICA.test(unita) ? unita + ' ' + nome : unita);
    return String(chiave || '').replace(/[:|]/g, ' ').trim();
  }

  // Nome, anno e chiave di una lezione dai dettagli del proprio corso; `raccolta`: gli stessi campi come li dà la vecchia
  // API in cima all'evento, per una lezione senza dettagli. Solo quando servono, per non gonfiare copia, busta e sandbox:
  // `modulo` (il codice dell'unità, chiave fino alla 1.5.0: lo legge app/migra-materie.js), `codici` (tutti i `codiceAF`
  // del proprio corso, se più d'uno) e `anni` (tutti gli anni del proprio corso, se più d'uno; `anno` resta il primo).
  function identita(dettagli, raccolta) {
    const d0 = dettagli.find((d) => d.codiceAF) || dettagli[0] || raccolta;
    const nome = prettyName(d0.nome || raccolta.nome) || 'Insegnamento';
    const unita = raccolta.codice || d0.codice || '';
    const codice = chiaveMateria(d0.codiceAF, d0.codice || unita, nome);
    const codici = uniq([codice, ...dettagli.map((d) => chiaveMateria(d.codiceAF, '', ''))]);
    const anni = Array.from(new Set([d0, ...dettagli].filter((d) => d.annoCorso != null).map((d) => Number(d.annoCorso))));
    return {
      codice, nome, anno: d0.annoCorso == null ? null : Number(d0.annoCorso),
      extra: { ...(unita && unita !== codice ? { modulo: unita } : {}), ...(codici.length > 1 ? { codici } : {}), ...(anni.length > 1 ? { anni } : {}) }
    };
  }

  // Tutti i codici e tutti gli anni di una lezione: quasi sempre uno solo
  const codiciDi = (ev) => ev.codici || [ev.codice];
  const anniDi = (ev) => ev.anni || [ev.anno];

  // Parte comune ai due normalizzatori (vecchia e nuova API): tutto ciò che si ricava allo stesso modo
  // dalla risposta grezza. `campi` porta le differenze (id, materia da `identita`, tipo, partizioni,
  // indirizzi, luoghi), che le due API espongono in punti diversi.
  function costruisciEvento(raw, campi) {
    // Codici di stato di Cineca UP (dal frontend ufficiale, costante statiImpegno):
    // B bozza, C confermato, P pubblicato, S sospeso, A annullato, E da eliminare, R da revocare.
    const stato = raw.stato || '';
    const sospesa = stato === 'S' || !!raw.notaSospensione || !!(raw.warning && raw.warning.sovrapposizioniSospensione === true);
    const annullato = stato === 'A' || stato === 'E' || stato === 'R' || sospesa || raw.attivo === false;
    return {
      id: campi.id,
      codice: campi.materia.codice,
      nome: campi.materia.nome,
      anno: campi.materia.anno,
      ...campi.materia.extra,
      tipo: campi.tipo,
      docenti: uniq((raw.docenti || []).map((d) => titleCase(d.nome + ' ' + d.cognome))),
      aule: uniq((raw.aule || []).map((a) => a.descrizione)),
      luoghi: campi.luoghi,
      partizioni: campi.partizioni,
      inizio: raw.dataInizio,
      fine: raw.dataFine,
      annullato,
      sospesa: annullato && sospesa,
      // lezione messa per recuperarne una annullata
      recupero: !!raw.recuperoPerImpegniId,
      online: raw.linkTeledidattica || (raw.evento && raw.evento.linkOnline) || '',
      modificato: raw.dataModifica || '',
      indirizzi: campi.indirizzi
    };
  }

  // Evento della vecchia API. `corsoIds`: i corsi del calendario (corsiComuni); in cima all'evento Cineca mette nome,
  // codice e anno del primo dettaglio, che in una lezione in comune può essere di un altro corso.
  function normalizeEvent(raw, corsoIds) {
    const partizioni = uniq(
      (raw.evento && raw.evento.dettagliDidattici || []).map((d) => cleanPartizione(d.partizione && d.partizione.descrizione))
    );
    // dove si svolge: edificio e piano servono per la mappa e per i tempi a piedi
    const luoghi = (raw.aule || []).map((a) => ({
      id: a.id || '',
      aula: a.descrizione || '',
      edificio: a.edificio && a.edificio.codice || '',
      edificioNome: a.edificio && a.edificio.descrizione || '',
      piano: a.piano && a.piano.codice || '',
      pianoNome: a.piano && a.piano.descrizione || ''
    })).filter((l) => l.aula);
    return costruisciEvento(raw, {
      id: raw.id || (raw.eventoId + '@' + raw.dataInizio),
      materia: identita(mieiDettagli(raw, corsoIds), { codice: raw.codiceAttivita || '', nome: raw.nome, annoCorso: raw.annoCorso }),
      tipo: raw.tipoAttivita && raw.tipoAttivita.codice || '',
      partizioni,
      luoghi,
      // la vecchia API normalizza senza sapere per quale corso si è scelto il calendario: i dettagli
      // degli altri corsi porterebbero i loro curricula. Qui restano vuoti, li dà la nuova API.
      indirizzi: []
    });
  }

  // Evento della nuova API pubblica Cineca (docs/cineca-nuova.md): nome/codice/anno/tipo non stanno
  // al primo livello ma nei dettagli didattici. `corsoIds` = i corsi del calendario scelto (i dettagli
  // degli altri non ci riguardano); `piani` = aule con il piano (aule.json), perché qui l'aula non lo
  // porta. Stessi campi e stesse regole di normalizeEvent, più `indirizzi`.
  function normalizePublicEvent(raw, corsoIds, piani) {
    const dettagli = mieiDettagli(raw, corsoIds);
    const luoghi = (raw.aule || []).map((a) => {
      const p = piani?.[a.id]?.piano || {};
      return {
        id: a.id || '',
        aula: a.descrizione || '',
        edificio: a.edificio && a.edificio.codice || '',
        edificioNome: a.edificio && a.edificio.descrizione || '',
        piano: p.codice || '',
        pianoNome: p.descrizione || ''
      };
    }).filter((l) => l.aula);
    return costruisciEvento(raw, {
      id: raw.id || (raw.eventoId + '@' + raw.dataInizio),
      materia: identita(dettagli, { codice: dettagli[0] && dettagli[0].codice }),
      tipo: raw.evento && raw.evento.tipoAttivita && raw.evento.tipoAttivita.codice || '',
      partizioni: uniq(dettagli.map((d) => cleanPartizione(d.partizione && d.partizione.descrizione))),
      luoghi,
      indirizzi: indirizziDa(dettagli)
    });
  }

  // Le stesse regole per entrambe le API: scarta i record incompleti e le indisponibilità, toglie i
  // doppioni per id, ordina per inizio e nome. Cambia solo come si costruisce il singolo evento.
  const DATA_ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d/;
  // record incompleti; festività e chiusure ("Tutti i Santi"): eventi di 24 ore senza nome né corso
  const lezioniVere = (data) => (Array.isArray(data) ? data : [data]).filter((raw) => raw && raw.dataInizio && raw.dataFine && raw.indisponibilita !== true);
  function normalizzaLista(lezioni, faiEvento) {
    const seen = new Set();
    const out = [];
    for (const raw of lezioni) {
      const ev = faiEvento(raw);
      // una data non vuota ma illeggibile (mai vista dal vero, #106): sulla card darebbe «NaN:NaN». Si guarda la forma
      // ISO che Cineca manda sempre («2026-10-12T06:30:00.000Z»), non Date.parse: questa funzione gira anche nel sandbox
      if (!DATA_ISO.test(ev.inizio) || !DATA_ISO.test(ev.fine)) continue;
      if (seen.has(ev.id)) continue;
      seen.add(ev.id);
      out.push(ev);
    }
    return out.sort((a, b) => a.inizio.localeCompare(b.inizio) || a.nome.localeCompare(b.nome));
  }

  function normalizeResponse(data) {
    const lezioni = lezioniVere(data), corsi = corsiComuni(lezioni);
    return normalizzaLista(lezioni, (raw) => normalizeEvent(raw, corsi));
  }

  // Nuova API pubblica: come normalizeResponse ma con i corsi del calendario e le aule col piano.
  function normalizePublicResponse(data, corsoIds, piani) {
    return normalizzaLista(lezioniVere(data), (raw) => normalizePublicEvent(raw, corsoIds, piani));
  }

  // Più calendari insieme (es. Poliba: corso + insegnamenti comuni del 1° anno): una lezione che compare in
  // entrambi si tiene una volta per corso (`cal` → corsoDelCalendario; senza `cal` una volta sola). Fra due corsi
  // diversi l'anno, il nome e il codice della stessa lezione possono cambiare (normalizePublicEvent): quale copia si
  // vede lo decide unaPerLezione coi filtri, che dipendono da scelte (anni, «da dare», «miei corsi») che cambiano dopo
  // lo scaricamento. L'ordine (ora, nome, id, calendario) è quello dell'orario.
  // La chiave di una copia: la lezione e il corso da cui viene. Chi tiene le lezioni senza filtrarle (mergeEvents, le
  // settimane salvate lette insieme, rete.lezioniSalvate) le distingue con questa, non col solo id.
  const chiaveCopia = (e) => e.id + '|' + (e.cal ? corsoDelCalendario(e.cal) : '');

  function mergeEvents(lists) {
    const seen = new Map();
    for (const l of lists) for (const e of l) if (!seen.has(chiaveCopia(e))) seen.set(chiaveCopia(e), e);
    return Array.from(seen.values()).sort((a, b) => a.inizio.localeCompare(b.inizio) || a.nome.localeCompare(b.nome) ||
      String(a.id).localeCompare(String(b.id)) || String(a.cal || '').localeCompare(String(b.cal || '')));
  }

  /* ---------- filtri ---------- */

  // "A-K" contiene "M"? Una partizione che non sembra un intervallo (es. "Turno 1") non
  // può escludere nessuno, quindi vale come "passa".
  function rangeContains(range, letter) {
    const m = /^([A-Z])\s*-\s*([A-Z])$/i.exec(range);
    if (!m) return true;
    const l = letter.toUpperCase();
    return l >= m[1].toUpperCase() && l <= m[2].toUpperCase();
  }

  // Un evento senza partizione è comune a tutti i cognomi: passa sempre.
  // (Il doc originale lo nascondeva quando era attivo un filtro cognome.)
  function partitionMatches(partizioni, letter) {
    if (!letter) return true;
    if (!partizioni || partizioni.length === 0) return true;
    return partizioni.some((p) => rangeContains(p, letter));
  }

  // Gli anni del corso della lezione (f.anniCorsi, da filtroAnni), o quelli di tutti (f.anni) se il corso non c'è.
  function anniDellaLezione(ev, f) {
    const corso = ev.cal && corsoDelCalendario(ev.cal);
    return corso && f.anniCorsi && own(f.anniCorsi, corso) ? f.anniCorsi[corso] : f.anni;
  }
  // una lezione di più anni del corso è di ognuno: fuori solo se nessuno è fra quelli scelti
  const fuoriAnno = (ev, anni) => anni && anni.length && ev.anno != null && !anniDi(ev).some((a) => anni.includes(a));
  // Uno dei codici della lezione è nella lista
  const fra = (ev, lista) => Array.isArray(lista) && codiciDi(ev).some((c) => lista.includes(c));
  // Le materie completate: il codice della lezione in archivio la toglie sempre; un altro dei suoi codici (la variante di
  // un'altra coorte) no, se il suo l'hai scelto tu.
  function archiviata(ev, f) {
    if (!fra(ev, f.archivio)) return false;
    return f.archivio.includes(ev.codice) || !(f.extra && f.extra.includes(ev.codice) || f.miei && f.miei.includes(ev.codice));
  }

  const ESCLUSIONI = [
    // f.extra: le materie di altri anni aggiunte da te («da dare», app/materie.js), che passano il filtro dell'anno
    (ev, f) => fuoriAnno(ev, anniDellaLezione(ev, f)) && !fra(ev, f.extra),
    (ev, f) => !partitionMatches(ev.partizioni, f.lettera),
    // una lezione senza indirizzi (comune, o della vecchia API) è di tutti
    (ev, f) => f.indirizzo && ev.indirizzi && ev.indirizzi.length && !ev.indirizzi.includes(f.indirizzo),
    // f.miei = settings.seguiti: null = tutti, una lista = solo quelli (vuota = nessuno; vedi app/impostazioni.js)
    (ev, f) => Array.isArray(f.miei) && !fra(ev, f.miei),
    // f.archivio: le materie completate (app/materie.js), le cui lezioni escono dall'orario
    archiviata,
    (ev, f) => f.search && ![ev.nome, ev.codice, ev.docenti.join(' '), ev.aule.join(' ')].join(' ').toLowerCase().includes(f.search.toLowerCase())
  ];

  function passes(ev, f) {
    return !ESCLUSIONI.some((esclude) => esclude(ev, f || {}));
  }

  // Tutte le copie che passano i filtri, anche più d'una per lezione (mergeEvents): per chi raccoglie codici, nomi o
  // indirizzi (listSubjects, listIndirizzi, la tab Corsi). Una copia per lezione la dà applyFilters.
  function filtraCopie(events, f) {
    return events.filter((ev) => passes(ev, f));
  }

  // La chiave di calendario `x` viene prima di `y`: pezzo per pezzo, i numeri come numeri ('uniba:9' prima di
  // 'uniba:10'), il resto per codici di carattere e non localeCompare: il giro gira nel sandbox senza ICU (L12).
  function chiavePrima(x, y) {
    const a = x.split(':'), b = y.split(':');
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const p = a[i] ?? '', q = b[i] ?? '';
      if (p !== q) return /^\d+$/.test(p) && /^\d+$/.test(q) ? Number(p) < Number(q) : p < q;
    }
    return false;
  }
  // il posto del corso della copia fra quelli scelti (f.corsi, da filtroAnni); in fondo se non c'è
  function postoDelCorso(e, f) {
    const i = Array.isArray(f.corsi) && e.cal ? f.corsi.indexOf(corsoDelCalendario(e.cal)) : -1;
    return i < 0 ? Infinity : i;
  }
  // La copia `a` è di un corso che viene prima di quello di `b`: scelto prima (decisione del 14/12: la lezione del tuo
  // primo corso non si vede come «altro corso»), poi con la chiave di calendario minore. false a pari corso.
  function corsoPrima(a, b, f) {
    const pa = postoDelCorso(a, f), pb = postoDelCorso(b, f);
    if (pa !== pb) return pa < pb;
    const ca = String(a.cal ?? ''), cb = String(b.cal ?? '');
    return ca !== cb && chiavePrima(ca, cb);
  }
  // La copia che rappresenta qualcosa (una lezione, una materia): `a` meglio di `b` se passa i filtri e `b` no, poi se
  // è di un corso che viene prima. È la regola di unaPerLezione, e la usano anche listSubjects e courseInfo per nome,
  // anno e intestazione di una materia: la riga della tab Corsi, la scheda e «Da dare» dicono la copia dell'orario.
  const rappresentaMeglio = (a, b, f) => (passes(a, f) === passes(b, f) ? corsoPrima(a, b, f) : passes(a, f));
  // `a` viene prima di `b` fra le copie della stessa lezione: il corso, poi il nome e il codice
  function copiaPrima(a, b, f) {
    if (corsoPrima(a, b, f) || corsoPrima(b, a, f)) return corsoPrima(a, b, f);
    for (const campo of ['nome', 'codice']) {
      const x = String(a[campo] ?? ''), y = String(b[campo] ?? '');
      if (x !== y) return x < y;
    }
    return false;
  }

  // Quale copia di una lezione in comune si vede: la regola è una sola, qui, e la usano orario, notifiche, busta e
  // giro in background (applyFilters), il pannello di modifica e i luoghi (app.js, lezioniUniche). Una copia per id:
  // prima una che passa i filtri completi `f`, poi copiaPrima. Non dipende dall'ordine in cui arrivano le copie
  // (calendari, risposte del giro, settimane salvate). Gli eventi senza id restano tutti, nel loro ordine.
  function unaPerLezione(events, f) {
    const scelta = new Map();
    const meglio = (a, b) => (passes(a, f) === passes(b, f) ? copiaPrima(a, b, f || {}) : passes(a, f));
    for (const ev of events) if (ev.id != null && (!scelta.has(ev.id) || meglio(ev, scelta.get(ev.id)))) scelta.set(ev.id, ev);
    return events.filter((ev) => ev.id == null || scelta.get(ev.id) === ev);
  }

  // Le lezioni che si vedono: quelle che passano i filtri, una copia per lezione (unaPerLezione).
  function applyFilters(events, f) {
    return unaPerLezione(filtraCopie(events, f), f);
  }

  // Elenco insegnamenti distinti (per la scelta "i miei corsi"), filtrato per anno/cognome. Da tutte le copie: il
  // codice di una lezione in comune che si vede con la copia dell'altro corso è comunque un insegnamento tuo. Nome e
  // anno dalla copia che rappresenta la materia (rappresentaMeglio), a pari corso la prima in ordine. `codici`: tutti
  // quelli delle sue lezioni, il suo per primo (chi segue o completa una materia può averla salvata con un altro).
  function listSubjects(events, f) {
    const g = { ...f, miei: null, search: '' };
    const perCodice = new Map();
    for (const ev of filtraCopie(events, g)) {
      if (!ev.codice) continue;
      if (perCodice.has(ev.codice)) perCodice.get(ev.codice).push(ev); else perCodice.set(ev.codice, [ev]);
    }
    return Array.from(perCodice, ([codice, evs]) => {
      const testa = evs.reduce((m, e) => (rappresentaMeglio(e, m, g) ? e : m));
      return { codice, codici: uniq([codice, ...evs.flatMap(codiciDi)]), nome: esameDi(evs, testa).nome, anno: testa.anno };
    }).sort((a, b) => (a.anno || 9) - (b.anno || 9) || a.nome.localeCompare(b.nome));
  }

  // Indirizzi distinti delle lezioni che passano gli altri filtri (per la scelta "Indirizzo").
  function listIndirizzi(events, f) {
    const set = new Set();
    for (const ev of filtraCopie(events, { ...f, indirizzo: '', miei: null, search: '' })) for (const i of ev.indirizzi || []) set.add(i);
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'it'));
  }

  // L'indirizzo scelto non è fra quelli delle lezioni scaricate, che pure ne hanno altri: di solito Cineca l'ha
  // rinominato (#106). Senza nessun indirizzo in giro (vacanze, sole lezioni comuni) non si può dire.
  function indirizzoSparito(events, indirizzo) {
    const tutti = indirizzo ? listIndirizzi(events, {}) : [];
    return tutti.length > 0 && !tutti.includes(indirizzo);
  }

  /* ---------- raggruppamento e stato ---------- */

  function groupByDay(events) {
    const map = new Map();
    for (const ev of events) {
      const k = dayKey(ev.inizio);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(ev);
    }
    return Array.from(map.keys()).sort().map((k) => ({ key: k, date: parseDayKey(k), events: map.get(k) }));
  }

  // 'passata' | 'incorso' | 'prossima'
  function nowState(ev, now) {
    const t = (now instanceof Date ? now : new Date(now)).getTime();
    if (t < new Date(ev.inizio).getTime()) return 'prossima';
    if (t < new Date(ev.fine).getTime()) return 'incorso';
    return 'passata';
  }

  function minutesUntil(ev, now) {
    return Math.round((new Date(ev.inizio).getTime() - now.getTime()) / 60000);
  }

  /* ---------- luoghi e tempi a piedi ---------- */

  // Minuti a piedi tra due luoghi (id stazione o codice edificio) dalla tabella di places.js.
  // null se la coppia non è nota; 0 se è lo stesso posto.
  function walkMinutes(places, a, b) {
    if (!a || !b) return null;
    if (a === b) return 0;
    const t = walkLeg(places, a, b);
    return t ? t.min : null;
  }

  const walkLeg = (places, a, b) => (places && places.piedi && (places.piedi[a + '|' + b] || places.piedi[b + '|' + a])) || null;

  // Metri a piedi della stessa coppia; null se la coppia non è nota o non porta la distanza.
  function walkMetres(places, a, b) {
    const t = a && b && a !== b ? walkLeg(places, a, b) : null;
    return t && Number.isInteger(t.m) ? t.m : null;
  }

  const edificioDi = (ev) => (ev.luoghi && ev.luoghi[0] && ev.luoghi[0].edificio) || '';

  // La pausa (e l'eventuale cambio di edificio) tra l'ultima lezione valida (`st`) e `ev`; null se non c'è.
  function pausaTra(st, ev, places) {
    if (ev.annullato || !st.fine) return null;
    const min = Math.round((new Date(ev.inizio).getTime() - new Date(st.fine).getTime()) / 60000);
    const b = edificioDi(ev), cambio = !!(b && st.edificio && b !== st.edificio);
    if (!(min > 0) && !cambio) return null;
    return { tipo: 'pausa', inizio: st.fine, fine: ev.inizio, minuti: Math.max(0, min), cambioEdificio: cambio, piedi: cambio ? walkMinutes(places, st.edificio, b) : 0, metri: cambio ? walkMetres(places, st.edificio, b) : null };
  }

  // Giornata come sequenza: lezioni e, tra una lezione e la successiva, la pausa (se c'è) e il
  // cambio di edificio. Le lezioni annullate compaiono ma non contano per le pause.
  function dayPlan(events, places) {
    const out = [];
    let st = { fine: null, edificio: '' };
    for (const ev of events.toSorted((a, b) => a.inizio.localeCompare(b.inizio))) {
      const pausa = pausaTra(st, ev, places);
      if (pausa) out.push(pausa);
      out.push({ tipo: 'lezione', ev });
      if (!ev.annullato) st = { fine: !st.fine || ev.fine > st.fine ? ev.fine : st.fine, edificio: edificioDi(ev) || st.edificio };
    }
    return out;
  }

  // Prima e ultima lezione valide della giornata, per l'andata e il ritorno dalla stazione.
  function commute(events, places, stazione, margine) {
    const ok = events.filter((e) => !e.annullato).sort((a, b) => a.inizio.localeCompare(b.inizio));
    if (!ok.length) return null;
    const first = ok[0];
    const last = ok.reduce((m, e) => (e.fine > m.fine ? e : m), ok[0]);
    const andata = walkMinutes(places, stazione, edificioDi(first));
    const ritorno = walkMinutes(places, edificioDi(last), stazione);
    return {
      prima: first,
      ultima: last,
      piediAndata: andata,
      piediRitorno: ritorno,
      // entro quando lasciare la stazione per essere in aula `margine` minuti prima dell'inizio
      uscitaStazione: andata == null ? null : new Date(new Date(first.inizio).getTime() - (andata + (margine || 0)) * 60000),
      arrivoStazione: ritorno == null ? null : new Date(new Date(last.fine).getTime() + ritorno * 60000)
    };
  }

  /* ---------- corsi ---------- */

  const N_COLORI = 8;

  // Un colore scelto dall'utente: indice della palette (vecchio formato, fino alla 1.3.0) oppure
  // "#rrggbb" (dalla mazzetta; fino al 03/10 dal selettore di sistema, quindi qualunque). Tutto il resto è scartato: il valore finisce in style="--cc: …".
  const coloreValido = (c) => (Number.isInteger(c) && c >= 0 && c < N_COLORI) || (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c));

  // Colore stabile per corso (lo stesso codice dà sempre lo stesso colore), salvo scelta dell'utente.
  // Restituisce un indice della palette (segue il tema) o un "#rrggbb" scelto a mano.
  function courseColor(codice, scelte) {
    const s = scelte && scelte[codice];
    if (coloreValido(s)) return typeof s === 'string' ? s.toLowerCase() : s;
    let h = 0;
    for (const ch of String(codice)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return h % N_COLORI;
  }

  // Mazzetta: i colori che si possono scegliere per un corso. Il colore scelto è uguale nei due temi,
  // quindi deve reggere sia sul bianco sia sul nero: luminanza relativa tra ~0,11 e ~0,30 dà ≥ 3:1 su
  // entrambi (WCAG 1.4.11, la striscia è un'informazione grafica). Toni a luminanza 0,27 / 0,18 / 0,115,
  // saturazione HSL 0,85 (calcolo in docs/mockup/colore.html). Niente rosso puro: è "adesso".
  // Ordine = griglia: 12 tinte in due blocchi da 6 (caldi, freddi), righe chiaro → scuro.
  const TONI = ['chiaro', 'medio', 'scuro'];
  /** @type {Array<[string, number, string[]]>} */
  const TINTE = [
    ['Mattone', 20, ['#ed621d', '#c94e10', '#a4400d']],
    ['Arancio', 35, ['#c97c10', '#a8670e', '#87530b']],
    ['Ocra', 48, ['#aa8b0e', '#8d730b', '#735e09']],
    ['Oliva', 72, ['#7c990c', '#677f0a', '#546608']],
    ['Verde', 105, ['#33a30d', '#2a870b', '#226d09']],
    ['Smeraldo', 148, ['#0da353', '#0b8745', '#096e38']],
    ['Petrolio', 178, ['#0d9f9a', '#0b847f', '#096b67']],
    ['Azzurro', 198, ['#1198d1', '#0e7dad', '#0b668d']],
    ['Blu', 218, ['#528cf1', '#2770ed', '#1157d0']],
    ['Indaco', 245, ['#887ff5', '#6c60f2', '#4e3fef']],
    ['Viola', 275, ['#ba69f3', '#a63fef', '#8c12e3']],
    ['Magenta', 318, ['#f049be', '#dc129f', '#b30e81']]
  ];

  const linRgb = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const rgbDi = (hex) => { const n = Number.parseInt(hex.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  // luminanza relativa WCAG di "#rrggbb"
  function luminanza(hex) {
    const [r, g, b] = rgbDi(hex).map((v) => linRgb(v / 255));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const contrasto = (a, b) => { const x = luminanza(a), y = luminanza(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

  // Le 36 tessere nell'ordine della griglia: blocco caldi (3 righe × 6), poi blocco freddi.
  // spunta: 'b' bianca o 'n' nera, quella con più contrasto sulla tessera (soglia 0,18 → ≥ 4,5:1).
  function mazzetta() {
    const out = [];
    for (const da of [0, 6]) {
      for (let t = 0; t < 3; t++) {
        for (const [nome, , hex] of TINTE.slice(da, da + 6)) {
          out.push({ hex: hex[t], nome: nome + ' ' + TONI[t], spunta: luminanza(hex[t]) < 0.18 ? 'b' : 'n' });
        }
      }
    }
    return out;
  }

  // nomi della palette automatica (--c0…7), per dire a parole il colore (WCAG 1.4.1)
  const NOMI_PALETTE = ['Blu', 'Verde', 'Ambra', 'Viola', 'Ciano', 'Rosa', 'Lime', 'Ardesia'];

  // Nome a parole di un colore del corso: palette, tessera della mazzetta o "#rrggbb" qualsiasi
  // (scelto col selettore di sistema fino al 03/10: la tinta più vicina, senza tono).
  function nomeColore(c) {
    if (!coloreValido(c)) return '';
    if (typeof c === 'number') return NOMI_PALETTE[c];
    const hex = c.toLowerCase();
    for (const [nome, , toni] of TINTE) { const t = toni.indexOf(hex); if (t >= 0) return nome + ' ' + TONI[t]; }
    const h = tintaDi(rgbDi(hex).map((v) => v / 255));
    if (h == null) return 'Grigio';
    if (h < 10 || h >= 345) return 'Rosso';
    return TINTE.reduce((best, x) => (Math.abs(x[1] - h) < Math.abs(best[1] - h) ? x : best))[0];
  }

  // La tinta in gradi (0-360) di un colore [r, g, b] in 0-1; null se è un grigio (poca saturazione).
  /** @param {number[]} param0  [r, g, b] fra 0 e 1 */
  function tintaDi([r, g, b]) {
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (d < 0.12) return null;
    return ((max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360;
  }

  // Tag di una lezione: si dice solo l'eccezione. Il gruppo di cognomi (A-K, L-Z) sparisce se c'è
  // il filtro per iniziale (le lezioni che passano sono già del tuo gruppo); le partizioni che non
  // sono intervalli di lettere ("Turno 2") restano sempre, il filtro non le tocca.
  const intervalloLettere = (p) => /^[A-Z]\s*-\s*[A-Z]$/i.test(String(p));
  function partizioniDaMostrare(partizioni, lettera) {
    return (partizioni || []).filter((p) => !lettera || !intervalloLettere(p));
  }
  // "Lezione" è il caso normale: si mostrano solo gli altri tipi (esercitazione, laboratorio…)
  const tipoDaMostrare = (tipo) => !!tipo && tipo !== 'LEZ';
  // Nome del tipo per il tag: lungo ("Laboratorio") nelle card, sigla ("LAB") negli orari del corso.
  // Un codice che Cineca aggiunge e che TIPI non conosce si mostra così com'è, uguale ovunque.
  const etichettaTipo = (tipo, breve) => (TIPI[tipo] ? (breve ? TIPI[tipo].sigla : TIPI[tipo].label) : String(tipo || ''));

  // Valore CSS per --cc: la variabile della palette (cambia col tema) o il colore scelto. null se non valido.
  function coloreCss(c) {
    if (!coloreValido(c)) return null;
    return typeof c === 'string' ? c.toLowerCase() : 'var(--c' + c + ')';
  }

  const nomeCorso = (nome) => String(nome || '').replace(/ \+ laboratorio$/i, '');
  const maiuscola = (t) => t.charAt(0).toUpperCase() + t.slice(1);

  // Il nome di un esame e i suoi moduli (#104). Cineca scrive «Esame - modulo»: si accorcia solo se fra le lezioni ci
  // sono più moduli con la stessa testa. Con uno solo il nome resta intero: « - » sta anche nei nomi di materie senza
  // moduli, e la testa da sola non le distingue («Lingua e traduzione»). `testa`: la lezione che dà il nome se no.
  // I nomi non si confrontano mai fra codici diversi.
  function esameDi(evs, testa) {
    const nomi = uniq(evs.map((e) => nomeCorso(e.nome)));
    const esame = nomi[0].split(' - ')[0];
    if (nomi.length < 2 || nomi.some((n) => n.split(' - ')[0] !== esame)) return { nome: nomeCorso(testa.nome), moduli: [] };
    const docenti = (n) => uniq(evs.filter((e) => nomeCorso(e.nome) === n && !e.docenteTuo).flatMap((e) => e.docenti));
    return { nome: esame, moduli: nomi.map((n) => ({ nome: maiuscola(n.slice(esame.length + 3)) || n, docenti: docenti(n) })) };
  }

  // Tutto quello che si sa di un corso dalle settimane in cache: orari ricorrenti, docenti, aule.
  // Gli orari ricorrenti di un corso (giorno, ore, tipo), lunedì prima, poi per ora; ognuno con le sue aule e la prima
  // volta che non è ancora finito a `t` (toccando la riga si va a quel giorno: Corsi, Mario 05/12)
  function orariDi(evs, t) {
    const slots = new Map();
    for (const e of evs) {
      if (e.annullato) continue;
      const d = new Date(e.inizio);
      const k = d.getDay() + '|' + fmtTime(e.inizio) + '|' + fmtTime(e.fine) + '|' + e.tipo;
      if (!slots.has(k)) slots.set(k, { giorno: d.getDay(), inizio: fmtTime(e.inizio), fine: fmtTime(e.fine), tipo: e.tipo, aule: new Set(), volte: 0, prossima: null });
      const s = slots.get(k);
      s.volte++;
      e.aule.forEach((a) => s.aule.add(a));
      if (!s.prossima && new Date(e.fine).getTime() > t) s.prossima = e;
    }
    return Array.from(slots.values())
      .map((s) => Object.assign(s, { aule: Array.from(s.aule) }))
      .sort((a, b) => ((a.giorno + 6) % 7) - ((b.giorno + 6) % 7) || a.inizio.localeCompare(b.inizio));
  }

  // `events` può avere più copie di una lezione in comune: quelle col codice del corso, una per lezione, quella che i
  // filtri `f` mostrano se c'è (unaPerLezione): l'anno dell'intestazione e di «Completato» è quello che si vede
  function courseInfo(events, codice, now, f) {
    const sue = events.filter((e) => e.codice === codice);
    // una materia completata o «da dare» salvata col codice di un'altra coorte: le lezioni che lo portano in `codici`
    const evs = unaPerLezione(sue.length ? sue : events.filter((e) => codiciDi(e).includes(codice)), f || {}).sort((a, b) => a.inizio.localeCompare(b.inizio));
    if (!evs.length) return null;
    const t = (now || new Date()).getTime();
    // nome e anno della materia: la copia che la rappresenta, a pari corso la prima lezione
    const testa = evs.reduce((m, e) => (rappresentaMeglio(e, m, f || {}) ? e : m));
    return {
      codice,
      ...esameDi(evs, testa), // `nome` e `moduli` ([{ nome, docenti }], vuoto con un modulo solo)
      anno: testa.anno,
      // i docenti dell'orario; quelli scritti da te in «Modifica questa lezione» (e non già nell'orario) a parte, così la
      // scheda del corso li segna invece di mescolarli (Mario, 05/12)
      docenti: uniq(evs.filter((e) => !e.docenteTuo).flatMap((e) => e.docenti)),
      docentiTuoi: uniq(evs.filter((e) => e.docenteTuo).flatMap((e) => e.docenti)).filter((d) => !evs.some((e) => !e.docenteTuo && e.docenti.includes(d))),
      aule: uniq(evs.flatMap((e) => e.aule)),
      tipi: uniq(evs.map((e) => e.tipo)),
      orari: orariDi(evs, t),
      prossima: evs.find((e) => !e.annullato && new Date(e.fine).getTime() > t) || null,
      lezioni: evs.length
    };
  }

  /* ---------- mappe dei piani ---------- */

  // "Aula 2 del Palazzo delle Aule" e "Aula 2" sono la stessa aula: si confronta senza il nome edificio.
  function roomKey(s) {
    return String(s || '').toLowerCase().replace(/\s+del(l')?\s*palazzo delle aule/, '').replace(/[^a-z0-9]/g, '');
  }

  /* ---------- confronto tra due scaricamenti ---------- */

  function cambioDi(ev, old) {
    if (!old) return { type: 'nuova', ev };
    if (ev.annullato && !old.annullato) return { type: 'annullata', ev, prev: old };
    const mossa = old.inizio !== ev.inizio || old.fine !== ev.fine || old.aule.join() !== ev.aule.join();
    return mossa ? { type: 'spostata', ev, prev: old } : null;
  }

  // Cosa è cambiato tra la copia salvata e quella appena scaricata.
  function diffSchedules(prev, next) {
    const before = new Map(prev.map((e) => [e.id, e]));
    const after = new Map(next.map((e) => [e.id, e]));
    const changes = Array.from(after, ([id, ev]) => cambioDi(ev, before.get(id))).filter(Boolean);
    for (const [id, old] of before) if (!after.has(id)) changes.push({ type: 'rimossa', ev: old });
    return changes;
  }

  /* ---------- silenzioso a lezione ---------- */

  // Intervalli in cui tenere il telefono in Non disturbare: le lezioni valide, allargate di
  // `prima`/`dopo` minuti e unite quando tra una e l'altra passano al massimo `unisci` minuti (una
  // pausa di 10 minuti non deve far squillare il telefono né spegnere e riaccendere il DND).
  // Le lezioni solo online (senza aula) non contano: si seguono da dove si vuole.
  // Solo il futuro (fine dopo `now`), al massimo `max` intervalli. Tempi in ms epoch.
  function dndWindows(events, now, opts) {
    const o = Object.assign({ prima: 0, dopo: 0, unisci: 15, max: 60 }, opts);
    const t = (now instanceof Date ? now : new Date(now)).getTime();
    const iv = events
      .filter((e) => !e.annullato && e.aule && e.aule.length)
      .map((e) => ({ start: new Date(e.inizio).getTime() - o.prima * 60000, end: new Date(e.fine).getTime() + o.dopo * 60000 }))
      .filter((w) => w.end > t && w.end > w.start)
      .sort((a, b) => a.start - b.start);
    const out = [];
    for (const w of iv) {
      const last = out[out.length - 1];
      if (last && w.start - last.end <= o.unisci * 60000) last.end = Math.max(last.end, w.end);
      else out.push({ start: w.start, end: w.end });
    }
    return out.slice(0, o.max);
  }

  /* ---------- promemoria e riepilogo del mattino (app e giro in background) ---------- */

  // Quanti avvisi di lezione e quanti riepiloghi: oltre si riprogramma alla prossima apertura o al prossimo giro.
  const MAX_AVVISI = 60;
  const MAX_RIEPILOGHI = 14;
  // un promemoria che scatterebbe entro 30 s non si programma più
  const MARGINE_PROMEMORIA = 30000;

  // `piano terra`, `2° piano`; '' se il codice del piano non è un numero (lo stesso testo della scheda della lezione)
  function pianoBreve(codice) {
    const n = Number.parseInt(codice, 10);
    if (Number.isNaN(n)) return '';
    return n === 0 ? 'piano terra' : n + '° piano';
  }

  /**
   * Avvisi di lezione e riepiloghi del mattino da programmare, in ora di Roma: la stessa composizione per l'app
   * (`scheduleNotifications`, che li traduce per LocalNotifications) e per il giro in background dell'esecutore, che
   * li passa a Java come `programmate`. Niente date locali: le ore e i giorni vengono da `T`, il modulo tempo.js
   * (core.js è uno script classico e non lo può importare: glielo passa chi chiama).
   * `eventi`: le lezioni già con modifiche locali e filtri; le annullate si saltano qui.
   * `imp.avviso`: minuti prima della lezione (0 = spento); `imp.riepilogo`: 'HH:MM' o falso; `imp.canale`: id del canale.
   * `imp.nelCalendario`: id delle lezioni che il calendario del telefono ha già, con la stessa firma (#67): niente
   * avviso di Sciamn, il riepilogo resta. `imp.uscite`: { giorno: istante } dell'ora per uscire dalla stazione,
   * calcolata da chi conosce sedi e treni; un giorno che manca esce senza quella riga.
   * Ritorna `[{ chiave, canale, titolo, testo, sottotesto, alle, giorno }]`: prima gli avvisi (per istante, al più 60),
   * poi i riepiloghi (per giorno, al più 14). `chiave` è `lez|<id>` o `riep|<giorno>`.
   */
  function promemoriaDi(eventi, imp, ora, T) {
    const istante = (iso) => T.istanteIso(iso);
    const mie = eventi.filter((e) => !e.annullato && istante(e.inizio) !== null);
    const salta = new Set(imp.nelCalendario || []);
    const fuori = [];
    if (imp.avviso) {
      const avvisi = mie
        .map((e) => ({ e, alle: istante(e.inizio) - imp.avviso * 60000 }))
        .filter((x) => x.alle > ora + MARGINE_PROMEMORIA && !salta.has(x.e.id))
        // il tetto taglia le più lontane; per istante, non per testo: una lezione modificata a mano ha l'ora in UTC
        .sort((x, y) => x.alle - y.alle)
        .slice(0, MAX_AVVISI);
      for (const { e, alle } of avvisi) {
        fuori.push({
          chiave: 'lez|' + e.id, canale: imp.canale,
          titolo: T.oreMinutiRoma(istante(e.inizio)) + ' · ' + e.nome,
          testo: [e.aule.join(', '), TIPI[e.tipo] && TIPI[e.tipo].label, e.docenti[0]].filter(Boolean).join(' · '),
          sottotesto: '', alle, giorno: T.dataIso(istante(e.inizio))
        });
      }
    }
    if (imp.riepilogo) fuori.push(...riepiloghiDi(mie, imp, ora, T));
    return fuori;
  }

  // Le lezioni per giorno di Roma ('aaaa-mm-gg' → lezioni, nell'ordine ricevuto), con le date di `T` (trasporti/
  // tempo.js) e non col fuso del telefono come groupByDay: i giorni dei riepiloghi, e quelli con cui app.js conta
  // l'uscita dalla stazione (imp.uscite). Una lezione col giorno che non si legge resta fuori.
  function lezioniPerGiornoRoma(eventi, T) {
    const perGiorno = new Map();
    for (const e of eventi) {
      const g = T.dataIso(T.istanteIso(e.inizio));
      if (g === null) continue;
      if (!perGiorno.has(g)) perGiorno.set(g, []);
      perGiorno.get(g).push(e);
    }
    return perGiorno;
  }

  // I riepiloghi del mattino di `promemoriaDi`: un giorno di Roma per volta, nell'ordine; le lezioni di un giorno
  // restano nell'ordine ricevuto (la prima è quella da cui si parte).
  function riepiloghiDi(mie, imp, ora, T) {
    const [hh, mm] = imp.riepilogo.split(':').map(Number);
    const perGiorno = lezioniPerGiornoRoma(mie, T);
    const fuori = [];
    for (const giorno of [...perGiorno.keys()].sort()) {
      // le «HH:MM» di Roma di quel giorno con la regola del cambio d'ora di tempo.js (un'ora che non esiste cade
      // un'ora dopo, una che esiste due volte è la prima): una regola sola, lì
      const [a, me, g] = giorno.split('-').map(Number);
      const alle = T.istanteRoma(a, me, g, hh, mm);
      if (alle <= ora + MARGINE_PROMEMORIA) continue;
      fuori.push(riepilogoDel(giorno, perGiorno.get(giorno), alle, imp, T));
      if (fuori.length >= MAX_RIEPILOGHI) break;
    }
    return fuori;
  }

  // Il riepilogo di un giorno: quante lezioni, da dove si parte (aula e piano della prima), quando uscire dalla
  // stazione se chi chiama lo sa, quando si finisce.
  function riepilogoDel(giorno, lezioni, alle, imp, T) {
    const prima = lezioni[0];
    const fine = lezioni.reduce((m, e) => (T.istanteIso(e.fine) > T.istanteIso(m) ? e.fine : m), prima.fine);
    const piano = pianoBreve(prima.luoghi && prima.luoghi[0] && prima.luoghi[0].piano);
    const uscita = imp.uscite && imp.uscite[giorno];
    const n = lezioni.length;
    return {
      chiave: 'riep|' + giorno, canale: imp.canale,
      titolo: n + ' ' + plurale(n, 'lezione', 'lezioni') + ' oggi · prima alle ' + T.oreMinutiRoma(T.istanteIso(prima.inizio)),
      testo: [
        prima.aule[0] && prima.aule[0] + (piano ? ' (' + piano + ')' : ''),
        Number.isFinite(uscita) && 'esci da Bari Centrale entro le ' + T.oreMinutiRoma(uscita),
        'finisci alle ' + T.oreMinutiRoma(T.istanteIso(fine))
      ].filter(Boolean).join(' · '),
      sottotesto: '', alle, giorno
    };
  }

  /* ---------- pagina Opzioni (righe di riepilogo, pure) ---------- */

  // Il pulsante "Seleziona/Deseleziona tutti" compare quando la lista ha almeno tanti corsi.
  const SOGLIA_TUTTI = 6;

  // Ora leggibile senza zero iniziale sull'ora ("7:30", "8:00", "13:00"); i minuti restano a due cifre.
  const hm = (d) => d.getHours() + ':' + pad(d.getMinutes());
  const oraSenzaZero = (s) => String(s).replace(/^0(?=\d)/, '');
  // Accetta ms epoch, Date o ISO (dndWindows produce ms epoch): tutto ridotto a ms.
  const toMs = (x) => (x instanceof Date ? x.getTime() : (typeof x === 'number' ? x : new Date(x).getTime()));

  // Riga "Promemoria": avviso = minuti prima (0 = niente; 10/15/30/60), riepilogo = 'HH:MM' o ''.
  // Le due parti si uniscono con " · "; la prima lettera va maiuscola solo per la frase intera.
  function statoPromemoria(avviso, riepilogo) {
    const parts = [];
    if (avviso === 60) parts.push('1 ora prima');
    else if (avviso > 0) parts.push(avviso + ' min prima');
    if (riepilogo) parts.push('riepilogo alle ' + oraSenzaZero(riepilogo));
    if (!parts.length) return 'Spenti';
    const s = parts.join(' · ');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  // Prima finestra {start, end} non ancora finita rispetto a now (end oltre now), o null.
  // Stesso criterio di dndWindows (end > t): una finestra che finisce esattamente a now è passata.
  function prossimaFinestra(windows, now) {
    const t = toMs(now);
    for (const w of (windows || [])) if (toMs(w.end) > t) return w;
    return null;
  }

  // Testo breve per una finestra: "in corso fino alle 13:00" se now è dentro; altrimenti
  // "oggi …"/"domani …"/"mer 2 ott …" a seconda del giorno (locale) di inizio.
  function fmtFinestra(w, now) {
    const s = new Date(toMs(w.start)), e = new Date(toMs(w.end)), t = toMs(now);
    if (toMs(w.start) <= t && t < toMs(w.end)) return 'in corso fino alle ' + hm(e);
    const range = hm(s) + '–' + hm(e);
    const nd = now instanceof Date ? now : new Date(now);
    const sk = dayKey(s);
    if (sk === dayKey(nd)) return 'oggi ' + range;
    if (sk === dayKey(addDays(nd, 1))) return 'domani ' + range;
    return GIORNI_ABBR[s.getDay()] + ' ' + dataBreve(s) + ' ' + range;
  }

  // Riga di conteggio della lista "I miei corsi": n spuntati su tot (singolare/plurale).
  function statoMiei(n, tot) {
    if (!n) return 'Nessuno spuntato: non vedi lezioni';
    return n + ' di ' + tot + ' ' + plurale(n, 'spuntato', 'spuntati');
  }

  /* ---------- .ics ---------- */

  const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  // senza TextEncoder (i test caricano core.js in un contesto vm) conta Buffer di Node; il cast tiene buono tsc
  const byteLen = (s) => (enc ? enc.encode(s).length : /** @type {any} */ (globalThis).Buffer.byteLength(s, 'utf8'));

  function icsEscape(s) {
    return String(s).replaceAll('\\', '\\\\').replaceAll(';', '\\;').replaceAll(',', '\\,').replace(/\r?\n/g, '\\n');
  }

  function icsDate(iso) {
    return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  }

  // RFC 5545: righe max 75 ottetti, continuazione con CRLF + spazio.
  function foldLine(line) {
    if (byteLen(line) <= 75) return line;
    const out = [];
    let cur = '';
    let curBytes = 0;
    for (const ch of line) {
      const b = byteLen(ch);
      const limit = out.length === 0 ? 75 : 74; // la riga di continuazione perde 1 ottetto per lo spazio
      if (curBytes + b > limit) {
        out.push(cur);
        cur = '';
        curBytes = 0;
      }
      cur += ch;
      curBytes += b;
    }
    out.push(cur);
    return out.join('\r\n ');
  }

  function toICS(events, now) {
    const stamp = icsDate((now || new Date()).toISOString());
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Sciamn//IT', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Orario UniBA'];
    for (const ev of events) {
      const tipo = TIPI[ev.tipo] ? TIPI[ev.tipo].label : '';
      const desc = [tipo, ev.docenti.join(', '), ev.codice && 'Cod. ' + ev.codice].filter(Boolean).join(' — ');
      lines.push(
        'BEGIN:VEVENT',
        'UID:' + ev.id + '@uniplanner',
        'DTSTAMP:' + stamp,
        'DTSTART:' + icsDate(ev.inizio),
        'DTEND:' + icsDate(ev.fine),
        'SUMMARY:' + icsEscape(ev.nome + (tipo && ev.tipo !== 'LEZ' ? ' (' + tipo + ')' : '')),
        'LOCATION:' + icsEscape(ev.aule.join(', ')),
        'DESCRIPTION:' + icsEscape(desc),
        'STATUS:' + (ev.annullato ? 'CANCELLED' : 'CONFIRMED'),
        'END:VEVENT'
      );
    }
    lines.push('END:VCALENDAR');
    return lines.map(foldLine).join('\r\n') + '\r\n';
  }

  /* ---------- aggiornamenti OTA ---------- */

  // Solo x.y.z numerici: la CI tagga così, qualsiasi altra forma rende il manifest non valido.
  function parseVersion(v) {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v == null ? '' : v).trim());
    return m ? [+m[1], +m[2], +m[3]] : null;
  }

  // -1 / 0 / 1; NaN se una delle due non è una versione.
  function compareVersions(a, b) {
    const x = parseVersion(a), y = parseVersion(b);
    if (!x || !y) return NaN;
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return 0;
  }

  // Un URL di bundle o APK delle nostre release: config › aggiornamenti.prefissiBundle (dominio e, per ora, GitHub).
  function daRelease(u) {
    return typeof u === 'string' && CONFIG.aggiornamenti.prefissiBundle.some((p) => u.indexOf(p) === 0);
  }

  // Cosa fare col manifest dell'ultima release. current = { bundle, native }: versione del www
  // in uso e dell'APK installata. 'needApk' = il www nuovo chiede plugin nativi che questa APK
  // non ha: applicarlo romperebbe l'app, serve reinstallare.
  function decideUpdate(manifest, current) {
    const m = manifest || {};
    const valido = parseVersion(m.version) && parseVersion(m.nativeMin) &&
      daRelease(m.url) &&
      typeof m.checksum === 'string' && m.checksum && typeof m.sessionKey === 'string' && m.sessionKey;
    if (!valido) return 'invalid';
    if (!(compareVersions(m.version, current.bundle) > 0)) return 'none';
    if (!(compareVersions(current.native, m.nativeMin) >= 0)) return 'needApk';
    return 'download';
  }

  // Link all'APK del manifest, solo se è un .apk del nostro repo delle release: è un file che
  // l'utente installa, quindi niente URL arbitrari anche se la firma del manifest non lo copre.
  function apkDaManifest(m) {
    const u = m && m.apk;
    return daRelease(u) && /\.apk$/.test(u) ? u : null;
  }

  // Voci del changelog più nuove dell'ultima vista: tutte, non solo l'ultima, così chi salta
  // versioni (app non aperta per settimane) non si perde niente. Vista illeggibile → nessuna.
  function novitaNonViste(log, vista) {
    if (!parseVersion(vista)) return [];
    return (log || []).filter((e) => compareVersions(e.version, vista) > 0);
  }

  // Tasto indietro di Android: cosa chiudere, dal livello più interno. stato = { overlay, view }.
  // Le frecce tra i giorni non si annullano: sfogliano, non navigano (come nelle app Android).
  // Le tab della barra (Mappe, Viaggi = 'treni', Corsi) tornano a Lezioni prima di uscire, come nelle app Android con
  // la barra in basso: dimenticarne una manda l'app in background da quella tab. Opzioni non compare qui perché è il
  // pannello sopra la vista (overlay): si chiude e resta la tab di sotto, che a sua volta torna a Lezioni.
  const TORNANO_A_OGGI = ['week', 'corsi', 'scegli', 'mappe', 'treni'];
  function backAction(stato) {
    if (stato.overlay) return 'overlay';
    if (stato.view === 'corso' || stato.view === 'altri') return 'corsi';
    if (TORNANO_A_OGGI.includes(stato.view)) return 'oggi';
    return 'background';
  }

  // www/changelog.md → [{ version, date, items }] nell'ordine del file (la più recente in cima).
  // Contano solo i titoli "## x.y.z — aaaa-mm-gg" (data facoltativa) e i punti "- testo" sotto di
  // essi. Un altro titolo "## …" (es. "## Prossima versione", le novità non ancora rilasciate)
  // chiude la sezione: i suoi punti non finiscono in nessuna versione. Il resto si ignora.
  // Lo usano l'app e la CI (note release).
  function parseChangelog(md) {
    const out = [];
    let cur = null;
    for (const raw of String(md || '').split(/\r?\n/)) {
      const l = raw.trim();
      const h = /^##\s+(\d+\.\d+\.\d+)(?:\s*[—–-]\s*(\d{4}-\d{2}-\d{2}))?\s*$/.exec(l);
      if (h) { cur = { version: h[1], date: h[2] || '', items: [] }; out.push(cur); continue; }
      if (/^##\s/.test(l)) { cur = null; continue; }
      const it = /^[-*]\s+(.+)$/.exec(l);
      if (it && cur) cur.items.push(it[1]);
    }
    return out;
  }

  /* ---------- feedback (docs/feedback.md) ---------- */

  // Gli stessi limiti del Worker (worker/src/feedback.js): un test li confronta. Qui servono per
  // dire subito all'utente cosa non va; il Worker rivalida comunque.
  const LIMITI_FEEDBACK = { testoMin: 1, testoMax: 1000, contatto: 100, versione: 20, corsi: 5, corso: 60, corpo: 4096 };

  function validaFeedback(form) {
    const L = LIMITI_FEEDBACK;
    if (!['problema', 'corso', 'idea'].includes(form.tipo)) return 'Scegli che tipo di segnalazione è.';
    const t = String(form.testo || '').trim();
    if (t.length < L.testoMin) return 'Scrivi il messaggio.';
    if (t.length > L.testoMax) return 'Massimo ' + L.testoMax + ' caratteri.';
    if (String(form.contatto || '').trim().length > L.contatto) return 'Il contatto è troppo lungo (massimo ' + L.contatto + ').';
    return null;
  }

  // Il campo a cui legare l'errore di validaFeedback ('testo' | 'contatto'), null se non ce n'è o se è il tipo
  // (i segmenti non sono un campo). Si riprova senza il contatto: se l'errore resta, è del testo.
  function campoErroreFeedback(form) {
    if (!validaFeedback(form) || validaFeedback({ ...form, testo: 'x', contatto: '' })) return null;
    return validaFeedback({ ...form, contatto: '' }) ? 'testo' : 'contatto';
  }

  // Corpo da spedire. Versione, corsi e dati del telefono partono solo se l'utente lascia acceso "Allega"; i valori
  // sono riportati nei limiti del Worker, così un dato strano non fa rifiutare tutto il messaggio. ctx.telefono arriva
  // già nei limiti da app/telefono.js › datiTelefono, e se è vuoto non parte.
  function feedbackPayload(form, ctx) {
    const L = LIMITI_FEEDBACK;
    const p = { tipo: form.tipo, testo: String(form.testo || '').trim(), contatto: String(form.contatto || '').trim() };
    if (form.file?.length) p.allegati = true; // i file partono dopo, col codice che risponde il Worker
    if (!form.allega) return p;
    p.app = { versione: String(ctx.versione || '').slice(0, L.versione), nativa: String(ctx.nativa || '').slice(0, L.versione), piattaforma: ctx.piattaforma };
    p.corsi = (ctx.corsi || []).filter((c) => typeof c === 'string' && c.length <= L.corso).slice(0, L.corsi);
    if (ctx.telefono && Object.keys(ctx.telefono).length) p.telefono = { ...ctx.telefono };
    return p;
  }

  // Risposta del Worker → testo per l'utente. status null = la richiesta non è proprio partita.
  function esitoFeedback(status) {
    if (status === 204) return { ok: true, msg: 'Inviato, grazie!' };
    if (status == null) return { ok: false, msg: 'Senza rete: il messaggio resta qui, riprova.' };
    if (status === 429) return { ok: false, msg: 'Troppi invii, riprova tra un minuto.' };
    if (status === 503) return { ok: false, msg: 'Le segnalazioni sono chiuse per ora, riprova più tardi.' };
    if (status === 400 || status === 413) return { ok: false, msg: 'Il messaggio non è stato accettato: controlla il testo.' };
    return { ok: false, msg: 'Non è andato, riprova.' };
  }

  /* ---------- conteggio anonimo (guida 2.5, docs/telemetria.md) ---------- */

  // Gli stessi elenchi del Worker (worker/src/attivi.js): un test li confronta.
  const FASCE_PING = ['pre', '0', '1-6', '7-29', '30+'];
  const FUNZIONI_PING = ['silenzioso', 'promemoria', 'riepilogo', 'calendario', 'viaggio', 'treni-visti', 'treni-dettaglio', 'treni-scelto'];
  const SEGNALI_TRENI = ['treni-visti', 'treni-dettaglio', 'treni-scelto'];

  // Data d'installazione salvata sul telefono. Chi aveva già l'app prima del ping non ne ha una: prende oggi col
  // segno `preesistente`, altrimenti il giorno dell'aggiornamento risulterebbero tutti installazioni nuove.
  function installazione(salvata, giaInstallata, oggi) {
    if (salvata && typeof salvata.giorno === 'string' && /^\d{4}-\d\d-\d\d$/.test(salvata.giorno)) return salvata;
    return { giorno: oggi, preesistente: !!giaInstallata };
  }

  // Fascia d'anzianità in giorni dall'installazione: il ping non porta date, e chi c'era già resta 'pre'.
  // Math.round: i giorni del cambio d'ora durano 23 o 25 ore. Un orologio tornato indietro dà '0'.
  function fasciaAnzianita(inst, oggi) {
    if (inst.preesistente) return 'pre';
    const giorni = Math.round((parseDayKey(oggi).getTime() - parseDayKey(inst.giorno).getTime()) / 86400000);
    if (giorni <= 0) return '0';
    if (giorni < 7) return '1-6';
    return giorni < 30 ? '7-29' : '30+';
  }

  // Funzioni accese, dalle impostazioni e dai segnali dei treni registrati dall'ultimo invio. Non `treno`: è acceso
  // di default per tutti e non direbbe niente; `viaggio` vuol dire stazione di casa scelta (piano T2a, P4).
  function funzioniAccese(settings, segnali) {
    const s = settings || {};
    const accese = {
      silenzioso: s.silenzioso === true,
      promemoria: Number(s.avviso) > 0,
      riepilogo: typeof s.riepilogo === 'string' && s.riepilogo !== '',
      calendario: s.calendario === true,
      viaggio: !!s.treno && Array.isArray(s.casa) && s.casa.length > 0
    };
    for (const x of SEGNALI_TRENI) accese[x] = Object.hasOwn(segnali || {}, x);
    return FUNZIONI_PING.filter((x) => accese[x]);
  }

  // Un segnale dei treni del giorno (li accende il collegamento dei treni, P5–P6): si tiene la data dell'ultima
  // volta, il ping lo porta al primo invio riuscito. Una chiamata sola al giorno, anche con un giorno di ritardo.
  function registraSegnale(segnali, nome, oggi) {
    if (!SEGNALI_TRENI.includes(nome)) return segnali || {};
    return { ...segnali, [nome]: oggi };
  }
  // Dopo un invio riuscito si tolgono i segnali spediti; uno registrato di nuovo in un altro giorno mentre la
  // richiesta era in volo resta per il prossimo.
  function segnaliDopoInvio(attuali, inviati) {
    const out = {};
    for (const [k, v] of Object.entries(attuali || {})) if (inviati[k] !== v) out[k] = v;
    return out;
  }

  // Il ping parte se il conteggio è acceso (`conteggio` assente = acceso, default della guida) e oggi non è già partito.
  const pingDovuto = ({ oggi, ultimo, settings }) => settings?.conteggio !== false && ultimo !== oggi;
  const corpoPing = ({ versione, inst, oggi, settings, segnali }) =>
    ({ v: String(versione || ''), a: fasciaAnzianita(inst, oggi), f: funzioniAccese(settings, segnali) });
  // 204 contato; 400/413 rifiutato, e riprovando non passerebbe: per oggi basta. Offline, 429 e 5xx si riprovano
  // alla prossima apertura.
  const pingChiuso = (status) => status === 204 || status === 400 || status === 413;
  // stesso Worker del feedback, rotta accanto (/v1/feedback → /v1/attivi); feedback spento = niente conteggio
  function urlPing(config) {
    const u = config.feedback?.url;
    return u ? new URL('attivi', u).href : '';
  }

  return {
    CONFIG, CATALOGO, TIPI,
    dayKey, parseDayKey, addDays, startOfWeek, fmtTime,
    chiaveCorso, calendario, calendariValidi, etichettaCalendario, cercaCorsi, siglaCorso, MAX_RISULTATI, risultatiScelta, tipiCorsi, DIPARTIMENTI, dipartimentiCorsi, dipartimentoCalendario, paginaCorso, anniPerCalendari, corsoDelCalendario, filtroAnni, calendariAltriAnni, endpoint,
    buildRequestBody, corpoRichiesta, intervalloSettimana, TETTO_PUBBLICA, urlPubblico, urlAula, dimezza, auleDaChiedere, eventiDelCalendario, daRicontrollare, conSospese, prettyName, titleCase, cleanPartizione, indirizziDa, normalizeEvent, normalizePublicEvent, normalizeResponse, normalizePublicResponse, mergeEvents, chiaveCopia, filtraCopie, unaPerLezione, dndWindows, promemoriaDi, lezioniPerGiornoRoma,
    rangeContains, partitionMatches, passes, applyFilters, codiciDi, listSubjects, listIndirizzi, indirizzoSparito,
    groupByDay, nowState, minutesUntil, diffSchedules, toICS, foldLine,
    walkMinutes, walkMetres, dayPlan, commute, N_COLORI, courseColor, coloreCss, courseInfo, roomKey,
    TINTE, luminanza, contrasto, mazzetta, nomeColore, partizioniDaMostrare, tipoDaMostrare, etichettaTipo,
    GIORNI_ABBR, MESI_ABBR, dataBreve, fmtSettimana, plurale,
    SOGLIA_TUTTI, statoPromemoria, prossimaFinestra, fmtFinestra, statoMiei,
    LIMITI_FEEDBACK, validaFeedback, campoErroreFeedback, feedbackPayload, esitoFeedback,
    FASCE_PING, FUNZIONI_PING, SEGNALI_TRENI, installazione, fasciaAnzianita, funzioniAccese, registraSegnale, segnaliDopoInvio,
    pingDovuto, corpoPing, pingChiuso, urlPing,

    parseVersion, compareVersions, decideUpdate, apkDaManifest, parseChangelog, novitaNonViste, backAction
  };
});

// L'agenda di una pagina corso (anni, settimane, giorni, righe di lezione, schede degli anni, pulsanti
// della settimana, fascia del canale) come funzioni pure che restituiscono HTML. Stanno qui, e non in
// pagina-corso.js, perché le usano due volte: il generatore (Node, ogni mattina) e la pagina stessa nel
// browser, che all'apertura richiede a Cineca le lezioni e rifà l'agenda con lo stesso identico codice
// (nessuna copia che possa divergere).
// Niente scorrimento infinito (25/10/2026): con JavaScript si vede un anno e una settimana alla volta; sul
// computer la settimana è una griglia di colonne, sul telefono un giorno alla volta scelto dalla striscia
// dei giorni. Senza JavaScript tutto resta nell'HTML, uno sotto l'altro: Google legge l'orario intero.
// UMD come www/js/core.js: `require` in Node, `OrariRighe` nel browser (caricato dopo settimane.js).
// Tutto ciò che viene da Cineca passa da esc(). Le classi le legge Tailwind (site/src/pagina.css).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./settimane.js'));
  else root.OrariRighe = factory(root.OrariSettimane);
})(typeof self !== 'undefined' ? self : this, // biome-ignore lint/complexity/noExcessiveLinesPerFunction: fabbrica UMD, contiene il modulo intero (stesso schema di www/js/core.js)
function (S) {
'use strict';

// Identico a esc() di scripts/release/pagina.js: quel file legge il disco e nel browser non c'è.
function esc(s) {
  return String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

// Pulsanti a scelta singola (anni, settimana, canale): un binario color carta, la scelta in inchiostro.
const SEGMENTO = 'flex min-h-11 items-center justify-center px-3.5 text-base font-bold whitespace-nowrap text-ink no-underline ' +
  'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ink';

function nomeAnno(anno) {
  return anno ? anno + '° anno' : 'Altre lezioni';
}

function luogo(ev) {
  const aule = (ev.aule || []).join(', ');
  return [aule, (ev.docenti || []).join(', ')].filter(Boolean).join(' · ');
}

// Le etichette sono eccezioni: annullata, sospesa e recupero solo quando capita.
function etichette(ev) {
  const out = [];
  if (ev.annullato) out.push('<span class="font-bold text-ink">' + (ev.sospesa ? 'Sospesa' : 'Annullata') + '</span>');
  if (ev.recupero) out.push('<span class="font-bold text-ink">Recupero</span>');
  return out.length ? '<p class="m-0 flex flex-wrap gap-x-3 text-[0.9375rem] text-ink-2">' + out.join('') + '</p>' : '';
}

// I filtri delle pagine orario, tutti con lo stesso schema: cosa si sceglie (`opzioni`, dalle lezioni del
// corso), cosa porta ogni lezione (`diRiga`; vuoto = lezione di tutti) e come si scrive. Il canale si sceglie
// per fascia di cognome (#79), curriculum (#80) e gruppo (#81) per nome. Un filtro c'è solo se il corso ha
// almeno due scelte; senza JavaScript resta nascosto e ogni riga dice il suo canale, curriculum o gruppo.
const FILTRI = [
  { chiave: 'canale', nome: 'Canale', aiuto: ', per iniziale del cognome', opzioni: S.fasceCognome, presenti: S.canali,
    diRiga: (ev) => (S.canaleDi(ev) ? [S.canaleDi(ev)] : []), testo: (v) => (v.charAt(0) === v.charAt(2) ? v.charAt(0) : v.replace('-', '–')) },
  { chiave: 'curriculum', nome: 'Curriculum', aiuto: '', opzioni: S.curricula, presenti: S.curricula, diRiga: S.curriculaDi, testo: (v) => v },
  { chiave: 'gruppo', nome: 'Gruppo', aiuto: '', opzioni: S.gruppi, presenti: S.gruppi, diRiga: S.gruppiDi, testo: (v) => v }
];

/** Quali filtri ha il corso: { canale, curriculum, gruppo } veri se le lezioni si dividono in almeno due. */
function filtriAttivi(eventi) {
  return Object.fromEntries(FILTRI.map((f) => [f.chiave, f.presenti(eventi).length > 1]));
}

// «Aula 1 A · Nardozza · A–K»: canale, curriculum e gruppo in coda alla riga del luogo, così la lezione resta
// su due righe. Ognuno sta nel suo .tag-<filtro> col separatore: scelto quel filtro, il CSS lo nasconde
// (sarebbe uguale per tutte le righe rimaste). Il canale non va a capo, i nomi lunghi dei curricula sì.
function rigaLuogo(ev, attivi) {
  const dove = luogo(ev);
  const tag = FILTRI.filter((f) => attivi[f.chiave] && f.diRiga(ev).length).map((f, i) =>
    '<span class="tag-' + f.chiave + (f.chiave === 'canale' ? ' whitespace-nowrap' : '') + '">' + (dove || i ? ' · ' : '') +
    '<span class="sr-only">' + f.nome.toLowerCase() + ' </span>' + esc(f.diRiga(ev).map((v) => v.replace(/^([A-Z])-([A-Z])$/, '$1–$2')).join(', ')) + '</span>').join('');
  if (!dove && !tag) return '';
  return '    <p class="m-0 text-[0.9375rem] text-ink-2">' + esc(dove) + tag + '</p>';
}

// Gli attributi che lo script legge per filtrare: data-canale sempre (come prima di #80), curriculum e gruppo
// solo se il corso li fa scegliere; più valori separati da «|».
function attributiFiltro(ev, attivi) {
  return FILTRI.filter((f) => (f.chiave === 'canale' || attivi[f.chiave]) && f.diRiga(ev).length)
    .map((f) => ' data-' + f.chiave + '="' + esc(f.diRiga(ev).join('|')) + '"').join('');
}

// Sul telefono l'ora sta a sinistra (inizio sopra, fine sotto); nella colonna stretta del computer sopra
// il nome, «8:30–11:00» su una riga. La lezione in corso la segna lo script (classe `adesso`).
function riga(ev, attivi) {
  const nome = ev.annullato ? '<s>' + esc(ev.nome) + '</s>' : esc(ev.nome);
  return [
    '<li class="lezione grid grid-cols-[4.25rem_minmax(0,1fr)] gap-3 border-t border-filetto py-3 lg:grid-cols-1 lg:gap-1"' + attributiFiltro(ev, attivi) + '>',
    '  <p class="ora m-0 leading-tight font-extrabold tabular-nums"><time datetime="' + esc(ev.inizio) + '">' + S.oraRoma(ev.inizio) + '</time>' +
      '<span class="block font-normal text-ink-2 lg:inline"><span class="max-lg:hidden">–</span><time datetime="' + esc(ev.fine) + '">' + S.oraRoma(ev.fine) + '</time></span></p>',
    '  <div class="grid content-start gap-0.5">',
    '    <p class="m-0 leading-snug font-bold">' + nome + '</p>',
    rigaLuogo(ev, attivi),
    etichette(ev),
    '  </div>',
    '</li>'
  ].filter(Boolean).join('\n');
}

// Un giorno della griglia. Il giorno senza lezioni resta, con la sua frase: nella settimana a colonne un
// buco senza titolo sembrerebbe un errore. La stessa frase, nascosta, c'è anche nei giorni con lezioni:
// la mostra lo script quando il canale scelto li svuota.
function giorno(ymd, lezioni, attivi) {
  const nessuna = '<p class="nessuna m-0 border-t border-filetto py-3 text-ink-2"' + (lezioni.length ? ' hidden' : '') + '>Nessuna lezione</p>';
  return [
    '<section class="giorno min-w-0" data-giorno="' + ymd + '">',
    '  <h4 class="m-0 pb-2 text-lg leading-tight font-extrabold">' + S.etichettaGiorno(ymd) + '</h4>',
    lezioni.length ? '  <ol class="m-0 list-none p-0">\n' + lezioni.map((ev) => riga(ev, attivi)).join('\n') + '\n  </ol>' : '',
    '  ' + nessuna,
    '</section>'
  ].filter(Boolean).join('\n');
}

// I giorni di una settimana: da lunedì a venerdì sempre, il sabato (e oltre) solo se c'è lezione.
function giorniDi(s) {
  const venerdi = S.piuGiorni(s.lunedi, 4);
  const extra = s.giorni.map((g) => g.giorno).filter((g) => g > venerdi);
  return [0, 1, 2, 3, 4].map((i) => S.piuGiorni(s.lunedi, i)).concat(extra);
}

function lezioniDel(s, ymd) {
  const g = s.giorni.find((x) => x.giorno === ymd);
  return g ? g.lezioni : [];
}

function fineSettimana(s) {
  const giorni = giorniDi(s);
  return giorni[giorni.length - 1];
}

// Il titolo della settimana serve a chi legge senza JavaScript (tutte una sotto l'altra) e ai lettori di
// schermo; con JavaScript lo dicono già i pulsanti della settimana e la striscia dei giorni.
function settimana(s, attivi, prima) {
  const giorni = giorniDi(s);
  return [
    '<section class="settimana' + (prima ? '' : ' mt-12 [.js_&]:mt-0') + '" data-lunedi="' + s.lunedi + '">',
    '  <h3 class="m-0 mb-4 text-xl font-bold [.js_&]:sr-only">Settimana ' + S.dalAl(s.lunedi, fineSettimana(s)) + '</h3>',
    '  <div class="grid gap-x-5 gap-y-8 ' + (giorni.length > 5 ? 'lg:grid-cols-6' : 'lg:grid-cols-5') + '">',
    giorni.map((ymd) => giorno(ymd, lezioniDel(s, ymd), attivi)).join('\n'),
    '  </div>',
    '</section>'
  ].join('\n');
}

// La striscia dei giorni (solo telefono e solo con JavaScript): tutti i giorni delle settimane mostrate,
// una piccola pausa tra una settimana e l'altra. Scorre di lato dentro la sua riga, mai la pagina. Lo stile
// dei pulsanti sta in site/src/pagina.css (.scelta-giorno): sono trenta per pagina, le classi ripetute pesavano.
function pulsanteGiorno(ymd, vuoto) {
  return '<button type="button" data-scegli-giorno="' + ymd + '" aria-pressed="false"' + (vuoto ? ' data-vuoto="true"' : '') +
    ' class="scelta-giorno">' +
    '<span class="text-sm">' + S.giornoBreve(ymd) + '</span><span class="numero">' + S.numeroGiorno(ymd) + '</span>' +
    '<span class="sr-only"> ' + S.dataLunga(ymd) + '</span></button>';
}

function strisciaGiorni(g, anno) {
  const settimane = g.settimane.map((s) => '<div class="flex gap-1">' + giorniDi(s).map((ymd) => pulsanteGiorno(ymd, !lezioniDel(s, ymd).length)).join('') + '</div>');
  return '<nav aria-label="Giorni, ' + nomeAnno(anno) + '" class="giorni relative mb-5 hidden gap-3 overflow-x-auto [.js_&]:flex lg:[.js_&]:hidden">' + settimane.join('') + '</nav>';
}

function sezioneAnno(g, attivi, soloUno) {
  const id = 'anno-' + (g.anno || 'altro');
  return [
    '<section id="' + id + '" class="anno scroll-mt-4" aria-labelledby="t-' + id + '">',
    '  <h2 id="t-' + id + '" class="' + (soloUno ? 'sr-only' : 'm-0 mt-12 mb-6 font-titolo text-[1.75rem] leading-none tracking-tight uppercase [.js_&]:sr-only') + '">' + nomeAnno(g.anno) + '</h2>',
    strisciaGiorni(g, g.anno),
    g.settimane.map((s, i) => settimana(s, attivi, i === 0)).join('\n'),
    '</section>'
  ].join('\n');
}

// Le schede degli anni: senza JavaScript sono salti alle sezioni (tutte visibili); con JavaScript una
// sola sezione alla volta (script in comune.js). Con un anno solo non servono.
// Sulla scheda le lezioni senza anno sono «Altre», e da quattro schede in su (cicli unici, «Altre») gli anni sono
// «1°»…«5°»; il resto lo legge solo lo schermo. Con i nomi interi a 360 px l'ultima scheda usciva dallo
// schermo: «Altre lezioni» in Farmacia, «5° anno» in Giurisprudenza (#82; scelta di Mario del 02/12: accorciare).
const MAX_SCHEDE_INTERE = 3;

function nomeScheda(anno, corte) {
  if (!anno) return 'Altre<span class="sr-only"> lezioni</span>';
  return corte ? anno + '°<span class="sr-only"> anno</span>' : nomeAnno(anno);
}

function schedeAnni(gruppi) {
  if (gruppi.length < 2) return '';
  const corte = gruppi.length > MAX_SCHEDE_INTERE;
  const voci = gruppi.map((g, i) => '<a href="#anno-' + (g.anno || 'altro') + '"' + (i === 0 ? ' aria-current="true"' : '') +
    ' class="scheda-anno ' + SEGMENTO + ' flex-1 lg:flex-none aria-[current=true]:bg-ink aria-[current=true]:text-bg">' + nomeScheda(g.anno, corte) + '</a>');
  return '<nav aria-label="Anni di corso" class="flex gap-0.5 bg-panel p-0.5">' + voci.join('') + '</nav>';
}

// La settimana sul computer (solo con JavaScript; sul telefono la sceglie la striscia dei giorni). Le
// date nei pulsanti e non «questa/prossima»: la pagina statica di sabato mostra già la settimana dopo.
function pulsantiSettimana(lunedi, settimane) {
  if (settimane < 2) return '';
  const voci = Array.from({ length: settimane }, (_, i) => S.piuGiorni(lunedi, 7 * i)).map((l, i) =>
    '<button type="button" data-scegli-settimana="' + l + '" aria-pressed="' + (i === 0) + '" class="' + SEGMENTO + ' aria-pressed:bg-ink aria-pressed:text-bg">' + S.dalAlBreve(l, S.piuGiorni(l, 4)) + '</button>');
  return '<div role="group" aria-label="Settimana" class="hidden gap-0.5 bg-panel p-0.5 lg:[.js_&]:flex">' + voci.join('') + '</div>';
}

// Fino a tre fasce di cognome (A–K/L–Z, A–E/F–N/O–Z) sono pulsanti, che stanno su una riga anche a 360 px;
// di più (Informatica, Lingue) e curricula e gruppi, coi loro nomi lunghi, un menu a tendina (scelta di
// Mario del 02/12: a 360 px cinque pulsanti andavano a capo con «N–Z» da solo).
const MAX_PULSANTI = 3;

function pulsantiFiltro(f, opzioni) {
  const pulsante = (valore, testo, premuto) => '<button type="button" data-scegli-filtro="' + f.chiave + '" data-valore="' + esc(valore) + '"' +
    ' aria-pressed="' + premuto + '" class="' + SEGMENTO + ' aria-pressed:bg-ink aria-pressed:text-bg">' + esc(testo) + '</button>';
  return [
    '  <span id="' + f.chiave + '-nome" class="text-base">' + f.nome + (f.aiuto ? '<span class="sr-only">' + f.aiuto + '</span>' : '') + '</span>',
    '  <div role="group" aria-labelledby="' + f.chiave + '-nome" class="flex gap-0.5 bg-panel p-0.5">',
    '    ' + pulsante('', 'Tutti', true) + opzioni.map((v) => pulsante(v, f.testo(v), false)).join(''),
    '  </div>'
  ].join('\n');
}

function menuFiltro(f, opzioni) {
  const voce = (valore, testo) => '<option value="' + esc(valore) + '">' + esc(testo) + '</option>';
  return [
    '  <label for="scelta-' + f.chiave + '" class="text-base">' + f.nome + (f.aiuto ? '<span class="sr-only">' + f.aiuto + '</span>' : '') + '</label>',
    '  <select id="scelta-' + f.chiave + '" data-scegli-filtro="' + f.chiave + '" class="min-h-11 min-w-0 flex-1 bg-panel px-3 text-base font-bold text-ink' +
      ' focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ink lg:max-w-[20rem] lg:flex-none">',
    '    ' + voce('', 'Tutti') + opzioni.map((v) => voce(v, f.testo(v))).join(''),
    '  </select>'
  ].join('\n');
}

// Un filtro si sceglie solo con JavaScript (nasconde le righe degli altri): senza, resta nascosto.
function fasciaFiltro(f, eventi) {
  const opzioni = f.opzioni(eventi);
  if (opzioni.length < 2) return '';
  const pulsanti = f.chiave === 'canale' && opzioni.length <= MAX_PULSANTI;
  return [
    '<div id="' + f.chiave + '" data-filtro="' + f.chiave + '" hidden class="flex items-center justify-between gap-3">',
    pulsanti ? pulsantiFiltro(f, opzioni) : menuFiltro(f, opzioni),
    '</div>'
  ].join('\n');
}

/** Le fasce dei filtri del corso, una sotto l'altra; '' se il corso non si divide. */
function fasce(eventi) {
  const html = FILTRI.map((f) => fasciaFiltro(f, eventi)).filter(Boolean);
  return html.length ? '<div class="grid gap-2">\n' + html.join('\n') + '\n</div>' : '';
}

// Un anno senza nessuna lezione nelle settimane mostrate non merita una scheda.
function conLezioni(gruppo) {
  return gruppo.settimane.some((s) => s.giorni.length);
}

/** «dal 26 ottobre al 6 novembre 2026»: dal primo lunedì al venerdì dell'ultima settimana. */
function periodoDi(lunedi, settimane) {
  return S.dalAl(lunedi, S.piuGiorni(S.piuGiorni(lunedi, 7 * (settimane - 1)), 4));
}

/** Tutto ciò che cambia con le lezioni: le lezioni normalizzate (core.normalizePublicResponse) da `lunedi`
 *  per `settimane` settimane → { html, schede, settimane, fascia, periodo, canali, vuota }. `html` = le
 *  sezioni degli anni (o il testo «nessuna lezione»), `schede` = la barra degli anni, `settimane` = i
 *  pulsanti della settimana, `fascia` = le scelte di canale, curriculum e gruppo. */
function agenda(eventi, lunedi, settimane) {
  const gruppi = S.raggruppa(eventi, lunedi, settimane).filter(conLezioni);
  const canali = S.canali(eventi);
  const attivi = filtriAttivi(eventi);
  const periodo = periodoDi(lunedi, settimane);
  const html = gruppi.length
    ? gruppi.map((g) => sezioneAnno(g, attivi, gruppi.length === 1)).join('\n')
    : '<p class="mt-10 mb-0 text-lg">Nessuna lezione pubblicata ' + periodo + '. Di solito succede tra un semestre e l\'altro.</p>';
  return {
    html,
    schede: schedeAnni(gruppi),
    settimane: gruppi.length ? pulsantiSettimana(lunedi, settimane) : '',
    fascia: fasce(eventi),
    periodo,
    canali,
    vuota: !gruppi.length
  };
}

/** Impronta breve (djb2) di ciò che la pagina mostra: la pagina statica ne porta una, il browser la
 *  confronta con quella delle lezioni appena scaricate. Si confronta questa e non l'HTML perché
 *  `innerHTML` rilegge il markup a modo suo (virgolette, attributi) e non sarebbe mai uguale. */
function impronta(r) {
  const testo = [r.html, r.schede, r.settimane, r.fascia, r.periodo].join('\u0001');
  let h = 5381;
  for (const c of testo) h = (Math.imul(h, 33) + c.codePointAt(0)) | 0;
  return (h >>> 0).toString(36);
}

return { esc, nomeAnno, luogo, etichette, rigaLuogo, riga, giorno, settimana, strisciaGiorni, sezioneAnno, schedeAnni, pulsantiSettimana, filtriAttivi, fasce, agenda, impronta };
});

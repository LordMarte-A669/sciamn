/* Sciamn — atenei e aggiornamenti: un'unica build, il corso si sceglie nell'app.
   Gira in Node (require) e nel browser (script caricato prima di core.js). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.UniPlannerConfig = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // L'elenco dei corsi non è qui ma in catalogo.js, generato da scripts/catalogo.js (docs/dati.md).
  // Qui solo gli atenei: tutti usano Cineca UP, cambiano host e clienteId (che il frontend UP
  // ricava da /api/Clienti/cercaPerDominio?dominio=<host>).
  return {
    atenei: {
      uniba: { nome: 'UniBA', nomeLungo: 'Università degli Studi di Bari Aldo Moro', host: 'uniba.prod.up.cineca.it', hostPubblico: 'uniba-public.prod.up.cineca.it', clienteId: '62d6582fec51ea2b84fbe79c' },
      // Ingegneria (informatica, gestionale…) a Bari è del Politecnico, non di UniBA
      poliba: { nome: 'Poliba', nomeLungo: 'Politecnico di Bari', host: 'poliba.prod.up.cineca.it', clienteId: '5a841031b15b88201b28c8d5' }
    },
    // Chiavi dei corsi delle versioni fino alla 1.2.x (registro scritto a mano) → chiave del catalogo.
    // Chi aveva scelto ITPS o Informatica resta lì senza accorgersi di niente.
    alias: {
      itps: 'uniba:7749',
      informatica: 'uniba:7746',
      // fino alla 1.3 Economia e management 2° anno aveva un calendario per indirizzo; dalla nuova API
      // è un corso solo, con il filtro "Indirizzo" già impostato (aliasIndirizzo)
      'uniba:8055::2:map': 'uniba:8055::2',
      'uniba:8055::2:marketing': 'uniba:8055::2',
      'uniba:8055::2:mso': 'uniba:8055::2'
    },
    // indirizzo da preselezionare per chi aveva uno di quei calendari (stessa grafia di core.indirizziDa)
    aliasIndirizzo: {
      'uniba:8055::2:map': 'Management delle amministrazioni pubbliche',
      'uniba:8055::2:marketing': 'Marketing',
      'uniba:8055::2:mso': 'Mercati, strategie e organizzazione'
    },
    // Installazioni di prima della scelta del corso in app usavano la build ITPS.
    corsoStorico: 'uniba:7749',
    // Aggiornamenti OTA del www (docs/release.md). Il repo è pubblico e contiene solo bundle
    // firmati: l'URL fisso qui sotto è una difesa in più, la garanzia vera è la firma.
    // Solo indirizzi sciamn.mountrose.it (docs/decisioni.md › «Indirizzi solo su sciamn.mountrose.it»): /scarica/ è
    // un redirect 302 di Cloudflare verso le Releases, così cambiare dove stanno i file non chiede una release.
    // Il manifest si legge con CapacitorHttp (update.js), che segue i redirect e non ha il CORS.
    aggiornamenti: {
      // = releases/latest: lo leggono tutte le APK fino alla 1.3.x, e continua a ricevere ogni manifest
      manifest: 'https://sciamn.mountrose.it/scarica/ultima/manifest.json',
      // release fissa `ota` (guida 5.5 e 5.11): la leggono le APK da `otaDa` in poi, con ripiego su latest finché
      // lì il manifest non c'è; una release nativa ci arriva solo quando Play è al 100% (docs/release.md)
      manifestOta: 'https://sciamn.mountrose.it/scarica/ota/manifest.json',
      otaDa: '1.4.0',
      // Da dove possono venire bundle e APK citati nel manifest. `scripts/release/manifest.js` scrive il primo;
      // GitHub serve per i manifest pubblicati fino alla 1.6.0 e si toglie una release dopo (#158).
      prefissiBundle: ['https://sciamn.mountrose.it/scarica/', 'https://github.com/LordMarte-A669/sciamn/releases/download/'],
      // ultima APK pubblicata (la stessa della pagina di download)
      apk: 'https://sciamn.mountrose.it/scarica/apk'
    },
    // segnalazioni dall'app (docs/feedback.md): URL pubblico del Worker, nessun segreto.
    // Vuoto = funzione nascosta (prima del deploy).
    feedback: {
      url: 'https://sciamn.mountrose.it/api/v1/feedback',
      mail: 'segnalazioni@mountrose.it'
    },
    // Build pubblica: nel repo resta false, lo accende la CI (scripts/release/segno.js). Senza, l'app non manda né il
    // conteggio né gli errori: emulatore e build di prova non finiscono nei numeri degli utenti (#159).
    pubblica: false,
    // informativa privacy pubblica, pubblicata con la pagina di download
    privacy: 'https://sciamn.mountrose.it/privacy.html'
  };
});

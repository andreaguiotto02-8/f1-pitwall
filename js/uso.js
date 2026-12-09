/* uso.js v1 - misura minima e anonima dell'uso di un'app (d03).
   Nessun contenuto: solo nomi di schermate/tasti/azioni scelti dall'app (lista fissa), mai testi, importi, nomi, foto.
   Tutto resta sul telefono (localStorage); una volta al giorno i TOTALI del giorno prima vanno a Centrale
   con la stessa funzione che l'app usa gia per le risposte (cartella privata uso/<app>-<data>.json). */
(function (g) {
  'use strict';
  var K = 'uso_v1', MAX_NOMI = 60, cfg = null, d = null, tAperta = 0, schermata = '', tocchi = 0;
  var oggi = function () { var t = new Date(); return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2); };
  var pulisci = function (n) { return String(n || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24); }; // solo nomi brevi, niente frasi
  var carica = function () { try { d = JSON.parse(localStorage.getItem(K)) || {}; } catch (e) { d = {}; } d.g = d.g || {}; };
  var salva = function () { try { localStorage.setItem(K, JSON.stringify(d)); } catch (e) {} };
  var giorno = function () { var o = oggi(); return d.g[o] || (d.g[o] = { s: {}, t: {}, ms: {}, ok: {}, ko: {}, err: {}, tocchi: {}, n: 0 }); };
  var inc = function (o, n, v) { n = pulisci(n); if (!n) return; if (!(n in o) && Object.keys(o).length >= MAX_NOMI) return; o[n] = (o[n] || 0) + (v || 1); };
  function chiudiSchermata() { if (schermata && tAperta) { inc(giorno().ms, schermata, Math.min(Date.now() - tAperta, 600000)); } tAperta = 0; }
  var U = {
    /* cfg: {app:'centrale', versione:'1.23.0', invia:function(percorso, oggettoJson){...}}  */
    init: function (c) { try { cfg = c; carica(); U.invia(); } catch (e) {} },
    schermata: function (nome) { try { chiudiSchermata(); schermata = pulisci(nome); tAperta = Date.now(); tocchi = 0; inc(giorno().s, schermata); salva(); } catch (e) {} },
    tasto: function (nome) { try { tocchi++; inc(giorno().t, nome); } catch (e) {} },
    /* azione principale: inizia al primo tocco, finisce con ok o ko; registra quanti tocchi sono serviti */
    inizia: function (azione) { try { U._a = pulisci(azione); U._ta = tocchi; } catch (e) {} },
    ok: function (azione) { try { var a = pulisci(azione); inc(giorno().ok, a); var o = giorno().tocchi; o[a] = o[a] || [0, 0]; o[a][0] += Math.max(1, tocchi - (U._ta || 0)); o[a][1]++; salva(); } catch (e) {} },
    abbandono: function (azione) { try { inc(giorno().ko, azione); salva(); } catch (e) {} },
    errore: function (tipo) { try { inc(giorno().err, tipo); salva(); } catch (e) {} }, // solo un nome breve tipo "rete" o "chiave", mai il messaggio
    /* manda i giorni PASSATI (non oggi) e poi li cancella dal telefono */
    invia: function () {
      try {
        if (!cfg || !cfg.invia) return; chiudiSchermata(); var o = oggi(); salva();
        Object.keys(d.g).filter(function (x) { return x < o; }).forEach(function (x) {
          var r = { app: cfg.app, v: cfg.versione, giorno: x, dati: d.g[x] };
          Promise.resolve(cfg.invia('uso/' + cfg.app + '-' + x + '.json', r)).then(function () { delete d.g[x]; salva(); }, function () {});
        });
      } catch (e) {}
    }
  };
  g.addEventListener && g.addEventListener('pagehide', function () { try { chiudiSchermata(); salva(); } catch (e) {} });
  g.Uso = U;
})(typeof window !== 'undefined' ? window : this);

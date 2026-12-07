/*
 * Avvio: sceglie la fonte dati, la schermata (PROVE / QUALI / GARA) e collega i comandi.
 *  - DEMO: dati inventati, nessuna rete (predefinita).
 *  - DIFFERITA: sessioni vere gia' finite, dati gratuiti OpenF1 scaricati dal browser (js/differita.js).
 *  - MultiViewer (diretta): parte SOLO se in config sono accesi ENTRAMBI gli interruttori (fonte e attivo)
 *    e se il file della fonte e' presente (nella versione pubblicata non c'e').
 */
(function () {
  'use strict';
  const config = window.PITWALL_CONFIG;
  const ui = window.PitwallUI;
  const diff = window.PitwallDifferita;
  const tele = window.PitwallTelemetria;
  const parametri = new URLSearchParams(location.search);
  const VISTE = ['prove', 'qualifiche', 'gara'];
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const vistaSalvata = localStorage.getItem('pitwall.vista');
  const vistaIniziale = VISTE.includes(parametri.get('vista')) ? parametri.get('vista')
    : VISTE.includes(vistaSalvata) ? vistaSalvata : 'gara';

  // ?preferito=SIGLA nell'indirizzo sceglie il pilota preferito (comodo per i collegamenti)
  const pref = (parametri.get('preferito') || '').toUpperCase();
  if (/^[A-Z0-9]{2,4}$/.test(pref)) { ui.preferito = pref; localStorage.setItem('pitwall.preferito', pref); }

  let fonte = null;
  let ultimoTipoLive = null;
  let trascina = false;

  ui.inizia({
    alCambioVista(vista, aMano) {
      if (aMano && !ui.bloccaVista) localStorage.setItem('pitwall.vista', vista);
      // in demo ogni schermata ha la sua simulazione
      if (fonte && fonte.nome === 'demo') fonte.cambiaSessione(vista);
    }
  });

  // ---------- comandi di velocita' (demo e differita) ----------
  function disegnaComandi(velocita) {
    $('#comandi-demo').innerHTML =
      velocita.map((v) => `<button type="button" data-velocita="${v}">${v}×</button>`).join('') +
      '<button type="button" id="pausa" aria-label="Pausa" title="Pausa">❚❚</button><button type="button" id="ricomincia" aria-label="Ricomincia" title="Ricomincia">↺</button>';
  }
  $('#comandi-demo').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !fonte || !fonte.impostaVelocita) return;
    if (b.dataset.velocita) fonte.impostaVelocita(Number(b.dataset.velocita));
    if (b.id === 'pausa') fonte.pausa(!fonte.inPausa);
    if (b.id === 'ricomincia') { fonte.ricomincia(); ui.posizioniPrima = {}; ui.cambiPosizione = {}; }
    fonte.notifica();
  });

  // ---------- barra della sorgente ----------
  function barra(testo, differita) {
    $('#barra-diff-testo').textContent = testo;
    $('#torna-demo').hidden = !differita;
    $('#apri-scelta').textContent = differita ? '▶ Cambia sessione' : '▶ Sessioni vere';
    $('#apri-scelta').hidden = !(config.differita && config.differita.attiva && diff);
  }

  // ---------- demo ----------
  function avviaDemo() {
    if (fonte && fonte.ferma) fonte.ferma();
    ui.bloccaVista = null;
    document.body.classList.remove('fonte-differita');
    // ?velocita=60 nell'indirizzo per far scorrere la demo piu' in fretta
    const v = Number(parametri.get('velocita'));
    const opzioni = Object.assign({}, config.demo, v > 0 && v <= 120 ? { velocitaIniziale: v } : {}, { sessione: ui.vista || vistaIniziale });
    fonte = new window.FonteDemo(opzioni);
    document.body.classList.add('fonte-demo');
    $('#pannello-demo').hidden = false;
    $('#riga-scorri').hidden = true;
    $('#titolo-comandi').textContent = 'Simulazione';
    disegnaComandi(config.demo.velocitaDisponibili);
    barra('Demo con dati inventati', false);
    ui.posizioniPrima = {}; ui.cambiPosizione = {};
    ui.scegliVista(ui.vista && ui.ultimoStato ? ui.vista : vistaIniziale, false);
    fonte.allAggiornamento((stato) => ui.disegna(stato));
    fonte.avvia();
  }

  // ---------- differita ----------
  const tempoLungo = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(x).padStart(2, '0'); };

  function avviaDifferita(raw, sessione) {
    if (fonte && fonte.ferma) fonte.ferma();
    const f = new window.FonteDifferita(raw, { velocitaIniziale: config.differita.velocitaIniziale });
    fonte = f;
    document.body.classList.remove('fonte-demo');
    document.body.classList.add('fonte-differita');
    $('#pannello-demo').hidden = false;
    $('#riga-scorri').hidden = false;
    $('#titolo-comandi').textContent = 'Replay';
    disegnaComandi(config.differita.velocitaDisponibili);
    ui.bloccaVista = null;
    ui.posizioniPrima = {}; ui.cambiPosizione = {};
    ui.scegliVista(f.modello.tipo, false);
    ui.bloccaVista = f.modello.tipo;
    ui.scegliVista(f.modello.tipo, false);
    barra(`${f.modello.sessione.country_name || ''} ${f.modello.sessione.year || ''} · ${f.modello.nome}`.trim(), true);
    f.allAggiornamento((stato) => {
      ui.disegna(stato);
      if (stato.differita && !trascina) {
        $('#scorri').value = Math.round((stato.differita.t / stato.differita.durata) * 1000);
        $('#scorri-ora').textContent = tempoLungo(stato.differita.t);
        $('#scorri-fine').textContent = tempoLungo(stato.differita.durata);
      }
    });
    f.avvia();
    try { localStorage.setItem('pitwall.differita', String(sessione.session_key)); } catch (e) { /* memoria piena: pazienza */ }
  }
  const slider = $('#scorri');
  slider.addEventListener('input', () => {
    trascina = true;
    if (fonte && fonte.vaiA) { fonte.vaiA((Number(slider.value) / 1000) * fonte.durata); $('#scorri-ora').textContent = tempoLungo(fonte.t); fonte.notifica(); }
  });
  slider.addEventListener('change', () => { trascina = false; });

  $('#torna-demo').addEventListener('click', () => {
    localStorage.removeItem('pitwall.differita');
    avviaDemo();
  });

  // ---------- scelta della sessione ----------
  const scelta = $('#scelta');
  let anno = null;
  let inMemoria = new Set();
  let caricamento = false;

  const nomeMese = (iso) => new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
  function stato(testo, errore) {
    const x = $('#scelta-stato');
    x.textContent = testo || '';
    x.className = 'scelta-stato' + (errore ? ' errore' : '');
  }
  async function riempiAnni() {
    const sel = $('#scelta-anno');
    const adesso = new Date().getFullYear();
    sel.innerHTML = '';
    for (let a = adesso; a >= 2023; a--) sel.insertAdjacentHTML('beforeend', `<option value="${a}">${a}</option>`);
    sel.value = String(anno);
  }
  async function mostraWeekend(a) {
    anno = a;
    $('#scelta-lista').innerHTML = '';
    stato('Cerco le sessioni del ' + a + '…');
    try {
      inMemoria = await diff.inMemoria();
      const lista = await diff.weekend(a);
      if (!lista.length && a === new Date().getFullYear() && a > 2023) { anno = a - 1; $('#scelta-anno').value = String(anno); return mostraWeekend(anno); }
      stato(lista.length ? '' : 'Nessuna sessione finita per il ' + a + '.');
      $('#scelta-lista').innerHTML = lista.map((w, i) => `
        <div class="weekend">
          <h3>${esc(w.titolo)} <small>${esc(nomeMese(w.data))}</small></h3>
          <div class="sessioni">${w.sessioni.map((s, j) => `<button type="button" class="sess-${esc(s.tipo)}" data-w="${i}" data-s="${j}">${esc(s.nome)}${inMemoria.has(s.chiave) ? ' ✓' : ''}</button>`).join('')}</div>
        </div>`).join('');
      $('#scelta-lista').weekend = lista;
    } catch (e) {
      stato((e && e.message ? e.message : e) + ' Le sessioni già scaricate (✓) funzionano lo stesso.', true);
      mostraScaricate();
    }
  }
  async function mostraScaricate() {
    const chiavi = Array.from(await diff.inMemoria());
    if (!chiavi.length) return;
    const righe = [];
    for (const k of chiavi) { const raw = await diff.dallaMemoria(k); if (raw && raw.sessione) righe.push(raw.sessione); }
    $('#scelta-lista').innerHTML = '<div class="weekend"><h3>Già scaricate sul telefono</h3><div class="sessioni">' +
      righe.map((s) => `<button type="button" data-k="${s.session_key}">${esc(s.country_name)} ${esc(s.year)} · ${esc(diff.nomeSessione(s))} ✓</button>`).join('') + '</div></div>';
  }
  async function caricaESuona(sessioneGrezza) {
    if (caricamento) return;
    caricamento = true;
    stato('Preparo la sessione…');
    $('#scelta-lista').classList.add('occupata');
    try {
      const raw = await diff.carica(sessioneGrezza, (fatti, totale, testo) => stato(`Scarico i dati veri… ${testo} (${Math.round((fatti / totale) * 100)}%)`));
      avviaDifferita(raw, sessioneGrezza);
      chiudiScelta();
    } catch (e) {
      stato('Non è andata: ' + (e && e.message ? e.message : e), true);
    } finally {
      caricamento = false;
      $('#scelta-lista').classList.remove('occupata');
    }
  }
  // la stessa finestra serve al replay e alla telemetria: con "usa" la sessione scelta va a chi l'ha chiesta
  let usaScelta = null;
  const NOTA_REPLAY = $('#scelta-nota').textContent;
  function apriScelta(usa) {
    usaScelta = typeof usa === 'function' ? usa : null;
    $('#scelta-nota').textContent = usaScelta ? 'Scegli un weekend e una sessione già finita da analizzare.' : NOTA_REPLAY;
    stato('');
    scelta.hidden = false;
    if (anno === null) { anno = new Date().getFullYear(); riempiAnni(); }
    mostraWeekend(anno);
  }
  function chiudiScelta() { if (!caricamento) scelta.hidden = true; }
  $('#apri-scelta').addEventListener('click', () => apriScelta());
  $('#badge-fonte').addEventListener('click', () => { if (config.differita && config.differita.attiva && diff) apriScelta(); });
  $('#scelta-chiudi').addEventListener('click', chiudiScelta);
  scelta.addEventListener('click', (e) => { if (e.target === scelta) chiudiScelta(); });
  $('#scelta-anno').addEventListener('change', (e) => mostraWeekend(Number(e.target.value)));
  $('#scelta-lista').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.k) {
      const raw = await diff.dallaMemoria(b.dataset.k);
      if (raw) { if (usaScelta) usaScelta(raw.sessione); else avviaDifferita(raw, raw.sessione); chiudiScelta(); }
      return;
    }
    const lista = $('#scelta-lista').weekend;
    const s = lista && lista[Number(b.dataset.w)] && lista[Number(b.dataset.w)].sessioni[Number(b.dataset.s)];
    if (!s) return;
    if (usaScelta) { chiudiScelta(); usaScelta(s.grezza); } else caricaESuona(s.grezza);
  });

  // ---------- novita' (si apre da sola una volta per versione: solo le voci di questa versione, max 6) ----------
  async function novita(mostraSeNuova) {
    let lista = [];
    try { const r = await fetch('novita.json?t=' + Date.now(), { cache: 'no-store' }); lista = r.ok ? await r.json() : []; } catch (e) { lista = []; }
    const attuale = lista.find((n) => n.ver === self.PITWALL_VERSIONE);
    const mostrata = attuale || lista[0];
    $('#novita-ver').textContent = mostrata ? 'v' + mostrata.ver : '';
    $('#novita-lista').innerHTML = mostrata ? mostrata.cosa.slice(0, 6).map((c) => `<li>${esc(c)}</li>`).join('') : '<li>Nessuna novità per ora.</li>';
    const vista = localStorage.getItem('pitwall.novita.vista');
    if (!mostraSeNuova || (attuale && vista !== self.PITWALL_VERSIONE)) {
      if (mostraSeNuova && vista === null && !localStorage.getItem('pitwall.vista') && !localStorage.getItem('pitwall.preferito')) { localStorage.setItem('pitwall.novita.vista', self.PITWALL_VERSIONE); return; }
      $('#novita').hidden = false;
      $('#novita-chiudi').focus();
      localStorage.setItem('pitwall.novita.vista', self.PITWALL_VERSIONE);
    }
  }
  const chiudiNovita = () => { $('#novita').hidden = true; };
  $('#apri-novita').addEventListener('click', () => novita(false));
  $('#novita-chiudi').addEventListener('click', chiudiNovita);
  $('#novita').addEventListener('click', (e) => { if (e.target.id === 'novita') chiudiNovita(); });
  // Esc chiude la finestra aperta; Invio chiude la Novita' (come da guida)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { chiudiNovita(); chiudiScelta(); }
    else if (e.key === 'Enter' && !$('#novita').hidden) { e.preventDefault(); chiudiNovita(); }
  });

  // ---------- diretta MultiViewer (spenta) ----------
  function avviaLive() {
    fonte = new window.FonteMultiViewer(config.multiviewer);
    document.body.classList.add('fonte-live');
    $('#pannello-demo').hidden = true;
    ui.scegliVista(vistaIniziale, false);
    fonte.allAggiornamento((stato) => {
      // scelta automatica della schermata quando cambia il tipo di sessione in diretta
      const tipo = stato.sessione && stato.sessione.tipo;
      if (tipo && tipo !== ultimoTipoLive) {
        ultimoTipoLive = tipo;
        if (tipo !== ui.vista) ui.scegliVista(tipo, false);
      }
      ui.disegna(stato);
    });
    if (!fonte.avvia()) { document.body.classList.remove('fonte-live'); avviaDemo(); }
  }

  // ---------- partenza ----------
  const vuoleMultiViewer = config.fonte === 'multiviewer' && config.multiviewer && config.multiviewer.attivo === true;
  if (diff && config.differita) diff.configura(config.differita);
  if (vuoleMultiViewer) {
    // il collegamento a MultiViewer si carica solo se serve (e solo dal ponte di casa)
    const script = document.createElement('script');
    script.src = 'js/fonte-multiviewer.js';
    script.onload = () => (window.FonteMultiViewer ? avviaLive() : avviaDemo());
    script.onerror = avviaDemo;
    document.head.appendChild(script);
  } else {
    avviaDemo();
    // riapre da sola l'ultima sessione vera gia' scaricata (nessuna richiesta di rete); ?sessione=NNNN ne scarica una scelta
    if (diff && config.differita && config.differita.attiva) {
      (async () => {
        const richiesta = /^\d+$/.test(parametri.get('sessione') || '') ? parametri.get('sessione') : null;
        const chiave = richiesta || localStorage.getItem('pitwall.differita');
        if (!chiave) return;
        let raw = await diff.dallaMemoria(chiave);
        if (!raw && richiesta) {
          try { const s = await diff.cercaSessione(richiesta); if (s) raw = await diff.carica(s); } catch (e) { barra('Non riesco a scaricare la sessione: ' + (e && e.message ? e.message : e), false); return; }
        }
        if (raw) avviaDifferita(raw, raw.sessione);
      })();
    }
  }
  // ---------- telemetria ----------
  tele.inizia({
    attiva: !!(diff && config.differita && config.differita.attiva),
    scegliSessione: apriScelta,
    sessioneReplay: () => (fonte && fonte.nome === 'differita' ? fonte.modello.sessione : null),
    allaChiusura: () => { if (ui.ultimoStato) ui.disegna(ui.ultimoStato); }
  });
  // ?tele=11432&a=VER&b=NOR-12 apre direttamente il confronto (sigla o sigla-giro)
  if (parametri.has('tele')) {
    const voce = (v) => { const m = /^([A-Z0-9]{2,3})(?:-(\d+))?$/.exec((v || '').toUpperCase()); return m ? { pilota: m[1], giro: m[2] ? Number(m[2]) : 'v' } : null; };
    tele.apri({ chiave: /^\d+$/.test(parametri.get('tele')) ? parametri.get('tele') : null, voluta: [voce(parametri.get('a')), voce(parametri.get('b'))] });
  }

  novita(true);
  if (parametri.get('scegli') === '1' && diff && config.differita && config.differita.attiva) apriScelta();   // collegamento diretto alla scelta della sessione

  // PWA: funziona solo se aperta da http(s), non con doppio clic sul file
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('[Pitwall] service worker:', e));
  }
})();

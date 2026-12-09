/*
 * Avvio e navigazione del Pitwall (modello comune delle app di Otto):
 *  - barra in basso: Home · Gara · Telemetria · Altro; le altre pagine (Novita', Dati, Sessioni vere...) si aprono con la freccia «Indietro»;
 *  - primo avvio: mini-tutorial di 3 schede; «Come funziona» in Altro lo riapre;
 *  - conferma con «Annulla» dopo ogni scelta salvata; Novita' con un pallino su Altro (mai un popup sopra la Home).
 * Fonti dei dati:
 *  - DEMO: dati inventati, nessuna rete (predefinita).
 *  - SESSIONE VERA (differita): sessioni gia' finite, dati gratuiti OpenF1 scaricati dal browser (js/differita.js).
 *  - MultiViewer (diretta): parte SOLO se in config sono accesi ENTRAMBI gli interruttori e se il file della fonte c'e' (nella versione pubblicata non c'e').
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
  const VERSIONE = self.PITWALL_VERSIONE;
  const sicuro = (f) => { try { return f(); } catch (e) { return undefined; } };

  // ---------- misura minima e anonima (d03): solo nomi di schermate e tasti, mai contenuti ----------
  // I contatori restano sul telefono (nessun canale d'invio: l'app e' pubblica e non contiene chiavi); si tengono gli ultimi 30 giorni.
  const uso = (f, ...a) => sicuro(() => window.Uso && window.Uso[f](...a));
  sicuro(() => {
    const d = JSON.parse(localStorage.getItem('uso_v1') || '{}');
    const limite = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    Object.keys(d.g || {}).forEach((g) => { if (g < limite) delete d.g[g]; });
    localStorage.setItem('uso_v1', JSON.stringify(d));
  });
  uso('init', { app: 'f1-pitwall', versione: VERSIONE });
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-uso]');
    if (t) uso('tasto', t.dataset.uso);
  }, true);

  const vistaSalvata = localStorage.getItem('pitwall.vista');
  const vistaIniziale = VISTE.includes(parametri.get('vista')) ? parametri.get('vista')
    : VISTE.includes(vistaSalvata) ? vistaSalvata : 'gara';

  // ?preferito=SIGLA nell'indirizzo sceglie il pilota preferito (comodo per i collegamenti)
  const pref = (parametri.get('preferito') || '').toUpperCase();
  if (/^[A-Z0-9]{2,4}$/.test(pref)) { ui.preferito = pref; localStorage.setItem('pitwall.preferito', pref); }

  let fonte = null;
  let ultimoTipoLive = null;
  let trascina = false;

  // ======================================================================
  //  Conferma con «Annulla» (5 secondi)
  // ======================================================================
  let annulla = null, timerToast = null;
  function conferma(testo, perAnnullare) {
    $('#toast-t').textContent = testo;
    $('#toast-annulla').hidden = !perAnnullare;
    annulla = perAnnullare || null;
    $('#toast').hidden = false;
    clearTimeout(timerToast);
    timerToast = setTimeout(() => { $('#toast').hidden = true; annulla = null; }, 5000);
  }
  $('#toast-annulla').addEventListener('click', () => {
    const f = annulla; annulla = null;
    $('#toast').hidden = true; clearTimeout(timerToast);
    if (f) f();
  });

  // ======================================================================
  //  Navigazione
  // ======================================================================
  const SCHERMATE = ['home', 'gara', 'tele', 'altro', 'nov', 'dati', 'uso', 'scelta'];
  const PRINCIPALI = ['home', 'gara', 'tele', 'altro'];
  let corrente = null, radice = 'home';
  const pila = [];
  let spinte = 0, ignora = 0;        // voci aggiunte alla cronologia del telefono (tasto/gesto «indietro»)
  let richiestaTele = null;
  let confrontoAperto = false;

  const titoloDi = (id) => (id === 'gara' ? ui.NOMI_VISTE[ui.vista] : $('#s-' + id).dataset.titolo);

  function vai(id, opz) {
    opz = opz || {};
    if (!SCHERMATE.includes(id)) return;
    const principale = PRINCIPALI.includes(id);
    if (principale) { azzeraCronologia(); pila.length = 0; radice = id; }
    else if (corrente && corrente !== id && !opz.senzaPila) { pila.push(corrente); history.pushState({ pw: 1 }, ''); spinte++; }

    const prima = corrente;
    if (prima === 'tele' && id !== 'tele') { tele.chiudi(); if (confrontoAperto && $('#tl-risultato').hidden) uso('abbandono', 'confronta-giri'); confrontoAperto = false; }
    if (prima === 'gara' && id !== 'gara') { ui.mostra(false); $('#nota-blocco').hidden = true; }
    if (prima === 'scelta' && id !== 'scelta' && sceltaInCorso) { sceltaInCorso = false; uso('abbandono', 'scegli-sessione'); }
    corrente = id;

    document.body.dataset.schermata = id;
    SCHERMATE.forEach((s) => { $('#s-' + s).hidden = s !== id; });
    document.querySelectorAll('#barra .tab').forEach((t) => {
      if (t.dataset.v === radice) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
    });
    $('#indietro').hidden = principale;
    $('#titolo').textContent = titoloDi(id);
    $('#foglio-comandi').hidden = true;
    window.scrollTo(0, 0);
    uso('schermata', id);

    if (id === 'gara') { mostraSotto(sottoAttuale); ui.mostra(true); }
    else if (id === 'tele') {
      if ($('#tl-risultato').hidden) { uso('inizia', 'confronta-giri'); confrontoAperto = true; }
      const r = richiestaTele; richiestaTele = null;
      tele.apri(r);
    } else if (id === 'altro') aggiornaAltro();
    else if (id === 'nov') mostraNovita();
    else if (id === 'dati') aggiornaDati();
    if (prima !== id && (id === 'scelta' || id === 'dati' || id === 'altro')) aggiornaFonte();
  }

  function indietro() {
    if (corrente === 'scelta' && caricamento) { conferma('Sto ancora scaricando: aspetta un momento.'); return; }
    const prev = pila.pop() || 'altro';
    if (spinte > 0) { spinte--; ignora++; history.back(); }
    vai(prev, { senzaPila: true });
  }
  function azzeraCronologia() {
    if (spinte > 0) { ignora++; history.go(-spinte); spinte = 0; }
  }
  window.addEventListener('popstate', () => {
    if (ignora > 0) { ignora--; return; }
    if (spinte > 0) { spinte--; vai(pila.pop() || 'altro', { senzaPila: true }); }
  });

  $('#indietro').addEventListener('click', indietro);
  $('#aiuto').addEventListener('click', () => tutorial(0));
  document.querySelectorAll('#barra .tab').forEach((t) => t.addEventListener('click', () => vai(t.dataset.v)));
  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-vai]');
    if (g) { if (g.dataset.vai === 'come') tutorial(0); else vai(g.dataset.vai); return; }
    const s = e.target.closest('[data-sessione]');
    if (s) { vai('gara'); ui.scegliVista(s.dataset.sessione, true); }
  });
  $('#apri-gara').addEventListener('click', () => {
    uso('inizia', 'apri-gara');
    vai('gara');
    if (!ui.bloccaVista) ui.scegliVista('gara', true);
    uso('ok', 'apri-gara');
  });

  // ---------- Gara: Classifica · Messaggi · Record ----------
  let sottoAttuale = 'classifica';
  function mostraSotto(nome) {
    sottoAttuale = nome;
    ['classifica', 'messaggi', 'record'].forEach((n) => { $('#p-' + n).hidden = n !== nome; });
    document.querySelectorAll('#sotto-sel button').forEach((b) => {
      const si = b.dataset.sotto === nome;
      b.classList.toggle('attivo', si);
      b.setAttribute('aria-pressed', si ? 'true' : 'false');
    });
  }
  $('#sotto-sel').addEventListener('click', (e) => { const b = e.target.closest('button[data-sotto]'); if (b) mostraSotto(b.dataset.sotto); });
  $('#messaggi-torna').addEventListener('click', () => mostraSotto('classifica'));

  const nomePilota = (sigla) => {
    const p = ui.ultimoStato && ui.ultimoStato.piloti.find((x) => x.sigla === sigla);
    return p ? (String(p.nome || '').split(' ').slice(1).join(' ') || p.nome) : sigla;
  };

  ui.inizia({
    alCambioVista(vista, aMano) {
      if (aMano && !ui.bloccaVista) localStorage.setItem('pitwall.vista', vista);
      if (corrente === 'gara') $('#titolo').textContent = titoloDi('gara');
      // in demo ogni sessione ha la sua simulazione
      if (fonte && fonte.nome === 'demo') fonte.cambiaSessione(vista);
    },
    alBlocco() {
      // una sola nota alla volta: la conferma lascia il posto alla spiegazione
      $('#toast').hidden = true; annulla = null; clearTimeout(timerToast);
      $('#nota-blocco').hidden = false;
    },
    alPreferito(prima, dopo) {
      conferma(dopo ? `Segui ${nomePilota(dopo)}` : 'Non segui più nessuno', () => ui.ripristinaPreferito(prima));
    }
  });

  // ======================================================================
  //  Velocita', pausa, ricomincia: in un foglio che si apre dal tasto «Velocita'»
  // ======================================================================
  function disegnaComandi(velocita) {
    $('#comandi-demo').innerHTML =
      velocita.map((v) => `<button type="button" data-velocita="${v}">${v}×</button>`).join('') +
      '<button type="button" id="pausa">❚❚ Pausa</button><button type="button" id="ricomincia">↺ Ricomincia</button>';
  }
  $('#comandi-demo').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !fonte || !fonte.impostaVelocita) return;
    if (b.dataset.velocita) fonte.impostaVelocita(Number(b.dataset.velocita));
    if (b.id === 'pausa') fonte.pausa(!fonte.inPausa);
    if (b.id === 'ricomincia') { fonte.ricomincia(); ui.posizioniPrima = {}; ui.cambiPosizione = {}; }
    fonte.notifica();
  });
  const chiudiComandi = () => { $('#foglio-comandi').hidden = true; };
  $('#apri-comandi').addEventListener('click', () => { $('#foglio-comandi').hidden = false; });
  $('#comandi-chiudi').addEventListener('click', chiudiComandi);
  $('#foglio-comandi').addEventListener('click', (e) => { if (e.target.id === 'foglio-comandi') chiudiComandi(); });

  // ======================================================================
  //  Da dove vengono i dati (testi in Home, Altro, Dati)
  // ======================================================================
  function nomeSessioneVera() {
    if (!fonte || fonte.nome !== 'differita') return '';
    const m = fonte.modello;
    return `${m.sessione.country_name || ''} ${m.sessione.year || ''} · ${m.nome}`.trim();
  }
  function aggiornaFonte() {
    const vera = fonte && fonte.nome === 'differita';
    const live = fonte && fonte.nome === 'multiviewer';
    $('#altro-dati-ora').textContent = live ? 'In diretta' : vera ? 'Sessione vera' : 'Demo';
    $('#dati-ora').textContent = live ? 'Ora vedi la diretta.' : vera ? 'Ora vedi: ' + nomeSessioneVera() + '.' : 'Ora vedi la demo con dati inventati.';
    $('#dati-demo-v').textContent = !vera && !live ? '✓ in uso' : '';
    $('#dati-vere-v').textContent = vera ? '✓ in uso' : (localStorage.getItem('pitwall.differita') ? 'riapri l’ultima' : '›');
    $('#dati-demo').classList.toggle('attiva', !vera && !live);
    $('#dati-vere').classList.toggle('attiva', !!vera);
  }
  function aggiornaDati() { aggiornaFonte(); }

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
    $('#riga-scorri').hidden = true;
    $('#titolo-comandi').textContent = 'Velocità';
    disegnaComandi(config.demo.velocitaDisponibili);
    ui.posizioniPrima = {}; ui.cambiPosizione = {};
    ui.scegliVista(ui.vista && ui.ultimoStato ? ui.vista : vistaIniziale, false);
    fonte.allAggiornamento((stato) => ui.disegna(stato));
    fonte.avvia();
    aggiornaFonte();
  }

  // ---------- sessione vera (differita) ----------
  const tempoLungo = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(x).padStart(2, '0'); };

  function avviaDifferita(raw, sessione) {
    if (fonte && fonte.ferma) fonte.ferma();
    const f = new window.FonteDifferita(raw, { velocitaIniziale: config.differita.velocitaIniziale });
    fonte = f;
    document.body.classList.remove('fonte-demo');
    document.body.classList.add('fonte-differita');
    $('#riga-scorri').hidden = false;
    $('#titolo-comandi').textContent = 'Velocità e posizione';
    disegnaComandi(config.differita.velocitaDisponibili);
    ui.bloccaVista = null;
    ui.posizioniPrima = {}; ui.cambiPosizione = {};
    ui.scegliVista(f.modello.tipo, false);
    ui.bloccaVista = f.modello.tipo;
    ui.scegliVista(f.modello.tipo, false);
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
    aggiornaFonte();
  }
  const slider = $('#scorri');
  slider.addEventListener('input', () => {
    trascina = true;
    if (fonte && fonte.vaiA) { fonte.vaiA((Number(slider.value) / 1000) * fonte.durata); $('#scorri-ora').textContent = tempoLungo(fonte.t); fonte.notifica(); }
  });
  slider.addEventListener('change', () => { trascina = false; });

  // riapre dalla memoria una sessione gia' scaricata (per «Annulla» e per «riapri l'ultima»)
  async function riapriDallaMemoria(chiave) {
    const raw = chiave && diff ? await diff.dallaMemoria(chiave) : null;
    if (raw) avviaDifferita(raw, raw.sessione); else tornaDemo(false);
  }
  function tornaDemo(conAnnulla) {
    const prima = localStorage.getItem('pitwall.differita');
    localStorage.removeItem('pitwall.differita');
    avviaDemo();
    if (conAnnulla) conferma('Ora vedi la demo', prima ? () => riapriDallaMemoria(prima) : null);
  }
  $('#dati-demo').addEventListener('click', () => { if (fonte && fonte.nome === 'differita') tornaDemo(true); else conferma('La demo è già attiva'); });
  $('#dati-vere').addEventListener('click', async () => {
    if (fonte && fonte.nome === 'differita') { conferma('Questa sessione è già attiva'); return; }
    const k = localStorage.getItem('pitwall.differita');
    if (k) { await riapriDallaMemoria(k); aggiornaDati(); conferma('Sessione vera riaperta', () => { tornaDemo(false); aggiornaDati(); }); }
    else apriScelta();
  });
  $('#dati-scegli').addEventListener('click', () => apriScelta());
  $('#vuoto-demo').addEventListener('click', () => tornaDemo(true));
  $('#vuoto-vere').addEventListener('click', () => apriScelta());
  $('#blocco-scegli').addEventListener('click', () => apriScelta());
  $('#tessera-vere').addEventListener('click', () => apriScelta());

  // ======================================================================
  //  Sessioni vere: scelta di un weekend e di una sessione (schermata con «Indietro»)
  // ======================================================================
  let anno = null;
  let inMemoria = new Set();
  let caricamento = false;
  let sceltaInCorso = false;
  let azioneStato = null;

  const nomeMese = (iso) => new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
  function stato(testo, errore, azione) {
    const x = $('#scelta-stato');
    x.textContent = testo || '';
    x.className = 'scelta-stato' + (errore ? ' errore' : '');
    azioneStato = azione || null;
    $('#scelta-riprova').hidden = !azione;
    if (azione) $('#scelta-riprova').textContent = azione.testo;
  }
  $('#scelta-riprova').addEventListener('click', () => { if (azioneStato) azioneStato.fn(); });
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
      if (lista.length) stato('');
      else if (a > 2023) stato('Nessuna sessione finita per il ' + a + '.', false, { testo: 'Guarda il ' + (a - 1), fn: () => { $('#scelta-anno').value = String(a - 1); mostraWeekend(a - 1); } });
      else stato('Nessuna sessione finita per il ' + a + '. Controlla la rete e riprova.', true, { testo: 'Riprova', fn: () => mostraWeekend(a) });
      $('#scelta-lista').innerHTML = lista.map((w, i) => `
        <div class="weekend">
          <h3>${esc(w.titolo)} <small>${esc(nomeMese(w.data))}</small></h3>
          <div class="sessioni">${w.sessioni.map((s, j) => `<button type="button" class="sess-${esc(s.tipo)}" data-w="${i}" data-s="${j}">${esc(s.nome)}${inMemoria.has(s.chiave) ? ' ✓' : ''}</button>`).join('')}</div>
        </div>`).join('');
      $('#scelta-lista').weekend = lista;
    } catch (e) {
      uso('errore', 'rete');
      stato((e && e.message ? e.message : String(e)) + ' Le sessioni già scaricate (✓) funzionano lo stesso.', true, { testo: 'Riprova', fn: () => mostraWeekend(a) });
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
  // dopo una scelta riuscita: si va alla classifica e si puo' tornare indietro con «Annulla»
  function sessionePronta(precedente) {
    sceltaInCorso = false;
    uso('ok', 'scegli-sessione');
    vai('gara');
    conferma('Sessione pronta: ' + nomeSessioneVera(), () => { if (precedente) riapriDallaMemoria(precedente); else tornaDemo(false); });
  }
  async function caricaESuona(sessioneGrezza) {
    if (caricamento) return;
    caricamento = true;
    stato('Preparo la sessione…');
    $('#scelta-lista').classList.add('occupata');
    const precedente = localStorage.getItem('pitwall.differita');
    try {
      const raw = await diff.carica(sessioneGrezza, (fatti, totale, testo) => stato(`Scarico i dati veri… ${testo} (${Math.round((fatti / totale) * 100)}%)`));
      caricamento = false;
      avviaDifferita(raw, sessioneGrezza);
      sessionePronta(precedente);
    } catch (e) {
      uso('errore', 'rete');
      stato('Non è andata: ' + (e && e.message ? e.message : e), true, { testo: 'Riprova', fn: () => caricaESuona(sessioneGrezza) });
    } finally {
      caricamento = false;
      $('#scelta-lista').classList.remove('occupata');
    }
  }
  // la stessa schermata serve alla sessione vera e alla telemetria: con "usa" la sessione scelta va a chi l'ha chiesta
  let usaScelta = null;
  const NOTA_REPLAY = 'Scegli una sessione: si scarica una volta (circa 20 secondi). ✓ = già sul telefono.';
  function apriScelta(usa) {
    usaScelta = typeof usa === 'function' ? usa : null;
    $('#scelta-nota').textContent = usaScelta ? 'Scegli una sessione già finita da confrontare. ✓ = già sul telefono.' : NOTA_REPLAY;
    if (!usaScelta) { sceltaInCorso = true; uso('inizia', 'scegli-sessione'); }
    if (!(config.differita && config.differita.attiva && diff)) {
      vai('scelta');
      stato('Le sessioni vere non sono disponibili in questa versione.', true);
      return;
    }
    vai('scelta');
    stato('');
    if (anno === null) { anno = new Date().getFullYear(); riempiAnni(); }
    mostraWeekend(anno);
  }
  $('#scelta-anno').addEventListener('change', (e) => mostraWeekend(Number(e.target.value)));
  $('#scelta-lista').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.k) {
      const raw = await diff.dallaMemoria(b.dataset.k);
      if (!raw) return;
      if (usaScelta) { const f = usaScelta; f(raw.sessione); indietro(); return; }
      const precedente = localStorage.getItem('pitwall.differita');
      avviaDifferita(raw, raw.sessione);
      sessionePronta(precedente);
      return;
    }
    const lista = $('#scelta-lista').weekend;
    const s = lista && lista[Number(b.dataset.w)] && lista[Number(b.dataset.w)].sessioni[Number(b.dataset.s)];
    if (!s) return;
    if (usaScelta) { const f = usaScelta; f(s.grezza); indietro(); } else caricaESuona(s.grezza);
  });

  // ======================================================================
  //  Altro, Novita', tutorial
  // ======================================================================
  function aggiornaAltro() {
    $('#versione-altro').textContent = 'F1 Pitwall versione ' + VERSIONE;
    aggiornaFonte();
  }
  const novitaNuova = () => localStorage.getItem('pitwall.novita.vista') !== VERSIONE;
  function aggiornaPallino() {
    const si = novitaNuova();
    $('#pallino-altro').hidden = !si;
    $('#pallino-riga').hidden = !si;
  }
  async function mostraNovita() {
    let lista = null;
    try { const r = await fetch('novita.json?t=' + Date.now(), { cache: 'no-store' }); lista = r.ok ? await r.json() : null; } catch (e) { lista = null; }
    const mostrata = lista && lista.length ? (lista.find((n) => n.ver === VERSIONE) || lista[0]) : null;
    $('#nov-vuoto').hidden = !!mostrata;
    $('#novita-lista').hidden = !mostrata;
    $('#nov-ver').textContent = mostrata ? 'Cosa c’è di nuovo nella versione ' + mostrata.ver : '';
    $('#novita-lista').innerHTML = mostrata ? mostrata.cosa.slice(0, 6).map((c) => `<li>${esc(c)}</li>`).join('') : '';
    if (!mostrata) uso('errore', 'novita');
    if (mostrata) { localStorage.setItem('pitwall.novita.vista', VERSIONE); aggiornaPallino(); }
  }
  $('#nov-riprova').addEventListener('click', () => mostraNovita());

  const ICONE_T = [
    '<circle cx="12" cy="13.500" r="7.500"/><path d="M12 9.500v4l2.500 2M9.500 2.500h5"/>',
    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>',
    '<circle cx="5" cy="12" r="1.500"/><circle cx="12" cy="12" r="1.500"/><circle cx="19" cy="12" r="1.500"/>'];
  const SCHEDE = [
    ['A cosa serve', 'Segui la classifica di prove, qualifiche e gara. Per ora vedi una demo con dati inventati.'],
    ['La cosa che fai di più', 'Il bottone arancione «Apri la gara» in Home ti porta alla classifica con un solo tocco.'],
    ['Dove trovi il resto', 'Sessioni vere, novità e aiuto sono sotto «Altro». Lì c’è anche «Come funziona».']];
  let ti = 0;
  function tutorial(i) {
    ti = i;
    chiudiComandi();
    $('#toast').hidden = true;
    $('#tutorial').hidden = false;
    $('#t-ico').innerHTML = ICONE_T[i];
    $('#t-tit').textContent = SCHEDE[i][0];
    $('#t-txt').textContent = SCHEDE[i][1];
    $('#t-punti').innerHTML = SCHEDE.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('');
    $('#t-avanti').textContent = i === SCHEDE.length - 1 ? 'Ho capito' : 'Avanti';
    $('#t-salta').hidden = i === SCHEDE.length - 1;
  }
  function chiudiTutorial() {
    $('#tutorial').hidden = true;
    try { localStorage.setItem('pitwall.tutorial', '1'); } catch (e) { /* pazienza */ }
  }
  $('#t-avanti').addEventListener('click', () => { if (ti < SCHEDE.length - 1) tutorial(ti + 1); else chiudiTutorial(); });
  $('#t-salta').addEventListener('click', chiudiTutorial);

  // Esc: chiude la finestra aperta, altrimenti torna indietro
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('#tutorial').hidden) chiudiTutorial();
    else if (!$('#foglio-comandi').hidden) chiudiComandi();
    else if (!$('#indietro').hidden) indietro();
  });

  // ======================================================================
  //  Diretta MultiViewer (spenta)
  // ======================================================================
  function avviaLive() {
    fonte = new window.FonteMultiViewer(config.multiviewer);
    document.body.classList.add('fonte-live');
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
    aggiornaFonte();
  }

  // ======================================================================
  //  Partenza
  // ======================================================================
  const primoAvvio = !localStorage.getItem('pitwall.tutorial');
  const utenteNuovo = primoAvvio && localStorage.getItem('pitwall.novita.vista') === null && !localStorage.getItem('pitwall.vista') && !localStorage.getItem('pitwall.preferito');
  if (utenteNuovo) localStorage.setItem('pitwall.novita.vista', VERSIONE);   // chi installa adesso non ha «novita'» da leggere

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
          try { const s = await diff.cercaSessione(richiesta); if (s) raw = await diff.carica(s); } catch (e) { uso('errore', 'rete'); conferma('Non riesco a scaricare la sessione. Controlla la rete.'); return; }
        }
        if (raw) avviaDifferita(raw, raw.sessione);
      })();
    }
  }

  tele.inizia({
    attiva: !!(diff && config.differita && config.differita.attiva),
    scegliSessione: apriScelta,
    sessioneReplay: () => (fonte && fonte.nome === 'differita' ? fonte.modello.sessione : null),
    allaChiusura: () => {},
    conferma
  });
  // ?tele=11432&a=VER&b=NOR-12 apre direttamente il confronto (sigla o sigla-giro)
  if (parametri.has('tele')) {
    const voce = (v) => { const m = /^([A-Z0-9]{2,3})(?:-(\d+))?$/.exec((v || '').toUpperCase()); return m ? { pilota: m[1], giro: m[2] ? Number(m[2]) : 'v' } : null; };
    richiestaTele = { chiave: /^\d+$/.test(parametri.get('tele')) ? parametri.get('tele') : null, voluta: [voce(parametri.get('a')), voce(parametri.get('b'))] };
  }

  aggiornaPallino();
  aggiornaAltro();
  const inizio = parametri.has('tele') ? 'tele' : (SCHERMATE.includes(parametri.get('s')) && PRINCIPALI.includes(parametri.get('s')) ? parametri.get('s') : 'home');
  vai(inizio);
  if (parametri.get('scegli') === '1' && diff && config.differita && config.differita.attiva) apriScelta();   // collegamento diretto alla scelta della sessione
  if (primoAvvio && !parametri.has('senzatutorial')) tutorial(0);

  // per le prove automatiche
  window.PitwallApp = { vai, indietro, conferma, tutorial, apriScelta, avviaDemo, stato: () => ({ corrente, pila: pila.slice(), radice }) };

  // PWA: funziona solo se aperta da http(s), non con doppio clic sul file
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('[Pitwall] service worker:', e));
  }
})();

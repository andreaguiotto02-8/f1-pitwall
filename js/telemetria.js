/*
 * TELEMETRIA, la schermata: scelta (sessione, due piloti, giro), riepilogo, mappa e grafici con cursore.
 * I calcoli e lo scarico sono in telemetria-dati.js. Si disegna solo quando serve (nessun timer).
 */
(function () {
  'use strict';
  const T = window.PitwallTeleDati;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const virgola = (x, d) => x.toFixed(d).replace('.', ',');
  const segno = (x, d) => (x >= 0.0005 ? '+' : x <= -0.0005 ? '−' : '±') + virgola(Math.abs(x), d);
  const SALVA = 'pitwall.tele', CHIAVE = 'pitwall.gemini';

  let opz = null, diff = null;
  let sessione = null, piloti = [], scelta = [null, null];
  let C = null, punti = [], nomi = ['', ''], cursore = 0;
  let giro = 0;                       // numero del caricamento in corso: quelli superati si scartano
  let gemini = 0;
  let ultimaReplay = null, larghezza = 0, geometria = null;

  const nomeSessione = (s) => [s.country_name, s.year].filter(Boolean).join(' ') + ' · ' + diff.nomeSessione(s);

  function leggiSalvata() { try { return JSON.parse(localStorage.getItem(SALVA)) || null; } catch (e) { return null; } }
  function salva() {
    try { localStorage.setItem(SALVA, JSON.stringify({ sessione, scelta })); } catch (e) { /* memoria piena: pazienza */ }
  }

  function stato(testo, errore) {
    const x = $('#tl-stato');
    x.hidden = !testo;
    x.classList.toggle('errore', !!errore);
    $('#tl-stato-testo').textContent = testo || '';
    $('#tl-riprova').hidden = !errore;
    if (errore && window.Uso) window.Uso.errore('telemetria');
    vuoto();
  }
  let riprova = () => {};
  // stato vuoto: nessuna sessione scelta e niente in corso -> frase + cosa fare + tasto
  function vuoto() {
    const senza = !sessione && !C;
    $('#tl-vuoto').hidden = !senza || (!$('#tl-stato').hidden && !$('#tl-stato').classList.contains('errore'));
  }

  // ---------- sessione ----------
  async function ultimaQualifica() {
    const anno = new Date().getFullYear();
    for (const a of [anno, anno - 1]) {
      const w = await diff.weekend(a);
      for (const x of w) {
        const q = x.sessioni.filter((s) => s.tipo === 'qualifiche' && s.nome === 'Qualifiche')[0];
        if (q) return q.grezza;
      }
    }
    return null;
  }

  async function caricaSessione(s, voluta) {
    const mio = ++giro;
    sessione = s; piloti = []; C = null;
    riprova = () => caricaSessione(s, voluta);
    $('#tl-risultato').hidden = true;
    $('#tl-sessione-testo').textContent = nomeSessione(s);
    $('#tl-piloti').hidden = true;
    try {
      if (Date.parse(s.date_end) > Date.now()) throw new Error('Questa sessione non è ancora finita: la telemetria gratuita arriva dopo la bandiera a scacchi.');
      stato('Preparo la sessione…');
      const info = await T.infoSessione(diff, s, (t) => { if (mio === giro) stato(t); });
      if (mio !== giro) return;
      piloti = T.elencoGiri(info);
      if (!piloti.length) throw new Error('Per questa sessione non ci sono giri completi da confrontare.');
      scelta = scegliIniziali(voluta);
      riempiScelta();
      await caricaConfronto();
    } catch (e) {
      if (mio === giro) stato((e && e.message) || String(e), true);
    }
  }

  // di partenza: i due piu' veloci; se c'e' il pilota preferito, lui contro il piu' veloce
  function scegliIniziali(voluta) {
    const pref = localStorage.getItem('pitwall.preferito');
    const primo = piloti[0];
    const secondo = piloti.find((p) => p.sigla === pref && p !== primo) || piloti[1] || primo;
    return [primo, secondo].map((predefinito, i) => {
      const v = voluta && voluta[i];
      const p = v && piloti.find((x) => x.numero === v.pilota || x.sigla === v.pilota);
      if (!p) return { pilota: predefinito.numero, giro: 'v' };
      return { pilota: p.numero, giro: p.giri.some((g) => g.n === v.giro) ? v.giro : 'v' };
    });
  }

  const pilotaDi = (i) => piloti.find((p) => p.numero === scelta[i].pilota);
  const giroDi = (i) => {
    const p = pilotaDi(i);
    return scelta[i].giro === 'v' ? (p.migliore || p.giri[0]) : p.giri.find((g) => g.n === scelta[i].giro);
  };

  function riempiScelta() {
    [0, 1].forEach((i) => {
      $('#tl-pil-' + i).innerHTML = piloti.map((p) => `<option value="${p.numero}">${esc(p.sigla)} · ${esc(p.nome.split(' ').slice(1).join(' ') || p.nome)}</option>`).join('');
      $('#tl-pil-' + i).value = String(scelta[i].pilota);
      const p = pilotaDi(i);
      $('#tl-giro-' + i).innerHTML =
        (p.migliore ? `<option value="v">Veloce ${T.fmtGiro(p.migliore.dur)}</option>` : '') +
        p.giri.map((g) => `<option value="${g.n}">Giro ${g.n} · ${T.fmtGiro(g.dur)}${g.canc ? ' · cancellato' : g.fermo ? ' · partenza' : ''}</option>`).join('');
      if (scelta[i].giro === 'v' && !p.migliore) scelta[i].giro = p.giri[0].n;
      $('#tl-giro-' + i).value = String(scelta[i].giro);
    });
    $('#tl-piloti').hidden = false;
  }

  // ---------- confronto ----------
  async function caricaConfronto() {
    const mio = ++giro;
    riprova = caricaConfronto;
    C = null;
    $('#tl-risultato').hidden = true;
    salva();
    try {
      const dati = [];
      for (const i of [0, 1]) {
        stato('Preparo il giro di ' + pilotaDi(i).sigla + '…');
        const d = await T.datiGiro(diff, sessione.session_key, scelta[i].pilota, giroDi(i), (t) => { if (mio === giro) stato(t + ' (' + pilotaDi(i).sigla + ')'); });
        if (mio !== giro) return;
        dati.push(d);
      }
      C = T.confronta(giroDi(0), dati[0], giroDi(1), dati[1]);
      punti = T.puntiChiave(C);
      const uguali = scelta[0].pilota === scelta[1].pilota;
      nomi = [0, 1].map((i) => pilotaDi(i).sigla + (uguali ? ' g.' + giroDi(i).n : ''));
      cursore = punti.length ? punti[0].centro : 0;
      stato('');
      $('#tl-risultato').hidden = false;
      riepilogo();
      disegna();
      preparaGemini();
      if (window.Uso) window.Uso.ok('confronta-giri');
    } catch (e) {
      if (mio === giro) stato((e && e.message) || String(e), true);
    }
  }

  // ---------- riepilogo ----------
  function riepilogo() {
    const d = C.b.dur - C.a.dur;
    $('#tl-titolo').textContent = Math.abs(d) < 0.0005 ? 'Stesso tempo sul giro' : `${nomi[d > 0 ? 0 : 1]} più veloce di ${virgola(Math.abs(d), 3)} s`;
    const riga = (nome, a, b, testo, meglioAlto) => {
      const c = a === null || b === null || a === b ? -1 : (a > b) === !!meglioAlto ? 0 : 1;
      return `<tr><th scope="row">${nome}</th>${[a, b].map((v, i) => `<td class="${c === i ? 'tl-meglio' : ''}">${v === null ? '—' : testo(v)}</td>`).join('')}</tr>`;
    };
    const s3 = (v) => virgola(v, 3);
    $('#tl-tabella').innerHTML =
      `<thead><tr><th></th><th><i class="tl-punto a"></i>${esc(nomi[0])}</th><th><i class="tl-punto b"></i>${esc(nomi[1])}</th></tr></thead><tbody>` +
      riga('Giro', C.a.dur, C.b.dur, T.fmtGiro) +
      [0, 1, 2].map((j) => riga('Settore ' + (j + 1), C.a.sett[j], C.b.sett[j], s3)).join('') +
      riga('Velocità massima', C.a.vmax, C.b.vmax, (v) => v + ' <small class="mu">km/h</small>', true) + '</tbody>';
    $('#tl-punti').innerHTML = punti.length
      ? punti.map((p, i) => `<li><button type="button" data-i="${p.centro}"><b class="tl-num ${p.vince ? 'b' : 'a'}">${i + 1}</b><span>
          <b>${esc(nomi[p.vince])} guadagna ${virgola(p.secondi, 2)} s</b>
          <small class="mu">${p.settore ? 'settore ' + p.settore + ', ' : ''}a circa ${virgola(p.km, 1)} km dal via</small>
          <small>${esc(p.motivi.join(' e '))}</small></span></button></li>`).join('')
      : '<li class="mu">Nessun punto in cui uno dei due guadagna in modo netto.</li>';
    const note = ['I dati hanno circa 4 letture al secondo: i distacchi a metà giro sono indicativi.'];
    if (giroDi(0).fermo || giroDi(1).fermo) note.unshift('Il primo giro di gara parte da fermo: il confronto non è alla pari.');
    C.avvisi.forEach((a) => note.push(`Nel giro di ${nomi[a.chi]} mancano dei dati intorno al km ${virgola(a.km, 1)}.`));
    if (!C.confini.length) note.push('Mancano i tempi dei settori: il confronto è meno preciso.');
    if (C.sincronia === null) note.push('Manca la posizione in pista: il distacco a metà giro può sbagliare di molto.');
    if (Math.abs(d) > Math.min(C.a.dur, C.b.dur) * 0.07) note.unshift('Uno dei due giri è molto più lento (traffico, box o safety car?): il confronto dice poco.');
    $('#tl-note').innerHTML = note.map((n) => `<li>${esc(n)}</li>`).join('');
  }

  // ---------- grafici ----------
  const MARGINE = { sx: 34, dx: 8 };
  function disegna() {
    if (!C) return;
    const scatola = $('#tl-grafici');
    larghezza = scatola.clientWidth;
    if (!larghezza) return;
    const W = larghezza, n = T.PUNTI - 1;
    const X = (i) => MARGINE.sx + (i / n) * (W - MARGINE.sx - MARGINE.dx);
    const XD = (m) => X((m / C.L) * n);
    const linea = (valori, Y, cls) => `<path class="tl-linea ${cls}" d="${valori.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join('')}"/>`;
    const scalini = (valori, Y, cls) => {
      let d = 'M' + X(0).toFixed(1) + ' ' + Y(valori[0]);
      for (let i = 1; i < valori.length; i++) if (valori[i] !== valori[i - 1]) d += 'H' + X(i).toFixed(1) + 'V' + Y(valori[i]).toFixed(1);
      return `<path class="tl-linea ${cls}" d="${d}H${X(n).toFixed(1)}"/>`;
    };
    const grafico = (titolo, nota, H, tacche, Y, contenuto, extra) => {
      const guide = tacche.map(([v, t]) => `<line class="tl-guida" x1="${MARGINE.sx}" x2="${W - MARGINE.dx}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${MARGINE.sx - 5}" y="${Y(v) + 4}" text-anchor="end">${t}</text>`).join('');
      const settori = C.confini.map((m) => `<line class="tl-confine" x1="${XD(m)}" x2="${XD(m)}" y1="0" y2="${H}"/>`).join('');
      return `<figure><figcaption>${titolo} <small class="mu">${nota}</small></figcaption>
        <svg width="${W}" height="${H + (extra ? 18 : 0)}" viewBox="0 0 ${W} ${H + (extra ? 18 : 0)}" aria-hidden="true">${guide}${settori}${contenuto}<line class="tl-cursore" x1="0" x2="0" y1="0" y2="${H}"/>${extra || ''}</svg></figure>`;
    };

    const vTutte = C.a.v.concat(C.b.v);
    const vMin = Math.floor(Math.min.apply(null, vTutte) / 50) * 50, vMax = Math.ceil(Math.max.apply(null, vTutte) / 50) * 50;
    const yV = (v) => 6 + (1 - (v - vMin) / (vMax - vMin)) * 150;
    const tV = []; for (let v = vMin; v <= vMax; v += 100) tV.push([v, v]);

    const dMax = Math.max(0.1, Math.ceil(Math.max.apply(null, C.distacco.map(Math.abs)) * 10) / 10);
    const yD = (v) => 6 + (1 - (v + dMax) / (2 * dMax)) * 78;
    const yG = (v) => 6 + (1 - v / 100) * 60;
    const yM = (v) => 6 + (1 - (v - 1) / 7) * 70;
    const freno = (valori, y, cls) => {
      let r = '', da = null;
      valori.forEach((v, i) => {
        if (v && da === null) da = i;
        if (da !== null && (!v || i === n)) { r += `<rect class="tl-freno ${cls}" x="${X(da).toFixed(1)}" y="${y}" width="${Math.max(2, X(i) - X(da)).toFixed(1)}" height="11" rx="2"/>`; da = null; }
      });
      return r;
    };
    const km = [];
    for (let k = 0; k * 1000 <= C.L; k++) km.push(`<text x="${XD(k * 1000)}" y="${44}" text-anchor="middle">${k}${k === 0 ? ' km' : ''}</text>`);

    scatola.innerHTML =
      grafico('Velocità', 'km/h', 162, tV, yV, linea(C.a.v, yV, 'a') + linea(C.b.v, yV, 'b')) +
      grafico('Distacco', `secondi · sopra lo zero è davanti ${esc(nomi[0])}, sotto ${esc(nomi[1])}`, 90,
        [[dMax, virgola(dMax, 1)], [0, '0'], [-dMax, virgola(dMax, 1)]], yD, linea(C.distacco, yD, 'd')) +
      grafico('Acceleratore', '%', 72, [[100, '100'], [0, '0']], yG, linea(C.a.gas, yG, 'a') + linea(C.b.gas, yG, 'b')) +
      grafico('Freno', 'premuto o no', 32, [], () => 0, freno(C.a.freno, 3, 'a') + freno(C.b.freno, 18, 'b')) +
      grafico('Marcia', '', 82, [[8, '8'], [5, '5'], [2, '2']], yM, scalini(C.a.marcia.map((m) => Math.max(1, m)), yM, 'a') + scalini(C.b.marcia.map((m) => Math.max(1, m)), yM, 'b'),
        `<g transform="translate(0 ${82 - 30})">${km.join('')}</g>`);
    geometria = { X, W };
    mappa();
    muovi(cursore);
  }

  // ---------- mappa ----------
  function mappa() {
    const box = $('#tl-mappa');
    if (!C.mappa) { box.innerHTML = '<p class="mu">Per questo giro la posizione in pista non c’è: niente mappa.</p>'; box.punti = null; return; }
    // la pista si mette in orizzontale se e' piu' alta che larga; y verso l'alto come in una cartina
    let p = C.mappa.map((q) => [q[0], -q[1]]);
    const misura = (a, i) => Math.max.apply(null, a.map((q) => q[i])) - Math.min.apply(null, a.map((q) => q[i]));
    if (misura(p, 1) > misura(p, 0) * 1.15) p = p.map((q) => [q[1], -q[0]]);
    const minX = Math.min.apply(null, p.map((q) => q[0])), minY = Math.min.apply(null, p.map((q) => q[1]));
    const W = 340, margine = 24;
    const k = (W - 2 * margine) / (misura(p, 0) || 1);
    p = p.map((q) => [margine + (q[0] - minX) * k, margine + (q[1] - minY) * k]);
    const H = Math.round(misura(p, 1) + 2 * margine);
    const tratto = (i0, i1, cls) => `<polyline class="tl-tratto ${cls}" points="${p.slice(i0, i1 + 1).map((q) => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ')}"/>`;
    const indice = (m) => Math.round((m / C.L) * (T.PUNTI - 1));
    // tacca perpendicolare alla pista: traguardo e fine settori
    const tacca = (i, cls) => {
      const a = p[Math.max(0, i - 3)], b = p[Math.min(p.length - 1, i + 3)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l * 11, ny = (b[0] - a[0]) / l * 11;
      return `<line class="${cls}" x1="${p[i][0] - nx}" y1="${p[i][1] - ny}" x2="${p[i][0] + nx}" y2="${p[i][1] + ny}"/>`;
    };
    const confini = C.confini.map(indice);
    const inizi = [0].concat(confini);
    const fini = confini.concat([T.PUNTI - 1]);
    const etichette = C.confini.length ? inizi.map((i0, j) => {
      const q = p[Math.round((i0 + fini[j]) / 2)];
      const dx = q[0] - W / 2, dy = q[1] - H / 2, l = Math.hypot(dx, dy) || 1;
      return `<text x="${(q[0] + dx / l * 15).toFixed(1)}" y="${(q[1] + dy / l * 15 + 4).toFixed(1)}" text-anchor="middle">S${j + 1}</text>`;
    }).join('') : '';
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Mappa della pista: colore del pilota più veloce in ogni tratto">
      ${T.dominio(C).map((t) => tratto(t.i0, t.i1, t.chi === null ? 'pari' : t.chi ? 'b' : 'a')).join('')}
      ${tacca(0, 'tl-traguardo')}${confini.map((i) => tacca(i, 'tl-fine-settore')).join('')}${etichette}
      ${punti.map((q, i) => `<g class="tl-segno" transform="translate(${p[q.centro][0]} ${p[q.centro][1]})"><circle r="8"/><text y="3.5" text-anchor="middle">${i + 1}</text></g>`).join('')}
      <circle class="tl-qui" r="7" cx="0" cy="0"/></svg>`;
    box.punti = p;
    $('#tl-legenda').innerHTML = `<span><i class="tl-punto a"></i>più veloce ${esc(nomi[0])}</span><span><i class="tl-punto b"></i>più veloce ${esc(nomi[1])}</span><span><i class="tl-punto"></i>pari</span>`;
  }

  // ---------- cursore (grafici <-> mappa) ----------
  function muovi(i) {
    if (!C || !geometria) return;
    cursore = Math.max(0, Math.min(T.PUNTI - 1, Math.round(i)));
    const x = geometria.X(cursore);
    document.querySelectorAll('#tl-grafici .tl-cursore').forEach((l) => { l.setAttribute('x1', x); l.setAttribute('x2', x); });
    const q = $('#tl-mappa').punti;
    if (q) { const c = $('#tl-mappa .tl-qui'); c.setAttribute('cx', q[cursore][0]); c.setAttribute('cy', q[cursore][1]); }
    const riga = (o, i2, cls) => `<tr><th scope="row"><i class="tl-punto ${cls}"></i>${esc(nomi[i2])}</th><td>${Math.round(o.v[cursore])}</td><td>${o.marcia[cursore] || 'N'}</td><td>${Math.round(o.gas[cursore])}%</td><td>${o.freno[cursore] ? 'SÌ' : '—'}</td></tr>`;
    const d = C.distacco[cursore];
    const avanti = Math.abs(d) < 0.0005 ? 'pari' : `${nomi[d > 0 ? 0 : 1]} avanti di ${virgola(Math.abs(d), 3)} s`;
    $('#tl-valori').innerHTML = `<div class="tl-dove"><span class="num">km ${virgola(C.griglia[cursore] / 1000, 2)}</span><b class="num">${esc(avanti)}</b></div>
      <table class="num"><thead><tr><th></th><th>km/h</th><th>marcia</th><th>gas</th><th>freno</th></tr></thead><tbody>${riga(C.a, 0, 'a')}${riga(C.b, 1, 'b')}</tbody></table>`;
  }

  function collegaCursore() {
    const g = $('#tl-grafici');
    const daGrafico = (e) => {
      if (!geometria) return;
      const x = e.clientX - g.getBoundingClientRect().left;
      muovi(((x - MARGINE.sx) / (geometria.W - MARGINE.sx - MARGINE.dx)) * (T.PUNTI - 1));
    };
    g.addEventListener('pointerdown', daGrafico);
    g.addEventListener('pointermove', daGrafico);
    g.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); muovi(cursore + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 15 : 3)); }
    });
    const m = $('#tl-mappa');
    const daMappa = (e) => {
      const svg = m.querySelector('svg');
      if (!svg || !m.punti) return;
      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
      let meglio = 0, minimo = Infinity;
      m.punti.forEach((q, i) => { const d = (q[0] - pt.x) ** 2 + (q[1] - pt.y) ** 2; if (d < minimo) { minimo = d; meglio = i; } });
      if (minimo < 900) muovi(meglio);
    };
    m.addEventListener('pointerdown', daMappa);
    m.addEventListener('pointermove', daMappa);
    $('#tl-punti').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      muovi(Number(b.dataset.i));
      $('#tl-mappa').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  // ---------- Gemini ----------
  const chiaveSpiegazione = () => 'g' + sessione.session_key + [0, 1].map((i) => '-' + scelta[i].pilota + '.' + giroDi(i).n).join('');

  async function preparaGemini() {
    const mio = ++gemini;
    const chiave = localStorage.getItem(CHIAVE);
    $('#tl-gemini-testo').textContent = '';
    $('#tl-gemini-modulo').hidden = true;
    $('#tl-gemini-vai').hidden = false;
    $('#tl-gemini-cambia').hidden = !chiave;
    const salvata = await T.memoria.leggi(chiaveSpiegazione());
    if (mio !== gemini) return;
    if (salvata) mostraSpiegazione(salvata.testo);
    else if (chiave) spiega();
  }
  function mostraSpiegazione(testo) {
    $('#tl-gemini-testo').textContent = testo;
    $('#tl-gemini-vai').hidden = true;
  }
  function chiediChiave(messaggio) {
    $('#tl-gemini-testo').textContent = messaggio || '';
    $('#tl-gemini-modulo').hidden = false;
    $('#tl-gemini-vai').hidden = true;
    $('#tl-gemini-chiave').focus({ preventScroll: true });
  }
  async function spiega() {
    const chiave = localStorage.getItem(CHIAVE);
    if (!sessione || !C) return;
    if (!chiave) { chiediChiave(''); return; }
    const mio = ++gemini, k = chiaveSpiegazione();
    $('#tl-gemini-vai').hidden = true;
    $('#tl-gemini-testo').textContent = 'Gemini sta guardando i due giri…';
    try {
      const testo = await T.chiediGemini(chiave, T.domanda(nomeSessione(sessione), nomi, C, punti));
      await T.memoria.scrivi(k, { testo });
      if (mio === gemini) mostraSpiegazione(testo);
    } catch (e) {
      if (mio !== gemini) return;
      if (e.chiave) chiediChiave(e.message);
      else { $('#tl-gemini-testo').textContent = e.message; $('#tl-gemini-vai').hidden = false; }
    }
  }

  // ---------- apertura e chiusura della schermata (la barra in basso la gestisce app.js) ----------
  let aperta = false;
  const api = {
    get aperta() { return aperta; },

    inizia(opzioni) {
      opz = opzioni; diff = window.PitwallDifferita;
      $('#tl-sessione').addEventListener('click', () => opz.scegliSessione((s) => caricaSessione(s)));
      $('#tl-vuoto-scegli').addEventListener('click', () => opz.scegliSessione((s) => caricaSessione(s)));
      [0, 1].forEach((i) => {
        $('#tl-pil-' + i).addEventListener('change', (e) => { scelta[i] = { pilota: Number(e.target.value), giro: 'v' }; riempiScelta(); caricaConfronto(); });
        $('#tl-giro-' + i).addEventListener('change', (e) => { scelta[i].giro = e.target.value === 'v' ? 'v' : Number(e.target.value); caricaConfronto(); });
      });
      $('#tl-riprova').addEventListener('click', () => riprova());
      $('#tl-gemini-vai').addEventListener('click', spiega);
      $('#tl-gemini-cambia').addEventListener('click', () => { localStorage.removeItem(CHIAVE); $('#tl-gemini-cambia').hidden = true; chiediChiave('Chiave tolta. Incollane un’altra, se vuoi.'); });
      $('#tl-gemini-modulo').addEventListener('submit', (e) => {
        e.preventDefault();
        const v = $('#tl-gemini-chiave').value.trim();
        if (v.length < 20 || /\s/.test(v)) { $('#tl-gemini-testo').textContent = 'Non sembra una chiave: copiala tutta e incollala qui.'; return; }
        const prima = localStorage.getItem(CHIAVE);
        localStorage.setItem(CHIAVE, v);
        $('#tl-gemini-chiave').value = '';
        $('#tl-gemini-modulo').hidden = true;
        $('#tl-gemini-cambia').hidden = false;
        if (opz.conferma) opz.conferma('Chiave salvata', () => {
          if (prima) localStorage.setItem(CHIAVE, prima); else localStorage.removeItem(CHIAVE);
          gemini++;
          $('#tl-gemini-cambia').hidden = !prima;
          chiediChiave(prima ? '' : 'Chiave tolta. Incollane un’altra, se vuoi.');
        });
        spiega();
      });
      collegaCursore();
      let attesa = null;
      window.addEventListener('resize', () => { clearTimeout(attesa); attesa = setTimeout(() => { if (api.aperta && C && $('#tl-grafici').clientWidth !== larghezza) disegna(); fissa(); }, 150); });
    },

    // richiesta = { chiave, voluta } dall'indirizzo (?tele=11432&a=VER&b=NOR-12)
    async apri(richiesta) {
      aperta = true;
      fissa();
      vuoto();
      if (!diff || !opz.attiva) { stato('La telemetria non è disponibile in questa versione dell’app.', false); return; }
      const replay = opz.sessioneReplay();
      const replayNuova = replay && replay.session_key !== ultimaReplay ? replay : null;
      if (replay) ultimaReplay = replay.session_key;
      try {
        if (richiesta && richiesta.chiave) {
          stato('Cerco la sessione…');
          riprova = () => api.apri(richiesta);
          const s = await diff.cercaSessione(richiesta.chiave);
          if (!s) throw new Error('Non trovo questa sessione.');
          return await caricaSessione(s, richiesta.voluta);
        }
        if (replayNuova && (!sessione || sessione.session_key !== replayNuova.session_key)) return await caricaSessione(replayNuova);
        if (sessione) { if (C && $('#tl-grafici').clientWidth !== larghezza) disegna(); return; }
        const salvata = leggiSalvata();
        if (salvata && salvata.sessione) return await caricaSessione(salvata.sessione, salvata.scelta);
        stato('Cerco l’ultima qualifica…');
        riprova = () => api.apri();
        const s = await ultimaQualifica();
        if (!s) throw new Error('Non trovo qualifiche finite: scegli tu la sessione.');
        await caricaSessione(s);
      } catch (e) {
        stato((e && e.message) || String(e), true);
      }
    },

    chiudi() {
      if (!aperta) return;
      aperta = false;
      if (opz.allaChiusura) opz.allaChiusura();
    }
  };

  // il riquadro dei valori resta agganciato sotto la testata
  function fissa() {
    const h = $('#testa');
    document.documentElement.style.setProperty('--tl-top', (h.offsetHeight + 4) + 'px');
  }

  window.PitwallTelemetria = api;
})();

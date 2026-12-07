/*
 * TELEMETRIA, parte dei dati: confronto di due giri di una sessione GIA' FINITA.
 * Fonte: OpenF1 (gratis, senza chiave, CC BY-NC-SA 4.0), la stessa della differita: laps, car_data (~4 campioni al
 * secondo: velocita', marcia, acceleratore, freno si'/no) e location (posizione in pista).
 * Mai MultiViewer: tutto parte dal browser di chi usa l'app, poche richieste, e resta salvato su quel dispositivo.
 *
 * (1) calcoli puri (provati anche con node), (2) scarico e memoria leggera, (3) spiegazione con Gemini.
 */
(function () {
  'use strict';

  const num = (x) => (x === null || x === undefined || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));
  const PUNTI = 600;                 // punti della griglia comune lungo il giro
  const virgola = (x, d) => x.toFixed(d).replace('.', ',');
  const fmtGiro = (s) => { const m = Math.floor(s / 60); return m + ':' + (s - m * 60).toFixed(3).padStart(6, '0'); };

  // ---------- elenco giri di una sessione, con quelli cancellati per limiti di pista ----------
  function elencoGiri(info) {
    const gara = /^(race|sprint)$/i.test((info.sessione && info.sessione.session_name) || '');
    const per = {};
    (info.giri || []).forEach((l) => {
      const g = {
        n: l.lap_number, inizio: l.date_start, dur: num(l.lap_duration),
        sett: [num(l.duration_sector_1), num(l.duration_sector_2), num(l.duration_sector_3)],
        out: !!l.is_pit_out_lap, canc: false, fermo: gara && l.lap_number === 1   // il primo giro di gara parte da fermo
      };
      (per[l.driver_number] = per[l.driver_number] || []).push(g);
    });
    Object.keys(per).forEach((k) => per[k].sort((a, b) => a.n - b.n));
    (info.controllo || []).forEach((m) => {
      const x = /CAR (\d+) \([A-Z0-9]+\) (?:TIME (\d+:\d{2}\.\d{3}|\d+\.\d{3}) )?(?:LAP )?DELETED/i.exec(m.message || '');
      if (!x || !per[x[1]]) return;
      let g = null;
      if (x[2]) {
        const p = x[2].split(':');
        const v = p.length === 2 ? Number(p[0]) * 60 + Number(p[1]) : Number(p[0]);
        g = per[x[1]].find((l) => l.dur !== null && Math.abs(l.dur - v) < 0.0015 && !l.canc);
      } else {
        const quando = Date.parse(m.date);
        const prima = per[x[1]].filter((l) => l.dur !== null && Date.parse(l.inizio) + l.dur * 1000 <= quando + 3000 && !l.canc);
        g = prima[prima.length - 1];
      }
      if (g) g.canc = true;
    });
    return (info.piloti || []).map((p) => {
      // un giro si puo' confrontare solo se ha partenza e durata; l'uscita dai box non e' un giro vero
      const giri = (per[p.driver_number] || []).filter((g) => g.dur !== null && g.inizio && !g.out && g.dur < 400);
      const validi = giri.filter((g) => !g.canc && !g.fermo);
      const migliore = validi.length ? validi.reduce((a, g) => (g.dur < a.dur ? g : a)) : null;
      return {
        numero: p.driver_number, sigla: p.name_acronym || String(p.driver_number),
        nome: [p.first_name, p.last_name].filter(Boolean).join(' ') || p.full_name || String(p.driver_number),
        squadra: p.team_name || '', giri, migliore
      };
    }).filter((p) => p.giri.length)
      .sort((a, b) => (a.migliore ? a.migliore.dur : 1e9) - (b.migliore ? b.migliore.dur : 1e9));
  }

  // ---------- un giro: dai campioni grezzi a (tempo, distanza, ...) tagliato esattamente sul giro ----------
  function compatta(giro, auto, posizioni) {
    const t0 = Date.parse(giro.inizio);
    const t = (iso) => Math.round(Date.parse(iso) - t0) / 1000;
    return {
      auto: (auto || []).map((c) => [t(c.date), num(c.speed), num(c.n_gear), num(c.throttle), num(c.brake) > 0 ? 1 : 0])
        .filter((c) => Number.isFinite(c[0]) && c[1] !== null).sort((a, b) => a[0] - b[0]),
      pos: (posizioni || []).map((p) => [t(p.date), num(p.x), num(p.y)])
        .filter((p) => Number.isFinite(p[0]) && p[1] !== null && p[2] !== null && (p[1] !== 0 || p[2] !== 0)).sort((a, b) => a[0] - b[0])
    };
  }

  const MANCA = 'Per questo giro la telemetria non c’è o è incompleta. Scegli un altro giro.';

  // valore per interpolazione in una serie ordinata (xs crescente)
  function interpola(xs, ys, x) {
    let a = 0, b = xs.length - 1;
    if (x <= xs[a]) return ys[a];
    if (x >= xs[b]) return ys[b];
    while (b - a > 1) { const m = (a + b) >> 1; if (xs[m] <= x) a = m; else b = m; }
    const q = xs[b] === xs[a] ? 0 : (x - xs[a]) / (xs[b] - xs[a]);
    return ys[a] + (ys[b] - ys[a]) * q;
  }

  function preparaGiro(giro, dati) {
    const dur = giro.dur;
    const c = (dati && dati.auto) || [];
    const dentro = c.filter((x) => x[0] > 0 && x[0] < dur);
    if (dentro.length < Math.max(40, dur * 1.8)) throw new Error(MANCA);
    const ts = c.map((x) => x[0]);
    const colonna = (i) => c.map((x) => (x[i] === null ? 0 : x[i]));
    const vel = colonna(1);
    const bordo = (tt) => {
      const vicino = c.reduce((a, x) => (Math.abs(x[0] - tt) < Math.abs(a[0] - tt) ? x : a), c[0]);
      return [tt, interpola(ts, vel, tt), vicino[2], vicino[3], vicino[4]];
    };
    const campioni = [bordo(0)].concat(dentro, [bordo(dur)]);
    let buco = 0, bucoA = 0;
    const s = [0];
    for (let i = 1; i < campioni.length; i++) {
      const dt = campioni[i][0] - campioni[i - 1][0];
      if (dt > buco) { buco = dt; bucoA = i; }
      s.push(s[i - 1] + ((campioni[i][1] + campioni[i - 1][1]) / 7.2) * dt);   // km/h -> m/s, media dei due
    }
    if (buco > 5) throw new Error(MANCA);
    const lunghezza = s[s.length - 1];
    if (!(lunghezza > 1500)) throw new Error(MANCA);
    return { dur, sett: giro.sett, campioni, t: campioni.map((x) => x[0]), s, lunghezza, buco, bucoDa: s[Math.max(0, bucoA - 1)] / lunghezza, pos: (dati && dati.pos) || [] };
  }

  // ---------- sincronia: l'ora di inizio giro di OpenF1 e' solo indicativa (puo' sbagliare di un secondo) ----------
  // Traguardo e fine dei settori sono gli stessi punti della pista per tutti: si cerca di quanto spostare l'orologio
  // del secondo giro perche' in quei momenti i due piloti risultino nello stesso posto.
  function sfasamento(giroA, datiA, giroB, datiB) {
    const serie = (d) => { const p = (d && d.pos) || []; return p.length < 40 ? null : { t: p.map((x) => x[0]), x: p.map((x) => x[1]), y: p.map((x) => x[2]) }; };
    const a = serie(datiA), b = serie(datiB);
    if (!a || !b) return null;
    const momenti = (g) => {
      const m = [0, g.dur];
      if (g.sett[0] !== null) { m.push(g.sett[0]); if (g.sett[1] !== null) m.push(g.sett[0] + g.sett[1]); }
      return m;
    };
    const ma = momenti(giroA), mb = momenti(giroB), n = Math.min(ma.length, mb.length);
    const qui = [];
    for (let i = 0; i < n; i++) qui.push([interpola(a.t, a.x, ma[i]), interpola(a.t, a.y, ma[i]), mb[i]]);
    let meglio = 0, minimo = Infinity;
    for (let k = -250; k <= 250; k++) {
      const tau = k / 100;
      let somma = 0;
      for (const p of qui) somma += Math.hypot(interpola(b.t, b.x, p[2] + tau) - p[0], interpola(b.t, b.y, p[2] + tau) - p[1]);
      if (somma < minimo) { minimo = somma; meglio = tau; }
    }
    return meglio;
  }
  const sposta = (dati, tau) => ({ auto: dati.auto.map((c) => [c[0] - tau].concat(c.slice(1))), pos: dati.pos.map((p) => [p[0] - tau, p[1], p[2]]) });

  // ---------- confronto: stessa griglia di distanza per i due giri ----------
  function confronta(giroA, datiA, giroB, datiB) {
    const tau = sfasamento(giroA, datiA, giroB, datiB);
    const A = preparaGiro(giroA, datiA), B = preparaGiro(giroB, tau ? sposta(datiB, tau) : datiB);
    const L = (A.lunghezza + B.lunghezza) / 2;
    // I tempi dei settori sono ufficiali: li si usa per allineare i due giri (la distanza calcolata dalla velocita'
    // sbaglia di qualche decina di metri, e senza allineamento il distacco a meta' giro sarebbe falsato).
    const conSettori = [A, B].every((g) => g.sett.every((x) => x !== null) && Math.abs(g.sett[0] + g.sett[1] + g.sett[2] - g.dur) < 0.06);
    let confini = [];
    if (conSettori) {
      confini = [1, 2].map((k) => {
        const quota = [A, B].map((g) => interpola(g.t, g.s, g.sett.slice(0, k).reduce((a, x) => a + x, 0)) / g.lunghezza);
        return ((quota[0] + quota[1]) / 2) * L;
      });
    }
    [A, B].forEach((g) => {
      const da = [0], a = [0];
      confini.forEach((d, i) => { da.push(interpola(g.t, g.s, g.sett.slice(0, i + 1).reduce((x, y) => x + y, 0))); a.push(d); });
      da.push(g.lunghezza); a.push(L);
      g.u = g.s.map((x) => interpola(da, a, x));
    });

    const griglia = Array.from({ length: PUNTI }, (_, i) => (L * i) / (PUNTI - 1));
    const suGriglia = (g) => {
      const col = (i) => g.campioni.map((x) => (x[i] === null ? 0 : x[i]));
      const vel = col(1), gas = col(3);
      let j = 0;
      const o = { t: [], v: [], marcia: [], gas: [], freno: [] };
      griglia.forEach((d) => {
        while (j < g.u.length - 2 && g.u[j + 1] <= d) j++;
        const vicino = d - g.u[j] <= g.u[j + 1] - d ? j : j + 1;   // marcia e freno: il campione piu' vicino, senza inventare mezzi valori
        o.t.push(interpola(g.u, g.t, d));
        o.v.push(interpola(g.u, vel, d));
        o.gas.push(Math.max(0, Math.min(100, interpola(g.u, gas, d))));
        o.marcia.push(g.campioni[vicino][2] || 0);
        o.freno.push(g.campioni[vicino][4] || 0);
      });
      o.t[0] = 0; o.t[PUNTI - 1] = g.dur;
      o.vmax = Math.round(Math.max.apply(null, g.campioni.map((x) => x[1])));
      o.dur = g.dur; o.sett = g.sett;
      return o;
    };
    const a = suGriglia(A), b = suGriglia(B);
    const distacco = griglia.map((_, i) => b.t[i] - a.t[i]);   // positivo = il primo pilota e' davanti

    // mappa: la traiettoria del primo pilota (in mancanza, del secondo)
    const traccia = (g, o) => {
      if (g.pos.length < 40) return null;
      const ts = g.pos.map((p) => p[0]), xs = g.pos.map((p) => p[1]), ys = g.pos.map((p) => p[2]);
      return o.t.map((t) => [interpola(ts, xs, t), interpola(ts, ys, t)]);
    };
    const avvisi = [];
    [A, B].forEach((g, i) => { if (g.buco > 1.2) avvisi.push({ chi: i, km: (g.bucoDa * L) / 1000 }); });
    return { L, griglia, a, b, distacco, mappa: traccia(A, a) || traccia(B, b), confini, avvisi, sincronia: tau };
  }

  // ---------- tratti di pista: chi li ha percorsi in meno tempo ----------
  function dominio(c, quanti) {
    const n = quanti || 28;
    const tratti = [];
    for (let k = 0; k < n; k++) {
      const i0 = Math.round((k * (PUNTI - 1)) / n), i1 = Math.round(((k + 1) * (PUNTI - 1)) / n);
      const g = c.distacco[i1] - c.distacco[i0];
      tratti.push({ i0, i1, guadagno: g, chi: Math.abs(g) < 0.008 ? null : g > 0 ? 0 : 1 });
    }
    return tratti;
  }

  // ---------- i tre punti dove si fa la differenza ----------
  function perche(c, i0, i1, vince) {
    const w = vince === 0 ? c.a : c.b, l = vince === 0 ? c.b : c.a;
    const passo = c.L / (PUNTI - 1);
    const fetta = (o, k) => o[k].slice(i0, i1 + 1);
    const minimo = (o) => Math.min.apply(null, fetta(o, 'v'));
    const massimo = (o) => Math.max.apply(null, fetta(o, 'v'));
    const motivi = [];
    const frenata = (o) => { const i = fetta(o, 'freno').indexOf(1); return i < 0 ? null : i * passo; };
    const fw = frenata(w), fl = frenata(l);
    const curva = massimo(l) - minimo(l) > 40;
    if (curva) {
      if (fw !== null && fl !== null && fw - fl >= 20) motivi.push('frena più tardi (circa ' + Math.round((fw - fl) / 10) * 10 + ' m)');
      else if (fw === null && fl !== null) motivi.push('non tocca il freno dove l’altro frena');
      const dv = minimo(w) - minimo(l);
      if (dv >= 5) motivi.push('porta più velocità in curva (' + Math.round(dv) + ' km/h in più nel punto più lento)');
      const gas = (o) => {
        const v = fetta(o, 'v'); const lento = v.indexOf(Math.min.apply(null, v));
        const g = fetta(o, 'gas'); for (let i = lento; i < g.length; i++) if (g[i] >= 95) return i * passo;
        return null;
      };
      const gw = gas(w), gl = gas(l);
      if (gw !== null && gl !== null && gl - gw >= 25) motivi.push('torna prima a tutto gas');
    }
    const dmax = massimo(w) - massimo(l);
    if (dmax >= 4) motivi.push('arriva più veloce (' + Math.round(dmax) + ' km/h in più)');
    if (!motivi.length) {
      const media = (o) => fetta(o, 'v').reduce((a, x) => a + x, 0) / (i1 - i0 + 1);
      const dm = media(w) - media(l);
      motivi.push(dm >= 1.5 ? 'è un po’ più veloce per tutto il tratto' : 'piccole differenze sparse');
    }
    return motivi.slice(0, 2);
  }

  function puntiChiave(c) {
    const largo = Math.max(10, Math.round((300 / c.L) * (PUNTI - 1)));   // finestre di circa 300 m
    const finestre = [];
    for (let i = 0; i + largo < PUNTI; i += 3) finestre.push({ i0: i, i1: i + largo, g: c.distacco[i + largo] - c.distacco[i] });
    finestre.sort((x, y) => Math.abs(y.g) - Math.abs(x.g));
    const scelte = [];
    for (const f of finestre) {
      if (Math.abs(f.g) < 0.02) break;
      if (scelte.some((s) => f.i0 < s.i1 && f.i1 > s.i0)) continue;
      scelte.push(f);
      if (scelte.length === 3) break;
    }
    return scelte.sort((x, y) => x.i0 - y.i0).map((f) => {
      const vince = f.g > 0 ? 0 : 1;
      const centro = Math.round((f.i0 + f.i1) / 2);
      const d = c.griglia[centro];
      return {
        i0: f.i0, i1: f.i1, centro, vince, secondi: Math.abs(f.g), km: d / 1000,
        settore: c.confini.length ? (d < c.confini[0] ? 1 : d < c.confini[1] ? 2 : 3) : null,
        motivi: perche(c, f.i0, f.i1, vince)
      };
    });
  }

  // ======================================================================================
  // (2) SCARICO E MEMORIA (separata dalla differita; al massimo MAX_GIRI giri salvati)
  // ======================================================================================
  const MAX_GIRI = 40;
  const memoria = {
    db: null,
    apri() {
      if (this.db) return this.db;
      this.db = new Promise((ok) => {
        try {
          const r = indexedDB.open('pitwall-telemetria', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('dati');
          r.onsuccess = () => ok(r.result);
          r.onerror = () => ok(null);
        } catch (e) { ok(null); }
      });
      return this.db;
    },
    async fai(modo, azione) {
      const db = await this.apri(); if (!db) return null;
      return new Promise((ok) => {
        try {
          const t = db.transaction('dati', modo);
          const q = azione(t.objectStore('dati'));
          t.oncomplete = () => ok(q && q.result !== undefined ? q.result : null);
          t.onerror = () => ok(null); t.onabort = () => ok(null);
        } catch (e) { ok(null); }
      });
    },
    leggi(k) { return this.fai('readonly', (s) => s.get(k)); },
    async scrivi(k, v) {
      await this.fai('readwrite', (s) => s.put(Object.assign({ quando: Date.now() }, v), k));
      if (k[0] !== 't') return;
      const chiavi = ((await this.fai('readonly', (s) => s.getAllKeys())) || []).filter((x) => x[0] === 't');
      if (chiavi.length <= MAX_GIRI) return;
      const eta = [];
      for (const x of chiavi) { const r = await this.leggi(x); eta.push([x, r ? r.quando : 0]); }
      eta.sort((a, b) => a[1] - b[1]);
      for (const [x] of eta.slice(0, chiavi.length - MAX_GIRI)) await this.fai('readwrite', (s) => s.delete(x));
    }
  };

  // piloti, giri e messaggi della sessione (riusa la copia della differita se c'e')
  async function infoSessione(diff, sessione, avanza) {
    const k = sessione.session_key;
    const salvata = await memoria.leggi('s' + k);
    const completa = salvata && salvata.quando > Date.parse(sessione.date_end) + 36 * 3600000;
    if (salvata && (completa || Date.now() - salvata.quando < 3600000)) return salvata.info;
    const raw = await diff.dallaMemoria(k);
    if (raw && raw.giri && raw.giri.length) return { sessione, piloti: raw.piloti, giri: raw.giri, controllo: raw.controllo };
    try {
      const info = { sessione };
      const voci = [['piloti', 'drivers', 'piloti'], ['giri', 'laps', 'tempi'], ['controllo', 'race_control', 'giri cancellati']];
      for (const [nome, endpoint, testo] of voci) {
        avanza('Scarico ' + testo + '…');
        info[nome] = await diff.chiedi(endpoint, { session_key: k });
      }
      if (!info.giri.length) throw new Error('Per questa sessione non ci sono ancora i tempi: riprova più tardi.');
      await memoria.scrivi('s' + k, { info });
      return info;
    } catch (e) {
      if (salvata) return salvata.info;
      throw e;
    }
  }

  async function datiGiro(diff, chiaveSessione, numeroPilota, giro, avanza) {
    const k = 't' + chiaveSessione + '-' + numeroPilota + '-' + giro.n;
    const salvato = await memoria.leggi(k);
    if (salvato) return salvato.dati;
    const iso = (ms) => new Date(ms).toISOString().slice(0, 23);
    const t0 = Date.parse(giro.inizio);
    const filtro = { session_key: chiaveSessione, driver_number: numeroPilota, 'date>': iso(t0 - 4000), 'date<': iso(t0 + giro.dur * 1000 + 4000) };
    avanza('Scarico la telemetria…');
    const auto = await diff.chiedi('car_data', filtro);
    avanza('Scarico la posizione in pista…');
    const pos = await diff.chiedi('location', filtro);
    const dati = compatta(giro, auto, pos);
    if (dati.auto.length < 40) throw new Error(MANCA);
    await memoria.scrivi(k, { dati });
    return dati;
  }

  // ======================================================================================
  // (3) SPIEGAZIONE CON GEMINI (chiave di chi usa l'app, tenuta solo sul suo dispositivo)
  // ======================================================================================
  const MODELLI = ['gemini-flash-lite-latest', 'gemini-flash-latest'];

  // al modello vanno SOLO numeri gia' calcolati dall'app (dati pubblici di gara, nessun dato personale)
  function domanda(sessioneTesto, nomi, c, punti) {
    const g = (o, chi) => ({ pilota: chi, tempo: fmtGiro(o.dur), settori: o.sett, velocitaMassima: o.vmax });
    const fatti = {
      sessione: sessioneTesto,
      primo: g(c.a, nomi[0]), secondo: g(c.b, nomi[1]),
      puntiPrincipali: punti.map((p) => ({ distanzaDalVia: virgola(p.km, 1) + ' km', settore: p.settore, guadagna: nomi[p.vince], secondi: Math.round(p.secondi * 1000) / 1000, cosaSiVede: p.motivi }))
    };
    return 'Sei un ingegnere di pista che spiega a un tifoso, in italiano semplice, il confronto tra due giri di Formula 1.\n' +
      'Usa SOLO i dati qui sotto: non inventare nomi di curve, gomme, meteo, assetti o cause che non compaiono.\n' +
      'Sono SOLO due giri messi a confronto: non parlare di pole position, griglia, classifica, vittorie o risultati della sessione, perché non li conosci. ' +
      'Chiama i piloti con le sigle date. Scrivi i numeri in cifre (per esempio 0,23 s e 7 km/h), mai in lettere.\n' +
      'Scrivi al massimo 5 frasi brevi, senza elenchi, senza titoli, senza grassetto. Spiega chi è più veloce, dove e come. ' +
      'La telemetria ha circa 4 letture al secondo: usa "circa" per le distanze.\n\nDATI:\n' + JSON.stringify(fatti);
  }

  async function chiediGemini(chiave, testo, opz) {
    const o = opz || {};
    const cerca = o.fetch || ((u, r) => fetch(u, r));
    const dormi = o.dormi || ((x) => new Promise((r) => setTimeout(r, x)));
    let ultimo = 'Gemini è occupato: riprova tra poco.';
    for (let giro = 0; giro < 2; giro++) {
      for (const modello of MODELLI) {
        let r;
        try {
          r = await cerca('https://generativelanguage.googleapis.com/v1beta/models/' + modello + ':generateContent', {
            method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chiave },
            body: JSON.stringify({ contents: [{ parts: [{ text: testo }] }], generationConfig: { temperature: 0.3 } })
          });
        } catch (e) { throw new Error('Non riesco a contattare Gemini: controlla internet.'); }
        if (r.status === 400 || r.status === 401 || r.status === 403) { const e = new Error('La chiave Gemini non va: controllala e incollala di nuovo.'); e.chiave = true; throw e; }
        if (r.status === 429) { ultimo = 'Il limite gratuito di Gemini è finito per ora: riprova più tardi.'; continue; }
        if (!r.ok) continue;
        const j = await r.json();
        const parti = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
        const risposta = (parti || []).map((p) => p.text || '').join('').replace(/\*\*|__|^#+\s*/gm, '').trim();
        if (risposta) return risposta;
      }
      if (giro === 0) await dormi(2500);
    }
    throw new Error(ultimo);
  }

  const api = { PUNTI, sfasamento, elencoGiri, compatta, preparaGiro, confronta, dominio, puntiChiave, domanda, chiediGemini, infoSessione, datiGiro, memoria, fmtGiro, interpola };
  if (typeof window !== 'undefined') window.PitwallTeleDati = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();

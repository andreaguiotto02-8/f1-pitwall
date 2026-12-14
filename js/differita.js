/*
 * Fonte DIFFERITA: rigioca sessioni GIA' FINITE (prove, qualifiche, gara) con dati VERI e gratuiti di OpenF1
 * (https://openf1.org, dati sotto licenza CC BY-NC-SA 4.0: uso personale, non commerciale, citando la fonte).
 *
 * - Nessun abbonamento, nessuna chiave, nessuna protezione aggirata: sono le API pubbliche e gratuite di OpenF1.
 * - I dati vengono scaricati DAL BROWSER di chi usa l'app (mai da noi, mai messi nel sito) e tenuti in memoria
 *   del telefono (IndexedDB) per rigiocarli senza rete. Poche richieste, una ogni ~2 s (limite gratuito: 30/minuto).
 * - Lo stato prodotto e' lo stesso "stato normalizzato" della demo: l'interfaccia non vede la differenza.
 *
 * Il file e' diviso in tre parti: (1) modello (calcolo puro, provato anche con node), (2) scarico e memoria,
 * (3) lettore che avanza nel tempo come la demo.
 */
(function () {
  'use strict';

  const MESCOLE = { SOFT: 'S', MEDIUM: 'M', HARD: 'H', INTERMEDIATE: 'I', WET: 'W' };
  const valido = (x) => x !== null && x !== undefined && Number.isFinite(x);
  const numero = (x) => (x === null || x === undefined || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));
  const ms = (iso) => (iso ? Date.parse(iso) : NaN);
  const mediana = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : null; };

  function tipoSessione(s) {
    const n = String(s.session_name || '').toLowerCase();
    const t = String(s.session_type || '').toLowerCase();
    if (n.includes('sprint qualifying') || n.includes('sprint shootout')) return 'qualifiche';
    if (n.includes('sprint')) return 'gara';
    if (t === 'practice' || n.startsWith('practice')) return 'prove';
    if (t === 'qualifying' || n.includes('qualifying')) return 'qualifiche';
    return 'gara';
  }
  function nomeSessione(s) {
    const n = String(s.session_name || '');
    const m = /^Practice (\d)/i.exec(n);
    if (m) return 'Prove libere ' + m[1];
    if (/sprint (qualifying|shootout)/i.test(n)) return 'Qualifiche Sprint';
    if (/^qualifying/i.test(n)) return 'Qualifiche';
    if (/^sprint/i.test(n)) return 'Sprint';
    if (/^race/i.test(n)) return 'Gara';
    return n || 'Sessione';
  }

  // ======================================================================================
  // (1) MODELLO: dai dati grezzi di OpenF1 a una "linea del tempo" interrogabile
  // ======================================================================================
  function costruisci(raw) {
    const sess = raw.sessione || {};
    const tipo = tipoSessione(sess);
    const ctrl = (raw.controllo || []).map((m) => Object.assign({}, m, { ms: ms(m.date) }))
      .filter((m) => Number.isFinite(m.ms)).sort((a, b) => a.ms - b.ms);

    // zero della sessione = "SESSION STARTED" (o il primo giro)
    const avvii = ctrl.filter((m) => m.category === 'SessionStatus' && /STARTED/i.test(m.message));
    let t0 = avvii.length ? avvii[0].ms : Infinity;
    if (!Number.isFinite(t0)) (raw.giri || []).forEach((l) => { const x = ms(l.date_start); if (x < t0) t0 = x; });
    if (!Number.isFinite(t0)) t0 = ms(sess.date_start) || Date.now();
    const sec = (iso) => (ms(iso) - t0) / 1000;

    // ---------- piloti ----------
    const piloti = {};
    const nuovoPilota = (n, p) => {
      p = p || {};
      piloti[n] = {
        numero: n,
        sigla: p.name_acronym || String(n),
        nome: [p.first_name, p.last_name].filter(Boolean).join(' ') || p.full_name || String(n),
        squadra: p.team_name || '',
        colore: p.team_colour ? '#' + p.team_colour : '#888888',
        giri: [], stint: [], soste: [], griglia: null, dnf: false, dns: false, giriUfficiali: null, ritiroT: null
      };
      return piloti[n];
    };
    (raw.piloti || []).forEach((p) => nuovoPilota(p.driver_number, p));
    const pil = (n) => piloti[n] || nuovoPilota(n);

    // ---------- risultato ufficiale (ritiri, numero di giri, tempo totale) ----------
    const risultato = raw.risultato || [];
    risultato.forEach((r) => {
      const d = pil(r.driver_number);
      d.dnf = !!r.dnf; d.dns = !!r.dns;
      d.giriUfficiali = numero(r.number_of_laps);
      d.posUfficiale = numero(r.position);
      d.tempoUfficiale = typeof r.duration === 'number' ? r.duration : null;
    });
    const bandieraRossa = ctrl.some((m) => m.category === 'Flag' && String(m.flag).toUpperCase() === 'RED');

    // ---------- giri ----------
    const perPilota = {};
    (raw.giri || []).forEach((l) => { (perPilota[l.driver_number] = perPilota[l.driver_number] || []).push(l); });
    Object.keys(perPilota).forEach((k) => {
      const d = pil(Number(k));
      const lista = perPilota[k].slice().sort((a, b) => a.lap_number - b.lap_number);
      let precedente = null;
      const giri = [];
      lista.forEach((l) => {
        let s = sec(l.date_start);
        if (!Number.isFinite(s)) s = precedente && precedente.end !== null ? precedente.end : NaN;
        const g = {
          n: l.lap_number, s, dur: numero(l.lap_duration),
          sett: [numero(l.duration_sector_1), numero(l.duration_sector_2), numero(l.duration_sector_3)],
          out: !!l.is_pit_out_lap, end: null, canc: false, cancT: null, stato: 'vuoto', sst: [null, null, null], sct: [null, null, null]
        };
        // fuori dalla gara il "tempo" di un giro di uscita dai box comprende l'attesa nel garage: non e' un tempo vero
        if (tipo !== 'gara' && g.out) g.dur = null;
        giri.push(g); precedente = g;
      });
      // primo giro senza data di partenza: la si ricava dal giro successivo
      for (let i = giri.length - 1; i >= 0; i--) {
        if (Number.isFinite(giri[i].s)) continue;
        const somma = giri[i].sett.reduce((x, y) => x + (y || 0), 0);
        giri[i].s = giri[i + 1] ? giri[i + 1].s - (giri[i].dur || somma || 90) : 0;
      }
      // giri mancanti nei dati (buco di OpenF1). Caso tipico, verificato: nel record PRIMA del buco c'e' il tempo del giro
      // mancante (somma dei settori compresa), con la data di partenza del giro precedente. Quindi il giro mancante prende
      // quel tempo, e il giro prima si stima dalle date (precisione di circa 0,2 s, segnato "stimato").
      if (tipo === 'gara') {
        const vuoto = () => ({ dur: null, sett: [null, null, null], out: false, end: null, canc: false, cancT: null, stato: 'vuoto', sst: [null, null, null], sct: [null, null, null] });
        for (let i = 0; i + 1 < giri.length; i++) {
          const a = giri[i], b = giri[i + 1], buchi = b.n - a.n - 1;
          if (buchi <= 0 || a.dur === null) continue;
          if (buchi === 1) {
            const stimaA = Math.max(30, (b.s - a.s) - a.dur);
            const perso = Object.assign(vuoto(), { n: a.n + 1, s: a.s + stimaA, dur: a.dur, sett: a.sett.slice() });
            a.dur = Math.round(stimaA * 1000) / 1000; a.durStima = stimaA; a.stimato = true; a.sett = [null, null, null];
            giri.splice(i + 1, 0, perso);
          } else {
            const parte = ((b.s - (a.s + a.dur)) / buchi);
            for (let q = 1; q <= buchi; q++) giri.splice(i + q, 0, Object.assign(vuoto(), { n: a.n + q, s: a.s + a.dur + parte * (q - 1), durStima: parte, stimato: true }));
          }
          i += buchi;
        }
      }
      giri.forEach((g, i) => {
        const prossimo = giri[i + 1];
        const somma = g.sett.reduce((a, x) => a + (x || 0), 0);
        const tre = g.sett.every((x) => x !== null);
        if (g.stimato && g.durStima !== undefined) g.end = g.s + g.durStima;
        else if (g.dur !== null) g.end = g.s + g.dur;
        else if (prossimo && (tipo === 'gara' || prossimo.s - g.s <= 220)) g.end = prossimo.s;
        else if (tre) g.end = g.s + somma;
        else if (prossimo) g.end = g.s + Math.max(somma, 20);
        else if (tipo !== 'gara') g.end = g.s + Math.max(somma, 20) + 5;   // ultimo giro di rientro dopo la bandiera a scacchi: conta come giro
        else g.end = null;
      });
      d.giri = giri;
      d.perNumero = {};
      giri.forEach((g) => { d.perNumero[g.n] = g; });
      const ultimo = giri[giri.length - 1];
      d.fine = (n) => (d.perNumero[n] ? d.perNumero[n].end : null);
      if (ultimo && ultimo.end === null) d.ritiroT = ultimo.s + ultimo.sett.reduce((a, x) => a + (x || 0), 0) + 3;
    });
    Object.keys(piloti).forEach((k) => {
      const d = piloti[k];
      if (!d.fine) { d.perNumero = {}; d.fine = () => null; }
    });

    // ---------- gara: tempi di arrivo in cumulativo ----------
    // Le date dei giri hanno qualche decimo di rumore e il primo giro di OpenF1 e' misurato dal semaforo (supera il tempo
    // ufficiale di 0,3-0,5 s). Si ricostruiscono quindi i passaggi sul traguardo sommando i tempi dei giri:
    //  - chi ha il tempo totale ufficiale (arrivato a pieni giri): si parte DALLA FINE, cosi' l'ultimo passaggio coincide col tempo ufficiale
    //    (vale anche per chi e' partito dai box);
    //  - gli altri (doppiati, ritirati): si parte dal primo giro corretto con lo scarto medio (oppure, se partiti dai box,
    //    dalla data di partenza del secondo giro).
    // Con la bandiera rossa le soste lunghe falserebbero le somme: li' restano le date.
    let correzioneGiro1 = 0;
    if (tipo === 'gara' && !bandieraRossa) {
      const durata = (g, prossimo) => (g.dur !== null ? g.dur : g.durStima !== undefined ? g.durStima : (prossimo ? prossimo.s - g.s : null));
      const partenzaNormale = (d) => d.giri.length && d.giri[0].n === 1 && d.giri[0].s >= -1 && d.giri[0].s < 5;
      const completo = (d, N) => { for (let n = 1; n <= N; n++) if (!d.perNumero[n] || durata(d.perNumero[n], d.perNumero[n + 1]) === null) return false; return true; };
      const delta = {};
      const noti = [];
      Object.keys(piloti).forEach((k) => {
        const d = piloti[k];
        if (d.tempoUfficiale === null || !d.giri.length || !partenzaNormale(d)) return;
        const N = d.giriUfficiali || d.giri.length;
        if (!completo(d, N)) return;
        let somma = 0;
        for (let n = 1; n <= N; n++) somma += durata(d.perNumero[n], d.perNumero[n + 1]);
        const dl = somma - d.tempoUfficiale;
        if (dl > -0.1 && dl < 1.5) { delta[k] = dl; noti.push(dl); }
      });
      correzioneGiro1 = noti.length ? noti.reduce((a, x) => a + x, 0) / noti.length : 0;
      Object.keys(piloti).forEach((k) => {
        const d = piloti[k];
        if (!d.giri.length) return;
        const N = d.giriUfficiali || d.giri.length;
        const normale = partenzaNormale(d);
        d.correzioneGiro1 = delta[k] !== undefined ? delta[k] : correzioneGiro1;
        if (d.tempoUfficiale !== null && !d.dnf && completo(d, N)) {
          // all'indietro dal tempo ufficiale
          let fine = d.tempoUfficiale;
          for (let n = N; n >= 1; n--) {
            const g = d.perNumero[n];
            g.end = fine; g.cumulativo = true;
            fine -= durata(g, d.perNumero[n + 1]);
          }
          const g1 = d.perNumero[1];
          if (normale && g1.dur !== null) g1.dur = Math.round(g1.end * 1000) / 1000;
          return;
        }
        // in avanti
        let cum = null;
        d.giri.forEach((g, i) => {
          const prossimo = d.giri[i + 1];
          const dur = durata(g, prossimo);
          if (dur === null || dur === undefined) { cum = null; return; }
          if (g.n === 1) {
            if (normale) { if (g.dur !== null) g.dur = Math.round((g.dur - d.correzioneGiro1) * 1000) / 1000; cum = Math.max(0, g.s) + (g.dur !== null ? g.dur : dur - d.correzioneGiro1); }
            else cum = prossimo ? prossimo.s : g.s + dur;     // partito dai box: il primo giro finisce quando parte il secondo
          } else if (cum === null) return;
          else cum += dur;
          g.end = cum; g.cumulativo = true;
        });
      });
    }

    // ---------- tempi cancellati (limiti pista) ----------
    ctrl.forEach((m) => {
      const x = /CAR (\d+) \([A-Z0-9]+\) (?:TIME (\d+:\d{2}\.\d{3}|\d+\.\d{3}) )?(?:LAP )?DELETED/i.exec(m.message || '');
      if (!x) return;
      const d = piloti[Number(x[1])];
      if (!d) return;
      const quando = (m.ms - t0) / 1000;
      let g = null;
      if (x[2]) {
        const parti = x[2].split(':');
        const valore = parti.length === 2 ? Number(parti[0]) * 60 + Number(parti[1]) : Number(parti[0]);
        const lap = /\bLAP (\d+)\b/.exec(m.message);
        const candidati = d.giri.filter((l) => l.dur !== null && Math.abs(l.dur - valore) < 0.0015 && !l.canc);
        g = (lap && candidati.find((l) => l.n === Number(lap[1]))) || candidati[0] || null;
      } else {
        // "LAP DELETED ... (NEXT LAP PIT)": l'ultimo giro concluso prima del messaggio
        const prima = d.giri.filter((l) => l.end !== null && l.end <= quando + 3 && !l.canc);
        g = prima[prima.length - 1] || null;
      }
      if (g) { g.canc = true; g.cancT = quando; }
    });

    // ---------- gomme e soste ----------
    (raw.stint || []).forEach((s) => {
      pil(s.driver_number).stint.push({ n: s.stint_number, a: s.lap_start, b: s.lap_end, mescola: MESCOLE[String(s.compound || '').toUpperCase()] || '?', eta0: numero(s.tyre_age_at_start) || 0 });
    });
    (raw.soste || []).forEach((p) => {
      const d = pil(p.driver_number);
      const uscita = sec(p.date);
      const corsia = numero(p.lane_duration) !== null ? numero(p.lane_duration) : numero(p.pit_duration);
      d.soste.push({ giro: p.lap_number, uscita, entrata: uscita - (corsia !== null ? corsia : 25), durata: corsia, stop: numero(p.stop_duration), conTempo: corsia !== null });
    });
    Object.keys(piloti).forEach((k) => {
      const d = piloti[k];
      d.stint.sort((a, b) => a.n - b.n);
      d.soste.sort((a, b) => a.uscita - b.uscita);
      d.stint.forEach((s, i) => {
        if (i === 0) { s.da = -Infinity; return; }
        const sosta = d.soste.find((p) => p.giro === s.a - 1);
        const g = d.perNumero[s.a];
        s.da = sosta ? sosta.uscita : (g ? g.s : -Infinity);
      });
      // "in-lap": giro seguito da un giro di uscita dai box (prove e qualifiche) o con sosta (gara)
      d.giri.forEach((g, i) => {
        const prossimo = d.giri[i + 1];
        g.rientro = (prossimo ? prossimo.out : false) || d.soste.some((p) => p.giro === g.n && p.conTempo && tipo === 'gara');
      });
    });

    // ---------- settori: colore al momento in cui sono stati chiusi ----------
    const evS = [[], [], []];
    Object.keys(piloti).forEach((k) => {
      const d = piloti[k];
      d.giri.forEach((g) => {
        if (g.out) return;
        let cum = g.s;
        for (let j = 0; j < 3; j++) {
          if (g.sett[j] === null) break;
          cum += g.sett[j];
          evS[j].push({ d, g, v: g.sett[j], ct: cum, j });
        }
      });
    });
    evS.forEach((lista) => {
      lista.sort((a, b) => a.ct - b.ct);
      let tutti = Infinity, chi = null;
      const personali = new Map();
      lista.forEach((e) => {
        const mio = personali.has(e.d) ? personali.get(e.d) : Infinity;
        e.stato = e.v <= tutti ? 'viola' : e.v <= mio ? 'verde' : 'giallo';
        e.g.sst[e.j] = e.stato; e.g.sct[e.j] = e.ct;
        if (e.v < tutti) { tutti = e.v; chi = e.d; }
        if (e.v < mio) personali.set(e.d, e.v);
        e.migliore = tutti; e.di = chi;
      });
    });

    // ---------- giri: colore del tempo, giro veloce nel tempo ----------
    let evG = [];
    let migliorFinale = null;
    const costruisciEventiGiri = () => {
    evG = [];
    Object.keys(piloti).forEach((k) => {
      piloti[k].giri.forEach((g) => { if (g.dur !== null && g.end !== null) evG.push({ d: piloti[k], g, ct: g.end }); });
    });
    evG.sort((a, b) => a.ct - b.ct);
    {
      let tutti = Infinity, chi = null, giro = null;
      const personali = new Map();
      evG.forEach((e) => {
        if (e.g.canc) { e.g.stato = 'cancellato'; e.migliore = tutti; e.di = chi; e.giro = giro; return; }
        const mio = personali.has(e.d) ? personali.get(e.d) : Infinity;
        e.g.stato = e.g.dur <= tutti ? 'viola' : e.g.dur <= mio ? 'verde' : 'giallo';
        if (e.g.dur < tutti) { tutti = e.g.dur; chi = e.d; giro = e.g.n; }
        if (e.g.dur < mio) personali.set(e.d, e.g.dur);
        e.migliore = tutti; e.di = chi; e.giro = giro;
      });
    }
    migliorFinale = evG.length ? evG[evG.length - 1].migliore : null;
    };
    costruisciEventiGiri();

    // ---------- durata della sessione ----------
    let fineSessione = 0;
    Object.keys(piloti).forEach((k) => piloti[k].giri.forEach((g) => { if (g.end !== null && g.end > fineSessione) fineSessione = g.end; }));
    const finiti = ctrl.filter((m) => m.category === 'SessionStatus' && /FINISHED|ENDED/i.test(m.message));
    const fineUfficiale = finiti.length ? (finiti[finiti.length - 1].ms - t0) / 1000 : null;
    const durata = Math.max(fineSessione, fineUfficiale || 0) + 20;

    // ---------- fasi (Q1/Q2/Q3, oppure una sola) ----------
    let fasi = [];
    if (tipo === 'qualifiche') {
      for (let p = 1; p <= 3; p++) {
        const ini = ctrl.find((m) => m.category === 'SessionStatus' && /STARTED/i.test(m.message) && m.qualifying_phase === p);
        if (!ini) continue;
        const fin = ctrl.find((m) => m.category === 'SessionStatus' && /FINISHED|ENDED/i.test(m.message) && m.qualifying_phase === p && m.ms >= ini.ms);
        fasi.push({ p, ini: (ini.ms - t0) / 1000, fin: fin ? (fin.ms - t0) / 1000 : durata });
      }
    }
    if (!fasi.length) fasi = [{ p: 1, ini: 0, fin: fineUfficiale !== null ? fineUfficiale : durata }];
    const nFasi = tipo === 'qualifiche' ? fasi.length : 1;

    // ---------- allineamento al risultato ufficiale (prove e qualifiche) ----------
    // OpenF1 a volte perde il tempo di un giro (es. sessione interrotta con bandiera rossa) o non segnala una cancellazione:
    // il risultato ufficiale dice qual e' il miglior tempo valido di ogni fase, e i giri si riallineano a quello.
    let ricostruiti = 0;
    if (tipo !== 'gara') {
      const uff = {};
      risultato.forEach((r) => { uff[r.driver_number] = Array.isArray(r.duration) ? r.duration : [r.duration]; });
      Object.keys(piloti).forEach((k) => {
        const d = piloti[k];
        const D = uff[k];
        if (!D) return;
        fasi.forEach((f, q) => {
          const ufficiale = numero(D[q]);
          if (ufficiale === null) {
            // nessun tempo ufficiale in questa fase, ma il pilota ne ha in un'altra (risultato affidabile): i giri chiusi dopo la
            // bandiera rossa non contano (es. Abu Dhabi 2026, Q2 di BOR). Solo qualifiche, e solo se la fase e' una di quelle vere.
            if (tipo === 'qualifiche' && D.some((x) => valido(numero(x)))) {
              d.giri.forEach((g) => {
                if (g.dur !== null && !g.canc && g.s >= f.ini - 2 && g.s < f.fin) { g.canc = true; g.cancT = g.end !== null ? g.end : g.s + g.dur; ricostruiti++; }
              });
            }
            return;
          }
          const inFase = d.giri.filter((g) => g.s >= f.ini - 2 && g.s < f.fin);
          const validi = inFase.filter((g) => g.dur !== null && !g.canc);
          const nostro = validi.length ? Math.min.apply(null, validi.map((g) => g.dur)) : null;
          if (nostro !== null && Math.abs(nostro - ufficiale) <= 0.0015) return;
          if (nostro === null || nostro > ufficiale) {
            const cand = inFase.filter((g) => g.dur === null && !g.out);
            const g = cand.find((x) => x.sett[0] !== null) || cand[cand.length - 1];
            if (g) {
              g.dur = ufficiale; g.ricostruito = true;
              if (g.end === null || g.end < g.s + ufficiale) g.end = g.s + ufficiale;
            } else {
              const nuovo = { n: 1000 + q, s: f.fin - ufficiale - 5, dur: ufficiale, sett: [null, null, null], out: false, end: f.fin - 5, canc: false, cancT: null, stato: 'vuoto', sst: [null, null, null], sct: [null, null, null], ricostruito: true, rientro: false };
              d.giri.push(nuovo); d.giri.sort((a, b) => a.s - b.s); d.perNumero[nuovo.n] = nuovo;
            }
            ricostruiti++;
          } else {
            // i giri piu' veloci del tempo ufficiale sono stati cancellati
            validi.filter((g) => g.dur < ufficiale - 0.0015).forEach((g) => { g.canc = true; g.cancT = (g.end || g.s) + 60; ricostruiti++; });
          }
        });
      });
      if (ricostruiti) costruisciEventiGiri();
    }
    const elenco = Object.keys(piloti).map((k) => piloti[k]);
    const iniziano = elenco.filter((d) => d.giri.length || !d.dns);

    // miglior tempo di ogni pilota in ogni fase (valutato "al tempo t")
    const migliorInFase = (d, f, t) => {
      let m = null;
      d.giri.forEach((g) => {
        if (g.dur === null || g.end === null || g.end > t) return;
        if (g.s < fasi[f].ini - 2 || g.s >= fasi[f].fin) return;
        if (g.canc && t >= g.cancT) return;
        if (m === null || g.dur < m) m = g.dur;
      });
      return m;
    };
    // eliminazioni (note a fine sessione, applicate quando la fase si chiude davvero)
    const passano = [];
    const elimina = {};   // numero -> { fase, quando }
    const classFase = [];  // classFase[f] = mappa numero -> posizione dopo la fase f
    if (tipo === 'qualifiche') {
      const N = iniziano.length;
      let vivi = iniziano.slice();
      for (let f = 0; f < nFasi; f++) {
        const ordine = vivi.map((d) => ({ d, t: migliorInFase(d, f, Infinity) }))
          .sort((a, b) => (a.t === null) - (b.t === null) || (a.t - b.t) || ((classFase[f - 1] || {})[a.d.numero] || a.d.numero) - ((classFase[f - 1] || {})[b.d.numero] || b.d.numero));
        const mappa = {}; ordine.forEach((o, i) => { mappa[o.d.numero] = i + 1; });
        classFase[f] = mappa;
        if (f < nFasi - 1) {
          const conTempoDopo = risultato.filter((r) => Array.isArray(r.duration) && valido(numero(r.duration[f + 1]))).length;
          const formula = f === 0 ? (N >= 22 ? N - 6 : N - 5) : 10;
          const inProssima = vivi.filter((d) => d.giri.some((g) => g.s >= fasi[f + 1].ini - 2 && g.s < fasi[f + 1].fin)).length;
          const noto = Math.max(inProssima, conTempoDopo);
          const quanti = Math.min(vivi.length, noto >= 5 ? noto : formula);
          passano[f] = quanti;
          let chiusura = fasi[f].fin;
          for (const d of vivi) for (const g of d.giri) { if (g.s >= fasi[f].ini - 2 && g.s < fasi[f].fin && g.end !== null && g.end > chiusura) chiusura = g.end; }
          const fuori = ordine.slice(quanti).map((o) => o.d);
          fuori.forEach((d) => { elimina[d.numero] = { fase: f + 1, quando: chiusura }; });
          vivi = ordine.slice(0, quanti).map((o) => o.d);
        } else passano[f] = null;
      }
    }

    // ---------- meteo, griglia ----------
    const meteo = (raw.meteo || []).map((w) => Object.assign({}, w, { ms: ms(w.date) })).filter((w) => Number.isFinite(w.ms)).sort((a, b) => a.ms - b.ms);
    const prima = {};
    // griglia = ultima posizione registrata prima del via (la prima riga puo' essere un segnaposto)
    (raw.posizioni || []).slice().sort((a, b) => ms(a.date) - ms(b.date)).forEach((p) => { if (ms(p.date) <= t0 + 2000) prima[p.driver_number] = p.position; });
    Object.keys(prima).forEach((n) => { pil(Number(n)).griglia = prima[n]; });
    const posizioni = (raw.posizioni || []).map((p) => ({ t: sec(p.date), n: p.driver_number, pos: p.position })).sort((a, b) => a.t - b.t);

    // ---------- totale giri (gara) ----------
    let giriTotali = null;
    if (tipo === 'gara') {
      const primo = risultato.find((r) => r.position === 1);
      giriTotali = primo ? numero(primo.number_of_laps) : null;
      if (!giriTotali) elenco.forEach((d) => d.giri.forEach((g) => { if (g.n > (giriTotali || 0)) giriTotali = g.n; }));
      // ritiro: chi e' segnato "dnf" smette; chi ha concluso tutti i giri ufficiali non e' ritirato
      elenco.forEach((d) => {
        if (d.dns) { d.ritiroT = -1; return; }
        if (!d.dnf) { d.ritiroT = null; return; }
        if (d.ritiroT === null) {
          const u = d.giri[d.giri.length - 1];
          d.ritiroT = u && u.end !== null ? u.end + 30 : 0;
        }
      });
    }

    // ---------- messaggi e stato pista ----------
    const eventiPista = [];
    ctrl.forEach((m) => {
      const t = (m.ms - t0) / 1000;
      const testo = String(m.message || '').toUpperCase();
      const bandiera = String(m.flag || '').toUpperCase();
      let stato = null;
      if (m.category === 'Flag' && (m.scope === 'Track' || m.scope === null)) {
        if (bandiera === 'GREEN' || bandiera === 'CLEAR') stato = 'verde';
        else if (bandiera === 'YELLOW' || bandiera === 'DOUBLE YELLOW') stato = 'gialla';
        else if (bandiera === 'RED') stato = 'rossa';
        else if (bandiera === 'CHEQUERED') stato = 'scacchi';
      } else if (m.category === 'SafetyCar') {
        if (/VIRTUAL SAFETY CAR DEPLOYED|VSC DEPLOYED/.test(testo)) stato = 'vsc';
        else if (/VIRTUAL SAFETY CAR ENDING|VSC ENDING/.test(testo)) stato = 'verde';
        else if (/SAFETY CAR DEPLOYED/.test(testo)) stato = 'sc';
      } else if (m.category === 'Flag' && bandiera === 'RED') stato = 'rossa';
      if (stato) eventiPista.push({ t, stato });
    });
    const messaggi = ctrl.filter((m) => m.ms >= t0 - 1000).map((m) => {
      const f = String(m.flag || '').toUpperCase();
      const testo = String(m.message || '');
      let t = 'info';
      if (f === 'RED') t = 'rosso';
      else if (f.includes('YELLOW') || m.category === 'SafetyCar') t = 'giallo';
      else if (f === 'GREEN' || f === 'CLEAR') t = 'verde';
      return { t: (m.ms - t0) / 1000, testo, tipo: t };
    });

    return {
      raw, tipo, t0, durata, fasi, nFasi, passano, elimina, classFase, giriTotali, piloti, elenco, iniziano,
      evS, evG, migliorFinale, meteo, posizioni, eventiPista, messaggi, migliorInFase,
      sessione: sess, nome: nomeSessione(sess)
    };
  }

  // ======================================================================================
  // STATO a un certo istante t (secondi dall'inizio della sessione)
  // ======================================================================================
  function ultimoPrima(lista, chiave, t) {  // ultimo elemento con lista[i][chiave] <= t (lista ordinata)
    let a = 0, b = lista.length - 1, r = -1;
    while (a <= b) { const m = (a + b) >> 1; if (lista[m][chiave] <= t) { r = m; a = m + 1; } else b = m - 1; }
    return r < 0 ? null : lista[r];
  }

  function gommaA(d, t, giriFatti) {
    if (!d.stint.length) return { gomma: { mescola: '?', giri: giriFatti, nuova: false }, giriPerMescola: {} };
    let corrente = d.stint[0];
    d.stint.forEach((s) => { if (s.da <= t) corrente = s; });
    const giriPerMescola = {};
    d.stint.forEach((s) => {
      if (s.da > t) return;
      const fatti = Math.max(0, Math.min(s.b === null ? giriFatti : s.b, giriFatti) - s.a + 1);
      if (fatti > 0) giriPerMescola[s.mescola] = (giriPerMescola[s.mescola] || 0) + fatti;
    });
    const sulSet = corrente.eta0 + Math.max(0, giriFatti - (corrente.a - 1));
    return { gomma: { mescola: corrente.mescola, giri: sulSet, nuova: corrente.eta0 === 0 }, giriPerMescola };
  }

  function meteoA(m, t) {
    const w = ultimoPrima(m.meteo, 'ms', m.t0 + t * 1000) || m.meteo[0];
    if (!w) return { aria: null, pista: null, umidita: null, vento: null, pioggia: false };
    return { aria: numero(w.air_temperature), pista: numero(w.track_temperature), umidita: numero(w.humidity), vento: numero(w.wind_speed), pioggia: Number(w.rainfall) > 0 };
  }
  function statoPistaA(m, t) {
    let s = 'verde';
    m.eventiPista.forEach((e) => { if (e.t <= t) s = e.stato; });
    return s;
  }
  function messaggiA(m, t) {
    const lista = [];
    for (let i = m.messaggi.length - 1; i >= 0 && lista.length < 60; i--) {
      const x = m.messaggi[i];
      if (x.t <= t) lista.push({ tempoGara: Math.max(0, x.t), testo: x.testo, tipo: x.tipo });
    }
    return lista;
  }
  function settoriMigliori(m, t) {
    return [0, 1, 2].map((j) => {
      const e = ultimoPrima(m.evS[j], 'ct', t);
      return e ? { tempo: e.migliore, sigla: e.di.sigla } : { tempo: null, sigla: null };
    });
  }

  function statoA(m, t) {
    t = Math.max(0, Math.min(t, m.durata));
    return m.tipo === 'gara' ? statoGara(m, t) : statoTempi(m, t);
  }

  // ---------- gara ----------
  function statoGara(m, t) {
    const elenco = m.iniziano.length ? m.iniziano : m.elenco;
    const info = elenco.map((d) => {
      let L = 0;
      while (d.giri.length && d.fine(L + 1) !== null && d.fine(L + 1) <= t) L++;
      const ritirato = d.ritiroT !== null && d.ritiroT !== undefined && t >= d.ritiroT;
      return { d, L, Te: L > 0 ? d.fine(L) : -Infinity, ritirato };
    });
    const attivi = info.filter((x) => !x.ritirato).sort((a, b) => (b.L - a.L) || (a.Te - b.Te) || ((a.d.griglia || 99) - (b.d.griglia || 99)));
    const fuori = info.filter((x) => x.ritirato).sort((a, b) => (b.L - a.L) || (b.Te - a.Te));
    const ordine = attivi.concat(fuori);
    const capo = attivi[0] || ordine[0];

    // distacco tra "a" (davanti) e "b" (dietro), misurato sul traguardo dell'ultimo giro di b
    const gap = (a, b, Lb) => {
      if (!a || Lb < 1) return { sec: null, giri: 0 };
      const Tb = b.d.fine(Lb);
      if (Tb === null) return { sec: null, giri: 0 };
      let giri = 0;
      for (let k = 1; a.d.fine(Lb + k) !== null && a.d.fine(Lb + k) < Tb; k++) giri++;
      if (giri > 0) return { sec: null, giri };
      const Ta = a.d.fine(Lb);
      let sec = Ta === null ? null : Tb - Ta;
      // dopo le soste puo' succedere che chi sta davanti in pista abbia passato il traguardo DOPO il rivale al giro precedente:
      // allora il distacco si misura sul traguardo del giro dopo (quello gia' passato da "a"); se non basta, resta sconosciuto
      if (sec !== null && sec < 0) {
        const Ta2 = a.d.fine(Lb + 1), Tb2 = b.d.fine(Lb + 1);
        sec = Ta2 !== null && Tb2 !== null && Tb2 - Ta2 >= 0 ? Tb2 - Ta2 : null;
      }
      return { sec, giri: 0 };
    };

    const gv = ultimoPrima(m.evG, 'ct', t);
    const piloti = ordine.map((x, i) => {
      const d = x.d;
      let distaccoSec = null, giriDoppiato = 0, intervalloSec = null, intervalloGiri = 0, tendenza = null;
      if (!x.ritirato && i > 0 && x.L > 0) {
        const g = gap(capo, x, x.L); distaccoSec = g.sec; giriDoppiato = g.giri;
        const davanti = ordine[i - 1];
        const gi = gap(davanti, x, x.L); intervalloSec = gi.sec; intervalloGiri = gi.giri;
        if (x.L > 1 && !gi.giri && gi.sec !== null) {
          const prec = gap(davanti, x, x.L - 1);
          if (!prec.giri && prec.sec !== null) tendenza = gi.sec - prec.sec;
        }
      }
      const ultimo = x.L > 0 ? d.perNumero[x.L] : null;
      const giriValidi = d.giri.filter((g) => g.end !== null && g.end <= t && g.dur !== null && !(g.canc && t >= g.cancT));
      const migliorGiro = giriValidi.length ? Math.min.apply(null, giriValidi.map((g) => g.dur)) : null;
      const corrente = d.perNumero[x.L + 1] || null;
      const sosta = d.soste.find((s) => s.entrata <= t && t < s.uscita && (s.conTempo || s.giro > 1));
      const uscita = d.soste.find((s) => s.uscita <= t && t < s.uscita + 15 && (s.conTempo || s.giro > 1));
      const nSoste = d.soste.filter((s) => s.entrata <= t && (s.conTempo || s.giro > 1)).length;
      const gm = gommaA(d, t, x.L);
      // settori: giro in corso se ha gia' qualcosa, altrimenti l'ultimo
      const settori = [0, 1, 2].map((j) => {
        if (corrente && corrente.sct[j] !== null && corrente.sct[j] <= t) return { tempo: corrente.sett[j], stato: corrente.sst[j] };
        if (ultimo && ultimo.sett[j] !== null) return { tempo: ultimo.sett[j], stato: corrente && corrente.sct[0] !== null && corrente.sct[0] <= t ? 'vecchio' : (ultimo.sst[j] || 'giallo') };
        return { tempo: null, stato: 'vuoto' };
      });
      const personali = [0, 1, 2].map((j) => {
        let v = null;
        d.giri.forEach((g) => { if (!g.out && g.sct[j] !== null && g.sct[j] <= t && (v === null || g.sett[j] < v)) v = g.sett[j]; });
        return v;
      });
      const best = settoriMigliori(m, t);
      const finito = !x.ritirato && d.giriUfficiali && x.L >= d.giriUfficiali && x.L >= (m.giriTotali || 0) - 5 && capo.L >= (m.giriTotali || 1e9);
      return {
        posizione: i + 1, numero: d.numero, sigla: d.sigla, nome: d.nome, squadra: d.squadra, colore: d.colore,
        griglia: d.griglia, giri: x.L,
        distaccoSec, giriDoppiato, intervalloSec, intervalloGiri, tendenza,
        ultimoGiro: ultimo && ultimo.dur !== null ? ultimo.dur : null,
        statoUltimo: ultimo && ultimo.dur !== null ? (ultimo.canc && t >= ultimo.cancT ? 'cancellato' : ultimo.stato) : 'vuoto',
        migliorGiro, giroVeloce: !!(gv && gv.di === d && migliorGiro !== null && Math.abs(migliorGiro - gv.migliore) < 1e-9),
        settori,
        migliorSettori: personali.map((v, j) => ({ tempo: v, stato: v === null ? 'vuoto' : (best[j].tempo !== null && Math.abs(v - best[j].tempo) < 1e-9 ? 'viola' : 'verde') })),
        gomma: gm.gomma, giriPerMescola: gm.giriPerMescola,
        soste: nSoste,
        inBox: !x.ritirato && !!sosta, uscitaBox: !x.ritirato && !!uscita,
        ritirato: x.ritirato, finito: !!finito,
        storico: d.giri.filter((g) => g.end !== null && g.end <= t && g.dur !== null).slice(-8).map((g) => ({
          giro: g.n, tempo: g.dur, cancellato: g.canc && t >= g.cancT, box: g.out || g.rientro,
          mescola: gommaA(d, g.end, g.n).gomma.mescola
        }))
      };
    });

    const giroCorrente = capo ? Math.min(m.giriTotali || 999, capo.L + (capo.L >= (m.giriTotali || 1e9) ? 0 : 1)) : null;
    const finitaGara = capo && capo.L >= (m.giriTotali || 1e9);
    return {
      fonte: 'differita', aggiornato: Date.now(),
      sessione: {
        tipo: 'gara', nome: m.nome, evento: eventoDi(m), circuito: m.sessione.circuit_short_name || m.sessione.location || '',
        giroCorrente: capo && capo.L >= 0 ? Math.max(1, giroCorrente) : 1, giriTotali: m.giriTotali, tempoTrascorso: t, tempoRimasto: null,
        statoPista: finitaGara ? 'scacchi' : statoPistaA(m, t), perditaBox: perditaBoxDi(m),
        conclusa: t >= m.durata - 1,
        giroVeloce: gv && gv.migliore < Infinity ? { tempo: gv.migliore, sigla: gv.di.sigla, giro: gv.giro } : null,
        migliorSettori: settoriMigliori(m, t)
      },
      meteo: meteoA(m, t), piloti, messaggi: messaggiA(m, t)
    };
  }

  function eventoDi(m) {
    const s = m.sessione;
    return [s.country_name, s.year].filter(Boolean).join(' ') || 'Sessione';
  }
  // perdita media in una sosta: mediana delle soste vere della gara (corsia box)
  function perditaBoxDi(m) {
    if (m._perdita !== undefined) return m._perdita;
    const v = [];
    m.elenco.forEach((d) => d.soste.forEach((s) => { if (s.durata !== null && s.giro > 1) v.push(s.durata); }));
    const med = mediana(v);
    m._perdita = med === null ? null : Math.round(med * 10) / 10;
    return m._perdita;
  }

  // ---------- prove libere e qualifiche ----------
  function statoTempi(m, t) {
    const qual = m.tipo === 'qualifiche';
    const fasi = m.fasi;
    // fase corrente
    let p = 0;
    fasi.forEach((f, i) => { if (f.ini <= t) p = i + 1; });
    let inPausa = false, ripresaTra = null, parte = Math.max(1, p), sorgente = Math.max(0, p - 1);
    if (p === 0) { inPausa = true; ripresaTra = fasi[0].ini - t; parte = 1; sorgente = -1; }
    else if (t >= fasi[p - 1].fin && p < fasi.length) { inPausa = true; ripresaTra = fasi[p].ini - t; parte = p + 1; sorgente = p - 1; }
    const ultimaFinita = t >= fasi[fasi.length - 1].fin && m.durata - 20 <= t + 10000;
    const conclusa = t >= fasi[fasi.length - 1].fin + 60 && t >= m.durata - 25;
    const tempoRimasto = inPausa ? null : Math.max(0, fasi[parte - 1].fin - t);
    const gv = ultimoPrima(m.evG, 'ct', t);

    const tuttiMigliori = m.migliorFinale;
    const info = m.iniziano.map((d) => {
      const el = m.elimina[d.numero];
      const eliminato = el && t >= el.quando ? el.fase : null;
      const fasiTempo = [0, 1, 2].map((f) => (f < fasi.length && fasi[f].ini <= t ? m.migliorInFase(d, f, t) : null));
      let tempo;
      if (!qual) tempo = m.migliorInFase(d, 0, t);
      else if (eliminato) tempo = fasiTempo[eliminato - 1];
      else tempo = sorgente >= 0 ? fasiTempo[sorgente] : null;
      return { d, eliminato, fasiTempo, tempo };
    });
    const precedente = (x) => (qual && sorgente >= 1 ? (m.classFase[sorgente - 1] || {})[x.d.numero] : null) || x.d.numero;
    const gruppo = (x) => (x.eliminato ? fasi.length + 1 - x.eliminato : 0);
    info.sort((a, b) => (gruppo(a) - gruppo(b)) || ((a.tempo === null) - (b.tempo === null)) || (a.tempo - b.tempo) || (precedente(a) - precedente(b)));

    const best = settoriMigliori(m, t);
    let primoGruppo = null;
    const piloti = info.map((x, i) => {
      const d = x.d;
      const davanti = info[i - 1];
      const stessoGruppo = davanti && gruppo(davanti) === gruppo(x);
      if (!stessoGruppo) primoGruppo = x;
      const fatti = d.giri.filter((g) => g.end !== null && g.end <= t);
      const ultimoConTempo = fatti.filter((g) => g.dur !== null).slice(-1)[0] || null;
      const corrente = d.giri.find((g) => g.s <= t && (g.end === null || t < g.end)) || null;
      const completati = corrente ? [0, 1, 2].filter((j) => corrente.sct[j] !== null && corrente.sct[j] <= t) : [];
      const lancio = corrente && !corrente.out && corrente.dur !== null && tuttiMigliori !== null && corrente.dur <= tuttiMigliori * (qual ? 1.05 : 1.04);
      const gm = gommaA(d, t, fatti.length);
      const ultimoFatto = fatti[fatti.length - 1] || null;
      const settori = [0, 1, 2].map((j) => {
        if (corrente && completati.includes(j)) return { tempo: corrente.sett[j], stato: corrente.sst[j] };
        const base = completati.length ? (fatti.filter((g) => !g.out).slice(-1)[0] || null) : ultimoFatto;
        if (base && base.sett[j] !== null) return { tempo: base.sett[j], stato: completati.length ? 'vecchio' : (base.sst[j] || 'giallo') };
        return { tempo: null, stato: 'vuoto' };
      });
      const personali = [0, 1, 2].map((j) => {
        let v = null;
        d.giri.forEach((g) => { if (!g.out && g.sct[j] !== null && g.sct[j] <= t && (v === null || g.sett[j] < v)) v = g.sett[j]; });
        return v;
      });
      const lastLap = ultimoConTempo;
      const migliorGiro = m.migliorInFase(d, 0, t) === null && qual ? null : (function () {
        let v = null;
        d.giri.forEach((g) => { if (g.dur !== null && g.end !== null && g.end <= t && !(g.canc && t >= g.cancT) && (v === null || g.dur < v)) v = g.dur; });
        return v;
      })();
      const inGarage = !corrente;
      return {
        posizione: i + 1, numero: d.numero, sigla: d.sigla, nome: d.nome, squadra: d.squadra, colore: d.colore,
        griglia: null, giri: fatti.length, tempo: x.tempo,
        distaccoSec: x.tempo !== null && primoGruppo.tempo !== null && x !== primoGruppo ? x.tempo - primoGruppo.tempo : null,
        giriDoppiato: 0,
        intervalloSec: x.tempo !== null && stessoGruppo && davanti.tempo !== null ? x.tempo - davanti.tempo : null,
        intervalloGiri: 0, tendenza: null,
        ultimoGiro: lastLap ? lastLap.dur : null,
        statoUltimo: lastLap ? (lastLap.canc && t >= lastLap.cancT ? 'cancellato' : lastLap.stato) : 'vuoto',
        migliorGiro, giroVeloce: !!(gv && gv.di === d && x.tempo !== null && Math.abs(x.tempo - gv.migliore) < 1e-9),
        settori,
        migliorSettori: personali.map((v, j) => ({ tempo: v, stato: v === null ? 'vuoto' : (best[j].tempo !== null && Math.abs(v - best[j].tempo) < 1e-9 ? 'viola' : 'verde') })),
        gomma: gm.gomma, giriPerMescola: gm.giriPerMescola,
        soste: d.soste.filter((s) => s.uscita <= t).length,
        inBox: false, inGarage,
        uscitaBox: !!(corrente && corrente.out),
        rientro: !!(corrente && corrente.rientro && !corrente.out),
        giroLanciato: lancio ? {
          settori: [0, 1, 2].map((j) => (completati.includes(j) ? { tempo: corrente.sett[j], stato: corrente.sst[j] } : { tempo: null, stato: 'vuoto' })),
          trascorso: t - corrente.s, cancellato: corrente.canc && t >= corrente.cancT
        } : null,
        ritirato: false, fermo: false, finito: false,
        eliminato: x.eliminato,
        tempiQ: x.fasiTempo,
        storico: fatti.filter((g) => g.dur !== null).slice(-8).map((g) => ({
          giro: g.n, tempo: g.dur, cancellato: g.canc && t >= g.cancT, box: g.out || g.rientro || (tuttiMigliori !== null && g.dur > tuttiMigliori * 1.12),
          mescola: gommaA(d, g.end, g.n).gomma.mescola
        }))
      };
    });

    const nomeParte = qual ? 'Q' + parte : null;
    return {
      fonte: 'differita', aggiornato: Date.now(),
      sessione: {
        tipo: m.tipo,
        nome: qual ? `${m.nome} · ${nomeParte}` : m.nome,
        evento: eventoDi(m), circuito: m.sessione.circuit_short_name || m.sessione.location || '',
        parte: qual ? parte : null, nomeParte,
        passano: qual ? (m.passano[parte - 1] || null) : null,
        inPausa: qual ? inPausa : false, ripresaTra: qual && inPausa ? ripresaTra : null,
        tempoRimasto: qual ? tempoRimasto : (t >= fasi[0].fin ? 0 : Math.max(0, fasi[0].fin - t)),
        giroCorrente: null, giriTotali: null, tempoTrascorso: t,
        statoPista: conclusa || (ultimaFinita && t > fasi[fasi.length - 1].fin) ? 'scacchi' : statoPistaA(m, t),
        perditaBox: null, conclusa,
        giroVeloce: gv && gv.migliore < Infinity ? { tempo: gv.migliore, sigla: gv.di.sigla, giro: gv.giro } : null,
        migliorSettori: best
      },
      meteo: meteoA(m, t), piloti, messaggi: messaggiA(m, t)
    };
  }

  // ======================================================================================
  // (2) SCARICO E MEMORIA (solo nel browser)
  // ======================================================================================
  const GIORNO = 86400000;
  const ENDPOINT = [
    ['piloti', 'drivers'], ['giri', 'laps'], ['stint', 'stints'], ['soste', 'pit'],
    ['controllo', 'race_control'], ['meteo', 'weather'], ['risultato', 'session_result']
  ];
  const ENDPOINT_GARA = [['posizioni', 'position']];

  const dormi = (x) => new Promise((r) => setTimeout(r, x));
  let ultimaRichiesta = 0;

  async function chiedi(base, endpoint, parametri, pausaMs) {
    const url = base + '/' + endpoint + '?' + new URLSearchParams(parametri).toString();
    for (let tentativo = 0; tentativo < 5; tentativo++) {
      const attesa = ultimaRichiesta + pausaMs - Date.now();
      if (attesa > 0) await dormi(attesa);
      ultimaRichiesta = Date.now();
      let r;
      try { r = await fetch(url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }); }
      catch (e) { throw new Error('Non riesco a contattare OpenF1: controlla internet.'); }
      if (r.status === 429 || r.status === 503) { console.warn('[Pitwall] OpenF1 occupato (' + r.status + '), riprovo'); await dormi(5000 * (tentativo + 1)); continue; }
      if (r.status === 404) return [];
      // durante una sessione in diretta (e per 30 minuti dopo) l'accesso gratuito puo' essere chiuso
      if (r.status === 401 || r.status === 403) throw new Error('OpenF1 ora non dà i dati gratis: succede mentre c’è una sessione in diretta. Riprova mezz’ora dopo la fine.');
      if (!r.ok) throw new Error('OpenF1 ha risposto ' + r.status);
      const j = await r.json();
      return Array.isArray(j) ? j : [];
    }
    throw new Error('OpenF1 e\' occupato: riprova tra un minuto');
  }

  // memoria del telefono (IndexedDB); se non c'e' si scarica ogni volta
  const memoria = {
    db: null,
    apri() {
      if (this.db) return this.db;
      this.db = new Promise((ok) => {
        try {
          const r = indexedDB.open('pitwall-differita', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('sessioni');
          r.onsuccess = () => ok(r.result);
          r.onerror = () => ok(null);
        } catch (e) { ok(null); }
      });
      return this.db;
    },
    async leggi(chiave) {
      const db = await this.apri(); if (!db) return null;
      return new Promise((ok) => { try { const q = db.transaction('sessioni').objectStore('sessioni').get(chiave); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); } catch (e) { ok(null); } });
    },
    async scrivi(chiave, valore) {
      const db = await this.apri(); if (!db) return;
      return new Promise((ok) => { try { const t = db.transaction('sessioni', 'readwrite'); t.objectStore('sessioni').put(valore, chiave); t.oncomplete = () => ok(); t.onerror = () => ok(); } catch (e) { ok(); } });
    },
    async chiavi() {
      const db = await this.apri(); if (!db) return [];
      return new Promise((ok) => { try { const q = db.transaction('sessioni').objectStore('sessioni').getAllKeys(); q.onsuccess = () => ok(q.result || []); q.onerror = () => ok([]); } catch (e) { ok([]); } });
    }
  };

  const Differita = {
    base: 'https://api.openf1.org/v1',
    pausaMs: 2100,           // sotto i limiti gratuiti di OpenF1 (30 richieste al minuto)
    costruisci, statoA, tipoSessione, nomeSessione,

    configura(c) {
      if (c && c.indirizzo) this.base = c.indirizzo;
      if (c && c.pausaRichiesteMs) this.pausaMs = Math.max(1500, Number(c.pausaRichiesteMs));
    },

    // weekend finiti di un anno: [{ chiave, titolo, data, sessioni:[{...}] }], dal piu' recente
    async weekend(anno) {
      const lista = await chiedi(this.base, 'sessions', { year: anno }, this.pausaMs);
      const ora = Date.now();
      const per = new Map();
      lista.filter((s) => !s.is_cancelled && ms(s.date_end) < ora - 20 * 60000).forEach((s) => {
        if (!per.has(s.meeting_key)) per.set(s.meeting_key, { chiave: s.meeting_key, titolo: [s.country_name, s.location].filter(Boolean).join(' · '), data: s.date_start, sessioni: [] });
        per.get(s.meeting_key).sessioni.push({
          chiave: s.session_key, nome: nomeSessione(s), tipo: tipoSessione(s), inizio: s.date_start, fine: s.date_end, grezza: s
        });
      });
      const w = Array.from(per.values());
      w.forEach((x) => x.sessioni.sort((a, b) => ms(a.inizio) - ms(b.inizio)));
      return w.sort((a, b) => ms(b.data) - ms(a.data));
    },

    async inMemoria() { return new Set(await memoria.chiavi()); },

    // richiesta singola, con lo stesso passo lento (usata anche dalla telemetria)
    chiedi(endpoint, parametri) { return chiedi(this.base, endpoint, parametri, this.pausaMs); },

    // scarica (o prende dalla memoria) una sessione; avanzamento(fatti, totale, testo)
    async carica(sessione, avanzamento) {
      const k = sessione.session_key;
      const avanza = avanzamento || (() => {});
      const salvata = await memoria.leggi(k);
      // copia completa = scaricata almeno 36 h dopo la fine; una copia presa prima si aggiorna (al massimo una volta l'ora)
      const completa = salvata && salvata.quando > ms(sessione.date_end) + 36 * 3600000;
      if (salvata && salvata.raw && (completa || Date.now() - salvata.quando < 3600000)) { avanza(1, 1, 'dalla memoria'); return salvata.raw; }
      try { return await this.scarica(sessione, avanza); }
      catch (e) {
        if (salvata && salvata.raw) return salvata.raw;   // aggiornamento non riuscito: resta buona la copia sul telefono
        throw e;
      }
    },

    async scarica(sessione, avanza) {
      const k = sessione.session_key;
      const tipo = tipoSessione(sessione);
      const elenco = ENDPOINT.concat(tipo === 'gara' ? ENDPOINT_GARA : []);
      const raw = { sessione, versione: 1 };
      for (let i = 0; i < elenco.length; i++) {
        avanza(i, elenco.length, 'scarico ' + (i + 1) + ' di ' + elenco.length);
        raw[elenco[i][0]] = await chiedi(this.base, elenco[i][1], { session_key: k }, this.pausaMs);
      }
      if (!raw.giri.length) throw new Error('Per questa sessione OpenF1 non ha ancora i tempi: riprova piu\' tardi.');
      await memoria.scrivi(k, { raw, quando: Date.now() });
      avanza(elenco.length, elenco.length, 'fatto');
      return raw;
    },

    async dallaMemoria(chiave) {   // solo se gia' scaricata: nessuna richiesta di rete
      const s = await memoria.leggi(Number(chiave));
      return s && s.raw ? s.raw : null;
    },

    async cercaSessione(chiave) {   // per il collegamento ?sessione=NNNN o per riaprire l'ultima
      const salvata = await memoria.leggi(Number(chiave));
      if (salvata && salvata.raw) return salvata.raw.sessione;
      const r = await chiedi(this.base, 'sessions', { session_key: chiave }, this.pausaMs);
      return r[0] || null;
    }
  };

  // ======================================================================================
  // (3) LETTORE: avanza nel tempo come la demo
  // ======================================================================================
  class FonteDifferita {
    constructor(raw, opzioni) {
      this.nome = 'differita';
      this.modello = costruisci(raw);
      this.velocita = (opzioni && opzioni.velocitaIniziale) || 60;
      this.inPausa = false;
      this.ascoltatori = [];
      this.timer = null;
      this.t = 0;
    }
    get durata() { return this.modello.durata; }
    avvia() {
      if (this.timer) return;
      let ultimo = performance.now();
      this.timer = setInterval(() => {
        const ora = performance.now();
        const dt = Math.min(1, (ora - ultimo) / 1000);
        ultimo = ora;
        if (!this.inPausa && !document.hidden && this.t < this.modello.durata) this.t = Math.min(this.modello.durata, this.t + dt * this.velocita);
        this.notifica();
      }, 250);
      this.notifica();
    }
    ferma() { clearInterval(this.timer); this.timer = null; }
    allAggiornamento(fn) { this.ascoltatori.push(fn); }
    notifica() {
      const s = statoA(this.modello, this.t);
      s.demo = { velocita: this.velocita, inPausa: this.inPausa };
      s.differita = { t: this.t, durata: this.modello.durata, titolo: this.modello.nome, evento: eventoDi(this.modello) };
      this.ascoltatori.forEach((fn) => fn(s));
    }
    impostaVelocita(v) { this.velocita = v; }
    pausa(si) { this.inPausa = si; }
    ricomincia() { this.t = 0; }
    vaiA(t) { this.t = Math.max(0, Math.min(this.modello.durata, t)); }
    cambiaSessione() { this.notifica(); }
  }

  window.PitwallDifferita = Differita;
  window.FonteDifferita = FonteDifferita;
})();

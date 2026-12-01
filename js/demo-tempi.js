/*
 * DEMO PROVE LIBERE e DEMO QUALIFICHE: simulazione di una sessione "a tempo"
 * (non a giri) con piloti e circuito INVENTATI (vedi demo-comune.js).
 *
 * Ogni pilota esce dai box per delle "uscite" (giro di lancio, giri lanciati,
 * giri di raffreddamento, giro di rientro), poi torna al box e aspetta.
 * Qualifiche: Q1 18', Q2 15', Q3 12' con pause; alla fine di Q1 e Q2 escono gli ultimi 5.
 * Produce lo stesso "stato normalizzato" della gara e della fonte MultiViewer.
 */
(function () {
  'use strict';

  const D = window.PitwallDemo;
  const { PISTA, MESCOLE, NOMI_MESCOLE, casuale, intero, rumore, fmt } = D;

  const PIANI = {
    prove: {
      nome: 'Prove Libere 2',
      parti: [{ nome: 'PL2', durata: 3600, passano: null }],
      pause: []
    },
    qualifiche: {
      nome: 'Qualifiche',
      parti: [
        { nome: 'Q1', durata: 1080, passano: 15 },
        { nome: 'Q2', durata: 900, passano: 10 },
        { nome: 'Q3', durata: 720, passano: null }
      ],
      pause: [420, 480]
    }
  };

  // quanto rallenta ogni tipo di giro rispetto a un giro lanciato
  const FATTORE_GIRO = { out: 1.22, push: 1.0, cool: 1.34, in: 1.2 };
  // secondi in piu' per la benzina caricata (solo prove)
  const CARICO = { leggero: 0, medio: 0.9, pieno: 2.1 };

  const INF = Infinity;

  class SimTempi {
    constructor(tipo) {
      this.tipo = tipo;
      this.ricomincia();
    }

    ricomincia() {
      const piano = PIANI[this.tipo];
      this.nome = piano.nome;
      let t0 = 0;
      this.parti = piano.parti.map((p, i) => {
        const parte = Object.assign({}, p, { indice: i, inizio: t0, fine: t0 + p.durata, iniziata: i === 0, chiusa: false, esito: false });
        t0 += p.durata + (piano.pause[i] || 0);
        return parte;
      });
      this.durataTotale = this.parti[this.parti.length - 1].fine;
      this.parte = 0;
      this.t = 0;
      this.stato = 'verde';
      this.messaggi = [];
      this.meteo = D.nuovoMeteo();
      this.migliorSettori = [INF, INF, INF];
      this.migliorSettoriDi = [null, null, null];
      this.giroVeloce = { tempo: INF, sigla: null, giro: null };
      this.fineGialla = null;
      this.fineRossa = null;
      this.rossaPrevista = this.tipo === 'prove' && Math.random() < 0.45 ? casuale(1300, 2900) : null;
      this.conclusa = false;

      this.piloti = D.schieramento().map((p, i) => Object.assign(p, {
        ordine: i,
        giri: 0,
        inPista: false,
        giro: null,
        run: null,
        programma: [],
        prossimaUscita: null,
        prossimoRun: null,
        usciteParte: 0,
        uscite: 0,
        fermo: false,
        migliore: null,
        ultimoGiro: null,
        statoUltimo: 'vuoto',
        migliorSettori: [INF, INF, INF],
        settoriPrec: [null, null, null],
        statiPrec: ['vuoto', 'vuoto', 'vuoto'],
        storico: [],
        gomma: { mescola: this.tipo === 'qualifiche' ? 'S' : 'M', giri: 0, nuova: true },
        giriPerMescola: { S: 0, M: 0, H: 0 },
        tempiQ: [null, null, null],
        eliminato: null,
        posPrec: i + 1
      }));
      // in qualifica l'ordine di partenza "senza tempo" segue il numero di gara
      this.piloti.sort((a, b) => a.numero - b.numero).forEach((p, i) => { p.posPrec = i + 1; });
      this.piloti.forEach((p) => this.pianificaUscita(p));
      this.messaggio(this.tipo === 'prove'
        ? 'Semaforo verde: inizio Prove Libere 2 (DATI DEMO)'
        : 'Semaforo verde: inizio Q1 (DATI DEMO)', 'verde');
    }

    finita() { return this.conclusa; }

    get parteAttuale() { return this.parti[this.parte]; }

    // ---------- programma delle uscite ----------
    pianificaUscita(p) {
      p.prossimaUscita = null;
      p.prossimoRun = null;
      const parte = this.parteAttuale;
      if (p.fermo || p.eliminato || parte.chiusa || this.stato === 'rossa') return;

      if (this.tipo === 'prove') {
        const attesa = p.uscite === 0 ? casuale(20, 480) : casuale(150, 560);
        const s = this.t + attesa;
        if (s > parte.fine - 130) return;
        let run;
        if (s < 900) {
          run = { mescola: Math.random() < 0.5 ? 'M' : 'H', carico: 'medio', programma: ['out'].concat(Array(intero(3, 5)).fill('push'), ['in']) };
        } else if (s < 2100) {
          run = { mescola: Math.random() < 0.75 ? 'S' : 'M', carico: 'leggero', programma: Math.random() < 0.5 ? ['out', 'push', 'cool', 'push', 'in'] : ['out', 'push', 'in'] };
        } else {
          run = { mescola: Math.random() < 0.55 ? 'M' : 'H', carico: 'pieno', programma: ['out'].concat(Array(intero(7, 13)).fill('push'), ['in']) };
        }
        run.nuova = true;
        p.prossimaUscita = s;
        p.prossimoRun = run;
        return;
      }

      // qualifiche: al massimo 2 uscite per parte, sempre gomme morbide nuove
      let s;
      let programma = ['out', 'push', 'in'];
      if (p.usciteParte === 0) {
        s = Math.max(this.t, parte.inizio) + casuale(15, parte.durata * 0.4);
        if (Math.random() < 0.4) programma = ['out', 'push', 'cool', 'push', 'in'];
      } else if (p.usciteParte === 1) {
        // i piu' veloci in Q1 a volte si risparmiano il secondo tentativo
        if (this.parte === 0 && p.passo < 0.35 && Math.random() < 0.5) return;
        s = parte.fine - casuale(125, 215);
        if (s < this.t + 45) s = this.t + 45;
        if (s + 118 > parte.fine) return; // non farebbe in tempo a iniziare il giro lanciato
      } else {
        return;
      }
      p.prossimaUscita = s;
      p.prossimoRun = { mescola: 'S', carico: 'leggero', programma, nuova: true };
    }

    uscita(p, quando) {
      const run = p.prossimoRun;
      p.prossimaUscita = null;
      p.prossimoRun = null;
      p.run = run;
      p.inPista = true;
      p.uscite += 1;
      p.usciteParte += 1;
      if (run.nuova || run.mescola !== p.gomma.mescola) p.gomma = { mescola: run.mescola, giri: 0, nuova: true };
      p.programma = run.programma.slice();
      this.iniziaGiro(p, quando, p.programma.shift());
    }

    iniziaGiro(p, quando, tipo) {
      const m = MESCOLE[p.gomma.mescola];
      const carico = CARICO[(p.run && p.run.carico) || 'leggero'];
      const evoluzione = -0.75 * Math.min(1, quando / this.durataTotale);           // la pista migliora
      const usura = m.degrado * p.gomma.giri * (carico > 1 ? 1.0 : 0.6);
      const motore = this.tipo === 'qualifiche' ? -0.12 * this.parte : 0;           // piu' spinta in Q2/Q3
      const puro = PISTA.baseGiroSecco + p.passo + m.passo + evoluzione + usura + carico + motore + rumore() * 0.18;
      const f = FATTORE_GIRO[tipo];
      const s = PISTA.quoteSettori.map((q) => puro * f * q * (1 + rumore() * 0.006));
      if (tipo === 'push' && Math.random() < 0.06) s[intero(0, 2)] += casuale(0.3, 1.5); // piccolo errore
      p.giro = {
        tipo,
        inizio: quando,
        piano: s,
        durata: s[0] + s[1] + s[2],
        settori: [null, null, null],
        stati: ['vuoto', 'vuoto', 'vuoto'],
        cancellato: tipo === 'push' && Math.random() < (this.tipo === 'qualifiche' ? 0.035 : 0.02),
        annullato: false,
        parte: this.parte
      };
    }

    registraSettore(p, k, valore) {
      const g = p.giro;
      g.settori[k] = valore;
      if (g.cancellato || g.annullato || g.tipo !== 'push') { g.stati[k] = g.annullato ? 'vuoto' : 'giallo'; return; }
      if (valore < this.migliorSettori[k]) { this.migliorSettori[k] = valore; this.migliorSettoriDi[k] = p.sigla; g.stati[k] = 'viola'; }
      else if (valore < p.migliorSettori[k]) g.stati[k] = 'verde';
      else g.stati[k] = 'giallo';
      if (valore < p.migliorSettori[k]) p.migliorSettori[k] = valore;
    }

    aggiornaSettori(adesso) {
      for (const p of this.piloti) {
        if (!p.inPista || !p.giro) continue;
        const g = p.giro;
        const trascorso = adesso - g.inizio;
        if (g.settori[0] === null && trascorso >= g.piano[0]) this.registraSettore(p, 0, g.piano[0]);
        if (g.settori[1] === null && trascorso >= g.piano[0] + g.piano[1]) this.registraSettore(p, 1, g.piano[1]);
      }
    }

    fineGiro(p, quando) {
      const g = p.giro;
      if (g.settori[0] === null) this.registraSettore(p, 0, g.piano[0]);
      if (g.settori[1] === null) this.registraSettore(p, 1, g.piano[1]);
      this.registraSettore(p, 2, g.piano[2]);
      const posPrima = this.tipo === 'qualifiche' ? this.posizioneDi(p) : null;

      p.giri += 1;
      p.gomma.giri += 1;
      p.giriPerMescola[p.gomma.mescola] = (p.giriPerMescola[p.gomma.mescola] || 0) + 1;
      const tempo = g.durata;
      p.ultimoGiro = tempo;
      p.settoriPrec = g.settori.slice();
      p.statiPrec = g.stati.slice();
      p.storico.push({ giro: p.giri, tempo, cancellato: g.cancellato, box: g.tipo === 'out' || g.tipo === 'in', lento: g.tipo !== 'push', mescola: p.gomma.mescola });

      const parte = this.parti[g.parte];
      const conta = g.tipo === 'push' && !g.annullato;
      if (!conta) {
        p.statoUltimo = 'vuoto';
      } else if (g.cancellato) {
        p.statoUltimo = 'cancellato';
        this.messaggio(`Auto ${p.numero} (${p.sigla}) tempo cancellato (${fmt(tempo)}): limiti della pista`, 'info');
      } else {
        if (tempo < this.giroVeloce.tempo) {
          this.giroVeloce = { tempo, sigla: p.sigla, giro: p.giri };
          p.statoUltimo = 'viola';
        } else if (p.migliore === null || tempo < p.migliore) {
          p.statoUltimo = 'verde';
        } else {
          p.statoUltimo = 'giallo';
        }
        if (p.migliore === null || tempo < p.migliore) p.migliore = tempo;

        if (this.tipo === 'qualifiche' && g.inizio < parte.fine && g.parte === this.parte && !p.eliminato) {
          const prima = p.tempiQ[g.parte];
          if (prima === null || tempo < prima) {
            p.tempiQ[g.parte] = tempo;
            const ora = this.posizioneDi(p);
            if (ora === 1) this.messaggio(`${p.sigla} in testa a ${parte.nome}: ${fmt(tempo)}`, 'viola');
            else if (parte.passano && ora <= parte.passano && (posPrima === null || posPrima > parte.passano || prima === null)) {
              const rischio = this.classifica().filter((x) => !x.eliminato)[parte.passano];
              this.messaggio(`${p.sigla} sale P${ora} in ${parte.nome}${rischio ? `: ora a rischio ${rischio.sigla}` : ''}`, 'verde');
            }
          }
        } else if (this.tipo === 'prove' && p.statoUltimo === 'viola' && quando > 600) {
          this.messaggio(`Miglior tempo: ${p.sigla} ${fmt(tempo)} (gomme ${NOMI_MESCOLE[p.gomma.mescola]})`, 'viola');
        }
      }

      // gialla casuale
      if (this.stato === 'verde' && Math.random() < 0.004) {
        this.stato = 'gialla';
        this.fineGialla = quando + casuale(20, 60);
        this.messaggio(`Bandiera gialla nel settore ${intero(1, 3)}`, 'giallo');
      }

      // prossimo giro o rientro al box
      const finePista = this.parteAttuale.chiusa || this.stato === 'rossa' || g.annullato || p.programma.length === 0;
      if (finePista) {
        p.inPista = false;
        p.giro = null;
        this.pianificaUscita(p);
      } else {
        this.iniziaGiro(p, quando, p.programma.shift());
      }
    }

    // ---------- eventi della sessione ----------
    prossimoEventoSessione() {
      const parte = this.parteAttuale;
      const ev = [];
      if (!parte.iniziata) ev.push({ quando: parte.inizio, fai: () => this.iniziaParte() });
      else if (!parte.chiusa) ev.push({ quando: parte.fine, fai: () => this.chiudiParte() });
      if (this.stato === 'gialla' && this.fineGialla !== null) ev.push({ quando: this.fineGialla, fai: () => { this.stato = 'verde'; this.fineGialla = null; this.messaggio('Pista libera', 'verde'); } });
      if (this.rossaPrevista !== null && parte.iniziata && !parte.chiusa) ev.push({ quando: this.rossaPrevista, fai: () => this.bandieraRossa() });
      if (this.stato === 'rossa' && this.fineRossa !== null) ev.push({ quando: this.fineRossa, fai: () => this.riapri() });
      ev.sort((a, b) => a.quando - b.quando);
      return ev[0] || null;
    }

    iniziaParte() {
      const parte = this.parteAttuale;
      parte.iniziata = true;
      this.stato = 'verde';
      this.piloti.forEach((p) => { p.usciteParte = 0; this.pianificaUscita(p); });
      this.messaggio(`Semaforo verde: inizio ${parte.nome}`, 'verde');
    }

    chiudiParte() {
      const parte = this.parteAttuale;
      parte.chiusa = true;
      this.stato = 'scacchi';
      this.fineGialla = null;
      this.piloti.forEach((p) => { if (!p.inPista) { p.prossimaUscita = null; p.prossimoRun = null; } });
      this.messaggio(`Bandiera a scacchi: fine ${this.tipo === 'prove' ? this.nome : parte.nome}`, 'info');
    }

    // a parte chiusa, quando tutti sono rientrati: eliminati, parte successiva o fine
    controllaEsito() {
      const parte = this.parteAttuale;
      if (!parte.chiusa || parte.esito) return;
      if (this.piloti.some((p) => p.inPista) && this.t < parte.fine + 240) return;
      parte.esito = true;
      this.piloti.forEach((p) => { if (p.inPista) { p.inPista = false; p.giro = null; } });
      const classifica = this.classifica();
      if (this.tipo === 'qualifiche' && parte.passano) {
        const attivi = classifica.filter((p) => !p.eliminato);
        const fuori = attivi.slice(parte.passano);
        fuori.forEach((p) => { p.eliminato = parte.indice + 1; });
        attivi.forEach((p, i) => { p.posPrec = i + 1; });
        this.messaggio(`Eliminati in ${parte.nome}: ${fuori.map((p) => p.sigla).join(', ')}`, 'rosso');
      }
      if (this.parte < this.parti.length - 1) {
        this.parte += 1;
      } else {
        this.conclusa = true;
        const primo = classifica[0];
        this.messaggio(this.tipo === 'qualifiche'
          ? `Pole position: ${primo.nome} (${primo.squadra}) ${fmt(primo.tempiQ[2] || primo.migliore || 0)}`
          : `Sessione conclusa. Miglior tempo: ${primo.sigla} ${primo.migliore ? fmt(primo.migliore) : ''}`, 'info');
      }
    }

    bandieraRossa() {
      this.rossaPrevista = null;
      const inPista = this.piloti.filter((p) => p.inPista);
      const chi = inPista.length ? inPista[intero(0, inPista.length - 1)] : null;
      this.stato = 'rossa';
      this.fineGialla = null;
      this.fineRossa = this.t + casuale(300, 480);
      if (chi) {
        chi.fermo = true;
        chi.inPista = false;
        chi.giro = null;
        this.messaggio(`Bandiera rossa: auto ${chi.numero} (${chi.sigla}) ferma in pista`, 'rosso');
      } else {
        this.messaggio('Bandiera rossa: detriti in pista', 'rosso');
      }
      this.piloti.forEach((p) => {
        if (p.inPista && p.giro) p.giro.annullato = true;
        if (!p.inPista) { p.prossimaUscita = null; p.prossimoRun = null; }
      });
    }

    riapri() {
      this.stato = 'verde';
      this.fineRossa = null;
      this.messaggio('Pista riaperta: semaforo verde in uscita dai box', 'verde');
      this.piloti.forEach((p) => { if (!p.inPista) this.pianificaUscita(p); });
    }

    avanza(dt) {
      const fine = this.t + dt;
      for (let sicurezza = 0; sicurezza < 500; sicurezza++) {
        let prossimo = null;
        let quando = INF;
        for (const p of this.piloti) {
          if (p.inPista && p.giro) {
            const e = p.giro.inizio + p.giro.durata;
            if (e <= fine && e < quando) { quando = e; prossimo = () => this.fineGiro(p, e); }
          } else if (!p.inPista && p.prossimaUscita !== null && p.prossimaUscita <= fine && p.prossimaUscita < quando) {
            const e = p.prossimaUscita;
            quando = e;
            prossimo = () => this.uscita(p, e);
          }
        }
        const sess = this.prossimoEventoSessione();
        if (sess && sess.quando <= fine && sess.quando <= quando) { quando = sess.quando; prossimo = sess.fai; }
        if (!prossimo) break;
        this.t = Math.max(this.t, quando);
        this.aggiornaSettori(this.t);
        prossimo();
        this.controllaEsito();
        if (this.conclusa) return;
      }
      this.t = fine;
      this.aggiornaSettori(fine);
      this.controllaEsito();
      if (Math.random() < dt / 90) D.muoviMeteo(this.meteo);
    }

    // ---------- ordine ----------
    tempoDi(p) {
      if (this.tipo === 'prove') return p.migliore;
      if (p.eliminato) return p.tempiQ[p.eliminato - 1];
      return p.tempiQ[this.parte];
    }

    classifica() {
      const perTempo = (a, b) => {
        const ta = this.tempoDi(a), tb = this.tempoDi(b);
        if (ta !== null && tb !== null) return ta - tb;
        if (ta !== null) return -1;
        if (tb !== null) return 1;
        return this.tipo === 'qualifiche' ? a.posPrec - b.posPrec : a.numero - b.numero;
      };
      if (this.tipo === 'prove') return this.piloti.slice().sort(perTempo);
      const gruppo = (p) => (p.eliminato ? 3 - p.eliminato : 0); // attivi 0, fuori in Q2 1, fuori in Q1 2
      return this.piloti.slice().sort((a, b) => (gruppo(a) - gruppo(b)) || perTempo(a, b));
    }

    posizioneDi(p) { return this.classifica().indexOf(p) + 1; }

    // ---------- stato normalizzato ----------
    istantanea() {
      const c = this.classifica();
      const parte = this.parteAttuale;
      const inPausa = !parte.iniziata;
      const tempoRimasto = inPausa ? null : Math.max(0, parte.fine - this.t);

      let primoDelGruppo = null;
      const piloti = c.map((p, i) => {
        const tempo = this.tempoDi(p);
        const davanti = c[i - 1];
        const stessoGruppo = davanti && (davanti.eliminato || 0) === (p.eliminato || 0);
        if (!stessoGruppo) primoDelGruppo = p;
        const tLeader = this.tempoDi(primoDelGruppo);
        const tDavanti = stessoGruppo ? this.tempoDi(davanti) : null;
        const g = p.giro;
        const settori = [0, 1, 2].map((k) => (g && g.settori[k] !== null)
          ? { tempo: g.settori[k], stato: g.stati[k] }
          : { tempo: p.settoriPrec[k], stato: p.settoriPrec[k] === null ? 'vuoto' : 'vecchio' });
        return {
          posizione: i + 1,
          numero: p.numero,
          sigla: p.sigla,
          nome: p.nome,
          squadra: p.squadra,
          colore: p.colore,
          griglia: null,
          giri: p.giri,
          tempo,
          distaccoSec: tempo !== null && tLeader !== null && p !== primoDelGruppo ? tempo - tLeader : null,
          giriDoppiato: 0,
          intervalloSec: tempo !== null && tDavanti !== null ? tempo - tDavanti : null,
          intervalloGiri: 0,
          tendenza: null,
          ultimoGiro: p.ultimoGiro,
          statoUltimo: p.statoUltimo,
          migliorGiro: p.migliore,
          giroVeloce: this.giroVeloce.sigla === p.sigla,
          settori,
          migliorSettori: p.migliorSettori.map((v, k) => ({
            tempo: Number.isFinite(v) ? v : null,
            stato: !Number.isFinite(v) ? 'vuoto' : v === this.migliorSettori[k] ? 'viola' : 'verde'
          })),
          gomma: { mescola: p.gomma.mescola, giri: p.gomma.giri, nuova: p.gomma.nuova },
          giriPerMescola: Object.assign({}, p.giriPerMescola),
          soste: p.uscite,
          inBox: false,
          inGarage: !p.inPista,
          uscitaBox: !!(g && g.tipo === 'out'),
          rientro: !!(g && (g.tipo === 'in' || g.tipo === 'cool' || g.annullato)),
          giroLanciato: g && g.tipo === 'push' && !g.annullato
            ? { settori: g.settori.map((v, k) => ({ tempo: v, stato: v === null ? 'vuoto' : g.stati[k] })), trascorso: this.t - g.inizio, cancellato: g.cancellato }
            : null,
          ritirato: false,
          fermo: p.fermo,
          finito: false,
          eliminato: p.eliminato,
          tempiQ: p.tempiQ.slice(),
          storico: p.storico.slice(-8)
        };
      });

      return {
        fonte: 'demo',
        aggiornato: Date.now(),
        sessione: {
          tipo: this.tipo,
          nome: this.tipo === 'qualifiche' ? `Qualifiche · ${parte.nome}` : this.nome,
          evento: PISTA.evento,
          circuito: PISTA.circuito,
          parte: this.tipo === 'qualifiche' ? this.parte + 1 : null,
          nomeParte: parte.nome,
          passano: parte.passano,
          inPausa,
          ripresaTra: inPausa ? Math.max(0, parte.inizio - this.t) : null,
          tempoRimasto,
          giroCorrente: null,
          giriTotali: null,
          tempoTrascorso: this.t,
          statoPista: this.stato,
          perditaBox: null,
          conclusa: this.conclusa,
          giroVeloce: Number.isFinite(this.giroVeloce.tempo) ? this.giroVeloce : null,
          migliorSettori: this.migliorSettori.map((v, k) => ({ tempo: Number.isFinite(v) ? v : null, sigla: this.migliorSettoriDi[k] }))
        },
        meteo: Object.assign({}, this.meteo),
        piloti,
        messaggi: this.messaggi.slice(-60).reverse()
      };
    }

    messaggio(testo, tipo) {
      this.messaggi.push({ tempoGara: this.t, testo, tipo: tipo || 'info' });
    }
  }

  D.SimTempi = SimTempi;
})();

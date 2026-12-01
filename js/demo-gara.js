/*
 * DEMO GARA: simula una gara completa con piloti, squadre e circuito INVENTATI (vedi demo-comune.js).
 * Produce lo stesso "stato normalizzato" della fonte MultiViewer,
 * cosi' l'interfaccia non deve sapere da dove arrivano i dati.
 */
(function () {
  'use strict';

  const { PISTA, MESCOLE, NOMI_MESCOLE, casuale, intero, rumore, fmt } = window.PitwallDemo;

  function pianoGomme(posGriglia) {
    const partenza = posGriglia <= 10 ? (Math.random() < 0.6 ? 'S' : 'M') : (Math.random() < 0.5 ? 'M' : 'H');
    const dueSoste = Math.random() < 0.3;
    if (dueSoste) {
      return { partenza, soste: [{ giro: intero(13, 19), mescola: 'M' }, { giro: intero(34, 42), mescola: partenza === 'H' ? 'S' : 'H' }] };
    }
    const giro = partenza === 'S' ? intero(16, 23) : partenza === 'M' ? intero(22, 30) : intero(30, 38);
    return { partenza, soste: [{ giro, mescola: partenza === 'H' ? 'M' : 'H' }] };
  }

  class SimGara {
    constructor() {
      this.tipo = 'gara';
      this.ricomincia();
    }

    ricomincia() {
      this.t = 0;
      this.messaggi = [];
      this.stato = 'verde';
      this.fineVsc = null;
      this.fineGialla = null;
      this.vscUsate = 0;
      this.bandiera = false;
      this.conclusa = false;
      this.migliorSettori = [Infinity, Infinity, Infinity];
      this.giroVeloce = { tempo: Infinity, sigla: null, giro: null };
      this.meteo = window.PitwallDemo.nuovoMeteo();
      this.migliorSettoriDi = [null, null, null];

      const griglia = window.PitwallDemo.schieramento()
        .sort((a, b) => (a.passo + rumore() * 0.35) - (b.passo + rumore() * 0.35));

      this.piloti = griglia.map((p, i) => {
        const piano = pianoGomme(i + 1);
        return Object.assign(p, {
          griglia: i + 1,
          giri: 0,
          passaggi: [i * 0.22],
          inizioGiro: i * 0.22,
          tempoGiro: 0,
          settoriPiano: [0, 0, 0],
          settori: [null, null, null],
          statiSettori: ['vuoto', 'vuoto', 'vuoto'],
          settoriPrecedenti: [null, null, null],
          statiPrecedenti: ['vuoto', 'vuoto', 'vuoto'],
          migliorSettori: [Infinity, Infinity, Infinity],
          ultimoGiro: null, statoUltimo: 'vuoto',
          migliorGiro: null,
          storico: [],
          gomma: { mescola: piano.partenza, giri: 0, nuova: true },
          soste: 0,
          piano: piano.soste,
          giroBox: null,
          ritirato: false,
          finito: false,
          intervalli: {}
        });
      });
      this.piloti.forEach((p) => this.nuovoGiro(p, p.inizioGiro));
      this.messaggio('Semaforo verde: la gara e\' iniziata (DATI DEMO)', 'info');
    }

    // ---------- simulazione ----------
    passoGiro(p, numeroGiro) {
      const m = MESCOLE[p.gomma.mescola];
      const usura = m.degrado * p.gomma.giri * (1 + p.gomma.giri / 40);
      return PISTA.baseGiro + p.passo + m.passo + usura - 0.055 * numeroGiro + rumore() * 0.22;
    }

    nuovoGiro(p, adesso) {
      const numero = p.giri + 1;
      const puro = this.passoGiro(p, numero);
      const s = PISTA.quoteSettori.map((q) => puro * q * (1 + rumore() * 0.006));

      if (numero === 1) s[0] += 3.0 + p.griglia * 0.12;                     // partenza da fermo
      if (Math.random() < 0.025) s[intero(0, 2)] += casuale(0.8, 2.5);       // piccolo errore

      // sosta: prevista in questo giro? Con VSC conviene anticiparla.
      const prossima = p.piano[0];
      if (prossima && this.stato === 'vsc' && prossima.giro - numero <= 6 && prossima.giro - numero >= 0) prossima.giro = numero;
      if (prossima && prossima.giro === numero && numero < PISTA.giri) {
        s[2] += this.stato === 'vsc' ? PISTA.perditaBox * 0.55 : PISTA.perditaBox;
        p.giroBox = numero;
      }

      if (this.stato === 'vsc') for (let k = 0; k < 3; k++) s[k] *= 1.32;

      // sorpassi difficili: se raggiunge l'auto davanti, spesso resta dietro
      let totale = s[0] + s[1] + s[2];
      if (numero > 1 && p.giroBox !== numero) {
        const davanti = this.autoDavanti(p);
        if (davanti && davanti.giri === p.giri && !davanti.finito && davanti.giroBox !== davanti.giri + 1) {
          const arrivoDavanti = davanti.inizioGiro + davanti.tempoGiro;
          if (adesso + totale < arrivoDavanti + 0.25 && Math.random() < 0.62) {
            const extra = arrivoDavanti + casuale(0.25, 0.7) - (adesso + totale);
            s[2] += extra;
            totale += extra;
          }
        }
      }

      p.inizioGiro = adesso;
      p.tempoGiro = totale;
      p.settoriPiano = s;
      p.settoriPrecedenti = p.settori;
      p.statiPrecedenti = p.statiSettori;
      p.settori = [null, null, null];
      p.statiSettori = ['vuoto', 'vuoto', 'vuoto'];
      p.cancellato = Math.random() < 0.015;
    }

    autoDavanti(p) {
      const c = this.classifica();
      const i = c.indexOf(p);
      return i > 0 ? c[i - 1] : null;
    }

    registraSettore(p, k, valore) {
      p.settori[k] = valore;
      if (p.cancellato) { p.statiSettori[k] = 'giallo'; return; }
      if (valore < this.migliorSettori[k]) { this.migliorSettori[k] = valore; this.migliorSettoriDi[k] = p.sigla; p.statiSettori[k] = 'viola'; }
      else if (valore < p.migliorSettori[k]) p.statiSettori[k] = 'verde';
      else p.statiSettori[k] = 'giallo';
      if (valore < p.migliorSettori[k]) p.migliorSettori[k] = valore;
    }

    avanza(dt) {
      const fine = this.t + dt;
      // eventi di fine giro in ordine cronologico
      for (;;) {
        let prossimo = null;
        for (const p of this.piloti) {
          if (p.ritirato || p.finito) continue;
          const arrivo = p.inizioGiro + p.tempoGiro;
          if (arrivo <= fine && (!prossimo || arrivo < prossimo.inizioGiro + prossimo.tempoGiro)) prossimo = p;
        }
        if (!prossimo) break;
        const quando = prossimo.inizioGiro + prossimo.tempoGiro;
        this.t = quando;
        this.aggiornaSettori(quando);
        this.fineGiro(prossimo, quando);
      }
      this.t = fine;
      this.aggiornaSettori(fine);

      if (this.stato === 'gialla' && this.t >= this.fineGialla) {
        this.stato = 'verde';
        this.messaggio('Pista libera', 'verde');
      }
      if (this.bandiera && this.piloti.every((p) => p.finito || p.ritirato)) {
        this.conclusa = true;
        this.messaggio('Gara conclusa. Classifica definitiva.', 'info');
      }
    }

    aggiornaSettori(adesso) {
      for (const p of this.piloti) {
        if (p.ritirato || p.finito) continue;
        const trascorso = adesso - p.inizioGiro;
        if (p.settori[0] === null && trascorso >= p.settoriPiano[0]) this.registraSettore(p, 0, p.settoriPiano[0]);
        if (p.settori[1] === null && trascorso >= p.settoriPiano[0] + p.settoriPiano[1]) this.registraSettore(p, 1, p.settoriPiano[1]);
      }
    }

    fineGiro(p, quando) {
      if (p.settori[0] === null) this.registraSettore(p, 0, p.settoriPiano[0]);
      if (p.settori[1] === null) this.registraSettore(p, 1, p.settoriPiano[1]);
      this.registraSettore(p, 2, p.settoriPiano[2]);

      p.giri += 1;
      p.passaggi[p.giri] = quando;
      const tempo = p.tempoGiro;
      p.ultimoGiro = tempo;
      p.storico.push({ giro: p.giri, tempo, cancellato: p.cancellato, box: p.giroBox === p.giri, mescola: p.gomma.mescola });
      p.gomma.giri += 1;

      if (p.cancellato) {
        p.statoUltimo = 'cancellato';
        this.messaggio(`Auto ${p.numero} (${p.sigla}) tempo cancellato al giro ${p.giri}: limiti della pista`, 'info');
      } else if (tempo < this.giroVeloce.tempo && p.giroBox !== p.giri) {
        const primo = this.giroVeloce.tempo === Infinity;
        this.giroVeloce = { tempo, sigla: p.sigla, giro: p.giri };
        p.migliorGiro = tempo;
        p.statoUltimo = 'viola';
        if (!primo && p.giri > 2) this.messaggio(`Giro piu' veloce: ${p.sigla} ${fmt(tempo)} (giro ${p.giri})`, 'viola');
      } else if (p.migliorGiro === null || tempo < p.migliorGiro) {
        p.migliorGiro = tempo;
        p.statoUltimo = 'verde';
      } else {
        p.statoUltimo = 'giallo';
      }

      if (p.giroBox === p.giri) {
        const sosta = p.piano.shift();
        p.soste += 1;
        p.gomma = { mescola: sosta.mescola, giri: 0, nuova: true };
        this.messaggio(`${p.sigla} ai box: sosta ${p.soste}, monta gomme ${NOMI_MESCOLE[sosta.mescola]}`, 'box');
      }

      // primo a completare l'ultimo giro: bandiera a scacchi
      if (!this.bandiera && p.giri >= PISTA.giri) {
        this.bandiera = true;
        this.stato = 'scacchi';
        this.messaggio(`Bandiera a scacchi: vince ${p.nome} (${p.squadra})`, 'info');
      }
      if (this.bandiera) { p.finito = true; return; }

      if (this.classifica()[0] === p) this.eventiDelGiro(p.giri + 1);

      if (p.giri > 1 && Math.random() < 0.0016) {
        p.ritirato = true;
        this.messaggio(`Auto ${p.numero} (${p.sigla}) ritirata: problema tecnico`, 'rosso');
        if (this.stato === 'verde' && this.vscUsate < 2 && Math.random() < 0.6) this.attivaVsc(p.giri + 1);
        return;
      }

      this.nuovoGiro(p, quando);
    }

    attivaVsc(giro) {
      this.stato = 'vsc';
      this.vscUsate += 1;
      this.fineVsc = giro + intero(2, 3);
      this.messaggio('Virtual Safety Car attivata', 'giallo');
    }

    eventiDelGiro(giro) {
      if (giro === 3) this.messaggio('DRS abilitato', 'info');
      if (this.stato === 'vsc' && giro >= this.fineVsc) {
        this.stato = 'verde';
        this.messaggio('Virtual Safety Car terminata: si torna a correre', 'verde');
      } else if (this.stato === 'verde' && giro > 4 && giro < PISTA.giri - 3) {
        if (this.vscUsate < 1 && Math.random() < 0.025) this.attivaVsc(giro);
        else if (Math.random() < 0.06) {
          this.stato = 'gialla';
          this.fineGialla = this.t + casuale(25, 70);
          this.messaggio(`Bandiera gialla nel settore ${intero(1, 3)}`, 'giallo');
        }
      }
      window.PitwallDemo.muoviMeteo(this.meteo); // meteo che cambia piano piano
    }

    // ---------- ordine e distacchi ----------
    classifica() {
      return this.piloti.slice().sort((a, b) => {
        if (a.ritirato !== b.ritirato) return a.ritirato ? 1 : -1;
        if (a.giri !== b.giri) return b.giri - a.giri;
        return a.passaggi[a.giri] - b.passaggi[b.giri];
      });
    }

    // quanti giri ha di vantaggio "rif" su "p" al momento in cui p ha chiuso l'ultimo giro
    static giriDiDistacco(p, rif) {
      const L = p.giri;
      let n = 0;
      while (rif.passaggi[L + n + 1] !== undefined && rif.passaggi[L + n + 1] < p.passaggi[L]) n++;
      return n;
    }

    // ---------- stato normalizzato (lo stesso formato che dara' MultiViewer) ----------
    istantanea() {
      const c = this.classifica();
      const leader = c[0];
      const giroCorrente = Math.min(PISTA.giri, leader.giri + (this.bandiera ? 0 : 1));

      const piloti = c.map((p, i) => {
        const L = p.giri;
        let distaccoSec = null, giriDoppiato = 0, intervalloSec = null, intervalloGiri = 0, tendenza = null;
        if (!p.ritirato && i > 0) {
          distaccoSec = p.passaggi[L] - leader.passaggi[L];
          giriDoppiato = SimGara.giriDiDistacco(p, leader);
          const davanti = c[i - 1];
          intervalloSec = p.passaggi[L] - davanti.passaggi[L];
          intervalloGiri = SimGara.giriDiDistacco(p, davanti);
          if (L > 0 && p.intervalli[L] === undefined) p.intervalli[L] = { davanti: davanti.sigla, valore: intervalloSec };
          const ora = p.intervalli[L], prima = p.intervalli[L - 1];
          if (ora && prima && ora.davanti === prima.davanti) tendenza = ora.valore - prima.valore;
        }
        const trascorso = this.t - p.inizioGiro;
        const inBox = !p.ritirato && !p.finito && p.giroBox === p.giri + 1 && trascorso > p.tempoGiro - 24;
        const uscitaBox = !p.ritirato && !p.finito && p.giroBox === p.giri && p.giri > 0 && trascorso < 18;
        const settori = [0, 1, 2].map((k) => p.settori[k] !== null
          ? { tempo: p.settori[k], stato: p.statiSettori[k] }
          : { tempo: p.settoriPrecedenti[k], stato: p.settoriPrecedenti[k] === null ? 'vuoto' : 'vecchio' });
        return {
          posizione: i + 1,
          numero: p.numero,
          sigla: p.sigla,
          nome: p.nome,
          squadra: p.squadra,
          colore: p.colore,
          griglia: p.griglia,
          giri: p.giri,
          distaccoSec, giriDoppiato, intervalloSec, intervalloGiri, tendenza,
          ultimoGiro: p.ultimoGiro, statoUltimo: p.statoUltimo,
          migliorGiro: p.migliorGiro,
          giroVeloce: this.giroVeloce.sigla === p.sigla,
          settori,
          migliorSettori: p.migliorSettori.map((v, k) => ({
            tempo: Number.isFinite(v) ? v : null,
            stato: !Number.isFinite(v) ? 'vuoto' : v === this.migliorSettori[k] ? 'viola' : 'verde'
          })),
          gomma: { mescola: p.gomma.mescola, giri: p.gomma.giri, nuova: p.gomma.nuova },
          soste: p.soste,
          inBox, uscitaBox,
          ritirato: p.ritirato,
          finito: p.finito,
          storico: p.storico.slice(-8)
        };
      });

      return {
        fonte: 'demo',
        aggiornato: Date.now(),
        sessione: {
          tipo: 'gara',
          nome: 'Gara',
          evento: PISTA.evento,
          circuito: PISTA.circuito,
          giroCorrente,
          giriTotali: PISTA.giri,
          tempoTrascorso: this.t,
          tempoRimasto: null,
          statoPista: this.stato,             // verde | gialla | vsc | sc | rossa | scacchi
          perditaBox: PISTA.perditaBox,
          conclusa: this.conclusa,
          giroVeloce: Number.isFinite(this.giroVeloce.tempo) ? this.giroVeloce : null,
          migliorSettori: this.migliorSettori.map((v, k) => ({ tempo: Number.isFinite(v) ? v : null, sigla: this.migliorSettoriDi[k] }))
        },
        meteo: Object.assign({}, this.meteo),
        piloti,
        messaggi: this.messaggi.slice(-60).reverse()
      };
    }

    finita() { return this.conclusa; }

    messaggio(testo, tipo) {
      this.messaggi.push({ tempoGara: this.t, testo, tipo: tipo || 'info' });
    }
  }

  window.PitwallDemo.SimGara = SimGara;
})();

/*
 * Fonte DEMO: tre simulazioni con dati INVENTATI (prove libere, qualifiche, gara).
 * Avanza solo quella della schermata scelta; le altre restano ferme dove erano.
 * Nessuna connessione: tutto succede nel browser.
 */
(function () {
  'use strict';

  const D = window.PitwallDemo;

  class FonteDemo {
    constructor(opzioni) {
      this.nome = 'demo';
      this.velocita = (opzioni && opzioni.velocitaIniziale) || 4;
      this.inPausa = false;
      this.ascoltatori = [];
      this.timer = null;
      this.sim = {};
      this.tipo = (opzioni && opzioni.sessione) || 'gara';
    }

    simulatore(tipo) {
      const t = tipo || this.tipo;
      if (!this.sim[t]) this.sim[t] = t === 'gara' ? new D.SimGara() : new D.SimTempi(t);
      return this.sim[t];
    }

    avvia() {
      if (this.timer) return;
      let ultimo = performance.now();
      this.timer = setInterval(() => {
        const ora = performance.now();
        const dt = Math.min(1, (ora - ultimo) / 1000);
        ultimo = ora;
        const s = this.simulatore();
        if (!this.inPausa && !s.finita()) s.avanza(dt * this.velocita);
        this.notifica();
      }, 250);
    }
    ferma() { clearInterval(this.timer); this.timer = null; }
    allAggiornamento(fn) { this.ascoltatori.push(fn); }
    notifica() {
      const s = this.simulatore().istantanea();
      s.demo = { velocita: this.velocita, inPausa: this.inPausa };
      this.ascoltatori.forEach((fn) => fn(s));
    }
    impostaVelocita(v) { this.velocita = v; }
    pausa(si) { this.inPausa = si; }
    ricomincia() { this.simulatore().ricomincia(); }
    cambiaSessione(tipo) { this.tipo = tipo; this.notifica(); }
  }

  window.FonteDemo = FonteDemo;
})();

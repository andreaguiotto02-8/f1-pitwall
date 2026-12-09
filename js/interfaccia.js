/*
 * Interfaccia del Pitwall: disegna lo "stato normalizzato" (demo, sessione vera o diretta) senza sapere da dove arriva.
 * Schermata Gara = selettore Sessione (Prove / Qualifiche / Gara) + classifica a una riga per pilota.
 * Home e informazioni in alto si aggiornano sempre; le parti pesanti solo quando la schermata Gara e' aperta.
 */
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const ok = (v) => v !== null && v !== undefined && Number.isFinite(v);
  const metti = (el, testo) => { if (el && el.textContent !== testo) el.textContent = testo; };

  const fmtGiro = (s) => {
    if (!ok(s)) return '—';
    const m = Math.floor(s / 60);
    return m + ':' + (s - m * 60).toFixed(3).padStart(6, '0');
  };
  const fmtSett = (s) => (ok(s) ? s.toFixed(3) : '—');
  const fmtGap = (sec, giri) => {
    if (giri > 0) return '+' + giri + (giri > 1 ? ' giri' : ' giro');
    if (!ok(sec)) return '—';
    return '+' + sec.toFixed(3);
  };
  const fmtOrologio = (s) => {
    if (!ok(s)) return '--:--:--';
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60);
    return [h, m, x].map((v) => String(v).padStart(2, '0')).join(':');
  };
  const fmtMinuti = (s) => {
    if (!ok(s)) return '--:--';
    const t = Math.ceil(s);
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(x).padStart(2, '0');
  };

  const STATI_PISTA = {
    verde: 'PISTA LIBERA', gialla: 'BANDIERA GIALLA', vsc: 'VIRTUAL SAFETY CAR',
    sc: 'SAFETY CAR', rossa: 'BANDIERA ROSSA', scacchi: 'BANDIERA A SCACCHI'
  };
  const NOMI_GOMME = { S: 'Morbida', M: 'Media', H: 'Dura', I: 'Intermedia', W: 'Bagnato' };
  const NOMI_VISTE = { prove: 'Prove libere', qualifiche: 'Qualifiche', gara: 'Gara' };
  const APRI = { prove: 'Apri le prove', qualifiche: 'Apri le qualifiche', gara: 'Apri la gara' };

  const mescola = (m, piccola) => `<span class="mescola${piccola ? ' piccola' : ''} m-${esc(m)}" title="${esc(NOMI_GOMME[m] || '')}">${esc(m)}</span>`;
  // tempo "di classifica": in prove/qualifiche il miglior tempo valido, in gara il miglior giro
  const tempoDi = (p) => (p.tempo !== undefined ? p.tempo : (p.migliorGiro !== undefined ? p.migliorGiro : null));
  const cognome = (p) => (String(p.nome || '').split(' ').slice(1).join(' ') || p.nome || p.sigla || '');

  const ui = {
    preferito: localStorage.getItem('pitwall.preferito') || localStorage.getItem('pitwall.pilota') || null,
    modo: localStorage.getItem('pitwall.modo') === 'davanti' ? 'davanti' : 'primo',
    vista: 'gara',
    visibile: false,      // la schermata Gara e' aperta?
    cambiPosizione: {},   // sigla -> { verso: 'su'|'giu', fino: timestamp }
    posizioniPrima: {},
    ultimoStato: null,
    tocco: false,
    inAttesa: null,
    NOMI_VISTE,

    inizia(opzioni) {
      this.opzioni = opzioni || {};

      $('#sessione-sel').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-vista]');
        if (b) this.scegliVista(b.dataset.vista, true);
      });
      const passa = () => { if (this.ultimoStato && this.ultimoStato.sessione.tipo) this.scegliVista(this.ultimoStato.sessione.tipo, true); };
      $('#avviso-vista').addEventListener('click', passa);
      $('#avviso-vista').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); passa(); } });
      $('#classifica').addEventListener('click', (e) => {
        const riga = e.target.closest('button[data-sigla]');
        if (riga) this.scegliPreferito(riga.dataset.sigla === this.preferito ? null : riga.dataset.sigla);
      });
      $('#preferito').addEventListener('click', (e) => {
        if (e.target.closest('.pref-togli')) this.scegliPreferito(null);
      });
      $('#modo-distacco').addEventListener('click', () => {
        this.modo = this.modo === 'primo' ? 'davanti' : 'primo';
        localStorage.setItem('pitwall.modo', this.modo);
        if (this.ultimoStato) this.disegna(this.ultimoStato);
      });
      // mentre il dito e' sulla classifica non si ridisegna (cosi' il tocco non va perso)
      const lista = $('#classifica');
      lista.addEventListener('touchstart', () => { this.tocco = true; }, { passive: true });
      const fine = () => setTimeout(() => {
        this.tocco = false;
        if (this.inAttesa) { const s = this.inAttesa; this.inAttesa = null; this.disegna(s); }
      }, 350);
      lista.addEventListener('touchend', fine, { passive: true });
      lista.addEventListener('touchcancel', fine, { passive: true });
    },

    // la schermata Gara si apre o si chiude: all'apertura si ridisegna subito
    mostra(si) {
      this.visibile = !!si;
      if (si && this.ultimoStato) this.disegna(this.ultimoStato);
    },

    scegliVista(vista, aMano) {
      if (!NOMI_VISTE[vista]) return;
      if (aMano && this.bloccaVista && vista !== this.bloccaVista) { if (this.opzioni.alBlocco) this.opzioni.alBlocco(); return; }   // in una sessione vera la schermata e' quella della sessione
      this.vista = vista;
      document.body.dataset.vista = vista;
      document.querySelectorAll('#sessione-sel button[data-vista]').forEach((b) => {
        const attivo = b.dataset.vista === vista;
        const fermo = !!this.bloccaVista && b.dataset.vista !== this.bloccaVista;
        b.classList.toggle('bloccato', fermo);
        b.setAttribute('aria-disabled', fermo ? 'true' : 'false');
        b.classList.toggle('attivo', attivo);
        b.setAttribute('aria-pressed', attivo ? 'true' : 'false');
      });
      $('#nota-blocco').hidden = true;   // la nota compare solo se tocchi una sessione non disponibile
      this.posizioniPrima = {};
      this.cambiPosizione = {};
      if (this.opzioni.alCambioVista) this.opzioni.alCambioVista(vista, aMano);
      if (this.ultimoStato) this.disegna(this.ultimoStato);
    },

    scegliPreferito(sigla) {
      const prima = this.preferito;
      this.preferito = sigla;
      if (sigla) localStorage.setItem('pitwall.preferito', sigla);
      else localStorage.removeItem('pitwall.preferito');
      if (this.ultimoStato) this.disegna(this.ultimoStato);
      if (this.opzioni.alPreferito && prima !== sigla) this.opzioni.alPreferito(prima, sigla);
    },
    // rimette il preferito senza chiedere conferma (usato da "Annulla")
    ripristinaPreferito(sigla) {
      this.preferito = sigla;
      if (sigla) localStorage.setItem('pitwall.preferito', sigla);
      else localStorage.removeItem('pitwall.preferito');
      if (this.ultimoStato) this.disegna(this.ultimoStato);
    },

    disegna(stato) {
      if (this.tocco) { this.inAttesa = stato; return; }
      this.ultimoStato = stato;
      this.intestazione(stato);
      this.home(stato);
      if (!this.visibile) return;   // schermata nascosta: inutile ridisegnare la classifica
      this.classifica(stato);
      this.schedaPreferito(stato);
      this.riquadroQuali(stato);
      this.lanciati(stato);
      this.riferimenti(stato);
      this.messaggi(stato);
    },

    // ---------- Home: prossima/ultima sessione ----------
    home(stato) {
      const s = stato.sessione;
      const tipo = s.tipo || this.vista;
      const demo = stato.fonte === 'demo', diff = stato.fonte === 'differita';
      metti($('#home-sopra'), demo ? 'Demo · dati inventati' : diff ? 'Ultima sessione vera' : 'In diretta');
      metti($('#home-evento'), s.evento || '—');
      let dettaglio = NOMI_VISTE[tipo] || '';
      if (s.circuito) dettaglio += ' · ' + s.circuito;
      if (tipo === 'gara' && s.giroCorrente) dettaglio += ` · giro ${s.giroCorrente} di ${s.giriTotali || '?'}`;
      metti($('#home-dettaglio'), dettaglio);
      metti($('#apri-gara'), APRI[this.bloccaVista || 'gara']);
    },

    // ---------- informazioni in alto ----------
    intestazione(stato) {
      const s = stato.sessione;
      document.body.dataset.statoPista = s.statoPista;
      const demo = stato.fonte === 'demo';
      const diff = stato.fonte === 'differita';
      const fonte = demo ? 'Demo' : diff ? 'Sessione vera' : 'In diretta';
      metti($('#evento'), s.evento || '—');
      metti($('#circuito'), [fonte, s.circuito, s.nome].filter(Boolean).join(' · '));

      let etichetta = 'GIRO', valore = '—';
      if (this.vista === 'gara') {
        valore = s.giroCorrente ? `${s.giroCorrente}/${s.giriTotali || '?'}` : '—';
      } else if (s.inPausa && ok(s.ripresaTra)) {
        etichetta = `${s.nomeParte || ''} TRA`; valore = fmtMinuti(s.ripresaTra);
      } else {
        etichetta = this.vista === 'qualifiche' && s.nomeParte ? `${s.nomeParte} · RIMASTO` : 'TEMPO RIMASTO';
        valore = s.conclusa ? 'FINE' : fmtMinuti(s.tempoRimasto);
      }
      metti($('#contatore-etichetta'), etichetta);
      metti($('#contatore'), valore);
      metti($('#stato-pista'), s.inPausa ? 'PAUSA' : (STATI_PISTA[s.statoPista] || s.statoPista));

      const m = stato.meteo || {};
      const n = (v, d) => (ok(v) ? v.toFixed(d) : '—');
      const meteo = `<span>Aria <b>${n(m.aria, 0)}°</b></span><span>Pista <b>${n(m.pista, 0)}°</b></span>` +
        `<span>Umidità <b>${n(m.umidita, 0)}%</b></span><span>Vento <b>${n(m.vento, 1)}</b></span>` +
        `<span>${m.pioggia ? '<b class="pioggia">Pioggia</b>' : 'Asciutto'}</span>`;
      if ($('#meteo').innerHTML !== meteo) $('#meteo').innerHTML = meteo;

      const avviso = $('#avviso-vista');
      if (!demo && !diff && s.tipo && s.tipo !== this.vista) {
        avviso.hidden = false;
        metti(avviso, `In diretta c'è: ${NOMI_VISTE[s.tipo].toLowerCase()}. Tocca per vederla.`);
      } else {
        avviso.hidden = true;
      }

      $('#apri-comandi').hidden = !stato.demo;
      if (stato.demo) {
        metti($('#vel-ora'), stato.demo.inPausa ? 'in pausa' : stato.demo.velocita + '×');
        document.querySelectorAll('[data-velocita]').forEach((b) =>
          b.classList.toggle('attivo', Number(b.dataset.velocita) === stato.demo.velocita));
        const pausa = $('#pausa');
        if (pausa) metti(pausa, stato.demo.inPausa ? '▶ Riprendi' : '❚❚ Pausa');
      }
    },

    // ---------- classifica: una riga per pilota ----------
    classifica(stato) {
      const vista = this.vista;
      const s = stato.sessione;
      const vuota = !stato.piloti.length;
      $('#vuoto-classifica').hidden = !vuota;
      $('#aiuto-classifica').hidden = vuota;
      $('#legenda-gomme').hidden = vuota || vista === 'qualifiche';
      $('#modo-distacco').hidden = vista !== 'gara' || vuota;
      metti($('#modo-distacco'), this.modo === 'primo' ? 'Distacco: dal primo' : 'Distacco: dal davanti');
      metti($('#titolo-classifica'), vista === 'gara' ? 'Classifica' : vista === 'qualifiche' ? 'Tempi migliori' : 'Tempi migliori');
      metti($('#aiuto-classifica'), vista === 'gara'
        ? 'Distacco e ultimo giro. Tocca un pilota per seguirlo ★'
        : 'Tempo migliore e distacco dal primo. Tocca un pilota per seguirlo ★');
      const ora = Date.now();
      const passano = vista === 'qualifiche' ? s.passano : null;

      const righe = stato.piloti.map((p) => {
        const prima = this.posizioniPrima[p.sigla];
        if (prima && prima !== p.posizione && !p.ritirato) {
          this.cambiPosizione[p.sigla] = { verso: p.posizione < prima ? 'su' : 'giu', fino: ora + 4000 };
        }
        this.posizioniPrima[p.sigla] = p.posizione;
        const cambio = this.cambiPosizione[p.sigla];
        const classi = ['pil'];
        if (cambio && cambio.fino > ora) classi.push('pos-' + cambio.verso);
        if (p.sigla === this.preferito) classi.push('pref');
        if (p.ritirato) classi.push('rit');
        if (p.eliminato) classi.push('eliminato');
        if (vista === 'qualifiche') classi.push('senza-gomma');
        let liClasse = '';
        if (passano && !p.eliminato) {
          if (p.posizione > passano) classi.push('zona-out');
          if (p.posizione === passano) liClasse = ' class="taglio"';
        }

        // riga piccola sotto il nome: cosa sta facendo (parole semplici) oppure la squadra
        let tag = '', tagClasse = '';
        if (p.ritirato) { tag = 'Ritirato'; tagClasse = 'tg-rit'; }
        else if (p.fermo) { tag = 'Fermo in pista'; tagClasse = 'tg-rit'; }
        else if (p.inBox) { tag = 'Ai box'; tagClasse = 'tg-box'; }
        else if (p.finito) { tag = 'Ha finito'; tagClasse = 'tg-fin'; }
        else if (p.giroLanciato) { tag = 'Giro lanciato'; tagClasse = 'tg-lanciato'; }
        else if (p.uscitaBox) { tag = 'Esce dai box'; tagClasse = 'tg-out'; }
        else if (p.rientro) { tag = 'Rientra ai box'; tagClasse = 'tg-box'; }
        else if (p.eliminato) { tag = `Fuori in Q${p.eliminato}`; tagClasse = 'tg-rit'; }
        else if (p.inGarage && vista !== 'gara') { tag = 'Nel garage'; }
        const sotto = tag || [p.squadra, vista === 'prove' && ok(p.giri) ? p.giri + ' giri' : ''].filter(Boolean).join(' · ');

        const g = p.gomma || {};
        const gomma = vista === 'qualifiche' ? '' : `<span class="gomma">${mescola(g.mescola)}<span class="eta">${ok(g.giri) ? g.giri : ''}</span></span>`;
        const pos = p.ritirato ? '—' : p.posizione;
        const mini = vista === 'qualifiche'
          ? '<span class="mini-sett">' + (p.giroLanciato ? p.giroLanciato.settori : p.settori || []).map((x) => `<i class="s-${x.stato}"></i>`).join('') + '</span>' : '';

        let principale = '', secondario = '';
        if (vista === 'gara') {
          if (p.ritirato) { principale = ''; }
          else if (p.posizione === 1) principale = '<span class="leader">In testa</span>';
          else if (this.modo === 'primo') principale = fmtGap(p.distaccoSec, p.giriDoppiato);
          else {
            const vicino = !p.intervalloGiri && ok(p.intervalloSec) && p.intervalloSec < 1;
            let freccia = '';
            if (ok(p.tendenza) && Math.abs(p.tendenza) > 0.05) freccia = p.tendenza < 0 ? '<span class="tend tend-su">▲</span>' : '<span class="tend tend-giu">▼</span>';
            principale = `<span class="${vicino ? 'drs' : ''}">${fmtGap(p.intervalloSec, p.intervalloGiri)}</span>${freccia}`;
          }
          secondario = p.ritirato ? '' : `<span class="t-${p.statoUltimo}${p.giroVeloce && p.statoUltimo === 'viola' ? ' t-viola' : ''}">${fmtGiro(p.ultimoGiro)}</span>`;
        } else {
          const t = tempoDi(p);
          const primo = p.posizione === 1 || (p.eliminato && !ok(p.distaccoSec));
          principale = `<span class="${p.giroVeloce ? 't-viola' : ''}">${fmtGiro(t)}</span>`;
          secondario = primo || !ok(t) ? '' : fmtGap(p.distaccoSec, 0);
        }
        const etichetta = `${p.ritirato ? 'Ritirato' : 'Posizione ' + p.posizione}, ${p.nome || p.sigla}${p.sigla === this.preferito ? ', pilota che segui' : ''}`;
        return `<li${liClasse}><button type="button" class="${classi.join(' ')}" data-sigla="${esc(p.sigla)}" aria-label="${esc(etichetta)}">` +
          `<span class="pp">${pos}</span><span class="colore-team" style="background:${esc(p.colore)}"></span>` +
          `<span class="pn"><b><span class="nome">${esc(cognome(p))}</span>${p.sigla === this.preferito ? '<span class="stella">★</span>' : ''}${mini}</b><small class="${tagClasse}">${esc(sotto)}</small></span>` +
          (gomma ? gomma : '') +
          `<span class="pv"><b>${principale}</b><small>${secondario}</small></span></button></li>`;
      });
      const nuovo = righe.join('');
      const el = $('#classifica');
      if (el._html !== nuovo) { el.innerHTML = nuovo; el._html = nuovo; }
    },

    // ---------- pilota che segui ----------
    schedaPreferito(stato) {
      const box = $('#preferito');
      const piloti = stato.piloti;
      const i = piloti.findIndex((p) => p.sigla === this.preferito);
      if (i < 0) {
        box.hidden = true; box.innerHTML = '';   // nessun preferito: niente scheda (il suggerimento e' sopra la classifica)
        return;
      }
      box.hidden = false;
      const p = piloti[i];
      const vista = this.vista;
      const s = stato.sessione;
      const stessoGruppo = (x) => x && !x.ritirato && (x.eliminato || 0) === (p.eliminato || 0);
      const davanti = stessoGruppo(piloti[i - 1]) ? piloti[i - 1] : null;
      const dietro = stessoGruppo(piloti[i + 1]) ? piloti[i + 1] : null;

      const tend = (t, invertito) => {
        if (!ok(t) || Math.abs(t) <= 0.05) return '<span class="tend-neutra">stabile</span>';
        const buono = invertito ? t > 0 : t < 0;
        return `<span class="${buono ? 'tend-su' : 'tend-giu'}">${t > 0 ? '+' : '−'}${Math.abs(t).toFixed(2)} s a giro</span>`;
      };
      const cella = (etichetta, valore, nota) => `<div class="cella"><label>${etichetta}</label><div>${valore}</div><small>${nota || ''}</small></div>`;

      const gapDavanti = vista === 'gara' ? fmtGap(p.intervalloSec, p.intervalloGiri) : fmtGap(p.intervalloSec, 0);
      const gapDietro = dietro ? (vista === 'gara' ? fmtGap(dietro.intervalloSec, dietro.intervalloGiri) : fmtGap(dietro.intervalloSec, 0)) : '';
      const celle = [];
      celle.push(cella('Davanti', davanti ? `<b>${esc(davanti.sigla)}</b> ${gapDavanti}` : (p.posizione === 1 ? 'in testa' : '—'),
        davanti && vista === 'gara' ? tend(p.tendenza) : ''));
      celle.push(cella('Dietro', dietro ? `<b>${esc(dietro.sigla)}</b> ${gapDietro}` : '—',
        dietro && vista === 'gara' ? tend(dietro.tendenza, true) : ''));

      let extra = '';
      const g = p.gomma || {};
      const settori = (p.settori || []).map((x, k) => `<span class="s-${x.stato}">Settore ${k + 1}: ${fmtSett(x.tempo)}</span>`).join('');
      if (vista === 'gara') {
        celle.push(cella('Gomma', `${mescola(g.mescola)} ${g.giri} giri`, `${p.soste} ${p.soste === 1 ? 'sosta' : 'soste'}`));
        celle.push(cella('Ultimo giro', `<span class="t-${p.statoUltimo}">${fmtGiro(p.ultimoGiro)}</span>`, `migliore ${fmtGiro(p.migliorGiro)}`));
        extra = this.stimaRientro(stato, p);
      } else if (vista === 'qualifiche') {
        const t = tempoDi(p);
        celle.push(cella(p.eliminato ? `Fuori in Q${p.eliminato}` : `Tempo ${s.nomeParte || ''}`, `<span class="${p.giroVeloce ? 't-viola' : ''}">${fmtGiro(t)}</span>`,
          p.posizione > 1 && ok(p.distaccoSec) ? `${fmtGap(p.distaccoSec, 0)} dal primo` : (ok(t) && p.posizione === 1 ? 'il più veloce' : 'nessun tempo')));
        celle.push(this.cellaTaglio(stato, p, cella));
        if (p.giroLanciato) extra = `<div class="pref-lanciato"><label>Giro lanciato in corso</label>${this.settoriInCorso(p)}${this.proiezione(stato, p)}</div>`;
        if ((p.tempiQ || []).some(ok)) extra += `<div class="pref-extra"><label>Tempi di ogni parte</label><span class="sett-corso">${[0, 1, 2].map((k) => `<span>Q${k + 1}: ${fmtGiro((p.tempiQ || [])[k])}</span>`).join('')}</span></div>`;
      } else {
        const t = tempoDi(p);
        const perMescola = Object.keys(p.giriPerMescola || {}).filter((m) => p.giriPerMescola[m] > 0)
          .map((m) => `${m} ${p.giriPerMescola[m]}`).join(' · ');
        celle.push(cella('Migliore', `<span class="${p.giroVeloce ? 't-viola' : ''}">${fmtGiro(t)}</span>`,
          p.posizione > 1 && ok(p.distaccoSec) ? `${fmtGap(p.distaccoSec, 0)} dal primo` : (ok(t) ? 'il più veloce' : 'nessun tempo')));
        celle.push(cella('Gomma', `${mescola(g.mescola)} ${g.giri} giri`, perMescola ? `giri: ${perMescola}` : `${p.giri} giri in tutto`));
        if (p.giroLanciato) extra = `<div class="pref-lanciato"><label>Giro lanciato in corso</label>${this.settoriInCorso(p)}${this.proiezione(stato, p)}</div>`;
      }
      if (vista !== 'qualifiche' && settori) extra += `<div class="pref-extra"><label>Settori dell'ultimo giro</label><span class="sett-corso">${settori}</span></div>`;

      const best = p.migliorGiro;
      const giri = (p.storico || []).slice(-5).reverse().map((x) => {
        const delta = ok(best) && !x.cancellato && !x.lento && !x.box ? x.tempo - best : null;
        const sotto = x.cancellato ? 'cancellato' : x.lento || x.box ? (x.box ? 'box' : 'lento') : delta === null ? '' : delta < 0.0005 ? 'migliore' : '+' + delta.toFixed(2);
        return `<li class="${x.cancellato ? 'g-canc' : x.lento || x.box ? 'g-lento' : delta !== null && delta < 0.0005 ? 'g-best' : ''}">
          <span class="g-num">G${x.giro} ${mescola(x.mescola, true)}</span><span class="g-tempo">${fmtGiro(x.tempo)}</span><span class="g-delta">${sotto}</span></li>`;
      }).join('');

      const sottotitolo = [p.squadra];
      if (vista === 'gara' && p.griglia && !p.ritirato) {
        const guad = p.griglia - p.posizione;
        sottotitolo.push(`partito ${p.griglia}° (${guad > 0 ? '+' + guad : guad})`);
      }
      if (vista !== 'gara') sottotitolo.push(`${p.giri} giri`);

      box.innerHTML = `
        <div class="pref-testa" style="--colore:${esc(p.colore)}">
          <div class="pref-pos">${p.ritirato ? 'RIT' : 'P' + p.posizione}</div>
          <div class="pref-nome">
            <div><span class="stella">★</span> <b>${esc(p.nome)}</b> <span class="numero">#${esc(p.numero)}</span></div>
            <div class="tenue">${esc(sottotitolo.filter(Boolean).join(' · '))}</div>
          </div>
          <button type="button" class="pref-togli" aria-label="Smetti di seguire questo pilota" title="Smetti di seguirlo">✕</button>
        </div>
        <div class="pref-griglia">${celle.join('')}</div>
        ${extra}
        <ul class="pref-giri">${giri || '<li class="vuoto">ancora nessun giro</li>'}</ul>`;
    },

    // margine sulla zona eliminazione (o distacco dalla pole in Q3)
    cellaTaglio(stato, p, cella) {
      const s = stato.sessione;
      const attivi = stato.piloti.filter((x) => !x.eliminato);
      const t = tempoDi(p);
      if (p.eliminato) return cella('Esito', '<span class="tend-giu">ELIMINATO</span>', `in Q${p.eliminato}`);
      if (!s.passano) {
        const pole = attivi[0];
        return cella('Per la pole', p === pole && ok(t) ? '<span class="t-viola">POLE</span>' : (ok(t) && pole && ok(tempoDi(pole)) ? '+' + (t - tempoDi(pole)).toFixed(3) : '—'),
          pole && p !== pole ? `pole: ${esc(pole.sigla)} ${fmtGiro(tempoDi(pole))}` : '');
      }
      const ultimoSalvo = attivi[s.passano - 1];
      const primoFuori = attivi[s.passano];
      if (!ok(t)) return cella('Zona eliminazione', '<span class="tend-giu">senza tempo</span>', ultimoSalvo && ok(tempoDi(ultimoSalvo)) ? `da battere ${fmtGiro(tempoDi(ultimoSalvo))}` : '');
      if (p.posizione <= s.passano) {
        const margine = primoFuori && ok(tempoDi(primoFuori)) ? tempoDi(primoFuori) - t : null;
        return cella('Zona eliminazione', `<span class="tend-su">SALVO</span>${ok(margine) ? ' ' + margine.toFixed(3) : ''}`,
          primoFuori ? `margine su ${esc(primoFuori.sigla)} (P${s.passano + 1})` : '');
      }
      const manca = ultimoSalvo && ok(tempoDi(ultimoSalvo)) ? t - tempoDi(ultimoSalvo) : null;
      return cella('Zona eliminazione', `<span class="tend-giu">FUORI</span>${ok(manca) ? ' +' + manca.toFixed(3) : ''}`,
        ultimoSalvo ? `deve battere ${esc(ultimoSalvo.sigla)} (P${s.passano})` : '');
    },

    stimaRientro(stato, p) {
      const perdita = stato.sessione.perditaBox;
      const mio = p.posizione === 1 ? 0 : p.distaccoSec;
      if (p.ritirato || !ok(mio) || !perdita) return '';
      const dopo = mio + perdita;
      const altri = stato.piloti.filter((x) => x.sigla !== p.sigla && !x.ritirato);
      const tempoA = (x) => (x.posizione === 1 ? 0 : x.distaccoSec);
      const davantiDopo = altri.filter((x) => ok(tempoA(x)) && tempoA(x) <= dopo);
      const chi = davantiDopo[davantiDopo.length - 1];
      const dopoChi = altri.find((x) => ok(tempoA(x)) && tempoA(x) > dopo);
      return `<div class="rientro">Se si ferma ora rientra <b>P${davantiDopo.length + 1}</b>` +
        (chi ? ` dietro a <b>${esc(chi.sigla)}</b> (${(dopo - tempoA(chi)).toFixed(1)}s)` : '') +
        (dopoChi ? `, davanti a <b>${esc(dopoChi.sigla)}</b> (${(tempoA(dopoChi) - dopo).toFixed(1)}s)` : '') +
        ` <small>stima, sosta ${perdita}s</small></div>`;
    },

    settoriInCorso(p) {
      return '<span class="sett-corso">' + p.giroLanciato.settori
        .map((x, k) => `<span class="s-${x.stato}">Settore ${k + 1}: ${x.tempo !== null && x.tempo !== undefined ? x.tempo.toFixed(3) : '…'}</span>`).join('') + '</span>';
    },

    // stima del tempo finale: settori fatti + migliori personali per quelli mancanti
    proiezione(stato, p) {
      const sett = p.giroLanciato.settori;
      let somma = 0;
      for (let k = 0; k < 3; k++) {
        const v = ok(sett[k].tempo) ? sett[k].tempo : (p.migliorSettori && p.migliorSettori[k] ? p.migliorSettori[k].tempo : null);
        if (!ok(v)) return '';
        somma += v;
      }
      if (p.giroLanciato.cancellato) return '<span class="proiezione t-cancellato">fuori dai limiti della pista</span>';
      const altri = stato.piloti.filter((x) => x.sigla !== p.sigla && !x.eliminato && ok(tempoDi(x)));
      const pos = altri.filter((x) => tempoDi(x) < somma).length + 1;
      const passano = this.vista === 'qualifiche' ? stato.sessione.passano : null;
      const classe = passano ? (pos <= passano ? 'tend-su' : 'tend-giu') : (pos === 1 ? 't-viola' : '');
      return `<span class="proiezione">≈ ${fmtGiro(somma)} <b class="${classe}">→ P${pos}</b></span>`;
    },

    // ---------- riquadro qualifiche ----------
    riquadroQuali(stato) {
      const box = $('#riquadro-quali');
      if (this.vista !== 'qualifiche') { box.innerHTML = ''; return; }
      const s = stato.sessione;
      const attivi = stato.piloti.filter((x) => !x.eliminato);
      const tempo = s.inPausa ? fmtMinuti(s.ripresaTra) : s.conclusa ? 'FINE' : fmtMinuti(s.tempoRimasto);
      let riferimento = '';
      if (s.passano) {
        const ultimo = attivi[s.passano - 1];
        riferimento = `<div class="rq-dato"><label>Tempo da battere</label><div class="num">${ultimo && ok(tempoDi(ultimo)) ? fmtGiro(tempoDi(ultimo)) : '—'}</div>
          <small>${ultimo ? `P${s.passano} ${esc(ultimo.sigla)} · passano i primi ${s.passano}` : ''}</small></div>`;
        const aRischio = attivi.slice(s.passano).map((x) => `<span class="${x.sigla === this.preferito ? 'pref-nome-rischio' : ''}">${esc(x.sigla)}</span>`).join(' ');
        riferimento += `<div class="rq-rischio"><label>Zona eliminazione</label><div>${aRischio || '—'}</div></div>`;
      } else {
        const pole = attivi[0];
        riferimento = `<div class="rq-dato"><label>Tempo pole</label><div class="num t-viola">${pole && ok(tempoDi(pole)) ? fmtGiro(tempoDi(pole)) : '—'}</div>
          <small>${pole && ok(tempoDi(pole)) ? esc(pole.sigla) : 'nessun tempo'}</small></div>`;
      }
      const parti = ['Q1', 'Q2', 'Q3'].map((q, k) => `<span class="${s.parte === k + 1 ? 'attiva' : s.parte > k + 1 ? 'fatta' : ''}">${q}</span>`).join('');
      box.innerHTML = `
        <div class="rq-tempo"><div class="rq-parti">${parti}</div>
          <div class="rq-orologio num">${tempo}</div>
          <small>${s.inPausa ? `pausa: ${s.nomeParte} riparte tra` : s.conclusa ? 'qualifiche finite' : 'tempo rimasto'}</small></div>
        ${riferimento}`;
    },

    // ---------- giri lanciati in corso (la scheda sparisce se non c'e' nessuno) ----------
    lanciati(stato) {
      const lista = this.vista === 'gara' ? [] : stato.piloti.filter((p) => p.giroLanciato);
      $('#pannello-lanciati').hidden = !lista.length;
      $('#lanciati').innerHTML = lista.map((p) => `
        <li class="${p.sigla === this.preferito ? 'pref' : ''}">
          <span class="pilota"><span class="colore-team" style="background:${esc(p.colore)}"></span><b>${esc(p.sigla)}</b></span>
          ${this.settoriInCorso(p)}
          ${this.proiezione(stato, p)}
        </li>`).join('');
    },

    // ---------- record: settori migliori e giro veloce ----------
    riferimenti(stato) {
      const s = stato.sessione;
      const ms = s.migliorSettori || [];
      const righe = ms.map((x, k) => `<div class="rif"><span>Settore ${k + 1}</span><span class="num s-viola">${fmtSett(x.tempo)}</span><b>${esc(x.sigla || '')}</b></div>`);
      const ideale = ms.length === 3 && ms.every((x) => ok(x.tempo)) ? ms.reduce((a, x) => a + x.tempo, 0) : null;
      const gv = s.giroVeloce;
      const veloce = `<div class="rif rif-forte"><span>Giro più veloce</span><span class="num t-viola">${gv ? fmtGiro(gv.tempo) : '—'}</span><b>${gv ? esc(gv.sigla) + (gv.giro && this.vista === 'gara' ? ' · G' + gv.giro : '') : ''}</b></div>`;
      if (this.vista === 'gara') {
        metti($('#riferimenti-titolo'), 'Giro più veloce e settori');
        $('#riferimenti').innerHTML = veloce + righe.join('');
      } else {
        metti($('#riferimenti-titolo'), 'Settori migliori');
        $('#riferimenti').innerHTML = righe.join('') +
          `<div class="rif"><span>Giro ideale</span><span class="num">${fmtGiro(ideale)}</span><b></b></div>` + veloce;
      }
    },

    messaggi(stato) {
      const lista = stato.messaggi || [];
      $('#vuoto-messaggi').hidden = lista.length > 0;
      $('#messaggi').hidden = !lista.length;
      $('#messaggi').innerHTML = lista.slice(0, 40).map((m) => {
        const quando = m.tempoGara !== undefined ? fmtOrologio(m.tempoGara) : (m.ora ? new Date(m.ora).toLocaleTimeString('it-IT') : '');
        return `<li class="msg msg-${esc(m.tipo)}"><time>${esc(quando)}</time><span>${esc(m.testo)}</span></li>`;
      }).join('');
    }
  };

  window.PitwallUI = ui;
})();

/*
 * Interfaccia del Pitwall: tre schermate (PROVE, QUALI, GARA) pensate per il telefono in verticale.
 * Disegna lo "stato normalizzato" senza sapere se arriva dalla demo o da MultiViewer.
 */
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const ok = (v) => v !== null && v !== undefined && Number.isFinite(v);

  const fmtGiro = (s) => {
    if (!ok(s)) return '—';
    const m = Math.floor(s / 60);
    return m + ':' + (s - m * 60).toFixed(3).padStart(6, '0');
  };
  const fmtSett = (s) => (ok(s) ? s.toFixed(3) : '—');
  const fmtGap = (sec, giri) => {
    if (giri > 0) return '+' + giri + (giri > 1 ? ' GIRI' : ' GIRO');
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

  const TESTE = {
    prove: [['P', 'pos'], ['Pilota', ''], ['Migliore', 'num'], ['Dist.', 'num'], ['Gomma', ''], ['Giri', 'num'],
      ['S1', 'num solo-largo'], ['S2', 'num solo-largo'], ['S3', 'num solo-largo']],
    qualifiche: [['P', 'pos'], ['Pilota', ''], ['Tempo', 'num'], ['Dist.', 'num'], ['Sett.', 'centro'],
      ['Q1', 'num solo-largo'], ['Q2', 'num solo-largo'], ['Q3', 'num solo-largo']],
    gara: [['P', 'pos'], ['Pilota', ''], ['Dist.', 'num'], ['Interv.', 'num'], ['Ultimo', 'num'], ['Gomma', ''], ['Sos.', 'num'],
      ['S1', 'num solo-largo'], ['S2', 'num solo-largo'], ['S3', 'num solo-largo']]
  };

  const mescola = (m, piccola) => `<span class="mescola${piccola ? ' piccola' : ''} m-${esc(m)}" title="${esc(NOMI_GOMME[m] || '')}">${esc(m)}</span>`;
  // tempo "di classifica": in prove/qualifiche il miglior tempo valido, in gara il miglior giro
  const tempoDi = (p) => (p.tempo !== undefined ? p.tempo : (p.migliorGiro !== undefined ? p.migliorGiro : null));

  const ui = {
    preferito: localStorage.getItem('pitwall.preferito') || localStorage.getItem('pitwall.pilota') || null,
    vista: 'gara',
    cambiPosizione: {},   // sigla -> { verso: 'su'|'giu', fino: timestamp }
    posizioniPrima: {},
    ultimoStato: null,
    tocco: false,
    inAttesa: null,

    inizia(opzioni) {
      this.opzioni = opzioni || {};
      const v = self.PITWALL_VERSIONE || '';
      $('#versione').textContent = 'v' + v;
      $('#piede-versione').textContent = 'F1 Pitwall v' + v;

      $('.selettore').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-vista]');
        if (b) this.scegliVista(b.dataset.vista, true);
      });
      $('#avviso-vista').addEventListener('click', () => {
        if (this.ultimoStato) this.scegliVista(this.ultimoStato.sessione.tipo, true);
      });
      $('#tabella-corpo').addEventListener('click', (e) => {
        const riga = e.target.closest('tr[data-sigla]');
        if (riga) this.scegliPreferito(riga.dataset.sigla);
      });
      $('#preferito').addEventListener('click', (e) => {
        if (e.target.closest('.pref-togli')) this.scegliPreferito(null);
      });
      // mentre il dito e' sulla classifica non si ridisegna (cosi' il tocco non va perso)
      const tempi = $('.tempi');
      tempi.addEventListener('touchstart', () => { this.tocco = true; }, { passive: true });
      const fine = () => setTimeout(() => {
        this.tocco = false;
        if (this.inAttesa) { const s = this.inAttesa; this.inAttesa = null; this.disegna(s); }
      }, 350);
      tempi.addEventListener('touchend', fine, { passive: true });
      tempi.addEventListener('touchcancel', fine, { passive: true });
    },

    scegliVista(vista, aMano) {
      if (!NOMI_VISTE[vista]) return;
      if (aMano && this.bloccaVista && vista !== this.bloccaVista) return;   // in differita la schermata e' quella della sessione
      this.vista = vista;
      document.body.dataset.vista = vista;
      document.querySelectorAll('.selettore button[data-vista]').forEach((b) => {
        const attivo = b.dataset.vista === vista && !document.body.classList.contains('in-telemetria');
        b.disabled = !!this.bloccaVista && b.dataset.vista !== this.bloccaVista;
        b.classList.toggle('attivo', attivo);
        b.setAttribute('aria-selected', attivo ? 'true' : 'false');
        if (attivo) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      });
      this.posizioniPrima = {};
      this.cambiPosizione = {};
      if (this.opzioni.alCambioVista) this.opzioni.alCambioVista(vista, aMano);
      if (this.ultimoStato) this.disegna(this.ultimoStato);
    },

    scegliPreferito(sigla) {
      this.preferito = sigla;
      if (sigla) localStorage.setItem('pitwall.preferito', sigla);
      else localStorage.removeItem('pitwall.preferito');
      if (this.ultimoStato) this.disegna(this.ultimoStato);
    },

    disegna(stato) {
      if (this.tocco) { this.inAttesa = stato; return; }
      this.ultimoStato = stato;
      if (document.body.classList.contains('in-telemetria')) return;   // schermata nascosta: inutile ridisegnarla
      this.intestazione(stato);
      this.tabella(stato);
      this.schedaPreferito(stato);
      this.riquadroQuali(stato);
      this.lanciati(stato);
      this.riferimenti(stato);
      this.messaggi(stato);
    },

    // ---------- testata ----------
    intestazione(stato) {
      const s = stato.sessione;
      document.body.dataset.statoPista = s.statoPista;
      $('#evento').textContent = s.evento;
      $('#circuito').textContent = [s.circuito, s.nome].filter(Boolean).join(' · ');

      let etichetta = 'GIRO', valore = '—';
      if (this.vista === 'gara') {
        valore = s.giroCorrente ? `${s.giroCorrente}/${s.giriTotali || '?'}` : '—';
      } else if (s.inPausa && ok(s.ripresaTra)) {
        etichetta = `${s.nomeParte || ''} TRA`; valore = fmtMinuti(s.ripresaTra);
      } else {
        etichetta = this.vista === 'qualifiche' && s.nomeParte ? `${s.nomeParte} · RIMASTO` : 'TEMPO RIMASTO';
        valore = s.conclusa ? 'FINE' : fmtMinuti(s.tempoRimasto);
      }
      $('#contatore-etichetta').textContent = etichetta;
      $('#contatore').textContent = valore;
      $('#stato-pista').textContent = s.inPausa ? 'PAUSA' : (STATI_PISTA[s.statoPista] || s.statoPista);

      const m = stato.meteo || {};
      const n = (v, d) => (ok(v) ? v.toFixed(d) : '—');
      $('#meteo').innerHTML =
        `<span>Aria <b>${n(m.aria, 0)}°</b></span>` +
        `<span>Pista <b>${n(m.pista, 0)}°</b></span>` +
        `<span>Umid. <b>${n(m.umidita, 0)}%</b></span>` +
        `<span>Vento <b>${n(m.vento, 1)}</b></span>` +
        `<span>${m.pioggia ? '<b class="pioggia">PIOGGIA</b>' : 'Asciutto'}</span>`;

      const demo = stato.fonte === 'demo';
      const diff = stato.fonte === 'differita';
      $('#badge-fonte').textContent = demo ? 'DEMO' : diff ? 'DIFFERITA' : 'LIVE';
      $('#badge-fonte').className = 'pill ' + (demo ? 'pill-demo' : diff ? 'pill-diff' : 'pill-live');
      $('#badge-fonte').title = demo ? 'Dati inventati' : diff ? 'Sessione vera già finita, rigiocata (dati OpenF1)' : 'Dati da MultiViewer';

      const avviso = $('#avviso-vista');
      if (!demo && !diff && s.tipo && s.tipo !== this.vista) {
        avviso.hidden = false;
        avviso.textContent = `In diretta c'e' ${NOMI_VISTE[s.tipo]}: tocca qui per passare a quella schermata`;
      } else {
        avviso.hidden = true;
      }

      if (stato.demo) {
        document.querySelectorAll('[data-velocita]').forEach((b) =>
          b.classList.toggle('attivo', Number(b.dataset.velocita) === stato.demo.velocita));
        const pausa = $('#pausa');
        if (pausa) { pausa.textContent = stato.demo.inPausa ? '▶' : '❚❚'; pausa.title = pausa.ariaLabel = stato.demo.inPausa ? 'Riprendi' : 'Pausa'; }
      }
    },

    // ---------- classifica ----------
    tabella(stato) {
      const vista = this.vista;
      const s = stato.sessione;
      const testa = TESTE[vista].map(([t, c]) => `<th class="${c}">${t}</th>`).join('');
      if ($('#tabella-testa').dataset.vista !== vista) {
        $('#tabella-testa').innerHTML = `<tr>${testa}</tr>`;
        $('#tabella-testa').dataset.vista = vista;
      }
      const ora = Date.now();
      const passano = vista === 'qualifiche' ? s.passano : null;

      const righe = stato.piloti.map((p) => {
        const prima = this.posizioniPrima[p.sigla];
        if (prima && prima !== p.posizione && !p.ritirato) {
          this.cambiPosizione[p.sigla] = { verso: p.posizione < prima ? 'su' : 'giu', fino: ora + 4000 };
        }
        this.posizioniPrima[p.sigla] = p.posizione;
        const cambio = this.cambiPosizione[p.sigla];
        const classi = [];
        if (cambio && cambio.fino > ora) classi.push('pos-' + cambio.verso);
        if (p.sigla === this.preferito) classi.push('pref');
        if (p.ritirato) classi.push('rit');
        if (p.eliminato) classi.push('eliminato');
        if (passano && !p.eliminato) {
          if (p.posizione > passano) classi.push('zona-out');
          if (p.posizione === passano) classi.push('taglio');
        }

        let tag = '';
        if (p.ritirato) tag = '<span class="tag tag-rit">RIT</span>';
        else if (p.fermo) tag = '<span class="tag tag-rit">STOP</span>';
        else if (p.inBox) tag = '<span class="tag tag-box">BOX</span>';
        else if (p.finito) tag = '<span class="tag tag-fin">FIN</span>';
        else if (p.giroLanciato) tag = '<span class="tag tag-lanciato" title="Giro lanciato">▶</span>';
        else if (p.uscitaBox) tag = '<span class="tag tag-out">OUT</span>';
        else if (p.rientro) tag = '<span class="tag tag-in">IN</span>';
        else if (p.inGarage && !p.eliminato && vista !== 'gara') tag = '<span class="tag tag-garage">BOX</span>';

        const pilota = `<td class="cella-pilota"><span class="pilota"><span class="colore-team" style="background:${esc(p.colore)}"></span><b>${esc(p.sigla)}</b>${p.sigla === this.preferito ? '<span class="stella">★</span>' : ''}</span>${tag}</td>`;
        const g = p.gomma || {};
        const gomma = `<td><span class="gomma">${mescola(g.mescola)}<span class="eta">${ok(g.giri) ? g.giri : ''}</span></span></td>`;
        const settori = (p.settori || []).map((x) => `<td class="num solo-largo s-${x.stato}">${fmtSett(x.tempo)}</td>`).join('');
        const pos = `<td class="pos">${p.ritirato ? '—' : p.posizione}</td>`;

        let celle;
        if (vista === 'gara') {
          const distacco = p.posizione === 1 ? `<span class="leader">G${p.giri}</span>` : (p.ritirato ? '' : fmtGap(p.distaccoSec, p.giriDoppiato));
          const intervallo = p.posizione === 1 || p.ritirato ? '' : fmtGap(p.intervalloSec, p.intervalloGiri);
          const vicino = !p.intervalloGiri && ok(p.intervalloSec) && p.intervalloSec < 1 && p.posizione > 1 && !p.ritirato;
          let freccia = '';
          if (ok(p.tendenza) && Math.abs(p.tendenza) > 0.05) {
            freccia = p.tendenza < 0 ? '<span class="tend tend-su">▲</span>' : '<span class="tend tend-giu">▼</span>';
          }
          celle = pos + pilota +
            `<td class="num">${distacco}</td>` +
            `<td class="num ${vicino ? 'drs' : ''}">${intervallo}${freccia}</td>` +
            `<td class="num t-${p.statoUltimo}${p.giroVeloce && p.statoUltimo === 'viola' ? ' t-viola' : ''}">${fmtGiro(p.ultimoGiro)}</td>` +
            gomma + `<td class="num">${ok(p.soste) ? p.soste : ''}</td>` + settori;
        } else if (vista === 'qualifiche') {
          const t = tempoDi(p);
          const primo = p.posizione === 1 || (p.eliminato && !ok(p.distaccoSec));
          const mini = (p.giroLanciato ? p.giroLanciato.settori : p.settori || [])
            .map((x) => `<i class="s-${x.stato}"></i>`).join('');
          const q = [0, 1, 2].map((k) => `<td class="num solo-largo">${fmtGiro((p.tempiQ || [])[k])}</td>`).join('');
          celle = pos + pilota +
            `<td class="num ${p.giroVeloce ? 't-viola' : ''}">${fmtGiro(t)}</td>` +
            `<td class="num">${primo || !ok(t) ? '' : fmtGap(p.distaccoSec, 0)}</td>` +
            `<td class="centro"><span class="mini-sett">${mini}</span></td>` + q;
        } else {
          const t = tempoDi(p);
          celle = pos + pilota +
            `<td class="num ${p.giroVeloce ? 't-viola' : ''}">${fmtGiro(t)}</td>` +
            `<td class="num">${p.posizione === 1 || !ok(t) ? '' : fmtGap(p.distaccoSec, 0)}</td>` +
            gomma + `<td class="num">${p.giri}</td>` + settori;
        }
        return `<tr data-sigla="${esc(p.sigla)}" class="${classi.join(' ')}">${celle}</tr>`;
      });
      $('#tabella-corpo').innerHTML = righe.join('');
    },

    // ---------- pilota preferito ----------
    schedaPreferito(stato) {
      const box = $('#preferito');
      const piloti = stato.piloti;
      const i = piloti.findIndex((p) => p.sigla === this.preferito);
      if (i < 0) {
        box.hidden = true; box.innerHTML = '';   // nessun preferito: niente scheda (il suggerimento e' sotto la classifica)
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
        return `<span class="${buono ? 'tend-su' : 'tend-giu'}">${t > 0 ? '+' : '−'}${Math.abs(t).toFixed(2)}s/giro</span>`;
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
      if (vista === 'gara') {
        celle.push(cella('Gomma', `${mescola(g.mescola)} ${g.giri} giri`, `${p.soste} ${p.soste === 1 ? 'sosta' : 'soste'}`));
        celle.push(cella('Ultimo giro', `<span class="t-${p.statoUltimo}">${fmtGiro(p.ultimoGiro)}</span>`, `migliore ${fmtGiro(p.migliorGiro)}`));
        extra = this.stimaRientro(stato, p);
      } else if (vista === 'qualifiche') {
        const t = tempoDi(p);
        celle.push(cella(p.eliminato ? `Fuori in Q${p.eliminato}` : `Tempo ${s.nomeParte || ''}`, `<span class="${p.giroVeloce ? 't-viola' : ''}">${fmtGiro(t)}</span>`,
          p.posizione > 1 && ok(p.distaccoSec) ? `${fmtGap(p.distaccoSec, 0)} dal primo` : (ok(t) && p.posizione === 1 ? 'il piu\' veloce' : 'nessun tempo')));
        celle.push(this.cellaTaglio(stato, p, cella));
        if (p.giroLanciato) extra = `<div class="pref-lanciato"><label>Giro lanciato in corso</label>${this.settoriInCorso(p)}${this.proiezione(stato, p)}</div>`;
      } else {
        const t = tempoDi(p);
        const perMescola = Object.keys(p.giriPerMescola || {}).filter((m) => p.giriPerMescola[m] > 0)
          .map((m) => `${m} ${p.giriPerMescola[m]}`).join(' · ');
        celle.push(cella('Migliore', `<span class="${p.giroVeloce ? 't-viola' : ''}">${fmtGiro(t)}</span>`,
          p.posizione > 1 && ok(p.distaccoSec) ? `${fmtGap(p.distaccoSec, 0)} dal primo` : (ok(t) ? 'il piu\' veloce' : 'nessun tempo')));
        celle.push(cella('Gomma', `${mescola(g.mescola)} ${g.giri} giri`, perMescola ? `giri: ${perMescola}` : `${p.giri} giri in tutto`));
        if (p.giroLanciato) extra = `<div class="pref-lanciato"><label>Giro lanciato in corso</label>${this.settoriInCorso(p)}${this.proiezione(stato, p)}</div>`;
      }

      const best = p.migliorGiro;
      const giri = (p.storico || []).slice(-5).reverse().map((x) => {
        const delta = ok(best) && !x.cancellato && !x.lento && !x.box ? x.tempo - best : null;
        const sotto = x.cancellato ? 'CANC' : x.lento || x.box ? (x.box ? 'BOX' : 'lento') : delta === null ? '' : delta < 0.0005 ? 'migliore' : '+' + delta.toFixed(2);
        return `<li class="${x.cancellato ? 'g-canc' : x.lento || x.box ? 'g-lento' : delta !== null && delta < 0.0005 ? 'g-best' : ''}">
          <span class="g-num">G${x.giro} ${mescola(x.mescola, true)}</span><span class="g-tempo">${fmtGiro(x.tempo)}</span><span class="g-delta">${sotto}</span></li>`;
      }).join('');

      const sottotitolo = [p.squadra];
      if (vista === 'gara' && p.griglia && !p.ritirato) {
        const guad = p.griglia - p.posizione;
        sottotitolo.push(`partito P${p.griglia} (${guad > 0 ? '+' + guad : guad})`);
      }
      if (vista !== 'gara') sottotitolo.push(`${p.giri} giri`);

      box.innerHTML = `
        <div class="pref-testa" style="--colore:${esc(p.colore)}">
          <div class="pref-pos">${p.ritirato ? 'RIT' : 'P' + p.posizione}</div>
          <div class="pref-nome">
            <div><span class="stella">★</span> <b>${esc(p.nome)}</b> <span class="numero">#${esc(p.numero)}</span></div>
            <div class="tenue">${esc(sottotitolo.filter(Boolean).join(' · '))}</div>
          </div>
          <button type="button" class="pref-togli" aria-label="Togli il preferito" title="Togli il preferito">✕</button>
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
        .map((x, k) => `<span class="s-${x.stato}">S${k + 1} ${x.tempo !== null && x.tempo !== undefined ? x.tempo.toFixed(3) : '…'}</span>`).join('') + '</span>';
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
      if (p.giroLanciato.cancellato) return '<span class="proiezione t-cancellato">limiti pista</span>';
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

    // ---------- giri lanciati in corso ----------
    lanciati(stato) {
      if (this.vista === 'gara') { $('#lanciati').innerHTML = ''; return; }
      const lista = stato.piloti.filter((p) => p.giroLanciato);
      $('#lanciati').innerHTML = lista.length ? lista.map((p) => `
        <li class="${p.sigla === this.preferito ? 'pref' : ''}">
          <span class="pilota"><span class="colore-team" style="background:${esc(p.colore)}"></span><b>${esc(p.sigla)}</b></span>
          ${this.settoriInCorso(p)}
          ${this.proiezione(stato, p)}
        </li>`).join('') : '<li class="vuoto">Nessuno in giro lanciato</li>';
    },

    // ---------- settori migliori e giro veloce ----------
    riferimenti(stato) {
      const s = stato.sessione;
      const ms = s.migliorSettori || [];
      const righe = ms.map((x, k) => `<div class="rif"><span>Settore ${k + 1}</span><span class="num s-viola">${fmtSett(x.tempo)}</span><b>${esc(x.sigla || '')}</b></div>`);
      const ideale = ms.length === 3 && ms.every((x) => ok(x.tempo)) ? ms.reduce((a, x) => a + x.tempo, 0) : null;
      const gv = s.giroVeloce;
      const veloce = `<div class="rif rif-forte"><span>Giro piu' veloce</span><span class="num t-viola">${gv ? fmtGiro(gv.tempo) : '—'}</span><b>${gv ? esc(gv.sigla) + (gv.giro && this.vista === 'gara' ? ' · G' + gv.giro : '') : ''}</b></div>`;
      if (this.vista === 'gara') {
        $('#riferimenti-titolo').textContent = "Giro veloce e settori";
        $('#riferimenti').innerHTML = veloce + righe.join('');
      } else {
        $('#riferimenti-titolo').textContent = 'Settori migliori';
        $('#riferimenti').innerHTML = righe.join('') +
          `<div class="rif"><span>Giro ideale</span><span class="num">${fmtGiro(ideale)}</span><b></b></div>` + veloce;
      }
    },

    messaggi(stato) {
      const lista = stato.messaggi || [];
      $('#messaggi').innerHTML = lista.length ? lista.slice(0, 40).map((m) => {
        const quando = m.tempoGara !== undefined ? fmtOrologio(m.tempoGara) : (m.ora ? new Date(m.ora).toLocaleTimeString('it-IT') : '');
        return `<li class="msg msg-${esc(m.tipo)}"><time>${esc(quando)}</time><span>${esc(m.testo)}</span></li>`;
      }).join('') : '<li class="vuoto">Nessun messaggio</li>';
    }
  };

  window.PitwallUI = ui;
})();

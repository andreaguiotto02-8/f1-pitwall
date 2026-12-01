/*
 * Avvio: sceglie la fonte dati, la schermata (PROVE / QUALI / GARA) e collega i comandi.
 * La fonte MultiViewer parte SOLO se in config sono accesi ENTRAMBI gli interruttori (fonte e attivo)
 * e se il file della fonte e' presente (nella versione pubblicata non c'e': solo demo).
 */
(function () {
  'use strict';
  const config = window.PITWALL_CONFIG;
  const ui = window.PitwallUI;
  const parametri = new URLSearchParams(location.search);
  const VISTE = ['prove', 'qualifiche', 'gara'];

  const vistaSalvata = localStorage.getItem('pitwall.vista');
  const vistaIniziale = VISTE.includes(parametri.get('vista')) ? parametri.get('vista')
    : VISTE.includes(vistaSalvata) ? vistaSalvata : 'gara';

  // ?preferito=SIGLA nell'indirizzo sceglie il pilota preferito (comodo per i collegamenti)
  const pref = (parametri.get('preferito') || '').toUpperCase();
  if (/^[A-Z0-9]{2,4}$/.test(pref)) { ui.preferito = pref; localStorage.setItem('pitwall.preferito', pref); }

  let fonte = null;
  let ultimoTipoLive = null;

  ui.inizia({
    alCambioVista(vista, aMano) {
      if (aMano) localStorage.setItem('pitwall.vista', vista);
      // in demo ogni schermata ha la sua simulazione
      if (fonte && fonte.nome === 'demo') fonte.cambiaSessione(vista);
    }
  });

  function avviaDemo() {
    // ?velocita=60 nell'indirizzo per far scorrere la demo piu' in fretta
    const v = Number(parametri.get('velocita'));
    const opzioni = Object.assign({}, config.demo, v > 0 && v <= 120 ? { velocitaIniziale: v } : {}, { sessione: vistaIniziale });
    fonte = new window.FonteDemo(opzioni);
    document.body.classList.add('fonte-demo');
    ui.scegliVista(vistaIniziale, false);
    fonte.allAggiornamento((stato) => ui.disegna(stato));
    fonte.avvia();
    comandiDemo();
  }

  function avviaLive() {
    fonte = new window.FonteMultiViewer(config.multiviewer);
    document.body.classList.add('fonte-live');
    document.getElementById('pannello-demo').hidden = true;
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

  function comandiDemo() {
    const comandi = document.getElementById('comandi-demo');
    comandi.innerHTML =
      config.demo.velocitaDisponibili.map((v) => `<button type="button" data-velocita="${v}">${v}×</button>`).join('') +
      '<button type="button" id="pausa">❚❚ Pausa</button><button type="button" id="ricomincia">↺ Ricomincia</button>';
    comandi.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.velocita) fonte.impostaVelocita(Number(b.dataset.velocita));
      if (b.id === 'pausa') fonte.pausa(!fonte.inPausa);
      if (b.id === 'ricomincia') { fonte.ricomincia(); ui.posizioniPrima = {}; ui.cambiPosizione = {}; }
      fonte.notifica();
    });
  }

  const vuoleMultiViewer = config.fonte === 'multiviewer' && config.multiviewer && config.multiviewer.attivo === true;
  if (vuoleMultiViewer) {
    // il collegamento a MultiViewer si carica solo se serve (e solo dal ponte di casa)
    const script = document.createElement('script');
    script.src = 'js/fonte-multiviewer.js';
    script.onload = () => (window.FonteMultiViewer ? avviaLive() : avviaDemo());
    script.onerror = avviaDemo;
    document.head.appendChild(script);
  } else {
    avviaDemo();
  }

  // PWA: funziona solo se aperta da http(s), non con doppio clic sul file
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('[Pitwall] service worker:', e));
  }
})();

/*
 * Configurazione della VERSIONE PUBBLICA del Pitwall: parte in DEMO (dati inventati); la "differita" scarica dal browser
 * sessioni gia' finite da OpenF1 (gratis, CC BY-NC-SA, uso personale). Il collegamento a MultiViewer esiste solo a casa e non viene pubblicato.
 */
window.PITWALL_CONFIG = {
  fonte: 'demo',
  demo: { velocitaIniziale: 4, velocitaDisponibili: [1, 4, 16, 60] },
  differita: { attiva: true, indirizzo: 'https://api.openf1.org/v1', pausaRichiesteMs: 2100, velocitaDisponibili: [1, 4, 16, 60, 240], velocitaIniziale: 16 },
  multiviewer: { attivo: false }
};
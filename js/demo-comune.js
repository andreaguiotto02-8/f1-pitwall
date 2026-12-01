/*
 * Dati INVENTATI in comune alle tre simulazioni demo (prove libere, qualifiche, gara):
 * squadre, piloti, circuito e piccoli aiuti per i numeri casuali.
 * Nessun nome, squadra o circuito reale.
 */
(function () {
  'use strict';

  const SQUADRE = {
    AUR: { nome: 'Aurora Racing', colore: '#3fa9f5', forza: 0.00 },
    VUL: { nome: 'Vulcano GP', colore: '#e63946', forza: 0.12 },
    NOR: { nome: 'Nordlys', colore: '#2ec4b6', forza: 0.20 },
    FER: { nome: 'Ferro Motorsport', colore: '#ff8c1a', forza: 0.35 },
    KES: { nome: 'Kestrel', colore: '#9b5de5', forza: 0.55 },
    SOL: { nome: 'Solstice', colore: '#f2c14e', forza: 0.70 },
    BAS: { nome: 'Basalto', colore: '#5c7cfa', forza: 0.85 },
    ZEF: { nome: 'Zefiro', colore: '#06d6a0', forza: 1.00 },
    OMB: { nome: 'Ombra', colore: '#c0c6cf', forza: 1.15 },
    MAR: { nome: 'Marea', colore: '#ff5d8f', forza: 1.30 }
  };

  const PILOTI = [
    [7, 'FER', 'Luca Ferrandi', 'AUR'], [12, 'HAL', 'Mika Halvorsen', 'AUR'],
    [21, 'ARC', 'Diego Arce', 'VUL'], [5, 'EKL', 'Tomas Eklund', 'VUL'],
    [9, 'BRA', 'Noah Brandt', 'NOR'], [28, 'MOR', 'Kenji Moriyama', 'NOR'],
    [17, 'SAN', 'Elia Santoro', 'FER'], [36, 'DUV', 'Pierre Duval', 'FER'],
    [41, 'OKA', 'Sam Okafor', 'KES'], [8, 'KEL', 'Jonas Keller', 'KES'],
    [19, 'QUI', 'Rafael Quintero', 'SOL'], [52, 'MAR', 'Aiden Marsh', 'SOL'],
    [33, 'SOK', 'Viktor Sokolov', 'BAS'], [26, 'RIN', 'Matteo Rinaldi', 'BAS'],
    [64, 'PIK', 'Oliver Pike', 'ZEF'], [15, 'FON', 'Hugo Fontaine', 'ZEF'],
    [70, 'MEH', 'Arjun Mehta', 'OMB'], [48, 'DAH', 'Lars Dahl', 'OMB'],
    [93, 'TAV', 'Bruno Tavares', 'MAR'], [39, 'NOV', 'Felix Novak', 'MAR']
  ];

  const PISTA = {
    evento: 'Gran Premio Demo',
    circuito: 'Circuito di Valmorena',
    giri: 57,
    baseGiro: 92.0,             // secondi, giro di gara col pieno
    baseGiroSecco: 89.6,        // secondi, giro secco con poca benzina
    quoteSettori: [0.31, 0.37, 0.32],
    perditaBox: 21.5            // secondi persi per una sosta
  };

  const MESCOLE = {
    S: { passo: -0.65, degrado: 0.085 },
    M: { passo: 0.0, degrado: 0.050 },
    H: { passo: 0.45, degrado: 0.030 }
  };
  const NOMI_MESCOLE = { S: 'morbide', M: 'medie', H: 'dure' };

  const casuale = (min, max) => min + Math.random() * (max - min);
  const intero = (min, max) => Math.floor(casuale(min, max + 1));
  const rumore = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5; // circa -1..1, centrato
  const fmt = (s) => {
    const m = Math.floor(s / 60);
    return m + ':' + (s - m * 60).toFixed(3).padStart(6, '0');
  };
  const nuovoMeteo = () => ({ aria: casuale(21, 27), pista: casuale(33, 42), umidita: casuale(40, 62), vento: casuale(0.5, 3.5), pioggia: false });
  const muoviMeteo = (m) => {
    m.pista = Math.min(52, Math.max(25, m.pista + rumore() * 0.4));
    m.aria = Math.min(34, Math.max(15, m.aria + rumore() * 0.15));
    m.vento = Math.max(0, m.vento + rumore() * 0.3);
  };

  // piloti di partenza con un "passo" (piu' basso = piu' veloce), uguale struttura per le tre sessioni
  function schieramento() {
    return PILOTI.map(([numero, sigla, nome, sq]) => ({
      numero, sigla, nome, squadra: SQUADRE[sq].nome, colore: SQUADRE[sq].colore,
      passo: SQUADRE[sq].forza + casuale(-0.25, 0.25)
    }));
  }

  window.PitwallDemo = { SQUADRE, PILOTI, PISTA, MESCOLE, NOMI_MESCOLE, casuale, intero, rumore, fmt, nuovoMeteo, muoviMeteo, schieramento };
})();

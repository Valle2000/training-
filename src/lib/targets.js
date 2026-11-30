// Konkrete Zielwerte für geplante Einheiten: Puls (aus dem Maximalpuls), Lauftempo (aus der Schwellenpace)
// und Watt (aus der FTP der Sportart). Richtwerte, die mit Puls und Gefühl abgeglichen werden.
import { athleteOf } from './activities.js';
import { ZONES } from './metrics.js';

export const parsePace = (txt) => {
  const m = String(txt ?? '').trim().match(/^(\d{1,2})[:.,](\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
export const fmtPace = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

// Lauftempo je Zone als Faktor auf die Schwellenpace (größer = langsamer).
const RUN_PACE = { I1: [1.25, 1.4], I2: [1.12, 1.2], I3: [1.0, 1.04], I4: [0.93, 0.97], I5: [0.88, 0.92] };
// Renntempo-Einheiten im Laufen haben eigene Bereiche.
const RUN_KEY_PACE = {
  run_mp3x15: [1.06, 1.09], run_hm3x10: [1.02, 1.04], run_10k5x4: [0.96, 0.98], run_3x2000: [0.97, 0.99], dtpm_25x400: [0.98, 1.01],
  run_6x1000: [0.93, 0.96], run_4x4: [0.93, 0.96], run_8x400: [0.88, 0.92], run_30_30: [0.88, 0.92], run_ladder: [0.93, 0.97],
  run_cruise5x6: [1.0, 1.03], run_tempo2x20: [1.02, 1.05], run_tempo3x12: [1.01, 1.04], run_tempo4x8: [1.0, 1.03], run_dauer25: [1.01, 1.04],
};
// Puls je Lauf-Einheit in % des Schwellenpulses – der Puls hat Vorrang vor dem Tempo (Tagesform, Hitze, Wind, Gelände).
const RUN_KEY_HR = { run_mp3x15: [0.9, 0.94], run_hm3x10: [0.95, 0.99], run_10k5x4: [0.99, 1.02], run_3x2000: [0.98, 1.01] };
const RUN_ZONE_HR = { I2: [0.85, 0.9], I3: [0.94, 1.0] };
// Ohne Schwellenpuls: Renntempo-Einheiten in % des Maximalpulses (statt der allgemeinen I4-Zone).
const RUN_KEY_HRMAX = { run_mp3x15: [0.82, 0.87], run_hm3x10: [0.86, 0.9], run_10k5x4: [0.89, 0.93], run_3x2000: [0.88, 0.92] };
const KEY_KIND = { run_mp3x15: 'mp', run_hm3x10: 'hm', run_10k5x4: '10k', run_3x2000: '10k' };
const KIND_LABEL = { mp: 'Marathon', hm: 'Halbmarathon', '10k': '10 km' };
// Watt je Zone in % der FTP; einzelne Einheiten genauer.
const POWER = { I1: [0.56, 0.75], I2: [0.76, 0.87], I3: [0.9, 1.0], I4: [1.05, 1.2], I5: [1.2, 1.5] };
const KEY_POWER = { bike_sweet2x15: [0.88, 0.94], bike_2x20: [0.95, 1.0], bike_3x12: [0.97, 1.03], bike_overunder: [0.95, 1.05], bike_tempo2x30: [0.76, 0.9], bike_climb_tt: [1.0, 1.05], bike_climb5x6: [1.06, 1.15], bike_hit5x4: [1.06, 1.2] };
const POWER_SPORTS = ['bike', 'bikeerg', 'skierg', 'row'];

// ctx (optional, aus targetContext): geschätztes Schwellentempo aus Rennen/schnellen Läufen und Zieltempi kommender Rennen.
// So passt sich das Tempo deinem aktuellen Niveau an – am Anfang der Vorbereitung langsamer als das Zieltempo.
export function planTargets(item, settings = {}, ctx = null) {
  if (!item || !item.zone || !ZONES.some((z) => z.id === item.zone)) return null;
  const parts = [];
  const a = athleteOf(settings, item.sport);
  const own = parsePace(settings.thresholdPace);
  const thr = own || ctx?.thresholdPace || null;
  if (item.sport === 'run' && item.zone !== 'I1') {
    const t = thr;
    const f = RUN_KEY_PACE[item.keyId] || RUN_PACE[item.zone];
    if (t && f) parts.push(`${own ? '' : '≈ '}${fmtPace(t * f[0])}–${fmtPace(t * f[1])} min/km`);
  }
  if (item.sport === 'run' && item.zone === 'I1') {
    const t = thr;
    if (t) parts.push(`langsamer als ${fmtPace(t * RUN_PACE.I1[0])} min/km`);
  }
  if (POWER_SPORTS.includes(item.sport) && a.ftp) {
    const f = KEY_POWER[item.keyId] || POWER[item.zone];
    if (f) parts.push(item.keyId === 'bike_overunder' ? `${Math.round(a.ftp * 1.05)} / ${Math.round(a.ftp * 0.95)} W im Wechsel` : `${Math.round(a.ftp * f[0])}–${Math.round(a.ftp * f[1])} W`);
  }
  // Zwei Pulswerte fürs Laufen: Renntempo-Einheiten (Marathon, HM, 10 km) nach dem Rennpuls (Ø ca. 1 h Rennen,
  // „Renn-Schwelle Laufen“), kontrollierte Schwellen- und Tempoeinheiten nach der Laborschwelle (2–3 mmol/l, wie im
  // norwegischen Modell). Ohne Rennpuls: Laborschwelle; ohne Laborschwelle: ca. 92 % des Rennpulses.
  const raceHr = Number(settings.lthrRun) || a.lthr;
  const labHr = a.lthr || (Number(settings.lthrRun) ? Number(settings.lthrRun) * 0.92 : null);
  const keyHr = item.sport === 'run' && RUN_KEY_HR[item.keyId];
  const base = keyHr ? raceHr : labHr;
  const runHr = item.sport === 'run' && base && (keyHr || RUN_ZONE_HR[item.zone]);
  const runHrMax = item.sport === 'run' && !runHr && a.hrMax && RUN_KEY_HRMAX[item.keyId];
  if (runHr) parts.push(`Puls ${Math.round(base * runHr[0])}–${Math.round(base * runHr[1])} bpm${item.keyId === 'run_mp3x15' ? ' (im Rennen steigt er später an – normal)' : ''} (hat Vorrang)`);
  else if (runHrMax) parts.push(`Puls ${Math.round(a.hrMax * runHrMax[0])}–${Math.round(a.hrMax * runHrMax[1])} bpm (hat Vorrang)`);
  else if (a.hrMax) {
    const z = ZONES.find((x) => x.id === item.zone);
    const lo = item.zone === 'I1' ? null : Math.round(a.hrMax * z.from), hi = Math.round(a.hrMax * Math.min(1, z.to));
    parts.push(lo ? `${lo}–${hi} bpm` : `unter ${hi} bpm`);
  }
  // Zieltempo des Rennens nur als Ausblick: erst laufen, wenn der Puls bei diesem Tempo im Bereich bleibt.
  const kind = KEY_KIND[item.keyId];
  const goal = kind && ctx?.goals?.find((g) => g.kind === kind && g.date >= item.date);
  if (goal && thr && goal.pace < thr * (RUN_KEY_PACE[item.keyId]?.[0] || 1) - 2) parts.push(`Ziel ${KIND_LABEL[kind]} ${fmtPace(goal.pace)}/km – erst, wenn der Puls dabei im Bereich bleibt`);
  return parts.length ? parts.join(' · ') : null;
}

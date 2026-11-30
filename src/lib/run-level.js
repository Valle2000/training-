// Aktuelles Lauf-Niveau schätzen und daraus Tempo- und Pulsvorgaben ableiten – passt sich an, sobald neue Rennen
// oder schnelle Läufe dazukommen. Riegel-Formel: T2 = T1 · (D2/D1)^1,06.
import { addDays } from './metrics.js';

const RIEGEL = 1.06;
export const riegel = (timeS, km, toKm) => timeS * (toKm / km) ** RIEGEL;
// Schwellentempo ≈ Tempo, das man ca. 60 min halten kann (Sekunden pro km).
export function thresholdFromRace(timeS, km) {
  if (!(timeS > 0 && km > 0)) return null;
  const d60 = km * (3600 / timeS) ** (1 / RIEGEL);
  return 3600 / d60;
}
// Zeit lesen: „1:15:00“, „75:00“, „1:12 h“. Bei zwei Teilen ohne „h“: Minuten:Sekunden.
export const parseTime = (txt) => {
  const m = String(txt ?? '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(h|std)?/i);
  if (!m) return null;
  if (m[3] != null) return +m[1] * 3600 + +m[2] * 60 + +m[3];
  return m[4] ? +m[1] * 3600 + +m[2] * 60 : +m[1] * 60 + +m[2];
};

// Quellen (neueste Leistung zählt, aber nur eine echte Bestleistung): Rennergebnisse im Laufen (180 Tage),
// schnelle Läufe ab 5 km (120 Tage, Ø-Puls nahe Schwelle) und ein von Hand eingetragener Testlauf.
export function estimateRunLevel(data, t) {
  const { races = [], activities = [], settings = {} } = data;
  const cands = [];
  for (const r of races) {
    const timeS = r.result?.timeS, km = Number(String(r.distanceKm || '').replace(',', '.'));
    if (r.technique === 'Lauf' && timeS && km >= 3 && r.date <= t && r.date >= addDays(t, -180)) cands.push({ pace: thresholdFromRace(timeS, km), why: `${r.name || 'Rennen'} (${(km).toString().replace('.', ',')} km in ${fmtTime(timeS)})`, date: r.date });
  }
  const lthr = Number(settings.lthr) || null, hrMax = Number(settings.hrMax) || null;
  for (const a of activities) {
    if (a.sport !== 'run' || !a.distanceM || a.distanceM < 5000 || a.date < addDays(t, -120) || a.date > t) continue;
    const timeS = a.timerS || a.durationS;
    const hard = (lthr && a.avgHr >= lthr * 0.97) || (!lthr && hrMax && a.avgHr >= hrMax * 0.88);
    if (!timeS || !hard) continue;
    cands.push({ pace: thresholdFromRace(timeS, a.distanceM / 1000), why: `${a.title || 'Lauf'} am ${a.date} (${(a.distanceM / 1000).toFixed(1).replace('.', ',')} km in ${fmtTime(timeS)})`, date: a.date });
  }
  const test = settings.runTest;
  if (test?.timeS && test?.km) cands.push({ pace: thresholdFromRace(test.timeS, test.km), why: `Testlauf/Rennzeit ${String(test.km).replace('.', ',')} km in ${fmtTime(test.timeS)}`, date: test.date || t, manual: true });
  const valid = cands.filter((c) => c.pace > 150 && c.pace < 480);
  if (!valid.length) return null;
  const best = valid.reduce((a, b) => (b.pace < a.pace ? b : a));
  return { thresholdPace: Math.round(best.pace), why: best.why, date: best.date };
}

export const fmtTime = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };

// Zielzeit eines kommenden Laufrennens (aus dem Feld „Ziel“, z. B. „unter 2:30“, „2:29:59“, „1:12 h“).
export function raceGoalPace(race) {
  const km = Number(String(race?.distanceKm || '').replace(',', '.'));
  if (!(km > 0)) return null;
  const m = String(race?.goal ?? '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  // „2:30“ beim Marathon = Stunden:Minuten, „33:30“ über 10 km = Minuten:Sekunden – je nachdem, was ein plausibles Tempo ergibt.
  const opts = m[3] != null ? [+m[1] * 3600 + +m[2] * 60 + +m[3]] : [+m[1] * 3600 + +m[2] * 60, +m[1] * 60 + +m[2]];
  const s = opts.find((x) => x / km >= 150 && x / km <= 600);
  return s ? { pace: s / km, km, timeS: s } : null;
}

// Kontext für die Zielwerte im Plan: geschätztes Schwellentempo (falls keins eingetragen) und Zieltempi kommender Laufrennen.
export function targetContext(data, t) {
  const est = estimateRunLevel(data, t);
  const goals = (data.races || []).filter((r) => r.technique === 'Lauf' && r.date >= t).map((r) => {
    const g = raceGoalPace(r);
    return g && { ...g, date: r.date, kind: g.km >= 30 ? 'mp' : g.km >= 15 ? 'hm' : '10k', name: r.name };
  }).filter(Boolean);
  return { thresholdPace: est?.thresholdPace || null, why: est?.why || null, goals };
}

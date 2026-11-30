import test from 'node:test';
import assert from 'node:assert/strict';
import { thresholdFromRace, riegel, estimateRunLevel, raceGoalPace, targetContext } from '../src/lib/run-level.js';
import { planTargets } from '../src/lib/targets.js';

test('Riegel: Halbmarathon 1:15 → Schwelle ≈ 3:31, Marathon ≈ 2:36', () => {
  assert.equal(Math.round(thresholdFromRace(4500, 21.0975)), 211);
  const mp = riegel(4500, 21.0975, 42.195);
  assert.ok(mp > 9300 && mp < 9450, String(mp));
});

test('Niveau aus Rennergebnis, schnellem Lauf oder Testzeit – die beste aktuelle Leistung zählt', () => {
  const data = {
    races: [{ technique: 'Lauf', date: '2026-10-01', distanceKm: '21,1', name: 'HM', result: { timeS: 4560 } }],
    activities: [{ sport: 'run', date: '2026-11-10', distanceM: 10000, durationS: 2040, avgHr: 168 }, { sport: 'run', date: '2026-11-12', distanceM: 15000, durationS: 4500, avgHr: 135 }],
    settings: { lthr: 170 },
  };
  const lvl = estimateRunLevel(data, '2026-11-30');
  assert.ok(lvl.thresholdPace >= 205 && lvl.thresholdPace <= 215, JSON.stringify(lvl));
  assert.equal(estimateRunLevel({ settings: {} }, '2026-11-30'), null);
});

test('Zieltempo aus dem Ziel-Feld, Zielwerte im Plan: aktuelles Niveau, Puls hat Vorrang', () => {
  assert.equal(Math.round(raceGoalPace({ distanceKm: 42.2, goal: 'unter 2:30' }).pace), 213);
  const ctx = targetContext({ races: [{ technique: 'Lauf', date: '2027-09-26', distanceKm: 42.2, goal: 'unter 2:30' }], activities: [], settings: { runTest: { km: 21.0975, timeS: 4500 } } }, '2027-08-01');
  assert.equal(ctx.thresholdPace, 211);
  const txt = planTargets({ sport: 'run', zone: 'I4', keyId: 'run_mp3x15', date: '2027-08-03' }, { lthr: 170 }, ctx);
  assert.match(txt, /3:44–3:50/); assert.match(txt, /Puls 153–160/); assert.match(txt, /Ziel Marathon 3:33/);
  const noLthr = planTargets({ sport: 'run', zone: 'I4', keyId: 'run_mp3x15', date: '2027-08-03' }, { hrMax: 196 }, ctx);
  assert.match(noLthr, /Puls 161–171/);
});

test('Eigener Schwellenpuls Laufen: aus Marathon-Ø vorgeschlagen und für Lauf-Vorgaben genutzt', async () => {
  const { suggestThresholds } = await import('../src/lib/thresholds.js');
  const data = { activities: [{ sport: 'run', date: '2026-10-20', distanceM: 42195, durationS: 9500, avgHr: 173, maxHr: 188 }], settings: { lthr: 170, hrMax: 196 } };
  const s = suggestThresholds(data, '2026-11-30').find((x) => x.key === 'lthrRun');
  assert.ok(s && s.value >= 184 && s.value <= 188, JSON.stringify(s));
  const txt = planTargets({ sport: 'run', zone: 'I4', keyId: 'run_mp3x15', date: '2027-08-03' }, { lthr: 170, lthrRun: 186 }, null);
  assert.match(txt, /Puls 167–175/);
});

test('Schwellenpuls Laufen aus harten Läufen je nach Dauer (1:40 mit Ø 180, Marathon mit Ø 173)', async () => {
  const { suggestThresholds } = await import('../src/lib/thresholds.js');
  const s1 = suggestThresholds({ activities: [{ sport: 'run', date: '2026-11-01', distanceM: 19500, durationS: 6000, avgHr: 180, maxHr: 192 }], settings: { lthr: 170, hrMax: 196 } }, '2026-11-30').find((x) => x.key === 'lthrRun');
  assert.ok(s1.value >= 184 && s1.value <= 188, JSON.stringify(s1));
  const easy = suggestThresholds({ activities: [{ sport: 'run', date: '2026-11-01', distanceM: 15000, durationS: 4800, avgHr: 140 }], settings: { lthr: 170, hrMax: 196 } }, '2026-11-30').find((x) => x.key === 'lthrRun');
  assert.equal(easy, undefined, 'lockere Läufe zählen nicht');
});

test('Kontrollierte Schwelle nach Laborschwelle, Renntempo nach Rennpuls', () => {
  const s = { lthr: 170, lthrRun: 186 };
  assert.match(planTargets({ sport: 'run', zone: 'I3', keyId: 'run_tempo4x8', date: '2027-08-03' }, s, null), /Puls 160–170/);
  assert.match(planTargets({ sport: 'run', zone: 'I4', keyId: 'run_mp3x15', date: '2027-08-03' }, s, null), /Puls 167–175/);
  assert.match(planTargets({ sport: 'run', zone: 'I4', keyId: 'run_hm3x10', date: '2027-08-03' }, s, null), /Puls 177–184/);
  // nur Rennpuls bekannt: Schwelle ≈ 92 %
  assert.match(planTargets({ sport: 'run', zone: 'I3', keyId: 'run_tempo4x8', date: '2027-08-03' }, { lthrRun: 186 }, null), /Puls 161–171/);
});

test('Rennpuls Laufen = Mittelwert mehrerer Rennen (HM Ø 171, 1:40 Ø 180, Marathon Ø 173)', async () => {
  const { suggestThresholds } = await import('../src/lib/thresholds.js');
  const acts = [
    { sport: 'run', date: '2026-10-05', distanceM: 21100, durationS: 4500, avgHr: 171 },
    { sport: 'run', date: '2026-11-01', distanceM: 19500, durationS: 6000, avgHr: 180 },
    { sport: 'run', date: '2026-10-20', distanceM: 42195, durationS: 9500, avgHr: 173 },
  ];
  const s = suggestThresholds({ activities: acts, settings: { lthr: 170, hrMax: 196 } }, '2026-11-30').find((x) => x.key === 'lthrRun');
  assert.ok(s.value >= 182 && s.value <= 187, JSON.stringify(s));
});

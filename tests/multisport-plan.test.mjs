// Multisport im Saisonplan: Rad-Ansätze, Schwimm-Technik, lange Einheit je Sportart, Schwimm-Rennen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generatePlan, focusSuggestions, raceSport } from '../src/lib/plan-wizard.js';

const base = { startHours: 8, peakHours: 10, start: '2027-04-05', end: '2027-07-04', restDays: [1], longDay: 7, strengthPerWeek: 1, keys: [] };
const hard = (w) => w.flatMap((x) => x.days.flatMap((d) => d.sessions)).filter((s) => s.kind === 'hard');

test('Bergzeitfahren: harte Einheiten auf dem Rad, mit Berg-Einheiten', () => {
  const w = generatePlan({ ...base, approach: 'bike_climb' }, [{ id: 'b', date: '2027-06-27', name: 'Schauinsland', technique: 'Rad', priority: 'A', distanceKm: 11 }]);
  const h = hard(w);
  assert.ok(h.length > 0);
  assert.ok(h.every((s) => s.sport === 'bike'), h.map((s) => s.sport).join());
  assert.ok(h.some((s) => /Berg/.test(s.title)));
});

test('Radmarathon: lange Ausfahrt statt Rollski, Marathontempo vor dem Rennen', () => {
  const w = generatePlan({ ...base, approach: 'bike_marathon' }, [{ id: 'm', date: '2027-06-27', name: 'Radmarathon', technique: 'Rad', priority: 'A', distanceKm: 90 }]);
  const all = w.flatMap((x) => x.days.flatMap((d) => d.sessions));
  const long = all.filter((s) => s.kind === 'long');
  assert.ok(long.length > 0 && long.every((s) => s.sport === 'bike' && s.title === 'Lange Ausfahrt'));
  assert.ok(hard(w).some((s) => /Marathontempo/.test(s.title)));
  const race = all.find((s) => s.kind === 'race');
  assert.ok(race.minutes < 260, `Renndauer ${race.minutes}`);
});

test('Schwimm-Technik pro Woche: Einheiten mit Übungen in Aufbauwochen', () => {
  const w = generatePlan({ ...base, approach: 'pyramidal', swimPerWeek: 1 }, []);
  const weeks = w.filter((x) => ['base', 'build'].includes(x.phase));
  assert.ok(weeks.length > 0);
  for (const x of weeks) {
    const swims = x.days.flatMap((d) => d.sessions).filter((s) => s.sport === 'swim');
    assert.ok(swims.length >= 1, x.from);
    assert.ok(swims.every((s) => /Schwimmen/.test(s.title) && s.minutes <= 60));
  }
});

test('Lauf-Ansatz: lange Einheit ist ein Lauf', () => {
  const w = generatePlan({ ...base, approach: 'run_hm' }, [{ id: 'h', date: '2027-06-27', name: 'HM', technique: 'Lauf', priority: 'A', distanceKm: 21.1 }]);
  const long = w.flatMap((x) => x.days.flatMap((d) => d.sessions)).filter((s) => s.kind === 'long');
  assert.ok(long.length > 0 && long.every((s) => s.sport === 'run'));
});

test('Schwimm-Rennen: Sportart und Schwerpunkt-Vorschlag', () => {
  assert.equal(raceSport('Schwimmen', '2027-07-01'), 'swim');
  const s = focusSuggestions([{ id: 's', date: '2027-07-10', name: 'Seequerung', technique: 'Schwimmen', priority: 'B' }], []);
  assert.equal(s[0].sport, 'swim');
  assert.match(s[0].label, /Schwimmen/);
});

test('Schwimm-Aufbau: Stufen, Tempo vom aktuellen zum Ziel, Tempotest alle 6 Wochen', async () => {
  const { swimSession, parsePace, fmtPace } = await import('../src/lib/plan-wizard.js');
  assert.equal(parsePace('2:20'), 140);
  assert.equal(parsePace('1:45'), 105);
  assert.equal(parsePace('abc'), null);
  assert.equal(fmtPace(105), '1:45');
  const first = swimSession({ wi: 0, weeks: 30, k: 0, cur: 140, goal: 105 });
  assert.equal(first.stage, 1);
  assert.match(first.title, /Wasserlage/);
  const mid = swimSession({ wi: 15, weeks: 30, k: 1, cur: 140, goal: 105 });
  assert.equal(mid.stage, 2);
  assert.match(mid.description, /pro 100 m/);
  const last = swimSession({ wi: 28, weeks: 29, k: 0, cur: 140, goal: 105 }); // Woche 29 wäre Testwoche
  assert.equal(last.stage, 3);
  assert.match(last.description, /1:45 pro 100 m/);
  assert.match(swimSession({ wi: 5, weeks: 30, k: 0, cur: 140, goal: 105 }).title, /Tempotest/);
  assert.doesNotMatch(swimSession({ wi: 20, weeks: 30, k: 0 }).description, /pro 100 m/);
});

test('Drei Schwimmeinheiten pro Woche werden untergebracht', () => {
  const w = generatePlan({ ...base, approach: 'pyramidal', swimPerWeek: 3, swimPace: 140, swimGoal: 105 }, []);
  const build = w.filter((x) => ['base', 'build'].includes(x.phase));
  const counts = build.map((x) => x.days.flatMap((d) => d.sessions).filter((s) => s.sport === 'swim').length);
  assert.ok(counts.every((n) => n >= 2), counts.join());
  assert.ok(counts.some((n) => n === 3), counts.join());
});

test('Allrounder: im Sommer Rad und Laufen gleichwertig, harte Rollski-Einheit bleibt', async () => {
  const { generatePlan } = await import('../src/lib/plan-wizard.js');
  const opts = { startHours: 10, peakHours: 14, start: '2026-05-04', end: '2027-03-14', restDays: [1], longDay: 7, strengthPerWeek: 2, bikeFrom: 4, bikeTo: 10, profile: { multi: 'multi' } };
  const summer = generatePlan(opts, [{ date: '2027-03-14', priority: 'A', name: 'E' }]).filter((w) => w.from >= '2026-05-04' && w.from < '2026-10-01');
  const all = summer.flatMap((w) => w.days.flatMap((d) => d.sessions));
  const min = (re) => all.filter((s) => re.test(s.sport)).reduce((a, s) => a + s.minutes, 0);
  assert.ok(min(/^bike$/) > 0.6 * min(/^run$/) && min(/^run$/) > 0.6 * min(/^bike$/), 'Rad und Laufen ähnlich viel');
  assert.ok(min(/^bike$/) > 0.35 * min(/^rollerski/), 'Rad nicht nur Beiwerk');
  const hardBike = all.filter((s) => s.sport === 'bike' && s.kind === 'hard').length, hardRun = all.filter((s) => s.sport === 'run' && s.kind === 'hard').length;
  assert.ok(hardBike >= 6 && hardRun >= 6, `harte Rad ${hardBike} / Lauf ${hardRun}`);
  for (const w of summer) assert.ok(w.days.some((d) => d.sessions.some((s) => s.kind === 'hard' && /^rollerski/.test(s.sport))) || w.phase === 'recovery', `Rollski hart in ${w.from}`);
  const longs = new Set(all.filter((s) => s.kind === 'long').map((s) => s.sport.replace(/_.*/, '')));
  assert.ok(longs.has('bike') && longs.has('run') && longs.has('rollerski'));
});

test('Profile und Regler: Anteile werden eingehalten', async () => {
  const { generatePlan, profileMix } = await import('../src/lib/plan-wizard.js');
  const share = (profile, from, to) => {
    const opts = { startHours: 10, peakHours: 14, start: '2026-05-04', end: '2027-03-14', restDays: [1], longDay: 7, strengthPerWeek: 2, bikeFrom: 4, bikeTo: 10, profile };
    const all = generatePlan(opts, [{ date: '2027-03-14', priority: 'A', name: 'E' }]).filter((w) => w.from >= from && w.from < to).flatMap((w) => w.days.flatMap((d) => d.sessions)).filter((s) => s.sport !== 'strength');
    const tot = all.reduce((a, s) => a + s.minutes, 0), g = (re) => all.filter((s) => re.test(s.sport)).reduce((a, s) => a + s.minutes, 0) / tot * 100;
    return { ski: g(/^(xc_|rollerski|skierg)/), bike: g(/^bike$/), run: g(/^run$/), all };
  };
  assert.deepEqual(profileMix({ multi: 'multi', mix: { ski: 20, bike: 20, run: 10 } }), { ski: 40, bike: 40, run: 20 });
  assert.deepEqual(profileMix({}), { ski: 100, bike: 0, run: 0 });
  const kombi = share({ multi: 'runbike' }, '2026-05-01', '2026-10-01');
  assert.ok(Math.abs(kombi.bike - 50) < 8 && Math.abs(kombi.run - 50) < 8 && kombi.ski < 2, JSON.stringify(kombi));
  const radlastig = share({ multi: 'multi', mix: { ski: 30, bike: 40, run: 30 } }, '2026-05-01', '2026-10-01');
  assert.ok(radlastig.bike > radlastig.ski && Math.abs(radlastig.bike - 40) < 8, JSON.stringify(radlastig));
  // Rad-Profil im Winter: Rad bleibt Rad (Rolle), kein Umbau auf Ski.
  const bikeWinter = share({ multi: 'bike' }, '2026-12-01', '2027-02-01');
  assert.ok(bikeWinter.bike > 60, JSON.stringify(bikeWinter));
  assert.ok(bikeWinter.all.some((s) => /Rolle/.test(s.title)));
  // Laufprofil: harte Einheiten vor allem beim Laufen, mit neuen Intervallformen
  const run = share({ multi: 'run' }, '2026-05-01', '2026-10-01');
  const hardRun = run.all.filter((s) => s.kind === 'hard' && s.sport === 'run');
  assert.ok(new Set(hardRun.map((s) => s.title)).size >= 4, 'Abwechslung bei den Laufintervallen');
});

test('Ansatz am Rennen wählbar, Fokus-Stärke hält es multisportlich', async () => {
  const { generatePlan, raceKind, focusSuggestions, focusBlockOn } = await import('../src/lib/plan-wizard.js');
  assert.equal(raceKind({ technique: 'Lauf', distanceKm: 21.1 }), 'run_hm');
  assert.equal(raceKind({ technique: 'Lauf', distanceKm: 21.1, approach: 'run_10k' }), 'run_10k');
  assert.equal(raceKind({ technique: 'Lauf', distanceKm: 21.1, approach: 'none' }), null);
  const hm = { id: 'hm', date: '2026-06-07', priority: 'B', name: 'HM', technique: 'Lauf', distanceKm: 21.1, approach: 'run_hm', focusStrength: 60 };
  assert.equal(focusSuggestions([{ ...hm, approach: 'none' }]).length, 0);
  const sug = focusSuggestions([hm])[0];
  assert.equal(sug.kind, 'run_hm'); assert.equal(sug.strength, 60);
  const races = [{ date: '2027-03-14', priority: 'A', name: 'Engadin', technique: 'Skating' }, hm];
  const run = (strength) => {
    const focus = [{ sport: 'run', kind: null, from: sug.from, to: sug.to, strength }];
    const opts = { startHours: 10, peakHours: 14, start: '2026-05-04', end: '2027-03-14', restDays: [1], longDay: 7, strengthPerWeek: 2, bikeFrom: 4, bikeTo: 10, profile: { multi: 'multi' },
      focusFor: (m) => focusBlockOn(m, focus)?.sport || null, focusKindFor: (m) => { const b = focusBlockOn(m, focus); return b ? b.kind || raceKind(races.find((r) => r.date === b.to) || {}) : null; }, focusStrengthFor: (m) => focusBlockOn(m, focus)?.strength ?? null };
    const ss = generatePlan(opts, races).filter((w) => w.from >= '2026-05-11' && w.from < '2026-06-01').flatMap((w) => w.days.flatMap((d) => d.sessions)).filter((s) => s.sport !== 'strength');
    const tot = ss.reduce((a, s) => a + s.minutes, 0);
    return { run: ss.filter((s) => s.sport === 'run').reduce((a, s) => a + s.minutes, 0) / tot * 100, ss };
  };
  const r60 = run(60), r100 = run(100);
  assert.ok(r60.run > 45 && r60.run < 80, `60 % → ${r60.run}`);
  assert.ok(r100.run > r60.run + 8, 'mehr Fokus = mehr Laufen');
  assert.ok(r60.ss.some((s) => s.kind === 'hard' && /^rollerski|^bike$/.test(s.sport)), 'harte Einheit auch auf Rollski/Rad');
  assert.ok(r60.ss.some((s) => /Halbmarathontempo/.test(s.title)), 'Einheiten des gewählten Ansatzes');
});

test('Rad-Sommer mit Herbst-Übergang und Rollski-Minimum', async () => {
  const { generatePlan, profileMix } = await import('../src/lib/plan-wizard.js');
  const pr = { multi: 'multi', mix: { ski: 15, bike: 60, run: 25 } };
  assert.deepEqual(profileMix(pr, '2026-07-01'), { ski: 15, bike: 60, run: 25 });
  assert.equal(profileMix(pr, '2026-09-01').ski, 43);
  assert.equal(profileMix(pr, '2026-10-01').ski, 70);
  assert.equal(profileMix({ ...pr, autumnSki: 80 }, '2026-10-01').ski, 80);
  assert.equal(profileMix({ multi: 'runbike' }, '2026-10-01').ski, 0, 'Übergang nur beim Langlauf-Allrounder');
  const weeks = generatePlan({ startHours: 10, peakHours: 14, start: '2026-05-04', end: '2027-03-14', restDays: [1], longDay: 7, strengthPerWeek: 2, bikeFrom: 4, bikeTo: 10, profile: pr }, [{ date: '2027-03-14', priority: 'A', name: 'E' }]);
  const share = (from, to) => { const ss = weeks.filter((w) => w.from >= from && w.from < to).flatMap((w) => w.days.flatMap((d) => d.sessions)).filter((s) => s.sport !== 'strength'); const t = ss.reduce((a, s) => a + s.minutes, 0); return { bike: ss.filter((s) => s.sport === 'bike').reduce((a, s) => a + s.minutes, 0) / t * 100, ski: ss.filter((s) => /^(rollerski|xc_|skierg)/.test(s.sport)).reduce((a, s) => a + s.minutes, 0) / t * 100 }; };
  const sommer = share('2026-05-01', '2026-09-01'), okt = share('2026-10-01', '2026-11-01');
  assert.ok(sommer.bike > 50 && sommer.ski < 25, JSON.stringify(sommer));
  assert.ok(okt.ski > 55, JSON.stringify(okt));
  for (const w of weeks.filter((x) => x.from < '2026-09-01')) assert.ok(w.days.some((d) => d.sessions.some((s) => /^(rollerski|xc_|skierg)/.test(s.sport))), `Rollski in ${w.from}`);
});

test('Harte Einheiten alle in der Rennsportart: Marathon mit 2 Lauf-Intervallen + langem Lauf, Rest Rad/Rollski', async () => {
  const { generatePlan, focusBlockOn, focusSuggestions } = await import('../src/lib/plan-wizard.js');
  const berlin = { id: 'b', date: '2027-09-26', priority: 'A', name: 'Berlin', technique: 'Lauf', distanceKm: 42.2, approach: 'run_marathon', focusStrength: 50, focusHardAll: true };
  const races = [{ id: 'e', date: '2027-03-14', priority: 'A', name: 'Engadin', technique: 'Skating' }, berlin];
  const sug = focusSuggestions([berlin])[0];
  assert.equal(sug.hardAll, true);
  const focus = [{ sport: 'run', kind: sug.kind, from: sug.from, to: sug.to, strength: sug.strength, hardAll: sug.hardAll }];
  const opts = { startHours: 11, peakHours: 14, start: '2027-03-22', end: '2027-10-03', restDays: [1], longDay: 7, strengthPerWeek: 2, bikeFrom: 4, bikeTo: 10, profile: { multi: 'multi', mix: { ski: 15, bike: 60, run: 25 } },
    focusFor: (m) => focusBlockOn(m, focus)?.sport || null, focusKindFor: (m) => focusBlockOn(m, focus)?.kind || null, focusStrengthFor: (m) => focusBlockOn(m, focus)?.strength ?? null, focusHardAllFor: (m) => !!focusBlockOn(m, focus)?.hardAll };
  const block = generatePlan(opts, races).filter((w) => w.from >= sug.from && w.phase === 'specific');
  assert.ok(block.length >= 3);
  for (const w of block) {
    const ss = w.days.flatMap((d) => d.sessions).filter((s) => s.sport !== 'strength');
    const hard = ss.filter((s) => s.kind === 'hard');
    assert.ok(hard.length <= 2 && hard.every((s) => s.sport === 'run'), `${w.from}: ${hard.map((s) => s.sport).join(',')}`);
    assert.ok(ss.some((s) => s.kind === 'long' && s.sport === 'run'), 'langer Lauf');
    const runShare = ss.filter((s) => s.sport === 'run').reduce((a, s) => a + s.minutes, 0) / ss.reduce((a, s) => a + s.minutes, 0);
    assert.ok(runShare > 0.38 && runShare < 0.65, `Laufanteil ${runShare}`);
    assert.ok(ss.filter((s) => s.sport !== 'run').every((s) => s.kind !== 'hard'), 'Rad/Rollski locker');
  }
});

test('+1 kontrollierte Schwelle auf Rad/Rollski nur in der ersten Blockhälfte', async () => {
  const { generatePlan, focusBlockOn, focusSuggestions, extraThrOn } = await import('../src/lib/plan-wizard.js');
  const berlin = { id: 'b', date: '2027-09-26', priority: 'A', name: 'Berlin', technique: 'Lauf', distanceKm: 42.2, approach: 'run_marathon', focusStrength: 50, focusHardAll: true, focusExtraThr: true };
  const races = [{ id: 'e', date: '2027-03-14', priority: 'A', name: 'Engadin', technique: 'Skating' }, berlin];
  const sug = focusSuggestions([berlin])[0];
  assert.equal(sug.extraThr, true);
  const focus = [{ sport: 'run', kind: sug.kind, from: sug.from, to: sug.to, strength: 50, hardAll: true, extraThr: true }];
  assert.equal(extraThrOn('2027-08-02', focus), true); assert.equal(extraThrOn('2027-09-06', focus), false);
  const opts = { startHours: 11, peakHours: 14, start: '2027-03-22', end: '2027-10-03', restDays: [1], longDay: 7, strengthPerWeek: 2, bikeFrom: 4, bikeTo: 10, profile: { multi: 'multi', mix: { ski: 15, bike: 60, run: 25 } },
    focusFor: (m) => focusBlockOn(m, focus)?.sport || null, focusKindFor: (m) => focusBlockOn(m, focus)?.kind || null, focusStrengthFor: (m) => focusBlockOn(m, focus)?.strength ?? null, focusHardAllFor: (m) => !!focusBlockOn(m, focus)?.hardAll, focusExtraThrFor: (m) => extraThrOn(m, focus) };
  const weeks = generatePlan(opts, races).filter((w) => w.from >= sug.from);
  const extra = (w) => w.days.flatMap((d) => d.sessions).filter((s) => s.kind === 'hard' && s.sport !== 'run');
  const early = weeks.filter((w) => extraThrOn(w.from, focus) && w.phase === 'specific');
  assert.ok(early.length >= 2 && early.every((w) => extra(w).length === 1 && /kontrolliert/.test(extra(w)[0].title)));
  assert.ok(weeks.filter((w) => !extraThrOn(w.from, focus)).every((w) => extra(w).length === 0), 'später und im Taper keine Zusatz-Schwelle');
  for (const w of early) for (const d of w.days) if (d.sessions.some((s) => /kontrolliert/.test(s.title))) assert.notEqual(d.dow + 1, 7, 'nicht am Tag vor dem langen Lauf');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIcs, icsToPlan, minutesFromText, sportFromText, zoneFromText, mergeFeedPlan } from '../src/lib/ical.js';

const ICS = [
  'BEGIN:VCALENDAR', 'VERSION:2.0',
  'BEGIN:VEVENT', 'UID:tp-1', 'DTSTART;VALUE=DATE:20261201', 'DTEND;VALUE=DATE:20261202', 'SUMMARY:XC-Ski: 3x12 L4 Skating',
  'DESCRIPTION:Planned Time: 1:30:00\\nEinlaufen 20 min\\, dann 3x12 min L4', '  mit 3 min Pause', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:tp-2', 'DTSTART;VALUE=DATE:20261202', 'SUMMARY:Run - easy 50min', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:tp-3', 'DTSTART:20261203T060000Z', 'DTEND:20261203T071500Z', 'SUMMARY:Strength', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:tp-4', 'DTSTART;VALUE=DATE:20261204', 'SUMMARY:Ruhetag', 'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

test('iCal: Ereignisse, Fortsetzungszeilen, Escapes', () => {
  const ev = parseIcs(ICS);
  assert.equal(ev.length, 4);
  assert.match(ev[0].DESCRIPTION, /dann 3x12 min L4 mit 3 min Pause/);
  assert.match(ev[0].DESCRIPTION, /20 min, dann/);
});

test('iCal → Plan: Dauer, Sportart, Zone', () => {
  const p = icsToPlan(ICS);
  assert.deepEqual(p.map((x) => x.date), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  assert.equal(p[0].sport, 'xc_skate'); assert.equal(p[0].minutes, 90); assert.equal(p[0].zone, 'I4');
  assert.equal(p[1].sport, 'run'); assert.equal(p[1].minutes, 50); assert.equal(p[1].zone, 'I1');
  assert.equal(p[2].sport, 'strength'); assert.equal(p[2].minutes, 75);
  assert.equal(p[3].minutes, 0);
  assert.ok(p.every((x) => x.source === 'trainingpeaks'));
});

test('Textheuristiken', () => {
  assert.equal(minutesFromText('Dauer: 1:15'), 75);
  assert.equal(minutesFromText('Long ride 2,5 h'), 150);
  assert.equal(minutesFromText('PT45M'), 45);
  assert.equal(minutesFromText('5x4 min'), null);
  assert.equal(sportFromText('Rollski klassisch'), 'rollerski_classic');
  assert.equal(sportFromText('Bike: Sweet Spot'), 'bike');
  assert.equal(zoneFromText('Schwelle 3x10'), 'I3');
});

test('Feed hat Vorrang: App-Einheiten in TP-Wochen fliegen raus (auch erledigt markierte), andere Wochen bleiben', () => {
  let n = 0; const id = () => `n${++n}`;
  const plan = [
    { id: 'a', source: 'trainingpeaks', externalId: 'tp-old', date: '2026-12-02', done: false },
    { id: 'b', source: 'trainingpeaks', externalId: 'tp-1', date: '2026-12-01', done: true },
    { id: 'c', date: '2026-12-02', title: 'eigene', source: 'wizard' },
    { id: 'e', date: '2026-12-06', title: 'Sonntag gleiche Woche', source: 'coach' },
    { id: 'f', date: '2026-12-03', title: 'erledigt', source: 'wizard', done: true },
    { id: 'g', date: '2026-12-08', title: 'nächste Woche', source: 'wizard' },
    { id: 'd', source: 'trainingpeaks', externalId: 'tp-x', date: '2026-11-20', done: false },
  ];
  const r = mergeFeedPlan(plan, icsToPlan(ICS), id);
  assert.equal(r.removed, 4); assert.equal(r.replacedOwn, 3);
  assert.ok(!['c', 'e', 'f'].some((id) => r.plan.find((p) => p.id === id)));
  assert.ok(['b', 'd', 'g'].every((id) => r.plan.find((p) => p.id === id)));
  assert.equal(r.plan.filter((p) => p.externalId === 'tp-1').length, 1);
  assert.equal(r.added, 3);
});

test('Proxy erlaubt nur TrainingPeaks', async () => {
  const { checkFeedUrl, fetchFeed } = await import('../server/ical.mjs');
  assert.ok(checkFeedUrl('webcal://www.trainingpeaks.com/ical/ABC.ics'));
  assert.equal(checkFeedUrl('https://evil.com/trainingpeaks.com'), null);
  assert.equal(checkFeedUrl('https://trainingpeaks.com.evil.com/x'), null);
  assert.equal(checkFeedUrl('http://www.trainingpeaks.com/x'), null);
  assert.equal(checkFeedUrl('https://www.trainingpeaks.com:8443/x'), null);
  const redirectOut = async () => ({ status: 302, headers: new Map([['location', 'https://169.254.169.254/']]), ok: false });
  await assert.rejects(fetchFeed('webcal://www.trainingpeaks.com/ical/x', redirectOut), /fremde Adresse/);
  const ok = async () => ({ status: 200, ok: true, headers: new Map(), text: async () => 'BEGIN:VCALENDAR\nEND:VCALENDAR' });
  assert.match(await fetchFeed('webcal://www.trainingpeaks.com/ical/x', ok), /VCALENDAR/);
});

test('App-Pläne nur außerhalb der TrainingPeaks-Wochen', async () => {
  const { outsideTpWeeks } = await import('../src/lib/ical.js');
  const plan = [{ source: 'trainingpeaks', date: '2026-12-02', minutes: 60 }];
  const items = [{ date: '2026-11-30' }, { date: '2026-12-06' }, { date: '2026-12-07' }];
  assert.deepEqual(outsideTpWeeks(items, plan).map((x) => x.date), ['2026-12-07']);
});

test('Kein doppeltes Soll: zwei Screenshots derselben Woche, erneuter Import nach „Erledigt“', async () => {
  const { mergeFeedPlan, findPlanDuplicates } = await import('../src/lib/ical.js');
  let n = 0; const id = () => `n${++n}`;
  const tp = (ext, date, sport, minutes) => ({ externalId: ext, source: 'trainingpeaks', date, sport, minutes, title: 'x' });
  // Screenshot 1 und 2 zeigen beide Mittwoch
  const batch = [tp('img-1', '2026-12-02', 'xc_skate', 90), tp('img-3', '2026-12-03', 'run', 50)];
  let r = mergeFeedPlan([], batch, id);
  assert.equal(r.added, 2);
  // Mittwoch als erledigt markiert, dann dieselbe Woche neu eingelesen (andere externalIds)
  const plan = r.plan.map((p) => (p.date === '2026-12-02' ? { ...p, done: true } : p));
  r = mergeFeedPlan(plan, [tp('img-9', '2026-12-02', 'xc_classic', 90), tp('img-10', '2026-12-03', 'run', 50)], id);
  const wed = r.plan.filter((p) => p.date === '2026-12-02');
  assert.equal(wed.length, 1, 'erledigte TP-Einheit nicht doppelt');
  assert.equal(r.plan.reduce((a, p) => a + p.minutes, 0), 140);
  // Altbestand mit Doppelten aufräumen
  const old = [{ id: 'a', date: '2026-12-02', sport: 'xc_skate', minutes: 90, source: 'trainingpeaks' }, { id: 'b', date: '2026-12-02', sport: 'rollerski_skate', minutes: 85, source: 'trainingpeaks', done: true }, { id: 'c', date: '2026-12-04', sport: 'bike', minutes: 60, source: 'wizard' }, { id: 'd', date: '2026-12-10', sport: 'bike', minutes: 60, source: 'wizard' }];
  assert.deepEqual(findPlanDuplicates(old, '2026-11-30', '2026-12-13').sort(), ['c']);
  const twins = [{ id: 'x', date: '2026-12-02', sport: 'run', minutes: 50, title: 'Locker', source: 'trainingpeaks' }, { id: 'y', date: '2026-12-02', sport: 'run', minutes: 50, title: 'Locker', source: 'trainingpeaks' }];
  assert.equal(findPlanDuplicates(twins, '2026-11-30', '2026-12-06').length, 1, 'wirklich identische Einträge');
});

test('Wochenziel aus dem Plan der Trainerin', async () => {
  const { tpWeekHours } = await import('../src/lib/ical.js');
  const h = tpWeekHours([{ source: 'trainingpeaks', date: '2026-11-24', minutes: 90 }, { source: 'trainingpeaks', date: '2026-11-29', minutes: 150, done: true }, { source: 'wizard', date: '2026-11-25', minutes: 60 }]);
  assert.deepEqual(h, { '2026-11-23': 4 });
});

test('Zwei verschiedene Einheiten am selben Tag bleiben beide (Double Threshold)', async () => {
  const { mergeFeedPlan, findPlanDuplicates, similarTitle } = await import('../src/lib/ical.js');
  let n = 0; const id = () => `n${++n}`;
  const tp = (ext, date, sport, minutes, title) => ({ externalId: ext, source: 'trainingpeaks', date, sport, minutes, title });
  const week = [
    tp('1', '2026-12-01', 'run', 60, 'DT AM: 5x6 min Schwelle'), tp('2', '2026-12-01', 'run', 55, 'DT PM: 10x3 min'),
    tp('3', '2026-12-02', 'xc_skate', 90, 'Locker Skating'), tp('4', '2026-12-03', 'strength', 60, 'Kraft A'),
    tp('5', '2026-12-03', 'run', 45, 'Locker Lauf'), tp('6', '2026-12-04', 'xc_classic', 75, '3x12 L4 klassisch'),
    tp('7', '2026-12-05', 'run', 50, 'Locker'), tp('8', '2026-12-06', 'xc_skate', 150, 'Lang Skating'),
  ];
  const r = mergeFeedPlan([], week, id);
  assert.equal(r.added, 8); assert.equal(r.merged, 0);
  assert.deepEqual(findPlanDuplicates(r.plan, '2026-11-30', '2026-12-06'), []);
  // Zweimal Skating am selben Tag mit gleichem Titel: beide übernehmen
  const ski2 = mergeFeedPlan([], [tp('a', '2026-12-02', 'xc_skate', 75, 'XC-Ski Skating'), tp('b', '2026-12-02', 'xc_skate', 70, 'XC-Ski Skating')], id);
  assert.equal(ski2.added, 2);
  // eine davon erledigt, Woche erneut eingelesen: die zweite bleibt bzw. kommt wieder
  const marked = ski2.plan.map((p, i) => (i === 0 ? { ...p, done: true } : p));
  const again = mergeFeedPlan(marked, [tp('c', '2026-12-02', 'xc_skate', 75, 'XC-Ski Skating'), tp('d', '2026-12-02', 'xc_skate', 70, 'XC-Ski Skating')], id);
  assert.equal(again.plan.filter((p) => p.date === '2026-12-02').length, 2);
  assert.ok(similarTitle('Locker Skating', 'locker skating!') && !similarTitle('DT AM: 5x6 min Schwelle', 'DT PM: 10x3 min'));
});

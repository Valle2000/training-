import test from 'node:test';
import assert from 'node:assert/strict';
import { planSync, applyRows, localRecords, fingerprint } from '../src/lib/cloud.js';

const base = { activities: [{ id: 'a1', load: 50 }, { id: 'a2', load: 60 }], wellness: [{ date: '2026-10-01', hrv: 70 }], settings: { ftp: 300 }, connections: {}, food: null };
const fpOf = (d) => Object.fromEntries(Object.entries(localRecords(d)).map(([k, v]) => [k, fingerprint(v.data)]));

test('Erster Abgleich: alles hochladen, leere Singletons nicht', () => {
  const { push } = planSync(base, {}, []);
  assert.deepEqual(push.map((p) => `${p.collection}:${p.id}`).sort(), ['activities:a1', 'activities:a2', 'singleton:profile', 'singleton:settings', 'wellness:2026-10-01']);
});

test('Nur Server geändert → übernehmen; nur lokal geändert → hochladen', () => {
  const fp = fpOf(base);
  const local = { ...base, activities: [{ id: 'a1', load: 55 }, base.activities[1]] };
  const remote = [{ collection: 'activities', id: 'a2', data: { id: 'a2', load: 99 }, deleted: false }];
  const { apply, push } = planSync(local, fp, remote);
  assert.equal(apply.length, 1);
  assert.deepEqual(push.map((p) => p.id), ['a1']);
  assert.equal(applyRows(local, apply).activities.find((a) => a.id === 'a2').load, 99);
});

test('Beide geändert → Gerät gewinnt', () => {
  const fp = fpOf(base);
  const local = { ...base, activities: [{ id: 'a1', load: 55 }, base.activities[1]] };
  const { apply, push } = planSync(local, fp, [{ collection: 'activities', id: 'a1', data: { id: 'a1', load: 77 }, deleted: false }]);
  assert.equal(apply.length, 0);
  assert.equal(push[0].data.load, 55);
});

test('Lokal gelöscht → Löschung hochladen, Echo bringt es nicht zurück', () => {
  const fp = fpOf(base);
  const local = { ...base, activities: [base.activities[0]] };
  const echo = [{ collection: 'activities', id: 'a2', data: base.activities[1], deleted: false }];
  const { apply, push } = planSync(local, fp, echo);
  assert.equal(apply.length, 0);
  assert.deepEqual(push, [{ collection: 'activities', id: 'a2', data: null, deleted: true }]);
});

test('Auf anderem Gerät gelöscht → lokal entfernen', () => {
  const fp = fpOf(base);
  const { apply, push, nextFp } = planSync(base, fp, [{ collection: 'activities', id: 'a1', data: null, deleted: true }]);
  assert.equal(push.length, 0);
  assert.equal(nextFp['activities:a1'], 'deleted');
  assert.deepEqual(applyRows(base, apply).activities.map((a) => a.id), ['a2']);
});

test('Singletons und Wellness nach Datum', () => {
  const next = applyRows(base, [{ collection: 'singleton', id: 'settings', data: { ftp: 310 }, deleted: false }, { collection: 'wellness', id: '2026-09-30', data: { date: '2026-09-30', hrv: 66 }, deleted: false }]);
  assert.equal(next.settings.ftp, 310);
  assert.deepEqual(next.wellness.map((w) => w.date), ['2026-09-30', '2026-10-01']);
});

test('Abgleich prüfen: Zählen und fehlende Server-Einträge erkennen', async () => {
  const { countLocal, missingRows } = await import('../src/lib/cloud.js');
  const data = { activities: [{ id: 'a1' }, { id: 'a2' }], plan: [{ id: 'p1' }], settings: { hrMax: 190 } };
  const c = countLocal(data);
  assert.equal(c.activities, 2);
  assert.equal(c.plan, 1);
  assert.equal(c.singleton, 2); // Einstellungen + Profil für die Trainerin
  const rows = [
    { collection: 'activities', id: 'a1', data: { id: 'a1' }, deleted: false },
    { collection: 'activities', id: 'a3', data: { id: 'a3' }, deleted: false },
    { collection: 'activities', id: 'a4', data: null, deleted: true },
    { collection: 'activities', id: 'a5', data: { id: 'a5' }, deleted: false },
  ];
  const miss = missingRows(data, { 'activities:a5': 'deleted' }, rows);
  assert.deepEqual(miss.map((r) => r.id), ['a3']);
});

test('Trainerin-Profil: nur Puls/Schwellen/FTP, keine Schlüssel oder KI-Daten', async () => {
  const { localRecords, coachProfile } = await import('../src/lib/cloud.js');
  const settings = { hrMax: 196, lthr: 170, lthrRun: 183, ftp: 265, timezone: 'Europe/Berlin', tpFeedUrl: 'webcal://geheim', strategy: 'privat', aiLog: [{ usd: 1 }], ai: { budget: 5 } };
  const p = coachProfile(settings);
  assert.deepEqual(Object.keys(p).sort(), ['ftp', 'hrMax', 'lthr', 'lthrRun', 'timezone']);
  const recs = localRecords({ settings, connections: { polar: { access_token: 'x' } }, coach: [{ id: 'k1', question: 'privat' }] });
  assert.deepEqual(recs['singleton:profile'].data, p);
  assert.ok(recs['singleton:connections'] && recs['coach:k1'], 'eigene Geräte gleichen weiter alles ab');
});

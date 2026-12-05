// Ablauf des Online-Abgleichs: holen, zusammenführen, hochladen. Läuft beim Start, nach der Anmeldung,
// beim Zurückkehren in die App und kurz nach jeder lokalen Änderung.
import { useEffect, useState } from 'react';
import { sb, cloudConfigured } from './supabase.js';
import { getData, update, subscribe, getLocalSeries, setSeriesFallback, kvGet, kvPut, isReadOnly, enterReadOnly, EMPTY } from './store.js';
import { planSync, applyRows, fingerprint, countLocal, missingRows, COLLECTIONS } from './cloud.js';

const META_KEY = 'trainings-app-sync-meta';
// Gedächtnis des Abgleichs (Fingerabdrücke, hochgeladene Verläufe). Liegt in IndexedDB: Bei großen Datenmengen ist
// localStorage voll, dann ging das Gedächtnis verloren und der Abgleich lud alles immer wieder hoch (Endlosschleife).
let metaCache = null;
const lsMeta = () => { try { return JSON.parse(localStorage.getItem(META_KEY) || '{}'); } catch { return {}; } };
const loadMeta = () => metaCache || (metaCache = lsMeta());
const saveMeta = (m) => {
  metaCache = m;
  kvPut('sync-meta', m).catch(() => {});
  try { localStorage.setItem(META_KEY, JSON.stringify(m)); } catch { try { localStorage.removeItem(META_KEY); } catch { /* egal */ } }
};
const metaReady = kvGet('sync-meta').then((m) => {
  const ls = lsMeta();
  // Den Stand mit den meisten bereits hochgeladenen Verläufen nehmen.
  const count = (x) => Object.keys(x?.seriesPushed || {}).length;
  if (m && count(m) >= count(ls)) metaCache = m;
}).catch(() => {});
// Nach Neuladen/Löschen: Verläufe dieser Einheiten erneut hochladen.
export function forgetSeriesPushed(ids) {
  const m = loadMeta();
  for (const id of ids) delete m.seriesPushed?.[id];
  saveMeta(m);
}

let status = { state: cloudConfigured ? 'off' : 'unconfigured', email: null, last: loadMeta().lastSync || null, error: null };
const statusListeners = new Set();
const setStatus = (patch) => { status = { ...status, ...patch }; statusListeners.forEach((l) => l(status)); };
export function useCloudStatus() {
  const [s, setS] = useState(status);
  useEffect(() => { statusListeners.add(setS); return () => statusListeners.delete(setS); }, []);
  return s;
}

let running = null, again = false, applying = false;

async function pullAll(since) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    let q = (await sb()).from('training_records').select('collection,id,data,deleted,updated_at').order('updated_at', { ascending: true }).range(from, from + 999);
    if (since) q = q.gt('updated_at', since);
    const { data, error } = await q;
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

// Trainer-Ansicht: Betreiber-Daten lesen, ohne sie zu speichern oder abzugleichen.
async function loadAsCoach(session, athleteId) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await (await sb()).from('training_records').select('collection,id,data,deleted,updated_at').eq('owner', athleteId).order('updated_at', { ascending: true }).range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  const base = JSON.parse(JSON.stringify(EMPTY));
  const { data: link } = await (await sb()).from('training_coaches').select('can_plan').eq('athlete', athleteId).eq('coach', session.user.id).maybeSingle();
  const writePlan = async (changed) => {
    const { error } = await (await sb()).from('training_records').upsert(changed.map((r) => ({ owner: athleteId, collection: 'plan', ...r })), { onConflict: 'owner,collection,id' });
    if (error) setStatus({ state: 'error', error: `Plan nicht gespeichert: ${error.message}` });
  };
  // Einstellungen des Betreibers sieht die Trainerin nicht – nur das Profil (Puls, Schwellen, FTP, Zeitzone).
  const view = applyRows(base, rows);
  if (view.profile) view.settings = { ...view.settings, ...view.profile };
  enterReadOnly(view, { athleteId, canPlan: !!link?.can_plan, writePlan });
  setStatus({ state: 'readonly', email: session.user.email, error: null });
}

async function run() {
  await metaReady;
  const { data: { session } } = await (await sb()).auth.getSession();
  if (!session) { setStatus({ state: 'off', email: null }); return; }
  // Keine Betreiber-Freigabe, aber eine Trainer-Verknüpfung: nur lesen.
  const { data: admin } = await (await sb()).from('training_admins').select('user_id').eq('user_id', session.user.id).maybeSingle();
  if (!admin) {
    const { data: links } = await (await sb()).from('training_coaches').select('athlete').eq('coach', session.user.id).limit(1);
    if (links?.length) return loadAsCoach(session, links[0].athlete);
  }
  setStatus({ state: 'syncing', email: session.user.email, error: null });
  let meta = loadMeta();
  if (meta.userId !== session.user.id) meta = { userId: session.user.id, fp: {}, lastPulled: null, seriesPushed: {} };
  const rows = await pullAll(meta.lastPulled);
  const { apply, push, nextFp } = planSync(getData(), meta.fp || {}, rows);
  if (apply.length) { applying = true; update((d) => applyRows(d, apply)); applying = false; }
  for (let i = 0; i < push.length; i += 200) {
    if (push.length > 200) setStatus({ detail: `Einheiten hochladen: ${i} von ${push.length}` });
    const chunk = push.slice(i, i + 200).map((r) => ({ ...r, owner: session.user.id }));
    const { error } = await (await sb()).from('training_records').upsert(chunk, { onConflict: 'owner,collection,id' });
    if (error) throw error;
    for (const r of chunk) nextFp[`${r.collection}:${r.id}`] = r.deleted ? 'deleted' : fingerprint(r.data);
  }
  if (rows.length) meta.lastPulled = rows.at(-1).updated_at;
  meta.fp = nextFp;
  // Verläufe hochladen: einmal je Einheit, bis zu 120 pro Durchgang in Paketen zu 20; der Fortschritt steht im Konto-Bereich.
  meta.seriesPushed ||= {};
  const pending = getData().activities.filter((a) => a.hasSeries && !meta.seriesPushed[a.id]);
  const todo = pending.slice(0, 120);
  let doneCount = 0;
  for (let i = 0; i < todo.length; i += 20) {
    setStatus({ detail: `Puls-/Wattverläufe hochladen: noch ${pending.length - doneCount} Einheiten` });
    const rows = [];
    for (const a of todo.slice(i, i + 20)) { const data = await getLocalSeries(a.id); if (data) rows.push({ owner: session.user.id, activity_id: a.id, data }); else meta.seriesPushed[a.id] = true; }
    doneCount += Math.min(20, todo.length - i);
    if (!rows.length) continue;
    const { error } = await (await sb()).from('training_series').upsert(rows, { onConflict: 'owner,activity_id' });
    if (error) throw error;
    for (const r of rows) meta.seriesPushed[r.activity_id] = true;
    saveMeta(meta);
  }
  meta.lastSync = new Date().toISOString();
  saveMeta(meta);
  setStatus({ state: 'ok', last: meta.lastSync, detail: pending.length > todo.length ? `Puls-/Wattverläufe hochladen: noch ${pending.length - todo.length} Einheiten` : null });
  if (pending.length > todo.length) again = true;
}

// ——— Abgleich prüfen: Anzahl je Sammlung auf dem Gerät und in der Cloud, fehlende Einträge nachholen ———
async function ownRows(userId) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await (await sb()).from('training_records').select('collection,id,data,deleted,updated_at').eq('owner', userId).order('updated_at', { ascending: true }).range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}
export async function syncDiagnostics() {
  if (!cloudConfigured) return null;
  const { data: { session } } = await (await sb()).auth.getSession();
  if (!session) return { signedIn: false };
  const remote = {};
  for (const c of [...COLLECTIONS, 'singleton']) {
    const { count, error } = await (await sb()).from('training_records').select('id', { count: 'exact', head: true }).eq('owner', session.user.id).eq('collection', c).eq('deleted', false);
    if (error) throw error;
    remote[c] = count || 0;
  }
  const meta = loadMeta();
  return { signedIn: true, email: session.user.email, local: countLocal(getData()), remote, lastPulled: meta.lastPulled || null, lastSync: meta.lastSync || null };
}
export async function pullMissing() {
  const { data: { session } } = await (await sb()).auth.getSession();
  if (!session) throw new Error('Nicht angemeldet');
  const meta = loadMeta();
  const missing = missingRows(getData(), meta.fp || {}, await ownRows(session.user.id));
  if (missing.length) {
    applying = true; update((d) => applyRows(d, missing)); applying = false;
    meta.fp ||= {};
    for (const r of missing) meta.fp[`${r.collection}:${r.id}`] = fingerprint(r.data);
    saveMeta(meta);
  }
  return missing.length;
}

export async function syncNow() {
  if (!cloudConfigured || isReadOnly()) return;
  if (running) { again = true; return running; }
  running = run().catch((e) => { console.error('[sync]', e); setStatus({ state: 'error', error: e.message || String(e) }); }).finally(() => { running = null; if (again) { again = false; syncNow(); } });
  return running;
}

let timer = null;
export function startCloudSync() {
  if (!cloudConfigured) return;
  setSeriesFallback(async (id) => {
    const { data } = await (await sb()).from('training_series').select('data').eq('activity_id', id).maybeSingle();
    return data?.data || null;
  });
  sb().then((client) => client.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') { if (session) syncNow(); else setStatus({ state: 'off', email: null }); }
    if (event === 'SIGNED_OUT') setStatus({ state: 'off', email: null });
  }));
  subscribe(() => { if (applying) return; clearTimeout(timer); timer = setTimeout(syncNow, 4000); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
}

// Verläufe gelöschter Einheiten auch in Supabase entfernen (die Einheiten selbst gehen als „gelöscht“ über den Abgleich).
export async function deleteRemoteSeries(ids) {
  forgetSeriesPushed(ids);
  if (!cloudConfigured) return;
  const { data: { session } } = await (await sb()).auth.getSession();
  if (!session) return;
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await (await sb()).from('training_series').delete().in('activity_id', ids.slice(i, i + 100));
    if (error) throw error;
  }
}

// Die Trainings-App ist nur für den Betreiber: Nach der Anmeldung wird geprüft, ob das Konto eingetragen ist.
const ADMIN_ONLY = 'Die Trainings-App ist nur für den Betreiber freigegeben. Ein SkiWax-Konto funktioniert hier nicht.';
async function requireAdmin() {
  const { data: { user } } = await (await sb()).auth.getUser();
  const { data } = await (await sb()).from('training_admins').select('user_id').eq('user_id', user?.id || '').maybeSingle();
  if (data) return;
  // Trainerin mit Freigabe: Anmeldung erlaubt, Daten nur lesend.
  const { data: links } = await (await sb()).from('training_coaches').select('athlete').eq('coach', user?.id || '').limit(1);
  if (links?.length) return;
  await (await sb()).auth.signOut();
  throw new Error(ADMIN_ONLY);
}
export async function signIn(email, password) {
  const { error } = await (await sb()).auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  await requireAdmin();
}
// Konto anlegen geht nur über SkiWax; hier nicht, damit keine Trainings-Konten entstehen.
export async function signUp() {
  throw new Error('Konten werden hier nicht angelegt. Die Trainings-App ist nur für den Betreiber.');
}
export async function resetPassword(email) {
  const { error } = await (await sb()).auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin });
  if (error) throw error;
}
export async function signOut() { await (await sb()).auth.signOut(); setStatus({ state: 'off', email: null }); }

// Trainer-Freigaben (nur Betreiber): anzeigen, hinzufügen, entfernen.
export async function listCoaches() {
  const { data, error } = await (await sb()).from('training_coaches').select('coach,created_at');
  if (error) throw error;
  return data || [];
}
export async function grantCoach(email) {
  const { error } = await (await sb()).rpc('training_grant_coach', { coach_email: email });
  if (error) throw error;
}
export async function revokeCoach(coachId) {
  const { error } = await (await sb()).rpc('training_revoke_coach', { coach_id: coachId });
  if (error) throw error;
}

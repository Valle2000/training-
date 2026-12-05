import React, { useEffect, useState } from 'react';
import { Cloud, CloudOff, RefreshCw, LogOut } from 'lucide-react';
import { cloudConfigured } from '../lib/supabase.js';
import { useCloudStatus, syncNow, signIn, signUp, resetPassword, signOut, listCoaches, grantCoach, revokeCoach, syncDiagnostics, pullMissing } from '../lib/cloud-sync.js';
import { toast } from './common.jsx';
import { pushAvailable, pushReady, currentSubscription, enablePush, disablePush, testPush } from '../lib/push.js';

const fmtTime = (iso) => (iso ? new Date(iso).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–');

export function AccountCard() {
  const st = useCloudStatus();
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!cloudConfigured) return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}><CloudOff size={16} /> Konto & Abgleich</h3>
      <p className="muted small">Noch nicht eingerichtet: Bei Vercel <code>VITE_SUPABASE_URL</code> und <code>VITE_SUPABASE_ANON_KEY</code> eintragen (dieselben Werte wie bei SkiWax) und neu veröffentlichen. Bis dahin liegen alle Daten nur in diesem Browser.</p>
    </div>
  );
  if (st.email && st.state === 'readonly') return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}><Cloud size={16} /> Trainer-Ansicht</h3>
      <p style={{ margin: '4px 0' }}>Angemeldet als <b>{st.email}</b></p>
      <p className="muted small">Du siehst die Daten des Betreibers. Nur der Trainingsplan lässt sich ändern, alles andere ist nur lesbar.</p>
      <button className="ghost" onClick={() => signOut()}><LogOut size={16} />Abmelden</button>
    </div>
  );
  if (st.email) return (
    <>
    <div className="card">
      <h3 style={{ marginTop: 0 }}><Cloud size={16} /> Konto & Abgleich</h3>
      <p style={{ margin: '4px 0' }}>Angemeldet als <b>{st.email}</b></p>
      <p className="muted small" style={{ margin: '4px 0' }}>{st.state === 'syncing' ? 'Gleiche ab …' : st.state === 'error' ? `Fehler: ${st.error}` : `Zuletzt abgeglichen: ${fmtTime(st.last)}`}</p>
      {st.detail && st.state !== 'error' && <p className="small" style={{ margin: '4px 0' }}>{st.detail} – App dafür eine Weile offen lassen; danach ist der Abgleich wieder ruhig.</p>}
      <p className="muted small">Deine Daten, Einstellungen und Verbindungen liegen in deinem Konto und sind auf allen Geräten gleich, auf denen du angemeldet bist.</p>
      <div className="row">
        <button className="secondary" onClick={() => syncNow()} disabled={st.state === 'syncing'}><RefreshCw size={16} className={st.state === 'syncing' ? 'spin' : ''} />Jetzt abgleichen</button>
        <button className="ghost" onClick={() => signOut()}><LogOut size={16} />Abmelden</button>
      </div>
    </div>
    <SyncCheck />
    <PushCard />
    <CoachAccess />
    </>
  );
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setMsg('');
    try {
      if (mode === 'login') { await signIn(email, pw); toast('Angemeldet – Daten werden abgeglichen'); }
      else if (!(await signUp(email, pw))) setMsg('Konto angelegt. Bitte den Link in der Bestätigungs-E-Mail öffnen und dich dann hier anmelden.');
    } catch (err) { setMsg(err.message === 'Invalid login credentials' ? 'E-Mail oder Passwort falsch.' : err.message); }
    setBusy(false);
  };
  return (
    <form className="card" onSubmit={submit}>
      <h3 style={{ marginTop: 0 }}><Cloud size={16} /> Konto & Abgleich</h3>
      <p className="muted small">Melde dich mit deinem <b>SkiWax-Konto</b> an (gleiche E-Mail und gleiches Passwort). Dann sind deine Trainingsdaten auf allen Geräten gleich und gehen nicht verloren. Bereits eingetragene Daten auf diesem Gerät werden übernommen.</p>
      <label>E-Mail</label><input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <label>Passwort</label><input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={pw} onChange={(e) => setPw(e.target.value)} required minLength={6} />
      {msg && <p className="small" style={{ color: 'var(--bad)' }}>{msg}</p>}
      <button className="primary wide" disabled={busy} style={{ marginTop: 12 }}>{mode === 'login' ? 'Anmelden' : 'Konto anlegen'}</button>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <button type="button" className="ghost" style={{ flex: 'none' }} onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>{mode === 'login' ? 'Neues Konto anlegen' : 'Ich habe schon ein Konto'}</button>
        {mode === 'login' && <button type="button" className="ghost" style={{ flex: 'none' }} onClick={async () => { if (!email.trim()) return setMsg('Bitte zuerst die E-Mail eingeben.'); try { await resetPassword(email); setMsg('E-Mail zum Zurücksetzen wurde gesendet.'); } catch (err) { setMsg(err.message); } }}>Passwort vergessen?</button>}
      </div>
    </form>
  );
}

// Kleine Anzeige im Kopfbereich.
export function SyncBadge({ onClick }) {
  const st = useCloudStatus();
  if (st.state === 'unconfigured') return null;
  const Icon = st.state === 'off' ? CloudOff : st.state === 'syncing' ? RefreshCw : Cloud;
  const label = st.state === 'off' ? 'Offline' : st.state === 'syncing' ? 'Sync' : st.state === 'error' ? 'Fehler' : 'Sync';
  return <button className="pill" onClick={onClick} aria-label={`Abgleich: ${label}`} style={st.state === 'error' ? { borderColor: '#e08a7c', color: '#ffc9bf' } : undefined}><Icon size={14} className={st.state === 'syncing' ? 'spin' : ''} />{label}</button>;
}

// Trainer-Zugang: E-Mail-Adresse freigeben oder Freigabe entfernen (nur lesender Zugriff für die Trainerin).
function CoachAccess() {
  const [coaches, setCoaches] = useState(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => listCoaches().then(setCoaches).catch(() => setCoaches([]));
  useEffect(() => { load(); }, []);
  const grant = async () => {
    if (!email.trim()) return;
    setBusy(true);
    try { await grantCoach(email.trim()); setEmail(''); toast('Freigegeben – sie sieht deine Daten jetzt nur lesend'); load(); }
    catch (err) { toast(err.message); }
    setBusy(false);
  };
  const revoke = async (id) => {
    if (!confirm('Trainer-Zugang entfernen?')) return;
    try { await revokeCoach(id); toast('Freigabe entfernt'); load(); } catch (err) { toast(err.message); }
  };
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 style={{ marginTop: 0 }}>Trainer-Zugang</h3>
      <p className="muted small">Die Trainerin sieht deine Trainingsdaten: Einheiten mit Verläufen, Plan, Rennen, Key Sessions, Kraft, Laktattests, Erholungswerte, Krankheit/Verletzungen und Material, dazu Puls, Schwellen und FTP. Sie sieht NICHT: deine KI-Coach-Fragen und -Analysen, deine Einstellungen, Ernährung und Rezepte sowie die Verbindungen zu Polar, Concept2 & Co. Sie kann den Trainingsplan ändern, sonst nichts. Sie muss zuerst selbst ein SkiWax-Konto haben. Gesundheitsdaten sind dabei enthalten.</p>
      {coaches?.map((c) => (
        <div key={c.coach} className="item" style={{ alignItems: 'center' }}>
          <div className="grow small">Freigegeben seit {fmtTime(c.created_at)}</div>
          <button className="ghost" onClick={() => revoke(c.coach)}>Entfernen</button>
        </div>
      ))}
      {coaches && !coaches.length && <p className="small muted">Noch niemand freigegeben.</p>}
      <label>E-Mail der Trainerin</label>
      <div className="row" style={{ gap: 6 }}>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} style={{ flex: 1 }} />
        <button className="primary" disabled={busy || !email.trim()} onClick={grant}>Freigeben</button>
      </div>
    </div>
  );
}

// Abgleich prüfen: wie viele Einträge liegen auf diesem Gerät und wie viele in der Cloud? Fehlende nachholen.
const SYNC_LABELS = { activities: 'Einheiten', plan: 'Plan', wellness: 'Morgen-Check, HRV, Schlaf', races: 'Rennen', strength: 'Kraft', coach: 'KI-Analysen', keySessions: 'Key Sessions', lactateTests: 'Laktattests', health: 'Gesundheit', gear: 'Material', recipes: 'Rezepte', customExercises: 'Eigene Übungen', workouts: 'Workouts', singleton: 'Einstellungen' };
function SyncCheck() {
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const check = async () => { setBusy(true); setMsg(''); try { setRes(await syncDiagnostics()); } catch (e) { setMsg(e.message); } setBusy(false); };
  const repair = async () => {
    setBusy(true); setMsg('');
    try { const n = await pullMissing(); setMsg(n ? `${n} fehlende Einträge aus der Cloud übernommen.` : 'Auf diesem Gerät fehlt nichts aus der Cloud.'); setRes(await syncDiagnostics()); } catch (e) { setMsg(e.message); }
    setBusy(false);
  };
  const rows = res?.signedIn ? Object.keys(SYNC_LABELS).map((k) => ({ k, local: res.local[k] || 0, remote: res.remote[k] || 0 })).filter((r) => r.local || r.remote) : [];
  const more = rows.some((r) => r.remote > r.local), less = rows.some((r) => r.local > r.remote);
  return (
    <details className="card">
      <summary><b>Abgleich prüfen</b> <span className="muted small">Gerät und Cloud vergleichen</span></summary>
      <p className="muted small">Fehlen auf einem Gerät Einheiten, die ein anderes hat? Hier siehst du, wie viele Einträge auf diesem Gerät und in der Cloud liegen.</p>
      <button className="secondary" onClick={check} disabled={busy}><RefreshCw size={16} className={busy ? 'spin' : ''} />Prüfen</button>
      {res?.signedIn && <>
        <table className="t" style={{ marginTop: 8 }}><thead><tr><th>Bereich</th><th>Gerät</th><th>Cloud</th></tr></thead><tbody>
          {rows.map((r) => <tr key={r.k}><td>{SYNC_LABELS[r.k]}</td><td>{r.local}</td><td style={{ color: r.remote !== r.local ? 'var(--warn)' : undefined, fontWeight: r.remote !== r.local ? 600 : undefined }}>{r.remote}</td></tr>)}
        </tbody></table>
        <p className="muted small">Zuletzt abgeglichen: {fmtTime(res.lastSync)}</p>
        {more && <p className="small">In der Cloud liegen mehr Einträge als auf diesem Gerät. Mit „Fehlende holen“ übernimmt das Gerät sie, ohne deine Einträge hier zu ändern.</p>}
        {less && <p className="small">Dieses Gerät hat Einträge, die noch nicht in der Cloud sind. „Jetzt abgleichen“ lädt sie hoch; bleibt die Zahl gleich, steht oben im Konto eine Fehlermeldung.</p>}
        {!more && !less && <p className="small" style={{ color: 'var(--good)' }}>Gerät und Cloud stimmen überein.</p>}
        <div className="row" style={{ gap: 6 }}>
          <button className="secondary" onClick={repair} disabled={busy}>Fehlende holen</button>
          <button className="ghost" onClick={async () => { await syncNow(); check(); }} disabled={busy}>Jetzt abgleichen</button>
        </div>
      </>}
      {res && !res.signedIn && <p className="small">Nicht angemeldet.</p>}
      {msg && <p className="small">{msg}</p>}
    </details>
  );
}

// Wochenrückblick als Mitteilung am Sonntagabend (Web Push).
function PushCard() {
  const [on, setOn] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { currentSubscription().then((s) => setOn(!!s)).catch(() => setOn(false)); }, []);
  const run = async (fn, ok) => { setBusy(true); setMsg(''); try { await fn(); setMsg(ok); setOn(!!(await currentSubscription())); } catch (e) { setMsg(e.message); } setBusy(false); };
  const standalone = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone);
  return (
    <details className="card">
      <summary><b>Wochenrückblick als Mitteilung</b> <span className="muted small">{on ? 'an' : 'aus'}</span></summary>
      <p className="muted small">Sonntags um 18 Uhr eine kurze Mitteilung: Stunden, Einheiten und Belastung der Woche, Vergleich zur Vorwoche und das nächste Rennen.</p>
      {!pushAvailable() && <p className="small">Dieser Browser kann keine Mitteilungen empfangen.{/iPhone|iPad/.test(navigator.userAgent) && !standalone ? ' Auf dem iPhone: App über Safari → Teilen → „Zum Home-Bildschirm“ installieren und von dort öffnen (ab iOS 16.4).' : ''}</p>}
      {pushAvailable() && !pushReady() && <p className="small">Auf dem Server noch nicht eingerichtet (VITE_VAPID_PUBLIC_KEY u. a., siehe docs/SELBST-HOSTEN.md).</p>}
      {pushReady() && <div className="row" style={{ gap: 6 }}>
        {!on ? <button className="secondary" disabled={busy} onClick={() => run(enablePush, 'Mitteilungen eingeschaltet.')}>Einschalten</button>
          : <><button className="secondary" disabled={busy} onClick={() => run(testPush, 'Test gesendet.')}>Test senden</button><button className="ghost" disabled={busy} onClick={() => run(disablePush, 'Mitteilungen ausgeschaltet.')}>Ausschalten</button></>}
      </div>}
      {msg && <p className="small">{msg}</p>}
    </details>
  );
}

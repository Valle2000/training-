import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Upload, Trash2, Check, Copy, Scissors, Undo2, CalendarClock, CalendarCheck, Wand2, Download, Trophy, ClipboardList } from 'lucide-react';
import { PlanImportSheet } from './plan-import.jsx';
import { findPlanDuplicates } from '../lib/ical.js';
import { dayVitals } from '../lib/readiness.js';
import { targetContext } from '../lib/run-level.js';
import { useData, update, getData, getSeries, getLocalSeries, putSeries, uid } from '../lib/store.js';
import { today, weeks, mondayOf, buildActivity, evaluate, estimatePlanLoad, matchPlan, compliance, sportSummary, sessionCompliance, cropActivity, localDate, reevaluate } from '../lib/activities.js';
import { addDays, ZONES, cleanSeries, rpeLoad } from '../lib/metrics.js';
import { detectIntervals } from '../lib/intervals.js';
import { SPORTS, sportLabel, guessSport } from '../lib/sports.js';
import { SportIcon, SessionTile } from './icons.jsx';
import { recomputeAll } from '../lib/recompute.js';
import { importFiles, deleteActivities, mapPolarSport, askTempoGroups, reloadPolarActivity } from '../lib/sync.js';
import { deleteRemoteSeries } from '../lib/cloud-sync.js';
import { ZoneWeeks, ZoneBar, LineChart, ZONE_COLORS } from './charts.jsx';
import { Sheet, Seg, fmtDuration, fmtNum, fmtDate, fmtKm, toast, PageHead } from './common.jsx';
import { Season, Races, RaceEditor } from './season.jsx';
import { Workouts } from './workouts.jsx';
import { durationOf, workoutLoad, mainZone, describe } from '../lib/workouts.js';
import { ScheduleSheet, AdaptCard, WeekReviewSheet } from './week.jsx';
import { slotDay, freeMinutes, hasSchedule, fmtTime, weekPeriod } from '../lib/week-adapt.js';
import { LapsCard } from './laps.jsx';
import { ActivityChart } from './activity-chart.jsx';
import { fmtPace } from '../lib/laps.js';
import { athleteOf } from '../lib/activities.js';
import { BIKE_SWAP, swapPlanItem } from '../lib/weather-swap.js';
import { planTargets } from '../lib/targets.js';

// Dauer kurz: „45′“ bzw. „1:30 h“.
const fmtMin = (m) => { const v = Math.round(Number(m) || 0); return v < 60 ? `${v}′` : `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')} h`; };
// Hauptzone einer Einheit für den Farbstreifen: harte Zone ab 10 min, sonst die Zone mit der meisten Zeit.
const actZone = (a) => {
  const z = a.zones || {};
  const hard = ['I5', 'I4', 'I3'].find((k) => (z[k] || 0) >= 600);
  return hard || Object.entries(z).filter(([k]) => /^I[1-5]$/.test(k)).sort((x, y) => y[1] - x[1])[0]?.[0] || null;
};

export function Training({ openActivity, openAdd }) {
  const { activities, plan, settings, races = [], wellness = [] } = useData();
  const swipe = useRef(null);
  const t = today(settings.timezone);
  const [view, setView] = useState('week');
  const [monday, setMonday] = useState(mondayOf(t));
  const [planItem, setPlanItem] = useState(null);
  const [schedOpen, setSchedOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const sched = hasSchedule(settings.schedule) ? settings.schedule : null;
  const [sportFilter, setSportFilter] = useState('');
  const sorted = useMemo(() => [...activities].filter((a) => !sportFilter || a.sport === sportFilter).sort((a, b) => b.start.localeCompare(a.start)), [activities, sportFilter]);
  // Nummern für „Sonstiges“ nach Datum (älteste zuerst): bleiben stabil, auch wenn neue Einheiten dazukommen.
  const otherNo = useMemo(() => (sportFilter === 'other' ? new Map([...sorted].sort((a, b) => a.start.localeCompare(b.start)).map((a, i) => [a.id, i + 1])) : null), [sorted, sportFilter]);
  // Nur Sportarten anbieten, die tatsächlich vorkommen (mit Anzahl), „Sonstiges“ zum Aufräumen.
  const sportCounts = useMemo(() => activities.reduce((m, a) => ({ ...m, [a.sport]: (m[a.sport] || 0) + 1 }), {}), [activities]);
  const w12 = useMemo(() => weeks(activities, 12, t), [activities, t]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const wk = weeks(activities.filter((a) => a.date >= monday && a.date <= days[6]), 1, days[6])[0];
  const comp = compliance(plan, activities, monday, days[6]);
  const copyLastWeek = () => {
    const prev = plan.filter((p) => p.date >= addDays(monday, -7) && p.date < monday);
    if (!prev.length) return toast('In der Vorwoche ist nichts geplant');
    update((d) => ({ ...d, plan: [...d.plan, ...prev.map((p) => ({ ...p, id: uid(), date: addDays(p.date, 7), done: false }))] }));
    toast(`${prev.length} Einheiten kopiert`);
  };

  return (
    <>
      <PageHead eyebrow="Planung · Einheiten · Saison" title="Kalender" action={<button className="primary" style={{ flex: 'none' }} onClick={openAdd}><Plus size={18} />Einheit</button>} />
      <Seg value={view} onChange={setView} options={[['week', 'Woche'], ['plan', 'Plan'], ['weeklist', 'Wochenliste'], ['list', 'Liste'], ['season', 'Saison'], ['races', 'Rennen'], ['workouts', 'Workouts'], ['zones', 'Zonen']]} />

      {view === 'week' && (
        <>
          {(() => {
            // Woche auf einen Blick: Phase aus dem Saisonplan, Summen, Tagesbalken (erledigt + geplant, Farbe = Zone).
            const PH = { base: 'Grundlage', build: 'Aufbau', specific: 'Wettkampfvorbereitung', taper: 'Taper', race: 'Rennwoche', recovery: 'Erholung', transition: 'Übergang' };
            const phases = plan.filter((p) => p.date >= monday && p.date <= days[6] && p.phase).map((p) => p.phase);
            const phase = phases.sort((a, b) => phases.filter((x) => x === b).length - phases.filter((x) => x === a).length)[0];
            const info = days.map((d) => {
              const doneA = activities.filter((a) => a.date === d);
              const openP = plan.filter((p) => p.date === d && !p.done && !(d <= t && matchPlan(p, activities)));
              const doneMin = doneA.reduce((x, a) => x + (a.durationS || 0) / 60, 0);
              const planMin = openP.reduce((x, p) => x + (Number(p.minutes) || 0), 0);
              const openMin = d >= t ? planMin : 0, missMin = d < t ? planMin : 0;
              const zones = [...doneA.map(actZone), ...openP.map((p) => p.zone)].filter((z) => ZONE_COLORS[z]);
              const top = ['I5', 'I4', 'I3'].find((z) => zones.includes(z)) || zones[0] || null;
              return { d, doneMin, openMin, missMin, top, race: races.find((r) => r.date === d) };
            });
            const max = Math.max(60, ...info.map((x) => x.doneMin + x.openMin + x.missMin));
            const hardDays = info.filter((x) => ['I3', 'I4', 'I5'].includes(x.top)).length;
            return (
              <>
                <div className="row" style={{ justifyContent: 'space-between', margin: '12px 0 6px', flexWrap: 'nowrap' }}>
                  <button className="ghost" style={{ flex: 'none' }} onClick={() => setMonday(addDays(monday, -7))} aria-label="Vorige Woche"><ChevronLeft /></button>
                  <div style={{ flex: 1, textAlign: 'center' }}>
                    <b>{fmtDate(monday, { day: 'numeric', month: 'short' })} – {fmtDate(days[6], { day: 'numeric', month: 'short' })}</b>
                    <div className="small muted">{[phase && PH[phase], `${fmtNum(comp.actualMin / 60, 1)} von ${fmtNum(comp.plannedMin / 60, 1)} h`, hardDays ? `${hardDays} harte ${hardDays === 1 ? 'Tag' : 'Tage'}` : null].filter(Boolean).join(' · ')}</div>
                  </div>
                  <button className="ghost" style={{ flex: 'none' }} onClick={() => setMonday(addDays(monday, 7))} aria-label="Nächste Woche"><ChevronRight /></button>
                </div>
                {monday !== mondayOf(t) && <div style={{ textAlign: 'center', marginBottom: 6 }}><button className="chip" onClick={() => setMonday(mondayOf(t))}>Zur aktuellen Woche</button></div>}
                <div className="wk-strip">
                  {info.map((x) => (
                    <button key={x.d} className={`wk-col${x.d === t ? ' today' : ''}`} onClick={() => document.getElementById(`day-${x.d}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
                      <span className="wk-bar">
                        {x.missMin > 0 && <i className="miss" style={{ height: `${(x.missMin / max) * 100}%` }} />}
                        {x.openMin > 0 && <i className="open" style={{ height: `${(x.openMin / max) * 100}%`, borderColor: ZONE_COLORS[x.top] || 'var(--accent)' }} />}
                        {x.doneMin > 0 && <i style={{ height: `${(x.doneMin / max) * 100}%`, background: ZONE_COLORS[x.top] || 'var(--accent)' }} />}
                      </span>
                      <span className="wk-day">{x.race ? '🏁' : fmtDate(x.d, { weekday: 'short' }).replace('.', '')}</span>
                      <span className="wk-h">{x.doneMin + x.openMin ? fmtNum((x.doneMin + x.openMin) / 60, 1) : '–'}</span>
                    </button>
                  ))}
                </div>
              </>
            );
          })()}
          {(() => {
            // Doppelt geplante Einheiten (z. B. aus mehreren Importen) oder App-Einheiten neben dem Plan der Trainerin.
            const dups = findPlanDuplicates(plan, monday, days[6]);
            if (!dups.length) return null;
            const min = plan.filter((p) => dups.includes(p.id)).reduce((a, p) => a + (Number(p.minutes) || 0), 0);
            return <div className="notice" style={{ background: 'var(--warnbg)', color: 'var(--warn)' }}><b>{dups.length} Einheit(en) doppelt geplant</b> ({fmtMin(min)}) – gleicher Tag und gleiche Sportart, oder App-Einheiten neben dem Plan der Trainerin. Sie zählen im Soll mit. <button className="secondary" style={{ marginTop: 6 }} onClick={() => { update((d) => ({ ...d, plan: d.plan.filter((p) => !dups.includes(p.id)) })); toast(`${dups.length} doppelte Einheit(en) entfernt`); }}>Aufräumen</button></div>;
          })()}
          {(() => { const wp = weekPeriod(monday, settings.schedule); return wp && <div className="notice">{wp.label}: {wp.days} Tag(e) diese Woche · Umfang ca. {Math.round(wp.factor * 100)} %</div>; })()}
          {monday === mondayOf(t) && <AdaptCard />}
          <div className="agenda" onTouchStart={(e) => { swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
            onTouchEnd={(e) => { const s0 = swipe.current; if (!s0) return; const dx = e.changedTouches[0].clientX - s0.x, dy = e.changedTouches[0].clientY - s0.y; swipe.current = null; if (Math.abs(dx) > 70 && Math.abs(dy) < 45) setMonday(addDays(monday, dx < 0 ? 7 : -7)); }}>
            {days.map((d) => {
              const open = plan.filter((p) => p.date === d && !p.done && !(d <= t && matchPlan(p, activities)));
              const done = activities.filter((a) => a.date === d);
              const slot = sched ? slotDay(d, open, sched) : null;
              const total = done.reduce((x, a) => x + (a.durationS || 0) / 60, 0) + open.reduce((x, p) => x + (Number(p.minutes) || 0), 0);
              const restDay = new Date(`${d}T12:00:00Z`).getUTCDay() === 1;
              const race = races.find((r) => r.date === d);
              return (
                <div key={d} id={`day-${d}`} className={`ag-day${d === t ? ' today' : ''}${d < t ? ' past' : ''}`}>
                  <button className="ag-date" onClick={() => setPlanItem({ date: d })} aria-label={`Einheit am ${fmtDate(d)} planen`}>
                    <span>{fmtDate(d, { weekday: 'short' }).replace('.', '')}</span><b>{Number(d.slice(8))}</b>
                    {(() => { const v = d <= t ? dayVitals(d, wellness) : null; return v && (v.restHr || v.hrv) ? <small className="ag-vit" title={`Ruhepuls ${v.restHr ?? '–'} · HRV ${v.hrv ?? '–'} ms${v.sleepH ? ` · Schlaf ${v.sleepH} h` : ''}`}>{v.restHr && <i style={v.restHigh ? { color: 'var(--bad)' } : undefined}>♥{v.restHr}</i>}{v.hrv && <i style={v.hrvLow ? { color: 'var(--bad)' } : undefined}>{Math.round(v.hrv)}</i>}</small> : null; })()}
                  </button>
                  <div className="ag-items">
                    {race && <div className="ag-race">🏁 <b>{String(race.name || 'Rennen').trim()}</b>{race.distanceKm ? ` · ${race.distanceKm} km` : ''}{race.technique ? ` · ${race.technique}` : ''} <span className={`badge ${race.priority === 'A' ? 'b-kritisch' : race.priority === 'B' ? 'b-achtung' : 'b-info'}`}>{race.priority}</span></div>}
                    {done.map((a) => (
                      <button key={a.id} className="ag-item done" style={{ borderLeft: `5px solid ${ZONE_COLORS[actZone(a)] || 'var(--line)'}` }} onClick={() => openActivity(a)}>
                        <span className="ag-ico"><SessionTile item={{ ...a, zone: actZone(a) }} size={30} /></span>
                        <span className="ag-txt"><b>{fmtMin(a.durationS / 60)}</b> {a.title || sportLabel(a.sport)}{a.feel ? <em> · {FEEL_ICON[a.feel]}</em> : null}{a.rpe ? <em> · RPE {a.rpe}</em> : null}{(() => { const c = sessionCompliance(a, plan); return c ? <em className="ag-comp" title={`Plan: ${c.title || ''} ${c.planned} min · ${c.pct} %`}><i style={{ background: COMP_COLOR[c.level] }} />Soll {fmtMin(c.planned)}</em> : null; })()}</span>
                        <Check size={15} className="ag-check" />
                      </button>
                    ))}
                    {open.map((p) => (
                      <button key={p.id} className={`ag-item plan${d < t ? ' missed' : ''}`} style={{ ...(slot?.overflow.includes(p.id) && d >= t ? { borderColor: 'var(--bad)' } : {}), borderLeft: `5px solid ${ZONE_COLORS[p.zone] || 'var(--line)'}` }} onClick={() => setPlanItem(p)}>
                        <span className="ag-ico"><SessionTile item={p} size={30} /></span>
                        <span className="ag-txt"><b>{fmtMin(p.minutes)}</b> {p.title || sportLabel(p.sport)}{p.source === 'trainingpeaks' ? <em> · TP</em> : null}{slot?.slots[p.id] && d >= t ? <em> · {fmtTime(slot.slots[p.id].from)}</em> : null}</span>
                        {ZONE_COLORS[p.zone] && <span className="ag-zone">{p.zone}</span>}
                      </button>
                    ))}
                    {!done.length && !open.length && <button className="ag-empty" onClick={() => setPlanItem({ date: d })}>{restDay ? 'Ruhetag' : 'frei · tippen zum Planen'}</button>}
                    {sched && d >= t && <span className="muted small">frei {fmtNum(freeMinutes(d, sched) / 60, 1)} h</span>}
                  </div>
                  {total > 0 && <span className="ag-total">{fmtMin(total)}</span>}
                </div>
              );
            })}
          </div>
          <p className="muted small">Tippe auf das Datum, um eine Einheit zu planen, oder wische nach links und rechts für die nächste bzw. vorige Woche. Ausgefüllt mit Haken = erledigt, gestrichelt = geplant, durchgestrichen = verpasst. Der Farbstreifen zeigt die Zone; der Punkt bei „Soll“ zeigt, wie gut die Dauer zum Plan passte (grün 80–120 %, gelb 60–140 %, rot daneben); unter dem Datum stehen Ruhepuls (♥) und HRV der Nacht, rot = deutlich schlechter als dein Mittel der letzten 4 Wochen; die Balken oben zeigen die Woche auf einen Blick (gefüllt erledigt, umrandet geplant, grau verpasst).{sched ? ' Uhrzeit = Vorschlag in deiner freien Zeit, rot umrandet = passt nicht in den Tag.' : ''}</p>
          <div className="stats">
            <div><b>{fmtNum(comp.actualMin / 60, 1)}<small className="muted">/{fmtNum(comp.plannedMin / 60, 1)}</small></b><span>Stunden Ist/Soll</span></div>
            <div><b>{fmtNum(comp.actualLoad)}<small className="muted">/{fmtNum(comp.plannedLoad)}</small></b><span>Belastung Ist/Soll</span></div>
            <div><b>{comp.done}/{comp.planned}</b><span>Einheiten erledigt</span></div>
          </div>
          <SportWeek rows={sportSummary(plan, activities, monday, days[6])} />
          <div className="row actions">
            <button className="secondary" onClick={() => setPlanItem({ date: days.find((d) => d >= t) || days[0] })}><Plus size={17} />Einheit planen</button>
            <button className="secondary" onClick={() => setImportOpen(true)}><ClipboardList size={17} />Plan der Trainerin</button>
            <button className="secondary" onClick={copyLastWeek}><Copy size={17} />Vorwoche kopieren</button>
            <button className="secondary" onClick={() => setSchedOpen(true)}><CalendarClock size={17} />Alltag</button>
            {monday <= t && <button className="secondary" onClick={() => setReviewOpen(true)}><CalendarCheck size={17} />Rückblick</button>}
          </div>
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Zonen dieser Woche</h3>
            {ZONES.map((z) => <div key={z.id} className="row" style={{ fontSize: 13, margin: '4px 0' }}><span style={{ flex: '0 0 110px' }}><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: ZONE_COLORS[z.id], marginRight: 6 }} />{z.label}</span><span>{fmtDuration(wk.zones[z.id] * 3600)} h</span></div>)}
            <p className="muted small">Kraft: {wk.strengthSessions} · Schwelleneinheiten: {wk.thresholdSessions}</p>
          </div>
        </>
      )}

      {view === 'list' && (
        <>
          <label>Sportart</label>
          <select value={sportFilter} onChange={(e) => setSportFilter(e.target.value)}>
            <option value="">Alle ({activities.length})</option>
            {Object.entries(sportCounts).sort((x, y) => y[1] - x[1]).map(([id, n]) => <option key={id} value={id}>{sportLabel(id)} ({n})</option>)}
          </select>
          {sportFilter === 'other' && <><OtherTools list={sorted} /><OtherGroups list={sorted} /></>}
          {!sorted.length && <p className="muted">Noch keine Einheiten.</p>}
          {sorted.map((a) => (
            <button key={a.id} className="item" onClick={() => openActivity(a)}>
              <span className="ico-badge"><SessionTile item={{ ...a, zone: actZone(a) }} size={40} /></span>
              <div className="grow">
                <b>{otherNo && <span className="muted">#{otherNo.get(a.id)} </span>}{a.title || sportLabel(a.sport)}</b>
                <p>{fmtDate(a.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} · {fmtDuration(a.durationS)} h {fmtKm(a.distanceM) && '· ' + fmtKm(a.distanceM)}{a.avgHr ? ` · Ø ${a.avgHr}` : ''} · {a.source}</p>
                <ZoneBar zones={a.zones} />
              </div>
              <span className="num" title={a.load == null ? 'Schwellenwerte fehlen' : undefined}>{a.load == null ? '?' : fmtNum(a.load)}</span>
            </button>
          ))}
        </>
      )}

      {view === 'plan' && <PlanWeeks t={t} onPlan={setPlanItem} onActivity={openActivity} />}
      {view === 'weeklist' && <WeekList monday={monday} onEdit={setPlanItem} />}
      {view === 'zones' && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Stunden je Woche nach Zone</h3>
          <ZoneWeeks weeks={w12} />
          <ZoneShare weeks={w12.slice(-4)} />
        </div>
      )}
      {view === 'season' && <Season />}
      {view === 'races' && <Races openActivity={openActivity} />}
      {view === 'workouts' && <Workouts />}
      {schedOpen && <ScheduleSheet onClose={() => setSchedOpen(false)} />}
      {reviewOpen && <WeekReviewSheet monday={monday} onClose={() => setReviewOpen(false)} />}
      {importOpen && <PlanImportSheet onClose={() => setImportOpen(false)} />}
      {planItem && <PlanEditor item={planItem} onClose={() => setPlanItem(null)} />}
    </>
  );
}

// Wochensumme halten: Eine Änderung an einer Einheit wird über lockere Einheiten (I1/I2) derselben Woche ausgeglichen.
// Gibt null zurück, wenn der Ausgleich nicht möglich ist.
export function balancePlan(plan, from, to, id, newMinutes) {
  const item = plan.find((p) => p.id === id);
  if (!item) return null;
  const target = Math.max(0, Math.round(newMinutes));
  const delta = target - (Number(item.minutes) || 0);
  const easy = plan.filter((p) => p.id !== id && !p.done && p.date >= from && p.date <= to && ['I1', 'I2'].includes(p.zone));
  const byLength = [...easy].sort((a, b) => (Number(b.minutes) || 0) - (Number(a.minutes) || 0));
  const next = plan.map((p) => ({ ...p }));
  const find = (pid) => next.find((p) => p.id === pid);
  const setMin = (pid, m) => { const x = find(pid); x.minutes = m; x.load = estimatePlanLoad(m, x.zone); };
  if (delta > 0) {
    let need = delta;
    for (const o of byLength) {
      const take = Math.min(need, Math.max(0, (Number(o.minutes) || 0) - 30));
      if (take > 0) { setMin(o.id, Number(o.minutes) - take); need -= take; }
      if (need <= 0) break;
    }
    if (need > 0) return null;
  } else if (delta < 0) {
    if (!byLength.length) return null;
    setMin(byLength[0].id, (Number(byLength[0].minutes) || 0) - delta);
  }
  return next.map((p) => (p.id === id ? { ...p, minutes: target, load: estimatePlanLoad(target, p.zone) } : p));
}

// Wochenziel bewusst ändern: Lockere Einheiten zuerst anpassen, sonst alle Einheiten gleichmäßig.
// Gibt null zurück, wenn es keine geplanten Einheiten gibt.
export function scaleWeek(plan, from, to, targetMin) {
  const inWeek = plan.filter((p) => p.date >= from && p.date <= to && !p.done);
  const total = inWeek.reduce((a, p) => a + (Number(p.minutes) || 0), 0);
  if (!inWeek.length || !total) return null;
  const target = Math.max(0, Math.round(targetMin));
  const factor = target / total;
  const easy = inWeek.filter((p) => ['I1', 'I2'].includes(p.zone));
  const easyTotal = easy.reduce((a, p) => a + (Number(p.minutes) || 0), 0);
  const scale = new Map();
  if (factor < 1 && easyTotal > 0 && (total - target) <= easyTotal - 30 * easy.length) {
    // Nur lockere Einheiten kürzen, harte bleiben.
    const cut = total - target, k = (easyTotal - cut) / easyTotal;
    for (const p of easy) scale.set(p.id, Math.max(30, Math.round((Number(p.minutes) || 0) * k)));
  } else {
    for (const p of inWeek) scale.set(p.id, Math.max(15, Math.round((Number(p.minutes) || 0) * factor)));
  }
  return plan.map((p) => (scale.has(p.id) ? { ...p, minutes: scale.get(p.id), load: estimatePlanLoad(scale.get(p.id), p.zone) } : p));
}

// Wochenliste: alle Einheiten der Woche untereinander. Verschieben, Dauer anpassen und streichen, mit Hinweis bei harten Tagen hintereinander.
const HARD_ZONES = ['I3', 'I4', 'I5'];
function WeekList({ monday, onEdit }) {
  const data = useData();
  const { plan, activities, settings } = data;
  // Aktuelles Lauf-Niveau (Rennen, schnelle Läufe) und Zieltempi für die Vorgaben – passt sich laufend an.
  const tctx = useMemo(() => targetContext(data, today(settings.timezone)), [data.races, data.activities, settings]);
  const sunday = addDays(monday, 6);
  const adjust0 = (settings.weekAdjust || {})[monday];
  const [tuning, setTuning] = useState(false);
  const [reason, setReason] = useState('');
  const [hours, setHours] = useState('');
  const suggest = { krank: 0.6, erschoepft: 0.8, alltag: 0.85, reise: 0.7, gut: 1.05 };
  const REASONS = [['krank', 'Krank'], ['erschoepft', 'Erholung schlecht'], ['alltag', 'Alltag / Beruf'], ['reise', 'Reise'], ['gut', 'Gut erholt, mehr Umfang']];
  // Wochensumme = alle geplanten Einheiten der Woche, auch schon erledigte (sonst sinkt „geplant“ mit jedem Haken).
  const plannedNow = plan.filter((p) => p.date >= monday && p.date <= sunday).reduce((a, p) => a + (Number(p.minutes) || 0), 0) / 60;
  const applyTarget = () => {
    const h = Number(String(hours).replace(',', '.'));
    if (!reason) return toast('Bitte einen Grund wählen');
    if (!(h > 0)) return toast('Wochenstunden eingeben');
    const next = scaleWeek(getData().plan, monday, sunday, h * 60);
    if (!next) return toast('Keine geplanten Einheiten in dieser Woche');
    update((d) => ({ ...d, plan: scaleWeek(d.plan, monday, sunday, h * 60) || next, settings: { ...d.settings, weekAdjust: { ...(d.settings.weekAdjust || {}), [monday]: { hours: h, reason, at: new Date().toISOString() } } } }));
    setTuning(false);
    toast(`Woche auf ${h} h gesetzt`);
  };
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const items = plan.filter((p) => p.date >= monday && p.date <= days[6]);
  const planned = items.reduce((a, p) => a + (Number(p.minutes) || 0), 0);
  const done = activities.filter((a) => a.date >= monday && a.date <= days[6]).reduce((a, x) => a + (x.durationS || 0) / 60, 0);
  const hardDays = new Set(items.filter((p) => HARD_ZONES.includes(p.zone) && !p.done).map((p) => p.date));
  const adjacentHard = days.slice(0, 6).filter((d, i) => hardDays.has(d) && hardDays.has(days[i + 1]));
  const change = (p, patch) => update((d) => ({ ...d, plan: d.plan.map((x) => (x.id === p.id ? { ...x, ...patch } : x)) }));
  // Die Wochensumme bleibt fix: Dauer- und Löschänderungen werden über lockere Einheiten derselben Woche ausgeglichen.
  // Nur diese Einheit ändert sich. Die Abweichung zum Wochenziel zeigt ein Hinweis, verteilt wird nur auf Wunsch.
  const adjust = (p, minutes, removeIt = false) => {
    const m = Math.max(0, Math.round(minutes));
    if (removeIt) return update((d) => ({ ...d, plan: d.plan.filter((x) => x.id !== p.id) }));
    change(p, { minutes: m, load: estimatePlanLoad(m, p.zone) });
  };
  const shift = (p, dm) => adjust(p, (Number(p.minutes) || 0) + dm);
  // Wochenziel (Soll) in den Einstellungen: automatisch auf die Einheiten verteilen, nur auf Wunsch.
  // In Wochen mit Plan der Trainerin ist ihr Plan das Ziel – kein eigenes Wochenziel daneben.
  const tpWeek = items.some((p) => p.source === 'trainingpeaks');
  const target = tpWeek ? null : settings.weekTargets?.[monday] ?? adjust0?.hours ?? null;
  const diffH = target == null ? null : Math.round((plannedNow - target) * 10) / 10;
  const distribute = () => {
    const next = scaleWeek(getData().plan, monday, sunday, target * 60);
    if (!next) return toast('Keine geplanten Einheiten in dieser Woche');
    update((d) => ({ ...d, plan: next }));
    toast('Stunden auf die Einheiten verteilt');
  };
  const setTarget = () => update((d) => ({ ...d, settings: { ...d.settings, weekTargets: { ...(d.settings.weekTargets || {}), [monday]: Math.round(plannedNow * 2) / 2 } } }));
  // Neue Einheit: die Minuten werden von lockeren Einheiten derselben Woche abgezogen, die Wochensumme bleibt.
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ date: monday, sport: 'run', minutes: 60, zone: 'I1' });
  const addItem = () => {
    const m = Math.max(0, Math.round(Number(form.minutes) || 0));
    if (!m || isRest(form.date)) return toast(isRest(form.date) ? 'Montag ist Ruhetag' : 'Minuten eingeben');
    const item = { id: uid(), date: form.date, sport: form.sport, minutes: m, zone: form.zone, title: '', description: '', load: estimatePlanLoad(m, form.zone), done: false, source: 'manual' };
    update((d) => ({ ...d, plan: [...d.plan, item] }));
    setAdding(false);
  };
  // Montag ist fester Ruhetag: keine Einheit darauf verschieben.
  const isRest = (d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 1;
  const moveDay = (p, dd) => {
    const to = addDays(p.date, dd);
    if (isRest(to)) return toast('Montag ist Ruhetag');
    change(p, { date: to });
  };
  const remove = (p) => { if (confirm('Einheit streichen? Die Minuten gehen auf eine lockere Einheit dieser Woche über.')) adjust(p, 0, true); };
  // Rad bei schlechtem Wetter tauschen (Laufen, Rollski, SkiErg, Rolle); lockere Laufeinheiten werden kürzer.
  const [swapFor, setSwapFor] = useState(null);
  const swap = (p, to) => { const n = swapPlanItem(p, to); change(p, n); setSwapFor(null); toast(`Getauscht: ${sportLabel(to)}, ${n.minutes} min`); };
  return (
    <>
      <div className="card">
        <b className="small">Diese Woche</b>
        <div className="stats" style={{ marginTop: 6 }}>
          <div><b>{fmtDuration(planned * 60)}</b><span>geplant</span></div>
          <div><b>{fmtDuration(done * 60)}</b><span>erledigt</span></div>
          <div><b>{hardDays.size}</b><span>harte Tage</span></div>
        </div>
        {!adding && <button className="secondary wide" style={{ marginTop: 8 }} onClick={() => setAdding(true)}><Plus size={16} />Einheit hinzufügen</button>}
        {adding && <div style={{ marginTop: 8 }}>
          <label>Tag</label>
          <select value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })}>{days.filter((d) => !isRest(d)).map((d) => <option key={d} value={d}>{fmtDate(d, { weekday: 'long', day: 'numeric', month: 'short' })}</option>)}</select>
          <div className="grid2">
            <div><label>Sportart</label><select value={form.sport} onChange={(e) => setForm({ ...form, sport: e.target.value })}>{SPORTS.filter((x) => x.id !== 'other').map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></div>
            <div><label>Minuten</label><input inputMode="numeric" value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} /></div>
          </div>
          <label>Zone</label>
          <select value={form.zone} onChange={(e) => setForm({ ...form, zone: e.target.value })}>{ZONES.map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}</select>
          <p className="muted small">Die Minuten gehen von lockeren Einheiten dieser Woche ab, damit die Wochenstunden fix bleiben.</p>
          <div className="row" style={{ gap: 6 }}><button className="primary" onClick={addItem}><Check size={16} />Hinzufügen</button><button className="ghost" onClick={() => setAdding(false)}>Abbrechen</button></div>
        </div>}
        {adjust0 && <p className="small" style={{ margin: '6px 0 0' }}>Angepasst auf {adjust0.hours} h · {REASONS.find((r) => r[0] === adjust0.reason)?.[1] || adjust0.reason}</p>}
        {!tuning && <button className="ghost wide" style={{ marginTop: 6 }} onClick={() => { setTuning(true); setReason(''); setHours(plannedNow ? (Math.round(plannedNow * 10) / 10).toString() : ''); }}>Woche bewusst anpassen</button>}
        {tuning && <div style={{ marginTop: 8 }}>
          <label>Warum?</label>
          <div className="chips">{REASONS.map(([id, label]) => <button key={id} className={`chip${reason === id ? ' on' : ''}`} onClick={() => { setReason(id); setHours((Math.round(plannedNow * (suggest[id] || 1) * 10) / 10).toString()); }}>{label}</button>)}</div>
          <label>Neue Wochenstunden (bisher {(Math.round(plannedNow * 10) / 10).toString().replace('.', ',')} h)</label>
          <input inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />
          <p className="muted small">Lockere Einheiten werden zuerst angepasst, harte Einheiten bleiben möglichst. Die neue Summe gilt dann wieder als fester Wert.</p>
          <div className="row" style={{ gap: 6 }}><button className="primary" onClick={applyTarget}><Check size={16} />Übernehmen</button><button className="ghost" onClick={() => setTuning(false)}>Abbrechen</button></div>
        </div>}
        {tpWeek && <p className="muted small" style={{ margin: '6px 0 0' }}>Wochenziel = Plan deiner Trainerin ({fmtDuration(planned * 60)}). Erledigt {fmtDuration(done * 60)}{done >= planned * 0.95 ? ' – Woche geschafft 💪' : `, noch ${fmtDuration(Math.max(0, planned - done) * 60)}`}.</p>}
        {target == null && !tpWeek && <div className="row" style={{ marginTop: 8 }}><button className="secondary wide" onClick={setTarget}>Aktuelle Summe als Wochenziel festlegen ({(Math.round(plannedNow * 10) / 10).toString().replace('.', ',')} h)</button></div>}
        {target != null && diffH !== 0 && <div className="notice" style={{ marginTop: 8 }}>
          Geplant {(Math.round(plannedNow * 10) / 10).toString().replace('.', ',')} h, Wochenziel {String(target).replace('.', ',')} h: {diffH > 0 ? `${String(diffH).replace('.', ',')} h mehr` : `${String(-diffH).replace('.', ',')} h weniger`}.
          <div className="row" style={{ gap: 6, marginTop: 6 }}><button className="secondary" onClick={distribute}>Stunden automatisch verteilen</button><button className="ghost" onClick={setTarget}>Ziel anpassen</button></div>
        </div>}
        {target != null && diffH === 0 && <p className="muted small" style={{ margin: '6px 0 0' }}>Geplant entspricht dem Wochenziel von {String(target).replace('.', ',')} h.</p>}
        {adjacentHard.length > 0 && <div className="notice" style={{ marginTop: 8 }}>Harte Einheiten an zwei Tagen hintereinander ({adjacentHard.length}×). Ein lockerer Tag dazwischen erholt besser.</div>}
      </div>
      {days.map((d) => {
        const list = items.filter((p) => p.date === d).sort((a, b) => (a.title || '').localeCompare(b.title || ''));
        return (
          <div key={d} style={{ marginTop: 10 }}>
            <b className="small">{fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short' })}</b>
            {isRest(d) && <span className="small muted" style={{ marginLeft: 6 }}>Ruhetag</span>}
            {!list.length && <p className="muted small" style={{ margin: '2px 0 0' }}>{isRest(d) ? 'Ruhe' : 'frei'}</p>}
            {list.map((p) => (
              <div key={p.id} className="item" style={{ flexDirection: 'column', alignItems: 'stretch', opacity: p.done ? 0.6 : 1 }}>
                <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                  <button className="grow" style={{ textAlign: 'left', background: 'none', border: 0, padding: 0, color: 'inherit' }} onClick={() => onEdit(p)}>
                    <b>{p.title || sportLabel(p.sport)}</b>
                    <p className="small muted" style={{ margin: 0 }}>{sportLabel(p.sport)} · {p.minutes} min · {p.zone}{p.done ? ' · erledigt' : ''}</p>
                    {!p.done && planTargets(p, settings, tctx) && <p className="small" style={{ margin: '2px 0 0' }}>Ziel: {planTargets(p, settings, tctx)}</p>}
                  </button>
                </div>
                {!p.done && <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                  <button className="ghost" onClick={() => moveDay(p, -1)} aria-label="Einen Tag früher">◀ Tag</button>
                  <button className="ghost" onClick={() => moveDay(p, 1)} aria-label="Einen Tag später">Tag ▶</button>
                  <button className="ghost" onClick={() => shift(p, -15)}>−15</button>
                  <button className="ghost" onClick={() => shift(p, 15)}>+15</button>
                  {p.sport === 'bike' && <button className="ghost" onClick={() => setSwapFor(swapFor === p.id ? null : p.id)}>Wetter: tauschen</button>}
                  <button className="ghost" onClick={() => remove(p)} aria-label="Löschen"><Trash2 size={15} /></button>
                </div>}
                {swapFor === p.id && <div className="chips" style={{ marginTop: 6 }}>{BIKE_SWAP.map(([to, label]) => <button key={to} className="chip" onClick={() => swap(p, to)}>{label}</button>)}</div>}
              </div>
            ))}
          </div>
        );
      })}
    </>
  );
}

// Anteil locker/Schwelle/hart der letzten 4 Wochen (Orientierung: ~80–90 % locker bei Langläufern).
function ZoneShare({ weeks: w }) {
  const z = { I1: 0, I2: 0, I3: 0, I4: 0, I5: 0 };
  for (const x of w) for (const k in z) z[k] += x.zones[k];
  const total = Object.values(z).reduce((a, b) => a + b, 0);
  if (!total) return <p className="muted small">Für die Zonenauswertung braucht es Pulsdaten und deinen Maximalpuls.</p>;
  const pct = (v) => Math.round((v / total) * 100);
  return <p className="muted small">Letzte 4 Wochen: locker (I1–I2) {pct(z.I1 + z.I2)} % · Schwelle (I3) {pct(z.I3)} % · hart (I4–I5) {pct(z.I4 + z.I5)} %. Weltklasse-Langläufer liegen meist bei 80–90 % locker.</p>;
}

const PLAN_ZONES = [['I1', 'I1 locker'], ['I2', 'I2 mittel'], ['I3', 'I3 Schwelle'], ['I4', 'I4 hart'], ['I5', 'I5 sehr hart'], ['Kraft', 'Kraft']];

// Geplante Einheit anlegen oder bearbeiten. Die Belastung fließt in die Formprognose ein.
function PlanEditor({ item, onClose }) {
  const { keySessions, workouts, settings } = useData();
  const isNew = !item.id;
  const [p, setP] = useState({ sport: 'rollerski_skate', minutes: 60, zone: 'I1', title: '', description: '', ...item });
  const [manualLoad, setManualLoad] = useState(!isNew && item.load !== estimatePlanLoad(item.minutes, item.zone));
  const load = manualLoad ? p.load : estimatePlanLoad(p.minutes, p.zone);
  const set = (k) => (e) => setP({ ...p, [k]: e.target.value });
  const save = () => {
    const next = { ...p, id: p.id || uid(), minutes: Number(p.minutes) || 0, load: Number(load) || 0, source: p.source || 'manual' };
    update((d) => ({ ...d, plan: [...d.plan.filter((x) => x.id !== next.id), next] }));
    toast('Geplant');
    onClose();
  };
  const remove = () => { update((d) => ({ ...d, plan: d.plan.filter((x) => x.id !== p.id) })); onClose(); };
  return (
    <Sheet title={isNew ? 'Einheit planen' : 'Geplante Einheit'} onClose={onClose}>
      <div className="grid2">
        <div><label>Datum</label><input type="date" value={p.date} onChange={set('date')} /></div>
        <div><label>Sportart</label><select value={p.sport} onChange={(e) => setP({ ...p, sport: e.target.value, zone: e.target.value === 'strength' ? 'Kraft' : p.zone === 'Kraft' ? 'I1' : p.zone })}>{SPORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
        <div><label>Minuten</label><input type="number" value={p.minutes} onChange={set('minutes')} /></div>
        <div><label>Hauptzone</label><select value={p.zone} onChange={set('zone')}>{PLAN_ZONES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      </div>
      <label>Titel</label><input value={p.title} onChange={set('title')} placeholder="z. B. Double Threshold AM: 5×6 min" />
      {keySessions.length > 0 && <><label>Key Session</label><select value={p.keySessionId || ''} onChange={(e) => { const k = keySessions.find((x) => x.id === e.target.value); setP({ ...p, keySessionId: e.target.value || null, ...(k && !p.title ? { title: k.name, sport: k.sport || p.sport } : {}) }); }}><option value="">–</option>{keySessions.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></>}
      {workouts.length > 0 && <><label>Workout aus Bibliothek</label><select value={p.workoutId || ''} onChange={(e) => { const w = workouts.find((x) => x.id === e.target.value); if (!w) return setP({ ...p, workoutId: null }); setManualLoad(true); setP({ ...p, workoutId: w.id, title: w.name, sport: w.sport, minutes: Math.round(durationOf(w) / 60), zone: mainZone(w), load: workoutLoad(w, settings), description: describe(w.steps) }); }}><option value="">–</option>{workouts.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></>}
      <label>Beschreibung</label><textarea value={p.description} onChange={set('description')} placeholder="Aufwärmen, Intervalle, Laktatziel …" />
      <label>Geschätzte Belastung</label>
      <div className="row">
        <input type="number" value={load} disabled={!manualLoad} onChange={(e) => setP({ ...p, load: e.target.value })} />
        <button className="ghost" style={{ flex: 'none' }} onClick={() => { setManualLoad(!manualLoad); setP({ ...p, load }); }}>{manualLoad ? 'automatisch' : 'selbst festlegen'}</button>
      </div>
      <p className="muted small">Automatisch: pro Stunde I1 ≈ 50, I2 ≈ 65, I3 ≈ 90, I4 ≈ 110, I5 ≈ 125, Kraft ≈ 45.</p>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" onClick={save}>Speichern</button>
        {!isNew && <button className="secondary" onClick={() => { update((d) => ({ ...d, plan: d.plan.map((x) => (x.id === p.id ? { ...x, done: true } : x)) })); onClose(); }}><Check size={17} />Erledigt</button>}
        {!isNew && <button className="danger" onClick={remove}><Trash2 size={17} />Löschen</button>}
      </div>
    </Sheet>
  );
}

// Intervalle aus dem Verlauf: Abschnitte deutlich über dem Schnitt der Einheit (Watt, sonst Tempo).
function IntervalList({ series, sport }) {
  if (!series) return null;
  const usePower = series.power?.some((p) => p > 0);
  const src = usePower ? series.power : series.speed?.some((v) => v > 0) ? series.speed : null;
  if (!src) return null;
  const list = detectIntervals(src);
  if (!list.length) return <p className="muted small">Keine Intervalle erkannt – die Einheit liegt gleichmäßig nahe am Schnitt.</p>;
  const fmt = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
  return (
    <div className="card" style={{ marginTop: 10 }}>
      <b className="small">Intervalle ({list.length})</b>
      {list.map((x, i) => (
        <div key={x.startS} className="row small" style={{ justifyContent: 'space-between', marginTop: 4 }}>
          <span>{i + 1}. · {fmt(x.durationS)} min</span>
          <span>{usePower ? `Ø ${x.avg} W` : `Ø ${fmt(1000 / x.avg)} min/km`}{series.hr?.length ? ` · Puls ${Math.round(series.hr.slice(x.startS, x.endS + 1).filter((h) => h > 0).reduce((a, b) => a + b, 0) / Math.max(1, series.hr.slice(x.startS, x.endS + 1).filter((h) => h > 0).length))}` : ''}</span>
        </div>
      ))}
      <p className="muted small" style={{ margin: '6px 0 0' }}>Erkannt als Abschnitte mindestens 12 % über dem Schnitt der Einheit.</p>
    </div>
  );
}

// Sportart → Technik im Rennen (für die Vorbelegung aus einer Einheit).
const raceTechnique = (sport) => (sport?.startsWith('xc_skate') ? 'Skating' : sport?.startsWith('xc_') ? 'Klassisch' : sport?.startsWith('rollerski') ? 'Rollski' : sport === 'run' ? 'Lauf' : sport === 'bike' ? 'Rad' : 'Sonstiges');

export function ActivitySheet({ activity, onClose }) {
  const { settings, keySessions, gear, races, activities } = useData();
  const [a, setA] = useState(activity);
  const [raceDraft, setRaceDraft] = useState(null);
  const linkedRace = races.find((r) => r.result?.activityId === activity.id);
  const markRace = () => setRaceDraft({
    id: uid(), date: activity.date, name: activity.title || 'Rennen', priority: 'C', technique: raceTechnique(activity.sport),
    distanceKm: activity.distanceM ? Math.round(activity.distanceM / 100) / 10 : '', goal: '', notes: '', report: {},
    result: { activityId: activity.id, timeS: activity.durationS || null },
  });
  const [series, setSeries] = useState(null);
  useEffect(() => { if (activity.hasSeries) getSeries(activity.id).then((x) => setSeries(cleanSeries(x))); }, [activity]);
  // Datum/Uhrzeit (und ohne Verlauf auch Dauer, Distanz, Ø Puls) lassen sich nachträglich ändern.
  const tz = settings.timezone || 'Europe/Berlin';
  const [when, setWhen] = useState(() => ({ date: activity.date, time: new Date(activity.start).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) }));
  const save = async () => {
    let next = { ...a };
    if (when.date !== activity.date || when.time !== new Date(activity.start).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })) {
      next.start = new Date(`${when.date}T${when.time}:00`).toISOString();
      next.date = localDate(next.start, tz);
    }
    // Titel geändert und weitere Einheiten heißen genauso (z. B. Concept2-Aufbau): alle umbenennen und als Regel merken.
    const same = activity.title && next.title !== activity.title ? getData().activities.filter((x) => x.id !== a.id && x.title === activity.title) : [];
    const renameAll = same.length > 0 && confirm(`${same.length} weitere Einheit(en) heißen „${activity.title}“. Alle in „${next.title}“ umbenennen und künftige Importe automatisch so nennen?`);
    if (!activity.hasSeries) next = { ...next, elapsedS: next.durationS, ...evaluate({ ...next, durationS: next.durationS }, settings) };
    else if (next.sport !== activity.sport) { const s5 = await getSeries(a.id); if (s5) next = reevaluate(next, settings, s5); } // Sportart bestimmt FTP und Watt-Belastung
    // RPE korrigiert und die Belastung kam aus der RPE: neu berechnen.
    if (next.rpe !== activity.rpe && next.loadSource === 'rpe' && next.rpe) next = { ...next, load: rpeLoad(next.durationS, next.rpe) };
    update((d) => ({
      ...d,
      settings: renameAll ? { ...d.settings, titleRules: { ...(d.settings.titleRules || {}), [activity.title]: next.title } } : d.settings,
      activities: d.activities.map((x) => (x.id === a.id ? next : renameAll && x.title === activity.title ? { ...x, title: next.title } : x)),
    }));
    toast(renameAll ? `${same.length + 1} Einheiten umbenannt` : 'Gespeichert');
    onClose();
  };
  const remove = async () => {
    if (!confirm('Einheit löschen? Sie verschwindet auch auf deinen anderen Geräten.')) return;
    await deleteActivities([a.id]);
    toast('Gelöscht');
    onClose();
  };
  // Zuschneiden auf den im Diagramm gewählten Bereich (Ziehen oder Regler).
  const [sel, setSel] = useState(null);
  const n = series?.hr?.length || series?.power?.length || 0;
  const partial = sel && n && (sel[0] > 0 || sel[1] < n - 1);
  const crop = async () => {
    const raw = await getLocalSeries(a.id) || await getSeries(a.id);
    if (!raw) return toast('Verlauf nicht gefunden');
    const mins = (x) => fmtDuration(x * 5);
    if (!confirm(`Auf ${mins(sel[0])}–${mins(sel[1] + 1)} h zuschneiden? Alles außerhalb wird entfernt (auf diesem Gerät rückgängig zu machen).`)) return;
    if (!a.original) await putSeries(`${a.id}:original`, raw);
    const { activity: next, series: cut } = cropActivity({ ...a, ...activity, title: a.title, notes: a.notes, rpe: a.rpe, lactate: a.lactate, sport: a.sport }, raw, sel[0], sel[1], settings);
    await putSeries(a.id, cut);
    await deleteRemoteSeries([a.id]).catch(() => {}); // neu hochladen
    update((d) => ({ ...d, activities: d.activities.map((x) => (x.id === a.id ? next : x)) }));
    toast(`Zugeschnitten · ${fmtDuration(next.durationS)} h`);
    onClose();
  };
  const uncrop = async () => {
    const orig = await getLocalSeries(`${a.id}:original`);
    if (!orig) return toast('Original nur auf dem Gerät gespeichert, auf dem zugeschnitten wurde');
    const back = { ...a.original, title: a.title, notes: a.notes, rpe: a.rpe, lactate: a.lactate, sport: a.sport, original: undefined };
    await putSeries(a.id, orig);
    await deleteRemoteSeries([a.id]).catch(() => {});
    update((d) => ({ ...d, activities: d.activities.map((x) => (x.id === a.id ? back : x)) }));
    toast('Original wiederhergestellt');
    onClose();
  };
  return (
    <Sheet title={a.title || sportLabel(a.sport)} onClose={onClose}>
      <p className="muted">{fmtDate(a.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {new Date(a.start).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} · Quelle: {a.source}</p>
      <div className="stats">
        <div><b>{fmtNum(a.load)}</b><span>Belastung ({{ power: 'Watt', hr: 'Puls', hr_avg: 'Ø Puls', rpe: 'RPE', polar: 'Polar', lucia: 'Zonen' }[a.loadSource] || '–'})</span></div>
        <div><b>{fmtDuration(a.durationS)}</b><span>Dauer</span></div>
        <div><b>{a.distanceM ? fmtNum(a.distanceM / 1000, 1) : '–'}</b><span>km</span></div>
        <div><b>{a.avgHr ?? '–'}/{a.maxHr ?? '–'}</b><span>Ø/max Puls</span></div>
        <div><b>{a.avgPower ?? '–'}{a.np ? `/${a.np}` : ''}</b><span>Ø W{a.np ? '/NP' : ''}</span></div>
        <div><b>{a.trimp ?? '–'}</b><span>TRIMP</span></div>
        {a.intensity != null && <div><b>{fmtNum(a.intensity, 2)}</b><span>IF</span></div>}
        {a.ef != null && <div><b>{fmtNum(a.ef, 2)}</b><span>EF (NP/Puls)</span></div>}
        {a.decoupling != null && <div><b style={{ color: a.decoupling > 5 ? 'var(--bad)' : 'var(--good)' }}>{fmtNum(a.decoupling, 1)} %</b><span>Entkopplung</span></div>}
        {a.kj != null && <div><b>{a.kj}</b><span>kJ</span></div>}
        {a.vi != null && <div><b>{fmtNum(a.vi, 2)}</b><span>VI</span></div>}
        {a.powerCurve?.[1200] && <div><b>{a.powerCurve[1200]}</b><span>beste 20 min W</span></div>}
        {a.pace != null && <div><b>{fmtPace(a.pace)}</b><span>Ø Pace {a.sport === 'bikeerg' ? '/1000 m' : '/500 m'}</span></div>}
        {a.spm != null && <div><b>{a.spm}</b><span>Ø Schläge/min</span></div>}
        {a.elapsedS && a.durationS && a.elapsedS - a.durationS > 120 && <div><b>{fmtDuration(a.elapsedS)}</b><span>Gesamt inkl. Pausen</span></div>}
      </div>
      {a.load == null && (() => { const at = athleteOf(settings, a.sport); const miss = [!at.hrMax && 'Maximalpuls', !at.hrRest && 'Ruhepuls', !at.lthr && 'Schwellenpuls', !at.ftp && 'FTP'].filter(Boolean); return <div className="notice">Für die Belastung fehlen: {miss.join(', ')}. Unter Mehr → Einstellungen → Athlet eintragen, dann rechnet die App alle Einheiten neu.</div>; })()}
      <ZoneBar zones={a.zones} />
      {series && <ActivityChart series={series} sport={a.sport} laps={a.laps?.length ? a.laps : a.autoLaps} onSelect={setSel} />}
      {series && <div className="row" style={{ marginTop: 6 }}>
        <button className="secondary" disabled={!partial} onClick={crop} title="Im Diagramm einen Bereich ziehen oder die Regler verschieben"><Scissors size={16} />{partial ? `Auf Auswahl zuschneiden (${fmtDuration(sel[0] * 5)}–${fmtDuration((sel[1] + 1) * 5)})` : 'Zuschneiden: Bereich im Diagramm wählen'}</button>
        {a.original && <button className="ghost" style={{ flex: 'none' }} onClick={uncrop}><Undo2 size={16} />Original</button>}
      </div>}
      <LapsCard laps={a.laps} autoLaps={a.autoLaps} estWatts={a.rollPowerLaps} grades={a.lapGrades} sport={a.sport} erg={['skierg', 'row'].includes(a.sport) ? 'erg' : a.sport === 'bikeerg' ? 'bike' : null} />
      <div className="grid2">
        <div><label>Datum</label><input type="date" value={when.date} onChange={(e) => setWhen({ ...when, date: e.target.value })} /></div>
        <div><label>Uhrzeit</label><input type="time" value={when.time} onChange={(e) => setWhen({ ...when, time: e.target.value })} /></div>
        {!activity.hasSeries && <>
          <div><label>Dauer (Minuten)</label><input type="number" value={Math.round((a.durationS || 0) / 60)} onChange={(e) => setA({ ...a, durationS: (Number(e.target.value) || 0) * 60 })} /></div>
          <div><label>Distanz (km)</label><input inputMode="decimal" value={a.distanceM ? String(Math.round(a.distanceM / 100) / 10).replace('.', ',') : ''} onChange={(e) => setA({ ...a, distanceM: e.target.value ? Number(e.target.value.replace(',', '.')) * 1000 : null })} /></div>
          <div><label>Ø Puls</label><input type="number" value={a.avgHr ?? ''} onChange={(e) => setA({ ...a, avgHr: e.target.value ? Number(e.target.value) : null })} /></div>
          {a.sport !== 'strength' && <div><label>Hauptzone</label><select value={a.zone || ''} onChange={(e) => setA({ ...a, zone: e.target.value || null })}><option value="">–</option>{ZONES.map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}</select></div>}
        </>}
        <div><label>Titel</label><input value={a.title} onChange={(e) => setA({ ...a, title: e.target.value })} placeholder="z. B. 5×6 min Schwelle" /></div>
        <div><label>Sportart</label><select value={a.sport} onChange={(e) => setA({ ...a, sport: e.target.value })}>{SPORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
        <div><label>RPE (1–10)</label><input type="number" min="1" max="10" step="0.5" value={a.rpe ?? ''} onChange={(e) => setA({ ...a, rpe: e.target.value ? Number(e.target.value) : null, rpeSkip: false })} /></div>
        <div><label>Laktat (mmol/l)</label><input value={a.lactate} onChange={(e) => setA({ ...a, lactate: e.target.value })} placeholder="z. B. 2,1 / 2,4 / 2,8" /></div>
      </div>
      <label>Gefühl</label>
      <div className="chips">{[['strong', '💪 Stark'], ['normal', '🙂 Normal'], ['weak', '😮‍💨 Schwach']].map(([k, l]) => <button key={k} className={`chip${a.feel === k ? ' on' : ''}`} onClick={() => setA({ ...a, feel: a.feel === k ? null : k })}>{l}</button>)}</div>
      {gear.some((g) => !g.retired) && <><label>Material {a.gearIds ? '' : '(automatisch nach Sportart)'}</label><div className="chips">{gear.filter((g) => !g.retired).map((g) => { const on = a.gearIds ? a.gearIds.includes(g.id) : (g.defaultSports || []).includes(a.sport); return <button key={g.id} className={`chip${on ? ' on' : ''}`} onClick={() => { const cur = a.gearIds || gear.filter((x) => (x.defaultSports || []).includes(a.sport)).map((x) => x.id); setA({ ...a, gearIds: on ? cur.filter((x) => x !== g.id) : [...cur, g.id] }); }}>{g.name}</button>; })}</div></>}
      {keySessions.length > 0 && <><label>Key Session</label><select value={a.keySessionId || ''} onChange={(e) => setA({ ...a, keySessionId: e.target.value || null })}><option value="">automatisch (über Stichwörter)</option>{keySessions.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></>}
      {!(a.laps?.length) && <IntervalList series={series} sport={a.sport} />}
      {a.laps?.length > 0 && <div className="card" style={{ marginTop: 10 }}>
        <b className="small">Puls je Runde</b>
        <p className="muted small" style={{ margin: '4px 0 6px' }}>Trage hier die Werte vom Gerät ein (z. B. PM5), wenn sie von den gespeicherten abweichen. Die Auswertung nutzt dann deine Eingabe.</p>
        {a.laps.map((l, i) => (
          <div key={i} className="row small" style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
            <span>Runde {l.n ?? i + 1}{l.durationS ? ` · ${Math.floor(l.durationS / 60)}:${String(Math.round(l.durationS % 60)).padStart(2, '0')}` : ''}</span>
            <input inputMode="numeric" style={{ width: 90 }} value={l.avgHr ?? ''} onChange={(e) => setA({ ...a, laps: a.laps.map((x, k) => (k === i ? { ...x, avgHr: e.target.value ? Number(e.target.value) : null, avgHrManual: true } : x)) })} />
          </div>
        ))}
      </div>}
      <label>Notiz</label><textarea value={a.notes} onChange={(e) => setA({ ...a, notes: e.target.value })} />
      {linkedRace ? <p className="small muted">Rennen: {linkedRace.name} (Kalender → Rennen)</p> : <button className="secondary wide" style={{ marginTop: 10 }} onClick={markRace}><Trophy size={16} />Als Rennen markieren</button>}
      {raceDraft && <RaceEditor race={raceDraft} activities={activities} onClose={() => setRaceDraft(null)} openActivity={() => {}} t={today(settings.timezone)} />}
      <div className="row" style={{ marginTop: 12 }}>
        <button className="primary" onClick={save}>Speichern</button>
        {activity.source === 'polar' && !activity.hasSeries && <div className="notice small">Diese Einheit hat keinen Pulsverlauf – wahrscheinlich war die Detaildatei bei Polar beim Abgleich nicht abrufbar. <button className="secondary" style={{ marginTop: 6 }} onClick={async () => { try { await reloadPolarActivity(activity); toast('Pulsverlauf von Polar geladen'); onClose(); } catch (e) { toast(e.message); } }}>Von Polar neu laden</button></div>}
        <button className="danger" onClick={remove}><Trash2 size={17} />Löschen</button>
      </div>
    </Sheet>
  );
}

export function AddSheet({ onClose }) {
  const { settings } = useData();
  const t = today(settings.timezone);
  const [mode, setMode] = useState('manual');
  const [f, setF] = useState({ sport: 'xc_skate', date: t, time: '09:00', minutes: 60, rpe: 4, zone: 'I1', title: '', lactate: '', notes: '', distanceKm: '', avgHr: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const saveManual = () => {
    const start = new Date(`${f.date}T${f.time}:00`).toISOString();
    const raw = { source: 'manual', start, sport: f.sport, durationS: Number(f.minutes) * 60, elapsedS: Number(f.minutes) * 60, rpe: Number(f.rpe) || null, zone: f.sport === 'strength' ? null : f.zone, title: f.title, lactate: f.lactate, notes: f.notes, distanceM: f.distanceKm ? Number(String(f.distanceKm).replace(',', '.')) * 1000 : null, avgHr: f.avgHr ? Number(f.avgHr) : null };
    const { activity } = buildActivity(raw, settings, { id: uid() });
    update((d) => ({ ...d, activities: [...d.activities, activity] }));
    toast(`Gespeichert · Belastung ${fmtNum(activity.load)}`);
    onClose();
  };
  const upload = async (e) => {
    setBusy(true);
    const r = await importFiles([...e.target.files]);
    setBusy(false);
    toast(`${r.added} importiert, ${r.dup} schon vorhanden, ${r.failed} fehlerhaft`);
    if (r.added) onClose();
  };
  return (
    <Sheet title="Einheit hinzufügen" onClose={onClose}>
      <Seg value={mode} onChange={setMode} options={[['manual', 'Eintragen'], ['fit', 'Datei importieren']]} />
      {mode === 'manual' ? (
        <>
          <label>Sportart</label>
          <select value={f.sport} onChange={set('sport')}>{SPORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
          <div className="grid3">
            <div><label>Datum</label><input type="date" value={f.date} onChange={set('date')} /></div>
            <div><label>Uhrzeit</label><input type="time" value={f.time} onChange={set('time')} /></div>
            <div><label>Minuten</label><input type="number" value={f.minutes} onChange={set('minutes')} /></div>
          </div>
          <div className="grid3">
            <div><label>RPE (1–10)</label><input type="number" min="1" max="10" step="0.5" value={f.rpe} onChange={set('rpe')} /></div>
            {f.sport !== 'strength' && <div><label>Hauptzone</label><select value={f.zone} onChange={set('zone')}>{ZONES.map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}</select></div>}
            <div><label>Ø Puls</label><input type="number" value={f.avgHr} onChange={set('avgHr')} placeholder="optional" /></div>
          </div>
          <div className="grid2">
            <div><label>Titel</label><input value={f.title} onChange={set('title')} placeholder="z. B. Double Threshold 1" /></div>
            <div><label>Distanz (km)</label><input value={f.distanceKm} onChange={set('distanceKm')} placeholder="optional" /></div>
          </div>
          <label>Laktat (mmol/l)</label><input value={f.lactate} onChange={set('lactate')} placeholder="optional, z. B. 2,0 / 2,3 / 2,6" />
          <label>Notiz</label><textarea value={f.notes} onChange={set('notes')} />
          <p className="muted small">Krafttraining mit Übungen und Gewichten trägst du im Tab „Kraft“ ein.</p>
          <button className="primary wide" onClick={saveManual}>Speichern</button>
        </>
      ) : (
        <>
          <p className="muted">FIT, TCX, GPX, Polar-CSV, Polar-Konto-Export (JSON) oder ein ZIP mit solchen Dateien – z. B. aus Polar Flow, Garmin, Wahoo oder Suunto.</p>
          <label className="primary wide" style={{ cursor: 'pointer' }}><Upload size={18} />{busy ? 'Importiere …' : 'Dateien wählen'}<input type="file" accept=".fit,.tcx,.gpx,.csv,.json,.zip" multiple hidden onChange={upload} /></label>
        </>
      )}
    </Sheet>
  );
}

// Werkzeuge für Einheiten mit Sportart „Sonstiges“: automatisch erkennen oder alle sichtbaren auf eine Sportart setzen.
// Sonstiges nach Gruppen (Quelle + Titel): eine Gruppe auf einmal zuordnen – bei vielen Einheiten schneller als einzeln.
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
function OtherGroups({ list }) {
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState({});
  const groups = useMemo(() => {
    const m = new Map();
    for (const a of list) {
      const title = (a.title || '').trim() || '(ohne Titel)';
      const source = a.source || 'manuell';
      const key = `${source}|${title}`;
      if (!m.has(key)) m.set(key, { key, source, title, items: [] });
      m.get(key).items.push(a);
    }
    return [...m.values()].map((g) => {
      const kmh = g.items.map((a) => (a.distanceM && a.durationS ? (a.distanceM / a.durationS) * 3.6 : null)).filter((v) => v > 0);
      const hr = g.items.map((a) => a.avgHr).filter(Boolean);
      return { ...g, n: g.items.length, kmh: median(kmh), hr: median(hr) };
    }).sort((a, b) => b.n - a.n);
  }, [list]);
  const apply = async (g) => {
    const to = pick[g.key];
    if (!to) return;
    setBusy(true);
    const polarIds = [...new Set(g.items.map((a) => a.polarSportId))];
    if (polarIds.length === 1 && polarIds[0] != null) {
      // Polar-Sportnummer: als Regel speichern, gilt für alle Einheiten mit dieser Nummer und für künftige Importe.
      toast(`Polar-Sportnummer ${polarIds[0]} → ${sportLabel(to)} gespeichert`);
      await mapPolarSport(polarIds[0], to);
    } else {
      const ids = new Set(g.items.map((a) => a.id));
      update((d) => ({ ...d, activities: d.activities.map((a) => (ids.has(a.id) ? { ...a, sport: to } : a)) }));
      toast(`${g.n} Einheiten auf ${sportLabel(to)} gesetzt. Belastung wird neu berechnet …`);
      await recomputeAll();
    }
    setBusy(false);
  };
  return (
    <div className="card">
      <b className="small">Sonstiges nach Gruppen</b>
      <p className="muted small">Gleicher Titel und gleiche Quelle – Tempo und Puls (Median) helfen bei der Zuordnung: Rollski ca. 10–16 km/h, Rad meist über 20 km/h.</p>
      {groups.slice(0, 60).map((g) => (
        <div key={g.key} className="row" style={{ flexWrap: 'nowrap', alignItems: 'center', gap: 6, marginTop: 6 }}>
          <div className="grow small" style={{ minWidth: 0 }}>
            <b>{g.n}× {g.title}</b>
            <div className="muted">{g.source}{g.kmh ? ` · Ø ${String(Math.round(g.kmh * 10) / 10).replace('.', ',')} km/h` : ''}{g.hr ? ` · Puls ${Math.round(g.hr)}` : ''}</div>
          </div>
          <select value={pick[g.key] || ''} onChange={(e) => setPick({ ...pick, [g.key]: e.target.value })} style={{ flex: 'none', width: 130 }}>
            <option value="">–</option>
            {SPORTS.filter((x) => x.id !== 'other').map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
          <button className="secondary" style={{ flex: 'none' }} disabled={busy || !pick[g.key]} onClick={() => apply(g)}>Setzen</button>
        </div>
      ))}
      {groups.length > 60 && <p className="muted small">Weitere {groups.length - 60} Gruppen – nach dem Setzen der ersten rücken sie nach oben.</p>}
    </div>
  );
}

function OtherTools({ list }) {
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState('');
  const recognizable = list.map((a) => ({ a, to: guessSport(a) })).filter((x) => x.to !== 'other');
  const apply = async (pairs, label) => {
    if (!pairs.length) return toast('Nichts zu ändern');
    setBusy(true);
    const map = new Map(pairs.map((x) => [x.a.id, x.to]));
    update((d) => ({ ...d, activities: d.activities.map((a) => (map.has(a.id) ? { ...a, sport: map.get(a.id) } : a)) }));
    toast(`${pairs.length} Einheiten ${label}. Belastung wird neu berechnet …`);
    await recomputeAll();
    setBusy(false);
  };
  // Liste aller „Sonstiges“-Einheiten als JSON zum Durchsehen (ohne Kurven und Verläufe).
  const exportList = () => {
    const rows = list.map((a) => ({ id: a.id, date: a.date, start: a.start, title: a.title || '', source: a.source, importFormat: a.importFormat || null, polarSportId: a.polarSportId ?? null, durationMin: Math.round((a.durationS || 0) / 60), distanceKm: a.distanceM ? Math.round(a.distanceM / 100) / 10 : null, avgHr: a.avgHr ?? null, notes: a.notes || '' }));
    const blob = new Blob([JSON.stringify(rows, null, 1)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `sonstiges-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
  };
  const removeAll = async () => {
    if (!list.length) return;
    if (!confirm(`${list.length} Sonstiges-Einheiten löschen? Notizen, RPE und Laktat dieser Einheiten gehen verloren. Das gilt auch für Supabase und andere Geräte.`)) return;
    setBusy(true);
    try { toast(`${await deleteActivities(list.map((a) => a.id))} Einheiten gelöscht`); } catch (e) { toast(e.message); }
    setBusy(false);
  };
  return (
    <div className="card">
      <b className="small">Sonstiges zuordnen</b>
      <p className="muted small">{recognizable.length} von {list.length} lassen sich aus Titel oder Notiz erkennen.</p>
      <button className="secondary wide" disabled={busy || !recognizable.length} onClick={() => apply(recognizable, 'erkannt und umgestellt')}><Wand2 size={16} />Aus Titel erkennen ({recognizable.length})</button>
      <button className="secondary wide" style={{ marginTop: 8 }} disabled={!list.length} onClick={() => askTempoGroups(list)}><Wand2 size={16} />Nach Tempo und Jahreszeit fragen</button>
      <button className="secondary wide" style={{ marginTop: 8 }} disabled={!list.length} onClick={exportList}><Download size={16} />Liste als JSON ({list.length})</button>
      <button className="ghost wide" style={{ marginTop: 8, color: '#ffc9bf' }} disabled={busy || !list.length} onClick={removeAll}><Trash2 size={16} />Alle {list.length} Sonstiges löschen</button>
      <label style={{ marginTop: 10 }}>Oder alle {list.length} sichtbaren auf eine Sportart setzen</label>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <select value={target} onChange={(e) => setTarget(e.target.value)}><option value="">–</option>{SPORTS.filter((x) => x.id !== 'other').map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
        <button className="secondary" style={{ flex: 'none' }} disabled={busy || !target || !list.length} onClick={() => apply(list.map((a) => ({ a, to: target })), `auf ${sportLabel(target)} gesetzt`)}>Setzen</button>
      </div>
    </div>
  );
}

const COMP_COLOR = { good: 'var(--good)', ok: '#d4a72c', off: 'var(--bad)' };
const FEEL_ICON = { strong: "💪", normal: "🙂", weak: "😮‍💨" };

// Summe je Sportart: Ist/Soll-Balken, Distanz, Höhenmeter, Arbeit (kJ), Gefühl.
function SportWeek({ rows }) {
  if (!rows.length) return null;
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>Summe je Sportart</h3>
      {rows.map((r) => {
        const pct = r.planMin ? Math.min(150, Math.round((r.doneMin / r.planMin) * 100)) : null;
        const tone = pct == null ? "var(--accent)" : pct >= 80 && pct <= 120 ? "var(--good)" : pct >= 50 && pct <= 150 ? "var(--warn)" : "var(--bad)";
        const extra = [r.km >= 0.5 && `${fmtNum(r.km, r.km < 20 ? 1 : 0)} km`, r.ascent >= 50 && `${fmtNum(r.ascent)} hm`, r.kj >= 50 && `${fmtNum(r.kj)} kJ`,
          ...Object.entries(r.feel).filter(([, n]) => n).map(([k, n]) => `${FEEL_ICON[k]}${n > 1 ? "×" + n : ""}`)].filter(Boolean).join(" · ");
        return (
          <div key={r.group} style={{ margin: "10px 0" }}>
            <div className="row" style={{ flexWrap: "nowrap", gap: 8 }}>
              <span className="tile tile-neutral" style={{ width: 40, height: 40, borderRadius: 12 }}><SportIcon sport={r.sport} size={22} /></span>
              <b className="grow">{r.group === "ski" ? "Langlauf / Ski" : sportLabel(r.sport)}</b>
              <span className="num" style={{ flex: "none", whiteSpace: "nowrap" }}>{fmtMin(r.doneMin) || "0"}<small className="muted">{r.planMin ? ` / ${fmtMin(r.planMin)}` : ""}</small></span>
            </div>
            {r.planMin > 0 && <div style={{ height: 6, borderRadius: 4, background: "var(--line)", marginTop: 6, overflow: "hidden" }}><div style={{ width: `${Math.min(100, pct)}%`, height: "100%", background: tone }} /></div>}
            {extra && <div className="small muted" style={{ marginTop: 4 }}>{extra}</div>}
          </div>
        );
      })}
      <p className="muted small" style={{ marginBottom: 0 }}>Balken = erledigt im Verhältnis zum Plan: grün 80–120 %, gelb deutlich darunter oder darüber, rot stark abweichend.</p>
    </div>
  );
}

// Plan-Übersicht: Wochenkarten (letzte Woche bis 8 Wochen voraus) mit Fortschritt je Einheit, Summen und Einheitenliste.
const isoWeek = (d) => { const x = new Date(`${d}T12:00:00Z`); const day = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - day + 3); const first = new Date(Date.UTC(x.getUTCFullYear(), 0, 4)); return 1 + Math.round(((x - first) / 864e5 - 3 + ((first.getUTCDay() + 6) % 7)) / 7); };
function PlanWeeks({ t, onPlan, onActivity }) {
  const { plan, activities, settings } = useData();
  const start = settings.season?.wizard?.start;
  const weeksList = Array.from({ length: 10 }, (_, i) => addDays(mondayOf(t), (i - 1) * 7));
  const cards = weeksList.map((mon) => {
    const sun = addDays(mon, 6);
    const items = plan.filter((p) => p.date >= mon && p.date <= sun).sort((a, b) => a.date.localeCompare(b.date));
    const acts = activities.filter((a) => a.date >= mon && a.date <= sun);
    const matched = new Set();
    const rows = items.map((p) => { const a = p.date <= t ? acts.find((x) => !matched.has(x.id) && matchPlan(p, [x])) : null; if (a) matched.add(a.id); return { p, a }; });
    for (const a of acts) if (!matched.has(a.id)) rows.push({ a });
    rows.sort((x, y) => (x.p?.date || x.a.date).localeCompare(y.p?.date || y.a.date));
    const segs = items.map((p) => (p.done || rows.find((r) => r.p === p)?.a ? 'done' : p.date < t ? 'miss' : ''));
    const planMin = items.reduce((x, p) => x + (Number(p.minutes) || 0), 0);
    const doneMin = acts.reduce((x, a) => x + (a.durationS || 0) / 60, 0);
    const km = acts.reduce((x, a) => x + (a.distanceM || 0) / 1000, 0);
    const n = start && mon >= mondayOf(start) ? Math.floor((Date.parse(mon) - Date.parse(mondayOf(start))) / (7 * 864e5)) + 1 : null;
    return { mon, sun, rows, segs, planMin, doneMin, km, n, items };
  }).filter((c) => c.rows.length);
  if (!cards.length) return <div className="empty"><p>Noch nichts geplant. Erstelle mit dem Saisonplan-Assistenten (Reiter „Saison“) oder dem KI-Coach einen Plan.</p></div>;
  const fmtD = (d, o) => new Date(`${d}T12:00:00`).toLocaleDateString('de-DE', o);
  return (
    <>
      {cards.map((c) => (
        <div key={c.mon} className={`wcard${c.mon === mondayOf(t) ? ' current' : ''}`}>
          <div className="wdates">{fmtD(c.mon, { day: 'numeric', month: 'long' })} – {fmtD(c.sun, { day: 'numeric', month: 'long' })}</div>
          <div className="wtitle">{c.n ? `Woche ${c.n}` : `KW ${isoWeek(c.mon)}`}</div>
          {c.segs.length > 0 && <div className="wsegs">{c.segs.map((k, i) => <i key={i} className={k} />)}</div>}
          <div className="wsum"><span>Einheiten: <b>{c.items.length || c.rows.length}</b></span><span>{c.doneMin > 0 ? <>Ist <b>{fmtMin(c.doneMin)}</b>{c.planMin ? <> / {fmtMin(c.planMin)}</> : null}</> : <>Geplant <b>{fmtMin(c.planMin)}</b></>}{c.km >= 1 ? <> · <b>{fmtNum(c.km, 0)} km</b></> : null}</span></div>
          {Array.from({ length: 7 }, (_, k) => addDays(c.mon, k)).map((d) => {
            // Ein Block pro Tag: Wochentag einmal links, alle Einheiten des Tages darunter; leere Tage = Ruhetag.
            const dayRows = c.rows.filter((r) => (r.p?.date || r.a.date) === d);
            const dayMin = dayRows.reduce((x, { p, a }) => x + (a ? (a.durationS || 0) / 60 : Number(p.minutes) || 0), 0);
            return (
              <div key={d} className={`wday${d === t ? ' today' : ''}${dayRows.length ? '' : ' rest'}`}>
                <span className="wd">{fmtD(d, { weekday: 'short' }).replace('.', '')}<small>{Number(d.slice(8))}.</small>{dayRows.length > 1 && <em>{fmtMin(dayMin)}</em>}</span>
                <div className="witems">
                  {!dayRows.length && <div className="wrow restrow"><span className="tile tile-neutral" style={{ width: 34, height: 34, borderRadius: 10 }}><SportIcon sport="rest" size={18} /></span><span className="grow">Ruhetag</span></div>}
                  {dayRows.map(({ p, a }, i) => {
                    const item = p || { ...a, zone: actZone(a) };
                    const done = !!a || p?.done;
                    return (
                      <button key={(p?.id || a.id) + i} className={`wrow${done ? ' done' : ''}`} onClick={() => (a ? onActivity(a) : onPlan(p))}>
                        <SessionTile item={item} size={34} />
                        <span className="grow">{(p?.title || a?.title || sportLabel(item.sport)).replace(/ \((vor|nach)mittags\)$/, '')}</span>
                        <span className="wm">{a ? (a.distanceM >= 1000 && ['run', 'hike'].includes(a.sport) ? `${fmtNum(a.distanceM / 1000, 1)} km` : fmtMin(a.durationS / 60)) : fmtMin(p.minutes)}</span>
                        {done ? <Check size={16} className="chev" /> : <ChevronRight size={18} className="chev" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}

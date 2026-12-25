# Design-Leitfaden

Ruhig, hochwertig, sportlich: helle Flächen, weiße Karten mit weichem Schatten, kräftige Typografie, schwarze Pillen-Knöpfe und farbige Verlaufskacheln mit schlichten Linien-Symbolen. Inspiriert von modernen Lauf-Apps, aber eigenständig.

## 1. Grundprinzipien

- **Wenig Rahmen, viel Fläche:** Karten ohne Rand, nur weicher Schatten auf hellgrauem Hintergrund.
- **Eine starke Akzentfarbe: Schwarz.** Hauptknöpfe, gewählter Umschalter, gewählter Tag und „heute“-Markierung sind schwarz (im Dunkelmodus hell).
- **Farbe nur für Bedeutung:** Verlaufskacheln zeigen die Art der Einheit, Grün/Rot zeigen Erledigt/Verpasst. Sonst neutral.
- **Kräftige Überschriften** (800, enger Buchstabenabstand), ruhiger Fließtext, graue Nebeninfos.
- **Rund:** große Radien (22 px Karten, 16 px innere Flächen, 999 px Knöpfe/Umschalter).
- **Klarer Rhythmus:** Liste = Kachel links, Titel Mitte, Wert rechts, Pfeil/Haken ganz rechts.

## 2. Farben und Werte (Design-Tokens)

```css
:root {
  /* Flächen und Text */
  --bg: #f2f4f7;        /* Seitenhintergrund */
  --card: #ffffff;      /* Karten */
  --soft: #edf2f4;      /* innere Flächen, neutrale Kacheln, leere Fortschrittsbalken */
  --line: #e6eaef;      /* feine Linien */
  --ink: #0f1a22;       /* Text, fast schwarz */
  --muted: #6a7682;     /* Nebentext */
  --accent: #0f6d7e;    /* sparsamer Zweitakzent (Links, „diese Woche“) */
  /* Pillen (Hauptknopf, Auswahl) */
  --pill: #0f1a22; --pill-ink: #ffffff;
  /* Status */
  --good: #23613f; --goodbg: #dcf3e3; --warn: #6f5300; --warnbg: #fff2cc; --bad: #8a2c20; --badbg: #fde3df;
  /* Form */
  --r: 22px; --r-sm: 12px;
  --shadow-sm: 0 1px 2px rgba(15, 46, 59, .05);
  --shadow: 0 1px 2px rgba(16, 24, 40, .04), 0 8px 24px rgba(16, 24, 40, .06);
  --shadow-lg: 0 10px 34px rgba(15, 46, 59, .16);
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, "Segoe UI", Roboto, sans-serif;
  -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0b1116; --card: #141c23; --soft: #16303b; --line: #222d36;
    --ink: #eef2f5; --muted: #8e9aa5; --accent: #5cc3d4;
    --pill: #f2f5f7; --pill-ink: #0b1116;
  }
}
```

## 3. Typografie

| Element | Größe | Gewicht | Buchstabenabstand |
|---|---|---|---|
| Seitentitel (h1) | 30 px | 800 | −1 px |
| Abschnitt (h2) | 19 px | 800 | −0,5 px |
| Kartentitel („Woche 5“) | 26 px | 800 | −0,8 px |
| Listentitel | 15–16 px | 600 | −0,2 px |
| Nebentext | 13–14 px | 500–600 | normal, Farbe `--muted` |
| Kleine Labels (Wochentage, Überzeilen) | 11 px | 700 | +0,6 px, GROSSBUCHSTABEN |

Über dem Seitentitel steht eine kleine Überzeile in Akzentfarbe (z. B. „PLANUNG · EINHEITEN · SAISON“).

## 4. Komponenten

### Karte
```css
.card { background: var(--card); border: 0; border-radius: var(--r); padding: 18px; margin: 12px 0; box-shadow: var(--shadow) }
```

### Knöpfe
```css
.primary   { background: var(--pill); color: var(--pill-ink); border: 0; border-radius: 999px; padding: 13px 18px; font-weight: 700; box-shadow: 0 6px 18px rgba(15,26,34,.18) }
.secondary { background: var(--soft); color: var(--ink); border: 0; border-radius: 999px; padding: 13px 18px; font-weight: 700 }
.ghost     { background: none; border: 0; color: var(--muted) }
button:active { transform: scale(.97) }
```
Hauptaktion oben rechts im Seitenkopf als schwarze Pille mit Plus-Symbol („+ Einheit“).

### Umschalter (Segmente)
Weiße Pille, gewählter Eintrag als schwarze Pille.
```css
.seg { display: flex; gap: 2px; padding: 4px; background: var(--card); border-radius: 999px; box-shadow: var(--shadow-sm) }
.seg button { flex: 1; border: 0; background: none; border-radius: 999px; padding: 9px 10px; color: var(--muted); font-weight: 600 }
.seg button.on { background: var(--pill); color: var(--pill-ink); box-shadow: 0 3px 10px rgba(15,26,34,.16) }
```

### Kopfzeile und Navigation
- **Kopf:** hell, leicht durchsichtig mit Unschärfe (`rgba(242,244,247,.86)` + `backdrop-filter: blur(14px)`), Logo als schwarzes Quadrat (34 px, Radius 10) mit hellgrünem Symbol (`#c7f36b`), daneben App-Name fett und darunter eine kleine graue Zeile in Großbuchstaben.
- **Untere Navigation:** Glas-Leiste bündig am unteren Rand (oben abgerundet, Radius 22), mit `padding-bottom: env(safe-area-inset-bottom)` für den Home-Balken; aktiver Eintrag mit `--soft`-Hintergrund und Textfarbe `--ink`.
- **App-Rahmen:** `html, body { overflow: hidden }`, `#root { position: fixed; top: 0; left: 0; right: 0; height: 100dvh; display: flex; flex-direction: column }`, nur `main` scrollt (`overflow-y: auto`), Navigation `position: absolute; bottom: 0`. So rutscht auf dem iPhone (Web-App vom Home-Bildschirm) nichts mit.

### Farbige Kacheln (Art der Einheit)
Quadrat mit abgerundeten Ecken (Radius ≈ 30 % der Größe), Verlauf 140°, weißes Linien-Symbol (≈ 55 % der Größe).

```css
.tile { display: inline-grid; place-items: center; color: #fff; box-shadow: inset 0 1px 0 rgba(255,255,255,.25), 0 2px 6px rgba(16,24,40,.12) }
.tile-easy     { background: linear-gradient(140deg, #8fd14f, #c9d94b) } /* locker */
.tile-steady   { background: linear-gradient(140deg, #2bb3a3, #8fd14f) } /* zügig */
.tile-tempo    { background: linear-gradient(140deg, #e9a23b, #f2cf4a) } /* Schwelle/Tempo */
.tile-interval { background: linear-gradient(140deg, #d9472e, #ec8a3b) } /* Intervalle */
.tile-max      { background: linear-gradient(140deg, #b3245a, #e0463c) } /* sehr hart */
.tile-long     { background: linear-gradient(140deg, #6d3fc4, #a06ee8) } /* lang */
.tile-strength { background: linear-gradient(140deg, #2f4f7f, #5f86c4) } /* Kraft */
.tile-race     { background: linear-gradient(140deg, #111a22, #3a4652) } /* Rennen */
.tile-neutral  { background: var(--soft); color: var(--ink); box-shadow: none } /* Ruhetag, Übersichten */
```
Größen: 44 px in Karten, 34 px in Listen, 30 px im kompakten Kalender.

### Symbole
Eigene Linien-Symbole statt Emojis: 24×24-Raster, `stroke="currentColor"`, Strichstärke 1,9 (unter 34 px: 2,1), runde Enden und Ecken, keine Füllung. Für allgemeine Symbole (Pfeil, Haken, Plus, Mond) eine Linien-Bibliothek im gleichen Stil verwenden (z. B. Lucide). Sport-Figuren: einfache Strichmännchen, Kopf als Kreis (r ≈ 2), Körper 2–3 Linien, Sportgerät angedeutet (Stöcke, Ski, Räder).

### Datumsleiste
Weiße Karte, 7 Spalten. Oben Wochentag (11 px, grau, Großbuchstaben), darunter die Zahl in einem Kreis (38 px, 17 px fett). Gewählter Tag: schwarzer gefüllter Kreis mit weißer Zahl; heute: feiner Ring. Darunter kleine Punkte (6 px): dunkel = erledigt, hell = geplant. Wischen wechselt die Woche.

### Einheiten-Karte
Weiße Karte: Kachel links (44 px), Titel fett (16 px) mit grauer Zeile darunter, rechts der Hauptwert fett mit kleiner grauer Einheit darunter.

### Wochenkarte
- Oben grau das Datum („28. Dezember – 3. Januar“), darunter groß „Woche 5“ (26 px, 800), bei der aktuellen Woche der Zusatz „• diese Woche“ in Akzentfarbe.
- **Fortschrittsbalken:** ein Segment pro Einheit (6 px hoch, Abstand 6 px, Radius 3): leer `--soft`, erledigt Grün `#8fd14f`, verpasst Rosa `#f0b4a8`.
- **Summenzeile:** grau links „Einheiten: **10**“, rechts „Geplant **18:05 h**“ bzw. „Ist **x** / y“.
- **Ein Block pro Tag:** eigene getönte Fläche (`--soft`, Radius 16, Abstand 8 px). Links Wochentag + Datum (fett, grau) und bei mehreren Einheiten die Tagessumme. Rechts die Einheiten untereinander, getrennt durch feine Linien. **Ruhetag:** Fläche ohne Füllung, nur feiner Rand, neutrale Kachel mit Mond, grauer Text. **Heute:** 2 px schwarzer Rand.
- Zeile: Kachel (34 px) · Titel (bis 2 Zeilen) · Dauer/Distanz fett rechts · Pfeil bzw. Haken bei erledigt.

### Hinweise und Status
Flache Karten in Pastell (`--warnbg` + `--warn`, `--goodbg` + `--good`, `--badbg` + `--bad`), Radius 12–16, ohne Rand. Kleine Plaketten (Badges) als Pillen mit 11–12 px fettem Text.

## 5. Bewegung
- Knöpfe: kurzes Eindrücken (`scale(.97)`, 120 ms).
- Inhalte erscheinen sanft (Einblenden + 6 px nach oben, ≈ 200 ms).
- Keine verspielten Animationen, kein Wackeln.

## 6. Abstände
- Seitenrand 16 px, Inhaltsbreite max. 760 px.
- Karten innen 16–18 px, Abstand zwischen Karten 10–14 px.
- Listenzeilen 9–12 px vertikal, 12–14 px Abstand zwischen Kachel und Text.
- Unten Platz für die Navigation (≈ 96 px + Home-Balken).

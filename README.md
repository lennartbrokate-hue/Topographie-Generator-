# Topografie-Generator

Ein Programm im Browser, das aus freien Höhendaten druckfertige **3D-Reliefkarten** für den Bambu Lab P1S baut – vom Tal (ein paar Kilometer) über Gebirge und Länder bis zu ganz Europa. Gebiet suchen, Ausschnitt und Größe wählen, Reliefhöhe, Gewässer, Rahmen, Schrift und Farben einstellen, Bambu-Studio-Projekt herunterladen.

**Online:** https://lennartbrokate-hue.github.io/Topographie-Generator-/ (sobald GitHub Pages eingeschaltet ist: Settings → Pages → „Deploy from a branch“, Branch `main`, Ordner `/ (root)`).

Gehört zum Projekt „3D-Druckservice Rostock“ (Idee I-010 in der Ideensammlung). Rechenkern, Projektdatei und Prüfungen stammen aus dem Stadtkarten-Generator im [Generator 3D-Shop](https://github.com/fbw159/Generator_3D-Shop) (Ordner `js/lib/`).

## Bedienung

1. **Gebiet:** Ort, Gebirge oder Land suchen (oder Koordinaten eingeben) und die Breite des Geländes in Kilometern wählen. Die Karte verschieben verschiebt den Ausschnitt; er bleibt immer in der Kartenmitte. Ein Suchtreffer mit Umriss (z. B. „Harz“, „Schweiz“) stellt die Breite passend ein.
2. **Form und Größe:** Quadrat, Rechteck, Kreis, Sechseck; Standard 200 mm.
3. **Relief:** Überhöhung **automatisch** (Standard: bis 35 km Kartenbreite real, darüber mit der Breite wachsend – z. B. Harz 60 km 1,5-fach, Alpen 300 km 6-fach, Deutschland 900 km 20-fach, Europa 80-fach), **Faktor** per Schnellwahl (Real, 1,5×, 2×, 3×, 5×, 10×, 20×, 50×, 100×) oder eigener Wert, oder **Reliefhöhe** in mm vorgeben. Der Hinweis darunter nennt die Reliefhöhe je 1.000 m Höhenunterschied. Sockel und Glättung.
   Dazu (Version 2): **steile Hänge in eigener Farbe** (z. B. grau wie Fels; Anteil der Landfläche einstellbar, gemessen an der Neigung im Modell) und **amtliche Höhendaten** aus dem Laserscan für Ausschnitte bis 25 km (Deutschland DGM5, Schweiz, Niederlande, Frankreich, Spanien, Tschechien, USA, Japan – wie im Generator 3D-Shop; Lücken füllen die Terrain Tiles).
4. **Gewässer:** Meer und Seen eben in Wasserfarbe; Flüsse in Wasserfarbe, nur eingetieft oder gar nicht.
5. **Strecke (GPX):** eigene GPX-Datei laden (bleibt im Browser), Ausschnitt auf Knopfdruck an die Strecke anpassen. Darstellung farbig (erhaben, eigene Farbe), erhaben oder eingetieft in Landfarbe; Linienbreite, Start ● und Ziel ■. Auf die Rückseite wahlweise: Strecke in km, Höhenmeter (bergauf, bergab, höchster Punkt), Dauer mit Ø- und Höchstgeschwindigkeit (nur mit Uhrzeiten in der Datei), Tourname und Datum.
6. **Rahmen und Schrift:** Rahmen mit Text oben und unten, Koordinaten auf Knopfdruck, eingeprägte Rückseite mit Quellenhinweis. **Zwei Schlüssellöcher** hinten (Rahmen dafür mindestens 7 mm hoch; beim Kreis und Sechseck ab etwa 14 mm Rahmenbreite) und **zwei Standfüße** (eigene Platte, nur eckige Formen, Karte 12° geneigt; Nut so flach, dass sie nur den Rahmen fasst).
7. **Farben:** Vorlagen oder bis zu 4 eigene Filamente; Gelände, Gewässer, steile Hänge, Strecke, Rahmen und Schrift frei zuordnen. Wer steile Hänge oder eine farbige Strecke einschaltet, bekommt automatisch Grau bzw. Rot dazu, solange weniger als 4 Filamente gewählt sind.

„Modell erzeugen“ lädt die Daten, rechnet das Modell (etwa 5–15 s) und zeigt es in der 3D-Vorschau. Downloads: **Bambu-Studio-Projekt (.3mf)** mit P1S, 0,20 mm, Textured PEI, Filamenten und Reinigungsturm; **STL-Dateien** je Farbe und einfarbig; **Prüfbericht** mit Richtwerten. Einstellungen lassen sich als Datei speichern und wieder laden.

## Aufbau des Modells

| Höhe | Inhalt |
|---|---|
| 0 bis Sockel (Standard 2,0 mm) | Sockel, Rückseite mit eingeprägtem Text |
| Sockel | Meeresspiegel: Meer eben |
| Sockel + 0,4 mm … | Gelände als durchgehendes Relief (Höhe × Überhöhung) |
| je 0,4 mm unter dem Ufer | Seen (eben) und Flüsse (folgen dem Gelände) |
| oberste 0,6 mm der Gewässer und steilen Hänge | Wasser- bzw. Hangfarbe |
| 0,6 mm über bzw. unter dem Gelände | GPX-Strecke erhaben bzw. eingetieft |
| bis Rahmenhöhe (Standard 4 mm) | Rahmen, Schrift 0,6 mm erhaben |

- Gelände als Höhenraster mit etwa 520 Punkten über die Breite (0,3–0,6 mm). Projektion: flächentreue Azimutalprojektion um die Kartenmitte – auch bei ganz Europa ohne Mercator-Verzerrung.
- Gewässer: bis 60 km Kartenbreite aus OpenStreetMap (Seen ab etwa 1,5 mm, Flüsse, Kanäle, Küste), darüber aus Natural Earth (1:10 Mio. bis 900 km, sonst 1:50 Mio.).
- Höhendaten: Terrain Tiles (AWS Open Data), Zoomstufe passend zur Rasterweite, höchstens 64 Kacheln.

## Hinweise zum Druck

- **Farbwechsel:** Meer und Seen liegen auf wenigen Höhen (wenige Wechsel). Flüsse, steile Hänge und eine farbige Strecke am Hang brauchen in jeder Schicht einen Wechsel – bei 15 mm Relief schnell 60–90 Wechsel (je ca. 80 s und etwas Spülmaterial). Der Generator warnt und nennt die Ursache; Abhilfe: Flüsse „nur eingetieft“, Strecke eingetieft oder in Landfarbe, steile Hänge ohne eigene Farbe.
- **Größe:** mit Reinigungsturm bis etwa 210 mm, einfarbig bis etwa 236 mm (gesperrte Ecke des P1S).
- Material und Druckzeit sind Richtwerte nach den Formeln des Stadtkarten-Generators (an Stadtkarten geeicht). Noch ohne Probedruck und ohne Test in Bambu Studio selbst.

## Quellenangabe (Pflicht)

Die Rückseite trägt die Vermerke automatisch. Ins Angebot und auf den Beileger gehören die vollständigen Texte aus [DATENQUELLEN.md](DATENQUELLEN.md) (der Generator zeigt sie unter „Quellenangabe fürs Angebot“ und im Prüfbericht).

## Dateien

- `index.html`, `style.css` – Seite
- `js/app.js` – Oberfläche, Karte (Leaflet), Datenabruf, Downloads
- `js/data.js` – Suche (Nominatim/Photon), Terrain Tiles, Overpass, Natural Earth
- `js/proj.js` – Projektion, Maße, Standardwerte
- `js/model.js` – Modell: Höhenraster, Gewässer, Rahmen, Schrift, Platte
- `js/export.js` – Prüfbericht, 3MF, STL
- `js/worker.js` – Rechenprozess im Hintergrund
- `js/preview.js` – 3D-Vorschau (three.js)
- `js/gpx.js` – GPX lesen, Kennzahlen der Strecke
- `js/vendor.js` – Bibliotheken über jsDelivr (feste Versionen)
- `js/lib/` – aus dem Stadtkarten-Generator übernommen (Geometrie mit Manifold, Schrift, Küste, Prüfungen, Bambu-Projektdatei, STL, amtliche Geländemodelle `amtlich.js` mit `geodesy.js` und `tiff.js`, Schlüssellöcher und Standfüße `halter.js`)
- `test/` – Modelltest (Node) und Browsertest (Playwright) ohne Internet
- `Liste_naechste_Version.md` – Wünsche und Ideen für die nächste Version

Kein Bauschritt nötig: Die Seite läuft direkt so, wie sie im Repository liegt. Lokal zum Ausprobieren einen kleinen Webserver im Ordner starten (z. B. `python -m http.server 8765`) und `http://localhost:8765` öffnen – direkt per Doppelklick geht es nicht, weil der Browser den Rechenprozess dann nicht startet.

## Tests

```
# Modelltest (künstliches Gelände), braucht die Bibliotheken lokal in node_modules:
npm install manifold-3d@3.5.5 fflate@0.8.2 opentype.js@1.3.4 @fontsource/fira-sans@5.3.1 three@0.170.0
NODE_MODULES=./node_modules node --import ./test/register.mjs test/model_test.mjs square 60 color
# mit Version-2-Zusätzen: SLOPE=1 GPX=color|raise|carve KEY=1 FEET=1 FW=14 (Rahmenbreite)

# Browsertest mit nachgebildeten Diensten (Playwright, Chrome, Natural-Earth-Dateien in NE_DIR):
python3 test/browser_test.py gebirge | real | amtlich | v2 | europa | kreis
```

Stand 15.12.2026 (Version 2.0): alle sechs Browser-Szenarien (u. a. GPX-Strecke farbig mit Statistik, steile Hänge, Schlüssellöcher, Standfüße, amtliches DGM5) und Modelltests für Quadrat, Rechteck, Kreis, Sechseck von 5 bis 3.000 km ohne Fehler; Projektdateien mit lib3mf und der Bambu-Importprüfung des Stadtkarten-Generators (`verify3mf.py`) ohne Fehler. Mit echten Höhendaten und echten Gewässern erst online prüfbar.

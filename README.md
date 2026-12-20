# Topografie-Generator

Ein Programm im Browser, das aus freien Höhendaten druckfertige **3D-Reliefkarten** für den Bambu Lab P1S baut – vom Tal (ein paar Kilometer) über Gebirge und Länder bis zu ganz Europa. Gebiet suchen, Ausschnitt und Größe wählen, Reliefhöhe, Gewässer, Rahmen, Schrift und Farben einstellen, Bambu-Studio-Projekt herunterladen. Läuft auch auf dem Handy (seit Version 3.0).

**Online:** https://lennartbrokate-hue.github.io/Topographie-Generator-/ (sobald GitHub Pages eingeschaltet ist: Settings → Pages → „Deploy from a branch“, Branch `main`, Ordner `/ (root)`).

Gehört zum Projekt „3D-Druckservice Rostock“ (Idee I-010 in der Ideensammlung). Rechenkern, Projektdatei und Prüfungen stammen aus dem Stadtkarten-Generator im [Generator 3D-Shop](https://github.com/fbw159/Generator_3D-Shop) (Ordner `js/lib/`).

## Bedienung

1. **Gebiet:** Ort, Gebirge oder Land suchen (oder Koordinaten eingeben) und die Breite des Geländes in Kilometern wählen. Die Karte verschieben verschiebt den Ausschnitt; er bleibt immer in der Kartenmitte. Ein Suchtreffer mit Umriss (z. B. „Harz“, „Schweiz“) stellt die Breite passend ein.
   **Inseln und fremde Küsten** (Version 3): „Landmassen zeigen“ färbt jede zusammenhängende Landmasse im Ausschnitt auf der Karte ein. Antippen blendet eine Landmasse aus – sie wird im Modell zu Meer (eben, in Wasserfarbe); nochmal antippen holt sie zurück. „Nur Landmasse in der Mitte“ behält nur das Land unter der Kartenmitte (z. B. eine Insel ohne Festland gegenüber); einzelne andere lassen sich wieder dazuholen. Die Auswahl wird als Punkte gespeichert und bleibt beim Verschieben erhalten; eine neue Suche setzt sie zurück. Grenze: Was über Land verbunden ist, ist eine Landmasse (z. B. Afrika über den Sinai mit Asien, wenn der Sinai im Ausschnitt liegt).
2. **Form und Größe:** Quadrat, Rechteck, Kreis, Sechseck; Standard 200 mm. **Detailgrad** (Version 3): automatisch (Handy und schwache Geräte „mittel“, sonst „hoch“), hoch = 520, mittel = 400, niedrig = 300 Rasterpunkte über die Breite.
3. **Relief:** Überhöhung **automatisch** (Standard: bis 35 km Kartenbreite real, darüber mit der Breite wachsend – z. B. Harz 60 km 1,5-fach, Alpen 300 km 6-fach, Deutschland 900 km 20-fach, Europa 80-fach), **Faktor** per Schnellwahl (Real, 1,5×, 2×, 3×, 5×, 10×, 20×, 50×, 100×) oder eigener Wert, oder **Reliefhöhe** in mm vorgeben. Der Hinweis darunter nennt die Reliefhöhe je 1.000 m Höhenunterschied. Sockel und Glättung.
   **Schnee und Fels** (Version 4, ersetzen die Höhenstufen in Prozent aus Version 3): **weiße Gipfel** ab einer Höhe in Metern – automatisch nach dem Breitengrad der Kartenmitte (Klimatische Schneegrenze: Alpen etwa 2.800–2.900 m, Südnorwegen etwa 1.600 m, Nordnorwegen etwa 900 m; 85 m tiefer je Grad nach Norden) oder mit Regler selbst eingestellt. Reicht nichts so hoch (z. B. Harz), bleibt alles grün und der Generator sagt es; mit „Gipfel trotzdem weiß“ werden die obersten 15 % der Höhe weiß, höchstens ein Zehntel der Landfläche. Dazu wahlweise ein **graues Felsband ab der Baumgrenze** (automatisch etwa 900 m unter der Schneegrenze, im Norden weniger; Vorlage „Alpin“). Jede Grenze ist eine waagerechte Ebene – nur ein Farbwechsel. Winzige Flecken über einer Grenze (unter 1,5 mm²) bleiben in der Farbe darunter. „Höhen im Ausschnitt prüfen“ lädt die Höhendaten und zeigt vorab, wie viel weiß bzw. grau wird – auch beim Schieben der Regler.
   Dazu (Version 2): **amtliche Höhendaten** aus dem Laserscan für Ausschnitte bis 25 km (Deutschland DGM5, Schweiz, Niederlande, Frankreich, Spanien, Tschechien, USA, Japan – wie im Generator 3D-Shop; Lücken füllen die Terrain Tiles).
4. **Gewässer:** Meer und Seen eben in Wasserfarbe; Flüsse in Wasserfarbe, nur eingetieft oder gar nicht.
5. **Strecke (GPX):** eigene GPX-Datei laden (bleibt im Browser), Ausschnitt auf Knopfdruck an die Strecke anpassen. Darstellung farbig (erhaben, eigene Farbe), erhaben oder eingetieft in Landfarbe; Linienbreite, Start ● und Ziel ■. Auf die Rückseite wahlweise: Strecke in km, Höhenmeter (bergauf, bergab, höchster Punkt), Dauer mit Ø- und Höchstgeschwindigkeit (nur mit Uhrzeiten in der Datei), Tourname und Datum.
6. **Gipfel, Orte, Lifte, Markierung** (Version 3, Skilifte seit 4): Gipfel als kleines Dreieck mit Name und Höhe, Orte als Punkt mit Name – jeweils die höchsten bzw. größten mit Mindestabstand (Anzahl wählbar), erhaben 0,6 mm auf dem Gelände; Namen nur, wo Platz ist, sonst nur das Zeichen. Gipfel bis 120 km Kartenbreite aus OpenStreetMap, darüber aus Natural Earth; Orte bis 250 km aus OpenStreetMap (bis 25 km auch Dörfer), darüber aus Natural Earth (deutsche Namen). Nichts im Meer oder auf ausgeblendetem Land. **Skilifte und Seilbahnen** (Version 4): aus OpenStreetMap bis 60 km Kartenbreite, gerade Linie 0,8 mm mit kleinen Quadraten als Stationen, 0,6 mm erhaben, Schlepplifte abschaltbar; zu kurze Lifte entfallen. **Markierung**: Herz, Stern, Pin oder Punkt, 5–25 mm, auf der Karte an die gewünschte Stelle ziehen; 1 mm erhaben.
7. **Rahmen und Schrift:** Rahmen mit Text oben und unten, Koordinaten auf Knopfdruck, eingeprägte Rückseite mit Quellenhinweis. **Zwei Schlüssellöcher** hinten (Rahmen dafür mindestens 7 mm hoch; beim Kreis und Sechseck ab etwa 14 mm Rahmenbreite) und **zwei Standfüße** (eigene Platte, nur eckige Formen, Karte 12° geneigt; Nut so flach, dass sie nur den Rahmen fasst).
8. **Farben:** Standard seit Version 4 aus der Standardpalette des Betriebs, Bambu PLA Matte: **Land Grass Green, Wasser Marine Blue, Schnee und Schrift Ivory White, Rahmen grün** wie das Land (ein Rahmen in eigener Farbe kostet etwa 20 Farbwechsel mehr). Vorlagen Standard, Alpin (Grün, Blau, Ash Gray, Weiß), Zweifarbig, Klassisch, Sand (Desert Tan, Caramel), Nacht, Einfarbig – oder bis zu 4 eigene Filamente; Gelände, Gewässer, Fels, Schnee, Strecke, Gipfel und Orte, Skilifte, Markierung, Rahmen und Schrift frei zuordnen (die Tabelle zeigt nur, was eingeschaltet ist). Wer eine Funktion einschaltet, bekommt automatisch eine passende Farbe aus der Palette dazu (Weiß, Ash Gray, Scarlet Red, Charcoal), solange weniger als 4 Filamente gewählt sind. Einstellungen aus älteren Versionen bekommen beim ersten Öffnen die neuen Standardfarben.

**Auf dem Handy** (Version 3): Karte bzw. 3D-Vorschau stehen oben und bleiben beim Blättern stehen (⤢ vergrößert sie), darunter die Schritte – immer nur einer offen –, unten der Knopf „Modell erzeugen“ mit Fortschritt. Größere Bedienelemente, Eingabefelder ohne Zoomen, Detailgrad automatisch „mittel“.

„Modell erzeugen“ lädt die Daten, rechnet das Modell (etwa 5–15 s) und zeigt es in der 3D-Vorschau. Downloads: **Bambu-Studio-Projekt (.3mf)** mit P1S, 0,20 mm, Textured PEI, Filamenten und Reinigungsturm; **STL-Dateien** je Farbe und einfarbig; **Prüfbericht** mit Richtwerten. Einstellungen lassen sich als Datei speichern und wieder laden.

## Aufbau des Modells

| Höhe | Inhalt |
|---|---|
| 0 bis Sockel (Standard 2,0 mm) | Sockel, Rückseite mit eingeprägtem Text |
| Sockel | Meeresspiegel: Meer eben |
| Sockel + 0,4 mm … | Gelände als durchgehendes Relief (Höhe × Überhöhung) |
| je 0,4 mm unter dem Ufer | Seen (eben) und Flüsse (folgen dem Gelände) |
| oberste 0,6 mm der Gewässer | Wasserfarbe |
| ab der Baumgrenze bzw. Schneegrenze bis oben | Fels grau bzw. Schnee weiß |
| 0,6 mm über bzw. unter dem Gelände | GPX-Strecke erhaben bzw. eingetieft, Gipfel und Orte und Skilifte erhaben |
| 1,0 mm über dem Gelände | Markierung |
| bis Rahmenhöhe (Standard 4 mm) | Rahmen, Schrift 0,6 mm erhaben |

- Gelände als Höhenraster mit etwa 520 Punkten über die Breite (Detailgrad „hoch“; 0,3–0,8 mm). Projektion: flächentreue Azimutalprojektion um die Kartenmitte – auch bei ganz Europa ohne Mercator-Verzerrung.
- Gewässer: bis 60 km Kartenbreite aus OpenStreetMap (Seen ab etwa 1,5 mm, Flüsse, Kanäle, Küste), darüber aus Natural Earth (1:10 Mio. bis 900 km, sonst 1:50 Mio.).
- Höhendaten: Terrain Tiles (AWS Open Data), Zoomstufe passend zur Rasterweite, höchstens 64 Kacheln.

## Hinweise zum Druck

- **Farbwechsel:** Meer, Seen, Schnee und Fels liegen auf wenigen Höhen (wenige Wechsel). Flüsse, Gipfel und Orte, Skilifte und eine farbige Strecke am Hang brauchen in jeder Schicht einen Wechsel – bei 15 mm Relief schnell 60–90 Wechsel (je ca. 80 s und etwas Spülmaterial). Ein Rahmen in eigener Farbe kostet etwa 20 Wechsel (Testmodell 60 km: grüner Rahmen 27, weißer oder schwarzer 47). Der Generator warnt und nennt die Ursache; Abhilfe: Flüsse „nur eingetieft“, Strecke eingetieft oder in Landfarbe, Gipfel, Orte und Lifte in Landfarbe.
- **Reinigungsturm und Standfüße** wie in der Stadtkarte seit 2.9.1 bzw. 2.9.3 (Erfahrungen aus den Probedrucken): Bambu Studio lässt den Turm nur 15 mm und mehr vom Plattenrand stehen – der Generator stellt ihn gleich dorthin (bei wenig Platz schmal ohne Rippen, 22 mm), sonst sprang er beim Verschieben in die Karte. Die Nut der Standfüße hat 0,6 mm Spiel (vorher 0,3 mm, Presspassung) und ihre vordere Wand endet 1 mm unter der Rahmeninnenkante.
- **Größe:** mit Reinigungsturm bis etwa 210 mm, einfarbig bis etwa 236 mm (gesperrte Ecke des P1S).
- Material und Druckzeit sind Richtwerte nach den Formeln des Stadtkarten-Generators (an Stadtkarten geeicht). Noch ohne Probedruck und ohne Test in Bambu Studio selbst.

## Quellenangabe (Pflicht)

Die Rückseite trägt die Vermerke automatisch. Ins Angebot und auf den Beileger gehören die vollständigen Texte aus [DATENQUELLEN.md](DATENQUELLEN.md) (der Generator zeigt sie unter „Quellenangabe fürs Angebot“ und im Prüfbericht).

## Dateien

- `index.html`, `style.css` – Seite
- `js/app.js` – Oberfläche, Karte (Leaflet), Datenabruf, Downloads
- `js/data.js` – Suche (Nominatim/Photon), Terrain Tiles, Overpass, Natural Earth, Gipfel und Orte
- `js/proj.js` – Projektion, Maße, Standardwerte
- `js/model.js` – Modell: Höhenraster, Gewässer, Landmassen, Schnee und Fels, Gipfel und Orte, Skilifte, Markierung, Rahmen, Schrift, Platte
- `js/export.js` – Prüfbericht, 3MF, STL
- `js/worker.js` – Rechenprozess im Hintergrund
- `js/preview.js` – 3D-Vorschau (three.js)
- `js/gpx.js` – GPX lesen, Kennzahlen der Strecke
- `js/vendor.js` – Bibliotheken über jsDelivr (feste Versionen)
- `js/lib/` – aus dem Stadtkarten-Generator übernommen (Geometrie mit Manifold, Schrift, Küste, Prüfungen, Bambu-Projektdatei, STL, amtliche Geländemodelle `amtlich.js` mit `geodesy.js` und `tiff.js`, Schlüssellöcher, Standfüße und Markierungen `halter.js`, Plattenbelegung mit Reinigungsturm `platz.js`; Stand Stadtkarte 2.9.3)
- `test/` – Modelltest (Node) und Browsertest (Playwright) ohne Internet
- `Liste_naechste_Version.md` – Wünsche und Ideen für die nächste Version

Kein Bauschritt nötig: Die Seite läuft direkt so, wie sie im Repository liegt. Lokal zum Ausprobieren einen kleinen Webserver im Ordner starten (z. B. `python -m http.server 8765`) und `http://localhost:8765` öffnen – direkt per Doppelklick geht es nicht, weil der Browser den Rechenprozess dann nicht startet.

## Tests

```
# Modelltest (künstliches Gelände), braucht die Bibliotheken lokal in node_modules:
npm install manifold-3d@3.5.5 fflate@0.8.2 opentype.js@1.3.4 @fontsource/fira-sans@5.3.1 three@0.170.0
NODE_MODULES=./node_modules node --import ./test/register.mjs test/model_test.mjs square 60 color
# Zusätze: SNOW=auto|<m>|off PEAKS=1 ROCK=auto|<m> LIFTS=1 GPX=color|raise|carve KEY=1 FEET=1 FW=14 (Rahmenbreite) MARK=heart|star|pin|dot POI=1
#          SLOTS='{"frame":3}' (Farbzuordnung)
#          DROP=1 (Insel ausblenden) KEEP=1 (nur Festland) ANALYSE=1 (nur Landmassen bestimmen)

# Browsertest mit nachgebildeten Diensten (Playwright, Chrome, Natural-Earth-Dateien in NE_DIR):
python3 test/browser_test.py gebirge | real | amtlich | v2 | europa | kreis | v3 | gipfel | mobil | v4 | lifte
```

Stand 20.12.2026 (Version 4.0): alle elf Browser-Szenarien ohne Fehler – neu: Alpen 300 km mit Vorlage „Alpin“, Schnee (2.800 m) und Fels (1.900 m) automatisch, Höhen vorab geprüft und Regler verschoben; Harz 30 km mit Skiliften (ein zu kurzer entfällt) und „Gipfel trotzdem weiß“; Handy mit den neuen Reglern (nichts breiter als der Bildschirm). Modelltests für Quadrat, Rechteck, Kreis, Sechseck mit Schnee, Fels, Liften, Stern, Gipfeln und Orten, Schlüssellöchern und Standfüßen; Projektdateien mit lib3mf und `verify3mf.py` ohne Fehler (PLA Matte, Turm 15 mm vom Rand). Mit echten Höhendaten, echten Liften und auf echten Handys erst online prüfbar.

Stand 15.12.2026 (Version 3.0): alle neun Browser-Szenarien ohne Fehler – u. a. Europa mit „Nur Landmasse in der Mitte“ (Afrika, Irland, Island weg, Großbritannien per Klick zurück), zwei Höhenstufen, Gipfel und Orte aus Natural Earth und Herz; Harz mit Gipfeln und Orten aus OpenStreetMap; Handy (390 × 844, Touch) mit angetippter Insel und Detailgrad „mittel“ – und Modelltests für Quadrat, Rechteck, Kreis, Sechseck; Projektdateien mit lib3mf und der Bambu-Importprüfung des Stadtkarten-Generators (`verify3mf.py`) ohne Fehler. Mit echten Höhendaten, echten Gewässern und auf echten Handys erst online prüfbar.

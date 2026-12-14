# Liste für die nächste Version

Wünsche und offene Punkte. Neue Wünsche aus dem Chat hier und im Wissensspeicher (Dokument zum Topografie-Generator) eintragen.

## Offen nach Version 1.0 (14.12.2026)

1. **Mit echten Daten prüfen:** Harz, Alpen-Ausschnitt, Deutschland, Europa online erzeugen; Höhen, Seen (eben?), Flüsse, Küsten ansehen. Danach Projektdatei in Bambu Studio öffnen und einen Probedruck machen (zweifarbig, z. B. Harz 60 km).
2. **Amtliche Geländemodelle** für kleine Ausschnitte (unter etwa 10 km): DGM5 Deutschland, Schweiz, Niederlande usw. aus dem Generator 3D-Shop (`laserdata.js`) übernehmen.
3. **Gelände in verschiedene Farben einteilen** (gewünscht am 14.12.2026, Lennart; vorher klären, wie genau). Möglichkeiten:
   - *nach Höhe* (z. B. grün – braun – weiß): Farbgrenzen sind waagerechte Schnitte, jede Schicht hat nur eine Geländefarbe – kostet nur wenige Farbwechsel (einen je Grenze), die Grenzen wirken wie Höhenlinien;
   - *nach Landbedeckung* (Wald, Fels, Schnee, Acker aus ESA WorldCover, CC BY 4.0) oder *nach Hangneigung* (steile Hänge als Fels): Farben auf allen Höhen – ein Wechsel je Schicht wie bei Flüssen;
   - *nach Ländern oder Regionen* (Grenzen aus Natural Earth, für Länder- und Europakarten): ebenfalls Wechsel je Schicht.
   Offen: welche Variante, wie viele Farben (P1S höchstens 4, Wasser zählt mit), Grenzen fest, automatisch oder selbst einstellbar.
   Außerdem: **Höhenlinien** eingeprägt oder Stufen (Terrassen) statt glattem Relief (Idee I-010).
4. **Höhe real skaliert, mit Option doppelt oder dreifach** (gewünscht am 14.12.2026, Lennart): im Schritt Relief einfache Auswahl „real (1-fach) · 2-fach · 3-fach“ (heute nur Reliefhöhe in mm oder freie Überhöhung). Zu beachten: Bei großen Gebieten wird real skaliert fast flach – Relief bei 200 mm Kartengröße: Tal 15 km mit 1.000 m Höhenunterschied ca. 12 mm, Harz 60 km (900 m) ca. 2,6 mm, Alpen 300 km (3.500 m) ca. 2 mm, Deutschland 900 km ca. 0,6 mm, Europa 4.000 km ca. 0,2 mm (= eine Schicht). Offen: Hinweis oder Sperre ab einer bestimmten Kartenbreite, Standard real oder Reliefhöhe.
5. **Aufhängen und Aufstellen:** Schlüssellöcher hinten und Standfüße bzw. Ständer wie bei der Stadtkarte (Rahmen oder Sockel dafür dicker).
6. **GPX-Strecken darstellen** (gewünscht am 14.12.2026, Lennart; Idee I-011): eigene GPX-Datei laden (Wanderung, Radtour, Lauf …), Strecke als Linie auf dem Relief in eigener Farbe, Ausschnitt auf Wunsch automatisch um die Strecke legen. Dazu als Option **Statistiken der Strecke auf der Rückseite eingravieren**: z. B. Strecke (km), Dauer, Durchschnitts- und Höchstgeschwindigkeit, Höhenmeter bergauf und bergab, höchster Punkt, Datum. Offen: Linienbreite (mindestens etwa 0,8–1 mm), Farbwechsel (Strecke am Hang braucht wie Flüsse einen Wechsel je Schicht – alternativ eingetieft oder erhaben in Landfarbe), Start und Ziel markieren, Zeitangaben fehlen in manchen GPX-Dateien (dann nur Strecke und Höhenmeter), Datenschutz (GPX enthält Wohnort und Zeitstempel – nur im Browser verarbeiten, nicht speichern).
7. **Markierung** (Herz, Stern, Pin).
8. **Gipfel und Orte** mit kleinem Punkt oder Beschriftung.
9. **Größere Karten aus mehreren Teilen** (Idee I-009), z. B. Europa 40 × 40 cm.
10. **Meeresboden als Relief** (Idee I-014: Ostsee, Seen) und Skigebiete (I-018).
11. **Kundenversion** wie beim Generator 3D-Shop (Dokument 14), ggf. als dritter Bereich dort.
12. Druckzeit- und Materialformel an Reliefkarten eichen (sie stammt von Stadtkarten).

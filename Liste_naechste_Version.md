# Liste für die nächste Version

Wünsche und offene Punkte. Neue Wünsche aus dem Chat hier und im Wissensspeicher (Dokument zum Topografie-Generator) eintragen.

## Wünsche für Version 5

- **Rahmen als separates Teil drucken** (Lennart, 20.12.2026) – für mehr Freiheit bei den Farben: Rahmen in jeder Farbe ohne die etwa 20 zusätzlichen Farbwechsel, Karte und Rahmen auch in unterschiedlichem Material oder Finish. Vorlage: „Bilderrahmen“ der Stadtkarte im Generator 3D-Shop (Kartenplatte von vorn eingedrückt, Klemmrippen, eigene Rahmenfarbe; dort noch nicht probegedruckt, Spiel je Seite ab 0,3 mm). Vorher klären: wie die Karte hält (von vorn eingedrückt, von hinten eingelegt, geklebt), ob einteilig als Wahl bleibt, wohin Schrift, Schlüssellöcher und Standfüße kommen, Rahmen mit der Sichtseite nach unten drucken (PEI-Struktur).
- **Wanderwege (GPX-Strecken) separat drucken** (Lennart, 21.12.2026) und in eine Lücke (Rinne) im Topografie-Druck einlegen – Strecke in jeder Farbe und jedem Material, ohne Farbwechsel in der Karte. Knackpunkt: Die Strecke folgt dem Gelände. Idee: Einlage als schmale Leiste mit ebener Unterseite (flach auf der Druckplatte) und Oberseite, die dem Gelände folgt (bündig oder leicht erhaben); Rinne entsprechend tief, Spiel 0,2–0,3 mm je Seite wie bei den Standfüßen; lange Touren mit viel Höhenunterschied in Abschnitte teilen. Vorher klären: Breite (mind. etwa 1,6–2 mm), klemmen oder kleben, bündig oder erhaben, Start und Ziel als Steckteile; Passprobe drucken.
- **„Nur Landmasse in der Mitte“ behält auch alle Landmassen, die ganz auf der Karte liegen** (Lennart, 21.12.2026) – also den Kartenrand nicht berühren, damit man umliegende Inseln nicht einzeln antippen muss. Weg fallen nur angeschnittene Stücke (gegenüberliegendes Festland, Afrika auf der Europakarte); Großbritannien, Irland, Island blieben. Was trotzdem weg soll, wie bisher antippen. Umsetzung: beim Bestimmen der Landmassen prüfen, ob eine den Rand des Ausschnitts berührt (auch Kreis und Sechseck).

## Version 4 – Umfang (entschieden am 20.12.2026, Lennart) – umgesetzt in 4.0 am 20.12.2026

- **Standardfarben:** Land grün, Wasser blau, weiße Spitzen – aus der Standardpalette (PLA Matte: Grass Green, Marine Blue, Ivory White; Filament bestellt laut Lennart 20.12.2026); Rahmen grün wie das Land, Schrift weiß (keine zusätzlichen Farbwechsel).
- **Weiße Spitzen ab einer Höhe:** automatisch nach Breitengrad (klimatische Schneegrenze) mit Regler in Metern; „Gipfel trotzdem weiß“, wenn nichts so hoch reicht. Recherche: Alpen knapp unter 3.000 m, Südnorwegen ab ca. 1.200 m an der Küste, Nordnorwegen 870–1.340 m – ein fester Wert für alle passt nicht.
- **Vorlage „Alpin“** (Grün, Blau, graues Felsband ab Baumgrenze, Weiß) und **Skilifte** als Linie (aus I-018).
- Dazu: winzige Schneeflecken weglassen, Vorab-Anzeige („Höhen im Ausschnitt prüfen“), Standfüße und Reinigungsturm wie Stadtkarte 2.9.3/2.9.1.
- Nicht gewählt: steile Felswände ohne Schnee (kostet Wechsel je Schicht), echte Gletscherflächen (Natural Earth 1:10 Mio., alte Daten).

## Version 3 – Umfang (entschieden am 15.12.2026 abends, Lennart) – umgesetzt in 3.0 am 15.12.2026

- **Handy-tauglich** machen (bisher nicht ausgereift)
- **Farben nach Höhe statt Hangneigung:** bis zu zwei waagerechte Grenzen, in Prozent zwischen tiefstem und höchstem Punkt (Standard 20 %), Schieber; Hangneigung entfällt
- **Fremdes Land ausblenden** (Festland neben Inseln, Afrika bei Europa): Landmassen auf der Karte anklicken, ausgeblendetes Land wird Meer
- **Markierung** (Herz, Stern, Pin) und **Gipfel und Orte** (Punkt und Name)
- Umsetzung: Karte bzw. Vorschau auf dem Handy oben (bleibt stehen), Schritte darunter (immer einer offen), Knopf unten, Detailgrad automatisch; Höhenstufen mit 1–2 Grenzen in Prozent (Meter nach dem ersten Erzeugen); „Landmassen zeigen“ zum Antippen und „Nur Landmasse in der Mitte“; Gipfel ▲ und Orte ● mit Namen aus OpenStreetMap bzw. Natural Earth; Markierung Herz, Stern, Pin, Punkt zum Ziehen auf der Karte.
- Offen danach: auf echten Handys (iPhone, Android) ausprobieren; was über Land verbunden ist, bleibt eine Landmasse (z. B. Afrika über den Sinai) – bei Bedarf später eine Trennlinie zum Einzeichnen.

## Version 2 – Umfang (entschieden am 15.12.2026, Lennart) – umgesetzt in 2.0 am 15.12.2026

- Gelände nach **Hangneigung** färben, 2 Stufen (flach in Landfarbe, steil z. B. grau) – Punkt 3
- **GPX-Strecken**, Darstellung wählbar (farbig, eingetieft, erhaben); Statistik auf der Rückseite einzeln auswählbar (Strecke, Höhenmeter, Dauer und Tempo, Datum und Tourname) – Punkt 6
- **Schlüssellöcher und Standfüße** (kein Kreis-Ständer) – Punkt 5
- **Amtliche Höhendaten** für kleine Ausschnitte – Punkt 2
- Nicht in Version 2: Markierung, Gipfel und Orte (zurückgestellt, siehe Punkt 8), mehrere Teile, Meeresboden, Kundenversion

## Offen nach Version 1.0 (14.12.2026)

1. **Mit echten Daten prüfen:** Harz, Alpen-Ausschnitt, Deutschland, Europa online erzeugen; Höhen, Seen (eben?), Flüsse, Küsten ansehen. Danach Projektdatei in Bambu Studio öffnen und einen Probedruck machen (zweifarbig, z. B. Harz 60 km).
2. ~~**Amtliche Geländemodelle**~~ – erledigt in 2.0 (bis 25 km Kartenbreite). für kleine Ausschnitte (unter etwa 10 km): DGM5 Deutschland, Schweiz, Niederlande usw. aus dem Generator 3D-Shop (`laserdata.js`) übernehmen.
3. **Gelände in verschiedene Farben einteilen** – in 2.0 umgesetzt: steile Hänge in eigener Farbe (Hangneigung, 2 Stufen); **in 3.0 ersetzt durch Höhenstufen** (siehe oben). Weitere Varianten bleiben Ideen. Damals: **Muss überarbeitet werden** (Rückmeldung Lennart, 15.12.2026); Vorschlag von ihm: stattdessen bzw. zusätzlich **ab einer bestimmten Höhe eine andere Farbe** (z. B. weiß oberhalb von X m). Vorteil: Die Farbgrenze ist ein waagerechter Schnitt, also nur ein Farbwechsel je Grenze, und sie wirkt wie eine Höhenlinie. Offen: Grenze in Metern fest oder automatisch, eine oder mehrere Stufen, steile Hänge behalten oder ersetzen. Weitere Varianten: (gewünscht am 14.12.2026, Lennart; vorher klären, wie genau). Möglichkeiten:
   - *nach Höhe* (z. B. grün – braun – weiß): Farbgrenzen sind waagerechte Schnitte, jede Schicht hat nur eine Geländefarbe – kostet nur wenige Farbwechsel (einen je Grenze), die Grenzen wirken wie Höhenlinien;
   - *nach Landbedeckung* (Wald, Fels, Schnee, Acker aus ESA WorldCover, CC BY 4.0) oder *nach Hangneigung* (steile Hänge als Fels): Farben auf allen Höhen – ein Wechsel je Schicht wie bei Flüssen;
   - *nach Ländern oder Regionen* (Grenzen aus Natural Earth, für Länder- und Europakarten): ebenfalls Wechsel je Schicht.
   Offen: welche Variante, wie viele Farben (P1S höchstens 4, Wasser zählt mit), Grenzen fest, automatisch oder selbst einstellbar.
   Außerdem: **Höhenlinien** eingeprägt oder Stufen (Terrassen) statt glattem Relief (Idee I-010).
4. ~~**Höhe real skaliert, mit Option doppelt oder dreifach**~~ – **erledigt in 1.1 (15.12.2026):** Überhöhung automatisch (bis 35 km real, darüber (km/35)^0,9, gerundet auf Stufen), Schnellwahl Real bis 100×, eigener Faktor, weiterhin Reliefhöhe in mm.
5. ~~**Aufhängen und Aufstellen:**~~ – erledigt in 2.0 (Schlüssellöcher, Standfüße; kein Kreis-Ständer). Schlüssellöcher hinten und Standfüße bzw. Ständer wie bei der Stadtkarte (Rahmen oder Sockel dafür dicker).
6. ~~**GPX-Strecken darstellen**~~ – erledigt in 2.0 (Darstellung wählbar, Statistik auswählbar). (gewünscht am 14.12.2026, Lennart; Idee I-011): eigene GPX-Datei laden (Wanderung, Radtour, Lauf …), Strecke als Linie auf dem Relief in eigener Farbe, Ausschnitt auf Wunsch automatisch um die Strecke legen. Dazu als Option **Statistiken der Strecke auf der Rückseite eingravieren**: z. B. Strecke (km), Dauer, Durchschnitts- und Höchstgeschwindigkeit, Höhenmeter bergauf und bergab, höchster Punkt, Datum. Offen: Linienbreite (mindestens etwa 0,8–1 mm), Farbwechsel (Strecke am Hang braucht wie Flüsse einen Wechsel je Schicht – alternativ eingetieft oder erhaben in Landfarbe), Start und Ziel markieren, Zeitangaben fehlen in manchen GPX-Dateien (dann nur Strecke und Höhenmeter), Datenschutz (GPX enthält Wohnort und Zeitstempel – nur im Browser verarbeiten, nicht speichern).
7. ~~**Markierung** (Herz, Stern, Pin)~~ – erledigt in 3.0.
8. ~~**Gipfel und Orte**~~ – erledigt in 3.0 (Zeichen und Namen, erhaben; Namen nur, wo Platz ist).
9. **Größere Karten aus mehreren Teilen** (Idee I-009), z. B. Europa 40 × 40 cm.
10. **Meeresboden als Relief** (Idee I-014: Ostsee, Seen) und Skigebiete (I-018).
11. **Kundenversion** wie beim Generator 3D-Shop (Dokument 14), ggf. als dritter Bereich dort.
12. Druckzeit- und Materialformel an Reliefkarten eichen (sie stammt von Stadtkarten).

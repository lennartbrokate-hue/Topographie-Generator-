# Datenquellen, Lizenzen und Quellenvermerke

Orientierung, keine Rechtsberatung. Vor dem Verkauf den Lizenztext der Quelle sichern (Dokument 04 im Wissensspeicher).

## Höhendaten: Terrain Tiles (Mapzen, AWS Open Data)

`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png` – weltweit, gewerbliche Nutzung mit Quellenangabe. Übersicht der Quellen: https://github.com/tilezen/joerd/blob/master/docs/attribution.md

**Rückseite (automatisch):** „Höhen: Terrain Tiles (Mapzen) – EU-DEM (Copernicus), SRTM, GMTED2010 (USGS), ETOPO1 (NOAA) u. a.“

**Ins Angebot und auf den Beileger** (die Zeilen der Länder, die auf der Karte liegen; „Mapzen“ immer):

- Mapzen
- Europe terrain data produced using Copernicus data and information funded by the European Union – EU-DEM layers
- United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey
- Global ETOPO1 terrain data: U.S. National Oceanic and Atmospheric Administration
- Austria terrain data © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich
- Norway terrain data © Kartverket
- Canada terrain data contains information licensed under the Open Government Licence – Canada
- Australia terrain data © Commonwealth of Australia (Geoscience Australia) 2017
- Mexico terrain data source: INEGI, Continental relief, 2016
- ArcticDEM terrain data DEM(s) were created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736

**Vorsicht:** Für Großbritannien („© Environment Agency copyright and/or database right 2015. All rights reserved“) und Neuseeland („Crown copyright … All rights reserved“) nennt die Übersicht Vermerke mit „All rights reserved“ – vor einem Verkauf von Karten dieser Länder die Bedingungen prüfen.

## Amtliche Geländemodelle (Laserscan) – Ausschnitte bis 25 km (seit Version 2.0)

Wie im Generator 3D-Shop (Dokument 13 im Wissensspeicher). Abruf direkt aus dem Browser; Lücken (Ausland, Meer) füllen die Terrain Tiles. Vermerk steht automatisch auf der Rückseite und im Prüfbericht; ins Angebot und auf den Beileger übernehmen:

| Land | Datensatz | Vermerk | Lizenz |
|---|---|---|---|
| Deutschland | DGM5 (basemap.de, BKG und Länder) | © GeoBasis-DE / BKG <Jahr> (Daten verändert), CC BY 4.0 | CC BY 4.0 |
| Niederlande | AHN 0,5 m (PDOK) | © AHN (Rijkswaterstaat), CC0 | CC0 |
| Schweiz | swissALTI3D 2 m | © swisstopo <Jahr> (swissALTI3D) | OGD, Quellenangabe |
| Frankreich | RGE ALTI® 1 m (IGN) | © IGN <Jahr> (RGE ALTI®), Licence Ouverte 2.0 | Licence Ouverte 2.0 |
| Spanien | MDT05 (IGN) | MDT05 © Instituto Geográfico Nacional (scne.es), CC BY 4.0 | CC BY 4.0 |
| Tschechien | DMR 5G (ČÚZK) | © ČÚZK <Jahr> (DMR 5G), CC BY 4.0 | CC BY 4.0 |
| USA | 3DEP (USGS) | Höhen: USGS 3DEP (gemeinfrei) | gemeinfrei |
| Japan | DEM5A (GSI) | Höhen: Geospatial Information Authority of Japan (GSI) | GSI-Bedingungen |

## GPX-Strecken (seit Version 2.0)

Eigene Dateien der Kundin bzw. des Kunden; werden nur im Browser verarbeitet und nicht hochgeladen. Mit „Einstellungen speichern“ landet die Strecke in der gespeicherten Datei (nur intern verwenden, nach dem Auftrag löschen; Datenschutzerklärung, Dokument 03). Fremde Routen aus Tourenportalen nicht als Motiv übernehmen (Dokument 04).

## Gewässer bis 60 km Kartenbreite: OpenStreetMap (ODbL)

Abruf über Overpass (overpass-api.de, kumi.systems, mail.ru): Seen und Stauseen, breite Flüsse als Fläche, Flüsse, Kanäle, Küstenlinie.

**Vermerk (Rückseite automatisch, ins Angebot und auf den Beileger):** „Kartendaten © OpenStreetMap-Mitwirkende, verfügbar unter der Open Database License (ODbL), openstreetmap.org/copyright“ – wie beim Stadtkarten-Generator (Dokument 11). Datendienste fair nutzen: ein Abruf je Karte, keine Massenabrufe.

## Gewässer ab 60 km: Natural Earth (gemeinfrei)

Küsten (Land), Seen und Flüsse aus https://www.naturalearthdata.com, Version 5.1.2 (GeoJSON aus github.com/nvkelso/natural-earth-vector, über jsDelivr). Bis 900 km Kartenbreite 1:10 Mio. (in Europa mit den ergänzenden Europa-Dateien), darüber 1:50 Mio. Gemeinfrei, kein Vermerk nötig; der Generator nennt die Quelle trotzdem.

## Gipfel und Orte (seit Version 3.0)

- **OpenStreetMap (ODbL)** über Overpass: Gipfel (`natural=peak`/`volcano` mit Namen, Höhe aus `ele`, sonst aus dem Geländemodell) bis 120 km Kartenbreite; Städte und Kleinstädte (`place=city`/`town`, bis 25 km auch `village`, Größe aus `population`) bis 250 km. Gleicher Vermerk wie bei den Gewässern; stammen die Gewässer aus Natural Earth, setzt der Generator „Gipfel und Orte © OpenStreetMap-Mitwirkende (ODbL)“ zusätzlich auf die Rückseite und in die Quellenangabe.
- **Natural Earth (gemeinfrei)** darüber: `ne_10m_geography_regions_elevation_points` (Berge mit deutschem Namen und Höhe) und `ne_50m_populated_places` (Orte mit deutschem Namen und Einwohnerzahl), Version 5.1.2 über jsDelivr.
- Namen sind Fakten, keine geschützten Werke; trotzdem nur die Namen und Lagen übernehmen, keine fremden Kartenbilder.

## Skilifte und Seilbahnen (seit Version 4.0)

OpenStreetMap (ODbL) über Overpass: `aerialway` = cable_car, gondola, mixed_lift, chair_lift, drag_lift, t-bar, j-bar, platter, rope_tow – bis 60 km Kartenbreite. Gleicher Vermerk wie bei den Gewässern; stammen die Gewässer aus Natural Earth, steht „Skilifte © OpenStreetMap-Mitwirkende (ODbL)“ zusätzlich auf der Rückseite und in der Quellenangabe. Namen von Skigebieten und Bahnen nur beschreibend verwenden (Marken, Dokument 04).

## Suche und Hintergrundkarte

- Ortssuche: Nominatim (OpenStreetMap), ersatzweise Photon (komoot). Nur Suche, keine Daten im Modell.
- Hintergrundkarte im Programm: OpenStreetMap-Kacheln (tile.openstreetmap.org), Vermerk unten rechts in der Karte.

## Später denkbar (siehe Ideensammlung I-010, I-014)

Copernicus DEM, ESA WorldCover für Farben nach Landbedeckung, EMODnet/GEBCO für Meeresboden-Relief.

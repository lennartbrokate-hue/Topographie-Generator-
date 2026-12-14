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

## Gewässer bis 60 km Kartenbreite: OpenStreetMap (ODbL)

Abruf über Overpass (overpass-api.de, kumi.systems, mail.ru): Seen und Stauseen, breite Flüsse als Fläche, Flüsse, Kanäle, Küstenlinie.

**Vermerk (Rückseite automatisch, ins Angebot und auf den Beileger):** „Kartendaten © OpenStreetMap-Mitwirkende, verfügbar unter der Open Database License (ODbL), openstreetmap.org/copyright“ – wie beim Stadtkarten-Generator (Dokument 11). Datendienste fair nutzen: ein Abruf je Karte, keine Massenabrufe.

## Gewässer ab 60 km: Natural Earth (gemeinfrei)

Küsten (Land), Seen und Flüsse aus https://www.naturalearthdata.com, Version 5.1.2 (GeoJSON aus github.com/nvkelso/natural-earth-vector, über jsDelivr). Bis 900 km Kartenbreite 1:10 Mio. (in Europa mit den ergänzenden Europa-Dateien), darüber 1:50 Mio. Gemeinfrei, kein Vermerk nötig; der Generator nennt die Quelle trotzdem.

## Suche und Hintergrundkarte

- Ortssuche: Nominatim (OpenStreetMap), ersatzweise Photon (komoot). Nur Suche, keine Daten im Modell.
- Hintergrundkarte im Programm: OpenStreetMap-Kacheln (tile.openstreetmap.org), Vermerk unten rechts in der Karte.

## Später denkbar (siehe Ideensammlung I-010, I-014)

Amtliche Geländemodelle (DGM5 Deutschland über basemap.de, Schweiz, Niederlande … – im Generator 3D-Shop schon angebunden), Copernicus DEM, ESA WorldCover für Farben nach Landbedeckung, EMODnet/GEBCO für Meeresboden-Relief.

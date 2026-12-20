# Browser-Test ohne Internet: Playwright mit Chrome, alle externen Dienste nachgebildet
# (CDN aus node_modules, Höhenkacheln künstlich, Overpass und Natural Earth aus Testdaten).
# Aufruf: python3 test/browser_test.py [szenario]
#   szenario: gebirge | real | amtlich | v2 | europa | kreis | v3 (Europa ohne fremde Landmassen, Höhenstufen,
#   Gipfel/Orte aus Natural Earth, Herz) | gipfel (Harz, Gipfel/Orte aus OSM) | mobil (Handy, Küste antippen)
#   | v4 (Alpen 300 km, Vorlage Alpin, Schnee und Fels automatisch, Höhen prüfen) | lifte (Harz 30 km, Skilifte, Gipfel trotzdem weiß)
import io, json, math, os, re, sys, threading, time, http.server, socketserver, functools
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NM = os.environ.get('NODE_MODULES', '/home/claude/topo-dev/node_modules')
NE = os.environ.get('NE_DIR', '/home/claude/ext/ne')
OUT = '/tmp/topo'
os.makedirs(OUT, exist_ok=True)
SZ = sys.argv[1] if len(sys.argv) > 1 else 'gebirge'

def elev(lat, lon):
    # künstliches Gelände: Harz-ähnlicher Buckel, Alpen-Bogen, Meer nördlich 54,2° (für Gebirgsszenario)
    h = 120 + 900 * np.exp(-(((lon - 10.6) / 0.35) ** 2 + ((lat - 51.78) / 0.2) ** 2))
    h += 2800 * np.exp(-(((lon - 10.0) / 3.5) ** 2 + ((lat - 46.6) / 0.9) ** 2))
    h += 25 * np.sin(lon * 40) * np.cos(lat * 37)
    return h

def tile_png(z, x, y):
    n = 2 ** z
    px = (x * 256 + np.arange(256) + 0.5) / (256 * n)
    py = (y * 256 + np.arange(256) + 0.5) / (256 * n)
    lon = px * 360 - 180
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * py))))
    LON, LAT = np.meshgrid(lon, lat)
    h = elev(LAT, LON) + 32768
    r = np.floor(h / 256); g = np.floor(h - r * 256); b = np.floor((h - np.floor(h)) * 256)
    img = np.stack([r, g, b], -1).astype(np.uint8)
    bio = io.BytesIO(); Image.fromarray(img, 'RGB').save(bio, 'PNG'); return bio.getvalue()

def dgm5_png(z, x, y):
    # basemap.de DGM5: 512er-Kacheln, Mapbox-Kodierung (-10000 + code * 0,1)
    n = 2 ** z
    px = (x * 512 + np.arange(512) + 0.5) / (512 * n)
    py = (y * 512 + np.arange(512) + 0.5) / (512 * n)
    lon = px * 360 - 180
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * py))))
    LON, LAT = np.meshgrid(lon, lat)
    code = np.round((elev(LAT, LON) + 3 + 10000) * 10).astype(np.int64)
    img = np.stack([(code >> 16) & 255, (code >> 8) & 255, code & 255, np.full_like(code, 255)], -1).astype(np.uint8)
    bio = io.BytesIO(); Image.fromarray(img, 'RGBA').save(bio, 'PNG'); return bio.getvalue()

def overpass_json():
    # Testgewässer um den Harz: See (Weg), See (Relation mit Insel), Fluss, keine Küste
    def ring(clat, clon, rl, rn, k=36):
        return [{'lat': clat + rl * math.sin(2 * math.pi * i / k), 'lon': clon + rn * math.cos(2 * math.pi * i / k)} for i in range(k)] + [None]
    r1 = ring(51.80, 10.45, 0.02, 0.04); r1[-1] = r1[0]
    outer = ring(51.70, 10.80, 0.03, 0.06); outer[-1] = outer[0]
    inner = ring(51.70, 10.80, 0.008, 0.015); inner[-1] = inner[0]
    half = len(outer) // 2
    river = [{'lat': 51.55 + 0.004 * i, 'lon': 10.2 + 0.008 * i + 0.01 * math.sin(i / 5)} for i in range(120)]
    return {'version': 0.6, 'elements': [
        {'type': 'way', 'id': 1, 'tags': {'natural': 'water', 'water': 'reservoir', 'name': 'Testsee'}, 'nodes': list(range(100, 100 + len(r1))), 'geometry': r1},
        {'type': 'relation', 'id': 2, 'tags': {'natural': 'water', 'type': 'multipolygon', 'name': 'Inselsee'}, 'members': [
            {'type': 'way', 'ref': 3, 'role': 'outer', 'geometry': outer[:half + 1]},
            {'type': 'way', 'ref': 4, 'role': 'outer', 'geometry': outer[half:]},
            {'type': 'way', 'ref': 5, 'role': 'inner', 'geometry': inner}]},
        {'type': 'way', 'id': 6, 'tags': {'waterway': 'river', 'name': 'Testfluss'}, 'nodes': list(range(500, 620)), 'geometry': river},
    ]}

def lift_json():
    # zwei Lifte am Brocken-Buckel (Sessellift, Schlepplift) und ein zu kurzer Seillift
    L = [('chair_lift', [(51.735, 10.585), (51.772, 10.598)]), ('t-bar', [(51.80, 10.70), (51.79, 10.665)]), ('rope_tow', [(51.76, 10.55), (51.7602, 10.5503)])]
    return {'version': 0.6, 'elements': [{'type': 'way', 'id': 7000 + i, 'tags': {'aerialway': k, 'name': f'Lift {i}'}, 'geometry': [{'lat': a, 'lon': b} for a, b in pts]} for i, (k, pts) in enumerate(L)]}

def poi_json():
    # Testgipfel und -orte um den Harz
    pk = [(51.80, 10.62, 'Brocken', '1141'), (51.76, 10.55, 'Wurmberg', '971'), (51.70, 10.80, 'Achtermann', '925 m'), (51.62, 10.40, 'Ravensberg', None)]
    pl = [(51.84, 10.78, 'Wernigerode', 'town', '32000'), (51.90, 10.43, 'Goslar', 'town', '50000'), (51.72, 10.92, 'Blankenburg', 'town', None), (51.55, 10.25, 'Herzberg', 'town', '12000')]
    el = []
    for i, (la, lo, n, e) in enumerate(pk):
        t = {'natural': 'peak', 'name': n}
        if e: t['ele'] = e
        el.append({'type': 'node', 'id': 9000 + i, 'lat': la, 'lon': lo, 'tags': t})
    for i, (la, lo, n, k, pop) in enumerate(pl):
        t = {'place': k, 'name': n}
        if pop: t['population'] = pop
        el.append({'type': 'node', 'id': 9100 + i, 'lat': la, 'lon': lo, 'tags': t})
    return {'version': 0.6, 'elements': el}

class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def serve():
    handler = functools.partial(H, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.ThreadingTCPServer(('127.0.0.1', 8765), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd

BLANK = None
def blank_png():
    global BLANK
    if BLANK is None:
        bio = io.BytesIO(); Image.new('RGB', (256, 256), (230, 236, 230)).save(bio, 'PNG'); BLANK = bio.getvalue()
    return BLANK

stats = {'tiles': 0, 'overpass': 0, 'ne': 0, 'cdn': 0, 'missing': []}

def route(r):
    url = r.request.url
    m = re.match(r'https://cdn\.jsdelivr\.net/npm/(@[^/]+/[^@/]+|[^@/]+)@[^/]+/(.*)$', url)
    if m:
        p = os.path.join(NM, m.group(1), m.group(2))
        if os.path.isfile(p):
            stats['cdn'] += 1
            ct = 'text/javascript' if p.endswith('.js') else 'application/wasm' if p.endswith('.wasm') else 'text/css' if p.endswith('.css') else 'font/woff' if p.endswith('.woff') else 'application/octet-stream'
            return r.fulfill(status=200, body=open(p, 'rb').read(), headers={'content-type': ct, 'access-control-allow-origin': '*'})
        stats['missing'].append(url); return r.fulfill(status=404, body='')
    m = re.search(r'/geojson/(ne_[a-z0-9_]+)\.geojson$', url)
    if m:
        p = os.path.join(NE, m.group(1) + '.geojson')
        if os.path.isfile(p):
            stats['ne'] += 1
            return r.fulfill(status=200, body=open(p, 'rb').read(), headers={'content-type': 'application/json', 'access-control-allow-origin': '*'})
        stats['missing'].append(url); return r.fulfill(status=404, body='')
    m = re.match(r'https://s3\.amazonaws\.com/elevation-tiles-prod/terrarium/(\d+)/(\d+)/(\d+)\.png', url)
    if m:
        stats['tiles'] += 1
        return r.fulfill(status=200, body=tile_png(*map(int, m.groups())), headers={'content-type': 'image/png', 'access-control-allow-origin': '*'})
    m = re.match(r'https://sg\.geodatenzentrum\.de/gdz_basemapde_3d_gelaende/dgm5_rgb_tiles/(\d+)/(\d+)/(\d+)\.png', url)
    if m:
        stats['dgm5'] = stats.get('dgm5', 0) + 1
        return r.fulfill(status=200, body=dgm5_png(*map(int, m.groups())), headers={'content-type': 'image/png', 'access-control-allow-origin': '*'})
    if 'overpass' in url or 'kumi.systems' in url or 'mail.ru' in url:
        stats['overpass'] += 1
        body = r.request.post_data or ''
        if 'aerialway' in body:
            stats['lift'] = stats.get('lift', 0) + 1
            return r.fulfill(status=200, body=json.dumps(lift_json()), headers={'content-type': 'application/json', 'access-control-allow-origin': '*'})
        if 'peak' in body or 'place' in body:
            stats['poi'] = stats.get('poi', 0) + 1
            return r.fulfill(status=200, body=json.dumps(poi_json()), headers={'content-type': 'application/json', 'access-control-allow-origin': '*'})
        return r.fulfill(status=200, body=json.dumps(overpass_json()), headers={'content-type': 'application/json', 'access-control-allow-origin': '*'})
    if 'tile.openstreetmap.org' in url:
        return r.fulfill(status=200, body=blank_png(), headers={'content-type': 'image/png'})
    if 'nominatim' in url:
        return r.fulfill(status=200, body=json.dumps([{'lat': '51.78', 'lon': '10.62', 'display_name': 'Harz, Deutschland', 'name': 'Harz', 'boundingbox': ['51.5', '52.05', '10.1', '11.6']}]), headers={'content-type': 'application/json', 'access-control-allow-origin': '*'})
    if url.startswith('http://127.0.0.1'):
        return r.continue_()
    stats['missing'].append(url)
    return r.fulfill(status=404, body='')

def main():
    httpd = serve()
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'])
        if SZ == 'mobil':
            ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, accept_downloads=True)
        else:
            ctx = b.new_context(viewport={'width': 1400, 'height': 900}, accept_downloads=True)
        ctx.route('**/*', route)
        page = ctx.new_page()
        logs = []
        page.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
        page.on('pageerror', lambda e: logs.append(f'pageerror: {e}'))
        page.goto('http://127.0.0.1:8765/index.html')
        page.wait_for_function('window.__topo && window.__topo.preview')
        page.evaluate('localStorage.clear()')
        if SZ == 'gebirge':
            page.fill('#q', 'Harz'); page.click('#btnSearch')
            page.wait_for_selector('#results li'); page.click('#results li')
            page.fill('#km', '60'); page.dispatch_event('#km', 'change')
            page.click('#st3 summary')
        elif SZ == 'real':
            page.fill('#q', 'Harz'); page.click('#btnSearch')
            page.wait_for_selector('#results li'); page.click('#results li')
            page.fill('#km', '60'); page.dispatch_event('#km', 'change')
            page.click('#st3 summary'); page.click('#factorChips button[data-f="1"]')
        elif SZ == 'amtlich':
            page.fill('#q', 'Harz'); page.click('#btnSearch')
            page.wait_for_selector('#results li'); page.click('#results li')
            page.fill('#km', '12'); page.dispatch_event('#km', 'change')
            page.click('#st3 summary')
        elif SZ == 'v2':
            # Version 2: GPX-Strecke (farbig), Höhenstufe (seit 3.0 statt steiler Hänge), Schlüssellöcher, Standfüße
            gpx = os.path.join(OUT, 'testrunde.gpx')
            pts = []
            for k in range(0, 361, 2):
                a = math.radians(k)
                lat = 51.79 + 0.05 * math.sin(a); lon = 10.60 + 0.09 * math.cos(a)
                ele = float(elev(np.array(lat), np.array(lon)))
                t = 1786784400 + k * 20
                pts.append(f'<trkpt lat="{lat:.6f}" lon="{lon:.6f}"><ele>{ele:.1f}</ele><time>{time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))}</time></trkpt>')
            open(gpx, 'w').write('<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Brockenrunde</name><trkseg>' + ''.join(pts) + '</trkseg></trk></gpx>')
            page.fill('#q', 'Harz'); page.click('#btnSearch')
            page.wait_for_selector('#results li'); page.click('#results li')
            page.click('#stG summary')
            page.set_input_files('#gpxFile', gpx)
            page.wait_for_function("document.getElementById('gpxInfo').textContent.includes('Brockenrunde')")
            page.click('#st3 summary'); page.check('#snowOn')
            page.fill('#snowMn', '900'); page.dispatch_event('#snowMn', 'change')
            page.click('#st5 summary'); page.check('#keyOn'); page.check('#feetOn')
            page.fill('#textBottom', 'HARZ 2026'); page.dispatch_event('#textBottom', 'change')
        elif SZ == 'europa':
            page.evaluate("""() => { const S = window.__topo; S.params.center = { lat: 50.5, lon: 12.0 }; }""")
            page.click('#kmPresets button[data-km="4000"]')
            page.fill('#name', 'Europa'); page.dispatch_event('#name', 'change')
            page.click('#st5 summary'); page.fill('#textTop', 'EUROPA'); page.dispatch_event('#textTop', 'change')
        elif SZ == 'kreis':
            page.evaluate("""() => { const S = window.__topo; S.params.center = { lat: 46.6, lon: 10.0 }; }""")
            page.fill('#km', '300'); page.dispatch_event('#km', 'change')
            page.click('#st2 summary'); page.click('#shape button[data-v="circle"]')
            page.click('#st6 summary'); page.select_option('#preset', 'klassisch')
        elif SZ == 'v3':
            # Europa ohne Afrika und Inseln (nur Landmasse in der Mitte, Großbritannien wieder dazu),
            # zwei Höhenstufen, Gipfel und Orte (Natural Earth), Herz bei Rostock
            page.evaluate("""() => { const S = window.__topo; S.params.center = { lat: 50.5, lon: 12.0 }; }""")
            page.click('#kmPresets button[data-km="4000"]')
            page.fill('#name', 'Europa'); page.dispatch_event('#name', 'change')
            page.click('#btnLandMid')
            page.wait_for_function("window.__topo.lands && !window.__topo.busy", timeout=120000)
            lands = page.evaluate("() => window.__topo.lands.comps.map((c) => ({ id: c.id, area: Math.round(c.area), dropped: c.dropped, seed: c.seed }))")
            print('Landmassen', len(lands), 'aus', sum(1 for c in lands if c['dropped']), lands[:6])
            # Großbritannien (größte ausgeblendete Landmasse nördlich von 50°) antippen
            gb = max((c for c in lands if c['dropped'] and c['seed']['lat'] > 50 and c['seed']['lon'] < 2), key=lambda c: c['area'])
            pt = page.evaluate("(s) => { const m = window.__topoMap; const p = m.latLngToContainerPoint([s.lat, s.lon]); const r = document.getElementById('map').getBoundingClientRect(); return [p.x + r.left, p.y + r.top]; }", gb['seed'])
            page.mouse.click(pt[0], pt[1])
            print('nach Klick', page.evaluate("() => JSON.stringify(window.__topo.params.land).slice(0, 300)"))
            page.screenshot(path=f'{OUT}/ui_{SZ}_landmassen.png')
            page.click('#st3 summary'); page.check('#snowOn'); page.check('#rockOn')
            page.click('#stP summary'); page.check('#pkOn'); page.check('#plOn'); page.check('#mkOn')
            page.evaluate("() => { const S = window.__topo; S.params.mark.lat = 54.09; S.params.mark.lon = 12.13; }")
            page.click('#st5 summary'); page.fill('#textTop', 'EUROPA'); page.dispatch_event('#textTop', 'change')
        elif SZ == 'gipfel':
            page.fill('#q', 'Harz'); page.click('#btnSearch')
            page.wait_for_selector('#results li'); page.click('#results li')
            page.fill('#km', '50'); page.dispatch_event('#km', 'change')
            page.click('#st3 summary'); page.check('#snowOn')
            page.fill('#snowMn', '850'); page.dispatch_event('#snowMn', 'change')
            page.click('#stP summary'); page.check('#pkOn'); page.check('#plOn'); page.check('#mkOn'); page.click('#mkShape button[data-v="star"]')
        elif SZ == 'mobil':
            # Handy: Küste mit Inseln (Natural Earth), Insel antippen, Höhenstufe, Bauen mit Detailgrad „mittel“
            page.evaluate("""() => { const S = window.__topo; S.params.center = { lat: 54.45, lon: 13.2 }; }""")
            page.screenshot(path=f'{OUT}/ui_{SZ}_start.png')
            page.tap('#st1 summary') if not page.evaluate("document.getElementById('st1').open") else None
            page.fill('#km', '140'); page.dispatch_event('#km', 'change')
            page.fill('#name', 'Ostsee'); page.dispatch_event('#name', 'change')
            page.tap('#btnLand')
            page.wait_for_function("window.__topo.lands && !window.__topo.busy", timeout=120000)
            lands = page.evaluate("() => window.__topo.lands.comps.map((c) => ({ id: c.id, area: Math.round(c.area), dropped: c.dropped, seed: c.seed }))")
            print('Landmassen', len(lands), [(c['area'], round(c['seed']['lat'], 2), round(c['seed']['lon'], 2)) for c in lands[:8]])
            page.screenshot(path=f'{OUT}/ui_{SZ}_landmassen.png')
            # zweitgrößte Landmasse (Insel) antippen
            isl = sorted(lands, key=lambda c: -c['area'])[1]
            pt = page.evaluate("(s) => { const m = window.__topoMap; const p = m.latLngToContainerPoint([s.lat, s.lon]); const r = document.getElementById('map').getBoundingClientRect(); return [p.x + r.left, p.y + r.top]; }", isl['seed'])
            page.touchscreen.tap(pt[0], pt[1])
            time.sleep(0.3)
            print('nach Antippen', page.evaluate("() => JSON.stringify(window.__topo.params.land)"))
            page.screenshot(path=f'{OUT}/ui_{SZ}_insel_aus.png')
            page.tap('#st3 summary'); page.check('#snowOn'); page.check('#snowPeaks')
            time.sleep(0.5)
            page.screenshot(path=f'{OUT}/ui_{SZ}_relief.png')
            page.evaluate("document.getElementById('snowBox').scrollIntoView({ block: 'center' })")
            time.sleep(0.3)
            ov3 = page.evaluate("""() => [...document.querySelectorAll('#st3 *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.id || e.tagName).slice(0, 5)""")
            print('Relief zu breit', ov3)
            page.screenshot(path=f'{OUT}/ui_{SZ}_schnee.png')
            page.tap('#st6 summary')
            time.sleep(0.5)
            page.screenshot(path=f'{OUT}/ui_{SZ}_farben.png')
            ov = page.evaluate("""() => { const w = document.documentElement.scrollWidth; return { scrollWidth: w, inner: innerWidth, wide: [...document.querySelectorAll('#side *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 5).map((e) => e.id || e.tagName) }; }""")
            print('Breite', ov)
        elif SZ == 'v4':
            # Alpen 300 km, Vorlage Alpin (Grün, Blau, Fels grau, Weiß), Schnee und Fels automatisch, Höhen vorab prüfen
            page.evaluate("""() => { const S = window.__topo; S.params.center = { lat: 46.6, lon: 10.0 }; }""")
            page.fill('#km', '300'); page.dispatch_event('#km', 'change')
            page.fill('#name', 'Alpen'); page.dispatch_event('#name', 'change')
            page.click('#st6 summary'); page.select_option('#preset', 'alpin')
            page.click('#st3 summary')
            page.click('#btnHeights')
            page.wait_for_function("window.__topo.heights && !window.__topo.busy", timeout=120000)
            print('Vorab', page.inner_text('#snowInfo'), '|', page.inner_text('#rockInfo'), '|', page.inner_text('#heightInfo'))
            page.fill('#snowM', '2500'); page.dispatch_event('#snowM', 'input')
            print('Regler 2500', page.inner_text('#snowInfo'))
            page.click('#snowMode button[data-v="auto"]')
            print('wieder automatisch', page.evaluate("() => JSON.stringify(window.__topo.params.snow)"))
            page.screenshot(path=f'{OUT}/ui_{SZ}_relief.png')
        elif SZ == 'lifte':
            # Harz 30 km: Skilifte (Schlepplifte aus und wieder an), Schnee automatisch (2.400 m) mit „Gipfel trotzdem weiß“
            page.fill('#q', 'Harz'); page.click('#btnSearch')
            page.wait_for_selector('#results li'); page.click('#results li')
            page.fill('#km', '30'); page.dispatch_event('#km', 'change')
            page.click('#st3 summary'); page.check('#snowPeaks')
            page.click('#stP summary'); page.check('#liftOn')
            print('Farben', page.evaluate("() => JSON.stringify({ f: window.__topo.params.filaments.map((f) => f.label + ' ' + f.kind), s: window.__topo.params.slots })"))
        page.screenshot(path=f'{OUT}/ui_{SZ}_vorher.png')
        t0 = time.time()
        page.click('#btnBuild') if SZ != 'mobil' else page.tap('#btnBuild')
        page.wait_for_function("!document.getElementById('out').hidden || !document.getElementById('err').hidden", timeout=240000)
        dt = time.time() - t0
        err = page.text_content('#err') if page.is_visible('#err') else ''
        stats_txt = page.inner_text('#stats') if page.is_visible('#out') else ''
        warns = page.inner_text('#warns') if page.is_visible('#out') else ''
        credits = page.text_content('#credits') or ''
        time.sleep(1.0)
        page.screenshot(path=f'{OUT}/ui_{SZ}_3d.png')
        meta = page.evaluate("() => window.__topo.built && JSON.stringify({ zones: window.__topo.built.meta.zones, lifts: window.__topo.built.meta.lifts, land: window.__topo.built.meta.land, poi: window.__topo.built.meta.poi, mark: window.__topo.built.meta.mark, cell: window.__topo.built.meta.cell, detail: window.__topo.built.detail })")
        print('Meta', meta)
        files = {}
        if not err:
            for btn, name in [('#dl3mf', '3mf'), ('#dlStl', 'zip'), ('#dlRep', 'txt')]:
                with page.expect_download(timeout=120000) as d:
                    page.click(btn)
                path = f'{OUT}/browser_{SZ}.{name}'
                d.value.save_as(path)
                files[name] = os.path.getsize(path)
        page.click('.tabs button[data-tab="map"]'); time.sleep(0.5)
        page.screenshot(path=f'{OUT}/ui_{SZ}_karte.png')
        gpxinfo = page.text_content('#gpxInfo') or ''
        print(json.dumps({'gpx': gpxinfo[:220], 'szenario': SZ, 'sekunden': round(dt, 1), 'fehler': err, 'dateien': files, 'stats': stats_txt, 'hinweise': warns, 'quellen': credits[:200], 'abrufe': {k: v for k, v in stats.items() if k != 'missing'}, 'fehlend': stats['missing'][:8], 'konsole': [l for l in logs if 'error' in l.lower()][:10]}, ensure_ascii=False, indent=1))
        b.close()
    httpd.shutdown()

main()

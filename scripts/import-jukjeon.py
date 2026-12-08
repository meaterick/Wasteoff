"""Build the offline map from OSM map XML, DKU facilities JSON, and N37E127.hgt.gz."""
import array
import gzip
import json
import math
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

WEST, EAST, SOUTH, NORTH = -325, 765, -1075, 235
STEP = 10
HORIZON = {'left': -2600, 'right': 3500, 'back': -4000, 'front': 2400}
# Local east/north meters with the existing gameplay parcel set just north of the DKU entrance.
LAT, LON = 37.323476641, 127.12550096
LAT_M, LON_M = 111191, 88530
EAST_OFFSET, NORTH_OFFSET = 15, 31


def coordinates(lat, lon):
    return [round((lon - LON) * LON_M - EAST_OFFSET, 1),
            round((lat - LAT) * LAT_M - NORTH_OFFSET, 1)]


def inside(point, margin=0):
    x, z = point
    return WEST - margin <= x <= EAST + margin and SOUTH - margin <= z <= NORTH + margin


def tags(element):
    return {tag.get('k'): tag.get('v') for tag in element.findall('tag')}


def sample_heightmap(file):
    with gzip.open(file, 'rb') as raw:
        raster = array.array('h')
        raster.frombytes(raw.read())
    if sys.byteorder == 'little':
        raster.byteswap()
    size = math.isqrt(len(raster))
    if size * size != len(raster):
        raise ValueError('SRTM file must contain a square 16-bit elevation raster')

    def height(x, z):
        lat = LAT + (z + NORTH_OFFSET) / LAT_M
        lon = LON + (x + EAST_OFFSET) / LON_M
        col = (lon - 127) * (size - 1)
        row = (38 - lat) * (size - 1)
        c, r = int(col), int(row)
        dx, dy = col - c, row - r
        samples = [raster[r * size + c], raster[r * size + c + 1],
                   raster[(r + 1) * size + c], raster[(r + 1) * size + c + 1]]
        if min(samples) == -32768:
            raise ValueError('Elevation tile contains a void in the campus area')
        a, b, c, d = samples
        return round((a * (1 - dx) + b * dx) * (1 - dy) + (c * (1 - dx) + d * dx) * dy, 1)

    def grid(bounds, step):
        rows = [[height(x, z) for x in range(bounds['left'], bounds['right'] + 1, step)]
                for z in range(bounds['back'], bounds['front'] + 1, step)]
        return {**bounds, 'step': step, 'cols': len(rows[0]), 'samples': [value for row in rows for value in row]}

    campus = {'left': WEST, 'right': EAST, 'back': SOUTH, 'front': NORTH}
    return {'originAltitude': height(0, 17), 'campus': grid(campus, STEP), 'horizon': grid(HORIZON, 50)}


def number(value):
    value = value.strip().rstrip('m').strip()
    return float(value) if re.fullmatch(r'[0-9]+(?:\.[0-9]+)?', value) else None


def extract(osm_path, facilities_path, tile_path):
    root = ET.parse(osm_path).getroot()
    nodes = {n.get('id'): (coordinates(float(n.get('lat')), float(n.get('lon'))), tags(n))
             for n in root.findall('node')}
    buildings, routes, areas, points = [], [], [], []
    widths = {'tertiary': 12, 'secondary': 15, 'primary': 17, 'residential': 6.8, 'unclassified': 5.8,
              'service': 5.4, 'living_street': 4.5, 'pedestrian': 3.4, 'footway': 2.35, 'steps': 3,
              'cycleway': 2.8, 'path': 1.45, 'track': 3.2}
    for way in root.findall('way'):
        props = tags(way)
        refs = [n.get('ref') for n in way.findall('nd')]
        outline = [nodes[ref][0] for ref in refs if ref in nodes]
        if len(outline) < 2 or not any(inside(point, 15) for point in outline):
            continue
        label = props.get('name:ko', props.get('name', ''))
        source = {'id': int(way.get('id'))}
        if label:
            source['label'] = label
        closed = refs[0] == refs[-1] and len(outline) == len(refs) and len(outline) >= 4
        highway = props.get('highway')
        leisure = props.get('leisure')
        natural = props.get('natural')
        if closed and props.get('building') not in (None, 'no', 'roof'):
            shape = {**source, 'outline': outline[:-1], 'use': props['building']}
            for key, tag in [('levels', 'building:levels'), ('height', 'height')]:
                value = number(props.get(tag, ''))
                if value and value > 0:
                    shape[key] = value
            buildings.append(shape)
        if closed and not props.get('building'):
            kind = ('campus' if props.get('amenity') == 'university' else
                    'parking' if props.get('amenity') == 'parking' else
                    'water' if natural == 'water' else 'wood' if natural == 'wood' else
                    'park' if leisure == 'park' else 'pitch' if leisure == 'pitch' else
                    'paved' if highway == 'pedestrian' and (props.get('area') == 'yes' or props.get('place') == 'square')
                    else None)
            if kind:
                areas.append({**source, 'outline': outline[:-1], 'kind': kind, 'use': props.get('sport', '')})
                continue
        if highway in widths and props.get('tunnel') != 'yes':
            lanes = number(props.get('lanes', ''))
            width = number(props.get('width', '')) or (min(lanes * 3.1, 22) if lanes else
                    3.35 if props.get('service') in ('parking_aisle', 'driveway') else widths[highway])
            segment = []
            for ref in [*refs, None]:
                if ref in nodes:
                    segment.append(nodes[ref][0])
                else:
                    if len(segment) >= 2:
                        route = {**source, 'points': segment, 'width': width, 'kind': highway}
                        if props.get('footway') == 'crossing':
                            route['crossing'] = True
                        if props.get('bridge') == 'yes':
                            route['bridge'] = True
                        routes.append(route)
                    segment = []
    for ident, (point, props) in nodes.items():
        label = props.get('name:ko', props.get('name', ''))
        kind = ('tower' if label == '상징탑' else 'statue' if props.get('tourism') == 'artwork' else
                'bus' if props.get('highway') == 'bus_stop' else 'crossing' if props.get('highway') == 'crossing' else None)
        if kind and inside(point):
            points.append({'id': int(ident), 'at': point, 'label': label, 'kind': kind})
    facilities = json.loads(Path(facilities_path).read_text())['data']
    return {
        'bounds': {'left': WEST, 'right': EAST, 'back': SOUTH, 'front': NORTH},
        'buildings': buildings, 'routes': routes, 'areas': areas, 'points': points,
        'facilities': [{'id': int(f['id']), 'label': f['name'], 'at': coordinates(f['lat'], f['lng'])}
                       for f in facilities if f['type'] == 'facility'],
        'elevation': sample_heightmap(tile_path),
    }


if __name__ == '__main__':
    if len(sys.argv) != 5:
        sys.exit('Usage: import-jukjeon.py map.osm facilities.json N37E127.hgt.gz output.json')
    result = extract(*sys.argv[1:4])
    # A line per feature keeps the checked-in derivative readable without bloating the bundle.
    parts = []
    for key, value in result.items():
        encoded = ',\n    '.join(json.dumps(item, ensure_ascii=False, separators=(',', ':')) for item in value) if isinstance(value, list) else ''
        part = '[\n    ' + encoded + '\n  ]' if isinstance(value, list) else json.dumps(value, ensure_ascii=False, separators=(',', ':'))
        parts.append(f'  "{key}": {part}')
    Path(sys.argv[4]).write_text('{\n' + ',\n'.join(parts) + '\n}\n', encoding='utf-8')

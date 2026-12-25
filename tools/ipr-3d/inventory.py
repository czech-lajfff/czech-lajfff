"""Počet unikátních ID_BUD podle středů obálek v herním polygonu EPSG:5514."""
import argparse
import hashlib
import json
from pathlib import Path
import struct
from zipfile import ZipFile


def objects(raw, archives, types):
    bounds = {}
    files = []
    for item in archives:
        path = raw / (item['name'] + '.zip')
        if path.stat().st_size != item['bytes']:
            raise ValueError(f'Jiná velikost archivu: {path}')
        with path.open('rb') as binary:
            sha = hashlib.file_digest(binary, 'sha256').hexdigest()
        if sha != item['sha256']:
            raise ValueError(f'Jiný otisk archivu: {path}')
        with ZipFile(path) as archive:
            shp, = (n for n in archive.namelist() if n.lower().endswith('.shp'))
            dbf = archive.read(shp[:-4] + '.dbf')
            rows, head, stride = struct.unpack_from('<IHH', dbf, 4)
            fields, start = {}, 1
            for field in range(32, head - 1, 32):
                name = dbf[field:field + 11].split(b'\0')[0].decode('ascii')
                width = dbf[field + 16]
                fields[name] = (start, width)
                start += width
            if stride != start or len(dbf) < head + stride * rows:
                raise ValueError(f'Neúplné DBF: {path}')
            id_at, id_width = fields['ID_BUD']
            type_at, type_width = fields['TYP']
            ids = set()
            with archive.open(shp) as shapes:
                if struct.unpack_from('<I', shapes.read(100), 32)[0] != 15:
                    raise ValueError(f'Očekáván PolygonZ: {path}')
                for row in range(rows):
                    _, halfwords = struct.unpack('>II', shapes.read(8))
                    data = shapes.read(halfwords * 2)
                    if len(data) != halfwords * 2:
                        raise ValueError(f'Neúplný záznam SHP: {path}')
                    offset = head + row * stride
                    kind = dbf[offset + type_at:offset + type_at + type_width].strip()
                    if dbf[offset] != 32 or kind not in types:
                        continue
                    if struct.unpack_from('<I', data)[0] == 0:
                        continue
                    number = int(dbf[offset + id_at:offset + id_at + id_width])
                    a, b, c, d = struct.unpack_from('<4d', data, 4)
                    ids.add(number)
                    if number in bounds:
                        x0, y0, x1, y1 = bounds[number]
                        a, b, c, d = min(a, x0), min(b, y0), max(c, x1), max(d, y1)
                    bounds[number] = a, b, c, d
                if shapes.read(1):
                    raise ValueError(f'Počty SHP a DBF nesouhlasí: {path}')
        files.append({'file': path.name, 'bytes': path.stat().st_size, 'sha256': sha, 'ids': len(ids)})
    return bounds, files


def contains(ring, x, y):
    inside = False
    for (a, b), (c, d) in zip(ring, ring[1:] + ring[:1]):
        if (b > y) != (d > y) and x < a + (c - a) * (y - b) / (d - b):
            inside = not inside
    return inside


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('catalog', type=Path, help='JSON s kladem listů a polygonem extent')
    parser.add_argument('raw', type=Path, help='lokální adresář s archivy ZIP')
    args = parser.parse_args()
    catalog = json.loads(args.catalog.read_text())
    archives = [s for s in catalog['sheets'] if s.get('url')]
    result = {}
    for key, paths, types in (
        ('buildings', archives, {b'Strecha', b'Stena'}),
        ('bridges', [catalog['bridges']], {b'Most'}),
    ):
        bounds, files = objects(args.raw, paths, types)
        inside = [i for i, (a, b, c, d) in bounds.items() if contains(catalog['extent'], (a + c) / 2, (b + d) / 2)]
        result[key] = {'allIds': len(bounds), 'inside': len(inside), 'archives': files}
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()

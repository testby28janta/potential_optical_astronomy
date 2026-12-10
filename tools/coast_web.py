"""Ghi data/base/bo_bien.json: bờ biển Việt Nam (lớp duong_bo_bien) và bờ biển các nước láng giềng
(trường bo_bien của nuoc_lang_gieng, tính bằng mkcoast.py), WGS 84, rút gọn đỉnh 500 m (láng giềng 1 500 m như lang_gieng.json), cắt theo vùng bản đồ web, gộp thành một MultiLineString."""
import json, sys
from osgeo import ogr, osr


def write_coast(gp, dst, src_srs, simp=500, simp_nb=1500, bbox=(92, -2, 128, 32)):
    s = osr.SpatialReference(); s.ImportFromProj4(src_srs)
    t = osr.SpatialReference(); t.ImportFromEPSG(4326); t.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    tr = osr.CoordinateTransformation(s, t)
    ds = ogr.Open(gp); geoms = []
    for f in ds.GetLayerByName('duong_bo_bien'):
        geoms.append(f.GetGeometryRef().SimplifyPreserveTopology(simp))
    for f in ds.GetLayerByName('nuoc_lang_gieng'):
        w = f.GetField('bo_bien')
        if w and 'EMPTY' not in w.upper():
            geoms.append(ogr.CreateGeometryFromWkt(w).SimplifyPreserveTopology(simp_nb))
    box = ogr.CreateGeometryFromWkt('POLYGON(({0} {1},{2} {1},{2} {3},{0} {3},{0} {1}))'.format(*bbox))  # vùng bản đồ web, rộng hơn khung xem
    lines = []
    for g in geoms:
        g.Transform(tr); g = g.Intersection(box)
        for i in range(max(g.GetGeometryCount(), 1)):
            part = g.GetGeometryRef(i) if g.GetGeometryCount() else g
            pts = [(round(x, 3), round(y, 3)) for x, y, *_ in part.GetPoints() or []]
            pts = [q for k, q in enumerate(pts) if k == 0 or q != pts[k - 1]]
            if len(pts) > 1:
                lines.append(pts)
    gj = {'type': 'FeatureCollection', 'features': [{'type': 'Feature', 'properties': {}, 'geometry': {'type': 'MultiLineString', 'coordinates': lines}}]}
    json.dump(gj, open(dst, 'w'), separators=(',', ':'))
    return len(lines)


if __name__ == '__main__':
    print(write_coast(*sys.argv[1:4]))

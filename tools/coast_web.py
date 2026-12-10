"""Ghi data/base/bo_bien.json: bờ biển và đảo của Việt Nam (lớp duong_bo_bien), WGS 84, rút gọn đỉnh 500 m,
gộp thành một MultiLineString."""
import json, sys
from osgeo import ogr, osr


def write_coast(gp, dst, src_srs, simp=500):
    s = osr.SpatialReference(); s.ImportFromProj4(src_srs)
    t = osr.SpatialReference(); t.ImportFromEPSG(4326); t.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    tr = osr.CoordinateTransformation(s, t)
    lines = []
    ds = ogr.Open(gp)  # giữ tham chiếu, nếu không lớp bị giải phóng giữa vòng lặp
    for f in ds.GetLayerByName('duong_bo_bien'):
        g = f.GetGeometryRef().SimplifyPreserveTopology(simp); g.Transform(tr)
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

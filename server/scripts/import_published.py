"""Importa mapas já validados (exportados de outro ambiente) e publica cada um como nova versão.

Uso (de dentro de server/, com o .env do ambiente carregado):
  python -m scripts.import_published pacote.json [pasta_de_plantas]

pacote.json: {"malls": [{"id": "...", "name": "...", "map": {...}}]}
pasta_de_plantas: arquivos <mall_id>/<hash>.webp referenciados por /p/<mall_id>/floors/<hash>.webp
Nada é publicado se o validador apontar erro; usuários não são importados (crie com scripts.create_admin).
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

from sqlalchemy import func, select

from app.config import load_settings
from app.db import Base, make_engine, make_session_factory
from app.models import Mall, MapVersion
from app.publish import build_package, set_latest, write_version_file
from app.validator import validate_map


def main(pkg_path: str, images_dir: str | None = None) -> int:
    s = load_settings()
    engine = make_engine(s.database_url)
    Base.metadata.create_all(engine)
    factory = make_session_factory(engine)
    data = json.loads(Path(pkg_path).read_text(encoding="utf-8"))
    failed = 0
    for item in data["malls"]:
        mall_id, name, m = item["id"], item["name"], item["map"]
        m["id"] = mall_id
        # plantas que moram na pasta do shopping
        for f in m.get("floors", []):
            url = f.get("backgroundImage") or ""
            prefix = f"/p/{mall_id}/floors/"
            if url.startswith(prefix) and images_dir:
                src = Path(images_dir) / mall_id / url[len(prefix):]
                dst = s.public_dir / "p" / mall_id / "floors" / url[len(prefix):]
                dst.parent.mkdir(parents=True, exist_ok=True)
                if src.exists() and not dst.exists():
                    shutil.copyfile(src, dst)
        report = validate_map(m, max_bytes=s.max_package_bytes, mall_id=mall_id, public_dir=s.public_dir)
        if not report["ok"]:
            failed += 1
            print(f"[{mall_id}] NÃO publicado: " + "; ".join(e["code"] + " " + e["message"] for e in report["errors"][:5]))
            continue
        with factory() as db:
            mall = db.get(Mall, mall_id)
            if mall is None:
                mall = Mall(id=mall_id, name=name, status="draft", draft_json=m, draft_rev=1, draft_updated_by="importação")
                db.add(mall)
            else:
                mall.name, mall.draft_json, mall.draft_rev = name, m, mall.draft_rev + 1
            db.flush()
            version = (db.execute(select(func.max(MapVersion.version)).where(MapVersion.mall_id == mall_id)).scalar() or 0) + 1
            package = build_package(mall_id, version, m)
            write_version_file(s.public_dir, mall_id, version, package)
            db.add(MapVersion(mall_id=mall_id, version=version, package_json=package, content_hash=package["contentHash"],
                              note="Importado", published_by="importação"))
            mall.live_version, mall.status = version, "active"
            db.commit()
        set_latest(s.public_dir, mall_id, version)
        print(f"[{mall_id}] publicado v{version} · avisos: {', '.join(sorted({w['code'] for w in report['warnings']})) or 'nenhum'}")
    return 1 if failed else 0


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None))

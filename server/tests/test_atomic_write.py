from concurrent.futures import ThreadPoolExecutor

from app.images import store_floor_image
from app.publish import atomic_write


def test_concurrent_atomic_writes_same_file(tmp_path):
    """Duas requisições no mesmo processo gravando o mesmo arquivo não podem se atropelar (bug do .tmp por pid)."""
    target = tmp_path / "p" / "x" / "latest.json"
    payloads = [f'{{"v": {i}}}'.encode() for i in range(16)]
    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(lambda d: atomic_write(target, d), payloads))
    assert target.read_bytes() in payloads
    assert not list(target.parent.glob("*.tmp"))


def test_same_floor_image_twice_is_idempotent(tmp_path):
    data = b"RIFF-fake-webp-bytes"
    with ThreadPoolExecutor(max_workers=4) as pool:
        urls = list(pool.map(lambda _: store_floor_image(tmp_path, "mall-a", data), range(8)))
    assert len(set(urls)) == 1
    files = list((tmp_path / "p" / "mall-a" / "floors").iterdir())
    assert [f.read_bytes() for f in files] == [data]

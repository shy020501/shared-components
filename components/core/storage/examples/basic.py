from pathlib import Path
from tempfile import TemporaryDirectory

from shared_storage import LocalStorage, Storage


def round_trip(storage: Storage, folder: Path) -> None:
    source = folder / "source"
    source.write_bytes(b"hello")
    storage.put_file("reports/latest", source)
    result = folder / "result"
    storage.download_to("reports/latest", result)
    assert source.read_bytes() == result.read_bytes() == b"hello"
    storage.put("status", b"ready")
    storage.put("status", b"downloaded", overwrite=True)
    assert storage.exists("status") and storage.get("status") == b"downloaded"
    print(f"stored {storage.stat('reports/latest').size_bytes} bytes")
    assert storage.delete("status")
    assert not storage.exists("status")


with TemporaryDirectory() as tmp:
    folder = Path(tmp)
    round_trip(LocalStorage(folder / "objects"), folder)

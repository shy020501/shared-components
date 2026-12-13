"""Explicit Linux container probe, invoked by verify_docker.sh only."""

import hashlib
import os
import platform
import re
import resource
import sys
from pathlib import Path
from unittest.mock import patch

from shared_storage import LocalStorage

MIB = 1024 * 1024
ROOT = Path.cwd()
CGROUP = Path("/sys/fs/cgroup")


def digest(path: Path) -> str:
    checksum = hashlib.sha256()
    with path.open("rb") as stream:
        while data := stream.read(MIB):
            checksum.update(data)
    return checksum.hexdigest()


def interrupt(store: LocalStorage) -> None:
    store.put("saved", b"complete")
    source = ROOT / "input"
    with source.open("xb") as stream:
        for _ in range(64):
            stream.write(b"x" * MIB)
    write = os.write

    def stop(fd, data):
        assert write(fd, data) == MIB
        os._exit(73)

    with patch("os.write", stop):
        store.put_file("saved", source, overwrite=True)
    raise AssertionError("expected process interruption")


def recover(store: LocalStorage) -> None:
    assert store.get("saved") == b"complete"
    # The previous container exited. No writer is using this dedicated volume.
    (orphan,) = (ROOT / "objects").glob(".shared-storage-*.tmp")
    assert re.fullmatch(r"\.shared-storage-[0-9a-f]{32}\.tmp", orphan.name)
    assert orphan.stat().st_size == MIB
    assert (ROOT / "input").stat().st_size == 64 * MIB
    (ROOT / "input").unlink()
    orphan.unlink()
    assert store.delete("saved")
    print("restart: previous object preserved, one partial file reclaimed")


def transfer(store: LocalStorage, size_mib: int) -> None:
    source, output = ROOT / "input", ROOT / "output"
    with source.open("xb") as stream:
        for i in range(size_mib):
            stream.write(i.to_bytes(4, "big") * (MIB // 4))
    expected = digest(source)
    read = os.read
    reads = 0

    def bounded_read(fd, size):
        nonlocal reads
        assert size == MIB
        reads += 1
        return read(fd, size)

    with patch("os.read", bounded_read), patch.object(store, "get", side_effect=AssertionError):
        store.put_file("large", source)
        assert reads == size_mib + 1
        reads = 0
        store.download_to("large", output)
        assert reads == size_mib + 1

    # Abort a second transfer after one chunk. The first download must survive.
    write = os.write

    def cancel(fd, block):
        assert write(fd, block) == MIB
        raise InterruptedError

    with patch("os.write", cancel):
        try:
            store.download_to("large", output, overwrite=True)
        except InterruptedError:
            pass
        else:
            raise AssertionError("cancellation was ignored")

    assert store.stat("large").size_bytes == output.stat().st_size == size_mib * MIB
    assert digest(source) == digest(ROOT / "objects/large") == digest(output) == expected
    assert store.delete("large")
    source.unlink()
    output.unlink()
    assert not list(ROOT.rglob(".shared-storage-*"))
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    peak = int((CGROUP / "memory.peak").read_text())
    events = dict(line.split() for line in (CGROUP / "memory.events").read_text().splitlines())
    assert peak <= 256 * MIB
    assert rss < 64 * 1024 and events["oom"] == events["oom_kill"] == "0"
    print(
        f"python={platform.python_version()} arch={platform.machine()} uid={os.getuid()} "
        f"bytes={size_mib * MIB} sha256={expected} chunk={MIB} "
        f"max_rss_kib={rss} cgroup_peak_bytes={peak} limit_bytes={256 * MIB}"
    )


if __name__ == "__main__":
    assert os.getuid() != 0 and int((CGROUP / "memory.max").read_text()) == 256 * MIB
    storage = LocalStorage(ROOT / "objects")
    action = sys.argv[1]
    if action == "interrupt":
        interrupt(storage)
    elif action == "recover":
        recover(storage)
    else:
        transfer(storage, int(action))

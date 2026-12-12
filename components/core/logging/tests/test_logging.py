import json
import logging
import subprocess
import sys
from collections import UserDict
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from io import StringIO
from pathlib import Path
from uuid import uuid4

import pytest
from shared_logging import Logger, create_logger

LEVELS = ["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]


@pytest.mark.parametrize("threshold", LEVELS)
def test_level_boundary_and_one_line_json(threshold):
    stream = StringIO()
    logger = create_logger("작업", level=threshold.lower(), stream=stream)
    assert isinstance(logger, Logger)
    event = "start\r\nend\u2028한글"
    fields = {"name": "other", "timestamp": [1, 2.5, None, True, {}], "fields": "%s"}
    before = datetime.now(timezone.utc)
    try:
        for level in LEVELS:
            assert logger.log(getattr(logging, level), event, **fields) is None
    finally:
        logger.close()
    after = datetime.now(timezone.utc)
    lines = stream.getvalue().splitlines()
    expected = LEVELS[LEVELS.index(threshold) :]
    assert len(lines) == len(expected)
    for line, level in zip(lines, expected, strict=True):
        data = json.loads(line)
        timestamp = datetime.fromisoformat(data.pop("timestamp"))
        assert timestamp.utcoffset() == timedelta(0)
        assert before <= timestamp <= after
        assert data == {"name": "작업", "event": event, "fields": fields, "level": level}


def test_redact_before_encoding_on_both_outputs(tmp_path, capsys):
    path = tmp_path / "events.log"
    stream = StringIO()
    marker = uuid4().hex
    user_keys = ["Api_Key", "Straße"]
    child = UserDict({"ToKeN": marker, "aUtHorIzATion": [marker], "count": 2})
    fields = {
        "pAssWorD": marker,
        "rows": [[child], {"COokiE": marker, "API_KEY": {"data": marker}}],
        "other": (child, {"STRASSE": marker, "token_count": 3}),
    }
    original = deepcopy(fields)
    logger = create_logger("job", stream=stream, file=path, redact_keys=user_keys)
    user_keys.clear()
    try:
        logger.log("info", "received", **fields)
        assert stream.getvalue() == path.read_text(encoding="utf-8")
    finally:
        logger.close()
    assert fields == original
    assert fields["rows"][0][0] is child
    assert not stream.closed
    assert marker not in stream.getvalue()
    masked = {"ToKeN": "***", "aUtHorIzATion": "***", "count": 2}
    assert json.loads(stream.getvalue())["fields"] == {
        "pAssWorD": "***",
        "rows": [[masked], {"COokiE": "***", "API_KEY": "***"}],
        "other": [masked, {"STRASSE": "***", "token_count": 3}],
    }
    assert capsys.readouterr() == ("", "")


def test_reinitialization_does_not_share_handlers_or_options(tmp_path, capsys):
    path = tmp_path / "events.log"
    stream = StringIO()
    first = create_logger("job", stream=stream, file=str(path), redact_keys="code")
    second = create_logger("job", stream=stream, file=path, level=logging.WARNING)
    try:
        second.log("INFO", "ignored", invalid=object())
        first.log("INFO", "first", CODE=1)
        first.close()
        first.close()
        with pytest.raises(RuntimeError, match="closed"):
            first.log("CRITICAL", "closed")
        second.log("warning", "second", CODE=2)
    finally:
        first.close()
        second.close()
    assert not stream.closed
    assert stream.getvalue() == path.read_text(encoding="utf-8")
    records = [json.loads(line) for line in stream.getvalue().splitlines()]
    assert [(r["event"], r["fields"]) for r in records] == [
        ("first", {"CODE": "***"}),
        ("second", {"CODE": 2}),
    ]
    third = create_logger("job", file=path)
    try:
        third.log("INFO", "third")
    finally:
        third.close()
    lines = path.read_text(encoding="utf-8").splitlines()
    assert len(lines) == 3
    assert json.loads(lines[-1])["fields"] == {}
    assert capsys.readouterr() == ("", "")


def test_real_console_file_and_stream_in_fresh_process(tmp_path):
    script = """
import io, json, logging, sys, uuid
from pathlib import Path
root = logging.getLogger()
root.addHandler(logging.StreamHandler(sys.stdout))
host = logging.getLogger("worker")
host.setLevel(logging.ERROR)
def state():
    return [(x.level, x.disabled, x.propagate, list(x.handlers), list(x.filters))
            for x in (root, host)]
before = state()
from shared_logging import create_logger
marker = uuid.uuid4().hex
path = Path(sys.argv[1])
stream = io.StringIO()
for target in ({}, {"file": path}, {"stream": stream}):
    logger = create_logger("worker", redact_keys=["session"], **target)
    try:
        logger.log("DEBUG", "ignored")
        logger.log("INFO", "done", rows=[{"SeSsIoN": marker, "TOKEN": marker}])
    finally:
        logger.close()
    assert state() == before
assert not stream.closed and not sys.stderr.closed
for raw in (stream.getvalue(), path.read_text(encoding="utf-8")):
    assert marker not in raw
    assert json.loads(raw)["fields"]["rows"] == [{"SeSsIoN": "***", "TOKEN": "***"}]
"""
    result = subprocess.run(
        [sys.executable, "-c", script, str(tmp_path / "out.log")],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == ""
    assert len(result.stderr.splitlines()) == 1
    entry = json.loads(result.stderr)
    assert entry["event"] == "done"
    assert entry["fields"]["rows"] == [{"SeSsIoN": "***", "TOKEN": "***"}]


def test_close_releases_actual_file_even_if_stream_write_failed(tmp_path, monkeypatch, capsys):
    path = tmp_path / "events.log"
    opened = []
    original = Path.open

    def track_open(self, *args, **kwargs):
        file = original(self, *args, **kwargs)
        opened.append(file)
        return file

    monkeypatch.setattr(Path, "open", track_open)
    stream = StringIO()
    logger = create_logger("job", file=path, stream=stream)
    assert len(opened) == 1 and not opened[0].closed
    stream.close()
    try:
        with pytest.raises(ValueError):
            logger.log("ERROR", "failed", token=uuid4().hex)
    finally:
        logger.close()
    assert opened[0].closed
    assert path.stat().st_size == 0
    assert capsys.readouterr() == ("", "")


def test_open_failure_is_visible_and_stream_remains_usable(tmp_path):
    stream = StringIO()
    with pytest.raises(FileNotFoundError):
        create_logger("job", file=tmp_path / "missing" / "out.log", stream=stream)
    assert not stream.closed and stream.getvalue() == ""
    stream.write("usable")


@pytest.mark.parametrize(
    ("options", "error"),
    [
        ({"name": " "}, ValueError),
        ({"name": 1}, TypeError),
        ({"level": "unknown"}, ValueError),
        ({"level": 11}, ValueError),
        ({"level": None}, TypeError),
        ({"redact_keys": [1]}, TypeError),
        ({"stream": object()}, TypeError),
    ],
)
def test_invalid_options_do_not_create_files(tmp_path, options, error):
    path = tmp_path / "no.log"
    with pytest.raises(error):
        create_logger(**{"name": "job", **options}, file=path)
    assert not path.exists()


def test_serialization_and_call_errors_write_nothing(tmp_path, capsys):
    path = tmp_path / "events.log"
    stream = StringIO()
    logger = create_logger("job", stream=stream, file=path)
    cycle = []
    cycle.append(cycle)
    try:
        with pytest.raises(ValueError):
            logger.log("invalid", "ignored")
        with pytest.raises(TypeError):
            logger.log("ERROR", 123)
        for bad in (object(), {1: "invalid"}, {1, 2}):
            with pytest.raises(TypeError):
                logger.log("INFO", "invalid", data=bad)
        for bad in (cycle, float("inf"), float("nan")):
            with pytest.raises(ValueError):
                logger.log("INFO", "invalid", data=bad)
        assert stream.getvalue() == path.read_text(encoding="utf-8") == ""
        logger.log("INFO", "ok", token=cycle, password=object())
    finally:
        logger.close()
    assert json.loads(stream.getvalue())["fields"] == {"token": "***", "password": "***"}
    assert capsys.readouterr() == ("", "")


@pytest.mark.parametrize("failure", ["short", "write", "flush"])
def test_output_failures_propagate_without_diagnostics(failure, capsys):
    class BrokenStream(StringIO):
        def write(self, line):
            if failure == "write":
                raise OSError("write")
            return 0 if failure == "short" else super().write(line)

        def flush(self):
            if failure == "flush":
                raise OSError("flush")

    stream = BrokenStream()
    logger = create_logger("job", stream=stream)
    try:
        with pytest.raises(OSError):
            logger.log("ERROR", "failed", password=uuid4().hex)
    finally:
        logger.close()
    assert not stream.closed
    assert capsys.readouterr() == ("", "")


def test_concurrent_output_order_agrees(tmp_path):
    stream = StringIO()
    path = tmp_path / "thread.log"
    logger = create_logger("job", stream=stream, file=path)
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(lambda i: logger.log("INFO", "row", index=i), range(100)))
    finally:
        logger.close()
    assert stream.getvalue() == path.read_text(encoding="utf-8")
    rows = [json.loads(line)["fields"]["index"] for line in stream.getvalue().splitlines()]
    assert sorted(rows) == list(range(100))


def test_direct_construction_preserves_host_stream_and_defaults(monkeypatch):
    stream = StringIO()
    with monkeypatch.context() as context:
        context.setattr(sys, "stderr", stream)
        logger = Logger("job", redact_keys=[])
    try:
        logger.log("INFO", "done", TOKEN=None)
    finally:
        logger.close()
    assert json.loads(stream.getvalue())["fields"] == {"TOKEN": "***"}
    assert not stream.closed


def test_no_fallback_for_unavailable_console(monkeypatch):
    monkeypatch.setattr(sys, "stderr", None)
    with pytest.raises(TypeError, match="text stream"):
        create_logger("job")

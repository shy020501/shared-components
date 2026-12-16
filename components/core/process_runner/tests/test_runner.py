import asyncio
import os
import signal
import subprocess
import sys
import time
from concurrent.futures import CancelledError
from threading import Event

import pytest
from shared_process_runner import Result, run, run_async


def python(code, *args):
    return [sys.executable, "-c", code, *args]


def async_call(argv, **options):
    return asyncio.run(run_async(argv, **options))


@pytest.mark.parametrize("call", [run, async_call])
@pytest.mark.parametrize("status", [0, 7])
def test_execution(call, status, tmp_path, monkeypatch, caplog):
    monkeypatch.setenv("RUNNER_PARENT", "private")
    (tmp_path / "marker").touch()
    command = python(
        """
import os, sys
assert os.path.isfile("marker") and not sys.stdin.read()
assert "RUNNER_PARENT" not in os.environ
sys.stdout.buffer.write(sys.argv[1].encode())
sys.stderr.buffer.write(os.environ["RUNNER_VALUE"].encode())
sys.exit(int(sys.argv[2]))
""",
        "literal $(echo) & *",
        str(status),
    )
    env = {"RUNNER_VALUE": "private"}
    if os.name == "nt":
        env["SystemRoot"] = os.environ["SystemRoot"]
    result = call(command, cwd=tmp_path, env=env)
    assert result == Result(status, b"literal $(echo) & *", b"private", False, False)
    assert "private" not in repr(result) + caplog.text
    assert "literal" not in repr(result) + caplog.text


@pytest.mark.parametrize("call", [run, async_call])
def test_drain_and_stream(call):
    counts = {"stdout": 0, "stderr": 0}

    def consume(name, chunk):
        assert chunk == (b"a" if name == "stdout" else b"b") * len(chunk)
        counts[name] += len(chunk)

    result = call(
        python("""
import sys
for _ in range(32):
    sys.stdout.buffer.write(b'a' * 65536)
    sys.stderr.buffer.write(b'b' * 65536)
"""),
        limit=17,
        timeout=10,
        on_output=consume,
    )
    assert result == Result(0, b"a" * 17, b"b" * 17, True, True)
    assert counts == {"stdout": 2**21, "stderr": 2**21}


def test_limit_boundaries_and_inheritance(monkeypatch):
    monkeypatch.setenv("RUNNER_PARENT", "abc")
    command = python("""
import os, sys
sys.stdout.buffer.write(os.environ["RUNNER_PARENT"].encode())
sys.stderr.buffer.write(b"abcd")
""")
    assert run(command, limit=3) == Result(0, b"abc", b"abc", False, True)
    assert run(command, limit=0) == Result(0, b"", b"", True, True)
    large = run(python("import sys; sys.stdout.buffer.write(b'x' * 1048577)"), timeout=5)
    assert len(large.stdout) == 1048576 and large.stdout_truncated


def test_reject_before_spawn():
    for argv in ([], [""], "command", [1]):
        with pytest.raises((ValueError, TypeError)):
            run(argv)
    for options in ({"limit": -1}, {"timeout": 0}, {"timeout": float("nan")}, {"on_output": 1}):
        with pytest.raises((ValueError, TypeError)):
            run(["missing-program"], **options)
    cancel = Event()
    cancel.set()
    with pytest.raises(CancelledError):
        run(["missing-program"], cancel=cancel)
    with pytest.raises(FileNotFoundError) as exc:
        run(["missing-program", "sensitive"], env={"VALUE": "sensitive"})
    assert "sensitive" not in str(exc.value)
    if os.name == "nt":
        with pytest.raises(ValueError):
            run(["missing.cmd"])


@pytest.fixture
def children(monkeypatch):
    # Retain real handles to check cleanup before garbage collection.
    spawned = []
    popen = subprocess.Popen

    def capture(*args, **kwargs):
        child = popen(*args, **kwargs)
        spawned.append(child)
        return child

    monkeypatch.setattr(subprocess, "Popen", capture)
    yield spawned
    assert spawned
    for child in spawned:
        assert child.returncode is not None
        assert child.stdout.closed and child.stderr.closed
        if os.name == "posix":
            with pytest.raises(ChildProcessError):
                os.waitpid(child.pid, os.WNOHANG)


SLEEP = python("import time; print('ready', flush=True); time.sleep(30)")


@pytest.mark.parametrize("call", [run, async_call])
def test_timeout_and_callback_failure(call, children):
    def fail(name, chunk):
        raise LookupError(name)

    for _ in range(2):
        with pytest.raises(TimeoutError) as exc:
            call([*SLEEP, "sensitive"], timeout=0.1)
        assert "sensitive" not in str(exc.value)
        with pytest.raises(LookupError, match="stdout"):
            call(SLEEP, on_output=fail, timeout=5)
    assert len(children) == 4


def test_async_callback_stop_iteration(children):
    def stop(name, data):
        raise StopIteration

    with pytest.raises(RuntimeError, match="callback stopped"):
        async_call(SLEEP, on_output=stop, timeout=5)


def test_cancel_from_stream(children):
    stop = Event()
    with pytest.raises(CancelledError):
        run(SLEEP, cancel=stop, timeout=5, limit=0, on_output=lambda *_: stop.set())


def test_cancel_async_after_live_output(children):
    async def exercise():
        loop = asyncio.get_running_loop()
        ready = asyncio.Event()

        def notify(name, data):
            loop.call_soon_threadsafe(ready.set)

        task = asyncio.create_task(run_async(SLEEP, timeout=10, on_output=notify))
        await asyncio.wait_for(ready.wait(), 5)
        task.cancel()
        loop.call_soon(task.cancel)
        with pytest.raises(asyncio.CancelledError):
            await task
        assert children[0].returncode is not None

    asyncio.run(exercise())


GROUPS = os.name == "posix" and hasattr(os, "waitid") and hasattr(os, "WNOWAIT")


@pytest.mark.skipif(os.name != "posix", reason="POSIX child status")
def test_reject_ignored_sigchld_before_spawn(monkeypatch):
    monkeypatch.setattr(signal, "getsignal", lambda sig: signal.SIG_IGN)
    with pytest.raises(RuntimeError, match="SIGCHLD"):
        run(["missing-program"])


@pytest.mark.skipif(os.name != "posix", reason="POSIX child status")
def test_direct_child_only_without_wnowait(monkeypatch, children):
    monkeypatch.delattr(os, "WNOWAIT", raising=False)
    monkeypatch.setattr(os, "killpg", lambda *_: pytest.fail("unexpected group signal"))
    assert run(python("raise SystemExit(7)")).returncode == 7
    with pytest.raises(TimeoutError):
        run(SLEEP, timeout=0.1)


@pytest.mark.skipif(not GROUPS, reason="non-reaping waitid")
def test_group_signal_precedes_reap(monkeypatch):
    observed = []

    def check_owner(pid, sig):
        observed.append(os.waitid(os.P_PID, pid, os.WEXITED | os.WNOWAIT | os.WNOHANG))

    monkeypatch.setattr(os, "killpg", check_owner)
    assert run(python("raise SystemExit(7)")).returncode == 7
    assert len(observed) == 1 and observed[0].si_status == 7


@pytest.mark.skipif(os.name != "posix", reason="POSIX child status")
@pytest.mark.parametrize("cancelled", [False, True])
def test_external_reap_never_signals_stale_pid(monkeypatch, children, cancelled, tmp_path):
    stop = Event()
    signals = []
    monkeypatch.setattr(os, "killpg", lambda *args: signals.append(args))
    monkeypatch.setattr(os, "kill", lambda *args: signals.append(args))

    def reap(name, chunk):
        (tmp_path / "done").touch()
        os.waitpid(children[0].pid, 0)
        if cancelled:
            stop.set()

    command = python("""
import os, time
print("x", flush=True)
for _ in range(200):
    if os.path.exists("done"):
        break
    time.sleep(0.01)
""")
    with pytest.raises(ChildProcessError):
        run(command, cwd=tmp_path, on_output=reap, cancel=stop, timeout=5)
    assert not signals


@pytest.mark.skipif(not GROUPS, reason="POSIX process groups with non-reaping waitid")
@pytest.mark.parametrize("leader_waits", [False, True])
def test_group_cleanup_with_inherited_pipes(leader_waits, children, tmp_path):
    import fcntl

    lock = tmp_path / "lock"
    descendant = """
import fcntl, sys, time
file = open(sys.argv[1], "w")
fcntl.flock(file, fcntl.LOCK_EX)
print("ready", flush=True)
time.sleep(30)
"""
    command = python(
        """
import subprocess, sys, time
subprocess.Popen([sys.executable, "-c", sys.argv[1], sys.argv[2]])
if sys.argv[3] == "wait":
    time.sleep(30)
""",
        descendant,
        str(lock),
        "wait" if leader_waits else "exit",
    )
    if not leader_waits:
        # EOF requires closing the write ends inherited by the descendant.
        assert run(command, timeout=5).returncode == 0
        return

    stop = Event()
    with pytest.raises(CancelledError):
        run(command, cancel=stop, on_output=lambda *_: stop.set(), timeout=5)
    # The descendant is reaped by the OS. Its open file lock must be released.
    deadline = time.monotonic() + 2
    with lock.open() as probe:
        while True:
            try:
                fcntl.flock(probe, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    raise
                time.sleep(0.01)

"""Run a local executable with separate byte streams."""

import asyncio
import math
import os
import signal
import subprocess
import time
from collections.abc import Callable, Mapping, Sequence
from concurrent.futures import CancelledError
from contextlib import suppress
from dataclasses import dataclass, field
from threading import Event

from ._pipes import Pipes

__all__ = ["Result", "run", "run_async"]


@dataclass(frozen=True)
class Result:
    returncode: int
    stdout: bytes = field(repr=False)
    stderr: bytes = field(repr=False)
    stdout_truncated: bool
    stderr_truncated: bool


def _finish(proc: subprocess.Popen[bytes], *, abort: bool) -> bool:
    """Reap an exited child, or stop a running one on abort."""
    if os.name == "posix" and hasattr(os, "waitid") and hasattr(os, "WNOWAIT"):
        # WNOWAIT keeps the PID reserved until after the group signal. Check
        # ownership on abort too, since a host may have reaped the child.
        flags = os.WEXITED | os.WNOHANG | os.WNOWAIT
        exited = os.waitid(os.P_PID, proc.pid, flags) is not None
        if not exited and not abort:
            return False
        with suppress(ProcessLookupError):
            os.killpg(proc.pid, signal.SIGKILL)
    elif os.name == "posix":
        # waitpid consumes status. Never target a group from this branch.
        # Popen.poll() would turn a lost child (ECHILD) into a false success.
        pid, status = os.waitpid(proc.pid, os.WNOHANG)
        if pid:
            proc.returncode = os.waitstatus_to_exitcode(status)
            return True
        if not abort:
            return False
        proc.kill()
    elif not abort:
        return proc.poll() is not None
    else:
        proc.kill()
    proc.wait()
    return True


def run(
    argv: Sequence[str],
    *,
    cwd: str | os.PathLike[str] | None = None,
    env: Mapping[str, str] | None = None,
    timeout: float | None = None,
    limit: int = 1_048_576,
    on_output: Callable[[str, bytes], None] | None = None,
    cancel: Event | None = None,
) -> Result:
    """Execute an argument vector and return even nonzero exit codes."""
    if isinstance(argv, (str, bytes)) or not isinstance(argv, Sequence):
        raise TypeError("argv must be a sequence of strings")
    args = tuple(argv)
    if not all(isinstance(arg, str) for arg in args):
        raise TypeError("argv entries must be strings")
    if not args or not args[0]:
        raise ValueError("an executable is required")
    if os.name == "nt" and args[0].lower().endswith((".cmd", ".bat")):
        raise ValueError("batch files are not supported")
    if timeout is not None and (
        isinstance(timeout, bool)
        or not isinstance(timeout, (float, int))
        or not math.isfinite(timeout)
        or timeout <= 0
    ):
        raise ValueError("timeout must be finite and positive")
    if not isinstance(limit, int) or isinstance(limit, bool) or limit < 0:
        raise ValueError("limit must be a nonnegative integer")
    if on_output is not None and not callable(on_output):
        raise TypeError("on_output must be callable")
    if cancel is not None and cancel.is_set():
        raise CancelledError()
    if os.name == "posix" and signal.getsignal(signal.SIGCHLD) == signal.SIG_IGN:
        raise RuntimeError("SIGCHLD must not be ignored")
    buffers = {"stdout": bytearray(), "stderr": bytearray()}
    truncated = set()
    with subprocess.Popen(
        args,
        cwd=cwd,
        env=env,
        shell=False,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        bufsize=0,
        start_new_session=os.name == "posix",
    ) as proc:
        stopped = False
        try:
            deadline = None if timeout is None else time.monotonic() + timeout
            with Pipes(proc.stdout, proc.stderr) as pipes:
                while True:
                    if cancel is not None and cancel.is_set():
                        raise CancelledError()
                    wait = 0.02
                    if deadline is not None:
                        wait = min(wait, deadline - time.monotonic())
                        if wait <= 0:
                            raise TimeoutError("process timed out")
                    # A descendant can hold either pipe open after the leader exits.
                    if not stopped:
                        try:
                            stopped = _finish(proc, abort=False)
                        except ChildProcessError:
                            # ECHILD means the PID is no longer ours. Never retry.
                            stopped = True
                            raise
                    if stopped and not pipes.streams:
                        break
                    for name, chunk in pipes.read(wait):
                        buf = buffers[name]
                        remaining = limit - len(buf)
                        if len(chunk) > remaining:
                            truncated.add(name)
                        buf.extend(chunk[:remaining])
                        if on_output is not None:
                            on_output(name, chunk)
        finally:
            if not stopped:
                _finish(proc, abort=True)

    return Result(
        proc.returncode,
        bytes(buffers["stdout"]),
        bytes(buffers["stderr"]),
        "stdout" in truncated,
        "stderr" in truncated,
    )


async def run_async(
    argv: Sequence[str],
    *,
    cwd: str | os.PathLike[str] | None = None,
    env: Mapping[str, str] | None = None,
    timeout: float | None = None,
    limit: int = 1_048_576,
    on_output: Callable[[str, bytes], None] | None = None,
) -> Result:
    """Run off the event loop."""
    cancel = Event()
    started = Event()

    def execute() -> Result:
        started.set()
        try:
            return run(
                argv,
                cwd=cwd,
                env=env,
                timeout=timeout,
                limit=limit,
                on_output=on_output,
                cancel=cancel,
            )
        except StopIteration as exc:
            # asyncio futures cannot carry StopIteration.
            raise RuntimeError("output callback stopped") from exc

    worker = asyncio.get_running_loop().run_in_executor(None, execute)
    try:
        return await asyncio.shield(worker)
    except asyncio.CancelledError:
        cancel.set()
        if not started.is_set():
            # A queued worker will see cancel before spawning, even if it races us.
            worker.cancel()
        while not worker.done():
            with suppress(asyncio.CancelledError, Exception):
                await asyncio.shield(worker)
        if not worker.cancelled():
            worker.exception()
        raise

import asyncio
import gc
import subprocess
import sys
import weakref
from dataclasses import FrozenInstanceError
from functools import wraps
from pathlib import Path

import pytest
from shared_task_manager import LocalTaskManager, Snapshot


def async_test(test):
    @wraps(test)
    def run(*args, **kwargs):
        async def main():
            await asyncio.wait_for(test(*args, **kwargs), timeout=5)

        asyncio.run(main())

    return run


@pytest.mark.parametrize("limit", [True, False, 0, -1, 1.5, "2", None])
def test_positive_integer_required(limit):
    with pytest.raises(ValueError):
        LocalTaskManager(limit)


def test_requires_one_running_loop():
    manager = LocalTaskManager(1)
    with pytest.raises(RuntimeError):
        manager.submit(lambda report: asyncio.sleep(0))
    asyncio.run(manager.close())
    with pytest.raises(RuntimeError):
        asyncio.run(manager.close())


@async_test
async def test_bad_factory_and_unknown_ids():
    manager = LocalTaskManager(1)
    with pytest.raises(TypeError):
        manager.submit(None)
    for operation in (manager.get, manager.cancel, manager.retry):
        with pytest.raises(KeyError):
            operation("missing")
    await manager.close()


@async_test
async def test_concurrency_limit_and_slot_reuse():
    manager = LocalTaskManager(2)
    entered = asyncio.Queue()
    release = asyncio.Event()
    active = peak = 0

    async def job(report):
        nonlocal active, peak
        active += 1
        peak = max(peak, active)
        entered.put_nowait(None)
        try:
            await release.wait()
        finally:
            active -= 1

    ids = [manager.submit(job) for _ in range(6)]
    assert len(set(ids)) == len(ids)
    assert all(manager.get(key) == Snapshot(key, "queued") for key in ids)
    await entered.get()
    await entered.get()
    states = [manager.get(key).status for key in ids]
    assert states.count("running") == 2
    assert states.count("queued") == 4
    release.set()
    for _ in range(4):
        await entered.get()
    await manager.close()
    assert active == 0 and peak == 2
    assert all(manager.get(key) == Snapshot(key, "succeeded", 100) for key in ids)


@async_test
async def test_progress_detached_result_and_forbidden_retries():
    manager = LocalTaskManager(1)
    ready = asyncio.Event()
    finish = asyncio.Event()
    data = {"items": [1]}
    callbacks = []

    async def job(report):
        callbacks.append(report)
        ready.set()
        await finish.wait()
        return data

    key = manager.submit(job)
    with pytest.raises(ValueError):
        manager.retry(key)
    await ready.wait()
    with pytest.raises(ValueError):
        manager.retry(key)
    report = callbacks[0]
    report(0)
    with pytest.raises(ValueError):
        report(True)
    report(25)
    before = manager.get(key)
    report(25)
    for value in [-1, 24, 101, 25.5, True, "50", None]:
        with pytest.raises(ValueError):
            report(value)
        assert manager.get(key) == before
    report(100)
    assert manager.get(key) == Snapshot(key, "running", 100)
    assert before == Snapshot(key, "running", 25)
    with pytest.raises(FrozenInstanceError):
        before.progress = 50
    finish.set()
    await asyncio.sleep(0)
    assert not manager.cancel(key)
    with pytest.raises(ValueError):
        manager.retry(key)
    with pytest.raises(RuntimeError):
        report(100)
    data["items"].append(2)
    snapshot = manager.get(key)
    assert snapshot == Snapshot(key, "succeeded", 100, {"items": [1]})
    assert "items" not in repr(snapshot)
    snapshot.result["items"].clear()
    await manager.close()
    assert manager.get(key).result == {"items": [1]}


@async_test
async def test_failure_is_sanitized_and_retry_creates_a_new_coroutine(capsys, caplog):
    manager = LocalTaskManager(1)
    attempts = 0
    finished = asyncio.Event()

    async def job(report):
        nonlocal attempts
        attempts += 1
        finished.set()
        if attempts == 1:
            report(33)
            raise RuntimeError("private diagnostic")
        return attempts

    first = manager.submit(job)
    await finished.wait()
    failed = manager.get(first)
    assert failed == Snapshot(first, "failed", 33, error_code="task_failed")
    assert not manager.cancel(first)
    finished.clear()
    second = manager.retry(first)
    assert second != first
    assert manager.get(second) == Snapshot(second, "queued")
    await finished.wait()
    await manager.close()
    assert manager.get(first) == failed
    assert manager.get(second) == Snapshot(second, "succeeded", 100, 2)
    captured = capsys.readouterr()
    assert "private diagnostic" not in repr(failed) + captured.out + captured.err + caplog.text


@async_test
async def test_invalid_progress_and_uncopyable_results_are_failures():
    manager = LocalTaskManager(1)

    async def invalid(report):
        report(-1)

    async def uncopyable(report):
        class Uncopyable:
            def __deepcopy__(self, memo):
                raise TypeError

        return Uncopyable()

    ids = [manager.submit(factory) for factory in (invalid, uncopyable)]
    await asyncio.sleep(0)
    await manager.close()
    for key in ids:
        assert manager.get(key) == Snapshot(key, "failed", error_code="task_failed")


@async_test
async def test_cancel_before_start_and_while_waiting_then_retry():
    manager = LocalTaskManager(1)
    entered = asyncio.Event()
    release = asyncio.Event()
    completed = asyncio.Event()
    calls = 0

    async def hold(report):
        entered.set()
        await release.wait()

    async def job(report):
        nonlocal calls
        calls += 1
        completed.set()

    first = manager.submit(job)
    assert manager.cancel(first)
    manager.submit(hold)
    second = manager.submit(job)
    await entered.wait()
    assert manager.cancel(second)
    third = manager.retry(second)
    assert third not in (first, second)
    release.set()
    await completed.wait()
    await manager.close()
    assert calls == 1
    for key in (first, second):
        assert manager.get(key) == Snapshot(key, "cancelled", cancel_requested=True)
        assert not manager.cancel(key)
    assert manager.get(third).status == "succeeded"


@pytest.mark.parametrize("outcome", ["cancelled", "succeeded", "failed"])
@async_test
async def test_running_cancel_is_only_a_request(outcome):
    manager = LocalTaskManager(1)
    started = asyncio.Event()
    cleaning = asyncio.Event()
    finish = asyncio.Event()
    next_started = asyncio.Event()

    async def job(report):
        report(20)
        started.set()
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            cleaning.set()
            await finish.wait()
            if outcome == "cancelled":
                raise
            if outcome == "failed":
                raise ValueError("cleanup") from None
            return 42

    async def following(report):
        next_started.set()

    key = manager.submit(job)
    other = manager.submit(following)
    await started.wait()
    assert manager.cancel(key)
    await cleaning.wait()
    assert manager.get(key) == Snapshot(key, "running", 20, cancel_requested=True)
    assert not manager.cancel(key)
    with pytest.raises(ValueError):
        manager.retry(key)
    assert manager.get(other).status == "queued"
    finish.set()
    await next_started.wait()
    assert not manager.cancel(key)
    await manager.close()
    assert manager.get(key) == Snapshot(
        key,
        outcome,
        100 if outcome == "succeeded" else 20,
        42 if outcome == "succeeded" else None,
        "task_failed" if outcome == "failed" else None,
        cancel_requested=True,
    )


@async_test
async def test_shutdown_waits_for_cleanup_and_survives_cancelled_waiter():
    manager = LocalTaskManager(1)
    started = asyncio.Event()
    cleaning = asyncio.Event()
    release = asyncio.Event()
    cleaned = asyncio.Event()
    calls = 0

    async def job(report):
        nonlocal calls
        calls += 1
        started.set()
        try:
            await asyncio.Event().wait()
        finally:
            cleaning.set()
            await release.wait()
            cleaned.set()

    running = manager.submit(job)
    queued = manager.submit(job)
    await started.wait()
    closing = asyncio.create_task(manager.close())
    await cleaning.wait()
    assert not closing.done()
    assert manager.get(queued).status == "cancelled"
    assert manager.get(running).status == "running"
    with pytest.raises(RuntimeError):
        manager.submit(job)
    with pytest.raises(RuntimeError):
        manager.retry(queued)
    closing.cancel()
    with pytest.raises(asyncio.CancelledError):
        await closing
    again = asyncio.create_task(manager.close())
    await asyncio.sleep(0)
    assert not again.done()
    release.set()
    await again
    await manager.close()
    assert calls == 1 and cleaned.is_set()
    assert manager.get(running).status == "cancelled"
    with pytest.raises(RuntimeError):
        manager.submit(job)


@async_test
async def test_job_cannot_wait_for_itself():
    manager = LocalTaskManager(1)
    rejected = asyncio.Event()

    async def job(report):
        with pytest.raises(RuntimeError):
            await manager.close()
        rejected.set()

    key = manager.submit(job)
    await rejected.wait()
    await manager.close()
    assert manager.get(key).status == "succeeded"


@pytest.mark.parametrize("cancel_first", [True, False])
@async_test
async def test_cancel_competes_with_a_ready_result(cancel_first):
    manager = LocalTaskManager(1)
    entered = asyncio.Event()
    ready = asyncio.Event()
    returned = asyncio.Event()

    async def job(report):
        entered.set()
        await ready.wait()
        returned.set()
        return 42

    key = manager.submit(job)
    await entered.wait()
    ready.set()
    if not cancel_first:
        await returned.wait()
    assert manager.cancel(key) is cancel_first
    await manager.close()
    assert returned.is_set() is not cancel_first
    expected = "cancelled" if cancel_first else "succeeded"
    assert manager.get(key).status == expected


@async_test
async def test_close_releases_factories_and_leaves_no_background_jobs():
    manager = LocalTaskManager(1)
    existing = asyncio.all_tasks()

    async def job(report):
        await asyncio.Event().wait()

    reference = weakref.ref(job)
    keys = [manager.submit(job) for _ in range(3)]
    del job
    await asyncio.gather(manager.close(), manager.close())
    assert all(manager.get(key).status == "cancelled" for key in keys)
    assert not asyncio.all_tasks() - existing
    gc.collect()
    assert reference() is None


def test_restart_loses_previous_id():
    probe = Path(__file__).with_name("restart_probe.py").read_text(encoding="utf-8")
    command = [sys.executable, "-c", probe]
    key = subprocess.check_output(command, input="\n", text=True, timeout=10).strip()
    assert key
    result = subprocess.check_output(command, input=key + "\n", text=True, timeout=10)
    assert result.strip() == "missing"


class JobAbort(BaseException):
    pass


def failure_types():
    import builtins

    yield JobAbort
    if hasattr(builtins, "BaseExceptionGroup"):
        yield lambda message: builtins.BaseExceptionGroup(
            message, [asyncio.CancelledError(), ValueError(message)]
        )


@pytest.mark.parametrize("make_error", list(failure_types()))
@pytest.mark.parametrize("wait_for_callback", [False, True])
@async_test
async def test_runner_failures_are_retrieved_and_retryable(make_error, wait_for_callback, caplog):
    manager = LocalTaskManager(1)
    loop = asyncio.get_running_loop()
    unexpected = []
    loop.set_exception_handler(lambda _, context: unexpected.append(context.get("message")))
    finished = asyncio.Event()
    callbacks = []

    async def job(report):
        callbacks.append(report)
        report(21)
        finished.set()
        if len(callbacks) == 1:
            raise make_error("private diagnostic")
        return 42

    key = manager.submit(job)
    await finished.wait()
    # Check both sides of the done callback, including an unobserved failure.
    if wait_for_callback:
        await asyncio.sleep(0)
        gc.collect()
        assert not unexpected
    expected = Snapshot(key, "failed", 21, error_code="task_failed")
    assert manager.get(key) == expected
    with pytest.raises(RuntimeError):
        callbacks[0](22)
    assert not manager.cancel(key)
    finished.clear()
    other = manager.retry(key)
    await finished.wait()
    await manager.close()
    assert manager.get(key) == expected
    assert manager.get(other) == Snapshot(other, "succeeded", 100, 42)
    gc.collect()
    assert not unexpected
    assert "private diagnostic" not in caplog.text


@pytest.mark.parametrize("handle_cancel", [False, True])
@async_test
async def test_self_cancel_matches_actual_task_outcome(handle_cancel):
    manager = LocalTaskManager(1)
    attempts = []
    returned = asyncio.Event()

    async def job(report):
        attempts.append(asyncio.current_task())
        report(25)
        if len(attempts) == 1:
            assert manager.cancel(key)
            if handle_cancel:
                try:
                    await asyncio.sleep(0)
                except asyncio.CancelledError:
                    pass
        returned.set()
        return 42

    key = manager.submit(job)
    await returned.wait()
    assert attempts[0].cancelled() is not handle_cancel
    if handle_cancel:
        expected = Snapshot(key, "succeeded", 100, 42, cancel_requested=True)
        with pytest.raises(ValueError):
            manager.retry(key)
    else:
        expected = Snapshot(key, "cancelled", 25, cancel_requested=True)
        returned.clear()
        other = manager.retry(key)
        await returned.wait()
        assert manager.get(other) == Snapshot(other, "succeeded", 100, 42)
    assert not manager.cancel(key)
    await manager.close()
    assert manager.get(key) == expected


@pytest.mark.parametrize("settle_by", ["get", "callback", "close"])
@async_test
async def test_factory_release_can_reenter_the_manager(settle_by):
    manager = LocalTaskManager(1)
    ready = asyncio.Event()
    observed = []
    errors = []
    asyncio.get_running_loop().set_exception_handler(lambda _, context: errors.append(context))

    async def job(report):
        ready.set()
        return 42

    def on_release():
        assert manager.forget(key) is False
        view = manager.get(key)
        cancelled = manager.cancel(key)
        try:
            manager.retry(key)
        except (ValueError, RuntimeError) as exc:
            observed.append((view, cancelled, type(exc)))

    weakref.finalize(job, on_release)
    key = manager.submit(job)
    del job
    await ready.wait()
    expected = Snapshot(key, "succeeded", 100, 42)
    if settle_by == "get":
        assert manager.get(key) == expected
    elif settle_by == "callback":
        await asyncio.sleep(0)
    else:
        await manager.close()
    gc.collect()
    retry_error = RuntimeError if settle_by == "close" else ValueError
    assert observed == [(expected, False, retry_error)]
    await manager.close()
    assert manager.get(key) == expected
    assert manager.forget(key)
    assert not errors


@pytest.mark.parametrize("failed", [False, True])
@async_test
async def test_close_releases_factories_after_terminal_state(failed):
    manager = LocalTaskManager(1)
    ready = asyncio.Event()
    observed = []

    async def job(report):
        report(35)
        ready.set()
        if failed:
            raise ValueError
        await asyncio.Event().wait()

    weakref.finalize(job, lambda: observed.append(manager.get(key)))
    key = manager.submit(job)
    del job
    await ready.wait()
    if failed:
        assert manager.get(key).status == "failed"
        assert not observed
    await manager.close()
    # Allow the loop to release any remaining references to the traceback.
    await asyncio.sleep(0)
    gc.collect()
    expected = (
        Snapshot(key, "failed", 35, error_code="task_failed")
        if failed
        else Snapshot(key, "cancelled", 35, cancel_requested=True)
    )
    assert observed == [expected]


def test_forget_requires_original_running_loop():
    manager = LocalTaskManager(1)
    with pytest.raises(RuntimeError):
        manager.forget("missing")
    asyncio.run(manager.close())

    async def other_loop():
        with pytest.raises(RuntimeError):
            manager.forget("missing")

    asyncio.run(other_loop())


def assert_unknown(manager, key, *, closed=False):
    for operation in (manager.get, manager.cancel, manager.forget):
        with pytest.raises(KeyError) as error:
            operation(key)
        assert error.value.args == (key,)
    with pytest.raises(RuntimeError if closed else KeyError):
        manager.retry(key)


@async_test
async def test_close_waits_for_callback_after_early_read():
    manager = LocalTaskManager(1)
    returned = asyncio.Event()

    async def job(report):
        returned.set()
        raise ValueError

    key = manager.submit(job)
    await returned.wait()
    assert manager.get(key).status == "failed"
    assert not manager.forget(key)
    await manager.close()
    assert manager.forget(key)
    assert_unknown(manager, key, closed=True)


@pytest.mark.parametrize("outcome", ["succeeded", "failed", "cancelled"])
@async_test
async def test_forget_waits_for_callback_even_after_terminal_read(outcome):
    manager = LocalTaskManager(1)
    returned = asyncio.Event()
    errors = []
    asyncio.get_running_loop().set_exception_handler(lambda _, context: errors.append(context))
    reporters = []

    async def job(report):
        reporters.append(report)
        returned.set()
        if outcome == "failed":
            raise JobAbort("private")
        if outcome == "cancelled":
            raise asyncio.CancelledError
        return [42]

    assert_unknown(manager, "missing")
    key = manager.submit(job)
    await returned.wait()  # Woken before the manager's done callback.
    assert manager.forget(key) is False
    view = manager.get(key)
    assert view.status == outcome
    assert manager.forget(key) is False
    await asyncio.sleep(0)
    assert manager.get(key) == view
    assert manager.forget(task_id=key) is True
    assert_unknown(manager, key)
    with pytest.raises(RuntimeError, match="no longer running"):
        reporters[0](100)
    await manager.close()
    assert_unknown(manager, key, closed=True)
    if outcome == "succeeded":
        assert view.result == [42]
    gc.collect()
    assert not errors


@pytest.mark.parametrize("cancel", [False, True])
@async_test
async def test_forget_keeps_retry_independent_and_releases_shared_factory(cancel):
    manager = LocalTaskManager(1)
    finished = asyncio.Event()

    async def fail(report):
        finished.set()
        raise ValueError

    reference = weakref.ref(fail)
    first = manager.submit(fail)
    del fail
    if cancel:
        assert manager.cancel(first)
        assert manager.get(first).status == "cancelled"
        assert manager.forget(first) is False
    else:
        await finished.wait()
        finished.clear()
    retry = manager.retry(first)
    assert first != retry
    await finished.wait()
    await asyncio.sleep(0)
    assert manager.forget(first)
    assert_unknown(manager, first)
    gc.collect()
    assert reference() is not None
    assert manager.get(retry).status == "failed"
    finished.clear()
    last = manager.retry(retry)
    assert manager.forget(retry)
    assert_unknown(manager, retry)
    await finished.wait()
    await asyncio.sleep(0)
    assert manager.get(last).status == "failed"
    assert manager.forget(last)
    gc.collect()
    assert reference() is None
    await manager.close()


@async_test
async def test_forget_during_close_releases_finished_result_while_other_job_cleans_up():
    manager = LocalTaskManager(2)
    ready = asyncio.Event()
    cleaning = asyncio.Event()
    finish = asyncio.Event()
    retired = asyncio.Event()
    results = weakref.WeakSet()

    class Result:
        def __deepcopy__(self, memo):
            copy = Result()
            results.add(copy)
            return copy

    async def slow(report):
        try:
            await asyncio.Event().wait()
        finally:
            cleaning.set()
            await finish.wait()

    async def quick(report):
        asyncio.current_task().add_done_callback(lambda _: retired.set())
        ready.set()
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            return Result()

    running = manager.submit(slow)
    success = manager.submit(quick)
    queued = manager.submit(quick)
    try:
        await ready.wait()
        assert manager.get(queued).status == "queued"
        assert manager.forget(queued) is False
        assert manager.forget(running) is False
        closing = asyncio.create_task(manager.close())
        await cleaning.wait()
        await retired.wait()
        assert not closing.done()
        assert manager.forget(running) is False
        assert manager.get(running).cancel_requested
        assert len(results) == 1
        assert manager.forget(success)
        gc.collect()
        assert not results
        assert_unknown(manager, success, closed=True)
    finally:
        finish.set()
    await closing
    for key in (running, queued):
        assert manager.get(key).status == "cancelled"
        assert manager.forget(key)
        assert_unknown(manager, key, closed=True)
    await manager.close()


@async_test
async def test_retry_factory_finalizer_observes_missing_record():
    manager = LocalTaskManager(1)
    observed = []
    ready = asyncio.Event()

    async def job(report):
        ready.set()
        raise JobAbort

    def released():
        assert_unknown(manager, key)
        observed.append(key)

    key = manager.submit(job)
    weakref.finalize(job, released)
    del job
    await ready.wait()
    await asyncio.sleep(0)
    gc.collect()
    assert not observed
    assert manager.forget(key)
    gc.collect()
    assert observed == [key]
    await manager.close()
    assert_unknown(manager, key, closed=True)


@async_test
async def test_repeated_forget_releases_each_batch_before_close():
    manager = LocalTaskManager(4)
    factories = weakref.WeakSet()
    errors = []
    asyncio.get_running_loop().set_exception_handler(lambda _, context: errors.append(context))

    class Factory:
        def __init__(self, fail):
            factories.add(self)
            self.fail = fail

        async def __call__(self, report):
            if self.fail:
                raise JobAbort
            return bytearray(1024)

    for _ in range(4):
        keys = [manager.submit(Factory(i % 2)) for i in range(100)]
        for key in keys[::3]:
            assert manager.cancel(key)
        for key in keys:
            while not manager.forget(key):
                await asyncio.sleep(0)
            with pytest.raises(KeyError):
                manager.get(key)
        gc.collect()
        assert not factories
        assert not errors
    await manager.close()

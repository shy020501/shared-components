import asyncio
import sys

from shared_process_runner import run, run_async


async def main():
    received = bytearray()

    def collect(name: str, chunk: bytes) -> None:
        if name == "stderr":
            received.extend(chunk)

    result = await run_async(
        [sys.executable, "-c", "import sys; sys.stderr.buffer.write(b'notice'); sys.exit(3)"],
        timeout=5,
        limit=3,
        on_output=collect,
    )
    assert result.returncode == 3 and result.stderr == b"not"
    assert result.stderr_truncated and received == b"notice"
    print(result.returncode, result.stderr, result.stderr_truncated)


if __name__ == "__main__":
    result = run([sys.executable, "-c", "print('ready')"], timeout=5)
    assert result.returncode == 0 and result.stdout.strip() == b"ready"
    print(result.stdout.decode().strip())
    asyncio.run(main())

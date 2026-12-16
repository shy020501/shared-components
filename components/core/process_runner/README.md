# Process Runner

로컬 실행 파일에 인자를 그대로 넘기고 종료 코드와 두 출력 스트림을 받는다. Python 3.10 이상에서 동기 호출과 asyncio 호출에 같은 출력·종료 정책을 적용한다.

```python
import sys
from shared_process_runner import run

result = run([sys.executable, "-c", "print('ready')"], timeout=5)
assert result.returncode == 0 and result.stdout.strip() == b"ready"
```

[실행 예제](examples/basic.py)는 이어서 `await run_async(..., limit=3, on_output=collect)`로 표준 오류를 수집한다. 콜백은 `b"notice"` 전체를 받고 결과는 다음과 같다.

```text
ready
3 b'not' True
```

## 설치와 검증

기본 방식은 wheel이다. 이 디렉터리에서 새 환경에 `python -m pip install .`로 설치한다. 소스 복사는 [src/shared_process_runner](src/shared_process_runner)의 `__init__.py`, `_pipes.py`, `py.typed`를 소비자 import 경로 아래 같은 이름의 패키지에 둔다. 두 방식 모두 표준 라이브러리의 프로세스·파이프·스레드 기능으로 동작하며 추가 런타임 패키지, 서버, 설정 파일이나 필수 환경변수는 없다.

[명세](component.yaml)의 `verification` 명령으로 테스트와 예제를 실행한다. Linux x86-64, CPython 3.10.12에서 Hatchling 1.33.0으로 wheel을 만들고 pytest 9.2.0으로 실제 Python 자식을 시험했다. 두 스트림 각각 2 MiB를 전달하며 17바이트만 보관하고, 시간 초과와 콜백 실패를 각각 두 번 반복해 직접 자식 회수와 파이프 닫힘을 확인했다. 같은 Linux에서 CPython 3.13.18로 비동기 3개 동시 실행과 시간 초과를 4회 반복했을 때 열린 파일 디스크립터는 전후 7개로 같았다. Linux에서 `WNOWAIT`가 없는 경우도 모의 시험했다. Windows와 다른 POSIX 환경은 실행 검증하지 않았다.

## 호출과 결과

- `run(argv, ...)`와 `await run_async(argv, ...)`는 비어 있지 않은 문자열 시퀀스를 받는다. 첫 항목은 실행 파일이다. `shell=False`로 실행하며 표준 입력은 `DEVNULL`이다. 한 줄 명령 문자열이나 빈 실행 파일은 거부한다.
- `cwd=None`과 `env=None`은 현재 작업 경로와 환경을 상속한다. 문자열 매핑을 넘기면 자식 환경 전체를 대체한다. 일부만 바꾸려면 `env={**os.environ, "MODE": "test"}`처럼 전달한다. Windows에서 필요한 `SystemRoot` 등도 호스트가 준비한다.
- 불변 `Result`의 `returncode`에는 0 이외의 종료 코드도 그대로 담는다. POSIX 신호 종료는 음수다. `stdout`과 `stderr`는 각각 처음 `limit`바이트까지 보관한다. 기본값은 스트림마다 1 MiB이며 0이면 보관하지 않는다. 한도보다 더 읽었을 때만 해당 `stdout_truncated` 또는 `stderr_truncated`가 참이다.
- `on_output=None`이면 전달을 생략한다. 지정하면 보관 한도와 관계없이 `on_output("stdout" 또는 "stderr", chunk)`를 직렬 호출한다. 조각은 최대 64 KiB의 bytes다. 줄·문자 경계와 스트림 간 순서는 보장하지 않는다. 자식이 버퍼를 비워야 즉시 전달된다.
- 콜백은 호출 스레드에서, 비동기 API에서는 작업 스레드에서 실행한다. 즉시 반환하는 동기 함수를 사용한다. 이벤트 루프에 알릴 때는 `loop.call_soon_threadsafe`를 쓴다. 느린 콜백은 양쪽 읽기와 취소를 지연시키며 자식의 쓰기도 막을 수 있다.

## 중단과 자원 소유권

`timeout=None`은 무제한이다. 양의 유한한 초를 주면 프로세스 생성 직후부터 출력 소비와 종료 대기까지 측정해 초과 시 내장 `TimeoutError`를 낸다. 동기는 `cancel=threading.Event()`로 전달한 이벤트를 설정하면 `concurrent.futures.CancelledError`를 낸다. 이미 설정돼 있으면 시작하지 않는다. 비동기는 실행 중인 Task에 `cancel()`을 호출하고 await하면 정리 후 `asyncio.CancelledError`를 받는다. 유휴 시 약 20 ms 간격으로 확인하며 작업 배정·생성·콜백·정리 시간을 강제로 제한하지 않는다.

잘못된 인자·옵션은 `TypeError` 또는 `ValueError`, 실행 파일이나 경로 접근 실패는 `OSError` 계열로 전달한다. 콜백 예외도 정리 후 전파한다. 비동기에서 `StopIteration`은 `RuntimeError`로 변환한다. 예외 시 부분 결과는 반환하지 않는다.

POSIX에서 호스트는 직접 자식의 종료 상태를 보존해야 한다. 실행 중 자동 회수를 설정하거나 별도로 자식을 회수하지 않는다. 실행기는 호스트의 신호 설정을 변경하지 않는다. `SIGCHLD`가 `SIG_IGN`이면 생성 전에 `RuntimeError`를 낸다. 종료 확인 중 이미 회수된 자식(`ECHILD`)을 감지하면 해당 PID와 그룹에 신호를 보내지 않고 `ChildProcessError`를 전파한다.

| 범위 | 종료 정책 |
| --- | --- |
| `os.waitid`와 `os.WNOWAIT`를 제공하는 POSIX | 새 세션에서 실행한다. 정상 종료와 중단 모두 직접 자식을 회수하기 전에 같은 프로세스 그룹에 SIGKILL을 보낸다. 별도 그룹·세션으로 이탈한 후손은 제외한다. |
| 그 외 POSIX | 새 세션에서 실행하되 직접 자식만 관리한다. 종료 확인과 함께 PID가 재사용될 수 있어 그룹에는 신호를 보내지 않는다. |
| Windows | 직접 자식만 관리하며 중단 시 `Popen.kill()`로 종료한다. 파이프는 표준 라이브러리 ctypes로 Windows의 PeekNamedPipe를 호출해 읽기 전 확인한다. |
| 공통 | 실행기가 직접 자식을 기다려 회수하고 파이프와 선택기를 닫는다. 후손 회수는 OS와 해당 부모의 몫이다. 관리 밖의 후손이 쓰기 끝을 상속하면 EOF를 계속 기다릴 수 있으므로 유한한 timeout을 권장한다. |

호스트는 실행·종료 권한과 작업 경로를 준비하고 동시 호출 수를 제한한다. 비동기 호출은 호스트의 기본 실행기에서 실행마다 스레드 하나를 점유한다. 호출당 두 보관 버퍼와 반환 시 복사본, 읽기 조각이 필요하다. 콜백의 누적량과 반환 데이터의 수명은 소비자가 관리한다. 실행기는 로그나 파일을 남기지 않으며 자식 프로그램의 파일 변경은 되돌리지 않는다.

실행할 프로그램의 설치·선택과 인자 검증은 소비자가 맡는다. 신뢰하는 실행 파일의 절대 경로를 권장한다. Windows 배치 파일, 원격·터미널 관리, 임의 명령 서비스와 샌드박스는 지원하지 않는다. 결과에 인자나 환경을 포함하지 않고 출력은 `repr`에서 제외한다. OS의 프로세스 목록, 실행 오류의 경로, 자식 출력과 콜백에는 민감값이 드러날 수 있다. 인자에 비밀을 넣지 말고 필요한 환경만 전달한다.

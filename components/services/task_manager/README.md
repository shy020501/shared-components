# Local Task Manager

한 프로세스의 asyncio 루프에서 동시에 실행할 작업 수를 제한한다. 호스트가 비동기 팩토리를 등록하면 즉시 ID를 받아 진행률을 조회하거나 취소를 요청할 수 있다. 프로세스가 종료돼도 이어서 실행해야 하는 작업이나 여러 서버가 공유하는 큐에는 사용할 수 없다.

## 지원 환경과 설치

Python 3.10 이상에서 표준 라이브러리만 사용한다. 다른 Component나 프레임워크에 의존하지 않는다. 아래 명령은 이 디렉터리에서 각각 새 소비자 환경을 준비하는 POSIX 셸 예다.

**wheel 설치가 기본 방식이다.** 배포 이름은 `shared-components-task-manager`다. 로컬 개발 환경에서는 `python -m pip install .`로도 설치할 수 있다.

```sh
host=$(mktemp -d)
python -m pip wheel --no-deps -w "$host" .
cp examples/basic.py "$host/"
(
  cd "$host" || exit 1
  python -m venv venv
  venv/bin/python -m pip install --no-index shared_components_task_manager-0.2.0-py3-none-any.whl
  venv/bin/python -m pip check
  venv/bin/python basic.py
)
```

**소스 복사** 시 [src/shared_task_manager](src/shared_task_manager)에서 아래 두 파일만 같은 모듈 이름으로 호스트의 import 경로에 둔다. 별도 런타임 설치는 없다.

```sh
host=$(mktemp -d)
mkdir "$host/shared_task_manager"
cp src/shared_task_manager/__init__.py src/shared_task_manager/py.typed "$host/shared_task_manager/"
cp examples/basic.py "$host/"
(
  cd "$host" || exit 1
  python -m venv venv
  venv/bin/python basic.py
)
```

두 경우 모두 [실행 예제](examples/basic.py)는 진행률과 결과를 출력한다. 이어서 관리자 종료 후에도 결과가 남아 있는지, 직접 해제한 뒤에는 조회할 수 없는지 확인한다.

```text
running 50
succeeded 100 42
```

## 최소 실행 예제

```python
import asyncio
from shared_task_manager import LocalTaskManager


async def calculate(report):
    report(50)
    await asyncio.sleep(0)
    return 42


async def main():
    manager = LocalTaskManager(max_concurrency=2)
    try:
        key = manager.submit(calculate)
        while (view := manager.get(key)).status in ("queued", "running"):
            await asyncio.sleep(0.01)
        print(view.status, view.progress, view.result)  # succeeded 100 42
    finally:
        await manager.close()


asyncio.run(main())
```

## 공개 인터페이스

`shared_task_manager`에서 `LocalTaskManager`와 `Snapshot`을 가져온다. 생성자는 루프 밖에서도 호출할 수 있다. 첫 메서드 호출부터 진행률 콜백까지 같은 실행 중인 이벤트 루프를 사용한다. 루프가 없거나 다르면 `RuntimeError`가 발생한다.

| 호출 | 동작과 오류 |
| --- | --- |
| `LocalTaskManager(max_concurrency: int)` | 기본값은 없다. 1 이상의 내장 int만 받는다. bool 등 다른 값은 `ValueError`다. 상한은 인스턴스별로 적용한다. |
| `submit(factory: Callable[[Callable[[int], None]], Awaitable[object]]) -> str` | 새 ID를 반환하고 실행 슬롯이 생기면 팩토리를 한 번 호출한다. 호출할 수 없는 인자는 `TypeError`다. |
| `get(id: str) -> Snapshot` | 해당 시점의 불변 필드와 분리된 결과를 반환한다. 종료 후에도 조회할 수 있다. |
| `cancel(id: str) -> bool` | 최초 요청만 True다. 이미 요청했거나 종료된 작업은 False다. |
| `retry(id: str) -> str` | 실패·취소된 시도에 사용한 팩토리를 새 ID로 등록한다. 다른 상태는 `ValueError`다. 기존 기록은 유지한다. |
| `forget(task_id: str) -> bool` | 해당 시도의 기록과 결과, 재시도용 팩토리 참조를 제거하면 True다. 작업 정리와 관리자의 완료 콜백이 끝나기 전에는 False다. 종료 후에도 호출할 수 있다. |
| `await close() -> None` | 새 등록과 재시도를 차단하고 대기·실행 중 작업에 취소를 요청한 뒤 정리를 기다린다. 여러 번 호출할 수 있다. |

`get`, `cancel`, `retry`, `forget`에 없는 ID나 이미 해제한 ID를 주면 `KeyError`가 발생한다. 종료가 시작되면 `submit`과 `retry`는 다른 입력 검사에 앞서 `RuntimeError`를 낸다. 관리 대상 작업에서 자신의 관리자에 직접 `await close()`를 호출하면 교착을 막기 위해 `RuntimeError`가 발생한다.

### Snapshot과 상태 전이

| 필드 | 의미 |
| --- | --- |
| `id: str` | 시도마다 발급하는 ID. 접근 권한 검사는 호스트가 맡는다. |
| `status` | `queued` → `running` → `succeeded`, `failed`, `cancelled` 중 하나. 대기 중에는 바로 `cancelled`가 될 수 있다. |
| `progress: int = 0` | 0~100. 성공하면 100으로 설정한다. 실패·취소 시 마지막 진행률을 유지한다. 100만으로 성공을 판단할 수 없다. |
| `result: object = None` | 성공 시 반환값. 저장 및 조회 시 각각 깊은 복사를 한다. 복사본의 내부 컬렉션을 수정해도 이후 조회에는 반영되지 않는다. |
| `error_code = None` | 실패 시에만 `"task_failed"`다. 원본 예외, 메시지와 트레이스백은 노출하거나 기록하지 않는다. |
| `cancel_requested: bool = False` | 관리자가 취소를 요청했는지 나타낸다. 최종 상태와 별개다. |

- 매번 새 코루틴을 만드는 `async def factory(report)`를 전달한다. 동기 콜백 `report(value: int) -> None`은 같은 값을 허용한다. 범위 밖, 감소, bool 등 내장 int가 아닌 입력은 `ValueError`이며 이전 값은 유지된다. 실행 종료 후 호출은 `RuntimeError`다.
- 관리자는 완료한 asyncio 작업의 예외를 회수한다. 직접 전파된 `CancelledError`는 취소로 처리한다. 그 외 작업 예외(사용자 정의 `BaseException`과 Python 3.11 이상의 예외 그룹 포함), await 불가능한 반환값, 결과 저장 중 복사 오류는 실패로 처리한다. `KeyboardInterrupt`와 `SystemExit`에 대한 asyncio 자체 전파는 차단하지 않는다. 신뢰할 수 있고 반복해서 깊은 복사가 가능한 작은 데이터만 반환한다. 사용자 정의 복사 동작은 호스트 코드로 실행되며 조회 중 발생하는 복사 예외는 호출자에게 전달된다. 결과와 호스트 로그에 민감값을 넣지 않는다.
- 대기 중 취소하면 팩토리를 호출하지 않는다. 실행 중에는 asyncio 작업에 취소를 한 번 요청하고 정리 중에도 `running`을 유지한다. `CancelledError`가 전파되면 취소, 팩토리가 이를 처리하고 반환하면 성공, 일반 예외를 내면 실패다. 이미 완료한 결과는 취소 요청으로 바뀌지 않는다. 작업이 자기 ID를 취소하고 다음 대기 없이 반환해도 실제 asyncio 작업이 취소로 끝나면 결과를 버리고 마지막 진행률을 유지한다.

## 운영과 컨테이너 통합

호스트가 등록량과 종료 유예 시간을 관리한다. 동시 실행 상한은 대기열과 완료 기록의 크기를 제한하지 않는다. 자동 만료는 없다. 성공한 팩토리는 최종 상태를 확정하면 해제한다. 기본적으로 실패·취소된 작업의 팩토리는 재시도를 위해 관리자 종료까지 보관하며 기록과 결과는 종료 후에도 남는다.

오래 사용하는 관리자에서는 결과를 소비하고 재시도 여부를 정한 뒤 `forget`으로 한 건씩 해제한다. 예를 들어 실패 기록을 지우면서 재시도하려면 먼저 새 ID를 받는다.

```python
# 같은 루프에서 호스트 한 곳이 failed 상태인 key를 관리하는 경우
new_key = manager.retry(key)
while not manager.forget(key):
    await asyncio.sleep(0)
```

- 대기·실행 중이거나 취소 후 정리 중이면 해제할 수 없다. 대기 작업을 취소하면 즉시 `cancelled`가 보이고, 완료 콜백 전에 `get`이 성공·실패를 먼저 확인할 수도 있다. 이때 False가 반환되면 기록은 유지되고 나중에 자동 삭제되지 않는다. 루프에 제어권을 넘기고 다시 호출한다. `await close()`가 정상 반환하면 남은 모든 ID를 해제할 수 있다.
- 이미 받은 `Snapshot`과 재시도로 만든 새 ID는 그대로 유효하다. 다른 시도가 같은 팩토리를 보관하거나 호스트가 객체를 참조하는 동안에는 해당 객체가 남는다. 종료한 작업의 진행률 콜백은 해제 후에도 `RuntimeError`를 낸다.
- 팩토리는 루프를 차단하지 말고 주기적으로 제어권을 넘긴다. 별도로 만든 하위 작업, 파일 등 외부 리소스 정리와 재시도에 따른 중복 부작용 방지는 호스트가 맡는다. 관리자에 대한 순환 대기를 만들지 않는다. 취소에 협력하지 않으면 종료 대기가 길어질 수 있다. 종료 대기자가 취소되더라도 작업을 다시 중단시키지 않으며 호스트가 `close()`를 다시 기다릴 수 있다.
- 호스트 이미지 빌드 중 wheel을 설치한다. 특정 OS·CPU, 추가 시스템 패키지, 드라이버, 환경변수, 주소, 쓰기 권한, 네트워크, 볼륨, 외부 서비스가 필요 없다. non-root와 읽기 전용 루트에서 실행 가능하다. 프로세스나 컨테이너를 재시작하면 모든 작업과 상태가 소실된다. 영속화, 분산 실행과 강제 중단은 지원하지 않는다.

## 검증과 업데이트

새 가상환경에서 다음 명령을 실행한다. [테스트](tests/test_task_manager.py)는 이벤트로 동시 실행, 취소와 완료 순서, 진행률, 재시도와 종료를 제어하고 약한 참조로 해제 여부를 확인한다. [재시작 검사](tests/restart_probe.py)는 두 프로세스 사이에 ID만 전달해 이전 ID 조회가 실패하는지 확인한다.

```sh
python -m pip install . -r tests/requirements.txt
python -m pytest -q tests
python examples/basic.py
```

저장소 루트에서 `python scripts/verify_portability.py --component task_manager`로 원본을 차단한 두 소비자 환경을 검증할 수 있다. 업데이트 전에 [명세](component.yaml)와 [배포 이력](RELEASES.md)에서 호환성, 실제 검증 환경과 복원 절차를 확인한다. 소스 복사 시 원본 커밋과 로컬 패치를 별도로 보존한다.

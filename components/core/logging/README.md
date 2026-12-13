# Logging

Python 애플리케이션의 이벤트와 필드를 수집기가 한 줄씩 읽을 수 있는 JSON으로 남긴다. 별도 프레임워크 없이 콘솔, 메모리 스트림, 로컬 파일에 쓰고 중첩된 민감 필드를 출력 전에 가린다. 루트 로거와 호스트의 기존 로거 설정을 유지한다.

## 최소 실행 예제

```python
from shared_logging import create_logger

logger = create_logger("worker", redact_keys=["session"])
try:
    logger.log("DEBUG", "queued")
    logger.log("INFO", "completed", rows=[{"count": 3, "Session": None, "TOKEN": None}])
finally:
    logger.close()
```

[예제](examples/basic.py)를 실행하면 기본 수준보다 낮은 DEBUG는 건너뛰고 표준 오류에 다음과 같은 한 줄을 쓴다. 시각은 실행할 때 달라진다.

```json
{"timestamp":"2026-12-12T06:00:00+00:00","level":"INFO","name":"worker","event":"completed","fields":{"rows":[{"count":3,"Session":"***","TOKEN":"***"}]}}
```

## 지원 환경과 설치

Python 3.10 이상에서 표준 `logging` 핸들러와 `json`을 사용한다. 런타임에 다른 Component, 외부 패키지, 환경변수나 설정 파일이 필요 없다. 아래 명령은 이 디렉터리에서 시작하며 POSIX 셸과 새 소비자 디렉터리를 사용한다. 두 방식은 서로 다른 환경에서 실행한다.

### wheel 설치 · 기본 방식

소스 배포본(sdist)은 wheel 재빌드에 필요한 모듈과 메타데이터만 담는다. 예제와 테스트 명령은 저장소의 Component 디렉터리에서 실행한다. 빌드에는 Hatchling 1.26 이상 2 미만이 필요하다. 개발 중에는 새 가상환경에서 `python -m pip install .`로 설치할 수도 있다.

```sh
host=$(mktemp -d)
python3 -m pip wheel --no-deps -w "$host" .
cp examples/basic.py "$host/"
(
  cd "$host" || exit 1
  python3 -m venv .venv
  .venv/bin/python -m pip install --no-index shared_components_logging-0.1.0-py3-none-any.whl
  .venv/bin/python -m pip check
  .venv/bin/python basic.py
)
```

### 소스 복사

[소스](src/shared_logging)의 두 파일을 소비자의 Python import 경로 아래 같은 모듈 이름으로 배치한다. 캐시와 테스트 파일은 제외한다.

```sh
host=$(mktemp -d)
mkdir "$host/shared_logging"
cp src/shared_logging/__init__.py src/shared_logging/py.typed "$host/shared_logging/"
cp examples/basic.py "$host/"
(
  cd "$host" || exit 1
  python3 -m venv .venv
  .venv/bin/python basic.py
)
```

## 공개 인터페이스

```python
create_logger(
    name: str,
    *,
    level: str | int = "INFO",
    stream: TextIO | None = None,
    file: str | Path | None = None,
    redact_keys: Iterable[str] = (),
) -> Logger

Logger.log(self, level: str | int, event: str, **fields: object) -> None
Logger.close(self) -> None
```

`shared_logging.Logger`를 같은 인자로 직접 생성해도 된다. 호출마다 독립 인스턴스를 만든다. 이름이 같아도 이전 핸들러에 추가하거나 이전 인스턴스를 닫지 않는다. 호스트의 루트 수준과 핸들러를 상속하지 않는다.

| 인자 | 동작 |
| --- | --- |
| `name` | 공백 이외의 문자가 하나 이상 있는 문자열을 사용한다. |
| `level` | DEBUG(10), INFO(20), WARNING(30), ERROR(40), CRITICAL(50) 중 하나다. 대소문자를 무시한 이름 또는 정수로 지정한다. 임계값 미만이면 이벤트와 필드를 검사하거나 출력하지 않는다. |
| `stream` | write가 쓴 문자 수를 반환하는 텍스트 스트림에 한 줄을 쓰고 flush한다. 출력 대상을 모두 생략하면 생성 시점의 `sys.stderr`를 사용한다. 호출자가 스트림을 새 줄 시작 위치에 두고 수명을 관리한다. |
| `file` | 경로만 주면 해당 파일에만 쓴다. 상대 경로는 생성 시 작업 디렉터리 기준이며 부모 디렉터리는 만들지 않는다. 파일이 없으면 만들고 매 출력 직전 마지막 바이트를 확인해 UTF-8로 추가한다. 두 대상을 주면 스트림 다음에 파일에 같은 줄을 쓴다. |
| `event`, `fields` | 이벤트는 문자열이다. 추가 키워드는 별도의 `fields` 객체로 묶는다. 문자열 키의 매핑, 목록, 튜플, 문자열, 정수, 유한 실수, 부울, None을 사용한다. 튜플은 배열이 된다. |

파일은 읽기·탐색·추가가 가능한 전용 일반 파일을 사용한다. 기존 파일이 비어 있지 않고 LF로 끝나지 않으면 새 JSON 앞에 LF를 한 번 넣는다. 기존 바이트를 변경하거나 기존 레코드의 유효성을 검사하지 않는다. 수준 필터나 직렬화 오류로 출력하지 않을 때는 구분자도 쓰지 않는다.

`self`, `level`, `event`는 `log`의 예약 인자다. 이 이름을 추가 키워드로 중복 전달하면 출력 전에 `TypeError`가 발생한다. 원본에 예약 키가 있다면 `logger.log("INFO", "received", source=original)`처럼 매핑 전체를 한 필드로 전달한다. 이때 `fields.source`에도 같은 마스킹 규칙이 적용된다.

`timestamp`는 ISO 8601 UTC 시각이고 `level`은 대문자다. 줄바꿈, 제어 문자와 비 ASCII 문자는 JSON 이스케이프로 기록한다. `log`는 한 인스턴스 안에서 쓰기와 종료를 직렬화한다. `finally`에서 `close()`를 호출해 핸들러를 분리하고 직접 연 파일을 닫는다. 반복 호출은 안전하다.

## 마스킹과 실패 처리

- 기본 키는 `password`, `token`, `authorization`, `cookie`다. 생성할 때 `redact_keys`의 키를 추가한다. 문자열 하나는 키 하나로 취급한다. 빈 목록으로 기본 키를 해제할 수 없다.
- 필드와 그 안의 매핑·목록·튜플에서 키 전체를 `casefold()`로 비교한다. 일치한 키의 값은 내부를 읽지 않고 `"***"`로 바꾼다. 원본은 그대로 유지한다.
- `access_token`처럼 다른 키는 직접 등록한다. 이름, 이벤트, 키 이름, 경로, 문자열 안의 JSON과 자유 텍스트는 검색하지 않는다. 이 위치에 비밀을 넣지 않는다. 예외 추적 도구의 지역 변수 수집도 호스트가 관리한다.

| 실패 | 결과 |
| --- | --- |
| 이름·수준·키·이벤트 타입 오류, 지원하지 않는 필드 | `TypeError` |
| 빈 이름, 미지원 수준, 순환·과도한 중첩, NaN·무한대 | `ValueError` |
| 경로 열기, 탐색, 읽기, 쓰기, flush, 닫기 실패 | 파일 시스템과 스트림 예외를 전달한다. 일반 파일이 아닌 대상과 짧은 쓰기는 `OSError`다. 닫힌 스트림은 `ValueError`를 낼 수 있다. |
| 종료 후 `log` | `RuntimeError` |

직렬화에 실패하면 아무 대상에도 쓰지 않는다. 출력 중 실패하면 그 자리에서 중단하므로 일부만 기록될 수 있다. 이미 쓴 데이터를 되돌리거나 재시도하지 않는다.

## 컨테이너와 운영 한계

소비자 이미지 빌드 중 wheel을 설치하거나 위 두 파일을 복사한다. 별도 OS·CPU 제약, 시스템 라이브러리, 드라이버, 서비스가 없다. 표준 오류만 쓰면 non-root와 읽기 전용 루트로 실행할 수 있다. 호스트가 신뢰하는 경로를 지정하고 실행 계정에 파일 읽기·추가 권한을 부여한다. 새 파일을 만들려면 부모 디렉터리에 쓰기 권한도 필요하다. 재시작·교체 후에도 보존하려면 전용 볼륨이나 외부 수집기를 사용한다.

입력 크기, 파일 접근 권한·회전·보존, 여러 프로세스나 로거가 같은 대상에 쓸 때의 동기화는 호스트가 관리한다. 스트림과 매핑에서 같은 로거를 재호출하지 않는다. 동기식 출력이며 비동기 큐, 디스크 영속성 보장, 감사 기록의 원자성이 필요하면 호스트에서 별도 수집 시스템을 사용한다.

## 검증과 업데이트

이 디렉터리에서 새 가상환경을 활성화하고 실행한다. Pytest는 테스트 전용이다.

```sh
python -m pip install . -r tests/requirements.txt
python -m pip check
python -m pytest -q tests
python examples/basic.py
```

[테스트](tests/test_logging.py)는 수준 경계, UTC JSON, 중첩 마스킹, 실패와 정리, 독립 프로세스의 실제 출력, 동일 이름 재생성과 동시 쓰기를 검사한다. 저장소 루트에서는 `python scripts/verify_portability.py --component logging`으로 Linux에서 원본과 네트워크를 차단한 두 방식을 확인한다.

0.1.0은 첫 버전이다. [명세](component.yaml)와 [배포 이력](RELEASES.md)의 버전, 기본값과 해시를 확인한 뒤 별도 환경에서 호스트 테스트를 재실행한다. 복사본의 로컬 변경은 별도 패치로 남긴다.

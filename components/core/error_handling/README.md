# Error Handler

Python 예외를 HTTP 상태와 JSON으로 직렬화할 수 있는 본문으로 변환한다.
호스트가 공개하기로 한 오류만 구체적으로 전달하고, 나머지 예외는 동일한 500 응답으로 처리한다.

## 최소 실행 예제

```python
from shared_error_handling import AppError, to_response

error = AppError("not_found", "Item not found.", status=404)
status, body = to_response(error, request_id="req-17")
```

[기본 예제](examples/basic.py)를 실행하면 다음 두 줄이 나온다.

```text
404 {"error": {"code": "not_found", "message": "Item not found."}, "request_id": "req-17"}
500 {"error": {"code": "internal_error", "message": "internal_error"}}
```

## 지원 환경과 설치

Python 3.10 이상에서 표준 라이브러리만 사용한다. 외부 런타임 패키지와 다른 Component 의존성이 없다.
아래 두 방식 중 하나를 골라 새 가상환경에서 실행한다. 명령은 이 디렉터리를 기준으로 한다.

- **wheel 설치가 기본이다.** `python -m pip install .`로 설치하고 `python examples/basic.py`를 실행한다.
  별도 프로젝트에 전달할 때는 `python -m pip wheel --no-deps -w dist .`로 만든
  `shared_components_error_handling-0.1.0-py3-none-any.whl`과 기본 예제를 옮긴다.
  대상 디렉터리에서 `python -m pip install --no-index shared_components_error_handling-0.1.0-py3-none-any.whl`과
  `python basic.py`를 실행한다.
- **소스 복사**에는 [src/shared_error_handling](src/shared_error_handling)의
  `__init__.py`와 `py.typed`만 필요하다. 대상 프로젝트에서 `basic.py` 옆에
  `shared_error_handling/`을 만들고 두 파일을 넣는다. 대상 디렉터리에서 `python basic.py`를 실행한다.
  캐시를 제외하고 설치본과 복사본을 별도 환경에 둔다.

## 공개 인터페이스

```python
AppError(code: str, message: str, *, status: int = 400)
to_response(exc: Exception, *, request_id: str | None = None) -> tuple[int, dict]
```

`AppError`는 `Exception`의 하위 클래스다. 생성한 뒤 `code`, `message`, `status`를 읽을 수 있다.
`to_response`는 `AppError` 생성자가 검증해 저장한 세 값으로 응답을 만든다.
하위 클래스에서 같은 이름의 필드나 프로퍼티를 정의해도 응답은 바뀌지 않는다.
하위 클래스가 `AppError` 생성자를 호출하지 않았거나 다른 `Exception`인 경우에는
상태 500, 코드와 메시지 모두 `internal_error`로 변환한다.
예외의 문자열 표현, 원인, 인자, traceback은 응답에 넣지 않는다.

| 입력 | 규칙 |
| --- | --- |
| `code` | ASCII 소문자로 시작하는 `[a-z][a-z0-9]*(?:_[a-z0-9]+)*` 전체 일치. 예를 들어 `item_2_missing`을 쓸 수 있다. |
| `message` | UTF-8로 인코딩할 수 있고 공백 이외의 문자가 있는 문자열. 그대로 전달한다. |
| `status` | 400~599 사이의 정수이며 양 끝을 포함한다. 기본값은 400이다. |
| `exc` | `Exception` 인스턴스. `KeyboardInterrupt` 등 종료 신호는 처리하지 않는다. |
| `request_id` | 생략하거나 `None`이면 키를 제외한다. 지정하면 `[A-Za-z0-9][A-Za-z0-9._:-]{0,127}` 전체에 일치해야 한다. |

문자열 필드는 내장 `str`만 받는다. 상태는 `http.HTTPStatus.NOT_FOUND` 같은 정수 하위 타입도
허용하며 내장 `int`로 정규화한다. `bool`은 거부한다. 타입 오류는
`TypeError`, 형식과 범위 오류는 `ValueError`로 알린다. 진단 문구에는 잘못된 입력값을 넣지 않는다.
매 호출마다 새 본문을 반환하므로 한 요청에서 본문을 바꾸어도 다른 응답에 영향을 주지 않는다.
전역 설정, 로깅, 파일 입출력, 캐시, 종료할 자원이 없다.

### 예외 복사와 프로세스 간 전달

복사와 pickle 복원 시 하위 클래스의 생성자를 다시 호출하지 않는다. 원래 타입을 유지하고
`AppError` 생성자로 공개 필드를 다시 검증한다. 하위 클래스는 `status` 인자를 받을 필요가 없다.
기본 복원 경로는 예외 인자와 인스턴스 사전, 상속받은 슬롯과 비공개 슬롯을 포함한
초기화된 `__slots__` 값을 보존한다. 초기화하지 않은 슬롯은 비워 둔다.
사용자 정의 직렬화 메서드가 있는 경우 해당 클래스가 복원 규칙을 관리한다.
프로세스 간 전달에는 양쪽에서 import 가능한 모듈 최상위 클래스와 pickle 가능한 상태가 필요하다.
예외 인자와 인스턴스 사전, 슬롯에는 내부 정보가 포함될 수 있어 신뢰하는 프로세스에서만 사용한다.
외부 응답에는 `to_response`가 반환한 본문을 사용한다.

## 호스트 설정과 FastAPI

호스트가 오류 코드와 공개 메시지를 선택한다. 메시지 번역도 생성 전에 한다.
**공개 필드는 자동 마스킹하지 않는다.** 원본 예외 문자열, 경로, 비밀값을 넣지 않는다.
요청 ID는 서버가 생성하거나 신뢰할 수 있는 값으로 검증한 뒤 전달한다.
형식 오류가 응답 처리를 중단할 수 있으므로 외부 헤더를 그대로 전달하지 않는다.

[FastAPI 예제](examples/fastapi_host.py)의 `create_app()`은 앱 인스턴스에
`AppError`와 `Exception` 핸들러를 등록한다. 각 핸들러는 서버에서 만든 UUID를 전달하고
`JSONResponse`에 상태와 본문을 넣는다. 운영 시 디버그 모드를 끈다.
FastAPI에 이미 등록된 `HTTPException`과 요청 검증 오류 등 더 구체적인 핸들러는 그대로다.
이 응답에도 동일한 규칙이 필요하면 호스트가 별도로 등록한다.
이미 전송을 시작한 응답, 백그라운드 작업과 서버 로그는 이 변환의 범위 밖이다.
서버가 예외를 다시 기록할 수 있으므로 호스트에서 로그와 추적 데이터의 노출을 관리한다.

## 검증

이 디렉터리에서 Python 3.10 이상의 새 가상환경으로 Core를 시험한다.
[Core 시험 의존성](tests/requirements.txt)은 Pytest뿐이다. 상태 경계, 입력 형식, JSON 직렬화,
상속 시 검증값 유지, 원인과 진단 정보 비노출, 호출 간 독립성을 검사한다.
프로세스 풀 시험은 작업 프로세스를 하나 생성해 예외 전달과 다음 작업의 성공을 확인한 뒤 종료한다.

```sh
python -m pip install . -r tests/requirements.txt
python -m pip check
python -m pytest -q tests
python examples/basic.py
```

선택 연동은 **Python 3.11 이상**의 새 가상환경에서 아래 명령으로 별도 실행한다.
[연동 시험 의존성](tests/fastapi/requirements.txt)은 실제 앱을 구성하는 FastAPI 0.168.0과
ASGI 앱에 HTTP 요청을 보내는 HTTPX 0.29.0이다. Python 3.10에서는 Core만 시험한다.

```sh
python -m pip install . -r tests/requirements.txt -r tests/fastapi/requirements.txt
python -m pip check
python -m pytest -q tests/fastapi_integration.py
python examples/fastapi_host.py
```

[HTTP 시험](tests/fastapi_integration.py)은 성공 응답과 오류 응답의 상태, JSON 본문, 요청 ID를 검사한다.
FastAPI 예제는 200 응답을 확인하고 `404 not_found`, `500 internal_error`를 출력한다.
500 응답을 검사하기 위해 HTTPX의 `raise_app_exceptions=False`를 사용한다.
클라이언트는 실행이 끝나면 닫히며 외부 서버나 포트가 필요 없다.

## 컨테이너와 업데이트

소비자 이미지 빌드 중 Python 가상환경에 wheel을 설치한다. Core는 특정 OS·CPU,
추가 시스템 패키지, 드라이버, 서비스, 비밀 설정이나 볼륨을 요구하지 않는다.
non-root 계정에서 코드 읽기 권한으로 실행한다. 재시작 시 복구할 상태가 없다.
FastAPI 앱의 서버 구성과 의존성 버전은 소비자가 관리한다.

최초 버전은 0.1.0이다. [배포 이력](RELEASES.md)의 커밋과 해시를 보관하고 업데이트 전
공개 계약과 호스트의 오류 응답을 대조한다. 이전 배포본으로 복원하는 방법도 이력에서 확인한다.

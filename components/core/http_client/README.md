# HTTP Client

CLI·배치에서는 `HttpClient`, asyncio 서비스에서는 `AsyncHttpClient`를 사용한다. 두 클라이언트는 같은 헤더·타임아웃·재시도 규칙을 쓰며 각자 HTTPX 연결 풀을 소유한다. 본문 전체를 읽을 수 있는 크기의 JSON API 등에 적합하다. 파일 스트리밍, 쿠키 세션, 리디렉션이나 복잡한 인증 흐름이 필요하면 HTTPX의 고수준 클라이언트를 직접 사용한다.

## 설치

Python 3.10 이상과 HTTPX `>=0.28.1,<0.29`, HTTPcore `==1.0.9`가 필요하다. HTTPX의 동기·비동기 전송 인터페이스로 연결과 TLS 처리를 위임한다. 요청별 trace 이벤트와 디버그 로그의 처리 순서에 의존하므로 HTTPcore 버전을 고정했다. 다른 Shared Component나 웹 프레임워크는 필요 없다.

- **wheel 권장**. 이 디렉터리에서 `python -m pip install .`로 설치한다. 별도 호스트로 옮길 때는 `python -m pip wheel --no-deps -w dist .`로 빌드하고 대상 가상환경에서 `python -m pip install shared_components_http_client-0.1.0-py3-none-any.whl`을 실행한다.
- **소스 복사**. [src/shared_http_client](src/shared_http_client)의 `__init__.py`와 `py.typed`를 호스트의 import 경로 아래 `shared_http_client/`에 복사한다. 호스트 환경에서 `python -m pip install 'httpx>=0.28.1,<0.29' 'httpcore==1.0.9'`를 실행한다. 같은 환경의 wheel과 혼용하지 않는다.

## 사용법

[실행 예제](examples/basic.py)는 외부 접속 없이 두 수명 모델을 모두 실행한다. 실제 호스트에서는 대상별로 주소와 헤더를 전달하고 전송 객체를 생략한다.

```python
from shared_http_client import AsyncHttpClient, HttpClient, HttpClientError


def fetch(url: str, headers: dict[str, str]) -> bytes:
    with HttpClient(timeout=2.5, headers=headers, max_attempts=2) as client:
        return client.request("GET", url, params={"page": 1}).content


async def fetch_many(urls: list[str]) -> list[bytes]:
    async with AsyncHttpClient(timeout=3) as client:
        try:
            return [(await client.request("GET", url)).content for url in urls]
        except HttpClientError as error:
            print(error.kind, error.status, error.attempts)
            raise
```

## 공개 계약

```python
HttpClient(*, timeout: float, max_attempts: int = 1,
           transport: httpx.BaseTransport | None = None,
           headers: Mapping[str, str] | None = None)
AsyncHttpClient(*, timeout: float, max_attempts: int = 1,
                transport: httpx.AsyncBaseTransport | None = None,
                headers: Mapping[str, str] | None = None)
request(method: str, url: str | httpx.URL, *,
        headers: Mapping[str, str] | None = None,
        params: Mapping[str, str | int | float | bool | None] | None = None,
        json: object = None) -> httpx.Response
```

비동기는 `await client.request(...)`로 호출한다. 2xx이면 본문을 모두 읽고 스트림을 닫은 `httpx.Response`를 반환한다. `response.request`로 요청에 접근할 수 있다. 리디렉션은 따라가지 않고 다른 상태와 같이 실패로 처리한다. 응답 쿠키를 다음 요청으로 넘기지 않는다. `response.elapsed`는 마지막 전송 시작부터 본문을 읽고 닫을 때까지 걸린 `datetime.timedelta`다. 앞선 시도와 재시도 대기는 제외한다.

| 입력 | 동작 |
| --- | --- |
| `timeout` | 필수다. 양의 유한 초를 연결, 읽기, 쓰기, 풀 대기에 각각 적용한다. 플랫폼별 소켓 대기 범위를 고려해 두 모델 모두 2,147,483초(부호 있는 32비트 밀리초로 표현 가능한 최대 정수 초)를 넘는 값은 그 상한으로 적용한다. 전체 작업 기한은 호스트에서 관리한다. |
| `max_attempts` | 첫 전송을 포함한 양의 정수다. 기본 1이면 재시도가 없다. 두 제한에 bool을 포함해 잘못된 값을 주면 생성 시 `ValueError`가 난다. |
| `headers` | 생성 시 공통 헤더를 복사한다. 요청 헤더가 같은 이름을 대소문자 구분 없이 해당 요청에만 덮어쓴다. 공통 인증 헤더는 같은 신뢰 경계의 주소에만 사용한다. |
| `url`, `params`, `json` | 절대 HTTP(S) 주소를 사용한다. `params`를 주면 기존 쿼리를 대체한다. `json=None`은 본문 생략이며 그 외에는 JSON 직렬화 가능한 값을 준다. |
| `transport` | 기본은 환경 프록시와 환경 인증서 설정을 읽지 않는 HTTPX HTTP/1.1 전송이다. 주입하면 그 객체도 클라이언트가 닫는다. 모의 전송의 타임아웃 준수와 독자적인 로그·재시도 방지는 주입자가 책임진다. |

본문 없는 GET·HEAD만 응답 전 `httpx.ConnectError` 또는 아직 읽거나 닫지 않은 502·503·504에서 다시 시도한다. 응답은 즉시 닫고 0.05초부터 대기 시간을 두 배씩 늘리며 1초를 넘지 않는다. 기본 전송의 재시도는 0이다. HTTPcore의 연결 재시도 이벤트도 차단한다. POST, 인증 실패, 타임아웃, 읽기 중 오류는 반복하지 않는다. 모의 전송에서 `httpx.Response(503)`도 이미 소비된 응답이다. 미소비 상태는 `httpx.Response(503, stream=httpx.ByteStream(b""))`으로 재현한다.

### 오류와 수명

`HttpClientError(kind: Literal["timeout", "transport", "status"], status: int | None, attempts: int)`는 `Exception` 하위 타입이다. 세 인자가 같은 이름의 속성이다. `status`는 마지막 시도에서 응답을 받기 전이면 `None`이다. `attempts`는 요청 구성부터 센다.

| kind | 원인 |
| --- | --- |
| `timeout` | HTTPX의 연결·읽기·쓰기·풀 타임아웃 |
| `transport` | 요청 구성·직렬화, 연결, 전송 또는 본문 읽기와 정리 실패 |
| `status` | 2xx 이외의 최종 HTTP 상태 |

`with` 또는 `async with`로 관리하거나 직접 `close() -> None`, `await aclose()`를 호출한다. 반복 종료는 무해하다. 종료 후 재진입·요청과 풀 종료 실패는 `RuntimeError`다. 읽기와 종료가 모두 실패하면 최초 읽기 오류를 유지한다. HTTP 실패 응답을 닫지 못하면 해당 상태로 멈춘다. 풀 종료 실패는 이미 전파 중인 오류나 취소를 덮지 않는다.

비동기 요청과 재시도 대기는 이벤트 루프를 양보하고 `asyncio.CancelledError`를 전파한다. 연결, 응답 헤더 대기와 본문 읽기는 취소할 수 있다. 진행 중인 통신에는 취소를 한 번만 전달한다. 헤더 수신 전이라도 HTTPcore가 연결 정리를 시작했다면 완료를 기다린다. 응답이나 풀을 닫는 도중 취소가 반복돼도 호출자는 정리 후 첫 취소를 받는다. 사용자 정의 전송은 종료가 끝나도록 구현해야 한다.

서비스에서는 같은 루프의 lifespan 안에서 재사용하고 진행 중인 요청을 마친 뒤 닫는다. 중첩 진입이나 종료와 요청의 경합은 지원하지 않는다.

### 운영 조건과 보안

호스트가 허용한 주소와 비밀을 실행 시 주입한다. TLS 검증이 가능한 Python ssl, 읽을 수 있는 CA 번들 및 대상 네트워크 접근이 필요하다. 전용 데몬, 추가 OS·CPU 제약, 쓰기 권한과 영속 볼륨은 없다. non-root 환경에서 실행하며 재시작하면 메모리의 연결은 사라진다.

HTTPX의 공개 `HTTPTransport`와 `AsyncHTTPTransport`를 직접 호출해 URL이 기록되는 고수준 요청 로그를 피한다. 요청마다 HTTPcore trace의 완료·실패 진단에서 응답 헤더와 원본 오류를 제거한다. 전역 로거는 변경하지 않는다. 호출자의 예외 처리 중에도 새 `HttpClientError`의 `__cause__`와 `__context__`는 `None`이다. 요청과 원본 예외가 오류 메시지에 포함되지 않는다. 성공 응답과 요청 객체, 호스트의 지역변수 수집기, 사용자 정의 전송이나 외부 프록시의 로그는 호스트가 보호해야 한다.

## 검증과 업데이트

이 디렉터리에서 새 가상환경을 활성화하고 실행한다.

```sh
python -m pip install . -r tests/requirements.txt
python -m pip check
python -m pytest -q tests
python examples/basic.py
```

모의 전송으로 시도 횟수, 경계, 오류, 취소와 수명을 검사한다. 예제 출력은 `sync 2`와 `async 2` 두 줄이다. 로컬 소켓을 열 수 있으면 별도로 `python -m pytest -q tests/loopback.py`를 실행한다. 임의의 IPv4 루프백 포트에서 실제 타임아웃, 취소, 연결 정리와 로그를 검사한다. 외부 인터넷 서비스와 사설 인증서는 검증 대상에서 제외했다.

저장소 루트의 `python scripts/verify_portability.py --component http_client`는 wheel과 소스 복사를 각각 원본에서 격리해 검사한다. 업데이트할 때 [배포 이력](RELEASES.md)과 호스트 잠금 파일을 대조하고 특히 trace와 로그 검사를 다시 실행한다.

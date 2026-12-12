# HTTP Client

CLI·배치에서는 `HttpClient`, asyncio 서비스에서는 `AsyncHttpClient`를 사용한다. 두 클라이언트는 같은 헤더·타임아웃·재시도 규칙을 쓰며 각자 HTTPX 연결 풀을 소유한다. 작은 응답은 `request`로 받고, 큰 본문은 [스트림과 응답 한도](#스트림과-응답-한도)를 사용한다. 쿠키 세션, 리디렉션이나 복잡한 인증 흐름이 필요하면 HTTPX의 고수준 클라이언트를 직접 사용한다.

## 설치

Python 3.10 이상과 HTTPX `>=0.28.1,<0.29`, HTTPcore `==1.0.9`가 필요하다. HTTPX의 동기·비동기 전송 인터페이스로 연결과 TLS 처리를 위임한다. 요청별 trace 이벤트와 디버그 로그의 처리 순서에 의존하므로 HTTPcore 버전을 고정했다. 다른 Shared Component나 웹 프레임워크는 필요 없다.

- **wheel 권장**. 이 디렉터리에서 `python -m pip install .`로 설치한다. 별도 호스트로 옮길 때는 `python -m pip wheel --no-deps -w dist .`로 빌드하고 대상 가상환경에서 `python -m pip install shared_components_http_client-0.2.0-py3-none-any.whl`을 실행한다.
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
        json: object = None, content: Iterable[bytes] | None = None,
        max_response_bytes: int | None = None) -> httpx.Response
```

비동기는 `content: AsyncIterable[bytes] | None = None`이며 `await client.request(...)`로 호출한다. 2xx이면 본문을 모두 읽고 스트림을 닫은 `httpx.Response`를 반환한다. `response.request`로 요청에 접근할 수 있다. 리디렉션은 따라가지 않고 다른 상태와 같이 실패로 처리한다. 응답 쿠키를 다음 요청으로 넘기지 않는다. `response.elapsed`는 마지막 전송 시작부터 본문을 읽고 닫을 때까지 걸린 `datetime.timedelta`다. 앞선 시도와 재시도 대기는 제외한다.

| 입력 | 동작 |
| --- | --- |
| `timeout` | 필수다. 양의 유한 초를 연결, 읽기, 쓰기, 풀 대기에 각각 적용한다. 플랫폼별 소켓 대기 범위를 고려해 두 모델 모두 2,147,483초(부호 있는 32비트 밀리초로 표현 가능한 최대 정수 초)를 넘는 값은 그 상한으로 적용한다. 전체 작업 기한은 호스트에서 관리한다. |
| `max_attempts` | 첫 전송을 포함한 양의 정수다. 기본 1이면 재시도가 없다. 두 제한에 bool을 포함해 잘못된 값을 주면 생성 시 `ValueError`가 난다. |
| `headers` | 생성 시 공통 헤더를 복사한다. 요청 헤더가 같은 이름을 대소문자 구분 없이 해당 요청에만 덮어쓴다. 공통 인증 헤더는 같은 신뢰 경계의 주소에만 사용한다. |
| `url`, `params`, `json` | 절대 HTTP(S) 주소를 사용한다. `params`를 주면 기존 쿼리를 대체한다. `json=None`은 본문 생략이며 그 외에는 JSON 직렬화 가능한 값을 준다. |
| `transport` | 기본은 환경 프록시와 환경 인증서 설정을 읽지 않는 HTTPX HTTP/1.1 전송이다. 주입하면 그 객체도 클라이언트가 닫는다. 모의 전송의 타임아웃 준수와 독자적인 로그·재시도 방지는 주입자가 책임진다. |

본문 없는 GET·HEAD만 응답 전 `httpx.ConnectError` 또는 아직 읽거나 닫지 않은 502·503·504에서 다시 시도한다. 응답은 즉시 닫고 0.05초부터 대기 시간을 두 배씩 늘리며 1초를 넘지 않는다. 기본 전송의 재시도는 0이다. HTTPcore의 연결 재시도 이벤트도 차단한다. POST, 인증 실패, 타임아웃, 읽기 중 오류는 반복하지 않는다. 모의 전송에서 `httpx.Response(503)`도 이미 소비된 응답이다. 미소비 상태는 `httpx.Response(503, stream=httpx.ByteStream(b""))`으로 재현한다.

### 스트림과 응답 한도

송신과 수신을 따로 고른다. 예를 들어 생성기로 업로드하고 작은 JSON 응답만 받으면 `request(..., content=parts, max_response_bytes=8192)`를 쓴다. 응답이 크면 `stream()`으로 연다. 기본 HTTP/1.1 전송은 요청을 보낸 뒤 응답을 읽는다. 양쪽이 동시에 데이터를 주고받는 전이중 통신은 지원하지 않는다.

```python
from collections.abc import AsyncIterable, Iterable
from hashlib import sha256

from shared_http_client import AsyncHttpClient, HttpClient


def exchange(url: str, parts: Iterable[bytes]) -> str:
    digest = sha256()
    with HttpClient(timeout=5) as client:
        with client.stream("POST", url, content=parts, max_response_bytes=2**26) as result:
            for chunk in result.body:
                digest.update(chunk)
    return digest.hexdigest()


async def exchange_async(url: str, parts: AsyncIterable[bytes]) -> str:
    digest = sha256()
    async with AsyncHttpClient(timeout=5) as client:
        async with client.stream("POST", url, content=parts, max_response_bytes=2**26) as result:
            async for chunk in result.body:
                digest.update(chunk)
    return digest.hexdigest()
```

- `request`와 `stream` 모두 `content=None`이면 기존 요청 규칙을 따른다. 지정하면 동기는 `Iterable[bytes]`, 비동기는 `AsyncIterable[bytes]`를 받는다. 단일 바이트열은 동기라면 `[data]`로 감싼다. 청크 크기는 송신자가 정한다. 길이가 미상이면 HTTPX가 chunked 전송을 준비하므로 길이 헤더를 직접 지정하지 않는다. `json`과 `content`가 둘 다 None 이외의 값이면 전송 전에 `ValueError`가 난다.
- 입력 검사를 통과한 뒤 클라이언트가 얻은 요청 반복자는 클라이언트가 소유한다. 전송 성공·실패·취소 시 반복자의 `close()` 또는 `await aclose()`가 있으면 호출한다. 비동기 클라이언트는 요청마다 하나의 asyncio 작업에서 전송, 본문 읽기와 종료를 처리한다. 반복자의 `aclose()`가 코루틴이나 다른 awaitable을 반환하면 완료까지 기다린다. 반복자 외부에서 연 자원은 호스트가 정리한다. 생성기에서 파일을 열 때는 생성기 안에서 컨텍스트로 관리한다. `content`를 주면 빈 스트림도 재시도하지 않는다. 요청 본문의 복사본은 보관하지 않는다.
- `stream`은 `request`와 같은 인자를 받는다. 동기 `with`에서는 `StreamResponse[Iterator[bytes]]`, 비동기 `async with`에서는 `StreamResponse[AsyncIterator[bytes]]`를 얻는다. `status_code: int`, `headers: httpx.Headers`, `body`가 있다. `body`는 해당 블록 안에서 한 번만 순서대로 읽는다. 청크 경계는 송신 청크와 다를 수 있다. 끝까지 읽거나 블록을 벗어나면 응답을 닫는다. 일찍 중단하면 남은 본문을 버리고 연결을 새로 열 수 있다. 소비자 예외는 그대로 전파한다.
- `StreamResponse.headers`는 서버가 보낸 헤더의 독립 사본이고 `body`는 디코딩된 바이트다. 사본을 편집해도 본문 디코딩과 크기 한도는 바뀌지 않는다. 예를 들어 gzip 응답의 `Content-Length`는 압축된 길이를 나타낸다. 본문을 중계할 때는 `Content-Encoding`, `Content-Length`를 그대로 보내지 말고 실제로 보내는 본문에 맞춘다.
- `max_response_bytes=None`은 무제한이다. 0 이상의 정수만 허용한다. bool, 음수, 실수 등은 전송 전에 `ValueError`가 난다. 0은 빈 본문만, N은 N바이트까지 허용한다. 2xx 응답에서 실제로 읽은 디코딩 후 바이트 수를 누적한다. `Content-Length` 유무와 값으로 초과를 판정하지 않는다. 넘친 청크를 전달하기 전에 `too_large`로 중단한다. 조기 종료하면 읽지 않은 부분의 크기나 무결성은 확인하지 않는다. 이미 처리한 청크의 부작용은 호스트가 관리한다.
- `stream` 또는 한도를 지정한 `request`는 기본 전송에서 무압축, 단일 gzip, zlib 형식 deflate를 처리한다. 압축 해제는 한 번에 최대 64 KiB씩 진행한다. 지원하지 않는 인코딩, 연결된 여러 gzip 멤버, 잘린 압축 본문은 `transport` 오류다. 한도 없는 `request`는 기존 HTTPX 디코딩을 유지한다. 주입한 전송이 미리 읽은 본문은 반환된 바이트에 한도를 적용한다. 그 전송의 메모리 사용은 주입자가 관리한다.
- 한도는 본문 크기에 적용한다. 헤더, 전송 버퍼, 호출자가 보관하는 데이터와 압축 해제 비용은 별도다. `request`는 성공 본문 전체를 메모리에 둔다. 한도를 지정하면 디코딩한 본문과 원래 헤더로 `httpx.Response`를 다시 구성하므로 `num_bytes_downloaded`는 전송량 측정에 쓸 수 없다. 스트림은 현재 청크만 처리하고, 재시도 대기나 소비자 처리 시간 등을 포함한 전체 기한은 호스트가 정한다.

### 오류와 수명

`HttpClientError(kind: Literal["timeout", "transport", "status", "too_large"], status: int | None, attempts: int)`는 `Exception` 하위 타입이다. 세 인자가 같은 이름의 속성이다. `status`는 마지막 시도에서 응답을 받기 전이면 `None`이다. `attempts`는 요청 구성부터 센다.

| kind | 원인 |
| --- | --- |
| `timeout` | HTTPX의 연결·읽기·쓰기·풀 타임아웃 |
| `transport` | 요청 구성·직렬화, 연결, 전송 또는 본문 읽기와 정리 실패 |
| `status` | 2xx 이외의 최종 HTTP 상태 |
| `too_large` | 2xx 본문을 읽다가 지정한 한도를 초과함. 재시도 없이 수신한 상태 코드와 현재 시도 횟수를 제공 |

`with` 또는 `async with`로 관리하거나 직접 `close() -> None`, `await aclose()`를 호출한다. 반복 종료는 무해하다. 종료 후 재진입·요청과 풀 종료 실패는 `RuntimeError`다. 읽기와 종료가 모두 실패하면 최초 읽기 오류를 유지한다. HTTP 실패 응답을 닫지 못하면 해당 상태로 멈춘다. 풀 종료 실패는 이미 전파 중인 오류나 취소를 덮지 않는다.

비동기 요청과 재시도 대기는 이벤트 루프를 양보하고 `asyncio.CancelledError`를 전파한다. 연결, 응답 헤더 대기와 본문 읽기는 취소할 수 있다. 진행 중인 통신에는 취소를 한 번만 전달한다. 헤더 수신 전이라도 HTTPcore가 연결 정리를 시작했다면 완료를 기다린다. 응답이나 풀을 닫는 도중 취소가 반복돼도 호출자는 정리 후 첫 취소를 받는다. 블록 안에서 읽기 타임아웃이나 별도 읽기 작업의 취소를 처리했더라도, 블록을 닫는 중 새로 받은 호출자 취소는 정리 후 전파한다. 사용자 정의 전송은 종료가 끝나도록 구현해야 한다.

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

모의 전송으로 시도 횟수, 경계, 오류, 취소와 수명을 검사한다. 예제 출력은 `sync 2`와 `async 2` 두 줄이다. 로컬 소켓을 열 수 있으면 별도로 `python -m pytest -q tests/loopback.py`를 실행한다. 임의의 IPv4 루프백 포트에서 실제 타임아웃, 취소, 연결 정리와 로그를 검사한다. 대용량 시험은 `python -m pytest -qs tests/large_transfer.py`로 실행한다. 두 모델에서 생성기로 64 MiB씩 송수신하며 첫 청크가 상대에게 도착할 때까지 다음 청크를 보류하고 SHA-256을 비교한다. Linux에서는 클라이언트와 서버를 합한 최대 RSS 증가량이 32 MiB 미만인지 검사한다. 모델별 독립 측정은 정확한 항목 이름 `'tests/large_transfer.py::test_transfer[sync]'`, `'tests/large_transfer.py::test_transfer[async]'`를 사용한다. 측정치는 환경에 따라 달라진다. 외부 인터넷 서비스와 사설 인증서는 검증 대상에서 제외했다.

저장소 루트의 `python scripts/verify_portability.py --component http_client`는 wheel과 소스 복사를 각각 원본에서 격리해 검사한다. 업데이트할 때 [배포 이력](RELEASES.md)과 호스트 잠금 파일을 대조하고 특히 trace와 로그 검사를 다시 실행한다.

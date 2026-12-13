# Authentication 1.0.0

동일 출처 HTTPS 웹 앱과 FastAPI 사이에서 서버 세션으로 로그인한다. 브라우저는 세션 ID를 HttpOnly 쿠키로 보내고 자바스크립트는 CSRF 값만 메모리에 보관한다. 다른 Component나 Database Manager가 필요 없다.

## 설치와 실행

Python 3.11 이상이 필요하다. [보안 검토와 버전 선정 근거](SECURITY.md), [직접 의존성 범위](pyproject.toml)와 [배포 이력](RELEASES.md)을 먼저 확인한다. 다음 명령은 이 디렉터리를 기준으로 한 POSIX 셸 예다. 각 방식은 새 가상환경에서 독립적으로 실행한다.

**0.1.0에서 업그레이드할 때** [이전 가이드](MIGRATION.md)에서 잠금 갱신, 오프라인 설치, 진단과 롤백을 확인한다. 기본 설치에는 DB 드라이버가 없다. SQLite에는 `[sqlite]`가 필요하다. PostgreSQL은 호스트가 선택한 비동기 드라이버를 설치한다.

기본 방식은 wheel 설치다. 다음 두 예시는 각각 기본 설치를 검사한 다음 SQLite를 추가한다. PostgreSQL 호스트에서는 SQLite 추가 단계 대신 아래의 PostgreSQL 연결 절차를 따른다.

```sh
host=$(mktemp -d)
python3 -m venv "$host/env"
python3 -m pip wheel --wheel-dir "$host/wheels" --only-binary=:all: '.[sqlite]'
cp examples/basic.py tests/installation.py "$host/"
(
  set -e
  cd "$host"
  env/bin/python -m pip install --no-index --find-links wheels shared-components-authentication==1.0.0
  env/bin/python -m pip check
  env/bin/python -m unittest installation.Installation.test_base
  # SQLite
  env/bin/python -m pip install --no-index --find-links wheels 'shared-components-authentication[sqlite]==1.0.0'
  env/bin/python -m pip check
  env/bin/python -m unittest installation.Installation.test_sqlite
  env/bin/python basic.py
)
```

소스 복사는 `src/shared_authentication/` 전체를 호스트의 import 경로에 둔다. 캐시가 없는 배포 기준본을 사용하고 `py.typed`도 포함한다. 같은 환경에 wheel을 함께 설치하지 않는다.

```sh
host=$(mktemp -d)
python3 -m venv "$host/env"
cp -R src/shared_authentication "$host/"
cp examples/basic.py tests/installation.py "$host/"
python3 -c 'import tomllib; print(*tomllib.load(open("pyproject.toml","rb"))["project"]["dependencies"], sep="\n")' > "$host/runtime.txt"
(
  set -e
  cd "$host"
  env/bin/python -m pip install -r runtime.txt
  env/bin/python -m pip check
  env/bin/python -m unittest installation.Installation.test_base
  # SQLite
  env/bin/python -m pip install 'aiosqlite>=0.22.1,<1'
  env/bin/python -m unittest installation.Installation.test_sqlite
  env/bin/python -m pip check
  env/bin/python basic.py
)
```

[실행 예제](examples/basic.py)는 단일 프로세스용 제한기를 주입하고 네트워크 없이 FastAPI 앱을 호출한다. 두 방식 모두 `env/bin/python basic.py`로 다시 실행할 수 있다. [단독 설치 시험](tests/installation.py)은 테스트 도구 설치 전에 각 단계의 드라이버와 예제 출력을 검사한다.

- 기본 설치(로컬에서 `python -m pip install .`)는 미인증 조회와 세션 없는 로그인을 거부하고 쿠키가 없는지 검사한다. 출력은 `me 401 | login 403`과 SQLite 설치 안내다.
- SQLite(로컬에서 `python -m pip install '.[sqlite]'`)는 메모리 DB로 `register 202 | login 200 | me 200 | logout 204 | me 401`을 출력하고 엔진을 종료한다.
- PostgreSQL 연결 예로 두 방식 모두 기본 설치 후 소비자 환경에서 `python -m pip install 'asyncpg==0.32.0'`을 실행한다. 호스트가 접속 정보를 주입한 `postgresql+asyncpg` URL로 엔진을 만들고 `async_sessionmaker(engine)`을 전달한다. SQLite를 사용하지 않으면 wheel 준비 명령에서도 `'.[sqlite]'`를 `. 'asyncpg==0.32.0'`으로 바꾼다. 선택 드라이버가 없으면 SQLAlchemy 엔진 생성 시 해당 모듈을 찾지 못한다. 예제는 외부 DB에 접속하지 않는다.

## 호스트 연결

```python
from typing import Annotated
from fastapi import Depends, FastAPI
from shared_authentication import Limiter, User, create_auth
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


def application(sessions: async_sessionmaker[AsyncSession], origin: str, limiter: Limiter):
    app = FastAPI()
    auth = create_auth(sessions, origin=origin, limiter=limiter)
    app.include_router(auth.router)

    @app.post("/profile", dependencies=[Depends(auth.csrf)])
    async def profile(user: Annotated[User, Depends(auth.current_user)]):
        return user

    return app
```

- `create_auth(sessions, *, origin, limiter, lifetime_seconds=28800, idle_seconds=1800, window_seconds=600, identifier_limit=5, ip_limit=30) -> Auth`를 앱과 이벤트 루프마다 한 번 호출한다. 호스트가 같은 DB에 연결되는 SQLAlchemy 2 비동기 팩토리를 제공한다. 팩토리 호출마다 새 세션을 사용하고 작업별 커밋·롤백과 닫기를 수행한다. 엔진 생성·종료, 제한기 수명과 스키마 변경은 호스트가 맡는다. 환경변수나 전역 설정을 변경하지 않는다.
- `origin`은 브라우저가 보내는 정확한 HTTPS 출처다. 예를 들어 `https://app.example.org`처럼 소문자 ASCII 호스트와 필요한 비기본 포트만 사용한다. 경로, 끝 슬래시, 기본 포트 443, 사용자 정보는 제외한다. 잘못된 출처와 1~2147483647 범위를 벗어난 정수 또는 정수가 아닌 기한은 `ValueError`, attempt 메서드가 없는 제한기는 `TypeError`다.
- `auth.router`는 APIRouter다. `await auth.current_user(request)`는 활성 계정의 불변 `User(id: int, email: str)`를 반환한다. 인증된 요청에서 유휴 시각을 갱신한다. GET·HEAD·OPTIONS 이외에는 갱신 전에 CSRF도 검사한다. 계정별 리소스 권한은 호스트가 별도로 검사한다.
- `await auth.csrf(request)`는 사전 세션과 로그인 세션 모두에서 Origin 및 X-CSRF-Token을 검증하고 성공하면 None을 반환한다. 사용자 인증이 필요한 경로에는 current_user도 연결한다. 실패 시 FastAPI HTTPException이 발생한다.
- `await auth.change_password(user_id: int, password: str)`와 `await auth.deactivate(user_id: int)`는 신뢰된 호스트가 권한과 재인증을 확인한 뒤 호출하는 관리 함수다. 각 변경과 해당 계정의 모든 세션 폐기는 하나의 트랜잭션이다. 성공은 None, 없는 계정은 LookupError, 비밀번호 길이 오류는 ValueError다. 직접 SQL로 비밀번호를 변경하거나 계정 ID를 재사용하지 않는다.

## 브라우저 계약

| 요청 | 성공 결과 |
| --- | --- |
| GET /auth/csrf | 200과 `{"csrf_token": "…"}`. 유효 세션이 없으면 사전 세션을 만든다. |
| POST /auth/register | 신규·중복 모두 202와 `{"accepted": true}`. 자동 로그인하지 않는다. |
| POST /auth/login | 기존 세션을 폐기하고 새 쿠키와 200, id·email만 반환한다. 재로그인도 같다. |
| GET /auth/me | 활성 세션의 id·email만 200으로 반환한다. |
| POST /auth/logout | 현재 세션만 폐기하고 같은 범위의 쿠키를 삭제한다. 본문 없는 204다. |

가입·로그인은 application/json 객체로 문자열 email과 password만 받는다. 이메일은 앞뒤 공백을 제거하고 email-validator로 검증한다. 정규화된 로컬 파트에서는 ASCII A–Z만 소문자로 통일한 다음 유니코드 NFC를 다시 적용한다. 소문자 변환으로 새롭게 조합할 수 있는 문자도 같은 키로 저장하므로 반환된 이메일을 그대로 로그인에 사용할 수 있다. 도메인은 라이브러리의 IDNA ASCII 표기(ascii_domain)를 사용한다. 예를 들어 `faß.example.org`와 `xn--fa-hia.example.org`는 같은 도메인이며 `fass.example.org`는 별개다. 가입, 공개 email, 로그인과 제한 키에 같은 정책을 사용한다. DB 고유 제약과 조회도 이 문자열을 정확히 구분해야 한다. DNS나 소유권은 확인하지 않는다. 비밀번호는 공백을 유지한 8~1024자다. 로그인 성공 시 해시 매개변수가 변경되었으면 다시 해시한다.

GET /auth/csrf는 `Sec-Fetch-Site: same-origin` 또는 설정과 일치하는 `Origin`이 필요하다. 둘 다 있으면 각각 일치해야 한다. 둘 다 없거나 어느 한쪽이 중복·불일치하면 세션을 조회하거나 쿠키를 발급하기 전에 403을 반환한다. 동일 출처 브라우저 fetch에서는 브라우저가 전송하는 Fetch Metadata를 프록시가 보존해야 한다. 비브라우저 클라이언트는 이 GET에도 정확한 Origin을 보낸다.

모든 POST에는 설정한 Origin과 현재 세션의 X-CSRF-Token이 각각 한 번 필요하다. 브라우저는 Origin을 자동으로 보낸다. 로그인 직후 토큰을 다시 얻는다. 예시는 입력 폼에서 전달된 값을 사용한다.

```js
async function login(email, password) {
  const csrf = async () => {
    const r = await fetch("/auth/csrf", {credentials: "same-origin", cache: "no-store"});
    if (!r.ok) throw new Error("CSRF request failed");
    return (await r.json()).csrf_token;
  };
  const r = await fetch("/auth/login", {
    method: "POST", credentials: "same-origin",
    headers: {"Content-Type": "application/json", "X-CSRF-Token": await csrf()},
    body: JSON.stringify({email, password})
  });
  if (!r.ok) throw new Error("Login failed");
  return {user: await r.json(), csrf: await csrf()};
}
```

응답은 no-store다. 세션 ID는 `__Host-session` 쿠키에만 전달한다. Secure, HttpOnly, SameSite=Strict, Path=/를 사용하며 Domain과 로그인 쿠키의 영구 만료는 지정하지 않는다. 서버 UTC 기준으로 발급 후 8시간 또는 마지막 인증 활동 후 30분에 도달하는 순간부터 거부한다. 사전 세션에도 두 기한을 적용한다. /csrf 조회, 실패한 로그인, 거부된 CSRF 요청은 유휴 기한을 연장하지 않는다. 다른 브라우저의 독립 세션은 동시 사용 가능하다.

| 상태 | 처리 |
| --- | --- |
| 401 | 계정 미존재·비활성·비밀번호 불일치는 같은 응답이다. /me는 미인증·만료·폐기도 거부한다. |
| 403 | Origin·CSRF 누락 또는 불일치, 변경 요청의 만료·폐기된 세션이다. 세션 상태를 확인하고 토큰을 다시 얻는다. |
| 415 / 422 | JSON 이외의 미디어 타입 / 잘못된 입력이다. 권한을 포함한 추가 필드도 거부한다. |
| 429 | Retry-After 초가 지나면 다시 시도할 수 있다. |
| 503 | SQLAlchemy 오류, 로그인 제한기 장애 또는 신뢰할 IP 부재다. 로그인에 실패하면 새 쿠키를 발급하지 않는다. |

## 제한기 계약

기본 정책은 600초 이동 창에서 식별자별 5회, IP별 30회다. 예를 들어 아래 호출은 15분 동안 식별자별 3회, IP별 10회로 강화한다.

```python
auth = create_auth(
    sessions,
    origin=origin,
    limiter=limiter,
    window_seconds=900,
    identifier_limit=3,
    ip_limit=10,
)
```

`create_auth`와 `Auth` 생성자 모두 세 옵션을 키워드로 받는다. 지정한 값만 바뀌며 세션 기한과 독립적이다. 초와 횟수는 기존 기한과 같이 1~2147483647 범위의 내장 int만 허용한다. 0, 음수, bool, 실수, 문자열과 None 등은 앱 구성 시 `ValueError`로 거부한다. 제한을 끄는 값은 없다. 지나치게 짧은 창이나 높은 한도는 보호 효과를 낮춘다. 호스트는 저장소의 지원 범위와 정상적인 접속량을 확인한다.

호스트는 `Limiter` 프로토콜의 `attempt(identifier, ip, *, window_seconds, identifier_limit, ip_limit)`에서 비동기 컨텍스트 관리자를 반환한다. 예제의 DemoLimiter는 한 이벤트 루프에서만 작동한다. 운영에서는 모든 워커가 공유하는 저장소가 필요하다.

1. 정규화한 이메일과 ASGI request.client의 IP 두 키를 원자적으로 예약한다. 전달된 창에서 식별자 또는 IP 한도만큼 실패하면 **다음** 시도를 막는다. 동시 요청도 임계치를 우회하지 못하게 한다. 프록시 헤더는 컴포넌트가 직접 사용하지 않는다.
2. 허용이면 `Attempt()`, 차단이면 두 키가 모두 풀리기까지 남은 초를 올림한 `Attempt(retry_after=초)`를 yield한다. 양수이면 비밀번호를 확인하지 않는다.
3. 종료 시 `attempt.failed`가 참이면 두 키에 실패 시각을 기록하고 예약을 해제한다. 미등록 계정도 동일하다. 성공·차단은 실패에 추가하지 않는다. 장애는 예외로 전달하고 컨텍스트 내부의 예외를 삼키지 않는다. 종료 시 기록 실패도 503으로 중단한다.

## DB와 운영 조건

- `shared_authentication.metadata`는 SQLAlchemy MetaData다. 호스트가 마이그레이션으로 auth_accounts와 auth_sessions를 먼저 준비한다. 빈 시험 DB에서는 `async with engine.begin() as conn:` 안에서 `await conn.run_sync(metadata.create_all)`을 사용할 수 있다. 세션은 식별자 SHA-256 조회 키, user_id(사전 세션은 0), UTC 발급·최근 활동 시각, 폐기 여부, CSRF 키와 토큰을 보관한다. 호스트가 만료·폐기 행을 주기적으로 삭제한다. 모든 워커의 시계와 정책을 일치시킨다.
- SQLite(aiosqlite 0.22.1)와 PostgreSQL 17.12(asyncpg 0.32.0)에서 검증했다. 가입 INSERT는 단일 트랜잭션에서 처리한다. 유일성 충돌 시 롤백을 마친 뒤 별도 세션에서 같은 계정을 확인하면 중복 202를 반환한다. 커밋 전 장애는 롤백하고 503을 반환한다. 별도 DB 사용 시 호환 비동기 드라이버, 트랜잭션·유일성·조건부 갱신 행 수를 검증한다. DB와 공유 제한 기록은 재시작해도 보존한다. 서버의 메모리 SQLite는 예제 전용이다. non-root 계정에는 테이블 읽기·쓰기 권한, 파일 DB에는 전용 영속 볼륨과 디렉터리 쓰기 권한이 필요하다.
- 이미지에 대상 OS·CPU·Python에 맞는 greenlet, argon2-cffi, pydantic-core와 드라이버 wheel을 설치한다. 요청을 취소해도 이미 시작된 해시·검증·재해시 작업이 종료될 때까지 실행 자리를 유지한다. 동시 작업은 Auth당 두 개까지 수행하므로 해시 메모리만 약 128 MiB의 여유가 필요하다. 프록시에서 요청 본문·헤더 크기와 가입·세션 발급 빈도를 제한한다.
- 쿠키는 포트별로 격리되지 않는다. 동일 호스트 이름의 다른 HTTPS 포트 서비스도 세션 쿠키를 수신할 수 있다. HttpOnly와 Origin 검사는 이 전달을 막지 않는다. 같은 호스트 이름에서는 모든 HTTPS 서비스가 세션을 다룰 만큼 신뢰되어야 한다. 서로 신뢰하지 않는 서비스에는 별도 호스트 이름을 사용한다.
- TLS 종료, Host 검증, 허용 프록시 제한, 안전한 DB 접속 정보 주입과 XSS 방지는 호스트가 맡는다. 엔진은 `echo=False, hide_parameters=True`로 설정한다. 디버그 화면, SQL·본문·헤더·쿠키·예외 지역 변수 로깅과 추적 도구의 민감 정보 수집을 차단한다. 비밀번호, 해시, 세션과 CSRF 값은 URL, Web Storage, 로그, 이미지나 빌드 인자에 남기지 않는다.
- 교차 출처, OAuth, Bearer, 이메일 인증, 계정 복구, 역할 및 접근 권한 관리는 제공하지 않는다. 외부 DB·분산 제한기와 다른 브라우저의 운영 적합성은 별도 확인이 필요하다.

### 최초 검토 후보에서 이전

새 DB에는 현재 metadata를 사용한다. 미배포 후보 `5717713`과 `15cf6bb`는 주소 전체에 casefold를 적용했으므로 저장된 문자열에서 원래 메일 도메인과 로컬 파트를 복원할 수 없다. 이전 후보에서 계정을 가져오려면 먼저 모든 세션을 폐기하고, 독립적으로 확인한 원본 주소와 소유자를 대조해 새 규칙으로 변환한다. 충돌하거나 소유권을 확인할 수 없는 행은 격리해 재확인한다. 저장값에서 추정한 주소로 계정을 병합하거나 복구 메일을 보내지 않는다. 시험 전용 데이터라면 별도 빈 DB에서 검증한다.

후보 `05f01f4`에서는 ASCII 소문자 변환 후 NFC를 다시 적용하지 않았다. 이 후보의 DB를 유지하려면 트래픽을 중지하고 계정·세션을 백업한 뒤 로컬 파트에 NFC를 적용한 새 키를 먼저 대조한다. 같은 키로 합쳐지는 행은 자동 병합하지 않고 격리해 소유자를 재확인한다. 해당 세션을 폐기하고 충돌이 해소된 주소만 갱신한다. 제한기에서도 기존 표기의 실패 기록을 새 키에 합산하거나 기존 제한 창이 끝난 뒤 재개한다.

최초 검토 후보(`5717713`)로 테이블을 이미 생성했다면 `create_all`만으로 기존 열이 변경되지 않는다. 호스트가 트래픽을 중지하고 계정·세션을 백업한 뒤 아래 SQLite 변경을 한 번 적용한다. 다른 DB는 같은 의미의 마이그레이션을 준비한다. 혼합 버전 워커를 실행하지 않는다.

```sql
ALTER TABLE auth_accounts ADD COLUMN credential_version INTEGER NOT NULL DEFAULT 0;
```

기존 행의 초깃값 0과 계정·세션 개수를 확인한 뒤 모든 워커를 함께 교체한다. 비밀번호 변경과 비활성화는 이 값을 증가시켜 진행 중인 이전 로그인도 무효화한다. 로그인에 따른 해시 비용 갱신은 값을 유지하므로 독립 세션에서 동시에 재해시할 수 있다. 이전 실패 시 서비스를 중지한 상태에서 스키마와 백업을 대조한다. 이전 스키마용 호스트는 기본값이 있는 추가 열을 그대로 둘 수 있다. 롤백 시 모든 세션을 폐기하고 변경 후 계정 정보를 보존한다. 보안 수정 전 검토 후보를 운영에 재배포하지 않는다.

## 검증

새 가상환경에서 기본 시험과 예제를 실행한다. HTTPS 시험은 별도 명령으로 실행하며 Chromium과 해당 OS용 브라우저 시스템 라이브러리가 필요하다. 임시 인증서의 공개 키만 신뢰하고 루프백의 동적 포트 두 개로 Origin을 구분한다. localhost와 127.0.0.1을 사용해 교차 사이트 최상위 탐색도 검사한다. 소스 배포본에는 테스트 의존성 파일이 없으므로 해당 버전의 Git 원본에서 tests/requirements.txt를 별도로 확보한다.

```sh
python -m pip install '.[sqlite]' 'pytest>=8,<10' -r tests/requirements.txt
python -m pytest -q tests
python examples/basic.py
python -m playwright install chromium --only-shell
python -m pytest -q tests/https_browser.py
```

[PostgreSQL HTTPS 시험](tests/postgresql.py)은 각 반입 방식의 새 기본 환경에서 실행한다. tests/requirements.txt에는 SQLite 시험용 드라이버가 있으므로 이 경우 사용하지 않는다. 호스트가 127.0.0.1 동적 포트에 일회용 PostgreSQL을 준비하고 `auth_test` DB에 스키마 생성 권한이 있는 동명의 일반 계정을 둔다. 포트와 임시 비밀번호는 시험 프로세스의 `AUTH_TEST_PG_PORT`와 `AUTH_TEST_PG_PASSWORD`로 전달한다. 시험은 임의 스키마를 만들고 종료 시 그 스키마만 제거한다. 외부 소비자에서는 tests 디렉터리를 복사하고 다음을 실행한다.

```sh
python -m pip install 'asyncpg==0.32.0' 'pytest>=8,<10' 'pytest-asyncio>=1.2,<2' 'playwright>=1.60,<2' 'trustme>=1.2,<2' 'uvicorn>=0.40,<1' 'cryptography>=46,<52'
python -m pip check
python -m playwright install chromium --only-shell
python -m pytest -qs tests/postgresql.py
```

[기본 시험](tests/test_auth.py)과 [브라우저 시험](tests/https_browser.py) 모두 건너뛴 항목 없이 통과해야 한다. 업데이트 시 [배포 이력](RELEASES.md)의 기준 커밋과 체크섬을 확인하고 호스트의 런타임 잠금 및 마이그레이션을 함께 검증한다.

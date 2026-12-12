# 후속 Component 개발 계획

현재 Registry에 있는 [Configuration Manager](../../components/core/configuration/README.md)가 기준 구현이다. 아래 11개는 **후속 구현 계약**이다. 이 문서의 함수명과 타입은 개발 시작점을 정하고, 패키지 버전과 구체적인 라이브러리는 각 구현에서 호환성·유지보수 상태를 확인해 확정한다. 사용 가능 여부는 [Registry](../../registry.yaml)를 기준으로 판단한다.

## 독립 작업 규칙

- [작업 분담과 시작 절차](../../AGENTS.md)에 따라 11개 모두 `foundation-refinement-v1`의 동일한 커밋에서 별도 브랜치와 worktree로 시작한다. 현재 `main`에는 Foundation이 없다. 담당자는 자신의 디렉터리와 인계용 행을 준비하고 통합 담당자가 Registry, 스키마, 공통 잠금 파일 변경을 확정한다.
- [공통 검증 기준](VALIDATION.md)에 따라 모든 항목을 로컬 환경과 소비자 Docker 이미지에서 확인한다. 런타임과 시스템 요구사항, 호스트 주입값, non-root 권한과 영속성 경계를 문서화한다.
- 기본값은 다른 Component에 대한 필수 의존성 0개다. 명시한 팩토리, 데이터 타입, 콜백으로 연결하고 테스트에서 같은 경계를 대체한다. 필수 의존성이 새로 생기면 영향 및 주입 대안을 검토하고 정확한 ID·버전을 선언한다. 미등록 항목에 의존하는 구현은 먼저 통합하지 않는다.
- Python은 `shared-components-<kebab-id>` 배포 이름, `shared_<id>` import 이름, 독립 `pyproject.toml`과 wheel을 기본으로 한다. 예를 들어 `http_client`는 `shared-components-http-client`, `shared_http_client`다. 타입을 노출하고 Pytest에서 공개 API로 시험한다. Core에 FastAPI를 설치할 필요가 없어야 한다.
- 프런트엔드는 TypeScript + React Web 소스 복사를 기본으로 한다. `src/index.ts`에서 공개 컴포넌트와 props 타입을 export한다. React는 호스트가 한 번만 제공한다. 필수 npm 의존성의 지원 범위와 호스트가 제공할 패키지를 명시한다. 스타일은 로컬 CSS, CSS 변수, `className` 및 슬롯으로 조정할 수 있게 하고 전역 reset, 고정 브랜드와 특정 라우터 의존을 피한다.
- 각 구현은 [명세](COMPONENT_SPEC.md)와 [기여 규칙](../../AGENTS.md)을 따른다. 공개 계약을 변경하면 변경 이유, 소비자 영향, 대체 API를 함께 남긴다.

## Core · 독립적인 다섯 작업

### `core/logging` · Logging

- `create_logger(name: str, *, level="INFO", stream=None, file=None, redact_keys=...) -> Logger`와 `logger.log(level, event: str, **fields) -> None`을 제공한다. `close()`는 자신이 연 파일만 닫는다.
- 표준 logging의 핸들러와 JSON 직렬화를 우선한다. UTC 시각, 레벨, 이름, 이벤트와 구조화된 필드를 한 줄로 쓴다. 기본 키에는 password, token, authorization, cookie를 포함한다. 중첩 객체와 목록에서도 대소문자를 무시하고 마스킹하며 원본은 보존한다. 자유 텍스트에는 호스트가 비밀을 넣지 않아야 한다.
- 메모리 스트림과 임시 파일로 레벨 경계, 직렬화, 중복 초기화, 실패한 파일 열기, 로그 중복과 민감값 누출을 검사한다. 루트 로거가 바뀌지 않아야 한다.

### `core/error_handling` · Error Handler

- `AppError(code: str, message: str, *, status: int = 400)`와 `to_response(exc: Exception, *, request_id: str | None = None) -> tuple[int, dict]`를 제공한다. 코드는 기계 판독용이고 메시지는 외부 공개 가능해야 한다.
- 결과 본문은 `{"error":{"code":"...","message":"..."}}`이며 주어진 경우에만 최상위 `request_id`를 넣는다. 알 수 없는 예외는 500과 고정 `internal_error` 메시지로 변환한다. FastAPI 예외 핸들러 등록은 호스트가 맡는다.
- 허용 상태 범위 400~599, 잘못된 코드, JSON 직렬화, 예외 원인·경로·비밀값 비노출, 요청 ID의 유무를 시험한다.

### `core/http_client` · HTTP Client

[HTTPX](https://www.python-httpx.org/async/)의 두 실행 모델을 그대로 사용한다. 공통 부분은 정책과 오류 변환에 한정한다. 공통 기반 클래스나 자체 전송 프레임워크를 도입하지 않는다.

| 실행 환경 | 공개 계약 | 리소스 수명 |
| --- | --- | --- |
| 동기 CLI·배치 | `HttpClient(*, timeout: float, max_attempts: int = 1, transport=None)`, `client.request(...) -> httpx.Response` | `with` 종료 또는 `close()`로 소유한 연결 풀을 닫는다 |
| FastAPI 등 비동기 환경 | `AsyncHttpClient`에 같은 옵션, `await client.request(...) -> httpx.Response` | `async with` 종료 또는 `await aclose()`로 정리한다. 호스트 lifespan 안에서 재사용한다 |

- 두 메서드 모두 `request(method, url, *, headers=None, params=None, json=None)`을 받는다. [타임아웃](https://www.python-httpx.org/advanced/timeouts/)은 연결·읽기·쓰기·풀 대기의 단계별 초 단위로 설정한다. 양의 유한값을 받고 최초 시도를 포함한 `max_attempts`는 양의 정수다.
- 재시도는 본문 없는 GET·HEAD의 연결 실패(`httpx.ConnectError`)와 502·503·504에 한정한다. 지연에 상한을 두고 HTTPX 전송 계층의 중복 재시도를 피한다. POST, 인증 실패, 타임아웃, 응답을 이미 소비한 요청은 반복하지 않는다. 비동기 경로는 네트워크와 대기 모두 이벤트 루프에 제어권을 돌려준다. 취소는 지연 없이 전파한다.
- `HttpClientError(kind, status, attempts)`는 타임아웃·전송·HTTP 상태 실패를 구분한다. 상태가 없으면 `None`이다. 오류, 예외 연결과 로그에 인증 헤더, 쿠키, 쿼리나 본문을 노출하지 않는다. 주소와 인증값은 호스트가 공급한다.
- **수용 시험**은 동기와 비동기 각각에 대해 성공, 제한 경계, 성공 후 재시도 중단, 재시도 금지, 비밀값 비노출, 정상·예외 종료와 닫은 클라이언트 재사용 실패를 모의 전송으로 확인한다. 로컬 지연 서버로 양쪽의 실제 타임아웃을 재현한다. 비동기 대기 중 별도 코루틴이 진행하고 취소해도 풀이 정리되는지 확인한다.

### `core/database` · Database Manager

- 비동기 SQLAlchemy 2 계열을 기준으로 `Database(url)`, `db.sessions: async_sessionmaker[AsyncSession]`, `async with db.transaction() as session`, `await db.close()`를 제공한다. 각 요청은 새로운 세션을 쓴다.
- 정상 종료 시 커밋, 예외 시 롤백하고 양쪽에서 세션을 닫는다. Alembic에 엔진 연결과 호스트의 모델 메타데이터를 전달하는 예제를 제공한다. 스키마를 import 시 자동 변경하지 않는다.
- 임시 SQLite와 격리된 PostgreSQL에서 각각 연결, 독립 세션, 실패 롤백, 제약 위반 후 재사용, 마이그레이션 적용과 되돌리기를 검증한다. 드라이버는 설치에 필요한 것만 선택할 수 있게 한다. 미실행 DB는 결과에 별도 표시한다.

### `core/storage` · Storage Manager

첫 구현은 호스트가 루트를 제공하는 `LocalStorage(root: Path)`다. `Storage` 프로토콜은 논리 키를 사용한다. 아래 `source`와 `destination`은 호출자가 지정한 로컬 파일 경로다. 저장소 내부 경로는 반환하지 않는다.

| 공개 인터페이스 | 결과와 경계 |
| --- | --- |
| `put(key: str, data: bytes, *, overwrite: bool = False) -> None` | 작은 객체의 전체 바이트 저장 |
| `get(key: str) -> bytes` | 작은 객체의 전체 내용 반환 |
| `put_file(key: str, source: Path, *, overwrite: bool = False) -> None` | 원본을 보존하면서 일정 크기의 버퍼로 업로드 |
| `download_to(key: str, destination: Path, *, overwrite: bool = False) -> None` | 대상 경로와 같은 파일 시스템에서 임시 파일을 거쳐 내려받기 |
| `exists(key: str) -> bool` | 정상 키가 없을 때만 `False` |
| `stat(key: str) -> ObjectStat` | 최소 `size_bytes: int`와 선택적인 `modified_at: Optional[datetime]`을 갖는 읽기 전용 메타데이터 |
| `delete(key: str) -> bool` | 삭제하면 `True`, 누락이면 `False` |

- `get`, `stat`, `download_to`의 누락은 `FileNotFoundError`다. 절대 키, 빈 구간, 현재·상위 경로 구간과 역슬래시를 거부한다. 저장소 키와 업로드 원본·다운로드 대상의 중간 경로 및 최종 파일에서 심볼릭 링크를 따라가지 않는다. 잘못된 키는 `ValueError`, 접근 권한 문제는 명시적인 오류로 구분한다. 경로 검사와 실제 열기 사이의 링크 교체도 시험한다. 호스트는 신뢰하는 입출력 경로와 최소 권한의 전용 루트를 주입한다.
- `put`, `put_file`, `download_to`는 같은 파일 시스템의 고유 임시 파일에 완전히 쓴 후 원자적으로 공개한다. 기본값은 기존 파일을 보존하며 동시 쓰기에서 한 건만 성공하고 나머지는 `FileExistsError`다. 존재 확인 후 무조건 덮어쓰는 구현을 피한다. `overwrite=True`이면 마지막으로 공개한 완성본이 남는다. 독자는 이전 완성본 또는 새 완성본만 볼 수 있어야 한다.
- 쓰기·복사·취소 실패 시 임시 파일을 정리하고 기존 완성본을 유지한다. 강제 종료로 남은 내부 임시 파일은 호스트가 활성 쓰기와 구분해 회수할 수 있도록 규칙을 명시한다. 대용량 경로는 `get`이나 전체 파일 읽기를 경유하지 않는다.
- **수용 시험**은 0바이트, 다중 청크, 중첩 키, 크기, 누락, 권한 실패, 동시 쓰기와 덮어쓰기, 링크, 중단 및 디스크 오류를 포함한다. 임시 볼륨과 대체 구현에 공통 계약을 적용한다. 대용량·재시작 시험은 아래 조합 기준을 따른다. S3 등 Object Storage는 향후 별도 어댑터 후보이며 이번 구현에서 제외한다.

## Services · 독립적인 두 작업

### `services/authentication` · Authentication

MVP는 **동일 출처 React Web과 FastAPI 사이의 서버 세션 쿠키**를 사용한다. 서버에서 즉시 폐기할 수 있고 프런트엔드가 인증용 토큰을 보관할 필요가 없다. OAuth, 소셜 로그인, 별도 Bearer 전송과 복잡한 권한 관리는 제외한다.

`create_auth(sessions: async_sessionmaker[AsyncSession], *, origin: str, limiter, lifetime_seconds=28800, idle_seconds=1800) -> Auth`가 `router`, `current_user` 및 상태 변경 요청용 CSRF 검증 의존성을 제공한다. 호스트가 세션 팩토리를 주입하므로 Database Manager 없이 임시 DB에서 시험할 수 있어야 한다.

| 엔드포인트 | 요청과 결과 |
| --- | --- |
| `GET /auth/csrf` | 인증 전 또는 현재 세션에 바인딩된 CSRF 토큰을 발급한다. 응답 캐시를 금지한다. |
| `POST /auth/register` | JSON 이메일·비밀번호를 받는다. 형식이 맞는 신규·중복 요청 모두 같은 202 응답을 주어 계정 존재 여부를 숨긴다. 클라이언트가 보낸 권한 필드는 거부한다. |
| `POST /auth/login` | JSON 자격 증명을 검증한다. 성공하면 이전 사전 세션을 폐기하고 새 쿠키를 발급한다. 200과 공개 사용자 정보만 반환한다. |
| `GET /auth/me` | 활성 세션의 공개 정보만 반환한다. 없거나 만료·폐기된 경우 401이다. |
| `POST /auth/logout` | 현재 세션을 서버에서 폐기하고 쿠키를 같은 범위에서 삭제한 뒤 204를 반환한다. |

**Component의 책임**

- 검증된 인증 라이브러리가 난수, 세션 발급·검증·폐기와 비밀번호 해시·검증을 맡는다. [Argon2id](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)와 라이브러리 관리 salt를 사용하고 배포 자원에 맞게 비용을 측정한다. 평문을 저장하지 않는다. 라이브러리 갱신 시 재해시 필요 여부를 검사한다.
- 불투명한 세션 ID는 `__Host-session`에만 전달한다. `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`를 설정하고 Domain은 생략한다. DB에는 라이브러리가 관리하는 세션, 발급·최근 활동 시각과 폐기 상태를 둔다. 로그인과 재인증 시 식별자를 교체하고 이전 식별자를 즉시 폐기한다.
- [세션 만료 정책](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)의 초기값은 유휴 30분, 절대 8시간이다. 서버 시각을 기준으로 둘 중 먼저 도달한 시점부터 거부한다. 승인된 인증 요청만 유휴 기한을 갱신한다. 절대 기한은 고정하며 재로그인으로만 새 세션을 만든다. 비밀번호 변경·계정 비활성화 시 해당 사용자의 모든 세션을 폐기한다.
- 가입·로그인·로그아웃을 포함한 상태 변경 요청은 설정한 HTTPS Origin과 세션에 바인딩된 `X-CSRF-Token`을 모두 검사한다. 누락·불일치는 403이다. [CSRF 방어](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)는 프레임워크 또는 검증된 라이브러리에 맡긴다. 세션 교체 후에는 토큰도 다시 얻는다.
- [로그인 시도 제한](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)은 정규화한 식별자와 신뢰할 수 있는 클라이언트 IP 각각에 적용한다. 초기 정책은 10분간 식별자당 실패 5회 또는 IP당 실패 30회 이후 429와 `Retry-After`를 반환하고 시간 창이 지나면 해제하는 방식이다. 존재하지 않는 계정에도 같은 정책을 적용한다. 인증 실패는 동일한 401 응답을 사용한다. 비밀번호, 쿠키, 원본 요청, CSRF 값, 해시를 검증 오류·응답·로그에서 제외한다.

**호스트의 책임**은 TLS 종료, 정확한 Origin과 신뢰할 프록시 설정, 세션 DB·마이그레이션·만료 레코드 정리, 여러 프로세스에서 공유되는 원자적 제한 저장소와 비밀 주입이다. 제한 저장소에 장애가 나면 로그인은 503으로 중단한다. 상태 변경 라우트에 CSRF 의존성을 연결하고 사용자별 리소스 접근 권한을 검사한다. 브라우저는 동일 출처 쿠키를 사용하고 CSRF 값만 메모리에 둔다. 인증 정보는 Web Storage, URL, 빌드 결과물에 저장하지 않는다.

**인증 라이브러리 선정은 구현 전에 진행한다.** 최근 보안 공지와 수정 이력, 유지보수·지원 정책, DB 세션·CSRF·제한 정책, 지원 Python/FastAPI 버전을 검토해 선정 근거와 버전을 기록한다. 예를 들어 [FastAPI Users](https://github.com/fastapi-users/fastapi-users#fastapi-users)는 유지보수 모드 여부를 재확인할 후보이다. 요구를 충족하지 못하면 라이브러리 조합을 다시 고른다.

가입 중복·권한 주입, 잘못된 비밀번호, 해시 저장과 재검증, 세션 고정 방지, 경계 시각 전후의 갱신·만료, 동시 세션, 로그아웃 후 재사용, 쿠키 속성, 로그인 포함 CSRF 거부, 제한 경계·해제와 저장소 장애, 민감값 비노출을 시험한다. 실제 브라우저에서는 HTTPS와 동일 출처 설정까지 검증한다.

### `services/task_manager` · Local Task Manager

- ID와 경로는 `task_manager`를 유지한다. 공개 클래스는 `LocalTaskManager(max_concurrency: int)`다. `submit(factory) -> str`, `get(id) -> Snapshot`, `cancel(id) -> bool`, `retry(id) -> str`, `await close()`를 제공한다. 팩토리는 진행률 콜백을 받는 비동기 함수다. 재시도할 때 코루틴을 새로 만든다.
- 스냅샷은 ID, 상태, 0~100의 단조 증가 진행률, 성공 결과 또는 공개 오류 코드를 가진다. `queued`에서 `running`을 거쳐 `succeeded`, `failed`, `cancelled` 중 하나로 끝난다. 대기 중 취소도 가능하다. 종료된 작업의 취소는 `False`, 실패·취소 후 재시도는 새 ID, 잘못된 상태는 `ValueError`, 없는 ID는 `KeyError`다.
- 단일 프로세스와 단일 asyncio 이벤트 루프에서 실행 수를 제한한다. 상태는 메모리에만 둔다. 취소 요청과 실제 취소 완료를 구분한다. 종료 시 새 작업을 거부하고 대기·실행 중 작업에 협력적 취소를 요청한 뒤 정리한다. 강제 중단을 보장하지 않으며 프로세스나 컨테이너 재시작 시 작업과 상태가 소실된다. 호스트가 종료 유예 시간과 외부 부작용의 정리를 책임진다.
- 이벤트로 실행 순서를 제어하며 동시성 상한, 취소와 완료 경합, 진행률 경계, 재시도와 종료를 시험한다. 컨테이너를 재시작하면 이전 ID가 존재하지 않아야 한다.
- **향후 별도 확장**인 Persistent/Distributed Task Manager는 영속 Job 상태, 독립 Worker와 다중 프로세스, 장애·재시작 후 복구를 다룬다. 직렬화 가능한 task type과 payload로 실행하며 로컬 `submit(factory)` 시그니처를 강제하지 않는다. Celery·Redis 등은 그 단계에서 검토한다. 이번 대상은 로컬 실행 모델뿐이다.

## Frontend · React Web 전용 네 작업

아래 네 항목은 브라우저 DOM·CSS·웹 접근성 API에 맞춘 React Web 전용이다. React Native/Expo는 네이티브 뷰와 스타일, 탐색 및 앱 번들링 환경이 다르다. 웹 소스의 직접 호환을 가정하지 않는다. 모바일은 실제 수요가 생기면 별도 ID와 플랫폼 테스트를 갖춘 독립 Component로 계획한다.

공통 검증은 TypeScript 타입 검사, Vitest와 Testing Library 사용자 이벤트, 소비자 앱의 Docker 빌드와 실제 브라우저 실행이다. 네트워크 호출은 호스트 콜백이 담당한다. 프런트엔드 공개 설정에 서버 비밀을 포함하지 않는다.

### `frontend/app_layout` · Application Layout

- `AppLayout({header, sidebar, navigation, activeId, onNavigate, children, className})`는 헤더·사이드바·본문 슬롯과 탐색 항목 `{id, label, href}` 목록을 받는다. 호스트가 활성 항목과 라우팅을 소유한다.
- 좁은 화면에서는 메뉴를 접고 토글의 접근 가능한 이름과 확장 상태를 제공한다. 데스크톱·모바일 너비, 긴 콘텐츠, 빈 목록, 활성 표시, 키보드 열기·닫기와 탐색 이벤트를 확인한다.

### `frontend/data_table` · Data Table

- `DataTable<T>({rows, columns, getRowId, pageSize, empty, className})`는 읽기 전용 데이터와 안정된 행 ID를 받는다. 열은 ID, 제목, 값 접근자와 선택적 셀 렌더러, 정렬·필터 설정을 갖는다. TanStack Table의 행 처리 기능을 검토한다.
- 로컬 검색 → 필터 → 정렬 → 페이지 분할 순으로 계산한다. 조건 변경 시 첫 페이지로 돌아가고 데이터 감소 시 범위를 보정한다. 빈 결과, 동일 정렬값, 마지막 페이지, 원본 불변성, 키보드 정렬과 접근성 속성을 검사한다.

### `frontend/form_system` · Form System

- `Form<T>({defaultValues, onSubmit, children, className})`은 렌더 함수에 `register`, `errors`, `isSubmitting`을 전달한다. 필드별 검증과 비동기 제출을 React Hook Form 등에 위임한다. 호스트가 내용과 제출 동작을 정의한다.
- 입력과 오류 설명을 연결하고 실패 시 입력을 유지한다. 필수값, 경계값, 첫 오류 포커스, 중복 제출 차단, 서버 실패 후 재제출, 정상 제출 시 전달 데이터를 시험한다.

### `frontend/feedback` · Feedback System

- `ToastProvider`와 `useToast().push({message, tone, durationMs})`, `Alert({tone, children})`, `Modal({open, title, onClose, children})`, `Loading({label})`, `EmptyState({title, action})`을 공개한다. 각 UI에 스타일을 전달할 수 있게 한다.
- 모달은 접근성을 갖춘 기존 대화상자 구현을 우선한다. 가짜 타이머로 알림 종료와 정리를 검사하고 브라우저에서 모달 포커스 진입·복귀, Escape, 스크린 리더용 상태, 빈 상태 액션을 확인한다. HTML 문자열을 직접 삽입하지 않는다.

## 통합 순서와 완료 기준

1. **개별 개발**에서 위 11개 작업은 서로의 소스 없이 시작할 수 있다. 필요한 외부 라이브러리의 버전 범위, 선택 근거와 실제 시험 버전을 각 항목에 남긴다. 미구현 기능을 Registry에 넣지 않는다.
2. **통합 검토**에서 각 항목의 개별 테스트, 패키지 또는 소스 복사 후 실행, 필수 의존성만 설치한 상태의 성공을 확인한다. 다른 항목의 소스나 개발 환경을 참조하면 수정한다. 공통 의존성 제약이 충돌하면 함께 사용할 수 있는 범위를 다시 검증한다.
3. **조합 예제**는 아래 선행 항목이 준비되는 순서대로 독립 디렉터리에 만든다. 필요한 항목만 반입하고 원본이 보이지 않는 환경에서 실행한다. 외부 연결이 필요한 시험은 로컬 대역과 실제 연동 결과를 구분한다.

| 후속 예제 | 준비할 Component | 최소 시나리오 |
| --- | --- | --- |
| CLI | configuration, logging, error_handling, http_client | 설정으로 로컬 API 조회, 실패 응답 표준화, 민감값 없는 구조화 로그 |
| Backend API | database, storage, task_manager | 작업을 등록해 파일을 저장하고 DB에서 결과 조회, 실패 시 롤백과 취소 확인 |
| Full-stack Web | authentication, database, app_layout, data_table, form_system, feedback | 가입과 로그인, 보호된 데이터의 검색·제출·오류 표시, 로그아웃 뒤 접근 거부 |

현재 [소비자 예제](../../examples/configuration_consumer/main.py)는 한 항목의 두 통합 경로만 검증한다. 위 세 예제의 조합 검증은 남아 있다.

### 조합 수용 기준 · 아직 실행하지 않은 후속 작업

| 검증 지점 | 기대 결과 |
| --- | --- |
| 독립 호스트 | 새 프로젝트에서 필요한 항목만 설치한다. 원본 경로와 개발 환경을 차단하고 공개 API로 각 예제의 성공·실패 흐름을 재현한다. |
| 의존성 | Python과 npm에서 각 항목의 단독 설치, 전체 호환 범위 해석과 선택한 조합의 동시 설치를 구분한다. 충돌 시 버전 강제 덮어쓰기를 피하고 충돌 쌍과 해결 근거를 기록한다. |
| Docker | Python wheel은 소비자 이미지 빌드 중 설치한다. React Web은 소비자 빌드 단계에서 타입 검사·테스트·번들링 후 최종 이미지의 정적 결과물을 브라우저로 확인한다. 저장소 마운트와 호스트 글로벌 패키지 없이 non-root 실행을 검증한다. |
| 외부 서비스 | PostgreSQL 등은 구현 후 호스트 Docker Compose에 격리한다. 헬스 체크와 마이그레이션 뒤 테스트하고 DB 주소·저장 루트·비밀을 실행 시 주입한다. 별도 서비스 네트워크와 전용 볼륨에서 재기동 후 데이터·권한을 확인한다. |
| 대용량 전송 | 예를 들어 256 MiB 메모리 제한의 소비자에서 64 MiB와 1 GiB 파일을 각각 업로드·다운로드한다. 스트림으로 생성·검증하고 크기, 해시, 청크 크기, 프로세스 최대 RSS와 컨테이너 메모리를 기록한다. 파일 크기에 비례한 메모리 증가나 OOM 없이 전송하고 중단 시 불완전한 파일이 공개되지 않아야 한다. |
| 과거 버전 | 각 예제의 이전 커밋이나 태그에서 소스와 잠금 파일을 복원한다. 보관한 산출물과 체크섬, 로컬 패치를 대조하고 기존 호스트 동작 및 업그레이드 후 호환성을 검사한다. |

### Backend API의 DB와 파일 일관성

Database와 Storage는 서로를 import하지 않는다. 두 리소스의 작업 순서와 보상은 **호스트 애플리케이션**이 소유한다. 각 Component의 로컬 트랜잭션이나 파일 원자성만으로 두 리소스 전체가 동시에 커밋된다고 가정하지 않는다.

1. 호스트가 요청 ID와 고유한 객체 키를 정하고 진행 중 상태를 기록한다. 같은 요청의 재실행은 기존 결과와 소유권을 확인한다. 미완료 객체는 조회에 노출하지 않는다.
2. 파일 저장과 크기·무결성 검증이 끝나면 DB 트랜잭션에서 참조와 완료 상태를 확정한다. 파일 저장이 실패하면 완료 참조를 남기지 않는다.
3. 롤백이 확정되거나 작업이 취소되면 해당 시도가 새로 만든 미참조 파일만 제거한다. 기존 공유 객체와 완료된 객체는 보존한다. 커밋 여부가 불명확하면 DB를 재조회해 확인한 후 정리한다.
4. 삭제 실패나 프로세스 중단에 대비해 호스트에 재처리 가능한 정리 기록을 남긴다. 재시작 후 진행 중 행과 고아 파일을 대조해 복구하거나 멱등적으로 제거한다. Local Task Manager의 메모리 상태에 복구를 의존하지 않는다.

파일 저장 직후의 DB 실패, 커밋 직후 응답 유실, 작업 중단, 삭제 실패, 동일 요청 재시도를 각각 재현한다. 성공 시 유효한 참조 한 건과 완성본 한 개가 남고, 복구 완료 후 깨진 참조나 고아 파일이 없어야 한다.

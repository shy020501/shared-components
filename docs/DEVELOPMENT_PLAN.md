# 후속 Component 개발 계획

현재 Registry에 있는 [Configuration Manager](../components/core/configuration/README.md)가 기준 구현이다. 아래 11개는 **후속 구현 계약**이다. 이 문서의 함수명과 타입은 개발 시작점을 정하고, 패키지 버전과 구체적인 라이브러리는 각 구현에서 호환성·유지보수 상태를 확인해 확정한다. 사용 가능 여부는 [Registry](../registry.yaml)를 기준으로 판단한다.

## 독립 작업 규칙

- 각 작업은 `components/<category>/<id>/` 한 곳을 소유한다. 공통 템플릿, 스키마, 잠금 파일 변경은 통합 담당자가 모은다. 각 작업은 자기 항목의 Registry 필드만 준비한다. 통합 시 ID 순으로 합치고 중복 검사와 전체 테스트를 다시 실행한다.
- 기본값은 다른 Component에 대한 필수 의존성 0개다. 명시한 팩토리, 데이터 타입, 콜백으로 연결하고 테스트에서 같은 경계를 대체한다. 필수 의존성이 새로 생기면 영향 및 주입 대안을 검토하고 정확한 ID·버전을 선언한다. 미등록 항목에 의존하는 구현은 먼저 통합하지 않는다.
- Python은 `shared-components-<kebab-id>` 배포 이름, `shared_<id>` import 이름, 독립 `pyproject.toml`과 wheel을 기본으로 한다. 예를 들어 `http_client`는 `shared-components-http-client`, `shared_http_client`다. 타입을 노출하고 Pytest에서 공개 API로 시험한다. Core에 FastAPI를 설치할 필요가 없어야 한다.
- 프런트엔드는 TypeScript + React 소스 복사를 기본으로 한다. `src/index.ts`에서 공개 컴포넌트와 props 타입을 export한다. React는 호스트가 한 번만 제공한다. 필수 npm 의존성의 지원 범위와 호스트가 제공할 패키지를 명시한다. 스타일은 로컬 CSS, CSS 변수, `className` 및 슬롯으로 조정할 수 있게 하고 전역 reset, 고정 브랜드와 특정 라우터 의존을 피한다.
- 각 구현은 [명세](COMPONENT_SPEC.md)와 [기여 규칙](../AGENTS.md)을 따른다. 공개 계약을 변경하면 변경 이유, 소비자 영향, 대체 API를 함께 남긴다.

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

- `HttpClient(*, timeout: float, max_attempts: int = 1, transport=None)`는 동기 컨텍스트 관리자로 쓴다. `request(method, url, *, headers=None, params=None, json=None) -> httpx.Response`를 제공한다. HTTPX의 연결 관리와 타임아웃을 활용한다.
- 최초 시도를 포함한 횟수와 각 요청 단계의 초 단위를 명시한다. 재시도는 본문 없는 GET·HEAD의 연결 실패와 502·503·504에 한정하고 지연 상한을 둔다. POST 및 인증 실패는 재시도하지 않는다. 타임아웃, 전송 실패와 상태 실패를 `HttpClientError`의 `kind`, `status`, `attempts`로 구분한다.
- 모의 전송 계층으로 횟수, 지연 상한, 성공 후 중단, 잘못된 옵션, 자원 정리와 오류의 인증 헤더·쿼리 비노출을 확인한다. 실제 로컬 서버에서도 타임아웃을 재현한다.

### `core/database` · Database Manager

- 비동기 SQLAlchemy 2 계열을 기준으로 `Database(url)`, `db.sessions: async_sessionmaker[AsyncSession]`, `async with db.transaction() as session`, `await db.close()`를 제공한다. 각 요청은 새로운 세션을 쓴다.
- 정상 종료 시 커밋, 예외 시 롤백하고 양쪽에서 세션을 닫는다. Alembic에 엔진 연결과 호스트의 모델 메타데이터를 전달하는 예제를 제공한다. 스키마를 import 시 자동 변경하지 않는다.
- 임시 SQLite와 격리된 PostgreSQL에서 각각 연결, 독립 세션, 실패 롤백, 제약 위반 후 재사용, 마이그레이션 적용과 되돌리기를 검증한다. 드라이버는 설치에 필요한 것만 선택할 수 있게 한다. 미실행 DB는 결과에 별도 표시한다.

### `core/storage` · Storage Manager

- `Storage` 프로토콜은 `put(key: str, data: bytes, *, overwrite: bool = False) -> None`, `get(key) -> bytes`, `delete(key) -> bool`이다. 첫 구현은 `LocalStorage(root: Path)`다.
- 상대 키만 받는다. 누락 조회는 `FileNotFoundError`, 중복 저장은 `FileExistsError`, 누락 삭제는 `False`다. 잘못된 키는 `ValueError`로 거부한다. 루트 외부 파일을 읽거나 변경할 수 없어야 한다.
- 임시 디렉터리와 테스트용 대체 구현에 공통 계약 테스트를 적용한다. 빈 바이트, 중첩 키, 덮어쓰기, 경로 이탈, 심볼릭 링크, 쓰기 중 실패를 검증한다.

## Services · 독립적인 두 작업

### `services/authentication` · Authentication

- `create_auth(sessions: async_sessionmaker[AsyncSession], *, lifetime_seconds: int) -> Auth`가 FastAPI용 `router`와 `current_user` 의존성을 제공한다. Database Manager 없이도 테스트용 세션 팩토리로 검증한다. 영속 테이블과 마이그레이션 연결 방법을 공개한다.
- 호스트가 `/auth`에 마운트한다. 가입은 `POST /register`로 이메일·비밀번호를 받아 공개 사용자 정보와 201을 반환한다. `POST /login`은 자격 증명을 검증하고 만료 가능한 세션을 발급한다. `GET /me`는 활성 세션의 공개 사용자 정보만 반환한다. `POST /logout`은 현재 세션을 서버에서 무효화하고 204를 반환한다. 세션이 없거나 만료된 보호 요청은 401이다.
- 비밀번호 저장·검증, 난수, 세션 생성·검증·폐기를 검증된 인증 라이브러리에 위임한다. [FastAPI Users의 DB 전략](https://fastapi-users.github.io/fastapi-users/15.0/configuration/authentication/strategies/database/)은 검토 후보이며 [유지보수 모드 공지](https://github.com/fastapi-users/fastapi-users#fastapi-users)를 고려해 선정 시 보안 지원을 재확인한다. 프런트엔드 연결 전에 전송 방식과 요청 형식을 확정한다.
- 중복 가입, 권한 필드 주입 거부, 잘못된 비밀번호, 만료, 로그아웃 후 재사용 거부, 독립 세션과 민감값 비노출을 검증한다. [OWASP 세션 지침](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)을 기준으로 HTTPS, 브라우저 저장 방식, 쿠키를 쓸 경우 속성과 CSRF 방어를 함께 점검한다.

### `services/task_manager` · Task Manager

- `TaskManager(max_concurrency: int)`에 `submit(factory) -> str`, `get(id) -> Snapshot`, `cancel(id) -> bool`, `retry(id) -> str`, `await close()`를 제공한다. 팩토리는 진행률 콜백을 받는 비동기 함수다. 재시도할 때 코루틴을 새로 만든다.
- 스냅샷은 ID, 상태, 0~100의 단조 증가 진행률, 성공 결과 또는 공개 오류 코드를 가진다. 상태는 `queued → running → succeeded | failed | cancelled`이며 대기 중에도 취소할 수 있다. 종료된 작업의 취소는 `False`, 실패·취소 후 재시도는 새 ID, 잘못된 상태는 `ValueError`, 없는 ID는 `KeyError`다.
- MVP는 단일 프로세스·이벤트 루프에서 동시 실행 수를 제한하고 협력적 취소만 지원한다. 종료 시 새 작업을 거부하고 대기·실행 중 작업에 취소를 요청한 뒤 정리한다. 강제 중단, 재시작 후 복구, 분산 실행, 영속 결과 저장은 지원하지 않는다.
- 이벤트로 실행 순서를 제어하며 동시성 상한, 취소와 완료 경합, 진행률 경계, 실패 후 재시도, 종료와 재생성 후 상태 소실을 검사한다. 시간 지연에만 의존하는 테스트를 피한다.

## Frontend · 독립적인 네 작업

공통 검증은 TypeScript 타입 검사, Vitest와 Testing Library의 사용자 이벤트, 소비자 앱 빌드다. 레이아웃과 포커스 동작은 실제 브라우저에서도 확인한다. 서버 API 호출은 props로 전달한 콜백이 담당한다.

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

현재 [소비자 예제](../examples/configuration_consumer/main.py)는 한 항목의 두 통합 경로만 검증한다. 위 세 예제의 조합 검증은 남아 있다.

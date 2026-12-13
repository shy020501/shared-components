# Shared Components

여러 독립 프로젝트에서 재사용할 수 있는 Component를 지속적으로 개발하고 관리하는 라이브러리입니다. Coding Agent는 필요한 항목을 찾아 개별적으로 가져오고, 프로젝트 개발의 레퍼런스로 사용할 수 있게 설계하였습니다.

## Usage

1. [`registry.yaml`](registry.yaml)에서 기능이나 태그로 필요한 Component를 찾고, 버전과 디렉터리 경로를 확인합니다.
2. 해당 디렉터리의 `component.yaml`에서 지원 환경, 의존성, 공개 API와 통합 방식(패키지 설치 또는 소스 복사)을 확인합니다.
3. 같은 디렉터리의 `README.md`를 따라 설치하고 예제를 실행해 기본 동작과 설정 방법을 확인합니다.

**Configuration Manager 예시** · [명세](components/core/configuration/component.yaml) → [사용법](components/core/configuration/README.md) → [실행 예제](components/core/configuration/examples/basic.py) → [프로젝트 연동 예제](examples/configuration_consumer/main.py)

## Components

| 분류 | Component | 주요 기능 |
| --- | --- | --- |
| Core | [Configuration Manager](components/core/configuration/README.md) | TOML 설정과 환경변수를 병합하고 Pydantic 모델로 검증합니다. |
| Core | [Logging](components/core/logging/README.md) | 중첩된 데이터에서 민감한 필드의 값을 가리고 JSON 로그를 콘솔이나 파일에 기록합니다. |
| Core | [Error Handler](components/core/error_handling/README.md) | 예외를 일관된 JSON 오류 응답으로 변환하고 내부 오류 정보를 숨깁니다. |
| Core | [HTTP Client](components/core/http_client/README.md) | 동기·비동기 HTTP 요청에 스트리밍, 응답 크기 제한과 재시도 정책을 제공합니다. |
| Core | [Database Manager](components/core/database/README.md) | SQLite와 PostgreSQL의 비동기 세션, 연결 풀과 트랜잭션을 관리합니다. |
| Core | [Storage Manager](components/core/storage/README.md) | 로컬 저장소에 바이트와 파일을 원자적으로 저장하고 조회·삭제합니다. |
| Services | [Authentication](components/services/authentication/README.md) | FastAPI에 회원가입, 세션 쿠키 기반 로그인·로그아웃과 CSRF 방어를 제공합니다. |
| Services | [Local Task Manager](components/services/task_manager/README.md) | 단일 asyncio 루프에서 작업의 동시 실행 수, 진행률, 취소와 재시도를 관리합니다. |
| Services | [Authorization](components/services/authorization/README.md) | 역할별 허용 목록과 리소스 조건을 모두 확인하고 명시적인 허용이 없으면 작업을 거부합니다. |
| Services | [Notification Email](components/services/notification_email/README.md) | TLS로 이메일 한 건을 제출하고 수신자별 SMTP 접수 여부와 미확정 결과를 알려 줍니다. |
| Frontend | [Application Layout](components/frontend/app_layout/README.md) | 헤더, 사이드바, 탐색 메뉴와 본문을 화면 폭에 맞춰 배치합니다. |
| Frontend | [Data Table](components/frontend/data_table/README.md) | 검색·필터·정렬·페이지 이동 기능을 기본 표나 직접 만든 카드 목록에 적용합니다. |
| Frontend | [Form System](components/frontend/form_system/README.md) | 폼 입력을 검증하고 오류를 표시하며 비동기 제출 중 중복 요청을 막습니다. |
| Frontend | [Feedback System](components/frontend/feedback/README.md) | 알림, 모달, 확인 대화상자와 로딩·빈 상태를 표시합니다. |
| Frontend | [Command Palette](components/frontend/command_palette/README.md) | 단축키로 명령 검색 창을 열고 선택한 명령의 실행을 호스트에 요청합니다. |
| Frontend | [Date & Time Picker](components/frontend/date_time_picker/README.md) | 달력에서 날짜나 기간을 선택하거나 분 단위 시각을 입력하고 적용 전에 검증합니다. |
| Frontend | [Drag & Drop](components/frontend/drag_drop/README.md) | 마우스·터치·키보드로 목록 순서 변경이나 그룹 간 이동을 호스트에 제안합니다. |
| Frontend | [File Preview](components/frontend/file_preview/README.md) | 로컬 파일과 승인된 주소의 미디어를 표시하고 파일 교체 시 재생과 객체 URL을 정리합니다. |
| Frontend | [File Upload](components/frontend/file_upload/README.md) | 파일을 검증한 뒤 동시 업로드 수와 파일별 진행률, 취소와 재시도를 관리합니다. |
| Frontend | [Resizable Panel](components/frontend/resizable_panel/README.md) | 가로·세로로 나눈 패널의 크기를 조절하고 ID별 비율을 복원합니다. |
| Frontend | [Search & Selection](components/frontend/search_selection/README.md) | 로컬 또는 비동기 검색으로 항목을 찾아 하나 이상 선택하고 태그로 제거합니다. |
| Frontend | [Stepper](components/frontend/stepper/README.md) | 조건에 따라 달라지는 단계를 순서대로 검증하고 현재 위치와 진행률을 표시합니다. |
| Frontend | [Tree View](components/frontend/tree_view/README.md) | 계층 데이터를 검색하고 항목 펼침과 단일·다중 선택을 호스트에서 제어합니다. |
| Frontend | [URL State](components/frontend/url_state/README.md) | 여러 위젯의 상태를 URL 쿼리와 동기화하고 뒤로 가기와 앞으로 가기에서 복원합니다. |

### 통합 가이드

[외부 프로젝트 통합 가이드](docs/usage/INTEGRATION_GUIDE.md)에서 설치, 검증, 업데이트와 이전 버전 복원 절차를 확인할 수 있습니다.

- [기본 UI와 맞춤 화면](docs/usage/INTEGRATION_GUIDE.md#기본-ui와-맞춤-화면)에서 React Web 슬롯·렌더러와 Headless 표 예제를 비교할 수 있습니다.
- [운영 정책과 자원 수명](docs/usage/INTEGRATION_GUIDE.md#운영-정책과-자원-수명)에서 HTTP 스트림, DB 연결 풀, 로그인 제한과 작업 기록 관리 예제를 확인할 수 있습니다.
- **Authentication 1.0.0**부터 SQLite 드라이버는 선택 설치입니다. 기존 SQLite 사용자는 [0.1.0에서 이전하는 절차](components/services/authentication/MIGRATION.md)에 따라 드라이버를 명시하고 호스트 잠금을 갱신하세요.

## Development · 저장소 개발하기

**Foundation(MVP)은 완료됐다.** `foundation-v1`은 다음 기반을 갖춘 시점의 Git 태그다.

- 저장소 아키텍처, Component 명세와 Metadata 스키마, Registry, 템플릿
- 패키징, 의존성 관리, 독립적인 버전 관리와 이전 버전 재현 절차
- 자동 검증과 이식성 검사, Configuration Manager 참조 구현
- 외부 프로젝트 통합 가이드와 독립·병렬 개발 규칙

### 작업 유형

필요에 따라 아래 작업을 독립적으로 선택한다. 개발 순서나 필수 Component 수는 정해 두지 않는다.

| 작업 유형 | 목적 |
| --- | --- |
| Component Development | 새로운 재사용 기능을 독립 Component로 제공한다. |
| Component Enhancement | 기존 Component의 기능, 품질 또는 호환성을 개선한다. |
| Foundation Enhancement | 공통 규격, 도구 또는 관리 절차를 개선한다. |
| Agent Integration | 외부 프로젝트의 Agent가 Component를 탐색·선택·통합·검증하는 과정을 개선한다. |

한 작업에서 하나 또는 여러 Component를 다룰 수 있다. 작업의 규모와 의존 관계에 따라 단일 Agent 또는 여러 Agent가 참여한다. 요구사항과 수용 기준은 해당 Task 또는 Mission에서 정하고 [개발 규칙](AGENTS.md)에 따라 진행한다.

### 개발 자료

| 위치 | 용도 |
| --- | --- |
| [docs/development/ARCHITECTURE.md](docs/development/ARCHITECTURE.md) | 설계 결정과 의존 방향 |
| [docs/development/COMPONENT_SPEC.md](docs/development/COMPONENT_SPEC.md) · [공통 스키마](schemas/catalog.schema.json) | 언어 독립적인 Metadata, Registry, 배포 이력 규칙 |
| [docs/development/VALIDATION.md](docs/development/VALIDATION.md) | 개별·전체 검증, 지원 범위와 실패 처리 |
| [templates/component/](templates/component/) | 새 Component의 출발점 |
| [components/](components/) | 각 Component의 실제 명세, 구현, 사용법, 테스트와 배포 이력 |
| [scripts/](scripts/) · [tests/](tests/) | 공통 검사와 저장소 계약 테스트 |

### 검증

전체 검증은 Linux에서 CPython 3.13과 venv, bubblewrap, OpenSSL CLI, Node.js 24, npm 11, Chromium 또는 Google Chrome으로 실행한다. [Python 버전별 검증](docs/development/VALIDATION.md#python-버전별-검증)에서는 관리 도구와 Python 항목 9종을 3.10에서, Authentication을 3.11에서 확인한다. 준비 단계에서 PyPI 또는 로컬 wheel 공급원과 npm 공개 Registry가 필요하다.

저장소 루트의 Bash에서 [SMTP 시험 준비](docs/development/VALIDATION.md#smtp-시험-준비)의 `verify_components_offline` 함수를 먼저 정의한다. 아래 블록은 독립 환경을 만들고 첫 오류에서 중단한다. 메일 시험을 포함하는 저장소 전체 검사는 외부망을 차단한다.

```bash
(
  set -eu
  tools=$(mktemp -d) || exit 1
  trap 'rm -r -- "$tools"' EXIT
  trap 'exit 1' HUP INT TERM
  export TMPDIR="$tools" SC_NPM_CACHE="$tools/npm"
  "$(readlink -f "$(command -v python3.13)")" -m venv "$tools/venv"
  . "$tools/venv/bin/activate"
  python -m pip install -r requirements-dev.txt
  python -m pip check
  python scripts/validate_registry.py
  verify_components_offline --repository
  python scripts/verify_portability.py
  python scripts/verify_portability.py --compatibility
  python -m ruff check .
  python -m ruff format --check .
)
```

Docker Engine을 사용할 수 있으면 위 블록의 닫는 괄호 앞에 `python examples/configuration_consumer/verify_docker.py`를 추가해 [소비자 이미지](examples/configuration_consumer/Dockerfile)도 별도로 확인한다. [독립 Web 복원](docs/development/VALIDATION.md#원본-차단과-조합)에서도 Python 실행 파일의 실경로를 사용한다.

[검증 절차](docs/development/VALIDATION.md)는 Python과 [React Web](docs/development/VALIDATION.md#react-web-규약)의 개별·혼합 실행을 설명한다. 저장소 테스트에는 [실행 가능한 React 템플릿](templates/component/react/)의 격리 검증이 포함된다. Python 항목만 개별 검사할 때는 Node와 브라우저가 필요 없다.

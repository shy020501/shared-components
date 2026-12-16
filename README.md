# Shared Components

Shared Components는 개발자와 Coding Agent가 여러 프로젝트에서 필요한 기능만 골라 재사용할 수 있는 라이브러리입니다. Component별로 독립적인 설치와 버전 관리를 지원하며, 프로젝트에 맞게 동작 정책이나 UI를 조정할 수 있습니다.

## Usage

1. [`registry.yaml`](registry.yaml)에서 기능이나 태그로 Component를 찾고 디렉터리 경로를 확인합니다.
2. 해당 디렉터리의 `component.yaml`에서 지원 환경, 의존성, 공개 API와 통합 방식(패키지 설치 또는 소스 복사)을 확인합니다.
3. 같은 디렉터리의 `README.md`를 따라 설치하고 사용 예제를 실행합니다.

설치와 통합, 업데이트, 이전 버전 복원 절차는 [외부 프로젝트 통합 가이드](docs/usage/INTEGRATION_GUIDE.md)를 참고하세요.

## Components

### Frontend

[Live Playground](https://shy020501.github.io/shared-components/)에서 설치 없이 14개 Component의 동작을 확인하고, Controls로 설정과 레이아웃을 바꿔볼 수 있습니다. 또한, Code 탭에서 현재 설정을 반영한 예제 코드를 복사할 수 있습니다.

| Component | 주요 기능 |
| --- | --- |
| [Application Layout](components/frontend/app_layout/README.md) | 헤더, 사이드바와 본문을 화면 폭에 맞춰 배치합니다. |
| [Command Palette](components/frontend/command_palette/README.md) | 단축키로 명령 검색 창을 열고 선택한 명령의 실행을 호스트에 요청합니다. |
| [Data Table](components/frontend/data_table/README.md) | 표 데이터를 검색·필터링·정렬하고 페이지별로 표시합니다. |
| [Date & Time Picker](components/frontend/date_time_picker/README.md) | 달력에서 날짜나 기간을 선택하거나 분 단위 시각을 입력하고 적용 전에 검증합니다. |
| [Drag & Drop](components/frontend/drag_drop/README.md) | 마우스·터치·키보드로 목록 순서 변경이나 그룹 간 이동을 호스트에 제안합니다. |
| [Feedback System](components/frontend/feedback/README.md) | 알림과 대화상자, 로딩·빈 상태를 표시합니다. |
| [File Preview](components/frontend/file_preview/README.md) | 로컬 파일과 승인된 주소의 미디어를 표시하고 파일 교체 시 재생과 객체 URL을 정리합니다. |
| [File Upload](components/frontend/file_upload/README.md) | 파일을 검증한 뒤 동시 업로드 수와 파일별 진행률, 취소와 재시도를 관리합니다. |
| [Form System](components/frontend/form_system/README.md) | 폼 입력을 검증하고 비동기 제출 중 중복 요청을 막습니다. |
| [Resizable Panel](components/frontend/resizable_panel/README.md) | 가로·세로로 나눈 패널의 크기를 조절하고 ID별 비율을 복원합니다. |
| [Search & Selection](components/frontend/search_selection/README.md) | 로컬 또는 비동기 검색으로 항목을 찾아 하나 이상 선택하고 태그로 제거합니다. |
| [Stepper](components/frontend/stepper/README.md) | 조건에 따라 달라지는 단계를 순서대로 검증하고 현재 위치와 진행률을 표시합니다. |
| [Tree View](components/frontend/tree_view/README.md) | 계층 데이터를 검색하고 항목 펼침과 단일·다중 선택을 호스트에서 제어합니다. |
| [URL State](components/frontend/url_state/README.md) | 여러 위젯의 상태를 URL 쿼리와 동기화하고 뒤로 가기와 앞으로 가기에서 복원합니다. |

### Core

| Component | 주요 기능 |
| --- | --- |
| [Cache Manager](components/core/cache_manager/README.md) | 메모리에 결과를 캐시하고 만료 시간과 최근 사용 순서에 따라 항목을 정리합니다. |
| [Configuration Manager](components/core/configuration/README.md) | 설정 파일과 환경변수를 병합하고 설정값을 검증합니다. |
| [Database Manager](components/core/database/README.md) | 비동기 데이터베이스 연결과 세션, 트랜잭션을 관리합니다. |
| [Error Handler](components/core/error_handling/README.md) | 내부 정보를 숨기고 예외를 일관된 오류 응답으로 변환합니다. |
| [HTTP Client](components/core/http_client/README.md) | 동기·비동기 HTTP 요청과 스트리밍 전송을 지원합니다. |
| [Logging](components/core/logging/README.md) | 민감한 필드를 가리고 구조화된 로그를 기록합니다. |
| [Process Runner](components/core/process_runner/README.md) | 로컬 프로그램을 동기·비동기로 실행하고 출력 보관량과 실행 시간을 제한합니다. |
| [Storage Manager](components/core/storage/README.md) | 로컬 파일을 원자적으로 저장하고 조회·삭제합니다. |

### Services

| Component | 주요 기능 |
| --- | --- |
| [Audit Trail](components/services/audit_trail/README.md) | 호스트가 지정한 작업 이력을 메모리나 SQLite 파일에 기록하고 이벤트 ID로 조회합니다. |
| [Authentication](components/services/authentication/README.md) | 회원가입과 세션 기반 로그인·로그아웃을 처리합니다. |
| [Authorization](components/services/authorization/README.md) | 역할별 허용 목록과 리소스 조건을 모두 확인하고 명시적인 허용이 없으면 작업을 거부합니다. |
| [Notification Email](components/services/notification_email/README.md) | TLS로 이메일 한 건을 제출하고 수신자별 SMTP 접수 여부와 미확정 결과를 알려 줍니다. |
| [Local Scheduler](components/services/scheduler/README.md) | 한 프로세스에서 일회성·간격·Cron 작업을 예약하고 동시 실행 수를 제한합니다. |
| [Local Task Manager](components/services/task_manager/README.md) | 로컬 비동기 작업의 실행과 진행률, 취소·재시도를 관리합니다. |

## Development

- [AGENTS.md](AGENTS.md) — 작업 규칙과 담당 범위
- [ARCHITECTURE.md](docs/development/ARCHITECTURE.md) — 설계 원칙과 Component 간 관계
- [COMPONENT_SPEC.md](docs/development/COMPONENT_SPEC.md) — 공개 계약, Metadata와 버전 관리
- [VALIDATION.md](docs/development/VALIDATION.md) — 검증 환경과 개별·통합 검증 절차
- [Component Templates](templates/component/) — 신규 Component의 기본 구조

### 작업 유형

Component 개발·개선, 공통 기반 개선, 외부 프로젝트 연동 중 필요한 작업을 선택합니다. 범위와 수용 기준은 각 Task 또는 Mission에서 정합니다. 개발 순서와 대상 Component 수는 고정하지 않고, 참여 Agent 수는 작업 규모와 의존 관계에 따라 정합니다.

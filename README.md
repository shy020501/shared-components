# Shared Components

Shared Components는 여러 독립 프로젝트에서 재사용할 수 있는 Component를 지속적으로 개발하고 관리하는 라이브러리다. 개발자와 AI Coding Agent는 필요한 항목을 찾아 개별적으로 가져오고, 원본 저장소 없이 동작하는지 확인할 수 있다.

## Usage · 외부 프로젝트에서 사용하기

[Registry](registry.yaml)에서 제공 중인 Component와 버전을 찾는다. 예를 들어 Configuration Manager를 사용할 때는 [component.yaml](components/core/configuration/component.yaml) → [Component README](components/core/configuration/README.md) → [실행 예제](components/core/configuration/examples/basic.py) 순으로 지원 환경, 설치 방법과 동작을 확인한다.

[외부 프로젝트 통합 가이드](docs/usage/INTEGRATION_GUIDE.md)에서 설치, 검증, 이전 버전 복원과 업데이트 절차를 확인할 수 있다. [소비자 예제](examples/configuration_consumer/main.py)는 호스트가 설정 모델을 정의하는 작은 프로그램이다.

- [기본 UI와 맞춤 화면](docs/usage/INTEGRATION_GUIDE.md#기본-ui와-맞춤-화면)에서 React Web 슬롯·렌더러와 Headless 표 예제를 비교한다.
- [운영 정책과 자원 수명](docs/usage/INTEGRATION_GUIDE.md#운영-정책과-자원-수명)에서 HTTP 스트림, DB 연결 풀, 로그인 제한과 작업 기록 관리 예제를 찾는다.
- **Authentication 1.0.0**부터 SQLite는 선택 설치다. 기존 SQLite 사용자는 [0.1.0에서 이전하는 절차](components/services/authentication/MIGRATION.md)에 따라 드라이버를 명시하고 호스트 잠금을 갱신한다.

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

전체 검증은 Linux에서 CPython 3.13과 venv, bubblewrap, Node.js 24, npm 11, Chromium 또는 Google Chrome으로 실행한다. [Python 버전별 검증](docs/development/VALIDATION.md#python-버전별-검증)에서는 관리 도구와 Python 항목 7종을 3.10에서, Authentication을 3.11에서 확인한다. 준비 단계에서 PyPI 또는 로컬 wheel 공급원과 npm 공개 Registry가 필요하다. 저장소 루트에서 실행한다.

```sh
tools=$(mktemp -d)
python3.13 -m venv "$tools/venv"
. "$tools/venv/bin/activate"
python -m pip install -r requirements-dev.txt
python -m pip check
python scripts/validate_registry.py
python scripts/verify_components.py --repository
python scripts/verify_portability.py
python scripts/verify_portability.py --compatibility
python -m ruff check .
python -m ruff format --check .
```

Docker Engine을 사용할 수 있으면 같은 환경에서 `python examples/configuration_consumer/verify_docker.py`로 [소비자 이미지](examples/configuration_consumer/Dockerfile)까지 검증한다. 이 검사는 위 명령과 별도로 실행한다.

[검증 절차](docs/development/VALIDATION.md)는 Python과 [React Web](docs/development/VALIDATION.md#react-web-규약)의 개별·혼합 실행을 설명한다. 저장소 테스트에는 [실행 가능한 React 템플릿](templates/component/react/)의 격리 검증이 포함된다. Python 항목만 개별 검사할 때는 Node와 브라우저가 필요 없다.

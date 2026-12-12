# Shared Components

A reusable component library designed for AI agent-driven
software development across multiple independent projects.

독립 프로젝트에 필요한 Component만 가져간다. 현재 Foundation에는 **Configuration Manager v0.1.0** 한 개가 등록돼 있다.

## Usage · 외부 프로젝트에서 사용하기

[Registry](registry.yaml) → [Component 명세](components/core/configuration/component.yaml) → [Component README](components/core/configuration/README.md) → [실행 예제](components/core/configuration/examples/basic.py) 순으로 확인한다.

| 제공 항목 | 지원 환경 | 기본 통합 | 선택 사항 |
| --- | --- | --- | --- |
| Configuration Manager | Python 3.10+, Pydantic 2.12 이상 3 미만 | wheel 설치 | 소스 복사 |

[외부 프로젝트 통합 가이드](docs/usage/INTEGRATION_GUIDE.md)에서 설치, 검증, 이전 버전 복원과 업데이트 절차를 확인할 수 있다. [소비자 예제](examples/configuration_consumer/main.py)는 호스트가 설정 모델을 정의하는 작은 프로그램이다.

## Development · 저장소 개발하기

[개발 규칙](AGENTS.md)과 [후속 작업 계약](docs/development/DEVELOPMENT_PLAN.md)을 먼저 확인한다. 병렬 개발의 공통 기준은 로컬 태그 `foundation-refinement-v1`이다. 모든 담당자가 같은 커밋에서 별도 worktree로 시작한다.

| 위치 | 용도 |
| --- | --- |
| [docs/development/ARCHITECTURE.md](docs/development/ARCHITECTURE.md) | 설계 결정과 의존 방향 |
| [docs/development/COMPONENT_SPEC.md](docs/development/COMPONENT_SPEC.md) · [공통 스키마](schemas/catalog.schema.json) | 언어 독립적인 Metadata, Registry, 배포 이력 규칙 |
| [docs/development/VALIDATION.md](docs/development/VALIDATION.md) | 개별·전체 검증, 지원 범위와 실패 처리 |
| [templates/component/](templates/component/) | 새 Component의 출발점 |
| [components/](components/) | core, services, frontend의 독립 구현과 테스트 |
| [scripts/](scripts/) · [tests/](tests/) | 공통 검사와 저장소 계약 테스트 |

### 검증

Linux, Python 3.10 이상, venv와 bubblewrap이 있는 환경에서 저장소 루트 기준으로 실행한다. 준비 단계에 패키지 인덱스 또는 로컬 wheel 공급원이 필요하다.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements-dev.txt
python scripts/validate_registry.py
python scripts/verify_components.py --repository
python scripts/verify_portability.py
python scripts/verify_portability.py --compatibility
python -m ruff check .
python -m ruff format --check .
```

Docker Engine을 사용할 수 있으면 같은 환경에서 `python examples/configuration_consumer/verify_docker.py`로 [소비자 이미지](examples/configuration_consumer/Dockerfile)까지 검증한다. 이 검사는 위 명령과 별도로 실행한다.

현재 공통 버전 검사는 등록된 단일 항목을 대상으로 한다. 여러 실제 Component를 쓰는 CLI·Backend API·Full-stack Web 검증은 [후속 수용 기준](docs/development/DEVELOPMENT_PLAN.md)에 있다.

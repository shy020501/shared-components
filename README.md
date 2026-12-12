# Shared Components

A reusable component library designed for AI agent-driven
software development across multiple independent projects.

독립 프로젝트에 필요한 Component를 찾아 패키지로 설치하거나 소스를 복사한다. 현재 **Foundation** 단계에서는 공통 명세, 검증기, 템플릿과 참조 구현 한 개를 제공한다.

## 탐색과 사용

1. [Registry](registry.yaml)에서 검색어와 언어·프레임워크로 후보를 고른다.
2. 후보의 `component.yaml`에서 지원 환경, 의존성, 공개 API와 한계를 확인한다.
3. 해당 README와 [통합 가이드](docs/INTEGRATION_GUIDE.md)에 따라 선택한 항목만 가져간다.

| 제공 항목 | 버전 | 실행 환경 | 기본 통합 | 상세 정보 |
| --- | --- | --- | --- | --- |
| Configuration Manager | 0.1.0 | Python 3.10+, Pydantic 2.12 이상 3 미만 | wheel 권장 · 소스 복사 지원 | [명세](components/core/configuration/component.yaml) · [사용법](components/core/configuration/README.md) · [예제](components/core/configuration/examples/basic.py) |

나머지 11개의 계약과 향후 CLI, API, 웹 조합 예제는 [후속 개발 계획](docs/DEVELOPMENT_PLAN.md)에 있다. Registry에는 실제 제공 중인 항목만 싣는다.

## 구조

```text
registry.yaml                       검색 인덱스
schemas/catalog.schema.json         공통 명세 v1
components/
  core/configuration/               독립 Python 패키지, 예제, 테스트
  services/                         후속 서비스 위치
  frontend/                         후속 프런트엔드 위치
templates/component/                언어 독립적인 출발점
examples/configuration_consumer/    독립 소비자 프로그램
scripts/                            Registry 검사와 이식성 검증
tests/                              저장소 계약과 실패 사례
docs/                               설계, 표준, 통합, 개발 계획
AGENTS.md                           저장소 기여 규칙
```

## 검증

저장소 루트에서 Python 3.10 이상으로 실행한다. 아래 명령은 POSIX 셸 기준이다. 루트는 배포 패키지가 아니다.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements-dev.txt
python scripts/validate_registry.py
python -m pip install --no-build-isolation --no-deps ./components/core/configuration
python -m pip check
python -m pytest -q
python -m ruff check .
python -m ruff format --check .
python scripts/verify_portability.py
```

- 검증기는 설치한 Component를 import하지 않고 카탈로그와 실제 파일을 대조한다. 설치 전에도 실행할 수 있다.
- Pytest는 설치된 패키지를 시험한다. 소스를 바꾸면 설치 명령을 다시 실행한다. 개별 테스트는 `python -m pytest -q components/core/configuration/tests`로 실행한다.
- 마지막 검증은 Linux의 bubblewrap과 네임스페이스 지원이 필요하다. 의존성 준비 후 원본 저장소와 네트워크를 차단한다. [세부 검증 조건](docs/INTEGRATION_GUIDE.md#3-성공과-실패-확인)을 확인한다.

### Foundation 검증 기록 · 2026-12-12

Ubuntu 22.04 x86-64에서 CPython 3.10.12, 3.11.18, 3.12.16, 3.13.18, 3.14.10, 3.15.2를 각각 별도 가상환경으로 실행했다.

| 확인 항목 | 결과 |
| --- | --- |
| Registry·명세 101개, 배포 계약 3개, 설정 동작 37개 | 6개 환경에서 각각 141개 통과 |
| 원본과 네트워크를 차단한 설치·실행 | 각 환경에서 wheel과 소스 복사 모두 통과 |
| 참조 구현의 의존성 하한 | Python 3.10.12와 Pydantic 2.12.0, Tomli 2.0.0 조합에서 37개 통과 |
| 독립 소스 배포본 | 압축 해제 후 설치, 단위 테스트 37개와 예제 통과 |

다른 운영체제, 모든 중간 의존성 버전, 여러 실제 Component의 조합은 이 결과에 포함되지 않는다. 다른 스택의 임시 항목은 카탈로그 확장 시험에만 사용했다.

## Component 추가

[기여 규칙](AGENTS.md)과 [아키텍처](docs/ARCHITECTURE.md)를 먼저 확인한다. [템플릿](templates/component/)을 `components/<category>/<id>/`로 복사하고 [명세](docs/COMPONENT_SPEC.md)에 맞춰 구현, 테스트, 사용법과 실행 예제를 채운다. `registry.yaml`에 공통 필드와 상대 경로를 추가한 뒤 전체 검증과 해당 스택의 격리 실행을 수행한다.

관리 도구의 호환 범위는 [requirements-dev.in](requirements-dev.in), 검증 환경의 고정 버전은 [requirements-dev.txt](requirements-dev.txt)에 둔다. Python 의존성 변경 시 다음 명령으로 검증 환경을 갱신할 수 있다. uv는 잠금 파일을 다시 만들 때만 사용한다.

```sh
uv pip compile --universal --python-version 3.10 --no-header requirements-dev.in components/core/configuration/pyproject.toml -o requirements-dev.txt
```

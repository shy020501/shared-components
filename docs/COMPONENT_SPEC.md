# Component Specification v1

기계 판독 규칙은 [catalog.schema.json](../schemas/catalog.schema.json)의 `$defs.registry`와 `$defs.component`에 있다. 이 문서는 각 필드의 의미와 스키마만으로 표현할 수 없는 규칙을 정의한다. [템플릿](../templates/component/component.yaml)과 [등록된 예](../components/core/configuration/component.yaml)를 함께 볼 수 있다.

## 식별과 버전

- 파일은 UTF-8 단일 YAML 문서다. 문자열 키를 사용한다. 같은 문서 안의 중복 키, 명시적인 YAML 타입 태그, 앵커·별칭·병합 키, 알 수 없는 필드는 허용하지 않는다. 날짜, 숫자, `yes` 등으로 해석될 수 있는 문자열은 따옴표로 감싼다.
- `schema_version: 1`은 계약 형식의 버전이다. 형식이 바뀌면 스키마, 검증기, 템플릿, 기존 파일의 이행 방법을 함께 갱신한다.
- `id`와 `category`는 소문자로 시작하는 ASCII snake_case다. 숫자는 첫 글자 이후에 쓸 수 있다. ID는 저장소 전체에서 유일하고 카테고리를 옮겨도 유지한다. 현재 카테고리는 `core`, `services`, `frontend`다. 새 카테고리를 위한 코드 수정은 필요 없다.
- `version`은 Component의 배포 버전이다. v1은 선행 0, 접두사, 사전 배포 표기 없는 `MAJOR.MINOR.PATCH`만 사용한다. 공개 계약의 호환성을 깨면 major, 호환 기능을 추가하면 minor, 호환 버그를 고치면 patch를 올린다. 한 ID에 한 버전만 등록한다.

## 인덱스와 상세 명세

루트 `registry.yaml`은 `schema_version`과 `components` 배열을 갖는다. 아래 공통 필드를 각 Component에서 그대로 복사하고 저장소 기준 `path: components/<category>/<id>`를 추가한다. 목록 순서도 동일하게 유지한다. 인덱스만 읽고 기술 스택과 용도에 맞는 후보를 추린 뒤 해당 경로의 `component.yaml`과 README를 읽는다.

| 공통 필드 | 의미 |
| --- | --- |
| `id`, `name`, `version`, `category` | 식별자, 표시 이름, 배포 버전, 책임 영역 |
| `tags` | 중복 없는 소문자 검색어 목록. 하이픈과 숫자 허용 |
| `summary` | 해결할 문제와 핵심 동작을 나타내는 한 문장 |
| `languages`, `frameworks` | 지원 언어와 필요한 프레임워크 목록. 프레임워크 독립이면 `[]` |

`component.yaml`에는 `schema_version`, 공통 필드와 아래 필드가 필요하다. 각 문자열에 실질적인 값을 넣는다.

| 상세 필드 | 형식과 의미 |
| --- | --- |
| `features` | 제공 기능 목록 |
| `runtime` | 실행 환경 이름과 버전 제약의 매핑. 예를 들어 `python: ">=3.10"` |
| `requirements` | 호스트가 제공할 리소스, 설정, 환경 조건 목록 |
| `dependencies.external` | 직접 사용하는 외부 패키지 목록. 각 항목은 `ecosystem`, `name`, `version`과 선택적인 `marker`를 가진다 |
| `dependencies.components` | 필요한 다른 Component의 `id`와 정확한 `version` 목록 |
| `public_api` | 고유한 `name`, 호출 또는 타입 형태인 `signature`, 동작 설명인 `description`의 목록 |
| `integration` | `default`와 지원 방식별 정보. 아래 규칙 참조 |
| `usage`, `verification` | 최소 사용법과 재현 가능한 검증 명령. 실행 기준은 Component 루트 |
| `paths` | `readme: README.md`, `source: src`, `tests: tests`, `example: examples/<실행 예제 파일>` |
| `limitations` | 지원하지 않는 경우, 책임 경계와 운영 한계 목록 |

### 의존성 규칙

두 목록 모두 의존성이 없으면 `[]`를 적는다. 전이 의존성은 소비자의 잠금 파일에 둔다. 외부 패키지는 생태계별 이름과 해당 패키지 관리자의 명시적인 버전 제약으로 구분한다. 테스트·빌드 도구는 런타임 목록에서 분리한다. 로컬 절대 경로, 다른 저장소의 작업 디렉터리, 무제한 와일드카드에 의존하지 않는다.

Component 의존성은 이미 등록된 ID를 가리켜야 한다. 반복, 자기 자신, 존재하지 않는 ID, 다른 버전, 순환을 거부한다. 직접 import할 경우 호스트가 실제 패키지나 복사 파일도 함께 확보할 수 있도록 설치 순서를 적는다. 인터페이스 주입만 필요한 선택적 조합은 README에 설명한다.

Python 배포 이름은 대소문자와 하이픈·밑줄·마침표를 정규화한 뒤 고유해야 한다. 로컬 배포를 PyPI 외부 의존성으로 다시 쓰면 그래프에서 빠지므로 거부한다. 두 Python 패키지 사이의 필수 의존은 `dependencies.components`에 기록하고, 소비하는 쪽의 `pyproject.toml`에도 `배포이름==정확한버전`으로 일치시킨다.

### 통합 규칙

- `default` 값은 `package` 또는 `source_copy`다. 지원하는 방식의 블록만 두되 기본 방식의 블록은 반드시 포함한다.
- `package`에는 배포 이름 `name`, 패키지 명세 경로 `manifest`, 설치 방법 `install`을 적는다. 공개 import 이름은 배포 이름과 다를 수 있다.
- `source_copy`에는 파일·디렉터리 목록 `include`와 복사 대상, 외부 의존성 설치법을 담은 `install`을 적는다. 로컬 import는 함께 복사되도록 한다. 원본의 테스트용 경로나 생성된 캐시를 배포하지 않는다.
- 명세 내부 경로는 Component 루트 기준 POSIX 상대 경로다. 빈 구간, `.`, `..`, 역슬래시, 절대 경로, 심볼릭 링크를 허용하지 않는다. 문서, 패키지 명세, 예제 파일과 소스·테스트·복사 대상은 실체가 있어야 한다. 빈 디렉터리와 자리표시자만으로는 등록할 수 없다.

## 검증 범위

저장소 루트에서 `python scripts/validate_registry.py`를 실행한다. 선택적으로 검사할 저장소 경로를 첫 인자로 전달한다. 정상은 종료 코드 0, 오류는 파일과 필드를 포함한 진단과 종료 코드 1이다. 명세의 명령은 실행하지 않는다.

1. YAML을 안전하게 읽고 스키마를 적용한다.
2. 인덱스와 `components/<category>/<id>/`를 양방향 대조하고 경로와 파일을 확인한다.
3. 중복, 참조 대상, 버전, 순환과 공개 API 이름을 검사한다.
4. Python `pyproject.toml` 패키지는 정적 프로젝트 이름·버전, `requires-python`, PyPI 런타임 의존성까지 대조한다. Python 제약은 PEP 440, 조건은 PEP 508 표기를 따른다. 다른 생태계의 제약 해석과 설치 가능성은 해당 스택의 빌드와 소비자 테스트로 확인한다.

기능의 정확성, README의 의미, 외부 패키지의 실제 존재, 라이선스와 배포 환경은 스키마로 보장할 수 없다. [기여 규칙](../AGENTS.md)의 개별·격리 검증이 필요하다.

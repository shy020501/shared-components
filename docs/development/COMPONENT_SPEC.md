# Component Specification v1

기계 판독 규칙은 [catalog.schema.json](../../schemas/catalog.schema.json)의 `$defs.registry`와 `$defs.component`에 있다. 이 문서는 각 필드의 의미와 스키마만으로 표현할 수 없는 규칙을 정의한다. [템플릿](../../templates/component/component.yaml)과 [등록된 예](../../components/core/configuration/component.yaml)를 함께 볼 수 있다.

## 식별과 버전

- 파일은 UTF-8 단일 YAML 문서다. 문자열 키를 사용한다. 같은 문서 안의 중복 키, 명시적인 YAML 타입 태그, 앵커·별칭·병합 키, 알 수 없는 필드는 허용하지 않는다. 날짜, 숫자, `yes` 등으로 해석될 수 있는 문자열은 따옴표로 감싼다.
- `schema_version: 1`은 계약 형식의 버전이다. 형식이 바뀌면 스키마, 검증기, 템플릿, 기존 파일의 이행 방법을 함께 갱신한다.
- `id`와 `category`는 소문자로 시작하는 ASCII snake_case다. 숫자는 첫 글자 이후에 쓸 수 있다. ID는 저장소 전체에서 유일하고 카테고리를 옮겨도 유지한다. 현재 카테고리는 `core`, `services`, `frontend`다. 새 카테고리를 위한 코드 수정은 필요 없다.
- `version`은 Component의 배포 버전이다. v1은 선행 0, 접두사, 사전 배포 표기 없는 `MAJOR.MINOR.PATCH`만 사용한다. 공개 계약의 호환성을 깨면 major, 호환 기능을 추가하면 minor, 호환 버그를 고치면 patch를 올린다. 한 ID에 한 버전만 등록한다.

Foundation 태그는 공통 기반의 특정 시점을 기록한다. 각 Component의 배포 버전과 Metadata 형식의 `schema_version`은 서로 독립적으로 관리한다. 새 Component를 추가하거나 개별 버전을 갱신해도 Foundation 버전이 자동으로 바뀌지 않는다.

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
| `requirements` | 호스트가 제공할 리소스, 설정, 시스템 패키지·드라이버, 대상 OS·CPU 제약, 외부 서비스, 읽기·쓰기 권한 목록. 추가 요구가 없으면 그 사실을 명시 |
| `dependencies.external` | 직접 사용하는 외부 패키지 목록. 각 항목은 `ecosystem`, `name`, `version`과 선택적인 `marker`를 가진다 |
| `dependencies.components` | 필요한 다른 Component의 `id`와 정확한 `version` 목록 |
| `public_api` | 고유한 `name`, 호출 또는 타입 형태인 `signature`, 동작 설명인 `description`의 목록 |
| `integration` | `default`와 지원 방식별 정보. 아래 규칙 참조 |
| `usage`, `verification` | 최소 사용법과 재현 가능한 검증 명령. 실행 기준은 Component 루트 |
| `paths` | `readme: README.md`, `source: src`, `tests: tests`, `example: examples/<실행 예제 파일>` |
| `limitations` | 지원하지 않는 경우, 책임 경계와 운영 한계 목록 |

### 공개 계약과 사용 예

소비자가 [선별 순서](../usage/INTEGRATION_GUIDE.md#1-필요한-항목-선별)에 따라 필요한 만큼만 읽을 수 있게 한다. Registry는 검색용으로 유지한다. `component.yaml`의 기존 필드에 선택에 필요한 요구사항과 한계, 공개 API와 최소 사용법을 적는다. README에서는 기본 사용과 기대 결과를 먼저 보여 주고, 실패 시 동작과 지원하는 맞춤 사용 예를 설명한다. 실행 예제는 공개 경계만 사용한다.

- UI는 [표현을 바꿀 수 있는 범위](ARCHITECTURE.md#ui와-호스트의-역할)에 맞춰 공개 스타일 이름·적용 범위·기본값, 슬롯과 렌더러의 입력·반환값, 상태와 접근성 책임을 적는다. CSS 변수는 README에서 설명하고 TypeScript 공개 이름은 [React Web 패키지 규칙](#react-web-패키지)을 따른다.
- [운영 정책](ARCHITECTURE.md#운영-정책과-자원-수명)은 단위·허용 범위, 생략 시 기본값과 설정 우선순위, 오류와 부작용을 설명한다. 자원별 소유자·정리 시점과 종료 후 남는 데이터, 검증한 작업량과 한계를 구분한다.

공개한 스타일과 렌더 동작, 기본값, 보관·회수 방식, 기본 설치로 가능한 기능도 [호환성 판단](#식별과-버전)에 포함한다. 지원 환경이나 기존 사용법에 영향을 주면 변경 전에 영향과 대안을 검토하고 [배포 이력](#버전과-배포-이력)에 이행 방법을 남긴다.

### 의존성 규칙

두 목록 모두 의존성이 없으면 `[]`를 적는다. 전이 의존성은 소비자의 잠금 파일에 둔다. 외부 패키지는 생태계별 이름과 해당 패키지 관리자의 명시적인 버전 제약으로 구분한다. 선정 근거와 실제 검증한 버전은 해당 Component의 문서에 남긴다. 테스트·빌드 도구는 런타임 목록에서 분리한다. 로컬 절대 경로, 다른 저장소의 작업 디렉터리, 무제한 와일드카드에 의존하지 않는다.

호스트의 [선택적 조합](ARCHITECTURE.md#조합과-의존-방향)은 README에 설명한다. 선택한 기능에만 필요한 호스트 제공 패키지는 `requirements`에 조건을 밝히고 설치법, 버전 범위와 누락 시 동작을 문서화한다. 기본 실행에 필요한 외부 의존성을 선택 항목으로 숨기지 않는다. 스택별 패키지 규칙을 따른다.

`dependencies.components`는 배포 계약의 필수 의존을 기록하는 필드다. 구현 간 직접 의존 금지는 그대로 적용한다. 직접 필요한 등록 ID와 정확한 버전만 적고 패키지나 복사 파일의 확보·설치 순서를 명시한다. 반복, 자기 자신, 존재하지 않는 ID, 다른 버전, 순환을 거부한다. ID별 한 버전만 등록하므로 변경 시 역의존 항목도 확인한다.

Python 배포 이름은 대소문자와 하이픈·밑줄·마침표를 정규화한 뒤 고유해야 한다. 로컬 배포를 PyPI 외부 의존성으로 다시 쓰면 그래프에서 빠지므로 거부한다. 두 Python 패키지 사이의 필수 의존은 `dependencies.components`에 기록하고, 소비하는 쪽의 `pyproject.toml`에도 `배포이름==정확한버전`으로 일치시킨다.

### 버전과 배포 이력

1. Registry에는 ID마다 현재 제공 버전 한 건만 둔다. 배포 가능한 커밋을 만든 뒤 Component의 `RELEASES.md`에 ID, 버전, 날짜, 전체 Git 커밋 또는 불변 태그와 원본 경로를 기록한다. 태그는 가리키는 커밋도 확인한다. 자기 자신을 가리키는 커밋 해시는 작성할 수 없으므로 이력은 기준 커밋 뒤에 기록할 수 있다.
2. 공개 API·기본값·오류·의존성·지원 런타임의 변경, 호환성, 마이그레이션 및 롤백 방법을 남긴다. 같은 배포 버전의 기존 산출물을 덮어쓰지 않는다. 문서만 바꾼 로컬 재빌드도 원래의 배포 해시와 구분한다.
3. 패키지의 파일명, 빌드 도구·런타임, 대상 플랫폼, 잠금 파일과 보관 위치를 적는다. 전달·장기 보관할 파일은 SHA-256과 함께 보존하고 복원 시 대조한다. 로컬 기준본은 Git 이력에서 재빌드할 수 있으나 바이너리 동일성은 체크섬으로만 판단한다.
4. 소스 복사는 대상 경로 목록, 출처, 버전과 커밋, 원본 파일 해시 또는 Git tree ID를 남긴다. 소비자가 적용한 변경은 별도 패치나 소비자 커밋으로 관리한다. [참조 이력](../../components/core/configuration/RELEASES.md)과 [소비자 복원 절차](../usage/INTEGRATION_GUIDE.md)를 참고한다.

### 통합 규칙

- `default` 값은 `package` 또는 `source_copy`다. 지원하는 방식의 블록만 두되 기본 방식의 블록은 반드시 포함한다.
- `package`에는 배포 이름 `name`, 패키지 명세 경로 `manifest`, 설치 방법 `install`을 적는다. 공개 import 이름은 배포 이름과 다를 수 있다.
- `source_copy`에는 파일·디렉터리 목록 `include`와 복사 대상, 외부 의존성 설치법을 담은 `install`을 적는다. 로컬 import는 함께 복사되도록 한다. 원본의 테스트용 경로나 생성된 캐시를 배포하지 않는다.
- 명세 내부 경로는 Component 루트 기준 POSIX 상대 경로다. 빈 구간, `.`, `..`, 역슬래시, 절대 경로, 심볼릭 링크를 허용하지 않는다. 문서, 패키지 명세, 예제 파일과 소스·테스트·복사 대상은 실체가 있어야 한다. 빈 디렉터리와 자리표시자만으로는 등록할 수 없다.

### 실행 환경과 반입 경계

- 실행 시 필요한 코드, 설정 예제와 정적 자산을 구분한다. 패키지와 소스 복사 목록에는 런타임에 필요한 파일만 포함한다. 저장소의 `AGENTS.md`, 개발 문서, 테스트 도구 설정, 개발 의존성 파일, 캐시와 비밀은 배포하지 않는다.
- 설정·환경변수 이름, 기본값, 필수 외부 리소스, non-root 권한과 영속 데이터 위치를 설명한다. 경로와 주소는 호스트가 주입한다. 이미지 빌드와 실행은 [컨테이너 경계](ARCHITECTURE.md#컨테이너와-호스트-경계)를 따른다.
- Python은 `src` 아래 import 가능한 모듈과 `examples/` 아래 실행 가능한 Python 파일을 제공한다. 기본 배포 이름은 `shared-components-<kebab-id>`로 ID의 밑줄을 하이픈으로 바꾼다. import 이름은 `shared_<id>`다.
- TypeScript 기반 React Web 항목은 `src/index.ts`에서 공개 컴포넌트와 props 타입을 내보낸다. Node·브라우저 요구사항과 호스트가 제공할 React·React DOM 범위, 스타일·자산, DOM 의존을 기록한다. 지원 플랫폼을 명시하고 웹 검증 결과를 모바일에 그대로 적용하지 않는다.

### React Web 패키지

[React 템플릿](../../templates/component/react/)은 두 방식으로 같은 TypeScript 소스를 제공한다. 브라우저용 번들러가 TSX를 변환한다.

- `languages: [TypeScript]`, `frameworks: [React]`와 `runtime.node`를 적고 `package.json`의 `engines.node`에 같은 제약을 둔다. 배포 이름은 `@shared-components/<kebab-id>`이며 Metadata의 이름(`integration.package.name`)과 버전이 npm 명세와 일치해야 한다.
- 기본 `source_copy.include`는 `[src]`다. 코드·로컬 CSS·선언 파일·정적 자산은 모두 그 아래에 둔다. 패키지는 `type: module`, `exports: ./src/index.ts`, `files: ["src"]`로 공개한다. `public_api`에는 named export마다 식별자 하나를 적고 컴포넌트와 `Props`로 끝나는 공개 타입을 포함한다.
- React Web에서는 아래 순서로 문서화한 이름마다 공개 방식을 정한다. 서명은 설명용 텍스트로 유지하고 Metadata를 코드로 실행하지 않는다.
  1. 이름이 `Props`로 끝나거나 앞뒤 공백을 제거한 서명이 `type` 또는 `interface` 키워드와 공백으로 시작하면 타입 전용이다. 소비자가 해당 이름을 타입 주석 등 타입 위치에서 사용할 수 있어야 한다. 보조 타입은 `type Handler<T> = (value: T) => void`처럼 적는다. 타입 전용 이름은 JavaScript 값과 겸용할 수 없다.
  2. 나머지 이름은 모두 `src/index.ts`에서 실제 값으로 내보낸다. 영문 대문자로 시작하는 값은 각각 JSX 컴포넌트여야 한다. 컴포넌트가 적어도 하나 있어야 한다.
  3. 함수·훅·상수 등 보조 값은 영문 소문자로 시작한다. 호출 형태(예를 들어 `resetCount(): void` 또는 `() => void`)로 설명한 API에는 호출 시그니처가 있어야 한다. React 클래스의 생성 시그니처는 JSX 컴포넌트 검사에서만 허용한다. 다른 종류의 공개 값이나 이름 규칙을 추가하려면 공통 계약 변경으로 검토한다.
- 패키지와 소스 복사 양쪽에서 모든 공개 값을 소비자가 직접 가져올 수 있어야 한다. 구현 없는 선언이나 `export type { Badge }`만으로는 컴포넌트를 제공할 수 없다.
- `react`와 `react-dom`은 호스트의 필수 `peerDependencies`로만 요청한다. 나머지 직접 사용 라이브러리는 `dependencies`에 둔다. 두 목록의 합이 `dependencies.external`의 npm 이름·버전 범위와 일치해야 한다. 로컬 배포 이름 공간 `@shared-components/`를 외부 의존성으로 등록할 수 없다. marker, workspace, 직접 Component 의존, 선택 설치, 버전 강제 지정은 현재 React 검사 범위 밖이다.
- 검증 호스트의 React와 타입, 테스트 도구는 `devDependencies`에 정확한 버전으로 두고 `package-lock.json` v3를 보존한다. 로컬 링크, 사설 URL과 중복 React 설치를 허용하지 않는다. 설치 입력을 바꾸는 `npm-shrinkwrap.json`, `.npmrc`와 다른 엔트리를 가리키는 `main`은 두지 않는다. 추가 진입점이나 실행 파일이 배포되지 않도록 `browser`, `bin`, `directories` 필드는 지원하지 않는다. [검증 절차](VALIDATION.md#react-web-규약)를 따른다.

## 검증 범위

저장소 루트에서 `python scripts/validate_registry.py`를 실행한다. 선택적으로 검사할 저장소 경로를 첫 인자로 전달한다. 정상은 종료 코드 0, 오류는 파일과 필드를 포함한 진단과 종료 코드 1이다. 명세의 명령은 실행하지 않는다.

1. YAML을 안전하게 읽고 스키마를 적용한다.
2. 인덱스와 `components/<category>/<id>/`를 양방향 대조하고 경로와 파일을 확인한다.
3. 중복, 참조 대상, 버전, 순환과 공개 API 이름을 검사한다.
4. Python `pyproject.toml` 패키지는 정적 프로젝트 이름·버전, `requires-python`, PyPI 런타임 의존성까지 대조한다. Python 제약은 PEP 440, 조건은 PEP 508 표기를 따른다. React Web의 `package.json`은 위 필드와 잠금 입력을 대조한다. npm 버전 범위 해석과 설치 가능성은 실제 소비자에서 확인한다.

개별 개발 중에는 `python scripts/validate_registry.py --component <id>`로 담당 항목과 필수 의존성을 검사한다. 아직 미등록인 담당 ID 한 개를 허용하고 인계용 인덱스 행을 출력한다. 필수 의존 항목은 이미 등록되어야 한다. 통합 시 ID 중복과 전체 참조를 검증하는 기본 명령을 다시 실행한다.

기능의 정확성, README의 의미, 외부 패키지의 실제 존재, 라이선스와 배포 환경은 스키마로 보장할 수 없다. [기여 규칙](../../AGENTS.md)의 개별·격리 검증이 필요하다.

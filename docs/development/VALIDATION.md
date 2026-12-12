# 개발 검증 절차

[루트의 준비 명령](../../README.md#검증)으로 도구 환경을 만든다. 모든 명령은 저장소 루트 기준이다. 루트에 모든 Component를 설치할 필요가 없다. Python 항목은 개별 실행마다 검증기를 실행한 Python 버전으로 새 가상환경을 만들고 테스트가 끝나면 정리한다. 저장소 전체 테스트는 임시 소비자의 격리 실행을 포함하므로 Linux와 bubblewrap이 필요하다.

## 검증 단위

| 범위 | 명령 | 성공 조건 |
| --- | --- | --- |
| Registry | `python scripts/validate_registry.py` | YAML과 스키마, 실제 파일, 버전, 의존성 그래프와 중앙 인덱스를 양방향 대조 |
| Component | `python scripts/verify_components.py` | 각 항목을 별도 환경에 기본 방식으로 반입하고 개별 테스트와 실행 예제를 모두 통과 |
| Portability | `python scripts/verify_portability.py` | 항목별로 선언한 모든 방식을 별도 환경에서 설치·실행하고 원본 접근 차단 확인 |
| Repository | `python scripts/verify_components.py --repository` | 전체 Registry, 저장소 계약 테스트와 각 Component의 독립 검증 통과 |
| 공통 의존성 호환성 | `python scripts/verify_portability.py --compatibility` | 등록된 전체 항목을 기본 방식으로 한 환경에 반입한 뒤 공통 버전 제약, 실제 설치 버전과 예제 확인 |
| Integration | `python scripts/verify_portability.py --integration <host>` | 둘 이상의 지정 항목을 하나의 호스트에 설치하고 해당 소비자의 조합 동작 검증 |

실행 단위별로 종료 코드 0만 성공이다. 실패 시 첫 오류에서 중단할 수 있다. 뒤의 미실행 단위까지 성공으로 집계하지 않는다. 빈 카탈로그, 알 수 없는 ID, 지원하지 않는 스택, 테스트 수집 실패·건너뜀, 예제 실패, 격리 불가와 조합 대상 누락은 0이 아닌 코드로 끝난다. Docker가 없으면 해당 증거도 미확보로 기록한다.

기본 `python -m pytest -q`는 저장소의 `tests/`만 수집한다. `--repository`도 이 경로를 명시하고 이어서 각 항목을 별도로 한 번씩 시험한다. 개별 항목의 설치를 생략하고 루트 테스트만 통과한 상태는 전체 검증으로 인정하지 않는다. Python 3.10 도구와 Configuration 검사는 유지한다. Python 3.11 이상을 요구하는 항목과 함께 실행할 때는 예를 들어 3.13 환경에서 전체 명령을 실행한다.

## Component 담당자

중앙 Registry를 편집하지 않고 다음 명령을 실행한다. `configuration`을 담당 ID로 바꾼다.

```sh
python scripts/validate_registry.py --component configuration
python scripts/verify_components.py --component configuration
python scripts/verify_portability.py --component configuration
```

선택한 ID 한 건은 아직 등록되지 않아도 된다. 해당 디렉터리와 직접·전이 Component 의존성을 찾아 검사한다. 의존 항목은 등록된 정확한 버전이어야 한다. 신규 항목은 첫 명령이 출력한 YAML 행과 검증 결과를 통합 담당자에게 넘긴다. 실제 Registry에 미등록 항목이 남아 있는 동안 전체 검증은 실패하는 것이 정상이다.

이미 등록된 항목은 개별 검사에서도 Registry와 Metadata가 일치해야 한다. 버전 등 인덱스 필드를 바꾸면 통합 담당자가 변경안을 반영한 별도 사본에서 개별 검증을 수행한다. 변경 전 버전의 공개 API, 의존성, 소비자 동작과 비교해 호환성 및 복원 가능성을 확인한다.

### Python 규약

- `languages: [Python]`과 `runtime.python`을 사용한다. 소스는 `src/<모듈>/__init__.py` 또는 `src/<모듈>.py` 형태다. 패키지는 정적 `pyproject.toml`과 wheel 빌드를 제공한다. 빌드 백엔드는 도구 환경에 설치한다. 현재 참조 구현은 Hatchling을 쓴다.
- 소스 복사는 `include`에 나열한 파일·디렉터리만 반입한다. `src/` 아래 항목은 그 접두사를 떼고 다른 자산은 상대 경로를 유지한다. 복사할 파일끼리 충돌하거나 패키지와 복사본의 import 이름이 겹치면 실패한다. 런타임 의존성은 PyPI와 등록된 로컬 패키지로 해결한다.
- 테스트는 `tests/` 안에 두고 Pytest를 사용한다. 추가 테스트 의존성이 있으면 `tests/requirements.txt`에 줄마다 PEP 508 패키지 명세 한 건을 적는다. URL, 셸 명령과 pip 옵션은 지원하지 않는다. 단독 시험은 공통 런타임 잠금 제약을 강제하지 않는다. 호스트에 설치된 이웃 Component가 누락된 선언을 가리지 않도록 해당 항목에 필요한 의존성만 반입한다.
- `paths.example`은 `examples/` 아래의 실제 `.py` 파일이다. 별도 입력 없이 정상 완료하고 실패 시 0이 아닌 상태로 종료해야 한다. 예제 데이터는 파일 위치를 기준으로 찾는다. 이식성 검증은 테스트 도구를 설치하지 않는다.
- `examples/<id>_consumer/`가 있는 경우 추가로 그 안의 `verify.py`를 실행한다. [Configuration 호스트](../../examples/configuration_consumer/verify.py)는 프로필, 환경변수 덮어쓰기, 잘못된 입력의 오류 문구와 종료 코드를 검사한다. 새 항목은 자신의 실행 예제만으로도 독립 검증이 가능하다.

Registry 검사는 Component 코드를 실행하지 않는다. 실행 도구는 `usage`, `verification`, `install`의 문자열을 실행하거나 셸에 전달하지 않는다. 검토한 프로젝트의 표준 빌드 백엔드, Pytest, 예제와 소비자 검증 파일은 실제 코드로 실행한다. 신뢰하지 않는 저장소를 위한 보안 샌드박스로 사용하지 않는다.

### React Web 규약

Linux의 기존 격리 도구에 Node.js 24, npm 11과 Chromium 계열 브라우저를 추가한다. `chromium`, `chromium-browser`, `google-chrome` 순으로 찾는다. 다른 실행 파일은 `CHROMIUM_PATH`로 지정한다. 시스템 브라우저 버전과 OS를 결과에 남긴다. 브라우저나 격리가 없으면 실행에 실패한다.

1. [템플릿](../../templates/component/react/README.md)을 복사해 [패키지 계약](COMPONENT_SPEC.md#react-web-패키지)에 맞춘다. `npm install --package-lock-only --ignore-scripts`로 잠금을 갱신한다. 공개 Registry tarball의 SHA-512를 포함해야 한다. 설치 스크립트에 의존하는 패키지는 지원하지 않는다.
2. 개별 명령은 위와 같다. 준비 단계에서 검증 도구는 루트의 npm 명세와 잠금으로, 개별 항목은 자체 명세와 잠금으로 외부 디렉터리에서 `npm ci --ignore-scripts --strict-peer-deps`를 실행한다. 검증기는 전용 임시 캐시를 만든다. 여러 번 실행할 때는 저장소 밖의 새 빈 디렉터리를 `SC_NPM_CACHE`로 지정해 해당 실행들의 다운로드만 재사용할 수 있다.
3. 실제 소비자는 원본과 네트워크를 가린 뒤, 잠금에서 선택한 호스트 의존성으로 `npm ci --offline`과 `npm ls --all`을 실행한다. 패키지 준비 단계에서는 원본 Component 루트를 읽기 전용으로 열어 `npm pack --dry-run --json --offline --ignore-scripts`로 배포 목록을 얻는다. 루트 사본에서 만든 tarball의 전체 파일 목록이 이 결과와 같아야 하고 각 파일 내용도 원본과 일치해야 한다. 패키지 명세, README, 라이선스 및 `src/` 외 파일이 포함되거나 소스가 누락되면 실패한다. 대조한 tarball을 설치하고 설치본도 검사한다. 복사 방식은 `src/` 전체를 `web/copies/<id>/`에 넣고 공개 이름을 그 안의 `index.ts`에 매핑한다. 이식성 환경에는 런타임 의존성과 React 타입만 설치한다. 검증기 자체는 별도 경로에서 실행한다.
4. `verify_components.py`는 테스트 도구도 설치한다. `tests/**/*.{test,spec}.{ts,tsx}`에서 Vitest를 명시적으로 import하고 jsdom과 Testing Library의 user-event로 공개 동작을 검증한다. `tests/build/`와 `tests/dist/`를 포함한 원본 파일 목록을 복사본과 JUnit의 파일별 실행 기록에 대조한다. 파일·테스트 누락, skip, only, 실패는 통과할 수 없다. 실패 사례는 동적 입력을 포함할 수 있어 파일 경로와 해당 파일 안의 사례 순번으로 표시한다. 각 예제는 `examples/`의 TSX 파일에서 공개 배포 이름으로 가져와 `#root`에 렌더하고 동작을 검사하는 `export async function verify()`를 제공한다. 실패 시 예외를 던지고 성공 시 렌더 결과를 남긴다.
5. 두 검증기 모두 준비 경로를 가린 뒤 TypeScript의 `strict`·`noEmit` 검사, esbuild 번들링, 격리된 127.0.0.1 임의 포트에서 실제 Chromium 실행을 요구한다. 예제에서 사용하지 않은 공개 이름도 [React Web 패키지 규칙](COMPONENT_SPEC.md#react-web-패키지)에 따라 개별 검사한다. TypeScript checker는 생성한 `public.ts`의 타입 전용 import가 별칭과 재수출을 따라 최종 타입 선언으로 해석되는지 확인한다. 제네릭은 타입 인자를 지정하지 않고 검사한다. 타입 전용 이름은 값으로 노출될 수 없다. 값은 같은 파일에서 직접 가져와 사용한다. 대문자로 시작하는 값에는 JSX 컴포넌트 타입을, 호출 형태로 설명한 소문자 값에는 호출 시그니처를 요구한다. 모든 공개 값은 소비자 엔트리를 재수출한 esbuild 번들의 export 목록에도 있어야 한다. 타입 검사에 사용한 경로는 TypeScript 표준 라이브러리와 해당 소비자 안으로 제한한다. 소스 안에서 `import type`으로 같은 루트의 `.` 엔트리를 참조할 수 있다. 타입만 사용하는 경우도 Component 소스가 직접 가져오는 외부 패키지는 명세에 선언해야 한다. 각 예제는 페이지 탐색 시작부터 렌더와 `verify()` 완료까지 10초 안에 검사를 마쳐야 한다. 브라우저가 동기 작업으로 멈춰도 Node에서 시간을 제한한다. 브라우저 프로필과 소켓은 외부 임시 경로 길이와 무관하게 격리된 장치 파일 시스템의 짧은 임시 경로를 사용한다. CSS와 자산은 상대 경로로 import한다. SVG·PNG·JPEG·GIF·WebP·WOFF·WOFF2를 지원한다. 파일명은 URL 경로에서 디코딩하고 쿼리 문자열은 파일명에서 제외한다. 페이지 예외, 콘솔 오류, 실패 응답과 빈 렌더를 확인한다. 가시성, 키보드 탐색, 콜백과 오류 처리는 각 예제·테스트가 직접 검증한다.

`--compatibility`와 `--integration`은 대상 저장소 루트의 `package.json`과 `package-lock.json`을 사용한다. 통합 담당자가 필요한 외부 런타임 패키지를 루트 `dependencies`에 추가하고 잠금을 갱신한다. 선택한 항목의 범위에 공통 설치 버전이 들어가는지 확인한다. 같은 호스트에서 여러 웹 항목을 검사할 때도 React와 React DOM은 같은 버전 한 쌍을 사용한다. 검증 명령은 Metadata와 npm scripts의 문자열을 실행하지 않는다. 검토한 소스·테스트·예제 코드를 대상으로 한다.

## 통합 담당자

1. [개발 규칙](../../AGENTS.md)에 따라 등록 행을 반영하고 `validate_registry.py`와 `verify_components.py --repository`를 실행한다. 기존 참조 구현에 대한 설치 계약은 임시 경로에 새 wheel을 설치해 확인한다.
2. [관리 도구 제약](../../requirements-dev.in)과 Python 런타임 요구사항으로 [공통 잠금 파일](../../requirements-dev.txt)을 갱신한다. 현재 구성에서는 아래 명령을 사용한다. uv는 잠금 파일 갱신에만 필요하다. 소스 전용 항목의 외부 요구사항도 입력에 추가한다. 로컬 패키지 간 참조가 생기면 해당 wheel을 먼저 준비해 로컬에서 해석한다.
3. 개별 이식성 검증 후 공통 `--compatibility`를 실행한다. 버전 충돌과 전이 의존성의 잠금 누락을 확인한다. 단일 등록 항목일 때의 성공은 한 항목의 잠금 호환성만 의미한다.
4. 준비된 독립 소비자마다 `--integration <host>`와 Docker 검증을 별도로 수행한다. 실행 환경, 지원 방식별 결과, 미지원 및 대기 항목을 함께 기록한다.

```sh
uv pip compile --universal --python-version 3.10 --no-header requirements-dev.in components/*/*/pyproject.toml -o requirements-dev.txt
```

### 원본 차단과 조합

이식성, 공통 호환성과 조합 검사는 Linux의 `bwrap`과 사용자·네트워크 네임스페이스가 필요하다. 임시 디렉터리는 저장소 밖이어야 한다. Python 준비 단계에는 빌드 도구와 런타임 의존성의 wheel 공급원이 필요하다. 설치부터 원본 저장소를 가리고 별도 네트워크 네임스페이스에서 로컬 wheel만 사용한다. 실행 시 빌드 디렉터리까지 가린 뒤 `pip check`, import 위치, 실제 예제와 소비자 결과를 검사한다.

조합 호스트는 `examples/<host>/components.txt`에 서로 다른 등록 ID를 한 줄에 하나씩 적고 같은 디렉터리에 `verify.py`를 둔다. Python 항목이 없는 경우에는 `verify.py`가 필요 없다. 웹 항목이 있으면 같은 경로의 `verify.tsx`에서 선택한 모든 웹 항목을 공개 이름으로 가져와 위 브라우저 계약을 수행한다. 진입점과 같은 디렉터리의 보조 모듈과 `web/build/`, `web/dist/` 등 하위 경로의 자산은 상대 import로 사용할 수 있다. 웹 검증기는 이 입력을 번들 출력과 별도 경로에 복사한다. `web/dist/host/`는 조합 번들 출력에 사용한다. 혼합 호스트에서는 웹 검사 뒤 같은 소비자에서 `verify.py`를 실행하므로 `web/dist/host/index.html`과 정적 파일을 함께 검사할 수 있다. 실제 서버와 브라우저 사이의 통신은 별도 서비스 통합 시험에서 검증한다. 필요한 항목만 함께 설치하고 공개 인터페이스를 통한 성공·실패 흐름을 확인한다. 검증 실패 시 0이 아닌 코드로 종료한다. 단독 설치, 전체 호환성, 선택한 조합의 결과를 구분하고 의존성이 충돌하면 충돌한 제약과 해결 근거를 기록한다.

여러 리소스를 변경하는 호스트는 작업 중단, 롤백, 재시도 후의 일관성과 복구를 확인한다. 처리량이나 메모리 사용량이 중요한 경우 해당 Task 또는 Mission의 부하 조건과 허용 범위에 맞춰 측정한다. 외부 서비스에 연결하는 시험은 오프라인 검사 및 테스트 대역을 사용한 결과와 구분한다.

### Docker와 외부 서비스

- [Configuration 소비자 검증](../../examples/configuration_consumer/verify_docker.py)은 Docker Engine 권한이 있는 셸에서 `python examples/configuration_consumer/verify_docker.py`로 실행한다. 최소 빌드 컨텍스트에 독립 wheel과 소비자 입력만 전달한다. 이미지 내부의 전용 가상환경, non-root, 읽기 전용 루트, 마운트와 네트워크 부재에 대한 검사 및 실제 앱 실행을 포함한다.
- 새 항목은 각자 Dockerfile을 만들 필요가 없다. 소비자 이미지에서 OS·아키텍처와 시스템 패키지를 명시하고 최소 권한으로 실행한 증거를 제출한다. Python은 이미지 빌드 중 wheel을 설치하고, 웹은 소비자 앱의 이미지 빌드와 브라우저 실행까지 시험한다.
- DB 등 외부 서비스가 필요하면 호스트가 Docker Compose의 독립 네트워크와 전용 테스트 볼륨을 제공한다. [서비스 준비 확인](https://docs.docker.com/compose/how-tos/startup-order/)과 마이그레이션 이후에 검증한다. 실제 데이터에 연결하지 않는다. 컨테이너 교체·롤백·실패 후에도 영속 데이터와 접근 권한이 유지되고 호스트가 정상 복구되는지 확인한다.

## Foundation Refinement 검증 기록 · 2026-12-12

Ubuntu 22.04 x86-64에서 CPython 3.10.12, 3.11.18, 3.12.16, 3.13.18, 3.14.10, 3.15.2를 각각 별도 환경으로 확인했다.

| 범위 | 결과 |
| --- | --- |
| 기존 회귀 | `7bcf792`의 테스트 파일을 그대로 사용해 여섯 환경에서 각각 141개 통과 |
| 저장소와 개별 검증 | 환경별로 Registry·명세 101개, 패키지 계약 3개, 공통 검증기 18개, 설정 동작 37개로 총 159개 통과 |
| 이식성과 공통 제약 | 여섯 환경에서 원본·네트워크를 차단한 wheel 설치와 소스 복사, 소비자 실행, 등록된 한 항목의 잠금 호환성 통과 |
| 추가 호환성 | Python 3.10.12, Pydantic 2.12.0, Tomli 2.0.0으로 소스 배포본을 풀어 설치한 뒤 설정 테스트 37개와 예제 통과 |
| 버전 복원 | [0.1.0 기준 커밋](../../components/core/configuration/RELEASES.md)에서 재빌드한 wheel의 SHA-256 일치, 설치와 예제 통과 |
| Docker | Linux amd64, CPython 3.13.18에서 UID/GID 10001, 마운트 없음, 네트워크 차단, 읽기 전용 루트로 기본 설정·덮어쓰기·잘못된 입력 확인 |

이 기록은 위 OS·아키텍처, 의존성 조합과 Docker 이미지에 한정된다. 의존성 충돌과 소비자 조합 검증기는 임시 항목으로 시험했다. 여러 실제 Component의 조합, TypeScript·React Web 빌드와 브라우저 실행, PostgreSQL 등 외부 서비스의 Compose 연동은 검증하지 않았다.

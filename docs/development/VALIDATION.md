# 개발 검증 절차

모든 명령은 저장소 루트에서 실행한다. [도구 환경](#검증-환경-준비)을 준비한 뒤 [Component별 검사](#component-담당자) 또는 [전체 검증](#전체-검증)을 진행한다.

## 검증 환경 준비

전체 검증에는 Linux, CPython 3.13과 venv, OpenSSL CLI, 격리 실행을 위한 bubblewrap, [React Web 검증 도구](#react-web-규약)가 필요하다. 준비 단계에서 Python 패키지는 PyPI 또는 로컬 wheel 공급원에서, 웹 패키지는 npm 공개 Registry에서 가져온다.

개별 검사를 위한 도구 환경은 아래와 같이 준비한다. [전체 검증](#전체-검증)은 자체 도구 환경을 만들므로 이 단계를 생략한다.

```sh
tools=$(mktemp -d)
"$(readlink -f "$(command -v python3.13)")" -m venv "$tools/venv"
. "$tools/venv/bin/activate"
python -m pip install -r requirements-dev.txt
python -m pip check
```

루트에 모든 Component를 설치할 필요는 없다. Python 항목은 검증기를 실행한 Python 버전으로 개별 실행마다 새 가상환경을 만들고 테스트가 끝나면 정리한다. Python 항목만 개별 검사할 때는 Node.js와 브라우저가 필요 없다.

## 전체 검증

저장소 루트의 Bash에서 [SMTP 시험 준비](#smtp-시험-준비)의 `verify_components_offline` 함수를 먼저 정의한다. 아래 블록은 독립 환경을 만들고 첫 오류에서 중단한다. 메일 시험을 포함하는 저장소 전체 검사는 외부망을 차단한다. 저장소 계약 테스트에는 [React 템플릿](../../templates/component/react/)의 격리 검증도 포함된다.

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

소비자별 조합과 [Docker 및 외부 서비스 검증](#docker와-외부-서비스)은 [통합 담당자](#통합-담당자)가 별도로 수행한다. 같은 환경에서 Configuration 소비자 이미지도 검사하려면 위 블록의 닫는 괄호 앞에 해당 명령을 추가한다. [독립 Web 복원](#원본-차단과-조합)에서도 Python 실행 파일의 실경로를 사용한다.

## 검증 단위

| 범위 | 명령 | 성공 조건 |
| --- | --- | --- |
| Registry | `python scripts/validate_registry.py` | YAML과 스키마, 실제 파일, 버전, 의존성 그래프와 중앙 인덱스를 양방향 대조 |
| Component | [격리 준비](#smtp-시험-준비) 후 `verify_components_offline` | 각 항목을 별도 환경에 기본 방식으로 반입하고 개별 테스트와 실행 예제를 모두 통과 |
| Portability | `python scripts/verify_portability.py` | 항목별로 선언한 모든 방식을 별도 환경에서 설치·실행하고 원본 접근 차단 확인 |
| Repository | [격리 준비](#smtp-시험-준비) 후 `verify_components_offline --repository` | 전체 Registry, 저장소 계약 테스트와 각 Component의 독립 검증 통과 |
| 공통 의존성 호환성 | `python scripts/verify_portability.py --compatibility` | 등록된 전체 항목을 기본 방식으로 한 환경에 반입한 뒤 공통 버전 제약, 실제 설치 버전과 예제 확인. React 패키지 전체의 동시 설치도 별도 검증 |
| Integration | `python scripts/verify_portability.py --integration <host>` | 둘 이상의 지정 항목을 하나의 호스트에 설치하고 해당 소비자의 조합 동작 검증 |

실행 단위별로 종료 코드 0만 성공이다. 실패 시 첫 오류에서 중단할 수 있다. 뒤의 미실행 단위까지 성공으로 집계하지 않는다. 빈 카탈로그, 알 수 없는 ID, 지원하지 않는 스택, 테스트 수집 실패·건너뜀, 예제 실패, 격리 불가와 조합 대상 누락은 0이 아닌 코드로 끝난다. Docker가 없으면 해당 증거도 미확보로 기록한다.

보안 문제, 데이터 손실, 공개 계약 위반이나 중대 결함은 모두 해결하고 회귀 검증을 통과해야 한다. 지원 범위 밖의 경우와 미실행·실패한 검사를 구분해 기록한다.

기본 `python -m pytest -q`는 저장소의 `tests/`만 수집한다. `--repository`도 이 경로를 명시하고 이어서 각 항목을 별도로 한 번씩 시험한다. 개별 항목의 설치를 생략하고 루트 테스트만 통과한 상태는 전체 검증으로 인정하지 않는다.

### SMTP 시험 준비

[Notification Email](../../components/services/notification_email/README.md)의 시험은 `openssl req -addext`를 지원하는 OpenSSL CLI로 임시 인증서를 만들고 루프백의 동적 포트와 가상 주소를 사용한다. 실제 계정이나 공급자에 연결하지 않는다. **전체 개별 검사, 저장소 전체 검사와 메일 단독 검사 모두 외부망을 차단한다.** 기본 예제는 SMTP에 연결하지 않는다.

저장소 루트의 Bash에서 아래 함수를 한 번 정의한다. [전체 검증](#전체-검증)과 [하한 검사](#python-버전별-검증)는 같은 셸에서 이 함수를 사용한다. 준비 단계에는 신뢰하는 PyPI 또는 로컬 wheel 공급원을 사용한다. [기존 준비 함수](../../scripts/verify_components.py)가 각 항목의 런타임과 시험 의존성을 독립적으로 해석하고 [wheel 검증](#python-wheel-준비와-설치)을 적용한다. 공통 도구 잠금은 개별 시험에 강제하지 않는다.

```bash
verify_components_offline() (
  set -eu
  supply=$(mktemp -d) || exit 1
  trap 'rm -r -- "$supply"' EXIT
  trap 'exit 1' HUP INT TERM
  export TMPDIR="$supply" SC_NPM_CACHE="$supply/npm"
  python - "$@" <<'PY' || exit 1
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from packaging.utils import canonicalize_name, parse_wheel_filename
from scripts.verify_components import ROOT, checked_catalog, prepare, react_web, registry_entry
from scripts.verify_frontend import stage_inputs

root = Path(os.environ["TMPDIR"]).resolve()
selected = sys.argv[2] if sys.argv[1:2] == ["--component"] else None
catalog = checked_catalog(ROOT, selected)
local = {canonicalize_name(item["integration"]["package"]["name"])
         for item in catalog.values() if "package" in item["integration"]}
web = []
for name, item in catalog.items():
    if react_web(item):
        web.append(ROOT / registry_entry(item)["path"])
        continue
    work = root / "components" / name
    work.mkdir(parents=True)
    prepare(ROOT, catalog, {name: item["integration"]["default"]}, work, tests=True)
    for wheel in (work / "build/wheels").glob("*.whl"):
        dist = parse_wheel_filename(wheel.name)[0]
        if dist in local:
            continue
        folder = root / "index" / dist
        folder.mkdir(parents=True, exist_ok=True)
        with (folder / "index.html").open("a") as page:
            print(f'<a href="{wheel.as_uri()}">{wheel.name}</a>', file=page)

if web:
    for base in [ROOT, ROOT / "templates/component/react", *web]:
        with TemporaryDirectory() as temp:
            env = {"PATH": os.environ["PATH"], "HOME": temp,
                   "npm_config_cache": os.environ["SC_NPM_CACHE"]}
            stage_inputs(base, Path(temp) / "input", env)
PY
  index=$(python -c 'import os; from pathlib import Path; print(Path(os.environ["TMPDIR"], "index").resolve().as_uri())') || exit 1
  bwrap --die-with-parent --unshare-net --unshare-pid --bind / / --dev /dev --proc /proc \
    env -i PATH="$PATH" HOME="$supply" TMPDIR="$supply" CI=true \
    SC_NPM_CACHE="$SC_NPM_CACHE" CHROMIUM_PATH="${CHROMIUM_PATH:-}" \
    PIP_CONFIG_FILE=/dev/null PIP_INDEX_URL="$index" \
    python scripts/verify_components.py "$@"
)
```

저장소 시험 일부는 자체 `PIP_FIND_LINKS`를 지정한다. 격리 실행에는 준비한 파일 인덱스를 전달하고, 호출한 셸의 `PIP_NO_INDEX`와 추가 공급원 및 pip 설정은 상속하지 않는다. 검증 결과는 원본 명령의 종료 코드로 확인한다. 다음 중 필요한 명령 하나를 포그라운드에서 실행한다.

```bash
verify_components_offline --repository
```

```bash
verify_components_offline
```

```bash
verify_components_offline --component notification_email
```

메일 단독 검사에는 Node와 브라우저가 필요 없다. 각 실행은 저장소 밖의 새 임시 경로를 사용한다. npm 준비용 설치본은 캐시를 채운 직후, 나머지 공급원과 가상환경은 정상 종료·실패·취소 시 해당 서브셸에서 정리한다. 강제 종료 등으로 정리 명령을 실행하지 못했다면 자식 프로세스가 종료됐는지 확인하고 그 실행이 만든 임시 디렉터리만 삭제한다.

### Python 버전별 검증

[전체 검증](#전체-검증)과 별도로 Python 지원 하한을 확인한다. [Authentication의 지원 하한](../../components/services/authentication/SECURITY.md)은 FastAPI 수정판에 맞춘 3.11이다. [Storage](../../components/core/storage/component.yaml)는 Python 3.10 이상과 디렉터리 FD 등 지정된 POSIX 기능을 요구한다. 잠금 파일의 조건은 패키지 해석에만 적용한다. 선택한 항목이 실행 중인 Python을 지원하지 않으면 검증이 오류로 종료된다.

[격리 함수](#smtp-시험-준비)를 먼저 정의한다. 3.10에서는 별도 환경으로 도구와 지원 항목 13종을 확인한다. 3.10에서 전체 `--compatibility`는 Authentication의 `unsupported Python` 오류로 끝난다. 인증 하한은 아래와 같은 순서로 새 `python3.11` 가상환경을 만들고 반복문의 ID 목록을 `authentication` 하나로 바꿔 확인한다.

```bash
(
  set -eu
  tools=$(mktemp -d) || exit 1
  trap 'rm -r -- "$tools"' EXIT
  trap 'exit 1' HUP INT TERM
  export TMPDIR="$tools" SC_NPM_CACHE="$tools/npm"
  "$(readlink -f "$(command -v python3.10)")" -m venv "$tools/venv"
  . "$tools/venv/bin/activate"
  python -m pip install -r requirements-dev.txt
  python -m pip check
  python scripts/validate_registry.py
  python -m pytest -q tests/test_reference_contract.py tests/test_validation.py
  for id in audit_trail authorization cache_manager configuration database error_handling \
    http_client logging notification_email process_runner scheduler storage task_manager; do
    if [ "$id" = notification_email ]; then
      verify_components_offline --component "$id"
    else
      python scripts/verify_components.py --component "$id"
    fi
    python scripts/verify_portability.py --component "$id"
  done
)
```

## Component 담당자

중앙 Registry를 편집하지 않고 다음 명령을 실행한다. 메일 항목은 [SMTP 시험 준비](#smtp-시험-준비)의 격리 명령을 사용한다. `configuration`을 담당 ID로 바꾼다.

```sh
python scripts/validate_registry.py --component configuration
python scripts/verify_components.py --component configuration
python scripts/verify_portability.py --component configuration
```

선택한 ID 한 건은 아직 등록되지 않아도 된다. 해당 디렉터리와 직접·전이 Component 의존성을 찾아 검사한다. 의존 항목은 등록된 정확한 버전이어야 한다. 신규 항목은 첫 명령이 출력한 YAML 행과 검증 결과를 통합 담당자에게 넘긴다. 실제 Registry에 미등록 항목이 남아 있는 동안 전체 검증은 실패하는 것이 정상이다.

이미 등록된 항목은 개별 검사에서도 Registry와 Metadata가 일치해야 한다. 버전 등 인덱스 필드를 바꾸면 통합 담당자가 변경안을 반영한 별도 사본에서 개별 검증을 수행한다. 변경 전 버전의 공개 API, 의존성, 소비자 동작과 비교해 호환성 및 복원 가능성을 확인한다.

### 설계 검토

구현자는 실제 사용 제약을 밝히고 선택한 설계의 근거와 동작을 예제와 테스트로 보여 준다. 검토자는 [명세와 README](COMPONENT_SPEC.md#공개-계약과-사용-예)만으로 사용법과 한계를 판단할 수 있는지 확인한다. 아래에서 해당하는 사례를 골라 지원하는 반입 방식마다 결과를 대조한다.

#### UI 조작

[기본 UI와 지원하는 맞춤 UI](ARCHITECTURE.md#ui와-호스트의-역할)에서 같은 사용자 동작을 반복한다. Headless를 제공하면 호스트가 직접 렌더한 예제도 포함한다. 역할·이름·상태 안내와 이벤트 결과를 검사하고 실제 브라우저에서 키보드만으로 조작할 때 포커스가 보이고 올바른 대상으로 이동하는지 확인한다.

- [Layout](../../components/frontend/app_layout/README.md#공개-인터페이스)에서 슬롯을 채우고 좁은 화면에서 메뉴를 열어 Tab으로 진입한다. Escape로 닫으면 토글로 돌아오는지, 호스트가 탐색을 처리할 때 새 본문으로 포커스를 옮길 수 있는지 구분해 확인한다.
- [Table](../../components/frontend/data_table/README.md#공개-계약)에서 숫자 셀에 단위를 붙여도 접근자 값으로 정렬되는지 확인한다. 정렬 가능한 열에서 Enter와 Space로 순서를 바꾸며 활성 헤더의 `aria-sort`와 표시 순서를 대조한다.

#### 운영과 조합

소스와 패키지 명세, `dependencies.components`를 [의존 방향](ARCHITECTURE.md#조합과-의존-방향)에 따라 대조한다. 예를 들어 두 Python 패키지의 [버전 기록](COMPONENT_SPEC.md#의존성-규칙)이 일치하고 오프라인 설치가 통과해도, 기존 배포 계약과 비교해 합의 없이 필수 관계를 추가·변경·삭제했는지 별도로 검토한다.

기본 설치와 선택 기능을 추가한 호스트를 분리해, 다른 항목의 설치가 누락된 의존성을 가리지 않는지 확인한다. [운영 정책](ARCHITECTURE.md#운영-정책과-자원-수명)은 기본값·재정의·잘못된 값과 한도 전후를 비교하고 같은 안전 조건이 유지되는지 확인한다. 반복 실행과 중도 실패 후 남은 자원 수나 데이터 크기를 기록한다.

- [DB](../../components/core/database/README.md#공개-계약과-수명)는 선택 드라이버가 없을 때의 진단과 설치 후 연결을 각각 확인한다. 트랜잭션 본문 취소 시 롤백과 세션 정리, 호스트 종료 시 풀 해제를 구분한다.
- [인증](../../components/services/authentication/README.md#제한기-계약)은 호스트가 주입한 제한기의 한도 초과와 장애를 구분하고, 거부된 요청에서 세션 쿠키를 발급하거나 민감값을 노출하지 않는지 확인한다.
- [작업 보관](../../components/services/task_manager/README.md#운영과-컨테이너-통합)은 실행 중인 작업과 대기 작업, 완료 결과와 재시도용 참조를 따로 센다. 자동 만료가 없으면 호스트가 등록량과 수명을 제한할 수 있는지, 종료 후 조회 범위가 계약과 일치하는지 확인한다.

### Python 규약

- `languages: [Python]`과 `runtime.python`을 사용한다. 소스는 `src/<모듈>/__init__.py` 또는 `src/<모듈>.py` 형태다. 패키지는 정적 `pyproject.toml`과 wheel 빌드를 제공한다. 빌드 백엔드는 도구 환경에 설치한다. 현재 참조 구현은 Hatchling을 쓴다.
- 소스 복사는 `include`에 나열한 파일·디렉터리만 반입한다. `src/` 아래 항목은 그 접두사를 떼고 다른 자산은 상대 경로를 유지한다. 복사할 파일끼리 충돌하거나 패키지와 복사본의 import 이름이 겹치면 실패한다. 런타임 의존성은 PyPI와 등록된 로컬 패키지로 해결한다.
- 테스트는 `tests/` 안에 두고 Pytest를 사용한다. 추가 테스트 의존성이 있으면 `tests/requirements.txt`에 줄마다 PEP 508 패키지 명세 한 건을 적는다. URL, 셸 명령과 pip 옵션은 지원하지 않는다. 단독 시험은 공통 런타임 잠금 제약을 강제하지 않는다. 호스트에 설치된 이웃 Component가 누락된 선언을 가리지 않도록 해당 항목에 필요한 의존성만 반입한다.
- `paths.example`은 `examples/` 아래의 실제 `.py` 파일이다. 별도 입력 없이 정상 완료하고 실패 시 0이 아닌 상태로 종료해야 한다. 예제 데이터는 파일 위치를 기준으로 찾는다. 이식성 검증은 테스트 도구를 설치하지 않는다.
- `examples/<id>_consumer/`가 있는 경우 추가로 그 안의 `verify.py`를 실행한다. [Configuration 호스트](../../examples/configuration_consumer/verify.py)는 프로필, 환경변수 덮어쓰기, 잘못된 입력의 오류 문구와 종료 코드를 검사한다. 새 항목은 자신의 실행 예제만으로도 독립 검증이 가능하다.

Registry 검사는 Component 코드를 실행하지 않는다. 실행 도구는 `usage`, `verification`, `install`의 문자열을 실행하거나 셸에 전달하지 않는다. 검토한 프로젝트의 표준 빌드 백엔드, Pytest, 예제와 소비자 검증 파일은 실제 코드로 실행한다. 신뢰하지 않는 저장소를 위한 보안 샌드박스로 사용하지 않는다.

### React Web 규약

Frontend React 항목을 추가하거나 예제 동작을 변경할 때는 [Playground Story 추가 절차](../../playground/README.md#story-추가)에 따라 공개 진입점·Story·브라우저 검사를 함께 갱신하고 Playground의 `check`를 실행한다.

Linux의 기존 격리 도구에 Node.js 24, npm 11과 Chromium 계열 브라우저를 추가한다. `chromium`, `chromium-browser`, `google-chrome` 순으로 찾는다. 다른 실행 파일은 `CHROMIUM_PATH`로 지정한다. 시스템 브라우저 버전과 OS를 결과에 남긴다. 브라우저나 격리가 없으면 실행에 실패한다.

1. [템플릿](../../templates/component/react/README.md)을 복사해 [패키지 계약](COMPONENT_SPEC.md#react-web-패키지)에 맞춘다. `npm install --package-lock-only --ignore-scripts`로 잠금을 갱신한다. 공개 Registry tarball의 SHA-512를 포함해야 한다. 설치 스크립트에 의존하는 패키지는 지원하지 않는다.
2. 개별 명령은 위와 같다. 준비 단계에서 검증 도구는 루트의 npm 명세와 잠금으로, 개별 항목은 자체 명세와 잠금으로 외부 디렉터리에서 `npm ci --ignore-scripts --strict-peer-deps`를 실행한다. 검증기는 전용 임시 캐시를 만든다. 여러 번 실행할 때는 저장소 밖의 새 빈 디렉터리를 `SC_NPM_CACHE`로 지정해 해당 실행들의 다운로드만 재사용할 수 있다.
3. 실제 소비자는 원본과 네트워크를 가린 뒤, 잠금에서 선택한 호스트 의존성으로 `npm ci --offline`과 `npm ls --all`을 실행한다. 패키지 준비 단계에서는 원본 Component 루트를 읽기 전용으로 열어 `npm pack --dry-run --json --offline --ignore-scripts`로 배포 목록을 얻는다. 각 항목의 루트 사본과 출력 디렉터리를 임시 작업 공간 안에서 ID별로 분리한다. 빈 출력 디렉터리에 생긴 tarball 한 개의 전체 파일 목록이 이 결과와 같아야 하고 각 파일 내용도 원본과 일치해야 한다. 패키지 명세, README, 라이선스 및 `src/` 외 파일이 포함되거나 소스가 누락되면 실패한다. 대조한 tarball을 설치하고 설치본도 검사한다. 복사 방식은 `src/` 전체를 `web/copies/<id>/`에 넣고 공개 이름을 그 안의 `index.ts`에 매핑한다. 이식성 환경에는 런타임 의존성과 React 타입만 설치한다. 검증기 자체는 별도 경로에서 실행한다.
4. `verify_components.py`는 테스트 도구도 설치한다. `tests/**/*.{test,spec}.{ts,tsx}`에서 Vitest를 명시적으로 import하고 jsdom과 Testing Library의 user-event로 공개 동작을 검증한다. `tests/build/`와 `tests/dist/`를 포함한 원본 파일 목록을 복사본과 JUnit의 파일별 실행 기록에 대조한다. 파일·테스트 누락, skip, only, 실패는 통과할 수 없다. 실패 사례는 동적 입력을 포함할 수 있어 파일 경로와 해당 파일 안의 사례 순번으로 표시한다. 각 예제는 `examples/`의 TSX 파일에서 공개 배포 이름으로 가져와 `#root`에 렌더하고 동작을 검사하는 `export async function verify()`를 제공한다. 실패 시 예외를 던지고 성공 시 렌더 결과를 남긴다.
5. 두 검증기 모두 준비 경로를 가린 뒤 TypeScript의 `strict`·`noEmit` 검사, esbuild 번들링, 격리된 127.0.0.1 임의 포트에서 실제 Chromium 실행을 요구한다. 예제에서 사용하지 않은 공개 이름도 [React Web 패키지 규칙](COMPONENT_SPEC.md#react-web-패키지)에 따라 개별 검사한다. TypeScript checker는 생성한 `public.ts`의 타입 전용 import가 별칭과 재수출을 따라 최종 타입 선언으로 해석되는지 확인한다. 제네릭은 타입 인자를 지정하지 않고 검사한다. 타입 전용 이름은 값으로 노출될 수 없다. 값은 같은 파일에서 직접 가져와 사용한다. 대문자로 시작하는 값에는 JSX 컴포넌트 타입을, 호출 형태로 설명한 소문자 값에는 호출 시그니처를 요구한다. 모든 공개 값은 소비자 엔트리를 재수출한 esbuild 번들의 export 목록에도 있어야 한다. 타입 검사에 사용한 경로는 TypeScript 표준 라이브러리와 해당 소비자 안으로 제한한다. 소스 안에서 `import type`으로 같은 루트의 `.` 엔트리를 참조할 수 있다. 타입만 사용하는 경우도 Component 소스가 직접 가져오는 외부 패키지는 명세에 선언해야 한다. 각 예제는 페이지 탐색 시작부터 렌더와 `verify()` 완료까지 10초 안에 검사를 마쳐야 한다. 브라우저가 동기 작업으로 멈춰도 Node에서 시간을 제한한다. 브라우저 프로필과 소켓은 외부 임시 경로 길이와 무관하게 격리된 장치 파일 시스템의 짧은 임시 경로를 사용한다. CSS와 자산은 상대 경로로 import한다. SVG·PNG·JPEG·GIF·WebP·WOFF·WOFF2를 지원한다. 파일명은 URL 경로에서 디코딩하고 쿼리 문자열은 파일명에서 제외한다. 페이지 예외, 콘솔 오류, 실패 응답과 빈 렌더를 확인한다. 가시성, 키보드 탐색, 콜백과 오류 처리는 각 예제·테스트가 직접 검증한다.

`--compatibility`와 `--integration`은 대상 저장소 루트의 `package.json`과 `package-lock.json`을 사용한다. 통합 담당자가 필요한 외부 런타임 패키지를 루트 `dependencies`에 추가하고 잠금을 갱신한다. 선택한 항목의 범위에 공통 설치 버전이 들어가는지 확인한다. 같은 호스트에서 여러 웹 항목을 검사할 때도 React와 React DOM은 같은 버전 한 쌍을 사용한다. 설치한 직접 의존성의 이름과 버전을 잠금과 대조하고, 각 항목의 peer와 런타임 범위를 실제 설치본으로 확인한다. `--compatibility`는 기본 방식 검사 후 React 항목을 모두 npm 패키지로 바꿔 새 웹 소비자에서 함께 검사한다. 검증 명령은 Metadata와 npm scripts의 문자열을 실행하지 않는다. 검토한 소스·테스트·예제 코드를 대상으로 한다.

## 통합 담당자

1. [개발 규칙](../../AGENTS.md)에 따라 제안 행과 이력, 검증 결과, 배포 이름과 역의존을 확인한다. 등록 행을 ID 순으로 반영한 뒤 `python scripts/validate_registry.py`로 대조한다.
2. 아래 절차로 공통 잠금을 갱신하고 별도 도구 환경에 재설치한다. [전체 검증](#전체-검증)으로 저장소 계약과 개별 테스트·예제, 모든 반입 방식, 공통 호환성과 Ruff를 확인한다. 참조 구현의 설치 계약은 임시 경로에 새 wheel을 설치해 검사한다.
3. 준비된 독립 소비자마다 `--integration <host>`와 Docker 검증을 별도로 수행한다. 실행 환경, 지원 방식별 결과, 미지원 및 대기 항목을 함께 기록한다.

### 공통 잠금 갱신

[생성기](../../scripts/compile_requirements.py)는 전체 명세를 검사하고 Python 외부 요구사항을 모은다. 패키지는 정적 `pyproject.toml`의 `requires-python`과 `dependencies`가 명세와 같은지 먼저 확인한다. 소스 전용 항목은 명세의 `runtime.python`을 따른다. 각 버전 조건을 `python_full_version`으로 옮기고 기존 PEP 508 marker 전체를 괄호로 묶어 AND로 결합한다. 예를 들어 FastAPI는 3.11부터 필요하며 Database와 Authentication이 함께 사용하는 SQLAlchemy는 3.10에서도 Database의 제약을 따른다. 로컬 배포 이름은 외부에서 조회하지 않는다.

[관리 도구 제약](../../requirements-dev.in)과 생성기가 표준 입력으로 전달한 외부 요구사항을 `uv pip compile --universal --python-version 3.10`으로 함께 해석한다. 3.10은 관리 도구 하한이다. 모든 pyproject.toml을 조건 없이 전달하면 3.10에서 FastAPI 제약을 만족할 수 없다. 표준 입력을 쓰면 [잠금 파일](../../requirements-dev.txt)에 임시 경로가 남지 않는다. uv는 갱신에만 필요하다. 이번 검증에는 uv 0.13.14와 npm 11.21.3을 사용했다.

루트 `package.json`의 `dependencies`에 호스트 제공 패키지와 모든 React 항목의 추가 직접 런타임 패키지를 정확한 버전으로 지정한다. 다음 명령은 저장소 루트의 변경을 검토할 때 사용한다.

```sh
python scripts/compile_requirements.py
npm install --package-lock-only --ignore-scripts --strict-peer-deps
git diff -- requirements-dev.in requirements-dev.txt package.json package-lock.json
```

잠금 변경을 반영한 깨끗한 사본에서 다시 생성하고 `git diff --exit-code -- requirements-dev.txt package-lock.json`으로 재현성을 확인한다. 각 Python 환경의 설치 후 `python -m pip check`를 실행한다. 공통 호환성 검사는 각 외부 wheel의 활성 고정 버전을 확인하며 누락이나 충돌 시 실패한다. 선택 드라이버와 호스트 전용 의존성은 아래 조합 절차로 따로 시험한다.

### SQLite 선택 설치 검증

[Authentication 1.0.0 이전](../../components/services/authentication/MIGRATION.md) 후 `aiosqlite`는 공통 기본 런타임 잠금에서 제외된다. 다음 결과를 구분해 기록한다.

1. [인증 설치 시험](../../components/services/authentication/README.md#설치와-실행)을 wheel과 소스 복사 각각 새 환경에서 수행한다. 테스트 의존성을 설치하기 전에 `test_base`로 드라이버 부재와 401·403을, SQLite를 명시한 뒤 `test_sqlite`로 가입부터 로그아웃 후 거부까지 확인한다. [Database](../../components/core/database/README.md#설치와-실행)도 별도 환경에서 드라이버 누락 안내와 설치 후 쿼리를 확인한다.
2. `--compatibility`는 기본 의존성만 설치한다. SQLite가 없는 조합에서는 두 예제의 설치 안내를 확인한다. 테스트용 의존성이 있는 개별 시험이나 [Web 호스트](../../examples/web/requirements.txt)의 결과만으로 단독 설치를 판정하지 않는다.
3. `python scripts/verify_portability.py --integration web`과 별도로 전체 항목을 함께 쓰는 호스트에서도 `aiosqlite==0.22.1`을 명시해 SQLite 경로를 확인한다. 호스트 고정본을 재현할 때는 [Web 준비 코드](../../examples/web/prepare.py)의 `SOURCE`와 소스 트리, 호스트 잠금의 wheel 해시를 확인한다. Registry 갱신으로 해당 고정본이 자동 변경되지는 않는다.

### 원본 차단과 조합

이식성, 공통 호환성과 조합 검사는 Linux의 `bwrap`과 사용자·네트워크 네임스페이스가 필요하다. 임시 디렉터리는 저장소 밖이어야 한다. Python 준비 단계에는 빌드 도구와 런타임 의존성의 wheel 공급원이 필요하다. 설치부터 원본 저장소를 가리고 별도 네트워크 네임스페이스에서 로컬 wheel만 사용한다. 실행 시 빌드 디렉터리까지 가린 뒤 `pip check`, import 위치, 실제 예제와 소비자 결과를 검사한다.

[독립 Web 빌드와 이전 고정본 복원](../../examples/web/README.md#독립-빌드와-이전-고정본-복원)에서는 `bwrap`이 Python 설치 경로(`sys.base_prefix`)와 가상환경을 별도로 마운트한다. 별칭이 그 밖에 있으면 가상환경의 실행 파일 링크가 끊길 수 있다. 해당 블록의 두 `python3.13 -m venv` 명령 모두에서 `python3.13` 대신 `"$(readlink -f "$(command -v python3.13)")"`을 사용한다.

조합 호스트는 `examples/<host>/components.txt`에 서로 다른 등록 ID를 한 줄에 하나씩 적고 같은 디렉터리에 `verify.py`를 둔다. Python 항목이 없는 경우에는 `verify.py`가 필요 없다. 웹 항목이 있으면 같은 경로의 `verify.tsx`에서 선택한 모든 웹 항목을 공개 이름으로 가져와 위 브라우저 계약을 수행한다. 진입점과 같은 디렉터리의 보조 모듈과 `web/build/`, `web/dist/` 등 하위 경로의 자산은 상대 import로 사용할 수 있다. 웹 검증기는 이 입력을 번들 출력과 별도 경로에 복사한다. `web/dist/host/`는 조합 번들 출력에 사용한다. 혼합 호스트에서는 웹 검사 뒤 같은 소비자에서 `verify.py`를 실행하므로 `web/dist/host/index.html`과 정적 파일을 함께 검사할 수 있다. 실제 서버와 브라우저 사이의 통신은 별도 서비스 통합 시험에서 검증한다. 필요한 항목만 함께 설치하고 공개 인터페이스를 통한 성공·실패 흐름을 확인한다. 검증 실패 시 0이 아닌 코드로 종료한다. 단독 설치, 전체 호환성, 선택한 조합의 결과를 구분하고 의존성이 충돌하면 충돌한 제약과 해결 근거를 기록한다.

[런타임 소비자](../../examples/runtime/verify.py)는 `python scripts/verify_portability.py --integration runtime`으로 실행한다. 일회성 예약에서 Python 프로세스를 실행해 성공한 결과만 재사용하고, 호스트가 명시적으로 기록한 성공·실패 이력을 테스트용 `MemorySink`에서 이벤트 ID로 조회한다. Audit Trail은 프로세스 입력과 출력을 자동 수집하지 않는다. SQLite 파일 저장과 재개방은 [Audit Trail 예제](../../components/services/audit_trail/examples/basic.py)에서 확인한다.

Python 항목을 포함한 `--integration` 호스트는 선택 드라이버나 서버를 `examples/<host>/requirements.txt`에 추가할 수 있다. 예를 들어 Database의 SQLite 호스트라면 한 줄에 `aiosqlite>=0.20,<1`을 적는다. 패키지마다 PEP 508 명세 한 줄을 사용하고 빈 줄과 주석 줄을 허용한다. 직접 URL, 로컬 파일, 링크, pip 옵션과 중첩 입력 파일은 허용하지 않는다. 단독 소비자와 `--compatibility`는 이 파일을 요구사항으로 읽지 않는다. 웹 전용 조합에 Python 요구사항을 지정하면 실패한다.

#### Python wheel 준비와 설치

- [wheel 검증기](../../scripts/resolve_wheels.py)는 개별 테스트, 이식성, 공통 잠금과 조합에 같은 패키지 판정 규칙을 사용한다. 이름 뒤 버전 제약과 extras를 고려해 pip가 경로나 파일로 읽을 수 있는 입력을 차단한다. 예를 들어 `driver.zip[extra]==1.0`은 버전을 지정한 배포 이름으로 조회하고 `driver.zip[extra]`와 버전 제약에 경로가 포함된 명세는 거부한다.
- 각 외부 후보는 `pip download --no-deps --only-binary=:all:`로 한 번에 한 wheel씩 받는다. 검토된 Component에서 직접 빌드한 로컬 wheel과 내려받은 각 후보의 `Requires-Dist`를 모두 읽고 직접 참조가 있으면 참조 대상을 가져오기 전에 실패한다. 공통 호환성에서는 기존 잠금 제약과 활성 버전 검사를 함께 적용한다.
- [resolvelib 1.2.1](https://pypi.org/project/resolvelib/1.2.1/)의 공개 API로 마커가 적용되는 전이 의존성과 선택한 extras를 해석한다. 앞서 확인한 후보를 재사용하고 제약이 충돌하면 이전 버전도 탐색한다. 이 도구는 Python 3.9 이상을 지원하며 [유지관리 저장소](https://github.com/sarugaku/resolvelib)와 배포 이력을 확인했다. 기존 개발 환경은 갱신된 `requirements-dev.txt`로 다시 설치한다. 소비자에는 이 도구를 추가하지 않는다.
- 해석기는 충돌이 없는 그래프에서도 패키지별로 후보를 확정하며 탐색 라운드를 사용한다. 개별·이식성·공통 잠금·조합 검증에 기존 pip와 같은 200,000회 한도를 적용한다. `wheel resolution round limit reached`는 한도 안에 탐색을 마치지 못한 경우다. 이때는 충돌 여부가 확정되지 않는다. `wheel conflict or unavailable dependency`는 제약을 만족하는 후보를 찾지 못한 경우다. 두 경우 모두 설치 전에 검증을 중단한다.
- 선택한 wheel만 별도 설치 디렉터리에 복사한다. 이식성·조합 검사는 원본과 네트워크를 가리고 `pip install --no-index --only-binary=:all: --find-links`로 설치한 뒤 `pip check`와 예제를 실행한다. 검토한 패키지 공급원과 빌드 백엔드를 사용한다.

여러 리소스를 변경하는 호스트는 작업 중단, 롤백, 재시도 후의 일관성과 복구를 확인한다. 처리량이나 메모리 사용량이 중요한 경우 해당 Task 또는 Mission의 부하 조건과 허용 범위에 맞춰 측정한다. 외부 서비스에 연결하는 시험은 오프라인 검사 및 테스트 대역을 사용한 결과와 구분한다.

### Docker와 외부 서비스

- [Configuration 소비자 검증](../../examples/configuration_consumer/verify_docker.py)은 Docker Engine 권한이 있는 셸에서 `python examples/configuration_consumer/verify_docker.py`로 실행한다. [소비자 이미지](../../examples/configuration_consumer/Dockerfile)를 빌드할 때는 독립 wheel과 소비자 입력만 전달한다. 이미지 내부의 전용 가상환경, non-root, 읽기 전용 루트, 마운트와 네트워크 부재에 대한 검사 및 실제 앱 실행을 포함한다.
- 새 항목은 각자 Dockerfile을 만들 필요가 없다. 소비자 이미지에서 OS·아키텍처와 시스템 패키지를 명시하고 최소 권한으로 실행한 증거를 제출한다. Python은 이미지 빌드 중 wheel을 설치하고, 웹은 소비자 앱의 이미지 빌드와 브라우저 실행까지 시험한다.
- DB 등 외부 서비스가 필요하면 호스트가 Docker Compose의 독립 네트워크와 전용 테스트 볼륨을 제공한다. [서비스 준비 확인](https://docs.docker.com/compose/how-tos/startup-order/)과 마이그레이션 이후에 검증한다. 실제 데이터에 연결하지 않는다. 컨테이너 교체·롤백·실패 후에도 영속 데이터와 접근 권한이 유지되고 호스트가 정상 복구되는지 확인한다.

## 카탈로그 통합 검증 기록 · 2026-12-12

Ubuntu 22.04.5 x86-64의 non-root 계정으로 저장소 외부 사본에서 확인했다. 신규 등록 항목과 Configuration의 버전은 모두 0.1.0이다.

| 범위 | 결과 |
| --- | --- |
| Python 잠금 | CPython 3.10.12와 3.13.18에 별도 설치 후 `pip check` 통과. uv로 재생성한 60개 항목 일치 |
| 3.10 지원 범위 | Configuration 테스트 37개와 두 반입 방식, 공통 회귀 47개 통과. 3.10을 지원하는 Python 7개를 잠금으로 함께 설치해 예제를 확인했다. 전체 호환성 명령은 Authentication의 지원 범위 오류로 종료했다 |
| 3.13 전체 | 저장소 테스트 204개, 개별 테스트와 예제 12개 항목, 이식성 24건과 공통 호환성 통과. FastAPI 0.168.0, SQLAlchemy 2.0.59, Pydantic 2.14.4 |
| React Web | Node.js 24.23.0, npm 11.21.3, React와 React DOM 19.3.1, React Hook Form 7.93.0, TypeScript 6.0.3, Chrome 158.0.8127.107. 4개 동시 소스 복사와 동시 npm 설치에서 타입 검사·번들·브라우저 예제 통과 |
| 선택 드라이버 | Database 단독 설치는 드라이버 부재를 감지했다. 임시 Database·Logging 조합은 호스트에서 aiosqlite 0.22.1과 uvicorn 0.56.0을 추가해 SQLite 쿼리와 로그를 확인했다. 서버를 기동하지 않았다 |
| 복원 | [소비자 복원 결과](../usage/INTEGRATION_GUIDE.md#복원-검증-범위) 참조. Configuration 기준 wheel로 별도 Compose 소비자에서 CPython 3.13.18, UID/GID 10001, 읽기 전용 루트, 네트워크 차단 상태의 설정 검사를 통과했다 |

이 통합 검증에서는 외부 PostgreSQL, 대용량 전송, 별도 CLI·Backend·Web 조합 예제와 다른 OS·브라우저를 실행하지 않았다. 개별 항목의 추가 검증 범위는 해당 배포 이력을 따른다.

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

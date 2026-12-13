# 외부 프로젝트에서 사용하기

## 1. 필요한 항목 선별

1. [Registry](../../registry.yaml)의 `summary`, `tags`, `languages`, `frameworks`를 확인한다. 예를 들어 `settings`와 `Python`을 찾으면 `configuration`이 후보가 된다.
2. 선택한 `path`에서 [component.yaml](../../components/core/configuration/component.yaml)을 읽는다. 런타임, 시스템 요구사항, 두 종류의 의존성, 기본 통합 방식, 공개 API와 제약을 확인한다.
3. [Component README](../../components/core/configuration/README.md)에서 적합한 상황과 오류 처리, 커스터마이징 방법을 확인한다.
4. [최소 예제](../../components/core/configuration/examples/basic.py)와 [독립 소비자](../../examples/configuration_consumer/main.py)를 실행해 검증한다. 필수 Component가 있으면 같은 방식으로 정확한 버전을 먼저 준비한다.

2~4절의 Configuration 예제는 Linux의 POSIX 셸과 Python 3.10 이상에서 저장소 루트를 기준으로 독립 실행한다. 원본과 분리된 새 환경을 만들기 위해 가상환경을 활성화하지 않은 셸에서 시작한다. 예제 소비자는 보고서 스키마를 직접 정의한다. 호스트의 실제 배포에는 사용한 모듈과 런타임 의존성만 필요하다.

다른 항목은 해당 명세의 지원 환경을 먼저 확인한다. 예를 들어 [Storage](../../components/core/storage/README.md)는 POSIX 로컬 파일 시스템 기능을 요구한다. 각 항목은 독립적으로 반입한다. 함께 쓸 때 호스트가 설정과 자원을 주입하고 드라이버·서버·마이그레이션 도구를 선택해 배포 잠금을 관리한다.

### 기본 UI와 맞춤 화면

[React Web 반입 절차](#6-react-web-소스와-npm-패키지)에 따라 같은 공개 이름으로 가져온다. 화면을 제공하는 항목은 기본 UI에서 시작해 각 명세에 공개된 스타일과 슬롯·렌더러로 바꾼다. [URL State](../../components/frontend/url_state/README.md)는 화면 없이 쿼리와 상태를 연결한다. 호스트가 [위젯과 탐색 UI](../../components/frontend/url_state/examples/basic.tsx)를 그리고 공유해도 되는 값만 URL에 넣는다. Headless로 직접 그리는 경우 조작 요소와 키보드 동작, 상태 안내와 포커스 이동을 호스트가 구현한다.

| 바꿀 부분 | 공개 계약 | 실행 예제 |
| --- | --- | --- |
| 탐색 메뉴 | [App Layout](../../components/frontend/app_layout/README.md#공개-인터페이스)의 `panelPlacement`, `breakpointPx`, `renderNavigationItem` | [기본 일정과 팀 일정](../../components/frontend/app_layout/examples/basic.tsx) |
| 표와 카드 목록 | [Data Table](../../components/frontend/data_table/README.md#공개-계약)의 `cell`로 셀만 바꾸거나 `useDataTable`로 검색·정렬·페이지 상태를 가져온다 | [기본 표와 Headless 카드](../../components/frontend/data_table/examples/basic.tsx) |
| 알림과 대화상자 | [Feedback](../../components/frontend/feedback/README.md#내부-배치-바꾸기)의 `renderToast`, `renderContent`에서 제공된 버튼을 재사용한다 | [기본·맞춤 배치](../../components/frontend/feedback/examples/basic.tsx) |
| 입력과 제출 버튼 | [Form System](../../components/frontend/form_system/README.md#필드와-제출-버튼-배치-바꾸기)의 기존 `children` 렌더 함수로 배치한다 | [두 예약 화면](../../components/frontend/form_system/examples/basic.tsx) |

### 운영 정책과 자원 수명

| 호스트의 선택 | 공개 계약 | 실행 예제 |
| --- | --- | --- |
| 한 번에 읽을지 나눠 읽을지 | [HTTP Client](../../components/core/http_client/README.md#스트림과-응답-한도)의 `stream`은 컨텍스트 안에서 소비한다. `max_response_bytes`는 디코딩 후 본문에 적용한다 | [동기·비동기 송수신](../../components/core/http_client/examples/basic.py) |
| 연결을 재사용할지 | [Database](../../components/core/database/README.md#연결-풀-설정)의 파일 SQLite·PostgreSQL 풀을 조정하고 종료 시 `await db.close()`를 호출한다 | [기본 연결](../../components/core/database/examples/basic.py) · [파일 풀](../../components/core/database/examples/file_pool.py) |
| 로그인 시도 제한 | [Authentication](../../components/services/authentication/README.md#제한기-계약)의 `create_auth`에 제한기를 주입하고 창과 식별자·IP별 한도를 정한다 | [기본 정책과 세션](../../components/services/authentication/examples/basic.py) |
| 완료 결과 보관 | [Local Task Manager](../../components/services/task_manager/README.md#공개-인터페이스)는 종료 후에도 결과를 보관한다. `forget`의 반환값으로 해제 여부를 확인한다 | [종료 후 조회와 해제](../../components/services/task_manager/examples/basic.py) |

[Authorization](../../components/services/authorization/README.md)을 연결할 때는 호스트가 인증된 사용자와 신뢰할 수 있는 역할·리소스 정보를 제공하고, 판정이 허용일 때만 작업을 실행한다. [Notification Email](../../components/services/notification_email/README.md)의 SMTP 접수는 최종 배달을 보장하지 않는다. 호스트가 DB 변경과 발송 순서를 정하고 접수 여부가 불분명하면 중복 가능성을 확인한 뒤 재시도를 결정한다.

Database와 Authentication은 서로를 설치하지 않는다. [Database 설치](../../components/core/database/README.md#설치와-실행)와 [Authentication 설치](../../components/services/authentication/README.md#설치와-실행)에서 각 드라이버 요구사항을 확인한다. Authentication 0.1.0을 사용 중이면 [SQLite 이전 절차](#authentication-100으로-이전)를 먼저 확인한다.

## 2A. wheel 설치 · 기본 방식

```sh
consumer=$(mktemp -d)
cp examples/configuration_consumer/main.py examples/configuration_consumer/report.toml "$consumer/"
python3 -m pip wheel --only-binary=:all: --wheel-dir "$consumer/wheels" ./components/core/configuration
(
  cd "$consumer" || exit 1
  sha256sum wheels/*.whl > SHA256SUMS
  sha256sum -c SHA256SUMS
  python3 -m venv .venv
  .venv/bin/python -m pip install --no-index --find-links wheels shared-components-configuration==0.1.0
  .venv/bin/python -m pip check
  .venv/bin/python -m pip freeze > runtime.lock
  REPORT_PAGE__ROWS=17 .venv/bin/python main.py
)
```

대상 OS, 아키텍처와 Python 버전에 맞춰 wheel을 준비한다. 설치 파일과 신뢰할 수 있는 출처에서 확보한 체크섬을 함께 보존한다. 위 명령은 현재 작업 트리의 빌드 결과를 기록한다. 최초 배포본 자체가 필요하면 4절을 사용한다.

## 2B. 소스 복사

```sh
consumer=$(mktemp -d)
cp examples/configuration_consumer/main.py examples/configuration_consumer/report.toml "$consumer/"
cp examples/configuration_consumer/requirements-source.txt "$consumer/"
mkdir "$consumer/shared_configuration"
cp components/core/configuration/src/shared_configuration/__init__.py \
   components/core/configuration/src/shared_configuration/py.typed "$consumer/shared_configuration/"
(
  cd "$consumer" || exit 1
  printf '%s\n' 'id=configuration' 'version=0.1.0' 'source=shy020501/shared-components' \
    'commit=7bcf79257df8967c5cea0822a8b766f08058bb6f' \
    'path=components/core/configuration/src/shared_configuration' \
    'local_changes=none' > component-versions.txt
  sha256sum shared_configuration/* > source.sha256
  python3 -m venv .venv
  .venv/bin/python -m pip install -r requirements-source.txt
  .venv/bin/python -m pip check
  .venv/bin/python -m pip freeze > runtime.lock
  REPORT_PAGE__ROWS=17 .venv/bin/python main.py
)
```

위 예시는 최초 0.1.0과 동일한 두 소스 파일을 전제로 한다. 다른 버전은 `integration.source_copy.include`를 기준으로 복사 대상을 정하고 실제 출처와 커밋으로 바꾼다. 커스터마이징할 때 원본 해시와 변경 사유, 로컬 패치 또는 소비자 커밋 ID도 남긴다. 설치본과 복사본은 각각 다른 환경에서 사용한다.

## 3. 결과 및 Docker 확인

두 방식 모두 출력은 `Preview | rows=17 | header=True`다. 각 소비자 디렉터리에서 `.venv/bin/python main.py`만 실행하면 행 수는 5다. `REPORT_PAGE__ROWS=101`로 실행하면 표준 오류에 `invalid_settings (page)`를 쓰고 코드 2로 종료한다.

[소비자 Dockerfile](../../examples/configuration_consumer/Dockerfile)은 Python 3.13 이미지의 빌드 단계에서 wheel과 [호스트 제약 파일](../../examples/configuration_consumer/requirements-docker.txt)을 사용해 가상환경을 만든다. 최종 이미지에는 그 환경과 소비자의 `main.py`, 비밀이 없는 `report.toml`만 추가한다. Docker Engine을 사용할 수 있는 셸에서 다음과 같이 [검증 프로그램](../../examples/configuration_consumer/verify_docker.py)을 실행한다.

```sh
tools=$(mktemp -d)
python3 -m venv "$tools/venv"
"$tools/venv/bin/python" -m pip install 'build>=1.2,<2' 'hatchling>=1.26,<2'
"$tools/venv/bin/python" examples/configuration_consumer/verify_docker.py
```

빌드에는 기본 이미지와 패키지 공급원이 필요하다. 실행 검증은 저장소 마운트 없이 UID/GID 10001, 읽기 전용 루트, 네트워크 차단 상태에서 수행한다. 검증용 컨테이너와 이미지는 스크립트가 정리한다.

실제 배포에서는 호스트가 이미지, 환경변수, 설정 경로, 서비스 주소와 볼륨 권한을 관리한다. 비밀은 실행 시 필요한 범위로 주입하고 빌드 사본, 빌드 인자, 이미지의 환경변수 기본값과 로그에서 제외한다. 빌드 중 필요한 인증 정보는 [Docker 빌드 시크릿](https://docs.docker.com/build/building/secrets/)으로 전달한다.

## 4. 과거 버전 재현

Registry는 ID별 현재 버전 하나만 가리킨다. 기존 프로젝트에서 사용한 ID·버전과 커밋, 패키지 파일명·체크섬 또는 소스 복사 이력을 먼저 찾는다. 없다면 해당 Component의 [버전 이력](../../components/core/configuration/RELEASES.md)과 대조한다. 태그를 사용할 때도 최종 커밋 해시를 확인한다.

같은 버전의 로컬 재빌드도 README가 달라지면 패키지 해시가 달라질 수 있다. [Form System 0.1.0 이력](../../components/frontend/form_system/RELEASES.md)에는 같은 런타임 소스와 잠금을 쓰는 세 tarball이 있다. 최초 배포본과 문서 갱신본을 커밋별로 분리해 보관하고, 사용한 커밋과 SHA-256을 한 쌍으로 복원한다.

보관한 wheel이 있으면 체크섬을 신뢰 가능한 기록과 비교한 뒤 2A의 오프라인 설치를 사용한다. 직접 재빌드할 때는 해당 커밋이 있는 Git 저장소에서 아래 절차를 따른다. 원래 작업 트리를 전환하지 않는다. 기준 wheel의 환경은 CPython 3.10.12, Linux x86-64다.

```sh
revision=7bcf79257df8967c5cea0822a8b766f08058bb6f
restore=$(mktemp -d)
mkdir "$restore/source"
git archive "$revision:components/core/configuration" | tar -xf - -C "$restore/source"
git show "$revision:requirements-dev.txt" > "$restore/build-constraints.txt"
python3 -m venv "$restore/builder"
"$restore/builder/bin/python" -m pip install -c "$restore/build-constraints.txt" build hatchling
"$restore/builder/bin/python" -m build --wheel --no-isolation --outdir "$restore" "$restore/source"
(
  cd "$restore" || exit 1
  printf '%s  %s\n' faec0faf7d9cbbe86acc04f33fa46af933ef8ca73657a0c743182220176c696f \
    shared_components_configuration-0.1.0-py3-none-any.whl | sha256sum -c -
)
```

빌드 제약 파일은 복원용 임시 환경에서만 쓴다. 해시가 다르면 설치를 중단하고 소스 커밋, 빌드 도구와 산출물 출처를 확인한다. 소스 복사본을 복구하려면 `$restore/source/src/shared_configuration`을 새 디렉터리로 복사하고 보관한 `source.sha256`과 비교한다. 그 뒤 로컬 패치를 다시 적용하고 소비자의 런타임 잠금 파일로 의존성을 복원한다.

### npm 배포본 복원

npm tarball의 파일 모드는 체크아웃과 압축 해제 권한에 따라 달라질 수 있다. 새 비공개 임시 폴더를 먼저 만들고 **서브셸 안에서만** `umask 022`를 적용해 `git archive`를 풀고 패키징한다. 아래는 [App Layout 0.1.0 이력](../../components/frontend/app_layout/RELEASES.md)의 예다. 다른 항목은 해당 `RELEASES.md`의 커밋, 경로, 소스 트리, 파일명과 해시로 바꾼다. Node.js 24.23.0과 npm 11.21.3으로 확인했다.

```sh
(
  set -eu
  restore=$(mktemp -d)
  umask 022
  revision=0bdf13b35ebcee1cf7a882b141be28b45829ee1c
  component=components/frontend/app_layout
  test "$(git rev-parse "$revision:$component/src")" = 098cdc99fce776f54aff7ff8a7b615d0ed477803
  git archive "$revision:$component" > "$restore/source.tar"
  mkdir "$restore/source"
  tar -xf "$restore/source.tar" -C "$restore/source"
  cd "$restore/source"
  npm pack --offline --ignore-scripts --pack-destination "$restore"
  cd "$restore"
  archive=shared-components-app-layout-0.1.0.tgz
  printf '%s  %s\n' 9280af3bdab444b8836ca8fa40c12c4e04b45e7415fc838241cb5e2f48834782 "$archive" | sha256sum -c -
  tar -xzf "$archive"
  diff -r source/src package/src
  printf '%s\n' "$restore"
)
```

해시가 일치한 파일과 당시 호스트의 잠금 파일을 복원하고 `npm ci --ignore-scripts --strict-peer-deps`로 다시 설치한다. 소스 복사라면 복원한 `source/src` 전체에 보관한 패치를 적용한다. 두 방식 모두 타입 검사, 번들링과 실제 브라우저 예제를 다시 실행한다.

### 복원 검증 범위

2026-12-12 Ubuntu 22.04 x86-64에서 0.1.0 배포 기준 커밋을 항목별로 복원했다. 등록된 Python 8개와 React Web 4개의 소스 Git tree ID와 wheel 8개·npm tarball 4개의 SHA-256이 각 이력과 일치했다. CPython 3.13.18과 Node.js 24.23.0, npm 11.21.3, TypeScript 6.0.3, Chrome 158.0.8127.107에서 원본과 네트워크를 가린 소비자로 두 방식의 예제 24건을 재실행했다. 이 결과는 Git에서 재빌드한 로컬 기준본에 해당한다. 외부 레지스트리 발행본, 이전 운영 데이터·호스트 패치의 복구, 다른 OS·CPU·브라우저 또는 모든 허용 버전 조합은 이 절차에서 확인하지 않았다.

## 5. 업데이트

새 버전의 공개 타입·기본값·오류와 릴리스 기록을 비교한다. 런타임, 시스템 라이브러리, 직접·전이 의존성의 호환성을 확인하고 별도 환경에서 호스트 테스트와 컨테이너 실행을 반복한다. 패키지는 wheel과 체크섬을, 소스 복사는 원본과 패치를, 두 방식 모두 버전 기록과 잠금 파일을 갱신한다. 롤백용 이전 산출물을 남긴다. 배포 대상에서 원본 경로를 가리키는 심볼릭 링크나 `PYTHONPATH`, editable 설치에 의존하지 않는다.

### Authentication 1.0.0으로 이전

Python 3.11 이상과 기존 세션 팩토리·제한기 호출은 유지된다. **0.1.0은 기본 설치에 SQLite 드라이버가 포함되고 1.0.0은 호스트가 선택한다.** [배포 이력](../../components/services/authentication/RELEASES.md)에서 두 버전의 wheel 해시나 소스 트리를 확인하고 [이전 가이드](../../components/services/authentication/MIGRATION.md)에 따라 기존 잠금과 복원용 입력을 먼저 보존한다.

- SQLite용 wheel은 준비할 때부터 `[sqlite]`를 선택한다. 확인된 wheel과 의존성을 `new/`에 모았다면 새 환경에서 `python -m pip install --no-index --find-links new 'shared-components-authentication[sqlite]==1.0.0'`을 실행한다. 로컬 디렉터리에서는 `python -m pip install '.[sqlite]'`를 쓴다.
- 소스 복사는 [설치 예](../../components/services/authentication/README.md#설치와-실행)대로 `src/shared_authentication` 전체와 새 기본 의존성을 반입한다. SQLite용 호스트 요구사항에 `aiosqlite>=0.22.1,<1`을 추가한다. PostgreSQL이면 두 방식 모두 호스트가 선택한 비동기 드라이버를 설치한다.
- 선택한 요구사항과 새 잠금·해시를 기록하고 빈 환경에 재설치한다. `pip check`는 선택 드라이버 누락을 검출하지 않는다. [단독 설치 시험](../../components/services/authentication/tests/installation.py)과 예제로 기본 설치의 401·403 거부와 SQLite 설치 후 가입·로그인·로그아웃을 구분해 확인한다. 롤백은 [0.1.0 복원 절차](../../components/services/authentication/MIGRATION.md#010-롤백)를 따른다.

## 6. React Web 소스와 npm 패키지

[React 예제](../../templates/component/react/)를 사용해 두 방식 중 하나를 새 호스트에서 확인한다. 실제 도입 시에는 선택한 항목의 경로, 공개 import, 코드와 버전을 사용한다. 공개 이름 중 `Props`로 끝나거나 서명이 `type` 또는 `interface`와 공백으로 시작하는 항목은 타입 전용이다. 예제는 `import { Counter, type CounterProps } from "@shared-components/sample"`로 가져온 `CounterProps`를 타입 주석에 쓰고 `Counter`를 JSX로 렌더링한다. 문서화된 함수·훅은 각 API가 요구하는 문맥에서 호출한다. 아래 명령은 저장소 루트, POSIX 셸, Node.js 24, npm 11에서 시작한다. 각 방식은 새 `consumer` 경로에서 실행한다.

```sh
component=templates/component/react
consumer=$(mktemp -d)
cp "$component/examples/basic.tsx" "$consumer/"
```

**소스 복사 기본 방식**에서는 복사 목록 전체와 자산의 상대 경로를 보존한다. 소스 안의 `build/`나 `dist/`에 있는 입력 자산도 포함한다. 공개 이름을 복사한 엔트리에 매핑한다. 출처 커밋·버전·파일 해시와 적용한 패치를 별도 보관한다.

```sh
cp -R "$component/src" "$consumer/counter"
echo '{"compilerOptions":{"paths":{"@shared-components/sample":["./counter/index.ts"]}}}' > "$consumer/tsconfig.json"
```

**npm 패키지 방식**을 선택하면 위 복사 단계 대신 아래 명령으로 tarball을 만든다. 설치 전에 원본 Component에서 npm이 선택한 파일 목록과 tarball의 목록을 대조한다. tarball 경로에는 `package/` 접두사가 붙는다. 패키지 명세, README, 라이선스와 전체 src 외에 개발 파일이 들어 있거나 예상한 파일이 빠졌다면 설치를 중단한다. 설치할 파일과 체크섬을 보관한다. 이 패키지는 TSX와 CSS를 처리하는 번들러에서 사용한다.

```sh
(cd "$component" && npm pack --dry-run --json --offline --ignore-scripts &&
  npm pack --ignore-scripts --pack-destination "$consumer")
(cd "$consumer" && tar -tzf ./*.tgz && sha256sum ./*.tgz > SHA256SUMS && sha256sum -c SHA256SUMS)
```

어느 방식이든 호스트가 peer 범위를 만족하는 React와 React DOM 한 쌍을 설치한다. 복사 방식에서는 Metadata와 package.json에 명시된 추가 런타임 의존성도 직접 설치한다. 예를 들어 [Form System](../../components/frontend/form_system/README.md)은 `react-hook-form@^7.93.0`을 요구한다. 호환성 검사에서는 7.93.0을 사용했다. 스타일과 같은 이름의 `.css.d.ts` 파일을 함께 반입한다.

다음 항목을 소스로 복사하면 호스트에 해당 버전의 런타임 패키지를 직접 설치한다. npm 패키지로 가져오면 각 패키지의 `dependencies`로 설치된다. 호스트 잠금에는 전이 의존성까지 고정하고 배포 시 각 라이선스와 고지 의무를 확인한다.

| 소스 복사 대상 | 추가 설치 패키지 |
| --- | --- |
| [Date & Time Picker](../../components/frontend/date_time_picker/README.md) | `react-aria-components@1.23.0`, `@internationalized/date@3.12.4` |
| [Drag & Drop](../../components/frontend/drag_drop/README.md) | `@dnd-kit/react@0.5.4` |
| [Resizable Panel](../../components/frontend/resizable_panel/README.md) | `react-resizable-panels@4.27.3` |

아래 Counter 예제는 호스트 잠금을 처음 만들고 깨끗하게 재설치한다.

```sh
(
  set -e
  cd "$consumer"
  echo '{"name":"consumer","private":true,"type":"module"}' > package.json
  npm install --ignore-scripts --save-exact react@19.3.1 react-dom@19.3.1
  npm install --ignore-scripts -D --save-exact typescript@6.0.3 @types/react@19.3.3 @types/react-dom@19.3.0 esbuild@0.28.2
  if test -f SHA256SUMS; then npm install --ignore-scripts --strict-peer-deps ./*.tgz; fi
  npm ci --ignore-scripts --strict-peer-deps
  npm ls react react-dom --all
  echo 'import {verify} from "./basic"; verify().then(() => document.title = "Passed")' > main.ts
  echo '{"extends":"./tsconfig.json","compilerOptions":{"jsx":"react-jsx","module":"ESNext","moduleResolution":"bundler","target":"ES2022","strict":true,"noUncheckedSideEffectImports":true,"noEmit":true}}' > check.json
  if ! test -f tsconfig.json; then echo '{}' > tsconfig.json; fi
  ./node_modules/.bin/tsc -p check.json
  ./node_modules/.bin/esbuild main.ts --bundle --jsx=automatic --loader:.svg=file --outdir=dist
  echo '<!doctype html><link rel="stylesheet" href="main.css"><div id="root"></div><script src="main.js"></script>' > dist/index.html
)
```

브라우저로 `dist/index.html`을 열면 제목이 `Passed`이고 버튼에 `Count 1`이 표시된다. 다시 누르면 `Count 2`가 된다. 실제 웹 배포는 빌드 단계에서 잠금 설치, 타입 검사, 사용자 이벤트 테스트와 번들링을 마친 후 최종 이미지에서 정적 결과물만 제공한다. 서버 비밀이나 개발용 파일을 전달하지 않는다. 이전 버전 복원에는 호스트 잠금 파일, tarball 또는 소스 사본과 해당 버전의 빌드 설정을 함께 사용한다.

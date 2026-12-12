# 책갈피 · 독립 HTTPS 소비자 0.2.0

한 출처에서 읽을 책을 저장하고 검색하는 예제다. [서버](server.py)는 [Database](../../components/core/database/README.md)의 세션 팩토리를 [Authentication](../../components/services/authentication/README.md)에 전달한다. [화면](App.tsx)은 App Layout, Form System, Data Table, Feedback의 공개 진입점만 사용한다. 가입 후 직접 로그인하고 책 제목을 추가한다. 검색은 서버가 돌려준 내 목록 안에서 수행한다. 저장에 성공하면 제목을 비우고 그 입력칸으로 포커스를 돌린다. 검색어는 유지되므로 새 책이 보이지 않으면 검색어와 제목 필터를 확인한다. 중복된 제목을 제출하면 기존 입력과 오류가 함께 남는다.

## 표와 카드로 읽을 책 찾기

기본 표에서 **카드 보기**를 누르면 같은 계정의 책을 카드로 배치한다. 한 번 더 누르면 표로 돌아온다. 입력 중인 책 제목은 유지한다. 보기 전환 시 검색·필터·정렬·페이지는 초기화한다. 새로고침하면 기본 표로 돌아온다.

- 표는 [DataTable](../../components/frontend/data_table/README.md), 카드는 같은 열과 행 식별자를 받는 `useDataTable`로 구성한다. 검색어와 제목 필터가 모두 제목에 포함된 책만 남긴다. **제목** 또는 **제목 정렬**을 누르면 오름차순, 내림차순, 최신 등록 순으로 바뀐다. 검색·필터·정렬을 바꾸면 첫 페이지로 돌아간다. 페이지당 최대 8권이다. 카드에서 **다음**으로 마지막 페이지에 도착하면 **이전** 버튼으로, **이전**으로 첫 페이지에 도착하면 **다음** 버튼으로 포커스를 옮긴다. 중간 페이지에서는 누른 버튼에 머문다.
- 카드 보기의 [상단 탐색](../../components/frontend/app_layout/README.md)은 폭이 680px 미만이면 접힌다. **메뉴 열기**에서 Enter, Tab으로 링크를 선택하고 Escape로 닫는다. **새 책 등록**은 제목 입력칸으로, **책장 탐색**은 검색 영역으로 이동한다.
- [Form](../../components/frontend/form_system/README.md)의 입력칸 옆에 제출 버튼을 배치하고 `describe`로 도움말과 검증 오류를 연결한다. 잘못된 제목을 제출하면 제목 칸에 포커스가 돌아온다. 수정 후 Enter로 다시 제출한다.
- 저장 중에도 보기를 바꿀 수 있다. 성공 응답을 받을 때 열려 있는 화면에 한 번 안내하며, 이후 보기를 바꿔도 성공 안내를 반복하지 않는다. 카드에서 저장 성공은 [ToastProvider](../../components/frontend/feedback/README.md)의 알림으로 표시한다. 로그아웃은 `ConfirmDialog`에서 확인한다. 취소하거나 Escape를 누르면 버튼으로 돌아간다. 기본 표에서는 기존과 같이 성공을 본문에 표시하고 로그아웃을 바로 요청한다.

## 요청과 수명

- 브라우저가 동일 출처에서 `GET /auth/csrf`를 호출한다. 비브라우저 시험은 이 GET에도 정확한 HTTPS Origin을 명시한다. 비밀번호는 가입·로그인 JSON 본문으로만 보낸다. 로그인 후 새 CSRF 값을 받아 메모리에서만 사용한다. 세션은 Secure, HttpOnly, SameSite=Strict인 `__Host-session` 쿠키로 전달한다.
- `GET /api/books`는 인증된 계정의 이메일과 해당 계정이 소유한 책의 id·title을 최신 등록 순으로 반환한다. `POST /api/books`는 Origin과 현재 X-CSRF-Token을 검증한다. JSON에 title 문자열만 허용하며 양끝의 유니코드 `White_Space` 문자를 뺀 코드 포인트 1~100개다. 검증과 전송, 저장 결과 재조회에는 같은 제목을 사용한다. 예를 들어 양끝의 U+0085는 제거하고 U+FEFF와 제목 내부의 공백은 보존한다. 브라우저는 초과 입력을 잘라내지 않고 오류를 표시한다. 소유자는 서버에서 정한다. 성공은 201, 계정 내 중복은 409, 추가 필드나 잘못된 제목은 422다.
- 저장 응답이 끊기거나 5xx·409를 받으면 목록을 다시 조회한다. 같은 계정의 목록에 제출한 제목이 있는지 확인하며 쓰기를 자동으로 반복하지 않는다. 재조회가 실패하거나 아직 제목이 없다면 **저장 결과 확인**으로 다시 조회한다. 그동안 수정한 입력은 유지된다. 계정이 바뀌면 기존 목록을 닫고 현재 계정을 확인한다.
- 미인증 조회는 401, CSRF 검증 실패는 403이다. 보호 요청에서 401·403을 받으면 화면에서 목록을 제거한다. 로그인 제한은 429, DB 연결 거부와 SQLAlchemy 장애는 503으로 처리한다. ASGI가 JSON 해석 전에 본문을 수신하고 32KiB 초과 시 413을 반환한다. Content-Length가 없어도 같은 상한을 적용한다. 기본 세션 기한은 절대 8시간, 유휴 30분이다. 로그아웃은 서버 세션을 폐기하고 쿠키를 지운다.
- 두 탭은 세션 쿠키를 공유한다. 다른 탭이 계정을 바꾸거나 로그아웃해도 이미 표시한 목록은 자동으로 지워지지 않는다. 새로고침하거나 다음 보호 요청으로 확인한다. 서버는 현재 쿠키의 소유자만 조회하고, 이전 탭의 CSRF 값으로 저장하거나 로그아웃하면 403을 반환한다. 로그인 성공 시 자격 증명 폼을 닫고, 목록 조회나 로그아웃 실패 시 기존 목록을 가린 채 세션을 다시 확인한다. 활성 계정이라면 표시된 이메일을 확인하고 **다시 불러오기** 또는 **현재 계정 로그아웃**을 선택한다. 이전 계정의 입력을 새 계정으로 재전송하지 않는다. 로그인 상태를 확인할 수 없다는 메시지가 나오면 로그아웃 완료로 간주하지 말고 연결 복구 후 다시 확인한다.
- [실행 진입점](runtime.py)은 DB_HOST, DB_NAME, DB_USER, DB_PASSWORD_FILE, WEB_CONFIG, WEB_STATIC, SCHEMA_VERSION, IDLE_SECONDS, WEB_POLICY를 읽는다. WEB_CONFIG에는 cert.pem, key.pem, 외부 포트를 포함한 origin 파일을 둔다. [Compose](compose.yaml)가 읽기 전용으로 전달한다. 관리자 비밀번호는 DB만 받는다. [초기화](init.sql)에서 별도로 만든 DB 소유자 migrator의 비밀번호는 DB와 일회성 migrate 작업만 받는다. DB가 준비되면 배포당 한 번 migrate를 실행한다. 스키마와 권한을 한 트랜잭션에서 적용하고 성공한 뒤에만 web을 기동한다. 앱은 reader로 연결해 스키마 버전을 조회하고 목표와 다르면 중지한다. reader는 인증·로그인 제한·책 저장에 필요한 데이터 접근과 시퀀스 사용만 허용된다. DB에는 호스트 포트를 열지 않는다.
- 한 프로세스와 이벤트 루프에서 로그인 시도를 직렬화하고 제한 이력을 DB에 저장한다. 배포 전에는 다중 워커용 원자적 제한기, 가입·세션 발급 빈도 제한, 만료 세션 정리, 인증서 관리, 백업과 관측 정책을 별도로 준비한다. 같은 호스트의 HTTPS 포트들은 쿠키를 공유하므로 신뢰하는 서비스만 함께 둔다. 이 예제는 소규모 목록과 임시 데이터용이다.

## 웹 프로세스 정책

[Compose](compose.yaml)의 web 서비스에서 `WEB_POLICY`를 선택한다. 설정을 생략하면 기존 기본값이다. 알 수 없는 정책은 기동 시 거부한다. 일회성 migrate는 기본 DB 설정으로 실행한다.

| WEB_POLICY | 로그인 실패 제한 | PostgreSQL·파일 SQLite 연결 풀 |
| --- | --- | --- |
| `default` | 600초 동안 식별자 5회, IP 30회 | Database 기본값. 보관 5개, 추가 10개, 대기 30초 |
| `limited` | 900초 동안 식별자 3회, IP 10회 | 보관 2개, 추가 0개, 대기 2초, 재사용 전 연결 확인 |

어느 한도든 채우면 다음 로그인은 429와 `Retry-After`(초)를 받는다. 재기동해도 DB에 남은 실패 기록은 유효하다. 제한 시간을 늘려도 이미 삭제한 기록은 복구되지 않는다. 연결 대기 제한은 풀에서 빌릴 때만 적용된다. 진행 중이던 쓰기를 자동 재실행하지 않는다. UI 선택은 서버 정책과 무관하다.

## 저장소 조합 검사

[공통 도구](../../docs/development/VALIDATION.md)와 별도 캐시를 준비한다. Linux x86-64, CPython 3.13, Node 24, npm 11, bubblewrap, Chromium 또는 Google Chrome이 필요하다. 브라우저를 직접 지정하려면 CHROMIUM_PATH를 사용한다. 저장소 루트의 POSIX 셸에서 실행한다.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  export TMPDIR="$work" SC_NPM_CACHE="$work/npm" PIP_CACHE_DIR="$work/pip"
  python3.13 -m venv "$work/tools"
  . "$work/tools/bin/activate"
  python -m pip install -r requirements-dev.txt
  python -m pip check
  python scripts/verify_portability.py --integration web
)
```

[verify.tsx](verify.tsx)는 네트워크를 가린 Chromium에서 요청 대역으로 중복 오류, 보기 전환 시 입력 보존과 세션 거부를 확인한다. [verify.py](verify.py)는 같은 소비자의 정적 파일을 제공하는 실제 FastAPI 앱에 HTTPX ASGI 요청을 보내고 임시 파일 SQLite에서 두 계정, CSRF, 마이그레이션, 재기동, 로그인 제한과 폐기된 세션을 검사한다. [requirements.txt](requirements.txt)는 이 조합의 호스트 의존성 입력이다. 기본·맞춤 각각에서 식별자·IP 한도와 재기동 후 429를 확인한다. 연결 두 개를 점유한 동안 기본은 200, 맞춤은 503이며 반환 후에는 모두 200이다. 아래 독립 빌드는 별도의 해시 잠금을 쓴다.

## 독립 빌드와 이전 고정본 복원

[공통 복원 절차](../../docs/usage/INTEGRATION_GUIDE.md#4-과거-버전-재현)를 따른다. 호스트 0.2.0 구현과 잠금은 `8b1ff4a7385b93a295a514e395c812dcac369916`에 있다. [반입 도구](prepare.py)는 `shy020501/shared-components`의 `00b08435adf623c36f0c17bfb58ad78841fef79f`에서 React 각 항목의 src 트리를 확인하고 copies 아래로 가져온다. 두 Python 항목은 wheel로 빌드한다. 로컬 패치는 없다. PostgreSQL 드라이버와 HTTPS 서버를 포함한 [Python 잠금](requirements.lock)은 CPython 3.13 Linux x86-64 wheel용이다. [npm 잠금](package-lock.json)은 React 한 쌍, React Hook Form 및 빌드·검사 도구를 고정한다.

[선택 목록](components.txt)의 실제 반입 버전은 다음과 같다. Registry를 바꿔도 독립 빌드는 자동으로 갱신되지 않는다. 버전을 올릴 때는 배포 이력과 대조해 `SOURCE`, `TREES`와 wheel 잠금을 함께 확인한다.

- [App Layout](../../components/frontend/app_layout/RELEASES.md)·[Data Table](../../components/frontend/data_table/RELEASES.md)·[Feedback](../../components/frontend/feedback/RELEASES.md)은 0.2.0이다. [Form](../../components/frontend/form_system/RELEASES.md)은 0.1.0이다. README 변경으로 로컬 tarball 해시가 달라졌으나 여기서 복사하는 Form 트리와 의존성은 그대로다. tarball을 쓸 때는 이력의 커밋과 해시를 쌍으로 고른다.
- [Database 0.2.0](../../components/core/database/RELEASES.md)과 [Authentication 1.0.0](../../components/services/authentication/RELEASES.md)을 설치한다. Python 3.11 이상인 인증의 기본 설치에서 SQLite 드라이버가 빠졌다. [이전 가이드](../../components/services/authentication/MIGRATION.md)에 따라 SQLite가 필요하면 wheel에는 `[sqlite]`를 선택하거나 호스트에서 직접 설치하고 소스 복사에는 직접 추가한다. Web은 기존처럼 SQLite 시험에 `aiosqlite==0.22.1`, PostgreSQL에 `asyncpg==0.32.0`을 명시한다. 두 드라이버 모두 독립 이미지에도 설치한다.

저장소 루트에서 아래 전체 블록을 실행한다. 현재 호스트를 검사하려면 revision을 `$(git rev-parse HEAD)`로 바꾸고 그 버전의 체크섬을 사용한다. 준비에는 PyPI, npm 공개 Registry, Docker 기본 이미지 공급원, OpenSSL 및 Docker Engine과 Compose 권한이 필요하다. 준비 후에는 시스템 라이브러리, 런타임, 캐시와 반입한 호스트만 노출한다. 아래 bubblewrap 명령은 Ubuntu x86-64의 표준 라이브러리 배치와 Node 설치 경로의 bin에 있는 npm을 전제로 한다. Git 객체 저장소, 원본 checkout, 입력 사본과 host.tar가 보이면 재설치 전에 중단한다.

```sh
(
  set -eu
  repo=$PWD
  revision=8b1ff4a7385b93a295a514e395c812dcac369916
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  umask 022
  export TMPDIR="$work" PIP_CACHE_DIR="$work/pip" npm_config_cache="$work/cache"
  export SC_NPM_CACHE="$work/npm" GOMAXPROCS=2
  mkdir "$work/input"
  git archive "$revision:examples/web" > "$work/host.tar"
  tar -xf "$work/host.tar" -C "$work/input"
  git show "$revision:requirements-dev.txt" > "$work/tools.txt"
  cd "$work/input"
  sha256sum -c <<'SUMS'
aae9edcc7cd59b2675afb81609c0d02bd70948d7e132d506fbf6f9f952172cbb  package-lock.json
44ebb2b6940199a6392b3345136b2ae2e80eec7cbe12850aecc6338b06302783  requirements.lock
SUMS
  python3.13 -m venv "$work/tools"
  "$work/tools/bin/python" -m pip install -r "$work/tools.txt"
  "$work/tools/bin/python" prepare.py "$repo" "$work/host"
  cd "$work/host"
  npm ci --ignore-scripts --strict-peer-deps --no-audit --no-fund
  cp -R "$work/cache/_cacache" npm-cache
  python3.13 -m venv "$work/runtime"
  python_root=$("$work/runtime/bin/python" -c 'import sys; print(sys.base_prefix)')
  node_root=$(node -p 'require("node:path").dirname(require("node:path").dirname(process.execPath))')
  git_dir=$(git -C "$repo" rev-parse --path-format=absolute --git-common-dir)
  bwrap --die-with-parent --unshare-net --unshare-pid --clearenv --dev /dev --proc /proc --tmpfs /tmp \
    --ro-bind /usr /usr --ro-bind /bin /bin --ro-bind /lib /lib --ro-bind /lib64 /lib64 \
    --ro-bind "$python_root" "$python_root" --ro-bind "$node_root" "$node_root" \
    --bind "$work/runtime" "$work/runtime" --bind "$work/cache" "$work/cache" \
    --bind "$work/host" "$work/host" --chdir "$work/host" \
    --setenv PATH "$work/runtime/bin:$node_root/bin:/usr/bin:/bin" \
    --setenv HOME /tmp --setenv npm_config_cache "$work/cache" --setenv GOMAXPROCS 2 \
    sh -ec '
      for path in "$@"; do test ! -e "$path"; done
      python -m pip install --no-index --find-links wheels --require-hashes -r requirements.lock
      python -m pip check
      npm ci --offline --ignore-scripts --strict-peer-deps --no-audit --no-fund
      npm ls --all > /dev/null
      npm run build
      mkdir -p web/dist
      cp -R dist web/dist/host
      python verify.py
    ' sh "$repo/registry.yaml" "$git_dir/objects" "$work/input" "$work/host.tar"
  node compose.mjs
)
```

0.1.3을 복원할 때는 위 블록의 `revision`을 `1f611e1670e372a6603e59fa29a763134b20e713`으로 바꾸고 검사 목록 두 줄을 아래 값으로 교체한다. 당시 `prepare.py`는 `654601718cc21c2ebbabbd7837635196100a76f4`의 여섯 항목 0.1.0을 사용한다. 0.1.3에도 두 드라이버가 있다. 이전 앱으로 되돌릴 때는 WEB_POLICY를 제거하고 [인증 롤백 절차](../../components/services/authentication/MIGRATION.md)에 따라 기존 세션을 폐기하고 재로그인한다.

```text
0779fecffa2416c2231d440774f71389e56e247352818233858b1108a643fdff  package-lock.json
43a0f964d6b2544ffac950c8d7263de56c5f6ce624f94e863a84d0b04349fd4b  requirements.lock
```

빌드 실패나 체크섬 불일치가 있으면 반입을 중지한다. 이전 빌드를 배포할 때는 해당 버전의 입력, 소비자 패치와 잠금을 함께 복원한다. 0.1.0부터 0.1.2까지는 이전 검토 후보이며 운영에 배포하지 않는다. 이 예제는 새 전용 볼륨을 초기화한다. 구버전의 reader 소유 볼륨에서는 초기화 SQL이 재실행되지 않는다. 기존 DB를 전환하려면 먼저 별도 복제본에서 관리자가 새 역할을 만들고 DB와 객체 소유권을 migrator로 옮긴 뒤 reader의 권한을 다시 제한해야 한다. 구버전 볼륨의 자동 전환은 지원하지 않는다. 후속 버전에서는 기존 DB의 별도 백업을 확보하고 복제본에서 업그레이드와 세션 폐기 상태를 확인한다. 스키마 2는 조회 인덱스만 추가한다. 앱을 되돌릴 때도 버전 2를 유지하며 낮은 스키마 버전 지정은 거부한다. 이전 백업에서 폐기했던 세션을 되살리지 않는다.

## 실제 HTTPS 및 장애 복구 시험

[compose.mjs](compose.mjs)는 매번 임의 프로젝트 이름과 전용 이미지·네트워크·볼륨, 임시 인증서, 비밀번호, 루프백 동적 포트를 사용한다. [Dockerfile](Dockerfile)은 non-root로 타입 검사, [사용자 이벤트](App.test.tsx), 번들링과 wheel 설치를 수행한다. 두 빌드 단계 모두 [원본 부재 검사](isolation.sh)를 거친다. 네트워크를 끈 별도 단계에서 설치한 두 wheel과 실제 정적 번들로 verify.py를 실행해야 최종 이미지가 생성된다. 최종 웹 이미지에는 Python 환경, 서버와 정적 결과물만 추가한다. 비밀은 빌드 컨텍스트 밖의 비공개 임시 디렉터리에서 생성한다. 브라우저에는 해당 인증서의 공개 키만 예외로 허용한다. 기본·맞춤 정책을 각각 새 볼륨에서 검사한다. 한도에 도달한 뒤 재기동 전후에 로그인을 다시 시도해 429를 확인한다. 정상 DB와 스키마에서 잘못된 정책으로 기동하면 실패해야 한다.

두 번째 계정에서 책 11권으로 표와 카드의 검색, 필터, 세 가지 정렬 상태, 페이지 경계와 빈 결과를 비교한다. 320·679·680·1280px에서 폭을 바꿔 메뉴의 접힘과 포커스 이동, 키보드 조작, 접근성 트리의 이름과 역할을 검사한다. 9·10번째 저장의 실제 201 응답을 브라우저에서 잠시 보류하고 카드에서 표로, 표에서 카드로 전환한 뒤 해당 화면의 성공 안내와 입력 초기화를 확인한다. 카드 정렬 버튼에서 Tab으로 **다음**에 이동하고 Enter와 Space로 마지막·첫 페이지를 오가며 활성 버튼의 포커스 표시를 검사한다. 카드에서 빈 제목과 중복 제목을 수정해 다시 제출하고 알림 닫기와 로그아웃 확인·취소를 시험한다.

[브라우저 시험](https.mjs)은 가입, 잘못된 로그인과 재시도, 키보드 입력, 저장, 중복 오류, 검색, 새로고침, 별도 계정의 빈 목록을 검사한다. 저장 중 검색어와 키보드 포커스를 검사한다. U+0085로 감싼 제목을 입력해 PostgreSQL에서 커밋한 뒤 브라우저가 받은 201 응답을 앱에 전달하기 직전에 끊고 POST 한 번과 재조회로 해당 행이 하나만 보이는지 확인한다. reader로 테이블·인덱스 생성이 거부되고 웹 컨테이너에 관리자·배포 비밀번호 파일이 없는지 확인한다. 준비 확인을 마친 DB에 스키마 1을 생성한 뒤 컨테이너를 교체한다. 유효한 출처 설정을 그대로 둔 채 인덱스 충돌을 유도한다. 배포 작업이 종료 코드 78로 실패하고 버전 1로 롤백됐는지 확인한다. 앱도 스키마 불일치로 종료 코드 78을 반환하는지 확인한 뒤 충돌을 제거해 재시도한다. 기존 계정과 세션별 목록을 다시 대조한다. DB를 중지해 인증·목록의 503을 확인하고 재기동 후 200을 확인한다. 로그인 직후 첫 목록 조회에만 503을 주입해 자격 증명 폼이 사라지고 목록을 다시 불러올 수 있는지 검사한다. 같은 브라우저에서 다른 탭으로 계정을 바꿔 이전 화면의 잔존, 저장·로그아웃 거부, 새 계정에 쓰기가 없었는지와 명시적 로그아웃 재시도를 검사한다. 로그아웃 후 예전 쿠키를 재전송하고, 유휴 기한을 4초로 설정한 별도 기동에서 만료 후 조회와 제출이 모두 거부되는지 확인한다.

독립·이미지 빌드의 정적 파일 SHA-256도 대조한다. 마지막으로 두 빌드의 HTML·JS·CSS, 브라우저 요청 URL·콘솔·Web Storage, Compose 로그에서 생성한 민감값을 검사한다. 성공하면 `HTTPS, PostgreSQL, migrations and sensitive data checks passed`를 출력한다. 정상·오류 종료 시 해당 시험 프로젝트의 컨테이너·볼륨·이미지와 임시 실행 파일을 정리한다. 실제 운영 DB에 연결하지 않는다.

### 호스트 이력과 2026-12-12 검증 기록

- 0.1.0 후보 `5dc4cb0e4e785c95c61594a829dbb972bd8a79f0`에서 두 탭의 로그아웃, DB 중단과 본문 상한 처리가 미흡했다. 당시 bubblewrap 검사는 다른 worktree의 Git 객체와 입력 아카이브를 가리지 못했다. 해당 후보의 npm 잠금 SHA-256은 `95acc3fb96648dc28211497eddbe2c099bb68dcd65be4241013c97632dccf386`이다.
- 0.1.1 후보 `ae6030394225d22876604f3013fcb6789c7ca7a5`에서 세션 복구, 본문 크기, DB 연결 오류, 제한기 예외 시 실패 이력, 제목 길이와 복원 격리를 수정했다. Python 잠금과 여섯 항목의 버전, 스키마 및 호스트 API 경로는 유지했다. 당시 npm 잠금 SHA-256은 `94bf1c0737e7ecd53c5e0035aacf4da41ff7bd5872e1837b70d62462db05001e`이다.
- 0.1.2 후보 `c082b3de491ecc3dc6df1464f577ca01e42ce81c`에서 저장 후 검색과 포커스를 유지하고 응답 유실 시 계정별 결과를 재조회한다. PostgreSQL의 배포 역할과 웹 역할을 분리했다. 호스트 API, 스키마 버전과 의존성 버전은 그대로다. 배포 시 별도의 migration_password 파일과 migrate 작업이 필요하다. 당시 npm 잠금 SHA-256은 `5f67206920f87af8005ecb73e5c7569ad0a8b0d003eeb3d6f0f669c085792414`이다.
- 0.1.3에서 화면의 제목 공백 처리 규칙을 기존 서버와 일치시켰다. 이전 후보에서는 일부 제목의 저장 응답이 유실되면 목록에 있어도 없다고 표시했다. API와 DB 데이터, 의존성 버전은 그대로다.

Ubuntu 22.04.5 x86-64, CPython 3.13.18, build 1.6.1, Hatchling 1.33.0, Node 24.23.0, npm 11.21.3, TypeScript 6.0.3, React 19.3.1, Chrome 158.0.8127.107에서 0.1.3 구현 커밋을 복원했다. 원본·네트워크를 가린 재설치와 타입·사용자 이벤트 10건·번들·파일 SQLite 검사를 통과했다. Docker Engine 29.10.1, Compose 5.8.1, PostgreSQL 17.12에서 DB UID 70, 배포 작업과 앱 UID 10001을 확인했다. 브라우저가 동일 출처에서 받은 CSRF 응답 29건과 위 HTTPS·복구·민감값 검사를 통과했다. 다른 OS·CPU·브라우저와 다중 워커 운영은 검증하지 않았다.

### 0.2.0 검증 기록 · 2026-12-13

0.1.3과 같은 OS·도구·브라우저에서 두 고정본을 별도 디렉터리에 복원했다. HTTP 경로와 본문, 스키마 1·2, 세션 형식과 기본 정책은 유지했다. 0.1.3의 시험 프로젝트 이름 접두사만 격리용으로 바꿨다.

- 각 버전에서 React 소스 18개 파일과 두 wheel의 소스 5개 파일을 고정 커밋과 대조했다. 설치된 Python 파일도 일치했다. npm 잠금의 외부 항목 144개에 공개 Registry URL과 SHA-512가 있으며 이 환경에 설치한 92개 버전이 잠금과 일치했다.
- 인증 단독 소스 복사와 wheel에서 각각 0.1.0 기본 설치와 1.0.0 SQLite 명시 설치는 가입·로그인·조회·로그아웃·재조회에 202·200·200·204·401을 반환했다. 1.0.0 기본 설치에서는 두 드라이버가 모두 없고 [단독 검사](../../components/services/authentication/tests/installation.py)가 설치 안내를 확인했다. Form 0.1.0의 세 로컬 기준본은 각각 기록한 tarball 해시와 일치했다.
- 원본과 네트워크를 차단한 재설치, 타입·번들·SQLite 검사와 Docker 시험을 통과했다. 사용자 이벤트는 이전 10건, 현재 14건이다. Chrome에서 동일 출처 CSRF 응답을 0.1.3은 29건, 0.2.0은 기본 41건과 맞춤 39건 확인했다. 두 정책 모두 DB 중단 시 503, 복구 후 200이었다.
- 최초 0.2.0 후보 `8e57bbc1b7e4edfe581bb57f43e70c83eeca2a8f`의 추가 전환 시험에서는 0.1.3으로 스키마 1에 계정과 책을 만들고 같은 DB에 0.2.0의 마이그레이션을 적용했다. SQLite는 이전 쿠키로 조회·로그아웃한 뒤 재사용이 거부됐다. PostgreSQL은 일회용 볼륨을 유지하고 앱과 migrate 이미지를 함께 교체했다. 인덱스 충돌로 롤백한 후 재시도해 기존 계정별 목록·세션과 로그인 제한을 확인했다. 자동 Compose 시험은 버전마다 새 볼륨에서 스키마 전환을 검증한다.
- 최초 후보에서는 카드의 페이지 이동 버튼이 비활성화될 때 포커스가 사라졌고 저장 중 보기를 바꾸면 제출 당시의 화면에 맞춰 안내했다. 0.2.0 고정본에서 두 동작을 수정했다. 서버와 반입 버전, 잠금은 최초 후보와 같다. 기본 표는 DataTable이 직접 렌더링하며 0.1.3과 0.2.0 모두 Chrome에서 마지막 페이지로 이동할 때 포커스가 문서 본문으로 돌아가는 한계가 있다.
- 두 버전의 non-root 이미지 빌드에서 pip가 쓰기 불가능한 캐시를 비활성화했다. 파일 연결 실패 직후 루프를 종료할 때 기존 aiosqlite 스레드에서 발생할 수 있는 종료 경합은 이번 Web 시험에서 관찰하지 못했다. 다른 OS·CPU·브라우저, 화면 읽기 프로그램의 음성 출력과 다중 워커 운영은 검증하지 않았다.

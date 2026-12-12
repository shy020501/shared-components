# 책갈피 · 독립 HTTPS 소비자 0.1.3

한 출처에서 읽을 책을 저장하고 검색하는 예제다. [선택 목록](components.txt)의 6개 항목은 모두 0.1.0이다. [서버](server.py)는 [Database](../../components/core/database/README.md)의 세션 팩토리를 [Authentication](../../components/services/authentication/README.md)에 전달한다. [화면](App.tsx)은 App Layout, Form System, Data Table, Feedback의 공개 진입점만 사용한다. 가입 후 직접 로그인하고 책 제목을 추가한다. 검색은 서버가 돌려준 내 목록 안에서 수행한다. 저장에 성공하면 제목을 비우고 그 입력칸으로 포커스를 돌린다. 검색어는 유지되므로 새 책이 보이지 않으면 검색어를 지운다. 중복된 제목을 제출하면 기존 입력과 오류가 함께 남는다.

## 요청과 수명

- 브라우저가 동일 출처에서 `GET /auth/csrf`를 호출한다. 비브라우저 시험은 이 GET에도 정확한 HTTPS Origin을 명시한다. 비밀번호는 가입·로그인 JSON 본문으로만 보낸다. 로그인 후 새 CSRF 값을 받아 메모리에서만 사용한다. 세션은 Secure, HttpOnly, SameSite=Strict인 `__Host-session` 쿠키로 전달한다.
- `GET /api/books`는 인증된 계정의 이메일과 해당 계정이 소유한 책의 id·title을 최신 등록 순으로 반환한다. `POST /api/books`는 Origin과 현재 X-CSRF-Token을 검증한다. JSON에 title 문자열만 허용하며 양끝의 유니코드 `White_Space` 문자를 뺀 코드 포인트 1~100개다. 검증과 전송, 저장 결과 재조회에는 같은 제목을 사용한다. 예를 들어 양끝의 U+0085는 제거하고 U+FEFF와 제목 내부의 공백은 보존한다. 브라우저는 초과 입력을 잘라내지 않고 오류를 표시한다. 소유자는 서버에서 정한다. 성공은 201, 계정 내 중복은 409, 추가 필드나 잘못된 제목은 422다.
- 저장 응답이 끊기거나 5xx·409를 받으면 목록을 다시 조회한다. 같은 계정의 목록에 제출한 제목이 있는지 확인하며 쓰기를 자동으로 반복하지 않는다. 재조회가 실패하거나 아직 제목이 없다면 **저장 결과 확인**으로 다시 조회한다. 그동안 수정한 입력은 유지된다. 계정이 바뀌면 기존 목록을 닫고 현재 계정을 확인한다.
- 미인증 조회는 401, CSRF 검증 실패는 403이다. 보호 요청에서 401·403을 받으면 화면에서 목록을 제거한다. 로그인 제한은 429, DB 연결 거부와 SQLAlchemy 장애는 503으로 처리한다. ASGI가 JSON 해석 전에 본문을 수신하고 32KiB 초과 시 413을 반환한다. Content-Length가 없어도 같은 상한을 적용한다. 기본 세션 기한은 절대 8시간, 유휴 30분이다. 로그아웃은 서버 세션을 폐기하고 쿠키를 지운다.
- 두 탭은 세션 쿠키를 공유한다. 로그인 성공 시 자격 증명 폼을 닫고, 목록 조회나 로그아웃 실패 시 기존 목록을 가린 채 세션을 다시 확인한다. 활성 계정이라면 표시된 이메일을 확인하고 **다시 불러오기** 또는 **현재 계정 로그아웃**을 선택한다. 이전 계정의 입력을 새 계정으로 재전송하지 않는다. 로그인 상태를 확인할 수 없다는 메시지가 나오면 로그아웃 완료로 간주하지 말고 연결 복구 후 다시 확인한다.
- [실행 진입점](runtime.py)은 DB_HOST, DB_NAME, DB_USER, DB_PASSWORD_FILE, WEB_CONFIG, WEB_STATIC, SCHEMA_VERSION, IDLE_SECONDS를 읽는다. WEB_CONFIG에는 cert.pem, key.pem, 외부 포트를 포함한 origin 파일을 둔다. [Compose](compose.yaml)가 읽기 전용으로 전달한다. 관리자 비밀번호는 DB만 받는다. [초기화](init.sql)에서 별도로 만든 DB 소유자 migrator의 비밀번호는 DB와 일회성 migrate 작업만 받는다. DB가 준비되면 배포당 한 번 migrate를 실행한다. 스키마와 권한을 한 트랜잭션에서 적용하고 성공한 뒤에만 web을 기동한다. 앱은 reader로 연결해 스키마 버전을 조회하고 목표와 다르면 중지한다. reader는 인증·로그인 제한·책 저장에 필요한 데이터 접근과 시퀀스 사용만 허용된다. DB에는 호스트 포트를 열지 않는다.
- 한 프로세스와 이벤트 루프에서 로그인 시도를 직렬화하고 제한 이력을 DB에 저장한다. 배포 전에는 다중 워커용 원자적 제한기, 가입·세션 발급 빈도 제한, 만료 세션 정리, 인증서 관리, 백업과 관측 정책을 별도로 준비한다. 같은 호스트의 HTTPS 포트들은 쿠키를 공유하므로 신뢰하는 서비스만 함께 둔다. 이 예제는 소규모 목록과 임시 데이터용이다.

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

[verify.tsx](verify.tsx)는 네트워크를 가린 Chromium에서 요청 대역으로 중복 오류와 세션 거부를 확인한다. [verify.py](verify.py)는 같은 소비자의 정적 파일을 제공하는 실제 FastAPI 앱에 HTTPX ASGI 요청을 보내고 임시 파일 SQLite에서 두 계정, CSRF, 마이그레이션, 재기동, 로그인 제한과 폐기된 세션을 검사한다. [requirements.txt](requirements.txt)는 이 조합의 호스트 의존성 입력이다. 아래 독립 빌드는 별도의 해시 잠금을 쓴다.

## 독립 빌드와 0.1.3 복원

[공통 복원 절차](../../docs/usage/INTEGRATION_GUIDE.md#4-과거-버전-재현)를 따른다. 이력과 잠금을 포함하는 구현 커밋은 `1f611e1670e372a6603e59fa29a763134b20e713`이다. [반입 도구](prepare.py)는 `shy020501/shared-components`의 `654601718cc21c2ebbabbd7837635196100a76f4`에서 React 각 항목의 src 트리를 확인하고 copies 아래로 가져온다. 두 Python 항목은 wheel로 빌드한다. 로컬 패치는 없다. PostgreSQL 드라이버와 HTTPS 서버를 포함한 [Python 잠금](requirements.lock)은 CPython 3.13 Linux x86-64 wheel용이다. [npm 잠금](package-lock.json)은 React 한 쌍, React Hook Form 및 빌드·검사 도구를 고정한다.

저장소 루트에서 아래 전체 블록을 실행한다. 현재 호스트를 검사하려면 revision을 `$(git rev-parse HEAD)`로 바꾸고 그 버전의 체크섬을 사용한다. 준비에는 PyPI, npm 공개 Registry, Docker 기본 이미지 공급원, OpenSSL 및 Docker Engine과 Compose 권한이 필요하다. 준비 후에는 시스템 라이브러리, 런타임, 캐시와 반입한 호스트만 노출한다. 아래 bubblewrap 명령은 Ubuntu x86-64의 표준 라이브러리 배치와 Node 설치 경로의 bin에 있는 npm을 전제로 한다. Git 객체 저장소, 원본 checkout, 입력 사본과 host.tar가 보이면 재설치 전에 중단한다.

```sh
(
  set -eu
  repo=$PWD
  revision=1f611e1670e372a6603e59fa29a763134b20e713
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
0779fecffa2416c2231d440774f71389e56e247352818233858b1108a643fdff  package-lock.json
43a0f964d6b2544ffac950c8d7263de56c5f6ce624f94e863a84d0b04349fd4b  requirements.lock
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

빌드 실패나 체크섬 불일치가 있으면 반입을 중지한다. 이전 빌드를 배포할 때는 해당 버전의 입력, 소비자 패치와 잠금을 함께 복원한다. 0.1.0부터 0.1.2까지는 이전 검토 후보이며 운영에 배포하지 않는다. 이 예제는 새 전용 볼륨을 초기화한다. 구버전의 reader 소유 볼륨에서는 초기화 SQL이 재실행되지 않는다. 기존 DB를 전환하려면 먼저 별도 복제본에서 관리자가 새 역할을 만들고 DB와 객체 소유권을 migrator로 옮긴 뒤 reader의 권한을 다시 제한해야 한다. 구버전 볼륨의 자동 전환은 지원하지 않는다. 후속 버전에서는 기존 DB의 별도 백업을 확보하고 복제본에서 업그레이드와 세션 폐기 상태를 확인한다. 스키마 2는 조회 인덱스만 추가한다. 앱을 되돌릴 때도 버전 2를 유지하며 낮은 스키마 버전 지정은 거부한다. 이전 백업에서 폐기했던 세션을 되살리지 않는다.

## 실제 HTTPS 및 장애 복구 시험

[compose.mjs](compose.mjs)는 매번 임의 프로젝트 이름과 전용 이미지·네트워크·볼륨, 임시 인증서, 비밀번호, 루프백 동적 포트를 사용한다. [Dockerfile](Dockerfile)은 non-root로 타입 검사, [사용자 이벤트](App.test.tsx), 번들링과 wheel 설치를 수행한다. 두 빌드 단계 모두 [원본 부재 검사](isolation.sh)를 거친다. 네트워크를 끈 별도 단계에서 설치한 두 wheel과 실제 정적 번들로 verify.py를 실행해야 최종 이미지가 생성된다. 최종 웹 이미지에는 Python 환경, 서버와 정적 결과물만 추가한다. 비밀은 빌드 컨텍스트 밖의 비공개 임시 디렉터리에서 생성한다. 브라우저에는 해당 인증서의 공개 키만 예외로 허용한다.

[브라우저 시험](https.mjs)은 가입, 잘못된 로그인과 재시도, 키보드 입력, 저장, 중복 오류, 검색, 새로고침, 별도 계정의 빈 목록을 검사한다. 저장 중 검색어와 키보드 포커스를 검사한다. U+0085로 감싼 제목을 입력해 PostgreSQL에서 커밋한 뒤 브라우저가 받은 201 응답을 앱에 전달하기 직전에 끊고 POST 한 번과 재조회로 해당 행이 하나만 보이는지 확인한다. reader로 테이블·인덱스 생성이 거부되고 웹 컨테이너에 관리자·배포 비밀번호 파일이 없는지 확인한다. 준비 확인을 마친 DB에 스키마 1을 생성한 뒤 컨테이너를 교체한다. 유효한 출처 설정을 그대로 둔 채 인덱스 충돌을 유도한다. 배포 작업이 종료 코드 78로 실패하고 버전 1로 롤백됐는지 확인한다. 앱도 스키마 불일치로 종료 코드 78을 반환하는지 확인한 뒤 충돌을 제거해 재시도한다. 기존 계정과 세션별 목록을 다시 대조한다. DB를 중지해 인증·목록의 503을 확인하고 재기동 후 200을 확인한다. 로그인 직후 첫 목록 조회에만 503을 주입해 자격 증명 폼이 사라지고 목록을 다시 불러올 수 있는지 검사한다. 같은 브라우저 두 탭에서 계정을 바꿔 이전 탭의 로그아웃 거부와 명시적 재시도를 검사한다. 로그아웃 후 예전 쿠키를 재전송하고, 유휴 기한을 4초로 설정한 별도 기동에서 만료 후 조회와 제출이 모두 거부되는지 확인한다.

마지막으로 독립·이미지 빌드의 HTML·JS·CSS, 브라우저 요청 URL·콘솔·Web Storage, Compose 로그에서 생성한 민감값을 검사한다. 성공하면 `HTTPS, PostgreSQL, migrations and sensitive data checks passed`를 출력한다. 정상·오류 종료 시 해당 시험 프로젝트의 컨테이너·볼륨·이미지와 임시 실행 파일을 정리한다. 실제 운영 DB에 연결하지 않는다.

### 호스트 이력과 2026-12-12 검증 기록

- 0.1.0 후보 `5dc4cb0e4e785c95c61594a829dbb972bd8a79f0`에서 두 탭의 로그아웃, DB 중단과 본문 상한 처리가 미흡했다. 당시 bubblewrap 검사는 다른 worktree의 Git 객체와 입력 아카이브를 가리지 못했다. 해당 후보의 npm 잠금 SHA-256은 `95acc3fb96648dc28211497eddbe2c099bb68dcd65be4241013c97632dccf386`이다.
- 0.1.1 후보 `ae6030394225d22876604f3013fcb6789c7ca7a5`에서 세션 복구, 본문 크기, DB 연결 오류, 제한기 예외 시 실패 이력, 제목 길이와 복원 격리를 수정했다. Python 잠금과 여섯 항목의 버전, 스키마 및 호스트 API 경로는 유지했다. 당시 npm 잠금 SHA-256은 `94bf1c0737e7ecd53c5e0035aacf4da41ff7bd5872e1837b70d62462db05001e`이다.
- 0.1.2 후보 `c082b3de491ecc3dc6df1464f577ca01e42ce81c`에서 저장 후 검색과 포커스를 유지하고 응답 유실 시 계정별 결과를 재조회한다. PostgreSQL의 배포 역할과 웹 역할을 분리했다. 호스트 API, 스키마 버전과 의존성 버전은 그대로다. 배포 시 별도의 migration_password 파일과 migrate 작업이 필요하다. 당시 npm 잠금 SHA-256은 `5f67206920f87af8005ecb73e5c7569ad0a8b0d003eeb3d6f0f669c085792414`이다.
- 0.1.3에서 화면의 제목 공백 처리 규칙을 기존 서버와 일치시켰다. 이전 후보에서는 일부 제목의 저장 응답이 유실되면 목록에 있어도 없다고 표시했다. API와 DB 데이터, 의존성 버전은 그대로다.

Ubuntu 22.04.5 x86-64, CPython 3.13.18, build 1.6.1, Hatchling 1.33.0, Node 24.23.0, npm 11.21.3, TypeScript 6.0.3, React 19.3.1, Chrome 158.0.8127.107에서 0.1.3 구현 커밋을 복원했다. 원본·네트워크를 가린 재설치와 타입·사용자 이벤트 10건·번들·파일 SQLite 검사를 통과했다. Docker Engine 29.10.1, Compose 5.8.1, PostgreSQL 17.12에서 DB UID 70, 배포 작업과 앱 UID 10001을 확인했다. 브라우저가 동일 출처에서 받은 CSRF 응답 29건과 위 HTTPS·복구·민감값 검사를 통과했다. 다른 OS·CPU·브라우저와 다중 워커 운영은 검증하지 않았다.

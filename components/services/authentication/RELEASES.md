# Authentication 배포 이력

## 1.0.0 · 2026-12-13

- `authentication`의 원본은 `shy020501/shared-components`의 `components/services/authentication`이며 배포 기준 커밋은 `b75b7df790e5f8030e4f98d5a44d656bb9c344a3`이다. Git 이력에 보존하는 로컬 기준본으로 외부 레지스트리에 발행하지 않았다.
- **설치 변경**으로 기본 런타임 의존성 11개 중 `aiosqlite>=0.22.1,<1`을 `[sqlite]`로 옮겼다. SQLite 소스 복사는 같은 드라이버를 호스트에 명시한다. PostgreSQL 드라이버는 호스트가 선택한다. 다른 Component 의존성은 없다. [이전 가이드](MIGRATION.md)에 오프라인 설치·잠금 갱신·0.1.0 롤백을 정리했다.
- Python 3.11 이상과 기존 호출, HTTP 오류, 계정·세션 스키마를 유지한다. [명세](component.yaml)의 create_auth와 Auth에서 로그인 제한 창(초), 식별자·IP별 실패 한도(회)를 키워드 전용으로 받는다. 기본 600초·5회·30회이며 [허용 범위](README.md#제한기-계약)를 벗어나면 구성 시 ValueError다. 주입한 제한기가 예약과 기록을 맡는다.
- 소스 복사 대상 `src/shared_authentication`의 Git tree ID는 `04b73291a3964063dce431ea8b6aab980e9a027e`다. 기준 파일 `shared_components_authentication-1.0.0-py3-none-any.whl`의 SHA-256은 `25f956739f7c77db84082325ae46d0e9eaf70c3eeae07d1449bfd9e3a6357b5f`다. Ubuntu 22.04 x86-64, CPython 3.13.18, build 1.6.1, Hatchling 1.33.0으로 두 번 재빌드해 일치했다. 런타임 잠금은 호스트가 관리한다.

### 검증과 복원

wheel과 소스 복사에서 각각 드라이버 없는 기본 예제와 명시 설치 후 기존 SQLite 예제, 1.0.0 테스트 53건(기존 42건 포함)과 0.1.0 원본 테스트 42건을 확인했다. SQLite(aiosqlite 0.22.1)와 SQLite 드라이버 없는 PostgreSQL 17.12(asyncpg 0.32.0)에서 Chromium 160.0.8195.19 동일 출처 HTTPS로 기본·맞춤 정책을 시험했다. 두 DB의 0.1.0 계정·세션으로 이전하고 비밀번호 변경 후 세션을 폐기해 롤백을 확인했다. 다른 Python·OS·브라우저 조합, 운영 DB나 분산 제한기 성능은 이 검증에 포함하지 않았다.

저장소 루트에서 실행한다. README가 wheel 메타데이터에 포함되므로 해당 커밋의 원본과 빌드 제약을 사용한다. 체크섬과 소스 트리 일치 후 [설치 절차](README.md#설치와-실행)에 따라 새 환경에 반입한다.

```sh
(
  set -eu
  rev=b75b7df790e5f8030e4f98d5a44d656bb9c344a3
  path=components/services/authentication
  restore=$(mktemp -d)
  umask 022
  mkdir "$restore/source"
  git archive "$rev:$path" > "$restore/source.tar"
  tar -xf "$restore/source.tar" -C "$restore/source"
  test "$(git rev-parse "$rev:$path/src/shared_authentication")" = 04b73291a3964063dce431ea8b6aab980e9a027e
  git show "$rev:requirements-dev.txt" > "$restore/constraints.txt"
  python3 -m venv "$restore/builder"
  "$restore/builder/bin/python" -m pip install -c "$restore/constraints.txt" build hatchling
  "$restore/builder/bin/python" -m build --wheel --no-isolation --outdir "$restore" "$restore/source"
  cd "$restore"
  printf '%s  %s\n' 25f956739f7c77db84082325ae46d0e9eaf70c3eeae07d1449bfd9e3a6357b5f \
    shared_components_authentication-1.0.0-py3-none-any.whl | sha256sum -c -
  printf '%s\n' "$restore"
)
```

### 오프라인용 소스 배포본

위 배포 기준 커밋은 wheel과 소스 복사본을 복원할 때 사용한다. 1.0.0 이력을 처음 기록한 커밋은 `50eb24ef13cac05af8a16ecb3d83453690c76d1c`다. 두 커밋에서 만든 sdist에는 RELEASES.md가 빠져 있다. 오프라인 이전에는 이 보완 내역이 포함된 1.0.0 사본에서 sdist를 만든다. 해당 사본의 커밋과 압축 파일 해시를 함께 보관한다.

sdist에 RELEASES.md를 포함해 README 두 곳과 MIGRATION 한 곳에서 배포 이력으로 연결되도록 했다. 압축을 푼 문서 4개의 상대 링크 24건을 확인했다. 이 사본과 sdist에서 각각 재빌드한 wheel의 SHA-256 및 `src/shared_authentication`의 파일 내용은 위 배포 기준과 일치했다.

다음 검사는 이 보완을 반영한 Component 디렉터리에서 위와 같은 빌드 환경으로 실행한다.

```sh
(
  set -eu
  out=$(mktemp -d)
  umask 022
  python -m build --sdist --no-isolation --outdir "$out" .
  archive="$out/shared_components_authentication-1.0.0.tar.gz"
  sha256sum "$archive"
  tar -xf "$archive" -C "$out"
  source="$out/shared_components_authentication-1.0.0"
  for doc in README.md MIGRATION.md RELEASES.md SECURITY.md; do
    cmp "$doc" "$source/$doc"
  done
  python -m build --wheel --no-isolation --outdir "$out" "$source"
  cd "$out"
  printf '%s  %s\n' 25f956739f7c77db84082325ae46d0e9eaf70c3eeae07d1449bfd9e3a6357b5f \
    shared_components_authentication-1.0.0-py3-none-any.whl | sha256sum -c -
)
```

## 0.1.0 · 2026-12-12

- ID는 `authentication`이고 출처는 `shy020501/shared-components`의 `components/services/authentication`이다. 배포 기준 커밋은 `fc50364baceace112ea48d28fab7ef515bd21a0f`다. Git 이력으로 보존하는 로컬 기준본이며 외부 레지스트리에 발행하지 않았다.
- 소스 복사 대상은 `src/shared_authentication` 전체이며 Git tree ID는 `0f04f93c354c2487e0e580630fcc747c43723c76`다.
- 기준 파일은 `shared_components_authentication-0.1.0-py3-none-any.whl`이고 SHA-256은 `df444c7aac837583b7f00b9a63ce244ea5839faf9d70bc7e9e773232ae7193d5`다. Ubuntu 22.04 x86-64, CPython 3.13.18, build 1.6.1, Hatchling 1.33.0에서 기준 커밋의 루트 requirements-dev.txt로 두 번 빌드해 동일성을 확인했다. 런타임 잠금은 호스트가 별도로 보존한다.
- 최초 API는 create_auth, Auth, User, Limiter, Attempt와 metadata다. 유휴 1800초·절대 28800초를 기본으로 한다. 로그인 제한·인증 실패·검증 오류·장애의 HTTP 계약과 관리 함수는 [README](README.md), 직접 의존성과 시그니처는 [명세](component.yaml)에 있다. 다른 Component 의존성은 없다. [FastAPI 보안 수정](SECURITY.md)에 따라 Python 3.11 이상을 지원한다.

### 검토 후보와의 차이

- 최초 미배포 후보 `5717713fafba71876b8815cf208c7425ad252eda`의 wheel SHA-256은 `08c2a44594f9e8913d9883c302a2b8ba0e7493de35cb43fdddb1bc7e2eb2780e`다. 이전 후보와 파일명이 같으므로 출처와 체크섬으로 구분한다.
- GET /auth/csrf에 동일 출처 증거를 요구한다. 거부 시 쿠키를 설정하지 않는다. 비브라우저 클라이언트는 Origin을 명시한다. 취소된 해시 작업도 실제 완료 시점까지 동시 실행 수에 포함한다.
- 로그인 재해시와 비밀번호 변경을 구분하는 auth_accounts.credential_version 열을 추가했다. 이전 후보로 생성한 테이블은 [이전 절차](README.md#최초-검토-후보에서-이전)를 적용한다. 소스 배포본에서 테스트 의존성 파일을 제외했다.
- 미배포 중간 후보 `15cf6bba5b5cf0ecd3486912e5bed4734103bd72`의 wheel SHA-256은 `fb39d28ec4ced4d2a7b3b2d908a19314fc5d96d49013ca3fe515a356fe27ce92`다.
- 가입 INSERT의 중첩 트랜잭션을 제거해 SQLite 커밋 전 장애 시 계정 생성을 롤백한다. 이메일은 로컬 파트의 ASCII 대문자만 소문자로 변환하며 도메인은 IDNA ASCII 형태로 보존한다. 후보 `5717713`과 `15cf6bb`는 저장값에서 원문을 역산할 수 없어 이전 시 독립적인 주소 확인이 필요하다.
- 미배포 후보 `05f01f49d66133d139b206efc83504d954f3ccae`의 wheel SHA-256은 `41154983b3f40292fed2ca72559977d52c9fdcb8094401e3ba4005f3020b2f49`다. 이번 기준본은 로컬 파트의 ASCII 소문자화 후 NFC를 다시 적용해 공개 이메일을 재입력해도 계정과 로그인 제한 키가 유지된다. 기존 후보의 주소와 제한 기록은 [이전 절차](README.md#최초-검토-후보에서-이전)에 따라 충돌을 확인하고 이행한다.

### 복원 및 롤백

저장소 루트에서 다음과 같이 복원한다. 해시가 일치할 때만 [설치 및 검증 절차](README.md)에 따라 새 환경에 반입한다. README도 wheel 메타데이터에 포함되므로 기준 커밋을 사용한다.

```sh
set -e
rev=fc50364baceace112ea48d28fab7ef515bd21a0f
path=components/services/authentication
restore=$(mktemp -d)
mkdir "$restore/source"
git archive "$rev:$path" | tar -xf - -C "$restore/source"
test "$(git rev-parse "$rev:$path/src/shared_authentication")" = 0f04f93c354c2487e0e580630fcc747c43723c76
git show "$rev:requirements-dev.txt" > "$restore/constraints.txt"
python3 -m venv "$restore/builder"
"$restore/builder/bin/python" -m pip install -c "$restore/constraints.txt" build hatchling
"$restore/builder/bin/python" -m build --wheel --no-isolation --outdir "$restore" "$restore/source"
(
  cd "$restore"
  printf '%s  %s\n' df444c7aac837583b7f00b9a63ce244ea5839faf9d70bc7e9e773232ae7193d5 \
    shared_components_authentication-0.1.0-py3-none-any.whl | sha256sum -c -
)
```

최초 도입 전 DB 백업을 확보하고 호스트 마이그레이션으로 계정·세션 테이블을 추가한다. 이전 버전이 없는 최초 도입을 취소할 때는 라우터를 내리고 모든 세션을 폐기한 뒤 호스트의 이전 코드와 잠금을 복원한다. 계정 데이터는 보존한다. 이후 버전에서 돌아올 때도 스키마 호환성을 먼저 확인하고 폐기된 세션이나 변경 전 비밀번호가 복원되지 않도록 한다. 소스 방식은 위 아카이브에서 복사하고 호스트 패치를 다시 검증한다.

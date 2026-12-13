# Database Manager 배포 이력

## database 0.2.0 · 2026-12-13

- 원본은 `shy020501/shared-components`의 `components/core/database`, 배포 기준 커밋은 `70a955f5ffdb6fde4e1fc74810894e63125e9a66`이다. 외부에 발행하지 않은 로컬 기준본으로 Git에 소스와 빌드 제약을 보존한다.
- 소스 복사 대상은 `src/shared_database`의 `__init__.py`, `py.typed`이며 이 디렉터리의 Git tree ID는 `6ed735234f5b32756ee052c0f812450b5c5c26cc`다.
- `shared_components_database-0.2.0-py3-none-any.whl`의 SHA-256은 `c214ef56a9d1d77316cceed81d48c5ce5ec7b178caca29eaf0654aa6a3a93f1e`다. Ubuntu 22.04.5 x86-64, CPython 3.13.18, build 1.6.1, Hatchling 1.33.0에서 두 번 빌드해 일치했다. 빌드 제약은 기준 커밋의 `requirements-dev.txt`다. 호스트는 wheel과 런타임 잠금을 함께 보관한다.

파일 SQLite와 PostgreSQL에서 [연결 풀 설정](README.md#연결-풀-설정)을 키워드로 받는다. `pool_size`, `max_overflow`, `pool_timeout`, `pool_recycle`, `pool_pre_ping`을 선택하거나 `pooling=False`로 재사용을 끈다. 메모리 SQLite는 단일 연결과 1초 대기를 유지한다. 잘못된 값과 조합은 생성 시 ValueError다. 기존 `Database(url)` 호출·기본값·오류와 Python 3.10 이상 지원, 직접 의존성, 선택 설치 및 스키마는 그대로다. 호스트의 버전과 해시를 갱신한다. [기본 예제](examples/basic.py)는 메모리 SQLite만 사용한다. [파일 풀 예제](examples/file_pool.py)는 쓰기 가능한 임시 디렉터리에서 따로 실행한다.

첫 검토용 후보 `04a6985aeb4c40606a81ca26a8c63be727dcfe52`의 wheel SHA-256은 `2b324751848ab778066134867791fd8c214ecc4e235fd8b4a13c6993c1ea9e0c`였다. 기본 예제에서 파일 검사를 분리하면서 wheel에 포함된 README도 바뀌었다. 런타임 소스 트리는 같다. 복원할 때는 위 배포 기준본을 사용한다.

[검증 절차](README.md#검증과-업데이트)에 따라 두 반입 방식에서 각 109개 시험과 기존 0.1.0의 57개 시험 및 예제를 실행했다. 두 방식 모두 읽기 전용 파일 시스템에서 기본 예제의 출력 `42`를 확인했다. SQLAlchemy 2.0.59, greenlet 3.5.6, Alembic 1.20.1에서 SQLite 3.54.1 + aiosqlite 0.22.1과 PostgreSQL 17.12 + asyncpg 0.32.0을 각각 확인했다. 두 연결 동시 대여와 세 번째 요청의 시간 초과, 교체·단절·반환·종료, 취소와 마이그레이션을 검증했다. SQLite 통합 검사는 SQLAlchemy 2.0.38, greenlet 3.1.0, aiosqlite 0.20.0, Alembic 1.14.0에서도 통과했다. 운영 부하 한도, 다른 OS·Python 버전이나 모든 의존성 조합은 시험하지 않았다.

### 0.2.0 복원과 롤백

저장소 루트에서 CPython 3.13.18로 실행한다. 소스 트리나 wheel 해시가 다르면 설치를 멈추고 출처와 빌드 환경을 확인한다.

```sh
(
  set -eu
  revision=70a955f5ffdb6fde4e1fc74810894e63125e9a66
  component=components/core/database
  test "$(git rev-parse "$revision:$component/src/shared_database")" = 6ed735234f5b32756ee052c0f812450b5c5c26cc
  restore=$(mktemp -d)
  umask 022
  git archive "$revision:$component" > "$restore/source.tar"
  git show "$revision:requirements-dev.txt" > "$restore/constraints.txt"
  cd "$restore"
  mkdir source
  tar -xf source.tar -C source
  python3.13 -m venv buildenv
  buildenv/bin/python -m pip install -c constraints.txt build hatchling
  buildenv/bin/python -m build --wheel --no-isolation -o . source
  printf '%s  %s\n' c214ef56a9d1d77316cceed81d48c5ce5ec7b178caca29eaf0654aa6a3a93f1e \
    shared_components_database-0.2.0-py3-none-any.whl | sha256sum -c -
  printf '%s\n' "$restore"
)
```

복원한 wheel 또는 `source/src/shared_database` 두 파일과 호스트의 잠금 파일로 새 환경을 구성한다. 0.1.0으로 롤백하려면 요청을 중단하고 세션과 풀을 닫은 뒤 새 키워드를 제거하고 아래 [이전 버전 복원 절차](#복원과-롤백)를 따른다. 호스트가 관리하는 DB 스키마의 호환성을 따로 확인한다.

## database 0.1.0 · 2026-12-12

- 원본은 `shy020501/shared-components`의 `components/core/database`, 배포 기준 커밋은 `bc90029bf7aa5dfd1d0c471433caec28871b5aad`이다. 로컬 기준본이며 외부에 발행하지 않았다. Git에 소스와 빌드 제약을 보존한다.
- 소스 복사 대상은 `src/shared_database`의 `__init__.py`, `py.typed`다. 이 디렉터리의 Git tree ID는 `a01d75b625dab64678d5eb4b068899419f870e02`이다.
- wheel은 `shared_components_database-0.1.0-py3-none-any.whl`, SHA-256은 `20ee57d08829069b5314dd7a69c02458c8226f29f810a598c7eb6fba0ea4079b`다. Ubuntu 22.04 x86-64, CPython 3.10.12, build 1.6.1, Hatchling 1.33.0으로 빌드했다. 빌드 제약은 기준 커밋 루트의 `requirements-dev.txt`에 있다. 호스트는 검증한 wheel과 런타임 잠금 파일을 함께 보관한다.

최초 공개 계약은 [Database](README.md#공개-계약과-수명)의 엔진, 독립 세션 팩토리, 자동 커밋·롤백 및 풀 정리다. 커밋 후 필드 만료와 종료한 세션 재사용을 끈다. 미지원 URL은 ValueError, 드라이버 누락은 ModuleNotFoundError이며 DB 오류를 전파한다. Python 3.10 이상과 [명세](component.yaml)의 SQLAlchemy 2.0 및 greenlet 3을 사용한다. 드라이버와 Alembic은 선택 설치하며 다른 Component 의존성은 없다. 이전 배포본이나 필수 데이터 마이그레이션은 없다.

본문 취소는 롤백하지만 커밋 중 취소는 결과 확인이 필요하다. 메모리 SQLite의 연결 대여 한도는 1개이고 대기 제한은 1초다. 사용한 연결이 무효화되면 이전 커밋과 스키마가 사라질 수 있어 같은 인스턴스의 재연결을 InvalidRequestError로 차단한다. 새 Database로 재초기화한다. 정상 종료 후에는 다시 연결할 수 있다. 보존이 필요한 데이터는 파일 SQLite 또는 PostgreSQL에 둔다.

[SQLite 주소](README.md#sqlite-주소와-파일-생성)의 일반 파일과 URI를 구분한다. URI 모드에서는 인코딩된 경로, 경로에 포함된 쿼리·프래그먼트·NUL, 별도 VFS와 모호한 옵션을 연결 전 ValueError로 거부한다. 일반 파일 모드의 `file::memory:`는 디스크 파일이다. 기존 호스트가 URI 별칭을 사용한다면 검증한 표준 주소로 변경하고 저장 위치를 확인한다.

배포 검사에서 소스 복사 목록과 직접 빌드한 wheel, sdist를 거쳐 빌드한 wheel의 런타임 파일이 모두 위 두 파일로 한정되는지 확인했다. 임시 DB·설정·캐시 파일과 테스트 요구는 배포물에 포함하지 않는다.

[검증 절차](README.md#검증과-업데이트)에 따라 CPython 3.10.12, SQLAlchemy 2.0.59, greenlet 3.5.6, Alembic 1.20.1에서 SQLite 3.37.2 + aiosqlite 0.22.1과 PostgreSQL 17.12 + asyncpg 0.32.0을 별도로 확인했다. SQLite는 SQLAlchemy 2.0.38, greenlet 3.1.0, aiosqlite 0.20.0, Alembic 1.14.0 조합도 확인했다. Linux amd64 소비자 이미지에서는 CPython 3.13.18과 SQLite 기본 예제를 실행했다. 다른 OS·아키텍처와 모든 허용 버전 조합을 검증하지는 않았다.

### 복원과 롤백

저장소 루트에서 아래 명령으로 별도 환경에 복원한다. 해시가 다르면 설치를 중지하고 소스와 빌드 도구를 대조한다.

```sh
set -e
revision=bc90029bf7aa5dfd1d0c471433caec28871b5aad
test "$(git rev-parse "$revision:components/core/database/src/shared_database")" = a01d75b625dab64678d5eb4b068899419f870e02
restore=$(mktemp -d)
mkdir "$restore/source"
git archive "$revision:components/core/database" | tar -xf - -C "$restore/source"
git show "$revision:requirements-dev.txt" > "$restore/constraints.txt"
(
  cd "$restore"
  python3 -m venv buildenv
  buildenv/bin/python -m pip install -c constraints.txt build hatchling
  buildenv/bin/python -m build --wheel --no-isolation -o . source
  printf '%s  %s\n' 20ee57d08829069b5314dd7a69c02458c8226f29f810a598c7eb6fba0ea4079b \
    shared_components_database-0.1.0-py3-none-any.whl | sha256sum -c -
)
```

이 버전으로 돌아갈 때는 요청을 중단하고 세션과 풀을 닫는다. 새 환경에 위 wheel 또는 `$restore/source/src/shared_database`를 반입하고 호스트가 보관한 잠금 파일로 선택 드라이버까지 복원한다. 소스 복사본의 로컬 패치는 따로 관리한다. DB 스키마는 패키지와 독립적이다. 호스트 리비전 호환성을 확인하고 필요하면 검증한 백업을 복구한 뒤 예제와 호스트 시험을 통과한 환경으로 전환한다.

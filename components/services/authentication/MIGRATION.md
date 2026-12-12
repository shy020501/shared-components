# Authentication 0.1.0에서 1.0.0으로 이전

**SQLite 호스트는 드라이버를 명시한다.** Python 3.11 이상, FastAPI와 SQLAlchemy 비동기 세션 팩토리, 주입한 Limiter와 기존 호출은 그대로 사용한다. 0.1.0은 기본 설치에서 `aiosqlite>=0.22.1,<1`을 가져왔다. 1.0.0은 같은 범위를 `[sqlite]`로 제공한다. PostgreSQL은 두 버전 모두 호스트가 비동기 드라이버를 선택한다.

## 교체 전

1. [배포 이력](RELEASES.md)에서 각 기준 커밋의 wheel SHA-256 또는 소스 트리를 대조한다. 기존 호스트 코드·설정·잠금과 wheel 묶음 또는 소스 원본·패치를 따로 보존한다. 계정, 세션과 공유 제한기 상태를 보호된 위치에 백업한다.
2. 이 변경에 DB 이관이나 DDL은 필요 없다. 기존 테이블, 비밀번호 해시, 세션·CSRF 형식과 제한 키를 유지한다. 기존 DB를 초기화하거나 과거 데이터로 덮어쓰지 않는다. 새 시험 DB만 [스키마 준비 절차](README.md#db와-운영-조건)를 따른다. 미배포 후보 DB는 [별도 절차](README.md#최초-검토-후보에서-이전)를 확인한다.
3. 먼저 기본 정책(600초·식별자 5회·IP 30회)으로 전환한다. 정책 변경은 별도로 배포한다. 모든 워커에 같은 값을 적용하고 제한기에서 기존 실패 기록을 보존한다. 창을 늘릴 때 이미 삭제된 기록은 복원되지 않으므로 전환 기간의 보완 제한도 호스트가 준비한다.

## wheel과 오프라인 설치

Linux 셸에서 각 버전의 확인된 wheel을 별도 폴더 `old/`, `new/`에 둔다. 0.1.0 기준 커밋 `fc50364baceace112ea48d28fab7ef515bd21a0f`의 examples/basic.py를 `old/basic.py`로, 1.0.0의 예제를 현재 폴더의 `basic.py`로 복사한다. 네트워크가 있는 준비 환경에서 대상 Python·OS·CPU에 맞춰 직접·전이 의존성까지 모은다. 예시는 SQLite용이다.

```sh
python -m pip wheel --only-binary=:all: -w old old/shared_components_authentication-0.1.0-py3-none-any.whl
python -m pip wheel --only-binary=:all: -w new 'new/shared_components_authentication-1.0.0-py3-none-any.whl[sqlite]'
sha256sum old/*.whl new/*.whl > SHA256SUMS
```

기존 배포 재현에는 당시 호스트 잠금으로 제약하고 원본 해시를 확인한다. 설치 대상에 묶음과 신뢰한 해시 목록을 전달한다. 새 환경을 사용하면 기존 드라이버가 남아서 설치 누락을 가리는 문제를 피할 수 있다.

```sh
set -e
sha256sum -c SHA256SUMS
python -m venv next
next/bin/python -m pip install --no-index --find-links new 'shared-components-authentication[sqlite]==1.0.0'
next/bin/python -m pip check
next/bin/python -m pip freeze > next.lock
```

온라인에서 로컬 디렉터리로 설치할 때는 0.1.0의 `python -m pip install .`을 1.0.0의 `python -m pip install '.[sqlite]'`로 바꾼다. 기존 환경에서 갱신할 때도 `python -m pip install --upgrade --no-index --find-links new 'shared-components-authentication[sqlite]==1.0.0'`처럼 extra를 명시한다. 호스트 요구사항에 extra를 유지하고 잠금을 재생성한다. freeze 결과는 설치 버전 기록이며 extra 선택은 별도로 기록한다.

## Source Copy와 PostgreSQL

- 소스 복사는 [README의 복사 명령](README.md#설치와-실행)으로 새 경로에 전체 디렉터리를 교체한다. 0.1.0의 `project.dependencies`에 있던 SQLite 드라이버가 1.0.0의 같은 목록에서는 빠진다. SQLite라면 새 runtime.txt에 `aiosqlite>=0.22.1,<1` 한 줄을 직접 추가한 뒤 `python -m pip install -r runtime.txt`를 실행한다. 소스에 wheel extra를 설치하지 않는다. 파일 해시·버전·커밋·패치와 잠금을 갱신한다.
- PostgreSQL이라면 wheel 준비와 설치 양쪽에서 `[sqlite]`를 빼고 호스트 드라이버(검증 예 `asyncpg==0.32.0`)를 함께 지정한다. 소스 복사는 runtime.txt에 같은 드라이버를 추가한다. `postgresql+asyncpg` 엔진을 호스트에서 구성한다. 기존 잠금에서 다른 사용처가 없는 aiosqlite만 제외하고 새 환경에서 부재를 확인한다.
- 소스 방식도 `python -m pip wheel --only-binary=:all: -w wheels -r runtime.txt`로 준비하고 해시 확인 후 `python -m pip install --no-index --find-links wheels -r runtime.txt`로 설치할 수 있다. 두 방식 모두 전체 잠금으로 깨끗한 환경에 재설치한다.

## 진단과 전환 확인

테스트 도구나 다른 Component 설치 전에 소비자 디렉터리에서 실행한다. 위 오프라인 예제에서는 `python` 대신 `next/bin/python`을 사용한다. `pip check`는 누락된 선택 의존성을 경고하지 않는다. 0.1.0에서 기본 설치로 갱신한 환경에는 aiosqlite가 남을 수 있다. 새 환경과 비교하고 배포 이미지를 새 잠금으로 재구성한다.

```sh
python -m pip check
python -c 'from importlib.util import find_spec; print({k: find_spec(k) is not None for k in ("aiosqlite", "asyncpg")})'
python basic.py
```

- SQLite에서 엔진 생성 중 `ModuleNotFoundError: No module named 'aiosqlite'`가 나거나 예제가 설치 안내만 출력하면 위의 명시 설치와 잠금 반영을 확인한다. 0.1.0과 1.0.0의 예제 모두 가입 202, 로그인 200, 조회 200, 로그아웃 204, 재조회 401이어야 한다.
- PostgreSQL 전용 환경에서는 SQLite 드라이버가 없고 예제가 401·403을 검사한 뒤 안내를 출력해야 한다. 실제 호스트에서 별도로 DB 연결과 인증을 시험한다.
- 두 DB 모두 새 시험 DB와 기존 스키마 사본에서 기존 계정 로그인, 새 가입, 세션 교체·로그아웃 후 이전 쿠키 거부, 만료, 429와 저장소 장애 503을 확인한다. 검증 후 전체 워커를 함께 교체한다.

## 0.1.0 롤백

배포를 중지하고 새 정책 인자를 제거한 기존 호스트와 잠금을 복원한다. 확인한 기존 wheel 묶음에서 새 환경을 만든다.

```sh
python -m venv rollback
rollback/bin/python -m pip install --no-index --find-links old shared-components-authentication==0.1.0
rollback/bin/python -m pip check
rollback/bin/python old/basic.py
```

PostgreSQL용 기존 묶음에는 당시 호스트 드라이버도 포함해 설치한다. 소스 방식은 같은 기준의 src/shared_authentication과 기존 호스트 패치·잠금(aiosqlite 포함)을 복원한다. DB와 제한 기록은 최신 상태를 유지한다. 모든 세션을 폐기하고 재로그인을 요구한다. 폐기한 쿠키와 변경 전 비밀번호가 거부되고 변경 후 계정과 로그인 제한이 유지되는지 확인한 뒤 서비스를 재개한다.

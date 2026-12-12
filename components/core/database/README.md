# Database Manager

Python 서비스에서 SQLAlchemy 2 비동기 엔진을 공유하면서 요청마다 독립 세션을 사용한다. 호스트는 모델, 접근 권한, 연결 URL과 배포 순서를 소유한다. 다른 Component나 웹 프레임워크를 설치할 필요가 없다.

## 설치와 실행

Python 3.10 이상에서 이 디렉터리를 기준으로 실행한다. SQLAlchemy `>=2.0.38,<2.1`의 비동기 API와 파일 SQLite 연결 풀을 사용한다. 비동기 실행에 필요한 greenlet `>=3.1,<4`을 플랫폼에 관계없이 명시한다. 기본 패키지에는 DB 드라이버와 Alembic이 없다.

| 용도 | 선택 의존성 | 설치 명령 |
| --- | --- | --- |
| SQLite | aiosqlite `>=0.20,<1` | `python -m pip install '.[sqlite]'` |
| PostgreSQL | asyncpg `>=0.30,<1` | `python -m pip install '.[postgresql]'` |
| Alembic 예제 | alembic `>=1.14,<2` | 선택한 드라이버에 `migrations` 추가. 예를 들어 `python -m pip install '.[sqlite,migrations]'` |

**wheel 설치가 기본이다.** `python -m pip wheel --no-deps -w dist .`로 빌드하고 wheel을 호스트로 옮긴다. 파일이 있는 디렉터리에서 `python -m pip install './shared_components_database-0.2.0-py3-none-any.whl[sqlite]'`를 실행한다. PostgreSQL만 쓰면 대괄호 안을 `postgresql`로 바꾼다.

sdist에는 패키지 소스와 빌드에 필요한 파일만 담는다. 예제와 검증 스크립트는 동일한 배포 기준 커밋에서 가져온다.

**소스 복사** 시 [src/shared_database](src/shared_database)의 `__init__.py`, `py.typed` 두 파일을 호스트의 import 경로 아래 `shared_database/`에 둔다. 설치본과 섞지 않는다. SQLite 호스트에서는 다음 명령을 실행한다. PostgreSQL에서는 마지막 패키지를 `'asyncpg>=0.30,<1'`로 교체한다.

```sh
python -m pip install 'SQLAlchemy>=2.0.38,<2.1' 'greenlet>=3.1,<4' 'aiosqlite>=0.20,<1'
```

[실행 예제](examples/basic.py)를 호스트로 복사해 `python basic.py`를 실행하면 메모리 SQLite에서 `42`를 출력한다. 쓰기 가능한 임시 디렉터리가 없어도 동작한다. 공통 이식성 검사는 선택 드라이버를 설치하지 않으므로 이 예제에서 동기 URL 거부와 aiosqlite 누락 오류를 확인하고 설치 안내를 출력한다. 이 결과에는 SQL 실행이 포함되지 않는다. 실제 연결은 아래 드라이버별 명령으로 검증한다.

[파일 풀 예제](examples/file_pool.py)는 쓰기 가능한 임시 디렉터리가 있을 때 별도로 실행한다. 연결 하나를 두 트랜잭션에서 차례로 사용해 저장한 값 `42`를 읽고 임시 파일을 정리한다. wheel과 소스 복사 양쪽에서 SQLite를 검증할 때는 각 호스트에 aiosqlite와 Alembic을 설치하고 이 디렉터리의 `examples/`, `integration/`, `tests/`를 함께 복사한 뒤 호스트 루트에서 `python -m examples.basic`, `python -m examples.file_pool`, `python -m integration.verify sqlite`를 실행한다.

```python
import asyncio

from shared_database import Database
from sqlalchemy import text


async def main():
    db = Database("sqlite+aiosqlite:///:memory:")
    try:
        async with db.transaction() as session:
            print(await session.scalar(text("SELECT :value"), {"value": 42}))
    finally:
        await db.close()


asyncio.run(main())
```

## 공개 계약과 수명

| 호출 또는 속성 | 동작 |
| --- | --- |
| `Database(url: str \| sqlalchemy.URL, *, pooling=True, pool_size=None, max_overflow=None, pool_timeout=None, pool_recycle=None, pool_pre_ping=None)` | 필수 URL의 드라이버는 `sqlite+aiosqlite` 또는 `postgresql+asyncpg`다. import 시 전역 엔진이나 스키마를 만들지 않는다. 생성 시 드라이버를 로드하며 최초 DB 사용 시 연결한다. |
| `db.engine: AsyncEngine` | SQLAlchemy 풀과 엔진 연결을 제공한다. SQL 바인드 값 표시를 끈다. SQLite는 연결마다 외래 키 검사를 켜고 DDL과 SAVEPOINT도 트랜잭션에 포함되도록 직접 BEGIN을 실행한다. |
| `db.sessions: async_sessionmaker[AsyncSession]` | 다른 서비스에 그대로 전달한다. 호출마다 새 세션이다. `expire_on_commit=False`로 커밋 후 읽은 필드를 유지하며 `close_resets_only=False`로 닫힌 세션 재사용을 막는다. autoflush는 기본값 True다. 직접 만든 세션은 호출자가 트랜잭션과 종료를 책임진다. |
| `db.transaction() -> AsyncContextManager[AsyncSession]` | 진입마다 새 세션과 트랜잭션을 연다. 본문이 정상 종료되면 커밋하고 본문에서 예외나 취소가 전파되면 롤백한다. 커밋 실패를 포함해 세션을 닫고 예외를 전파한다. |
| `await db.close() -> None` | 대기 중인 연결을 닫고 풀을 교체한다. 반복 호출할 수 있다. 이미 대여 중인 연결을 강제로 회수하지 않는다. 정상 종료 후 다시 사용할 때는 새로 연결한다. |

프로세스와 이벤트 루프별로 시작 시 인스턴스를 만들고 종료 시 새 요청을 막고 진행 중인 작업과 세션을 모두 끝낸 뒤 `close`를 호출한다. 읽기 작업에는 `async with db.sessions() as session`을 쓸 수 있다. 이 블록 자체는 자동 커밋하지 않는다. 세션 하나를 여러 태스크가 동시에 사용하지 않는다.

### 연결 풀 설정

`Database(url)`은 기존 기본값을 유지한다. 아래 다섯 키워드는 지정한 값만 적용하며 `None`은 생략과 같다. URL 쿼리로 풀을 설정하지 않는다.

| 대상 | `pooling=True` 기본 정책 | 다섯 옵션 | `pooling=False` |
| --- | --- | --- | --- |
| 파일 SQLite와 PostgreSQL | SQLAlchemy의 비동기 대기열 풀 | 모두 지원 | `NullPool` 지원 |
| 메모리 SQLite와 메모리 URI | 연결 하나, 추가 대여 0개, 대기 1초 | 모두 거부 | 거부 |

파일과 서버 DB는 연결을 바꿔도 커밋한 데이터를 다시 읽을 수 있다. 메모리 SQLite는 연결을 늘리면 별개의 DB를 열 수 있고 마지막 연결을 교체하면 데이터가 사라질 수 있다. 따라서 [단일 연결 보호](#메모리-sqlite의-수명)를 유지하고 대기 시간도 고정한다.

| 옵션 | 허용값 | 파일·서버 기본값과 효과 |
| --- | --- | --- |
| `pool_size` | 양의 정수 | 5개까지 반환된 연결을 보관한다. 미리 열지 않는다. |
| `max_overflow` | 0 이상 정수 | 기본 10개를 추가로 빌릴 수 있다. 0이면 추가 대여를 막는다. |
| `pool_timeout` | 양의 유한한 int 또는 float, 초 | 기본 30초 동안 반환을 기다린 뒤 `sqlalchemy.exc.TimeoutError`를 전파한다. 연결 수립·SQL 실행·SQLite 잠금 대기에는 별도 제한이 적용된다. |
| `pool_recycle` | 양의 정수, 초 | 기본은 시간에 따른 교체를 하지 않는다. 지정하면 생성 후 해당 시간을 넘긴 연결을 다음 대여 시 교체한다. 사용 중인 연결은 유지한다. |
| `pool_pre_ping` | bool | 기본 False다. True면 재사용 전에 응답을 확인하고 드라이버가 단절로 판정한 연결을 교체한다. 진행 중인 트랜잭션의 복구나 재실행은 하지 않는다. |

수치는 각각 최대 2,147,483,647까지 받는다. bool을 숫자로 받지 않으며 무제한 풀을 만드는 `pool_size=0`과 `max_overflow=-1`도 거부한다. `pooling`은 bool이다. 잘못된 값이나 조합은 생성 시 드라이버 로드 전에 `ValueError`로 거부한다. `poolclass`, `echo`, `hide_parameters` 등 임의 엔진 인자는 `TypeError`가 발생한다.

예를 들어 다음 설정은 엔진 하나에서 최대 세 연결을 동시에 빌리고 반환 후 두 개까지 남긴다.

```python
db = Database(
    url,
    pool_size=2,
    max_overflow=1,
    pool_timeout=0.5,
    pool_recycle=900,
    pool_pre_ping=True,
)
```

호스트가 외부에서 연결 수를 관리한다면 `db = Database(url, pooling=False)`로 매번 새 연결을 열고 반환할 때 닫을 수 있다. 이때는 재사용이나 대여 한도가 없어 다섯 옵션을 함께 지정할 수 없다. 두 방식 모두 세션을 먼저 종료한 뒤 `await db.close()`를 호출한다. 호스트가 프로세스 수와 대기 요청 수, DB의 연결 한도를 함께 고려해 동시 작업 수를 제한한다. SQLite에서는 연결을 늘려도 여러 쓰기를 동시에 진행할 수 없다.

### SQLite 주소와 파일 생성

| 입력 | 해석 |
| --- | --- |
| `sqlite+aiosqlite://` 또는 `sqlite+aiosqlite:///:memory:` | 임시 메모리 DB |
| `sqlite+aiosqlite:///ledger.db` | 현재 작업 디렉터리 기준의 일반 파일 |
| `sqlite+aiosqlite:///file::memory:` | URI 모드가 꺼져 있으므로 이름이 `file::memory:`인 **디스크 파일**이다. 이 이름을 허용하는 파일 시스템에서만 쓴다. |
| `sqlite+aiosqlite:///file::memory:?uri=true` 또는 `sqlite+aiosqlite:///file:notes?mode=memory&uri=true` | 단일 연결로 관리하는 메모리 DB |
| `sqlite+aiosqlite:///file:ledger.db?mode=rw&uri=true` | 기존 로컬 파일을 읽기·쓰기로 연다. 파일이 없으면 실패한다. |

일반 모드가 기본이다. `uri=false`와 `uri=0`도 같다. SQLAlchemy가 파일명을 절대 경로로 바꿔 드라이버에 전달하므로 이름이 `file:`로 시작해도 일반 파일이다. 파일을 열면 새 파일이 생성될 수 있다. 생성을 피하려면 URI 모드에서 `mode=rw` 또는 `mode=ro`를 사용한다.

- URI 모드는 `uri=true` 또는 `uri=1`로 켠다. `file:` 뒤에 비어 있지 않은 로컬 경로를 쓴다. `mode`는 `ro`, `rw`, `rwc`, `memory` 중 하나이며 `cache`는 `private` 또는 `shared`다. 두 옵션 모두 생략할 수 있다. `file::memory:`에는 `mode`를 생략하거나 `memory`를 지정한다.
- URI 경로의 퍼센트 인코딩, `?`, `#`, NUL, `//`로 시작하는 경로와 별도 VFS는 지원하지 않는다. `URL.create`에서는 `database="file:notes", query={"mode": "memory", "uri": "true"}`처럼 경로와 옵션을 분리한다.
- 두 모드에서 드라이버 옵션 `timeout`, `detect_types`, `isolation_level`, `check_same_thread`, `cached_statements`를 전달할 수 있다. 트랜잭션 시작은 Component가 관리한다. 미지원 경로·옵션, 빈 옵션 값, 중복 옵션 등 위 주소 규칙에 맞지 않는 입력은 연결과 파일 생성 전에 `ValueError`로 거부한다.

### 메모리 SQLite의 수명

메모리 SQLite는 일시적인 시험용이다. 엔진 하나당 연결 하나만 대여한다. `transaction()`, `sessions()`, `engine`을 통한 요청 모두 실제 연결을 얻는 시점에 기다린다. 같은 작업에서 다른 세션으로 재진입해도 1초 내에 연결을 얻지 못하면 `sqlalchemy.exc.TimeoutError`가 발생한다. 대기 중 취소하거나 시간을 초과해도 먼저 연결을 빌린 작업은 계속된다. 해당 작업이 끝난 뒤 새 세션으로 재시도한다. 중첩 처리는 기존 세션의 `begin_nested()`를 쓴다.

**실행 중인 SQL을 취소하면 연결이 무효화될 수 있다.** 마지막 물리 연결이 닫히면 이전에 커밋한 데이터와 스키마까지 사라진다. 풀 객체가 그대로여도 마찬가지다. 사용한 연결이 무효화되면 같은 인스턴스의 이후 연결 시도는 `sqlalchemy.exc.InvalidRequestError`로 실패한다. 호스트는 요청을 중단하고 기존 세션과 풀을 닫은 뒤 새 `Database`로 스키마와 데이터를 다시 초기화해야 한다. 취소 후에도 기존 상태가 필요하면 처음부터 파일 SQLite나 PostgreSQL을 사용한다.

첫 연결을 얻기 전 실패나 취소는 재시도할 수 있다. 무효화 없이 정상적으로 `close()`를 호출한 경우에도 같은 인스턴스를 다시 쓸 수 있다. 이때 메모리 DB는 비어 있다.

### 실패와 재시도

- 파싱할 수 없는 URL이나 미지원 드라이버 이름은 `ValueError`, 선택 드라이버 누락은 `ModuleNotFoundError`다. 연결 오류와 `IntegrityError` 등 SQLAlchemy·드라이버 오류는 호출자에게 전달된다. 제약 위반은 블록 밖에서 처리하고 다음 요청은 새 세션으로 시작한다.
- 트랜잭션 블록 안에서 직접 커밋하거나 롤백하지 않는다. 여러 번 호출하면 각각 별개의 트랜잭션이다.
- **커밋 도중 취소되거나 연결이 끊기면 저장 여부를 예외만으로 알 수 없다.** SQLite에서도 `CancelledError`를 받은 작업의 쓰기가 남을 수 있다. 두 DB 모두 자동으로 재시도하지 않는다. 호스트가 요청의 고유 키로 새 세션에서 처리 결과를 확인하고 중복 쓰기를 방지해야 한다.
- 호스트에서 신뢰한 URL만 사용한다. 비밀번호는 실행 시 `URL.create`의 `password` 인자로 전달하고 쿼리 문자열이나 SQL 본문에 넣지 않는다. 바인드 값 숨김은 드라이버 원문, DB 서버 로그, URL 쿼리, 예외 속성이나 추적기의 로컬 변수까지 보호하지 않는다. 예외 전체와 비밀값을 기록하지 않는다.

## 마이그레이션

[연결 전달 함수](examples/migrate.py)와 [Alembic 환경 및 리비전](examples/migrations)을 함께 호스트에 복사한다. 아래 코드는 예제 디렉터리 구조를 유지하고 호스트가 `db`와 모델의 `Base.metadata`를 넘기는 경우다.

```python
from examples.migrate import migrate


async def upgrade(db, metadata):
    async with db.engine.begin() as connection:
        await connection.run_sync(migrate, metadata)
```

`Config.attributes`로 같은 연결과 메타데이터를 넘긴다. 예제 리비전은 `notes` 테이블만 만든다. 호스트 모델로 변경할 때는 해당 모델용 리비전을 작성하고 검토한다. 호스트가 배포 당 한 번, 애플리케이션 요청을 받기 전에 적용한다. 예제의 `await connection.run_sync(migrate, metadata, downgrade=True)`는 base까지 되돌려 **notes와 모든 행을 삭제**하고 빈 `alembic_version` 테이블을 남긴다. 시험 전용 DB에서만 실행한다. 실제 배포는 백업과 복원 검증 후 호환되는 목표 리비전을 명시한다.

## 컨테이너와 운영

호스트 이미지 빌드 중 대상 Python ABI·OS·CPU용 greenlet과 선택 드라이버의 wheel을 설치한다. SQLite는 Python sqlite3와 SQLite 라이브러리, 파일과 상위 디렉터리에 대한 non-root 읽기·쓰기 권한이 필요하다. 파일과 저널은 같은 영속 볼륨에 둔다. PostgreSQL은 접근 가능한 서버 주소, DB 권한과 호스트의 TLS 설정이 필요하다. 서버 데이터는 서버 측 영속 볼륨에 둔다. 스키마 변경 권한은 배포 작업에만 부여한다. Component가 읽는 자체 환경변수, 기본 서버 주소나 내장 인증 정보는 없다.

## 검증과 업데이트

각 블록은 이 디렉터리에서 서로 다른 새 가상환경으로 실행한다. 설치가 끝나면 첫 두 블록은 외부 서비스 없이 실행된다. 테스트를 건너뛰지 않는다.

```sh
python -m pip install . -r tests/requirements.txt 'pytest>=8,<10'
python -m pytest -q tests
python examples/basic.py
python examples/file_pool.py
```

```sh
python -m pip install '.[sqlite,migrations]'
python -m integration.verify sqlite
```

```sh
python -m pip install '.[postgresql,migrations]'
python -m integration.verify postgresql
```

배포 전 별도 빌드 환경에서 `python -m pip install 'build>=1.2,<2' 'hatchling>=1.26,<2' 'PyYAML>=6,<7'` 후 `python -m integration.verify_distribution`을 실행한다. [배포 검사](integration/verify_distribution.py)는 소스 복사 목록을 확인하고 DB·설정·임시 파일을 추가한 사본에서 sdist, 원본으로 만든 wheel, sdist로 만든 wheel의 파일 목록과 런타임 코드를 검사한다.

[통합 검사](integration/verify.py)는 다른 드라이버가 설치된 환경을 거부한다. 두 DB에서 물리 연결 두 개를 동시에 대여하고 세 번째 요청의 시간 초과, 반환·재사용, 수명이 지난 연결과 끊어진 연결의 교체, 풀 비활성화 시 매번 닫히는지 확인한다. 빈 스키마부터 DDL 실패 복구, upgrade와 모델 비교, 독립 세션·커밋·본문 취소 시 롤백·제약 위반 후 재사용, 커밋 중 취소 후 고유 키로 결과 확인, 풀 폐기와 재연결, downgrade까지 확인한다.

PostgreSQL 검사는 로컬 Docker Engine과 inline Dockerfile을 지원하는 Compose가 필요하다. [Compose 구성](integration/compose.yaml)은 임시 프로젝트마다 별도 이미지, 네트워크, 볼륨과 루프백 동적 포트를 사용한다. 준비 확인 후 검사를 시작하고 서버 컨테이너 교체 뒤 데이터 보존을 확인한다. 정상 종료와 예외 시 해당 자원을 정리한다. 강제 종료 시에는 출력된 프로젝트의 자원만 확인해 정리한다.

[배포 이력](RELEASES.md)에서 실제 검증한 버전과 복원 방법을 확인한다. 변경 전후에 호스트 의존성 잠금, API와 DB 스키마 호환성을 함께 확인한다. 동기 드라이버, 자동 마이그레이션·재시도, 여러 DB에 걸친 원자적 커밋은 지원하지 않는다.

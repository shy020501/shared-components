# Database Manager 배포 이력

## database 0.1.0 · 2026-12-12

- 원본은 `shy020501/shared-components`의 `components/core/database`, 배포 기준 커밋은 `dbb274fd3ed4a162fecc690f481ef3a882b96469`이다. 로컬 기준본이며 외부에 발행하지 않았다. Git에 소스와 빌드 제약을 보존한다.
- 소스 복사 대상은 `src/shared_database`의 `__init__.py`, `py.typed`다. 이 디렉터리의 Git tree ID는 `fbcb06195a8699be11c93598778940415c227c97`이다.
- wheel은 `shared_components_database-0.1.0-py3-none-any.whl`, SHA-256은 `e530bcdbb951ac345ee2d4199921cf349dcb02240573a4332817d3451e73200d`다. Ubuntu 22.04 x86-64, CPython 3.10.12, build 1.6.1, Hatchling 1.33.0으로 빌드했다. 빌드 제약은 기준 커밋 루트의 `requirements-dev.txt`에 있다. 호스트는 검증한 wheel과 런타임 잠금 파일을 함께 보관한다.

최초 공개 계약은 [Database](README.md#공개-계약과-수명)의 엔진, 독립 세션 팩토리, 자동 커밋·롤백 및 풀 정리다. 커밋 후 필드 만료와 종료한 세션 재사용을 끈다. 미지원 URL은 ValueError, 드라이버 누락은 ModuleNotFoundError이며 DB 오류를 전파한다. Python 3.10 이상과 [명세](component.yaml)의 SQLAlchemy 2.0 및 greenlet 3을 사용한다. 드라이버와 Alembic은 선택 설치하며 다른 Component 의존성은 없다. 이전 배포본이나 필수 데이터 마이그레이션은 없다.

[검증 절차](README.md#검증과-업데이트)에 따라 CPython 3.10.12, SQLAlchemy 2.0.59, greenlet 3.5.6, Alembic 1.20.1에서 SQLite 3.37.2 + aiosqlite 0.22.1과 PostgreSQL 17.12 + asyncpg 0.32.0을 별도로 확인했다. SQLite는 SQLAlchemy 2.0.38, greenlet 3.1.0, aiosqlite 0.20.0, Alembic 1.14.0 조합도 확인했다. Linux amd64 소비자 이미지에서는 CPython 3.13.18과 SQLite 기본 예제를 실행했다. 다른 OS·아키텍처와 모든 허용 버전 조합을 검증하지는 않았다.

### 복원과 롤백

저장소 루트에서 아래 명령으로 별도 환경에 복원한다. 해시가 다르면 설치를 중지하고 소스와 빌드 도구를 대조한다.

```sh
set -e
revision=dbb274fd3ed4a162fecc690f481ef3a882b96469
test "$(git rev-parse "$revision:components/core/database/src/shared_database")" = fbcb06195a8699be11c93598778940415c227c97
restore=$(mktemp -d)
mkdir "$restore/source"
git archive "$revision:components/core/database" | tar -xf - -C "$restore/source"
git show "$revision:requirements-dev.txt" > "$restore/constraints.txt"
(
  cd "$restore"
  python3 -m venv buildenv
  buildenv/bin/python -m pip install -c constraints.txt build hatchling
  buildenv/bin/python -m build --wheel --no-isolation -o . source
  printf '%s  %s\n' e530bcdbb951ac345ee2d4199921cf349dcb02240573a4332817d3451e73200d \
    shared_components_database-0.1.0-py3-none-any.whl | sha256sum -c -
)
```

이 버전으로 돌아갈 때는 요청을 중단하고 세션과 풀을 닫는다. 새 환경에 위 wheel 또는 `$restore/source/src/shared_database`를 반입하고 호스트가 보관한 잠금 파일로 선택 드라이버까지 복원한다. 소스 복사본의 로컬 패치는 따로 관리한다. DB 스키마는 패키지와 독립적이다. 호스트 리비전 호환성을 확인하고 필요하면 검증한 백업을 복구한 뒤 예제와 호스트 시험을 통과한 환경으로 전환한다.

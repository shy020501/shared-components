# Authentication 배포 이력

## 0.1.0 · 2026-12-12

- ID는 `authentication`이고 출처는 `shy020501/shared-components`의 `components/services/authentication`이다. 최초 구현 기준 커밋은 `5717713fafba71876b8815cf208c7425ad252eda`다. Git 이력으로 보존하는 로컬 기준본이며 외부 레지스트리에 발행하지 않았다.
- 소스 복사 대상은 `src/shared_authentication` 전체이며 Git tree ID는 `66f8797894df5d1a5e0f861dadfa1c93702cd689`다.
- 기준 파일은 `shared_components_authentication-0.1.0-py3-none-any.whl`이고 SHA-256은 `08c2a44594f9e8913d9883c302a2b8ba0e7493de35cb43fdddb1bc7e2eb2780e`다. Ubuntu 22.04 x86-64, CPython 3.11.18, build 1.6.1, Hatchling 1.33.0에서 기준 커밋의 루트 requirements-dev.txt로 두 번 빌드해 동일성을 확인했다. 런타임 잠금은 호스트가 별도로 보존한다.
- 최초 API는 create_auth, Auth, User, Limiter, Attempt와 metadata다. 유휴 1800초·절대 28800초를 기본으로 한다. 로그인 제한·인증 실패·검증 오류·장애의 HTTP 계약과 관리 함수는 [README](README.md), 직접 의존성과 시그니처는 [명세](component.yaml)에 있다. 다른 Component 의존성은 없다. [FastAPI 보안 수정](SECURITY.md)에 따라 Python 3.11 이상을 지원한다.

### 복원 및 롤백

저장소 루트에서 다음과 같이 복원한다. 해시가 일치할 때만 [설치 및 검증 절차](README.md)에 따라 새 환경에 반입한다. README도 wheel 메타데이터에 포함되므로 기준 커밋을 사용한다.

```sh
set -e
rev=5717713fafba71876b8815cf208c7425ad252eda
path=components/services/authentication
restore=$(mktemp -d)
mkdir "$restore/source"
git archive "$rev:$path" | tar -xf - -C "$restore/source"
test "$(git rev-parse "$rev:$path/src/shared_authentication")" = 66f8797894df5d1a5e0f861dadfa1c93702cd689
git show "$rev:requirements-dev.txt" > "$restore/constraints.txt"
python3 -m venv "$restore/builder"
"$restore/builder/bin/python" -m pip install -c "$restore/constraints.txt" build hatchling
"$restore/builder/bin/python" -m build --wheel --no-isolation --outdir "$restore" "$restore/source"
(
  cd "$restore"
  printf '%s  %s\n' 08c2a44594f9e8913d9883c302a2b8ba0e7493de35cb43fdddb1bc7e2eb2780e \
    shared_components_authentication-0.1.0-py3-none-any.whl | sha256sum -c -
)
```

최초 도입 전 DB 백업을 확보하고 호스트 마이그레이션으로 계정·세션 테이블을 추가한다. 이전 버전이 없는 최초 도입을 취소할 때는 라우터를 내리고 모든 세션을 폐기한 뒤 호스트의 이전 코드와 잠금을 복원한다. 계정 데이터는 보존한다. 이후 버전에서 돌아올 때도 스키마 호환성을 먼저 확인하고 폐기된 세션이나 변경 전 비밀번호가 복원되지 않도록 한다. 소스 방식은 위 아카이브에서 복사하고 호스트 패치를 다시 검증한다.

# Audit Trail 배포 이력

## audit_trail 0.1.0 · 2026-12-16

- 출처는 `shy020501/shared-components`의 `components/services/audit_trail`, 배포 기준 커밋은 `f3c646a37aeadf28c04450860d391b06a5ce6432`이다. Git에서 복원하는 로컬 기준본이며 외부 발행이나 태그는 없다.
- [공개 계약](README.md)에 따라 `record`는 호스트가 지정한 수행자·작업·대상·결과에 UUID와 UTC 시각을 붙인다. 선택 필드는 기본 `None`이며 자동 수집·마스킹하지 않는다. 저장소를 직접 전달하며 잘못된 필드 값은 `ValueError`, 저장 실패는 저장소 예외로 전달한다. `MemorySink`는 테스트용이고 `SQLiteSink`는 표준 `sqlite3`와 쓰기 가능한 로컬 파일이 필요하다.
- Python 3.10 이상을 지원하며 다른 Component 의존성은 없다. 표준 라이브러리만 사용한다. 첫 버전으로 이전 버전에서의 마이그레이션은 없다.
- 기준 wheel은 `shared_components_audit_trail-0.1.0-py3-none-any.whl`, SHA-256은 `726f0de44b0fb3ce175a7d36661074404b4db1fc6fea500098364415bea64a17`이다.
- 소스 복사 대상은 `src/shared_audit_trail` 전체이며 Git tree ID는 `2d6f64c4ad09d0a0b6563afbd1e0421a737b72a1`이다.

### 검증 범위

Ubuntu 22.04.5 x86-64, CPython 3.13.18에서 기준 커밋의 루트 `requirements-dev.txt`로 build 1.6.1과 Hatchling 1.33.0을 고정했다. 별도 경로에서 두 번 빌드해 wheel 해시와 패키지 소스를 대조하고 새 환경에서 `pip check`와 [실행 예제](examples/basic.py)를 통과했다. 이 복원 검사는 다른 OS·CPU, Python 버전과 컨테이너를 포함하지 않는다.

### 복원과 롤백

저장소 루트에서 실행한다. 해시나 소스가 다르면 설치를 중단하고 커밋과 빌드 환경을 확인한다.

```sh
(
  set -eu
  rev=f3c646a37aeadf28c04450860d391b06a5ce6432
  path=components/services/audit_trail
  test "$(git rev-parse "$rev:$path/src/shared_audit_trail")" = 2d6f64c4ad09d0a0b6563afbd1e0421a737b72a1
  restore=$(mktemp -d)
  umask 022
  git archive "$rev:$path" > "$restore/source.tar"
  git show "$rev:requirements-dev.txt" > "$restore/constraints.txt"
  cd "$restore"
  mkdir source
  tar -xf source.tar -C source
  py=$(readlink -f "$(command -v python3.13)")
  "$py" -m venv builder
  builder/bin/python -m pip install -c constraints.txt build hatchling
  builder/bin/python -m build --wheel --no-isolation --outdir . source
  wheel=shared_components_audit_trail-0.1.0-py3-none-any.whl
  printf '%s  %s\n' 726f0de44b0fb3ce175a7d36661074404b4db1fc6fea500098364415bea64a17 "$wheel" | sha256sum -c -
  builder/bin/python -m zipfile -e "$wheel" unpacked
  diff -r source/src/shared_audit_trail unpacked/shared_audit_trail
  "$py" -m venv host
  host/bin/python -m pip install --no-index "$wheel"
  host/bin/python -m pip check
  host/bin/python -I source/examples/basic.py
  printf '%s\n' "$restore"
)
```

소스 방식은 출력된 경로의 `source/src/shared_audit_trail`를 새 호스트의 import 경로에 복사한다. 소비자는 wheel과 체크섬 또는 원본 커밋과 로컬 패치, 호스트 잠금을 함께 보관한다.

이 버전으로 되돌릴 때는 복원한 환경에서 호스트 테스트를 거친다. 기록을 멈추고 SQLite 파일을 백업한다. 호환 사본에서 기존 ID 조회를 확인한 뒤 전환한다. 메모리 이력은 이전되지 않으며 패키지 교체로 파일이 복구되지는 않는다.

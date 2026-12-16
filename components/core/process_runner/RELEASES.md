# Process Runner 배포 이력

## process_runner 0.1.0 · 2026-12-16

- 출처는 `shy020501/shared-components`의 `components/core/process_runner`, 배포 기준 커밋은 `f3c646a37aeadf28c04450860d391b06a5ce6432`이다. Git에서 복원하는 로컬 기준본이며 외부 발행이나 태그는 없다.
- [공개 계약](README.md)에 따라 `run`과 `run_async`는 POSIX와 Windows에서 셸 없이 실행한다. 기본 시간 제한은 없고 스트림마다 앞 1 MiB를 보관한다. 0이 아닌 종료 코드도 `Result`로 반환하며 시간 초과 시 정리 후 `TimeoutError`를 낸다.
- Python 3.10 이상을 지원하며 다른 Component 의존성은 없다. 표준 라이브러리만 사용한다. 첫 버전으로 이전 버전에서의 마이그레이션은 없다.
- 기준 wheel은 `shared_components_process_runner-0.1.0-py3-none-any.whl`, SHA-256은 `f2e5126594b85101592322289614829c5a4aefaf8d801262310e695074be7138`이다.
- 소스 복사 대상은 `src/shared_process_runner` 전체이며 Git tree ID는 `01e8c09ae8f220aa0426169a1ceaab182950c299`이다.

### 검증 범위

Ubuntu 22.04.5 x86-64, CPython 3.13.18에서 기준 커밋의 루트 `requirements-dev.txt`로 build 1.6.1과 Hatchling 1.33.0을 고정했다. 별도 경로에서 두 번 빌드해 wheel 해시와 패키지 소스를 대조하고 새 환경에서 `pip check`와 [실행 예제](examples/basic.py)를 통과했다. 이 복원 검사는 다른 OS·CPU, Python 버전과 컨테이너를 포함하지 않는다.

### 복원과 롤백

저장소 루트에서 실행한다. 해시나 소스가 다르면 설치를 중단하고 커밋과 빌드 환경을 확인한다.

```sh
(
  set -eu
  rev=f3c646a37aeadf28c04450860d391b06a5ce6432
  path=components/core/process_runner
  test "$(git rev-parse "$rev:$path/src/shared_process_runner")" = 01e8c09ae8f220aa0426169a1ceaab182950c299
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
  wheel=shared_components_process_runner-0.1.0-py3-none-any.whl
  printf '%s  %s\n' f2e5126594b85101592322289614829c5a4aefaf8d801262310e695074be7138 "$wheel" | sha256sum -c -
  builder/bin/python -m zipfile -e "$wheel" unpacked
  diff -r source/src/shared_process_runner unpacked/shared_process_runner
  "$py" -m venv host
  host/bin/python -m pip install --no-index "$wheel"
  host/bin/python -m pip check
  host/bin/python -I source/examples/basic.py
  printf '%s\n' "$restore"
)
```

소스 방식은 출력된 경로의 `source/src/shared_process_runner`를 새 호스트의 import 경로에 복사한다. 소비자는 wheel과 체크섬 또는 원본 커밋과 로컬 패치, 호스트 잠금을 함께 보관한다.

이 버전으로 되돌릴 때는 복원한 환경에서 호스트 테스트를 거친다. 신규 실행을 중지하고 진행 중인 자식 프로세스를 회수한 뒤 교체한다. 자식이 변경한 파일과 외부 상태는 별도로 확인한다.

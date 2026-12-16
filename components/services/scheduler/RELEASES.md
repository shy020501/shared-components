# Local Scheduler 배포 이력

## scheduler 0.1.0 · 2026-12-16

- 출처는 `shy020501/shared-components`의 `components/services/scheduler`, 배포 기준 커밋은 `f3c646a37aeadf28c04450860d391b06a5ce6432`이다. Git에서 복원하는 로컬 기준본이며 외부 발행이나 태그는 없다.
- [공개 계약](README.md)에 따라 `LocalScheduler`는 단일 프로세스에서 기본 UTC, 워커 4개, ID별 대기·실행 합계 1개로 동작한다. 일회성·간격·Cron 예약을 지원하며 콜백 예외는 기록하되 자동 재시도하지 않는다.
- Python 3.10 이상을 지원하며 다른 Component 의존성은 없다. 직접 의존성은 `APScheduler>=3.11.3,<4`와 `tzdata>=2024.1`이다. 기준 환경은 APScheduler 3.11.3, tzdata 2026.6, tzlocal 5.4.5다. 첫 버전으로 이전 버전에서의 마이그레이션은 없다.
- 기준 wheel은 `shared_components_scheduler-0.1.0-py3-none-any.whl`, SHA-256은 `615422d08bce1c89c4926fbc5965f83129503eada9841516fbe22650881377ad`이다.
- 소스 복사 대상은 `src/shared_scheduler` 전체이며 Git tree ID는 `1beb0c6aa75c06af36abd4f972ef4cc6d51f782e`이다.

### 검증 범위

Ubuntu 22.04.5 x86-64, CPython 3.13.18에서 기준 커밋의 루트 `requirements-dev.txt`로 build 1.6.1과 Hatchling 1.33.0을 고정했다. 별도 경로에서 두 번 빌드해 wheel 해시와 패키지 소스를 대조하고 새 환경에서 `pip check`와 [실행 예제](examples/basic.py)를 통과했다. 이 복원 검사는 다른 OS·CPU, Python 버전과 컨테이너를 포함하지 않는다.

### 복원과 롤백

저장소 루트에서 실행한다. 해시나 소스가 다르면 설치를 중단하고 커밋과 빌드 환경을 확인한다.

```sh
(
  set -eu
  rev=f3c646a37aeadf28c04450860d391b06a5ce6432
  path=components/services/scheduler
  test "$(git rev-parse "$rev:$path/src/shared_scheduler")" = 1beb0c6aa75c06af36abd4f972ef4cc6d51f782e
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
  wheel=shared_components_scheduler-0.1.0-py3-none-any.whl
  printf '%s  %s\n' 615422d08bce1c89c4926fbc5965f83129503eada9841516fbe22650881377ad "$wheel" | sha256sum -c -
  builder/bin/python -m zipfile -e "$wheel" unpacked
  diff -r source/src/shared_scheduler unpacked/shared_scheduler
  "$py" -m venv host
  host/bin/python -m pip install -c constraints.txt "$wheel"
  host/bin/python -m pip check
  host/bin/python -I source/examples/basic.py
  printf '%s\n' "$restore"
)
```

소스 방식은 출력된 경로의 `source/src/shared_scheduler`를 새 호스트의 import 경로에 복사한다. 같은 제약 파일로 `python -m pip install -c constraints.txt "APScheduler>=3.11.3,<4" "tzdata>=2024.1"`을 실행한다. 소비자는 wheel과 체크섬 또는 원본 커밋과 로컬 패치, 호스트 잠금을 함께 보관한다.

이 버전으로 되돌릴 때는 복원한 환경에서 호스트 테스트를 거친다. 기존 인스턴스를 `shutdown()`으로 종료하고 완료 여부를 확인한 뒤 필요한 일정을 다시 등록한다. 메모리 일정은 복원되지 않는다.

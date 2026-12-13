# Local Task Manager 배포 이력

## task_manager 0.2.0 · 2026-12-13

- 출처는 `shy020501/shared-components`의 `components/services/task_manager`, 배포 기준 커밋은 `da45607a8d72cc4bb65d9c8e9925577f460e19b0`이다. Git에서 복원하는 로컬 기준본이며 외부에 발행하지 않았다.
- [단건 해제](README.md#운영과-컨테이너-통합) 메서드 `LocalTaskManager.forget(task_id: str) -> bool`을 추가했다. 작업 정리와 완료 콜백이 끝나기 전에는 False, 제거하면 True다. 제거한 ID는 미등록 ID로 처리한다. 종료가 시작된 뒤에는 여전히 `retry`의 `RuntimeError`가 우선한다.
- 기존 호출, 기본 보관과 종료 후 조회, 오류, Python 3.10 이상 지원과 표준 라이브러리만 사용하는 설치 조건을 유지한다. 다른 Component 의존성은 없다. 업데이트할 때 기존 코드 변경은 필요 없다. 장기 실행 호스트는 기록이 필요 없어지는 시점에 해제를 선택할 수 있다.
- 기준 wheel은 `shared_components_task_manager-0.2.0-py3-none-any.whl`, SHA-256은 `b264b0886fdfb88f389132ef6b5af0a498b9791a8a5838b72c397aa2476698b9`다. Ubuntu 22.04.5 x86-64, CPython 3.13.18, build 1.6.1, Hatchling 1.33.0과 기준 커밋의 루트 `requirements-dev.txt` 제약을 사용했다.
- 소스 복사 대상은 `src/shared_task_manager`의 `__init__.py`와 `py.typed`다. 디렉터리 Git tree ID는 `317610fdcdd28e050beee6f127a40347b0e0a87f`다.

### 검증 범위

위 환경에서 개별 테스트 44개와 실행 예제를 통과했다. 원본과 네트워크를 가린 소비자에서 wheel과 소스 복사 예제를 실행했다. 두 방식에 각각 0.1.0 테스트 34개와 기존 예제를 적용하고, 기본 실행과 `asyncio.eager_task_factory` 각각 150회씩 완료 직후 조회·종료·해제를 확인했다. 별도 임시 소비자에서 이전 백엔드의 런타임 잠금 중 이 패키지 버전만 바꿔 SQLite와 HTTP 시험을 통과했다.

동시 실행 상한 32인 관리자 하나에 매회 3,000건씩 16회 등록했다. 회당 성공·실패·대기 중 취소 각 1,000건으로, 성공 결과에 4 KiB를 담았다. 매회 해제 전에는 성공 결과 1,000개와 재시도용 팩토리 2,000개가 남았다. 해제와 가비지 수집 뒤에는 보관 기록·팩토리·작업 핸들 및 약한 참조로 추적한 살아 있는 결과·팩토리가 모두 0개였다. `tracemalloc`에서 관리자 사전 세 개의 할당량은 첫 회와 마지막 회 모두 합계 311,376바이트였다. 전체 추적량은 약한 참조 집합 등의 할당으로 671,752바이트에서 934,192바이트로 늘었다. 프로세스 메모리 상한을 보장하지 않는다. 이 버전에서 컨테이너, 다른 OS·CPU와 나머지 Python 버전은 시험하지 않았다.

### 복원과 롤백

저장소 루트에서 아래 절차로 기준본을 확인한다. 해시 또는 소스가 다르면 설치를 중단하고 출처와 빌드 환경을 확인한다.

```sh
(
  set -eu
  rev=da45607a8d72cc4bb65d9c8e9925577f460e19b0
  path=components/services/task_manager
  test "$(git rev-parse "$rev:$path/src/shared_task_manager")" = 317610fdcdd28e050beee6f127a40347b0e0a87f
  restore=$(mktemp -d)
  umask 022
  git archive "$rev:$path" > "$restore/source.tar"
  git show "$rev:requirements-dev.txt" > "$restore/constraints.txt"
  cd "$restore"
  mkdir source
  tar -xf source.tar -C source
  python3.13 -m venv builder
  builder/bin/python -m pip install -c constraints.txt build hatchling
  builder/bin/python -m build --wheel --no-isolation --outdir . source
  wheel=shared_components_task_manager-0.2.0-py3-none-any.whl
  printf '%s  %s\n' b264b0886fdfb88f389132ef6b5af0a498b9791a8a5838b72c397aa2476698b9 "$wheel" | sha256sum -c -
  builder/bin/python -m zipfile -e "$wheel" unpacked
  diff -r source/src/shared_task_manager unpacked/shared_task_manager
  python3.13 -m venv host
  host/bin/python -m pip install --no-index "$wheel"
  host/bin/python -m pip check
  host/bin/python -I source/examples/basic.py
  printf '%s\n' "$restore"
)
```

소스 복사는 복원한 `source/src/shared_task_manager`를 새 호스트에 복사하고 보관한 로컬 패치를 적용한다. 0.1.0으로 되돌릴 때는 `forget` 호출을 제거하고 신규 접수를 멈춘 뒤 `await close()`로 정리한다. 아래 0.1.0 절차로 복원한 환경에서 호스트 테스트 후 교체한다. 메모리의 기록과 결과는 이전되지 않는다.

## task_manager 0.1.0 · 2026-12-12

- 출처는 `shy020501/shared-components`의 `components/services/task_manager`다. 배포 기준 커밋은 `ec686b9a88f015e25d555d7bd9579d406c53c211`다. Git에 보존한 로컬 기준본이며 패키지 서버에 발행하지 않았다.
- 최초 버전은 Python 3.10 이상에서 표준 라이브러리만 사용한다. 다른 Component 의존성은 없다. [공개 계약](README.md#공개-인터페이스)은 필수 동시 실행 상한을 받는 `LocalTaskManager`와 진행률 0에서 시작하는 `Snapshot`이다. 조회, 취소 요청, 새 ID 재시도 및 비동기 종료를 지원한다. 작업 실패 코드는 `task_failed`다.
- 기준 wheel은 `shared_components_task_manager-0.1.0-py3-none-any.whl`이다. SHA-256은 `995aca0253d8038afd993b4d94154435a268ba1e38c4ad91c20259d7fa7eb65d`다. Ubuntu 22.04 x86-64, CPython 3.10.12, build 1.6.1, Hatchling 1.33.0과 기준 커밋의 루트 `requirements-dev.txt` 제약을 사용했다.
- 소스 복사 대상은 `src/shared_task_manager`의 `__init__.py`와 `py.typed`다. 해당 디렉터리의 Git tree ID는 `8c58e721a594022d66fa1b4cedbdf1566626bb64`다.

최초 배포 전 검토에서 예외 그룹으로 종료된 작업의 실패 처리와 자기 취소 직후 반환한 작업의 상태를 바로잡았다. 실제 asyncio 작업의 종료 결과를 기준으로 예외를 회수하고, 취소를 처리한 뒤 정상 반환한 경우에는 성공을 유지한다. 팩토리 해제 시점에 호스트가 같은 ID를 다시 조회해도 완료된 상태를 읽을 수 있도록 상태와 작업 핸들을 먼저 확정한다. 위 커밋과 체크섬은 수정된 wheel에 적용한다. 소스 배포본(sdist)은 이 이력이 반영된 커밋에서 만들어야 README와 함께 최신 이력이 포함된다.

### 검증 범위

Ubuntu x86-64의 CPython 3.10.12에서 개별 테스트 32개와 독립 예제를 확인했다. 원본과 네트워크를 가린 호스트에서 wheel과 소스 복사 예제를 각각 실행했다. Linux amd64 소비자 컨테이너에서는 CPython 3.13.18, UID/GID 10001, 읽기 전용 루트, 네트워크 차단 조건으로 wheel 설치본에서 혼합 예외 그룹을 포함한 테스트 34개를 통과했다. 즉시 실행 팩토리(`asyncio.eager_task_factory`)에서 예외 그룹, 자기 취소 후 즉시 반환, 취소 처리 후 정상 반환을 각각 25회 확인했다. 팩토리 해제 중 재조회도 직접 조회, 완료 콜백, 종료 경로에서 각각 10회 확인했다. 호스트 전용 볼륨으로 ID 하나만 전달한 뒤 같은 컨테이너를 재시작해 [이전 ID 조회](tests/restart_probe.py)가 `KeyError`로 끝나는지 확인했다. 다른 OS·CPU 및 모든 Python 버전 조합은 검증하지 않았다.

### 복원과 롤백

저장소 루트에서 다음 명령으로 원래 브랜치를 유지하면서 지정한 버전을 재빌드한다. 해시가 다르면 설치를 중단하고 기준 커밋과 도구 환경을 확인한다.

```sh
rev=ec686b9a88f015e25d555d7bd9579d406c53c211
path=components/services/task_manager
test "$(git rev-parse "$rev:$path/src/shared_task_manager")" = 8c58e721a594022d66fa1b4cedbdf1566626bb64 || exit 1
restore=$(mktemp -d)
mkdir "$restore/source"
git archive "$rev:$path" | tar -xf - -C "$restore/source"
git show "$rev:requirements-dev.txt" > "$restore/constraints.txt"
(
  set -e
  cd "$restore"
  python3.10 -m venv builder
  builder/bin/python -m pip install -c constraints.txt build hatchling
  builder/bin/python -m build --wheel --no-isolation --outdir . source
  wheel=shared_components_task_manager-0.1.0-py3-none-any.whl
  printf '%s  %s\n' 995aca0253d8038afd993b4d94154435a268ba1e38c4ad91c20259d7fa7eb65d "$wheel" | sha256sum -c -
  python3.10 -m venv host
  host/bin/python -m pip install --no-index "$wheel"
  host/bin/python -m pip check
  host/bin/python -I source/examples/basic.py
)
```

소스 방식은 위 tree ID를 대조한 뒤 `$restore/source/src/shared_task_manager`를 새 호스트의 import 경로로 복사하고 필요한 로컬 패치를 별도로 적용한다. 소비자는 사용한 wheel과 체크섬 또는 소스 커밋·패치, 호스트 잠금 파일을 함께 보관한다.

이 버전으로 롤백할 때는 기존 관리자의 신규 등록을 중단하고 `await close()`로 정리한 뒤 복원한 환경의 예제와 호스트 테스트를 확인하고 교체한다. 이전 작업 기록은 복구되지 않는다. 외부 부작용은 재실행 전에 호스트에서 확인한다. 첫 배포여서 이보다 앞선 호환 버전이나 마이그레이션 절차는 없다.

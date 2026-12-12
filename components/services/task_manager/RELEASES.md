# Local Task Manager 배포 이력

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

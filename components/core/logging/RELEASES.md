# Logging 배포 이력

## 0.1.0 · 2026-12-12

- 출처는 `shy020501/shared-components`의 `components/core/logging`이다. 기준 소스 커밋은 `667cbed03f830c8198bcce6471147dc65cdbaf63`이다. 외부 패키지 레지스트리에 발행하지 않은 로컬 기준본으로 Git 이력에서 복원한다.
- [공개 계약](README.md#공개-인터페이스)은 `shared_logging.create_logger`, `Logger`와 그 메서드 `log`, `close`다. 기본 수준 INFO, 기본 대상 표준 오류, 기본 마스킹 키 password·token·authorization·cookie를 사용한다. 입력과 직렬화 오류, 출력 예외, 종료 후 호출 오류는 [실패 처리](README.md#마스킹과-실패-처리)를 따른다.
- Python 3.10 이상이며 런타임 외부 패키지와 다른 Component 의존성이 없다. 최초 버전이므로 이전 API에서 이행할 사항은 없다.
- 소스 복사 대상은 `src/shared_logging/__init__.py`와 `src/shared_logging/py.typed`다. `src/shared_logging`의 Git tree ID는 `9c5f2e9d6af28b3cee0cfdb6f9280011840f351a`다.
- 기준 wheel은 `shared_components_logging-0.1.0-py3-none-any.whl`이고 SHA-256은 `8a07d3b9d7adc4ddcd78eb3ef33527241dc7e6e763eaa8dcb5a50409040634a2`이다. README가 배포 메타데이터에 포함되므로 문서가 바뀐 재빌드도 별도 산출물로 관리한다.
- Ubuntu 22.04 x86-64, CPython 3.10.12, build 1.6.1, Hatchling 1.33.0과 기준 커밋의 `requirements-dev.txt` 제약으로 빌드했다. 두 반입 방식은 Linux에서 원본과 네트워크를 가리고 실행했다. Docker에서는 Linux amd64, CPython 3.13.18, UID/GID 10001, 읽기 전용 루트, 네트워크 차단 상태로 wheel 예제를 확인했다. 다른 OS와 전체 Python 버전 조합은 미검증이다.

### 복원과 롤백

저장소 루트의 POSIX 셸에서 아래 명령으로 별도 디렉터리에 복원한다. 빌드 도구 설치에는 패키지 공급원이 필요하다. 해시가 다르면 설치를 중지하고 기준 커밋과 빌드 환경을 대조한다.

```sh
set -eu
revision=667cbed03f830c8198bcce6471147dc65cdbaf63
restore=$(mktemp -d)
mkdir "$restore/source"
git archive "$revision:components/core/logging" | tar -xf - -C "$restore/source"
test "$(git rev-parse "$revision:components/core/logging/src/shared_logging")" = 9c5f2e9d6af28b3cee0cfdb6f9280011840f351a
git show "$revision:requirements-dev.txt" > "$restore/constraints.txt"
python3 -m venv "$restore/builder"
"$restore/builder/bin/python" -m pip install -c "$restore/constraints.txt" build hatchling
"$restore/builder/bin/python" -m build --wheel --no-isolation -o "$restore" "$restore/source"
(
  cd "$restore"
  wheel=shared_components_logging-0.1.0-py3-none-any.whl
  printf '%s  %s\n' 8a07d3b9d7adc4ddcd78eb3ef33527241dc7e6e763eaa8dcb5a50409040634a2 "$wheel" | sha256sum -c -
  python3 -m venv host
  host/bin/python -m pip install --no-index "$wheel"
  host/bin/python -m pip check
  host/bin/python -I source/examples/basic.py
)
```

소스 방식은 위에서 확인한 `$restore/source/src/shared_logging`을 새 호스트의 import 경로에 복사한다. 롤백할 때는 이전 wheel과 해시 또는 소스 tree ID와 로컬 패치, 호스트 잠금 파일을 함께 복원한다. 별도 환경에서 예제와 호스트 테스트를 통과한 뒤 기존 로거를 닫고 앱을 교체한다. 이미 기록한 로그는 보존한다.

# Error Handler 배포 이력

## error_handling 0.1.0 · 2026-12-12

`shy020501/shared-components`의 `components/core/error_handling`에서 제공하는 첫 버전이다.
로컬 기준본으로 외부 레지스트리에 발행하지 않았다. Git 이력에서 재빌드하며 바이너리는 저장소에 넣지 않는다.

| 항목 | 기준값 |
| --- | --- |
| 구현 커밋 | `854c5a4348ab4b45175a9081068699930e2533a6` |
| 복사 대상 | `src/shared_error_handling`의 `__init__.py`, `py.typed` |
| 복사 대상 Git tree ID | `8aea8a29748132f645abf69a40218de489bd7197` |
| wheel | `shared_components_error_handling-0.1.0-py3-none-any.whl` |
| SHA-256 | `59ced087d693543ee91c8fd8a937810c3729053a3f5d40237eb5a75906fc34d4` |
| 빌드 | Ubuntu 22.04 x86-64, CPython 3.10.12, build 1.6.1, Hatchling 1.33.0, 기준 커밋의 `requirements-dev.txt` |

Python 3.10 이상에서 외부 런타임 의존성 없이 [공개 API](README.md#공개-인터페이스)를 제공한다.
`AppError`는 400~599 상태를 받으며 기본값은 400이다. `to_response`는 선택적인 요청 ID를 포함할 수 있다.
알 수 없는 예외에는 500과 고정 `internal_error`를 반환한다. 타입과 값 오류는 각각 `TypeError`, `ValueError`다.
상태로 전달한 `HTTPStatus`는 내장 정수로 변환한다. 하위 클래스도 생성자가 검증한 값을 사용하며
기반 생성자를 거치지 않은 예외는 고정 500으로 처리한다. 최초 도입 시 이전 버전에서 이행할 작업은 없다.

### 검증 범위

- Ubuntu 22.04 x86-64, CPython 3.10.12에서 기준 커밋을 다시 빌드해 wheel 해시와 설치 파일을 대조했다.
  FastAPI 없이 Core 테스트 75개와 기본 예제가 통과했다. 원본을 가린 wheel과 소스 복사 환경에서도 기본 예제를 확인했다.
- Linux amd64 소비자 이미지에서 CPython 3.13.18, UID/GID 10001, 읽기 전용 루트,
  외부 네트워크와 마운트 없이 FastAPI·HTTPX가 없는 환경에서 Core 시험 75개와 기본 예제를 확인했다.
- 위 두 Python 환경에서 독자적인 생성자를 가진 하위 클래스의 얕은 복사, 깊은 복사, pickle 왕복과
  단일 작업 프로세스의 예외 전달을 확인했다. 인스턴스 사전과 상속된 일반·비공개 슬롯의 값이
  유지됐다. 호스트가 주문 ID와 재시도 여부를 읽고 같은 프로세스 풀에서 다음 작업을 완료했다.
- 같은 Docker 이미지의 별도 가상환경에서 FastAPI 0.168.0과 HTTPX 0.29.0을 사용했다.
  [선택 연동 시험](tests/fastapi_integration.py) 1개와 호스트 예제가 통과했다.
  Uvicorn 0.56.0에서 루프백 임의 포트로 200·404·500 응답과 서버 종료도 확인했다.
  슬롯이 있는 예외를 복원해도 주문 ID를 노출하지 않고 404를 유지했고 초기화하지 않은 하위 클래스는 고정 500을 반환했다.
  선택 연동은 Python 3.11 이상이 필요하다. 다른 OS와 모든 Python 버전 조합은 시험하지 않았다.

### 복원과 롤백

저장소 루트에서 아래 POSIX 셸 명령으로 별도 디렉터리에 기준본을 복원한다.

```sh
revision=854c5a4348ab4b45175a9081068699930e2533a6
component=components/core/error_handling
restore=$(mktemp -d)
mkdir "$restore/source"
git archive "$revision:$component" | tar -xf - -C "$restore/source"
git show "$revision:requirements-dev.txt" > "$restore/build-constraints.txt"
git rev-parse "$revision:$component/src/shared_error_handling"
python3 -m venv "$restore/builder"
"$restore/builder/bin/python" -m pip install -c "$restore/build-constraints.txt" build hatchling
"$restore/builder/bin/python" -m build --wheel --no-isolation --outdir "$restore" "$restore/source"
(
  cd "$restore" || exit 1
  printf '%s  %s\n' 59ced087d693543ee91c8fd8a937810c3729053a3f5d40237eb5a75906fc34d4 \
    shared_components_error_handling-0.1.0-py3-none-any.whl | sha256sum -c -
)
```

tree ID와 체크섬을 위 표와 대조한다. 다르면 설치를 중단하고 커밋, 빌드 도구와 출처를 확인한다.
README도 wheel 메타데이터에 포함되므로 다른 커밋에서 빌드한 파일은 따로 관리한다.
롤백할 때는 새 환경에 보관한 wheel이나 검증한 복원본을 설치한다. 소스 방식이면
`$restore/source/src/shared_error_handling`을 새로 복사하고 소비자의 패치를 별도로 적용한다.
호스트의 당시 잠금 파일을 복원하고 [검증 절차](README.md#검증)와 호스트 시험을 통과한 뒤 교체한다.
첫 도입 자체를 취소할 경우 이전 호스트 배포본과 오류 핸들러 구성을 함께 복원한다.

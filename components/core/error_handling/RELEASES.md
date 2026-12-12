# Error Handler 배포 이력

## error_handling 0.1.0 · 2026-12-12

`shy020501/shared-components`의 `components/core/error_handling`에서 제공하는 첫 버전이다.
로컬 기준본으로 외부 레지스트리에 발행하지 않았다. Git 이력에서 재빌드하며 바이너리는 저장소에 넣지 않는다.

| 항목 | 기준값 |
| --- | --- |
| 구현 커밋 | `eec92ef4ba713f5d30170df3045a369dbebd1206` |
| 복사 대상 | `src/shared_error_handling`의 `__init__.py`, `py.typed` |
| 복사 대상 Git tree ID | `321e845c4517837a00ddc843922d16190a94d9af` |
| wheel | `shared_components_error_handling-0.1.0-py3-none-any.whl` |
| SHA-256 | `e9aeecd9fa027659e3c037ca08514afaf43a756683341d19991fc51087683fc0` |
| 빌드 | Ubuntu 22.04 x86-64, CPython 3.10.12, build 1.6.1, Hatchling 1.33.0, 기준 커밋의 `requirements-dev.txt` |

Python 3.10 이상에서 외부 런타임 의존성 없이 [공개 API](README.md#공개-인터페이스)를 제공한다.
`AppError`는 400~599 상태를 받으며 기본값은 400이다. `to_response`는 선택적인 요청 ID를 포함할 수 있다.
알 수 없는 예외에는 500과 고정 `internal_error`를 반환한다. 타입과 값 오류는 각각 `TypeError`, `ValueError`다.
최초 도입 시 이전 버전에서 이행할 작업은 없다.

### 검증 범위

- Ubuntu 22.04 x86-64, CPython 3.10.12에서 기준 커밋을 다시 빌드해 wheel 해시와 설치 파일을 대조했다.
  FastAPI 없이 기본 예제를 실행했고 원본을 가린 wheel과 소스 복사 환경에서도 확인했다.
- FastAPI 0.162.5와 HTTPX 0.29.0에서 HTTP 응답을 포함한 테스트 60개가 통과했다.
  FastAPI가 가져온 OpenTelemetry 1.46.1에서 사용 중단 경고가 한 건 있었다.
  추가로 Uvicorn 0.54.0에서 루프백 임의 포트로 200·404·500 응답과 서버 종료를 확인했다.
- Linux amd64 소비자 이미지에서 CPython 3.13.18, UID/GID 10001, 읽기 전용 루트,
  네트워크와 마운트 없이 wheel과 기본 예제를 확인했다. 다른 OS와 모든 Python 버전 조합은 시험하지 않았다.

### 복원과 롤백

저장소 루트에서 아래 POSIX 셸 명령으로 별도 디렉터리에 기준본을 복원한다.

```sh
revision=eec92ef4ba713f5d30170df3045a369dbebd1206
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
  printf '%s  %s\n' e9aeecd9fa027659e3c037ca08514afaf43a756683341d19991fc51087683fc0 \
    shared_components_error_handling-0.1.0-py3-none-any.whl | sha256sum -c -
)
```

tree ID와 체크섬을 위 표와 대조한다. 다르면 설치를 중단하고 커밋, 빌드 도구와 출처를 확인한다.
README도 wheel 메타데이터에 포함되므로 다른 커밋에서 빌드한 파일은 따로 관리한다.
롤백할 때는 새 환경에 보관한 wheel이나 검증한 복원본을 설치한다. 소스 방식이면
`$restore/source/src/shared_error_handling`을 새로 복사하고 소비자의 패치를 별도로 적용한다.
호스트의 당시 잠금 파일을 복원하고 [검증 절차](README.md#검증)와 호스트 시험을 통과한 뒤 교체한다.
첫 도입 자체를 취소할 경우 이전 호스트 배포본과 오류 핸들러 구성을 함께 복원한다.

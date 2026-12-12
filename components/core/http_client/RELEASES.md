# HTTP Client 배포 이력

## http_client 0.1.0 · 2026-12-12

첫 독립 버전이다. `shy020501/shared-components`의 `components/core/http_client`를 기준으로 한다. 기준 커밋과 아래 해시를 Git 이력에 보존한다. wheel은 로컬 재현용이며 외부 레지스트리에 발행하지 않았다.

| 기준 | 값 |
| --- | --- |
| 구현 커밋 | `847ba0178d5994983351d9adab4bd12c7c3e86ee` |
| `src/shared_http_client` Git tree | `60ce3914fac3204982855627e0f9a4113b0f4a82` |
| wheel | `shared_components_http_client-0.1.0-py3-none-any.whl` |
| SHA-256 | `d53e3789814f84cc48f23490aee88c0bf5a66adc075848f3b6c30e79af8c6314` |
| 빌드 | Ubuntu 22.04 x86-64, CPython 3.10.12, build 1.6.1, Hatchling 1.33.0, 기준 커밋의 `requirements-dev.txt` |
| 런타임 | Python >=3.10, HTTPX >=0.28.1,<0.29, HTTPcore ==1.0.9, 필수 Component 없음 |

`HttpClient`와 `AsyncHttpClient`는 필수 `timeout`과 기본 `max_attempts=1`을 사용한다. 선택 인자 `headers`와 `transport`는 기본 `None`이다. 실패는 `HttpClientError`의 `timeout`, `transport`, `status`로 구분한다. 최초 도입 시 [공개 계약과 제약](README.md#공개-계약)을 확인한다. 이전 버전에서 이행할 사항은 없다.

첫 배포 전 검토에서 반복 취소 중 풀 반환, 호출자 예외 연결, 읽기 실패와 종료 실패의 우선순위를 수정했다. 두 모델의 단계별 제한을 최대 2,147,483초로 통일하고 성공 응답에 마지막 전송의 `elapsed`를 제공한다. 재검증에서 확인한 응답 헤더 대기 중 반복 취소도 첫 취소만 전달하도록 수정했다. 이전 후보의 해시와 소스 정보는 Git 이력 `a8a4f3ea8cba01420453deb3dd0b7862e1ab155c`와 `306580026f919c44be458f6dbf10b3f3db9757b8`에 남아 있다. 복원에는 위 수정본을 사용한다.

### 검증과 복원

HTTPX 0.28.1과 HTTPcore 1.0.9에서 기준 wheel을 두 번 빌드해 바이트 단위로 대조했다. CPython 3.10.12에서 복원한 wheel의 모의 시험 166건과 별도 루프백 시험 19건이 통과했다. Docker Linux amd64, CPython 3.13.18의 빌드 단계에서도 같은 185건이 통과했다. 최종 이미지에서 UID/GID 10001, 읽기 전용 루트, 네트워크·마운트 없이 wheel 예제를 확인했다. 다른 OS와 실제 외부 서비스는 검증하지 않았다.

저장소 루트의 POSIX 셸에서 기준 커밋을 새 디렉터리로 추출한다. 빌드 제약은 도구에만 적용한다.

```sh
set -eu
revision=847ba0178d5994983351d9adab4bd12c7c3e86ee
component=components/core/http_client
restore=$(mktemp -d)
test "$(git rev-parse "$revision:$component/src/shared_http_client")" = 60ce3914fac3204982855627e0f9a4113b0f4a82
mkdir "$restore/source"
git archive "$revision:$component" | tar -xf - -C "$restore/source"
git show "$revision:requirements-dev.txt" > "$restore/constraints.txt"
python3 -m venv "$restore/builder"
"$restore/builder/bin/python" -m pip install -c "$restore/constraints.txt" build hatchling
"$restore/builder/bin/python" -m build --no-isolation --wheel --outdir "$restore" "$restore/source"
(
  cd "$restore"
  wheel=shared_components_http_client-0.1.0-py3-none-any.whl
  printf '%s  %s\n' d53e3789814f84cc48f23490aee88c0bf5a66adc075848f3b6c30e79af8c6314 "$wheel" | sha256sum -c -
)
```

해시가 다르면 설치를 중단하고 도구와 출처를 확인한다. 소스 복사는 추출된 `src/shared_http_client/`의 `__init__.py`와 `py.typed`를 함께 복구한다. 소비자는 전달받은 wheel과 체크섬, 버전별 런타임 잠금과 로컬 패치를 보관한다. 롤백할 때는 이전 배포의 별도 환경에 확인한 wheel 또는 원본 소스와 당시 잠금을 복원하고 예제·호스트 시험을 통과한 뒤 전환한다. 최초 도입을 취소하면 도입 전 호스트 버전으로 되돌린다.

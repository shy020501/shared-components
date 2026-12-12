# HTTP Client 배포 이력

## http_client 0.2.0 · 2026-12-13

`shy020501/shared-components`의 `components/core/http_client`에서 재현한다. 외부 레지스트리에 발행하지 않은 로컬 기준본으로, Git 이력에 소스와 빌드 조건을 보존한다.

| 기준 | 값 |
| --- | --- |
| 구현 커밋 | `c7ca1c232bcf7643f9fa91b2c75a18f1fc140da8` |
| `src/shared_http_client` Git tree | `5be447425eb994e69aa323d2ee25f3debca99cf2` |
| wheel | `shared_components_http_client-0.2.0-py3-none-any.whl` |
| SHA-256 | `f54d44cc593f716925aa49de4152437f3bdc8b30d33ddf56bb419f4d3903a900` |
| 빌드 | Ubuntu 22.04 x86-64, CPython 3.13.18, build 1.6.1, Hatchling 1.33.0, 구현 커밋의 `requirements-dev.txt` |
| 런타임 | Python >=3.10, HTTPX >=0.28.1,<0.29, HTTPcore ==1.0.9, 필수 Component 없음 |

두 클라이언트에 [스트림과 응답 한도](README.md#스트림과-응답-한도)를 추가했다. `content`로 요청 반복자를 넘기고 `stream`과 `StreamResponse.body`로 한 번만 읽는 응답을 받을 수 있다. `max_response_bytes` 초과 시 `HttpClientError.kind`는 `too_large`다. 새 인자는 모두 기본 `None`이며 기존 버퍼 호출, 단계별 타임아웃, 재시도 기본값과 의존성은 유지한다. 기존 소비자는 코드 변경 없이 패키지 또는 두 소스 파일과 호스트 잠금을 교체할 수 있다. 새 경로에서는 요청 반복자 소유권, 응답 컨텍스트, 압축 형식과 부분 소비 시 부작용을 확인한다.

초기 후보에서는 비동기 주입 전송과 반복자의 실행 문맥이 끊기고 일반 awaitable을 반환하는 `aclose()`가 실패했다. 수정본은 한 요청의 전송·읽기·종료를 같은 asyncio 작업에서 수행하고 반복자의 종료 결과를 기다린다. 초기 후보의 구현 커밋 `2bd6975c4ce9cd1398cea7fae9b179e595be2f9f`와 해시·소스 기록은 이력 커밋 `858f7d7a269ed7ae8edd526809a90641df15fbf6`에 보존했다.

추가 검토에서 읽기 중단을 처리하고 스트림을 닫을 때 호출자의 취소가 사라지는 문제를 수정했다. 또 양쪽 스트림 모두 원본 헤더의 독립 사본을 제공해 중계용 헤더를 편집해도 디코딩과 한도 판정이 유지된다. 직전 후보 `fad30abce879fdc0572c99c06b4c617aac6870bd`의 해시와 소스 정보는 이력 커밋 `d4c6e9d02f95136e8d18ccee54d638cf2ad43ea0`에 남아 있다. 복원에는 위 수정본을 사용한다.

### 0.2.0 검증과 복원

HTTPX 0.28.1과 HTTPcore 1.0.9로 wheel과 소스 복사 각각 기본 시험 236건, 실제 루프백 58건과 예제를 확인했다. wheel의 별도 송수신 2건은 동기·비동기 각각 64 MiB씩 양방향으로 보내 해시와 점진적 전달을 확인했다. Linux에서 서버 포함 최대 RSS 증가량은 각각 4.125 MiB와 4.5 MiB였다. 같은 조건의 측정 예이며 메모리 상한 보장은 아니다. 기준선 `63b412d1b7fe70e5b5528311dd42295c07a01597`의 CLI를 변경 없이 로컬과 Linux amd64 컨테이너에서 실행했다. 컨테이너는 임시 빌드 사본에서 HTTP wheel과 해당 잠금 행만 교체하고 UID/GID 10001, 읽기 전용 루트, 외부 네트워크 차단 상태로 확인했다. 다른 Python 버전·OS·외부 서비스는 이번에 검증하지 않았다.

저장소 루트에서 별도 환경에 복원한다. 두 사본에서 재빌드한 wheel과 그 안의 두 소스 파일을 대조했다.

```sh
set -eu
revision=c7ca1c232bcf7643f9fa91b2c75a18f1fc140da8
component=components/core/http_client
test "$(git rev-parse "$revision:$component/src/shared_http_client")" = 5be447425eb994e69aa323d2ee25f3debca99cf2
restore=$(mktemp -d)
umask 022
mkdir "$restore/source"
git archive "$revision:$component" | tar -xf - -C "$restore/source"
git show "$revision:requirements-dev.txt" > "$restore/constraints.txt"
python3.13 -m venv "$restore/builder"
"$restore/builder/bin/python" -m pip install -c "$restore/constraints.txt" build hatchling
"$restore/builder/bin/python" -m build --no-isolation --wheel --outdir "$restore" "$restore/source"
(
  cd "$restore"
  wheel=shared_components_http_client-0.2.0-py3-none-any.whl
  printf '%s  %s\n' f54d44cc593f716925aa49de4152437f3bdc8b30d33ddf56bb419f4d3903a900 "$wheel" | sha256sum -c -
  builder/bin/python -m zipfile -e "$wheel" unpacked
  diff -r source/src/shared_http_client unpacked/shared_http_client
)
```

불일치하면 설치를 중단하고 기록을 다시 확인한다. 소스 복사는 위에서 추출한 `src/shared_http_client/`의 `__init__.py`와 `py.typed`를 함께 사용한다. 배포 시에는 wheel과 체크섬, 런타임 잠금, 호스트 패치를 버전별로 보관한다. 롤백은 새 인자와 스트림을 사용하기 전의 소비자 코드와 아래 0.1.0 원본 및 당시 호스트 잠금을 별도 환경에 복원하고 예제와 소비자 시험 후 전환한다.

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

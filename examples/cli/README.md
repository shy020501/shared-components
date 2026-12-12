# 로컬 재고 조회 CLI

[main.py](main.py)는 [Configuration](../../components/core/configuration/README.md)으로 두 환경변수를 검증하고 [HTTP Client](../../components/core/http_client/README.md)로 로컬 API를 한 번 조회한다. 표준 출력에는 결과 또는 [Error Handler](../../components/core/error_handling/README.md)의 오류 본문을, 표준 오류에는 [Logging](../../components/core/logging/README.md)의 UTC JSON 이벤트를 각각 한 줄로 쓴다.

## 실행 계약

- `INVENTORY_PORT`는 1~65535, `INVENTORY_ITEM`은 1~999999 사이의 정수다. 둘 다 필수이며 다른 `INVENTORY_` 설정은 거부한다. 신뢰하는 로컬 서비스의 포트만 지정한다.
- `GET http://127.0.0.1:{port}/items/{item}`의 2xx 본문은 요청한 정수 `item`과 0~999999 사이의 정수 `count`를 담은 UTF-8 JSON 객체여야 한다. 추가 필드 안에서도 비표준 숫자 `NaN`, `Infinity`, `-Infinity`는 거부한다. 추가 필드에 있는 `"NaN"` 같은 문자열은 허용한다. `item`과 `count`는 공개 데이터다. 다른 필드는 출력하지 않는다.
- 단계별 제한은 2초이며 리디렉션과 재시도는 없다. 작은 응답 전체가 메모리에 들어와야 한다. 실행이 끝나면 연결 풀과 로거를 닫는다. 파일, 영속 볼륨, 인증 정보는 필요 없다.

| 상황 | 종료 코드 | 표준 출력 | 로그 |
| --- | --- | --- | --- |
| 성공 | 0 | 예를 들어 `{"item":1,"count":7}` | INFO `lookup_succeeded`와 품목 번호 |
| HTTP 상태 또는 전송 오류 | 1 | `error.code`가 `lookup_failed`인 오류 본문 | ERROR `lookup_failed`, 상태 502와 오류 코드 |
| JSON·자료형·품목 불일치 | 1 | `error.code`가 `invalid_response`인 오류 본문 | ERROR `lookup_failed`, 상태 502와 오류 코드 |
| 잘못된 설정 | 2 | `{"error":{"code":"invalid_settings","message":"Check inventory settings."}}` | ERROR `lookup_failed`, 상태 400과 오류 코드 |

로그의 상태는 CLI가 정한 오류 분류다. 원격 오류 본문·헤더, 입력 문자열과 예외 메시지를 기록하지 않는다.

## 별도 파일 전송 시험

[verify_stream.py](verify_stream.py)는 재고 조회와 별개로 [HTTP Client 0.2.0의 스트림](../../components/core/http_client/README.md#스트림과-응답-한도)을 사용한다. 아래 격리 검증에 포함되며, 현재 잠금으로 설치한 호스트에서 `host/bin/python -I -B verify_stream.py`로 따로 실행할 수 있다. HTTP Client 외에 다른 Component를 호출하지 않는다. 재고 조회의 환경변수, 출력과 파일 권한 요구사항은 그대로다.

- 임시 디렉터리에 32 MiB 이상의 여유 공간이 필요하다. 루프백 서버는 첫 블록을 보낸 뒤 소비자가 파일에 쓰고 버퍼를 비울 때까지 최대 5초 기다린다. 소비자는 단계별 제한 10초로 `client.stream`을 열고 `response.body`를 순서대로 파일에 쓴다. 전송을 마치면 파일을 다시 나눠 읽어 크기와 SHA-256을 송신 측과 대조한다.
- 정상 응답은 `max_response_bytes`와 같은 33,554,432바이트다. SHA-256은 `23e725cac5fd7866ef5fdc8c3cfa150bd9e9d43ae9f5b460799af0f3c517c0a3`이다. 실패 두 건은 64 KiB를 전송한 뒤 연결을 끊거나 한도보다 1바이트 더 보낸다. 각각 `transport`와 `too_large`를 확인한다.
- 세 경로 모두 GET은 한 번씩이다. 파일은 호스트가 소유하며 성공·실패 모두 닫고 삭제한다. 각 요청 후 빈 디렉터리를 확인한다. 영속 저장, 재개, Storage 결합이나 프로세스 강제 종료 후 복구는 이 시험의 범위 밖이다.

## 격리 검증

Linux x86-64, CPython 3.13.18, venv, bubblewrap과 사용자·네트워크 네임스페이스, Docker Engine과 Compose가 필요하다. 아래 Bash 명령은 저장소 루트에서 시작한다. 준비할 때만 패키지 공급원과 기본 이미지에 접근한다.

```bash
(
  set -euo pipefail
  umask 022
  work=$(mktemp -d)
  export PIP_CACHE_DIR="$work/cache" TMPDIR="$work"
  mkdir "$work/source"
  git archive HEAD | tar -xf - -C "$work/source"
  cd "$work/source"
  python3.13 -m venv "$work/tools"
  . "$work/tools/bin/activate"
  python -m pip install -r requirements-dev.txt
  python -m pip check
  python scripts/verify_portability.py --integration cli
  python examples/cli/verify_docker.py
)
```

조합 검사는 [네 항목](components.txt)의 wheel과 호스트 모델에 직접 필요한 [Pydantic 제약](requirements.txt)을 함께 해석한다. 설치 후 원본과 빌드 경로를 가리고 [verify.py](verify.py)를 실행한다. 검증기는 루프백 포트 0으로 서버를 시작하고 CLI 프로세스 21개를 순서대로 실행한다. GET 13건으로 정상 조회, 503, 연결 단절, 302의 후속 요청 차단, 품목·자료형·JSON 오류를 확인한다. 설정 시험 8건은 필수값 누락, 미등록 키, 범위와 형식 오류를 요청 전에 거부하는지 확인한다. 매번 종료 코드, 두 출력의 줄 경계·JSON·임의 표식 비노출을 검사한다. 예상 밖의 경로는 원문을 남기지 않고 404로 응답하며 요청 목록 검사가 실패한다. 이후 별도 프로세스에서 위 파일 전송 시험을 실행한다. 실제 외부 서비스에는 접속하지 않는다.

[Docker 검증](verify_docker.py)은 전용 임시 컨텍스트에서 [이미지](Dockerfile)를 빌드한다. 빌드 중 가상환경에 체크섬을 검증한 wheel만 오프라인 설치한다. [Compose](compose.yaml)는 매번 다른 프로젝트와 이미지로 같은 시험을 실행하고 종료 상태와 격리를 검사한 뒤 정리한다. 최종 환경은 UID/GID 10001, 읽기 전용 루트, 호스트 마운트와 볼륨 없음, 루프백 전용이다. 검증용 컨테이너의 임시 파일은 자체 `/dev/shm`(64 MiB)에만 둔다.

## 현재 조합과 이전 고정본 복원

2026-12-13 검증한 CLI 커밋은 `877295e9133dcadc077593691aadf5ff891f32ae`다. 통합 커밋 `00b08435adf623c36f0c17bfb58ad78841fef79f`의 네 Component를 패치 없이 사용했다. [Component 잠금](components.lock)에서 [HTTP Client 배포 기록](../../components/core/http_client/RELEASES.md)의 구현 커밋 `c7ca1c232bcf7643f9fa91b2c75a18f1fc140da8`에 해당하는 0.2.0 wheel로 한 행만 교체했다. SHA-256은 `f54d44cc593f716925aa49de4152437f3bdc8b30d33ddf56bb419f4d3903a900`이다. Configuration·Error Handler·Logging 0.1.0과 [외부 런타임 11종](runtime.lock)은 유지했다.

동일한 Linux x86-64, CPython 3.13.18 환경에서 기준선 `63b412d1b7fe70e5b5528311dd42295c07a01597`과 이전 고정본은 기존 21건을 통과했다. 현재 조합은 외부 설치와 Docker에서 기존 21건과 파일 전송 3건을 통과했다. 두 고정본 모두 각 Component의 소스 파일을 wheel 내부 및 설치본과 바이트 단위로 대조했다.

### 이전 조합

2026-12-12 `shy020501/shared-components`의 CLI 복원 기준은 `cb880dd5d8c301c4e412cc95eb54880eaddd35b8`이다. 최초 후보 `e3ade642c09106377663a29b2a96e08507578612`에서 추가 필드의 비표준 숫자를 성공으로 처리하던 오류를 수정했다. 수정본은 `invalid_response`와 종료 코드 1을 반환한다. 시험 서버의 예외 출력과 설정·리디렉션 검사도 보완했다. 최초 후보와 수정본의 두 잠금과 Component 버전은 동일하다.

이전 조합의 네 항목은 모두 `components/core/<id>`의 0.1.0이며 로컬 패치는 없다. 당시 `components.lock`은 이 커밋에서 build 1.6.1과 Hatchling 1.33.0으로 만든 wheel의 버전과 SHA-256이다. [Configuration 최초 배포본](../../components/core/configuration/RELEASES.md)과는 README 메타데이터가 달라 wheel 해시가 다르다. [외부 런타임 잠금](runtime.lock)은 Linux x86-64, CPython 3.13용 wheel 11개의 버전과 SHA-256을 담는다.

### 잠금 설치

저장소 루트에서 실행한다. 이전 조합으로 롤백하려면 아래 `revision`만 `cb880dd5d8c301c4e412cc95eb54880eaddd35b8`로 바꾼다. 해당 커밋의 검증기는 파일 전송 시험 없이 재고 조회만 확인한다.

```bash
(
  set -euo pipefail
  revision=877295e9133dcadc077593691aadf5ff891f32ae
  umask 022
  work=$(mktemp -d)
  export PIP_CACHE_DIR="$work/cache" TMPDIR="$work"
  mkdir "$work/source" "$work/app"
  git archive "$revision" examples/cli requirements-dev.txt \
    components/core/{configuration,error_handling,http_client,logging} | tar -xf - -C "$work/source"
  cd "$work/source"
  python3.13 -m venv "$work/tools"
  "$work/tools/bin/python" -m pip install -c requirements-dev.txt build hatchling
  while read -r id; do
    "$work/tools/bin/python" -m build --wheel --no-isolation -o "$work/app/wheels" "components/core/$id"
  done < examples/cli/components.txt
  cp examples/cli/{main.py,verify.py,components.lock,runtime.lock} "$work/app/"
  if [[ -f examples/cli/verify_stream.py ]]; then
    cp examples/cli/verify_stream.py "$work/app/"
  fi
  cd "$work/app"
  "$work/tools/bin/python" -m pip download --only-binary=:all: --require-hashes -r runtime.lock -d wheels
  python3.13 -m venv host
  host/bin/python -m pip install --no-index --find-links=wheels --require-hashes -r components.lock -r runtime.lock
  host/bin/python -m pip check
  host/bin/python -I -B verify.py
  printf '%s\n' "$work/app"
)
```

마지막에 출력된 디렉터리에서 실제 로컬 서비스의 포트와 품목을 환경변수로 주입한 뒤 `host/bin/python -I -B main.py`를 실행한다. 보관한 wheel이 있으면 새로 빌드·다운로드하는 대신 해당 파일을 빈 `wheels/`에 복원한다. 해시가 다르면 설치를 중단하고 출처와 빌드 환경을 대조한다. 변경 시 새 커밋과 두 잠금을 함께 보관하고 조합·Docker 시험을 반복한다. 롤백은 이전 커밋과 잠금으로 새 환경을 복원해 검증한 후 전환한다. 다른 OS·CPU와 Python 버전은 별도 잠금과 검증이 필요하다.

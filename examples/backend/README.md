# 파일 작업과 완료 결과 조회

신뢰하는 단일 호출자가 파일을 보내고, 작업 상태와 완료본을 따로 조회하는 로컬 HTTP 예제다. [호스트](backend.py)가 [Database](../../components/core/database/README.md), [Storage](../../components/core/storage/README.md), [Local Task Manager](../../components/services/task_manager/README.md) 0.1.0을 조합한다. 세 패키지의 공개 API와 배포본은 그대로 사용한다.

## 요청과 수명

[HTTP 서버](api.py)는 `serve(backend)` 블록 동안에만 127.0.0.1의 빈 포트에서 실행된다. [실행 예](checks.py)의 `client`와 `basic`은 실제 HTTP로 요청한다. 요청 ID는 영숫자, 밑줄, 하이픈으로 된 1~64자이며 객체 키나 경로로 사용하지 않는다.

| 호출 | 결과 |
| --- | --- |
| `PUT /results/{request}` | `Content-Encoding` 헤더가 있으면 등록 전에 415로 거부한다. 헤더가 없는 원시 바이트를 임시 파일로 받으며 SHA-256과 크기를 계산한다. 등록 후 202와 JSON의 `task`를 반환한다. 재전송 시 새 작업 ID를 받는다. 같은 요청 ID로 다른 내용을 보내면 작업은 실패하며 원래 내용을 유지한다. |
| `GET /tasks/{task}` | 메모리에 있는 시도의 `status`, `progress`를 반환한다. 알 수 없거나 재기동 전의 ID는 404다. |
| `DELETE /tasks/{task}` | 최초 취소 요청을 수락했는지 `accepted`로 응답한다. 이미 완료된 파일을 삭제하지 않는다. |
| `GET /results/{request}` | DB가 완료를 확정한 경우에만 파일과 `Content-Length`, `X-SHA256`을 보낸다. 진행 중, 실패 또는 누락이면 404다. |

DB나 파일 작업에서 예기치 못한 오류가 나면 HTTP 응답과 서버 로그에 예외 원문을 넣지 않는다. 응답 전에는 500과 `internal error`를 반환하고, 다운로드를 이미 시작했으면 연결을 끊는다. 호출자는 크기와 해시를 확인한 뒤 완성본만 사용한다.

작업이 취소됐어도 DB 커밋이 성공했을 수 있다. 요청 ID로 결과를 확인하고 필요하면 같은 본문을 PUT으로 다시 보낸다. 재시도에 필요한 본문은 호출자가 보유한다. 서버는 이전 작업의 입력 파일과 작업 목록을 복원하지 않는다.

## 저장과 복구

1. 빈 전용 DB에 `migrate`로 첫 스키마를 적용한다. 볼륨 하나와 DB 하나를 같은 호스트에 계속 연결한다. `open_backend`는 볼륨 루트에 배타적 `flock`을 잡고 복구를 끝낸 뒤 요청을 받는다. 작업 슬롯은 하나다.
2. 요청 ID별 행에 크기, SHA-256, 새 UUID 키와 `writing`을 먼저 커밋한다. 객체 키는 유일하며 기존 객체를 덮어쓰지 않는다. 같은 내용의 완료 요청은 기존 키를 유지한다. `put_file` 뒤에 `stat`과 `download_to`로 크기와 해시를 대조하고, 해당 시도의 행을 `complete`로 바꿔 참조를 공개한다.
3. 트랜잭션 본문 오류·취소 시 Database가 롤백한다. COMMIT 중 예외는 결과가 미확정이다. 호스트는 동기 파일 작업의 종료를 기다리고, 새 트랜잭션의 조건부 UPDATE로 같은 요청과 키의 미완료 행만 `removing`으로 전환한다. 이 쓰기는 아직 확정되지 않은 게시 트랜잭션과 직렬화된다. 커밋 후 새 세션에서도 소유권과 정리 상태가 확인돼야 파일을 삭제한다. 확인할 수 없으면 파일을 보존한다.
4. 삭제가 끝나거나 이미 누락됐으면 같은 행을 `failed`로 바꾸고 키를 비운다. 정리 실패 시 남은 `writing`, `removing`을 다음 재시작이나 같은 요청의 재시도에서 처리한다. 시작 시 이전 프로세스가 남긴 호스트 전용 작업 폴더 및 Storage 규격의 소유 임시 파일만 따로 정리한다. DB에 기록이 없는 일반 파일은 삭제하지 않는다.

루트와 하위 `objects`, `scratch-<UUID>`는 이 호스트가 독점한다. 외부 작성자, 임의의 경로 변경, 다중 서버, 전원 장애나 볼륨 유실은 지원하지 않는다. 서버는 `open_backend` 안에서 `serve`를 열고 역순으로 닫는다. 종료가 시작되면 새 요청은 받지 않는다. 수신 소켓이 닫히기 전 핸들러에 도달한 신규 요청에는 503을 반환한다. HTTP 종료 제한 시간에 연결이 끊겨도 등록 전 PUT 쓰기와 다운로드를 포함한 기존 요청의 파일 작업과 정리가 끝날 때까지 기다린다. 이어서 작업 관리자를 닫고 임시 폴더 정리와 볼륨 잠금 해제를 마친 뒤 DB를 닫는다. 종료 대기자가 반복 취소돼도 각 정리가 끝난 뒤 취소를 전파하므로 동기 작업이 멈추면 종료도 지연된다. 인증, 할당량, 작업 이력 만료가 없는 시험용 서버이므로 외부에 공개하지 않는다. 전송 중 입력, 저장본, 검증용 복사본을 함께 둘 디스크가 필요하다.

## 독립 실행과 잠금

Linux x86-64, GIL 사용 CPython 3.13.18, venv와 pip, bubblewrap에서 확인했다. 호스트는 Python 3.13 이상과 SQLite 3.35 이상의 `RETURNING`을 사용한다. Storage가 요구하는 디렉터리 FD, 링크 비추적, 하드 링크와 원자적 교체가 가능한 POSIX 로컬 파일 시스템이 필요하다. Windows와 네트워크 파일 시스템은 지원하지 않는다. Docker용 [wheel 파일명과 해시](SHA256SUMS)는 Linux x86-64 CPython 3.13에 한정된다.

저장소 루트에서 Git 커밋을 새 비공개 디렉터리에 풀고 실행한다. [공통 검사 절차](../../docs/development/VALIDATION.md#원본-차단과-조합)는 원본과 네트워크를 가린 소비자에서 [세 항목](components.txt)의 wheel과 [호스트 의존성](requirements.txt)을 설치한다. [검증 진입점](verify.py)이 [런타임 잠금](runtime.lock)을 설치본과 대조하고 임시 파일 SQLite에서 HTTP 동작과 [보상 시험](failures.py), [종료·오류·압축 요청 시험](boundaries.py)을 실행한다. 저장소 도구 환경과 소비자 환경은 분리한다.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  umask 022
  git archive HEAD > "$work/source.tar"
  mkdir "$work/source"
  tar -xf "$work/source.tar" -C "$work/source"
  cd "$work/source"
  export PIP_CACHE_DIR="$work/pip" SC_NPM_CACHE="$work/npm"
  python3.13 -m venv "$work/tools"
  . "$work/tools/bin/activate"
  python -m pip install -r requirements-dev.txt
  python -m pip check
  python scripts/verify_portability.py --integration backend
  python examples/backend/verify_docker.py
)
```

Docker 시험은 Linux Docker Engine, Compose의 inline Dockerfile 지원, cgroup v2의 `memory.peak`, 이미지 및 PyPI 공급원, 여유 디스크 5 GiB 이상과 non-root 실행 권한이 필요하다. 공용 장비에서는 운영자가 지정한 잠금 파일로 마지막 명령을 직렬화한다.

[실행기](verify_docker.py)가 새 임시 폴더에 wheel 17개를 모아 SHA-256을 검사하고 [이미지](Dockerfile) 빌드 중 네트워크 없이 전용 venv에 설치한다. [Compose](compose.yaml)는 실행별 임의 프로젝트 이름과 전용 이미지, 내부 네트워크, DB와 파일 볼륨을 만든다. 공개 포트와 저장소 마운트는 없다. 비밀번호는 빌드 컨텍스트 밖에서 생성해 실행 시 파일로 전달한다. `DB_HOST`, `PASSWORD_FILE`, `STORAGE_ROOT`는 Compose가 주입한다. PostgreSQL과 소비자는 모두 non-root이며, 폐기할 시험 DB의 postgres 계정으로 DDL과 장애 주입을 수행한다. 실제 서비스에서는 마이그레이션 권한과 앱 권한을 분리한다.

[컨테이너 시험](exercise.py)은 다음을 확인한다.

- PostgreSQL 17.12 준비와 마이그레이션 후 동일한 HTTP·보상 시험을 실행한다. [PostgreSQL 시험](postgres.py)은 서버가 본문 SQL과 지연된 COMMIT을 실행 중인 것을 각각 관찰한 뒤 작업을 취소한다. 실제 COMMIT 성공 후 asyncpg에서 SQLAlchemy로 응답을 넘기는 지점의 오류와 취소도 따로 주입한다. 물리 네트워크를 차단하는 시험은 수행하지 않는다.
- 파일 공개 직전, 저장·검증 직후, DB 커밋 직후에 소비자에 SIGKILL을 보낸다. 종료 코드 137과 재기동 직후 DB 및 볼륨 상태를 확인한다. 복구 후 작업 ID 소실, 완료 키와 파일 권한 보존, 같은 요청 재시도, DB 행과 전체 파일 목록 및 해시 일치를 검사한다.
- UID/GID 10001, 읽기 전용 루트, 메모리 256 MiB에서 크기별로 새 소비자를 띄운다. 64 MiB와 1 GiB를 최대 1 MiB 청크로 생성하고 HTTP로 왕복한다. 전송 중 404, 크기와 SHA-256, 최대 RSS 128 MiB 미만, OOM 0을 확인한다. cgroup 피크는 페이지 캐시까지 포함하며 설정한 한도를 순간적으로 넘을 수 있다.
- 종료 시 해당 프로젝트의 컨테이너, 두 볼륨, 내부 네트워크와 전용 이미지 태그를 정리한다. 실행기까지 강제 종료한 경우 출력된 프로젝트 이름으로 잔여 자원을 확인하고 그 실행의 자원만 정리한다.

## 복원과 변경

이 호스트의 최초 버전은 0.1.0이다. 위 명령에서 `HEAD`를 보존한 전체 호스트 커밋으로 바꾸면 소스와 두 잠금 입력, SHA-256 목록이 함께 복원된다. [Database](../../components/core/database/RELEASES.md), [Storage](../../components/core/storage/RELEASES.md), [Task Manager](../../components/services/task_manager/RELEASES.md)의 0.1.0 기준 wheel을 로컬 패치 없이 사용한다. 직접 재빌드한 wheel의 이름과 체크섬도 같아야 한다. 불일치 시 설치를 중단하고 빌드 도구, Python ABI와 출처를 확인한다.

업데이트 전에는 이전 커밋, 산출물과 체크섬, 잠금, 호스트 패치 및 같은 시점의 DB와 볼륨 백업을 보관한다. 새 외부 버전과 전이 의존성을 함께 해석해 `requirements.txt`를 고정하고, 세 로컬 패키지까지 포함한 `runtime.lock`과 대상 wheel의 `SHA256SUMS`를 함께 갱신한다. 격리된 사본에서 위 두 시험을 반복한다. 이 예제의 첫 마이그레이션은 빈 DB와 동일 스키마 재기동만 지원한다. 이전 운영 데이터의 자동 변환이나 복원은 제공하지 않는다.

### 0.1.0 복원 기록 · 2026-12-12

호스트 기준 커밋 `fec2d66460567ad06689d6aca3c6d0fd6dbfa9ff`의 `examples/backend`를 포함한 소스를 새 디렉터리에 복원했다. 별도 캐시로 위 두 명령을 실행해 wheel 17개와 설치 버전, HTTP·보상 및 재기동 동작을 확인했다. 최초 버전이므로 이전 호스트에서의 업그레이드는 시험할 대상이 없다. 빌드에는 CPython 3.13.18, build 1.6.1, Hatchling 1.33.0, Docker Engine 29.10.1과 Compose 5.8.1을 사용했다.

| SIGKILL 지점 | 복구 전 DB | 복구 전 파일 | 재전송 후 |
| --- | --- | --- | --- |
| 이름 공개 직전 | writing | 임시 파일만 존재 | 새 키로 완료 |
| 검증 직후 | writing | 저장본 존재 | 기존 시도 정리 후 새 키로 완료 |
| COMMIT 성공 직후 | complete | 저장본 존재 | 기존 키 유지 |

세 번 모두 종료 코드는 137이었다. 별도 취소 시험에서 본문과 COMMIT 실행 중 취소는 재조회 결과가 모두 `failed`였다. 실제 커밋이 끝난 뒤 응답 유실과 취소를 주입하면 모두 `complete`였다. COMMIT 중 취소 결과는 실행마다 달라질 수 있으므로 둘 중 어느 결과라도 DB와 파일이 일치해야 통과한다.

| 왕복 바이트 | SHA-256 | 최대 RSS (KiB) | cgroup 피크 (바이트) |
| ---: | --- | ---: | ---: |
| 67,108,864 | `cf9bded2791db47a5724d8196bc61c86d6ab6d11cbdd39dbbe1f46f334f342c7` | 75,872 | 268,435,456 |
| 1,073,741,824 | `f205ba75dbfb0cf8d6660153d90e68be380a9c0cb358b2a6a892009d8aa4c489` | 74,424 | 268,804,096 |

두 컨테이너 모두 `memory.max`는 268,435,456바이트였고 `oom`과 `oom_kill`이 0이었다. 1 GiB 전송 시 기록한 피크는 설정값보다 360 KiB 높았다.

### 0.1.1 · 2026-12-12

- 종료 대기자가 취소돼도 실제 쓰기와 정리가 끝날 때까지 볼륨 잠금을 유지한다. DB·파일 오류의 진단 정보를 HTTP 응답이나 서버 로그에 전달하지 않는다.
- 요청 자동 압축 해제를 끄고 `Content-Encoding`이 있는 PUT을 415로 거부한다. 압축 파일 자체를 저장하려면 이 헤더 없이 파일 바이트를 보낸다. 0.1.0으로 이미 압축 헤더를 사용해 보낸 결과는 호출자가 원본과 대조해야 한다. 변형된 완료본은 새 요청 ID로 다시 보낸다.
- 컴포넌트와 의존성 잠금, 스키마, 파일 배치는 그대로다. 위 기준 커밋의 0.1.0에서 생성한 파일 SQLite와 볼륨을 0.1.1로 열어 기존 파일 조회, 같은 요청의 키 보존, 새 요청 저장과 전체 참조 대조를 확인했다. PostgreSQL 버전 간 운영 데이터 이행은 시험하지 않았다.
- 파일 SQLite와 PostgreSQL 17.12에 위 회귀 시험을 적용했다. 입력 파일을 연 뒤 Storage 임시 파일 생성 직전 종료 대기자 두 번 취소, 정상·잘린 gzip 거부, 디버그 모드 DB 조회·입출력 실패와 응답 중단 후 재시도 및 전체 참조 대조가 통과했다. Compose 재시험은 위와 같은 크기와 해시, 최대 RSS 73,452 및 75,044 KiB, cgroup 피크 266,444,800 및 268,521,472바이트, OOM 0이었다.

### 0.1.2 · 2026-12-12

HTTP 종료 제한 시간이 지난 뒤에도 진행 중인 요청의 처리와 파일 작업이 끝나기 전에 잠금이 풀리지 않도록 수정했다. 0.1.1에서 변경된 응답은 종료를 시작한 뒤 도착한 요청의 503이다. 컴포넌트, 잠금 파일과 저장 형식은 동일하다.

[종료 시험](boundaries.py)은 시험 중에만 aiohttp의 종료 제한을 0.05초로 줄인다. 작업 등록 전 입력 쓰기, 다운로드용 복사, 응답 스트림 읽기를 각각 멈추고 연결 종료를 확인한다. 대기자를 두 번 취소해도 진행 중인 파일 작업과 임시 폴더는 유지되고 두 번째 호스트의 진입은 차단돼야 한다. 작업 재개 후 임시 폴더 정리, 취소 전파, 같은 ID 재시도와 재개방 후 전체 DB·파일 대조를 검사한다.

파일 SQLite와 PostgreSQL 17.12에서 위 세 경로를 확인했다. 동일 환경의 Compose에서 SIGKILL 3회와 복구, 64 MiB 및 1 GiB 왕복도 다시 통과했다. 크기와 해시는 0.1.0 복원 기록과 같았다. 최대 RSS는 각각 75,428 및 75,612 KiB, cgroup 피크는 268,292,096 및 268,886,016바이트였고 OOM은 0이었다.

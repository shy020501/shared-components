# 로그인한 소유자의 요청 승인과 시험 메일

[FastAPI 호스트](admin.py)가 기존 로그인 세션과 권한 판정, 메일 제출을 연결한다. 단일 워커에서 임시 SQLite와 가상 주소만 쓰는 실행 예제다. 관리 화면과 외부 발송 설정은 제공하지 않는다. 외부 자산을 참조하는 기본 문서 화면도 끄고 `/docs`, `/redoc`, `/docs/oauth2-redirect`, `/openapi.json`이 모두 404인지 확인한다.

## 요청과 결과

1. [실행 시험](exercise.py)은 서로 다른 쿠키 저장소로 두 계정을 가입시키고 로그인한다. 각 로그인 후 새 CSRF 토큰을 받는다. 같은 프로세스의 요청은 식별자와 IP를 함께 예약하는 제한기를 공유한다. 인증 기본값은 [Authentication](../../components/services/authentication/README.md)을 따른다.
2. `POST /requests/{request_id}/approve`는 HTTPS 쿠키, Origin과 X-CSRF-Token을 `Auth.current_user`로 검사한다. 요청 ID는 양의 64비트 부호 있는 정수다. 요청 본문으로 사용자, 권한, 발신자나 수신자를 지정할 수 없다.
3. 호스트가 SQLite 쓰기 예약 후 `User.id`로 회원을 찾고 요청 ID로 소유자와 조직을 조회한다. manager 역할에 부여한 approve 권한, 같은 소유자와 조직, 추가 정책이 모두 허용해야 한다. 거부와 정책 예외는 403, ID 범위 오류는 422, DB 오류는 503이다. 이때 승인과 제출은 모두 0건이다. 인증 자체의 세션 갱신은 별개다.
4. 미승인 행 하나에 승인자를 기록하고 커밋한 뒤 동기 `Sender`를 작업 스레드에서 한 번 호출한다. 같은 요청을 동시에 보내거나 다시 보내면 첫 승인만 유효하고 중복은 409다. 수신자 둘은 고정된 시험 주소이며 서로의 주소가 To에 표시된다. HTML 대안에는 이스케이프한 제목을 넣는다.
5. HTTP 200은 승인 완료를 뜻한다. 응답의 `status`, `error`, `recipients`에서 [SMTP 접수 결과](../../components/services/notification_email/README.md#결과와-복구)를 확인한다. 서버 접수 후의 배달은 확인할 수 없다. 교체 발송기가 예외를 던지면 502를 반환하며 이미 기록된 승인은 유지한다.

### 동시 요청과 중단

인증 라우터와 승인은 단일 이벤트 루프에서 같은 잠금을 쓴다. 승인은 `current_user` 호출 전부터 DB 커밋까지 잠금을 유지한다. 로그아웃이나 재로그인이 먼저 세션을 폐기하면 기존 세션으로 대기 중인 승인은 403이며 승인·발송은 0건이다. 승인이 먼저 커밋되면 세션 폐기와 관계없이 1건을 제출한다. [경합 시험](exercise.py)은 HTTPS 요청이 잠금 대기열에 들어오는 순서를 고정해 네 조합을 검사한다. 이 보장은 같은 앱의 라우터를 거친 요청에 한정된다. 여러 프로세스나 다른 세션 폐기 경로를 추가한다면 모든 경로가 같은 순서 보장에 참여해야 한다.

승인 후에는 DB 연결과 세션 잠금을 해제한다. 다른 요청이 승인될 수 있는 동안에도 같은 앱의 Sender는 작업 스레드에서 별도의 잠금으로 한 번에 한 건만 호출한다. 대기자가 취소되어도 호출이 끝나야 다음 건이 들어간다. 서로 다른 두 요청을 승인하고 첫 발송이 끝나기 전에 둘째 승인까지 커밋되는지, 두 메시지가 모두 접수되는지 확인한다.

DB와 SMTP는 독립적이다. 커밋 직후 중단하면 메일이 누락될 수 있고, 제출 뒤 중단하면 접수 여부를 모를 수 있다. 자동 재전송하지 않는다. 운영에 적용하려면 승인 기록과 수신자별 서버 기록을 대조한 후 미접수가 확정된 건만 별도 복구한다. 요청 취소로 실행 중인 동기 호출을 멈출 수 없다. 이 예제는 소수의 고정 계정과 요청만 시험한다. 제한기의 키와 메모리 발송 기록은 인스턴스 수명 동안 보관한다. 여러 워커, 재시작, 무제한 입력에는 공유 제한 저장소, 만료 정책과 별도 처리량 제어가 필요하다.

## 설치본과 복원

[선택 목록](components.txt)의 세 항목 모두 wheel로 설치한다. 각 링크의 배포 커밋과 [런타임 잠금](runtime.lock)의 SHA-256을 함께 사용한다.

| 항목 | 버전 | 원본 커밋 |
| --- | --- | --- |
| [authentication](../../components/services/authentication/RELEASES.md) | 1.0.0 | `b75b7df790e5f8030e4f98d5a44d656bb9c344a3` |
| [authorization](../../components/services/authorization/RELEASES.md) | 0.1.0 | `77212e40e1e28e8f880be30d22dbc76cfe888a12` |
| [notification_email](../../components/services/notification_email/RELEASES.md) | 0.1.0 | `ce62a50ba504b7da01b0d6d6d010bec0e0d93b0c` |

[호스트 요구사항](requirements.txt)은 공통 조합 검사에 사용할 외부 직접·전이 버전을 고정한다. [별도 설치](standalone.py)는 같은 버전과 세 로컬 wheel의 해시까지 확인한다. 업데이트할 때는 [인증 의존성 검토](../../components/services/authentication/SECURITY.md)와 각 프로젝트의 보안 공지, 지원 Python, wheel의 라이선스 고지를 확인한다. 장기 지원을 가정하지 않는다. 버전·해시가 바뀌면 새 잠금과 세 검사를 함께 검토한다. 복구 시 이전 호스트 커밋 전체와 그 잠금 및 원본 wheel을 함께 복원한다.

- FastAPI와 SQLAlchemy, [aiosqlite](https://github.com/omnilib/aiosqlite) 0.22.1은 MIT 라이선스다. 인증과 같은 비동기 세션 팩토리 및 로컬 SQLite를 사용한다.
- [Uvicorn](https://github.com/Kludex/uvicorn)과 [HTTPX](https://github.com/encode/httpx)는 BSD-3-Clause로 실제 HTTPS 연결과 쿠키 처리를 담당한다. [cryptography](https://github.com/pyca/cryptography)는 Apache-2.0 또는 BSD-3-Clause로 실행마다 루프백 IP 인증서와 키를 만든다. 별도 인증서 파일이나 OpenSSL CLI를 배포할 필요가 없다.

### 호스트 의존성 확인 · 2026-12-13

- [Uvicorn 0.56.0](https://github.com/Kludex/uvicorn/releases/tag/0.56.0)은 12월 7일 공개한 종료 처리 수정판으로 기존 Web 소비자와 같은 버전을 사용한다. [보안 정책](https://github.com/Kludex/uvicorn/security/policy)에 비공개 신고 절차가 있다. 버전별 지원 기간은 확인하지 못했다.
- [HTTPX 0.28.1](https://github.com/encode/httpx/releases/tag/0.28.1)은 기존 공통 잠금과 맞춰 시험 클라이언트에만 사용한다. [0.29.0](https://github.com/encode/httpx/releases/tag/0.29.0)이 2026년 11월 26일 공개돼 후속 개발은 확인했다. [프로젝트 보안 페이지](https://github.com/encode/httpx/security/policy)에 정책 문서가 없고 0.28.1의 보안 패치 기간은 확인되지 않았다. 갱신 시 쿠키·TLS 동작과 공통 제약을 다시 확인한다.
- [cryptography 51.0.1](https://cryptography.io/en/stable/changelog/)은 확인일 기준 최신 정식 릴리스로 공통 잠금과 일치한다. [보안 지원 대상](https://cryptography.io/en/stable/security/#supported-versions)은 main과 최신 릴리스이므로 다음 릴리스가 나오면 지원 대상과 잠금을 재검토한다.

## 재현

Python 하한은 인증과 같은 3.11이다. 잠금의 바이너리 wheel은 Linux x86-64 CPython 3.11과 3.13, 컨테이너는 3.13용이다. Ubuntu 22.04 계열에서 venv, bubblewrap과 사용자·네트워크 네임스페이스, Docker Engine과 Compose를 준비한다. 저장소 루트의 Bash에서 실행한다. 준비 단계만 wheel 공급원과 Docker 기본 이미지가 필요하다.

```bash
(
  set -euo pipefail
  umask 022
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  export TMPDIR="$work"
  mkdir "$work/source"
  git -c tar.umask=0022 archive HEAD | tar -xf - -C "$work/source"
  cd "$work/source"
  "$(readlink -f "$(command -v python3.13)")" -m venv "$work/tools"
  source "$work/tools/bin/activate"
  python -m pip install -r requirements-dev.txt
  python -m pip check
  python scripts/validate_registry.py
  python scripts/verify_portability.py --integration access_mail
  python examples/access_mail/standalone.py
  python examples/access_mail/standalone.py --docker
  python examples/access_mail/verify_interrupt.py
)
```

3.11에서는 위의 Python 실행 파일을 바꾸고 마지막 Docker 명령 두 개를 제외한다. 공통 검사는 기본 예제와 [verify.py](verify.py)를 실행한다. 별도 검사는 40개 wheel의 입력 집합을 확인하고 오프라인으로 설치한다. 원본과 빌드 입력이 없는 환경에서 설치 버전, 모듈 위치와 세 패키지의 RECORD 해시를 대조하고 같은 시험을 두 번 실행한다. [Docker](Dockerfile)는 설치 단계와 실행 이미지를 분리한다. [Compose](compose.yaml)는 난수 프로젝트의 전용 이미지로 UID 10001, 읽기 전용 루트, 임시 파일 시스템과 네트워크 차단을 적용한다. 종료 시 프로젝트와 이미지를 제거한다. [중단 시험](verify_interrupt.py)은 전용 컨테이너 실행 중 드라이버에 SIGTERM을 보낸다. 드라이버는 진행 중인 하위 명령이 끝날 때까지 기다리고 프로젝트와 빌드 입력을 정리한 뒤 143으로 종료한다. 중단 시험은 종료 코드와 컨테이너·이미지·네트워크·볼륨·임시 파일 잔여를 확인한다. SIGKILL이나 Docker Engine 장애 시에는 자동 정리를 보장하지 않는다.

[루프백 시험](loopback.py)은 외부 인터페이스가 있으면 중단한다. HTTPS와 SMTP는 127.0.0.1의 임의 포트를 쓴다. 암시적 TLS는 텍스트, STARTTLS는 텍스트와 HTML로 각각 전원 접수, 일부 접수, 전원 거부, DATA 거부, 인증 실패, 최종 응답 유실을 검사한다. 각 방식에서 연결 6개, 본문 4개, 시험 서버 접수 3개다. 마지막 건은 서버가 접수한 뒤 연결을 닫아서 첫 수신자가 rejected/550, 둘째가 unknown/None으로 남는다. 별도의 종료 시험에서는 루프백 연결 두 개 중 하나에서만 오류를 일으킨다. 리스너가 두 세션의 연결과 작업을 모두 회수한 뒤 원래 오류를 전달하는지 확인한다. 시험을 마치면 임시 DB·인증서를 폐기한다. 예기치 않은 표준 출력이나 오류 출력도 실패다.

성공 시 실행마다 다음 한 줄과 설치한 세 버전이 표시된다.

```text
HTTPS approvals 2 | session races 4 | parallel 2 | replacement 2 | TLS 6 | STARTTLS 6 | no service output
```

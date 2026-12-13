# Notification Email 배포 이력

## notification_email 0.1.0 · 2026-12-13

최초 버전입니다. `shy020501/shared-components`의 `components/services/notification_email`에 있는 Git 기준본으로 복원합니다. 패키지 레지스트리에 발행하지 않았습니다.

- 배포 커밋은 `ce62a50ba504b7da01b0d6d6d010bec0e0d93b0c`입니다.
- 기준 wheel은 `shared_components_notification_email-0.1.0-py3-none-any.whl`이며 SHA-256은 `c3e63075df363b45094d8a724f9bcbf76988316c77c8f7a697dabda76ccedb6e`입니다.
- `src` Git tree는 `22d5f6e23270d6c6078717d44433142dd9be21e7`입니다. 복사 대상은 `src/shared_notification_email` 전체이며 해당 디렉터리 tree는 `d76a835600dd2ec589276642960d8f73a56a4ab5`입니다.
- Ubuntu 22.04.5 x86-64, CPython 3.13.18, build 1.6.1과 Hatchling 1.33.0을 사용했습니다. 기준 커밋 루트의 `requirements-dev.txt` SHA-256은 `fda6f2783f0f8add2d1c92742b24bb94993423ffdddd0c49c15ba124627cb932`입니다.

### 계약과 검증

Python 3.10 이상에서 외부 런타임 패키지와 다른 Component 없이 동작합니다. 불변 `Email`, `SendResult`, `RecipientResult`와 동기 `Sender`, `MemorySender`, `SmtpSender`를 제공합니다. 기본은 암시적 TLS와 소켓 작업별 10초이며 명시적으로 STARTTLS와 인증을 선택할 수 있습니다. [설정 오류와 수신자별 결과](README.md#결과와-복구)를 확인하세요. 제목의 선행 공백, 긴 한글과 MIME로 디코딩되지 않는 유니코드 문자열을 보존하고 MIME 파서가 다른 값으로 해석할 수 있는 헤더 입력은 거부합니다. EHLO는 로컬 IP를 사용하고 인증은 한 가지 방식으로만 진행합니다. 인사부터 QUIT까지 한 응답당 64 KiB와 128줄을 한도까지 허용합니다. 서버 접수는 배달을 보장하지 않습니다. 자동 재시도는 없습니다.

CPython 3.10.12와 3.13.18에서 독립 사본의 wheel을 재빌드해 위 해시와 대조했습니다. 각 버전에서 원본과 외부망을 차단한 wheel 설치와 소스 복사로 import 위치, 외부 드라이버 부재, `pip check`, 기본·사용자 주입 예제를 확인했습니다. 각 환경에 시험 도구만 추가한 뒤 pytest 170건이 통과했습니다. OpenSSL CLI 3.0.2로 임시 인증서를 만들고 루프백 SMTP에서 MIME 왕복, 긴 자격의 질의 응답, 반복 질의 차단, 거부, 응답 유실, 줄·바이트 한도와 초과, 연결 정리를 검증했습니다. 개인 메일, 외부 공급자와 실제 배달, 다른 OS·CPU와 나머지 Python 버전은 시험하지 않았습니다.

### 시험 서버 보완

앞서 확인한 `116948ba00312314cd4488c82d84d21e3cc8f9c5`와 비교해 시험 서버와 이력만 수정했습니다. 발송기 코드, 소스 트리와 wheel 해시는 같습니다. 이전 시험에서는 수신 한도를 초과한 응답을 전송한 뒤 발송기가 연결을 닫으면 시험 서버의 다음 읽기에서 간헐적으로 `BrokenPipeError`가 발생했습니다. 이 경우와 `ConnectionResetError`를 초과 응답 송신 완료 직후의 읽기에서만 종료 신호로 처리합니다. 전송 중 오류, 추가 명령과 시간 초과는 시험 실패로 유지합니다.

수정한 시험으로 65,537바이트의 TLS 최초 인사 시나리오를 위 네 환경에서 각각 120회 반복했습니다. 매번 명령·본문 전송 없이 `failed/connect`로 끝났고 남은 소켓은 없었습니다.

### 복원과 롤백

저장소 루트에서 새 환경으로 복원합니다. 아래 POSIX 예시는 같은 빌드 도구가 설치된 Python 3.13 환경을 사용합니다. 해시가 다르면 설치를 중단하고 기준 커밋과 도구를 대조하세요.

```sh
(
  set -eu
  umask 022
  rev=ce62a50ba504b7da01b0d6d6d010bec0e0d93b0c
  path=components/services/notification_email
  test "$(git rev-parse "$rev:$path/src")" = 22d5f6e23270d6c6078717d44433142dd9be21e7
  test "$(git rev-parse "$rev:$path/src/shared_notification_email")" = d76a835600dd2ec589276642960d8f73a56a4ab5
  restore=$(mktemp -d)
  git -c tar.umask=0022 archive "$rev:$path" > "$restore/source.tar"
  cd "$restore"
  mkdir source
  tar -xf source.tar -C source
  python -m build --wheel --no-isolation --outdir . source
  wheel=shared_components_notification_email-0.1.0-py3-none-any.whl
  printf '%s  %s\n' c3e63075df363b45094d8a724f9bcbf76988316c77c8f7a697dabda76ccedb6e "$wheel" | sha256sum -c -
  python -m zipfile -e "$wheel" unpacked
  diff -r source/src/shared_notification_email unpacked/shared_notification_email
  python -m venv host
  host/bin/python -m pip install --no-index "$wheel"
  host/bin/python -m pip check
  host/bin/python -I source/examples/basic.py
  host/bin/python -I source/examples/custom.py
  printf '%s\n' "$restore"
)
```

소스 방식은 위에서 확인한 `source/src/shared_notification_email` 전체를 새 호스트의 import 경로로 복사하고 호스트 패치를 다시 적용합니다. 이전 버전에서 옮길 작업은 없습니다. 설치 전으로 되돌리려면 신규 호출을 중지하고 진행 중인 제출 결과를 확인한 뒤 기존 호스트 배포본으로 복원하세요. 이미 접수된 메시지는 취소되지 않으며 메모리 기록은 이관되지 않습니다.

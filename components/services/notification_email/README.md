# Notification Email 0.1.0

한 번의 동기 호출로 이메일 한 건을 제출하고 주소별 결과를 받습니다. **SMTP 서버의 접수와 최종 배달은 다릅니다.** 일부 주소가 거부되거나 전송 직후 연결이 끊기면 아래 결과를 기준으로 호스트가 후속 조치를 정합니다.

## 설치와 기본 사용

Python 3.10 이상과 표준 `ssl` 모듈을 사용합니다. 외부 Python 런타임 패키지, 다른 Component, 별도 드라이버가 필요 없습니다. 이 디렉터리에서 새 가상환경에 기본 방식으로 설치합니다.

```sh
python -m pip install .
python -m pip check
python examples/basic.py
python examples/custom.py
```

소스 복사를 선택하면 깨끗한 배포 원본의 `src/shared_notification_email` 전체를 호스트의 Python import 경로에 둡니다. `py.typed`도 포함합니다. 예제를 호스트 루트에 복사해서 실행할 수 있습니다. 같은 환경에 두 방식을 겹쳐 넣지 마세요.

[기본 예제](examples/basic.py)는 서버 연결 없이 `accepted`를 출력합니다.

```python
from shared_notification_email import Email, MemorySender

message = Email("from@example.invalid", ("to@example.invalid",), "확인", "접수")
sender = MemorySender()
result = sender.send(message)
assert result.status == "accepted"
assert sender.messages == (message,)
```

## 메시지와 발송기 교체

`Email(sender, recipients, subject, text, html=None)`은 불변입니다. 헤더와 봉투에는 같은 주소를 사용합니다. **거부된 주소를 포함한 모든 수신자가 To에 표시됩니다.** 서로의 주소를 공유할 수 없는 대상에는 별도 메시지를 사용하세요.

- 발신자는 단일 ASCII 사서함, 수신자는 중복 없는 비어 있지 않은 `tuple[str, ...]`입니다. 도메인만 대소문자를 무시합니다. 주소는 최대 254자, 로컬 부분은 최대 64자의 dot-atom, 도메인은 최대 253자의 DNS 이름입니다. 각 라벨은 영숫자와 내부 하이픈으로 된 1~63자입니다. 표시 이름, 따옴표 주소, 도메인 리터럴과 SMTPUTF8은 지원하지 않습니다. 사서함 존재 여부는 확인하지 않습니다.
- 제목과 일반 텍스트는 UTF-8로 표현 가능한 문자열입니다. 제목에는 제어문자와 유니코드 줄·문단 구분자를 허용하지 않습니다. 제목의 선행 공백과 긴 한글의 단어 사이 공백도 보존합니다. 본문은 줄바꿈을 허용합니다. 표준 email 모듈이 줄 끝을 CRLF로 정규화하고 마지막 줄을 종료합니다.
- 제목에 `literal =?xyz?B? syntax`와 같은 단순 접두사나 `=?utf-8?Q?안내?=`, `=?utf-8?B?café?=`처럼 내용이 ASCII가 아닌 문자열을 그대로 쓸 수 있습니다. 제목·발신자·수신자 전체 헤더에서 ASCII 내용을 MIME 인코딩 단어로 재해석할 수 있는 `=?문자셋?Q?내용?=` 또는 B 형식은 거부합니다. 빈 문자셋과 공백이 있는 문자셋, 주소 사이에 걸친 단어, 내용이 `=HH`(16진수)로 시작해 닫는 표시 없이도 디코딩될 수 있는 형태를 포함합니다.
- `html`에 문자열을 주면 일반 텍스트 다음에 HTML을 넣은 `multipart/alternative`가 됩니다. 템플릿 선택, HTML 이스케이프와 콘텐츠 안전성은 호스트의 책임입니다.

`Sender`는 `send(message: Email) -> SendResult`를 구현하는 동기 프로토콜입니다. [주입 예제](examples/custom.py)는 메모리 기록기와 응답 유실을 재현하는 사용자 발송기를 같은 함수에 넣고 `unknown index 1`을 출력합니다. 사용자 구현도 아래 결과 순서와 오류·비밀 보호 계약을 지켜야 합니다.

```python
from shared_notification_email import Email, Sender, SmtpSender


def submit(sender: Sender, message: Email):
    result = sender.send(message)
    uncertain = tuple(r.index for r in result.recipients if r.status == "unknown")
    return result, uncertain


# 구성만 생성합니다. 실제 전송은 호스트가 send를 호출할 때 시작합니다.
sender = SmtpSender("mail.example.invalid", 587, security="starttls", timeout=5)
```

## SMTP 설정

`SmtpSender(host, port, *, security="tls", timeout=10.0, username=None, password=None, ca_file=None)`은 생성할 때 구성과 신뢰 저장소를 확인합니다. 명시한 값이 각 기본값을 대체합니다.

| 입력 | 지원 범위와 동작 |
| --- | --- |
| host, port | 호스트가 신뢰하는 ESMTP 서버의 ASCII DNS 이름 또는 IP 주소와 정수 1~65535입니다. URL, 포트가 붙은 이름, IPv6 영역 ID는 받지 않습니다. EHLO에는 연결된 소켓의 로컬 IP 리터럴을 사용하며 로컬 호스트 이름은 조회하지 않습니다. |
| security | `tls`는 처음부터 TLS를 사용합니다. `starttls`는 STARTTLS 협상과 TLS 이후의 EHLO를 요구합니다. 평문으로 강등하지 않습니다. |
| ca_file | 기본은 시스템 신뢰 저장소입니다. `str` 또는 `pathlib.Path`로 읽을 수 있는 PEM CA 파일을 주면 그 파일을 신뢰 기준으로 사용합니다. 체인과 호스트 이름 또는 IP를 검증합니다. |
| username, password | 둘 다 생략하면 인증하지 않습니다. 둘 다 비어 있지 않은 인쇄 가능한 ASCII 문자열로 지정하면 TLS 검증 뒤 광고된 PLAIN 또는 LOGIN 중 하나만 사용합니다. PLAIN이 우선이며 미지원·인증 거부 시 중단합니다. 최초 AUTH 명령이 512바이트를 넘으면 서버의 질의 뒤에 응답합니다. PLAIN은 한 번, LOGIN은 사용자명과 암호를 각각 한 번만 보내며 추가 질의 시 중단합니다. |
| timeout | 소켓 작업별 초 단위 유한 양수입니다. 기본 10초이며 정수와 실수를 받고 `threading.TIMEOUT_MAX`까지 허용합니다. DNS 조회와 전체 호출의 경과 시간을 제한하지 않습니다. |

최초 인사부터 TLS 전후 EHLO, 인증, 제출과 QUIT까지 응답마다 줄 끝을 포함해 64 KiB(65,536바이트)와 128줄을 각각 한도까지 허용합니다. 하나라도 초과하거나 응답이 잘리면 연결을 닫습니다. 본문 전에는 `failed`, 본문 송신 중이나 직후에는 `unknown`이며 확정된 거부와 접수는 유지합니다. 이는 한 응답의 누적량을 제한하며 전체 호출의 시간 제한은 제공하지 않습니다.

메시지·구성 오류, 읽을 수 없거나 유효하지 않은 CA 파일, `send`의 잘못된 입력 타입은 연결 전 입력값이 없는 `ValueError`로 거부합니다. 실제 서버 인증서 오류는 전송 결과로 전달합니다.

## 결과와 복구

`SendResult(status, recipients, error)`와 `RecipientResult(index, status, smtp_code)`는 불변입니다. `recipients` 튜플은 입력과 같은 순서로 주소마다 한 건을 담습니다. `index`는 0부터 시작합니다. `smtp_code`는 귀결을 확정한 응답 번호입니다. 미확정·통신 실패와 메모리 기록에는 `None`을 씁니다.

| 전체 status | 수신자별 의미 |
| --- | --- |
| unknown | 본문 송신 도중이나 직후 최종 응답을 확인할 수 없습니다. 이미 거부된 주소를 제외하고 접수 여부가 불명확합니다. |
| failed | 연결·TLS·인증·본문 송신 전 통신 실패입니다. 기존 거부를 유지하고 나머지를 failed로 표시합니다. |
| rejected | 모두 RCPT에서 거부됐거나 MAIL 또는 DATA에서 명시적으로 거부됐습니다. 4xx와 5xx 모두 이번 제출의 거부입니다. |
| partial | DATA 최종 250을 확인했지만 일부 주소가 RCPT에서 거부됐습니다. 개별 상태는 accepted 또는 rejected입니다. |
| accepted | 모든 주소에 대해 DATA 최종 250을 확인했습니다. 뒤이은 QUIT 실패로 결과가 바뀌지 않습니다. 메모리에서는 로컬 기록 성공을 뜻합니다. |

집계 우선순위는 표의 위에서 아래 순서입니다. 예를 들어 RCPT 550, 250 이후 본문 응답을 잃으면 각각 `rejected/550`, `unknown/None`입니다. 자동 재전송하지 않습니다. 접수될 수 있었던 주소는 중복 위험을 검토하고 서버 기록과 대조하세요. 업무 데이터 저장과 SMTP 접수는 하나의 트랜잭션으로 묶이지 않습니다.

`error`는 전원 접수 시 `None`입니다. 그 외에는 연결·협상의 `connect`, `tls`, `starttls`, `greeting`, `authentication`, 시간 만료의 `timeout`, 봉투·수신자·본문 단계의 `envelope`, `recipients`, `data` 중 하나입니다. 재처리 여부는 개별 결과와 함께 판단합니다.

## 운영과 수명

- `SmtpSender`는 호출마다 연결 하나를 사용하고 실패 시에도 닫습니다. 메시지 전체와 직렬화 사본, 주소 수에 비례하는 결과를 메모리에 둡니다. 자격과 TLS 설정은 인스턴스 수명 동안 보관하므로 교체할 때 새 인스턴스를 만드세요. 비동기 호스트는 이벤트 루프 밖에서 실행하고 동시 호출 수와 입력 크기를 제한하세요. 호출의 강제 취소, 대량 발송, 예약, 첨부와 다른 채널은 지원하지 않습니다.
- `MemorySender()`는 인스턴스별로 메시지 참조를 제한 없이 쌓습니다. `messages`는 호출 순서의 읽기 전용 튜플 사본입니다. 호스트가 발송기와 사본을 함께 폐기하세요. 영속 기록은 없습니다.
- 컨테이너에서 non-root 읽기 권한과 SMTP 대상 연결 권한만 준비합니다. 쓰기 볼륨은 필요 없습니다. 서버 주소와 비밀은 실행할 때 주입합니다. 메시지·자격·서버 문구는 결과, 기본 표현과 로그에 넣지 않습니다. 호스트가 메시지를 직접 직렬화하거나 Python 감사 훅으로 SMTP 바이트를 수집하면 원문이 노출될 수 있습니다.
- 표준 `email`, `smtplib`, `ssl`을 사용해 메시지와 TLS·인증 처리를 Python 런타임에 맡깁니다. 별도 공급자 SDK 없이 수신 거부와 본문 응답 유실을 일관되게 구분합니다. Python 배포판의 PSF 라이선스와 포함된 OpenSSL 고지를 유지하고 보안 패치가 제공되는 런타임을 선택하세요. Python 3.10은 호환성 하한입니다.

## 검증과 복원

설치 후 시험용으로만 `python -m pip install 'pytest>=8,<10'`과 `openssl req -addext`를 지원하는 OpenSSL CLI를 준비합니다. 외부망을 차단한 루프백 환경에서 `python -m pytest -q tests`를 실행합니다. 시험은 임시 인증서와 가상 주소를 사용해 127.0.0.1의 동적 포트에서 실행됩니다. 두 예제는 서버에 연결하지 않습니다.

저장소에서는 [명세](component.yaml)와 아래 개별 검사를 사용합니다. 첫 검사는 등록 제안 행을 출력하고 다음 두 검사는 각각 기본 설치의 시험·예제와 격리 소비자의 양쪽 반입을 확인합니다. SMTP 시험이 있는 개별 검사는 pytest와 전이 wheel을 미리 준비한 뒤 네트워크를 격리해 실행하세요.

```sh
python scripts/validate_registry.py --component notification_email
python scripts/verify_components.py --component notification_email
python scripts/verify_portability.py --component notification_email
```

실행한 환경, 검증 범위, 버전별 해시와 복원 절차는 [배포 이력](RELEASES.md)에 기록합니다.

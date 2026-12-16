# Audit Trail 0.1.0

승인, 권한 변경 등 소비자가 선택한 작업을 한 건씩 기록한다. Python 3.10 이상에서
이 디렉터리를 기준으로 `python -m pip install .`로 설치한다.

```python
from shared_audit_trail import MemorySink, record

sink = MemorySink()
event = record(sink, actor="user:7", action="approve", resource="order:42", outcome="success")
assert sink.get(event.event_id) == event
```

성공하면 새 UUID4 문자열 `event_id`와 호출 시점의 UTC 시각 `occurred_at`
(시간대가 있는 `datetime`)을 담은 `AuditEvent`가 반환된다. 두 기본 구현 모두
`get(event_id)`로 해당 기록을 읽고 없는 ID에는 `None`을 반환한다.
[실행 예제](examples/basic.py)는 같은 작업을 메모리와 임시 SQLite 파일에 각각 기록하고
파일을 다시 열어 결과를 비교한 뒤 `Audit Trail OK`를 출력한다.

## 기록할 값 선택

- `actor`, `action`, `resource`, `outcome`은 필수 키워드다. 수행자 식별과 대상 표기,
  결과 어휘, 어느 시점에 어떤 작업을 기록할지는 호스트가 정한다. 필수값과 선택적 추적 ID
  `request_id`는 공백 이외의 문자를 포함한 문자열이어야 한다. 양끝 공백은 보존한다.
- `metadata`, `before`, `after`에는 작은 JSON 객체를 전달한다. 내장 `dict`에 문자열 키를
  쓰고 값은 문자열, 정수, 유한한 실수, 불리언, `None`, 리스트와 중첩 객체를 쓴다.
  모든 선택 인자의 기본값은 `None`이다. 빈 사전은 그대로 유지된다.
- 필수 인자 누락은 `TypeError`, 잘못된 필드 값은 저장 전 `ValueError`다.
  `record`가 검증과 생성을 담당한다. 데이터 클래스 생성자는 별도 검증을 하지 않는다.
  필드 재할당은 막지만 내부 사전은 수정 가능하다. 입력과 두 저장소의 조회 결과는
  저장된 값과 분리된다.
- 환경변수, 요청 본문, 모델의 변경 전후 값, 비밀번호나 토큰을 자동 수집하지 않는다.
  **직접 넘긴 값은 마스킹 없이 저장된다.** 호스트가 허용한 필드만 뽑고 비밀과 불필요한
  개인정보를 제외한다. 사전 세 개는 이벤트의 기본 문자열 표현에서 생략된다.

## 저장소와 실패 처리

`record`에 저장소를 직접 전달한다. 환경 설정이나 전역 기본 저장소는 없다.
[공개 계약](component.yaml)의 `Sink`는 동기 `append(event)`만 요구한다.
예를 들어 호스트가 이미 관리하는 트랜잭션에 참여하려면 해당 세션으로 이 메서드를
구현한다. 이벤트를 읽기 전용으로 다루고 보관할 때는 중첩 값까지 복사한다.
실패하면 예외를 발생시킨다. 조회 인터페이스와 자원 정리는 구현자가 정한다.

| 구현 | 동작과 수명 |
| --- | --- |
| `MemorySink()` | 단일 호출 흐름의 테스트용이다. 인스턴스가 살아 있는 동안 모든 기록을 메모리에 유지한다. ID 중복은 `ValueError`다. |
| `SQLiteSink(path)` | 소규모 로컬 영속 저장용이다. 경로를 생성 시 절대 경로로 고정하고 파일과 `audit_events` 테이블이 없으면 만든다. 한 건씩 INSERT와 커밋을 수행하고 호출마다 연결을 닫는다. ID 중복은 `sqlite3.IntegrityError`다. |

SQLite는 별도 서버와 외부 패키지 없이 파일 재개방과 기본 키 중복 거부를 지원해 채택했다.
표준 `sqlite3`가 없는 Python에서는 이 구현을 생성할 때 `ImportError`가 발생한다.
경로는 전용 로컬 파일의 문자열 또는 `Path`다. 빈 문자열과 `:memory:`는 `ValueError`다.
호스트가 상위 디렉터리를 만들고 실행 계정에 파일과 저널을 읽고 쓸 권한을 준다.
SQLite 기본 잠금 대기 시간은 5초다. 파일 열기나 잠금 실패 등은 SQLite 예외로 전달된다.
SQLite에 기록하는 모든 문자열과 사전 키는 UTF-8로 표현할 수 있어야 한다.
이모지 등은 그대로 저장한다. JSON에서 서로 다른 키가 합쳐지는 일을 막기 위해
서로게이트 코드 포인트가 포함된 이벤트는 INSERT 전에 `ValueError`로 거부한다.

호출은 저장 완료까지 대기한다. 자동 재시도나 대체 저장은 없고 예외는 호출자에게 전파된다.
매 호출이 새 ID를 발급하므로 재호출 시 같은 업무가 중복 기록될 수 있다. SQLite 커밋은
업무 트랜잭션과 독립적이다. 실패 시 업무 중단 여부, 원자성 확보 및 복구는 호스트 책임이다.

종료 후에도 파일은 남는다. 컨테이너에서는 보존할 볼륨을 주입한다. 기록량에 따라 저장 공간이
계속 늘어나므로 호스트가 용량, 조회 권한, 보관 기간, 백업과 삭제를 관리한다. 수정·삭제 API,
자동 만료, 내부 스레드·큐, 분산 처리, 분석·UI, 위변조 방지나 규제 준수 보장은 제공하지 않는다.

## 반입과 검증

기본 배포는 `shared-components-audit-trail` wheel이다. 소스 복사는
`src/shared_audit_trail` 디렉터리를 `py.typed`와 함께 Python import 경로에 놓는다.
두 방식 모두 런타임 외부 의존성은 없다. 빌드에는 Hatchling 1.33.0, 개발 시험에는 Pytest 9.2.0을 사용했다.

```sh
python -m pip install . -r tests/requirements.txt
python -m pytest -q tests
python examples/basic.py
```

Linux CPython 3.10.12, SQLite 3.37.2에서 소수의 순차 기록과 단건 조회, 파일 재개방,
중복 및 저장 실패를 시험했다. 동시 처리량과 대용량 한계는 측정하지 않았다.

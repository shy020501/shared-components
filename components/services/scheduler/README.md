# Local Scheduler 0.1.0

한 Python 프로세스에서 인자 없는 동기 함수를 예약한다. Python 3.10 이상에서 이 디렉터리를 기준으로 실행한다.

```sh
python -m pip install .
python examples/basic.py
```

[예제](examples/basic.py)는 약 50ms 뒤 이벤트를 한 번 설정하고 스레드를 회수한 뒤 `예약한 알림을 받았습니다.`를 출력한다. 다음 코드는 실행 전에 일정 세 가지를 설정하고 변경·취소하는 방법을 보여 준다.

```python
from datetime import datetime, timedelta, timezone
from shared_scheduler import LocalScheduler

scheduler = LocalScheduler(timezone="Asia/Seoul", max_workers=2)
try:
    scheduler.add("once", lambda: print("알림"), datetime.now(timezone.utc))
    scheduler.add("sync", lambda: print("동기화"), timedelta(minutes=5), max_instances=2)
    scheduler.add("daily", lambda: print("정산"), "0 9 * * mon-fri")
    scheduler.reschedule("sync", timedelta(minutes=10))
    scheduler.cancel("once")
    print(scheduler.get("daily").next_run)  # 평일 서울 09시를 UTC로 표시
    scheduler.start()
    # 실제 서비스에서는 여기서 호스트의 종료 신호를 기다린다.
finally:
    scheduler.shutdown()
```

## 일정과 시각

`add`와 `reschedule`에 전달할 `schedule`은 다음 중 하나다. 시각은 UTC로 변환하거나 간격을 더한 뒤에도 Python `datetime`으로 표현할 수 있어야 한다. 등록·변경 시 첫 시각을 정하며, 시작을 늦춰도 기준은 유지된다.

| 입력 | 첫 실행과 반복 |
| --- | --- |
| 시간대가 있는 `datetime` | 입력의 UTC 순간에 한 번. 이미 지났다면 시작 후 첫 처리 때 한 번 실행한다. 겹치는 지역 시각은 호스트가 `fold`를 정한다. |
| `timedelta` (1ms 이상) | 한 간격 뒤부터 UTC 경과 시간 기준으로 반복한다. 완료 시각과 DST에 영향받지 않는다. |
| Cron 문자열 | 기본 `UTC` 또는 생성자에 준 IANA 지역에서 등록 시각 이상인 첫 일치 시각부터 반복한다. 초는 0이다. |

[Cron 3.x](https://apscheduler.readthedocs.io/en/3.x/modules/triggers/cron.html)의 다섯 필드는 분(0–59), 시(0–23), 일(1–31), 월(1–12), 요일(**월요일 0부터 일요일 6**) 순서다. 모든 필드가 일치해야 한다. `*`, 쉼표 목록, 숫자 범위·간격(`*/15`), 영문 월·요일 세 글자와 이름 범위(`mon-fri`)를 지원한다. 이름 뒤의 간격 표기와 초 필드는 거부한다.

Cron은 지역 시계를 따르므로 DST 부근에서 이동·누락·반복될 수 있다. APScheduler 3.11.3에서 뉴욕의 2026-03-08 02:30은 07:30 UTC(현지 03:30)에 해당했다. 2026-11-01 01:30은 05:30과 06:30 UTC에 차례로 일치했다. 지역 규칙과 라이브러리 버전에 따라 달라질 수 있다. 일정한 경과 시간이 필요하면 간격을 사용한다.

## 실행과 수명

- `start()` 전후로 등록할 수 있다. 실행 중에 `start()`를 다시 호출해도 스레드가 늘지 않는다. 지연으로 여러 회차가 지났으면 한 번으로 합치고 그 이후 첫 미래 시각으로 넘어간다. 시스템 시계 변화는 대기 중 최대 60초 간격으로 다시 확인한다.
- `get(id)`는 불변 `JobState`를 돌려준다. `next_run`은 아직 제출하지 않은 다음 UTC 시각이며 없으면 `None`이다. 풀에서 대기하는 `pending`과 실행 중인 `running`의 합이 ID별 `max_instances`(기본 1)에 찼으면 해당 회차를 건너뛴다. 전체 동시 실행은 `max_workers`(기본 4)까지다.
- `reschedule`은 콜백과 한도를 보존한다. 변경·취소는 기존 대기와 미래 실행을 무효화한다. 이미 실행에 진입한 콜백은 끝까지 진행한다. 일회 실행 완료 또는 취소 후 진행 건까지 끝나면 ID와 콜백 참조를 해제하며 조회는 `None`이다.
- 콜백은 풀 스레드에서 호출한다. 반환값은 버린다. 일반 예외는 ID와 traceback을 Python 로거 `shared_scheduler._scheduler`에 남기고 다음 회차를 계속한다. 자동 재시도는 없다. 인자 바인딩, 비동기 작업 연결, 결과·민감한 로그 관리와 외부 자원 정리는 호스트가 맡는다. 콜백이 별도로 시작한 작업은 동시 실행 수와 종료 대기에서 제외된다.
- 호스트가 `finally`에서 `shutdown()`을 호출한다. 신규 접수와 실행을 막고 대기를 버리며 내부 일정 스레드와 풀을 정리한다. 기본은 진행 중인 콜백을 기다린다. `wait=False`이면 진행 건은 반환 이후에도 마무리되며 나중에 다시 `shutdown()`으로 기다릴 수 있다. Python 종료 시에도 풀 작업을 강제로 끊지 않는다. 종료 중에는 진행 상태를 조회할 수 있다.

## 오류와 한계

- 워커 생성 실패 등으로 일정 처리 루프에 예외가 발생하면 인스턴스를 종료하고 예외를 기록한다. 대기·미래 호출은 모두 버리고 진행 중인 콜백만 마치도록 한다. 호스트는 `shutdown()`으로 종료를 기다린 뒤 새 인스턴스에 필요한 일정을 다시 등록한다.
- 비어 있거나 공백뿐인 ID, 중복 ID, 양의 정수가 아닌 한도, 시간대 없는 시각, 범위를 벗어나는 간격, 잘못된 Cron은 `ValueError`다. 알 수 없는 지역은 `ZoneInfoNotFoundError`다. 호출 불가 객체·코루틴 함수·다른 일정 타입은 `TypeError`다. 잘못된 변경은 기존 일정을 유지한다.
- 미등록 ID 변경·취소와 취소된 작업의 변경은 `KeyError`다. 종료 후 시작·등록·변경·취소 및 콜백 안에서 자기 종료 대기는 `RuntimeError`다.
- 소규모 메모리 일정용이다. 매 처리 때 등록 목록을 순회한다. 호스트가 등록 수·변경 빈도와 호출 시간을 제한해야 한다. 취소·변경으로 무효화된 대기 항목은 풀이 꺼내거나 종료할 때 제거된다. 실시간 지연 상한, 강제 중단, 프로세스 재시작 복구, 분산 조정, 워크플로와 정확히 한 번 실행은 보장하지 않는다.

## 반입과 검증

wheel 설치가 기본이다. 소스 복사는 `src/shared_scheduler` 전체를 import 경로에 두고 `python -m pip install "APScheduler>=3.11.3,<4" "tzdata>=2024.1"`을 실행한다. 별도 서비스나 쓰기 권한은 필요 없다.

- [APScheduler 3.11.3](https://pypi.org/project/APScheduler/3.11.3/)(MIT, Python ≥3.8)의 Date·Interval·Cron 트리거에 일정 계산을 맡긴다. 검증한 안정판부터 4 미만으로 제한해 3.x 요일 계약을 유지한다. 대기 취소와 실행 관찰은 인스턴스가 소유하는 스레드 풀에서 처리한다.
- [tzdata](https://pypi.org/project/tzdata/)(Apache-2.0)는 시스템 IANA 데이터가 없는 환경의 `zoneinfo` 대체 데이터다. 호스트의 시스템 데이터가 우선이다.
- Linux Python 3.10.12, APScheduler 3.11.3, tzdata 2026.6, 전이 의존성 tzlocal 5.4.5에서 제어 시각과 30ms 간격, 동시 1·2건, 단일 워커 대기·종료를 시험했다. 다른 OS와 대규모 부하는 미검증이다. [명세](component.yaml)에 공개 서명과 검증 명령이 있다.

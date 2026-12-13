# Authorization 0.1.0

역할에 부여한 작업과 해당 리소스에 적용할 조건을 함께 검사한다. 기본값은 거부다. 예를 들어 편집자라도 자기 조직에 속한 본인 문서만 수정할 수 있게 한다.

```python
from shared_authorization import Authorizer

gate = Authorizer(
    grants={"editor": {"edit"}},
    policies={
        "edit": [
            lambda a, op, r, c: a["id"] == r["owner"],
            lambda a, op, r, c: a["org"] == r["org"],
        ]
    },
    roles=lambda a: a["roles"],
)
actor = {"id": 7, "org": 1, "roles": ["editor"]}
document = {"owner": 7, "org": 1}
decision = gate.check(actor, "edit", document, {})
if decision:
    document["title"] = "초안"

assert decision.allowed and decision.reason == "allowed"
assert not gate.check(actor, "edit", {"owner": 7, "org": 2}, {})
```

[기본 예제](examples/basic.py)는 위와 같은 조건으로 세 문서를 검사한다. 변경 기록에는 첫 문서만 남아 `updated [1]`이 출력된다.

## 설치와 실행

Python 3.10 이상에서 실행한다. 아래 명령은 이 디렉터리의 깨끗한 사본과 새 가상환경에서 시작한다. 기본 방식은 wheel 설치다.

```sh
python -m pip install .
python -m pip check
python examples/basic.py
python examples/custom.py
```

소스 복사는 별도의 빈 호스트에서 사용한다. `src/shared_authorization` 전체를 `py.typed`와 함께 Python import 경로에 두면 된다. POSIX 셸에서는 다음처럼 예제와 모듈을 나란히 둘 수 있다.

```sh
host=$(mktemp -d)
cp -R src/shared_authorization "$host/"
cp examples/basic.py examples/custom.py "$host/"
(cd "$host" && python basic.py && python custom.py)
```

두 방식 모두 런타임 패키지 설치가 추가로 필요하지 않다. 빌드에만 Hatchling 1.26 이상 2 미만을 쓴다. 표준 라이브러리의 불변 자료형과 호출 가능한 객체로 목록 대조와 조건 결합을 구현한다. 호스트마다 다른 사용자 타입과 업무 규칙을 유지하면서 누락·오류 시 거부 규칙을 공유할 수 있다. 별도 정책 엔진의 배포, 라이선스나 보안 업데이트를 관리할 필요가 없다. 배포에는 보안 패치가 제공되는 Python을 선택한다. 3.10은 호환 하한이다.

## 공개 계약

[명세](component.yaml)의 모든 입력은 필수다. `Actor`, `Resource`, `Context`는 호스트가 선택하는 타입이다.

- `Authorizer(grants, policies, roles)`는 역할별 작업 목록, 작업별 조건 순서, 행위자에서 역할 목록을 구하는 함수를 받는다. 구성 시 두 매핑과 내부 목록을 복사한다. 콜백은 같은 객체를 참조한다. 정책을 변경할 때는 새 인스턴스를 만든다.
- `Authorizer.check(actor, action, resource, context) -> Decision`은 한 번의 동기 판정이다. 리소스와 문맥은 그대로 전달한다. 호출 결과를 저장하지 않는다.
- `Policy[Actor, Resource, Context]`는 위 네 인자를 같은 순서로 받아 `bool`을 돌려주는 함수 타입이다. 역할만 확인하는 작업에도 `{"view": [lambda a, op, r, c: True]}`처럼 조건을 명시한다.
- `Decision(allowed: bool, reason: str)`은 불변이다. `bool(decision)`은 `decision.allowed`와 같다. 아래 허용 코드에는 실제 `True`, 거부 코드에는 실제 `False`만 대응한다. 직접 만들 때 다른 조합은 `ValueError`다.

역할과 작업은 공백만으로 이루어지지 않은 비어 있지 않은 일반 `str`이다. 하위 클래스는 받지 않는다. 열거형을 쓰는 호스트는 일반 문자열인 `.value`를 전달한다. 대소문자와 공백을 포함해 정확히 비교한다. 별표에 특별한 의미는 없다. 역할·작업 목록은 `Collection[str]`, 조건은 순서가 있는 `Sequence[Policy]`다. 문자열·바이트열·매핑 자체는 목록으로 받지 않는다. 목록은 길이와 실제 순회한 항목 수가 일치해야 한다. 구성 매핑과 모든 목록은 다시 순회할 수 있어야 한다. `Iterator`를 겸하거나 비동기 대기가 가능한 객체는 순회 전에 거부한다.

정적 매핑·목록 구조, 이름 또는 호출 가능 여부가 잘못되면 생성 시 콜백을 실행하지 않고 `ValueError`를 낸다. 빈 매핑과 빈 목록은 권한을 부여하지 않는다.

역할 목록과 `grants`의 각 값에 매핑 자체를 전달하면 각각 판정 거부와 구성 오류가 발생한다. 모든 키가 실제로 활성화된 경우에만 `.keys()`를 사용한다. 참·거짓 플래그를 쓰는 호스트는 먼저 필터링한다.

```python
flags = {"reader": True, "editor": False}
active_roles = [role for role, enabled in flags.items() if enabled is True]
assert active_roles == ["reader"]
```

### 판정 순서와 오류

앞 단계에서 실패하면 이후 콜백은 호출하지 않는다. 조건은 선언 순서대로 실행한다. 첫 실패에서 멈추므로 앞뒤의 다른 허용이 명시적 거부를 뒤집을 수 없다.

| 검사 | 결과 코드 | 허용 |
| --- | --- | --- |
| 작업 이름이 잘못됐거나 해당 조건이 없거나 비어 있음 | `missing_policy` | 거부 |
| 역할 반환 구조 또는 역할 중 하나라도 잘못됨 | `invalid_roles` | 거부 |
| 역할이 없거나 어떤 역할도 그 작업을 부여하지 않음 | `not_granted` | 거부 |
| 조건 하나가 명시적으로 `False`를 반환 | `denied` | 거부 |
| 조건이 1, None, 코루틴 등 bool 이외의 값을 반환 | `invalid_policy_result` | 거부 |
| 역할 추출·순회나 조건 실행 도중 `Exception` 발생 | `callback_error` | 거부 |
| 한 역할 이상이 작업을 부여하고 모든 조건이 실제 `True`를 반환 | `allowed` | 허용 |

미등록 역할은 아무 권한도 더하지 않는다. 조건과 역할 추출기의 인자 불일치도 호출 시 거부된다. 코루틴 함수로 식별되는 역할 추출기와 조건은 호출 전에 각각 `invalid_roles`, `invalid_policy_result`로 거부한다. 동기 콜백이 잘못 반환한 코루틴 등도 거부한다. 반환한 객체를 실행하거나 기다리거나 닫지 않는다. 호스트는 자신이 만든 작업과 코루틴을 직접 관리하고 정리한다. 동기 콜백에서 새 코루틴을 만들어 그대로 반환하면 미실행 경고가 발생할 수 있다.

프로세스 종료·인터럽트 등 `Exception` 밖의 신호는 전파한다. 판정을 얻지 못한 호스트는 보호 작업을 실행하지 않아야 한다.

입력이나 예외 내용을 기록하지 않는다. 구성 검사 중 발생한 내부 예외는 공개 `ValueError`에 연결하지 않는다. 호스트가 이미 예외를 처리하는 중에 `Authorizer`나 `Decision` 생성이 실패해도 표준 traceback에는 호스트의 앞선 예외를 표시하지 않는다. Python의 `__context__`에는 호스트가 처리 중인 예외가 남을 수 있다. 호스트의 오류 수집기는 숨겨진 예외나 프레임의 지역 변수를 기록하지 않도록 설정한다. 호스트는 거부 코드로 구성·데이터 오류를 조사하고 요청자에게는 리소스 존재 여부를 드러내지 않는 응답을 선택한다.

## 정책 교체와 호스트 책임

[확장 예제](examples/custom.py)는 사전 대신 `Member`와 `Document`를 받는다. 조직 조건을 유지하고 소유자 조건만 바꾼다. 위임 목록은 호스트가 해당 사용자와 작업에 대해 조회한 문서 ID 집합이다. 출력은 `owner [1]`과 `assigned_or_owner [1, 2]`다. 다른 조직의 3번 문서는 위임 목록에 있어도 변경되지 않는다.

인증, 역할 배정, 조직 관리, 최신 데이터 조회와 유효성 검사는 호스트가 담당한다. 요청자가 보낸 역할이나 소유자 정보를 그대로 신뢰하지 않는다. 호스트가 실제 작업에 맞는 작업 이름을 고정하고 판정한 바로 그 대상에만 쓰기를 적용한다. 판정과 쓰기 사이의 권한·데이터 변경은 호스트가 트랜잭션이나 버전 확인으로 방지한다. 이 모듈에는 DB, 정책 언어, 관리 UI, 분산 판정 기능이 없다.

## 비용과 수명

- 인스턴스는 역할별 작업 집합과 작업별 조건, 역할 추출기를 보관한다. 콜백에 캡처한 데이터도 그만큼 남는다. 요청 객체를 캡처하지 않는 순수 동기 함수를 사용한다.
- 요청마다 역할 전체를 확인하고 중복을 제거한다. 평균적으로 역할 수와 해당 작업의 조건 수에 비례하는 시간에 콜백 실행 비용이 더해진다. 임시 집합은 역할 수만큼 커진다. 호스트가 입력 크기, 동시 요청 수와 콜백 비용을 제한한다.
- 자체 타이머·작업·재시도·연결·캐시가 없다. 콜백의 대기나 부작용을 취소하거나 되돌릴 수 없다. 빌린 자원은 호스트가 정리한다. 호출 후 요청 참조는 보관하지 않으며 인스턴스도 별도 종료 절차 없이 참조를 해제한다.
- 컨테이너에는 호환 Python과 모듈만 필요하다. 추가 OS·CPU 제약, 드라이버, 서비스, 환경변수, 관리자·쓰기 권한, 비밀 또는 볼륨이 필요 없다. 재시작 시 호스트가 구성을 다시 주입한다.

## 검증과 복원

wheel 설치 환경에 시험 도구만 추가한다.

```sh
python -m pip install 'pytest>=8,<10'
python -m pytest -q tests
```

[권한표와 실패 시험](tests/test_authorization.py)은 역할·소유권·조직·거부 조합과 100회 반복한 성공·오류 후 참조 해제를 확인한다. [호스트 시험](tests/test_host.py)은 두 모델에서 요청별 쓰기 횟수를 확인한다. 외부 호스트에서는 위의 두 반입 방식별로 기본·확장 예제를 실행하고 출력과 import 위치를 확인한다.

[배포 이력](RELEASES.md)에서 검증한 환경과 복원용 커밋·해시를 확인한다. 업데이트 전에 기존 wheel 또는 소스 사본과 호스트의 구성·잠금을 보존하고 새 환경에서 권한표를 다시 검증한다.

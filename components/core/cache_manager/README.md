# Cache Manager 0.1.0

한 프로세스에서 자주 읽는 결과를 문자열 키로 잠시 보관한다. Python 3.10 이상에서 이 디렉터리의 `python -m pip install .`로 설치한다. 소스 복사는 `src/shared_cache_manager`를 같은 이름으로 호스트의 Python import 경로에 둔다.

```python
from shared_cache_manager import Cache, CacheHit, MemoryCache

cache: Cache[str | None] = MemoryCache(max_items=128, default_ttl=60)
cache.set("42", None, ttl=5)
assert cache.get("42") == CacheHit(None)
assert cache.get("43") is None
assert cache.get("42", bypass=True) is None
assert cache.delete("42")
```

[실행 예제](examples/basic.py)는 원본에 이름이 없다는 결과를 5초만 보관한다. 만료 후 다시 읽고, 강제 조회 시 호스트가 새 값을 저장한다. `python examples/basic.py`의 성공 출력은 `Cache Manager OK`다.

## 공개 계약

호스트는 `Cache[T]` 프로토콜을 받아 같은 메서드를 제공하는 구현으로 교체할 수 있다. [명세](component.yaml)에 전체 서명과 검증 명령이 있다.

| 호출 | MemoryCache의 동작 |
| --- | --- |
| `get(key, *, bypass=False)` | 유효하면 `CacheHit(value)`를 반환한다. 미존재·만료 시 `None`이다. 우회하면 시계와 항목을 읽지 않고 `None`을 반환한다. |
| `set(key, value, *, ttl=None)` | 값을 저장하거나 교체한다. TTL은 저장 시점부터 다시 계산하며 조회로 연장하지 않는다. |
| `delete(key)` | 즉시 무효화한다. 제거 시 유효했다면 `True`, 이미 만료됐거나 없으면 `False`다. |
| `clear()` | 만료 여부에 관계없이 모두 비운다. |
| `expire()` | 전체를 순회하고 이번에 회수한 만료 항목 수를 반환한다. |

## 시간과 용량

- `default_ttl=None`이 기본이며 시간 제한이 없다. `set`의 `ttl` 생략 또는 `None`은 이 설정을 따른다. 숫자를 지정하면 해당 저장에 우선한다. 0은 기존 키까지 지우고 저장하지 않는다.
- `clock`은 기본적으로 `time.monotonic`이다. 인자 없이 호출하면 감소하지 않는 초를 반환해야 한다. 현재 시각이 저장 시각과 TTL의 합에 도달하면 만료된다. 부동소수점 정밀도보다 작은 TTL은 즉시 만료될 수 있다.
- `max_items`는 양의 정수로 기본 256개다. 저장·교체·조회 성공 시 가장 최근 사용으로 표시한다. 새 키를 넣을 공간이 없으면 만료 항목을 모두 회수하고, 하나도 없으면 가장 오래 사용하지 않은 항목 하나를 제거한다.
- 일반 조회와 삭제는 해당 키만 정리한다. 유휴 상태에서는 만료 값이 남을 수 있다. 즉시 회수가 필요하면 호스트가 `expire()`를 호출한다. 조회·삭제는 평균 O(1), 만료 일괄 정리와 가득 찬 캐시의 새 키 삽입은 O(n)이다. 별도 정리 스레드나 만료 이력을 두지 않는다.

## 입력과 운영 경계

- 키는 빈 문자열을 포함한 내장 `str`, 우회는 `bool`, 용량은 내장 `int`다. 시간은 유한한 float로 표현할 수 있는 내장 `int` 또는 `float`이며 TTL은 0 이상이다. 숫자에 bool은 허용하지 않는다. 타입 오류는 `TypeError`, 범위 오류와 유한하지 않은 만료 시각은 `ValueError`다. 잘못된 입력은 기존 값을 교체하지 않는다.
- 같은 인스턴스의 각 연산을 잠금으로 보호한다. 주입한 시계도 잠금 안에서 실행되므로 짧게 끝나야 하며 같은 캐시를 다시 호출하면 안 된다. 시계 예외는 변경 전에 호출자에게 전파된다. 조회 후 원본 읽기와 저장 사이에는 다른 호출이 들어올 수 있다. 중복 조회 방지, 쓰기 순서, 원본 변경 시 무효화와 실패 시 대체 동작은 호스트가 정한다.
- 캐시는 값을 복사하거나 닫지 않는다. 반환된 값의 변경도 공유되므로 호스트가 필요에 따라 복사하거나 동기화한다. 호스트가 인스턴스 수명과 값 크기를 제한하고 종료 시 참조를 해제한다. 바이트 한도, 프로세스 간 공유, 영속화, 자동 갱신은 제공하지 않는다.

## 의존성과 검증

표준 라이브러리의 `OrderedDict`로 순서와 값을 함께 관리하고 `Lock`으로 보호한다. 외부 런타임 패키지, 서비스, 환경변수, 쓰기 권한이나 특정 OS가 필요 없다. 개발 환경에서 Hatchling 1.33.0은 wheel 빌드에, pytest 9.2.0은 시험에만 사용했다.

Ubuntu 22.04.5 x86-64, CPython 3.10.12에서 제어 시계, 100회 반복 회수, 스레드 4개의 각 100회 접근을 시험했다. 처리량이나 다른 OS의 동작은 측정하지 않았다.

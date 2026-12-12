# Configuration Manager

애플리케이션이 소유한 Pydantic 모델에 TOML과 환경변수를 적용한다. 시작할 때 설정 누락과 오타를 찾고, 동일한 코드에 로컬·테스트·운영 값을 주입하기에 적합하다. 전역 설정 객체를 만들거나 FastAPI를 시작할 필요가 없다.

원격 비밀 관리, 설정 파일 쓰기, 실시간 변경 감시, 여러 파일의 자동 검색이 핵심인 시스템에는 별도 도구가 필요하다.

## 지원 환경과 설치

Python 3.10 이상, Pydantic `>=2.12,<3`을 사용한다. Python 3.10은 Tomli `>=2,<3`이 필요하고 3.11부터는 표준 `tomllib`을 사용한다. 다른 Shared Component에 의존하지 않는다.

- **Package Dependency 권장**. 이 디렉터리에서 `python -m pip install .`을 실행한다. 외부로 옮길 때는 `python -m pip wheel --no-deps -w dist .`로 wheel을 만들고 대상 프로젝트에서 해당 파일을 설치한다. 배포 이름은 `shared-components-configuration`이다.
- **Source Copy**. [src/shared_configuration](src/shared_configuration) 전체를 호스트의 Python import 경로에 같은 이름으로 복사한다. `py.typed`를 포함하고 캐시를 제외한다. 대상 환경에서 다음 의존성을 설치한다.

```sh
python -m pip install 'pydantic>=2.12,<3' 'tomli>=2,<3; python_version < "3.11"'
```

## 컨테이너 환경

호스트 이미지 빌드 중 wheel을 설치한다. 대상 OS·CPU·Python에 맞는 `pydantic-core` wheel이 필요하다. 별도 데몬, 관리자 권한, 쓰기 가능한 파일 시스템은 필요 없다. 호스트가 환경변수 또는 읽을 수 있는 TOML 파일의 경로를 전달한다. 비밀은 이미지와 샘플 파일에 넣지 않는다.

[Docker 소비자 예제](../../../examples/configuration_consumer/Dockerfile)는 비밀이 없는 기본 TOML과 앱만 배치한다. 실행 시 `REPORT_PAGE__ROWS`를 주입한다. [통합 절차](../../../docs/usage/INTEGRATION_GUIDE.md)와 [버전 이력](RELEASES.md)에서 이미지 검증과 기존 버전 복원 방법을 확인할 수 있다.

## 최소 실행 예제

```python
from pydantic import BaseModel, Field
from shared_configuration import load_settings


class Settings(BaseModel):
    port: int = Field(default=8000, ge=1, le=65535)


settings = load_settings(Settings, environ={"APP_PORT": "9000"})
print(settings.port)  # 9000
```

## 공개 인터페이스

```python
load_settings(
    model: type[Model],
    *,
    path: str | Path | None = None,
    environment: str | None = None,
    prefix: str = "APP_",
    environ: Mapping[str, str] | None = None,
) -> Model
```

`Model`은 호출자가 정의한 `pydantic.BaseModel`의 하위 클래스다. 매번 새로 읽어 검증된 인스턴스를 반환하며 파일과 환경변수를 변경하지 않는다.

| 인자 | 규칙 |
| --- | --- |
| `path` | 생략하면 파일을 읽지 않는다. 상대 경로는 현재 작업 디렉터리 기준이며 지정한 파일이 없으면 실패한다. |
| `environment` | `[environments.<이름>]` 중 하나를 대소문자까지 일치시켜 선택한다. 생략하면 공통 설정만 적용한다. |
| `prefix` | 대문자로 시작하고 밑줄 하나로 끝난다. 내부에는 대문자·숫자와 단일 밑줄을 사용한다. 예를 들어 `MY_API_`를 쓸 수 있다. |
| `environ` | 생략 시 현재 프로세스의 환경변수를 읽는다. 매핑을 전달하면 해당 값들만 읽고, 빈 매핑이면 환경변수를 사용하지 않는다. |

## 설정과 커스터마이징

낮은 우선순위부터 **모델 기본값 → TOML `[default]` → 선택한 `[environments.<이름>]` → 접두사가 붙은 환경변수** 순서다. TOML과 환경변수에서 중첩 테이블은 같은 이름의 하위 필드만 덮어쓴다. 배열과 단일 값은 통째로 교체한다. 병합한 뒤 모델이 누락된 필드의 기본값을 채운다.

```toml
[default.server]
host = "localhost"
port = 8000

[environments.preview.server]
port = 8080
```

`environment="preview"`와 `APP_SERVER__PORT=9000`을 함께 쓰면 `server.host`는 `localhost`, `server.port`는 `9000`이다. 호스트 모델에 `server`를 중첩 BaseModel로 정의한다.

- TOML 최상위에는 `default`와 `environments` 테이블만 허용한다. 선택한 프로필의 병합 결과를 검증한다. 미선택 프로필은 테이블 형태만 검사한다.
- 환경변수 이름은 대소문자를 구분한다. 접두사 뒤의 대문자 이름을 소문자 필드에 대응시킨다. 단일 밑줄은 이름에 속하고 `__`는 중첩 경계다. 다른 접두사는 무시한다. `APP_SERVER`와 `APP_SERVER__PORT`가 함께 있으면 실패한다.
- 환경변수 값은 문자열 그대로 전달한다. Pydantic이 모델 규칙에 따라 형변환한다. 빈 문자열도 입력값이다. 모델 필드명으로 검증하며 알 수 없는 필드는 거부한다. `Field`, `field_validator`, `model_validator`로 호스트 제약을 정의한다. 모델 기본값까지 검사하려면 `ConfigDict(validate_default=True)`를 설정한다.

## 실패 계약

`ConfigurationError`는 `ValueError`의 하위 클래스다. `code: str`과 `fields: tuple[str, ...]`를 제공한다. `fields`에는 식별할 수 있는 최상위 모델 필드만 정렬해 담는다. 잘못된 키나 모델 전체에 대한 오류라면 비어 있을 수 있다.

| 코드 | 확인할 사항 |
| --- | --- |
| `file_unreadable` | 경로가 맞고 읽기 권한이 있는가 |
| `invalid_toml` | UTF-8, TOML 문법, 중복 키가 유효한가 |
| `invalid_structure` | 최상위 테이블과 프로필 형식이 맞는가 |
| `unknown_environment` | 지정한 프로필이 파일에 존재하는가 |
| `invalid_prefix` | 접두사 형식이 맞는가 |
| `invalid_variable` | 환경변수 이름이나 상위·하위 키가 충돌하는가 |
| `invalid_settings` | 필수 값, 추가 키, 타입과 모델 제약을 만족하는가 |

설정 오류에는 원본 값과 검증기 메시지를 싣지 않는다. 비밀은 코드나 파일에 커밋하지 말고 호스트가 공급하며 비밀 필드에는 `SecretStr` 등을 사용한다. 모델 자체 출력, 로컬 변수를 수집하는 오류 추적기, 사용자 정의 검증기의 로그와 프로그래밍 오류는 호스트에서 관리해야 한다.

## 검증

이 디렉터리에서 새 가상환경을 활성화하고 실행한다.

```sh
python -m pip install . 'pytest>=8,<10'
python -m pytest -q tests
DEMO_PORT=9000 python examples/basic.py
```

[실행 예제](examples/basic.py)는 [설정 파일](examples/settings.toml)을 읽는다. 다른 `DEMO_` 변수가 없을 때 결과는 `preview on port 9000`이다. 환경변수를 생략하면 포트가 8080이다. `DEMO_PORT=0`은 `invalid_settings (port)`로 실패한다. 저장소에서 외부 프로젝트에 패키지와 복사본을 각각 통합하는 방법은 [통합 가이드](../../../docs/usage/INTEGRATION_GUIDE.md)에 있다.

## 한계

신뢰할 수 있는 크기의 로컬 TOML 설정 파일을 전제로 한다. YAML, .env, 환경변수의 JSON 배열 해석, 별칭을 통한 입력, 원격 설정 조회와 자동 갱신은 제공하지 않는다. 안정적인 이식을 위해 TOML 1.0 범위의 문법을 권장한다.

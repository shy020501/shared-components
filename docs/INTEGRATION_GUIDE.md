# 외부 프로젝트 통합 가이드

## 1. 필요한 항목 선별

1. [registry.yaml](../registry.yaml)의 `summary`, `tags`, `languages`, `frameworks`를 읽는다. 예를 들어 `settings`와 `Python`을 찾으면 `configuration`이 후보가 된다.
2. 해당 `path`의 [component.yaml](../components/core/configuration/component.yaml)에서 `runtime`, `requirements`, `limitations`, 두 종류의 의존성, `public_api`와 `integration.default`를 확인한다.
3. [Component README](../components/core/configuration/README.md)에서 사용하지 말아야 하는 상황과 실패 계약을 살핀다. 필수 Component가 있으면 같은 방법으로 정확한 버전을 먼저 준비한다. 외부 라이브러리의 호환 범위가 호스트와 맞는지 확인한다.

예시는 Linux의 POSIX 셸과 Python 3.10 이상을 사용한다. **각 절은 저장소 루트에서 독립적으로 시작**한다. 저장소의 가상환경이 활성화되지 않은 셸에서 대상 환경을 만든다. 명령은 [작은 소비자](../examples/configuration_consumer/main.py)를 임시 디렉터리로 복사하며 원본 파일을 수정하지 않는다.

## 2A. 패키지로 설치하기 · 기본 방식

```sh
consumer=$(mktemp -d)
cp examples/configuration_consumer/main.py examples/configuration_consumer/report.toml "$consumer/"
python3 -m pip wheel --wheel-dir "$consumer/wheels" ./components/core/configuration
(
  cd "$consumer" || exit 1
  python3 -m venv .venv
  .venv/bin/python -m pip install --no-index --find-links wheels shared-components-configuration==0.1.0
  .venv/bin/python -m pip check
  REPORT_PAGE__ROWS=17 .venv/bin/python main.py
)
```

빌드할 때 런타임 의존성의 wheel도 함께 준비한다. 대상에서는 원본 경로나 외부 패키지 레지스트리 없이 설치할 수 있다. 대상 OS와 Python 버전에 맞는 wheel을 준비한다. 실제 프로젝트는 대상의 의존성 명세에 패키지 버전을 기록하고 빌드 산출물을 보관한다.

## 2B. 소스 복사로 통합하기

```sh
consumer=$(mktemp -d)
cp examples/configuration_consumer/main.py examples/configuration_consumer/report.toml "$consumer/"
cp examples/configuration_consumer/requirements-source.txt "$consumer/"
cp -R components/core/configuration/src/shared_configuration "$consumer/"
printf '%s\n' 'configuration 0.1.0' > "$consumer/component-versions.txt"
(
  cd "$consumer" || exit 1
  python3 -m venv .venv
  .venv/bin/python -m pip install -r requirements-source.txt
  .venv/bin/python -m pip check
  REPORT_PAGE__ROWS=17 .venv/bin/python main.py
)
```

실제 프로젝트에서는 `integration.source_copy.include`에 지정된 경로를 호스트의 import 경로 아래로 가져간다. 깨끗한 소스에서 복사하고 캐시와 빌드 산출물은 제외한다. 같은 모듈의 설치본과 복사본을 한 환경에 섞지 않는다. 대상 프로젝트의 의존성 파일에 [외부 의존성](../examples/configuration_consumer/requirements-source.txt)을 반영하고 출처, 버전, 로컬 변경을 기록한다.

## 3. 성공과 실패 확인

두 방식 모두 출력은 `Preview | rows=17 | header=True`다. `$consumer` 안에서 `.venv/bin/python main.py`만 실행하면 프로필 값 5가 나온다. `REPORT_PAGE__ROWS=101`로 실행하면 표준 오류에 `invalid_settings (page)`를 쓰고 코드 2로 종료한다.

저장소에서 [개발 환경](../README.md#검증)을 준비한 다음 `python scripts/verify_portability.py`를 실행하면 위 두 경로의 이식성을 더 강하게 검사한다.

- Linux에서 `bwrap`과 사용자·네트워크 네임스페이스 사용 권한이 필요하다. 준비 단계는 저장소 밖 임시 복사본에서 wheel을 만들고 해당 버전의 의존성을 다운로드한다. 이때 패키지 인덱스 또는 적절한 로컬 캐시가 필요하다.
- 별도 가상환경 두 개에서 원본 저장소를 빈 디렉터리로 가리고 네트워크를 격리한 뒤 설치한다. 실행할 때는 빌드 복사본과 wheel 디렉터리도 가린다.
- 실제 모듈 경로, `pip check`, 기본 프로필, 환경변수 덮어쓰기와 잘못된 입력의 출력·종료 코드를 검사한다. 실패 시 성공으로 간주하지 않는다. 임시 작업물은 종료 시 정리된다.

## 4. 업그레이드

새 버전의 명세에서 공개 시그니처, 오류, 런타임과 의존성 차이를 확인한다. 패키지는 wheel과 잠금 버전을 교체한다. 소스 복사는 기존 변경을 비교해 새 파일에 반영한다. 호스트의 개별·조합 테스트와 격리 실행을 다시 통과한 뒤 배포한다. 저장소 바깥 경로를 가리키는 심볼릭 링크, `PYTHONPATH`나 editable 설치를 배포 조건으로 남기지 않는다.

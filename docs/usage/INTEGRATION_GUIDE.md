# 외부 프로젝트에서 사용하기

## 1. 필요한 항목 선별

1. [Registry](../../registry.yaml)의 `summary`, `tags`, `languages`, `frameworks`를 확인한다. 예를 들어 `settings`와 `Python`을 찾으면 `configuration`이 후보가 된다.
2. 선택한 `path`에서 [component.yaml](../../components/core/configuration/component.yaml)을 읽는다. 런타임, 시스템 요구사항, 두 종류의 의존성, 기본 통합 방식, 공개 API와 제약을 확인한다.
3. [Component README](../../components/core/configuration/README.md)에서 적합한 상황과 오류 처리, 커스터마이징 방법을 확인한다.
4. [최소 예제](../../components/core/configuration/examples/basic.py)와 [독립 소비자](../../examples/configuration_consumer/main.py)를 실행해 검증한다. 필수 Component가 있으면 같은 방식으로 정확한 버전을 먼저 준비한다.

아래 각 절은 Linux의 POSIX 셸과 Python 3.10 이상에서 저장소 루트를 기준으로 독립 실행한다. 원본과 분리된 새 환경을 만들기 위해 가상환경을 활성화하지 않은 셸에서 시작한다. 예제 소비자는 보고서 스키마를 직접 정의한다. 호스트의 실제 배포에는 사용한 모듈과 런타임 의존성만 필요하다.

## 2A. wheel 설치 · 기본 방식

```sh
consumer=$(mktemp -d)
cp examples/configuration_consumer/main.py examples/configuration_consumer/report.toml "$consumer/"
python3 -m pip wheel --only-binary=:all: --wheel-dir "$consumer/wheels" ./components/core/configuration
(
  cd "$consumer" || exit 1
  sha256sum wheels/*.whl > SHA256SUMS
  sha256sum -c SHA256SUMS
  python3 -m venv .venv
  .venv/bin/python -m pip install --no-index --find-links wheels shared-components-configuration==0.1.0
  .venv/bin/python -m pip check
  .venv/bin/python -m pip freeze > runtime.lock
  REPORT_PAGE__ROWS=17 .venv/bin/python main.py
)
```

대상 OS, 아키텍처와 Python 버전에 맞춰 wheel을 준비한다. 설치 파일과 신뢰할 수 있는 출처에서 확보한 체크섬을 함께 보존한다. 위 명령은 현재 작업 트리의 빌드 결과를 기록한다. 최초 배포본 자체가 필요하면 4절을 사용한다.

## 2B. 소스 복사

```sh
consumer=$(mktemp -d)
cp examples/configuration_consumer/main.py examples/configuration_consumer/report.toml "$consumer/"
cp examples/configuration_consumer/requirements-source.txt "$consumer/"
mkdir "$consumer/shared_configuration"
cp components/core/configuration/src/shared_configuration/__init__.py \
   components/core/configuration/src/shared_configuration/py.typed "$consumer/shared_configuration/"
(
  cd "$consumer" || exit 1
  printf '%s\n' 'id=configuration' 'version=0.1.0' 'source=shy020501/shared-components' \
    'commit=7bcf79257df8967c5cea0822a8b766f08058bb6f' \
    'path=components/core/configuration/src/shared_configuration' \
    'local_changes=none' > component-versions.txt
  sha256sum shared_configuration/* > source.sha256
  python3 -m venv .venv
  .venv/bin/python -m pip install -r requirements-source.txt
  .venv/bin/python -m pip check
  .venv/bin/python -m pip freeze > runtime.lock
  REPORT_PAGE__ROWS=17 .venv/bin/python main.py
)
```

위 예시는 최초 0.1.0과 동일한 두 소스 파일을 전제로 한다. 다른 버전은 `integration.source_copy.include`를 기준으로 복사 대상을 정하고 실제 출처와 커밋으로 바꾼다. 커스터마이징할 때 원본 해시와 변경 사유, 로컬 패치 또는 소비자 커밋 ID도 남긴다. 설치본과 복사본은 각각 다른 환경에서 사용한다.

## 3. 결과 및 Docker 확인

두 방식 모두 출력은 `Preview | rows=17 | header=True`다. 각 소비자 디렉터리에서 `.venv/bin/python main.py`만 실행하면 행 수는 5다. `REPORT_PAGE__ROWS=101`로 실행하면 표준 오류에 `invalid_settings (page)`를 쓰고 코드 2로 종료한다.

[소비자 Dockerfile](../../examples/configuration_consumer/Dockerfile)은 Python 3.13 이미지의 빌드 단계에서 wheel과 [호스트 제약 파일](../../examples/configuration_consumer/requirements-docker.txt)을 사용해 가상환경을 만든다. 최종 이미지에는 그 환경과 소비자의 `main.py`, 비밀이 없는 `report.toml`만 추가한다. Docker Engine을 사용할 수 있는 셸에서 다음과 같이 [검증 프로그램](../../examples/configuration_consumer/verify_docker.py)을 실행한다.

```sh
tools=$(mktemp -d)
python3 -m venv "$tools/venv"
"$tools/venv/bin/python" -m pip install 'build>=1.2,<2' 'hatchling>=1.26,<2'
"$tools/venv/bin/python" examples/configuration_consumer/verify_docker.py
```

빌드에는 기본 이미지와 패키지 공급원이 필요하다. 실행 검증은 저장소 마운트 없이 UID/GID 10001, 읽기 전용 루트, 네트워크 차단 상태에서 수행한다. 검증용 컨테이너와 이미지는 스크립트가 정리한다.

실제 배포에서는 호스트가 이미지, 환경변수, 설정 경로, 서비스 주소와 볼륨 권한을 관리한다. 비밀은 실행 시 필요한 범위로 주입하고 빌드 사본, 빌드 인자, 이미지의 환경변수 기본값과 로그에서 제외한다. 빌드 중 필요한 인증 정보는 [Docker 빌드 시크릿](https://docs.docker.com/build/building/secrets/)으로 전달한다.

## 4. 과거 버전 재현

Registry는 ID별 현재 버전 하나만 가리킨다. 기존 프로젝트에서 사용한 ID·버전과 커밋, 패키지 파일명·체크섬 또는 소스 복사 이력을 먼저 찾는다. 없다면 해당 Component의 [버전 이력](../../components/core/configuration/RELEASES.md)과 대조한다. 태그를 사용할 때도 최종 커밋 해시를 확인한다.

보관한 wheel이 있으면 체크섬을 신뢰 가능한 기록과 비교한 뒤 2A의 오프라인 설치를 사용한다. 직접 재빌드할 때는 해당 커밋이 있는 Git 저장소에서 아래 절차를 따른다. 원래 작업 트리를 전환하지 않는다. 기준 wheel의 환경은 CPython 3.10.12, Linux x86-64다.

```sh
revision=7bcf79257df8967c5cea0822a8b766f08058bb6f
restore=$(mktemp -d)
mkdir "$restore/source"
git archive "$revision:components/core/configuration" | tar -xf - -C "$restore/source"
git show "$revision:requirements-dev.txt" > "$restore/build-constraints.txt"
python3 -m venv "$restore/builder"
"$restore/builder/bin/python" -m pip install -c "$restore/build-constraints.txt" build hatchling
"$restore/builder/bin/python" -m build --wheel --no-isolation --outdir "$restore" "$restore/source"
(
  cd "$restore" || exit 1
  printf '%s  %s\n' faec0faf7d9cbbe86acc04f33fa46af933ef8ca73657a0c743182220176c696f \
    shared_components_configuration-0.1.0-py3-none-any.whl | sha256sum -c -
)
```

빌드 제약 파일은 복원용 임시 환경에서만 쓴다. 해시가 다르면 설치를 중단하고 소스 커밋, 빌드 도구와 산출물 출처를 확인한다. 소스 복사본을 복구하려면 `$restore/source/src/shared_configuration`을 새 디렉터리로 복사하고 보관한 `source.sha256`과 비교한다. 그 뒤 로컬 패치를 다시 적용하고 소비자의 런타임 잠금 파일로 의존성을 복원한다.

## 5. 업데이트

새 버전의 공개 타입·기본값·오류와 릴리스 기록을 비교한다. 런타임, 시스템 라이브러리, 직접·전이 의존성의 호환성을 확인하고 별도 환경에서 호스트 테스트와 컨테이너 실행을 반복한다. 패키지는 wheel과 체크섬을, 소스 복사는 원본과 패치를, 두 방식 모두 버전 기록과 잠금 파일을 갱신한다. 롤백용 이전 산출물을 남긴다. 배포 대상에서 원본 경로를 가리키는 심볼릭 링크나 `PYTHONPATH`, editable 설치에 의존하지 않는다.

## 6. React Web 소스와 npm 패키지

[React 예제](../../templates/component/react/)를 사용해 두 방식 중 하나를 새 호스트에서 확인한다. 실제 도입 시에는 선택한 항목의 경로, 공개 import, 코드와 버전을 사용한다. 공개 이름 중 `Props`로 끝나거나 서명이 `type` 또는 `interface`와 공백으로 시작하는 항목은 타입 전용이다. 예제는 `import { Counter, type CounterProps } from "@shared-components/sample"`로 가져온 `CounterProps`를 타입 주석에 쓰고 `Counter`를 JSX로 렌더링한다. 문서화된 함수·훅은 각 API가 요구하는 문맥에서 호출한다. 아래 명령은 저장소 루트, POSIX 셸, Node.js 24, npm 11에서 시작한다. 각 방식은 새 `consumer` 경로에서 실행한다.

```sh
component=templates/component/react
consumer=$(mktemp -d)
cp "$component/examples/basic.tsx" "$consumer/"
```

**소스 복사 기본 방식**에서는 복사 목록 전체와 자산의 상대 경로를 보존한다. 소스 안의 `build/`나 `dist/`에 있는 입력 자산도 포함한다. 공개 이름을 복사한 엔트리에 매핑한다. 출처 커밋·버전·파일 해시와 적용한 패치를 별도 보관한다.

```sh
cp -R "$component/src" "$consumer/counter"
echo '{"compilerOptions":{"paths":{"@shared-components/sample":["./counter/index.ts"]}}}' > "$consumer/tsconfig.json"
```

**npm 패키지 방식**을 선택하면 위 복사 단계 대신 아래 명령으로 tarball을 만든다. 설치 전에 원본 Component에서 npm이 선택한 파일 목록과 tarball의 목록을 대조한다. tarball 경로에는 `package/` 접두사가 붙는다. 패키지 명세, README, 라이선스와 전체 src 외에 개발 파일이 들어 있거나 예상한 파일이 빠졌다면 설치를 중단한다. 설치할 파일과 체크섬을 보관한다. 이 패키지는 TSX와 CSS를 처리하는 번들러에서 사용한다.

```sh
(cd "$component" && npm pack --dry-run --json --offline --ignore-scripts &&
  npm pack --ignore-scripts --pack-destination "$consumer")
(cd "$consumer" && tar -tzf ./*.tgz && sha256sum ./*.tgz > SHA256SUMS && sha256sum -c SHA256SUMS)
```

어느 방식이든 호스트가 peer 범위를 만족하는 React와 React DOM 한 쌍을 설치한다. 복사 방식에서는 Metadata와 package.json에 명시된 추가 런타임 의존성도 직접 설치한다. 다음 예제는 호스트 잠금을 처음 만들고 깨끗하게 재설치한다.

```sh
(
  set -e
  cd "$consumer"
  echo '{"name":"consumer","private":true,"type":"module"}' > package.json
  npm install --ignore-scripts --save-exact react@19.3.1 react-dom@19.3.1
  npm install --ignore-scripts -D --save-exact typescript@6.0.3 @types/react@19.3.3 @types/react-dom@19.3.0 esbuild@0.28.2
  if test -f SHA256SUMS; then npm install --ignore-scripts --strict-peer-deps ./*.tgz; fi
  npm ci --ignore-scripts --strict-peer-deps
  npm ls react react-dom --all
  echo 'import {verify} from "./basic"; verify().then(() => document.title = "Passed")' > main.ts
  echo '{"extends":"./tsconfig.json","compilerOptions":{"jsx":"react-jsx","module":"ESNext","moduleResolution":"bundler","target":"ES2022","strict":true,"noEmit":true}}' > check.json
  if ! test -f tsconfig.json; then echo '{}' > tsconfig.json; fi
  ./node_modules/.bin/tsc -p check.json
  ./node_modules/.bin/esbuild main.ts --bundle --jsx=automatic --loader:.svg=file --outdir=dist
  echo '<!doctype html><link rel="stylesheet" href="main.css"><div id="root"></div><script src="main.js"></script>' > dist/index.html
)
```

브라우저로 `dist/index.html`을 열면 제목이 `Passed`이고 버튼에 `Count 1`이 표시된다. 다시 누르면 `Count 2`가 된다. 실제 웹 배포는 빌드 단계에서 잠금 설치, 타입 검사, 사용자 이벤트 테스트와 번들링을 마친 후 최종 이미지에서 정적 결과물만 제공한다. 서버 비밀이나 개발용 파일을 전달하지 않는다. 이전 버전 복원에는 호스트 잠금 파일, tarball 또는 소스 사본과 해당 버전의 빌드 설정을 함께 사용한다.

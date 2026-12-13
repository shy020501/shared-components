# Form System 배포 이력

## form_system 0.1.0 배포용 README 보완 · 2026-12-13

- `shy020501/shared-components`의 `648287486dc73da23de25c5d48cb35e2ef0653e3`에서 `components/frontend/form_system`을 재빌드했다. [예제 원본과 복사 방법](README.md#예약-예제-가져오기), [화면별 초기화 방법](README.md#필드와-제출-버튼-배치-바꾸기)을 보완했다. 직전 문서 갱신본과 비교해 패키지에서는 README만 바뀌었다. 패키지 구성, 공개 계약과 의존성은 그대로다. 외부 발행과 마이그레이션은 없다.
- `shared-components-form-system-0.1.0.tgz`의 SHA-256은 `044827dce78ce0862bf0772bf58f78a767a77baa5a8eba6892c2920460e13ea4`다. 복사 대상 `src/`의 Git tree ID는 `6df9d382bc90443b5d1620e01d1565b9a1d175bc`다. Ubuntu 22.04.5 x86-64, Node.js 24.23.0과 npm 11.21.3으로 세 기준본을 각각 재빌드해 해시와 소스를 대조했다.
- [복원 절차](#복원과-롤백)의 `revision`과 SHA-256을 원하는 항목의 값으로 함께 교체한다. 같은 버전과 파일명을 쓰므로 각 결과물을 커밋별로 보관한다. 이전 두 기준본은 아래 기록으로 복원한다.

## form_system 0.1.0 문서·예제 갱신 · 2026-12-13

- `shy020501/shared-components`의 `039509fc4ddad2eab5ff3fa40f5a983bd98f2864`에서 `components/frontend/form_system`을 로컬 재빌드했다. [두 예약 화면](README.md#필드와-제출-버튼-배치-바꾸기)과 검증을 추가했다. 공개 API, 기본값, 오류 처리, 지원 환경, 의존성과 잠금은 그대로다. 마이그레이션은 필요 없다.
- `src/` 전체의 Git tree ID는 `6df9d382bc90443b5d1620e01d1565b9a1d175bc`다. 재빌드한 `shared-components-form-system-0.1.0.tgz`의 SHA-256은 `032ef908ec87f9015a843cccc0501362307443f5feace4aa9b71e3fc848a7226`이다. 최초 기준본과 비교하면 패키지에서 README만 달라졌다. 외부에 발행하지 않았으며 같은 이름의 두 파일은 커밋별 디렉터리로 구분한다.
- Ubuntu 22.04.5 x86-64, Node.js 24.23.0, npm 11.21.3과 아래 최초 기준본의 React·TypeScript·Vitest·Chrome 버전에서 소스 복사와 npm 설치를 확인했다. 기본·맞춤 화면의 키보드 조작과 오류 설명 연결을 확인했다. 스크린 리더의 실제 음성 출력은 시험하지 않았다.
- 갱신본은 아래 [복원 절차](#복원과-롤백)에서 `revision`과 SHA-256을 이 항목의 값으로 바꿔 재현한다. 최초 기준본으로 되돌릴 때는 아래 값을 그대로 쓴다. 두 경우 모두 패키지를 풀어 `src/` 전체를 해당 커밋과 대조한다.

## form_system 0.1.0 · 2026-12-12

- `shy020501/shared-components`의 `components/frontend/form_system`에서 만든 최초 로컬 기준본이다. 외부 Registry에는 발행하지 않았다.
- 구현 커밋은 `1a7a5de91e97783f630ae083ae6027d853d616ee`이다. 기본 복사 대상은 `src/` 전체이고 Git tree ID는 `6df9d382bc90443b5d1620e01d1565b9a1d175bc`다.
- `shared-components-form-system-0.1.0.tgz`의 SHA-256은 `fab5fec50693b3eec1ba73958ae3ef479065cd18f6af4916da4f6022f02a67e7`다. README.md, package.json과 src의 네 파일을 포함한다. 기준 소스와 package-lock.json을 위 커밋에 보관한다. tarball은 아래 절차로 복원하며 장기 배포 시 호스트가 체크섬과 함께 별도 보관한다.
- Ubuntu 22.04.5 x86-64에서 Node.js 24.23.0과 npm 11.21.3으로 패키징했다. React와 React DOM 19.3.1, React Hook Form 7.93.0, TypeScript 6.0.3, Vitest 5.1.2와 Chrome 158.0.8127.107에서 검증했다. 소비자 이미지에서는 Linux amd64, Node.js 24.24.0과 npm 11.21.3으로 두 방식의 번들을 만들고 읽기 전용 컨테이너에서 UID 1000으로 제공했다.

### 호환성과 동작

React Web용 `Form<T>`, 타입 `FormProps<T>`와 `FormFields<T>`를 처음 제공한다. Node.js 24 이상, 호스트의 React·React DOM 각각 `^19.0.0`과 `react-hook-form@^7.93.0`이 필요하다. 다른 Component 의존성과 이전 버전에서의 마이그레이션은 없다.

[공개 계약](README.md#공개-계약)에 따라 마운트 초기값으로 시작하고 제출 시 검증한다. 제출 중 추가 제출과 초기화를 차단한다. 오류 메시지와 첫 오류 포커스를 제공하며 예외는 고정 문구로 알린다. 성공과 실패 모두 입력을 유지한다. 서버 요청 및 취소는 호스트가 맡는다. React Native와 Expo는 지원하지 않는다.

최초 배포 전 검토에서 예약 경로의 검증 우회를 차단했다. 최상위 `root` 또는 어느 위치든 `_f`, `constructor`, `prototype`, `__proto__`를 사용하는 데이터는 호스트에서 키를 변경한다. 따옴표, 대괄호와 빈 경로 조각은 허용하지 않는다. 배열 인덱스도 `rows.0.name`처럼 점으로 구분한다. `describe(name, helpId?)`로 기존 도움말을 유지할 수 있다. 이 폼의 검증 실패 시에만 해당 오류 입력으로 포커스를 옮긴다. CSS 타입 선언은 `form.css`에만 적용하므로 복사본을 갱신할 때 기존 `assets.d.ts`가 남지 않도록 src 전체를 교체한다.

### 복원과 롤백

기준 커밋을 가진 저장소 루트에서 POSIX 셸과 위 빌드 환경으로 실행한다. npm 패키지에는 README도 들어가므로 기준 커밋에서 복원한다.

```sh
(
  set -e
  restore=$(mktemp -d)
  umask 022
  revision=1a7a5de91e97783f630ae083ae6027d853d616ee
  component=components/frontend/form_system
  test "$(git rev-parse "$revision:$component/src")" = 6df9d382bc90443b5d1620e01d1565b9a1d175bc
  mkdir "$restore/source"
  git archive "$revision:$component" | tar -xf - -C "$restore/source"
  cd "$restore/source"
  npm pack --ignore-scripts --offline --pack-destination ..
  cd ..
  printf '%s  %s\n' fab5fec50693b3eec1ba73958ae3ef479065cd18f6af4916da4f6022f02a67e7 \
    shared-components-form-system-0.1.0.tgz | sha256sum -c -
  tar -xzf shared-components-form-system-0.1.0.tgz
  diff -r source/src package/src
  printf '%s\n' "$restore"
)
```

출력된 경로가 복원 디렉터리다. 해시가 다르면 설치를 중단하고 커밋과 도구 버전을 대조한다. 롤백 시 새 소비자 경로에 검증된 tarball을 설치하거나 복원 디렉터리의 `source/src` 전체를 복사한다. 당시 호스트 잠금, 번들러 설정과 로컬 패치를 복원하고 [검증](README.md#검증과-업데이트)을 다시 수행한 후 정적 번들을 교체한다. 최초 도입을 취소하려면 도입 전 호스트 커밋과 잠금을 복원한다. 이미 전송한 요청은 롤백 대상에 포함되지 않는다.

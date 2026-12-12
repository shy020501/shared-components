# Feedback System 배포 이력

## feedback 0.2.0 · 2026-12-13

- 원본은 `shy020501/shared-components`의 `components/frontend/feedback`, 배포 기준 커밋은 `610165268fb93803a48803599b9305682a53bd69`이다. 소스 복사 대상 `src/`의 Git tree ID는 `c9720176a6910d591727837813b7e331c81f4853`이다.
- `@shared-components/feedback`의 로컬 기준본 `shared-components-feedback-0.2.0.tgz`의 SHA-256은 `d8d808733cd5948a736cc2cdf0575f70993d73f77d957ff6c74df1c9808b98c9`다. 외부에 발행하지 않았다. Git에서 재빌드하고 소비자가 사용한 파일과 체크섬은 호스트 배포 보관소에 함께 둔다.
- [선택 렌더러](README.md#내부-배치-바꾸기)로 ToastProvider의 `renderToast`, Modal과 ConfirmDialog의 `renderContent`를 추가했다. 알림의 닫기 버튼이 배치 변경으로 교체될 때 같은 알림의 포커스를 복구한다. 동시에 검색창이나 모달로 포커스가 이동하면 해당 포커스를 유지하고 자동 종료 시간을 처음부터 다시 센다. 0.1.0 호출, 기본 UI, 오류, CSS 변수와 직접 의존성은 그대로다. 호스트는 기존 코드를 유지하거나 필요한 렌더러만 추가한다.
- Node.js 24 이상, React와 React DOM 각각 `^19.0.0` 한 쌍, TSX·CSS 번들러와 네이티브 dialog를 사용한다. 다른 Component 의존성은 없다. Ubuntu 22.04.5 x86-64, Node.js 24.23.0, npm 11.21.3에서 패키징했다. 기준 커밋의 루트 및 이 디렉터리의 package-lock.json으로 React·React DOM 19.3.1, TypeScript 6.0.3, Vitest 5.1.2, esbuild 0.28.2, Playwright Core 1.66.0, Chrome 158.0.8127.107을 사용했다.
- Vitest 24건과 기존 Web 소비자 10건을 확인했다. 소스 복사와 npm 패키지 각각에서 이전 예제, 누락 CSS 진단, 기본·맞춤 배치의 키보드·접근성 트리·동작 줄이기를 검증했다. Linux amd64 Docker 소비자도 Node.js 24.24.0, npm 11.21.3으로 오프라인 빌드하고 읽기 전용 정적 서버(UID/GID 10001)에서 두 방식의 브라우저 시험을 통과했다.
- 320px와 1280px은 데스크톱 Chrome의 뷰포트 폭이다. 실기기, 다른 브라우저, 화면 낭독기 음성 출력과 모든 허용 버전 조합은 미검증이다. 중첩 모달은 지원하지 않는다.

### 0.2.0 복원과 롤백

저장소 루트에서 실행한다. 체크섬 또는 파일이 다르면 반입을 중단하고 원본 커밋, 파일 권한과 도구 버전을 대조한다.

```sh
(
  set -eu
  restore=$(mktemp -d)
  umask 022
  revision=610165268fb93803a48803599b9305682a53bd69
  component=components/frontend/feedback
  test "$(git rev-parse "$revision:$component/src")" = c9720176a6910d591727837813b7e331c81f4853
  git archive "$revision:$component" > "$restore/source.tar"
  mkdir "$restore/source"
  tar -xf "$restore/source.tar" -C "$restore/source"
  (cd "$restore/source" && npm pack --offline --ignore-scripts --pack-destination "$restore")
  cd "$restore"
  echo 'd8d808733cd5948a736cc2cdf0575f70993d73f77d957ff6c74df1c9808b98c9  shared-components-feedback-0.2.0.tgz' | sha256sum -c -
  tar -xzf shared-components-feedback-0.2.0.tgz
  diff -r source/src package/src
  cmp source/package.json package/package.json
  cmp source/README.md package/README.md
  pwd
)
```

출력된 경로의 `source/src` 전체 또는 검증한 tarball을 호스트에 복원하고 당시의 잠금과 로컬 패치를 사용해 [브라우저 시험](README.md#검증과-업데이트)을 반복한다. 0.1.0으로 돌아갈 때는 렌더러 입력을 제거하고 아래 기록과 이전 호스트 커밋, 잠금 및 배포본을 사용한다. 이전할 영속 데이터는 없다.

## feedback 0.1.0 · 2026-12-12

- 원본은 `shy020501/shared-components`의 `components/frontend/feedback`, 배포 기준 커밋은 `66c33432539d164b5e17dc4d9666d2a09ef87c62`이다. 소스 복사 대상 `src/`의 Git tree ID는 `837bf1c7b79406574655255cb7bd7f3df3fbdfd2`다.
- `@shared-components/feedback`의 기준 파일은 `shared-components-feedback-0.1.0.tgz`, SHA-256은 `6f53a1e531b81c389c33032585fe4ba07678e7558e0dd169d75fbe809d508c06`다. 외부에 발행하지 않은 로컬 기준본으로 Git에서 복원한다. 소비자는 도입한 파일과 체크섬을 호스트의 배포 보관소에 함께 보존한다.
- 최초 공개 항목은 ToastProvider, useToast, Alert, Modal, ConfirmDialog, Loading, EmptyState와 [공개 타입](component.yaml)이다. 알림 기본 시간은 5000ms, 0이면 수동으로 닫는다. Provider 누락은 Error, 잘못된 메시지는 TypeError, 잘못된 시간은 RangeError다. [기본 문구와 콜백 계약](README.md#공개-계약)을 따른다. 이전 공개 버전이나 필수 마이그레이션은 없다.
- CSS 선언은 feedback.css에만 적용한다. 호스트의 누락 CSS 진단, href 없는 요소가 있는 모달의 포커스 순환과 React 전환으로 알림 제거가 지연될 때의 포커스 복귀를 두 반입 방식에서 확인했다.
- Node.js 24 이상, React와 React DOM 각각 `^19.0.0`을 제공하는 React Web 호스트용이다. 다른 Component 의존성은 없다. TSX 및 CSS 변환과 네이티브 dialog가 필요하다.
- Ubuntu 22.04.5 x86-64, Node.js 24.23.0, npm 11.21.3으로 패키징했다. 기준 커밋의 Component와 저장소 루트에 있는 각 package-lock.json을 사용했다. React와 React DOM 19.3.1, TypeScript 6.0.3, Vitest 5.1.2, esbuild 0.28.2, Playwright Core 1.66.0, Chrome 158.0.8127.107에서 확인했다.
- 별도 Linux amd64 Docker 소비자는 Node.js 24.24.0과 npm 11.21.3으로 두 방식의 오프라인 설치와 번들링을 수행했다. UID/GID 1000, 읽기 전용 루트, 마운트 없는 정적 서버에서 Chrome 키보드와 접근성 트리 시험을 통과했다. 다른 브라우저, 화면 낭독기의 음성 출력과 전체 지원 버전 조합은 미검증이다.

### 복원과 롤백

저장소 루트에서 아래 명령을 실행한다. 해시가 다르면 반입을 중단하고 원본 커밋, README를 포함한 파일 내용과 도구 버전을 대조한다.

```sh
set -e
revision=66c33432539d164b5e17dc4d9666d2a09ef87c62
component=components/frontend/feedback
test "$(git rev-parse "$revision:$component/src")" = 837bf1c7b79406574655255cb7bd7f3df3fbdfd2
restore=$(mktemp -d)
mkdir "$restore/source"
git archive "$revision:$component" | tar -xf - -C "$restore/source"
(cd "$restore/source" && npm pack --offline --ignore-scripts --pack-destination "$restore")
(
  cd "$restore"
  echo '6f53a1e531b81c389c33032585fe4ba07678e7558e0dd169d75fbe809d508c06  shared-components-feedback-0.1.0.tgz' | sha256sum -c -
  tar -xzf shared-components-feedback-0.1.0.tgz
  diff -r source/src package/src
  cmp source/package.json package/package.json
  cmp source/README.md package/README.md
)
```

소스 방식은 새 호스트에 `$restore/source/src` 전체를 복사하고 기록한 로컬 패치를 별도로 적용한다. 패키지 방식은 검증한 tarball을 호스트가 기록한 위치에 복원한다. 두 경우 모두 당시 호스트 잠금과 빌드 설정으로 재설치하고 [실행 예제와 브라우저 시험](README.md#검증과-업데이트)을 반복한다. 최초 도입을 되돌릴 때는 도입 전 호스트 커밋과 잠금, 정적 배포본으로 복귀한다. 이전해야 할 영속 데이터는 없다.

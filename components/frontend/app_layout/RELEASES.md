# app_layout 배포 이력

## 0.2.0 · 2026-12-13

- 출처는 `shy020501/shared-components`의 `components/frontend/app_layout`이다. 배포 기준 커밋은 `32a486603edd0dbeae14d8869730c0c47fcbf84c`이며 소스 복사 대상은 `src` 전체다. Git tree ID는 `718bdcab1748381b15e2f708ccda0a65b63bcd88`이다.
- `@shared-components/app-layout`의 `shared-components-app-layout-0.2.0.tgz` SHA-256은 `405a9f78ed5ebf9759a311a10587e6996ceb500f865e474c2a5a354affe76d0f`다. Git에서 재빌드하는 로컬 기준본이며 외부 레지스트리에 발행하지 않았다. 소비자는 tarball, 체크섬과 호스트 잠금을 함께 보관한다.
- Ubuntu 22.04.5 x86-64, Node.js 24.23.0, npm 11.21.3과 해당 커밋의 [package-lock.json](package-lock.json) v3를 사용했다. React와 React DOM 19.3.1, TypeScript 6.0.3, Vitest 5.1.2, Chrome 158.0.8127.107에서 [개별 검사와 두 방식의 화면 시험](README.md#컨테이너와-검증)을 실행했다. 0.1.0의 소비자 예제를 그대로 실행하고 기본 화면과 상단 탐색의 키보드·폭 전환을 비교했다. 다른 브라우저, 실제 스크린 리더와 Docker 배포는 이번 검증에 포함하지 않았다.

### 호환 기능 추가

[AppLayoutProps](README.md#공개-인터페이스)에 링크 내용 렌더러 `renderNavigationItem`, 넓은 화면 배치 `panelPlacement`, 전환 폭 `breakpointPx`를 선택 사항으로 추가했다. [CSS 변수](README.md#테마와-제약)로 링크와 토글의 안쪽 여백 및 상단 탐색 간격을 바꿀 수 있다. 잘못된 새 배치나 렌더러는 TypeError, 양의 안전한 정수가 아닌 폭은 RangeError다.

기존 호출은 텍스트 링크, 옆 패널, 48rem 기준과 기존 탐색 오류를 유지한다. Node.js 24 이상, React와 React DOM `^19.0.0` 한 쌍, HTTP(S) 브라우저와 TSX·CSS 번들러 조건은 같다. 추가 의존성이나 기존 코드 마이그레이션은 없다.

### 0.2.0 복원과 롤백

저장소 루트에서 실행한다. 파일 모드를 재현하도록 비공개 임시 경로에서 압축 해제와 패키징에만 `umask 022`를 사용한다.

```sh
(
  set -eu
  revision=32a486603edd0dbeae14d8869730c0c47fcbf84c
  component=components/frontend/app_layout
  restore=$(mktemp -d)
  umask 022
  test "$(git rev-parse "$revision:$component/src")" = 718bdcab1748381b15e2f708ccda0a65b63bcd88
  mkdir "$restore/component"
  git archive "$revision:$component" > "$restore/source.tar"
  tar -xf "$restore/source.tar" -C "$restore/component"
  cd "$restore/component"
  npm pack --offline --ignore-scripts --pack-destination "$restore"
  cd "$restore"
  archive=shared-components-app-layout-0.2.0.tgz
  printf '%s  %s\n' 405a9f78ed5ebf9759a311a10587e6996ceb500f865e474c2a5a354affe76d0f "$archive" | sha256sum -c -
  tar -xzf "$archive"
  diff -r component/src package/src
  printf '%s\n' "$restore"
)
```

비교에 성공한 tarball 또는 `component/src` 전체를 반입하고 호스트 잠금과 패치를 복원한다. 롤백 시 새 옵션과 변수 사용을 도입 전 호스트 커밋으로 되돌리고 아래 0.1.0 기준본과 당시 잠금으로 재빌드한 후 기존 예제를 확인한다. 변환할 영속 데이터는 없다.

## 0.1.0 · 2026-12-12

- 출처는 `shy020501/shared-components`의 `components/frontend/app_layout`이다. 배포 기준 커밋은 `0bdf13b35ebcee1cf7a882b141be28b45829ee1c`이다.
- 기본 소스 복사 대상은 `src` 전체다. 해당 Git tree ID는 `098cdc99fce776f54aff7ff8a7b615d0ed477803`이다.
- npm 배포 이름은 `@shared-components/app-layout`이며 파일은 `shared-components-app-layout-0.1.0.tgz`다. SHA-256은 `9280af3bdab444b8836ca8fa40c12c4e04b45e7415fc838241cb5e2f48834782`다. 외부 레지스트리에 발행하지 않았다. 기준본은 Git 이력에서 재빌드하며 소비자가 사용할 tarball과 체크섬은 호스트에서 함께 보관한다.
- Ubuntu 22.04 x86-64, Node.js 24.23.0과 npm 11.21.3에서 빌드했다. 해당 커밋의 [package-lock.json](package-lock.json) v3가 개발 환경을 고정한다. 패키징은 의존성 설치나 스크립트 실행 없이 README.md, package.json과 src를 담는다. README가 바뀌어도 해시가 달라질 수 있다.

### 최초 계약

[AppLayout과 타입 전용 AppLayoutProps](README.md#공개-인터페이스)를 처음 제공한다. 생략한 탐색은 빈 목록이며 활성 ID, 콜백과 슬롯의 기본값은 없다. 48rem 미만에서 메뉴는 접힌 상태로 시작한다. 잘못된 탐색 필드는 렌더 중 TypeError를 일으킨다. Node.js 24 이상에서 호스트가 React 및 React DOM `^19.0.0` 한 쌍과 TSX·CSS 번들러를 준비한다. 필수 Component와 추가 런타임 의존성은 없다. React Web의 HTTP(S) 환경을 대상으로 하며 [검증 환경과 제약](README.md#컨테이너와-검증)을 확인한다. 첫 도입에 별도 마이그레이션은 없다.

화면 폭 전환으로 패널 또는 토글이 숨겨지면 포커스를 서로 인계한다. 일반 링크의 최종 포커스는 브라우저가 결정한다. CSS 선언은 `app-layout.css`에 한정한다. 사전 검토본을 복사했다면 기존 `src/assets.d.ts`가 남지 않도록 새 경로에 소스 전체를 복원한다.

### 복원과 롤백

저장소 루트에서 다음 명령으로 별도 디렉터리에 복원한다. 비교에 실패하면 설치를 중단하고 원본 커밋과 도구 버전을 확인한다.

```sh
(
  set -eu
  revision=0bdf13b35ebcee1cf7a882b141be28b45829ee1c
  component=components/frontend/app_layout
  restore=$(mktemp -d)
  test "$(git rev-parse "$revision:$component/src")" = 098cdc99fce776f54aff7ff8a7b615d0ed477803
  mkdir "$restore/component"
  git archive "$revision:$component" > "$restore/source.tar"
  tar -xf "$restore/source.tar" -C "$restore/component"
  cd "$restore/component"
  npm pack --offline --ignore-scripts --pack-destination "$restore"
  cd "$restore"
  archive=shared-components-app-layout-0.1.0.tgz
  printf '%s  %s\n' 9280af3bdab444b8836ca8fa40c12c4e04b45e7415fc838241cb5e2f48834782 "$archive" | sha256sum -c -
  tar -tzf "$archive"
  tar -xzf "$archive"
  diff -r component/src package/src
  printf '%s\n' "$restore"
)
```

패키지는 대조한 tarball을 사용한다. 소스 복사는 복원한 `component/src` 전체를 새 경로에 두고 원래 호스트 패치를 별도로 적용한다. 두 경우 모두 해당 버전의 호스트 잠금과 빌드 설정을 복구하고 [설치와 실행](README.md#설치와-실행) 및 화면 전환 검사를 반복한다. 최초 도입 자체를 취소하려면 도입 직전 호스트 커밋의 레이아웃과 의존성 잠금으로 재배포한다. 변환할 영속 데이터는 없다.

# Feedback System 배포 이력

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

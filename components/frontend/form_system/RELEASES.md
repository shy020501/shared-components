# Form System 배포 이력

## form_system 0.1.0 · 2026-12-12

- `shy020501/shared-components`의 `components/frontend/form_system`에서 만든 최초 로컬 기준본이다. 외부 Registry에는 발행하지 않았다.
- 구현 커밋은 `15507e8d6a22f79f95be3dbdc46e8999d6316acc`이다. 기본 복사 대상은 `src/` 전체이고 Git tree ID는 `cb31319643234f17341383e8a06a0b7568c745ff`다.
- `shared-components-form-system-0.1.0.tgz`의 SHA-256은 `105c6586546937164379d936fbb62523feddc4822afd1b6a281c1e2515900bab`다. README.md, package.json과 src의 네 파일을 포함한다. 기준 소스와 package-lock.json을 위 커밋에 보관한다. tarball은 아래 절차로 복원하며 장기 배포 시 호스트가 체크섬과 함께 별도 보관한다.
- Ubuntu 22.04.5 x86-64에서 Node.js 24.23.0과 npm 11.21.3으로 패키징했다. React와 React DOM 19.3.1, React Hook Form 7.93.0, TypeScript 6.0.3, Vitest 5.1.2와 Chrome 158.0.8127.107에서 검증했다. 소비자 이미지에서는 Linux amd64, Node.js 24.24.0과 npm 11.21.3으로 두 방식의 번들을 만들고 읽기 전용 컨테이너에서 UID 1000으로 제공했다.

### 호환성과 동작

React Web용 `Form<T>`, 타입 `FormProps<T>`와 `FormFields<T>`를 처음 제공한다. Node.js 24 이상, 호스트의 React·React DOM 각각 `^19.0.0`과 `react-hook-form@^7.93.0`이 필요하다. 다른 Component 의존성과 이전 버전에서의 마이그레이션은 없다.

[공개 계약](README.md#공개-계약)에 따라 마운트 초기값으로 시작하고 제출 시 검증한다. 제출 중 추가 제출과 초기화를 차단한다. 오류 메시지와 첫 오류 포커스를 제공하며 예외는 고정 문구로 알린다. 성공과 실패 모두 입력을 유지한다. 서버 요청 및 취소는 호스트가 맡는다. React Native와 Expo는 지원하지 않는다.

### 복원과 롤백

기준 커밋을 가진 저장소 루트에서 POSIX 셸과 위 빌드 환경으로 실행한다. npm 패키지에는 README도 들어가므로 기준 커밋에서 복원한다.

```sh
set -e
revision=15507e8d6a22f79f95be3dbdc46e8999d6316acc
component=components/frontend/form_system
test "$(git rev-parse "$revision:$component/src")" = cb31319643234f17341383e8a06a0b7568c745ff
restore=$(mktemp -d)
mkdir "$restore/source"
git archive "$revision:$component" | tar -xf - -C "$restore/source"
(
  cd "$restore/source"
  npm pack --ignore-scripts --offline --pack-destination ..
  cd ..
  printf '%s  %s\n' 105c6586546937164379d936fbb62523feddc4822afd1b6a281c1e2515900bab \
    shared-components-form-system-0.1.0.tgz | sha256sum -c -
)
```

해시가 다르면 설치를 중단하고 커밋과 도구 버전을 대조한다. 롤백 시 새 소비자 경로에 검증된 tarball을 설치하거나 `$restore/source/src` 전체를 복사한다. 당시 호스트 잠금, 번들러 설정과 로컬 패치를 복원하고 [검증](README.md#검증과-업데이트)을 다시 수행한 후 정적 번들을 교체한다. 최초 도입을 취소하려면 도입 전 호스트 커밋과 잠금을 복원한다. 이미 전송한 요청은 롤백 대상에 포함되지 않는다.

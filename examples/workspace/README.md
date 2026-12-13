# 여름 앨범 작업 공간

한 앨범의 표지·시그널·초안을 미리 보고 제작 순서와 검토 대상을 정한다. [Workspace](Workspace.tsx)가 [Tree View](../../components/frontend/tree_view/README.md), [File Preview](../../components/frontend/file_preview/README.md), [Drag & Drop](../../components/frontend/drag_drop/README.md), [Command Palette](../../components/frontend/command_palette/README.md), [URL State](../../components/frontend/url_state/README.md)를 연결한다. [Split](Split.tsx)이 [Resizable Panel](../../components/frontend/resizable_panel/README.md)의 두 패널을 제어한다.

## 사용하기

- **파일 찾기**에서 트리를 좁힌다. 좌우로 폴더를 접거나 펼치고 위아래로 이동한 뒤 Enter 또는 Space로 선택한다. 카드는 파일명과 현재 선택을 표시한다. 파일은 트리나 명령으로 연다. [샘플](samples.ts)은 화면을 열 때 브라우저에서 만드는 작은 PNG, 3초 WAV와 미지원 텍스트다. 파일 본문을 보내거나 외부 주소를 열지 않는다. 폴더를 고르면 안내만 보인다.
- **명령 열기** 또는 Ctrl/⌘+K로 파일명이나 키워드(예: sound)를 찾고 Enter로 연다. Escape로 취소한다. 편집 중에는 이 단축키를 무시한다. 카드를 옮기거나 분리선을 끄는 동안은 버튼과 단축키로 명령을 열 수 없으며 조작이 끝나거나 취소되면 다시 쓸 수 있다. 마우스와 터치를 함께 쓰면 분리선을 먼저 잡은 포인터가 조절을 맡는다. 다른 포인터를 떼어도 명령은 계속 잠긴다.
- 이력을 탐색하거나 명령 창을 닫을 때 원래 요소가 사라져 초점을 잃으면 같은 카드의 이동 핸들 또는 현재 미리보기 제목·폴더 안내로 복귀한다. 명령 창이 열려 있거나 다른 요소에 초점이 있으면 그 위치를 유지한다.
- **이동** 핸들을 끌거나 Space로 잡고 ↑↓로 순서, ←→로 그룹을 바꾼다. Space로 확정하고 Escape로 취소한다. 초안은 검토 중으로 보낼 수 없다. [호스트 정책](model.ts)은 원래 그룹·위치·ID와 제거 후 삽입 위치를 재검사한다. 빈 그룹은 0만 허용한다. 취소·금지·주소 쓰기 실패 시 목록을 바꾸지 않는다.
- **주소창의 URL을 복사**해 같은 앱을 열면 선택과 두 그룹의 순서를 복원한다. 예를 들어 `/?keep=x&keep=y&asset=sound&cards=sound,memo~cover#board`는 표지 한 장을 검토 중에 둔다. 파일 선택과 배치는 각각 `asset`, `cards` 한 키만 push로 바꾼다. 상단 요약과 본문이 같은 Provider에서 구독한다. 뒤로·앞으로 가기, 반복된 다른 쿼리의 값과 순서, 해시와 history.state를 유지한다. 기본값은 표지와 전부 제작 중인 초기 순서다. 중복 키·잘못된 ID·누락·금지 배치는 해당 키의 기본값으로 읽는다. 필터와 트리 펼침은 화면 안에서만 유지한다. 기존 쿼리도 공유되므로 비밀이 든 주소를 쓰지 않는다.
- **파일 크기** 분리선을 끌거나 방향키로 조절한다. 폭 42rem 이하에서 위아래로 배치한다. 파일 패널은 20~60% 또는 접힘(0%)이며 미리보기는 최소 40%다. 이 출처의 localStorage `studio.split.v1`에 현재 비율과 마지막 펼침 비율을 별도로 저장한다. 같은 화면의 **파일 펼치기**는 직전 비율로, 접힌 채 새로고침한 뒤에는 50/50으로 펼친다. 대신 **저장한 비율로 펼치기**를 누르면 저장한 펼침 비율을 적용한다. 저장값이 손상되면 30/70으로 시작하고 기록이 막히면 현재 화면에서만 변경한다.
- **작업 공간 닫기**로 화면을 해제한다. 재생과 미디어 연결, 객체 URL, 크기·주소·입력 구독과 초점 복귀용 화면 관찰자를 정리한다. 여닫기 버튼을 가진 React 루트는 남는다. 공동 편집, 영구 파일 저장이나 서버 계정은 제공하지 않는다.

## 고정한 반입과 재현

[선택 목록](components.txt)의 여섯 항목은 모두 0.1.0이다. [출처](sources.json)의 Git 커밋에서 각 `components/frontend/<id>/src` 전체를 로컬 수정 없이 `copies/<id>`에 복사한다. [반입 도구](prepare.mjs)는 패키지명·버전·진입점과 Git tree를 확인한다. [복사 검사](sources.mjs)는 현재 여섯 개의 단층 디렉터리마다 정렬한 파일명, NUL, 내용 SHA-256 원시 바이트를 순서대로 이어 SHA-256을 계산한다. [빌드](build.mjs)에서 이를 다시 확인하고 [공개 이름 매핑](check.json), 실제 esbuild 입력과 설치한 런타임 버전을 대조한다.

[호스트 잠금](package-lock.json) v3에 React와 DOM 19.3.1 한 쌍, 센서와 충돌 판정용 @dnd-kit/react 0.5.4, 분할용 react-resizable-panels 4.27.3과 전이 의존성을 고정했다. 기존 두 컴포넌트의 필수 런타임이며 호스트가 별도 엔진이나 라우터를 추가하지 않는다. 배포 시 라이선스 및 저작권 고지를 `/licenses.txt`로 제공한다. 갱신 시 [통합 가이드](../../docs/usage/INTEGRATION_GUIDE.md#6-react-web-소스와-npm-패키지)에 따라 배포 이력, 지원 범위, 고지와 보안 공지를 검토하고 출처·체크섬·잠금을 함께 갱신한다. 이전 호스트와 잠금을 복원하려면 아래 revision에 대상 커밋을 넣고 그 버전의 체크섬과 대조한다.

저장소 루트의 Bash에서 실행한다. [공통 검증 환경](../../docs/development/VALIDATION.md#원본-차단과-조합), Git 이력, tar, Node.js 24, npm 11, Google Chrome, Linux x86-64의 bubblewrap과 Docker Engine·Compose가 필요하다. 처음 준비할 때 npm 공개 Registry와 고정한 Node 이미지가 필요하다. 아래 예는 Ubuntu의 /usr·/lib·/lib64, Node 배포판의 bin과 Chrome 설치 디렉터리를 사용한다.

```bash
(
  set -euo pipefail
  umask 022
  repo=$PWD
  revision=$(git rev-parse HEAD)
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"' EXIT
  trap 'exit 1' HUP INT TERM
  export CI=true TMPDIR="$work" SC_NPM_CACHE="$work/common-cache"
  export CHROMIUM_PATH=$(command -v google-chrome)
  export npm_config_cache="$work/npm" npm_config_userconfig=/dev/null
  mkdir "$work/archive" "$work/host"
  git -c tar.umask=0022 archive "$revision" | tar -xf - -C "$work/archive"
  cd "$work/archive"
  python scripts/validate_registry.py
  python scripts/verify_portability.py --integration workspace
  cp -R examples/workspace/. "$work/host/"
  cd "$work/host"
  echo 'bb1ecf8758e8de2881d485daca0fcd25d8896f60f2b7614275f45089e3d1ecba  package-lock.json' | sha256sum -c -
  node prepare.mjs "$repo"
  npm ci --ignore-scripts --strict-peer-deps --no-audit --no-fund
  cp -R "$npm_config_cache/_cacache" npm-cache
  bash isolated.sh
  bash docker.sh
  # 직접 확인하려면 다음 줄의 주석을 풀고 출력된 127.0.0.1 포트로 접속한다.
  # node serve.mjs
)
```

1. 공통 검사는 등록된 기본 방식과 루트 잠금으로 여섯 예제와 [정적 조합](verify.tsx)을 실행한다.
2. [독립 검사](isolated.sh)는 원본과 외부망 없이 호스트 잠금을 다시 설치한다. TypeScript strict, [목록 시험](model.test.mjs), 번들링 후 별도 네임스페이스에서 실행한다. 여기에는 호스트 정적 결과, [로컬 서버](serve.mjs)와 [Chrome 검사](browser.mjs) 및 실행 도구만 전달한다. 임의의 루프백 포트에서 320px·1280px, 키보드·마우스·Chromium 터치 입력, 새 탭 복사·이력, 실패와 화면 해제를 검사한다. 실제 모바일 기기나 다른 브라우저·OS, 보조기기 음성 출력은 검증 범위 밖이다.
3. [Docker 검사](docker.sh)는 임의의 전용 Compose 프로젝트로 [오프라인 빌드](Dockerfile)를 실행한다. 최종 앱은 읽기 전용·비루트로 서버와 정적 파일 네 개만 사용한다. 볼륨 없이 127.0.0.1 임의 포트를 열어 네 파일의 SHA-256을 독립 빌드와 대조하고 같은 Chrome 검사를 반복한다. 종료 시 프로젝트 컨테이너·네트워크와 전용 이미지를 제거하고 잔여를 확인한다. npm-cache에는 이 호스트만을 위해 만든 캐시를 넣는다.

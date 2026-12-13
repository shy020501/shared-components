# Resizable Panel 배포 이력

## resizable_panel 0.1.0 · 2026-12-13 · 경계 검색 수정본

| 복원 항목 | 값 |
|---|---|
| 원본 커밋 | `c6d3a3fb13680677fbddfa0c2e9ce759057cf4ac` |
| 원본 경로 | `components/frontend/resizable_panel` |
| 복사 대상 | `src/` 전체, Git tree `f1922f80f37f7b3f907039631b31ee9085a80d71` |
| npm 파일 | `shared-components-resizable-panel-0.1.0.tgz` |
| SHA-256 | `636d90fce4d2bebbc1e9f906d2ce9c3da14afb0a66802b3387bfd87560561ae8` |

최초 표시와 외부 복원 시 분리선 양끝을 직접 조회합니다. 실제 이동에서는 공간을 나눌 패널의 도달 가능한 크기를 정확히 구하고 같은 거리면 작은 크기를 선택합니다. 하나의 배치가 공유하는 구간 표는 최대 1,024개 구간을 담습니다. 표를 초과하는 조합도 탐색하며, 최악의 탐색 시간은 지수적입니다. 이 수정본은 같은 버전의 로컬 후보로서 기존 호스트의 ID별 크기 맵, 세 공개 이름, 기본값, peer 및 직접 의존을 유지합니다.

Ubuntu 22.04.5 x86-64, CPython 3.13.18 관리 도구, Node 24.23.0, npm 11.21.3, React·DOM 19.3.1, TypeScript 6.0.3, esbuild 0.28.2, Chrome 158.0.8127.107을 사용했습니다. 잠금은 기준 커밋의 해당 항목 및 루트 package-lock.json v3입니다. 새 사본 두 곳에서 아래와 같이 재빌드하여 8개 파일을 담은 tgz가 바이트 단위로 같음을 확인했습니다. 복원할 때는 해당 기준본의 패키지 또는 소스와 호스트의 잠금·크기 맵을 함께 사용합니다. 앞선 후보는 아래 이력의 커밋과 해시로 복원할 수 있습니다.

```sh
(
  set -eu
  umask 022
  out=$(mktemp -d)
  commit=c6d3a3fb13680677fbddfa0c2e9ce759057cf4ac
  path=components/frontend/resizable_panel
  test "$(git rev-parse "$commit:$path/src")" = f1922f80f37f7b3f907039631b31ee9085a80d71
  git archive "$commit" "$path" | tar -xf - -C "$out"
  cd "$out/$path"
  npm pack --offline --ignore-scripts --pack-destination "$out"
  cd "$out"
  echo '636d90fce4d2bebbc1e9f906d2ce9c3da14afb0a66802b3387bfd87560561ae8  shared-components-resizable-panel-0.1.0.tgz' | sha256sum -c -
)
```

선택 ID 3개 검사와 Vitest 55건, 320MiB 힙의 `tests/layout.mjs`에서 소규모 완전열거 47,232회 및 14개 접기 패널의 분수 목표 7개를 대조했습니다. 23개 패널의 정확한 5%p 키 목표와 초기·교체 이후 조절, 97개 패널의 반복 제약도 통과했습니다. 격리 Chrome의 기본/확장 예제와 기존 두 축·두 반입 시험에 더해, 21~23개 패널로 동기 마운트·제어값 교체·연속 드래그·경계 키·접근성 범위·회수 20조합을 검사했습니다. 23개 원본 배치에서 실측 최대는 최초 마운트 25.1ms, 교체 7.6ms, 입력 이벤트 3.6ms였습니다. 측정은 해당 호스트와 입력에 한정합니다. 전체 등록·통합, 실기기와 다른 브라우저·OS는 개별 검증 범위 밖입니다.

## resizable_panel 0.1.0 · 2026-12-13

- 원본은 Git 커밋 `a00b631b0d76756943358f6fc9ca3a441ba0d298`의 `components/frontend/resizable_panel`입니다. 기준본과 잠금은 Git에 보관합니다. 외부 Registry에 발행하지 않은 로컬 기준본입니다.
- 기본 복사 대상은 `src/` 전체이며 Git tree ID는 `e977241882fc16d4eff766bd05f8a7d510b79b4f`입니다.
- npm 패키지 `shared-components-resizable-panel-0.1.0.tgz`의 SHA-256은 `41e3135b951c62a2865149752675090a27a1c6a9540e55eaeeffcab6b8ff2183`입니다. README와 package.json 및 src 6파일만 담습니다.
- [명세](component.yaml)와 [사용법](README.md)에 따라 React Web의 `ResizablePanel`, `ResizablePanelProps`, `Sizes`를 처음 제공합니다. 기본은 수평·균등 분할, 0~100%, 접기 비활성입니다. 제어값을 우선하고 접기 전 배치는 같은 마운트의 ID별로 보관합니다. 잘못된 구성은 TypeError 또는 RangeError이며 조작 불가 시 현재 배치를 유지합니다.
- Node ≥24, npm 11과 React·React DOM 각각 `^19.0.0`, react-resizable-panels 4.27.3을 사용합니다. 다른 Shared Component에 의존하지 않습니다. 기존 구성요소의 공개 계약 변경이나 이전할 구버전은 없습니다.

### 재현 조건

Ubuntu 22.04.5 x86-64, CPython 3.13.18 관리 도구, Node.js 24.23.0, npm 11.21.3에서 같은 커밋의 두 사본으로 빌드했습니다. 검증에는 이 디렉터리의 package-lock.json v3와 저장소 루트의 package-lock.json 및 requirements-dev.txt를 사용했습니다. React·DOM 19.3.1, TypeScript 6.0.3 strict/noEmit, Vitest 5.1.2, esbuild 0.28.2, Playwright Core 1.66.0과 Chrome 158.0.8127.107에서 확인했습니다. 런타임은 호스트 잠금으로 고정하세요.

저장소 루트에서 실행합니다. 전달용 tarball은 체크섬과 함께 따로 보관하세요.

```sh
(
  set -eu
  out=$(mktemp -d)
  umask 022
  commit=a00b631b0d76756943358f6fc9ca3a441ba0d298
  path=components/frontend/resizable_panel
  test "$(git rev-parse "$commit:$path/src")" = e977241882fc16d4eff766bd05f8a7d510b79b4f
  git archive "$commit" "$path" | tar -xf - -C "$out"
  cd "$out/$path"
  npm pack --offline --ignore-scripts --pack-destination "$out"
  cd "$out"
  echo '41e3135b951c62a2865149752675090a27a1c6a9540e55eaeeffcab6b8ff2183  shared-components-resizable-panel-0.1.0.tgz' | sha256sum -c -
  printf '%s\n' "$out"
)
```

복사 시 출력 디렉터리의 원본 경로 아래 src 전체를 사용합니다. 롤백 시 호스트의 도입 전 커밋과 잠금·설정·저장 맵을 함께 복원합니다. 이 버전을 다시 적용할 때는 해시 대조 후 호스트 패치를 적용하고 잠금 설치, 타입·번들·브라우저 검사를 반복합니다.

### 확인 범위

선택 ID 3개 명령으로 명세·Vitest 54건·기본 예제·두 반입을 확인했습니다. 별도 `bash tests/browser.sh`에서 원본과 외부망을 가린 패키지·복사 호스트의 기본/확장 예제, 320·1280px 포인터·터치 에뮬레이션·키보드·접근성 트리·해제를 확인했습니다. 조절 중 값 교체와 제거 직후 클릭, RTL 배치, 터치 스크롤, 세로 공간 복구와 숨겨진 내용의 초점 처리도 확인했습니다. 세 패널에서 두 분리선 위치, 접힘과 고정 경계, 제어형 RTL 복원, 미리보기와 확정 맵, 실제 이동 범위와 접근성 수치를 두 반입에서 대조했습니다. 접기 제약이 겹친 네 배치에서도 Home·End와 접근성 트리, 연속 이동의 미리보기와 실제 좌표, 제어형 복원과 단일 통지를 확인했습니다. 엔진이 남기는 문서별 빈 스타일시트 한 개는 전역 규칙을 추가하지 않았습니다. 실제 모바일 기기·보조기기·다른 OS/브라우저·모든 허용 버전 및 등록 후 전체 통합은 이 검증 범위에 포함하지 않았습니다.

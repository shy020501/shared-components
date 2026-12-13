# Resizable Panel 배포 이력

## resizable_panel 0.1.0 · 2026-12-13 · 제약 교체 시 검색표 해제

| 복원 항목 | 값 |
|---|---|
| 원본 커밋 | `4e9893ba56865cd28eba0ae7de114209c2cf27fe` |
| 원본 경로 | `components/frontend/resizable_panel` |
| 복사 대상 | `src/` 전체, Git tree `890675018509e7cf412123f966332198977edcdc` |
| npm 파일 | `shared-components-resizable-panel-0.1.0.tgz` |
| SHA-256 | `a5b142f6394de07778615916dd25ffcb3a57cea4542e99a83730a09d37af8154` |

이전 후보에서는 최초 크기 관찰자가 검색표를 참조해 같은 그룹의 제약을 여러 번 교체하면 최대 세 세대의 숫자 버퍼가 남았습니다. 그룹 크기 관찰과 창 포인터 캡처를 검색표와 별도 수명으로 관리합니다. 제약 교체가 확정되거나 그룹이 제거되면 이전 검색표의 숫자 버퍼 참조를 해제합니다. 같은 제약의 크기만 바꾸면 표를 재사용하며, 정리된 표가 다시 필요하면 같은 결과를 계산합니다. 패널과 분리선의 마운트, 초점과 동기 통지를 유지합니다. 그룹당 양수 min 접기 패널 32개, 세 공개 이름과 직접 의존성은 직전 후보와 같습니다.

양쪽 반입에서 32개 고정값, 하나만 폭이 있는 혼합, 전부 좁은 범위를 같은 마운트에서 각각 12회 교체했습니다. 매번 135px 드래그 종료 후 호스트 반영 직전과 반영·복원 후 두 프레임을 기다려 GC를 실행했습니다. CDP backingStorageSize의 마운트 전 대비 반영 직전 최대 증가량은 각각 2,103,524 / 3,119,332 / 4,200,644 B, 복원 후 전체 최대 4,200,644 B, 제거 후 전체 최대 5,972 B였습니다. 고정값 5MiB·구간 9MiB와 제거 후 1MiB 기준을 통과했습니다.

Ubuntu 22.04.5 x86-64, CPython 3.13.18 검증 도구, Node 24.23.0, npm 11.21.3, React·DOM 19.3.1, TypeScript 6.0.3 strict, esbuild 0.28.2, Chrome 158.0.8127.107에서 확인했습니다. 이력 아래 재현 명령에 위 표의 커밋·tree·체크섬을 사용합니다. 해당 커밋의 항목과 루트 잠금 v3, umask 022의 별도 사본 두 곳에서 `npm pack --offline --ignore-scripts`로 재빌드한 8개 파일의 tgz가 동일했습니다.

선택 ID 검증 3종, Vitest 58건, `node --max-old-space-size=320 tests/layout.mjs`의 23패널 및 완전열거 대조와 반복 해제 후 정확한 맵 재계산을 확인했습니다. `bash tests/browser.sh`에서 패키지·소스 기본/확장 예제와 두 축의 입력·접근성·제어·언마운트를 검증했습니다. 일반 두 패널 입력 최대 1.7ms, 긴 드래그 64조합의 표시·교체·키·이동·놓기·취소 최대는 38.2/16.5/9.3/7.8/0.3/1.0ms였습니다. 좁은 구간 32개의 이동은 최대 3.9ms, 22개 범위와 고정값 10개를 섞은 이동은 최대 3.0ms였습니다. 한도 초과 최초·교체 20건을 슬롯·통지 0회로 거부했고, 최대 3.9ms였습니다. 터치는 Chrome 에뮬레이션이며 실제 단말·보조기기와 등록 후 통합은 개별 검증 범위 밖입니다.

## resizable_panel 0.1.0 · 2026-12-13 · 접기 패널의 지원 경계와 좁은 구간 검색

| 복원 항목 | 값 |
|---|---|
| 원본 커밋 | `749c2924a0b6f78408c94232de529f8477e6d9e4` |
| 원본 경로 | `components/frontend/resizable_panel` |
| 복사 대상 | `src/` 전체, Git tree `f66d58dde75f487dd12bf2bff3f9aefe29288564` |
| npm 파일 | `shared-components-resizable-panel-0.1.0.tgz` |
| SHA-256 | `9b0b5295d6ba9dfddcbc88cd2b797ab2cb2e6379baa3806ef967c0db9a9e6944` |

그룹당 `collapsible: true`이고 `min > 0`인 패널은 접힘 여부와 관계없이 32개까지 지원합니다. 이전 후보에서 이 조건에 맞는 패널을 33개 이상 사용한 호스트는 구성을 조정해야 합니다. 최초 입력과 구성 교체 모두 크기 계산·렌더 슬롯·변경 통지 전에 RangeError를 던집니다. 접기 불가 패널, min이 0이거나 생략된 패널은 제외하며 각 그룹을 따로 셉니다. 공개 타입, 동기 제어·접근성, 예제와 직접 의존성은 유지됩니다.

고정값과 연속 범위를 함께 양분해 각 절반의 겹치는 구간을 병합한 뒤 목표의 양옆을 검색합니다. 정확한 경계와 동거리 규칙을 유지합니다. 전체 접기 조합의 곱을 저장하지 않습니다. 같은 제약의 모든 분리선이 숫자 버퍼를 공유합니다. 32개의 서로 다른 고정값에서 2,097,128 B, 좁은 범위에서 4,194,248 B를 관측했습니다. 이 수치는 제약 집합 하나의 숫자 버퍼에 해당합니다.

Ubuntu 22.04.5 x86-64, CPython 3.13.18 검증 도구, Node 24.23.0, npm 11.21.3, React·DOM 19.3.1, TypeScript 6.0.3 strict, esbuild 0.28.2, Chrome 158.0.8127.107 환경입니다. 아래 재현 명령에서 이 절의 커밋·tree·체크섬을 사용합니다. 저장소와 항목의 npm 잠금 v3를 사용하고 umask 022로 독립된 두 사본에서 네트워크를 차단해 `npm pack --offline --ignore-scripts`를 실행했습니다. 8개 파일과 SHA-256이 바이트 단위로 일치했습니다.

선택 ID 검증 3종, Vitest 58건과 패키지·소스의 기본/확장 예제를 실행했습니다. `node --max-old-space-size=320 tests/layout.mjs`에서 23패널을 초기화·교체·조절하고, 작은 입력의 전체 열거와 47,232 + 7 + 12 + 380회 대조했습니다. `bash tests/browser.sh`에서 두 반입·두 축의 키·포인터·접근성 범위·포커스·취소와 제거 후 해제를 확인했습니다. 일반 두 패널의 입력 처리 최대 2.0ms, 긴 드래그 64조합의 최초 표시 36.7ms, 호스트 교체 15.8ms, 키 10.0ms, 포인터 이동 8.2ms, 놓기 0.3ms, 터치 취소 1.1ms였습니다. 32개 모두 좁은 범위인 24조합의 이동 최대는 4.5ms, 동일 범위 22개와 고정값 10개를 섞은 4조합은 3.1ms였습니다.

33·34·40·44·96개의 양수 min 접기 패널은 두 반입에서 최초와 교체 총 20건을 거부했습니다. 슬롯 호출·변경 통지 0회, 구성 거부 최대 4.1ms였습니다. 같은 그룹에 일반 패널을 섞거나 독립 그룹을 함께 렌더할 수 있습니다. 수치는 직렬화된 검증 호스트에서 측정한 값으로 실기기·다른 OS의 지연 보장값은 아닙니다. 터치는 Chrome 에뮬레이션이며 미등록 후보의 개별 검증입니다.

## resizable_panel 0.1.0 · 2026-12-13 · 긴 드래그의 고정 크기 검색 수정본

| 복원 항목 | 값 |
|---|---|
| 원본 커밋 | `1cdff0fdea1ac1fac3d21406305dc560f216d9f7` |
| 원본 경로 | `components/frontend/resizable_panel` |
| 복사 대상 | `src/` 전체, Git tree `117d7acd440e152144312bf53830c4c919aa8bd1` |
| npm 파일 | `shared-components-resizable-panel-0.1.0.tgz` |
| SHA-256 | `ca416c8d0fbb674d2c3b1a3f924b0944dfcb0c7063da14b8679ae157ee6e617b` |

고정 크기의 접기 패널은 두 개의 정렬된 부분합 표를 조합해 검색합니다. 고정값과 폭이 있는 범위가 섞여도 고정값 표를 쓸 수 있습니다. 저장한 숫자 버퍼의 합은 제약 집합당 2MiB 미만입니다. 같은 제약으로 호스트 크기만 바꾸면 이 표를 재사용합니다. 같은 좌표에서 놓으면 마지막 미리보기 맵을 한 번 통지합니다. 제어값·제약 교체나 제거 시 이전 포인터의 결과를 폐기합니다. 공개 API 세 이름, 호스트 맵, 동기 통지, 기본값, 버전과 직접 의존은 앞선 후보와 같습니다.

Ubuntu 22.04.5 x86-64, CPython 3.13.18 관리 도구, Node 24.23.0, npm 11.21.3에서 기준 커밋의 두 `git archive` 사본을 umask 022로 풀었습니다. 이력 아래의 재현 명령에서 위 표의 커밋·src tree·SHA-256을 사용해 `npm pack --offline --ignore-scripts`로 재빌드합니다. 결과 tgz 8파일과 해시가 두 사본에서 일치했습니다. 패키지·소스 복원에는 해당 커밋의 컴포넌트와 루트 npm 잠금 v3, 호스트의 설정·크기 맵을 함께 사용합니다. 이전 후보는 각 절의 커밋으로 복원합니다.

선택 ID 검사 3개, Vitest 55건, TypeScript 6.0.3 strict, esbuild 0.28.2, React·DOM 19.3.1, 격리 Chrome 158.0.8127.107에서 양쪽 반입을 검증했습니다. `node --max-old-space-size=320 tests/layout.mjs`는 소규모 완전열거 47,232회, 14개 범위의 목표 7개, 앞 패널을 고정한 15개 혼합 제약의 12개 목표·키 조건을 대조했습니다. `bash tests/browser.sh`는 기존 조작과 21~23개 패널 20조합에 긴 드래그 36조합을 더합니다. 뒤에 고정 패널 32개를 둔 두 34패널 배치에서 실제 가용 축 400px의 20→135px 이동, 확정 맵과 접근성, 외부 교체·터치 취소·제거·재조작을 확인했습니다. 같은 좌표에서 놓을 때 미리보기 갱신은 0회, 유효 통지는 1회였습니다.

표 예산 전후의 31~34개 고정 패널과 하나의 좁은 펼침 범위도 시험했습니다. 더 큰 42패널의 별도 Node 계측에서 불규칙 고정값 40개에 대한 −33.4%p 이동은 세 번 반복해 77.1~77.3ms였습니다. 예산 밖 조합을 정확하게 탐색하는 시간은 입력에 따라 커지며 한 프레임을 넘을 수 있습니다. 실기기·보조기기·다른 OS/브라우저와 등록 후 전체 통합은 개별 검증 범위 밖입니다.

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

# Command Palette 배포 이력

## command_palette 0.1.0 · 2026-12-13

- 원본은 `shy020501/shared-components`의 `components/frontend/command_palette`, 배포 기준은 `ab287b666e1574351590ac37b28ad8e324ff4abe`이다. 기본 복사 대상은 `src/` 전체이며 Git tree ID는 `0ddda72557461adb4bd78e9dccfd18f6babdfa18`다.
- 로컬 기준본 `shared-components-command-palette-0.1.0.tgz`의 SHA-256은 `6d842e971c0809d409131ed8ce90725eae13c2d66d76c0b29a9424dbb945585e`이다. 외부 레지스트리에 발행하지 않았다. Git에서 재빌드하고 실제 사용한 파일과 해시, 잠금 및 로컬 패치는 소비자의 배포 보관소에 보존한다.
- 첫 버전으로 이전 계약이나 마이그레이션이 없다. [CommandPalette, CommandPaletteProps, Command](component.yaml)를 제공한다. 기본 닫힘, Ctrl 또는 Meta와 K, 이름·키워드 검색, 그룹과 항목 렌더링, 비활성·중복 실행 차단 및 실패 후 수동 재시도를 지원한다. 실행 의미가 바뀌면 호스트가 revision을 바꾼다. 신호를 무시한 작업의 취소와 보상은 호스트 책임이다.
- Node ≥24와 npm 11, React 및 React DOM 각각 peer `^19.0.0`, TSX와 CSS 번들러, 네이티브 dialog, :modal 선택자와 AbortController가 있는 웹 DOM을 사용한다. 추가 런타임 패키지와 Component 의존은 없다.
- Ubuntu 22.04.5 x86-64, Node 24.23.0과 npm 11.21.3으로 두 새 사본에서 동일한 tarball을 만들었다. 기준 커밋의 루트 및 이 디렉터리의 package-lock.json v3으로 React·DOM 19.3.1, 타입 19.3.3·19.3.0, TypeScript 6.0.3, Vitest 5.1.2, esbuild 0.28.2, Playwright Core 1.66.0을 사용했다. 검증 도구는 CPython 3.13.18, bubblewrap과 Chrome 158.0.8127.107이다.

[검증 절차](README.md#검증)에서 선택 ID 명세 검사, Vitest 44건과 두 방식의 strict 타입 검사·번들·기본 및 맞춤 예제를 통과했다. 격리 Chrome의 320px·1280px에서 두 방식과 두 배치의 접근성 트리, 키보드와 포인터, 초점 복귀와 구독 정리를 비교했다. 검색 실패 복구, 초점 이동 중 목록 교체, SVG와 열린 Shadow DOM의 초점 복귀, 닫힌 트리 편집 역할과 이벤트 선점, React Activity로 숨긴 뒤 실행 잠금 해제도 확인했다. 잘못된 검색 반환값으로 iframe의 거부 Promise, catch가 교체된 Promise, 폐기된 Proxy와 생성자 접근 오류를 시험했다. 비표준 생성 동작이 거부 처리기 연결을 막으면 호스트가 거부 처리를 맡는다. Meta와 IME는 합성 이벤트로 확인했다. 실제 OS 단축키, 모바일 기기, 음성 출력, 다른 브라우저·OS와 모든 호환 버전은 미검증이다.

### 복원과 롤백

저장소 루트에서 실행한다. 불일치 시 반입을 중단하고 원본, 도구 버전과 파일 권한을 확인한다.

```sh
(
  set -eu
  restore=$(mktemp -d)
  umask 022
  revision=ab287b666e1574351590ac37b28ad8e324ff4abe
  component=components/frontend/command_palette
  test "$(git rev-parse "$revision:$component/src")" = 0ddda72557461adb4bd78e9dccfd18f6babdfa18
  mkdir "$restore/source"
  git -c tar.umask=0022 archive "$revision:$component" > "$restore/source.tar"
  tar -xf "$restore/source.tar" -C "$restore/source"
  (cd "$restore/source" && npm pack --offline --ignore-scripts --pack-destination "$restore")
  cd "$restore"
  echo '6d842e971c0809d409131ed8ce90725eae13c2d66d76c0b29a9424dbb945585e  shared-components-command-palette-0.1.0.tgz' | sha256sum -c -
  tar -xzf shared-components-command-palette-0.1.0.tgz
  diff -r source/src package/src
  cmp source/package.json package/package.json
  cmp source/README.md package/README.md
  pwd
)
```

출력한 폴더의 tarball 또는 `source/src`를 [반입 방법](README.md#반입)에 따라 적용하고 당시 호스트 잠금과 패치를 복원해 빌드와 조작 시험을 반복한다. 최초 도입을 되돌릴 때는 호스트의 도입 전 커밋과 잠금으로 복원한다.

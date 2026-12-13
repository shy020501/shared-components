# stepper 배포 이력

## 0.1.0 · 2026-12-13

첫 배포다. `Stepper`와 `useStepper`가 조건부 단계, 지정 이동과 순차 검증을 공유한다. 기본 수평 화면과 수직 화면, 직접 그리는 Hook의 계약은 [사용법](README.md)과 [명세](component.yaml)를 따른다. 검증 생략은 통과, revision 기본값은 숫자 0이다. 첫 실패에서 멈추고 완료 통지 뒤에는 초기화까지 이동을 거부한다. 기존 항목과 공통 API에 변경이 없고 이전 버전에서 이행할 작업이 없다.

| 항목 | 기준값 |
| --- | --- |
| 원본 | `shy020501/shared-components`의 `components/frontend/stepper` |
| 기준 커밋 | `6db4a196f9ce60a49d8512b2c9c9989580889a26` |
| 기본 복사 대상과 Git tree | `src` 전체 · `6c892dcc310abf3deba05a429d9da2100d265581` |
| npm | `@shared-components/stepper` · `shared-components-stepper-0.1.0.tgz` |
| tarball SHA-256 | `c3be22b59699a7dc62e4de4ce190394308376937140a5b10185a3144a422815a` |
| 잠금 | [package-lock.json](package-lock.json) v3 · SHA-256 `858f167681ae8bd38eb7878ab2d7de60a65bae4bdbb1a24b2a8a350199af4881` |

Git에서 재빌드하는 로컬 기준본이다. 외부 레지스트리에 발행하지 않았다. Node.js 24 이상과 npm 11, React와 React DOM 각각 `^19.0.0` 한 쌍을 사용한다. 추가 런타임 패키지는 없다.

### 재현과 복원

저장소 루트의 POSIX 셸에서 아래처럼 확인한다. 두 새 사본에서 재빌드한 파일의 SHA-256이 같았고 압축을 푼 src는 원본과 일치했다. npm 기본 포함 파일은 README와 package.json이다.

```sh
(
  set -eu
  restore=$(mktemp -d)
  umask 022
  revision=6db4a196f9ce60a49d8512b2c9c9989580889a26
  component=components/frontend/stepper
  test "$(git rev-parse "$revision:$component/src")" = 6c892dcc310abf3deba05a429d9da2100d265581
  git archive "$revision:$component" > "$restore/source.tar"
  mkdir "$restore/source"
  tar -xf "$restore/source.tar" -C "$restore/source"
  cd "$restore/source"
  npm pack --offline --ignore-scripts --pack-destination "$restore"
  cd "$restore"
  archive=shared-components-stepper-0.1.0.tgz
  printf '%s  %s\n' c3be22b59699a7dc62e4de4ce190394308376937140a5b10185a3144a422815a "$archive" | sha256sum -c -
  tar -xzf "$archive"
  diff -r source/src package/src
  printf '%s\n' "$restore"
)
```

불일치 시 설치를 중단한다. 통과한 패키지 또는 source/src 사본에 호스트 잠금과 보관한 패치를 복원하고 [검증](README.md#검증)을 반복한다. 도입을 되돌릴 때는 호스트의 이전 화면과 잠금을 함께 복원한다. 이미 수행한 외부 저장은 호스트에서 별도로 처리한다.

### 검증 환경과 한계

Ubuntu 22.04.5 x86-64, CPython 3.13.18, Node.js 24.23.0, npm 11.21.3, React와 React DOM 19.3.1, 타입 19.3.3과 19.3.0, TypeScript 6.0.3, Vitest 5.1.2, esbuild 0.28.2, Playwright Core 1.66.0, Chrome 158.0.8127.107을 사용했다. 검증 도구는 기준 커밋의 루트 잠금과 개별 잠금을 사용했다.

- 선택 ID의 명세·개별·이식성 검사, Vitest 35건, 두 방식의 격리 설치·strict 타입 검사·번들 및 Chrome 예제를 통과했다. 별도 외부 호스트에서 두 방식과 320·1280px, 세 화면 조합 12건을 확인했다. 입력 복귀, 단계 변경, 키보드·포인터, 접근성 트리와 초점, 완료 1회를 대조했다.
- React와 호스트를 포함한 예제 전체의 minify 후 gzip 크기는 소스 복사와 패키지 순으로 기본 JS 71,762·71,766바이트, 확장 JS 72,134·72,137바이트다. 각 CSS는 633바이트다. 동일 도구로 별도 번들한 관찰값이다.
- 미등록 후보를 단독 검사했다. 전체 카탈로그와 실제 조합, 다른 OS·엔진·허용 버전 전부, 모바일 단말·보조기기와 실제 업무 서버는 이 결과에 포함하지 않았다.

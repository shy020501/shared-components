# file_preview 배포 이력

## 0.1.0 · 2026-12-13

첫 배포다. [FilePreview와 FilePreviewProps](component.yaml)는 호스트가 제공하는 파일과 승인 주소를 이미지·미디어·PDF로 표시한다. 기본 자동 재생과 다운로드는 꺼져 있다. 원격 PDF는 차단하며 로컬 PDF는 같은 객체에 대한 검증 증명을 요구한다. 내장 뷰어가 없으면 대체 안내를 표시하고 다운로드를 허용할 때만 URL을 생성한다. 선택 labels로 기본 문구와 접근 이름을 바꿀 수 있다. 부적절한 설정은 TypeError, 차단·미지원·로드 실패는 화면 안내로 구분한다. [렌더러와 자원 수명](README.md)을 포함해 이전 버전에서 이행할 변경은 없다.

| 항목 | 기준 |
| --- | --- |
| 원본 | `shy020501/shared-components`의 `components/frontend/file_preview` |
| 기준 커밋 | `cc1742fda0c6a877864163f683b6e3fe6c35446b` |
| 소스 복사 | `src` 전체 · Git tree `7faa312b739dc66fda8fe120796278adf627e2f4` |
| npm 패키지 | `@shared-components/file-preview` · `shared-components-file-preview-0.1.0.tgz` |
| SHA-256 | `bd3c98c4fc797e081d3108d16c425586d7389b9657038865413e0a8398bdaac9` |
| 잠금 | 해당 커밋의 [package-lock.json](package-lock.json) v3와 저장소 루트 검증 도구 잠금 |

Node.js ≥24와 npm 11, React와 React DOM 각각 `^19.0.0`이 필요하다. 별도 런타임 라이브러리나 다른 컴포넌트에 대한 의존은 없다. 외부 레지스트리에 발행하지 않은 Git 재빌드 기준본이다. 소비자는 설치한 tarball과 체크섬, 호스트 잠금과 로컬 패치를 따로 보관한다.

### 검증 환경과 범위

Ubuntu 22.04.5 x86-64, CPython 3.13.18, Node.js 24.23.0, npm 11.21.3, React와 React DOM 19.3.1, TypeScript 6.0.3, Vitest 5.1.2, esbuild 0.28.2, Playwright Core 1.66.0, Chrome 158.0.8127.107, 시험 파일 생성용 FFmpeg 4.4.2를 사용했다.

[선택 ID 검사와 독립 브라우저 시험](README.md#검증)으로 소스와 패키지의 strict 타입, 번들, 기본·맞춤 예제를 확인했다. 320px·1120px에서 실제 PNG, WAV·MP3·WebM·MP4, 다른 창의 파일과 PDF 페이지 표시, WAV 별칭, Tab·Space 미디어 제어, 화면 재개, 다운로드 링크 제거 시 초점 복귀, 번역과 접근성 트리, 차단·실패와 자원 회수를 검사했다. 다른 OS·브라우저·코덱, 실제 모바일 단말과 보조기기, 모든 허용 버전, Docker 배포와 전체 카탈로그 통합은 이 검증에 포함하지 않았다.

### 재현과 롤백

저장소 루트에서 실행한다. 별도 사본 두 곳에서 재빌드한 SHA-256이 같았다.

```sh
(
  set -eu
  revision=cc1742fda0c6a877864163f683b6e3fe6c35446b
  component=components/frontend/file_preview
  restore=$(mktemp -d)
  umask 022
  test "$(git rev-parse "$revision:$component/src")" = 7faa312b739dc66fda8fe120796278adf627e2f4
  mkdir "$restore/component"
  git -c tar.umask=0022 archive "$revision:$component" > "$restore/source.tar"
  tar -xf "$restore/source.tar" -C "$restore/component"
  cd "$restore/component"
  npm pack --offline --ignore-scripts --pack-destination "$restore"
  cd "$restore"
  echo 'bd3c98c4fc797e081d3108d16c425586d7389b9657038865413e0a8398bdaac9  shared-components-file-preview-0.1.0.tgz' | sha256sum -c -
  echo "$restore"
)
```

복원한 `component/src` 또는 해시가 일치하는 패키지를 사용하고 당시 호스트 잠금으로 `npm ci --ignore-scripts --strict-peer-deps`를 실행한다. 보관한 패치를 적용한 뒤 타입·번들·브라우저 시험을 반복한다. 도입 전으로 되돌릴 때는 호스트 코드와 잠금을 함께 이전 커밋으로 복원한다.

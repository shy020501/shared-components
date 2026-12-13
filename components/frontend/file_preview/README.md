# File Preview 0.1.0

첨부 파일 하나를 브라우저에서 확인한다. 호스트가 접근 권한과 표시할 파일을 결정하고, `FilePreview`가 형식별 요소와 상태 안내, 배율, 재생 중단과 객체 URL 회수를 맡는다. [명세](component.yaml) · [기본·맞춤 실행 예제](examples/basic.tsx) · [배포 이력](RELEASES.md)

## 반입

Node.js 24 이상과 npm 11, React와 React DOM 각각 `^19.0.0` 한 쌍이 필요하다. TypeScript strict, ESM, JSX 자동 변환과 CSS import를 지원하는 웹 번들러에서 사용한다. 브라우저 DOM과 Blob·객체 URL이 필요하다.

- 기본 소스 복사는 `src` 전체를 호스트에 넣는다. CSS와 선언 파일을 포함하고 TypeScript와 번들러 양쪽에서 `@shared-components/file-preview`를 복사본의 `index.ts`로 연결한다. 상대 import로 바꾸어도 된다.
- 패키지는 이 디렉터리에서 `npm pack --offline --ignore-scripts`로 만든다. 파일 목록과 해시를 확인하고 소비자에서 `npm install --ignore-scripts --strict-peer-deps ./shared-components-file-preview-0.1.0.tgz`로 설치한다. TSX 원본과 CSS를 의존성에서도 처리한다.
- 호스트가 두 방식 모두 React와 React DOM을 제공한다. 추가 런타임 의존성은 없다. 검증에 사용한 버전은 React와 React DOM 19.3.1, 타입 19.3.3과 19.3.0, TypeScript 6.0.3이다. 호스트 잠금을 보관한다. 정적 번들은 non-root 읽기 권한으로 배포할 수 있다. 환경변수·전역 초기화·서비스·영속 볼륨은 필요 없다.

## 기본 사용

```tsx
import { FilePreview, type FilePreviewProps } from "@shared-components/file-preview";

function ImageView({ file }: { file: File }) {
  return <FilePreview source={file} name={file.name} />;
}
```

`source`에 File·Blob(같은 출처의 다른 창에서 만든 객체 포함) 또는 `{ url: string, type: string }`을 주고 `name`에 사용자에게 공개할 수 있는 이름을 준다. 이 이름을 영역·그림·미디어·프레임 이름과 다운로드 파일명에 쓴다. 실제 파일명에 비밀이 있다면 안전한 표시 이름으로 바꾼다. 빈 이름, 공백뿐인 이름, 잘못된 이름·className·download 타입, 잘못된 labels와 함수가 아닌 콜백은 TypeError다.

| 입력 MIME | 기본 동작 |
| --- | --- |
| image/png, image/jpeg, image/gif, image/webp | 표시 영역 너비의 100%로 시작한다. 축소·확대 버튼은 25%p씩 25~400% 범위에서 움직인다. 확대 뒤 스크롤 영역에 Tab으로 진입해 방향키로 이동한다. |
| audio/mpeg, audio/mp3, audio/wav, audio/x-wav, audio/wave, audio/vnd.wave, video/mp4, video/webm | 기본 controls와 metadata 사전 로드를 사용한다. 자동 재생은 꺼져 있다. 재생과 전체 화면은 브라우저가 제공하는 범위까지다. |
| application/pdf | 아래 증명이 있는 로컬 파일만 제목 있는 iframe으로 연다. 뷰어 앞에 항상 원본을 여는 방법과 재선택 안내를 둔다. 브라우저가 내장 표시 미지원을 알리면 프레임과 renderPreview 대신 unsupported 상태로 renderFallback 또는 기본 PDF 안내를 표시한다. 이때 다운로드를 켠 경우에만 객체 URL을 만든다. |

확장자로 형식을 추측하지 않는다. MIME은 대소문자를 구분하지 않는다. 이미지·음성·영상은 첫 세미콜론 전까지의 유형에서 양끝 공백을 제거하고 표와 대조한다. PDF는 공백·매개변수 없는 정확한 application/pdf만 허용한다. HTML·SVG·빈 MIME을 포함해 표 밖의 형식은 미지원이다. 잘못된 출처, 허용되지 않은 주소와 PDF 증명 실패는 차단된다. 객체 URL 생성 또는 요소 로드에 실패하면 오류와 재선택 안내를 표시한다. 이미지 로드, 미디어 메타데이터 수신, PDF 프레임 로드까지 로딩 상태를 유지한다. 메타데이터 수신 후에도 디코딩이 실패할 수 있다. PDF는 브라우저가 문서 오류를 직접 표시할 수 있어 프레임 load는 뷰어 전달만 뜻한다.

## 주소와 PDF 신뢰

```tsx
function Picture({ url, origin }: { url: string; origin: string }) {
  return <FilePreview name="검토용 사진" source={{ url, type: "image/jpeg" }}
    allowUrl={candidate => candidate.origin === origin && candidate.pathname === "/review/photo"} />;
}

function CheckedDocument({ checked }: { checked: Blob }) {
  return <FilePreview name="검토본.pdf" source={checked}
    trustedPdf={{ blob: checked, verified: true }} download />;
}
```

- 기본적으로 모든 주소를 거부한다. 호스트가 신뢰하는 origin과 경로를 정한다. 사용자명·비밀번호 없는 절대 HTTPS, 또는 시험용 HTTP 루프백(`127.0.0.1`, `localhost`, `[::1]`)만 정규화한 URL로 `allowUrl`에 전달한다. 명시적인 동기 `true`만 허용하며 예외도 거부한다. 문자열의 데이터·객체 URL, 실행 스킴, 상대 주소는 차단된다. 주소는 전용 이미지·오디오·영상 요소에만 지정한다.
- 원격 PDF는 승인 함수가 있어도 요청·프레임·링크·맞춤 미리보기 없이 대체 UI만 표시한다. 호스트가 원격 문서를 받아 최종 출처·리다이렉트·권한·형식·내용·크기와 표시 환경의 격리를 확인한 뒤 바로 그 Blob을 위처럼 보증한다. `trustedPdf`의 기본값은 미지정이다. 같은 MIME·이름이나 다른 Blob에 대한 증명, 단순 true로는 열리지 않는다. 임의 업로드에 일괄로 증명을 붙이지 않는다.
- 호스트가 모든 파일의 실제 바이트·권한과 응답 안전성, 최종 출처와 리다이렉트를 사전에 확인한다. 미디어 주소의 최초 승인은 이후의 이동을 통제하지 못한다. 민감한 URL은 DOM과 브라우저 요청에 남을 수 있다. 호스트가 허용한 CSP 대상과 blob: 정책, 별도 출처, 유지보수되는 브라우저·코덱·PDF 뷰어의 보안 업데이트를 관리한다. 별도 PDF 엔진이나 변환 라이브러리는 포함하지 않는다.
- `download`는 기본 false다. 호스트가 다운로드해도 안전한 **허용된 로컬 파일**에만 true를 준다. 이 경우 같은 객체 URL을 쓰는 링크를 표시한다. 교차 출처의 download 속성 동작에 의존하지 않으며 원격 다운로드 링크를 만들지 않는다. 기본 미디어 메뉴에는 nodownload를 요청한다. 브라우저의 저장 메뉴와 내장 PDF 뷰어 조작은 사용 환경에 따라 남는다. 링크 숨김으로 접근 권한을 제한할 수 없다.

## 맞춤 배치와 접근성

```tsx
const layout: Pick<FilePreviewProps, "className" | "renderPreview" | "renderFallback"> = {
  className: "attachment",
  renderPreview: ({ kind, name, content }) => (
    <figure>{content}<figcaption>{name} · {kind}</figcaption></figure>
  ),
  renderFallback: ({ name, reason }) => (
    <p>{name} · {{ blocked: "접근 제한", unsupported: "미지원", error: "로드 실패" }[reason]}
      · 파일을 다시 선택하세요.</p>
  ),
};
// <FilePreview {...layout} source={file} name="첨부 사진" />
```

`renderPreview`는 image·audio·video·pdf 중 하나와 이름, 내장 요소인 content를 받는다. content를 그대로 한 번 배치한다. `renderFallback`은 이름과 blocked·unsupported·error 중 한 사유만 받는다. 두 렌더러 모두 ReactNode를 반환하는 순수 함수다. 생략하면 기본 배치와 한국어 안내를 사용한다. 호스트가 직접 그리는 영역의 번역·대체 조작·접근성·자막과 설명, 추가한 구독·자원의 정리와 렌더 예외 처리를 맡는다. 콜백은 렌더마다 다시 실행될 수 있다.

`labels`로 기본 화면과 맞춤 배치의 내장 문구를 하나씩 번역할 수 있다. 예를 들어 영어 페이지에서는 아래처럼 표시한다.

```tsx
function EnglishPreview({ file }: { file: File }) {
  return <div lang="en">
    <FilePreview source={file} name="Photo" labels={{
      zoomIn: "Zoom in", zoomOut: "Zoom out", zoom: "Scale", scroll: "scroll",
      loading: "Loading", ready: "Ready", error: "Could not load. Select another file.",
    }} />
  </div>;
}
```

| labels 키 | 한국어 기본 문구 |
| --- | --- |
| `zoomIn`, `zoomOut`, `zoom`, `scroll` | 확대, 축소, 배율, 스크롤(이름 뒤에 붙는 접근성 안내) |
| `loading`, `ready`, `download` | 불러오는 중…, 미리보기 준비 완료, 다운로드 |
| `pdfSent` | PDF 뷰어에 전달했습니다. |
| `pdfHelp` | 문서가 보이지 않으면 원본을 PDF 리더에서 열거나 다른 파일을 선택하세요. |
| `pdfUnavailable` | 이 브라우저에서 PDF를 표시할 수 없습니다. PDF 리더에서 열거나 다른 파일을 선택하세요. |
| `blocked`, `unsupported`, `error` | 각각 미리보기가 허용되지 않았습니다. / 이 형식의 미리보기를 지원하지 않습니다. / 파일을 불러오지 못했습니다. 각 문구 뒤에 “파일을 다시 선택하세요.”가 포함된다. |

생략한 키는 `lang="ko"`로 표시한다. 지정한 키는 공백뿐이 아닌 문자열이어야 하며 상위 요소의 언어를 따른다. 대체 안내를 지정할 때는 다시 선택할 방법도 알려 준다. renderFallback을 주면 해당 안내 전체를 호스트가 작성한다. 브라우저 내장 뷰어와 재생 메뉴는 브라우저의 언어 설정에 따른다.

기본·맞춤 모두 내장 요소의 이름, 키보드 동작, 가시적 초점, 로딩과 배율 상태, 오류 알림은 컴포넌트가 유지한다. 확대·축소는 Tab과 Enter 또는 Space로 조작한다. 한계에서는 눌러도 배율과 초점이 유지된다. 다운로드 권한 변경으로 초점이 있던 링크만 제거하거나 파일 교체·오류로 초점이 있던 내장 화면을 제거하면 계속 마운트된 영역으로 초점을 돌린다. 외부 파일 선택, 페이지 이동과 전체 언마운트 뒤의 초점은 호스트가 관리한다. 같은 내장 요소의 수명과 제어를 유지하므로 별도 Headless API는 제공하지 않는다.

`className`은 루트에 더할 문자열이다. 기본 추가 클래스는 없다. 루트나 조상에서 다음 CSS 변수를 지정한다. 내부 클래스 이름과 DOM 순서에 의존하지 않는다.

| 변수 | 기본값과 적용 범위 |
| --- | --- |
| `--sc-file-preview-gap` | 0.75rem · 영역 안쪽 여백과 내장 항목 간격 |
| `--sc-file-preview-height` | 60vh · 이미지 스크롤 영역과 미디어 최대 높이, PDF 높이 |
| `--sc-file-preview-color` | #202838 · 기본 글자와 버튼·링크 색상 |
| `--sc-file-preview-background` | white · 영역 배경 |
| `--sc-file-preview-focus` | #1655c1 · 영역과 내장 요소의 초점 윤곽선 |

## 교체와 자원 비용

파일 객체 참조 또는 정규화한 주소와 표시 종류가 바뀌면 이전 표시를 버린다. 같은 입력의 이름·스타일·문구·다운로드 갱신은 배율과 재생을 유지한다. React가 화면을 숨겨 효과를 해제하고 다시 연결하면 같은 요소에서도 로딩을 다시 시작하고 새 객체 URL을 링크와 공유한다. 렌더러가 내장 요소를 다른 부모로 옮겨 재마운트하면 표시도 초기화된다. 오류 후 자동 재시도는 없다. 다른 파일을 선택하거나 호스트에서 명시적으로 React key를 바꾸어 같은 주소를 다시 시도한다.

마운트된 내장 요소마다 하나의 소스만 참조한다. Blob을 통째로 읽어 복사하거나 주소를 별도 fetch하지 않는다. 생성한 객체 URL을 링크와 공유하고 교체·실패·해제 시 이벤트를 떼고 재생을 멈춘 뒤 소스를 분리하고 회수한다. 빌린 파일과 주소는 닫지 않는다. 브라우저의 버퍼·캐시와 이미 시작한 네트워크 전송의 즉시 회수는 보장하지 않는다. Strict Mode에서 초기화와 정리가 반복될 수 있다. 호스트가 동시 표시 수, 크기·해상도·대기 시간과 보관 기간을 제한한다. Office·OCR·편집·트랜스코딩은 지원하지 않는다.

## 검증

저장소 루트에서 선택 ID 검사를 실행한다. 마지막 명령은 추가 상호작용 시험이다.

```sh
python scripts/validate_registry.py --component file_preview
python scripts/verify_components.py --component file_preview
python scripts/verify_portability.py --component file_preview
(cd components/frontend/file_preview && sh tests/browser.sh)
```

개별 검사는 Vitest·jsdom·Testing Library와 예제의 `verify()`를 실행한다. 이식성 검사는 소스와 npm 설치 각각에서 공개 타입과 값, strict/noEmit·esbuild·Chrome을 확인한다. 예제는 캔버스에서 PNG를 만들고 두 배치의 실제 디코딩과 배율을 확인한 뒤 맞춤 화면을 남긴다.

[추가 시험](tests/browser.sh)은 Linux의 bubblewrap과 사용자·네트워크 네임스페이스, 저장소 밖 임시 디렉터리, 공개 npm 잠금 설치, Chrome(`CHROMIUM_PATH`로 지정 가능), 시험용 FFmpeg(lavfi·PNG·libvpx·libx264·libmp3lame)를 사용한다. FFmpeg는 테스트 파일 생성에만 필요하다. 루트 검증 도구 잠금으로 캐시를 준비한 뒤 두 호스트 각각 원본과 외부망을 가리고 실행한다. [브라우저 검사](tests/browser.mjs)는 두 폭에서 키보드·초점·접근성 트리, 다운로드 바이트, 네이티브 제어의 Tab·Space 재생 및 일시 정지, 교체 시 중단, React 19.3.1 시험 호스트의 Activity 재개, 다른 창의 파일과 번역·다운로드 초점, PDF 페이지의 빨간색 영역, URL 요청·회수와 렌더러 해제 수를 확인한다. 브라우저가 PDF를 표시하지 못하거나 코덱을 지원하지 않으면 이 시험은 실패한다.

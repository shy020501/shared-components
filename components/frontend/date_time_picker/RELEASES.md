# Date & Time Picker 배포 이력

## date_time_picker 0.1.0 · 2026-12-13

- 배포 기준은 `shy020501/shared-components`의 커밋 `fd93fbfcc9895c41ecf3d94f17e116e5571add4d`, 원본은 `components/frontend/date_time_picker`다. Git에서 재현하는 로컬 기준본으로 외부 npm Registry에 발행하지 않았다.
- [DateTimePicker와 DateTimePickerProps](component.yaml)를 처음 제공한다. 기본 date·ko-KR, 그레고리력 날짜 또는 양 끝 포함 범위, 분 단위 시각을 제어한다. 잘못된 정적 옵션은 예외로 거부하고 값 오류는 안내와 함께 적용을 막는다. 날짜·시각 필드를 특정 순간으로 해석하지 않는다. [기본값과 호스트 책임](README.md)을 따른다.
- 최초 버전으로 이전 계약이나 마이그레이션은 없다. 도입을 되돌리려면 호출부, 복사 소스 또는 설치 패키지와 호스트 잠금을 도입 전 커밋으로 복원한다. 추후 이 버전으로 복귀할 때는 아래 기준본과 당시 소비자 패치·잠금을 함께 복원한다.
- Node.js ≥24, npm 11, React와 React DOM 각각 peer `^19.0.0`, 직접 의존 `react-aria-components@1.23.0`, `@internationalized/date@3.12.4`다. 다른 Shared Component 의존은 없다. 컴포넌트 잠금은 기준 커밋의 `package-lock.json` v3, 검증 도구 잠금은 같은 커밋의 저장소 루트 `package-lock.json`과 `requirements-dev.txt`다.
- 기본 복사 대상은 `src` 전체다. Git tree ID는 `fbe97b12d5d0a2dd74f4321aec44c96b9a042562`이다. 기준 npm 파일 `shared-components-date-time-picker-0.1.0.tgz`는 17,990바이트이며 SHA-256은 `79b73efd2ec364dd7bbcca42ad25f07a89c1507c97d5081aab01954861647d09`다. README와 package.json, src 7개 파일을 포함한다.
- Ubuntu 22.04 x86-64, CPython 3.13.18, Node.js 24.23.0, npm 11.21.3, React·React DOM 19.3.1, 타입 19.3.3·19.3.0, TypeScript 6.0.3, Vitest 5.1.2, esbuild 0.28.2, Playwright Core 1.66.0, Chrome 158.0.8127.107을 사용했다.
- [npm 배포본 복원 절차](../../../docs/usage/INTEGRATION_GUIDE.md#npm-배포본-복원)에 위 커밋·경로·트리·파일명·해시를 사용한다. 비공개 새 사본 두 개에서 umask 022로 Git archive를 풀고 각각 `npm pack --offline --ignore-scripts`로 만들어 바이트 일치를 확인했다. 설치 전에 파일과 SHA-256을 대조하고 호스트에서 `npm ci --ignore-scripts --strict-peer-deps`와 [두 반입 검증](README.md#검증)을 반복한다.

### 검증 범위

미등록 후보의 개별 검증 명령 세 가지와 공통 잠금 후보 사본에서의 두 반입을 통과했다. 두 반입에서 각각 Vitest 63건, strict TypeScript, 기본·확장 예제와 별도 Chrome 조작을 확인했다. 시각 부분 입력과 호스트 폼 제출, 같은 범위 객체의 필드 변경과 외부 초점 유지, 표시 문구와 접근성 이름, 0001년과 9999년의 콜백 인자까지 회귀 시험했다. React와 React DOM을 외부로 둔 소스 복사본의 esbuild 최소화 ESM 번들은 gzip 기준 JS 40,795바이트와 CSS 769바이트였다. 당시 npm audit --omit=dev에서 알려진 취약점은 0건이었다.

외부망과 원본을 가린 두 호스트에서 각각 서울·뉴욕·Apia, 두 로케일과 두 배치의 12조합을 시험했다. 320px와 1120px에서 키보드·마우스·터치 에뮬레이션과 접근성 트리, 두 인스턴스 중 하나를 제거한 뒤의 초점과 안내를 확인했다. 세 번 반복 해제 후 문서 공유 자원 수는 증가하지 않았고 일시적인 안내 문구는 사라졌다. 다른 OS·브라우저·실제 모바일과 보조기기, 모든 허용 버전 조합, 전체 카탈로그와 소비자 통합은 이 검증 범위에 포함하지 않았다.

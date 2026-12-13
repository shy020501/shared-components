# 창작 공간 신청

`/`에서 기본 화면, `/custom`에서 세로 단계 목록과 달력을 앞에 둔 맞춤 화면을 연다. 두 화면 모두 [같은 신청 상태](App.tsx)와 [같은 입력 필드](Fields.tsx)를 사용한다. 시험용 자료만 사용한다.

1. ‘공간 검색’에 ‘유리’를 입력하고 아래 화살표와 Enter로 ‘유리 공방’을 선택한다. ‘정비실’은 서버가 마감으로 응답하므로 다음 단계로 이동할 수 없다.
2. ‘사용 기간’에서 2030년 6월 2일과 3일을 차례로 선택하고 ‘적용’을 누른다. ‘장비도 대여합니다’를 선택하면 ‘장비 대여’ 단계가 생긴다. ‘조명’을 입력한다.
3. ‘계획서’에서 UTF-8 일반 텍스트 파일 한 개를 선택하거나 놓는다. ‘수신 완료’ 후 이전 단계를 오가도 선택과 기간, 장비, 파일 및 수신 결과가 유지된다. ‘최종 확인’의 공간 코드 B2, 기간, 장비와 SHA-256을 확인한다. ‘신청 내용을 확인했습니다’를 체크하고 ‘신청 제출’을 누른다. 이전 단계에 다녀오면 다시 확인해야 한다.
4. ‘신청 닫기’는 진행 중인 요청과 화면 상태를 정리한다. ‘새 신청’과 새로고침은 처음부터 시작한다. 두 주소 사이에 초안을 공유하지 않는다.

## 책임과 제한

- [검색](../../components/frontend/search_selection/README.md)은 비동기 후보와 선택을 분리한다. 호스트는 선택한 객체의 ID를 제출한다. 서버는 빈 문자열을 포함한 문자열 검색어만 허용한다. [기간](../../components/frontend/date_time_picker/README.md)은 적용한 날짜 문자열 두 개를 그대로 보관한다. 맞춤 화면은 검색 결과와 태그 내용을 바꾸고 달력 동작 버튼을 위에 놓는다.
- [단계](../../components/frontend/stepper/README.md)의 `revision`은 예약 조건, 선택적인 장비 입력, 파일 ID·시도·상태를 각 단계별로 구분한다. 조건을 바꾸면 이전 검증이 취소된다. ‘신청 안내’를 열거나 닫으면 같은 검증이 계속된다. 장비 단계를 제거해도 초안은 남고 제출값은 null이다. 다시 추가하면 입력을 복구한다.
- [첨부](../../components/frontend/file_upload/README.md)는 단계 위에서 `useFileUpload`를 소유한다. 호스트가 두 화면의 목록, 입력 이름, Drop 대체 입력, 진행·거부 안내와 동작 버튼의 초점 복귀를 맡는다. 새 후보가 확장자·MIME·크기·중복 검사에서 거부되면 기존 한 건이 유지된다. 등록 후 서버가 거부한 파일은 실패 상태가 된다. 제거하거나 교체할 수 있다.
- [요청](api.ts)은 같은 출처에서 요청별 신호와 10초 제한을 사용한다. 자동 재시도는 없다. 실패·취소 후 ‘재시도’로 새 시도를 시작한다. 실행 슬롯은 2개다. 중단을 무시하는 전송은 끝날 때까지 슬롯과 파일 참조를 잡으므로 두 슬롯이 차면 기다린다. 취소가 이미 수신된 바이트나 제출을 되돌리지는 않는다. 단계 이동·첨부 버튼에서 시작한 연속 클릭과 키 자동 반복은 다음 동작으로 이어지지 않는다. 최종 내용을 확인하고 제출하면 제출 중·성공·미확정 각각의 제목으로 초점을 옮긴다. 응답 유실 시 접수 여부를 확인하도록 안내한다.
- [로컬 HTTP 시험 경로](fixture.mjs)는 메모리에서 크기(1~4096 B), text/plain, UTF-8 유효성과 제어 문자를 다시 검사한다. 파일 이름을 전송하지 않는다. 수신 바이트의 SHA-256과 시도 번호를 반환한다. 요청 본문과 파일은 저장하거나 기록하지 않는다. 테스트는 전용 헤더로 응답을 지연·해제하며 통계에는 횟수만 남는다. Host·Origin 제한과 시험 헤더는 사용자 인증 기능이 없다. 운영 환경에는 별도 인증·권한, 파일 안전성 검사와 수신 기록의 소유권 대조, 중복 제출 방지와 저장 정책이 필요하다.

## 재현

[공통 검증 환경](../../docs/development/VALIDATION.md#원본-차단과-조합)에서 CPython 3.13과 저장소 도구 의존성을 준비한다. 아래 Bash는 저장소 루트에서 시작한다. Linux의 Git, Node 24, npm 11, Chrome 또는 Chromium, bubblewrap, Docker Engine과 Compose v2 이상이 필요하다. 브라우저 경로는 `CHROMIUM_PATH`로 지정할 수 있다. 최초 npm 준비와 Docker 기본 이미지 확보에는 네트워크가 필요하다. 브라우저를 별도 위치에 설치했다면 실행 파일과 함께 필요한 리소스도 격리 환경에서 접근할 수 있어야 한다.

```bash
(
  set -euo pipefail
  umask 022
  repo=$(git rev-parse --show-toplevel)
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  trap 'exit 1' INT TERM HUP
  export CI=true TMPDIR="$work" SC_NPM_CACHE="$work/common-cache"
  export npm_config_cache="$work/host-cache"
  mkdir "$work/archive"
  git -c tar.umask=0022 archive HEAD | tar -xf - -C "$work/archive"
  cd "$work/archive"
  python scripts/validate_registry.py
  python scripts/verify_portability.py --integration intake
  python examples/intake/check_sources.py "$repo"
  python examples/intake/prepare.py "$repo" "$work/host"
  cd "$work/host"
  npm ci --ignore-scripts --strict-peer-deps --no-audit --no-fund
  cp -R "$npm_config_cache/_cacache" npm-cache
  bash isolated.sh
  bash isolated.sh docker
)
```

- 공통 검증기는 [components.txt](components.txt)와 루트 잠금으로 네 공개 진입점을 가져온다. [정적 페이지 시험](verify.tsx)은 서버 대신 주입한 응답으로 검증 실패, 단계 복귀와 제출 응답 유실을 확인한다.
- [준비](prepare.py)는 원본 Git 객체가 필요하다. Registry·Metadata·패키지·기본 반입 방식을 대조하고 기준 커밋의 각 blob과 archive의 파일을 비교한다. 고정한 네 소스 트리에는 하위 디렉터리가 없다. 파일 추가·누락·링크·변조·디렉터리·실행 권한이 있으면 출력 경로를 만들기 전에 중단한다. [반입 시험](check_sources.py)은 여섯 경우와 정상 반입을 검사한다. 호스트만 보관하려면 준비 후 `host`와 전용 npm 캐시를 함께 보관한다. `sources.json`에 기록한 출처·버전·Git tree와 파일별 SHA-256, [타입 경로](check.json), [호스트 잠금](package-lock.json)을 함께 복원한다. 소스 패치는 없다.
- [독립 시험](isolated.sh)은 네트워크와 원본을 가리고 오프라인 재설치, `npm ls --all`, strict TypeScript와 [번들 입력 검사](build.mjs)를 실행한다. [기동 시험](check_fixture.mjs)은 모듈 import의 무부작용, CLI 기동, HTTP 응답, 종료를 확인한다. 다시 별도 환경에서 정적 결과와 시험 코드, Playwright Core만 제공해 [브라우저 시험](browser.mjs)을 실행한다. 직접 조작하려면 위 정리 전에 호스트에서 `npm start`로 출력한 임의 로컬 주소를 열고 Ctrl+C로 종료한다.
- [Compose](compose.yaml)는 매번 다른 프로젝트와 127.0.0.1 임의 포트를 쓴다. [이미지](Dockerfile)는 고정한 Debian Bookworm 기반 Node 24에서 동일한 캐시와 입력으로 오프라인 설치·빌드한다. 최종 앱 디렉터리에는 정적 결과와 시험 경로만 둔다. 비루트, 읽기 전용, 추가 볼륨 없이 실행한다. 브라우저는 로컬 포트에 연결하기 위해 호스트 네트워크를 사용한다. 독립 빌드와 HTTP 결과의 HTML·JS·CSS·고지 파일 해시를 대조하고 동일한 조작을 반복한다. 종료 시 컨테이너·전용 이미지·네트워크·볼륨 잔여를 검사한다. 공유 빌드 캐시는 정리 대상에서 제외한다.

## 검증 이력

2026-12-13, `shy020501/shared-components`의 `2064d1ace329fae01431e2d8b7433b420e2f155f`에서 네 항목 0.1.0의 `src` 전체를 소스 복사 방식으로 고정했다. [날짜](../../components/frontend/date_time_picker/RELEASES.md), [첨부](../../components/frontend/file_upload/RELEASES.md), [검색](../../components/frontend/search_selection/RELEASES.md), [단계](../../components/frontend/stepper/RELEASES.md)의 Git tree와 같다. 호스트 잠금 v3 SHA-256은 `8defefca69a2b0aeedc2e90c239c09300d8d12f937320101ef53cef525ac6f83`이다.

Ubuntu 22.04 x86-64, CPython 3.13.18, Node 24.23.0, npm 11.21.3, React·DOM 19.3.1, TypeScript 6.0.3, esbuild 0.28.2, Playwright Core 1.66.0, Chrome 158.0.8127.107에서 확인했다. 달력에 필요한 React Aria Components 1.23.0과 @internationalized/date 3.12.4는 호스트에 직접 설치한다. [반입 지침](../../docs/usage/INTEGRATION_GUIDE.md#6-react-web-소스와-npm-패키지)에 따라 라이선스와 고지를 `/licenses.txt`에 포함한다. 첫 31,710바이트는 달력 원본의 `src/THIRD_PARTY_LICENSES.txt` 그대로이며 client-only에 적용되는 React MIT 고지도 포함한다. 런타임 패키지 갱신 시 보안 공지, 라이선스, 잠금과 조작 시험을 다시 확인한다.

기본·맞춤 각각 360px 키보드와 1140px 포인터에서 같은 제출 데이터와 파일 해시를 확인한다. 시험용 전송에서 일부 중단 신호를 의도적으로 무시해 늦은 결과를 확인하고, 별도로 실제 취소와 이탈 시 연결 종료를 확인한다. 실제 모바일·보조기기, 다른 OS·브라우저 및 모든 지원 버전 조합은 확인하지 않았다. 이 소비자는 npm tarball 반입을 시험하지 않는다.

### 첫 검토 후 보완

- 기본·맞춤 화면의 360·1024·1140px와 장비 선택 유무를 조합한 12경로에서 계획서의 ‘다음’을 더블클릭한다. 최종 확인 제목에 초점이 오고 제출은 0회여야 한다. 확인란을 체크하고 ‘신청 제출’을 더블클릭하면 한 번만 제출한다. 취소와 재시도 사이에서도 반복 키와 더블클릭이 반대 동작을 실행하지 않는지 확인한다.
- 늦은 성공 응답은 본문을 해석한 후 검사한다. 성공·미확정 제목의 실제 초점 이벤트, 제출 응답을 기다리는 중 닫은 뒤 새 신청에 결과가 나타나지 않는지도 확인한다.
- 통계의 `receivingSockets`는 미완료 첨부 응답에 쓰는 소켓만 센다. 이탈 시에는 지연한 요청의 실제 소켓 종료를 경로별로 확인한다. 전체 시험이 끝나면 브라우저를 닫고 서버를 종료한 뒤 `getConnections`로 TCP 연결 0개를 검사한다. Docker에서는 서버 종료 후 같은 결과가 로그에 있는지 확인한다.
- Node 24.0.0에서도 호스트의 `node check_fixture.mjs`와 `npm start`로 서버 기동을 확인했다. 이 하한 검사는 CLI와 로컬 HTTP에 한정한다.

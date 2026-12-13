# File Upload 배포 이력

## file_upload 0.1.0 · 2026-12-13

첫 배포 기준은 `ff6fb6507600ae7254a8ee484ecc4a239ad56767`의 `components/frontend/file_upload/`다. 저장소의 Git 이력에서 복원한다. 외부 Registry에 발행하지 않았다.

- 기본 `FileUpload`와 `useFileUpload`가 선택·Drop, 단일 교체와 다중 대기열, 파일별 신호·진행·종료 이벤트를 제공한다. 기본 단일 1개, 다중 10개, 동시성 2개다. 크기·형식은 기본 제한이 없다. 등록 전 거부와 전송 실패·취소를 구분한다. [명세](component.yaml)와 [사용 및 운영 한계](README.md)를 참조한다.
- 파일 Drop은 가장 가까운 영역에서 처리한다. 거부 목록의 id와 source로 반복 거부 및 업무 코드 충돌을 구분한다. React가 레이아웃 효과를 분리하면 새 전송과 통지를 보류하고 일반 효과까지 정리하면 진행 중인 시도만 중단한다. 최초 표시·복귀 시 자식과 부모가 추가한 파일을 호출 순으로 처리한다. 같은 커밋의 효과 재실행 때 미처리 입력을 한 번씩만 대응하며 별도 화면 복귀의 추가는 새로 검사한다. 미종료 슬롯은 실제 종료까지 유지한다. 중단 신호를 보관해도 제거한 화면의 파일을 붙잡지 않는다.
- React와 React DOM 각각 `^19.0.0`을 호스트가 제공한다. 추가 런타임과 다른 Component 의존은 없다. 기존 버전에서의 이행은 필요 없다. 롤백 시 업로드 화면을 해제하고 도입 전 호스트의 코드와 잠금을 복원한다. 서버에 반영된 작업의 정리는 별도다.
- 소스 복사는 `src/` 전체다. Git tree는 `3e1a8921817812178089de218b4590d461ae068f`다.
- `@shared-components/file-upload`의 `shared-components-file-upload-0.1.0.tgz`는 14,584바이트, SHA-256은 `3a9c766ea9c13c809c50ce2fcc2b084dae9ba254730c8023f8d5921d6314a597`이다. 별도 두 사본에서 재빌드하고 실제 설치한 파일과 대조했다. 장기 보관 시 소비자가 tarball과 체크섬을 함께 보존한다.

### 복원과 확인

Ubuntu 22.04.5 x86-64, Node 24.23.0, npm 11.21.3, React·DOM 19.3.1, TypeScript 6.0.3, Vitest 5.1.2, esbuild 0.28.2, playwright-core 1.66.0, Chrome 158.0.8127.107을 사용했다. 개별 도구는 이 디렉터리의 `package-lock.json` v3, 외부 호스트 도구는 같은 커밋의 루트 `package-lock.json`을 사용한다. 실제 브라우저 전송 시험은 [README](README.md#반입과-검증)의 두 반입 방식과 격리된 로컬 시험 서버에 한정한다.

저장소 루트에서 다음 명령으로 Git tree와 tarball 해시를 대조한다.

```sh
set -eu
umask 022
rev=ff6fb6507600ae7254a8ee484ecc4a239ad56767
path=components/frontend/file_upload
out=$(mktemp -d)
test "$(git rev-parse "$rev:$path/src")" = 3e1a8921817812178089de218b4590d461ae068f
git -c tar.umask=0022 archive "$rev" "$path" | tar -xf - -C "$out"
cd "$out/$path"
npm pack --offline --ignore-scripts
echo '3a9c766ea9c13c809c50ce2fcc2b084dae9ba254730c8023f8d5921d6314a597  shared-components-file-upload-0.1.0.tgz' | sha256sum -c -
```

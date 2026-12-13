# File Upload 배포 이력

## file_upload 0.1.0 · 2026-12-13

첫 배포 기준은 `b6175ca77410369c269848fdb2747c0e73c19e0f`의 `components/frontend/file_upload/`다. 저장소의 Git 이력에서 복원한다. 외부 Registry에 발행하지 않았다.

- 기본 `FileUpload`와 `useFileUpload`가 선택·Drop, 단일 교체와 다중 대기열, 파일별 신호·진행·종료 이벤트를 제공한다. 기본 단일 1개, 다중 10개, 동시성 2개다. 크기·형식은 기본 제한이 없다. 등록 전 거부와 전송 실패·취소를 구분한다. [명세](component.yaml)와 [사용 및 운영 한계](README.md)를 참조한다.
- React와 React DOM 각각 `^19.0.0`을 호스트가 제공한다. 추가 런타임과 다른 Component 의존은 없다. 기존 버전에서의 이행은 필요 없다. 롤백 시 업로드 화면을 해제하고 도입 전 호스트의 코드와 잠금을 복원한다. 서버에 반영된 작업의 정리는 별도다.
- 소스 복사는 `src/` 전체다. Git tree는 `a64e4b761d4b8b23d6db9a4f556f65e760b9f53c`다.
- `@shared-components/file-upload`의 `shared-components-file-upload-0.1.0.tgz`는 11,406바이트, SHA-256은 `a4070a3a7fa53ee33a562d5ff385b1fa6ebcb11f883b6b8264bbc4cd30b1ca80`이다. 별도 두 사본에서 재빌드하고 실제 설치한 파일과 대조했다. 장기 보관 시 소비자가 tarball과 체크섬을 함께 보존한다.

### 복원과 확인

Ubuntu 22.04.5 x86-64, Node 24.23.0, npm 11.21.3, React·DOM 19.3.1, TypeScript 6.0.3, Vitest 5.1.2, esbuild 0.28.2, playwright-core 1.66.0, Chrome 158.0.8127.107을 사용했다. 개별 도구는 이 디렉터리의 `package-lock.json` v3, 외부 호스트 도구는 같은 커밋의 루트 `package-lock.json`을 사용한다. 실제 브라우저 전송 시험은 [README](README.md#반입과-검증)의 두 반입 방식과 격리된 로컬 시험 서버에 한정한다.

저장소 루트에서 다음 명령으로 Git tree와 tarball 해시를 대조한다.

```sh
set -eu
umask 022
rev=b6175ca77410369c269848fdb2747c0e73c19e0f
path=components/frontend/file_upload
out=$(mktemp -d)
test "$(git rev-parse "$rev:$path/src")" = a64e4b761d4b8b23d6db9a4f556f65e760b9f53c
git -c tar.umask=0022 archive "$rev" "$path" | tar -xf - -C "$out"
cd "$out/$path"
npm pack --offline --ignore-scripts
echo 'a4070a3a7fa53ee33a562d5ff385b1fa6ebcb11f883b6b8264bbc4cd30b1ca80  shared-components-file-upload-0.1.0.tgz' | sha256sum -c -
```

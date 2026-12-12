# Shared Components 개발 규칙

이 문서는 저장소를 개발하는 Agent용이다. 작업 전에 [아키텍처](docs/development/ARCHITECTURE.md), [명세](docs/development/COMPONENT_SPEC.md), [담당 항목의 계약](docs/development/DEVELOPMENT_PLAN.md)을 확인한다.

## 공통 출발점

후속 11개 작업은 모두 `feat/shared-components-mvp`에서 확정한 **동일한 커밋**을 사용한다. 고정 태그는 `foundation-refinement-v1`이다. 현재 `main`에는 Foundation이 없다. 브랜치가 이동해도 이 태그가 가리키는 커밋을 유지한다. 태그가 없는 복제본에서는 통합 담당자가 전달한 전체 커밋 해시를 확인한다. `main`이나 작업 당일의 브랜치 끝으로 대체하지 않는다.

담당 ID별로 독립 브랜치와 Git worktree를 하나씩 만든다. 다음은 logging 담당자가 작업을 시작할 때의 예다.

```sh
id=logging
base=$(git rev-parse --verify 'refs/tags/foundation-refinement-v1^{commit}') || exit 1
git worktree add -b "feat/component-$id" "../shared-components-$id" "$base"
test "$(git -C "../shared-components-$id" rev-parse HEAD)" = "$base"
```

기존 브랜치나 worktree를 덮어쓰지 않는다. 기존 사용자 변경을 보존하고, 다른 프로젝트 및 글로벌 설정을 수정하지 않는다. 사용자 승인 없이 원격에 push하거나 기본 브랜치에 병합하지 않는다.

## Component 담당자

1. 한 작업은 `components/<category>/<id>/` 안에서만 변경한다. [템플릿](templates/component/)을 복사하고 자리표시자를 실제 구현, 테스트, 실행 예제, README와 Metadata로 교체한다.
2. 공개 타입, 기본값, 오류, 부작용과 수명을 먼저 정한다. 검증된 라이브러리를 우선한다. 인증의 보안 핵심을 자체 구현하지 않는다. 호스트의 업무 규칙, 전역 설정 변경, 인접 소스 import와 절대 경로 의존을 피한다.
3. [버전 규칙](docs/development/COMPONENT_SPEC.md)에 따라 패키지와 명세를 일치시킨다. 테스트 전용 의존성은 해당 항목 안에 둔다. 공통 계약 변경이 필요하면 영향, 이유와 제안을 통합 담당자에게 전달하고 합의 전까지 공통 파일을 변경하지 않는다.
4. [개별 검증](docs/development/VALIDATION.md)을 실행한다. 정상·실패·경계·보안 동작, 예제와 지원하는 모든 통합 방식을 검증한다. Registry에 넣을 행은 `validate_registry.py --component <id>` 출력으로 준비한다.
5. 인계할 때 기준 커밋, 작업 커밋, 제안 행, 직접 의존성, API·호환성 변경, 검증 환경·명령·결과와 미실행 항목을 함께 전달한다. 중앙 Registry, 공통 스키마, 공통 잠금 파일은 통합 담당자가 관리한다.

## 통합 담당자

- 공통 기준과 작업별 변경 경계를 확인한다. 공통 계약 변경은 별도로 합의하고 관련 작업자가 적용할 수 있도록 기록한다.
- 필수 의존 항목부터 통합한다. ID와 배포 이름 충돌, 역의존 영향, 함께 설치 가능한 버전을 검토한다. 검증한 항목의 행만 ID 순으로 `registry.yaml`에 반영한다.
- 공통 잠금 파일과 필요 시 공통 스키마·템플릿·문서를 갱신한다. [전체 검증](docs/development/VALIDATION.md)과 준비된 조합 예제를 실행한다. 미지원·미실행·실패를 구분하고 완료로 표시하지 않는다.
- 배포 기준 커밋을 확정한 뒤 해당 버전의 이력, 산출물과 검증 조건을 보존한다. 알려진 한계와 미해결 사항은 해당 기준 문서에 남긴다.

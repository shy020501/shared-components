# Shared Components 개발 규칙

이 문서는 저장소를 개발하는 Agent용이다. [작업 유형](README.md#작업-유형)을 확인하고 해당 Task 또는 Mission의 요구사항과 수용 기준을 우선 파악한다. 작업의 규모와 의존 관계에 따라 대상 Component 수와 단일·다중 Agent 참여 방식을 정한다.

## 문서 관리

- `docs/development/`에는 지속적으로 적용할 [아키텍처](docs/development/ARCHITECTURE.md), [Component 명세](docs/development/COMPONENT_SPEC.md), [검증 기준](docs/development/VALIDATION.md)을 둔다. 공통 규격 변경은 개별 구현과 구분해 Foundation Enhancement로 검토한다.
- `docs/usage/`에는 외부 프로젝트와 Consumer Agent가 개발용 문서 없이 따를 수 있는 [통합 가이드](docs/usage/INTEGRATION_GUIDE.md)를 둔다.
- 구현한 기능의 공개 계약, Metadata, 사용법, 예제, 테스트와 배포 이력은 각 `components/<category>/<id>/`에서 관리한다. 같은 내용을 다른 문서에 반복하는 대신 원본을 연결한다.
- 신규 개발과 개선의 요구사항, 개발 명세, 수용 기준은 해당 Task 또는 Mission에서 관리한다. 과거 계획은 필요할 때 Git 이력에서 후보를 검토하는 자료로만 사용한다. 중앙 개발 계획을 만들거나 갱신할 필요가 없다. 복잡한 작업에 임시 계획 문서가 꼭 필요하면 작업을 마칠 때 제거한다.
- 각 Component의 버전은 독립적으로 관리한다. Component를 추가하는 것만으로 Foundation 버전을 올릴 필요는 없다.

## 독립·병렬 작업

작업을 시작할 때 동기화한 `main`에서 기준 커밋을 정하고 전체 해시를 기록한다. 별도 기준이 지정된 경우 해당 커밋을 사용한다. 함께 통합할 병렬 작업은 통합 담당자가 한 번 확정한 동일한 해시에서 시작한다. `foundation-v1`은 Foundation 완료 시점을 보존한다. 작업마다 시작 커밋은 달라질 수 있다.

담당 ID별로 독립 브랜치와 Git worktree를 사용한다. 저장소 루트에서 `COMPONENT_ID`에 담당 ID를, `BASE_COMMIT`에 확정한 전체 해시를 지정한 뒤 실행한다.

```sh
id=${COMPONENT_ID:?}
base=${BASE_COMMIT:?}
git worktree add -b "feat/component-$id" "../shared-components-$id" "$base" || exit 1
test "$(git -C "../shared-components-$id" rev-parse HEAD)" = "$base"
```

기존 브랜치나 worktree를 덮어쓰지 않는다. 기존 사용자 변경을 보존하고, 다른 프로젝트 및 글로벌 설정을 수정하지 않는다. 사용자 승인 없이 원격에 push하거나 기본 브랜치에 병합하지 않는다.

## Component 담당자

1. 변경은 배정받은 Component 디렉터리 안에서 진행한다. 신규 항목은 [템플릿](templates/component/)을 복사하고 자리표시자를 실제 구현, 테스트, 실행 예제, README와 Metadata로 교체한다. 개선 작업은 기존 공개 계약과 배포 이력을 먼저 확인한다.
2. 실제 사용 제약을 바탕으로 [조합과 의존 방향](docs/development/ARCHITECTURE.md#조합과-의존-방향), [운영 정책과 자원 수명](docs/development/ARCHITECTURE.md#운영-정책과-자원-수명), [UI와 호스트의 역할](docs/development/ARCHITECTURE.md#ui와-호스트의-역할)을 검토하고 [공개 계약](docs/development/COMPONENT_SPEC.md#공개-계약과-사용-예)을 먼저 정한다. 검증된 라이브러리를 우선한다. 인증의 보안 핵심을 자체 구현하지 않는다. 호스트의 업무 규칙, 전역 설정 변경과 절대 경로 의존을 피한다.
3. 개별 Component의 공개 계약이나 지원 환경을 변경해 하위 호환성이 깨질 수 있다면 적용 전에 구체적인 영향과 대안을 통합 담당자에게 제시한다. 기본 설치만으로 가능했던 작업에 추가 설치가 필요한 경우도 포함한다. 합의할 때까지 해당 변경을 보류한다. 공통 계약 변경이 필요하면 영향, 이유와 제안을 통합 담당자에게 전달하고 합의 전까지 공통 파일을 변경하지 않는다.
4. [버전 규칙](docs/development/COMPONENT_SPEC.md#식별과-버전)에 따라 패키지와 명세를 일치시킨다. 테스트 전용 의존성은 해당 항목 안에 둔다.
5. [개별 검증](docs/development/VALIDATION.md#component-담당자)을 실행한다. 정상·실패·경계·보안 동작, 예제와 지원하는 모든 통합 방식을 검증한다. 신규 등록 행은 `validate_registry.py --component <id>` 출력으로 준비한다. 기존 등록 행에 영향을 주는 변경은 통합 담당자에게 변경안을 전달한다.
6. 인계할 때 기준 커밋, 작업 커밋, 제안 행, 직접 의존성, API·호환성 변경, 검증 환경·명령·결과와 미실행 항목을 함께 전달한다. 중앙 Registry, 공통 스키마, 공통 잠금 파일은 통합 담당자가 관리한다.

## 검토자

[설계 검토](docs/development/VALIDATION.md#설계-검토)에 따라 기존 계약과 실제 소비자 동작을 대조하고 [담당자의 사전 합의](#component-담당자)가 필요한 변경은 합의 내용과 일치하는지 확인한다.

## 통합 담당자

- 단일 Agent가 개발과 통합을 모두 맡을 때도 개별 검증과 통합 검증을 구분한다.
- 공통 기준과 작업별 변경 경계를 확인한다. 공통 계약 변경은 별도로 합의하고 관련 작업자가 적용할 수 있도록 기록한다.
- 필수 의존 항목부터 통합한다. ID와 배포 이름 충돌, 역의존 영향, 함께 설치 가능한 버전을 검토한다. 검증한 항목의 행만 ID 순으로 `registry.yaml`에 반영한다.
- 공통 잠금 파일과 필요 시 공통 스키마·템플릿·문서를 갱신한다. [전체 검증](docs/development/VALIDATION.md)과 준비된 조합 예제를 실행한다. 미지원·미실행·실패를 구분하고 완료로 표시하지 않는다.
- 배포 기준 커밋을 확정한 뒤 해당 버전의 이력, 산출물과 검증 조건을 보존한다. 알려진 한계와 미해결 사항은 해당 기준 문서에 남긴다.

# Shared Components 개발 지침

## 개발 목적

다양한 Consumer 프로젝트에서 AI Agent가 필요한 기능을 독립적으로 탐색하고 재사용할 수 있는 범용 Component 라이브러리를 구축한다. 특정 프로젝트의 요구사항이나 기술 스택에 불필요하게 종속되지 않도록 한다.

## 공통 설계 원칙

- **독립성:** 각 Component는 독립적으로 설치, 사용, 검증 및 버전 관리할 수 있어야 한다. 다른 Shared Component에 직접 의존하지 않는다.
- **디자인 자유도:** Frontend는 기능과 UI 표현을 적절히 분리하고, Consumer가 핵심 로직을 수정하지 않고도 디자인과 UI 구조를 변경할 수 있도록 한다.
- **운영 자유도:** Core 및 Service는 프로젝트별 운영 정책, 외부 의존성, 구현체 선택과 리소스 수명 관리를 불필요하게 강제하지 않는다.
- **단순성:** 합리적인 기본값을 제공하고, 검증된 라이브러리를 우선 활용한다. 구체적인 필요가 없는 추상화, 의존성 및 기능 확장을 지양한다.
- **안정성:** 커스터마이징과 확장성을 위해 보안, 데이터 무결성, 접근성 및 핵심 동작 계약을 희생하지 않는다.
- **이식성:** Package와 Source Copy 방식을 모두 지원하며, 특정 실행 환경이나 절대 경로에 불필요하게 의존하지 않는다.
- **Progressive Disclosure:** Agent가 필요한 정보만 단계적으로 탐색할 수 있도록 코드와 문서를 구성한다.

## 공통 작업 규칙

- 현재 Task 또는 Mission의 요구사항, 담당 범위 및 수용 기준을 우선 확인한다.
- 기존 공개 계약과 지원 환경을 유지한다. 하위 호환성을 깨는 변경이나 공통 계약 변경은 적용 전에 합의한다.
- 담당 범위 밖의 파일과 기존 사용자 변경을 보존한다. 다른 프로젝트 및 글로벌 설정을 수정하지 않는다.
- 사용자 승인 없이 원격에 Push하거나 기본 브랜치에 병합하지 않는다.
- 변경 사항에 해당하는 검증을 수행하고, 실패·미실행·미지원 항목을 명확하게 구분한다.
- 문서는 실제 구현과 일치하도록 유지하고, 동일한 내용을 여러 문서에 중복하지 않는다.

## 참조 문서

작업에 필요한 문서만 선택적으로 확인한다.

| 문서 | 참조 목적 |
|---|---|
| [README](README.md) | 저장소 구조 및 작업 유형 |
| [Architecture](docs/development/ARCHITECTURE.md) | 설계 원칙 및 Component 간 관계 |
| [Component Specification](docs/development/COMPONENT_SPEC.md) | Component 구조, 공개 계약, Metadata 및 버전 관리 |
| [Validation](docs/development/VALIDATION.md) | 개발, 검토 및 통합 검증 절차 |
| [Integration Guide](docs/usage/INTEGRATION_GUIDE.md) | Consumer 프로젝트의 Component 사용 방법 |
| [Component Templates](templates/component/) | 신규 Component 개발 |

Git 관리, 다중 Agent 협업 및 문서 관리에는 해당 작업에 적용되는 Skill과 개발 지침을 따른다.
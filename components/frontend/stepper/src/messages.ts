export interface StepperMessages {
  region: string;
  progress: string;
  back: string;
  next: string;
  finish: string;
  completed: string;
  passed: string;
  pending: string;
  finished: string;
  empty: string;
  validationError: string;
  completionError: string;
}

const defaults: StepperMessages = {
  region: "단계 진행",
  progress: "진행률",
  back: "이전",
  next: "다음",
  finish: "완료",
  completed: "완료",
  passed: "단계 통과",
  pending: "검증 중",
  finished: "완료 통지됨",
  empty: "단계가 없습니다",
  validationError: "입력 내용을 확인한 뒤 다시 시도하세요.",
  completionError: "완료 처리 중 오류가 발생했습니다.",
};

export function resolveMessages(input?: Partial<StepperMessages>): StepperMessages {
  if (input === undefined) return defaults;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Invalid Stepper messages");
  }
  const messages = { ...defaults };
  for (const key of Object.keys(defaults) as (keyof StepperMessages)[]) {
    const value = input[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || !value.trim()) {
      throw new TypeError("Stepper messages must be non-empty strings");
    }
    messages[key] = value;
  }
  return messages;
}

export const defaults = {
  zoomIn: "확대",
  zoomOut: "축소",
  zoom: "배율",
  scroll: "스크롤",
  download: "다운로드",
  loading: "불러오는 중…",
  ready: "미리보기 준비 완료",
  pdfSent: "PDF 뷰어에 전달했습니다.",
  pdfHelp: "문서가 보이지 않으면 원본을 PDF 리더에서 열거나 다른 파일을 선택하세요.",
  pdfUnavailable: "이 브라우저에서 PDF를 표시할 수 없습니다. PDF 리더에서 열거나 다른 파일을 선택하세요.",
  blocked: "미리보기가 허용되지 않았습니다. 파일을 다시 선택하세요.",
  unsupported: "이 형식의 미리보기를 지원하지 않습니다. 파일을 다시 선택하세요.",
  error: "파일을 불러오지 못했습니다. 파일을 다시 선택하세요.",
};

export type Labels = Partial<typeof defaults>;

export function validateLabels(labels?: Labels) {
  if (labels === undefined) return;
  if (!labels || typeof labels !== "object" || Array.isArray(labels)) throw TypeError("Invalid labels");
  for (const key of Object.keys(defaults) as (keyof Labels)[]) {
    const value = labels[key];
    if (value !== undefined && (typeof value !== "string" || !value.trim())) {
      throw TypeError("Invalid label: " + key);
    }
  }
}

// Translations inherit the host language. Mark only the untranslated Korean text.
export function label(labels: Labels | undefined, key: keyof Labels) {
  const value = labels?.[key];
  return { text: value ?? defaults[key], lang: value === undefined ? "ko" : undefined };
}

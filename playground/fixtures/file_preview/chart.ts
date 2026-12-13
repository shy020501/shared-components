// 직접 작성하고 확인한 한 페이지 도형 문서. 외부 입력·링크·스크립트가 없다.
export function colorProof() {
  const drawing = [
    '0.07 0.22 0.33 rg 30 188 360 24 re f',
    '1 0.45 0.29 rg 30 40 112 132 re f',
    '0.34 0.72 0.68 rg 154 40 112 132 re f',
    '0.96 0.87 0.78 rg 278 40 112 132 re f',
  ].join('\n') + '\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /MediaBox [0 0 420 240] /Resources << >> /Contents 4 0 R /Parent 2 0 R >>',
    '<< /Length ' + drawing.length + ' >>\nstream\n' + drawing + 'endstream',
  ]
  let content = '%PDF-1.4\n'
  let index = 'xref\n0 5\n0000000000 65535 f \n'
  for (const [i, obj] of objects.entries()) {
    index += String(content.length).padStart(10, '0') + ' 00000 n \n'
    content += (i + 1) + ' 0 obj\n' + obj + '\nendobj\n'
  }
  const end = 'trailer\n<< /Root 1 0 R /Size 5 >>\nstartxref\n' + content.length + '\n%%EOF\n'
  return new Blob([content, index, end], { type: 'application/pdf' })
}

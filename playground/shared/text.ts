const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

// 결합 이모지와 분해형 한글을 유지하고 한도를 지나면 순회를 멈춘다.
export function limitText(value: string, max: number): string {
  if (value.length <= max) return value
  let count = 0
  for (const { index } of graphemes.segment(value)) {
    if (count === max) return value.slice(0, index)
    count++
  }
  return value
}

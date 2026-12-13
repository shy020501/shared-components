// 검증한 한 페이지의 상단 띠와 왼쪽부터 세 색면을 8비트 RGB로 표기합니다.
export function ColorKey() {
  const colors = [
    ['남색', '#123854'], ['산호색', '#FF734A'],
    ['청록색', '#57B8AD'], ['모래색', '#F5DEC7'],
  ]
  return <details className="coast-key">
    <summary>색상값 보기</summary>
    <ul>
      {colors.map(([name, hex]) => <li key={hex}>
        <span style={{ backgroundColor: hex }} />
        {name} <code>{hex}</code>
      </li>)}
    </ul>
  </details>
}

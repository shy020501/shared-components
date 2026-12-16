// 8 kHz, 8비트 모노 PCM. 세 음을 부드럽게 감쇠시킨다.
export function chime() {
  const rate = 8000
  const notes = [392, 494, 587]
  const size = rate * notes.length
  const bytes = new Uint8Array(44 + size)
  const header = new DataView(bytes.buffer)
  const text = (at: number, s: string) => bytes.set(new TextEncoder().encode(s), at)
  text(0, 'RIFF')
  header.setUint32(4, 36 + size, true)
  text(8, 'WAVEfmt ')
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true)
  header.setUint16(22, 1, true)
  header.setUint32(24, rate, true)
  header.setUint32(28, rate, true)
  header.setUint16(32, 1, true)
  header.setUint16(34, 8, true)
  text(36, 'data')
  header.setUint32(40, size, true)
  for (let i = 0; i < size; i++) {
    const time = (i % rate) / rate
    const wave = Math.sin(2 * Math.PI * notes[Math.floor(i / rate)] * time)
    bytes[44 + i] = Math.round(128 + 32 * wave * Math.exp(-4 * time))
  }
  return new Blob([bytes], { type: 'audio/wav' })
}

// Three small, local fixtures. The browser never fetches a user-supplied URL.
function cover() {
  const canvas = document.createElement("canvas");
  canvas.width = 300;
  canvas.height = 156;
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "#ffdbac";
  pen.fillRect(0, 0, 300, 156);
  pen.fillStyle = "#ed6845";
  pen.beginPath();
  pen.arc(202, 71, 42, 0, Math.PI * 2);
  pen.fill();
  for (const [index, color] of ["#30958a", "#15666a", "#123944"].entries()) {
    pen.fillStyle = color;
    const y = 82 + index * 23;
    pen.beginPath();
    pen.moveTo(0, y);
    pen.bezierCurveTo(90, y - 60, 180, y + 66, 300, y - index * 12);
    pen.lineTo(300, 156);
    pen.lineTo(0, 156);
    pen.fill();
  }
  const bytes = atob(canvas.toDataURL().split(",")[1]);
  return new Blob([Uint8Array.from(bytes, c => c.charCodeAt(0))], { type: "image/png" });
}

function sound() {
  // Three seconds of mono 8-bit PCM at 8 kHz.
  const data = new Uint8Array(44 + 24000);
  data.set(new TextEncoder().encode("RIFF    WAVEfmt "));
  data.set([16,0,0,0, 1,0, 1,0, 64,31,0,0, 64,31,0,0, 1,0, 8,0], 16);
  data.set(new TextEncoder().encode("data"), 36);
  const view = new DataView(data.buffer);
  view.setUint32(4, data.length - 8, true);
  view.setUint32(40, data.length - 44, true);
  for (let i = 0; i < 24000; i++) {
    const hz = [330, 440, 660][Math.floor(i / 8000)];
    data[44 + i] = 128 + 20 * Math.sin(i * hz * Math.PI / 4000) * (1 - i % 8000 / 8000);
  }
  return new Blob([data], { type: "audio/wav" });
}

export function samples() {
  return new Map([
    ["cover", cover()], ["sound", sound()], ["memo", new Blob(["초안"], { type: "text/plain" })],
  ]);
}

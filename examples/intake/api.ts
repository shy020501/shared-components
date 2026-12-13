import type { UploadContext } from "@shared-components/file-upload";

export type Room = { id: string; name: string };
export type Period = { start: string; end: string };
export type Booking = { room: string; period: Period; equipment: boolean };
export type Receipt = { bytes: number; sha256: string; attempt: number };
export type RequestData = Booking & { details: string | null; attachment: Receipt };

// Only the local fixture speaks this protocol. Never forward the file name.
async function post(path: string, signal: AbortSignal, data: object, attempt?: number) {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 10_000);
  try {
    const response = await fetch(path, {
      method: "POST", mode: "same-origin", credentials: "omit", redirect: "error",
      signal: AbortSignal.any([signal, timeout.signal]),
      headers: {
        "X-Intake": "fixture",
        "Content-Type": data instanceof File ? data.type : "application/json",
        ...(attempt === undefined ? {} : { "X-Attempt": String(attempt) }),
      },
      body: data instanceof File ? data : JSON.stringify(data),
    });
    if (!response.ok) throw Error("Request rejected");
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function search(query: string, signal: AbortSignal): Promise<Room[]> {
  return post("/rooms", signal, { query });
}

export async function available(booking: Booking, signal: AbortSignal) {
  return (await post("/available", signal, booking)).available === true;
}

export async function upload(file: File, { signal, attempt }: UploadContext): Promise<Receipt> {
  const result = await post("/receive", signal, file, attempt);
  if (result.bytes !== file.size || result.attempt !== attempt ||
      typeof result.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(result.sha256)) {
    throw Error("Invalid receipt");
  }
  return { bytes: file.size, sha256: result.sha256, attempt };
}

export async function submit(data: RequestData, signal: AbortSignal) {
  if ((await post("/submit", signal, data)).accepted !== true) throw Error("Not accepted");
}

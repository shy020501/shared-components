import type { UploadItem, UploadOptions } from "./types";

const acceptToken = /^(?:\.[^,\s/\\]+|[\w!#$%&'+.^`|~-]+\/(?:[\w!#$%&'+.^`|~-]+|\*))$/;

export function policy<R>(options: UploadOptions<R>) {
  const { multiple = false, maxFiles = 10, concurrency = 2, maxBytes, accept } = options;
  if (typeof multiple !== "boolean") throw new TypeError("multiple");
  for (const [name, value] of Object.entries({ maxFiles, concurrency })) {
    if (!Number.isSafeInteger(value) || value < 1) throw new RangeError(name);
  }
  if (maxBytes !== undefined && (!Number.isSafeInteger(maxBytes) || maxBytes < 0)) {
    throw new RangeError("maxBytes");
  }
  if (typeof options.upload !== "function") throw new TypeError("upload");
  for (const key of ["validate", "isDuplicate", "onReject", "onResult"] as const) {
    if (options[key] !== undefined && typeof options[key] !== "function") throw new TypeError(key);
  }
  if (accept !== undefined && typeof accept !== "string") throw new TypeError("accept");
  const tokens = accept?.split(",").map(value => value.trim().toLowerCase());
  if (tokens?.some(value => !acceptToken.test(value))) throw new TypeError("accept");
  return { ...options, multiple, maxFiles, concurrency, tokens };
}

function builtin(code: string) {
  return { code, source: "builtin" } as const;
}

export function sameMetadata(a: File, b: File) {
  return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
}

export function rejection<R>(
  file: File,
  items: UploadItem<R>[],
  options: ReturnType<typeof policy<R>>,
) {
  const { tokens, maxBytes, isDuplicate, validate } = options;
  if (maxBytes !== undefined && file.size > maxBytes) return builtin("size");
  if (tokens && !tokens.some(token => {
    if (token.startsWith(".")) return file.name.toLowerCase().endsWith(token);
    const type = file.type.toLowerCase();
    return token.endsWith("/*") ? type.startsWith(token.slice(0, -1)) : type === token;
  })) return builtin("type");
  try {
    for (const { file: existing } of items) {
      const match = isDuplicate
        ? isDuplicate(file, existing)
        : sameMetadata(file, existing);
      if (typeof match !== "boolean") return builtin("validation");
      if (match) return builtin("duplicate");
    }
    if (!validate) return null;
    const code = validate(file);
    if (code === null) return null;
    return { code: typeof code === "string" ? code : "validation", source: "host" } as const;
  } catch {
    return builtin("validation");
  }
}

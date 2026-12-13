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

export function rejection<R>(
  file: File,
  items: UploadItem<R>[],
  options: ReturnType<typeof policy<R>>,
): string | null {
  const { tokens, maxBytes, isDuplicate, validate } = options;
  if (maxBytes !== undefined && file.size > maxBytes) return "size";
  if (tokens && !tokens.some(token => {
    if (token.startsWith(".")) return file.name.toLowerCase().endsWith(token);
    const type = file.type.toLowerCase();
    return token.endsWith("/*") ? type.startsWith(token.slice(0, -1)) : type === token;
  })) return "type";
  try {
    for (const { file: existing } of items) {
      const match = isDuplicate
        ? isDuplicate(file, existing)
        : file.name === existing.name && file.size === existing.size &&
          file.lastModified === existing.lastModified;
      if (typeof match !== "boolean") return "validation";
      if (match) return "duplicate";
    }
    if (!validate) return null;
    const code = validate(file);
    return code === null || (typeof code === "string" && code.trim()) ? code : "validation";
  } catch {
    return "validation";
  }
}

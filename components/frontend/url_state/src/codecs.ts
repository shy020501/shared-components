export interface Codec<T> {
  parse(values: readonly string[]): T;
  serialize(value: T): string[];
  validate?(value: T): boolean;
}

function invalid(): never {
  throw new TypeError("Invalid query value");
}

// URLSearchParams silently replaces isolated UTF-16 surrogates.
export function text(value: unknown): value is string {
  return typeof value === "string" && !/[\uD800-\uDFFF]/u.test(value);
}

function strings(values: unknown): values is string[] {
  return Array.isArray(values) && Array.from(values).every(text);
}

function scalar<T>(parse: (raw: string) => T, valid: (value: T) => boolean): Codec<T> {
  return {
    parse(values) {
      if (values.length !== 1 || !text(values[0])) return invalid();
      const value = parse(values[0]);
      return valid(value) ? value : invalid();
    },
    serialize: value => valid(value) ? [String(value)] : invalid(),
    validate: valid,
  };
}

export const stringCodec = scalar<string>(raw => raw, text);
export const booleanCodec = scalar<boolean>(
  raw => raw === "true" ? true : raw === "false" ? false : invalid(),
  value => typeof value === "boolean",
);
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
export const numberCodec = scalar<number>(
  raw => decimal.test(raw) ? Number(raw) : invalid(),
  Number.isFinite,
);
export const stringArrayCodec: Codec<string[]> = {
  parse: values => strings(values) ? [...values] : invalid(),
  serialize: value => strings(value) ? [...value] : invalid(),
  validate: strings,
};

export function checkConfig<T>(key: string, codec: Codec<T>, fallback: T) {
  if (!text(key) || !key.trim() || typeof codec?.parse !== "function" ||
      typeof codec.serialize !== "function" ||
      (codec.validate !== undefined && typeof codec.validate !== "function")) {
    throw new TypeError("Invalid query key or codec");
  }
  const scalar = codec === numberCodec || codec === stringCodec || codec === booleanCodec;
  if ((scalar && !valid(codec, fallback)) ||
      (codec === stringArrayCodec && (!strings(fallback) || fallback.length !== 0))) {
    throw new TypeError("Invalid query fallback");
  }
}

function valid<T>(codec: Codec<T>, value: T) {
  return codec.validate === undefined || codec.validate(value) === true;
}

export function decode<T>(codec: Codec<T>, values: string[], fallback: T): T {
  if (!values.length) return fallback;
  try {
    const value = codec.parse(values);
    return valid(codec, value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function equal(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

// Compare encoded values so object codecs need no identity or deep equality rule.
export function encode<T>(codec: Codec<T>, value: T, fallback: T): string[] {
  if (!valid(codec, value)) return invalid();
  const values = codec.serialize(value);
  const defaults = codec.serialize(fallback);
  if (!strings(values) || !strings(defaults)) return invalid();
  if (equal(values, defaults)) {
    // A broken scalar serializer must not silently reset a different value.
    if (value !== fallback && (value === null || typeof value !== "object")) return invalid();
    return [];
  }
  if (!values.length) return invalid();
  const restored = codec.parse(values);
  if (!valid(codec, restored)) return invalid();
  const roundTrip = codec.serialize(restored);
  return strings(roundTrip) && equal(values, roundTrip) ? values : invalid();
}

export function unchanged<T>(codec: Codec<T>, current: string[], next: string[]) {
  if (equal(current, next)) return true;
  // Reset must remove even an explicitly encoded default or an invalid key.
  if (!current.length || !next.length) return false;
  try {
    const value = codec.parse(current);
    return valid(codec, value) && equal(codec.serialize(value), next);
  } catch {
    return false;
  }
}

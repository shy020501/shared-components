import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  useForm,
  type Control,
  type DefaultValues,
  type FieldErrors,
  type FieldPath,
  type FieldValues,
  type RegisterOptions,
  type UseFormRegisterReturn,
} from "react-hook-form";
import "./form.css";

type Description = {
  "aria-invalid"?: true;
  "aria-describedby"?: string;
};

export type FormFields<T extends FieldValues> = {
  register: <K extends FieldPath<T>>(
    name: K,
    options?: RegisterOptions<T, K>,
  ) => UseFormRegisterReturn<K> & Description;
  control: Control<T>;
  describe: (name: FieldPath<T>, helpId?: string) => Description;
  errors: FieldErrors<T>;
  isSubmitting: boolean;
  submitError: string | undefined;
  reset: () => void;
};

export type FormProps<T extends FieldValues> = {
  defaultValues: T;
  onSubmit: (values: T) => void | Promise<void>;
  children: (fields: FormFields<T>) => ReactNode;
  className?: string;
};

// RHF stores field metadata at _f and cannot register prototype paths.
const internalKeys = new Set(["_f", "__proto__", "constructor", "prototype"]);

function isUnsupportedPath(name: string) {
  // RHF also splits on quotes and brackets, dropping empty segments. Accept
  // only dot paths so registration, error IDs and submitted names agree.
  return /[\[\]'"]/.test(name) ||
    name.split(".").some((part) => !part || internalKeys.has(part));
}

// Controller can supply values without going through register or describe.
function hasUnsupportedKey(value: unknown, seen = new WeakSet<object>()): boolean {
  if (!value || typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  return Object.entries(value).some(([key, child]) =>
    isUnsupportedPath(key) || hasUnsupportedKey(child, seen)
  );
}

// Stop at each FieldError. Its ref may point into a cyclic DOM tree.
function collectErrors(errors: object, messages: Map<string, string>, prefix = "") {
  for (const [key, error] of Object.entries(errors)) {
    if (!error || typeof error !== "object") continue;
    const name = prefix + key;
    if (typeof error.type === "string") {
      messages.set(name, error.message || "입력값을 확인해 주세요.");
    } else {
      collectErrors(error, messages, name + ".");
    }
  }
}

export function Form<T extends FieldValues>({
  defaultValues,
  onSubmit,
  children,
  className,
}: FormProps<T>) {
  const [initial] = useState(() => defaultValues);
  const [submitError, setSubmitError] = useState<string>();
  const {
    register,
    handleSubmit,
    getValues,
    control,
    reset,
    formState: { errors, isSubmitting, submitCount },
  } = useForm<T>({
    defaultValues: initial as DefaultValues<T>,
    shouldFocusError: false,
    reValidateMode: "onSubmit",
  });
  const fields = useRef<HTMLFieldSetElement>(null);
  const busy = useRef(false);
  const focusInvalid = useRef(false);
  const id = useId();
  const messages = new Map<string, string>();
  collectErrors(errors, messages);

  function errorId(name: string) {
    return id + "-" + encodeURIComponent(name);
  }

  function describe(name: FieldPath<T>, helpId?: string): Description {
    if (isUnsupportedPath(name)) throw new TypeError("지원하지 않는 필드 경로입니다.");
    if (!messages.has(name)) return helpId ? { "aria-describedby": helpId } : {};
    return {
      "aria-invalid": true,
      "aria-describedby": helpId ? helpId + " " + errorId(name) : errorId(name),
    };
  }

  // Wait until controls are enabled and this submission's descriptions exist.
  useLayoutEffect(() => {
    if (!focusInvalid.current || !fields.current) return;
    focusInvalid.current = false;
    const errorIds = new Set(Array.from(messages.keys(), errorId));
    const inputs = fields.current.querySelectorAll<HTMLElement>("[aria-describedby]");
    for (const input of inputs) {
      const ids = input.getAttribute("aria-describedby")!.split(/\s+/);
      if (!ids.some((token) => errorIds.has(token))) continue;
      input.focus();
      if (input.ownerDocument.activeElement === input) break;
    }
  }, [submitCount]);

  // React Hook Form clears the root error tree before deciding whether to submit.
  function rejectUnsupportedKeys(...sources: T[]) {
    if (sources.some((values) => Object.hasOwn(values, "root"))) {
      setSubmitError("root는 예약된 필드 이름입니다. 다른 이름을 사용해 주세요.");
      return true;
    }
    // Prototype paths may have been discarded before getValues can see them.
    const inputs = fields.current?.elements ?? [];
    const unsupportedName = Array.from(inputs).some((input) => {
      const name = input.getAttribute("name");
      return name !== null && isUnsupportedPath(name);
    });
    if (unsupportedName || sources.some((values) => hasUnsupportedKey(values))) {
      setSubmitError("지원하지 않는 필드 경로입니다. 다른 이름을 사용해 주세요.");
      return true;
    }
    return false;
  }

  async function submit() {
    // Two submit events can arrive before React renders isSubmitting.
    if (busy.current) return;
    busy.current = true;
    setSubmitError(undefined);
    try {
      if (rejectUnsupportedKeys(initial, getValues())) return;
      await handleSubmit(
        (values) => {
          if (fields.current && !rejectUnsupportedKeys(values)) return onSubmit(values);
        },
        () => { focusInvalid.current = true; },
      )();
    } catch {
      if (fields.current) setSubmitError("제출하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      busy.current = false;
    }
  }

  function restore() {
    if (busy.current) return;
    setSubmitError(undefined);
    reset(initial);
  }

  return (
    <form
      className={className ? "sc-form " + className : "sc-form"}
      noValidate
      aria-busy={isSubmitting}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onReset={(event) => {
        event.preventDefault();
        restore();
      }}
    >
      <fieldset ref={fields} className="sc-form__fields" disabled={isSubmitting}>
        {children({
          register: (name, options) => ({ ...describe(name), ...register(name, options) }),
          control,
          describe,
          errors,
          isSubmitting,
          submitError,
          reset: restore,
        })}
      </fieldset>
      {(messages.size > 0 || submitError) && (
        <div className="sc-form__errors" role="alert">
          {Array.from(messages, ([name, message]) => (
            <p key={name} id={errorId(name)}>{message}</p>
          ))}
          {submitError && <p>{submitError}</p>}
        </div>
      )}
    </form>
  );
}

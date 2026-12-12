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
  describe: (name: FieldPath<T>) => Description;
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
  const id = useId();
  const messages = new Map<string, string>();
  collectErrors(errors, messages);

  function errorId(name: string) {
    return id + "-" + encodeURIComponent(name);
  }

  function describe(name: FieldPath<T>): Description {
    return messages.has(name)
      ? { "aria-invalid": true, "aria-describedby": errorId(name) }
      : {};
  }

  // Focus after the disabled fieldset has reopened and descriptions exist.
  useLayoutEffect(() => {
    if (!submitCount || !fields.current) return;
    const inputs = fields.current.querySelectorAll<HTMLElement>('[aria-invalid="true"]');
    for (const input of inputs) {
      input.focus();
      if (input.ownerDocument.activeElement === input) break;
    }
  }, [submitCount]);

  async function submit() {
    // Two submit events can arrive before React renders isSubmitting.
    if (busy.current) return;
    busy.current = true;
    setSubmitError(undefined);
    try {
      await handleSubmit((values) => {
        if (fields.current) return onSubmit(values);
      })();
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
          register: (name, options) => ({ ...register(name, options), ...describe(name) }),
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

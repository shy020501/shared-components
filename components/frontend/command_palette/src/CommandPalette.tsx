import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { matches, results, validate, type CommandPaletteProps } from "./commands";
import "./palette.css";

export function CommandPalette(props: CommandPaletteProps) {
  validate(props);
  const { shortcut, className } = props;
  const trigger = useRef<HTMLButtonElement>(null);
  const [opener, setOpener] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (shortcut === false || opener) return;
    const listen = (event: globalThis.KeyboardEvent) => {
      if (!matches(event, shortcut) || document.querySelector("dialog:modal")) return;
      event.preventDefault();
      const focused = document.activeElement;
      setOpener(focused instanceof HTMLElement && focused !== document.body ? focused : trigger.current);
    };
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  }, [shortcut, opener]);

  return (
    <div className={className}>
      <button type="button" className="sc-cp-button" ref={trigger} aria-haspopup="dialog"
        onKeyDown={event => {
          if (event.repeat && event.key === "Enter") event.preventDefault();
        }}
        onClick={event => setOpener(event.currentTarget)}>
        명령 열기
      </button>
      {opener && <PaletteDialog {...props} opener={opener} close={() => setOpener(null)} />}
    </div>
  );
}

type Attempt = { id: string; revision: string | number; controller: AbortController };

function PaletteDialog({
  commands, search, renderCommand, renderGroup, opener, close,
}: CommandPaletteProps & { opener: HTMLElement; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const composing = useRef(false);
  const list = useId();
  const [query, setQuery] = useState("");
  const [selection, select] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<string>();
  const current = useRef<Attempt | null>(null);
  const { sections, enabled } = useMemo(
    () => results(commands, query, search), [commands, query, search],
  );
  const active = selection && enabled.includes(selection) ? selection : enabled[0];
  const optionId = (id: string) => list + "-" + id.replace(/[%\s]/g, encodeURIComponent);
  const activeOption = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    input.current!.focus();
    return () => {
      const attempt = current.current;
      current.current = null;
      modal.close();
      if (opener.isConnected) opener.focus();
      attempt?.controller.abort();
    };
  }, [opener]);

  useLayoutEffect(() => {
    const attempt = current.current;
    if (!attempt) return;
    const command = commands.find(item => item.id === attempt.id);
    if (!command || command.disabled || (command.revision ?? 0) !== attempt.revision) {
      current.current = null;
      setPending(undefined);
      attempt.controller.abort();
    }
  });

  useLayoutEffect(() => {
    if (selection !== active) select(active);
    activeOption.current?.scrollIntoView?.({ block: "nearest" });
  }, [active, selection, query, commands]);

  async function execute(id: string) {
    if (current.current || !dialog.current?.open) return;
    const command = commands.find(item => item.id === id);
    if (!command || command.disabled) return;

    const attempt = { id, revision: command.revision ?? 0, controller: new AbortController() };
    current.current = attempt;
    setPending(id);
    setFailed(false);
    try {
      await command.run(attempt.controller.signal);
    } catch {
      if (current.current !== attempt) return;
      current.current = null;
      setPending(undefined);
      setFailed(true);
      return;
    }
    if (current.current === attempt) {
      // Restore focus and the shortcut subscription in the same commit.
      current.current = null;
      flushSync(close);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.defaultPrevented || composing.current || event.nativeEvent.isComposing ||
        event.nativeEvent.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Tab") {
      event.preventDefault();
      (event.target === input.current ? closeButton : input).current?.focus();
    } else if (event.target === input.current) {
      if (event.key === "Enter") {
        event.preventDefault();
        if (!event.repeat && active) void execute(active);
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (!active) return;
        const step = event.key === "ArrowDown" ? 1 : -1;
        select(enabled[(enabled.indexOf(active) + step + enabled.length) % enabled.length]);
      }
    }
  }

  return (
    <dialog className="sc-cp" ref={dialog} aria-label="명령 팔레트" onKeyDown={onKeyDown}
      onClose={event => {
        if (!event.currentTarget.open) close();
      }}
      onCancel={event => {
        event.preventDefault();
        if (!composing.current) close();
      }}>
      <div className="sc-cp-bar">
        <input ref={input} role="combobox" aria-label="명령 검색" placeholder="명령 검색"
          aria-expanded="true" aria-controls={list} aria-autocomplete="list" autoComplete="off"
          aria-activedescendant={active ? optionId(active) : undefined}
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={() => { composing.current = false; }}
          value={query} onChange={event => {
            setQuery(event.currentTarget.value);
            select(undefined);
            setFailed(false);
          }} />
        <button className="sc-cp-button" type="button" ref={closeButton} onClick={close}>닫기</button>
      </div>
      <div id={list} role="listbox" aria-label="명령 목록" aria-busy={!!pending}>
        {sections.map(({ group, items }) => (
          <div key={items[0].id} role={group ? "group" : "presentation"} aria-label={group}>
            {group && <div className="sc-cp-heading" aria-hidden="true">
              {renderGroup ? renderGroup({ group, count: items.length }) : group}
            </div>}
            {items.map(command => {
              const selected = command.id === active;
              const disabled = command.disabled ?? false;
              return (
                <div key={command.id} role="option" aria-label={command.label}
                  ref={selected ? activeOption : null} id={optionId(command.id)}
                  aria-selected={selected} aria-disabled={disabled || !!pending}
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => {
                    if (disabled || pending) return;
                    select(command.id);
                    input.current?.focus();
                    void execute(command.id);
                  }}>
                  {renderCommand ? renderCommand({
                    command, active: selected, disabled, pending: pending === command.id,
                  }) : command.label}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div role="status">
        {pending ? "실행 중…" : !sections.length ? "검색 결과 없음" :
          !enabled.length ? "실행 가능한 명령 없음" : "↑ ↓ 이동 · Enter 실행 · Esc 닫기"}
      </div>
      {failed && <div role="alert">실행하지 못했습니다. 다시 시도하세요.</div>}
    </dialog>
  );
}

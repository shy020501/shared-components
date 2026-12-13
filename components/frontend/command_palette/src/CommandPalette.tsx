import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { matches, results, validate, type CommandPaletteProps } from "./commands";
import "./palette.css";

type Opener = Element & { focus(): void };

function focusedElement() {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return focused;
}

export function CommandPalette(props: CommandPaletteProps) {
  validate(props);
  const { shortcut, className } = props;
  const trigger = useRef<HTMLButtonElement>(null);
  const [opener, setOpener] = useState<Opener | null>(null);

  useLayoutEffect(() => {
    if (shortcut === false || opener) return;
    const listen = (event: globalThis.KeyboardEvent) => {
      if (!matches(event, shortcut) || document.querySelector("dialog:modal")) return;
      event.preventDefault();
      const focused = focusedElement();
      setOpener(focused && focused !== document.body && "focus" in focused &&
        typeof focused.focus === "function" ? focused as Opener : trigger.current);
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

type Execution = { id: string; revision: string | number };
type Attempt = Execution & { controller: AbortController };

function PaletteDialog({
  commands, search, renderCommand, renderGroup, opener, close,
}: CommandPaletteProps & { opener: Opener; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const composing = useRef(false);
  const visible = useRef(false);
  const list = useId();
  const [query, setQuery] = useState("");
  const [selection, select] = useState<string>();
  const [failed, setFailed] = useState<Execution>();
  const [pending, setPending] = useState<string>();
  const current = useRef<Attempt | null>(null);
  const { sections, enabled, searchFailed } = useMemo(
    () => results(commands, query, search), [commands, query, search],
  );
  const active = selection && enabled.includes(selection) ? selection : enabled[0];
  const optionId = (id: string) => list + "-" + id.replace(/[%\s]/g, encodeURIComponent);
  const activeOption = useRef<HTMLDivElement>(null);
  const latest = useRef({ commands, enabled });

  useLayoutEffect(() => {
    latest.current = { commands, enabled };
  }, [commands, enabled]);

  useLayoutEffect(() => {
    const modal = dialog.current!;
    // React can restore a hidden tree with its state but without the aborted request.
    setPending(current.current?.id);
    visible.current = true;
    modal.showModal();
    input.current!.focus();
    return () => {
      visible.current = false;
      composing.current = false;
      const attempt = current.current;
      current.current = null;
      modal.close();
      if (opener.isConnected && focusedElement() !== opener) opener.focus();
      attempt?.controller.abort();
    };
  }, [opener]);

  useLayoutEffect(() => {
    const attempt = current.current;
    const execution = attempt ?? failed;
    if (!execution) return;
    const command = commands.find(item => item.id === execution.id);
    if (!command || command.disabled || (command.revision ?? 0) !== execution.revision) {
      current.current = null;
      setFailed(undefined);
      setPending(undefined);
      attempt?.controller.abort();
    }
  });

  useLayoutEffect(() => {
    if (selection !== active) select(active);
    activeOption.current?.scrollIntoView?.({ block: "nearest" });
  }, [active, selection, query, commands]);

  async function execute(id: string) {
    if (current.current || !dialog.current?.open) return;
    // Focusing the input can synchronously commit a different command list.
    const target = commands.find(item => item.id === id);
    const command = latest.current.commands.find(item => item.id === id);
    if (!target || !command || command.disabled || !latest.current.enabled.includes(id) ||
        (target.revision ?? 0) !== (command.revision ?? 0)) return;

    const attempt = { id, revision: command.revision ?? 0, controller: new AbortController() };
    current.current = attempt;
    setPending(id);
    setFailed(undefined);
    try {
      await command.run(attempt.controller.signal);
    } catch {
      if (current.current !== attempt) return;
      current.current = null;
      setPending(undefined);
      setFailed({ id, revision: attempt.revision });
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
        setFailed(undefined);
        select(enabled[(enabled.indexOf(active) + step + enabled.length) % enabled.length]);
      }
    }
  }

  return (
    <dialog className="sc-cp" ref={dialog} aria-label="명령 팔레트" onKeyDown={onKeyDown}
      onClose={event => {
        if (visible.current && !event.currentTarget.open) close();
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
            setFailed(undefined);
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
        {pending ? "실행 중…" : searchFailed ? null : !sections.length ? "검색 결과 없음" :
          !enabled.length ? "실행 가능한 명령 없음" : "↑ ↓ 이동 · Enter 실행 · Esc 닫기"}
      </div>
      {searchFailed ? <div role="alert">검색하지 못했습니다. 검색어를 변경하세요.</div> :
        failed && <div role="alert">
          {failed.id === active ? "실행하지 못했습니다. 다시 시도하세요." : "이전 명령을 실행하지 못했습니다."}
        </div>}
    </dialog>
  );
}

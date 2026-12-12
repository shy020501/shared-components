import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import "./app-layout.css";

export type AppLayoutProps = {
  header?: ReactNode;
  sidebar?: ReactNode;
  navigation?: readonly { id: string; label: string; href: string }[];
  activeId?: string;
  onNavigate?: (id: string, href: string) => void;
  children?: ReactNode;
  className?: string;
};

function validateNavigation(items: NonNullable<AppLayoutProps["navigation"]>) {
  const ids = new Set<string>();
  for (const { id, label, href } of items) {
    if (!id.trim() || ids.has(id) || !label.trim() || !href.trim()) {
      throw new TypeError("AppLayout requires unique IDs and nonempty navigation fields");
    }
    ids.add(id);
    const url = URL.parse(href, document.baseURI);
    if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) {
      throw new TypeError("AppLayout requires HTTP(S) navigation targets");
    }
  }
}

function hasContent(slot: ReactNode) {
  return slot != null && typeof slot !== "boolean";
}

export function AppLayout(props: AppLayoutProps) {
  const { header, sidebar, navigation = [], children, className } = props;
  validateNavigation(navigation);
  const hasPanel = navigation.length > 0 || hasContent(sidebar);
  return (
    <div className={["sc-app-layout", className].filter(Boolean).join(" ")}>
      {hasContent(header) && <header>{header}</header>}
      {hasPanel && <Panel {...props} />}
      <main>{children}</main>
    </div>
  );
}

function Panel({ navigation = [], activeId, onNavigate, sidebar }: AppLayoutProps) {
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const pendingFocus = useRef<HTMLElement | null>(null);
  const [desktop] = useState(() => window.matchMedia?.("(min-width: 48rem)"));
  const [wide, setWide] = useState(desktop?.matches ?? false);
  const [open, setOpen] = useState(false);

  // Inspect focus before hiding either region. CSS alone can cause the browser
  // to blur its contents before the media query listener gets a chance to run.
  useLayoutEffect(() => {
    if (!desktop) return;
    function resize({ matches }: MediaQueryListEvent | MediaQueryList) {
      const active = document.activeElement;
      const hiding = matches ? toggle.current : panel.current;
      pendingFocus.current = hiding?.contains(active)
        ? (matches ? panel.current : toggle.current)
        : null;
      setWide(matches);
      setOpen(false);
    }
    resize(desktop);
    desktop.addEventListener("change", resize);
    return () => desktop.removeEventListener("change", resize);
  }, [desktop]);

  useLayoutEffect(() => {
    const target = pendingFocus.current;
    pendingFocus.current = null;
    const active = document.activeElement;
    if (active === document.body || (wide ? toggle : panel).current?.contains(active)) {
      target?.focus();
    }
  }, [wide]);

  function close() {
    if (open) {
      setOpen(false);
      toggle.current?.focus();
    }
  }

  function handleKey(event: KeyboardEvent) {
    if (open && event.key === "Escape" && !event.defaultPrevented) {
      event.stopPropagation();
      close();
    }
  }

  return (
    <>
      <button
        ref={toggle}
        hidden={wide}
        type="button"
        aria-controls={panelId}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onKeyDown={handleKey}
      >
        {open ? "메뉴 닫기" : "메뉴 열기"}
      </button>
      <aside ref={panel} id={panelId} tabIndex={-1} hidden={!wide && !open} onKeyDown={handleKey}>
        {navigation.length > 0 && (
          <nav className="sc-app-layout-nav" aria-label="주 탐색">
            {navigation.map(({ id, href, label }) => (
              <a
                key={id}
                href={href}
                aria-current={activeId === id ? "page" : undefined}
                onClick={(event) => {
                  if (event.defaultPrevented || event.button !== 0 ||
                      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                  if (onNavigate) event.preventDefault();
                  close();
                  onNavigate?.(id, href);
                }}
              >
                {label}
              </a>
            ))}
          </nav>
        )}
        {sidebar}
      </aside>
    </>
  );
}

import { useLayoutEffect, useRef, useState } from "react";
import { DragDrop } from "@shared-components/drag-drop";
import { FilePreview } from "@shared-components/file-preview";
import { CommandPalette } from "@shared-components/command-palette";
import { Split } from "./Split";
import { samples } from "./samples";
import { TreeView } from "@shared-components/tree-view";
import { stringCodec, UrlStateProvider, useUrlState } from "@shared-components/url-state";
import { applyMove, files, folder, groupsOf, initial, validOrder } from "./model";
import "./workspace.css";

const nameOf = (id: string) => files.find(file => file.id === id)!.name;
const orderCodec = { ...stringCodec, validate: validOrder };
const selectionCodec = {
  ...stringCodec, validate: (id: string) => id === folder.id || files.some(file => file.id === id),
};
const useOrder = () => useUrlState("cards", orderCodec, initial);
const useSelection = () => useUrlState("asset", selectionCodec, files[0].id);

function Summary() {
  const [order] = useOrder();
  const [selected] = useSelection();
  return <p className="summary">
    {[folder, ...files].find(file => file.id === selected)!.name}
    {groupsOf(order).map(group => <span key={group.id}>{group.id} {group.items.length}</span>)}
  </p>;
}

function Explorer({ select, expanded, expand, query, setQuery }: {
  query: string;
  setQuery: (value: string) => void;
  select: (id: string) => void;
  expanded: string[];
  expand: (ids: string[]) => void;
}) {
  const [selected] = useSelection();
  return <div className="explorer">
    <label>파일 찾기
      <input type="search" value={query} onChange={event => setQuery(event.target.value)} />
    </label>
    <TreeView label="앨범 파일" nodes={[folder]} query={query}
      getId={node => node.id} getLabel={node => node.name}
      getChildren={node => node.id === folder.id ? files : []}
      expanded={expanded} onExpandedChange={expand}
      selected={[selected]} onSelectionChange={([id]) => select(id)} />
  </div>;
}

// Keep a logical target only while its control (or a dialog it opened) has focus.
// A history navigation may replace the opener before the dialog closes.
function useFocusReturn() {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = root.current!;
    const doc = host.ownerDocument;
    let previous: { node: HTMLElement; item?: string } | undefined;
    function remember(event: FocusEvent) {
      const node = event.target;
      if (!(node instanceof HTMLElement) || node.closest("dialog")) return;
      const item = node instanceof HTMLButtonElement
        ? node.querySelector<HTMLElement>("[data-move]")?.dataset.move : undefined;
      previous = item || node.closest(".preview") ? { node, item } : undefined;
    }
    function leave() {
      queueMicrotask(() => {
        if (previous?.node.isConnected && !host.contains(doc.activeElement)) previous = undefined;
      });
    }
    function recover() {
      if (!previous || previous.node.isConnected || doc.querySelector("dialog:modal")) return;
      const { item } = previous;
      previous = undefined;
      if (doc.activeElement !== doc.body) return;
      const target = item
        ? host.querySelector(`[data-move="${item}"]`)?.closest("button")
        : host.querySelector<HTMLElement>("[data-preview-title]");
      target?.focus();
    }
    const observer = new MutationObserver(recover);
    observer.observe(host, { childList: true, subtree: true });
    host.addEventListener("focusin", remember);
    host.addEventListener("focusout", leave);
    return () => {
      previous = undefined;
      observer.disconnect();
      host.removeEventListener("focusin", remember);
      host.removeEventListener("focusout", leave);
    };
  }, []);
  return root;
}

function Studio() {
  const [order, setOrder] = useOrder();
  const [selected, setSelected] = useSelection();
  const [media] = useState(samples);
  const [expanded, expand] = useState([folder.id]);
  const [query, setQuery] = useState("");
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState(false);
  const [resizing, setResizing] = useState(false);
  const busy = dragging || resizing;
  const root = useFocusReturn();
  const asset = files.find(file => file.id === selected);
  function select(id: string) {
    const changed = setSelected(id, "push");
    setError(!changed);
    return changed;
  }
  function show(id: string) {
    if (!select(id)) return false;
    setQuery("");
    expand([folder.id]);
    return true;
  }

  return <div ref={root}>
    <header>
      <div>
        <h1>{folder.name}</h1>
        <Summary />
      </div>
      <div className="tools" inert={busy}>
        <span>Ctrl / ⌘ + K</span>
        <CommandPalette shortcut={busy ? false : undefined}
          commands={files.map(({ id, name }) => ({
            id, label: name + " 열기", keywords: [id],
            run() {
              if (!show(id)) throw Error("파일 선택 실패");
            },
          }))} />
      </div>
    </header>
    {error && <p role="alert">주소를 변경하지 못했습니다. 다시 시도하세요.</p>}
    <Split onResizingChange={setResizing} files={<Explorer {...{ select, expanded, expand, query, setQuery }} />}
      preview={asset ? <div className="preview">
        <h2 data-preview-title="" tabIndex={-1}>{asset.name}</h2>
        <FilePreview name={asset.name} source={media.get(asset.id)!}
          renderFallback={({ reason }) => <p>{reason === "unsupported"
            ? "이 형식은 미리보기를 지원하지 않습니다." : "미리보기를 열 수 없습니다."}</p>} />
      </div> : <p className="preview" data-preview-title="" tabIndex={-1}>
        폴더 안에서 미리 볼 파일을 선택하세요.
      </p>} />
    <section className="board" aria-label="제작 현황">
      <h2>제작 현황</h2>
      <p>초안은 제작 중에만 둘 수 있습니다. 주소를 복사하면 선택과 카드 배치를 공유합니다.</p>
      <DragDrop groups={groupsOf(order)}
        canMove={move => applyMove(order, move) !== undefined}
        onStart={() => setDragging(true)}
        onCancel={() => setDragging(false)}
        onDrop={move => {
          setDragging(false);
          const next = applyMove(order, move);
          if (next !== undefined) setError(!setOrder(next, "push"));
        }}
        messages={{ handle: id => nameOf(id) + " 이동" }}
        renderHandle={({ itemId }) => <span data-move={itemId}>이동</span>}
        renderItem={({ itemId }) => <article className="card" aria-current={itemId === selected}>
          {nameOf(itemId)}
        </article>}
        renderOverlay={({ itemId }) => <strong>{nameOf(itemId)}</strong>} />
    </section>
  </div>;
}

export function Workspace() {
  const [active, setActive] = useState(true);
  return <main className="studio">
    <div className="bar">
      <strong>STUDIO / 01</strong>
      <button className="action" aria-expanded={active} onClick={() => setActive(!active)}>
        {active ? "작업 공간 닫기" : "작업 공간 열기"}
      </button>
    </div>
    {active && <UrlStateProvider><Studio /></UrlStateProvider>}
  </main>;
}

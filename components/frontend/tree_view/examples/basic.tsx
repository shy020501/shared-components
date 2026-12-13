import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { TreeView, type TreeViewProps } from "@shared-components/tree-view";

interface FileEntry {
  path: string;
  name: string;
  files?: FileEntry[];
}

const files: FileEntry[] = [
  { path: "docs", name: "문서", files: [
    { path: "docs/work", name: "업무", files: [
      { path: "docs/work/notes", name: "회의록.txt" },
    ] },
    { path: "docs/private", name: "비공개" },
  ] },
  { path: "archive", name: "보관함" },
];

export function Explorer({ custom = false }: { custom?: boolean }) {
  const [expanded, expand] = useState<string[]>([]);
  const [selected, select] = useState<string[]>([]);
  const [query, search] = useState("");
  const [nodes, replace] = useState(files);
  const [events, count] = useState(0);
  const props: TreeViewProps<FileEntry> = {
    label: "파일 탐색기", nodes, getId: x => x.path, getLabel: x => x.name,
    getChildren: x => x.files ?? [], isDisabled: x => x.path === "docs/private",
    expanded, selected, query,
    onExpandedChange(next) { expand(next); count(n => n + 1); },
    onSelectionChange(next) { select(next); count(n => n + 1); },
    renderNode: custom ? ({ node }) => <span>📄 {node.name}</span> : undefined,
  };
  return (
    <section>
      <label>파일 찾기 <input type="search" value={query} onChange={e => search(e.target.value)} /></label>
      <TreeView {...props} />
      <p>선택 경로 <output>{selected.join(", ") || "없음"}</output> · 변경 <b>{events}</b></p>
      <button onClick={() => expand([])}>모두 접기</button>
      <button onClick={() => replace(files.map(file => ({
        ...file, files: file.files?.map(child => ({ ...child, files: [] })),
      })))}>회의록 제외</button>
      <button onClick={() => replace([])}>비우기</button>
      <button onClick={() => replace(files)}>복원</button>
    </section>
  );
}

export async function verify() {
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  flushSync(() => root.render(<Explorer />));
  const first = host.querySelector<HTMLElement>('[role="treeitem"]')!;
  const key = (value: string) => flushSync(() => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true }));
  });
  first.focus();
  key("ArrowRight");
  key("ArrowRight");
  key("Enter");
  if (host.querySelector("output")?.textContent !== "docs/work" ||
      host.querySelector('[aria-selected="true"]') !== document.activeElement ||
      first.getAttribute("aria-expanded") !== "true") throw Error("파일 선택 실패");
}

import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { TreeView } from "@shared-components/tree-view";
import "./categories.css";

const titles = ["도서", "문학", "소설", "비공개", "음악"];
const links: Record<number, readonly number[]> = { 0: [1, 3], 1: [2] };

export function Categories({ custom = true }: { custom?: boolean }) {
  const [expanded, expand] = useState<string[]>([]);
  const [selected, select] = useState<string[]>([]);
  const [query, search] = useState("");
  const [mode, setMode] = useState("all");
  const [events, count] = useState(0);
  return (
    <section>
      <label>분류 찾기 <input type="search" value={query} onChange={e => search(e.target.value)} /></label>
      <TreeView className="categories" label="카테고리" nodes={mode === "empty" ? [] : [0, 4]}
        messages={{ empty: "등록된 분류가 없습니다.", noResults: "일치하는 분류가 없습니다." }}
        getId={String} getLabel={key => titles[key]}
        getChildren={key => key === 1 && mode === "short" ? [] : links[key] ?? []}
        isDisabled={key => key === 3} multiple expanded={expanded} selected={selected}
        onExpandedChange={next => { expand(next); count(n => n + 1); }}
        onSelectionChange={next => { select(next); count(n => n + 1); }}
        query={query} filter={(key, term) => titles[key].includes(term) || String(key) === term}
        renderNode={custom ? ({ node, level, selected }) => (
          <span className="category-title">
            <strong>{titles[node]}</strong>
            <small aria-hidden="true">{selected ? "✓" : "◇"} {level}단계</small>
          </span>
        ) : undefined}
      />
      <p>선택 번호 <output>{selected.join(", ") || "없음"}</output> · 변경 <b>{events}</b></p>
      <button onClick={() => expand([])}>모두 접기</button>
      <button onClick={() => setMode("short")}>소설 제외</button>
      <button onClick={() => setMode("empty")}>비우기</button>
      <button onClick={() => setMode("all")}>복원</button>
    </section>
  );
}

export async function verify() {
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  flushSync(() => root.render(<Categories />));
  for (const title of host.querySelectorAll("strong")) flushSync(() => title.click());
  if (host.querySelector("output")?.textContent !== "0, 4" ||
      host.querySelectorAll('[aria-selected="true"]').length !== 2) throw Error("분류 선택 실패");
}

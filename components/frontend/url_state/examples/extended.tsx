import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  booleanCodec, type Codec, type UrlStateAdapter, UrlStateProvider, useUrlState,
} from "@shared-components/url-state";

const region: Codec<string> = {
  parse(values) {
    if (values.length !== 1) throw new TypeError();
    return values[0].toLowerCase();
  },
  validate: value => value === "all" || value === "sea",
  serialize: value => [value],
};

const cards = [
  { name: "경주", sea: false, saved: false },
  { name: "강릉", sea: true, saved: true },
  { name: "여수", sea: true, saved: false },
  { name: "전주", sea: false, saved: true },
];

function Region() {
  const [area, set] = useUrlState("area", region, "all");
  const [failed, report] = useState(false);
  return <div>
    <button type="button" aria-pressed={area === "sea"}
      onClick={() => report(!set(area === "sea" ? "all" : "sea", "push"))}>바닷가</button>
    {failed && <span role="alert">지역 변경 실패</span>}
  </div>;
}

function Saved() {
  const [saved, set] = useUrlState("saved", booleanCodec, false);
  const [failed, report] = useState(false);
  return <div>
    <button type="button" aria-pressed={saved}
      onClick={() => report(!set(!saved))}>찜한 곳</button>
    {failed && <span role="alert">찜 필터 변경 실패</span>}
  </div>;
}

function Results() {
  const [area] = useUrlState("area", region, "all");
  const [saved] = useUrlState("saved", booleanCodec, false);
  const items = cards.filter(card => (area === "all" || card.sea) && (!saved || card.saved));
  return <>
    <p role="status">여행지 {items.length}곳</p>
    <section aria-label="여행지" style={{
      display: "grid", gap: "1rem", gridTemplateColumns: "repeat(auto-fit, minmax(min(12rem, 100%), 1fr))",
    }}>
      {items.map(item => <article key={item.name}>
        <h2>{item.name}</h2>
        <p>{item.saved ? "찜한 곳" : "추천"}</p>
      </article>)}
    </section>
  </>;
}

export function FilteredCards({ adapter }: { adapter?: UrlStateAdapter }) {
  return <UrlStateProvider adapter={adapter}>
    <main>
      <h1>여행지 찾기</h1>
      <div role="group" aria-label="여행 필터" style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
        <Region /><Saved />
      </div>
      <Results />
    </main>
  </UrlStateProvider>;
}

export async function verify() {
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  flushSync(() => root.render(<FilteredCards />));
  const buttons = host.querySelectorAll("button");
  const before = Array.from(buttons, button => button.getAttribute("aria-pressed"));
  flushSync(() => { buttons[0].click(); buttons[1].click(); });
  if (Array.from(buttons).some((button, i) => button.getAttribute("aria-pressed") === before[i])) {
    throw Error("Filters did not change");
  }
}

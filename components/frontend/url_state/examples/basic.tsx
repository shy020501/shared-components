import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { numberCodec, useUrlState } from "@shared-components/url-state";

export function Cards() {
  const [page, set] = useUrlState("page", numberCodec, 1);
  const [failed, report] = useState(false);
  const first = page !== 2;
  return (
    <main>
      <h1>여행 카드</h1>
      <button type="button" onClick={() => report(!set(first ? 2 : 1, "push"))}>
        {first ? "다음" : "이전"} 페이지
      </button>
      <p role="status">{failed ? "주소 변경 실패" : first ? "1 / 2" : "2 / 2"}</p>
      <ul>{(first ? ["경주", "강릉"] : ["여수", "전주"]).map(name =>
        <li key={name}>{name}</li>)}</ul>
    </main>
  );
}

export async function verify() {
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  flushSync(() => root.render(<Cards />));
  const button = host.querySelector("button")!;
  const before = host.querySelector("ul")!.textContent;
  flushSync(() => button.click());
  if (host.querySelector("ul")!.textContent === before) throw Error("Page did not change");
}

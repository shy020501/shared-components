// @vitest-environment node
import { expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { numberCodec, UrlStateProvider, useUrlState } from "@shared-components/url-state";

it("imports without DOM and renders only the fallback without reading or writing", () => {
  expect(typeof window).toBe("undefined");
  const adapter = { read: vi.fn(), write: vi.fn(), subscribe: vi.fn() };
  function Page() {
    const [page, set] = useUrlState("page", numberCodec, 1);
    expect(set(3)).toBe(false);
    return <b>{page}</b>;
  }
  expect(renderToString(<UrlStateProvider adapter={adapter}><Page /></UrlStateProvider>))
    .toBe("<b>1</b>");
  expect(renderToString(<Page />)).toBe("<b>1</b>");
  for (const call of Object.values(adapter)) expect(call).not.toHaveBeenCalled();
});

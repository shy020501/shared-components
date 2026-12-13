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

it("rejects invalid custom defaults in SSR without exposing validation errors", () => {
  const codec = {
    ...numberCodec,
    validate(n: number) {
      if (n === 9) throw Error("private diagnostic");
      return n >= 1 && n <= 10;
    },
  };
  function Page({ fallback }: { fallback: number }) {
    return <b>{useUrlState("k", codec, fallback)[0]}</b>;
  }
  for (const fallback of [0, 9]) {
    expect(() => renderToString(<Page fallback={fallback} />))
      .toThrow(new TypeError("Invalid query fallback"));
  }
  expect(renderToString(<Page fallback={1} />)).toBe("<b>1</b>");
});

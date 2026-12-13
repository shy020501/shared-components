import { StrictMode, useEffect } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FilePreview, type FilePreviewProps } from "@shared-components/file-preview";

const blob = (type = "image/png") => new Blob(["contents"], { type });
const remote = (url: string, type = "image/png") => ({ url, type });
const name = "보고서";
const created: string[] = [];
const released: string[] = [];
const events: string[] = [];

beforeEach(() => {
  created.length = released.length = events.length = 0;
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL() {
      const url = "blob:owned-" + created.length;
      created.push(url);
      return url;
    }
    static revokeObjectURL(url: string) {
      released.push(url);
      events.push("revoke");
    }
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    events.push(this.hasAttribute("src") ? "pause" : "missing");
  });
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(function (this: HTMLMediaElement) {
    events.push(this.hasAttribute("src") ? "attached" : "reset");
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  expect(released).toEqual(created);
});

test.each(["image/png", "image/jpeg", "image/gif", "image/webp"])("image %s", type => {
  const source = new File([], "unsafe.html", { type });
  render(<FilePreview source={source} name={name} />);
  const image = screen.getByRole("img", { name });
  expect(image.getAttribute("src")).toBe(created[0]);
  expect(screen.getByText("불러오는 중…")).toBeTruthy();
  fireEvent.load(image);
  expect(screen.getByText("미리보기 준비 완료")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
});

test("zoom clamps, survives display updates and resets for a new Blob with the same name", async () => {
  const user = userEvent.setup();
  const source = blob();
  const { rerender } = render(<FilePreview source={source} name={name} />);
  const smaller = screen.getByRole("button", { name: "축소" });
  await user.tab();
  expect(document.activeElement).toBe(smaller);
  for (let i = 0; i < 4; i++) await user.keyboard("{Enter}");
  expect(screen.getByText("25%")).toBeTruthy();
  expect(smaller.getAttribute("aria-disabled")).toBe("true");
  await user.tab();
  for (let i = 0; i < 16; i++) await user.keyboard(" ");
  expect(screen.getByRole("img").style.width).toBe("400%");
  rerender(<FilePreview source={source} name={name} className="host" download />);
  expect(screen.getByRole("region").classList.contains("host")).toBe(true);
  expect(screen.getByText("400%")).toBeTruthy();
  expect(screen.getByRole("link").getAttribute("href")).toBe(created[0]);
  expect(created).toHaveLength(1);
  rerender(<FilePreview source={blob()} name={name} />);
  expect(document.activeElement).toBe(screen.getByRole("region"));
  expect(screen.getByText("100%")).toBeTruthy();
  expect(released).toEqual([created[0]]);
});

test.each(["audio/mpeg", "audio/wav", "video/mp4", "video/webm"])("owned %s cleanup order", type => {
  const { container, rerender, unmount } = render(<FilePreview source={blob(type)} name={name} />);
  const player = container.querySelector("audio,video") as HTMLMediaElement;
  expect(player.localName).toBe(type.split("/")[0]);
  expect(player.controls && !player.autoplay).toBe(true);
  fireEvent.loadedMetadata(player);
  expect(screen.getByRole("status").textContent).toContain("완료");
  rerender(<FilePreview source={blob(type)} name={name} />);
  expect(events).toEqual(["pause", "reset", "revoke"]);
  fireEvent.error(player);
  fireEvent.loadedMetadata(player);
  expect(screen.getByRole("status").textContent).toContain("불러오는");
  unmount();
  expect(events).toEqual(["pause", "reset", "revoke", "pause", "reset", "revoke"]);
});

test.each(["text/html", "image/svg+xml", "image/bmp", "application/octet-stream", "", "constructor"])(
  "unsupported type %s never reaches preview", type => {
    const fallback = vi.fn(() => "대체");
    const preview = vi.fn(() => null);
    render(<FilePreview source={blob(type)} name={name} download
      renderFallback={fallback} renderPreview={preview} />);
    expect(preview).not.toHaveBeenCalled();
    expect(fallback.mock.calls).toEqual([[{ name, reason: "unsupported" }]]);
    expect(screen.getByRole("status").textContent).toBe("대체");
    expect(created).toHaveLength(0);
  });

test.each(["javascript:alert(1)", "data:image/png,hello", "blob:other", "file:///tmp/x",
  "//example.org", "/relative", "https://foo:pass@example.org", "http://localhost.example.org",
  "http://127.0.0.1.example.org", "http://example.org"])("forbidden URL %s", url => {
  const allowUrl = vi.fn(() => true);
  const preview = vi.fn(() => null);
  const { container } = render(<FilePreview name={name} source={remote(url)} allowUrl={allowUrl}
    download renderPreview={preview} />);
  expect(container.querySelector("img,video,audio,iframe,object,a")).toBeNull();
  expect(allowUrl).not.toHaveBeenCalled();
  expect(preview).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toContain("허용되지");
});

test("default, exceptional and non-boolean URL decisions deny without exposing values", () => {
  const source = remote("https://example.org/a?secret");
  const { container, rerender } = render(<FilePreview source={source} name={name} />);
  for (const policy of [undefined, () => false, () => "true", () => { throw Error("secret"); }]) {
    rerender(<FilePreview source={source} name={name} allowUrl={policy as () => boolean} />);
    expect(container.innerHTML).not.toContain("secret");
    expect(screen.getByRole("status").textContent).toContain("허용되지");
  }
});

test("only the normalized approved URL is used, borrowed player is detached without revocation", () => {
  const source = remote("https://EXAMPLE.org:443/sub/../a", "audio/wav");
  const allowUrl = (url: URL) => {
    const valid = url.href === "https://example.org/a";
    url.pathname = "/other";
    return valid;
  };
  const { container, rerender } = render(<FilePreview name={name} source={source} allowUrl={allowUrl} download />);
  const audio = container.querySelector("audio")!;
  expect(audio.src).toBe("https://example.org/a");
  expect(screen.queryByRole("link")).toBeNull();
  rerender(<FilePreview name={name} source={source} />);
  expect(events).toEqual(["pause", "reset"]);
  expect(audio.hasAttribute("src")).toBe(false);
});

test("PDF requires the very same verified Blob and real application/pdf type", () => {
  const source = blob("application/pdf");
  const other = blob("application/pdf");
  const trustedPdf = { blob: source, verified: true } as const;
  const { container, rerender } = render(<FilePreview name={name} source={source} />);
  expect(container.querySelector("iframe")).toBeNull();
  rerender(<FilePreview name={name} source={source} trustedPdf={true as never} />);
  expect(created).toHaveLength(0);
  rerender(<FilePreview name={name} source={source} trustedPdf={trustedPdf} download />);
  const frame = screen.getByTitle(name);
  expect(frame.getAttribute("src")).toBe(created[0]);
  expect(screen.getByText(/PDF 리더/)).toBeTruthy();
  fireEvent.load(frame);
  expect(screen.getByText(/전달했습니다/)).toBeTruthy();
  rerender(<FilePreview name={name} source={other} trustedPdf={trustedPdf} download />);
  expect(container.querySelector("iframe,a")).toBeNull();
  expect(released).toHaveLength(1);
  const disguised = Object.defineProperty(blob("text/html"), "type", { value: "application/pdf" });
  rerender(<FilePreview name={name} source={disguised} trustedPdf={{ blob: disguised, verified: true }} />);
  expect(created).toHaveLength(1);
});

test("PDF URL stays blocked even when allowed, fallback receives only name and reason", () => {
  const fallback = vi.fn(() => "대체");
  const preview = vi.fn(() => null);
  render(<FilePreview name={name} source={remote("https://example.org/a", "application/pdf")}
    download allowUrl={() => true} renderFallback={fallback} renderPreview={preview} />);
  expect(fallback.mock.calls).toEqual([[{ name, reason: "blocked" }]]);
  expect(preview).not.toHaveBeenCalled();
  expect(created).toHaveLength(0);
});

test("strict mode cleanup, renderer replacement and failure recovery", () => {
  let active = 0;
  function Wrapper() {
    useEffect(() => {
      active++;
      return () => { active--; };
    }, []);
    return null;
  }
  const source = blob();
  const renderPreview: FilePreviewProps["renderPreview"] = input => {
    expect(Object.keys(input).sort()).toEqual(["content", "kind", "name"]);
    return <figure><Wrapper />{input.content}</figure>;
  };
  const view = (custom: boolean) => <StrictMode>
    <FilePreview name={name} source={source} renderPreview={custom ? renderPreview : undefined} />
  </StrictMode>;
  const { rerender } = render(view(true));
  expect(active).toBe(1);
  rerender(view(false));
  expect(active).toBe(0);
  rerender(view(true));
  fireEvent.error(screen.getByRole("img"));
  expect(active).toBe(0);
  expect(screen.getByRole("alert").textContent).toContain("다시 선택");
  expect(created).toEqual(released);
  rerender(<FilePreview source={blob()} name={name} />);
  expect(screen.getByRole("img")).toBeTruthy();
});

test("allocation failure and partial initialization failure cleanly fall back", () => {
  vi.spyOn(URL, "createObjectURL").mockImplementationOnce(() => { throw Error("secret"); });
  const { rerender } = render(<FilePreview name={name} source={blob()} />);
  expect(screen.getByRole("alert").textContent).not.toContain("secret");
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementationOnce(() => { throw Error(); });
  rerender(<FilePreview name={name} source={blob()} />);
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(released).toHaveLength(1);
});

test.each([{ name: "  " }, { download: "true" }, { className: false }, { allowUrl: 1 },
  { renderPreview: "html" }, { renderFallback: null }])("invalid static config %j", override => {
  const props = { name, source: blob(), ...override } as FilePreviewProps;
  expect(() => render(<FilePreview {...props} />)).toThrow(TypeError);
  expect(created).toHaveLength(0);
});

test("no inline frame when the browser reports a disabled PDF viewer", () => {
  vi.stubGlobal("navigator", { pdfViewerEnabled: false });
  const source = blob("application/pdf");
  const { container } = render(<FilePreview source={source} name={name} download
    trustedPdf={{ blob: source, verified: true }} />);
  expect(container.querySelector("iframe")).toBeNull();
  expect(screen.getByText(/표시할 수 없습니다/)).toBeTruthy();
  expect(screen.getByRole("link").getAttribute("href")).toBe(created[0]);
});

test("equivalent addresses keep the element, changed kind or policy invalidates it", () => {
  const source = remote("https://example.org/a");
  const approved = () => true;
  const { rerender, container } = render(<FilePreview name={name} source={source} allowUrl={approved} />);
  const image = screen.getByRole("img");
  rerender(<FilePreview name="이름" source={remote("https://example.org:443/a")} allowUrl={approved} />);
  expect(screen.getByRole("img", { name: "이름" })).toBe(image);
  rerender(<FilePreview name={name} source={{ ...source, type: "video/webm" }} allowUrl={approved} />);
  expect(image.hasAttribute("src")).toBe(false);
  const video = container.querySelector("video")!;
  expect(video.getAttribute("controlslist")).toBe("nodownload");
  rerender(<FilePreview name={name} source={source} allowUrl={() => false} />);
  expect(video.hasAttribute("src")).toBe(false);
  expect(screen.getByRole("status").textContent).toContain("허용되지");
});

test("reselect after an error without fetching the same URL on unrelated rerenders", () => {
  const props = { source: remote("http://127.0.0.1/logo"), name, allowUrl: () => true };
  const { rerender } = render(<FilePreview {...props} />);
  fireEvent.error(screen.getByRole("img"));
  rerender(<FilePreview {...props} className="alternate" />);
  expect(screen.queryByRole("img")).toBeNull();
  rerender(<FilePreview {...props} key="reselect" />);
  expect(screen.getByRole("img")).toBeTruthy();
});

test("removing a focused link restores the region without reloading the asset", async () => {
  const source = blob();
  const user = userEvent.setup();
  const view = (download: boolean) => <FilePreview source={source} name={name} download={download} />;
  const { rerender } = render(view(true));
  await user.click(screen.getByRole("button", { name: "확대" }));
  await user.tab();
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("link"));
  rerender(view(false));
  expect(document.activeElement).toBe(screen.getByRole("region"));
  expect(screen.getByText("125%")).toBeTruthy();
  rerender(view(true));
  const smaller = screen.getByRole("button", { name: "축소" });
  smaller.focus();
  rerender(view(false));
  expect(document.activeElement).toBe(smaller);
  expect(created).toHaveLength(1);
  expect(released).toHaveLength(0);
});

test("disabled PDF viewer invokes only fallback and allocates solely for download", () => {
  vi.stubGlobal("navigator", { pdfViewerEnabled: false });
  const source = blob("application/pdf");
  const renderFallback = vi.fn(() => "Reader");
  const renderPreview = vi.fn(() => "Frame");
  const view = (download: boolean) => <FilePreview name={name} source={source}
    trustedPdf={{ blob: source, verified: true }} download={download}
    renderFallback={renderFallback} renderPreview={renderPreview} />;
  const { rerender } = render(view(false));
  expect(renderFallback.mock.calls).toEqual([[{ name, reason: "unsupported" }]]);
  expect(created).toHaveLength(0);
  rerender(view(true));
  expect(screen.getByRole("link").getAttribute("href")).toBe(created[0]);
  expect(screen.getByText("Reader")).toBeTruthy();
  rerender(view(false));
  expect(renderPreview).not.toHaveBeenCalled();
  expect(released).toHaveLength(1);
});

test.each(["application/pdf; charset=utf-8", " application/pdf ", "application/pdf;"])(
  "media parameter handling cannot widen PDF trust for %s", type => {
    const source = blob(type);
    const { container } = render(<FilePreview name={name} source={source} download
      trustedPdf={{ blob: source, verified: true }} />);
    expect(container.querySelector("iframe,a")).toBeNull();
    expect(created).toHaveLength(0);
  });

test.each(["audio/x-wav", "audio/vnd.wave", "audio/wave", "audio/wav; codecs=1", "audio/mp3"])(
  "approved audio variant %s remains an audio element", type => {
    const { container } = render(<FilePreview name={name} source={blob(type)} />);
    expect(container.querySelector("audio")?.controls).toBe(true);
  });

test.each([null, "labels", [], { zoomIn: " " }, { ready: 12 }, { scroll: null }, { error: "" }])(
  "rejects invalid labels %j before allocation", labels => {
    expect(() => render(<FilePreview name={name} source={blob()} labels={labels as never} />)).toThrow(TypeError);
    expect(created).toHaveLength(0);
  });

test("labels cover default and custom controls and every fallback without replacing the file", () => {
  const labels = { zoomIn: "Larger", zoomOut: "Smaller", zoom: "Scale", scroll: "pan",
    ready: "Ready", loading: "Loading", error: "Failed", blocked: "Denied", unsupported: "Unsupported",
    pdfSent: "Sent", pdfHelp: "Reader", pdfUnavailable: "No viewer", download: "Save" };
  const source = blob();
  const { rerender } = render(<FilePreview source={source} name={name} labels={{ zoomIn: labels.zoomIn }} />);
  expect(screen.getByRole("button", { name: "Larger" }).lang).toBe("");
  expect(screen.getByRole("button", { name: "축소" }).lang).toBe("ko");
  rerender(<FilePreview source={source} name={name} labels={labels} download />);
  expect(created).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Smaller" })).toBeTruthy();
  expect(screen.getByRole("group", { name: name + " pan" })).toBeTruthy();
  expect(screen.getByRole("status", { name: "Scale" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Save" })).toBeTruthy();
  expect(screen.getByText("Loading")).toBeTruthy();
  fireEvent.load(screen.getByRole("img"));
  expect(screen.getByText("Ready")).toBeTruthy();
  fireEvent.error(screen.getByRole("img"));
  expect(screen.getByText("Failed")).toBeTruthy();
  rerender(<FilePreview source={blob("application/pdf")} name={name} labels={labels} />);
  expect(screen.getByText("Denied")).toBeTruthy();
  rerender(<FilePreview source={blob("text/html")} name={name} labels={labels} />);
  expect(screen.getByText("Unsupported")).toBeTruthy();
  const pdf = blob("application/pdf");
  const props: FilePreviewProps = {
    source: pdf, name, labels, trustedPdf: { blob: pdf, verified: true },
    renderPreview: ({ content }) => <figure>{content}</figure>,
  };
  rerender(<FilePreview {...props} />);
  fireEvent.load(screen.getByTitle(name));
  expect(screen.getByText("Sent")).toBeTruthy();
  expect(screen.getByText("Reader")).toBeTruthy();
  vi.stubGlobal("navigator", { pdfViewerEnabled: false });
  rerender(<FilePreview {...props} />);
  expect(screen.getByText("No viewer")).toBeTruthy();
});

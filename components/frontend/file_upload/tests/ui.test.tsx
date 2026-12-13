import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { FileUpload, useFileUpload } from "@shared-components/file-upload";

afterEach(cleanup);
test("native keyboard access, rejection messages, retry, safe rendering and re-selection", async () => {
  const user = userEvent.setup({ applyAccept: false });
  const file = new File(["a"], "<i>.txt");
  const upload = vi.fn(async () => 7).mockRejectedValueOnce(Error("secret"));
  const onResult = vi.fn();
  const { container } = render(<FileUpload upload={upload} maxBytes={1} accept=".txt"
    className="docs" onResult={onResult} renderFile={row =>
      row.status === "success" ? <strong>{row.value}</strong> : null} />);
  const input = screen.getByLabelText("파일 선택") as HTMLInputElement;
  expect(input.multiple).toBe(false);
  expect(input.accept).toBe(".txt");
  await user.tab();
  expect(document.activeElement).toBe(input);
  await user.upload(input, new File(["xx"], "big.txt"));
  expect(screen.getByRole("alert").textContent).toContain("크기 초과");
  await user.upload(input, new File(["x"], "bad.pdf"));
  expect(screen.getByRole("alert").textContent).toContain("허용되지 않은 형식");
  expect(upload).not.toHaveBeenCalled();
  await user.upload(input, file);
  expect(input.value).toBe("");
  expect(screen.getByRole("status").textContent).toContain("전송 실패");
  expect(container.textContent).not.toContain("secret");
  expect(container.querySelector("i")).toBeNull();
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "재시도 <i>.txt" }));
  await user.keyboard("{Enter}");
  expect(container.querySelector(".docs strong")?.textContent).toBe("7");
  expect(document.activeElement).toBe(input);
  await user.upload(input, file);
  expect(screen.getByRole("alert").textContent).toContain("이미 추가");
  await user.click(screen.getByRole("button", { name: "제거 <i>.txt" }));
  expect(document.activeElement).toBe(input);
  await user.upload(input, file);
  expect(onResult.mock.calls.map(([e]) => e.status)).toEqual(["failed", "success", "success"]);
});

test("drop and picker share count, cancel and remove actions without form submission", async () => {
  const user = userEvent.setup();
  const submit = vi.fn();
  const onResult = vi.fn();
  render(<form onSubmit={submit}><FileUpload multiple maxFiles={2} onResult={onResult}
    upload={() => new Promise(() => {})} /></form>);
  const input = screen.getByLabelText("파일 선택") as HTMLInputElement;
  expect(input.multiple).toBe(true);
  await user.upload(input, new File(["a"], "one"));
  const zone = screen.getByText(/놓으세요/);
  expect(fireEvent.dragOver(zone)).toBe(false);
  expect(fireEvent.drop(zone, { dataTransfer: { files: [new File([], "two"), new File([], "three")] } })).toBe(false);
  expect(screen.getByRole("alert").textContent).toContain("three · 파일 개수 초과");
  expect(screen.getAllByRole("progressbar")).toHaveLength(2);
  await user.tab();
  await user.keyboard(" ");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "재시도 one" }));
  await user.click(screen.getByRole("button", { name: "제거 two" }));
  expect(onResult.mock.calls.map(([e]) => e.reason)).toEqual(["cancel", "remove"]);
  expect(submit).not.toHaveBeenCalled();
});

test.each(["renderFile", "className"])("invalid %s prevents rendering", key => {
  expect(() => render(<FileUpload {...{ [key]: 1 }} upload={async () => 0} />)).toThrow(key);
});

test("known progress remains in flight at 100 until the promise succeeds", async () => {
  const user = userEvent.setup();
  let report!: (n: number | null) => void;
  let complete!: (n: number) => void;
  render(<FileUpload<number> upload={(_, context) => new Promise(resolve => {
    report = context.report;
    complete = resolve;
  })} />);
  await user.upload(screen.getByLabelText("파일 선택"), new File([], "a"));
  const bar = screen.getByRole("progressbar", { name: "a 진행률" });
  expect(bar.hasAttribute("value")).toBe(false);
  act(() => report(100));
  expect(bar.getAttribute("value")).toBe("100");
  expect(screen.getByRole("status").textContent).toContain("전송 중 · 100%");
  act(() => report(null));
  expect(bar.hasAttribute("value")).toBe(false);
  await act(async () => complete(1));
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.getByRole("status").textContent).toContain("완료");
});

test.each(["default", "cards"])("nearest %s drop zone owns accepted and rejected files", async layout => {
  const outer = vi.fn(async () => "outer");
  const outerCallback = vi.fn();
  const upload = vi.fn(async (_file: File, _context: unknown) => "inner");
  const onResult = vi.fn();
  const onReject = vi.fn();
  const options = { upload, maxBytes: 1, onResult, onReject };
  function Card() {
    const queue = useFileUpload(options);
    return <div {...queue.dropProps}><input aria-label="파일 선택" {...queue.inputProps} /></div>;
  }
  function Host() {
    const queue = useFileUpload({ upload: outer, onReject: outerCallback, onResult: outerCallback });
    return <div {...queue.dropProps}>
      {layout === "cards" ? <Card /> : <FileUpload {...options} />}
      <span>외부</span>
    </div>;
  }
  render(<Host />);
  const input = screen.getByLabelText("파일 선택");
  const accepted = new File(["a"], "a");
  await act(async () => {
    fireEvent.drop(input, { dataTransfer: { files: [accepted] } });
    fireEvent.drop(input, { dataTransfer: { files: [new File(["xx"], "b")] } });
    expect(fireEvent.drop(input, { dataTransfer: { types: ["text/plain"], files: [] } })).toBe(true);
  });
  expect(upload).toHaveBeenCalledTimes(1);
  expect(upload).toHaveBeenCalledWith(accepted, expect.anything());
  expect(onResult).toHaveBeenCalledTimes(1);
  expect(onReject).toHaveBeenCalledTimes(1);
  expect(outer).not.toHaveBeenCalled();
  expect(outerCallback).not.toHaveBeenCalled();
  await act(async () => { fireEvent.drop(screen.getByText("외부"), { dataTransfer: { files: [accepted] } }); });
  expect(outer).toHaveBeenCalledTimes(1);
  expect(upload).toHaveBeenCalledTimes(1);
});

test("host codes do not impersonate built-in reasons and repeated rejection updates the alert", () => {
  const onReject = vi.fn();
  render(<FileUpload maxBytes={1} upload={async () => 0} validate={() => "size"} onReject={onReject} />);
  const input = screen.getByLabelText("파일 선택");
  const rejected = new File(["x"], "good.txt");
  const drop = () => fireEvent.drop(input, { dataTransfer: { files: [rejected] } });
  drop();
  const alert = screen.getByRole("alert");
  const first = alert.firstElementChild;
  expect(alert.textContent).toContain("파일 검사");
  expect(alert.textContent).not.toContain("크기 초과");
  drop();
  expect(alert.firstElementChild).not.toBe(first);
  expect(onReject).toHaveBeenCalledTimes(2);
  expect(onReject).toHaveBeenCalledWith({ file: rejected, code: "size" });
});

test("same-name files have distinct visible identifiers and action names", () => {
  const onResult = vi.fn();
  render(<FileUpload multiple upload={() => new Promise(() => {})} onResult={onResult} />);
  fireEvent.drop(screen.getByLabelText("파일 선택"), { dataTransfer: {
    files: [1, 2].map(lastModified => new File(["x"], "same.txt", { lastModified })),
  } });
  for (const id of [1, 2]) {
    const label = `same.txt (파일 ${id})`;
    expect(screen.getAllByRole("listitem")[id - 1].textContent).toContain(label);
    expect(screen.getByRole("button", { name: "제거 " + label })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "취소 " + label }));
  }
  expect(onResult.mock.calls.map(([e]) => e.id)).toEqual(["1", "2"]);
});

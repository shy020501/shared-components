import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { App } from "./App";

// The offline verifier serves static assets only. Exercise the production UI
// with a scoped transport double here and real HTTPS in the Compose test.
export async function verify() {
  const host = document.getElementById("root")!;
  const original = window.fetch;
  const token = crypto.randomUUID();
  let writes = 0;
  window.fetch = async (path, init) => {
    if (path === "/auth/csrf") return Response.json({ csrf_token: token });
    if (path === "/auth/me") return new Response(null, { status: 401 });
    if (path !== "/api/books") throw Error("unexpected request");
    if (init?.method !== "POST") return Response.json({
      email: "reader@example.org", books: [{ id: 1, title: "바다" }],
    });
    if (new Headers(init.headers).get("X-CSRF-Token") !== token) throw Error("missing header");
    writes++;
    return new Response(null, { status: writes === 1 ? 409 : 403 });
  };
  async function until(test: () => boolean) {
    const stop = performance.now() + 2000;
    while (!test()) {
      if (performance.now() > stop) throw Error("UI did not settle");
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  }
  try {
    createRoot(host).render(<App />);
    await until(() => !!host.querySelector("main tbody"));
    const form = host.querySelector("form")!;
    const field = form.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "바다");
    flushSync(() => field.dispatchEvent(new Event("input", { bubbles: true })));
    form.requestSubmit();
    await until(() => host.textContent!.includes("이미 목록에"));
    if (field.value !== "바다") throw Error("lost input");
    const toggle = host.querySelector<HTMLButtonElement>("button[aria-pressed]")!;
    flushSync(() => toggle.click());
    if (host.querySelector("table") || host.querySelector("li")?.textContent !== "바다" ||
        !field.isConnected || field.value !== "바다") throw Error("card view lost draft or books");
    flushSync(() => toggle.click());
    form.requestSubmit();
    await until(() => !!host.querySelector("input[type=password]"));
    if (writes !== 2 || host.querySelector("table")) throw Error("protected rows retained");
  } finally {
    window.fetch = original;
  }
}

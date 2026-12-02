// 以 Chrome DevTools Protocol 操作背景執行的 Edge（不需安裝其他套件）
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ width = 1280, height = 900 } = {}) {
  const profile = mkdtempSync(path.join(tmpdir(), "kpi-edge-"));
  const proc = spawn(EDGE, [
    "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    "--no-first-run", "--disable-extensions", "--disable-sync", `--window-size=${width},${height}`, "about:blank",
  ], { stdio: "ignore" });

  let targets;
  for (let i = 0; i < 50; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      if (targets.some((t) => t.type === "page")) break;
    } catch { /* 尚未啟動 */ }
    await sleep(200);
  }
  const page = targets.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

  let nextId = 1;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method) {
      for (const fn of listeners) fn(msg);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  const dialogs = [];
  const consoleErrors = [];
  listeners.push((msg) => {
    if (msg.method === "Page.javascriptDialogOpening") {
      dialogs.push(msg.params.message);
      send("Page.handleJavaScriptDialog", { accept: true });
    }
    if (msg.method === "Runtime.exceptionThrown") {
      consoleErrors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    }
  });

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 });

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };

  const browser = {
    dialogs,
    consoleErrors,
    evaluate,
    async goto(url) {
      await send("Page.navigate", { url });
      await browser.waitFor("document.readyState === 'complete'");
      await sleep(300);
    },
    async waitFor(expression, timeout = 15000) {
      const end = Date.now() + timeout;
      while (Date.now() < end) {
        try { if (await evaluate(`Boolean(${expression})`)) return true; } catch { /* 頁面切換中 */ }
        await sleep(150);
      }
      return false;
    },
    /** 模擬輸入：用原生的 value setter，受 React 控制的欄位（controlled input）也會收到變更 */
    async fill(selector, value) {
      await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
          : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
    },
    async check(selector, checked = true) {
      await evaluate(`(() => { document.querySelector(${JSON.stringify(selector)}).checked = ${checked}; })()`);
    },
    async click(selector) {
      await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); setTimeout(() => el.click(), 0); })()`);
    },
    async clickText(tag, label) {
      await evaluate(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(tag)})].find((e) => e.textContent.trim() === ${JSON.stringify(label)}); setTimeout(() => el.click(), 0); })()`);
    },
    /** 按下某個輸入欄位所在表單的送出按鈕 */
    async submitFormOf(selector) {
      await evaluate(`(() => { const btn = document.querySelector(${JSON.stringify(selector)}).form.querySelector('button[type=submit]'); setTimeout(() => btn.click(), 0); })()`);
    },
    async setViewport(w, h) {
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
    },
    text: (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`),
    path: () => evaluate("location.pathname"),
    async screenshot(file) {
      const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
      writeFileSync(file, Buffer.from(data, "base64"));
    },
    async close() {
      try { await send("Browser.close"); } catch { /* 已關閉 */ }
      ws.close();
      await sleep(500);
      proc.kill();
      try { rmSync(profile, { recursive: true, force: true }); } catch { /* Edge 可能仍鎖住檔案 */ }
    },
  };
  return browser;
}

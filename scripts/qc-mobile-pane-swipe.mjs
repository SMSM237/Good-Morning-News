import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const targetUrl = process.argv[2] ?? "https://briefing.example.com";
const edgeCandidates = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
];
const edge = edgeCandidates.find(existsSync);
if (!edge) throw new Error("Microsoft Edge is required for the mobile swipe QC");

const profile = mkdtempSync(join(tmpdir(), "news-digest-swipe-"));
const port = 9223;
const browser = spawn(edge, [
  "--headless=new",
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`,
  "--no-first-run",
  "--disable-extensions",
  "about:blank",
], { stdio: "ignore", windowsHide: true });

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function getPageTarget() {
  let lastError;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
      const page = targets.find((target) => target.type === "page");
      if (page?.webSocketDebuggerUrl) return page;
    } catch (error) {
      lastError = error;
    }
    await pause(100);
  }
  throw lastError ?? new Error("Edge DevTools endpoint did not start");
}

let socket;
let sequence = 0;
const pending = new Map();
function send(method, params = {}) {
  const id = ++sequence;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
async function evaluate(expression) {
  const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || "Browser evaluation failed");
  return result.result.value;
}
async function waitForApp() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (await evaluate("Boolean(document.querySelector('.briefing-shell'))")) {
      // The shell is server-rendered before React attaches pointer handlers.
      await pause(750);
      return;
    }
    await pause(100);
  }
  throw new Error("Briefing UI did not become ready");
}
async function swipeAt(y, fromX, toX) {
  const point = (x) => [{ x, y, radiusX: 1, radiusY: 1, force: 1, id: 1 }];
  await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(fromX) });
  for (let step = 1; step <= 6; step += 1) {
    const x = Math.round(fromX + ((toX - fromX) * step) / 6);
    await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(x) });
    await pause(20);
  }
  await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await pause(500);
}
async function swipe(fromX, toX) {
  const y = await evaluate("Math.round(document.querySelector('.status-chip').getBoundingClientRect().bottom + 28)");
  await swipeAt(y, fromX, toX);
}

async function swipeEvidence() {
  return evaluate(`(() => {
    const y = Math.round(document.querySelector('.status-chip').getBoundingClientRect().bottom + 28);
    const target = document.elementFromPoint(310, y);
    const shell = document.querySelector('.briefing-shell');
    return {
      y,
      target: target ? { tag: target.tagName, className: target.className } : null,
      shellTouchAction: shell ? getComputedStyle(shell).touchAction : null,
      targetTouchAction: target ? getComputedStyle(target).touchAction : null,
      trace: window.__paneSwipeTrace ?? [],
    };
  })()`);
}

try {
  const target = await getPageTarget();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data));
    if (!message.id || !pending.has(message.id)) return;
    const request = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  });

  await send("Emulation.setDeviceMetricsOverride", {
    width: 360,
    height: 800,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await send("Page.navigate", { url: targetUrl });
  await waitForApp();
  await evaluate(`(() => {
    window.__paneSwipeTrace = [];
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
      document.addEventListener(type, (event) => {
        window.__paneSwipeTrace.push({ type, x: Math.round(event.clientX), y: Math.round(event.clientY), button: event.button, buttons: event.buttons, isPrimary: event.isPrimary, pointerId: event.pointerId, pointerType: event.pointerType, target: event.target?.className || event.target?.tagName });
      }, true);
    }
    window.addEventListener('error', (event) => window.__paneSwipeTrace.push({ type: 'error', message: event.message }));
  })()`);

  await swipe(310, 45);
  const leftResult = await evaluate("document.querySelector('.briefing-pane[data-active=\"true\"]')?.dataset.pane");
  if (leftResult !== "automotive") {
    throw new Error(`left swipe should open automotive, got ${leftResult}; evidence=${JSON.stringify(await swipeEvidence())}`);
  }

  await evaluate("Array.from(document.querySelectorAll('.pane-tabs button')).find((button) => button.textContent === '뉴스').click()");
  await pause(300);
  await swipe(45, 310);
  const rightResult = await evaluate("document.querySelector('.briefing-pane[data-active=\"true\"]')?.dataset.pane");
  if (rightResult !== "shopping") {
    throw new Error(`right swipe should open shopping, got ${rightResult}`);
  }

  await evaluate("Array.from(document.querySelectorAll('.pane-tabs button')).find((button) => button.textContent === '뉴스').click()");
  await pause(300);
  const categoryY = await evaluate("Math.round(document.querySelector('.news-category-pages').getBoundingClientRect().top + 30)");
  await swipeAt(categoryY, 310, 45);
  const categoryResult = await evaluate(`(() => {
    const scroller = document.querySelector('.news-category-pages');
    return {
      page: Math.round(scroller.scrollLeft / scroller.clientWidth) + 1,
      pane: document.querySelector('.briefing-pane[data-active="true"]')?.dataset.pane,
    };
  })()`);
  if (categoryResult.page !== 2 || categoryResult.pane !== "news") {
    throw new Error(`category swipe should open page 2 without leaving news, got ${JSON.stringify(categoryResult)}`);
  }

  console.log(JSON.stringify({ ok: true, targetUrl, leftResult, rightResult, categoryResult }));
} finally {
  socket?.close();
  browser.kill();
  await new Promise((resolve) => {
    if (browser.exitCode !== null) resolve();
    else browser.once("exit", resolve);
  });
  const resolvedProfile = join(profile);
  if (!resolvedProfile.startsWith(tmpdir()) || !resolvedProfile.includes("news-digest-swipe-")) {
    throw new Error("Refusing to remove an unexpected browser profile path");
  }
  rmSync(resolvedProfile, { recursive: true, force: true });
}

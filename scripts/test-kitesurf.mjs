import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  realpathSync,
  unlinkSync,
} from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import {
  catalogDetails,
  readCatalogProducts,
  readProteinDetail,
  supplierCatalogUrl,
  supplierPageIssue,
} from "../src/lib/assay-design/live-products.js";
import { mergeProducts } from "../src/lib/assay-design/products.js";

const { values: options } = parseArgs({
  options: { report: { type: "string" }, "probe-sino-price": { type: "boolean" } },
});
const progress = (message) => console.error(`[kitesurf ${new Date().toISOString()}] ${message}`);
const priceUrl = "https://cn.sinobiological.com/Product/GetProductPrice";
const pageLimitMs = 30_000;
const attemptLimitMs = 180_000;
const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
const endpoint = `wss://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account ?? "")}/browser-run/devtools/browser?browser=kitesurf`;
let WebSocket;
const sino = "Sino Biological";
const scenarios = [
  {
    vendor: sino,
    target: "CD19",
    detail: true,
    url: "https://cn.sinobiological.com/recombinant-proteins/human-cd19-11880-h08w1-f",
  },
  ...[sino, "ACROBiosystems"].flatMap((vendor) =>
    ["CD19", "CD20", "PD-1"].map((target) => ({
      vendor,
      target,
      detail: false,
      url: supplierCatalogUrl(target, vendor),
    })),
  ),
];

function safeUrl(value) {
  const url = new URL(value);
  return url.origin + url.pathname;
}

// Report field shapes only. Never emit arbitrary keys, values, headers, or request bodies.
function priceShape(value, depth = 0) {
  if (value === null) return "null";
  if (depth >= 5 || typeof value !== "object") return typeof value;
  if (Array.isArray(value))
    return { count: value.length, first: value.length ? priceShape(value[0], depth + 1) : null };
  const fields = Object.entries(value).filter(([key]) =>
    /^(data|d|result|items|rows|list|products?|variants?|spec(?:ification)?s?|size|package|packsize|unit|sku|productcode|price|saleprice|listprice|currency|amount|success|code)$/i.test(
      key,
    ),
  );
  return {
    fields: Object.fromEntries(fields.map(([key, entry]) => [key, priceShape(entry, depth + 1)])),
    otherFieldCount: Object.keys(value).length - fields.length,
  };
}

async function render(url, ready, attemptSignal, { probePrice = false } = {}) {
  const started = performance.now();
  const signal = AbortSignal.any([attemptSignal, AbortSignal.timeout(pageLimitMs)]);
  progress(`connect ${url}`);
  const socket = new WebSocket(endpoint, {
    headers: { Authorization: `Bearer ${token}` },
    handshakeTimeout: 15_000,
  });
  const report = {
    url,
    finalUrl: null,
    apiStatus: null,
    httpStatus: null,
    accessSucceeded: null,
    javascriptExecuted: false,
    error: null,
    dataRequests: [],
    javascriptErrors: 0,
  };
  const pending = new Map();
  let priceRequestId;
  let priceBodyPromise;
  const priceProbe = probePrice ? { state: "response_not_observed" } : undefined;
  if (priceProbe) report.priceProbe = priceProbe;
  let sequence = 0;
  let sessionId;
  let frameId;
  let documentResponse;
  let stage = "api";
  const requests = new Map();
  const methods = new Map();
  const stop = (error) => {
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  };
  const timeout = () => {
    stop(signal.reason);
    socket.terminate();
  };
  signal.addEventListener("abort", timeout, { once: true });
  socket.on("error", () => stop(new Error("network")));
  socket.on("close", () => stop(new Error("network")));
  socket.on("message", (data) => {
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      stop(new Error("render_invalid_cdp_message"));
      return;
    }
    if (!message || typeof message !== "object") return;
    const { id, result, error, method, params, sessionId: eventSession } = message;
    if (id !== undefined) {
      const operation = pending.get(id);
      pending.delete(id);
      if (error) operation?.reject(new Error(`render_${operation.method}_${error.code}`));
      else operation?.resolve(result);
      return;
    }
    if (!sessionId || eventSession !== sessionId || !params) return;
    if (method === "Runtime.exceptionThrown") report.javascriptErrors++;
    if (method === "Network.requestWillBeSent") {
      if (methods.size < 200) methods.set(params.requestId, params.request.method);
    }
    if (
      method === "Network.loadingFailed" &&
      priceRequestId &&
      params.requestId === priceRequestId
    ) {
      priceProbe.state = "response_loading_failed";
    }
    if (
      method === "Network.loadingFinished" &&
      priceRequestId &&
      params.requestId === priceRequestId &&
      !priceBodyPromise
    ) {
      priceBodyPromise = (async () => {
        try {
          if (params.encodedDataLength > 128_000) {
            priceProbe.state = "response_too_large";
            return;
          }
          const { body, base64Encoded } = await send(
            "Network.getResponseBody",
            { requestId: params.requestId },
            sessionId,
          );
          if (typeof body !== "string" || body.length > 128_000) {
            priceProbe.state = "response_body_unavailable";
            return;
          }
          const json = JSON.parse(
            base64Encoded ? Buffer.from(body, "base64").toString("utf8") : body,
          );
          priceProbe.shape = priceShape(json);
          priceProbe.bodyReadMs = Math.round(performance.now() - started);
          priceProbe.state = "json_shape_captured";
        } catch (error) {
          priceProbe.state = "response_body_unavailable";
          priceProbe.reason =
            error instanceof SyntaxError ? "invalid_json" : supplierPageIssue(error, signal);
        }
      })();
    }
    if (method !== "Network.responseReceived") return;
    const response = params.response;
    if (params.type === "Document" && params.frameId === frameId) {
      documentResponse = response;
      report.documentResponseMs = Math.round(performance.now() - started);
      progress(`document HTTP ${response.status} after ${report.documentResponseMs} ms ${url}`);
    }
    if (!["XHR", "Fetch"].includes(params.type) || !/^https?:/.test(response.url)) return;
    const candidate = {
      url: safeUrl(response.url),
      method: methods.get(params.requestId) ?? null,
      queryKeys: [...new Set(new URL(response.url).searchParams.keys())].sort(),
      status: response.status,
      mimeType: response.mimeType,
    };
    if (
      probePrice &&
      !priceRequestId &&
      candidate.url === priceUrl &&
      candidate.method === "POST"
    ) {
      priceRequestId = params.requestId;
      priceProbe.httpStatus = candidate.status;
      priceProbe.responseMs = Math.round(performance.now() - started);
      priceProbe.state = "response_observed";
      progress(`price response HTTP ${candidate.status}`);
    }
    if (requests.size < 100) requests.set(JSON.stringify(candidate), candidate);
  });
  let command;
  function send(method, params = {}, session) {
    if (method !== "Network.getResponseBody") command = method;
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { method, resolve, reject });
      socket.send(JSON.stringify({ id, method, params, sessionId: session }), (error) => {
        if (error) {
          pending.delete(id);
          reject(new Error("network"));
        }
      });
    });
  }

  let html = "";
  try {
    signal.throwIfAborted();
    await new Promise((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
      socket.once("close", () => reject(new Error("network")));
      socket.once("unexpected-response", (_request, response) => {
        report.apiStatus = response.statusCode;
        response.destroy();
        reject(new Error(`http_${response.statusCode}`));
      });
    });
    report.apiStatus = 101;
    stage = "cdp_setup";
    progress(`CDP connected ${url}`);
    const { targetInfos } = await send("Target.getTargets");
    const existing = targetInfos.find((target) => target.type === "page");
    const { targetId } = existing ?? (await send("Target.createTarget", { url: "about:blank" }));
    ({ sessionId } = await send("Target.attachToTarget", { targetId, flatten: true }));
    const page = (method, params) => send(method, params, sessionId);
    await page("Page.enable");
    await page("Network.enable");
    await page("Runtime.enable");
    ({
      frameTree: {
        frame: { id: frameId },
      },
    } = await page("Page.getFrameTree"));
    stage = "navigation";
    progress(`navigate ${url}`);
    const navigation = await page("Page.navigate", { url });
    if (navigation.errorText && !documentResponse) throw new Error("network");

    report.navigationCommandMs = Math.round(performance.now() - started);
    stage = "render";
    progress(`wait for JavaScript DOM ${url}`);
    const deadline = performance.now() + (probePrice ? 15_000 : 10_000);
    while (performance.now() < deadline) {
      const evaluation = await page("Runtime.evaluate", {
        expression:
          "({ url: location.href, state: document.readyState, html: document.documentElement?.outerHTML })",
        returnByValue: true,
      });
      const snapshot = evaluation.result?.value;
      if (snapshot?.html && snapshot.state !== "loading" && /^https?:/.test(snapshot.url)) {
        report.finalUrl = safeUrl(snapshot.url);
        if (!report.javascriptExecuted) {
          report.firstDomMs = Math.round(performance.now() - started);
          progress(`JavaScript DOM snapshot after ${report.firstDomMs} ms ${url}`);
        }
        report.javascriptExecuted = true;
        if (report.finalUrl.replace(/\/$/, "") !== safeUrl(url).replace(/\/$/, ""))
          throw new Error("redirect_blocked");
        html = snapshot.html;
        const parsed = ready(html);
        if (priceProbe && parsed) {
          priceProbe.firstParsedMs ??= Math.round(performance.now() - started);
          priceProbe.latestParsedVariantCount = parsed.variants?.length ?? 0;
          priceProbe.latestParsedPriceCount =
            parsed.variants?.filter((variant) => variant.price).length ?? 0;
          const visibleText = html
            .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
            .replace(/<[^>]*>/g, " ");
          priceProbe.visibleSkuPackageMarker =
            /11880-H08W1-F-\d+(?:\.\d+)?\s*(?:ug|μg|µg|mg|mL)/i.test(visibleText);
          priceProbe.visibleCurrencyMarker = /(?:[¥￥]|&yen;|&#165;|\bCNY\s*)\s*\d/i.test(
            visibleText,
          );
          if (parsed.variants?.length)
            priceProbe.firstVariantMs ??= Math.round(performance.now() - started);
        }
        if ((!probePrice && parsed) || documentResponse?.status >= 400) break;
      }
      await delay(500, undefined, { signal });
    }
    if (probePrice && priceBodyPromise) await priceBodyPromise;
    if (!html) throw new Error("render_empty");
  } catch (error) {
    report.error = { stage, command, reason: supplierPageIssue(error, signal) };
  } finally {
    signal.removeEventListener("abort", timeout);
    socket.terminate();
    report.elapsedMs = Math.round(performance.now() - started);
    report.dataRequests = [...requests.values()];
    report.httpStatus = documentResponse?.status ?? null;
    if (report.httpStatus !== null) {
      report.accessSucceeded = report.httpStatus >= 200 && report.httpStatus < 300;
      if (!report.accessSucceeded)
        report.error = { stage: "navigation", reason: `http_${report.httpStatus}` };
    }
  }
  if (
    !report.error &&
    /captcha|verify you are human|验证您是人类/i.test(
      html
        .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
        .replace(/<[^>]+>/g, " ")
        .slice(0, 1200),
    )
  ) {
    report.accessSucceeded = false;
    report.error = { stage: "navigation", reason: "http_challenge" };
  }
  progress(
    `page done ${report.elapsedMs} ms HTTP ${report.httpStatus ?? "unknown"} ${report.error ? `${report.error.stage}/${report.error.reason}` : "snapshot captured"} ${url}`,
  );
  return { html, report };
}

const productFields = ({ name, sku, url, variants }) => ({
  name,
  sku,
  url,
  variants: variants
    .map(({ size, price, quote }) => ({ size, price: price ?? null, quote: quote ?? false }))
    .sort((a, b) => a.size.localeCompare(b.size)),
});

async function run({ url, detail, target, vendor, probePrice }) {
  const started = performance.now();
  const signal = AbortSignal.timeout(attemptLimitMs);
  const parseDetail = (html, link) => {
    const product = readProteinDetail(html, link, target, vendor);
    return detail && product?.sku.toUpperCase() !== "11880-H08W1-F" ? null : product;
  };
  const linksFrom = (html) => catalogDetails(html, target, vendor);
  const entry = await render(
    url,
    (html) => (detail ? parseDetail(html, url) : linksFrom(html).length > 0),
    signal,
    { probePrice },
  );
  const links = entry.report.error ? [] : detail ? [url] : linksFrom(entry.html);
  const pages = [entry.report];
  const rows = [];
  const detailRows = [];
  if (!entry.report.error && !detail)
    rows.push(...readCatalogProducts(entry.html, url, target, vendor));

  // Match the production first-page detail limit. Keep all discovered links in the report.
  progress(`discovered ${links.length} ${vendor} ${target}`);
  for (const [index, link] of links.slice(0, 12).entries()) {
    if (signal.aborted) break;
    if (!detail) progress(`detail ${index + 1}/${Math.min(12, links.length)} ${vendor} ${target}`);
    const page = detail ? entry : await render(link, (html) => parseDetail(html, link), signal);
    if (!detail) pages.push(page.report);
    if (page.report.error) continue;
    const row = parseDetail(page.html, link);
    if (row) detailRows.push(row);
    else page.report.error = { stage: "parse", reason: "parse_failed" };
  }
  const products = mergeProducts([...detailRows, ...rows])
    .map(productFields)
    .sort((a, b) => a.sku.localeCompare(b.sku));
  const noResults =
    !entry.report.error &&
    !detail &&
    !links.length &&
    />\s*(?:暂无(?:相关)?产品|未找到(?:相关)?产品|No products found)[。.!]?\s*</i.test(entry.html);
  const errorStage = signal.aborted
    ? "attempt_timeout"
    : (entry.report.error?.stage ?? pages.find((page) => page.error)?.error.stage);
  const state = noResults
    ? "no_search_results"
    : products.length
      ? products.length >= (detail ? 1 : 2) && !errorStage
        ? "success"
        : "partial"
      : errorStage
        ? errorStage === "attempt_timeout"
          ? errorStage
          : `${errorStage}_failed`
        : /<h1\b/i.test(entry.html)
          ? "parse_failed"
          : "render_failed";
  return {
    state,
    timedOut: signal.aborted,
    elapsedMs: Math.round(performance.now() - started),
    pages,
    productContentFound: products.length > 0,
    discoveredCount: links.length,
    parsedCount: products.length,
    detailParsedCount: detailRows.length,
    links,
    products,
    interfaceAssessment: pages.some((page) => page.dataRequests.length)
      ? "candidates_observed_public_access_stability_and_permission_unverified"
      : "no_candidates_observed",
  };
}

function acquireReport(path) {
  const lock = `${path}.lock`;
  const fd = openSync(lock, "wx", 0o600);
  closeSync(fd);
  const release = () => unlinkSync(lock);
  process.once("exit", release);
  process.once("SIGINT", () => process.exit(130));
  process.once("SIGTERM", () => process.exit(143));
  // Earlier versions wrote directly via shell redirection. Check for that writer too.
  if (existsSync(path)) {
    let result;
    try {
      result = execFileSync("lsof", ["-F", "pa", path], { encoding: "utf8" });
    } catch (error) {
      if (error.status !== 1 || error.stdout?.trim() || error.stderr?.trim()) throw error;
    }
    if (result && /^a[wu]$/m.test(result)) {
      throw new Error("Report already has an active writer. Let the existing run finish.");
    }
  }
}

function scenarioKey({ vendor, target, detail, probePrice }) {
  return JSON.stringify([vendor, target, detail, Boolean(probePrice)]);
}

async function runSafely(scenario) {
  const started = performance.now();
  try {
    return await run(scenario);
  } catch (error) {
    const reason = error instanceof Error ? error.name : "unknown";
    progress(`unexpected script error ${reason}`);
    return {
      state: "script_failed",
      elapsedMs: Math.round(performance.now() - started),
      reason,
      pages: [],
      discoveredCount: null,
      parsedCount: null,
      links: [],
      products: [],
    };
  }
}

async function main() {
  if (!options.report) {
    progress(
      "Pass --report /path/to/results.jsonl to resume safely. Do not redirect stdout into that file.",
    );
    return 2;
  }
  const requested = resolve(options.report);
  const path = existsSync(requested) ? realpathSync(requested) : requested;
  acquireReport(path);
  const completed = new Set(
    existsSync(path)
      ? readFileSync(path, "utf8")
          .split(/\r?\n/)
          .filter((line) => line.trim())
          .map((line) => scenarioKey(JSON.parse(line)))
      : [],
  );
  const requestedScenarios = options["probe-sino-price"]
    ? [{ ...scenarios[0], probePrice: true }]
    : scenarios;
  const remaining = requestedScenarios.filter((scenario) => !completed.has(scenarioKey(scenario)));
  progress(
    `${remaining.length} pending, ${requestedScenarios.length - remaining.length} already recorded`,
  );
  if (!remaining.length) return 0;
  if (!account || !token) {
    progress(
      "Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (Browser Run - Edit). No API requests were made.",
    );
    return 2;
  }
  ({ default: WebSocket } = await import("ws"));
  let exitCode = 0;
  for (const scenario of remaining) {
    const { vendor, target, probePrice } = scenario;
    progress(
      `start ${vendor} ${target}${probePrice ? " price probe" : scenario.detail ? " detail" : " catalog"}`,
    );
    const initial = await runSafely(scenario);
    const repeats = [];
    if (!probePrice && initial.state === "success") {
      for (let index = 0; index < 5; index++) {
        progress(`repeat ${index + 1}/5 ${vendor} ${target}`);
        repeats.push(await runSafely(scenario));
      }
    }
    const successfulRepeats = repeats.filter((attempt) => attempt.state === "success");
    const signature = (attempt) => JSON.stringify([attempt.products, [...attempt.links].sort()]);
    appendFileSync(
      path,
      JSON.stringify({
        ...scenario,
        initial,
        repeats,
        repeatSuccessRate: repeats.length ? successfulRepeats.length / repeats.length : null,
        repeatMatchesInitial: repeats.length
          ? successfulRepeats.filter((attempt) => signature(attempt) === signature(initial)).length
          : null,
      }) + "\n",
      { mode: 0o600 },
    );
    progress(
      `recorded ${vendor} ${target} ${initial.state}: ${initial.discoveredCount} found, ${initial.parsedCount} parsed, ${initial.elapsedMs} ms`,
    );
    if (initial.state === "script_failed" || initial.pages[0]?.error?.stage === "api") exitCode = 1;
  }
  return exitCode;
}

try {
  process.exitCode = await main();
} catch (error) {
  progress(error.code === "EEXIST" ? "Report has a run lock." : error.message);
  process.exitCode = 2;
}

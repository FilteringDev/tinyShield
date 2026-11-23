// Harvest script for Chrome DevTools MCP `evaluate_script` (format: function).
// It collects final metrics from the current page after load. It doesn't sample
// anything, and it only reads entries the browser has already buffered.
async () => {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  if (document.readyState !== 'complete') {
    await new Promise(resolve => addEventListener('load', resolve, { once: true }));
  }
  // Let late LCP candidates and long tasks after load land in the buffer.
  await sleep(500);

  const observed = type => new Promise(resolve => {
    const entries = [];
    try {
      const observer = new PerformanceObserver(list => entries.push(...list.getEntries()));
      observer.observe({ type, buffered: true });
      setTimeout(() => { observer.disconnect(); resolve(entries); }, 50);
    } catch {
      resolve(null);
    }
  });
  const round = value => (typeof value === 'number' ? Math.round(value * 1000) / 1000 : value);

  const nav = performance.getEntriesByType('navigation')[0];
  const fcp = performance.getEntriesByName('first-contentful-paint')[0];
  const [lcpEntries, longtasks, loafs] = await Promise.all([
    observed('largest-contentful-paint'),
    observed('longtask'),
    observed('long-animation-frame'),
  ]);
  const lcp = lcpEntries && lcpEntries.length ? lcpEntries[lcpEntries.length - 1] : null;
  const ltDurations = (longtasks ?? []).map(entry => entry.duration);

  let loafScriptMs = 0;
  let loafExtensionScriptMs = 0;
  const loafScripts = [];
  for (const frame of loafs ?? []) {
    for (const script of frame.scripts ?? []) {
      loafScriptMs += script.duration;
      const source = script.sourceURL || '';
      if (!source.startsWith('http')) loafExtensionScriptMs += script.duration;
      loafScripts.push({
        invoker: script.invoker,
        source: source.slice(0, 120),
        duration: round(script.duration),
      });
    }
  }

  const resources = performance.getEntriesByType('resource');
  const frames = [window, ...Array.from(document.querySelectorAll('iframe'), el => el.contentWindow)]
    .map((w, index) => {
      try {
        const ts = w.__ts ?? null;
        const body = w.performance.getEntriesByName('ts:body')[0];
        const injectMark = w.performance.getEntriesByName('ts:inject-start')[0];
        return {
          index,
          path: w.location.pathname + w.location.search,
          injected: Boolean(ts),
          tsCount: ts ? ts.count : 0,
          injectStart: round(ts ? ts.injectStart : injectMark ? injectMark.startTime : null),
          bodyDuration: round(ts ? ts.bodyDuration : body ? body.duration : null),
          markVisible: Boolean(injectMark),
        };
      } catch (error) {
        return { index, error: String(error) };
      }
    });

  // Fixed workload timed after metrics are final, used to confirm the CPU throttle rate.
  const calibStart = performance.now();
  let acc = 0;
  for (let i = 0; i < 2e6; i++) acc = (acc * 31 + i) | 0;
  const calibMs = performance.now() - calibStart;

  return {
    url: location.href,
    calibMs: round(calibMs),
    calibAcc: acc,
    timeOrigin: performance.timeOrigin,
    navType: nav?.type,
    htmlTransferSize: nav?.transferSize,
    resourceCount: resources.length,
    resourceTransferBytes: resources.reduce((sum, entry) => sum + entry.transferSize, 0),
    resourcesFromCache: resources.filter(entry => entry.transferSize === 0).length,
    dclEnd: round(nav?.domContentLoadedEventEnd),
    loadEnd: round(nav?.loadEventEnd),
    responseEnd: round(nav?.responseEnd),
    fcp: round(fcp?.startTime ?? null),
    lcp: round(lcp ? lcp.startTime : null),
    longtaskSupported: longtasks !== null,
    longtaskCount: ltDurations.length,
    longtaskSum: round(ltDurations.reduce((a, b) => a + b, 0)),
    tbt: round(ltDurations.reduce((a, b) => a + Math.max(0, b - 50), 0)),
    longestTask: round(ltDurations.length ? Math.max(...ltDurations) : 0),
    loafSupported: loafs !== null,
    loafCount: (loafs ?? []).length,
    loafScriptMs: round(loafScriptMs),
    loafNonHttpScriptMs: round(loafExtensionScriptMs),
    loafScripts: loafScripts.slice(0, 20),
    frames,
    visibility: document.visibilityState,
  };
}

import type { MorningReportData, TelemetrySample } from "./types.js";

type Vital = "heapUsedMB" | "activeHandles";
const color = { heapUsedMB: "#55e2bb", activeHandles: "#7abaff" };

function series(points: TelemetrySample[], key: Vital, start: number, end: number, y: (n: number) => number) {
  if (!points.length) return "";
  const coords = points.map((s, i) => {
    const x = start + (end - start) * i / Math.max(points.length - 1, 1);
    return { x, y: y(s[key]), value: s[key], pid: s.pid };
  });
  const d = coords.map(({ x, y, pid }, i) => `${pid === coords[i - 1]?.pid ? "L" : "M"}${x},${y}`).join(" ");
  const dots = coords.filter((_, i) => points.length < 60 || i === points.length - 1).map(p =>
    `<circle cx="${p.x}" cy="${p.y}" r="3.8"><title>${key} · ${+p.value.toFixed(3)}</title></circle>`);
  return `<g fill="${color[key]}"><path d="${d}" stroke="${color[key]}" fill="none" stroke-width="2.8"/>${dots.join("")}</g>`;
}

function trace(data: MorningReportData, key: Vital, top: number) {
  const { samples, confirmations } = data;
  const isHeap = key === "heapUsedMB";
  const after = confirmations[isHeap ? "invoices" : "webhooks"] ?? [];
  const values = [...samples, ...after].map(s => s[key]);
  if (!values.length) return "";
  const low = Math.floor(Math.min(...values));
  const high = Math.ceil(Math.max(...values)) + 1;
  const y = (v: number) => top + 72 * (high - v) / (high - low);
  const label = isHeap ? "Heap · MB" : "Handles";
  return `<text x="14" y="${top + 36}" fill="${color[key]}">${label}</text>
    <text x="123" y="${top + 4}" text-anchor="end">${high}</text>
    <text x="123" y="${top + 76}" text-anchor="end">${low}</text>
    ${series(samples, key, 148, 528, y)}
    ${after.length ? series(after, key, 662, 1082, y) : `<text x="698" y="${top + 38}">No confirmation samples</text>`}`;
}

function recoveryMarkers({ samples, state }: MorningReportData) {
  return state.recoveries.map((time, i) => {
    const n = samples.filter(sample => sample.timestamp < time).length;
    const x = n === samples.length ? 581 : 148 + 380 * Math.max(n - 0.5, 0) / Math.max(1, samples.length - 1);
    const label = i ? "" : `<text x="${Math.max(x - 9, 305)}" y="23" text-anchor="end">PULL-THE-PLUG CRASH &amp; RESUME</text>`;
    return `<g fill="#ffbd76">${label}<path d="M${x} 33V236" stroke="#ffbd76" stroke-dasharray="5 5"/>
      <title>Resumed ${new Date(time).toISOString()}</title></g>`;
  }).join("");
}

export function vitals(data: MorningReportData) {
  const confirmed = data.state.attempts.some(a => a.status === "verified");
  const label = confirmed ? "POST-PATCH CONFIRMATION FLATLINE" : "POST-PATCH CONFIRMATION";
  return `<section class="panel"><div class="row"><h2>Vital signs</h2>
    <span class="tag">${data.samples.length} soak cycles &nbsp; / &nbsp; ${data.samples.at(-1)?.requests ?? 0} requests</span></div>
    <div class="scroll"><svg viewBox="0 0 1110 276" role="img" aria-label="ECG of heapUsedMB and activeHandles during soak and confirmation">
    <defs><pattern id="grid" width="19" height="18" patternUnits="userSpaceOnUse">
    <path d="M19 0H0V18" fill="none" stroke="#25404a" stroke-width="1"/></pattern></defs>
    <rect x="138" y="36" width="957" height="198" fill="url(#grid)"/>
    <path d="M138 135H1095" stroke="#2c404a"/>
    ${recoveryMarkers(data)}
    <path d="M618 33V236" stroke="#55e2bb" stroke-dasharray="5 5"/>
    <text x="634" y="23" fill="#55e2bb">${label}</text>
    ${trace(data, "heapUsedMB", 48)}${trace(data, "activeHandles", 151)}
    <text x="146" y="261">01 / MIXED TRAFFIC</text><text x="661" y="261">02 / ISOLATED PROBES</text>
    </svg></div><p>Samples are spaced by cycle. Each confirmation starts a fresh service. Heap tracks invoices, handles track webhooks.</p></section>`;
}

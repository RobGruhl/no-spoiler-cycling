/**
 * Rough riding time along a course, for the play button and the "about N min" lines.
 *
 * General figures for a professional bunch on open roads, by slope: about 45 km/h on the flat
 * (42 for women's races), 24 at 5%, 19 at 8%, 13 at 15%, and up to 1.55 times the flat speed downhill.
 * Nothing here comes from the race being watched, its timing or its result.
 *
 * `ridePace` is also written into the page as text, so it stands alone: no imports, no outer names.
 */
export const FLAT_KMH = { men: 45, women: 42 };

/** Hours from the start to each point of the line. `km` and `z` (meters) are the route's columns. */
export function ridePace(km, z, flat) {
  const n = km.length, last = km[n - 1], hours = [0];
  const height = k => { let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; km[m] <= k ? a = m : b = m; } return z[a] + (z[b] - z[a]) * Math.min(1, Math.max(0, (k - km[a]) / (km[b] - km[a] || 1))); };
  for (let i = 1; i < n; i++) {
    const a = Math.max(0, km[i - 1] - .2), b = Math.min(last, km[i] + .2), g = (height(b) - height(a)) / (b - a || 1) / 10;
    const v = g > 0 ? flat / (1 + .17 * g) : flat * Math.min(1.55, 1 - .09 * g);
    hours.push(hours[i - 1] + (km[i] - km[i - 1]) / v);
  }
  return hours;
}

/**
 * Stretches where the course itself suggests a lull, as [from, to] in km ridden: at least 10 km with no
 * listed climb or sprint close by and no steep ramp or fast descent, after the first 12 km and before the last quarter.
 * It reads the course alone. A race can come alive anywhere, and the page says so.
 */
export function quietStretches(r) {
  if (r.lapKm || r.level === 'order') return [];
  const total = r.publishedKm, f = total / r.km[r.km.length - 1], stop = total - Math.max(30, total * .25), busy = [[0, 12], [stop, total]];
  for (const m of r.marks) busy.push(m.t === 'climb' ? [(m.from ?? m.km - 2) - 2, m.km + 3] : [m.km - 5, m.km + 1]);
  // 5% or more for 600 m or more, up or down
  let from = null;
  for (let i = 0, j = 0; i < r.km.length; i++) {
    while (r.km[j] < r.km[i] - .6) j++;
    const d = r.km[i] - r.km[j], steep = d > .3 && Math.abs(r.z[i] - r.z[j]) / d / 10 >= 5;
    if (steep && from == null) from = r.km[j];
    if (!steep && from != null) { busy.push([from * f - .5, r.km[i] * f + .5]); from = null; }
  }
  busy.sort((a, b) => a[0] - b[0]);
  const out = []; let at = 0;
  for (const [a, b] of busy) { if (a - at >= 10) out.push([Math.round(at * 10) / 10, Math.round(a * 10) / 10]); at = Math.max(at, b); }
  return out;
}

/**
 * Route views — pure functions: one route file (data/routes/*.json) in, one SVG string out.
 *
 *   map()    top-down course map        side()   height against distance
 *   ribbon() the course as a 3D wall    strip()  places in order, when no line is known
 *
 * The same file runs in Node (generate-race-details.js, through lib/race-routes.js) and in
 * the browser, where a page with the ribbon open imports it to turn the ribbon. So: no imports,
 * no Node APIs, no colours except CSS variables and the slope palette.
 *
 * Every drawing is an AFFINE function of (lon, lat, km, height), and carries that function
 * in data-p so the "km left" marker can be placed on any view without redrawing it:
 *   x = a0 + a1*lon + a2*lat + a3*km        y = b0 + b1*lon + b2*lat + b3*height
 */

/**
 * ONE SCALE FOR THE SEASON. Every ribbon, side view and mini profile draws a meter of height
 * the same, and colors a slope the same, so a sprint stage looks flat beside a mountain stage.
 * The full height of a drawing is `fullM` above the stage's own lowest point, set by famous
 * mountain stages (figures and sources in docs/route-views.md): the Galibier rises about
 * 1,900 m from the valley on the 2026 Tour's stage 20, the Stelvio 1,824 m from Prato.
 * A stage that goes beyond it gets a taller drawing, never a different scale.
 * The darkest slope color starts at 14%: the upper half of the Angliru averages 15%.
 */
export const SEASON_SCALE = { fullM: 2000, side: { s: 190, l: 340 }, ribbon: { s: 230, l: 400 }, mini: 72 };
const BODY = 8; // px under the lowest point, so a flat day is still a solid shape
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const R = n => Math.round(n * 10) / 10;
const lerp = (xs, ys, x) => { if (x <= xs[0]) return ys[0]; const n = xs.length - 1; if (x >= xs[n]) return ys[n]; let a = 0, b = n; while (b - a > 1) { const m = (a + b) >> 1; xs[m] <= x ? a = m : b = m; } return ys[a] + (ys[b] - ys[a]) * (x - xs[a]) / (xs[b] - xs[a] || 1); };
const at = (r, km) => [lerp(r.km, r.ll.map(p => p[0]), km), lerp(r.km, r.ll.map(p => p[1]), km)];
const txt = (x, y, s, o = {}) => `<text x="${R(x)}" y="${R(y)}" font-size="${o.size || 12}" font-weight="${o.w || 500}" fill="${o.fill || 'var(--ink)'}" text-anchor="${o.a || 'start'}"${o.halo === false ? '' : ` stroke="var(--halo)" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke"`}>${esc(s)}</text>`;
const tw = (s, size) => s.length * size * .56;
const nice = v => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 5, 10].map(k => k * p).filter(k => k <= v).pop(); };
const CANVAS_FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif", FONT = `font-family="${CANVAS_FONT}"`;

// greedy label placing: first free spot wins, off the course line if possible
function placer(W, H, line) {
  const boxes = [];
  const hit = b => boxes.some(q => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]);
  const onLine = b => line ? line.reduce((n, p) => n + (p[0] > b[0] && p[0] < b[2] && p[1] > b[1] && p[1] < b[3] ? 1 : 0), 0) : 0;
  return { block: b => boxes.push(b),
    put(x, y, s, size, gap = 8, must = false) {
      const w = tw(s, size), h = size; let best = null;
      for (const g of [gap, gap + 9, gap + 20, gap + 34]) for (const [dx, dy, a] of [[1, 0, 'start'], [-1, 0, 'end'], [0, -1, 'middle'], [0, 1, 'middle'], [.75, -.75, 'start'], [.75, .75, 'start'], [-.75, -.75, 'end'], [-.75, .75, 'end']]) {
        const tx = x + dx * g, ty = y + dy * g + (dy > 0 ? h * .8 : dy < 0 ? 0 : h * .35), x0 = a === 'start' ? tx : a === 'end' ? tx - w : tx - w / 2, b = [x0 - 2, ty - h * .85, x0 + w + 2, ty + h * .25];
        if (b[0] < 4 || b[2] > W - 4 || b[1] < 4 || b[3] > H - 4 || hit(b)) continue;
        const c = onLine(b) * 1.6 + g * 1.1; if (!best || c < best.c) best = { c, tx, ty, a, b, far: g > gap + 9 };
      }
      if (!best || (!must && best.c > 24)) return null; boxes.push(best.b); return best;
    } };
}
function proj(box, W, maxH) {
  const k = Math.cos((box[1] + box[3]) / 2 * Math.PI / 180), w = (box[2] - box[0]) * k, h = box[3] - box[1];
  let s = W / w, H = h * s, ox = 0; if (H > maxH) { H = maxH; s = H / h; const W0 = w * s; W = Math.max(W0, 300); ox = (W - W0) / 2; } // tall course: a narrower drawing, not empty sides
   const H0 = H; H = Math.max(H, 210); const oy = (H - H0) / 2;
  const f = p => [ox + (p[0] - box[0]) * k * s, oy + (box[3] - p[1]) * s]; f.W = W; f.H = H; f.m = s / 111200; f.p = [ox - box[0] * k * s, k * s, 0, 0, oy + box[3] * s, 0, -s, 0]; return f;
}
const path = (pts, f, close) => { let o = '', px, py; for (const p of pts) { const [x, y] = f(p).map(R); if (x === px && y === py) continue; o += (o ? 'L' : 'M') + x + ' ' + y; px = x; py = y; } return o + (close ? 'Z' : ''); };
const slice = (r, a, b) => [at(r, a), ...r.ll.filter((_, i) => r.km[i] > a && r.km[i] < b), at(r, b)];

// ---------- A. top-down map
function map(r, o = {}) {
  const f = proj(r.box, o.W || 360, o.maxH || 470), { W, H } = f, L = r.ll.map(f), P = placer(W, H, r.ll.map(f)), s = [], end = r.km[r.km.length - 1];
  const dash = r.level === 'approx' ? ' stroke-dasharray="7 3.5"' : '';
  s.push(`<rect width="${W}" height="${R(H)}" fill="var(--land)"/>`);
  if (r.ctx.water.length) s.push(`<path d="${r.ctx.water.map(w => w.map(k => path(k, f, 1)).join('')).join('')}" fill="var(--sea)" fill-rule="evenodd"/>`);
  s.push(`<path d="${r.ctx.roads.map(k => path(k, f)).join('')}" fill="none" stroke="var(--road)" stroke-width="1.1"/>`);
  const d = path(r.ll, f);
  s.push(`<path d="${d}" fill="none" stroke="var(--halo)" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><path class="rv-base" d="${d}" fill="none" stroke="var(--ink)" stroke-width="3" stroke-linejoin="round"${dash}/><path class="rv-togo" fill="none" stroke="var(--ink)" stroke-width="3" stroke-linejoin="round"${dash}/>`);
  const climbs = r.marks.filter(m => m.t === 'climb');
  for (const c of climbs) if (c.from != null) s.push(`<path data-k="${c.km}" d="${path(slice(r, c.from, c.km), f)}" fill="none" stroke="var(--red)" stroke-width="4.6" stroke-linejoin="round" stroke-linecap="round"/>`);
  // direction arrows
  const n = Math.max(5, Math.min(13, Math.round(L.reduce((a, p, i) => i ? a + Math.hypot(p[0] - L[i - 1][0], p[1] - L[i - 1][1]) : 0, 0) / 95)));
  for (let i = 0; i < n; i++) { const k = end * (i + .55) / n, a = f(at(r, k - end * .002)), b = f(at(r, k + end * .002)), g = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, m = f(at(r, k)); s.push(`<path d="M-3.4-4.2L4.4 0L-3.4 4.2Z" fill="var(--ink)" stroke="var(--halo)" stroke-width="1.6" paint-order="stroke" transform="translate(${R(m[0])} ${R(m[1])}) rotate(${R(g)})"/>`); }
  const S = f(r.ll[0]), F = f(r.ll[r.ll.length - 1]), same = Math.hypot(S[0] - F[0], S[1] - F[1]) < 14, lab = [];
  P.block([S[0] - 7, S[1] - 7, S[0] + 7, S[1] + 7]); P.block([F[0] - 7, F[1] - 7, F[0] + 7, F[1] + 7]);
  P.block([0, H - 28, W * .42, H]);
  const say = (x, y, t, size, w, fill, must, gap) => { const q = P.put(x, y, t, size, gap, must); if (q) { if (q.far) lab.push(`<path d="M${R(x)} ${R(y)}L${R(q.tx)} ${R(q.ty - size * .3)}" stroke="${fill}" stroke-width=".8" opacity=".6"/>`); lab.push(txt(q.tx, q.ty, t, { size, w, a: q.a, fill })); } };
  if (same) say(F[0], F[1], 'Start and finish', 13, 750, 'var(--ink)', 1, 11); else { say(S[0], S[1], 'Start', 13, 750, 'var(--ink)', 1, 11); say(F[0], F[1], 'Finish', 13, 750, 'var(--ink)', 1, 11); }
  const tops = {}; for (const c of climbs) { const p = f(at(r, c.km)), k = Object.keys(tops).find(k => tops[k].c.name === c.name && Math.hypot(tops[k].p[0] - p[0], tops[k].p[1] - p[1]) < 18); if (k) { tops[k].n++; continue; } tops[Object.keys(tops).length] = { p, c, n: 1 }; }
  for (const k in tops) { const { p, c, n } = tops[k]; s.push(tri(p[0], p[1])); P.block([p[0] - 6, p[1] - 8, p[0] + 6, p[1] + 5]); say(p[0], p[1], n > 1 ? c.name + ` ×${n}` : c.name, 12, 650, 'var(--red)', 1, 10); }
  for (const [t, x, y] of r.ctx.towns) { const p = f([x, y]); if (climbs.some(c => c.name === t)) continue; if (p[0] < 6 || p[0] > W - 6 || p[1] < 6 || p[1] > H - 6) continue; const q = P.put(p[0], p[1], t, 11.5, 6); if (q) lab.push(`<circle cx="${R(p[0])}" cy="${R(p[1])}" r="2.2" fill="var(--ink2)"/>` + txt(q.tx, q.ty, t, { size: 11.5, a: q.a, fill: 'var(--ink2)' })); }
  s.push(`<circle cx="${R(S[0])}" cy="${R(S[1])}" r="5.5" fill="var(--halo)" stroke="var(--ink)" stroke-width="2.6"/>`, `<rect x="${R(F[0] - 5)}" y="${R(F[1] - 5)}" width="10" height="10" fill="var(--ink)" stroke="var(--halo)" stroke-width="1.6"/>`, ...lab);
  const km = nice(W * .26 / f.m / 1000), L0 = km * 1000 * f.m, by = H - 12;
  s.push(`<path d="M12 ${R(by - 4)}V${R(by)}H${R(12 + L0)}V${R(by - 4)}" fill="none" stroke="var(--halo)" stroke-width="4"/><path d="M12 ${R(by - 4)}V${R(by)}H${R(12 + L0)}V${R(by - 4)}" fill="none" stroke="var(--ink)" stroke-width="1.3"/>`, txt(18 + L0, by + 1, km + ' km', { size: 11 }));
  return svg(W, H, s, `Map of the course, ${name(r)}`, f.p).replace('<svg ', `<svg style="max-width:${Math.round(W)}px" `);
}
const tri = (x, y, c = 'var(--red)') => `<path d="M${R(x - 5.5)} ${R(y + 4)}L${R(x)} ${R(y - 6)}L${R(x + 5.5)} ${R(y + 4)}Z" fill="${c}" stroke="var(--halo)" stroke-width="1.6" paint-order="stroke"/>`;
const sig = n => +n.toPrecision(9);
const svg = (W, H, s, label, p) => `<svg viewBox="0 0 ${R(W)} ${R(H)}" role="img" aria-label="${esc(label)}" ${FONT}${p ? ` data-p="${p.map(sig).join(',')}"` : ''}>${s.join('')}</svg>`;
const name = r => r.title || r.id;

// ---------- B. side view
function side(r, o = {}) {
  const W = o.W || 360, big = W > 500, x0 = 34, x1 = W - 8, end = r.km[r.km.length - 1], zl = Math.min(...r.z), zh = Math.max(...r.z), m = SEASON_SCALE.side[big ? 'l' : 's'] / SEASON_SCALE.fullM;
  const C = r.marks.filter(m => m.t === 'climb'), rows = [[], [], []], late = [], X = k => x0 + (x1 - x0) * k / end, s = [];
  const labels = []; for (const c of C) { const t = c.short, w = tw(t, 11.5), a = Math.min(Math.max(X(c.km) - w / 2, 4), W - 4 - w), i = rows.findIndex(q => q.every(b => a > b[1] + 6 || a + w < b[0] - 6)); if (i < 0) continue; rows[i].push([a, a + w]); labels.push([c, t, a, 14 + i * 16]); }
  const top = 14 + 16 * rows.filter(q => q.length).length + 14, base = top + Math.max(34, (zh - zl) * m + BODY), H = base + 24, Y = z => base - BODY - (z - zl) * m;
  const area = (a, b) => { let d = `M${R(X(a))} ${R(base)}L${R(X(a))} ${R(Y(lerp(r.km, r.z, a)))}`; r.km.forEach((k, i) => { if (k > a && k < b) d += `L${R(X(k))} ${R(Y(r.z[i]))}`; }); return d + `L${R(X(b))} ${R(Y(lerp(r.km, r.z, b)))}L${R(X(b))} ${R(base)}Z`; };
  const st = [100, 200, 500].find(v => v * m >= 15) || 1000; for (let z = Math.ceil(zl / st) * st; Y(z) > top - 8; z += st) s.push(`<path d="M${x0} ${R(Y(z))}H${x1}" stroke="var(--road)" stroke-width=".8"/>`, txt(x0 - 4, Y(z) + 4, Math.round(z), { size: 11, a: 'end', fill: 'var(--ink2)', halo: false }));
  s.push(`<path d="${area(0, end)}" fill="var(--hill)"${r.level === 'approx' ? ' opacity=".55"' : ''}/>`);
  for (const c of C) if (c.from != null) s.push(`<path d="${area(c.from, c.km)}" fill="var(--red)"/>`);
  let d = ''; r.km.forEach((k, i) => d += (i ? 'L' : 'M') + R(X(k)) + ' ' + R(Y(r.z[i]))); s.push(`<path d="${d}" fill="none" stroke="var(--ink)" stroke-width="1.6" stroke-linejoin="round"/>`);
  for (const [c, t, a, y] of labels) { s.push(`<path d="M${R(X(c.km))} ${y + 4}V${R(Y(lerp(r.km, r.z, c.km)) - 2)}" stroke="var(--red)" stroke-width="1"/>`); late.push(txt(a, y, t, { size: 11.5, w: 650, fill: 'var(--red)' })); } s.push(...late);
  for (const m of r.marks) if (m.t === 'sprint') s.push(`<circle cx="${R(X(m.km))}" cy="${R(Y(lerp(r.km, r.z, m.km)))}" r="3.4" fill="var(--halo)" stroke="var(--ink)" stroke-width="1.8"/>`);
  const kt = end > 110 ? 25 : end > 50 ? 10 : 2; for (let k = 0; k <= end; k += kt) { if (k && X(end) - X(k) < 78) break; s.push(txt(X(k), base + 15, k, { size: 11, a: k ? 'middle' : 'start', fill: 'var(--ink2)', halo: false })); }
  s.push(txt(x1, base + 15, (r.lapKm ? r.lapKm.toFixed(1) + ' km lap' : r.publishedKm + ' km'), { size: 11, a: 'end', w: 700, halo: false }), `<path d="M${x0} ${R(base)}H${x1}" stroke="var(--ink)" stroke-width="1.2"/>`);
  const kx = (x1 - x0) / end;
  s.push(`<rect class="rv-veil" x="${x0}" y="${top - 4}" width="0" height="${base - top + 4}" fill="var(--halo)" opacity=".62"/>`);
  return svg(W, H, s, `Side view, ${name(r)}`, [x0, 0, 0, kx, base - BODY + zl * m, 0, 0, -m, zl - BODY / m]);
}

// ---------- C. ribbon
const SLOPE = [[-10, '#3f5f73'], [-6, '#6f8fa1'], [-2.5, '#a9bcc4'], [2, '#cfc6b4'], [4, '#e6bd8f'], [7, '#e08a55'], [10, '#d2402f'], [14, '#a30d24'], [99, '#5c0717']];
const shade = (hex, k) => '#' + [1, 3, 5].map(i => Math.max(0, Math.min(255, Math.round(parseInt(hex.substr(i, 2), 16) * k))).toString(16).padStart(2, '0')).join('');
// The line in km, east and north of the middle of the smallest circle around the course: the ribbon turns on that point.
function prep(r) {
  const la = r.ll.map(p => p[1]), lo = r.ll.map(p => p[0]), cy = (Math.min(...la) + Math.max(...la)) / 2, cx = (Math.min(...lo) + Math.max(...lo)) / 2, kx = Math.cos(cy * Math.PI / 180) * 111.32, ky = 111.2;
  const P = r.ll.map(p => [(p[0] - cx) * kx, (p[1] - cy) * ky]); let x = 0, y = 0, R = 0;
  for (let i = 0, f = .5; i < 600; i++, f *= .985) { let d = -1, q; for (const p of P) { const h = Math.hypot(p[0] - x, p[1] - y); if (h > d) { d = h; q = p; } } R = d; x += (q[0] - x) * f * .1; y += (q[1] - y) * f * .1; }
  for (const p of P) { p[0] -= x; p[1] -= y; } R = Math.max(...P.map(p => Math.hypot(p[0], p[1])));
  return { P, R, lon: cx + x / kx, lat: cy + y / ky, kx, ky };
}
function bestAngle(r) { const { P } = prep(r); let b = null; for (let a = 0; a < 360; a += 15) { const t = a * Math.PI / 180, q = P.map(([x, y]) => [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t)]), xs = q.map(p => p[0]), ys = q.map(p => p[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys), hz = r.z.reduce((s, z, i) => s + (z - r.z[0]) * q[i][1], 0); const sc = w / (h + .25 * w) + (hz > 0 ? .25 : 0) + (q[0][0] < q[q.length - 1][0] ? .08 : 0); if (!b || sc > b[1]) b = [a, sc]; } return b[0]; }

/**
 * Everything about a ribbon that does not change as it turns: one scale and one picture size that
 * fit every angle, so a turn never zooms or moves the page. ribbon() draws it as SVG at one angle
 * (the page as built); ribbonPaint() draws it on a canvas, fast enough to follow a finger.
 * `r` needs km, ll, z and marks only, which the page already holds for the slider.
 */
const TILT = .5, TOP = 62;
function ribbonModel(r, W = 360) {
  const big = W > 500, { P, R: rad, lon, lat, kx, ky } = prep(r), n = P.length, end = r.km[n - 1];
  const zl = Math.min(...r.z), vz = SEASON_SCALE.ribbon[big ? 'l' : 's'] / SEASON_SCALE.fullM, zg = zl - BODY / vz;
  const sc = Math.min((W - 30) / 2, big ? 360 : 400) / rad;
  let up = 0, down = 0;
  for (let a = 0; a < 360; a += 10) { const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180); for (let i = 0; i < n; i++) { const y = (P[i][0] * s + P[i][1] * c) * sc * TILT; up = Math.max(up, y + (r.z[i] - zg) * vz); down = Math.max(down, -y); } }
  const ox = W / 2, oy = TOP + up, H = oy + down + 24;
  // panels: about 300 pieces of wall, each one slope color
  const N = Math.min(big ? 320 : 240, n - 1), ix = [0], pan = [], grad = k => { const h = Math.max(.3, end / 260), a = Math.max(0, k - h), b = Math.min(end, k + h); return (lerp(r.km, r.z, b) - lerp(r.km, r.z, a)) / (b - a) / 10; };
  for (let i = 1; i < n; i++) if (r.km[i] - r.km[ix[ix.length - 1]] >= end / N || i === n - 1) ix.push(i);
  for (let i = 0; i < ix.length - 1; i++) { const a = ix[i], b = ix[i + 1], g = grad((r.km[a] + r.km[b]) / 2), dx = P[b][0] - P[a][0], dy = P[b][1] - P[a][1], d = Math.hypot(dx, dy) || 1; pan.push({ a, b, k: r.km[b], c: SLOPE.findIndex(q => g <= q[0]), dx: dx / d, dy: dy / d, mx: (P[a][0] + P[b][0]) / 2, my: (P[a][1] + P[b][1]) / 2, y: 0 }); }
  const G = nice(rad * 2 / 5), grid = []; for (let g = -Math.floor(rad / G) * G; g <= rad; g += G) { const h = Math.sqrt(Math.max(0, rad * rad - g * g)); grid.push([g, -h, g, h], [-h, g, h, g]); }
  // labels: start, climbs (one label for a hill climbed more than once), finish
  const C = r.marks.filter(m => m.t === 'climb'), fin = C.find(c => end - c.km < .25), gr = [], tags = [{ k: 0, t: 'Start', hot: false }];
  const pt = k => [lerp(r.km, P.map(v => v[0]), k), lerp(r.km, P.map(v => v[1]), k), lerp(r.km, r.z, k)];
  for (const c of C) { const p = pt(c.km), g = gr.find(g => Math.hypot(g.p[0] - p[0], g.p[1] - p[1]) * sc < 7); g ? g.c.push(c) : gr.push({ p, c: [c] }); }
  for (const g of gr) { const c = g.c[0], nm = g.c.length > 1 ? `${c.name} ×${g.c.length}` : c.short || c.name; tags.push({ k: c.km, t: g.c.includes(fin) ? nm.replace(/ \d$/, '') + ', finish' : nm, hot: true }); }
  if (!fin) tags.push({ k: end, t: 'Finish', hot: false });
  for (const t of tags) { t.p = pt(t.k); t.w = tw(t.t, 12); t.row = -1; }
  return { r, W, H, P, rad, sc, vz, zg, ox, oy, pan, grid, G, tags, kx, ky, lon, lat };
}
/** data-p for the angle: the same turn, tilt and lift as one affine map of lon, lat and height. */
function ribbonMap(m, az) {
  const ca = Math.cos(az * Math.PI / 180), sa = Math.sin(az * Math.PI / 180), { sc, kx, ky, lon, lat } = m, t = sc * TILT;
  return [m.ox + sc * (-lon * kx * ca + lat * ky * sa), sc * kx * ca, -sc * ky * sa, 0, m.oy + m.zg * m.vz + t * (lon * kx * sa + lat * ky * ca), -t * kx * sa, -t * ky * ca, -m.vz, m.zg];
}
// label places for an angle; a label keeps its row while it still fits, so names don't jump about during a turn
function ribbonTags(m, ca, sa) {
  const rows = [[], [], []], out = [];
  for (const t of m.tags) {
    const x = m.ox + (t.p[0] * ca - t.p[1] * sa) * m.sc, y = m.oy - (t.p[0] * sa + t.p[1] * ca) * m.sc * TILT - (t.p[2] - m.zg) * m.vz, a = Math.min(Math.max(x - t.w / 2, 4), m.W - 4 - t.w);
    const free = z => z.every(b => a > b[1] + 8 || a + t.w < b[0] - 8), i = t.row >= 0 && free(rows[t.row]) ? t.row : rows.findIndex(free);
    t.row = i; if (i < 0) continue; rows[i].push([a, a + t.w]); out.push({ x, y, a, ty: 14 + i * 16, t: t.t, hot: t.hot });
  }
  return out;
}
const LIT = SLOPE.map(([, c]) => Array.from({ length: 11 }, (_, i) => shade(c, .84 + .02 * i))), lit = (p, ca, sa) => LIT[p.c][Math.round(10 * Math.abs(p.dx * ca - p.dy * sa))];

function ribbon(r, o = {}) {
  const m = ribbonModel(r, o.W || 360), az = o.az ?? bestAngle(r), ca = Math.cos(az * Math.PI / 180), sa = Math.sin(az * Math.PI / 180), { P, sc, vz, zg, ox, oy, W, H } = m, s = [];
  const X = (x, y) => R(ox + (x * ca - y * sa) * sc), Y = (x, y) => oy - (x * sa + y * ca) * sc * TILT;
  s.push(`<ellipse cx="${R(ox)}" cy="${R(oy)}" rx="${R(m.rad * sc)}" ry="${R(m.rad * sc * TILT)}" fill="none" stroke="var(--road)" stroke-width=".7"/><path d="${m.grid.map(g => `M${X(g[0], g[1])} ${R(Y(g[0], g[1]))}L${X(g[2], g[3])} ${R(Y(g[2], g[3]))}`).join('')}" stroke="var(--road)" stroke-width=".7" fill="none"/>`);
  for (const p of m.pan) p.y = p.mx * sa + p.my * ca;
  for (const p of [...m.pan].sort((a, b) => b.y - a.y)) { const t = [], b = [], c = lit(p, ca, sa); for (let j = p.a; j <= p.b; j++) { const x = X(P[j][0], P[j][1]), y = Y(P[j][0], P[j][1]); t.push(`${x} ${R(y - (r.z[j] - zg) * vz)}`); b.push(`${x} ${R(y)}`); } s.push(`<g data-k="${p.k}"><path d="M${t.join('L')}L${b.reverse().join('L')}Z" fill="${c}" stroke="${c}" stroke-width=".6"/><path d="M${t.join('L')}" fill="none" stroke="var(--edge)" stroke-width="1.3" stroke-linecap="round"/></g>`); }
  const tags = ribbonTags(m, ca, sa), ink = t => t.hot ? 'var(--red)' : 'var(--ink)';
  for (const t of tags) s.push(`<path d="M${R(t.x)} ${t.ty + 4}V${R(t.y - 1)}" stroke="${ink(t)}" stroke-width="1"/>`);
  for (const t of tags) s.push(txt(t.a, t.ty, t.t, { size: 12, w: 650, fill: ink(t) }));
  s.push(txt(6, H - 6, `Grid ${m.G} km`, { size: 11, fill: 'var(--ink2)', halo: false }));
  return svg(W, H, s, `Ribbon view, ${name(r)}`, ribbonMap(m, az));
}

/**
 * The same picture on a canvas 2D context already scaled to W by H. `st`: { ink, ink2, red, road, edge, halo } as
 * plain colors, plus `k` (place on the line, km, or null before the slider moves) and `fade` (dim what is ridden).
 */
function ribbonPaint(ctx, m, az, st) {
  const ca = Math.cos(az * Math.PI / 180), sa = Math.sin(az * Math.PI / 180), { r, P, sc, vz, zg, ox, oy, W, H, pan } = m, n = P.length, t = sc * TILT;
  const X = m.X || (m.X = new Float32Array(n)), B = m.B || (m.B = new Float32Array(n)), T = m.T || (m.T = new Float32Array(n));
  for (let i = 0; i < n; i++) { const p = P[i]; X[i] = ox + (p[0] * ca - p[1] * sa) * sc; B[i] = oy - (p[0] * sa + p[1] * ca) * t; T[i] = B[i] - (r.z[i] - zg) * vz; }
  ctx.clearRect(0, 0, W, H); ctx.lineJoin = 'round'; ctx.globalAlpha = 1;
  ctx.strokeStyle = st.road; ctx.lineWidth = .7; ctx.beginPath(); ctx.ellipse(ox, oy, m.rad * sc, m.rad * t, 0, 0, 7);
  for (const g of m.grid) { ctx.moveTo(ox + (g[0] * ca - g[1] * sa) * sc, oy - (g[0] * sa + g[1] * ca) * t); ctx.lineTo(ox + (g[2] * ca - g[3] * sa) * sc, oy - (g[2] * sa + g[3] * ca) * t); } ctx.stroke();
  // far walls first. The list stays sorted from the last frame, so this is nearly free during a turn.
  for (const p of pan) p.y = p.mx * sa + p.my * ca;
  pan.sort((a, b) => b.y - a.y);
  let dim = false; ctx.lineWidth = 1.3; ctx.lineCap = 'round'; ctx.strokeStyle = st.edge;
  for (const p of pan) {
    const d = st.fade && st.k != null && p.k <= st.k; if (d !== dim) { ctx.globalAlpha = d ? .22 : 1; dim = d; }
    const a = p.a, b = p.b, o = X[b] >= X[a] ? .3 : -.3; // a hair of overlap hides the seams
    ctx.fillStyle = lit(p, ca, sa); ctx.beginPath(); ctx.moveTo(X[a] - o, B[a]); ctx.lineTo(X[a] - o, T[a]); for (let j = a + 1; j < b; j++) ctx.lineTo(X[j], T[j]); ctx.lineTo(X[b] + o, T[b]); ctx.lineTo(X[b] + o, B[b]); for (let j = b - 1; j > a; j--) ctx.lineTo(X[j], B[j]); ctx.fill();
    ctx.beginPath(); ctx.moveTo(X[a], T[a]); for (let j = a + 1; j <= b; j++) ctx.lineTo(X[j], T[j]); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.lineWidth = 1; const tags = ribbonTags(m, ca, sa);
  for (const g of tags) { ctx.strokeStyle = g.hot ? st.red : st.ink; ctx.beginPath(); ctx.moveTo(g.x, g.ty + 4); ctx.lineTo(g.x, g.y - 1); ctx.stroke(); }
  ctx.font = `650 12px ${CANVAS_FONT}`; ctx.lineWidth = 3.5; ctx.strokeStyle = st.halo; for (const g of tags) ctx.strokeText(g.t, g.a, g.ty);
  for (const g of tags) { ctx.fillStyle = g.hot ? st.red : st.ink; ctx.fillText(g.t, g.a, g.ty); }
  ctx.font = `500 11px ${CANVAS_FONT}`; ctx.fillStyle = st.ink2; ctx.fillText(`Grid ${m.G} km`, 6, H - 6);
  if (st.k == null) return null;
  let i = 0, j = n - 1; while (j - i > 1) { const q = (i + j) >> 1; r.km[q] <= st.k ? i = q : j = q; } const f = Math.min(1, Math.max(0, (st.k - r.km[i]) / (r.km[j] - r.km[i] || 1)));
  const x = X[i] + (X[j] - X[i]) * f, y = T[i] + (T[j] - T[i]) * f, g = B[i] + (B[j] - B[i]) * f;
  ctx.strokeStyle = ctx.fillStyle = st.red; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, g); ctx.lineTo(x, y - 22); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y - 22, 8, 0, 7); ctx.fill(); ctx.strokeStyle = st.halo; ctx.lineWidth = 3; ctx.stroke();
  return [x, y];
}
const legend = () => `<div class="rv-slope">${SLOPE.map(([, c]) => `<i style="background:${c}"></i>`).join('')}<span>steep down</span><span>flat</span><span>steep up, 14%+</span></div>`;

// ---------- mini profile, for stage lists and race rows
/**
 * mini(r, { W, label }) — a tiny side view on the season scale, with climbs in red. No text.
 * Returns '' for a file without heights (`order`), so nothing is drawn where nothing is known.
 * W: width in px (default 120). Height comes from the scale alone, 28 px at least, so a
 * mountain stage stands taller in a list than a flat one.
 */
function mini(r, o = {}) {
  if (!r || !r.z) return '';
  const W = o.W || 120, m = SEASON_SCALE.mini / SEASON_SCALE.fullM, zl = Math.min(...r.z), zh = Math.max(...r.z), end = r.km[r.km.length - 1], body = 4, H = Math.max(28, (zh - zl) * m + body + 2), base = H - .5;
  const X = k => W * k / end, Y = z => base - body - (z - zl) * m, step = end / W, pts = (a, b) => { const o = [[a, lerp(r.km, r.z, a)]]; for (let k = (Math.floor(a / step) + 1) * step; k < b; k += step) o.push([k, lerp(r.km, r.z, k)]); o.push([b, lerp(r.km, r.z, b)]); return o.map(([k, z]) => `L${R(X(k))} ${R(Y(z))}`).join(''); };
  const area = (a, b) => `M${R(X(a))} ${R(base)}${pts(a, b)}L${R(X(b))} ${R(base)}Z`;
  return `<svg class="rv-mini" viewBox="0 0 ${W} ${R(H)}" width="${W}" height="${R(H)}" role="img" aria-label="${esc(`Profile${o.label ? `, ${o.label}` : ''}`)}"><path d="${area(0, end)}" fill="var(--rv-hill,#b8ae9b)"/>${r.marks.filter(c => c.t === 'climb' && c.from != null).map(c => `<path d="${area(c.from, c.km)}" fill="var(--signal,#c8102e)"/>`).join('')}<path d="M0 ${R(base)}H${W}" stroke="var(--ink,#14110f)" stroke-width="1"/></svg>`;
}

// ---------- D. place strip (order and km only)
function strip(r, o = {}) {
  const W = o.W || 360, x = 62, s = []; let y = 22, p = null; const rows = [];
  for (const q of r.places) { y += p ? Math.max(25, Math.min(52, (q.km - p.km) * 2.5)) : 0; rows.push([y, q]); p = q; } const H = y + 20;
  s.push(`<path d="M${x} ${rows[0][0]}V${y}" stroke="var(--ink)" stroke-width="3"/>`);
  rows.forEach(([y, q], i) => { const c = q.t === 'climb', e = i === 0 || i === rows.length - 1; s.push(txt(x - 16, y + 4, (q.about ? '~' : '') + q.km, { size: 12, a: 'end', fill: 'var(--ink2)', halo: false }), c ? tri(x, y) : i === rows.length - 1 ? `<rect x="${x - 6}" y="${y - 6}" width="12" height="12" fill="var(--ink)"/>` : `<circle cx="${x}" cy="${y}" r="${e ? 6 : 4.2}" fill="var(--halo)" stroke="var(--ink)" stroke-width="2.4"/>`, txt(x + 16, y + 4, q.name, { size: 14, w: c || e ? 700 : 500, fill: c ? 'var(--red)' : 'var(--ink)', halo: false })); if (q.note) s.push(txt(W - 6, y + 4, q.note, { size: 12, a: 'end', fill: c ? 'var(--red)' : 'var(--ink2)', halo: false })); });
  return svg(W, H, s, `Places in order, ${name(r)}`).replace('<svg ', `<svg data-s="${rows.map(([y, q]) => `${q.km},${R(y)}`).join(' ')}" data-sx="${x}" `);
}

export { map, side, ribbon, ribbonModel, ribbonMap, ribbonPaint, mini, strip, legend, bestAngle };

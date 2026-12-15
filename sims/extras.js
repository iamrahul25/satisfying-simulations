/* Shared by all simulations: video recording in 9:16 or 16:9.
   Each simulation exposes window.__sim = { snd, start, restart, sceneAspect }.
   A video frame is composed on its own canvas: the title and live stats read from
   the page, plus the simulation canvas cropped around the scene. */
(() => {
  const d = document, $ = id => d.getElementById(id);
  if (parent !== window) d.documentElement.classList.add('embedded');

  const api = window.__sim, cv = $('cv'), ctrl = $('ctrl');
  const canRecord = api && cv && ctrl && window.MediaRecorder && HTMLCanvasElement.prototype.captureStream;
  if (!canRecord) return;

  const FORMATS = { v: { w: 1080, h: 1920, tag: '9x16' }, h: { w: 1920, h: 1080, tag: '16x9' } };
  const TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const MIME = TYPES.find(t => MediaRecorder.isTypeSupported(t)) || '';
  const FONT = 'Sora, system-ui, -apple-system, "Segoe UI", sans-serif';
  const SLUG = (location.pathname.split('/').pop() || 'simulation').replace(/\.html?$/, '') || 'simulation';

  /* ---------- UI ---------- */
  const btn = d.createElement('button');
  btn.type = 'button'; btn.id = 'bRec'; btn.title = 'Record video (V)';
  btn.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle class="dot" cx="12" cy="12" r="3.6"/></svg><span id="rLbl">Record</span>';
  ctrl.insertBefore(btn, $('bHide'));

  const menu = d.createElement('div');
  menu.id = 'recMenu'; menu.hidden = true;
  menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-label', 'Record video');
  menu.innerHTML = `<div class="sheet">
    <p class="k">Record video</p>
    <div class="fmts">
      <button type="button" data-f="v"><i class="shape v"></i><b>9:16</b><small>Vertical<br>Reels · Shorts · TikTok</small></button>
      <button type="button" data-f="h"><i class="shape h"></i><b>16:9</b><small>Wide<br>YouTube · desktop</small></button>
    </div>
    <label><input type="checkbox" id="recRestart" checked> Restart from the beginning</label>
    <label><input type="checkbox" id="recAuto" checked> Stop when it finishes</label>
    <p class="note">The video keeps the sound unless it's muted.</p>
    <button type="button" class="cancel" id="recCancel">Cancel</button>
  </div>`;
  $('stage').appendChild(menu);

  const openMenu = () => { menu.hidden = false; menu.querySelector('.fmts button').focus(); };
  const closeMenu = () => { menu.hidden = true; };
  btn.addEventListener('click', () => (rec ? stop() : menu.hidden ? openMenu() : closeMenu()));
  $('recCancel').addEventListener('click', () => { closeMenu(); btn.focus(); });
  menu.addEventListener('click', e => { if (e.target === menu) closeMenu(); });
  menu.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => begin(b.dataset.f)));
  // capture phase, so Esc closes the menu (and never leaves the page mid-recording)
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && (!menu.hidden || rec)) {
      e.stopImmediatePropagation();
      if (!menu.hidden) closeMenu();
    } else if ((e.key === 'v' || e.key === 'V') && !e.ctrlKey && !e.metaKey) {
      rec ? stop() : menu.hidden ? openMenu() : closeMenu();
    }
  }, true);

  function toast(msg) {
    const t = $('toast'); if (!t) return;
    t.textContent = msg; t.classList.add('on');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 3200);
  }

  /* ---------- recording ---------- */
  let rec = null, chunks = [], fmt = null, rc = null, g = null, t0 = 0, raf = 0, auto = false, stopTimer = 0, audioDest = null, lastLbl = '';

  function begin(f) {
    closeMenu();
    fmt = FORMATS[f];
    if ($('recRestart').checked) api.restart();
    api.start();
    if ($('pLbl') && $('pLbl').textContent === 'Play') $('bPause').click(); // unpause
    auto = $('recAuto').checked;

    rc = d.createElement('canvas'); rc.width = fmt.w; rc.height = fmt.h;
    g = rc.getContext('2d');
    paint();
    const stream = rc.captureStream(60);
    const snd = api.snd;
    if (snd && snd.ctx && snd.master && snd.ctx.createMediaStreamDestination) {
      try {
        audioDest = snd.ctx.createMediaStreamDestination();
        snd.master.connect(audioDest);
        audioDest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
      } catch (e) { audioDest = null; }
    }
    chunks = [];
    const opts = { videoBitsPerSecond: fmt.w * fmt.h > 2e6 ? 12e6 : 8e6, audioBitsPerSecond: 160000 };
    if (MIME) opts.mimeType = MIME;
    try { rec = new MediaRecorder(stream, opts); } catch (e) { rec = new MediaRecorder(stream); }
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = save;
    rec.start(1000);
    t0 = performance.now(); stopTimer = 0; lastLbl = '';
    btn.classList.add('on'); btn.setAttribute('aria-pressed', 'true'); btn.title = 'Stop recording (V)';
    toast('Recording ' + (f === 'v' ? '9:16' : '16:9') + ' — tap Stop when you are done');
    loop();
  }

  function stop() {
    if (!rec) return;
    clearTimeout(stopTimer); stopTimer = 0;
    cancelAnimationFrame(raf);
    if (rec.state !== 'inactive') rec.stop();
  }

  function save() {
    const type = (rec && rec.mimeType) || MIME || 'video/webm';
    const ext = /mp4/.test(type) ? 'mp4' : 'webm';
    const blob = new Blob(chunks, { type: type.split(';')[0] });
    const now = new Date(), p = n => String(n).padStart(2, '0');
    const name = `${SLUG}-${fmt.tag}-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}.${ext}`;
    const url = URL.createObjectURL(blob);
    const a = d.createElement('a'); a.href = url; a.download = name;
    d.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 120000);
    if (audioDest) { try { api.snd.master.disconnect(audioDest); } catch (e) {} audioDest = null; }
    rec = null; chunks = []; rc = null; g = null;
    btn.classList.remove('on'); btn.removeAttribute('aria-pressed'); btn.title = 'Record video (V)';
    $('rLbl').textContent = 'Record';
    toast('Saved ' + name);
  }

  function loop() {
    if (!rec) return;
    paint();
    const s = Math.floor((performance.now() - t0) / 1000), lbl = 'Stop ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    if (lbl !== lastLbl) { lastLbl = lbl; $('rLbl').textContent = lbl; }
    if (auto && !stopTimer && $('done') && !$('done').hidden) stopTimer = setTimeout(stop, 2500);
    raf = requestAnimationFrame(loop);
  }

  /* ---------- composing a frame ---------- */
  const css = (el, p) => getComputedStyle(el)[p];

  function titleRuns() {
    const h1 = d.querySelector('#head h1'), runs = [];
    const walk = (node, color, upper) => {
      for (const n of node.childNodes) {
        if (n.nodeType === 3) runs.push({ t: upper ? n.textContent.toUpperCase() : n.textContent, c: color });
        else if (n.nodeName === 'BR') runs.push({ br: true });
        else if (n.nodeType === 1) {
          const block = css(n, 'display') === 'block';
          if (block) runs.push({ br: true });
          walk(n, css(n, 'color'), upper || css(n, 'textTransform') === 'uppercase');
          if (block) runs.push({ br: true });
        }
      }
    };
    if (h1) walk(h1, css(h1, 'color'), false);
    return runs;
  }
  function wrap(runs, maxW) {
    const lines = [[]]; let lw = 0;
    const cur = () => lines[lines.length - 1];
    const trim = L => { while (L.length && L[L.length - 1].sp) L.pop(); };
    for (const r of runs) {
      if (r.br) { if (cur().length) { trim(cur()); lines.push([]); lw = 0; } continue; }
      for (const p of r.t.split(/(\s+)/)) {
        if (!p) continue;
        const sp = /^\s+$/.test(p), w = g.measureText(sp ? ' ' : p).width;
        if (sp) { if (lw > 0) { cur().push({ t: ' ', c: r.c, w, sp: true }); lw += w; } continue; }
        if (lw + w > maxW && lw > 0) { trim(cur()); lines.push([]); lw = 0; }
        cur().push({ t: p, c: r.c, w }); lw += w;
      }
    }
    lines.forEach(trim);
    return lines.filter(L => L.length);
  }
  function drawLines(lines, x, y, lh) {
    for (const L of lines) { let cx = x; for (const p of L) { g.fillStyle = p.c; g.fillText(p.t, cx, y); cx += p.w; } y += lh; }
    return y;
  }
  function rrect(x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function info() {
    const num = d.querySelector('#head .num'), sb = $('sBalls'), done = $('done');
    const root = getComputedStyle(d.documentElement);
    return {
      accent: root.getPropertyValue('--accent').trim() || '#ff3b30',
      mute: root.getPropertyValue('--mute').trim() || '#8b8b98',
      numA: num ? (num.firstChild ? num.firstChild.textContent.trim() : '') : '',
      numB: num && num.querySelector('span') ? num.querySelector('span').textContent.trim() : '',
      label: sb && sb.parentNode.firstChild ? sb.parentNode.firstChild.textContent.trim() : 'Balls:',
      value: sb ? sb.textContent : '',
      color: sb ? css(sb, 'color') : '#fff',
      pct: Math.max(0, Math.min(100, parseFloat(($('sBar') || {}).style ? $('sBar').style.width : 0) || 0)),
      stats: [...d.querySelectorAll('#stats dl > div')].map(x => [x.querySelector('dt').textContent, x.querySelector('dd').textContent]),
      done: done && !done.hidden ? [...done.querySelectorAll('.card p')].map(p => p.textContent.replace(/\s+/g, ' ').trim()) : null
    };
  }
  // size of the scene inside the simulation canvas, in canvas pixels
  function sceneRect() {
    const W = cv.width, H = cv.height, a = api.sceneAspect || 1, f = api.sceneFill || 1;
    let sw = W, sh = W / a; if (sh > H) { sh = H; sw = H * a; }
    return [sw * f, sh * f];
  }
  // draw the simulation canvas scaled by k with its centre at (dcx, dcy), only inside the clip box
  function scene(dcx, dcy, k, bx, by, bw, bh) {
    const W = cv.width, H = cv.height, cx = W / 2, cy = H / 2;
    const x0 = Math.max(0, cx + (bx - dcx) / k), x1 = Math.min(W, cx + (bx + bw - dcx) / k);
    const y0 = Math.max(0, cy + (by - dcy) / k), y1 = Math.min(H, cy + (by + bh - dcy) / k);
    if (x1 <= x0 || y1 <= y0) return;
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(cv, x0, y0, x1 - x0, y1 - y0, dcx + (x0 - cx) * k, dcy + (y0 - cy) * k, (x1 - x0) * k, (y1 - y0) * k);
  }
  function doneCard(I, cx, cy, s) {
    if (!I.done || I.done.length < 2) return;
    const [k, big, sub] = I.done, pad = 34 * s;
    g.textAlign = 'center';
    g.font = `800 ${16 * s}px ${FONT}`; const w1 = g.measureText(k.toUpperCase()).width;
    g.font = `800 ${44 * s}px ${FONT}`; const w2 = g.measureText(big).width;
    g.font = `400 ${18 * s}px ${FONT}`; const w3 = sub ? g.measureText(sub).width : 0;
    const w = Math.max(w1, w2, w3) + pad * 2, h = (16 + 14 + 44 + 14 + (sub ? 18 + 6 : 0)) * s + pad * 2;
    g.fillStyle = 'rgba(10,10,14,.88)'; rrect(cx - w / 2, cy - h / 2, w, h, 24 * s); g.fill();
    g.strokeStyle = '#2c2c36'; g.lineWidth = 2; g.stroke();
    let y = cy - h / 2 + pad;
    g.fillStyle = I.accent; g.font = `800 ${16 * s}px ${FONT}`; g.fillText(k.toUpperCase(), cx, y); y += 30 * s;
    g.fillStyle = '#f4f4f6'; g.font = `800 ${44 * s}px ${FONT}`; g.fillText(big, cx, y); y += 58 * s;
    if (sub) { g.fillStyle = '#b9b9c4'; g.font = `400 ${18 * s}px ${FONT}`; g.fillText(sub, cx, y); }
    g.textAlign = 'left';
  }
  function header(I, x, y, s, maxW) {
    g.textBaseline = 'top';
    g.font = `600 ${17 * s}px ${FONT}`;
    g.fillStyle = I.accent; g.fillText(I.numA, x, y);
    const w = g.measureText(I.numA + ' ').width;
    g.fillStyle = I.mute; g.font = `400 ${17 * s}px ${FONT}`; g.fillText(I.numB, x + w, y);
    y += 30 * s;
    g.font = `800 ${40 * s}px ${FONT}`;
    return drawLines(wrap(titleRuns(), maxW), x, y, 46 * s) + 14 * s;
  }
  function count(I, x, y, s, barW) {
    g.font = `600 ${26 * s}px ${FONT}`; g.fillStyle = '#d8d8de'; g.fillText(I.label, x, y);
    const w = g.measureText(I.label + ' ').width;
    g.font = `800 ${26 * s}px ${FONT}`; g.fillStyle = I.color; g.fillText(I.value, x + w, y);
    y += 38 * s;
    g.fillStyle = '#1c1c23'; rrect(x, y, barW, 6 * s, 3 * s); g.fill();
    if (I.pct > 0) { g.fillStyle = I.color; rrect(x, y, Math.max(6 * s, barW * I.pct / 100), 6 * s, 3 * s); g.fill(); }
    return y + 6 * s + 18 * s;
  }
  function stat(I, i, x, y, s) {
    const [k, v] = I.stats[i];
    g.font = `400 ${13 * s}px ${FONT}`; g.fillStyle = I.mute; g.fillText(k, x, y);
    g.font = `600 ${21 * s}px ${FONT}`; g.fillStyle = '#f4f4f6'; g.fillText(v, x, y + 20 * s);
  }

  function paint() {
    const W = fmt.w, H = fmt.h, I = info(), [sw, sh] = sceneRect();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    g.textBaseline = 'top'; g.textAlign = 'left';
    const n = I.stats.length;
    if (H > W) {
      // 9:16: title and stats on top, the scene right under them; the block is centred so there is no empty band
      const s = 2.15, pad = 64, inner = W - pad * 2, gap = 40, minTop = 90, maxBottom = H - 90;
      g.font = `800 ${40 * s}px ${FONT}`;
      const lines = wrap(titleRuns(), inner).length;
      const textH = (30 + lines * 46 + 14 + 62 + 41) * s;
      const k = Math.min(W / sw, (maxBottom - minTop - textH - gap) / sh), dh = sh * k;
      const top = Math.max(minTop, (H - (textH + gap + dh)) / 2);
      let y = header(I, pad, top, s, inner);
      y = count(I, pad, y, s, inner);
      const cw = inner / Math.max(1, n);
      for (let i = 0; i < n; i++) stat(I, i, pad + i * cw, y, s);
      const sTop = top + textH + gap, dcy = sTop + dh / 2;
      scene(W / 2, dcy, k, 0, sTop - gap / 2, W, H - sTop + gap / 2);
      doneCard(I, W / 2, dcy, 1.9);
    } else {
      // 16:9: title on the top left, stats on the top right, the scene right under them
      const s = 1.35, pad = 96, rx = 1130, rw = W - rx - pad, top = 56, gap = 28;
      g.font = `800 ${40 * s}px ${FONT}`;
      const lines = wrap(titleRuns(), rx - pad - 60).length;
      const leftH = (30 + lines * 46) * s, rightH = (62 + 41) * s, bandH = Math.max(leftH, rightH);
      header(I, pad, top + bandH - leftH, s, rx - pad - 60);
      const y = count(I, rx, top + bandH - rightH, s, rw);
      const cw = rw / Math.max(1, n);
      for (let i = 0; i < n; i++) stat(I, i, rx + i * cw, y, s);
      const sTop = top + bandH + gap, k = Math.min((W - pad * 2) / sw, (H - sTop - 36) / sh), dh = sh * k, dcy = sTop + dh / 2;
      scene(W / 2, dcy, k, 0, sTop - gap / 2, W, H - sTop + gap / 2);
      doneCard(I, W / 2, dcy, 1.5);
    }
  }
})();

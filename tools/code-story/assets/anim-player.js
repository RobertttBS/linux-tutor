/* 從 ~/.claude/skills/anim-figure 複製後修改；本專案以這份為準。
   差異：mount(host, spec, {ref, onDraw}) 讓圖上的元素能跟正文互相點亮；沒有 steps 的 spec 畫成靜態圖，不顯示按鈕；
   最後一步的播放鈕寫「重播」；host.afApi 給家教控制步數，讀者自己操作時發出 af-user 事件。
   anim-figure player: classic script defining global AnimFigure = { mount }.
   Also loadable in Node via require() for { stateAt, frameAt }. */
(function (root) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var TRANSITION_MS = 700;
  // The line stops at the arrowhead's base, so a thick line never covers the tip.
  var HEAD = 11, HEAD_HOT = 17, TIP_GAP = 2;
  var figSeq = 0;

  var SHAPE_DEFAULTS = {
    circle: { r: 26, tone: 'plain' },
    box: { w: 120, h: 44, tone: 'plain' },
    tri: { w: 64, h: 54, tone: 'plain' },
    bar: { w: 1, h: 24, tone: 'plain' },
    vline: { h: 40, tone: 'plain' },
    text: { size: 16, anchor: 'middle', tone: 'plain' },
  };

  function isWide(cp) {
    return (
      (cp >= 0x1100 && cp <= 0x115f) ||
      (cp >= 0x2e80 && cp <= 0x303e) ||
      (cp >= 0x3040 && cp <= 0xa4cf) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe10 && cp <= 0xfe6f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x20000 && cp <= 0x2fffd) ||
      (cp >= 0x30000 && cp <= 0x3fffd)
    );
  }

  function estTextWidth(text, size) {
    var w = 0;
    var s = String(text || '');
    for (var i = 0; i < s.length; ) {
      var cp = s.codePointAt(i);
      w += isWide(cp) ? size : size * 0.58;
      i += cp > 0xffff ? 2 : 1;
    }
    return w;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function mix(a, b, k) {
    return a + (b - a) * k;
  }

  function holdMs(say) {
    return Math.max(1800, 90 * String(say || '').length);
  }

  function itemBox(it) {
    var x = it.x, y = it.y;
    if (it.shape === 'circle') {
      var r = it.r;
      return { x1: x - r, y1: y - r, x2: x + r, y2: y + r, cx: x, cy: y };
    }
    if (it.shape === 'box' || it.shape === 'tri') {
      var hw = it.w / 2, hh = it.h / 2;
      return { x1: x - hw, y1: y - hh, x2: x + hw, y2: y + hh, cx: x, cy: y };
    }
    if (it.shape === 'bar') {
      var bh = it.h / 2;
      return { x1: x, y1: y - bh, x2: x + it.w, y2: y + bh, cx: x + it.w / 2, cy: y };
    }
    if (it.shape === 'vline') {
      var vh = it.h / 2;
      return { x1: x, y1: y - vh, x2: x, y2: y + vh, cx: x, cy: y };
    }
    // text
    var sz = it.size || 16;
    var tw = estTextWidth(it.label, sz);
    var anchor = it.anchor || 'middle';
    var x1 = anchor === 'start' ? x : anchor === 'end' ? x - tw : x - tw / 2;
    return {
      x1: x1,
      y1: y - sz * 0.5,
      x2: x1 + tw,
      y2: y + sz * 0.5,
      cx: x1 + tw / 2,
      cy: y,
    };
  }

  // Ray from (cx, cy) along unit vector (dx, dy) against triangle edges.
  function triBorder(it, dx, dy) {
    var cx = it.x, cy = it.y, hw = it.w / 2, hh = it.h / 2;
    var pts = [
      [cx, cy - hh],
      [cx + hw, cy + hh],
      [cx - hw, cy + hh],
    ];
    var best = Infinity;
    for (var i = 0; i < 3; i++) {
      var p1 = pts[i], p2 = pts[(i + 1) % 3];
      var sx = p2[0] - p1[0], sy = p2[1] - p1[1];
      var denom = dx * sy - dy * sx;
      if (Math.abs(denom) < 1e-9) continue;
      var qx = p1[0] - cx, qy = p1[1] - cy;
      var t = (qx * sy - qy * sx) / denom;
      var u = (qx * dy - qy * dx) / denom;
      if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6 && t < best) best = t;
    }
    return isFinite(best) ? [cx + dx * best, cy + dy * best] : [cx, cy];
  }

  function boxBorder(b, dx, dy, pad) {
    var hw = Math.max(0, (b.x2 - b.x1) / 2) + (pad || 0);
    var hh = Math.max(0, (b.y2 - b.y1) / 2) + (pad || 0);
    var tx = Math.abs(dx) > 1e-9 ? hw / Math.abs(dx) : Infinity;
    var ty = Math.abs(dy) > 1e-9 ? hh / Math.abs(dy) : Infinity;
    var t = Math.min(tx, ty);
    if (!isFinite(t)) return [b.cx, b.cy];
    return [b.cx + dx * t, b.cy + dy * t];
  }

  function borderPoint(it, dx, dy) {
    if (it.shape === 'circle') {
      return [it.x + dx * it.r, it.y + dy * it.r];
    }
    if (it.shape === 'tri') {
      return triBorder(it, dx, dy);
    }
    var pad = it.shape === 'text' ? 2 : 0;
    return boxBorder(itemBox(it), dx, dy, pad);
  }

  function stateAt(spec, stepIndex) {
    var steps = spec.steps || [];
    var idx = clamp(Math.floor(stepIndex), 0, Math.max(0, steps.length - 1));
    var items = {};
    var id;
    for (id in spec.items) {
      if (!Object.prototype.hasOwnProperty.call(spec.items, id)) continue;
      var raw = spec.items[id];
      var def = SHAPE_DEFAULTS[raw.shape] || {};
      var it = {};
      var k;
      for (k in def) it[k] = def[k];
      for (k in raw) {
        if (Object.prototype.hasOwnProperty.call(raw, k)) it[k] = raw[k];
      }
      items[id] = it;
    }

    var hidden = Object.create(null);
    if (Array.isArray(spec.hidden)) {
      for (var h = 0; h < spec.hidden.length; h++) hidden[spec.hidden[h]] = true;
    }

    for (var s = 0; s <= idx; s++) {
      var st = steps[s] || {};
      if (st.set) {
        for (id in st.set) {
          if (!Object.prototype.hasOwnProperty.call(st.set, id) || !items[id]) continue;
          var patch = st.set[id];
          for (var p in patch) {
            if (Object.prototype.hasOwnProperty.call(patch, p)) items[id][p] = patch[p];
          }
        }
      }
      if (Array.isArray(st.show)) {
        for (var si = 0; si < st.show.length; si++) delete hidden[st.show[si]];
      }
      if (Array.isArray(st.hide)) {
        for (var hi = 0; hi < st.hide.length; hi++) hidden[st.hide[hi]] = true;
      }
    }

    for (id in items) items[id].visible = !hidden[id];

    var edges = {};
    if (spec.edges) {
      for (id in spec.edges) {
        if (!Object.prototype.hasOwnProperty.call(spec.edges, id)) continue;
        var e = spec.edges[id];
        var fromIt = items[e.from];
        var toIt = items[e.to];
        edges[id] = {
          from: e.from,
          to: e.to,
          label: e.label,
          dashed: !!e.dashed,
          visible: !hidden[id] && !!(fromIt && fromIt.visible) && !!(toIt && toIt.visible),
        };
      }
    }

    var curStep = steps[idx] || {};
    var hot = Array.isArray(curStep.hot) ? curStep.hot.slice() : [];
    return {
      step: idx,
      say: curStep.say || '',
      line: typeof curStep.line === 'number' ? curStep.line : null,
      hot: hot,
      items: items,
      edges: edges,
    };
  }

  var NUM_FIELDS = { x: 1, y: 1, w: 1, h: 1, r: 1, size: 1 };

  function frameAt(spec, t) {
    var steps = spec.steps || [];
    var last = Math.max(0, steps.length - 1);
    var ct = clamp(t, 0, last);
    var i = Math.floor(ct);
    var j = Math.min(i + 1, last);
    var q = ct - i;
    var k = q * q * (3 - 2 * q); // smoothstep

    var a = stateAt(spec, i);
    var b = stateAt(spec, j);
    var cur = k < 0.5 ? a : b;
    var hotSet = Object.create(null);
    for (var hi = 0; hi < cur.hot.length; hi++) hotSet[cur.hot[hi]] = true;

    var items = {};
    var id;
    for (id in a.items) {
      var ai = a.items[id], bi = b.items[id], ci = k < 0.5 ? ai : bi;
      var out = {};
      var key;
      for (key in ci) {
        if (key === 'visible') continue;
        if (NUM_FIELDS[key] && typeof ai[key] === 'number' && typeof bi[key] === 'number') {
          out[key] = mix(ai[key], bi[key], k);
        } else {
          out[key] = ci[key];
        }
      }
      out.opacity = mix(ai.visible ? 1 : 0, bi.visible ? 1 : 0, k);
      out.visible = out.opacity > 0;
      out.hot = !!hotSet[id];
      items[id] = out;
    }

    var edges = {};
    for (id in a.edges) {
      var ae = a.edges[id], be = b.edges[id];
      var op = mix(ae.visible ? 1 : 0, be.visible ? 1 : 0, k);
      edges[id] = {
        from: ae.from,
        to: ae.to,
        label: ae.label,
        dashed: ae.dashed,
        opacity: op,
        visible: op > 0,
        hot: !!hotSet[id],
      };
    }

    return {
      t: ct,
      k: k,
      step: cur.step,
      say: cur.say,
      line: cur.line,
      hot: cur.hot,
      items: items,
      edges: edges,
    };
  }

  function svgEl(tag, attrs, text) {
    var node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (var k in attrs) {
        if (attrs[k] !== undefined && attrs[k] !== null) {
          node.setAttribute(k, String(attrs[k]));
        }
      }
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function htmlEl(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  // 箭頭兩端與標籤中心。標籤離線的距離看方向：水平線留半個字高，垂直線留半個字寬。
  function edgeGeom(edge, items) {
    if (!edge.visible) return null;
    var fIt = items[edge.from], tIt = items[edge.to];
    if (!fIt || !tIt) return null;
    var fb = itemBox(fIt), tb = itemBox(tIt);
    var vx = tb.cx - fb.cx, vy = tb.cy - fb.cy;
    var dist = Math.hypot(vx, vy);
    if (dist < 1e-3) return null;
    var dx = vx / dist, dy = vy / dist;
    var p1 = borderPoint(fIt, dx, dy);
    var p2 = borderPoint(tIt, -dx, -dy);
    var back = (edge.hot ? HEAD_HOT : HEAD) + TIP_GAP;
    var ex = p2[0] - dx * back;
    var ey = p2[1] - dy * back;
    if ((ex - p1[0]) * dx + (ey - p1[1]) * dy < 2) {
      ex = p2[0];
      ey = p2[1];
    }
    var nx = -dy, ny = dx;
    if (ny > 0.1 || (Math.abs(ny) <= 0.1 && nx < 0)) {
      nx = -nx;
      ny = -ny;
    }
    var off = Math.abs(ny) * 12 + Math.abs(nx) * (estTextWidth(edge.label, 13) / 2 + 6);
    return { p1: p1, ex: ex, ey: ey, lx: (p1[0] + ex) / 2 + nx * off, ly: (p1[1] + ey) / 2 + ny * off };
  }

  function renderEdge(edge, items, uid) {
    var m = edgeGeom(edge, items);
    if (!m) return null;
    var p1 = m.p1, ex = m.ex, ey = m.ey;
    var g = svgEl('g', {
      class: 'af-edge' + (edge.hot ? ' af-hot' : '') + (edge.dashed ? ' af-dashed' : ''),
      opacity: edge.opacity < 1 ? edge.opacity.toFixed(3) : undefined,
    });
    var markerId = uid + (edge.hot ? '-arr-hot' : '-arr');
    g.appendChild(svgEl('line', {
      x1: p1[0].toFixed(2),
      y1: p1[1].toFixed(2),
      x2: ex.toFixed(2),
      y2: ey.toFixed(2),
      'marker-end': 'url(#' + markerId + ')',
    }));
    if (edge.label) {
      g.appendChild(svgEl('text', {
        class: 'af-edge-label' + (edge.hot ? ' af-hot' : ''),
        x: m.lx.toFixed(2),
        y: m.ly.toFixed(2),
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
      }, edge.label));
    }
    return g;
  }

  function triPoints(x, y, hw, hh) {
    return (
      x.toFixed(2) + ',' + (y - hh).toFixed(2) + ' ' +
      (x + hw).toFixed(2) + ',' + (y + hh).toFixed(2) + ' ' +
      (x - hw).toFixed(2) + ',' + (y + hh).toFixed(2)
    );
  }

  function renderItem(it) {
    if (!it.visible) return null;
    var tone = it.tone || 'plain';
    var cls = 'af-item af-shape-' + it.shape + ' af-tone-' + tone + (it.hot ? ' af-hot' : '');
    var g = svgEl('g', {
      class: cls,
      opacity: it.opacity < 1 ? it.opacity.toFixed(3) : undefined,
    });
    var x = it.x, y = it.y;

    if (it.shape === 'circle') {
      var r = it.r;
      if (it.hot) {
        g.appendChild(svgEl('circle', { class: 'af-hot-ring', cx: x, cy: y, r: r + 5 }));
      }
      g.appendChild(svgEl('circle', { class: 'af-body', cx: x, cy: y, r: r }));
      if (it.label) {
        g.appendChild(svgEl('text', {
          class: 'af-label', x: x, y: it.sub ? y - 7 : y,
          'text-anchor': 'middle', 'dominant-baseline': 'central',
        }, it.label));
      }
      if (it.sub) {
        g.appendChild(svgEl('text', {
          class: 'af-sub', x: x, y: y + 10,
          'text-anchor': 'middle', 'dominant-baseline': 'central',
        }, it.sub));
      }
    } else if (it.shape === 'box') {
      var hw = it.w / 2, hh = it.h / 2;
      if (it.hot) {
        g.appendChild(svgEl('rect', {
          class: 'af-hot-ring', x: x - hw - 4.5, y: y - hh - 4.5,
          width: it.w + 9, height: it.h + 9, rx: 10,
        }));
      }
      g.appendChild(svgEl('rect', {
        class: 'af-body', x: x - hw, y: y - hh, width: it.w, height: it.h, rx: 7,
      }));
      if (it.label) {
        g.appendChild(svgEl('text', {
          class: 'af-label', x: x, y: it.sub ? y - 9 : y,
          'text-anchor': 'middle', 'dominant-baseline': 'central',
        }, it.label));
      }
      if (it.sub) {
        g.appendChild(svgEl('text', {
          class: 'af-sub', x: x, y: y + 11,
          'text-anchor': 'middle', 'dominant-baseline': 'central',
        }, it.sub));
      }
    } else if (it.shape === 'tri') {
      var thw = it.w / 2, thh = it.h / 2;
      if (it.hot) {
        g.appendChild(svgEl('polygon', {
          class: 'af-hot-ring',
          points: triPoints(x, y, thw + 6, thh + 6),
        }));
      }
      g.appendChild(svgEl('polygon', {
        class: 'af-body', points: triPoints(x, y, thw, thh),
      }));
      if (it.label) {
        g.appendChild(svgEl('text', {
          class: 'af-label', x: x, y: y + it.h * 0.16,
          'text-anchor': 'middle', 'dominant-baseline': 'central',
        }, it.label));
      }
    } else if (it.shape === 'bar') {
      var bh = it.h / 2;
      if (it.hot) {
        g.appendChild(svgEl('rect', {
          class: 'af-hot-ring', x: x - 3.5, y: y - bh - 3.5,
          width: it.w + 7, height: it.h + 7, rx: 7,
        }));
      }
      g.appendChild(svgEl('rect', {
        class: 'af-body', x: x, y: y - bh, width: it.w, height: it.h, rx: 4,
      }));
      if (it.label) {
        g.appendChild(svgEl('text', {
          class: 'af-bar-label', x: x + it.w / 2, y: y,
          'text-anchor': 'middle', 'dominant-baseline': 'central',
        }, it.label));
      }
    } else if (it.shape === 'vline') {
      var vh = it.h / 2;
      g.appendChild(svgEl('line', {
        class: 'af-body', x1: x, y1: y - vh, x2: x, y2: y + vh,
      }));
      if (it.label) {
        g.appendChild(svgEl('text', {
          class: 'af-sub', x: x, y: y - vh - 10,
          'text-anchor': 'middle', 'dominant-baseline': 'central',
        }, it.label));
      }
    } else if (it.shape === 'text') {
      var sz = it.size || 16;
      if (it.hot) {
        var b = itemBox(it);
        g.appendChild(svgEl('rect', {
          class: 'af-text-hot',
          x: b.x1 - 6, y: b.y1 - 4,
          width: (b.x2 - b.x1) + 12, height: (b.y2 - b.y1) + 8, rx: 5,
        }));
      }
      g.appendChild(svgEl('text', {
        class: 'af-free-text',
        x: x, y: y,
        'font-size': sz,
        'text-anchor': it.anchor || 'middle',
        'dominant-baseline': 'central',
      }, it.label || ''));
    }
    return g;
  }

  function mount(host, spec, opt) {
    opt = opt || {};
    var isStatic = !spec.steps;
    if (isStatic) spec = Object.assign({}, spec, { steps: [{ say: '', hot: spec.hot || [] }] });
    var uid = 'af-' + (++figSeq);
    var steps = spec.steps || [];
    var last = Math.max(0, steps.length - 1);
    var still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

    host.classList.add('af-fig');
    if (!isStatic) host.setAttribute('tabindex', '0');
    host.setAttribute('role', 'region');
    host.setAttribute('aria-label', spec.title || spec.alt || '');
    host.replaceChildren();

    if (spec.title) {
      host.appendChild(htmlEl('h2', 'af-title', spec.title));
    }

    var stage = htmlEl('div', 'af-stage');
    var svg = svgEl('svg', {
      class: 'af-svg',
      viewBox: '-6 -6 ' + (spec.width + 12) + ' ' + (spec.height + 12),   // 留 6 給靠邊物件的強調外框
      role: 'img',
      'aria-label': spec.alt || '',
    });
    svg.style.minWidth = (spec.width * 0.8) + 'px';
    svg.style.maxWidth = (spec.width * 1.4) + 'px';

    var defs = svgEl('defs');
    function makeMarker(id, cls, size) {
      var m = svgEl('marker', {
        id: id,
        viewBox: '0 0 10 10',
        refX: '0',
        refY: '5',
        markerWidth: size,
        markerHeight: size,
        markerUnits: 'userSpaceOnUse',
        orient: 'auto',
      });
      m.appendChild(svgEl('path', { d: 'M0 1 L10 5 L0 9 Z', class: cls }));
      return m;
    }
    defs.appendChild(makeMarker(uid + '-arr', 'af-arr', HEAD));
    defs.appendChild(makeMarker(uid + '-arr-hot', 'af-arr-hot', HEAD_HOT));
    svg.appendChild(defs);

    var scene = svgEl('g', { class: 'af-scene' });
    svg.appendChild(scene);
    stage.appendChild(svg);
    host.appendChild(stage);

    if (spec.legend) {
      host.appendChild(htmlEl('p', 'af-legend', spec.legend));
    }

    var lineEls = [];
    if (spec.code && Array.isArray(spec.code.lines) && spec.code.lines.length) {
      var codeWrap = htmlEl('div', 'af-code-wrap');
      if (spec.code.cite) {
        codeWrap.appendChild(htmlEl('div', 'af-cite', spec.code.cite));
      }
      var pre = htmlEl('pre', 'af-code');
      for (var li = 0; li < spec.code.lines.length; li++) {
        var ln = htmlEl('span', 'af-line', (spec.code.lines[li] || ' ').replace(/([^\t]*)\t/g, function (m, a) { return a + '        '.slice(a.length % 8); }));
        lineEls.push(ln);
        pre.appendChild(ln);
      }
      codeWrap.appendChild(pre);
      host.appendChild(codeWrap);
    }

    // Reserve height for longest caption using stacked CSS grid cells.
    var cap = htmlEl('div', 'af-cap');
    for (var ci = 0; ci < steps.length; ci++) {
      var sizer = htmlEl('span', 'af-cap-sizer', steps[ci].say || '');
      sizer.setAttribute('aria-hidden', 'true');
      cap.appendChild(sizer);
    }
    var capLive = htmlEl('span', 'af-cap-live', '');
    capLive.setAttribute('aria-live', 'polite');
    cap.appendChild(capLive);
    if (!isStatic) host.appendChild(cap);

    var ctrl = htmlEl('div', 'af-ctrl');
    var prevBtn = htmlEl('button', 'af-btn af-prev', '上一步');
    prevBtn.type = 'button';
    var nextBtn = htmlEl('button', 'af-btn af-next', '下一步');
    nextBtn.type = 'button';
    var playBtn = htmlEl('button', 'af-btn af-play', '播放');
    playBtn.type = 'button';
    var countEl = htmlEl('span', 'af-count', '1 / ' + steps.length);
    ctrl.appendChild(prevBtn);
    ctrl.appendChild(nextBtn);
    ctrl.appendChild(playBtn);
    ctrl.appendChild(countEl);
    if (!isStatic) host.appendChild(ctrl);

    var at = 0;
    var curT = 0;
    var run = 0;
    var rafId = 0;
    var timer = 0;
    var playing = false;

    function draw(t) {
      var fr = frameAt(spec, t);
      curT = fr.t;
      var nodes = [];
      var id, node;
      function addItem(k) {
        var n = renderItem(fr.items[k]);
        if (n) { if (opt.ref) n.setAttribute('data-ref', opt.ref + k); nodes.push(n); }
      }
      // 沒有 label 的 box 是外框：最先畫，箭頭才不會被它蓋住。其餘物件畫在箭頭上面，蓋住接點。
      function isFrame(it) { return it.shape === 'box' && !it.label; }
      for (id in fr.items) if (isFrame(fr.items[id])) addItem(id);
      for (id in fr.edges) {
        node = renderEdge(fr.edges[id], fr.items, uid);
        if (node) { if (opt.ref) node.setAttribute('data-ref', opt.ref + id); nodes.push(node); }
      }
      for (id in fr.items) if (!isFrame(fr.items[id])) addItem(id);
      scene.replaceChildren.apply(scene, nodes);

      for (var m = 0; m < lineEls.length; m++) {
        lineEls[m].classList.toggle('af-on', fr.line === m);
      }
      if (capLive.textContent !== fr.say) capLive.textContent = fr.say;
      countEl.textContent = (fr.step + 1) + ' / ' + steps.length;
      prevBtn.disabled = fr.step <= 0;
      nextBtn.disabled = fr.step >= last;
      if (!playing) playBtn.textContent = fr.step >= last ? '重播' : '播放';
      if (opt.onDraw) opt.onDraw();
    }

    function cancelAnim() {
      run++;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function stop() {
      playing = false;
      if (timer) {
        clearTimeout(timer);
        timer = 0;
      }
      playBtn.textContent = at >= last ? '重播' : '播放';
    }

    function go(to, onDone) {
      var target = clamp(to, 0, last);
      var from = curT;
      cancelAnim();
      var myRun = run;
      at = target;
      if (still || target < from || target === from) {
        draw(target);
        if (onDone) onDone();
        return;
      }
      var t0 = performance.now();
      function tick(now) {
        if (myRun !== run) return;
        var p = clamp((now - t0) / TRANSITION_MS, 0, 1);
        draw(p < 1 ? mix(from, target, p) : target);
        if (p < 1) {
          rafId = requestAnimationFrame(tick);
        } else {
          rafId = 0;
          if (onDone) onDone();
        }
      }
      rafId = requestAnimationFrame(tick);
    }

    function scheduleNext() {
      if (!playing) return;
      if (at >= last) {
        stop();
        return;
      }
      timer = setTimeout(function () {
        timer = 0;
        if (!playing) return;
        go(at + 1, scheduleNext);
        byReader();
      }, holdMs(steps[at].say));
    }

    // 讀者自己按按鈕、按方向鍵或正在播放。家教用 afApi.go 換步不會發出這個事件。
    function byReader() {
      host.dispatchEvent(new CustomEvent('af-user', { bubbles: true, detail: { step: at + 1, playing: playing } }));
    }

    prevBtn.addEventListener('click', function () {
      stop();
      go(Math.max(0, at - 1));
      byReader();
    });
    nextBtn.addEventListener('click', function () {
      stop();
      go(Math.min(last, at + 1));
      byReader();
    });
    playBtn.addEventListener('click', function () {
      if (playing) {
        stop();
        byReader();
        return;
      }
      playing = true;
      playBtn.textContent = '暫停';
      if (at >= last) {
        go(0, scheduleNext);
      } else {
        go(at + 1, scheduleNext);
      }
      byReader();
    });
    host.addEventListener('keydown', function (e) {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (!host.contains(document.activeElement)) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stop();
        go(Math.max(0, at - 1));
        byReader();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stop();
        go(Math.min(last, at + 1));
        byReader();
      }
    });

    draw(0);
    if (!isStatic) {
      host.afApi = {
        steps: steps.length,
        go: function (n) { stop(); go(n - 1); },
        at: function () { return at + 1; },
        playing: function () { return playing; },
        say: function (n) { return steps[n - 1] ? steps[n - 1].say : ''; },
      };
    }

    return {
      seek: function (t) {
        stop();
        cancelAnim();
        var ct = clamp(Number(t) || 0, 0, last);
        at = Math.round(ct);
        draw(ct);
      },
      steps: steps.length,
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { stateAt: stateAt, frameAt: frameAt, estTextWidth: estTextWidth, itemBox: itemBox, edgeGeom: edgeGeom, mount: mount };
  } else {
    root.AnimFigure = { mount: mount };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

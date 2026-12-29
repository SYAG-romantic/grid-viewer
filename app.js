'use strict';
/* ============================ 12. 图层列表 UI ============================ */

/* 图层列表按类型分组折叠状态（重渲染时保留） */
var layerGroupClosed = {};

function renderLayerList() {
  syncLegendFold();
  var box = document.getElementById('layerList');
  if (!layers.length) {
    box.innerHTML = '<div class="empty">还没有加载数据</div>';
    return;
  }
  /* 按类型分组：工参 / 栅格 / 边界 各一个小模块，组头可点击折叠 */
  var KIND_ORDER = [
    { kind: 'site', label: '工参', tagCls: 'site' },
    { kind: 'grid', label: '栅格', tagCls: 'grid' },
    { kind: 'vector', label: '边界', tagCls: 'vector' },
    { kind: 'other', label: '未识别', tagCls: 'site' }
  ];
  var groups = {};
  for (var gi = 0; gi < layers.length; gi++) {
    var gk = layers[gi].kind;
    if (gk !== 'site' && gk !== 'grid' && gk !== 'vector') gk = 'other';
    (groups[gk] = groups[gk] || []).push(layers[gi]);
  }
  var FIT_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5"/><path d="M15 4h5v5"/><path d="M20 15v5h-5"/><path d="M9 20H4v-5"/></svg>';
  var DEL_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 14h10l1-14"/></svg>';
  var TAG_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h6M14 7h6M4 17h10M18 17h2"/><circle cx="12" cy="7" r="2"/><circle cx="16" cy="17" r="2"/></svg>';
  /* #21：重命名图标（1107c：上移/下移按钮已删，改按住拖动排序） */
  var REN_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>';
    var html = '';
  for (var ki = 0; ki < KIND_ORDER.length; ki++) {
    var ko = KIND_ORDER[ki];
    var gLayers = groups[ko.kind];
    if (!gLayers || !gLayers.length) continue;
    var closed = !!layerGroupClosed[ko.kind];
    html += '<div class="lgroup' + (closed ? ' closed' : '') + '" data-kind="' + ko.kind + '">' +
      '<div class="lg-head" data-kind="' + ko.kind + '">' +
      '<span class="tag ' + ko.tagCls + '">' + ko.label + '</span>' +
      '<span class="lg-count">' + gLayers.length + ' 个图层</span>' +
      '<span class="lg-chev"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span>' +
      '</div><div class="lg-body">';
    for (var i = 0; i < gLayers.length; i++) {
      var L = gLayers[i];
      var meta = L.ok
        ? (L.kind === 'vector'
            ? (L.polygons ? L.polygons.length.toLocaleString() : 0) + ' 个多边形'
            : L.ds.n.toLocaleString() + ' 行 · ' + L.ds.columns.length + ' 列')
        : (L.error || '无法解析');
      /* 显示当前用的名称字段：自动识别时标「自动」，一眼能看出是不是在按数字认场景 */
      if (L.kind === 'vector' && L.polygons && L.polygons.length) {
        meta += ' · 名称：' + (L.nameField || '自动');
      } else if (L.kind === 'site' && L.ds && L.ds.columns) {
        meta += ' · 名称：' + (L.nameCol || '自动');
      }
      /* #9 meta 文案双向准确：回退不一定是退到 RSRP（缺 RSRP 时会退到 SINR/覆盖率），
         缺什么字段、实际按什么着色都要写对 */
      if (L.kind === 'grid' && L.bandFallback) {
        var _wantN = STATE.gridColorMode === 'sinr' ? 'SINR' : (STATE.gridColorMode === 'cov' ? '采样列' : 'RSRP');
        var _actN = L.bandMode === 'sinr' ? 'SINR' : (L.bandMode === 'cov' ? '覆盖率' : 'RSRP');
        meta += ' · 缺' + _wantN + '字段，按' + _actN + '着色';
      }
      /* 挂了筛选条件的图层标出来，否则图上少了要素还以为数据丢了 */
      if (L.filters && L.filters.length) {
        meta += ' · 筛选 ' + L.filters.length + ' 个条件';
      }
      /* 挂了选择的图层标出来，否则图上多了圈还以为是搜索高亮 */
      if (L.selDef && L.selTotal) {
        meta += ' · 选择 ' + L.selTotal.toLocaleString() + ' 个';
      }
      html += '<div class="layer' + (selected === L ? ' sel' : '') + '" data-id="' + L.id + '">' +
        '<div class="lt">' +
        '<input type="checkbox" ' + (L.visible ? 'checked' : '') + ' data-act="vis">' +
        '<span class="nm" data-act="sel" title="' + esc(L.name) + '">' + esc(shortName(L.name)) + '</span>' +
        '<span class="ops">' +
        '<button data-act="ren" class="icobtn" title="重命名">' + REN_SVG + '</button>' +
        (((L.kind === 'vector' && L.polygons && L.polygons.length) ||
          ((L.kind === 'site' || L.kind === 'grid') && L.ds && L.ds.columns && L.ds.columns.length))
          ? '<button data-act="fld" class="icobtn" title="图层属性">' + TAG_SVG + '</button>' : '') +
        '<button data-act="fit" class="icobtn" title="缩放到范围">' + FIT_SVG + '</button>' +
        '<button data-act="del" class="icobtn" title="移除">' + DEL_SVG + '</button>' +
        '</span>' +
        '</div>' +
        '<div class="meta">' + esc(meta) + '</div>' +
        '</div>';
    }
    html += '</div></div>';
  }
  box.innerHTML = html;

  Array.prototype.forEach.call(box.querySelectorAll('.lg-head'), function (hd) {
    hd.onclick = function () {
      var k = hd.getAttribute('data-kind');
      layerGroupClosed[k] = !layerGroupClosed[k];
      var g = hd.parentNode;
      if (g) g.classList.toggle('closed', !!layerGroupClosed[k]);
    };
  });

  Array.prototype.forEach.call(box.querySelectorAll('.layer'), function (el) {
    var id = el.getAttribute('data-id');
    var L = null;
    for (var j = 0; j < layers.length; j++) if (layers[j].id === id) L = layers[j];
    if (!L) return;
    el.querySelector('[data-act="vis"]').onchange = function (e) {
      L.visible = e.target.checked; scheduleDraw(); saveViewState();
      if (typeof ST !== 'undefined') ST.gen = (ST.gen || 0) + 1;
      if (STATE._ratVisSnap) STATE._ratVisSnap.set(L, !!L.visible);
      scheduleCacheUi();   /* 勾选状态记进缓存清单，刷新后能恢复 */
      scheduleLabels();    /* 注记跟着显隐走：不重绘的话要缩放一次才消失 */
      gcpAfterVisChange(); /* 1228a：栅格层显隐变了，选小区联动跟着新显隐走（隐藏层选区保留但不参与） */
      if (currentSel()) applySelection();   /* 1229b B4：选区统计跟着勾选走，不留陈旧数字 */
      /* 边界图层的显隐只决定画不画，与「统计用哪一层」无关，所以不再清空统计选择；
         栅格图层的显隐仍然决定统计范围（见 stCompute 里对 !g.visible 的过滤） */
    };
    /* 1107g：整行点按选中图层（名字、meta 行、空白都算）。名字 span 上原来
       单独的 data-act="sel" 绑定已删，统一由行级处理接管，一次点按只调一次
       selectLayer。勾选框与图标按钮各干各的，不触发选中。 */
    el.onclick = function (e) {
      if (e.target && e.target.closest && e.target.closest('button, input, select, a')) return;
      selectLayer(L);
    };
    el.querySelector('[data-act="del"]').onclick = function () { removeLayer(L); };
    el.querySelector('[data-act="fit"]').onclick = function () { fitLayer(L); };
    var _renBtn = el.querySelector('[data-act="ren"]');
    if (_renBtn) _renBtn.onclick = function () { renameLayerInline(el, L); };
    var _fldBtn = el.querySelector('[data-act="fld"]');
    if (_fldBtn) _fldBtn.onclick = function (e) { e.stopPropagation(); openFieldPop(L); };
  });

  /* 「收起全部」的文字跟实际分组状态走（用户单独点过某个分组标题也会同步）；
     没加载图层时整行隐藏，避免点了没反应 */
  var _fa = document.getElementById('btnFoldAll');
  var _faRow = document.getElementById('foldAllRow');
  if (_faRow) _faRow.style.display = layers.length ? 'flex' : 'none';
  if (_fa) {
    var _allClosed = true;
    for (var _ki = 0; _ki < KIND_ORDER.length; _ki++) {
      var _kd = KIND_ORDER[_ki].kind;
      if (groups[_kd] && groups[_kd].length && !layerGroupClosed[_kd]) { _allClosed = false; break; }
    }
    _fa.textContent = _allClosed ? '展开全部' : '收起全部';
  }
}

/* #21：行内重命名（Enter/失焦提交，Esc 取消；列表、弹窗、导出都读 L.name，天然同名；
   新名全量重写缓存，刷新后保留——updateCacheUi 按名匹配，旧名对不上会跳过） */
function renameLayerInline(el, L) {
  var nm = el.querySelector('.nm');
  if (!nm || nm.querySelector('input')) return;
  var inp = document.createElement('input');
  inp.type = 'text';
  inp.className = 'rename-inp';
  inp.value = L.name;
  nm.textContent = '';
  nm.appendChild(inp);
  inp.focus();
  inp.select();
  var done = false;
  function commit(ok) {
    if (done) return;
    done = true;
    if (ok) {
      var v = inp.value.trim();
      if (v && v !== L.name) {
        L.name = v;
        refreshSessionCache();
        if (typeof renderLegend === 'function') renderLegend();
      }
    }
    renderLayerList();
  }
  inp.addEventListener('keydown', function (e) {
    e.stopPropagation();
    if (e.key === 'Enter') commit(true);
    else if (e.key === 'Escape') commit(false);
  });
  inp.addEventListener('blur', function () { commit(true); });
  inp.addEventListener('click', function (e) { e.stopPropagation(); });
}

/* ==================== 图层属性：名称字段 + 符号化 ====================
   QGIS 那种图层级设置：名称用哪一列、点/扇区什么颜色、边界线多粗。
   设置全挂在图层对象上，改完同步进缓存清单，刷新后保留。 */
var FIELD_L = null;
var FIELD_TMP = null;
var FIELD_PAGE = 'info';   /* 属性面板当前页：info / name / style / border / filter / select（注记开关在名称页里，没有独立的 label 页） */

function hexToRgba(hex, a) {
  var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return null;
  var n = parseInt(m[1], 16);
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
}
/* 颜色取值的归一化：既接受 rgba(1,2,3,a) 也接受 #rrggbb。
   原来只认 rgba()，传入 '#c86bff' 会匹配失败回落成灰色，
   于是面板显示 #888888 而地图实际是紫色。 */
function rgbaToHex(s) {
  var str = String(s || '');
  var m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(str);
  if (m) {
    return '#' + [1, 2, 3].map(function (i) { return ('0' + (+m[i]).toString(16)).slice(-2); }).join('');
  }
  var h = /^#?([0-9a-f]{6})$/i.exec(str.trim());
  if (h) return '#' + h[1].toLowerCase();
  var h3 = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(str.trim());
  if (h3) return ('#' + h3[1] + h3[1] + h3[2] + h3[2] + h3[3] + h3[3]).toLowerCase();
  return '#888888';
}

/* 图层真实透明度：渲染层的基础不透明度 × 乘数 L.opacity。
   栅格基础 0.9（GRID_ALPHA）、工参基础 0.7（分组色全是 rgba(...,0.7)，L.siteAlpha 即首组 alpha）、
   边界基础 1.0（只描边不填充）。滑块显示的是透明度（1 - 真实不透明度），不是乘数；
   乘数仍是 L.opacity（缓存里存的也是它），只在滑块处换算，渲染层不动。 */
function layerBaseOpacity(L) {
  if (!L) return 1;
  if (L.kind === 'grid') return (typeof GRID_ALPHA === 'number' ? GRID_ALPHA : 0.9);
  if (L.kind === 'site') {
    var a = L.siteAlpha;
    if (isFinite(a) && a > 0 && a <= 1) return a;
    return 0.7;
  }
  return 1;
}
function layerTransparency(L, mult) {
  var m = (mult == null ? 1 : mult);
  var t = (1 - layerBaseOpacity(L) * m) * 100;
  /* 滑杆步进是 5，显示值向 5 取整，避免旧缓存乘数换算出 28% 这类滑块对不上的值 */
  return Math.max(0, Math.min(100, Math.round(t / 5) * 5));
}

function openFieldPop(L) {
  var isVec = !!(L && L.kind === 'vector' && L.polygons && L.polygons.length);
  var isSite = !!(L && L.kind === 'site' && L.ds && L.ds.columns && L.ds.columns.length);
  var isGrid = !!(L && L.kind === 'grid' && L.ds && L.ds.columns && L.ds.columns.length);
  if (!isVec && !isSite && !isGrid) { showErr('该图层暂无可设置的属性'); return; }
  FIELD_L = L;
  FIELD_TMP = {
    /* 1107a：旧着色模式（rat/grade/band）已从下拉里删除，缓存里的旧值归一成 single；
       rat 归一时按制式补单色（5G 蓝、4G 红），图层视觉不变 */
    styleMode: (function () {
      var _m = L.styleMode || 'single';
      return (_m === 'rat' || _m === 'grade' || _m === 'band') ? 'single' : _m;
    })(),
    single: rgbaToHex(L.singleColor || (L.rat === '5G' ? 'rgba(52,152,219,0.7)' : 'rgba(231,76,60,0.7)')),
    colorField: L.colorField || null,
    colorMap: L.colorMap ? JSON.parse(JSON.stringify(L.colorMap)) : {},
    stroke: rgbaToHex(L.strokeColor || '#c86bff'),
    lineWidth: L.lineWidth || 2.5,
    bandOverride: L.bandOverride ? JSON.parse(JSON.stringify(L.bandOverride)) : null,
    sectorShape: L.sectorShape ? { r: L.sectorShape.r, beam: L.sectorShape.beam } : null,
    nameField: (isVec ? L.nameField : L.nameCol) || '',
    labelOn: !!L.labelOn,
    opacity: (L.opacity == null ? 1 : L.opacity),
    gradeField: L.gradeField || null,
    gradeMethod: L.gradeMethod || 'equal',
    gradeN: L.gradeN || 5,
    gradeRamp: (L.gradeRamp == null ? 0 : L.gradeRamp),
    gradeColors: L.gradeColors ? L.gradeColors.slice() : null,
    filters: filtersToEdit(L.filters),
    /* 选择页：字段 + 多个值（或关系），只画圈、不进缓存；空选择时预留一行空值方便直接输入 */
    selField: (L.selDef && L.selDef.field) || '',
    selValues: (L.selDef && L.selDef.values && L.selDef.values.length) ? L.selDef.values.slice() : ['']
  };
  var t = document.getElementById('fldTitle');
  if (t) t.textContent = isSite ? '工参图层属性' : (isGrid ? '栅格图层属性' : '边界图层属性');
  var sub = document.getElementById('fldSub');
  if (sub) sub.textContent = L.name;
  renderFieldBody();
  document.getElementById('fieldMask').classList.add('show');
  var el = document.getElementById('fieldPop');
  el.classList.add('show');
  placeFieldPop();
}

/* 首次打开居中；之后沿用用户拖动/缩放后的位置与大小 */
function placeFieldPop() {
  var el = document.getElementById('fieldPop');
  if (!el || el._placed) return;
  var w = el.offsetWidth || 560, h = el.offsetHeight || 420;
  el.style.left = Math.max(12, Math.round((window.innerWidth - w) / 2)) + 'px';
  el.style.top = Math.max(12, Math.round((window.innerHeight - h) / 2)) + 'px';
  el._placed = true;
}

/* 弹窗拖动：按住标题栏移动，位置限制在视口内 */
function bindDlgDrag(el, head) {
  if (!el || !head || head._dragBound) return;
  head._dragBound = true;
  head.addEventListener('mousedown', function (e) {
    if (e.button !== 0 || (e.target.closest && e.target.closest('button'))) return;
    e.preventDefault();
    var sx = e.clientX, sy = e.clientY;
    var ol = el.offsetLeft, ot = el.offsetTop;
    function mv(ev) {
      var nl = ol + (ev.clientX - sx), nt = ot + (ev.clientY - sy);
      nl = Math.max(-el.offsetWidth + 90, Math.min(nl, window.innerWidth - 90));
      nt = Math.max(0, Math.min(nt, window.innerHeight - 40));
      el.style.left = nl + 'px';
      el.style.top = nt + 'px';
    }
    function up() {
      document.removeEventListener('mousemove', mv);
      document.removeEventListener('mouseup', up);
    }
    document.addEventListener('mousemove', mv);
    document.addEventListener('mouseup', up);
  });
}

function fieldKeys(L) {
  var keys = [];
  if (L.kind === 'vector') {
    var p = (L.polygons[0] && L.polygons[0].props) || {};
    for (var k in p) keys.push(k);
  } else {
    keys = L.ds.columns.slice();
  }
  keys.sort();
  return keys;
}

function fieldPages(L) {
  if (L.kind === 'grid') return [{ k: 'info', t: '信息' }, { k: 'filter', t: '筛选' }, { k: 'select', t: '选择' }];
  var a = [{ k: 'info', t: '信息' }, { k: 'name', t: '名称' }];
  if (L.kind === 'site') a.push({ k: 'style', t: '符号化' });
  if (L.kind === 'vector') a.push({ k: 'border', t: '边框' });
  a.push({ k: 'filter', t: '筛选' });
  a.push({ k: 'select', t: '选择' });
  return a;   /* 注记开关并进「名称」页：名称和"要不要显示"本来是一个动作 */
}

/* ---- 图层筛选（QGIS 式）：条件行存 L.filters，筛掉的要素不画、点不中、统计导出不算 ---- */
var FILTER_OPS = [
  { v: 'eq', t: '等于' }, { v: 'ne', t: '不等于' },
  { v: 'gt', t: '大于' }, { v: 'lt', t: '小于' },
  { v: 'contains', t: '包含' }, { v: 'between', t: '介于' }
];
/* 存储形态 {field,op,v1,v2,s} → 编辑形态 {field,op,v1,v2}（v1/v2 均为输入框字符串） */
function filtersToEdit(list) {
  var out = [];
  (list || []).forEach(function (ft) {
    if (!ft || !ft.field) return;
    var r = { field: ft.field, op: ft.op || 'eq', v1: '', v2: '' };
    if (ft.op === 'between') {
      r.v1 = (ft.v1 == null ? '' : String(ft.v1));
      r.v2 = (ft.v2 == null ? '' : String(ft.v2));
    } else if (ft.op === 'gt' || ft.op === 'lt') {
      r.v1 = (ft.v1 == null ? '' : String(ft.v1));
    } else {
      r.v1 = (ft.s == null ? '' : String(ft.s));
    }
    out.push(r);
  });
  return out;
}
function _fltNumOrNull(v) {
  if (v == null || v === '') return null;
  var n = Number(v);
  return isFinite(n) ? n : undefined;   /* undefined = 非数字，整行丢弃 */
}
/* 清洗：字段或值为空的行丢弃；数值条件非数字的行丢弃；介于单边为空=开区间。
   接受编辑形态与存储形态两种输入，输出一律是干净的存储形态（不带 colIdx/isNum 缓存，
   matchConds 下次用时重算，防列变化后缓存过期）。 */
function cleanFilters(rows) {
  var out = [];
  (rows || []).forEach(function (r) {
    if (!r || !r.field) return;
    var op = r.op || 'eq';
    if (op === 'between') {
      var a = _fltNumOrNull(r.v1), b = _fltNumOrNull(r.v2);
      if (a === undefined || b === undefined) return;
      if (a === null && b === null) return;
      out.push({ field: r.field, op: 'between', v1: a, v2: b, s: null });
    } else if (op === 'gt' || op === 'lt') {
      var n = _fltNumOrNull(r.v1);
      if (n === null || n === undefined) return;
      out.push({ field: r.field, op: op, v1: n, v2: null, s: null });
    } else if (op === 'eq' || op === 'ne' || op === 'contains') {
      var s = (r.s != null) ? String(r.s) : ((r.v1 != null) ? String(r.v1) : '');
      if (s === '') return;
      out.push({ field: r.field, op: op, v1: null, v2: null, s: s });
    }
    /* 1229f B11：未知 op 直接丢弃——旧写法原样保留，matchConds 认不出就恒通过、筛选静默失效 */
  });
  return out;
}
/* 按 L.filters 重算行级/多边形级通过标志（不重建缓冲/桶，调用方决定要不要重建）。
   栅格没有掩码：rebuildBuckets 里 matchConds 直接生效。 */
function refreshFilterMasks(L) {
  if (!L) return;
  var f = L.filters || [];
  if (L.kind === 'site') {
    if (!f.length || !L.ds) { L.rowPass = null; return; }
    var n = L.ds.n, m = new Uint8Array(n);
    for (var i = 0; i < n; i++) m[i] = matchConds(L, i) ? 1 : 0;
    L.rowPass = m;
  } else if (L.kind === 'vector') {
    var polys = L.polygons || [];
    for (var p = 0; p < polys.length; p++) {
      polys[p]._pass = f.length ? matchVecConds(polys[p], f) : true;
    }
    /* 离屏矢量缓存按 citySel/cityCode/dpr 键控：筛选变化也要让它失效，否则还贴旧图 */
    L._fltSig = (L._fltSig || 0) + 1;
  }
}

/* ---- 图层选择（QGIS 式多值或选择）：命中要素只画圈，不动其它状态 ---- */
var SEL_RING_MAX = 500;   /* 圈数上限：再多既看不清又拖帧；总数照实显示 */
/* 清洗：去空白、空行丢弃，保留原值（匹配时再统一小写） */
function cleanSelValues(vals) {
  var out = [];
  (vals || []).forEach(function (v) {
    var s = String(v == null ? '' : v).trim();
    if (s !== '') out.push(s);
  });
  return out;
}
/* 扫描并写回 L.selDef / L.selIdx / L.selPgs / L.selTotal。
   或关系：字段值（按文本、不区分大小写）包含任意一个值即命中。
   尊重图层已有筛选：栅格/工参走 matchConds，边界走 _pass。字段或值为空 = 清除选择。 */
function applyLayerSelection(L, field, values) {
  if (!L) return;
  var vals = cleanSelValues(values);
  if (!field || !vals.length) {
    L.selDef = null; L.selIdx = null; L.selPgs = null; L.selTotal = 0;
    return;
  }
  var needles = vals.map(function (s) { return s.toLowerCase(); });
  var total = 0, q;
  function _hit(s) {
    for (q = 0; q < needles.length; q++) {
      if (s.indexOf(needles[q]) >= 0) return true;
    }
    return false;
  }
  if (L.kind === 'vector') {
    var pgs = [];
    var polys = L.polygons || [];
    for (var p = 0; p < polys.length; p++) {
      var pg = polys[p];
      if (pg._pass === false) continue;
      var pv = pg.props ? pg.props[field] : undefined;
      if (_hit(String(pv == null ? '' : pv).toLowerCase())) {
        total++;
        if (pgs.length < SEL_RING_MAX) pgs.push(pg);
      }
    }
    L.selDef = { field: field, values: vals };
    L.selIdx = null; L.selPgs = pgs; L.selTotal = total;
    return;
  }
  var ds = L.ds;
  if (!ds) {
    L.selDef = null; L.selIdx = null; L.selPgs = null; L.selTotal = 0;
    return;
  }
  var numArr = ds.num ? ds.num[field] : null;
  var colIdx = ds.columns.indexOf(field);
  var txtArr = null;
  if (!numArr) {
    if (colIdx < 0) {
      /* 字段已不在列里：留定义、记 0 命中，重开弹窗还能看到输过的值 */
      L.selDef = { field: field, values: vals };
      L.selIdx = []; L.selPgs = null; L.selTotal = 0;
      return;
    }
    try { txtArr = ds.columnText(field); } catch (e) { txtArr = null; }
  }
  var hasFilter = rowFilterOn(L);
  var idx = [];
  for (var i = 0; i < ds.n; i++) {
    if (hasFilter && !matchConds(L, i)) continue;
    var v = numArr ? numArr[i] : (txtArr ? txtArr[i] : ds.value(i, field));
    if (_hit(String(v == null ? '' : v).toLowerCase())) {
      total++;
      if (idx.length < SEL_RING_MAX) idx.push(i);
    }
  }
  L.selDef = { field: field, values: vals };
  L.selIdx = idx; L.selPgs = null; L.selTotal = total;
}

/* 右栏内容：只渲染当前页，避免一长条堆到底 */
function renderFieldPane(L, T) {
  var isSite = L.kind === 'site';
  var isVec = L.kind === 'vector';
  var h = '', i;

  if (FIELD_PAGE === 'info') {
    h += '<div class="fld"><span>图层名</span><div class="fld-layer">' + esc(L.name) + '</div></div>';
    h += '<div class="fld"><span>规模</span><div class="fld-layer">' +
      (isVec ? (L.polygons.length.toLocaleString() + ' 个场景')
             : (L.ds.n.toLocaleString() + ' 行 · ' + L.ds.columns.length + ' 列')) + '</div></div>';
    if (isSite) {
      h += '<div class="fld"><span>制式</span><div class="fld-layer">' +
        (L.rat === '5G' ? '5G' : (L.rat === '4G' ? '4G' : '未识别')) + '</div></div>';
    }
    if (isSite || isVec) {
      h += '<div class="fld"><span>当前名称字段</span><div class="fld-layer">' +
        esc((isSite ? L.nameCol : L.nameField) || '自动识别') + '</div></div>';
    }
    h += '<div class="fld"><span>透明度 <b id="fldOpTxt">' + layerTransparency(L, T.opacity) + '%</b></span>' +
      '<input type="range" id="fldOp" min="0" max="100" step="5" value="' + layerTransparency(L, T.opacity) + '"></div>';
    h += '<div class="fld" style="color:var(--fg3);font-size:11.5px;line-height:1.6">' +
      (isSite ? '工参图层：按扇区/圆点绘制，颜色由「符号化」页决定。'
              : (isVec ? '边界图层：场景统计的底图，样式见「边框」页。'
                       : '栅格图层：按指标档位着色，颜色由顶栏「指标」决定。')) + '</div>';
    return h;
  }

  if (FIELD_PAGE === 'name') {
    var keys = fieldKeys(L);
    var nameOpts = [{ v: '', t: '（自动识别）' }];
    for (i = 0; i < keys.length; i++) nameOpts.push({ v: keys[i], t: keys[i] });
    h += '<div class="fld"><span>名称字段（注记 / 搜索 / 导出用）</span>' +
      fldDselHtml('fldSel', T.nameField || '', nameOpts) + '<div id="fldPrev"></div></div>';
    h += '<div class="fld"><label class="fld-chk"><input type="checkbox" id="fldLabelOn"' +
      (T.labelOn ? ' checked' : '') + '> 在地图上显示名称</label></div>';
    h += '<div class="fld" style="color:var(--fg3);font-size:11.5px;line-height:1.6">' +
      '缩放 14 级以上才显示。多图层要同时开关注记时，需逐层在此勾选。</div>';
    return h;
  }

  if (FIELD_PAGE === 'style' && isSite) {
    h += '<div class="fld"><span>着色方式</span>' + fldDselHtml('fldMode', T.styleMode, [
      { v: 'single', t: '单色' },
      { v: 'field', t: '按字段分类' }
    ]) + '</div>';
    /* 扇区形状（1107a）：图层级全局半径/波束角，与着色方式平级、在其下方；只对宏站扇区有效 */
    var _shpDef = sectorShapeOf(L);
    var _shpCur = T.sectorShape || {};
    var _shpR = (isFinite(_shpCur.r) && _shpCur.r > 0) ? _shpCur.r : _shpDef.r;
    var _shpB = (isFinite(_shpCur.beam) && _shpCur.beam > 0) ? _shpCur.beam : _shpDef.beam;
    h += '<div class="fld"><span>扇区形状</span></div>' +
      '<div style="display:flex;gap:8px">' +
      '<div class="fld" style="flex:1"><span>半径（米）</span>' +
      '<input type="number" id="fldSecR" min="5" max="500" step="5" value="' + _shpR + '"></div>' +
      '<div class="fld" style="flex:1"><span>波束角（度）</span>' +
      '<input type="number" id="fldSecB" min="10" max="360" step="5" value="' + _shpB + '"></div></div>' +
      '<div class="fld" style="color:var(--fg3);font-size:11.5px">只对宏站扇区有效，室分圆固定 20/15 米。</div>';
    if (T.styleMode === 'single') {
      h += '<div class="fld"><span>颜色</span><div class="fld-color">' +
        '<input type="color" id="fldColor" value="' + T.single + '">' +
        '<b id="fldColorTxt">' + T.single + '</b></div></div>';
      h += '<div class="fld"><span>常用颜色</span><div class="sw-row">';
      var SW = ['#e74c3c','#e67e22','#f1c40f','#2ecc71','#1abc9c','#3498db',
                '#9b59b6','#e84393','#795548','#7f8c8d','#2c3e50','#ffffff'];
      for (var si = 0; si < SW.length; si++) {
        h += '<i class="sw' + (String(T.single).toLowerCase() === SW[si] ? ' on' : '') +
          '" data-c="' + SW[si] + '" style="background:' + SW[si] + '"></i>';
      }
      h += '</div></div>';
    }
    if (T.styleMode === 'field') {
      var keys2 = fieldKeys(L);
      var cOpts = [{ v: '', t: '（选择字段）' }];
      for (i = 0; i < keys2.length; i++) cOpts.push({ v: keys2[i], t: keys2[i] });
      h += '<div class="fld"><span>分类字段</span>' + fldDselHtml('fldCField', T.colorField || '', cOpts) +
        '</div><div id="fldClassList"></div>';
    }
    return h;
  }

  if (FIELD_PAGE === 'border' && isVec) {
    h += '<div class="fld"><span>边框颜色</span><div class="fld-color">' +
      '<input type="color" id="fldStroke" value="' + T.stroke + '">' +
      '<b id="fldStrokeTxt">' + T.stroke + '</b></div></div>';
    h += '<div class="fld"><span>线宽 <b id="fldLWTxt">' + T.lineWidth + '</b> px</span>' +
      '<input type="range" id="fldLW" min="0.5" max="8" step="0.5" value="' + T.lineWidth + '"></div>';
    return h;
  }

  if (FIELD_PAGE === 'filter') {
    var nF = (T.filters || []).length;
    h += '<div class="fld"><span>当前状态</span><div class="fld-layer">' +
      (nF ? ('已设置 ' + nF + ' 个条件，点「应用」后生效（多条件为“且”）') : '未筛选：显示全部要素') + '</div></div>';
    h += '<div id="fltRows"></div>';
    h += '<div class="fld flt-btns"><button type="button" id="fltAdd">+ 添加条件</button>' +
      '<button type="button" id="fltClear">清空全部</button></div>';
    h += '<div class="fld" style="color:var(--fg3);font-size:11.5px;line-height:1.6">' +
      '筛掉的要素不显示、点不中，统计和导出也不计入；条件保存在缓存里，刷新后仍在。' +
      '顶部搜索不受筛选影响。「介于」只填一边表示开区间。</div>';
    return h;
  }

  if (FIELD_PAGE === 'select') {
    var _selTotal = L.selTotal || 0;
    var _selDrawn = L.selIdx ? L.selIdx.length : (L.selPgs ? L.selPgs.length : 0);
    h += '<div class="fld"><span>当前状态</span><div class="fld-layer" id="selStatus">' +
      (_selTotal ? ('已选择：匹配 ' + _selTotal.toLocaleString() + ' 个要素' +
        (_selTotal > _selDrawn ? '，只画前 ' + _selDrawn + ' 个圈' : '，各画一个圈'))
        : '未选择：选一个字段、输几个值，点「应用」后命中的要素各画一个圈') + '</div></div>';
    var _selKeys = fieldKeys(L);
    var _selOpts = [{ v: '', t: '（选择字段）' }];
    for (i = 0; i < _selKeys.length; i++) _selOpts.push({ v: _selKeys[i], t: _selKeys[i] });
    h += '<div class="fld"><span>字段</span>' + fldDselHtml('selField', T.selField || '', _selOpts) + '</div>';
    h += '<div class="fld"><span>值（多个值是“或”关系）</span></div>';
    h += '<div id="selRows"></div>';
    h += '<div class="fld flt-btns"><button type="button" id="selAdd">+ 添加值</button>' +
      '<button type="button" id="selClear">清除选择</button></div>';
    h += '<div class="fld" style="color:var(--fg3);font-size:11.5px;line-height:1.6">' +
      '字段值包含其中任意一个值（不区分大小写）就选中，圈的样式与搜索高亮一致。' +
      '只画圈，不影响统计、导出、点选和筛选；关弹窗圈还在，点「清除选择」去掉；刷新后不保留。</div>';
    return h;
  }
  return h;
}

/* 筛选页条件行：字段/条件下拉用自定义下拉（与名称/符号化页、顶栏同款 .dsel），
   状态存在 T.filters 行里，换条件重渲染整页时不丢；值输入只写临时表不重渲染（否则每敲一个字就丢焦点） */
function renderFilterRows() {
  var L = FIELD_L, T = FIELD_TMP;
  var box = document.getElementById('fltRows');
  if (!L || !T || !box) return;
  var keys = fieldKeys(L);
  var rows = T.filters || (T.filters = []);
  var h = '';
  for (var ri = 0; ri < rows.length; ri++) {
    var r = rows[ri];
    h += '<div class="flt-row" data-ri="' + ri + '">';
    var _fOpts = [{ v: '', t: '（选择字段）' }];
    for (var ki = 0; ki < keys.length; ki++) _fOpts.push({ v: keys[ki], t: keys[ki] });
    h += fldDselHtml('fltF' + ri, r.field || '', _fOpts);
    var _oOpts = [];
    for (var oi = 0; oi < FILTER_OPS.length; oi++) _oOpts.push({ v: FILTER_OPS[oi].v, t: FILTER_OPS[oi].t });
    h += fldDselHtml('fltO' + ri, r.op || 'eq', _oOpts, 'flt-op');
    h += '<input type="text" data-k="v1" value="' + esc(r.v1 || '') + '" placeholder="值" autocomplete="off">';
    if (r.op === 'between') {
      h += '<input type="text" data-k="v2" value="' + esc(r.v2 || '') + '" placeholder="到" autocomplete="off">';
    }
    h += '<button type="button" data-k="del" title="删除这行">×</button></div>';
  }
  box.innerHTML = h;
  Array.prototype.forEach.call(box.querySelectorAll('.flt-row'), function (rowEl) {
    var idx = parseInt(rowEl.getAttribute('data-ri'), 10);
    var row = rows[idx];
    if (!row) return;
    fldDselBind('fltF' + idx, function (v) { row.field = v || ''; });
    fldDselBind('fltO' + idx, function (v) { row.op = v; renderFieldBody(); });
    var v1 = rowEl.querySelector('[data-k="v1"]');
    if (v1) v1.oninput = function () { row.v1 = this.value; };
    var v2 = rowEl.querySelector('[data-k="v2"]');
    if (v2) v2.oninput = function () { row.v2 = this.value; };
    var del = rowEl.querySelector('[data-k="del"]');
    if (del) del.onclick = function () { rows.splice(idx, 1); renderFieldBody(); };
  });
}

/* 选择页值行：每行一个值（或关系），只写临时表不重渲染，增删行才重渲染整页 */
function renderSelRows() {
  var L = FIELD_L, T = FIELD_TMP;
  var box = document.getElementById('selRows');
  if (!L || !T || !box) return;
  var rows = T.selValues || (T.selValues = []);
  var h = '';
  for (var ri = 0; ri < rows.length; ri++) {
    h += '<div class="flt-row" data-ri="' + ri + '">' +
      '<input type="text" data-k="v" value="' + esc(rows[ri] || '') + '" placeholder="值，包含匹配" autocomplete="off">' +
      '<button type="button" data-k="del" title="删除这行">×</button></div>';
  }
  box.innerHTML = h;
  Array.prototype.forEach.call(box.querySelectorAll('.flt-row'), function (rowEl) {
    var idx = parseInt(rowEl.getAttribute('data-ri'), 10);
    var inp = rowEl.querySelector('[data-k="v"]');
    if (inp) inp.oninput = function () { rows[idx] = this.value; };
    var del = rowEl.querySelector('[data-k="del"]');
    if (del) del.onclick = function () { rows.splice(idx, 1); renderFieldBody(); };
  });
}

/* 属性弹窗内的自定义下拉：与顶栏 .dsel 同一套样式/交互。
   cls：追加到 .dsel 上的类（如筛选页条件列的 flt-op，用于定宽） */
function fldDselHtml(id, cur, options, cls) {
  var curT = '';
  for (var i = 0; i < options.length; i++) if (options[i].v === cur) curT = options[i].t;
  if (!curT && options.length) curT = options[0].t;
  var h = '<div class="dsel' + (cls ? ' ' + cls : '') + '" id="' + id + 'Dsel" style="width:100%">' +
    '<button type="button" class="dsel-btn" aria-haspopup="listbox" aria-expanded="false" style="width:100%" title="' + esc(curT) + '">' +
    '<b id="' + id + 'Cur">' + esc(curT) + '</b>' +
    '<svg class="chev" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button>' +
    '<div class="dsel-pop" role="listbox">';
  for (i = 0; i < options.length; i++) {
    h += '<button type="button" role="option" data-v="' + esc(options[i].v) + '" title="' + esc(options[i].t) + '"' +
      (options[i].v === cur ? ' class="on"' : '') + '><span>' + esc(options[i].t) + '</span></button>';
  }
  h += '</div></div>';
  return h;
}
/* 属性弹窗内下拉的弹层走 portal：.ld-pane 是 overflow-y:auto，#fieldPop 有
   backdrop-filter（会成为 fixed 定位的包含块）且 overflow:hidden，直接 absolute
   会被内容区裁剪。打开时把 .dsel-pop 挪到 body 做 fixed 定位、跟随按钮，关闭时挪回去。
   顶栏 .dsel 不走这里（不在 #fieldPop 内），行为不变。 */
function fldDselCleanup() {
  /* 弹窗重渲染/关闭时，挪到 body 的弹层已成孤儿，直接删掉（容器已重建或已关闭） */
  Array.prototype.forEach.call(document.querySelectorAll('body > .dsel-pop.fld-moved'), function (p) {
    if (p.parentNode) p.parentNode.removeChild(p);
  });
  if (fldDselBind._all) fldDselBind._all = [];
}
function fldDselBind(id, onPick) {
  var box = document.getElementById(id + 'Dsel');
  if (!box) return;
  var btn = box.querySelector('.dsel-btn');
  var pop = box.querySelector('.dsel-pop');
  var inFieldPop = !!(box.closest && box.closest('#fieldPop'));
  var _followOn = false;
  function placePop() {
    if (!inFieldPop || !pop._moved) return;
    var r = btn.getBoundingClientRect();
    pop.style.width = Math.max(r.width, 158) + 'px';
    var ph = pop.offsetHeight;
    var top = r.bottom + 7, left = r.left;
    if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - 7 - ph);
    var pw = pop.offsetWidth;
    if (left + pw > window.innerWidth - 8) left = Math.max(8, window.innerWidth - 8 - pw);
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }
  function onScrollFollow() {
    if (!box.classList.contains('open') || !pop._moved) { stopFollow(); return; }
    var pane = document.querySelector('#fieldPop .ld-pane');
    if (!pane) { close(); return; }
    var r = btn.getBoundingClientRect();
    var pr = pane.getBoundingClientRect();
    /* 按钮滚出内容区可见范围就收起，否则跟随按钮走 */
    if (r.bottom <= pr.top + 2 || r.top >= pr.bottom - 2) { close(); return; }
    placePop();
  }
  function startFollow() {
    if (_followOn || !inFieldPop) return;
    _followOn = true;
    window.addEventListener('scroll', onScrollFollow, true);
    window.addEventListener('resize', onScrollFollow);
  }
  function stopFollow() {
    if (!_followOn) return;
    _followOn = false;
    window.removeEventListener('scroll', onScrollFollow, true);
    window.removeEventListener('resize', onScrollFollow);
  }
  function movePopOut() {
    if (!inFieldPop || pop._moved) return;
    document.body.appendChild(pop);
    pop._moved = true;
    pop.classList.add('fld-moved');
    pop.style.position = 'fixed';
    pop.style.zIndex = '80';
    pop.style.margin = '0';
    /* 脱离 #fieldPop 后 #fieldPop .dsel-pop 的 max-height:240px 不再命中，弹层会按
       全高渲染（40 个选项约 1270px），placePop 只能把它顶到视口顶；内联带上限高 */
    pop.style.maxHeight = '240px';
    pop.style.overflowY = 'auto';
    /* 脱离 .dsel 后 .dsel.open .dsel-pop 的显隐选择器不再命中，改内联显隐 */
    pop.style.opacity = '1';
    pop.style.transform = 'none';
    pop.style.pointerEvents = 'auto';
    placePop();
  }
  function movePopBack() {
    if (!pop._moved) return;
    pop._moved = false;
    pop.classList.remove('fld-moved');
    pop.style.position = ''; pop.style.left = ''; pop.style.top = '';
    pop.style.width = ''; pop.style.zIndex = ''; pop.style.margin = '';
    pop.style.maxHeight = ''; pop.style.overflowY = '';
    pop.style.opacity = ''; pop.style.transform = ''; pop.style.pointerEvents = '';
    box.appendChild(pop);
  }
  function close() {
    box.classList.remove('open');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    movePopBack();
    stopFollow();
  }
  if (btn) btn.onclick = function (e) {
    e.stopPropagation();
    var willOpen = !box.classList.contains('open');
    /* 先关掉属性弹窗里其它打开的下拉（顶栏 .dsel 同款互斥） */
    (fldDselBind._all || []).forEach(function (en) { if (en.box !== box) en.close(); });
    if (willOpen) {
      box.classList.add('open');
      btn.setAttribute('aria-expanded', 'true');
      movePopOut();
      startFollow();
    } else {
      close();
    }
  };
  Array.prototype.forEach.call(pop.querySelectorAll('button'), function (b) {
    b.onclick = function (e) {
      e.stopPropagation();
      Array.prototype.forEach.call(pop.querySelectorAll('button'), function (x) { x.classList.toggle('on', x === b); });
      /* 按钮文字立即跟上选中项（之前只在重渲染后才更新，名称页会滞后） */
      var _lbl = box.querySelector('.dsel-btn b');
      if (_lbl) {
        var _sp = b.querySelector('span');
        _lbl.textContent = _sp ? _sp.textContent : b.textContent;
        btn.title = _lbl.textContent;   /* 1229f A7 */
      }
      if (onPick) onPick(b.getAttribute('data-v'));
      close();
    };
  });
  fldDselBind._all = fldDselBind._all || [];
  fldDselBind._all.push({ box: box, close: close });
  /* 点弹窗外关闭：文档级监听只装一次，统一收起属性弹窗里所有打开的下拉 */
  if (!fldDselBind._doc) {
    fldDselBind._doc = true;
    document.addEventListener('click', function () {
      (fldDselBind._all || []).forEach(function (en) { en.close(); });
    });
  }
}

function renderFieldBody() {
  fldDselCleanup();   /* 重渲染前先清掉挪到 body 的下拉弹层（容器要重建，孤儿弹层直接删） */
  var L = FIELD_L, T = FIELD_TMP;
  var nav = document.getElementById('fldNav');
  var body = document.getElementById('fldBody');
  if (!L || !T || !nav || !body) return;
  var pages = fieldPages(L);
  var okPage = false;
  for (var p = 0; p < pages.length; p++) if (pages[p].k === FIELD_PAGE) okPage = true;
  if (!okPage) FIELD_PAGE = 'info';

  var nh = '';
  for (var i = 0; i < pages.length; i++) {
    nh += '<button type="button" data-pg="' + pages[i].k + '"' +
      (FIELD_PAGE === pages[i].k ? ' class="on"' : '') + '>' + pages[i].t + '</button>';
  }
  nav.innerHTML = nh;
  Array.prototype.forEach.call(nav.querySelectorAll('button'), function (b) {
    b.onclick = function () { FIELD_PAGE = b.getAttribute('data-pg'); renderFieldBody(); };
  });

  body.innerHTML = renderFieldPane(L, T);
  bindFieldEvents();
  if (FIELD_PAGE === 'name') updateFieldPreview();
  if (FIELD_PAGE === 'style') { renderClassList(); }
}

function bindFieldEvents() {
  var T = FIELD_TMP;
  var $ = function (id) { return document.getElementById(id); };
  if (T === null) return;
  fldDselBind('fldSel', function (v) { T.nameField = v || ''; updateFieldPreview(); });
  fldDselBind('fldMode', function (v) { T.styleMode = v; renderFieldBody(); });
  /* 扇区形状输入（1107a）：即时写进临时表，点「应用」后生效 */
  (function () {
    var _sr = $('fldSecR'), _sb = $('fldSecB');
    if (!_sr && !_sb) return;
    function _syncSec() {
      var _r = _sr ? parseFloat(_sr.value) : NaN, _b = _sb ? parseFloat(_sb.value) : NaN;
      /* #17：半径钳 5–500 米、波束角钳 10–360°，非法值进不了临时表 */
      if (isFinite(_r)) _r = Math.min(500, Math.max(5, _r));
      if (isFinite(_b)) _b = Math.min(360, Math.max(10, _b));
      T.sectorShape = { r: isFinite(_r) ? _r : null, beam: isFinite(_b) ? _b : null };
    }
    function _syncSecBack() {
      _syncSec();
      /* 失焦/回车时把钳制后的值写回输入框，存什么、框里就显示什么（输入过程中不改写，免得打断 typing） */
      if (_sr && T.sectorShape && isFinite(T.sectorShape.r)) _sr.value = String(T.sectorShape.r);
      if (_sb && T.sectorShape && isFinite(T.sectorShape.beam)) _sb.value = String(T.sectorShape.beam);
    }
    if (_sr) { _sr.oninput = _syncSec; _sr.onchange = _syncSecBack; }
    if (_sb) { _sb.oninput = _syncSec; _sb.onchange = _syncSecBack; }
  })();
  if ($('fldColor')) $('fldColor').oninput = function () {
    T.single = this.value;
    var t = $('fldColorTxt'); if (t) t.textContent = this.value;
  };
  fldDselBind('fldCField', function (v) {
    T.colorField = v || null; T.colorMap = {}; renderFieldBody();
  });
  if ($('fldStroke')) $('fldStroke').oninput = function () {
    T.stroke = this.value;
    var t = $('fldStrokeTxt'); if (t) t.textContent = this.value;
  };
  if ($('fldLW')) $('fldLW').oninput = function () {
    T.lineWidth = parseFloat(this.value);
    var t = $('fldLWTxt'); if (t) t.textContent = this.value;
  };
  if ($('fldLabelOn')) $('fldLabelOn').onchange = function () { T.labelOn = this.checked; };
  if ($('fldOp')) $('fldOp').oninput = function () {
    /* 滑块是透明度：反推乘数 L.opacity = (1 - 透明度) / 基础不透明度。
       透明度 0（完全不透明）时乘数 >1（栅格 1.11、工参 1.43），Canvas/WebGL 会 clamp 到 1 */
    var base = layerBaseOpacity(FIELD_L);
    T.opacity = (1 - parseFloat(this.value) / 100) / base;
    var t = $('fldOpTxt'); if (t) t.textContent = this.value + '%';
  };
  Array.prototype.forEach.call(document.querySelectorAll('#fldBody .sw'), function (el) {
    el.onclick = function () {
      T.single = el.getAttribute('data-c');
      renderFieldBody();
    };
  });
  if ($('fldReset')) $('fldReset').onclick = function () {
    T.styleMode = 'single';
    T.single = (FIELD_L && FIELD_L.rat === '5G') ? '#3498db' : '#e74c3c';
    T.colorField = null; T.colorMap = {};
    T.bandOverride = null; T.sectorShape = null;
    T.stroke = '#c86bff'; T.lineWidth = 2.5; T.nameField = ''; T.labelOn = false; T.opacity = 1;
    T.gradeField = null; T.gradeMethod = 'equal'; T.gradeN = 5; T.gradeRamp = 0; T.gradeColors = null;
    renderFieldBody();
  };
  if (FIELD_PAGE === 'filter') {
    renderFilterRows();
    if ($('fltAdd')) $('fltAdd').onclick = function () {
      (T.filters || (T.filters = [])).push({ field: '', op: 'eq', v1: '', v2: '' });
      renderFieldBody();
    };
    if ($('fltClear')) $('fltClear').onclick = function () {
      T.filters = [];
      renderFieldBody();
    };
  }
  if (FIELD_PAGE === 'select') {
    renderSelRows();
    fldDselBind('selField', function (v) { T.selField = v || ''; });
    if ($('selAdd')) $('selAdd').onclick = function () {
      (T.selValues || (T.selValues = [])).push('');
      renderFieldBody();
    };
    /* 清除选择立即生效（不用再点「应用」）：表单与图上的圈一起去掉 */
    if ($('selClear')) $('selClear').onclick = function () {
      T.selField = ''; T.selValues = [];
      if (FIELD_L) {
        FIELD_L.selDef = null; FIELD_L.selIdx = null; FIELD_L.selPgs = null; FIELD_L.selTotal = 0;
      }
      renderFieldBody();
      renderLayerList();
      scheduleDraw();
    };
  }
  if ($('fldApply')) $('fldApply').onclick = applyFieldPop;
}

/* 按字段分类时的分类清单：每类一个颜色块，改完立即写进临时表 */
function renderClassList() {
  var L = FIELD_L, T = FIELD_TMP;
  var box = document.getElementById('fldClassList');
  if (!box) return;
  if (!L || L.kind !== 'site' || T.styleMode !== 'field' || !T.colorField) { box.innerHTML = ''; return; }
  var arr = null;
  try { arr = L.ds.columnText(T.colorField); } catch (e) { arr = null; }
  if (!arr) { box.innerHTML = ''; return; }
  var seen = {}, order = [];
  for (var i = 0; i < arr.length && order.length < 60; i++) {
    var v = (arr[i] == null || arr[i] === '') ? '（空）' : String(arr[i]);
    if (seen[v]) continue;
    seen[v] = 1; order.push(v);
  }
  var h = '<div class="fld-lbl">共 ' + order.length + (order.length >= 60 ? '+ ' : ' ') + '类，点色块可改</div>';
  for (var j = 0; j < order.length; j++) {
    var v2 = order[j];
    var hex = rgbaToHex(T.colorMap[v2] || ('rgba(' + SITE_PALETTE[j % SITE_PALETTE.length].join(',') + ',1)'));
    h += '<div class="fld-cls"><input type="color" value="' + hex + '" data-cls="' + esc(v2) + '">' +
      '<span title="' + esc(v2) + '">' + esc(v2) + '</span></div>';
  }
  box.innerHTML = h;
  Array.prototype.forEach.call(box.querySelectorAll('input[type=color]'), function (inp) {
    inp.oninput = function () {
      T.colorMap[inp.getAttribute('data-cls')] = hexToRgba(inp.value, 0.7);
    };
  });
}

/* 预览前 3 个取值：选完立刻能看出对不对，不必等导出才发现 */
function updateFieldPreview() {
  var L = FIELD_L, T = FIELD_TMP;
  var prev = document.getElementById('fldPrev');
  if (!L || !T || !prev) return;
  var field = T.nameField || '';
  var vals = [];
  if (L.kind === 'site') {
    var col = field || L._nameColAuto;
    if (!col) { prev.innerHTML = '<span class="warn">没有识别出名称列，请在下拉里指定</span>'; return; }
    var lim = Math.min(L.ds.n, 3000);
    for (var i = 0; i < lim && vals.length < 3; i++) {
      var sv = L.ds.value(i, col);
      sv = sv == null ? '' : String(sv).trim();
      if (sv) vals.push(sv);
    }
  } else {
    for (var j = 0; j < L.polygons.length && vals.length < 3; j++) {
      var p = (L.polygons[j] && L.polygons[j].props) || {};
      var v = field ? (p[field] == null ? '' : String(p[field]).trim()) : getSceneName(p, L);
      if (v) vals.push(v);
    }
  }
  if (!vals.length) { prev.innerHTML = '<span class="warn">该字段没有有效值，请换一个</span>'; return; }
  prev.innerHTML = vals.map(function (v) { return '<i>' + esc(v) + '</i>'; }).join('　/　');
}

function applyFieldPop() {
  var L = FIELD_L, T = FIELD_TMP;
  if (!L || !T) return;
  if (typeof ST !== 'undefined') ST.gen = (ST.gen || 0) + 1;   /* 1229b C2：计算中改筛选/样式作废在途统计导出 */
  var _glJob = null;
  /* 筛选条件：三种图层通用。先判是否变过，没变不重建（大数据量下重建要几秒） */
  var _newFilters = cleanFilters(T.filters);
  var _filtersChanged = JSON.stringify(_newFilters) !== JSON.stringify(cleanFilters(L.filters || []));
  L.filters = _newFilters;
  /* #18：按当前着色方式归一临时表——旧模式的字段不许带进新模式：
     非分级 → grade* 全清；非频段 → bandOverride 清；非按字段分类 → colorField/colorMap 清。
     否则改单色后 L 上还躺着 gradeField/gradeBreaks/bandOverride，缓存里一直带着死数据 */
  if (T.styleMode !== 'grade') { T.gradeField = null; T.gradeMethod = 'equal'; T.gradeN = 5; T.gradeRamp = 0; T.gradeColors = null; }
  if (T.styleMode !== 'band') T.bandOverride = null;
  if (T.styleMode !== 'field') { T.colorField = null; T.colorMap = {}; }
  if (L.kind === 'site') {
    var wantCol = T.nameField || L._nameColAuto || null;
    if (wantCol !== L.nameCol) {
      L.nameCol = wantCol;
      if (typeof buildNameIndex === 'function') buildNameIndex(L);
    }
    L.styleMode = T.styleMode;
    L.singleColor = hexToRgba(T.single, 0.7) || 'rgba(231,76,60,0.7)';
    L.colorField = T.colorField || null;
    L.colorMap = T.colorMap ? JSON.parse(JSON.stringify(T.colorMap)) : null;
    L.bandOverride = T.bandOverride ? JSON.parse(JSON.stringify(T.bandOverride)) : null;
    /* #17：应用时再钳一次（缓存恢复的老值也可能带非法值）：半径 5–500 米、波束角 10–360°；
       存什么值、重开弹窗就显示什么值（0/负数/超大值再也进不了缓存） */
    L.sectorShape = T.sectorShape ? {
      r: isFinite(T.sectorShape.r) ? Math.min(500, Math.max(5, T.sectorShape.r)) : null,
      beam: isFinite(T.sectorShape.beam) ? Math.min(360, Math.max(10, T.sectorShape.beam)) : null
    } : null;
    L.opacity = T.opacity;
    L.gradeField = T.gradeField || null;
    L.gradeMethod = T.gradeMethod || 'equal';
    L.gradeN = T.gradeN || 5;
    L.gradeRamp = T.gradeRamp || 0;
    L.gradeColors = T.gradeColors ? T.gradeColors.slice() : null;
    try {
      L.gradeBreaks = (T.styleMode === 'grade' && T.gradeField)
        ? computeGradeBreaks(L, T.gradeField, T.gradeMethod || 'equal', T.gradeN || 5) : null;
    } catch (e) { L.gradeBreaks = null; }
    /* 渲染层是按全局开关决定画不画频段样式的：只要有任意图层选了按频段就打开 */
    var _anyBand = false;
    for (var _bi = 0; _bi < layers.length; _bi++) {
      if (layers[_bi].kind === 'site' && layers[_bi].styleMode === 'band') { _anyBand = true; break; }
    }
    STATE.bandStyle = _anyBand;
    /* 筛选变了先重算行掩码，buildSiteColors 分组时跳过被筛掉的行 */
    if (_filtersChanged) refreshFilterMasks(L);
    if (typeof buildSiteColors === 'function') buildSiteColors(L);
    /* 换了着色方式，旧的分组过滤里可能已有不存在的分组：从集合里剔除失效 key，
       否则对应分组画不出、看起来像数据没了 */
    pruneSiteGroupFilter();   /* 1229b B3：按全部工参层并集剔除，不误删别层过滤 */
    /* 站点缓冲异步重建：等它落地后再重绘，否则改完参数画面不变 */
    if (typeof buildSiteGL === 'function') {
      try { _glJob = buildSiteGL(L); } catch (e) { L.siteGlOk = false; }
    }
  } else if (L.kind === 'grid') {
    L.opacity = T.opacity;
    if (_filtersChanged && L.ok && L.buckets) {
      /* 与换着色指标同一条路径：先同步重建桶（跳过 GL），再异步重建 GL 缓冲 */
      rebuildBuckets(L, true);
      try { _glJob = buildGridGLAsync(L); } catch (e2) { L.glOk = false; }
      /* 选区还开着时重算统计（桶变了，旧统计作废） */
      if (typeof currentSel === 'function' && currentSel() && typeof applySelection === 'function') applySelection();
    }
  } else {
    L.nameField = T.nameField || null;
    L.strokeColor = T.stroke;
    L.lineWidth = T.lineWidth;
    L.opacity = T.opacity;
    /* 边界筛选：重算每多边形 _pass 并使离屏缓存失效 */
    if (_filtersChanged) refreshFilterMasks(L);
  }
  /* 选择页：定义没变且筛选没变时不重扫（大数据量下全表扫描要几秒）；
     放各分支之后跑，边界的 _pass 已按新筛选刷新过 */
  var _newSelDef = { field: T.selField || '', values: cleanSelValues(T.selValues) };
  if (!_newSelDef.field) _newSelDef.values = [];
  var _selChanged = JSON.stringify(_newSelDef) !==
    JSON.stringify(L.selDef ? { field: L.selDef.field, values: L.selDef.values } : { field: '', values: [] });
  if (_selChanged || _filtersChanged) applyLayerSelection(L, _newSelDef.field, _newSelDef.values);
  L.labelOn = !!T.labelOn;
  closeFieldPop();
  renderLayerList();
  if (typeof renderLegend === 'function') renderLegend();   /* 样式变了图例要跟上（分级档位 / 频段） */
  if (typeof scheduleLabels === 'function') scheduleLabels();
  scheduleCacheUi();
  if (_glJob && _glJob.then) {
    _glJob.then(function () { scheduleDraw(); }, function () { L.siteGlOk = false; scheduleDraw(); });
  } else {
    scheduleDraw();
  }
  showErr('图层属性已更新');
}

function closeFieldPop() {
  fldDselCleanup();
  document.getElementById('fieldMask').classList.remove('show');
  document.getElementById('fieldPop').classList.remove('show');
  FIELD_L = null;
  FIELD_TMP = null;
}

function initFieldPop() {
  var pop = document.getElementById('fieldPop');
  if (!pop || pop._init) return;
  pop._init = true;
  document.getElementById('fldClose').onclick = closeFieldPop;
  document.getElementById('fieldMask').onclick = closeFieldPop;
  var _c = document.getElementById('fldCancel');
  if (_c) _c.onclick = closeFieldPop;
  bindDlgDrag(pop, document.getElementById('fldHead'));
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && pop.classList.contains('show')) closeFieldPop();
  });
}

/* 图层分组全部收起 / 展开：图层多的时候省得一直滚 */
function bindFoldAll() {
  var b = document.getElementById('btnFoldAll');
  if (!b || b._inited) return;
  b._inited = true;
  b.onclick = function () {
    var kinds = ['site', 'grid', 'vector', 'other'];
    var anyOpen = false;
    for (var i = 0; i < kinds.length; i++) { if (!layerGroupClosed[kinds[i]]) { anyOpen = true; break; } }
    for (var j = 0; j < kinds.length; j++) layerGroupClosed[kinds[j]] = anyOpen;
    b.textContent = anyOpen ? '展开全部' : '收起全部';
    renderLayerList();
  };
}

function shortName(n) {
  return String(n).replace(/\.(csv|txt|tsv|json|geojson|xlsx|xls)$/i, '');
}

/* 把视图适配到一个墨卡托包围盒（fitLayer 主体，供顶部地市缩放复用）。
   heavy=数据量大时跳过动画（动画每帧都重绘会卡）。
   center=明确指定的视图中心（帧坐标）：1107k 栅格选小区用——WGS84 包围盒中心
   单点换算到帧坐标。GCJ-02 偏移随地点变，角点平均的帧包围盒中心在 4km 包围盒
   上能偏 1.56 米、16km 上偏 32 米；指定中心后只剩换算往返残差（约 0.001 米）。
   不传 center 时行为与原来一字不差。 */
function fitToBox(b, duration, heavy, center, maxZoom) {
  if (!b) return;
  var mz = (maxZoom === undefined) ? 17 : maxZoom;   /* 1107l：栅格模块选小区传 16，其它调用方默认 17 */
  var d = (duration === undefined) ? 350 : duration;
  if (d > 0 && heavy) d = 0;
  if (d > 0 && !center) {
    map.getView().fit(b, { padding: [60, 60, 60, 60], maxZoom: mz, duration: d });
    return;
  }
  /* OL 的 fit(duration:0) 不生效，这里改为直接定位 */
  var size = map.getSize();
  var v = map.getView();
  if (!size || !size[0]) {
    if (center) { v.fit(b, { padding: [60, 60, 60, 60], maxZoom: mz }); v.setCenter(center); return; }
    v.fit(b, { padding: [60, 60, 60, 60], maxZoom: mz }); return;
  }
  var pad = 60;
  var w = Math.max(1, size[0] - pad * 2);
  var h = Math.max(1, size[1] - pad * 2);
  var res = Math.max((b[2] - b[0]) / w, (b[3] - b[1]) / h);
  /* 分辨率越小越放大：maxZoom 限制最密，minZoom 限制最疏 */
  res = Math.max(res, v.getResolutionForZoom(mz));
  res = Math.min(res, v.getResolutionForZoom(1));
  var c = center || [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  if (d > 0) {
    try { v.animate({ center: c, resolution: res, duration: d }); }
    catch (e) { v.setCenter(c); v.setResolution(res); }
  } else { v.setCenter(c); v.setResolution(res); }
}

function fitLayer(L, duration) {
  if (L && L.kind === 'vector') { fitToBox(frameBboxOf(L.bbox), duration, false); return; }   /* #3：L.bbox 是 WGS84 帧 */
  fitToBox(layerBox(L), duration, L.ds && L.ds.n > SITE_FAST_LIMIT);
}

/* 地市缩放：适配所有栅格图层（地市筛选后桶里只剩该地市的点）的合并包围盒。
   全疆（'*'）时桶=全部点，即回到整体范围。duration 可注入（自动化测试传 0）。 */
function fitCitySelection(duration) {
  var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  var heavy = false, any = false;
  for (var i = 0; i < layers.length; i++) {
    var L = layers[i];
    if (!L.visible || !L.ok || L.kind !== 'grid' || !L.buckets || !L.mx) continue;
    any = true;
    if (L.ds && L.ds.n > SITE_FAST_LIMIT) heavy = true;
    for (var b = 0; b < L.bandCount; b++) {
      var idx = L.buckets[b];
      for (var k = 0; k < idx.length; k++) {
        var x = L.mx[idx[k]], y = L.my[idx[k]];
        if (!isFinite(x) || !isFinite(y)) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (!any || minX > maxX) return false;
  var box = [minX, minY, maxX, maxY];
  if (global.__viewer) global.__viewer.lastCityBox = box;
  fitToBox(box, duration, heavy);
  return true;
}


/* 1229b B3：工参图例过滤是全局集合，剔除失效 key 时按全部工参层的分组并集判——
   原来只按当前层判，切层/改一层属性就把别层的过滤静默清掉。返回是否有删除。 */
function pruneSiteGroupFilter() {
  if (!STATE.siteGroupFilter || !STATE.siteGroupFilter.size) return false;
  var _all = {};
  for (var _li = 0; _li < layers.length; _li++) {
    var _LL = layers[_li];
    if (!_LL || _LL.kind !== 'site') continue;
    var _gs = _LL.colorGroups || [];
    for (var _gi = 0; _gi < _gs.length; _gi++) _all[_gs[_gi].key] = 1;
  }
  var _del = [];
  STATE.siteGroupFilter.forEach(function (_k) { if (!_all[_k]) _del.push(_k); });
  for (var _di = 0; _di < _del.length; _di++) STATE.siteGroupFilter.delete(_del[_di]);
  return _del.length > 0;
}

function selectLayer(L) {
  selected = L;
  /* 切到不含某些过滤分组的图层时，从集合里剔除失效 key：
     否则整层没有顶点，看起来像数据丢了（过滤改 uniform 即可，不重建缓冲） */
  if (STATE.siteGroupFilter.size && L && L.kind === 'site') {
    if (pruneSiteGroupFilter()) {   /* 1229b B3：切层不误删别层过滤，只清全图层都不存在的 key */
      if (typeof scheduleDraw === 'function') scheduleDraw();
      if (typeof scheduleLabels === 'function') scheduleLabels();
    }
  }
  renderLayerList();
  renderLegend();
  if (typeof saveViewState === 'function') saveViewState();   /* 1229f B15：选中图层持久化 */
}

/* 增强搜索：小区名 + CGI。
   名字/小写/CGI 三个数组在 makeLayer 时一次建好，这里逐行只做 indexOf，
   不再逐行 ds.value()（旧代码每行 splitRow 整行，33 万行要三四秒）。 */
/* 场景名称模糊搜索 */
/* 自适应取场景名称 */
/* 自适应取场景名称。
   优先级：用户指定字段 → 含「唯一」字段 → 名称类字段（排除地市/区县等行政字段）
           → OBJECTID（部分图层场景名直接存这列）→ 兜底第一个像名称的值。
   用户指定字段取值为空时继续走自动规则，避免选错字段后整个图层没名字。
   调用方尽量把图层对象传进第二参数，才能用上手工指定的字段。 */
function getSceneName(props, L) {
  if (!props) return '';
  if (L && L.nameField) {
    var vf = props[L.nameField];
    var sf = vf == null ? '' : String(vf).trim();
    if (sf) return sf;
  }
  var keys = Object.keys(props);
  var i, k, kl;
  /* 编号型的值（如 CJ0001454）不是名称，哪怕装在「唯一名称」这种字段里 */
  function isIdVal(v) {
    if (/^[A-Za-z]{1,5}\d{3,}$/.test(v)) return true;
    if (/^\d{6,}$/.test(v)) return true;
    if (/^[A-Z0-9\-_]+$/i.test(v) && v.length > 10 && /\d/.test(v)) return true;
    return false;
  }
  /* 行政区划字段：值是地名但不是场景名。注意不能用单字「县/省」，否则「县城场景名」会被误伤 */
  function isAdmName(nm) {
    return /地市|地州|城市|区县|行政区|省份|街道|乡镇|镇名|乡名|^city|^province|^county|^district/i.test(nm);
  }
  /* 有「唯一」类字段（如唯一名称）的图层以它为准：普通名称字段（村名等）会重名，统计/导出按名字认场景会串 */
  for (i = 0; i < keys.length; i++) {
    if (keys[i].indexOf('唯一') >= 0) {
      var v0 = props[keys[i]] == null ? '' : String(props[keys[i]]).trim();
      if (v0) return v0;
    }
  }
  /* 名称类字段：含「场景」的最优先，其次含 name/名称，再次以「名」结尾。
     同一档内按字段原始顺序取第一个，保证结果稳定可复现 */
  var cand = null;
  for (i = 0; i < keys.length; i++) {
    k = keys[i]; kl = k.toLowerCase();
    if (isAdmName(k)) continue;
    var score = 0;
    if (k.indexOf('场景') >= 0) score = 3;
    else if (kl.indexOf('name') >= 0 || k.indexOf('名称') >= 0) score = 2;
    else if (/名$/.test(k)) score = 1;
    if (!score) continue;
    var v = props[k] == null ? '' : String(props[k]).trim();
    if (!v || v.indexOf('\uFFFD') >= 0 || isIdVal(v)) continue;
    if (!cand || score > cand.s) cand = { v: v, s: score };
    if (score === 3) break;
  }
  if (cand) return cand.v;
  /* ArcGIS 的 OBJECTID 列：部分图层（如新疆 AOI）场景名直接存在这列，放到名称字段之后兜底，
     否则任何带 OBJECTID 的标准 SHP 都会把场景名变成一串数字 */
  for (i = 0; i < keys.length; i++) {
    if (/^objectid/i.test(keys[i])) {
      var vObj = props[keys[i]] == null ? '' : String(props[keys[i]]).trim();
      if (vObj) return vObj;
    }
  }
  /* 兜底：第一个像名称的字符串 */
  for (i = 0; i < keys.length; i++) {
    k = keys[i];
    var v2 = props[k] == null ? '' : String(props[k]).trim();
    if (!v2 || v2.indexOf('\uFFFD') >= 0) continue;
    if (/^[\d\-\.]+$/.test(v2)) continue;
    if (/^[A-Z0-9\-]+$/i.test(v2) && v2.length > 10) continue;
    if (v2.length > 60) continue;
    if (isIdVal(v2)) continue;
    return v2;
  }
  return '';
}

function searchScenes(keyword, limit) {
  var kw = String(keyword || '').trim().toLowerCase();
  if (!kw) return [];
  var _lim = limit || 20;
  var results = [];
  for (var li = 0; li < layers.length; li++) {
    var L = layers[li];
    if (!L.ok || L.kind !== 'vector' || !L.visible || !L.polygons) continue;
    for (var pi = 0; pi < L.polygons.length && results.length < _lim; pi++) {
      var props = L.polygons[pi].props || {};
      for (var pk in props) {
        var pv = String(props[pk] || '');
        if (pv.toLowerCase().indexOf(kw) >= 0) {
          /* 显示名必须是场景名字段的值（getSceneName），不能是恰好命中关键词的那个字段值 */
          results.push({ L: L, pg: L.polygons[pi], name: getSceneName(props, L) || pv });
          break;
        }
      }
    }
  }
  return results;
}

function searchCellsEx(keyword, limit, jtype) {
  var kw = String(keyword || '').trim().toLowerCase();
  if (!kw) return [];
  var _lim = limit || 120;
  var jt = jtype || 'auto';
  var ratFilter = (typeof STATE !== 'undefined' && STATE.rat) ? STATE.rat : 'all';
  var results = [];
  /* 单遍扫描：每层先收 _perLayer 个进 results，超出的命中按原顺序记进 overflow，
     第一遍不足 _lim 时从 overflow 按层序补齐——与旧版“第一遍＋第二遍补扫”结果逐条一致，
     但不再把全部行重扫第二遍；CGI 用预建小写数组 _lcCgi，不逐行 toLowerCase */
  var _nSiteLayers = 0;
  for (var _sl = 0; _sl < layers.length; _sl++) if (layers[_sl].visible && layers[_sl].ok && layers[_sl].kind === 'site') _nSiteLayers++;
  var _perLayer = Math.max(2, Math.ceil(_lim / Math.max(1, _nSiteLayers)));
  var _overflow = [];
  var _wantName = (jt === 'auto' || jt === 'cell');
  var _wantCgi = (jt === 'auto' || jt === 'cgi');
  for (var li = 0; li < layers.length; li++) {
    var L = layers[li];
    if (!L.ok || L.kind !== 'site' || !L.visible) continue;
    /* 制式过滤：4G 只搜 4G 层，5G 只搜 5G 层 */
    if (ratFilter === '4G' && L.rat !== '4G') continue;
    if (ratFilter === '5G' && L.rat !== '5G') continue;
    var n = L.ds.n;
    var lcNames = L._lcNames;
    if (!lcNames) continue;   /* 索引没建好时跳过（与精确跳转一致） */
    var nameArr = L._nameArr;
    var cgiArr = L._cgiArr;
    var lcCgi = L._lcCgi;
    var _layerCount = 0;
    for (var i = 0; i < n; i++) {
      if (results.length >= _lim) break;
      /* 本层配额已满且补齐池已够（补齐最多用 _lim 条）：本层剩余行不必再扫，与旧版第一遍提前 break 同效 */
      if (_layerCount >= _perLayer && _overflow.length >= _lim) break;
      var _hit = null;
      if (_wantName && lcNames[i].indexOf(kw) >= 0) {
        _hit = { L: L, i: i, name: nameArr ? nameArr[i] : '', cgi: cgiArr ? cgiArr[i] : '' };
      } else if (_wantCgi && cgiArr) {
        var _cgLc = lcCgi ? lcCgi[i] : (cgiArr[i] ? cgiArr[i].toLowerCase() : '');
        if (_cgLc && _cgLc.indexOf(kw) >= 0) _hit = { L: L, i: i, name: nameArr ? nameArr[i] : '', cgi: cgiArr[i] };
      }
      if (!_hit) continue;
      if (_layerCount < _perLayer) { results.push(_hit); _layerCount++; }
      else if (_overflow.length < _lim) _overflow.push(_hit);
    }
  }
  for (var _o = 0; _o < _overflow.length && results.length < _lim; _o++) results.push(_overflow[_o]);
  return results.slice(0, _lim);
}
function showJumpResults(res, kw) {
  var box = document.getElementById('jumpResults');
  if (!box) return;
  if (!res.length) {
    box.style.display = 'none';
    box.innerHTML = '';
    /* auto 类型打字时不弹"未找到"，只在回车跳转失败时按具体类型提示 */
    return;
  }
  var html = '';
  for (var k = 0; k < res.length; k++) {
    var r = res[k];
    var _display = r.name || r.cgi || '';
    var _sub = r.name ? r.cgi : '';
    html += '<div class="cs-item" data-k="' + k + '" style="padding:7px 10px;cursor:pointer;border-bottom:1px solid var(--line);font-size:12.5px;">' +
      '<span style="color:var(--fg)">' + esc(_display) + '</span>' +
      (_sub ? '<span style="color:var(--fg3);font-size:11px;margin-left:8px;">' + esc(_sub) + '</span>' : '') +
      '<span style="color:var(--fg3);font-size:11px;margin-left:8px;">' + esc(r.L.name) + '</span></div>';
  }
  box.innerHTML = html;
  box.style.display = 'block';
  // 暂存结果供点击用
  box._res = res;
  var items = box.querySelectorAll('.cs-item');
  for (var j = 0; j < items.length; j++) {
    (function (el) {
      el.onclick = function () {
        var r = box._res[parseInt(el.getAttribute('data-k'), 10)];
        if (!r) return;
        /* 场景：跳到多边形中心并高亮 */
        if (r.scene && r.pg) {
          var vb = r.pg._bbox;
          if (vb) {
            var cx = (vb[0] + vb[2]) / 2, cy = (vb[1] + vb[3]) / 2;
            /* _bbox 中心是 WGS84 墨卡托：换算到当前底图坐标系再居中，否则高德下跳过去偏 200 多米 */
            var _fc = wgsMercToFrame(cx, cy); cx = _fc[0]; cy = _fc[1];
            STATE.hlPoly = { L: r.L, pg: r.pg }; var _rp = r.pg.props || {}; STATE.sceneName = getSceneName(_rp, r.L) || String(r.name || '');
            if (STATE.sceneSel) { STATE.sceneSel = false; if (typeof ST !== 'undefined') ST.selScene = -1; }
            try {
              map.getView().animate({ center: [cx, cy], zoom: 15, duration: 400 });
            } catch (e) {}
            scheduleDraw();
          }
          box.style.display = 'none';
          return;
        }
        if (!r.L.mx || !r.L.my) return;   /* 1229f C4：恢复窗口未投影不直读坐标 */
        var x = r.L.mx[r.i], y = r.L.my[r.i];
        if (!isFinite(x) || !isFinite(y)) return;
        STATE.hlCell = { L: r.L, i: r.i };
        try {
          map.getView().animate({ center: [x, y], zoom: 16, duration: 400 });
        } catch (e) {}
        box.style.display = 'none';
      };
    })(items[j]);
  }
}
function hideJumpResults() {
  var box = document.getElementById('jumpResults');
  if (box) { box.style.display = 'none'; box.innerHTML = ''; }
}
/* 框选导出：把选区内的小区导出为 CSV */
function pointInSel(x, y, sel) {
  if (!sel) return false;
  if (sel.type === 'rect') {
    var b = sel.b;
    return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
  }
  if (sel.type === 'circle') {
    var dx = x - sel.c[0], dy = y - sel.c[1];
    return dx * dx + dy * dy <= sel.r * sel.r;
  }
  if (sel.type === 'poly') {
    /* 有全部环（多部件/带洞场景）时跨环 even-odd，与导出统计同口径 */
    var ringsP = sel.rings || [sel.pts];
    var insideP = false;
    for (var ri = 0; ri < ringsP.length; ri++) {
      var pts = ringsP[ri];
      for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        var xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
        if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) insideP = !insideP;
      }
    }
    return insideP;
  }
  return false;
}
/* xlsx 单 sheet 最多 1048576 行（含表头），数据行上限 1048575；超了按此拆成多个 sheet。 */
var XLSX_MAX_ROWS = 1048576;
/* 纯函数：把行数组按每份 maxDataRows 切块（单元测试可传小值验证）；返回每份的行数组。 */
function splitRowsForSheets(rows, maxDataRows) {
  var max = maxDataRows || (XLSX_MAX_ROWS - 1);
  if (max < 1) max = 1;
  var out = [];
  for (var i = 0; i < rows.length; i += max) out.push(rows.slice(i, i + max));
  return out;
}
/* 1229f D8：导出文件名段统一净化+限长（非法字符→_，每段 ≤60 字符），
   防图层/场景名超长或含非法字符时下载被截断/失败且无提示。 */
function safeFilePart(v, fallback) {
  var t = String(v == null ? '' : v).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  if (t.length > 60) t = t.slice(0, 60);
  return t || (fallback || '导出');
}
/* 分 sheet 命名：第一份用原名，之后加 _2、_3……（与统计 sheet 去重口径一致）。 */
function sheetNameFor(base, part) {
  return part === 0 ? base : base + '_' + (part + 1);
}

/* 1107f：工参小区行收集（框选导出与边界导出共用，不再各写一套）。
   matchFn(L, i, x, y) 返回该行要出的场景名数组（每项产一行），返回 null/[] 表示该行不导出；
   框选导出传 [‘’]（占位，无场景列）；边界导出传落入的场景名（多场景 → 多行）。
   cap：0 = 不限；>0 = 最多收集这么多行（框选导出沿用 5 万）。返回 {hits, unionCols, totalRows, truncated}，
   hits 每项 {L, ds, idxs, scenes, is5g}，scenes 与 idxs 一一对应。 */
function collectSiteExportRows(matchFn, cap) {
  var hits = [];
  var unionCols = [], seenCol = {};
  var totalRows = 0, truncated = false;
  for (var li = 0; li < layers.length; li++) {
    var L = layers[li];
    if (!L.ok || !L.visible || L.kind !== 'site') continue;
    if (!L.mx || !L.my) continue;   /* 缓存恢复窗口：mx/my 仍为 null 时跳过该层 */
    var ds = L.ds;
    var idxs = [], scenes = [];
    var hasFilter = rowFilterOn(L);
    /* 1229b D1：导出与画面同口径——地市筛选、图例分组过滤掉的行不进导出
       （绘制/拾取/注记都认，导出此前不认，导出的表和看到的对不上） */
    if (L.citySel === 'none') continue;
    var _cityOkE = (L.citySel && L.citySel !== '*' && L.cityIdx);
    var _cityWantE = _cityOkE ? parseInt(L.citySel, 10) : -1;
    var _grpFltE = !!(STATE.siteGroupFilter && STATE.siteGroupFilter.size && L.colorGroups && L._grpOf);
    for (var i = 0; i < ds.n; i++) {
      var x = L.mx[i], y = L.my[i];
      if (!isFinite(x) || !isFinite(y)) continue;
      if (_cityOkE && L.cityIdx[i] !== _cityWantE) continue;
      if (_grpFltE) {
        var _ge = L.colorGroups[L._grpOf[i]];
        if (!_ge || !STATE.siteGroupFilter.has(_ge.key)) continue;
      }
      if (hasFilter && !matchConds(L, i)) continue;   /* 框选/边界导出都认图层筛选 */
      var sc = matchFn(L, i, x, y);
      if (!sc || !sc.length) continue;
      /* 上限判定放在命中确认之后：恰好满额且后面再没有命中行时不算截断（truncated 只在真丢行时置位） */
      if (cap > 0 && totalRows >= cap) { truncated = true; break; }
      for (var k = 0; k < sc.length; k++) {
        if (cap > 0 && totalRows >= cap) { truncated = true; break; }
        idxs.push(i); scenes.push(sc[k]);
        totalRows++;
      }
      if (truncated) break;
    }
    if (idxs.length) {
      hits.push({ L: L, ds: ds, idxs: idxs, scenes: scenes, is5g: (L.rat === '5G'), ratUnknown: (L.rat !== '4G' && L.rat !== '5G') });   /* 1229f D9 */
      for (var cj = 0; cj < ds.columns.length; cj++) {
        if (!seenCol[ds.columns[cj]]) { seenCol[ds.columns[cj]] = 1; unionCols.push(ds.columns[cj]); }
      }
    }
    if (truncated) break;
  }
  return { hits: hits, unionCols: unionCols, totalRows: totalRows, truncated: truncated };
}

/* 由 hits 建 4G/5G 行数组。withScene 时表头为 ['图层','场景',...]，场景名写进第 2 列；
   否则表头为 ['图层',...]（框选导出原样）。经纬度写数值型单元格（与原来一致）。 */
function siteExportRows(hits, unionCols, withScene) {
  var header = withScene ? ['图层', '场景'].concat(unionCols) : ['图层'].concat(unionCols);
  var rows4g = [], rows5g = [], rowsUnknown = [];   /* 1229f D9：未识别制式单列，不默默归 4G */
  var off = withScene ? 2 : 1;
  for (var hi = 0; hi < hits.length; hi++) {
    var H = hits[hi];
    var colPos = H.ds.columns.map(function (cn) { return unionCols.indexOf(cn); });
    var _lonPos = (H.L.lonCol != null) ? colPos[H.ds.columns.indexOf(H.L.lonCol)] : -1;
    var _latPos = (H.L.latCol != null) ? colPos[H.ds.columns.indexOf(H.L.latCol)] : -1;
    for (var ri2 = 0; ri2 < H.idxs.length; ri2++) {
      var cells = H.ds.cells(H.idxs[ri2]);
      var row = new Array(header.length);
      for (var fi2 = 0; fi2 < row.length; fi2++) row[fi2] = '';
      row[0] = H.L.name;
      if (withScene) row[1] = H.scenes[ri2] || '';
      for (var cj2 = 0; cj2 < cells.length && cj2 < colPos.length; cj2++) {
        row[off + colPos[cj2]] = cells[cj2];
      }
      if (_lonPos >= 0) { var _lv = parseFloat(row[off + _lonPos]); if (isFinite(_lv)) row[off + _lonPos] = _lv; }
      if (_latPos >= 0) { var _tv = parseFloat(row[off + _latPos]); if (isFinite(_tv)) row[off + _latPos] = _tv; }
      if (H.ratUnknown) rowsUnknown.push(row); else if (H.is5g) rows5g.push(row); else rows4g.push(row);
    }
  }
  return { header: header, rows4g: rows4g, rows5g: rows5g, rowsUnknown: rowsUnknown };
}

/* 1107f：小区清单要写的 sheet 名（不建表，纯算，供统计 sheet 去重占位用）。 */
function siteSheetNames(built) {
  var names = [];
  var n4 = splitRowsForSheets(built.rows4g, XLSX_MAX_ROWS - 1).length;
  var n5 = splitRowsForSheets(built.rows5g, XLSX_MAX_ROWS - 1).length;
  var nu = splitRowsForSheets(built.rowsUnknown || [], XLSX_MAX_ROWS - 1).length;
  for (var i = 0; i < n4; i++) names.push(sheetNameFor('4G', i));
  for (var i = 0; i < n5; i++) names.push(sheetNameFor('5G', i));
  for (var i2 = 0; i2 < nu; i2++) names.push(sheetNameFor('未识别', i2));
  return names;
}

/* 1107f：把小区清单（4G/5G 行数组）按分 sheet 规则追加进工作簿，返回追加的 sheet 名。 */
function appendSiteSheets(wb, built) {
  var names = [];
  var parts4 = splitRowsForSheets(built.rows4g, XLSX_MAX_ROWS - 1);
  var parts5 = splitRowsForSheets(built.rows5g, XLSX_MAX_ROWS - 1);
  parts4.forEach(function (part, pi) {
    var nm = sheetNameFor('4G', pi);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([built.header].concat(part)), nm);
    names.push(nm);
  });
  parts5.forEach(function (part, pi) {
    var nm = sheetNameFor('5G', pi);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([built.header].concat(part)), nm);
    names.push(nm);
  });
  splitRowsForSheets(built.rowsUnknown || [], XLSX_MAX_ROWS - 1).forEach(function (part, pi) {
    var nm = sheetNameFor('未识别', pi);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([built.header].concat(part)), nm);
    names.push(nm);
  });
  return names;
}

/* 1107f：边界导出用的多边形集合（统计图层 ST.layerId，与 stExport 同层）。
   有当前场景 → 只取该多边形；否则取全部可见多边形（与 stExport(all) 同口径：
   地市筛选、边界层自身筛选 _pass===false 的都排除）。
   返回 null = 没有边界图层（或未勾选）；返回 [] = 有层但当前条件下无可用多边形；
   否则返回 [{idx, pg, name, rings, bbF}]（rings 与判定口径全是当前底图帧，bbF 是换算后的包围盒）。 */
function boundaryExportScenes() {
  if (!stEnsureLayer()) return null;
  var L = layers[ST.layerId];
  if (!L || !L.visible) return null;   /* #28：边界图层取消勾选 = 未选择边界图层 */
  var idxs = [];
  var cityFilter = (typeof STATE !== 'undefined' && STATE.cityFilter) ? STATE.cityFilter : '*';
  if (STATE.sceneSel && ST.selScene >= 0) {
    idxs.push(ST.selScene);
  } else {
    for (var i = 0; i < L.polygons.length; i++) idxs.push(i);
  }
  /* 1229b D1：单场景与全部场景同口径认地市（选中场景后切地市再导出，不再导已不在当前地市的场景） */
  if (cityFilter && cityFilter !== '*' && typeof vecCityMatcher === 'function') {
    var cm = vecCityMatcher(L.polygons, CITY_NAMES[cityFilter] || cityFilter, cityFilter);
    if (cm) idxs = idxs.filter(function (ix) { return cm(L.polygons[ix].props || {}); });
  }
  var out = [];
  for (var k = 0; k < idxs.length; k++) {
    var pg = L.polygons[idxs[k]];
    if (!pg || pg._pass === false) continue;
    vRingsOf(pg);
    if (!pg._ringsMerc || !pg._ringsMerc.length) continue;
    var bb = pg._bbox || polyBBoxMerc(pg);
    if (!bb) continue;
    out.push({ idx: idxs[k], pg: pg, name: getSceneName(pg.props || {}, L) || ('场景 ' + (idxs[k] + 1)), rings: pg._ringsMerc, bbF: frameBboxOf(bb) });
  }
  return out;
}

/* 1107f：按多边形包围盒建网格索引（与 stCompute 的 gidx 同法），行 × 多边形不裸扫。
   返回 matchFn(L, i, x, y)：对一点返回其落入的全部场景名（多场景 → 多行，一行一场景），
   落在任何多边形外返回 null。判定走 stInRing（与场景统计同口径，跨环 even-odd、洞内不算）。 */
function boundarySceneMatcher(scenes) {
  if (!scenes.length) return function () { return null; };
  var gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
  scenes.forEach(function (sc) {
    if (sc.bbF[0] < gx0) gx0 = sc.bbF[0];
    if (sc.bbF[2] > gx1) gx1 = sc.bbF[2];
    if (sc.bbF[1] < gy0) gy0 = sc.bbF[1];
    if (sc.bbF[3] > gy1) gy1 = sc.bbF[3];
  });
  var cell = Math.max(gx1 - gx0, gy1 - gy0) / 48 || 1000;
  var gidx = new Map();
  scenes.forEach(function (sc, pos) {
    var cx0 = Math.floor((sc.bbF[0] - gx0) / cell), cx1 = Math.floor((sc.bbF[2] - gx0) / cell);
    var cy0 = Math.floor((sc.bbF[1] - gy0) / cell), cy1 = Math.floor((sc.bbF[3] - gy0) / cell);
    for (var cx = cx0; cx <= cx1; cx++) for (var cy = cy0; cy <= cy1; cy++) {
      var k = cx * 128 + cy;
      var arr = gidx.get(k);
      if (arr) arr.push(pos); else gidx.set(k, [pos]);
    }
  });
  return function (L, i, x, y) {
    if (x < gx0 || x > gx1 || y < gy0 || y > gy1) return null;
    var cand = gidx.get(Math.floor((x - gx0) / cell) * 128 + Math.floor((y - gy0) / cell));
    if (!cand) return null;
    var names = [];
    for (var ci = 0; ci < cand.length; ci++) {
      var sc = scenes[cand[ci]];
      if (x < sc.bbF[0] || x > sc.bbF[2] || y < sc.bbF[1] || y > sc.bbF[3]) continue;
      if (!stInRing(x, y, sc.rings)) continue;
      names.push(sc.name);
    }
    return names.length ? names : null;
  };
}

/* 1107f：边界＋工参勾选时的导出：边界多边形内的小区清单（带场景列），4G/5G 分 sheet，无 5 万上限。
   返回 {header, rows4g, rows5g, totalRows, sceneSingle, fileName}；无数据时内部已报错、返回 null。 */
function exportBoundarySites() {
  var scenes = boundaryExportScenes();
  if (!scenes) { showErr('未选择边界图层'); return null; }
  if (!scenes.length) { showErr('当前条件下没有可用场景'); return null; }
  var matcher = boundarySceneMatcher(scenes);
  var col = collectSiteExportRows(matcher, 0);
  if (!col.totalRows) { showErr('边界内没有小区'); return null; }
  var built = siteExportRows(col.hits, col.unionCols, true);
  built.totalRows = col.totalRows;
  built.sceneSingle = (scenes.length === 1) ? scenes[0].name : null;
  var tag = built.sceneSingle ? '_' + safeFilePart(built.sceneSingle, '场景') : '';   /* 1229f D8 */
  built.fileName = stampDate() + '_边界小区' + tag + '_' + built.totalRows + '条.xlsx';
  return built;
}

/* 1107f：按勾选导出的分发（统计面板 #stExport 的新规则分支）。
   withSite 时先同步收集边界内小区清单；withGrid 时走 stExport（统计范围与原来一致：
   有当前场景只导当前，否则导全部，地市/制式筛选照常），小区清单与统计 sheet 写进同一工作簿。
   边界内没有小区时（清单为空）不阻断统计：统计照常出，并在状态里注明。 */
function exportByChecked(withSite, withGrid) {
  var site = null, siteEmpty = false;
  if (withSite) {
    site = exportBoundarySites();
    if (!site && !withGrid) return;   /* 只有小区清单：无数据时内部已报错，直接停 */
    if (!site) siteEmpty = true;
  }
  if (withGrid) {
    if (site && typeof XLSX === 'undefined') { showErr('xlsx 组件未加载，无法导出'); return; }
    stExport(STATE.sceneSel && ST.selScene >= 0 ? false : true, { site: site, siteEmpty: siteEmpty });
    return;
  }
  /* 只有小区清单：直接写工作簿 */
  if (typeof XLSX === 'undefined') { showErr('xlsx 组件未加载，无法导出'); return; }
  var wb = XLSX.utils.book_new();
  var names = appendSiteSheets(wb, site);
  XLSX.writeFile(wb, site.fileName);
  var n4 = splitRowsForSheets(site.rows4g, XLSX_MAX_ROWS - 1).length;
  var n5 = splitRowsForSheets(site.rows5g, XLSX_MAX_ROWS - 1).length;
  var nu2 = splitRowsForSheets(site.rowsUnknown || [], XLSX_MAX_ROWS - 1).length;
  var splitNote = '';
  if (n4 > 1 || n5 > 1) {
    var parts = [];
    if (n4 > 1) parts.push('4G 分 ' + n4 + ' 个 sheet');
    if (n5 > 1) parts.push('5G 分 ' + n5 + ' 个 sheet');
    if (nu2 > 1) parts.push('未识别 分 ' + nu2 + ' 个 sheet');
    splitNote = '；' + parts.join('、');
  }
  showErr('已导出 ' + site.totalRows + ' 条小区（4G ' + site.rows4g.length + ' 条，5G ' + site.rows5g.length + ' 条' + ((site.rowsUnknown && site.rowsUnknown.length) ? '，未识别制式 ' + site.rowsUnknown.length + ' 条单列「未识别」sheet' : '') + '）' + splitNote);
}

function exportSelection() {
  var sel = currentSel();
  if (!sel) { showErr('请先在地图上框选区域（矩形/圆形/多边形工具）'); return; }
  /* 1107f：行收集与成表走共享核心（collectSiteExportRows / siteExportRows），
     5 万条上限、文件名、提示文案与原来一字不差。 */
  var col = collectSiteExportRows(function (L, i, x, y) {
    return pointInSel(x, y, sel) ? [''] : null;
  }, 50000);
  var built = siteExportRows(col.hits, col.unionCols, false);
  var rows4g = built.rows4g, rows5g = built.rows5g, rowsUnknown = built.rowsUnknown || [];
  var header = built.header;
  var totalRows = rows4g.length + rows5g.length + rowsUnknown.length;
  if (!totalRows) { showErr('选区内没有小区'); return; }
  // 导出 xlsx：4G 和 5G 分两个 sheet
  if (typeof XLSX === 'undefined') { showErr('xlsx 组件未加载，无法导出'); return; }
  var wb = XLSX.utils.book_new();
  if (rows4g.length) {
    var ws4 = XLSX.utils.aoa_to_sheet([header].concat(rows4g));
    XLSX.utils.book_append_sheet(wb, ws4, '4G');
  }
  if (rows5g.length) {
    var ws5 = XLSX.utils.aoa_to_sheet([header].concat(rows5g));
    XLSX.utils.book_append_sheet(wb, ws5, '5G');
  }
  if (rowsUnknown.length) {
    var wsu = XLSX.utils.aoa_to_sheet([header].concat(rowsUnknown));
    XLSX.utils.book_append_sheet(wb, wsu, '未识别');
  }
  var _trunc = col.truncated;
  XLSX.writeFile(wb, stampDate() + '_' + (_trunc ? '框选小区_前5万条.xlsx' : '框选小区_' + totalRows + '条.xlsx'));
  showErr('已导出 ' + totalRows + ' 条小区（4G ' + rows4g.length + ' 条，5G ' + rows5g.length + ' 条' + (rowsUnknown.length ? '，未识别制式 ' + rowsUnknown.length + ' 条单列「未识别」sheet' : '') + '）' + (_trunc ? '；已达 5 万条上限，仅导出前 5 万条' : ''));
}
/* 4G/5G 快捷切换 */
/* 弹窗 8 方向拉伸 */
function bindPopupResize(popupId) {
  var el = document.getElementById(popupId);
  if (!el) return;
  /* 双击标题栏恢复默认大小 */
  var head = el.querySelector('.ph');
  if (head) {
    head.title = '双击恢复默认大小';
    head.addEventListener('dblclick', function (e) {
      if (e.target.closest('button')) return;
      el.style.width = '';
      el.style.height = '';
      el.style.maxHeight = '';
    });
  }
  var handles = el.querySelectorAll('.rsz');
  for (var hi = 0; hi < handles.length; hi++) {
    (function (h) {
      h.addEventListener('mousedown', function (e) {
        e.preventDefault(); e.stopPropagation();
        var dir = h.getAttribute('data-dir');
        var rect = el.getBoundingClientRect();
        var startX = e.clientX, startY = e.clientY;
        var startW = rect.width, startH = rect.height;
        var startL = rect.left, startT = rect.top;
        // popup 是 absolute 定位，取 offsetLeft/Top 更准
        var ol = el.offsetLeft, ot = el.offsetTop;
        el.style.maxHeight = 'none';
        function onMove(ev) {
          var dx = ev.clientX - startX, dy = ev.clientY - startY;
          var nw = startW, nh = startH, nl = ol, nt = ot;
          if (dir.indexOf('e') >= 0) nw = startW + dx;
          if (dir.indexOf('s') >= 0) nh = startH + dy;
          if (dir.indexOf('w') >= 0) { nw = startW - dx; nl = ol + dx; }
          if (dir.indexOf('n') >= 0) { nh = startH - dy; nt = ot + dy; }
          nw = Math.max(180, Math.min(nw, window.innerWidth * 0.9));
          nh = Math.max(120, Math.min(nh, window.innerHeight * 0.9));
          // 西/北方向拉伸时，如果撞到最小尺寸，位置也要钳住
          if (dir.indexOf('w') >= 0) nl = ol + (startW - nw);
          if (dir.indexOf('n') >= 0) nt = ot + (startH - nh);
          el.style.width = nw + 'px';
          el.style.height = nh + 'px';
          el.style.left = nl + 'px';
          el.style.top = nt + 'px';
          el.style.maxWidth = 'none';
        }
        function onUp() {
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
        }
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
    })(handles[hi]);
  }
}
function bindRatToggle() {
  var box = document.getElementById('ratBox');
  var btn = document.getElementById('ratBtn');
  var cur = document.getElementById('ratCur');
  if (!box || !btn) return;
  var RAT_NAME = { '*': '全部', '4G': '4G', '5G': '5G' };
  function close() {
    box.classList.remove('open');
    btn.setAttribute('aria-expanded', 'false');
  }
  function applyRat(rat) {
    STATE.rat = (rat === '*') ? 'all' : rat;   /* 记下当前制式，统计导出/计算要联动读它 */
    if (typeof ST !== 'undefined') ST.gen = (ST.gen || 0) + 1;
    /* 离开「全部」时快照各层勾选；切回「全部」时还原快照——
       旧行为是无条件全勾上，用户为统计特意关掉的图层会被静默勾回、污染统计范围 */
    if (rat !== '*' && !STATE._ratVisSnap) {
      STATE._ratVisSnap = new Map();
      for (var si2 = 0; si2 < layers.length; si2++) STATE._ratVisSnap.set(layers[si2], !!layers[si2].visible);
    }
    var _noRatN = 0;
    for (var li = 0; li < layers.length; li++) {
      var L = layers[li];
      if (!L.rat) { if (L.ok) _noRatN++; continue; }
      if (rat === '*') {
        if (STATE._ratVisSnap && STATE._ratVisSnap.has(L)) L.visible = STATE._ratVisSnap.get(L);
        else L.visible = true;
      } else {
        L.visible = (L.rat === rat);
      }
    }
    if (rat === '*') STATE._ratVisSnap = null;
    if (cur) cur.textContent = RAT_NAME[rat] || '全部';
    renderLayerList();
    scheduleDraw();
    scheduleLabels();
    gcpAfterVisChange();   /* 1228a：制式筛选批量改显隐，选小区联动同步 */
    if (currentSel()) applySelection();   /* 1229b B4：选区统计跟着制式显隐走 */
    saveViewState();
    /* 未识别制式的图层不参与筛选，会一直留在图上；不明说的话用户会以为筛选没生效 */
    if (rat !== '*' && _noRatN > 0) {
      showErr('有 ' + _noRatN + ' 个图层未能识别 4G/5G（文件名里没有制式标识），未参与筛选，仍按原状态显示。');
    }
  }
  btn.onclick = function (e) {
    e.stopPropagation();
    var open = box.classList.toggle('open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  Array.prototype.forEach.call(box.querySelectorAll('#ratPop button'), function (b) {
    b.onclick = function (e) {
      e.stopPropagation();
      applyRat(b.getAttribute('data-rat'));
      close();
    };
  });
  document.addEventListener('click', function () {
    if (box.classList.contains('open')) close();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && box.classList.contains('open')) close();
  });
  if (cur) cur.textContent = '全部';
}

function removeLayer(L) {
  var i = layers.indexOf(L);
  if (i >= 0) layers.splice(i, 1);
  /* 1229f B7：栅格模块当前层下标跟着修正，否则删前一层后静默切到下一栅格层 */
  if (typeof _gcp !== 'undefined' && _gcp && i >= 0) {
    if (_gcp.layerIdx === i) _gcp.layerIdx = -1;
    else if (_gcp.layerIdx > i) _gcp.layerIdx--;
  }
  if (L) L._glGen = (L._glGen || 0) + 1;   /* 1229f C11：在途 GL 构建结果作废 */
  /* 1229f B16：删层后瞬时 UI 不残留——归属弹窗关掉、场景列表隐藏、地市下拉同步 */
  if (STATE._popLayer === L && typeof hidePopup === 'function') { try { hidePopup(); } catch (e) {} }
  var _slR = document.getElementById('stList');
  if (_slR) _slR.style.display = 'none';
  if (typeof syncCityDropdown === 'function') { try { syncCityDropdown(); } catch (e) {} }
  /* 统计模块的图层选择跟着同步：删掉选中的统计图层→恢复默认；删它之前的图层→下标前移 */
  if (typeof ST !== 'undefined') {
    ST.gen = (ST.gen || 0) + 1;
    var _wasStatsLayer = (i >= 0 && ST.layerId === i);
    if (_wasStatsLayer) { ST.layerId = -1; ST.selScene = -1; }
    else if (i >= 0 && ST.layerId > i) ST.layerId--;
    if (_wasStatsLayer || (STATE.hlPoly && STATE.hlPoly.L === L)) {
      STATE.hlPoly = null; STATE.sceneName = null; STATE.sceneSel = false;
      STATE.polyPts = []; STATE.polyDone = false; STATE.polyRings = null; STATE.selStats = null;
      try { updateToolPanel(); } catch (e) {}
    }
    if (typeof stSyncLayerCur === 'function') stSyncLayerCur();
  }
  if (L && L.glPosBuf && GLR && GLR.gl) {
    try { GLR.gl.deleteBuffer(L.glPosBuf); GLR.gl.deleteBuffer(L.glBandBuf); } catch (e) {}
    L.glPosBuf = null; L.glOk = false;
  }
  /* 通知 Worker 释放该图层的坐标缓存（避免长时间会话里删层后缓存越攒越大） */
  if (siteWorker) { try { workerCall('dropCoord', { lay: L ? L.id : '' }); } catch (e) {} }
  if (L && typeof workerHasCoord !== 'undefined') {   /* 1229b C3 复查：主线程标记表同步清 */
    for (var _wk4 in workerHasCoord) { if (_wk4.indexOf('|' + L.id + '|') >= 0) delete workerHasCoord[_wk4]; }
  }
  if (L && L.sitePosBuf && GLS && GLS.gl) {
    try {
      GLS.gl.deleteBuffer(L.sitePosBuf);
      GLS.gl.deleteBuffer(L.siteColBuf);
      GLS.gl.deleteBuffer(L.siteAzkBuf);
      if (L.siteCityBuf) GLS.gl.deleteBuffer(L.siteCityBuf);
      if (L.siteRbBuf) GLS.gl.deleteBuffer(L.siteRbBuf);
      if (L.siteGrpBuf) GLS.gl.deleteBuffer(L.siteGrpBuf);   /* 分组缓冲（图例过滤用）不能漏删 */
    } catch (e) {}
    L.sitePosBuf = null; L.siteCityBuf = null; L.siteRbBuf = null; L.siteGrpBuf = null; L.siteGlOk = false;
  }
  /* 搜索高亮圈/拾取标记指向被删图层时一并清掉：drawHlCell 只判 L.ok，删层的 L.ok 仍为 true，
     不清会留下一个删不掉的圈 */
  if (STATE.hlCell && STATE.hlCell.L === L) STATE.hlCell = null;
  if (STATE.coordPick && STATE.coordPick.near && STATE.coordPick.near.L === L) { STATE.coordPick = null; try { updateToolPanel(); } catch (e) {} }
  if (selected === L) selected = layers.length ? layers[layers.length - 1] : null;
  pruneSiteGroupFilter();   /* 1229b B3：删层后清掉已不存在的分组过滤，避免新选中层整层被过滤 */
  renderLayerList(); renderLegend();
  /* 选区还开着时重算统计，避免引用已删图层的数据 */
  if (currentSel()) applySelection();
  saveViewState();
  refreshSessionCache();   /* 删层后同步缓存：全删空则清缓存 */
  gcpAfterVisChange();     /* 1228a：删掉带选区的栅格层后联动高亮/聚焦一并清（此前不刷会留孤儿标记） */
  scheduleDraw();
  scheduleLabels();        /* 图层删了，它的小区名注记也要立刻消失 */
}

/* ---- 面板与当前图层联动 ---- */




function refreshActive() {
  var L = selected;
  if (!L) return;
  if (L.kind === 'grid') {
    rebuildBuckets(L, true);
    try { buildGridGLAsync(L).then(function () { scheduleDraw(); }, function () { L.glOk = false; scheduleDraw(); }); } catch (e) { L.glOk = false; }
  }
  renderLegend();
  scheduleDraw();
}

/* ============================ 12b. 数据源记忆（File System Access） ============================
   浏览器的安全边界：网页不能静默重读本地文件，刷新即失效。
   这里把用户选过的 FileSystemHandle 存进 IndexedDB，刷新后请用户点一次「允许」即可自动重读，
   不必再逐层找文件夹。 */

var IDB_NAME = (typeof global !== 'undefined' && global.__IDB_NAME) || 'raster-viewer', IDB_STORE = 'src', IDB_CACHE = 'cache';
var MAX_FILES = 40;
var CACHE_LIMIT = 1024 * 1024 * 1024;   /* 缓存总量上限，实际值由 refreshCacheLimit 按浏览器配额动态调整 */
function fmtMB(n) { return Math.round((n || 0) / 1048576) + ' MB'; }
/* 按浏览器实际配额定上限。原来硬编码 1GB：单个大栅格估算就要 600MB 左右，
   两个栅格必然撑爆，排在后面的图层被静默跳过——表现就是刷新后少了一层。
   Chrome 一般给磁盘可用空间的 60%，这里取其 40%，下限 1GB、上限 8GB。 */
async function refreshCacheLimit() {
  try {
    if (navigator.storage && navigator.storage.estimate) {
      var est = await navigator.storage.estimate();
      if (est && est.quota) {
        var want = Math.floor(est.quota * 0.4);
        CACHE_LIMIT = Math.max(1024 * 1024 * 1024, Math.min(want, 8 * 1024 * 1024 * 1024));
      }
    }
  } catch (e) { }
}
var ACCEPT_RE = /\.(csv|txt|tsv|json|geojson|xlsx|xls|tab|dat|map|id|shp|shx|dbf|prj|cpg|kml|mif|mid)$/i;
var FSA_OK = (typeof window !== 'undefined') && !!window.showDirectoryPicker &&
  (typeof window.isSecureContext === 'undefined' || window.isSecureContext);
var srcEntries = [];
var cacheInfo = null;   /* {count, mb}：已从缓存自动恢复的数据信息，驱动恢复条显示 */
var cacheErr = null;    /* 最近一次缓存写入失败原因（恢复条可见，避免无声失败） */
var restorePhase = '';  /* '' | 'checking' | 'restoring'：恢复条过程态，卡顿时用户能看到在干什么 */

function idbOpen() {
  return new Promise(function (res, rej) {
    var r = indexedDB.open(IDB_NAME, 2);
    /* 旧版本连接（其他标签页）未关闭时升级会被阻塞：明确报错而不是无声挂起 */
    r.onblocked = function () { rej(new Error('数据库被其他标签页占用，请关闭本页面的其他标签页后刷新')); };
    r.onupgradeneeded = function () {
      var db = r.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      if (!db.objectStoreNames.contains(IDB_CACHE)) db.createObjectStore(IDB_CACHE);
    };
    r.onsuccess = function () {
      var db = r.result;
      db.onversionchange = function () { try { db.close(); } catch (e) { } };
      res(db);
    };
    r.onerror = function () { rej(r.error); };
  });
}
function idbSet(key, val, store) {
  return idbOpen().then(function (db) {
    return new Promise(function (res, rej) {
      var tx = db.transaction(store || IDB_STORE, 'readwrite');
      tx.objectStore(store || IDB_STORE).put(val, key);
      tx.oncomplete = function () { db.close(); res(); };
      tx.onerror = function () { db.close(); rej(tx.error); };
    });
  });
}
function idbGet(key, store) {
  return idbOpen().then(function (db) {
    return new Promise(function (res, rej) {
      var tx = db.transaction(store || IDB_STORE, 'readonly');
      var rq = tx.objectStore(store || IDB_STORE).get(key);
      rq.onsuccess = function () { db.close(); res(rq.result); };
      rq.onerror = function () { db.close(); rej(rq.error); };
    });
  });
}
function idbDel(key, store) {
  return idbOpen().then(function (db) {
    return new Promise(function (res) {
      var tx = db.transaction(store || IDB_STORE, 'readwrite');
      tx.objectStore(store || IDB_STORE).delete(key);
      tx.oncomplete = function () { db.close(); res(); };
      tx.onerror = function () { db.close(); res(); };
    });
  });
}

/* 缓存写入时间的人话表述（恢复条上用，让"上次数据"有个明确的时间锚点） */
function fmtAgo(ts) {
  if (!ts) return '';
  var d = Date.now() - ts;
  if (d < 0) d = 0;
  var m = Math.floor(d / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return m + ' 分钟前';
  var h = Math.floor(m / 60);
  if (h < 24) return h + ' 小时前';
  return Math.floor(h / 24) + ' 天前';
}

function updateRestoreBar() {
  var bar = document.getElementById('restoreBar');
  var nm = document.getElementById('srcName');
  var br = document.getElementById('btnRestore');
  var bf = document.getElementById('btnForget');
  var bc = document.getElementById('btnClearCache');
  var hint = document.getElementById('restoreHint');
  if (!bar || !nm) return;
  /* 提示文字的颜色状态每次重算，避免「缓存过旧」的警示色残留到其他状态 */
  if (hint) hint.style.color = '';
  var hasSrc = srcEntries.length > 0;
  if (restorePhase) {
    /* 恢复过程态：让"卡住"变成"看得见的加载" */
    bar.style.display = '';
    nm.textContent = restorePhase === 'restoring' ? '正在恢复上次页面…' : '正在检查本地缓存…';
    if (br) br.style.display = 'none';
    if (bf) bf.style.display = 'none';
    if (bc) bc.style.display = 'none';
    if (hint) hint.textContent = '';
    return;
  }
  /* 恢复条常显：任何状态下都能看到缓存状态，失败/为空不再无声 */
  bar.style.display = '';
  if (cacheErr) {
    /* 部分或全部图层没写进缓存：当前会话不受影响，但刷新后缺的那几层要重新导入 */
    var _miss = (cacheInfo && cacheInfo.missing && cacheInfo.missing.length) ? cacheInfo.missing.length : 0;
    nm.textContent = (cacheInfo && cacheInfo.count)
      ? '已缓存 ' + cacheInfo.count + ' 个图层，' + _miss + ' 个未写入（' + cacheErr + '）'
      : '数据缓存未写入（' + cacheErr + '）——本次会话数据仍有效，刷新后需重新导入';
    if (br) br.style.display = hasSrc ? '' : 'none';
    if (bf) bf.style.display = hasSrc ? '' : 'none';
    if (bc) bc.style.display = '';
    if (hint) {
      hint.textContent = (cacheInfo && cacheInfo.count)
        ? '未缓存的图层：' + (cacheInfo.missing || []).join('、') + '——刷新后需重新导入。「清除缓存」可整体重来。'
        : '重新导入数据会再次尝试写缓存。';
    }
  } else if (cacheInfo) {
    /* 缓存自动恢复态：带上写入时间——源文件在别处被覆盖时，这是唯一的"数据有多旧"线索 */
    var _ago = cacheInfo.savedAt ? fmtAgo(cacheInfo.savedAt) : '';
    nm.textContent = '已自动恢复上次数据（' + cacheInfo.count + ' 个文件 · ' + cacheInfo.mb + ' MB）' +
      (_ago ? '，' + _ago + '写入' : '');
    if (br) { br.style.display = hasSrc ? '' : 'none'; br.title = '从数据源重新读取文件，替换缓存与当前图层'; }
    if (bf) bf.style.display = hasSrc ? '' : 'none';
    if (bc) bc.style.display = '';
    if (hint) {
      hint.textContent = '这是缓存快照：源文件若已更新，点「恢复数据」重读；重新导入会自动更新缓存。';
      /* 上次有图层没写进缓存：本次恢复必然缺它们，用警示色说清楚是哪几层 */
      if (cacheInfo.missing && cacheInfo.missing.length) {
        hint.textContent = '上次有 ' + cacheInfo.missing.length + ' 个图层未写入缓存（' +
          cacheInfo.missing.join('、') + '），本次未恢复，需重新导入。';
        hint.style.color = 'var(--warn)';
        return;
      }
      /* 超过 12 小时用警示色提醒，避免拿前一天的数出报表 */
      var _old = cacheInfo.savedAt && (Date.now() - cacheInfo.savedAt) > 12 * 3600000;
      hint.style.color = _old ? 'var(--warn)' : '';
    }
  } else if (hasSrc) {
    var names = srcEntries.map(function (e) { return e.name; });
    nm.textContent = '已记住数据源：' + ((names.length === 1) ? names[0] :
      (names[0] + ' 等 ' + names.length + ' 项'));
    if (br) br.style.display = '';
    if (bf) bf.style.display = '';
    if (bc) bc.style.display = 'none';
    if (hint) hint.textContent = '浏览器会弹出一次授权，点「允许」即可自动重新读取，无需再找文件夹。';
  } else {
    nm.textContent = '数据缓存：空（尚未写入或已被清除）';
    if (br) br.style.display = 'none';
    if (bf) bf.style.display = 'none';
    if (bc) bc.style.display = 'none';
    if (hint) hint.textContent = '导入数据后会自动写入缓存，下次打开无需重新导入。';
  }
}

/* 递归收集目录下的数据文件（深度≤3，总数封顶） */
async function collectDir(dir, out, depth) {
  var subs = [];
  for await (var ent of dir.values()) {
    if (out.length >= MAX_FILES) return;
    if (ent.kind === 'file') {
      if (!ACCEPT_RE.test(ent.name)) continue;
      try { out.push(await ent.getFile()); } catch (e) { }
    } else if (ent.kind === 'directory' && depth < 3) {
      subs.push(ent);
    }
  }
  for (var i = 0; i < subs.length; i++) await collectDir(subs[i], out, depth + 1);
}

async function filesFromEntries(entries) {
  var out = [];
  for (var i = 0; i < entries.length; i++) {
    var e = entries[i];
    if (e.kind === 'file') {
      try { out.push(await e.handle.getFile()); } catch (er) { }
    } else {
      await collectDir(e.handle, out, 0);
    }
  }
  out.sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
  return out;
}

/* 授权检查；prompt 状态必须由用户手势触发 requestPermission */
async function ensurePerm(handle) {
  if (!handle || !handle.queryPermission) return false;
  var p = await handle.queryPermission({ mode: 'read' });
  if (p === 'granted') return true;
  if (p === 'denied') return false;
  var r = await handle.requestPermission({ mode: 'read' });
  return r === 'granted';
}

async function loadFromEntries(entries, remember) {
  busy('正在读取文件…');
  try {
    var files = await filesFromEntries(entries);
    if (!files.length) {
      busyOff();
      showErr('该位置没有找到可读取的数据文件（支持 csv / txt / tsv / geojson / xlsx）');
      return;
    }
    if (files.length >= MAX_FILES) {
      showErr('文件较多，只加载了前 ' + MAX_FILES + ' 个：' + files.map(function (f) { return f.name; }).join('、'));
    }
    await loadFiles(files);          /* 内部自行管理 busy 与收尾 */
    if (remember) {
      srcEntries = entries;
      updateRestoreBar();                 /* 先更新界面，存储失败也不影响本次会话 */
      idbGuard(idbSet('sources', entries), 8000, '保存数据源记录').then(function () {
        showErr('数据已载入并写入本地缓存，下次打开将自动恢复，无需重新导入。');
      }).catch(function () {
        showErr('数据已载入，但浏览器存储不可用：本次会话内有效，刷新后需重新选择。');
      });
    }
  } catch (e) {
    busyOff();
    showErr('读取失败：' + (e && e.message ? e.message : e));
  }
}

async function restoreSources() {
  if (!srcEntries.length) return;
  for (var i = 0; i < srcEntries.length; i++) {
    var e = srcEntries[i];
    var p;
    try { p = await e.handle.queryPermission({ mode: 'read' }); } catch (er) { p = 'denied'; }
    if (p === 'granted') continue;
    if (p === 'denied') { showErr('对「' + e.name + '」的访问已被拒绝，请点「忘记」后重新选择。'); return; }
    var r;
    try { r = await e.handle.requestPermission({ mode: 'read' }); } catch (er2) { r = 'denied'; }
    if (r !== 'granted') { showErr('未获得「' + e.name + '」的访问授权。'); return; }
  }
  await loadFromEntries(srcEntries, false);
}

/* 超时保护：存储异常时不能让页面卡住，退化为「仅本次会话有效」 */
function idbGuard(p, ms, label) {
  return Promise.race([p, new Promise(function (_, rej) {
    setTimeout(function () { rej(new Error(label + ' 超时')); }, ms || 8000);
  })]);
}

/* ---- 会话缓存 v2：直接缓存解析后的数据集（TypedArray 结构化克隆），
   重开/刷新时零解析零构建，直接进图层。不再缓存文件字节。 ---- */

function rflog(m) { try { (global.__rfLog = global.__rfLog || []).push(m); } catch (e) { } }

/* 图层 → 可结构化克隆的快照（num 全量 + extra 文本 + 元信息） */
function dsSnapshot(L) {
  var ds = L.ds, num = {}, bytes = 0, k;
  for (k in ds.num) { num[k] = ds.num[k]; bytes += ds.num[k].byteLength || 0; }
  var str = null;
  if (ds.str) { str = {}; for (k in ds.str) { str[k] = ds.str[k]; bytes += (ds.str[k].length || 0) * 2; } }
  var extra = null, ecount = 0;
  if (ds.extra) { for (k in ds.extra) { if (ds.extra[k]) { ecount++; bytes += 48 * (ds.extra[k].length || 0); } } if (ecount) extra = ds.extra; }
  var aoa = ds.aoa || null;
  if (aoa) bytes += aoa.length * (ds.columns.length || 0) * 16;
  return { __ds: true, name: L.name, kind: L.kind,
           n: ds.n, columns: ds.columns, num: num, str: str, extra: extra, aoa: aoa, bytes: bytes };
}

/* 快照 → Dataset（num 直用；文本列走 str；cells/value 全兜底） */
function dsFromSnapshot(s) {
  var ds = new Dataset(s.name);
  ds.n = s.n; ds.columns = s.columns; ds.num = s.num || {};
  if (s.str) ds.str = s.str;
  if (s.extra) ds.extra = s.extra;
  if (s.aoa) { ds.aoa = s.aoa; if (!ds.extra) ds.extra = {}; }
  ds.lineOff = null; ds.store = null;
  ds.lineText = function () { return ''; };
  if (s.aoa) return ds;   /* cells 用原型实现（aoa 按需转换），下面的 override 只服务旧快照 */
  ds.cells = function (i) {
    if (this.extra && this.extra[i]) return this.extra[i];
    var out = new Array(this.columns.length);
    for (var c = 0; c < this.columns.length; c++) {
      var col = this.columns[c], a = this.num[col];
      if (a) { out[c] = String(a[i]); continue; }
      out[c] = (this.str && this.str[col]) ? (this.str[col][i] || '') : '';
    }
    return out;
  };
  ds.value = function (i, col) {
    var a = this.num[col];
    if (a) return a[i];
    if (this.str && this.str[col]) return this.str[col][i] || '';
    var c = this.columns.indexOf(col);
    var cs = this.cells(i);
    return c >= 0 && c < cs.length ? cs[c] : '';
  };
  /* v36 新增的原型方法 columnText 直接读 this.store.range——
     恢复的数据集 store 为 null，工参图层分色（频段/站型列）时会在这里崩掉整个恢复流程。
     恢复对象上覆写：走 value（num → str）逐行取，一次一列并缓存 */
  ds.columnText = function (col) {
    var c = this.columns.indexOf(col);
    if (c < 0) return null;
    if (!this._colCache) this._colCache = {};
    if (this._colCache[col]) return this._colCache[col];
    var out = new Array(this.n);
    for (var i = 0; i < this.n; i++) out[i] = String(this.value(i, col) || '');
    this._colCache[col] = out;
    return out;
  };
  return ds;
}

/* 写缓存：num 快照（同步）+ 文本列抽取（分块异步，弹窗属性表需要） */
/* ---- v3 会话缓存：按图层分件存储。meta / 每个数值列 / 行偏移 / 文本块各自独立记录，
   单条记录最大几十 MB，写入稳；manifest 最后写入作为提交点。
   部分图层写入失败时降级恢复（能恢复多少恢复多少，失败的在提示里明示） ---- */

function cacheIdOf(L) {
  /* 缓存记录主键：优先沿用恢复时带来的原 id（_cacheId），新图层用 'c' + L.id。
     不能用数组下标（ly0/ly1…）：删层或换顺序后下标移位，旧键要么错配、要么只能整份重写。
     层 id 会话内单调递增不复用，恢复层沿用旧 id（旧格式 lyN 或 cLx）也不会与新层 'c'+L.id 撞车 */
  if (!L._cacheId) L._cacheId = 'c' + _cacheTag + '_' + L.id;
  return L._cacheId;
}
var _cacheTag = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);   /* 会话随机前缀：新层 id 绝不与上一会话残留条目撞车 */

/* 复用旧清单条目时，层名被改过只需重写 1 条 meta（小记录），不重写整层数据 */
async function updateCachedLayerName(cid, name) {
  try {
    var m = await idbGuard(idbGet(cid + '/meta', IDB_CACHE), 20000, '读取缓存元信息');
    if (m && m.name !== name) {
      m.name = name;
      await idbGuard(idbSet(cid + '/meta', m, IDB_CACHE), 20000, '更新缓存元信息');
    }
  } catch (e) { }
}

/* 一次连接、按小批事务顺序写入多条记录（原来每条记录 idbSet 都 open/close 一次连接） */
async function idbWriteRecords(recs, store) {
  if (!recs.length) return;
  var db = await idbOpen();
  try {
    var B = 8;
    for (var i = 0; i < recs.length; i += B) {
      var batch = recs.slice(i, i + B);
      await new Promise(function (res, rej) {
        var tx = db.transaction(store || IDB_CACHE, 'readwrite');
        var os = tx.objectStore(store || IDB_CACHE);
        for (var k = 0; k < batch.length; k++) os.put(batch[k].v, batch[k].k);
        tx.oncomplete = function () { res(); };
        tx.onerror = function () { rej(tx.error || new Error('写入失败')); };
        tx.onabort = function () { rej(tx.error || new Error('写入中止')); };
      });
    }
  } finally { try { db.close(); } catch (e) { } }
}

async function putLayerRecords(id, L) {
  var ds = L.ds, recs = [], keys = [];
  function add(k, v) { recs.push({ k: k, v: v }); keys.push(k); }
  var meta = { name: L.name, kind: L.kind, n: ds.n, columns: ds.columns,
               numeric: ds.numeric || null, delim: ds.delim || ',' };
  add(id + '/meta', meta);
  for (var c = 0; c < ds.columns.length; c++) {
    var col = ds.columns[c], arr = ds.num[col];
    if (!arr) continue;
    add(id + '/num/' + c, arr);
  }
  if (ds.lineOff) add(id + '/loff', ds.lineOff);
  if (ds.store && ds.store.parts && ds.store.parts.length) {
    var n = ds.store.parts.length;
    add(id + '/txtn', n);
    for (var p = 0; p < n; p++) add(id + '/txt/' + p, ds.store.parts[p]);
  }
  if (ds.aoa) add(id + '/extra', ds.aoa);
  else if (ds.extra) add(id + '/extra', ds.extra);
  try { await idbGuard(idbWriteRecords(recs, IDB_CACHE), 300000, '写入图层数据 ' + (L.name || '')); }
  catch (e) {
    /* 写一半失败：清掉本层已写入的键，避免留下半截记录 */
    for (var qi = 0; qi < keys.length; qi++) { try { idbDel(keys[qi], IDB_CACHE); } catch (e2) { } }
    throw e;
  }
  return keys;
}

async function doPutCache() {
  if (typeof _cacheCleared !== 'undefined' && _cacheCleared) return;   /* 1229f B9：清缓存后排队的旧写入作废 */
  await refreshCacheLimit();   /* 先问浏览器要配额，别用写死的 1GB 去卡大栅格 */
  var manifest = { ver: 3, layers: [], savedAt: Date.now() };
  var total = 0;
  /* 增量语义：旧清单里仍是当前图层的条目直接复用（数据层在会话内不变，只有 ui/名称会变），
     只写新层；旧清单里已不存在的层才删其记录键。
     原来任何一次删层/改名都会先删光再全量重写几百 MB 缓存 */
  var oldMan0 = null;
  try { oldMan0 = await idbGuard(idbGet('manifest', IDB_CACHE), 30000, '读取旧缓存清单'); } catch (e0) { }
  var oldById = {}, oldList = [];
  if (oldMan0 && oldMan0.layers) {
    for (var oi0 = 0; oi0 < oldMan0.layers.length; oi0++) {
      var oe0 = oldMan0.layers[oi0];
      if (!oe0) continue;
      oldList.push(oe0);
      if (oe0.id && oe0.ok) oldById[oe0.id] = oe0;
    }
  }
  var keep = {};
  for (var i = 0; i < layers.length; i++) {
    var L = layers[i];
    var cid = cacheIdOf(L);
    /* 边界层：序列化 polygons 存 JSON */
    if (L.kind === 'vector') {
      var oldV = oldById[cid];
      if (oldV && oldV.ok && oldV.kind === 'vector' && oldV.keys && oldV.keys.length) {
        keep[cid] = 1;
        manifest.layers.push({ id: cid, name: L.name, kind: 'vector', ok: true, keys: oldV.keys,
                               rows: L.polygons ? L.polygons.length : 0, cols: 0, mb: oldV.mb || 0,
                               ui: layerUi(L) });
        total += (oldV.mb || 0) * 1048576;
        continue;
      }
      var ventry = { id: cid, name: L.name, kind: 'vector', ok: false, err: '', keys: [],
                     rows: L.polygons ? L.polygons.length : 0, cols: 0,
                     ui: layerUi(L) };
      try {
        var vkey = cid + '/vec';
        // 只存 rings 和 props，去掉 _bbox（恢复时重算）
        var vdata = L.polygons.map(function (pg) { return { rings: pg.rings, props: pg.props }; });
        var vjson = JSON.stringify(vdata);
        if (total + vjson.length > CACHE_LIMIT) { ventry.err = '超过缓存上限（' + fmtMB(CACHE_LIMIT) + '），未缓存'; ventry.skipped = true; }
        else {
          await idbGuard(idbSet(vkey, vjson, IDB_CACHE), 120000, '写入边界层');
          ventry.keys = [vkey]; ventry.ok = true; keep[cid] = 1;
          ventry.mb = Math.round(vjson.length / 1048576);
          total += vjson.length;
        }
      } catch (e) {
        ventry.err = (e && e.message) ? e.message : String(e);
      }
      manifest.layers.push(ventry);
      continue;
    }
    if (!L.ds) continue;
    var oldE = oldById[cid];
    if (oldE && oldE.ok && oldE.kind !== 'vector' && oldE.kind === L.kind && oldE.keys && oldE.keys.length) {
      /* 复用：层数据没变，不重写；名字变了只改 meta 一条小记录 */
      if (oldE.name !== L.name) await updateCachedLayerName(cid, L.name);
      keep[cid] = 1;
      manifest.layers.push({ id: cid, name: L.name, kind: L.kind, ok: true, keys: oldE.keys,
                             rows: oldE.rows, cols: oldE.cols, mb: oldE.mb || 0, ui: layerUi(L) });
      total += (oldE.mb || 0) * 1048576;
      continue;
    }
    var entry = { id: cid, name: L.name, kind: L.kind, ok: false, err: '', keys: [],
                  rows: L.ds ? L.ds.n : 0, cols: (L.ds && L.ds.columns) ? L.ds.columns.length : 0,
                  ui: layerUi(L) };
    var bEst = 0, kE;
    if (L.ds) { for (kE in L.ds.num) bEst += L.ds.num[kE].byteLength || 0; if (L.ds.store) bEst += L.ds.store.total * 2; }
    if (total + bEst > CACHE_LIMIT) {
      entry.err = '超过缓存上限（' + fmtMB(CACHE_LIMIT) + '），未缓存';
      entry.skipped = true;
      manifest.layers.push(entry);
      continue;
    }
    try {
      var keys = await putLayerRecords(cid, L);
      entry.keys = keys; entry.ok = true; keep[cid] = 1;
      var b = 0, k;
      if (L.ds) { for (k in L.ds.num) b += L.ds.num[k].byteLength || 0; if (L.ds.store) b += L.ds.store.total * 2; }
      entry.mb = Math.round(b / 1048576);
      total += b;
    } catch (e) {
      entry.err = (e && e.message) ? e.message : String(e);
      for (var ki = 0; ki < entry.keys.length; ki++) { try { idbDel(entry.keys[ki], IDB_CACHE); } catch (e2) { } }
    }
    manifest.layers.push(entry);
  }
  /* 清理：旧清单里未被保留的条目（已删除的层、被替换的旧条目）的记录键全删 */
  for (var di = 0; di < oldList.length; di++) {
    var de = oldList[di];
    if (!de || !de.keys || (de.id && keep[de.id])) continue;
    for (var ki2 = 0; ki2 < de.keys.length; ki2++) { try { idbDel(de.keys[ki2], IDB_CACHE); } catch (e3) { } }
  }
  await idbGuard(idbSet('manifest', manifest, IDB_CACHE), 60000, '写入缓存清单');
  var okCnt = manifest.layers.filter(function (e) { return e.ok; }).length;
  var fails = manifest.layers.filter(function (e) { return !e.ok; });
  cacheInfo = {
    count: okCnt,
    mb: Math.round(total / 1048576),
    savedAt: Date.now(),
    /* 没进缓存的图层名：刷新后会缺这几层，必须在恢复条上说清楚 */
    missing: fails.map(function (e) { return (e.name || '图层').slice(0, 22); })
  };
  if (fails.length) {
    cacheErr = fails.map(function (e) { return (e.name || '图层').slice(0, 16) + '（' + (e.err || '').slice(0, 60) + '）'; }).join('、');
    /* 附带配额诊断，定位是浏览器存储上限还是其他原因 */
    try {
      if (navigator.storage && navigator.storage.estimate) {
        var est = await navigator.storage.estimate();
        cacheErr += '；存储配额 ' + (est.quota / 1073741824).toFixed(1) + 'GB、已用 ' + ((est.usage || 0) / 1048576).toFixed(0) + 'MB';
      }
    } catch (e2) { }
  } else if (cacheErr) { cacheErr = null; }
  updateRestoreBar();
}

async function idbGetCache() {
  var man = null;
  try { man = await idbGuard(idbGet('manifest', IDB_CACHE), 60000, '读取缓存清单'); } catch (e) { man = null; }
  if (man && man.ver === 3 && man.layers) return { ver: 3, manifest: man };
  var last = null;
  try { last = await idbGuard(idbGet('last', IDB_CACHE), 60000, '读取数据缓存'); } catch (e) { last = null; }
  return last || null;
}
function idbDelCache() {
  /* 1229f B9：与 doPutCache/updateCacheUi 同走 _cacheChain 串行，
     否则清缓存与在途写入交错，刚清掉的 manifest 被旧写入复活 */
  _cacheChain = _cacheChain.then(function () { return doIdbDelCache(); }).catch(function () { });
  return _cacheChain;
}
function doIdbDelCache() {
  /* v3：清空 = 写一份空 manifest（提交点语义），并顺手清掉旧清单引用的图层键 */
  return (async function () {
    var old = null;
    try { old = await idbGuard(idbGet('manifest', IDB_CACHE), 30000, '读取旧缓存清单'); } catch (e) { }
    if (old && old.layers) {
      for (var i = 0; i < old.layers.length; i++) {
        var ks = old.layers[i].keys || [];
        for (var k = 0; k < ks.length; k++) { try { idbDel(ks[k], IDB_CACHE); } catch (e2) { } }
      }
    }
    try { idbDel('last', IDB_CACHE); } catch (e3) { }
    await idbGuard(idbSet('manifest', { ver: 3, layers: [], savedAt: Date.now() }, IDB_CACHE), 30000, '写入空清单');
  })();
}

/* 会话缓存刷新：快照当前全部图层（多次导入自动合并，后导入不覆盖先导入）；
   图层删空时清掉缓存，避免下次恢复出已删除的图层 */
var _cacheChain = Promise.resolve();   /* 串行化缓存写入，避免并发 put 交错 */
var _rscTimer = null;
/* 图层界面设置的序列化/还原：勾选、注记、名称字段、符号化。
   写缓存和恢复缓存都走这两个函数，避免两边字段对不上。 */
function layerUi(L) {
  return {
    vis: !!L.visible, label: !!L.labelOn,
    nameField: L.nameField || null, nameCol: L.nameCol || null,
    styleMode: L.styleMode || null, singleColor: L.singleColor || null,
    colorField: L.colorField || null, colorMap: L.colorMap || null,
    strokeColor: L.strokeColor || null, lineWidth: L.lineWidth || null,
    bandOverride: L.bandOverride || null,
    sectorShape: L.sectorShape || null,
    opacity: (L.opacity == null ? null : L.opacity),
    gradeField: L.gradeField || null, gradeMethod: L.gradeMethod || null,
    gradeN: L.gradeN || null, gradeRamp: L.gradeRamp || null,
    gradeColors: L.gradeColors || null, gradeBreaks: L.gradeBreaks || null,
    filters: cleanFilters(L.filters || []),
    cellSel: L.cellSel ? { col: L.cellSel.col, val: L.cellSel.val } : null
  };
}
function applyLayerUi(L, ui) {
  if (!ui) return;
  /* 1229f B11：恢复字段先过白名单——缓存/旧存档里的失效字段名原样套上会把整层筛空或注记全灭。
     数据层认 ds.columns；边界层认 fields + 属性键并集（恢复时 fields 可能为空）。 */
  var _cols = null;
  if (L.ds && L.ds.columns) _cols = L.ds.columns;
  else if (L.kind === 'vector') {
    _cols = (L.fields || []).slice();
    var _seenC = {};
    _cols.forEach(function (c) { _seenC[c] = 1; });
    (L.polygons || []).slice(0, 50).forEach(function (pg) {
      Object.keys(pg.props || {}).forEach(function (k) { if (!_seenC[k]) { _seenC[k] = 1; _cols.push(k); } });
    });
    if (!_cols.length) _cols = null;
  }
  function _colOk(c) { return !!c && (!_cols || _cols.indexOf(c) >= 0); }
  if (ui.vis !== undefined) L.visible = !!ui.vis;
  L.labelOn = !!ui.label;
  L.nameField = _colOk(ui.nameField) ? ui.nameField : null;
  if (_colOk(ui.nameCol) && L.kind === 'site' && ui.nameCol !== L.nameCol) {
    L.nameCol = ui.nameCol;
    if (typeof buildNameIndex === 'function') buildNameIndex(L);
  }
  L.styleMode = (['single', 'field', 'grade', 'band', 'rat'].indexOf(ui.styleMode) >= 0) ? ui.styleMode : null;
  L.singleColor = (typeof ui.singleColor === 'string') ? ui.singleColor : null;
  L.colorField = _colOk(ui.colorField) ? ui.colorField : null;
  if (L.styleMode === 'field' && !L.colorField) L.styleMode = 'single';
  L.colorMap = (ui.colorMap && typeof ui.colorMap === 'object') ? ui.colorMap : null;
  L.strokeColor = (typeof ui.strokeColor === 'string') ? ui.strokeColor : null;
  L.lineWidth = (isFinite(ui.lineWidth) && ui.lineWidth > 0) ? Math.min(20, Math.max(0.5, ui.lineWidth)) : null;
  L.bandOverride = (ui.bandOverride && typeof ui.bandOverride === 'object') ? ui.bandOverride : null;
  /* 1107a：旧着色模式（rat/grade/band）已从下拉里删除，缓存里的旧值归一成 single；
     rat 归一时按制式补单色（5G 蓝、4G 红），图层视觉不变 */
  if (L.styleMode === 'rat' || L.styleMode === 'grade' || L.styleMode === 'band') {
    L.styleMode = 'single';
    if (!L.singleColor) L.singleColor = (L.rat === '5G') ? 'rgba(52,152,219,0.7)' : 'rgba(231,76,60,0.7)';
  }
  L.sectorShape = (ui.sectorShape && typeof ui.sectorShape === 'object') ? ui.sectorShape : null;
  if (ui.opacity != null && isFinite(ui.opacity)) L.opacity = Math.min(1, Math.max(0, ui.opacity));   /* 1229f B11 */
  L.gradeField = _colOk(ui.gradeField) ? ui.gradeField : null;
  if (L.styleMode === 'grade' && !L.gradeField) L.styleMode = 'single';   /* 1229f B11 */
  L.gradeMethod = ui.gradeMethod || null;
  L.gradeN = ui.gradeN || null;
  L.gradeRamp = ui.gradeRamp || null;
  L.gradeColors = ui.gradeColors || null;
  L.gradeBreaks = ui.gradeBreaks || null;
  /* #18：模式归一时旧模式字段一起清——缓存里的旧值（rat/grade/band 时代）恢复进来后，
     styleMode 归一成 single，但 gradeField/gradeBreaks/bandOverride 还躺着，下一轮
     updateCacheUi 又原样写回清单，死数据永远清不掉 */
  if (L.styleMode !== 'grade') { L.gradeField = null; L.gradeMethod = null; L.gradeN = null; L.gradeRamp = null; L.gradeColors = null; L.gradeBreaks = null; }
  if (L.styleMode !== 'band') L.bandOverride = null;
  if (L.styleMode !== 'field') { L.colorField = null; L.colorMap = null; }
  /* 筛选条件：只恢复数据本身，不重建缓冲/桶——恢复流程里投影和重建在后面才跑，
     到时按 L.filters 自动生效（栅格 rebuildBuckets、工参 buildSiteColors 已含筛选口径） */
  L.filters = cleanFilters(ui.filters || []).filter(function (f) { return _colOk(f.field); });   /* 1229f B11：失效字段的筛选丢弃，不整层筛空 */
  /* 1107e 栅格模块的小区单选：只在栅格层上恢复；列还在才恢复，列没了就丢弃，不影响原有筛选。
     不写 L.nameCol：名称列只记在模块自己的 L._gcpNameCol 上（见 gcpNameCol），
     写 L.nameCol 会改动图层属性弹窗「名称」页的下拉预填，属于既有行为。 */
  if (L.kind === 'grid') {
    if (ui.cellSel && ui.cellSel.col && ui.cellSel.val != null && L.ds && L.ds.columns.indexOf(ui.cellSel.col) >= 0) {
      L.cellSel = { col: ui.cellSel.col, val: String(ui.cellSel.val) };
    } else {
      L.cellSel = null;
    }
  }
  refreshFilterMasks(L);   /* 工参行掩码 / 边界 _pass 此时已可算（只依赖 ds/props） */
  if (L.kind === 'site' && typeof buildSiteColors === 'function') buildSiteColors(L);
}

/* 只更新缓存清单里的界面设置（勾选 / 注记开关 / 名称字段），不重写数据。
   改一个字段就重写整份数据缓存是不可接受的，manifest 只有几十 KB。
   用图层名做校验：图层增删会导致下标错位，对不上就跳过，宁可不写也别写错层。 */
var _uiTimer = null;
function scheduleCacheUi() {
  if (typeof _cacheCleared !== 'undefined' && _cacheCleared) return;   /* 1229f B9 */
  if (_uiTimer) clearTimeout(_uiTimer);
  _uiTimer = setTimeout(updateCacheUi, 600);
}
function updateCacheUi() {
  _uiTimer = null;
  if (typeof _cacheCleared !== 'undefined' && _cacheCleared) return Promise.resolve();   /* 1229f B9：清缓存后不复活 */
  /* 1229f B9：与 doPutCache/idbDelCache 同链串行，读-改-写 manifest 不交错 */
  _cacheChain = _cacheChain.then(function () { return doUpdateCacheUi(); }).catch(function () { });
  return _cacheChain;
}
async function doUpdateCacheUi() {
  try {
    var man = await idbGuard(idbGet('manifest', IDB_CACHE), 20000, '读取缓存清单');
    if (!man || !man.layers || !man.layers.length) return;
    /* 1229f B8：按稳定 cacheId 对齐，不再下标+图层名——同名层/删层移位时旧写法把 ui 写串层 */
    var byId = {};
    layers.forEach(function (L) { byId[cacheIdOf(L)] = L; });
    var changed = false;
    for (var i = 0; i < man.layers.length; i++) {
      var e = man.layers[i];
      if (!e || !e.ok || !e.id) continue;
      var L = byId[e.id];
      if (!L) continue;
      e.ui = layerUi(L);
      e.name = L.name;
      changed = true;
    }
    if (changed) await idbGuard(idbSet('manifest', man, IDB_CACHE), 30000, '更新缓存清单');
  } catch (e) { }
}

function refreshSessionCacheNow() {
  if (typeof _cacheCleared !== 'undefined' && _cacheCleared) return;   /* 1229f B9 */
  _cacheChain = _cacheChain.then(function () { return doPutCache(); }).catch(function (e) {
    cacheErr = (e && e.message) ? e.message : '写入失败';
    updateRestoreBar();
  });
}
function refreshSessionCache() {
  if (global.__NO_SESSION_CACHE) return;
  if (typeof _cacheCleared !== 'undefined' && _cacheCleared) return;   /* 1229f B9：清缓存后删层/改名不再把缓存写回 */
  if (_vsSuspend > 0) return;   /* 会话恢复进行中：此刻的清层/建层不回写缓存，防止与恢复读竞争 */
  /* 防抖：连续删层/建层只触发一次全量重写 */
  if (_rscTimer) clearTimeout(_rscTimer);
  _rscTimer = setTimeout(function () {
    _rscTimer = null;
    refreshSessionCacheNow();
  }, 800);
}

/* ---- 会话状态：中心/缩放/指标/地市/图层勾选/面板开合，存 localStorage ---- */

var _vsTimer = null;
var _cacheCleared = false;   /* 1229f B9：清缓存后本会话不再写缓存/viewstate，显式导入新文件时解除 */
var _vsSkipUnload = false;   /* #29：清缓存后，关页/刷新时不再把当前视图写回 viewstate——
   否则 beforeunload 里的 saveViewState(true) 会把刚清掉的视图设置复活，刷新后仍回旧视图。
   标志只活在本页会话内，刷新后新页重新开始保存。 */
var _vsSuspend = 0;   /* >0 = 会话恢复进行中，挂起自动保存（计数式，支持嵌套）。
   必须覆盖整个恢复过程：loadFiles 里的 fitLayer 会触发 moveend 防抖保存，
   大文件解析远超 500ms，中间态会把待恢复的视图覆盖掉 */
function saveViewState(immediate) {
  if (!map || _vsSuspend > 0) return;
  if (typeof _cacheCleared !== 'undefined' && _cacheCleared) return;   /* 1229f B9 */
  if (_vsTimer) clearTimeout(_vsTimer);
  var write = function () {
    if (_vsSuspend > 0) return;   /* 定时器持有 write 直接引用，到点必须再查挂起，否则中间态穿透 */
    if (typeof _cacheCleared !== 'undefined' && _cacheCleared) return;   /* 1229f B9 */
    try {
      var v = map.getView();
      var s = {
        c: v.getCenter(), z: v.getZoom(),
        mode: STATE.gridColorMode, city: STATE.cityFilter,
        base: STATE.base,
        vis: layers.map(function (L) { return !!L.visible; }),
        visN: (function () { var o = {}; layers.forEach(function (L) { o[L.name] = !!L.visible; }); return o; })(),
        /* 1229f B8：显隐按稳定 cacheId 存，同名层不再串；visN 留作旧存档兼容 */
        visC: (function () { var o = {}; layers.forEach(function (L) { o[cacheIdOf(L)] = !!L.visible; }); return o; })(),
        /* 1229f B6：制式筛选与「全部」快照一起存，刷新后按钮与显隐一致 */
        rat: STATE.rat || 'all',
        ratSnap: (function () {
          if (!STATE._ratVisSnap) return null;
          var o = {};
          STATE._ratVisSnap.forEach(function (vis, L) { if (layers.indexOf(L) >= 0) o[cacheIdOf(L)] = !!vis; });
          return o;
        })(),
        /* 1229f B15：选中层/统计层/图例过滤持久化 */
        selC: selected ? cacheIdOf(selected) : null,
        stC: (typeof ST !== 'undefined' && ST.layerId >= 0 && layers[ST.layerId]) ? cacheIdOf(layers[ST.layerId]) : null,
        siteGrp: STATE.siteGroupFilter ? Array.from(STATE.siteGroupFilter) : [],
        bandF: STATE.bandFilter ? Array.from(STATE.bandFilter) : [],
        bandMode: STATE.bandFilterMode || null,
        panel: !document.getElementById('panel').classList.contains('hide')
      };
      /* 1229f B12：无图层状态下保存（恢复失败/未授权/无缓存）不许抹掉旧存档的显隐与过滤 */
      if (!layers.length) {
        var _oldVs = readViewState();
        if (_oldVs) {
          ['vis', 'visN', 'visC', 'rat', 'ratSnap', 'selC', 'stC', 'siteGrp', 'bandF', 'bandMode', 'panel', 'base', 'mode', 'city'].forEach(function (k) {
            if (_oldVs[k] !== undefined) s[k] = _oldVs[k];
          });
        }
      }
      rflog('vs write ' + (immediate ? 'imm' : 'deb') + ' c=' + JSON.stringify(s.c) + ' z=' + s.z);
      lsSet('viewstate', JSON.stringify(s));
    } catch (e) { }
  };
  if (immediate) write();
  else _vsTimer = setTimeout(write, 500);
}
function readViewState() {
  try { return JSON.parse(lsGet('viewstate', '')) || null; } catch (e) { return null; }
}
/* 恢复指标/地市/图层勾选（数据载入完成后调用）；snap 为一次性状态快照 */
function applyViewState(s) {
  if (!s) s = readViewState();
  if (!s) return;
  /* 底图先恢复：它决定坐标纠偏开关，必须在其它按坐标计算的动作之前生效 */
  if (s.base) {
    var _nb = normBaseId(s.base);
    var _nd = baseDef(_nb);
    var _beforeCrs = STATE.crsMode;
    STATE.base = _nb;
    STATE.crsMode = _nd.gcj ? 1 : 0;
    rebuildBase();
    syncBaseDropdown();
    /* 图层已经按旧坐标系投影过，坐标系变了要重算 */
    if (STATE.crsMode !== _beforeCrs && layers.length && typeof reprojectAll === 'function') reprojectAll();
  }
  /* 1229f B11：mode/city 先校验，坏存档不把图层全隐藏或指标写坏 */
  if (s.mode && ['rsrp', 'sinr', 'cov'].indexOf(s.mode) >= 0 && s.mode !== STATE.gridColorMode) applyGridColorMode(s.mode);
  /* 按频段着色模式已从界面移除：不再从旧 viewstate 恢复 s.band，避免残留的 band:true 让
     styleMode 为空的新工参层偷偷走进频段分支（与面板显示的「单色」不一致） */
  if (s.city) {
    STATE.cityFilter = (s.city === '*' || (typeof CITY_NAMES !== 'undefined' && CITY_NAMES[s.city])) ? s.city : '*';   /* 1229f B11 */
    if (typeof applyCityToAllLayers === 'function') applyCityToAllLayers();
  }
  if (s.visC) {   /* 1229f B8：优先按 cacheId 恢复显隐 */
    for (var j3 = 0; j3 < layers.length; j3++) {
      var _cid3 = cacheIdOf(layers[j3]);
      if (_cid3 in s.visC) layers[j3].visible = !!s.visC[_cid3];
      else if (s.visN && layers[j3].name in s.visN) layers[j3].visible = !!s.visN[layers[j3].name];
    }
  } else if (s.visN) {
    for (var j2 = 0; j2 < layers.length; j2++) {
      if (layers[j2].name in s.visN) layers[j2].visible = !!s.visN[layers[j2].name];
    }
  } else if (s.vis && s.vis.length === layers.length) {
    for (var j = 0; j < layers.length; j++) layers[j].visible = !!s.vis[j];
  }
  /* 1229f B6：恢复制式筛选状态与快照（不重跑 applyRat，免得覆盖刚恢复的显隐） */
  if (s.rat && ['all', '4G', '5G'].indexOf(s.rat) >= 0) {
    STATE.rat = s.rat;
    if (s.rat !== 'all') {
      STATE._ratVisSnap = new Map();
      layers.forEach(function (L) {
        var _cidR = cacheIdOf(L);
        if (s.ratSnap && _cidR in s.ratSnap) STATE._ratVisSnap.set(L, !!s.ratSnap[_cidR]);
        else STATE._ratVisSnap.set(L, (L.rat && L.rat !== s.rat) ? true : !!L.visible);
      });
    } else {
      STATE._ratVisSnap = null;
    }
    var _ratCur = document.getElementById('ratCur');
    if (_ratCur) _ratCur.textContent = (s.rat === 'all') ? '全部' : s.rat;
  }
  /* 1229f B15：图例过滤恢复 */
  if (Array.isArray(s.siteGrp)) {
    STATE.siteGroupFilter = new Set(s.siteGrp.filter(function (x) { return typeof x === 'string'; }));
    if (typeof pruneSiteGroupFilter === 'function') pruneSiteGroupFilter();
  }
  if (Array.isArray(s.bandF)) {
    STATE.bandFilter = new Set(s.bandF.filter(function (x) { return isFinite(x) && x >= 0 && x < 30; }).map(Number));
    STATE.bandFilterMode = (STATE.bandFilter.size && ['rsrp', 'sinr', 'cov'].indexOf(s.bandMode) >= 0) ? s.bandMode : null;
    if (!STATE.bandFilterMode) STATE.bandFilter.clear();
  }
  /* 1229f B15：选中层/统计层恢复 */
  if (s.selC) {
    var _selL = layers.filter(function (L) { return cacheIdOf(L) === s.selC; })[0];
    if (_selL) selectLayer(_selL);
  }
  if (s.stC && typeof ST !== 'undefined') {
    var _stIdx = layers.findIndex(function (L) { return cacheIdOf(L) === s.stC; });
    if (_stIdx >= 0) { ST.layerId = _stIdx; if (typeof stSyncLayerCur === 'function') stSyncLayerCur(); }
  }
  renderLayerList();
  renderLegend();   /* 1229f B15：地市/过滤恢复后图例计数按新口径重算，不留全地市旧数 */
  if (typeof scheduleLabels === 'function') scheduleLabels();
  syncCityDropdown();
  /* #14：面板开合状态存了就要恢复（saveViewState 写了 s.panel，这里一直没读，
     刷新后面板永远回到展开）；与 btnFold 的切换动作同口径（panel.hide + app.panelopen + 按钮态） */
  if (typeof s.panel === 'boolean') {
    var _p = document.getElementById('panel'), _bf = document.getElementById('btnFold');
    var _collapsed = !s.panel;
    if (_p) _p.classList.toggle('hide', _collapsed);
    var _appEl = document.getElementById('app');
    if (_appEl) _appEl.classList.toggle('panelopen', !_collapsed);
    if (_bf) { _bf.classList.toggle('closed', _collapsed); _bf.title = _collapsed ? '展开左侧面板' : '收起左侧面板'; }
  }
}
/* 恢复地图中心与缩放 */
function applyMapView(s) {
  if (!s) s = readViewState();
  /* 1229f B11：坏中心直接跳过，不在 setCenter 抛错中断后续恢复 */
  if (!s || !Array.isArray(s.c) || s.c.length < 2 || !isFinite(s.c[0]) || !isFinite(s.c[1]) || !isFinite(s.z) || !map) return;
  var v = map.getView();
  v.setCenter(s.c);
  v.setZoom(Math.max(v.getMinZoom(), Math.min(v.getMaxZoom(), s.z)));
}
/* 挂起自动保存地跑完一个异步恢复流程，结束后按当前状态落一次盘 */
function withVsSuspend(p) {
  _vsSuspend++;
  return p.then(function (r) { _vsSuspend--; saveViewState(true); return r; },
                function (e) { _vsSuspend--; saveViewState(true); throw e; });
}

/* 一次性取快照 → 挂起自动保存 → 应用 → 恢复保存。
   中途清层/建层/fitLayer 触发的防抖保存不再有机会把中间态写进 viewstate */
function restoreSessionState() {
  var snap = readViewState();
  return withVsSuspend((function () {
    applyViewState(snap);
    applyMapView(snap);
    renderLegend();   /* 1229f B15 */
    if (typeof scheduleLabels === 'function') scheduleLabels();
    gcpAfterVisChange();   /* 1228a：恢复后按最终显隐推导联动——隐藏层的选区不激活高亮/聚焦，勾选层的选区恢复联动 */
    return Promise.resolve();
  })());
}

/* 清空当前全部图层（「从源更新」前调用，避免叠加重复图层） */
/* ============================ 矢量边界图层上传 ============================ */
/* 按文件名分组建层（去扩展名、大小写不敏感）。
   与 loadFiles 保持一致的口径：同名图层替换而不是叠加、有进度条、失败逐条报；
   解析期间置 _vecLoading 防重入（连点两次会把同一层加两遍） */
var _vecLoading = false;
async function loadVectorFiles(fileList) {
  if (_vecLoading) { showErr('上一批边界文件还在解析，请稍候'); return; }
  var files = [];
  for (var i = 0; i < fileList.length; i++) files.push(fileList[i]);
  if (!files.length) return;
  _cacheCleared = false; _vsSkipUnload = false;   /* 1229f B9：显式导入后恢复缓存写入 */
  _vecLoading = true;
  var failNames = [], lastOk = null;
  try {
    /* 分组 */
    var groups = {};
    var order = [];
    for (var g = 0; g < files.length; g++) {
      var f = files[g];
      var nm = f.name || '';
      var dot = nm.lastIndexOf('.');
      if (dot <= 0) { failNames.push(nm + '（没有扩展名）'); continue; }
      var base = nm.slice(0, dot).toLowerCase();
      var ext = nm.slice(dot + 1).toLowerCase();
      if (!groups[base]) { groups[base] = { baseName: nm.slice(0, dot), files: {} }; order.push(base); }
      groups[base].files[ext] = f;
    }
    for (var gi = 0; gi < order.length; gi++) {
      var grp = groups[order[gi]];
      var fmap = grp.files;
      var hasMapInfo = !!fmap.map;
      var hasShp = !!fmap.shp;
      var hasGeo = !!(fmap.geojson || fmap.json);
      var hasKml = !!fmap.kml;
      var hasMif = !!fmap.mif;
      if (!hasMapInfo && !hasShp && !hasGeo && !hasKml && !hasMif) {
        failNames.push(grp.baseName + '（缺 .map/.shp/.geojson/.kml/.mif）');
        continue;
      }
      busy('正在读取边界：' + grp.baseName);
      await yieldFrame();
      try {
        /* 只读用得上的扩展名。.tab 也要读：它声明了各字段的真实类型，
           缺了它 .DAT 里的 Float/Integer 列会被当成文本读成乱码 */
        var bufs = {};
        var need = ['map', 'id', 'dat', 'tab', 'shp', 'shx', 'dbf', 'prj', 'cpg', 'geojson', 'json', 'kml', 'mif', 'mid'];
        for (var ni = 0; ni < need.length; ni++) {
          var _k = need[ni];
          if (!fmap[_k]) continue;
          if (_k === 'geojson' || _k === 'json' || _k === 'kml') {
            bufs[_k] = await readFileAsText(fmap[_k], 'utf-8');
          } else if (_k === 'mif' || _k === 'mid' || _k === 'tab') {
            bufs[_k] = await readFileAsText(fmap[_k], 'gbk');
          } else {
            bufs[_k] = await readFileAsArrayBuffer(fmap[_k]);
          }
        }
        busyPhase('正在解析边界：' + grp.baseName);
        var busyEl = document.getElementById('busyS');
        var res = await parseVectorFiles(bufs, grp.baseName, function (done, total) {
          if (!busyEl) return;
          busyEl.textContent = total
            ? '已解析 ' + done.toLocaleString() + ' / ' + total.toLocaleString() + ' 个对象'
            : '已解析 ' + done.toLocaleString() + ' 个对象';
          document.getElementById('busyBar').style.width =
            (total ? Math.min(96, done / total * 100) : 50).toFixed(1) + '%';
        });
        if (!res || !res.polygons || !res.polygons.length) {
          failNames.push(grp.baseName + '（无多边形）');
          continue;
        }
        /* 同名图层替换：重复导入同一份边界 = 更新，而不是叠两层。
           1229f B14：替换前捕获旧层设置/选中/统计指向，新层套回，不再全丢 */
        var _oldVec = layers.filter(function (x) { return x.name === grp.baseName; });
        var _oldVecUi = _oldVec.length ? layerUi(_oldVec[_oldVec.length - 1]) : null;
        var _wasSelV = _oldVec.indexOf(selected) >= 0;
        var _wasStatsV = (typeof ST !== 'undefined' && ST.layerId >= 0 && _oldVec.indexOf(layers[ST.layerId]) >= 0);
        for (var d = layers.length - 1; d >= 0; d--) {
          if (layers[d].name === grp.baseName) removeLayer(layers[d]);
        }
        /* 墨卡托包围盒（供 fitLayer + 视野裁剪）。
           MapInfo 图层直接用解析时从段头 MBR 得到的经纬度包围盒，只转 4 个角；
           十万面几百万点逐点算墨卡托要好几年（实测 8s → 50ms 级别） */
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (var pi = 0; pi < res.polygons.length; pi++) {
          var pgI = res.polygons[pi];
          var pminX = Infinity, pminY = Infinity, pmaxX = -Infinity, pmaxY = -Infinity;
          if (pgI.bboxLL) {
            var bb = pgI.bboxLL;
            var ax = lonToMercX(bb[0]), bx = lonToMercX(bb[2]);
            var ay = latToMercY(bb[1]), by = latToMercY(bb[3]);
            if (isFinite(ax) && isFinite(bx) && isFinite(ay) && isFinite(by)) {
              pminX = Math.min(ax, bx); pmaxX = Math.max(ax, bx);
              pminY = Math.min(ay, by); pmaxY = Math.max(ay, by);
            }
          } else {
            var rings = pgI.rings;
            for (var ri = 0; ri < rings.length; ri++) {
              var ring = rings[ri];
              for (var vi = 0; vi < ring.length; vi++) {
                var mx = lonToMercX(ring[vi][0]), my = latToMercY(ring[vi][1]);
                if (!isFinite(mx) || !isFinite(my)) continue;
                if (mx < pminX) pminX = mx; if (mx > pmaxX) pmaxX = mx;
                if (my < pminY) pminY = my; if (my > pmaxY) pmaxY = my;
              }
            }
          }
          if (pminX <= pmaxX) {
            pgI._bbox = [pminX, pminY, pmaxX, pmaxY];
            if (pminX < minX) minX = pminX; if (pmaxX > maxX) maxX = pmaxX;
            if (pminY < minY) minY = pminY; if (pmaxY > maxY) maxY = pmaxY;
          }
        }
        /* 预计算墨卡托坐标环（分片让帧）：绘制每帧直接用，逐帧现算投影几万面必卡死 */
        busyPhase('正在准备绘制：' + grp.baseName);
        for (var pm = 0; pm < res.polygons.length; pm++) {
          var pgM = res.polygons[pm];
          vRingsOf(pgM);
          if (pm % 1200 === 1199) {
            var busyElM = document.getElementById('busyS');
            if (busyElM) busyElM.textContent = '已准备 ' + (pm + 1).toLocaleString() + ' / ' + res.polygons.length.toLocaleString() + ' 个多边形';
            await yieldFrame();
          }
        }
        var L = {
          id: 'L' + (layerSeq++),
          kind: 'vector',
          name: grp.baseName,
          polygons: res.polygons,
          fields: res.fields || [],
          visible: true,
          ok: true,
          bbox: (minX <= maxX) ? [minX, minY, maxX, maxY] : null
        };
        layers.push(L);
        if (_oldVecUi) applyLayerUi(L, _oldVecUi);   /* 1229f B14 */
        if (_wasStatsV && typeof ST !== 'undefined') {
          ST.layerId = layers.indexOf(L);
          if (typeof stSyncLayerCur === 'function') stSyncLayerCur();
        }
        if (_wasSelV || !_oldVec.length || !selected) selectLayer(L);
        else renderLayerList();
        lastOk = L;
      } catch (e) {
        failNames.push(grp.baseName + '（' + (e && e.message ? e.message : '解析失败') + '）');
      }
      await yieldFrame();
    }
    renderLayerList(); renderLegend(); saveViewState();
    /* 只定位到“最后一个真正加载成功的边界层”，不要拿 layers 末位凑数 */
    if (lastOk && map) fitLayer(lastOk);
    scheduleDraw();
    if (failNames.length) showErr('以下边界文件未导入：' + failNames.join('；'));
    /* 边界层导入后写入缓存，下次刷新自动恢复 */
    refreshSessionCache();
  } finally {
    _vecLoading = false;
    busyOff();
  }
}

function readFileAsText(f, encoding) {
  return new Promise(function (resolve, reject) {
    var r = new FileReader();
    r.onload = function () {
      var buf = r.result;
      // 文本文件：按指定编码解码（默认 utf-8，mif/mid 用 gbk）
      // 解码失败要报出来，不能静默给空串（否则上游只会看到“无多边形”）
      try {
        var dec = new TextDecoder(encoding || 'utf-8');
        resolve(dec.decode(buf));
      } catch (e) {
        reject(new Error('文本解码失败（' + (encoding || 'utf-8') + '）'));
      }
    };
    r.onerror = function () { reject(new Error('读取失败：' + (f && f.name ? f.name : ''))); };
    r.readAsArrayBuffer(f);
  });
}
function readFileAsArrayBuffer(file) {
  return new Promise(function (resolve, reject) {
    var rd = new FileReader();
    rd.onload = function () { resolve(rd.result); };
    rd.onerror = function () { reject(new Error('读取失败')); };
    rd.readAsArrayBuffer(file);
  });
}

function clearAllLayers() {
  while (layers.length) removeLayer(layers[layers.length - 1]);
}

/* 从缓存记录恢复图层：数据集直接反序列化，零解析零构建，无进度弹窗。
   重活拆步 + yield：反序列化是浏览器内部一次性的（不可拆），建层/投影/分桶之间
   让页面喘气，恢复条得以刷新，避免长时间白屏冻结 */
async function restoreFromCache(cache) {
  /* v3 分件格式（{ver:3, manifest}）：按清单逐层读取分件重组，零解析零构建，
     单层失败只跳过该层并在提示里明示 */
  if (cache && cache.ver === 3 && cache.manifest) {
    var man = cache.manifest;
    var okLs = man.layers.filter(function (e) { return e.ok; });
    var missLs = man.layers.filter(function (e) { return !e.ok; });
    cacheInfo = {
      count: okLs.length,
      mb: man.layers.reduce(function (s, e) { return s + (e.mb || 0); }, 0),
      savedAt: man.savedAt || 0,
      /* 上次没写进缓存的图层：刷新后它们不会出现，必须让用户知道是哪几层 */
      missing: missLs.map(function (e) { return (e.name || '图层').slice(0, 22); })
    };
    rflog('restoreFromCache v3 n=' + man.layers.length);
    return withVsSuspend((async function () {
      var restoredNames = [], failed = [];
      for (var i = 0; i < man.layers.length; i++) {
        var e = man.layers[i];
        /* 大缓存恢复要几十秒：给个居中进度条，否则页面像卡死了 */
        busyPct(i / Math.max(1, man.layers.length),
          '正在恢复 ' + (i + 1) + ' / ' + man.layers.length + ' 个图层：' + (e.name || ''));
        await yieldFrame();
        if (!e.ok) { failed.push((e.name || '图层').slice(0, 16)); continue; }
        try {
          /* 边界层：从 JSON 恢复 */
          if (e.kind === 'vector') {
            var vjson = await idbGet(e.id + '/vec', IDB_CACHE);
            if (vjson) {
              var vdata = JSON.parse(vjson);
              // 重算 bbox
              for (var vi = 0; vi < vdata.length; vi++) {
                var pg = vdata[vi];
                var pminX = Infinity, pminY = Infinity, pmaxX = -Infinity, pmaxY = -Infinity;
                for (var vri = 0; vri < pg.rings.length; vri++) {
                  var ring = pg.rings[vri];
                  for (var vvi = 0; vvi < ring.length; vvi++) {
                    var mx = lonToMercX(ring[vvi][0]), my = latToMercY(ring[vvi][1]);
                    if (!isFinite(mx) || !isFinite(my)) continue;
                    if (mx < pminX) pminX = mx; if (mx > pmaxX) pmaxX = mx;
                    if (my < pminY) pminY = my; if (my > pmaxY) pmaxY = my;
                  }
                }
                if (pminX <= pmaxX) pg._bbox = [pminX, pminY, pmaxX, pmaxY];
              }
              var vminX = Infinity, vminY = Infinity, vmaxX = -Infinity, vmaxY = -Infinity;
              for (var vj = 0; vj < vdata.length; vj++) {
                var vb = vdata[vj]._bbox;
                if (vb) {
                  if (vb[0] < vminX) vminX = vb[0]; if (vb[2] > vmaxX) vmaxX = vb[2];
                  if (vb[1] < vminY) vminY = vb[1]; if (vb[3] > vmaxY) vmaxY = vb[3];
                }
              }
              var vL = {
                id: 'L' + (layerSeq++),
                kind: 'vector',
                name: e.name,
                polygons: vdata,
                fields: [],
                visible: true,
                ok: true,
                bbox: (vminX <= vmaxX) ? [vminX, vminY, vmaxX, vmaxY] : null
              };
              applyLayerUi(vL, e.ui); vL._cacheId = e.id; if (e.name) vL.name = e.name;   /* 恢复勾选/注记/名称字段/样式（老缓存没 ui 就走默认） */
              layers.push(vL);
              if (!selected) selectLayer(vL);
              restoredNames.push((e.name || '边界').slice(0, 16) + '（' + vdata.length.toLocaleString() + ' 个多边形）');
            } else {
              failed.push((e.name || '边界').slice(0, 16) + '（缓存数据丢失）');
            }
            continue;
          }
          var meta = await idbGet(e.id + '/meta', IDB_CACHE);
          var ds = new Dataset(meta.name);
          ds.n = meta.n; ds.columns = meta.columns;
          ds.numeric = meta.numeric || null; ds.delim = meta.delim || ',';
          var numPromises = [];
          for (var c = 0; c < meta.columns.length; c++) {
            (function (cc) {
              numPromises.push(idbGet(e.id + '/num/' + cc, IDB_CACHE).then(function (arr) {
                if (arr) ds.num[meta.columns[cc]] = arr;
              }));
            })(c);
          }
          await Promise.all(numPromises);
          var loff = await idbGet(e.id + '/loff', IDB_CACHE);
          if (loff) ds.lineOff = loff;
          var txtn = await idbGet(e.id + '/txtn', IDB_CACHE);
          if (txtn > 0) {
            ds.store = new ChunkStore();
            var txtParts = new Array(txtn);
            var txtPromises = [];
            for (var p = 0; p < txtn; p++) {
              (function (pp) {
                txtPromises.push(idbGet(e.id + '/txt/' + pp, IDB_CACHE).then(function (part) {
                  txtParts[pp] = part;
                }));
              })(p);
            }
            await Promise.all(txtPromises);
            for (var pp2 = 0; pp2 < txtn; pp2++) {
              if (txtParts[pp2] !== undefined && txtParts[pp2] !== null) ds.store.push(txtParts[pp2]);
            }
          }
          var extra = await idbGet(e.id + '/extra', IDB_CACHE);
          if (extra) {
            if (Array.isArray(extra)) { ds.aoa = extra; ds.extra = {}; }
            else ds.extra = extra;
          }
          if (meta.kind === 'site') {
            var sn = pickColumn(ds.columns, ALIAS.stype);
            ds.stypeIdx = sn ? ds.columns.indexOf(sn) : -1;
            ds.stype = ds.stypeIdx >= 0 ? ds.columnText(sn) : null;
          }
          var L = makeLayer(ds, meta.kind, true); L._cacheId = e.id; if (e.name) L.name = e.name;   /* 跳过同步城市索引，走 Worker */
          /* 恢复上次的勾选 / 注记开关 / 手工指定的名称列（makeLayer 会重新自动识别，这里覆盖回去） */
          applyLayerUi(L, e.ui);
          layers.push(L);
          if (!selected) selectLayer(L);
          if (L.ok) {
            await yieldFrame();
            await buildCityIdxAsync(L);   /* Worker 异步构建城市索引 */
            await yieldFrame();
            await projectLayerAsync(L);   /* Worker 异步投影（大数据量） */
            await yieldFrame();
            if (L.kind === 'grid') {
              if (STATE.cityFilter && STATE.cityFilter !== '*') setLayerCity(L, STATE.cityFilter);
              await yieldFrame();
              rebuildBuckets(L, true);
              await yieldFrame();
              try { await buildGridGLAsync(L); } catch (e2) { L.glOk = false; }
            }
            restoredNames.push((meta.name || '图层').slice(0, 16) + '（' + (meta.n || 0).toLocaleString() + ' 行 · ' + meta.columns.length + ' 列）');
          } else {
            failed.push((meta.name || '图层').slice(0, 16) + '（' + (L.error || '无法识别') + '）');
          }
        } catch (e3) {
          failed.push((e.name || '图层').slice(0, 16) + '（' + (e3.message || e3) + '）');
        }
      }
      await yieldFrame();
      renderLayerList();
      selectLayer(selected);
      scheduleDraw();
      restoreSessionState();
      updateRestoreBar();
      var msg = '已直接恢复上次页面：' + (restoredNames.length ? restoredNames.join('、') : '无可恢复图层');
      if (failed.length) msg += '；未恢复：' + failed.join('、') + '（重新导入该文件可补齐）';
      showErr(msg);
      rflog('restoreFromCache v3 done restored=' + restoredNames.length);
    })());
  }
  /* v1 旧格式兼容（{files:[{name,blob}]} 文件字节）：退回 loadFiles 重放一次，
     完成后 loadFiles 尾部会自动写 v2 快照，下次刷新即秒开 */
  if (cache && cache.files && cache.files.length && !cache.layers) {
    var oldFiles = cache.files.map(function (f) {
      try { return new File([f.blob], f.name); } catch (e) { return null; }
    }).filter(function (f) { return f; });
    if (!oldFiles.length) return Promise.reject(new Error('缓存为空'));
    rflog('restoreFromCache v1 replay n=' + oldFiles.length);
    cacheInfo = {
      count: oldFiles.length,
      mb: Math.round(cache.files.reduce(function (s, f) { return s + (f.blob && f.blob.size || 0); }, 0) / 1048576),
      savedAt: cache.savedAt || 0
    };
    return withVsSuspend(loadFiles(oldFiles).then(function () {
      /* 旧版缓存的文件引用可能已失效（源文件被移动/临时副本被清理 → Blob 读出 0 字节），
         重放得到的全是空图层：识别出来，清掉并明确告诉用户重新导入 */
      var alive = layers.filter(function (L) { return L.ok && L.ds && L.ds.n > 0; });
      if (!alive.length) {
        clearAllLayers();
        throw new Error('旧版缓存的文件内容已失效（读到 0 字节），请重新导入一次数据即可重建缓存');
      }
      restoreSessionState();
      updateRestoreBar();
      showErr('已恢复上次数据（旧版缓存重放一次，本次起升级为秒开格式）。');
    })).then(function () {
      refreshSessionCache();   /* 挂起已解除：把重放结果升级写入 v3 快照 */
    });
  }
  if (!cache || !cache.layers || !cache.layers.length) return Promise.reject(new Error('缓存为空'));
  cacheInfo = { count: cache.layers.length, mb: Math.round((cache.bytes || 0) / 1048576), savedAt: cache.savedAt || 0 };
  rflog('restoreFromCache start n=' + cache.layers.length);
  return withVsSuspend((async function () {
    for (var i = 0; i < cache.layers.length; i++) {
      var s = cache.layers[i];
      await yieldFrame();
      var kind = s.kind || classifyLayer(s.name, s.columns);
      var L = makeLayer(dsFromSnapshot(s), kind);
      layers.push(L);
      if (!selected) selectLayer(L);
      if (L.ok) {
        await yieldFrame();
        projectLayer(L);
        await yieldFrame();
        if (L.kind === 'grid') {
          if (STATE.cityFilter && STATE.cityFilter !== '*') setLayerCity(L, STATE.cityFilter);
          rebuildBuckets(L, true);
          await yieldFrame();
          try { buildGridGL(L); } catch (e) { L.glOk = false; }
          await yieldFrame();
        }
      }
    }
    await yieldFrame();
    renderLayerList();
    selectLayer(selected);
    scheduleDraw();
    restoreSessionState();
    updateRestoreBar();
    /* 自检：恢复后统计缺失的文本列（旧版缓存没带 gridId 等），提示用户重导补齐 */
    var missText = 0;
    cache.layers.forEach(function (s) {
      (s.columns || []).forEach(function (col) {
        if (!(s.num && s.num[col]) && !(s.str && s.str[col])) missText++;
      });
    });
    showErr('已直接恢复上次页面：' + cache.layers.slice(0, 2).map(function (s) {
      return (s.name || '图层').slice(0, 16) + '（' + (s.n || 0).toLocaleString() + ' 行 · ' +
        (s.columns ? s.columns.length : 0) + ' 列）';
    }).join('、') + (cache.layers.length > 2 ? ' 等 ' + cache.layers.length + ' 个图层' : '') +
      '；接着上次继续即可。' + (missText > 0
        ? ' 注意：有 ' + missText + ' 个文本列（如 gridId）未随旧缓存保存，重新导入一次即可补齐。'
        : ''));
    rflog('restoreFromCache done');
  })());
}

async function initSourceRestore() {
  if (typeof indexedDB === 'undefined') return;
  if (global.__NO_SESSION_RESTORE) return;   /* 自动化测试钩子：跳过会话恢复 */
  /* 申请持久存储，降低大缓存被浏览器回收的概率 */
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () { });
  } catch (e) { }
  /* 数据源句柄照常读入（供「从源更新」用），失败不影响缓存恢复 */
  idbGuard(idbGet('sources'), 8000, '读取数据源记录').then(function (v) {
    if (v && v.length) { srcEntries = v; if (!restorePhase) updateRestoreBar(); }
  }).catch(function () { });

  /* 挂起从「检查缓存」就开始：boot 默认视图的 moveend 防抖保存（+500ms）落在
     大缓存读取（1~3s）窗口内，若不提前挂起会把待恢复的视图状态覆盖掉 */
  _vsSuspend++;
  restorePhase = 'checking';
  updateRestoreBar();
  /* 先恢复视图：localStorage 极小，瞬间可读。用户打开即见上次位置（底图），
     数据在后台恢复，不用干等 1~3s 读缓存 + 600ms 计算才"跳"过去 */
  try {
    var _snap = readViewState();
    if (_snap) {
      /* 1229f B11：预恢复同样校验 mode/city */
      if (_snap.mode && ['rsrp', 'sinr', 'cov'].indexOf(_snap.mode) >= 0) STATE.gridColorMode = _snap.mode;
      if (_snap.city) STATE.cityFilter = (_snap.city === '*' || (typeof CITY_NAMES !== 'undefined' && CITY_NAMES[_snap.city])) ? _snap.city : '*';
      applyMapView(_snap);
    }
  } catch (_e) {}
  await yieldFrame();

  try {
    var cache = await idbGetCache();
    var hasCache = !!(cache && ((cache.ver === 3 && cache.manifest && cache.manifest.layers && cache.manifest.layers.length) ||
      (cache.layers && cache.layers.length) || (cache.files && cache.files.length)));
    if (!hasCache) throw new Error('缓存为空');
    restorePhase = 'restoring';
    updateRestoreBar();
    await yieldFrame();
    /* 大缓存恢复要读几百 MB，几十秒都有可能：给居中进度条，不然看着像卡死 */
    busy('正在恢复上次数据…');
    busyPct(0, '正在读取缓存清单…');
    await yieldFrame();
    await restoreFromCache(cache);   /* 内部嵌套挂起 */
    busyOff();
    _vsSuspend--;
    restorePhase = '';
    updateRestoreBar();
    saveViewState(true);
    /* 缓存是快照，源文件可能在别处被覆盖过。超过 12 小时就明说一次，
       否则容易拿前一天的数据出报表还以为是最新的 */
    if (cacheInfo && cacheInfo.savedAt && (Date.now() - cacheInfo.savedAt) > 12 * 3600000) {
      var _agoTxt = fmtAgo(cacheInfo.savedAt);
      setTimeout(function () {
        showErr('当前显示的是' + _agoTxt + '写入的缓存数据。源文件若已更新，点左侧「恢复数据」重读。');
      }, 600);
    }
  } catch (e) {
    busyOff();
    _vsSuspend--;
    restorePhase = '';
    var msg = e && e.message ? e.message : String(e);
    if (msg.indexOf('缓存为空') >= 0) {
      /* 还没有缓存：退回数据源句柄恢复（同一会话刷新时授权通常仍在，可静默） */
      if (srcEntries.length) {
        updateRestoreBar();
        var h = srcEntries[0].handle;
        if (h && h.queryPermission) {
          try {
            var p = await h.queryPermission({ mode: 'read' });
            if (p === 'granted') {
              await withVsSuspend(restoreSources().then(function () { restoreSessionState(); }));
              /* 挂起期间 loadFiles 的缓存写入被跳过，这里补写，否则每次打开都要重走源恢复 */
              refreshSessionCache();
            } else {
              /* 1229f B12：未授权时按存档恢复界面，不用默认状态覆盖旧 viewstate */
              restoreSessionState();
            }
          } catch (e2) { restoreSessionState(); }
        } else {
          restoreSessionState();   /* 1229f B12 */
        }
      } else {
        /* #14：无缓存也无数据源时仍要恢复视图状态（面板开合/底图/地市等），
           否则 applyViewState 永不执行、保存的 panel=false 会被随后一次保存写回 true，
           刷新后面板永远回到展开 */
        restoreSessionState();
      }
    } else {
      /* 读取/恢复失败：明示原因，不要无声失败。
         1229f B12：失败时按存档恢复界面（无层保存有合并保护），不覆盖旧 viewstate */
      showErr('自动恢复上次数据失败：' + msg + '。可重新导入数据，导入会重建缓存。');
      updateRestoreBar();
      restoreSessionState();
    }
  }
}

/* ============================ 12c. 测量 / 选择工具 ============================ */

var DEG2GROUND_M = 111132.0;

/* 子工具表：group 决定归属哪个按钮，multi 表示逐点点击、clicks 表示固定点数 */
var TOOLS = {
  line:    { group: 'measure', label: '测量线' },
  area:    { group: 'measure', label: '测量面积' },
  azimuth: { group: 'measure', label: '测量方位角', clicks: 2 },
  angle:   { group: 'measure', label: '测量角度', clicks: 3 },
  rect:    { group: 'select', label: '矩形框选', drag: 'rect' },
  poly:    { group: 'select', label: '按多边形选择' },
  free:    { group: 'select', label: '自由手绘选择', drag: 'free' },
  radius:  { group: 'select', label: '按半径选择', drag: 'radius' },
  coord:   { group: 'coord',  label: '经纬度拾取', clicks: 1 }
};
function toolGroup(id) { return (id && TOOLS[id]) ? TOOLS[id].group : ''; }

function mercToLonLat(x, y) {
  return [x / DEG2MERC, (2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2) * 180 / Math.PI];
}

/* 球面距离（真实地面米） */
/* 墨卡托 -> WGS84 经纬度（对外一律按 WGS84）：高德底图下地图坐标是 GCJ-02，
   直接 mercToLonLat 得到的是火星坐标；算地面距离/方位角/面积、显示经纬度时都要先反解回 WGS84，
   否则高德和天地图下算出来的数会差约 0.05%（两公里差 1 米、夹角差 0.01°）；
   天地图不转。 */
function mercToWgs(mx, my) {
  var ll = mercToLonLat(mx, my);
  if (STATE.crsMode === 1 && typeof gcj02ToWgs84 === 'function') ll = gcj02ToWgs84(ll[0], ll[1]);
  return ll;
}

/* 当前底图坐标系墨卡托 -> WGS84 墨卡托：pg._bbox 是按原始 WGS84 环算的，
   拿它跟当前底图坐标（高德下是 GCJ-02 墨卡托）比之前，要先把比较点换算回 WGS84，
   否则高德下包围盒预筛会把多边形东/北边缘 200 多米宽的一条误杀（点不出弹窗）；
   天地图下恒等。 */
function frameMercToWgs(mx, my) {
  if (STATE.crsMode === 1) {
    var ll = mercToWgs(mx, my);
    return [lonToMercX(ll[0]), latToMercY(ll[1])];
  }
  return [mx, my];
}
/* WGS84 墨卡托 -> 当前底图坐标系墨卡托：_bbox 中心要在当前底图上定位/显示时用 */
function wgsMercToFrame(mx, my) {
  if (STATE.crsMode === 1 && typeof wgs84ToGcj02 === 'function') {
    var ll = mercToLonLat(mx, my);
    var g = wgs84ToGcj02(ll[0], ll[1]);
    return [lonToMercX(g[0]), latToMercY(g[1])];
  }
  return [mx, my];
}
/* 墨卡托包围盒换算：四角换算后取 min/max，取并集不漏 */
function wgsBboxOf(bb) {
  if (!bb || STATE.crsMode !== 1) return bb;
  var xs = [], ys = [], i, f;
  var cs = [[bb[0], bb[1]], [bb[0], bb[3]], [bb[2], bb[1]], [bb[2], bb[3]]];
  for (i = 0; i < 4; i++) { f = frameMercToWgs(cs[i][0], cs[i][1]); xs.push(f[0]); ys.push(f[1]); }
  return [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)];
}
function frameBboxOf(bb) {
  if (!bb || STATE.crsMode !== 1) return bb;
  var xs = [], ys = [], i, f;
  var cs = [[bb[0], bb[1]], [bb[0], bb[3]], [bb[2], bb[1]], [bb[2], bb[3]]];
  for (i = 0; i < 4; i++) { f = wgsMercToFrame(cs[i][0], cs[i][1]); xs.push(f[0]); ys.push(f[1]); }
  return [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)];
}

function groundDist(a, b) {
  var p1 = a[1] * Math.PI / 180, p2 = b[1] * Math.PI / 180;
  var dp = p2 - p1, dl = (b[0] - a[0]) * Math.PI / 180;
  var x = Math.sin(dp / 2), z = Math.sin(dl / 2);
  var s = x * x + Math.cos(p1) * Math.cos(p2) * z * z;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(s)));
}

/* 真方位角：正北为 0°，顺时针 0~360 */
function bearing(a, b) {
  var p1 = a[1] * Math.PI / 180, p2 = b[1] * Math.PI / 180;
  var dl = (b[0] - a[0]) * Math.PI / 180;
  var y = Math.sin(dl) * Math.cos(p2);
  var x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

/* 夹角：以 b 为顶点，a-b-c 的夹角（0~180°） */
function angleAt(a, b, c) {
  var k = Math.cos(b[1] * Math.PI / 180);
  var v1 = [(a[0] - b[0]) * k, a[1] - b[1]];
  var v2 = [(c[0] - b[0]) * k, c[1] - b[1]];
  var m1 = Math.hypot(v1[0], v1[1]), m2 = Math.hypot(v2[0], v2[1]);
  if (!m1 || !m2) return 0;
  var cs = (v1[0] * v2[0] + v1[1] * v2[1]) / (m1 * m2);
  return Math.acos(Math.max(-1, Math.min(1, cs))) * 180 / Math.PI;
}

/* 多边形面积：以平均纬度做局部等距近似 */
function polyArea(p) {
  var n = p.length;
  if (n < 3) return 0;
  var lat0 = 0, i;
  for (i = 0; i < n; i++) lat0 += p[i][1];
  lat0 /= n;
  var kx = Math.cos(lat0 * Math.PI / 180) * DEG2MERC;
  var s = 0;
  for (i = 0; i < n; i++) {
    var a = p[i], b = p[(i + 1) % n];
    s += (a[0] * kx) * (b[1] * DEG2GROUND_M) - (b[0] * kx) * (a[1] * DEG2GROUND_M);
  }
  return Math.abs(s) / 2;
}
function polyPerim(p) {
  var s = 0;
  for (var i = 1; i < p.length; i++) s += groundDist(p[i - 1], p[i]);
  if (p.length > 2) s += groundDist(p[p.length - 1], p[0]);
  return s;
}

function fmtLen(m) {
  /* #27：999.95 m 起进 km 分支（999.95 m 按 toFixed(3) 本来就显示 "1.000 km"，别再显示 "1000.0 m"） */
  if (m >= 999.95) return (m / 1000).toFixed(3) + ' km';
  return m.toFixed(1) + ' m';
}
function fmtArea(m2) {
  /* 面积双显：公顷在前、亩在括号里（1 公顷 = 1e4 m²，1 亩 = 2000/3 m²） */
  var ha = m2 / 1e4, mu = m2 * 0.0015;
  var hs = ha >= 10000 ? (ha / 10000).toFixed(2) + '万公顷' : (ha >= 0.01 ? ha.toFixed(2) : ha.toFixed(4)) + '公顷';
  var ms = mu >= 10000 ? (mu / 10000).toFixed(2) + '万亩' : (mu >= 0.01 ? mu.toFixed(2) : mu.toFixed(4)) + '亩';
  return hs + '(' + ms + ')';
}
function fmtAz(d) { return d.toFixed(1) + '°'; }
function compass(d) {
  var names = ['北', '东北偏北', '东北', '东北偏东', '东', '东南偏东', '东南', '东南偏南',
    '南', '西南偏南', '西南', '西南偏西', '西', '西北偏西', '西北', '西北偏北'];
  return names[Math.round(d / 22.5) % 16];
}

function mercAtEvent(e) {
  var r = map.getViewport().getBoundingClientRect();
  return map.getCoordinateFromPixel([e.clientX - r.left, e.clientY - r.top]);
}
function pixelAtEvent(e) {
  var r = map.getViewport().getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}
function normalizeBox(b) {
  if (b[2] < b[0]) { var s = b[0]; b[0] = b[2]; b[2] = s; }
  if (b[3] < b[1]) { var t = b[1]; b[1] = b[3]; b[3] = t; }
}

/* 多边形栅格化（扫描线填充）：顶点可能很多，逐点射线法太慢，
   先烧成掩膜，判定就是 O(1)。总格数封顶，保证大范围也不炸内存。 */
function makeMaskTest(pts) {
  var n = pts.length, i;
  if (n < 3) return null;
  var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (i = 0; i < n; i++) {
    if (pts[i][0] < minX) minX = pts[i][0];
    if (pts[i][0] > maxX) maxX = pts[i][0];
    if (pts[i][1] < minY) minY = pts[i][1];
    if (pts[i][1] > maxY) maxY = pts[i][1];
  }
  var w = maxX - minX, h = maxY - minY;
  if (!(w > 0) || !(h > 0)) return null;

  var MAXC = 8000000;
  var cell = Math.max(Math.sqrt((w * h) / MAXC), 1e-6);
  var cols = Math.max(1, Math.ceil(w / cell)), rows = Math.max(1, Math.ceil(h / cell));
  var mask = new Uint8Array(cols * rows);
  var xs = new Float64Array(n);
  var tmp = [];
  var j;
  for (var r = 0; r < rows; r++) {
    var y = minY + (r + 0.5) * cell, m = 0;
    for (i = 0, j = n - 1; i < n; j = i++) {
      var yi = pts[i][1], yj = pts[j][1];
      if ((yi > y) !== (yj > y)) {
        xs[m++] = pts[i][0] + (y - yi) * (pts[j][0] - pts[i][0]) / (yj - yi);
      }
    }
    if (m < 2) continue;
    tmp.length = 0;
    for (i = 0; i < m; i++) tmp.push(xs[i]);
    tmp.sort(function (a, b) { return a - b; });
    for (i = 0; i + 1 < m; i += 2) {
      var c0 = Math.max(0, Math.floor((tmp[i] - minX) / cell));
      var c1 = Math.min(cols - 1, Math.floor((tmp[i + 1] - minX) / cell));
      var base = r * cols;
      for (var c = c0; c <= c1; c++) mask[base + c] = 1;
    }
  }
  return function (x, y) {
    if (x < minX || x > maxX || y < minY || y > maxY) return false;
    var c = ((x - minX) / cell) | 0, rr = ((y - minY) / cell) | 0;
    if (c < 0 || rr < 0 || c >= cols || rr >= rows) return false;
    return mask[rr * cols + c] !== 0;
  };
}

/* 选区判定：矩形 / 多边形 / 圆 */
function makeSelTest(sel) {
  if (!sel) return null;
  if (sel.type === 'rect') {
    var b = sel.b;
    return function (x, y) { return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]; };
  }
  if (sel.type === 'circle') {
    var cx = sel.c[0], cy = sel.c[1], r2 = sel.r * sel.r;
    return function (x, y) { var dx = x - cx, dy = y - cy; return dx * dx + dy * dy <= r2; };
  }
  if (sel.rings && sel.rings.length) {
    var ringsM = sel.rings;
    /* 包围盒预筛：全量扫描时盒外的点不进环判定（结果不变，省掉逐点扫环；#4 改全量扫描后必备） */
    var _bx0 = Infinity, _by0 = Infinity, _bx1 = -Infinity, _by1 = -Infinity;
    for (var _ri = 0; _ri < ringsM.length; _ri++) {
      var _rp = ringsM[_ri];
      for (var _pi = 0; _pi < _rp.length; _pi++) {
        var _px = _rp[_pi][0], _py = _rp[_pi][1];
        if (_px < _bx0) _bx0 = _px; if (_px > _bx1) _bx1 = _px;
        if (_py < _by0) _by0 = _py; if (_py > _by1) _by1 = _py;
      }
    }
    return function (x, y) {
      if (x < _bx0 || x > _bx1 || y < _by0 || y > _by1) return false;
      var ins = false;
      for (var ri = 0; ri < ringsM.length; ri++) {
        var pts = ringsM[ri];
        for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          var xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
          if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) ins = !ins;
        }
      }
      return ins;
    };
  }
  return makeMaskTest(sel.pts);
}

function currentSel() {
  if (STATE.selCircle) return { type: 'circle', c: STATE.selCircle.c, r: STATE.selCircle.r };
  if (STATE.polyDone && STATE.polyPts.length >= 3) {
    /* 场景选区拖动/缩放时用包围盒（快），停下后用多边形（准） */
    if (STATE.sceneSel && STATE._dragging) {
      var _bx0 = Infinity, _by0 = Infinity, _bx1 = -Infinity, _by1 = -Infinity;
      for (var _bi = 0; _bi < STATE.polyPts.length; _bi++) {
        var _bp = STATE.polyPts[_bi];
        if (_bp[0] < _bx0) _bx0 = _bp[0];
        if (_bp[0] > _bx1) _bx1 = _bp[0];
        if (_bp[1] < _by0) _by0 = _bp[1];
        if (_bp[1] > _by1) _by1 = _bp[1];
      }
      return { type: 'rect', b: [_bx0, _by0, _bx1, _by1] };
    }
    return { type: 'poly', pts: STATE.polyPts.map(function (p) { return [p[0], p[1]]; }), rings: STATE.sceneSel ? (STATE.polyRings || null) : null };   /* 1229a：rings 只属于场景选区，手动多边形/手绘绝不借用残留的场景环 */
  }
  if (STATE.selBox) return { type: 'rect', b: STATE.selBox.slice() };
  return null;
}
/* 1229f C9：绘制用选区——矩形/圆形拖拽中也算选区，栅格实时压暗到拖拽范围；
   统计/导出仍只认 currentSel()（松开确认后才算），拖拽中间态不污染统计 */
function currentSelDraw() {
  if (STATE.selCircleDrag && STATE.selCircleDrag.r > 0) {
    return { type: 'circle', c: STATE.selCircleDrag.c, r: STATE.selCircleDrag.r };
  }
  if (STATE.selDrag) {
    var _db = STATE.selDrag;
    var _nb = [Math.min(_db[0], _db[2]), Math.min(_db[1], _db[3]),
               Math.max(_db[0], _db[2]), Math.max(_db[1], _db[3])];
    if (_nb[2] > _nb[0] && _nb[3] > _nb[1]) return { type: 'rect', b: _nb };
  }
  return currentSel();
}
/* 统计用的完整选区（场景用多边形） */
function currentSelFull() {
  if (STATE.sceneSel && STATE.polyDone && STATE.polyPts.length >= 3) {
    return { type: 'poly', pts: STATE.polyPts.map(function (p) { return [p[0], p[1]]; }), rings: STATE.polyRings || null };
  }
  return currentSel();
}

/* 切底图时坐标系变了：把选区几何按 WGS84 重新换算到新底图上（与 1106o 的图钉同法）。
   场景选区以边界多边形本身为准（vRingsOf 按新坐标系重建，不逐点换算）；
   矩形/圆形/手绘多边形按存的墨卡托坐标逐点经 WGS84 换算；
   圆形半径按地面米守恒（面板显示的地面半径 = r×cos 纬度）。
   统计不由这里重算——reprojectAll 末尾的 applySelection 会在图层重投影完后重算。
   只换算已确认的选区；拖拽中的 selDrag/selCircleDrag、橡皮筋 polyCursor 是瞬时状态，
   下次鼠标移动即更新，不动。 */
function reprojectSelections(oldGcj) {
  var newGcj = (STATE.crsMode === 1);
  if (oldGcj === newGcj) return;
  function toNew(lon, lat) {   /* WGS84 -> 当前底图坐标系的墨卡托 */
    var g = (newGcj && typeof wgs84ToGcj02 === 'function') ? wgs84ToGcj02(lon, lat) : [lon, lat];
    return [lonToMercX(g[0]), latToMercY(g[1])];
  }
  function fromOld(mx, my) {   /* 旧墨卡托 -> WGS84 */
    var ll = mercToLonLat(mx, my);
    if (oldGcj && typeof gcj02ToWgs84 === 'function') ll = gcj02ToWgs84(ll[0], ll[1]);
    return ll;
  }
  function reprojectPt(p) {
    var ll = fromOld(p[0], p[1]);
    return toNew(ll[0], ll[1]);
  }
  /* 场景选区：以边界多边形为准重建（不逐点换算） */
  var sceneRebuilt = false;
  if (STATE.polyRings && STATE.hlPoly && STATE.hlPoly.pg && typeof vRingsOf === 'function') {
    try {
      var rings = vRingsOf(STATE.hlPoly.pg);
      if (rings && rings.length && rings[0].length >= 3) {
        STATE.polyRings = rings;
        STATE.polyPts = rings[0];
        sceneRebuilt = true;
      }
    } catch (e) {}
  }
  if (!sceneRebuilt) {
    /* 手绘多边形（进行中或已完成）：逐点换算，建新数组、不动原数组 */
    if (STATE.polyPts && STATE.polyPts.length) {
      STATE.polyPts = STATE.polyPts.map(function (p) { return reprojectPt(p); });
    }
    if (STATE.polyRings && STATE.polyRings.length) {
      STATE.polyRings = STATE.polyRings.map(function (ring) {
        return ring.map(function (p) { return reprojectPt(p); });
      });
    }
  }
  /* 矩形：两角换算后重取 min/max */
  if (STATE.selBox) {
    var b0 = reprojectPt([STATE.selBox[0], STATE.selBox[1]]);
    var b1 = reprojectPt([STATE.selBox[2], STATE.selBox[3]]);
    STATE.selBox = [Math.min(b0[0], b1[0]), Math.min(b0[1], b1[1]),
                    Math.max(b0[0], b1[0]), Math.max(b0[1], b1[1])];
  }
  /* 圆形：圆心换算，半径按地面米守恒 */
  if (STATE.selCircle) {
    var oc = STATE.selCircle.c;
    var cosOld = Math.cos(mercToLonLat(oc[0], oc[1])[1] * Math.PI / 180);
    var nc = reprojectPt(oc);
    var cosNew = Math.cos(mercToLonLat(nc[0], nc[1])[1] * Math.PI / 180);
    if (!(cosOld > 0.05)) cosOld = 0.05;
    if (!(cosNew > 0.05)) cosNew = 0.05;
    STATE.selCircle = { c: nc, r: STATE.selCircle.r * cosOld / cosNew };
  }
  if (typeof scheduleDraw === 'function') scheduleDraw();
}

/* 切底图时坐标系变了：测量工具的点也按 WGS84 重新换算到新底图上。
   长度/面积/方位角/夹角都是面板每次按点现算的（measureHtml），点换算过去后读数不变；
   瞬时的 measCursor 下次鼠标移动即更新，不动。 */
function reprojectMeasurements(oldGcj) {
  var newGcj = (STATE.crsMode === 1);
  if (oldGcj === newGcj) return;
  if (!STATE.measPts || !STATE.measPts.length) return;
  function toNew(lon, lat) {   /* WGS84 -> 当前底图坐标系的墨卡托 */
    var g = (newGcj && typeof wgs84ToGcj02 === 'function') ? wgs84ToGcj02(lon, lat) : [lon, lat];
    return [lonToMercX(g[0]), latToMercY(g[1])];
  }
  STATE.measPts = STATE.measPts.map(function (p) {
    var ll = mercToLonLat(p[0], p[1]);
    if (oldGcj && typeof gcj02ToWgs84 === 'function') ll = gcj02ToWgs84(ll[0], ll[1]);
    return toNew(ll[0], ll[1]);
  });
  if (typeof scheduleDraw === 'function') scheduleDraw();
  if (typeof updateToolPanel === 'function') updateToolPanel();
}

/* 1229a：选区状态只有一个主人。手动框选/场景选区切换时清掉其它类型的残留，
   否则 currentSel 的优先级（圆>多边形>矩形）或残留 polyRings 会让新框选仍按旧选区
   判定——统计窗口出来了，框内栅格点却被判在选区外不画。keep 为要保留的类型。 */
function clearSelState(keep) {
  if (keep !== 'rect') STATE.selBox = null;
  if (keep !== 'circle') STATE.selCircle = null;
  if (keep !== 'poly') { STATE.polyPts = []; STATE.polyDone = false; }
  STATE.polyRings = null;
  STATE.sceneSel = false;
  STATE.sceneName = null;
  STATE.hlPoly = null;
  if (typeof ST !== 'undefined') ST.selScene = -1;
}

/* 切换子工具。同组内换子工具要清掉上一项的绘制状态 */
function setTool(id) {
  var prev = STATE.tool;
  var g = toolGroup(id);
  if (prev === id) id = '';                       /* 再点一次取消 */
  /* #13：任何工具切换都清掉未完成/进行中的量测与选区（原来只在同组切换时清，
     跨组切走再切回，旧量测点还在、会续上旧点）；从空闲态新开工具不触发，
     已完成的结果（量测/选区）留在图上 */
  if (prev && prev !== id) {
    STATE.measPts = []; STATE.measCursor = null; STATE.measDone = false;
    STATE.selDrag = null; STATE.selStats = null; STATE.polyCursor = null;
    STATE.selCircleDrag = null;
    clearSelState();   /* 1229a：含 polyRings/场景标记，不留孤儿选区 */
    STATE.measKind = ''; STATE.lastResult = '';
  }
  STATE.tool = id;
  if (toolGroup(id) !== 'coord') STATE.coordPick = null;   /* 换组即清掉拾取标记 */
  if (toolGroup(id) !== 'measure') { STATE.measCursor = null; }
  if (toolGroup(id) !== 'select') { STATE.selDrag = null; STATE.selCircleDrag = null; }

  var wrap = document.getElementById('mapwrap');
  if (wrap) wrap.classList.toggle('toolmode', !!id);
  syncToolUI();
  updateToolPanel();
  scheduleDraw();
}

function clearTool() {
  STATE.tool = '';
  STATE.measPts = []; STATE.measCursor = null; STATE.measDone = false; STATE.measKind = '';
  STATE.selDrag = null; STATE.selStats = null; STATE.polyCursor = null;
  STATE.selCircleDrag = null;
  clearSelState();   /* 1229a：含 polyRings/场景标记 */
  STATE.coordPick = null;
  STATE.lastResult = '';
  var wrap = document.getElementById('mapwrap');
  if (wrap) wrap.classList.remove('toolmode');
  syncToolUI();
  updateToolPanel();
  scheduleDraw();
}

/* 完成即退出工具：结果留在图上，地图立刻可拖动 */
function exitTool() {
  STATE.tool = '';
  STATE.measCursor = null;
  STATE.polyCursor = null;
  STATE.selDrag = null;
  STATE.selCircleDrag = null;
  var wrap = document.getElementById('mapwrap');
  if (wrap) wrap.classList.remove('toolmode');
  syncToolUI();
  updateToolPanel();
  scheduleDraw();
}

function syncToolUI() {
  var cur = STATE.tool;
  document.getElementById('btnMeasure').classList.toggle('on', toolGroup(cur) === 'measure');
  document.getElementById('btnSelect').classList.toggle('on', toolGroup(cur) === 'select');
  var bc = document.getElementById('btnCoord');
  if (bc) bc.classList.toggle('on', cur === 'coord');
  document.getElementById('flyMeasure').classList.remove('open');
  Array.prototype.forEach.call(document.querySelectorAll('#flyMeasure button'), function (b) {
    b.classList.toggle('on', b.getAttribute('data-tool') === cur);
  });
  Array.prototype.forEach.call(document.querySelectorAll('#flySelect button'), function (b) {
    b.classList.toggle('on', b.getAttribute('data-tool') === cur);
  });
}

/* 双击会先产生两次单击，末尾会多出重合顶点，去掉 */
function dedupeTail(P) {
  var tol = 6 * (map ? map.getView().getResolution() : 1);
  while (P.length > 2) {
    var a = P[P.length - 1], b = P[P.length - 2];
    if (Math.abs(a[0] - b[0]) < tol && Math.abs(a[1] - b[1]) < tol) P.pop();
    else break;
  }
}

function finishMulti() {
  var P = STATE.measPts;
  if (STATE.measDone || P.length < 2) return;
  dedupeTail(P);
  STATE.measDone = true;
  STATE.lastResult = 'measure';
  exitTool();
}
function finishPoly() {
  var P = STATE.polyPts;
  if (STATE.polyDone || P.length < 3) return;
  dedupeTail(P);
  if (P.length < 3) return;
  clearSelState('poly');   /* 1229a：手动多边形接管，清旧圆/矩形/场景环 */
  STATE.polyDone = true;
  STATE.polyCursor = null;
  STATE.lastResult = 'select';
  applySelection();
  exitTool();
}

/* 选区统计：遍历各栅格图层的生效点数（与画面所见一致） */
/* #26：选区在 WGS84 下的指纹（坐标四舍五入到 1e-6 度≈0.1 米，盖住 GCJ 往返约 0.4 毫米的抖动） */
function selWgsKey(sel) {
  if (!sel) return '';
  function r6(v) { return Math.round(v * 1e6) / 1e6; }
  if (sel.type === 'rect' && sel.b) {
    var a = mercToWgs(sel.b[0], sel.b[1]), c2 = mercToWgs(sel.b[2], sel.b[3]);
    return 'r|' + r6(a[0]) + ',' + r6(a[1]) + ',' + r6(c2[0]) + ',' + r6(c2[1]);
  }
  if (sel.type === 'circle' && sel.c) {
    var cc = mercToWgs(sel.c[0], sel.c[1]);
    return 'c|' + r6(cc[0]) + ',' + r6(cc[1]) + '|' + Math.round(sel.r * Math.cos(cc[1] * Math.PI / 180));
  }
  if (sel.type === 'poly' && sel.pts) {
    var parts = ['p'];
    /* 1229f C6：多环场景指纹纳入全部环，只算第一环会让面积缓存串到别的部件组合 */
    var _ringsK = (sel.rings && sel.rings.length) ? sel.rings : [sel.pts];
    for (var _rk = 0; _rk < _ringsK.length; _rk++) {
      parts.push('ring' + _rk);
      for (var i = 0; i < _ringsK[_rk].length; i++) {
        var p = mercToWgs(_ringsK[_rk][i][0], _ringsK[_rk][i][1]);
        parts.push(r6(p[0]) + ',' + r6(p[1]));
      }
    }
    return parts.join('|');
  }
  return sel.type || '';
}

function applySelection() {
  var sel = currentSel();
  var test = makeSelTest(sel);
  if (!test) { STATE.selStats = null; updateToolPanel(); return; }
  var counts = [0, 0, 0, 0, 0, 0, 0], total = 0, bandTotal = 0, rsum = 0, rn = 0, ssum = 0, sn = 0;
  /* 均值加权口径（与场景统计 stCompute 一致）：有 MRCnt 列则按采样数加权，否则退回栅格算术平均 */
  var rsumW = 0, rw = 0, ssumW = 0, sw = 0;
  var poor = 0;   /* 质差栅格数：5G 栅格105覆盖率<80% 或平均SINR<-3；4G 栅格110覆盖率<80% */
  var mrcnt = 0, mrpass = 0, weakRat = null;   /* 弱覆盖：达标采样数 / 总采样数 */
  var mrByRat = { '4G': [0, 0], '5G': [0, 0] };   /* 按制式分开：门限不同不能混算 */
  var selMode = 'rsrp', selModeSet = false;   /* 档位分布按第一个可见栅格图层的着色模式显示；其它模式的层不混进 counts */
  var selKey = selWgsKey(sel);   /* #26：选区面积缓存的键（WGS84 指纹，切底图不变） */
  for (var li = 0; li < layers.length; li++) {
    var L = layers[li];
    if (!L.visible || !L.ok || L.kind !== 'grid' || !L.mx || !L.my) continue;
    /* #4/#5/#6：不再只遍历有档位的桶——总数按"任一有效指标值"（gridRowHas，
       与 stCompute 的 _has 同口径）计，与着色模式无关；档位分布仍按当前模式分档；
       图例档位过滤生效时只计选中档内的行（无档位行不计入） */
    var mode = L.bandMode || gridModeOf(L);
    if (!selModeSet) { selMode = mode; selModeSet = true; }
    var _sameMode = (mode === selMode);   /* 档位号只在同模式内可比：RSRP 6 档 / SINR 7 档 / 覆盖率 5 档 */
    var rsrp = L.ds.num[L.rsrpCol];
    var sinr = L.ds.num[L.sinrCol];
    /* 弱覆盖门限分制式：5G 用 cnt105，4G 用 cnt110 */
    var cntAll = L.ds.num[L.cntCol];
    var cntThr = L.ds.num[(L.rat === '5G' ? L.cnt105Col : L.cnt110Col)];
    /* 地市/筛选与建桶同口径（rebuildBuckets）：桶已含这两层过滤，全量扫描要自己补上 */
    var cityOk = (L.citySel !== '*' && L.cityIdx);
    var cityWant = cityOk ? parseInt(L.citySel, 10) : -1;
    var hasFilter = rowFilterOn(L);
    var bfOn = !!(STATE.bandFilter && STATE.bandFilter.size && (!STATE.bandFilterMode || mode === STATE.bandFilterMode));   /* 1229b B3 */
    var n = L.ds.n;
    for (var i = 0; i < n; i++) {
      var x = L.mx[i], y = L.my[i];
      if (!isFinite(x) || !isFinite(y)) continue;
      if (cityOk && L.cityIdx[i] !== cityWant) continue;
      if (hasFilter && !matchConds(L, i)) continue;
      if (!test(x, y)) continue;
      var b = _sameMode ? gridRowBand(L, i, mode) : -1;
      if (bfOn && _sameMode) { if (b < 0 || !STATE.bandFilter.has(b)) continue; }
      else if (!gridRowHas(L, i)) continue;
      if (b >= 0 && b < counts.length) counts[b]++;
      /* 1229b C12：档位分布分母只算同模式层计入的行——不同模式层进 total
         但不进 counts，拿 total 做分母百分比加不满 100% */
      if (_sameMode) bandTotal++;
      total++;
      if (rsrp) {
        var r = rsrp[i];
        if (isFinite(r)) {
          if (cntAll) {
            var _rw2 = cntAll[i];
            if (isFinite(_rw2) && _rw2 > 0) { rsumW += r * _rw2; rw += _rw2; }
          } else { rsum += r; rn++; }
        }
      }
      if (sinr) {
        var s = sinr[i];
        if (isFinite(s)) {
          if (cntAll) {
            var _sw3 = cntAll[i];
            if (isFinite(_sw3) && _sw3 > 0) { ssumW += s * _sw3; sw += _sw3; }
          } else { ssum += s; sn++; }
        }
      }
      if (cntAll && cntThr) {
        var a = cntAll[i], t = cntThr[i];
        if (isFinite(a) && isFinite(t)) { mrcnt += a; mrpass += t; var _rb = mrByRat[L.rat === '5G' ? '5G' : '4G']; _rb[0] += a; _rb[1] += t; }
      }
      var _poor = false;
      if (cntAll && cntThr) {
        var _pa = cntAll[i], _pt = cntThr[i];
        if (isFinite(_pa) && isFinite(_pt) && _pa > 0 && _pt / _pa < 0.8) _poor = true;
      }
      if (!_poor && L.rat === '5G' && sinr) {
        var _ps = sinr[i];
        if (isFinite(_ps) && _ps < -3) _poor = true;
      }
      if (_poor) poor++;
    }
  }
  if (mrcnt > 0) weakRat = { pass: mrpass, total: mrcnt, ratio: mrpass / mrcnt };
  var weakByRat = null;
  if (mrByRat['4G'][0] > 0 || mrByRat['5G'][0] > 0) {
    weakByRat = {};
    if (mrByRat['4G'][0] > 0) weakByRat['4G'] = { pass: mrByRat['4G'][1], total: mrByRat['4G'][0], ratio: mrByRat['4G'][1] / mrByRat['4G'][0] };
    if (mrByRat['5G'][0] > 0) weakByRat['5G'] = { pass: mrByRat['5G'][1], total: mrByRat['5G'][0], ratio: mrByRat['5G'][1] / mrByRat['5G'][0] };
  }
  /* 记录制式（用于弱覆盖门限的标签显示） */
  var selRat = null;
  for (var li2 = 0; li2 < layers.length; li2++) {
    var L2 = layers[li2];
    if (L2.visible && L2.ok && L2.kind === 'grid' && L2.rat) { selRat = L2.rat; break; }
  }
  /* #26：面积/周长按 WGS84 指纹缓存——切底图时选区几何经 GCJ 往返换算会抖约 0.4 毫米，
     同一选区每次重算会让面板面积 89.26公顷(1338.90亩)↔89.24公顷(1338.60亩)闪烁；指纹相同复用上次的值，新选区才重算 */
  var _area = null;
  if (STATE._selArea && STATE._selArea.key === selKey) {
    _area = STATE._selArea.val;
  } else {
    _area = {};
    if (sel.type === 'rect' && sel.b) {
      var _midY = (sel.b[1] + sel.b[3]) / 2, _midX = (sel.b[0] + sel.b[2]) / 2;
      _area.rectWH = [
        groundDist(mercToWgs(sel.b[0], _midY), mercToWgs(sel.b[2], _midY)),
        groundDist(mercToWgs(_midX, sel.b[1]), mercToWgs(_midX, sel.b[3]))
      ];
    } else if (sel.type === 'poly' && sel.pts) {
      if (sel.rings && sel.rings.length > 1) {
        /* 1229f C6：多部件/带洞场景面积周长顶点数按全部环算（洞扣减与导出 stPolyAreaKm2 同口径） */
        _area.polyAreaM2 = stPolyAreaKm2(sel.rings) * 1e6;
        _area.polyPerimM = 0;
        _area.polyVerts = 0;
        sel.rings.forEach(function (ring) {
          _area.polyVerts += ring.length;
          _area.polyPerimM += polyPerim(ring.map(function (p) { return mercToWgs(p[0], p[1]); }));
        });
      } else {
        var _ll = sel.pts.map(function (p) { return mercToWgs(p[0], p[1]); });
        _area.polyAreaM2 = polyArea(_ll);
        _area.polyPerimM = polyPerim(_ll);
        _area.polyVerts = sel.pts.length;
      }
    }
    STATE._selArea = { key: selKey, val: _area };
  }
  STATE.lastResult = 'select';
  STATE.selStats = {
    counts: counts, total: total, bandTotal: bandTotal, poor: poor, bandMode: selMode,
    rsrpMean: rw > 0 ? rsumW / rw : (rn ? rsum / rn : null),
    sinrMean: sw > 0 ? ssumW / sw : (sn ? ssum / sn : null),
    meanWeighted: rw > 0 || sw > 0,
    /* 采样点口径：总数 = Σ MRCnt，弱覆盖 = 总数 − 达标数（MRCnt_105/110） */
    sampTotal: mrcnt > 0 ? mrcnt : null,
    sampWeak: mrcnt > 0 ? Math.max(0, mrcnt - mrpass) : null,
    weak: weakRat,
    weakByRat: weakByRat,
    rat: selRat,
    kind: sel.type,
    box: sel.type === 'rect' ? sel.b.slice() : null,
    poly: sel.type === 'poly' ? sel.pts : null,
    circle: sel.type === 'circle' ? { c: sel.c.slice(), r: sel.r } : null,
    rectWH: _area.rectWH || null,   /* #26：缓存的矩形宽/高（地面米），面板复用不重算 */
    polyAreaM2: (_area.polyAreaM2 != null ? _area.polyAreaM2 : null),
    polyPerimM: (_area.polyPerimM != null ? _area.polyPerimM : null),
    polyVerts: (_area.polyVerts != null ? _area.polyVerts : null)   /* 1229f C6 */
  };
  updateToolPanel();
  scheduleDraw();
}


function measureHtml() {
  var t = STATE.measKind || STATE.tool, P = STATE.measPts || [];
  var need = TOOLS[t] && TOOLS[t].clicks;
  if (!P.length) {
    var tip = need === 2 ? '依次点击 2 个点，得到两点间的方位角与距离。'
      : need === 3 ? '依次点击 3 个点，第 2 个点为顶点，得到两点夹角。'
        : '在地图上点击添加顶点。双击或右键结束，Esc 取消。';
    return '<div class="k">' + tip + '</div>';
  }
  var ll = P.map(function (p) { return mercToWgs(p[0], p[1]); });
  var h = '';

  if (t === 'azimuth') {
    if (ll.length < 2) return '<div class="k">已取 1 个点，再点起点方向上的另一点。</div>';
    h += '<table>';
    h += '<tr><td class="k">方位角</td><td class="num hl">' + fmtAz(bearing(ll[0], ll[1])) + '</td></tr>';
    h += '<tr><td class="k">方向</td><td class="num">' + compass(bearing(ll[0], ll[1])) + '</td></tr>';
    h += '<tr><td class="k">距离</td><td class="num">' + fmtLen(groundDist(ll[0], ll[1])) + '</td></tr>';
    h += '</table>';
    return h;
  }

  if (t === 'angle') {
    if (ll.length < 3) return '<div class="k">已取 ' + ll.length + ' 个点，还需要 ' + (3 - ll.length) + ' 个。</div>';
    var ang = angleAt(ll[0], ll[1], ll[2]);
    h += '<table>';
    h += '<tr><td class="k">夹角</td><td class="num hl">' + ang.toFixed(2) + '°</td></tr>';
    h += '<tr><td class="k">补角</td><td class="num">' + (360 - ang).toFixed(2) + '°</td></tr>';
    h += '<tr><td class="k">边长 A-B</td><td class="num">' + fmtLen(groundDist(ll[0], ll[1])) + '</td></tr>';
    h += '<tr><td class="k">边长 B-C</td><td class="num">' + fmtLen(groundDist(ll[1], ll[2])) + '</td></tr>';
    h += '</table>';
    return h;
  }

  /* 测量线 / 测量面积 */
  var segs = [], total = 0, i;
  for (i = 1; i < ll.length; i++) { var d = groundDist(ll[i - 1], ll[i]); segs.push(d); total += d; }
  h += '<table>';
  for (i = 0; i < segs.length; i++) {
    h += '<tr><td class="k">第 ' + (i + 1) + ' 段</td><td class="num">' + fmtLen(segs[i]) + '</td></tr>';
  }
  if (segs.length) {
    h += '<tr><td class="k">总长度</td><td class="num' + (t === 'area' ? '' : ' hl') + '">' + fmtLen(total) + '</td></tr>';
  }
  if (t === 'area') {
    if (ll.length >= 3) {
      h += '<tr><td class="k">面积</td><td class="num hl">' + fmtArea(polyArea(ll)) + '</td></tr>';
      h += '<tr><td class="k">周长</td><td class="num">' + fmtLen(polyPerim(ll)) + '</td></tr>';
    } else {
      h += '<tr><td class="k">面积</td><td class="num">至少 3 个顶点</td></tr>';
    }
  } else if (ll.length >= 3) {
    h += '<tr><td class="k">闭合面积</td><td class="num">' + fmtArea(polyArea(ll)) + '</td></tr>';
  }
  h += '</table>';
  h += '<div class="k" style="margin-top:6px">' + ll.length + ' 个顶点' +
    /* 只在"测量进行中"提示。完成后工具已自动退出、再点击地图不会继续，
       原来的"再点一下开始新的测量"是错的，会误导 */
    ((toolGroup(STATE.tool) === 'measure' && !STATE.measDone) ? '（进行中）' : '') + '</div>';
  return h;
}

/* 弱覆盖标签：按制式给出门限与达标采样占比 */
function weakLabel(w, rat) {
  var thr = (rat === '5G') ? -105 : -110;
  return {
    name: '覆盖率 ≥' + thr + ' dBm',
    /* #23：面板覆盖率与导出同口径，保留 2 位小数（报告类数字保留 2 位） */
    ratio: (w.ratio * 100).toFixed(2) + '%',
    /* 采样明细放悬停提示，不占面板空间 */
    tip: w.pass.toLocaleString() + ' / ' + w.total.toLocaleString() + ' 采样达标'
  };
}

function statTableHtml() {
  var s = STATE.selStats;
  if (!s) return '';
  /* 圆形选区：面板里可输精确半径（圆心不动），只对已确认的圆形选区显示 */
  var _circEd = '';
  if (s.kind === 'circle' && s.circle && STATE.selCircle && !STATE.selCircleDrag) {
    var _clat = mercToLonLat(STATE.selCircle.c[0], STATE.selCircle.c[1])[1];
    var _ccos = Math.cos(_clat * Math.PI / 180);
    if (!(_ccos > 0.05)) _ccos = 0.05;
    _circEd = '<div class="num-row"><span>半径</span>' +
      '<input type="number" id="circR" value="' + Math.round(STATE.selCircle.r * _ccos) + '" min="1" max="100000" step="50">' +
      '<span>米</span><button id="circGo">应用</button></div>';
  }
  var h = '<table>';  if (s.kind === 'poly' && s.poly) {
    var ll = s.poly.map(function (p) { return mercToWgs(p[0], p[1]); });
    h += '<tr><td class="k">顶点数</td><td class="num">' + (s.polyVerts != null ? s.polyVerts : ll.length) + '</td></tr>';   /* 1229f C6 */
    /* #26：周长/面积用缓存值（切底图后复用、不重算） */
    var _per = (s.polyPerimM != null) ? s.polyPerimM : polyPerim(ll);
    var _ar = (s.polyAreaM2 != null) ? s.polyAreaM2 : polyArea(ll);
    h += '<tr><td class="k">周长</td><td class="num">' + fmtLen(_per) + '</td></tr>';
    h += '<tr><td class="k">面积</td><td class="num hl">' + fmtArea(_ar) + '</td></tr>';
  } else if (s.kind === 'circle' && s.circle) {
    var c = mercToWgs(s.circle.c[0], s.circle.c[1]);
    var gr = s.circle.r * Math.cos(c[1] * Math.PI / 180);
    h += '<tr><td class="k">圆心</td><td class="num">' + c[0].toFixed(5) + ', ' + c[1].toFixed(5) + '</td></tr>';
    h += '<tr><td class="k">半径</td><td class="num">' + fmtLen(gr) + '</td></tr>';
    h += '<tr><td class="k">面积</td><td class="num hl">' + fmtArea(Math.PI * gr * gr) + '</td></tr>';
  } else if (s.box) {
    var b = s.box;
    var _wh = s.rectWH || null;   /* #26：缓存的宽/高，切底图后复用、不重算 */
    var w, hgt;
    if (_wh) { w = _wh[0]; hgt = _wh[1]; }
    else {
      var midY = (b[1] + b[3]) / 2, midX = (b[0] + b[2]) / 2;
      w = groundDist(mercToWgs(b[0], midY), mercToWgs(b[2], midY));
      hgt = groundDist(mercToWgs(midX, b[1]), mercToWgs(midX, b[3]));
    }
    h += '<tr><td class="k">范围</td><td class="num">' + fmtLen(w) + ' × ' + fmtLen(hgt) + '</td></tr>';
    h += '<tr><td class="k">面积</td><td class="num">' + fmtArea(w * hgt) + '</td></tr>';
  }
  h += '<tr><td class="k">栅格点数</td><td class="num hl">' + s.total.toLocaleString() + '</td></tr>';
  h += '<tr><td class="k" title="5G：栅格105覆盖率<80% 或平均SINR<-3dB；4G：栅格110覆盖率<80%">质差栅格数</td><td class="num">' + (s.poor || 0).toLocaleString() + '</td></tr>';
  if (s.sampTotal !== null && s.sampTotal !== undefined) {
    h += '<tr><td class="k">栅格采样点数</td><td class="num">' + s.sampTotal.toLocaleString() + '</td></tr>';
    h += '<tr><td class="k" title="低于弱覆盖门限（' + (s.rat === '5G' ? 'RSRP≥-105' : 'RSRP≥-110') +
      ' dBm 不达标）的采样点">弱覆盖采样点数</td><td class="num">' + s.sampWeak.toLocaleString() + '</td></tr>';
  }
  var _mwTip = s.meanWeighted ? '按采样数(MRCnt)加权，与覆盖率同口径' : '栅格算术平均（未找到采样数列）';
  if (s.rsrpMean !== null) {
    h += '<tr><td class="k" title="' + _mwTip + '">RSRP 均值</td><td class="num">' + s.rsrpMean.toFixed(2) + ' dBm</td></tr>';
  }
  if (s.sinrMean !== null) {
    h += '<tr><td class="k" title="' + _mwTip + '">SINR 均值</td><td class="num">' + s.sinrMean.toFixed(2) + ' dB</td></tr>';
  }
  /* 1229e：多栅格层时覆盖率 4G/5G 两行独立成行（flex 两端对齐），不再撑宽主表格列；
     标签/数值/格式一字不动，单图层覆盖率单行仍在表内 */
  var _covRows = '';
  if (s.weakByRat && s.weakByRat['4G'] && s.weakByRat['5G']) {
    var wl4 = weakLabel(s.weakByRat['4G'], '4G');
    _covRows += '<div class="cov-row"><span class="k">' + wl4.name + '（4G）</span><span class="num" title="' + wl4.tip + '">' + wl4.ratio + '</span></div>';
    var wl5 = weakLabel(s.weakByRat['5G'], '5G');
    _covRows += '<div class="cov-row"><span class="k">' + wl5.name + '（5G）</span><span class="num" title="' + wl5.tip + '">' + wl5.ratio + '</span></div>';
  } else if (s.weak) {
    var wlabel = weakLabel(s.weak, s.rat);
    h += '<tr><td class="k">' + wlabel.name + '</td><td class="num" title="' +
      wlabel.tip + '">' + wlabel.ratio + '</td></tr>';
  }
  h += '</table>' + _covRows;
  if (!s.total) return h + '<div class="k" style="margin-top:6px">该区域内没有栅格点。</div>' + _circEd;
  var _modeName = s.bandMode === 'sinr' ? 'SINR' : (s.bandMode === 'cov' ? '覆盖率' : 'RSRP');
  h += '<div class="k" style="margin:7px 0 3px;font-weight:700">' + _modeName + ' 档位分布</div><table class="dist">';
  var gm = GRID_MODES[s.bandMode ? s.bandMode : 'rsrp'];
  for (var i = 0; i < gm.bands.length; i++) {
    h += '<tr><td class="sw"><i style="background:' + gm.fill[i] + '"></i></td>' +
      '<td class="band">' + gm.bands[i].label + '</td>' +
      '<td class="num">' + s.counts[i].toLocaleString() + '</td>' +
      '<td class="pct">' + (s.counts[i] * 100 / (s.bandTotal || s.total)).toFixed(2) + '%</td></tr>';
  }
  return h + '</table>' + _circEd;
}


/* 十进制度 → 度分秒 */
function fmtDMS(v, isLat) {
  var hemi = isLat ? (v >= 0 ? 'N' : 'S') : (v >= 0 ? 'E' : 'W');
  var x = Math.abs(v);
  var d = Math.floor(x);
  var mf = (x - d) * 60;
  var m = Math.floor(mf);
  /* 秒先四舍五入到 0.1，再逐级处理进位（否则会出现 29'60.0" 这种） */
  var s = Math.round((mf - m) * 60 * 10) / 10;
  if (s >= 60) { s -= 60; m += 1; }
  if (m >= 60) { m -= 60; d += 1; }
  return d + '°' + m + "'" + s.toFixed(1) + '"' + hemi;
}

/* 找光标附近最近的栅格点（用于拾取时顺带给出该处数据） */
function nearestGridPoint(merc, tolPx) {
  var tol = (tolPx || 12) * map.getView().getResolution();
  var b = [merc[0] - tol, merc[1] - tol, merc[0] + tol, merc[1] + tol];
  var best = null, bd = Infinity;
  for (var li = 0; li < layers.length; li++) {
    var L = layers[li];
    if (!L.visible || !L.ok || L.kind !== 'grid' || !L.buckets || !L.mx || !L.my) continue;   /* 缓存恢复窗口：mx/my 仍为 null */
    var rsrp = L.ds.num[L.rsrpCol];
    for (var bi = 0; bi < (L.bandCount || 6); bi++) {
      var idx = L.buckets[bi];
      for (var k = 0; k < idx.length; k++) {
        var i = idx[k];
        var x = L.mx[i], y = L.my[i];
        if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
        var d = (x - merc[0]) * (x - merc[0]) + (y - merc[1]) * (y - merc[1]);
        if (d < bd) { bd = d; best = { band: bi, i: i, L: L, rsrp: rsrp }; }
      }
    }
  }
  return best;
}

function coordHtml() {
  var cp = STATE.coordPick;
  if (!cp) {
    return '<div class="k">在地图上点击任意位置，即可读取该点的经纬度。<br>' +
      '若点击处有栅格数据，会一并给出最近的栅格值。</div>';
  }
  var h = '<table>';
  h += '<tr><td class="k">经度</td><td class="num hl">' + cp.lon.toFixed(6) + '</td></tr>';
  h += '<tr><td class="k">纬度</td><td class="num hl">' + cp.lat.toFixed(6) + '</td></tr>';
  h += '<tr><td class="k">度分秒</td><td class="num" style="font-size:11.5px">' +
    fmtDMS(cp.lon, false) + '<br>' + fmtDMS(cp.lat, true) + '</td></tr>';
  h += '</table>';
  if (cp.near) {
    var n = cp.near;
    h += '<div class="k" style="margin:7px 0 3px">该点最近的栅格</div><table>';
    /* n.band 是拾取时的档位索引，若之后切了指标档位数会变，越界就不显示档位行 */
    if (n.band < gridBands(n.L).length) {
      h += '<tr><td class="sw"><i style="background:' + gridFill(n.L)[n.band] + '"></i></td>' +
        '<td>' + gridBands(n.L)[n.band].label + '</td><td class="num">距 ' + fmtLen(n.dist) + '</td></tr>';
    } else {
      h += '<tr><td></td><td>距 ' + fmtLen(n.dist) + '</td></tr>';
    }
    if (n.band >= 0) {
      var nc = (n.lon !== undefined && n.lat !== undefined) ? [n.lon, n.lat] : mercToWgs(n.x, n.y);
      h += '<tr><td class="k">栅格中心</td><td class="num" style="font-size:11.5px">' +
        nc[0].toFixed(5) + ', ' + nc[1].toFixed(5) + '</td></tr>';
    }
    if (n.rsrpVal !== null) h += '<tr><td class="k">RSRP</td><td class="num">' + n.rsrpVal.toFixed(2) + ' dBm</td></tr>';
    h += '</table>';
  } else {
    h += '<div class="k" style="margin-top:6px">该点附近没有栅格数据。</div>';
  }
  h += '<div class="mini" style="margin-top:8px">' +
    '<button id="tpCopy" style="flex:1">复制经纬度</button></div>';
  return h;
}

function updateToolPanel() {
  var p = document.getElementById('toolPanel');
  if (!p) return;
  var t = STATE.tool, g = toolGroup(t);
  var title = '', html = '';
  if (g === 'measure') {
    title = TOOLS[t].label;
    html = measureHtml();
  } else if (g === 'select') {
    title = TOOLS[t].label;
    if (STATE.selStats) html = statTableHtml();
    else if (t === 'poly') html = '<div class="k">逐点点出多边形，双击或右键闭合。</div>';
    else if (t === 'free') html = '<div class="k">按住鼠标自由画一圈，松开即完成选择。</div>';
    else if (t === 'radius') html = '<div class="k">按下作为圆心，拖动确定半径，松开完成选择。</div>';
    else html = '<div class="k">按住鼠标拖出一个矩形。</div>';
  } else if (t === 'coord') {
    title = '经纬度拾取';
    html = coordHtml();
  } else if (STATE.lastResult === 'measure' && STATE.measPts.length && STATE.measKind) {
    title = TOOLS[STATE.measKind].label;
    html = measureHtml();
  } else if (STATE.selStats) {
    if (STATE.sceneName && STATE.sceneSel) {
      title = STATE.sceneName;
    } else {
      title = '选区统计';
    }
    html = statTableHtml();
  } else if (STATE.measPts.length && STATE.measKind) {
    title = TOOLS[STATE.measKind].label;
    html = measureHtml();
  }
  if (!html) { p.classList.remove('show'); return; }
  var wasHidden = !p.classList.contains('show');
  var _tpT = document.getElementById('tpTitle');
  _tpT.title = title;   /* 1229f A2：长场景名悬停看全名 */
  if (STATE.sceneName && STATE.sceneSel && STATE.selStats) {
    _tpT.innerHTML = esc(title) + '<div style="font-size:11px;font-weight:400;color:var(--fg3);margin-top:2px">选区统计</div>';
  } else {
    _tpT.textContent = title;
  }
  document.getElementById('tpBody').innerHTML = html;
  p.classList.add('show');
  /* 1229a：内容变宽/变高后也要重新夹回屏幕内（多栅格层统计行数变多时，
     只在面板从隐藏到显示时 clamp 会让已显示的面板长出屏幕、数值被挡） */
  if (p.__clamp) p.__clamp();
  var cab = document.getElementById('tpCopy');
  if (cab) cab.onclick = copyCoords;
  var cg = document.getElementById('circGo');
  if (cg) cg.onclick = applyCircleRadius;
}

/* ---------------- 绘制 ---------------- */

function drawMeasure(c, t, w, h) {
  var P = STATE.measPts || [];
  if (!P.length) return;
  var kind = STATE.measKind || STATE.tool;
  function toPx(p) { return [t[0] * p[0] + t[2] * p[1] + t[4], t[1] * p[0] + t[3] * p[1] + t[5]]; }
  var pts = P.map(toPx);
  var live = (!STATE.measDone && STATE.measCursor) ? toPx(STATE.measCursor) : null;
  var close = (kind === 'area' && pts.length >= 3);
  var line = pts.concat(live ? [live] : []);
  var ll = P.map(function (p) { return mercToWgs(p[0], p[1]); });

  c.save();
  c.font = '12px "Microsoft YaHei","PingFang SC",sans-serif';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';

  if (close) {
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (var q = 1; q < pts.length; q++) c.lineTo(pts[q][0], pts[q][1]);
    c.closePath();
    c.fillStyle = 'rgba(59,130,246,0.16)';
    c.fill();
  }

  c.lineWidth = 2;
  c.strokeStyle = 'rgba(59,130,246,0.95)';
  c.beginPath();
  c.moveTo(line[0][0], line[0][1]);
  for (var i = 1; i < line.length; i++) c.lineTo(line[i][0], line[i][1]);
  c.stroke();

  /* 顶点 */
  for (var j = 0; j < pts.length; j++) {
    c.beginPath();
    c.arc(pts[j][0], pts[j][1], 4, 0, Math.PI * 2);
    c.fillStyle = '#fff';
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = '#3b82f6';
    c.stroke();
  }

  function label(x, y, txt, accent) {
    var tw = c.measureText(txt).width + 12, bh = 19;
    var bx = x, by = y;
    if (bx + tw > w - 4) bx = w - tw - 4;
    if (bx < 4) bx = 4;
    if (by + bh > h - 4) by = h - bh - 4;
    if (by < 4) by = 4;
    roundRect(c, bx, by, tw, bh, 5);
    c.fillStyle = accent ? 'rgba(59,130,246,0.94)' : 'rgba(20,22,26,0.86)';
    c.fill();
    c.fillStyle = accent ? '#fff' : '#e6e8ec';
    c.fillText(txt, bx + 6, by + bh / 2 + 0.5);
  }

  if (kind === 'azimuth' && ll.length >= 2) {
    var az = bearing(ll[0], ll[1]);
    var mid = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
    label(mid[0] + 8, mid[1] - 24, fmtAz(az) + '　' + fmtLen(groundDist(ll[0], ll[1])), true);
    /* 指北箭头 */
    c.save();
    c.translate(pts[0][0], pts[0][1]);
    c.rotate(az * Math.PI / 180);
    c.strokeStyle = 'rgba(59,130,246,0.95)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, 0); c.lineTo(0, -26);
    c.stroke();
    c.beginPath();
    c.moveTo(0, -34); c.lineTo(-5, -24); c.lineTo(5, -24);
    c.closePath();
    c.fillStyle = 'rgba(59,130,246,0.95)';
    c.fill();
    c.restore();
    label(pts[0][0] + 10, pts[0][1] + 8, '正北基准', false);
  } else if (kind === 'angle' && ll.length >= 3) {
    var a = angleAt(ll[0], ll[1], ll[2]);
    var B = pts[1];
    label(B[0] + 12, B[1] - 26, a.toFixed(2) + '°', true);
    var r1 = Math.hypot(pts[0][0] - B[0], pts[0][1] - B[1]);
    var r2 = Math.hypot(pts[2][0] - B[0], pts[2][1] - B[1]);
    var rr = Math.min(34, r1 * 0.42, r2 * 0.42);
    if (rr > 8) {
      var a1 = Math.atan2(pts[0][1] - B[1], pts[0][0] - B[0]);
      var a2 = Math.atan2(pts[2][1] - B[1], pts[2][0] - B[0]);
      c.beginPath();
      c.arc(B[0], B[1], rr, a1, a2, (a2 - a1 + Math.PI * 2) % (Math.PI * 2) > Math.PI);
      c.strokeStyle = 'rgba(59,130,246,0.8)';
      c.lineWidth = 1.4;
      c.stroke();
    }
    label(pts[1][0] - 12, pts[1][1] + 14, '顶点', false);
  } else {
    var total = 0;
    for (var k = 1; k < ll.length; k++) {
      var d = groundDist(ll[k - 1], ll[k]);
      total += d;
      var A = pts[k - 1], C = pts[k];
      if (Math.hypot(C[0] - A[0], C[1] - A[1]) < 46) continue;
      label((A[0] + C[0]) / 2 + 8, (A[1] + C[1]) / 2 - 20, fmtLen(d), false);
    }
    if (ll.length >= 2) {
      var txt = (kind === 'area' && ll.length >= 3)
        ? '总计 ' + fmtLen(total) + '　面积 ' + fmtArea(polyArea(ll))
        : '总计 ' + fmtLen(total);
      var last = pts[pts.length - 1];
      label(last[0] + 12, last[1] + 10, txt, true);
    }
  }
  c.restore();
}

function drawSelection(c, t, w, h) {
  /* 场景搜索的选区不画虚线，只留红色边框；手动框选正常画；
     正在拖矩形/圆时要画拖动态（否则查完场景再框选看不见框） */
  if (typeof STATE !== 'undefined' && STATE.sceneSel && !STATE.selDrag && !STATE.selCircleDrag) return;
  c.save();
  c.setLineDash([6, 4]);
  c.lineWidth = 1.5;
  c.strokeStyle = 'rgba(59,130,246,0.95)';
  c.fillStyle = 'rgba(59,130,246,0.12)';

  /* 矩形 */
  var b = STATE.selDrag || STATE.selBox;
  if (b) {
    var x0 = t[0] * b[0] + t[2] * b[1] + t[4], y0 = t[1] * b[0] + t[3] * b[1] + t[5];
    var x1 = t[0] * b[2] + t[2] * b[3] + t[4], y1 = t[1] * b[2] + t[3] * b[3] + t[5];
    var L = Math.min(x0, x1), T = Math.min(y0, y1);
    var W = Math.abs(x1 - x0), H = Math.abs(y1 - y0);
    if (W >= 1 && H >= 1) {
      c.fillRect(L, T, W, H);
      c.strokeRect(L + 0.5, T + 0.5, W - 1, H - 1);
    }
  }

  /* 圆（按半径选择） */
  var sc = STATE.selCircleDrag || STATE.selCircle;
  if (sc) {
    var cx = t[0] * sc.c[0] + t[2] * sc.c[1] + t[4];
    var cy = t[1] * sc.c[0] + t[3] * sc.c[1] + t[5];
    var rp = sc.r * Math.abs(t[0]);
    if (rp > 1) {
      c.beginPath();
      c.arc(cx, cy, rp, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.setLineDash([]);
      /* 圆心十字 */
      c.beginPath();
      c.moveTo(cx - 6, cy); c.lineTo(cx + 6, cy);
      c.moveTo(cx, cy - 6); c.lineTo(cx, cy + 6);
      c.lineWidth = 1.6;
      c.stroke();
      /* 半径线 + 标注 */
      c.beginPath();
      c.moveTo(cx, cy);
      c.lineTo(cx + rp, cy);
      c.lineWidth = 1.2;
      c.stroke();
      var lat0 = mercToLonLat(sc.c[0], sc.c[1])[1];
      var txt = fmtLen(sc.r * Math.cos(lat0 * Math.PI / 180));
      c.font = '12px "Microsoft YaHei","PingFang SC",sans-serif';
      c.textBaseline = 'middle';
      var tw = c.measureText(txt).width + 12, bh = 19;
      var lx = cx + rp / 2 - tw / 2, ly = cy - bh - 5;
      if (lx < 4) lx = 4;
      if (lx + tw > w - 4) lx = w - tw - 4;
      if (ly < 4) ly = cy + 6;
      roundRect(c, lx, ly, tw, bh, 5);
      c.fillStyle = 'rgba(59,130,246,0.94)';
      c.fill();
      c.fillStyle = '#fff';
      c.fillText(txt, lx + 6, ly + bh / 2 + 0.5);
      c.setLineDash([6, 4]);
      c.strokeStyle = 'rgba(59,130,246,0.95)';
      c.fillStyle = 'rgba(59,130,246,0.12)';
      c.lineWidth = 1.5;
    }
  }

  /* 经纬度拾取标记 */
  if (STATE.coordPick) {
    var qx = t[0] * STATE.coordPick.x + t[2] * STATE.coordPick.y + t[4];
    var qy = t[1] * STATE.coordPick.x + t[3] * STATE.coordPick.y + t[5];
    c.setLineDash([]);
    c.lineWidth = 2;
    c.strokeStyle = '#f59e0b';
    c.beginPath();
    c.arc(qx, qy, 9, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.moveTo(qx - 15, qy); c.lineTo(qx - 4, qy);
    c.moveTo(qx + 4, qy); c.lineTo(qx + 15, qy);
    c.moveTo(qx, qy - 15); c.lineTo(qx, qy - 4);
    c.moveTo(qx, qy + 4); c.lineTo(qx, qy + 15);
    c.lineWidth = 1.6;
    c.stroke();
  }

  /* 多边形 / 自由手绘 */
  var P = STATE.polyPts || [];
  if (P.length) {
    var pts = P.map(function (p) { return [t[0] * p[0] + t[2] * p[1] + t[4], t[1] * p[0] + t[3] * p[1] + t[5]]; });
    var live = (!STATE.polyDone && STATE.polyCursor)
      ? [t[0] * STATE.polyCursor[0] + t[2] * STATE.polyCursor[1] + t[4],
         t[1] * STATE.polyCursor[0] + t[3] * STATE.polyCursor[1] + t[5]] : null;
    var line = live ? pts.concat([live]) : pts;
    c.beginPath();
    c.moveTo(line[0][0], line[0][1]);
    for (var j = 1; j < line.length; j++) c.lineTo(line[j][0], line[j][1]);
    if (STATE.polyDone && pts.length >= 3) {
      c.closePath();
      c.fill();
    }
    c.stroke();
    if (pts.length <= 24) {
      c.setLineDash([]);
      for (var q = 0; q < pts.length; q++) {
        c.beginPath();
        c.arc(pts[q][0], pts[q][1], 3.5, 0, Math.PI * 2);
        c.fillStyle = '#fff';
        c.fill();
        c.lineWidth = 2;
        c.strokeStyle = '#3b82f6';
        c.stroke();
      }
    }
  }

  c.restore();
}

/* ---------------- 事件 ---------------- */

/* 工具模式要放行的 UI：工具条/面板、顶栏、图例、主题按钮，
   以及 OpenLayers 自带控件（缩放 +/- 等），否则工具激活时它们会失效 */
var TOOL_UI_SEL = '#toolStrip,#toolPanel,#topbar,#legend,#btnTheme,.ol-control';

function copyCoords() {
  var cp = STATE.coordPick;
  if (!cp) return;
  var txt = cp.lon.toFixed(6) + ',' + cp.lat.toFixed(6);
  function done() { showErr('已复制：' + txt); }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(done, function () { fallbackCopy(txt, done); });
  } else fallbackCopy(txt, done);
}
function fallbackCopy(txt, done) {
  var ta = document.createElement('textarea');
  ta.value = txt;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); done(); } catch (e) { showErr('复制失败，请手动选取：' + txt); }
  document.body.removeChild(ta);
}

/* 工具结果面板拖动 */
function initToolPanelDrag() {
  var p = document.getElementById('toolPanel');
  var wrap = document.getElementById('mapwrap');
  if (!p || !wrap) return;
  var head = p.querySelector('.tp-h');
  var cur = null;
  try { cur = JSON.parse(localStorage.getItem('tool_panel_pos') || 'null'); } catch (e) { }

  function clamp() {
    if (!p.offsetParent) return;                 /* 隐藏时不计算 */
    var W = wrap.clientWidth, H = wrap.clientHeight;
    var r = p.getBoundingClientRect();
    var l = p.offsetLeft, tt = p.offsetTop;
    l = Math.min(Math.max(l, 6), Math.max(6, W - r.width - 6));
    tt = Math.min(Math.max(tt, 6), Math.max(6, H - r.height - 6));
    p.style.left = l + 'px';
    p.style.top = tt + 'px';
    cur = { l: l, t: tt };
  }
  p.__clamp = function () { if (cur) clamp(); };

  if (cur) { p.style.left = cur.l + 'px'; p.style.top = cur.t + 'px'; }

  var drag = null;
  head.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    /* 标题栏里的按钮（✕ 等）照常工作：不 preventDefault、不抢指针捕获，
       否则 click 会被重定向到标题栏，按钮收不到点击 */
    if (e.target && e.target.closest && e.target.closest('button')) return;
    e.stopPropagation();
    e.preventDefault();
    drag = { x: e.clientX, y: e.clientY, l: p.offsetLeft, t: p.offsetTop, moved: false };
    try { head.setPointerCapture(e.pointerId); } catch (er) { }
  });
  head.addEventListener('pointermove', function (e) {
    if (!drag) return;
    e.stopPropagation();
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
    p.style.left = (drag.l + dx) + 'px';
    p.style.top = (drag.t + dy) + 'px';
  });
  head.addEventListener('pointerup', function (e) {
    if (!drag) return;
    e.stopPropagation();
    var moved = drag.moved;
    drag = null;
    if (!moved) return;
    clamp();
    try { localStorage.setItem('tool_panel_pos', JSON.stringify(cur)); } catch (er) { }
  });
  global.addEventListener('resize', function () { if (cur) clamp(); });
}

function initTools() {
  var wrap = document.getElementById('mapwrap');
  if (!wrap) return;
  var down = null;
  var mid = null;          /* 中键拖动平移状态 */

  function onUI(e) { return e.target && e.target.closest && e.target.closest(TOOL_UI_SEL); }
  function merc(e) { return mercAtEvent(e); }
  function startPan(e) {
    var v = map.getView();
    mid = { x: e.clientX, y: e.clientY, c: v.getCenter().slice() };
    wrap.classList.add('panning');
    /* 捕获指针：移出地图区再松开也能收到 pointerup，否则 mid 残留、鼠标一动就跟着漂 */
    try { wrap.setPointerCapture(e.pointerId); } catch (er) { }
  }
  function endPan() {
    mid = null;
    wrap.classList.remove('panning');
  }


  wrap.addEventListener('mousedown', function (e) {
    if (e.button === 1 && !onUI(e)) e.preventDefault();
  }, { capture: true });

  /* 组按钮：点击开合子菜单 */
  function bindGroup(btnId, grpId) {
    document.getElementById(btnId).onclick = function (e) {
      e.stopPropagation();
      var g = document.getElementById(grpId);
      var open = !g.classList.contains('open');
      closeFlys();
      g.classList.toggle('open', open);
    };
  }
  function closeFlys() {
    Array.prototype.forEach.call(document.querySelectorAll('.tgroup'), function (g) {
      g.classList.remove('open');
    });
  }
  bindGroup('btnMeasure', 'grpMeasure');
  bindGroup('btnSelect', 'grpSelect');
  document.addEventListener('click', closeFlys);

  Array.prototype.forEach.call(document.querySelectorAll('#flyMeasure button,#flySelect button'), function (b) {
    b.onclick = function (e) {
      e.stopPropagation();
      closeFlys();
      setTool(b.getAttribute('data-tool'));
    };
  });

  document.getElementById('tpClose').onclick = function () { clearTool(); };
  document.getElementById('btnCoord').onclick = function () { setTool('coord'); };
  initToolPanelDrag();
  initPopupDrag();

  /* Dock 式悬停放大：只切 hot/near 两个类，缩放交给 CSS，
     不做逐帧距离计算，避免和地图重绘抢帧 */
  var tbtns = Array.prototype.slice.call(document.querySelectorAll('#toolStrip button.tbtn'));
  function hoverAt(i) {
    tbtns.forEach(function (b, k) {
      b.classList.toggle('hot', k === i);
      b.classList.toggle('near', i >= 0 && Math.abs(k - i) === 1);
    });
  }
  tbtns.forEach(function (b, i) {
    b.addEventListener('mouseenter', function () { hoverAt(i); });
  });
  /* 注意要挂在工具条上：挂 #mapwrap 的话，鼠标从按钮移进地图区不会触发 mouseleave，
     按钮会一直保持放大状态 */
  var stripEl = document.getElementById('toolStrip');
  if (stripEl) stripEl.addEventListener('mouseleave', function () { hoverAt(-1); });

  /* 独立图标按钮（开合/主题/缩放）统一悬停放大 —— 用 .hov 类，与工具条的类机制一致，
     而且 :hover 伪类不响应合成事件，类切换能被自动化测试验证 */
  document.addEventListener('mouseover', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('#btnFold,#btnTheme,.ol-control button') : null;
    if (b) b.classList.add('hov');
  }, true);
  document.addEventListener('mouseout', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('#btnFold,#btnTheme,.ol-control button') : null;
    if (b) b.classList.remove('hov');
  }, true);

  var CAP = { capture: true };

  wrap.addEventListener('pointerdown', function (e) {
    if (onUI(e)) return;
    /* 中键拖动平移：任何状态（含工具激活）都能平移视图 */
    if (e.button === 1) {
      e.stopPropagation();
      e.preventDefault();
      startPan(e);
      return;
    }
    if (!STATE.tool) return;
    e.stopPropagation();
    e.preventDefault();
    down = { x: e.clientX, y: e.clientY, moved: false, tool: STATE.tool };
    var p = merc(e);
    if (!p) return;
    if (STATE.tool === 'rect') STATE.selDrag = [p[0], p[1], p[0], p[1]];
    else if (STATE.tool === 'radius') STATE.selCircleDrag = { c: p, r: 0 };
    else if (STATE.tool === 'free') {
      clearSelState('poly');   /* 1229a：手绘接管，清旧圆/矩形/场景环 */
      STATE.polyPts = [p]; STATE.polyDone = false; STATE.selStats = null;
    }
    try { wrap.setPointerCapture(e.pointerId); } catch (er) { }
  }, CAP);

  wrap.addEventListener('pointermove', function (e) {
    if (mid) {
      e.stopPropagation();
      var v2 = map.getView(), res = v2.getResolution();
      v2.setCenter([mid.c[0] - (e.clientX - mid.x) * res,
                    mid.c[1] + (e.clientY - mid.y) * res]);
      return;
    }
    if (!STATE.tool) return;
    if (down && (Math.abs(e.clientX - down.x) > 3 || Math.abs(e.clientY - down.y) > 3)) down.moved = true;
    var t = STATE.tool;
    if (t === 'rect' || t === 'radius' || t === 'free') {
      if (!down || !down.moved) return;
      e.stopPropagation();
      var p = merc(e);
      if (!p) return;
      if (t === 'rect' && STATE.selDrag) { STATE.selDrag[2] = p[0]; STATE.selDrag[3] = p[1]; }
      else if (t === 'radius' && STATE.selCircleDrag) {
        var c0 = STATE.selCircleDrag.c;
        STATE.selCircleDrag.r = Math.hypot(p[0] - c0[0], p[1] - c0[1]);
      } else if (t === 'free') {
        var P = STATE.polyPts, last = P[P.length - 1];
        var tol = 3 * map.getView().getResolution();
        if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) > tol) P.push(p);
      }
      scheduleDraw();
      return;
    }
    if (down && !down.moved) return;
    if ((t === 'line' || t === 'area' || t === 'azimuth' || t === 'angle') &&
        !STATE.measDone && STATE.measPts.length) {
      var c1 = merc(e);
      if (c1) { STATE.measCursor = c1; scheduleDraw(); }
    } else if (t === 'poly' && !STATE.polyDone && STATE.polyPts.length) {
      var c2 = merc(e);
      if (c2) { STATE.polyCursor = c2; scheduleDraw(); }
    }
  }, CAP);

  wrap.addEventListener('pointerup', function (e) {
    if (mid) { endPan(); return; }
    if (!STATE.tool || !down) return;   /* 没有对应的 pointerdown（如点在 UI 上）：不触发工具点击 */
    var t = STATE.tool;
    var moved = down.moved;
    down = null;
    if (onUI(e)) return;
    e.stopPropagation();

    if (t === 'rect') {
      if (STATE.selDrag) {
        normalizeBox(STATE.selDrag);
        if (STATE.selDrag[2] - STATE.selDrag[0] > 0 && STATE.selDrag[3] - STATE.selDrag[1] > 0) {
          STATE.selBox = STATE.selDrag.slice();
          clearSelState('rect');   /* 1229a：矩形接管，清旧圆/多边形/场景环 */
          applySelection();
        }
      }
      STATE.selDrag = null;
      exitTool();
      return;
    }
    if (t === 'radius') {
      if (STATE.selCircleDrag && STATE.selCircleDrag.r > 0) {
        STATE.selCircle = { c: STATE.selCircleDrag.c.slice(), r: STATE.selCircleDrag.r };
        clearSelState('circle');   /* 1229a：圆形接管，清旧矩形/多边形/场景环 */
        applySelection();
      }
      STATE.selCircleDrag = null;
      exitTool();
      return;
    }
    if (t === 'free') {
      if (STATE.polyPts.length >= 3) {
        clearSelState('poly');   /* 1229a：手绘接管，清旧圆/矩形/场景环 */
        STATE.polyDone = true; STATE.lastResult = 'select';
        applySelection(); exitTool();
      } else { STATE.polyPts = []; updateToolPanel(); scheduleDraw(); }
      return;
    }
    if (!moved) {
      var p = merc(e);
      if (p) onToolClick(t, e, p);
    }
  }, CAP);

  /* 指针被系统中断（触屏取消/窗口失焦等）：收尾拖拽状态，避免 mid/down 残留导致悬空平移或拖拽 */
  wrap.addEventListener('pointercancel', function () {
    if (mid) endPan();
    if (down) {
      down = null;
      STATE.selDrag = null; STATE.selCircleDrag = null;
      if (STATE.tool === 'free') STATE.polyPts = [];
      scheduleDraw();
    }
  }, CAP);

  wrap.addEventListener('dblclick', function (e) {
    if (!STATE.tool || onUI(e)) return;
    e.stopPropagation();
    e.preventDefault();
    var g = toolGroup(STATE.tool);
    if (g === 'measure') finishMulti();
    else if (STATE.tool === 'poly') finishPoly();
  }, CAP);

  wrap.addEventListener('contextmenu', function (e) {
    if (!STATE.tool || onUI(e)) return;
    e.stopPropagation();
    e.preventDefault();
    var g = toolGroup(STATE.tool);
    if (g === 'measure') finishMulti();
    else if (STATE.tool === 'poly') finishPoly();
  }, CAP);

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var _tg = e.target;
    if (_tg && (_tg.tagName === 'INPUT' || _tg.tagName === 'TEXTAREA' || _tg.tagName === 'SELECT')) return;
    if (STATE.tool) clearTool();
    /* #30：Esc 也清掉已完成的量测（原来只清进行中的工具/选区，已完成量测按 Esc 没反应）；
       一次 Esc 只清一层：工具 > 已完成量测 > 选区 */
    else if (STATE.measDone || (STATE.measPts && STATE.measPts.length)) {
      STATE.measPts = []; STATE.measDone = false; STATE.measKind = ''; STATE.lastResult = '';
      updateToolPanel(); scheduleDraw();
    }
    else if (STATE.selStats || STATE.sceneSel) {
      STATE.selBox = null; STATE.polyPts = []; STATE.polyDone = false; STATE.polyRings = null; STATE.selCircle = null;
      STATE.selStats = null; STATE.hlPoly = null; STATE.sceneName = null; STATE.sceneSel = false;
      if (typeof ST !== 'undefined') ST.selScene = -1;
      updateToolPanel(); scheduleDraw();
    }
  });
}

function onToolClick(t, e, p) {
  /* (b)：未知工具 id 直接返回（不在 TOOLS 里的 id 落进来会走进测量分支污染 measPts） */
  if (!TOOLS[t]) return;
  var def = TOOLS[t] || {};
  if (t === 'coord') {
    var ll = mercToLonLat(p[0], p[1]);
    /* 拾取读数对外一律报 WGS84：高德底图下地图坐标是 GCJ-02，需反向转回 */
    if (STATE.crsMode === 1 && typeof gcj02ToWgs84 === 'function') ll = gcj02ToWgs84(ll[0], ll[1]);
    var near = nearestGridPoint(p, 14);
    var val = null, dist = 0;
    if (near && near.rsrp) {
      var rv = near.rsrp[near.i];
      if (isFinite(rv)) val = rv;
    }
    if (near) {
      var nx = near.L.mx[near.i], ny = near.L.my[near.i];
      var ln = mercToLonLat(nx, ny);
      if (STATE.crsMode === 1 && typeof gcj02ToWgs84 === 'function') ln = gcj02ToWgs84(ln[0], ln[1]);
      /* 距最近栅格一律报地面米：ll 与 ln 都是 WGS84，用 haversine 算；墨卡托差直接当米在乌鲁木齐高估约 39% */
      dist = groundDist(ll, ln);
      near = { band: near.band, i: near.i, L: near.L, x: nx, y: ny, dist: dist, rsrpVal: val, lon: ln[0], lat: ln[1] };
    }
    STATE.coordPick = { x: p[0], y: p[1], lon: ll[0], lat: ll[1], near: near };
    updateToolPanel();
    scheduleDraw();
    return;                       /* 拾取工具连续可用，不自动退出 */
  }
  if (t === 'poly') {
    if (STATE.polyDone || !STATE.polyPts.length) {
      clearSelState('poly');   /* 1229a：新多边形第一点即接管，清旧圆/矩形/场景环 */
      STATE.polyPts = []; STATE.polyDone = false; STATE.selStats = null;
    }
    STATE.polyPts.push(p);
    STATE.polyCursor = null;
    updateToolPanel();
    scheduleDraw();
    return;
  }
  /* 测量类 */
  if (STATE.measDone) { STATE.measPts = []; STATE.measDone = false; }
  if (!STATE.measPts.length) STATE.measKind = t;
  STATE.measPts.push(p);
  STATE.measCursor = null;
  if (def.clicks && STATE.measPts.length >= def.clicks) {
    /* 固定点数的工具，取够即出结果并退出 */
    STATE.measDone = true;
    STATE.lastResult = 'measure';
    exitTool();
    return;
  }
  updateToolPanel();
  scheduleDraw();
}
/* 按半径选择：面板里输精确半径，圆心不动、按新半径重算统计 */
function applyCircleRadius() {
  var sc = STATE.selCircle;
  var inp = document.getElementById('circR');
  var m = inp ? parseFloat(inp.value) : NaN;
  if (!sc || !isFinite(m) || m <= 0 || m > 100000) { showErr('请输入 1~100000 米的半径'); return; }
  var lat = mercToLonLat(sc.c[0], sc.c[1])[1];
  var cosLat = Math.cos(lat * Math.PI / 180);
  if (!(cosLat > 0.05)) cosLat = 0.05;
  STATE.selCircle = { c: sc.c.slice(), r: m / cosLat };
  STATE.lastResult = 'select';
  applySelection();
  scheduleDraw();
  updateToolPanel();
}

/* ============================ 13. 加载流程 ============================ */

function srcOfFile(file) {
  return {
    size: file.size,
    read: function (a, b) {
      return file.slice(a, b).arrayBuffer();
    }
  };
}

function busy(title) {
  document.getElementById('busyT').textContent = title;
  document.getElementById('busyBar').style.width = '0%';
  document.getElementById('busyS').textContent = '';
  document.getElementById('busy').classList.remove('hide');
}
function busySet(p, rows) {
  document.getElementById('busyBar').style.width = (p * 100).toFixed(1) + '%';
  document.getElementById('busyS').textContent = '已解析 ' + (rows || 0).toLocaleString() +
    ' 行 · ' + (p * 100).toFixed(0) + '%';
}
function busyOff() { document.getElementById('busy').classList.add('hide'); }
/* 通用进度：只改百分比和说明文字（缓存恢复等非"解析行数"的场景用） */
function busyPct(p, text) {
  var bar = document.getElementById('busyBar');
  if (bar) bar.style.width = Math.max(0, Math.min(1, p)) * 100 + '%';
  if (text != null) {
    var s = document.getElementById('busyS');
    if (s) s.textContent = text;
  }
}
function busyPhase(t) { document.getElementById('busyT').textContent = t; }
/* 让出主线程，保证进度文字先画出来再干重活（rAF 保证已绘制，300ms 兜底防后台标签页 rAF 不触发） */
function yieldFrame() {
  return new Promise(function (res) {
    var done = false;
    function go() { if (!done) { done = true; res(); } }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () { setTimeout(go, 0); });
    }
    setTimeout(go, 300);
  });
}

/* 报错弹窗：文本写进子节点（避免覆盖关闭按钮），8 秒自动消失，点 X 可立即关闭 */
function showErr(msg) {
  var el = document.getElementById('err');
  document.getElementById('errMsg').textContent = msg;
  el.style.display = 'flex';
  clearTimeout(showErr._t);
  showErr._t = setTimeout(function () { el.style.display = 'none'; }, 8000);
}
function hideErr() {
  clearTimeout(showErr._t);
  var el = document.getElementById('err');
  if (el) el.style.display = 'none';
}

/* geojson/json 内容识别：含多边形几何 → 边界图层；否则按数据文件解析 */
async function geoJsonIsVector(f) {
  try {
    var txt = await f.text();
    return /"type"\s*:\s*"(Multi)?Polygon"/.test(txt);
  } catch (e) { return false; }
}

/* #10：点要素 GeoJSON → CSV 文本（再走现有 parseDelimited，不另起解析器）：
   属性并集作列，几何坐标作经度/纬度列（优先于属性里同名的经纬度列）；
   MultiPoint 拆多行；没有点要素返回 null（调用方再定是按 CSV 解析还是报错） */
async function geoJsonPointsToCsv(f) {
  var txt;
  try { txt = await f.text(); } catch (e) { return null; }
  var gj;
  try { gj = JSON.parse(txt); } catch (e) { return null; }
  var feats = [];
  if (gj && gj.type === 'FeatureCollection' && Array.isArray(gj.features)) feats = gj.features;
  else if (gj && gj.type === 'Feature') feats = [gj];
  else return null;
  var cols = ['经度', '纬度'];
  var seen = { '经度': 1, '纬度': 1 };
  var pts = [];
  for (var i = 0; i < feats.length; i++) {
    var ft = feats[i] || {};
    var g = ft.geometry || {};
    var coords = [];
    if (g.type === 'Point' && Array.isArray(g.coordinates)) coords = [g.coordinates];
    else if (g.type === 'MultiPoint' && Array.isArray(g.coordinates)) coords = g.coordinates;
    else continue;
    var props = ft.properties || {};
    var keys = Object.keys(props);
    for (var k = 0; k < keys.length; k++) {
      if (!seen[keys[k]]) { seen[keys[k]] = 1; cols.push(keys[k]); }
    }
    for (var p = 0; p < coords.length; p++) {
      if (!coords[p] || !isFinite(coords[p][0]) || !isFinite(coords[p][1])) continue;
      pts.push({ lon: coords[p][0], lat: coords[p][1], props: props });
    }
  }
  if (!pts.length) return null;
  function escCsv(v) {
    if (v == null) return '';
    var s = String(v);
    return (/[",\n\r]/.test(s)) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  var lines = [cols.map(escCsv).join(',')];
  for (var r = 0; r < pts.length; r++) {
    var cells = [pts[r].lon, pts[r].lat];
    for (var c = 2; c < cols.length; c++) cells.push(escCsv(pts[r].props[cols[c]]));
    lines.push(cells.join(','));
  }
  return new File([lines.join('\r\n')], f.name.replace(/\.(geojson|json)$/i, '.csv'), { type: 'text/csv' });
}

async function loadFiles(fileList) {
  /* #11：导入队列——上一批没跑完时新一批排队，不再整批丢弃；每批各有自己的 promise，
     await loadFiles(...) 仍等到自己那批跑完（恢复流程与 loadFromEntries 依赖这一点） */
  if (typeof restorePhase !== 'undefined' && restorePhase) { showErr('正在恢复上次数据，请等恢复完成后再导入'); return; }
  var _q = window._loadQueue || (window._loadQueue = []);
  var _entry = { files: Array.prototype.slice.call(fileList || []), done: null };
  var _p = new Promise(function (res) { _entry.done = res; });
  _q.push(_entry);
  if (window._loading) { showErr('正在导入中，已排队，当前导入完成后自动继续'); return _p; }
  window._loading = true;
  (async function () {
    try {
      while (_q.length) {
        var _e = _q.shift();
        try { await loadFilesBatch(_e.files); }
        catch (e) { console.warn('loadFilesBatch 异常', e); }
        finally { if (_e.done) _e.done(); }
      }
    } finally {
      window._loading = false;
    }
  })();
  return _p;
}

/* 一批文件的导入。两阶段（#20）：第一阶段解析全部文件、建层、投影、栅格分桶，
   工参图层几秒内出现；第二阶段再逐个建栅格 WebGL 缓冲（重活），不再挡住后面文件的建层。
   原来是"解析→建层→分桶→建 GL"一文件一循环，大栅格建 GL 时主线程被慢速帧占满，
   后面工参文件的建层要等几十秒（rAF/yieldFrame 槽位被占） */
async function loadFilesBatch(fileList) {
  _cacheCleared = false; _vsSkipUnload = false;   /* 1229f B9：显式导入后恢复缓存写入 */
  rflog('loadFiles begin n=' + (fileList && fileList.length));
  /* 统一导入分发：数据与边界可混选，自动识别——
     tab/shp/kml/mif 等边界格式直接转边界解析；geojson/json 按内容（多边形→边界，点→数据） */
  var VEC_RE = /\.(tab|dat|map|id|shp|shx|dbf|prj|cpg|kml|mif|mid)$/i;
  var AMB_RE = /\.(geojson|json)$/i;
  var all = Array.prototype.slice.call(fileList || []);
  var files = [], vecFiles = [], ambFiles = [];
  for (var ai = 0; ai < all.length; ai++) {
    var af = all[ai];
    if (VEC_RE.test(af.name)) vecFiles.push(af);
    else if (AMB_RE.test(af.name)) ambFiles.push(af);
    else if (/\.(csv|txt|tsv|xlsx|xls)$/i.test(af.name)) files.push(af);
  }
  for (var aj = 0; aj < ambFiles.length; aj++) {
    if (await geoJsonIsVector(ambFiles[aj])) vecFiles.push(ambFiles[aj]);
    else files.push(ambFiles[aj]);
  }
  if (!files.length && !vecFiles.length) { showErr('没有可识别的文件（支持 csv/txt/xlsx 数据，tab/shp/kml/geojson 边界）'); return; }

  var gridLayers = [];   /* 第二阶段建 GL 缓冲的栅格图层 */
  /* ---- 第一阶段：解析 + 建层 + 投影 + 分桶 ---- */
  for (var i = 0; i < files.length; i++) {
    var f = files[i];
    /* 同名图层替换：自动恢复后再导入同一文件 = 更新而非叠加（防列表/数据翻倍）。
       1229f B14：先捕获旧层设置/选中/统计指向，解析成功建新层后再删旧套回——
       解析失败旧层还在，数据不丢；设置也不再全丢 */
    var _oldSame = layers.filter(function (x) { return x.name === f.name; });
    var _oldUi = _oldSame.length ? layerUi(_oldSame[_oldSame.length - 1]) : null;
    var _oldSnap = (STATE._ratVisSnap && _oldSame.length && STATE._ratVisSnap.has(_oldSame[_oldSame.length - 1]))
      ? STATE._ratVisSnap.get(_oldSame[_oldSame.length - 1]) : undefined;
    var _wasSel = _oldSame.indexOf(selected) >= 0;
    var _wasStats = (typeof ST !== 'undefined' && ST.layerId >= 0 && _oldSame.indexOf(layers[ST.layerId]) >= 0);
    busy('正在解析：' + f.name + '（' + (f.size / 1048576).toFixed(1) + ' MB）');
    try {
      var ds;
      if (/\.(xlsx|xls)$/i.test(f.name)) {
        busySet(0.2, 0);
        ds = await parseXlsx(f, f.name);
      } else if (AMB_RE.test(f.name)) {
        /* #10：点要素 GeoJSON 不走 CSV 解析——先转点表再按 CSV 解析 */
        var _gj = await geoJsonPointsToCsv(f);
        if (_gj) ds = await parseDelimited(srcOfFile(_gj), f.name, function (p, r) { busySet(p * 0.8, r); });
        else if (/\.geojson$/i.test(f.name)) throw new Error('该 GeoJSON 不含点要素，无法作为数据图层导入');
        else ds = await parseDelimited(srcOfFile(f), f.name, function (p, r) { busySet(p * 0.8, r); });
      } else {
        /* 解析只占 0~80%，建图层 / 绘制另算进度，避免进度条停在"假 93%" */
        ds = await parseDelimited(srcOfFile(f), f.name, function (p, r) {
          busySet(p * 0.8, r);
        });
      }
      busyPhase('正在构建图层…');
      busySet(0.86, ds.n);
      await yieldFrame();
      var kind = classifyLayer(f.name, ds.columns);
      var L = makeLayer(ds, kind);
      for (var _rd = 0; _rd < _oldSame.length; _rd++) removeLayer(_oldSame[_rd]);   /* 1229f B14 */
      layers.push(L);
      if (_oldUi) applyLayerUi(L, _oldUi);
      else if ((STATE.rat === '4G' || STATE.rat === '5G') && L.rat && L.rat !== STATE.rat) {
        L.visible = false;   /* 1229f B6：制式筛选下新导入的异制式层默认不勾选 */
      }
      if (STATE._ratVisSnap) STATE._ratVisSnap.set(L, (_oldSnap !== undefined) ? _oldSnap : true);   /* 1229f B6 */
      if (_wasStats && typeof ST !== 'undefined') {
        ST.layerId = layers.indexOf(L);
        if (typeof stSyncLayerCur === 'function') stSyncLayerCur();
      }
      if (_wasSel) selectLayer(L);
      /* #9：建层失败要 toast 说清原因（只有采样数列、缺经纬度列等），别只在列表里留一行灰字 */
      if (!L.ok) showErr(f.name + '：' + (L.error || '无法建图层'));
      if (L.ok) {
        projectLayer(L);
        await yieldFrame();
        if (L.kind === 'grid') {
          /* 顶部城市按钮当前选中的地市对新载入图层同样生效 */
          if (STATE.cityFilter && STATE.cityFilter !== '*') setLayerCity(L, STATE.cityFilter);
          rebuildBuckets(L, true);
          gridLayers.push(L);   /* GL 缓冲第二阶段再建 */
          await yieldFrame();
        }
      }
      if (!selected) selectLayer(L);
      renderLayerList();
      busyPhase('正在绘制…');
      busySet(0.95, ds.n);
      await yieldFrame();
      if (L.ok) {
        /* 首次定位不用动画：动画期间每帧都要重绘几十万个扇区，直接卡死 */
        if (layers.length === 1 || !map.getView().getCenter()) fitLayer(L, 0);
      }
    } catch (e) {
      showErr('解析失败：' + f.name + ' — ' + (e && e.message ? e.message : e));
    }
    busyOff();
    await yieldFrame();
  }
  /* ---- 第二阶段：栅格 WebGL 缓冲（重活，逐个建） ---- */
  if (gridLayers.length) {
    busy('正在构建栅格渲染…');
    for (var gi = 0; gi < gridLayers.length; gi++) {
      var _g = gridLayers[gi];
      busyPhase(_g.name);
      busySet((gi + 1) / gridLayers.length, _g.ds.n);
      await yieldFrame();
      try { buildGridGL(_g); } catch (e) { _g.glOk = false; }
      await yieldFrame();
    }
  }
  busyOff();
  renderLayerList();
  selectLayer(selected);
  scheduleDraw();
  gcpRefreshAfterImport();   /* 1107t：面板开着导新层，列表立刻刷新 */
  rflog('loadFiles end');
  /* 解析后的数据集写入 IndexedDB 缓存（异步）：失败在恢复条上可见，不能无声吞掉。
     快照对象是「当前会话全部图层」——分多次导入时自动合并，后导入的不会覆盖先导入的。
     自动化测试页用 __NO_SESSION_CACHE 跳过，避免污染真实缓存 */
  refreshSessionCache();
  /* 同批选中的边界文件接着走边界解析（与数据文件互不干扰） */
  if (vecFiles.length) {
    try { await loadVectorFiles(vecFiles); }
    catch (e) { showErr('边界导入失败：' + (e && e.message ? e.message : e)); busyOff(); }
  }
  /* 导入完成后把当前地市筛选补写到新图层（工参/边界在构建路径里没写） */
  if (typeof applyCityToAllLayers === 'function') { applyCityToAllLayers(); scheduleDraw(); }
  if (currentSel()) applySelection();   /* 1229b B4：新导入的栅格层进选区统计 */
}

/* ============================ 14. 事件绑定 ============================ */

/* 顶栏下拉互斥：任意时刻只开一个弹窗。捕获阶段统一处理——打开新的先关掉其他，
   点在某个弹窗内部不误关它自己；点到顶栏外全部关闭；Esc 全部关闭。
   搜索结果/统计场景列表两个浮层也纳入互斥。 */
function initTopbarPopMutex() {
  if (window.__popMutex) return;
  window.__popMutex = true;
  function closeDsel(d) {
    d.classList.remove('open');
    var b = d.querySelector('.dsel-btn');
    if (b) b.setAttribute('aria-expanded', 'false');
  }
  document.addEventListener('click', function (e) {
    var bar = document.getElementById('topbar');
    if (!bar) return;
    var t = e.target;
    var ds = (t.closest) ? t.closest('.dsel') : null;
    bar.querySelectorAll('.dsel.open').forEach(function (d) { if (d !== ds) closeDsel(d); });
    if (!(t.closest && t.closest('#statsBox'))) {
      var sl = document.getElementById('stList');
      if (sl && ds) sl.style.display = 'none';
    }
    if (!(t.closest && t.closest('#searchBox'))) {
      var jr = document.getElementById('jumpResults');
      if (jr && ds) jr.style.display = 'none';
    }
  }, true);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('#topbar .dsel.open').forEach(closeDsel);
    var sl = document.getElementById('stList'); if (sl) sl.style.display = 'none';
    var jr = document.getElementById('jumpResults'); if (jr) jr.style.display = 'none';
  });
}

function bindUI() {
  var $ = function (id) { return document.getElementById(id); };

  /* 密钥管理 */
  loadKeys();
  $('tkInput').value = '';

  /* 密钥设置弹窗开关（顶部状态按钮） */
  $('btnTk').onclick = function () {
    var pop = $('tkPop');
    pop.classList.toggle('show');
  };
  $('tkClose').onclick = function () { $('tkPop').classList.remove('show'); };

  $('tkEye').onclick = function () {
    var inp = $('tkInput');
    var show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    this.classList.toggle('on', show);
  };
  $('tkSave').onclick = function () {
    var v = $('tkInput').value.trim();
    if (!v) { showErr('请先输入天地图 key'); return; }
    if (STATE.keys.indexOf(v) < 0) STATE.keys.push(v);
    STATE.tk = v;
    $('tkInput').value = '';
    $('tkInput').type = 'password';
    $('tkEye').classList.remove('on');
    persistKeys();
    renderKeySelect();
    rebuildBase();
    setTdtStatus('已保存 ' + maskKey(v), 'ok');
  };
  $('tkInput').onkeydown = function (e) { if (e.key === 'Enter') $('tkSave').click(); };

  $('tkSel').onchange = function (e) {
    var i = parseInt(e.target.value, 10);
    if (!isNaN(i) && STATE.keys[i]) {
      STATE.tk = STATE.keys[i];
      persistKeys();
      rebuildBase();
    }
  };
  $('tkDel').onclick = function () {
    var i = STATE.keys.indexOf(STATE.tk);
    if (i < 0) { showErr('当前没有可删除的密钥'); return; }
    if (!global.confirm('确定删除密钥 ' + maskKey(STATE.tk) + ' ？')) return;
    STATE.keys.splice(i, 1);
    STATE.tk = STATE.keys.length ? STATE.keys[0] : '';
    persistKeys();
    renderKeySelect();
    rebuildBase();
  };



  renderKeySelect();

  /* 底图切换（自定义下拉，带展开过渡） */
  initBaseDropdown();
  /* 搜索类型下拉 */
  if (typeof initJumpTypeDropdown === 'function') initJumpTypeDropdown();
  /* 顶部城市筛选 + 栅格着色（与侧栏设置双向同步） */
  initCityDropdown();
  initColorModeDropdown();

  /* 测量 / 框选工具 */
  initTools();


  /* 数据加载 */
  $('btnDir').onclick = function () {
    if (!FSA_OK) { $('pickDir').click(); return; }
    window.showDirectoryPicker({ mode: 'read', id: 'raster-data' })
      .then(function (dir) {
        return loadFromEntries([{ kind: 'dir', handle: dir, name: dir.name }], true);
      })
      .catch(function (e) {
        if (e && e.name === 'AbortError') return;   /* 用户主动取消 */
        $('pickDir').click();                       /* 其他异常回退到传统选择 */
      });
  };
  $('btnFiles').onclick = function () {
    if (!FSA_OK || !window.showOpenFilePicker) { $('pickFiles').click(); return; }
    window.showOpenFilePicker({ multiple: true, id: 'raster-files' })
      .then(function (hs) {
        var ents = hs.map(function (h) { return { kind: 'file', handle: h, name: h.name }; });
        return loadFromEntries(ents, true);
      })
      .catch(function (e) {
        if (e && e.name === 'AbortError') return;
        $('pickFiles').click();
      });
  };
  $('pickDir').onchange = function (e) { loadFiles(e.target.files); e.target.value = ''; };
  $('pickFiles').onchange = function (e) { loadFiles(e.target.files); e.target.value = ''; };

  $('btnRestore').onclick = function () {
    /* 从源更新 = 替换，但顺序是先恢复、成功后才清旧层：
       先清层再恢复，一旦授权被拒/取消，数据回不来且空清单会被写进缓存 */
    var oldLayers = layers.slice();
    var nBefore = layers.length;
    restoreSources().then(function () {
      if (layers.length <= nBefore) return;   /* 没加载到任何新图层（取消/无源）：保留现状 */
      for (var oi = 0; oi < oldLayers.length; oi++) {
        if (layers.indexOf(oldLayers[oi]) >= 0) removeLayer(oldLayers[oi]);
      }
      restoreSessionState();
    }).catch(function () { });
  };
  $('btnForget').onclick = function () {
    idbDel('sources').then(function () {
      srcEntries = [];
      updateRestoreBar();
      showErr('已清除记住的数据源。');
    }).catch(function () { });
  };
  $('btnClearCache').onclick = function () {
    /* #29：先立标志——关页保存跳过本页，清缓存才算数（见 _vsSkipUnload）；
       同时取消待写的图层缓存防抖，免得 beforeunload 刷新又把图层写回 IDB */
    _vsSkipUnload = true;
    _cacheCleared = true;   /* 1229f B9：本会话后续删层/改名/拖图都不再把缓存与 viewstate 写回 */
    if (_rscTimer) { clearTimeout(_rscTimer); _rscTimer = null; }
    if (_uiTimer) { clearTimeout(_uiTimer); _uiTimer = null; }   /* 1229f B9 */
    idbDelCache().then(function () {
      cacheInfo = null;
      /* #29：清缓存要回到初始干净状态——IDB 数据缓存清掉的同时清 localStorage viewstate，
         否则刷新后视图/地市/底图还按旧 viewstate 恢复；取消待写的防抖保存，免得 500ms 后
         又把刚清掉的 viewstate 写回来。当前页面不立即重置，刷新后才回默认视图 */
      lsDel('viewstate');
      if (typeof _vsTimer !== 'undefined' && _vsTimer) { clearTimeout(_vsTimer); _vsTimer = null; }
      updateRestoreBar();
      showErr('已清除数据缓存与视图设置：当前页面里的数据仍可用，刷新后需重新导入并回到默认视图。');
    }).catch(function () { });
  };
  initSourceRestore();

  var wrap = $('mapwrap');
  wrap.addEventListener('dragover', function (e) { e.preventDefault(); });
  wrap.addEventListener('drop', function (e) {
    e.preventDefault();
    var dt = e.dataTransfer;
    var plainFiles = (dt && dt.files && dt.files.length) ? dt.files : null;
    /* 句柄必须在事件同步阶段抓取，异步之后就失效了 */
    var pending = [];
    if (dt && dt.items) {
      for (var i = 0; i < dt.items.length; i++) {
        var it = dt.items[i];
        if (it.kind !== 'file' || !it.getAsFileSystemHandle) continue;
        try {
          var pr = it.getAsFileSystemHandle();
          if (pr) pending.push(pr);
        } catch (er) { }
      }
    }
    if (pending.length) {
      Promise.all(pending).then(function (hs) {
        var ents = [];
        for (var k = 0; k < hs.length; k++) {
          var h = hs[k];
          if (!h) continue;
          ents.push({ kind: h.kind === 'directory' ? 'dir' : 'file', handle: h, name: h.name });
        }
        if (ents.length) return loadFromEntries(ents, true);
        if (plainFiles) loadFiles(plainFiles);
      }).catch(function () {
        if (plainFiles) loadFiles(plainFiles);
      });
      return;
    }
    if (plainFiles) loadFiles(plainFiles);
  });

  /* 显示设置（坐标纠偏/描边开关/聚合开关已移除：均为固定自动行为） */
  var _bw = $('beamW');
  if (_bw) _bw.oninput = function (e) {
    STATE.beamW = parseInt(e.target.value, 10);
    var _bwv = $('bwVal');
  if (_bwv) _bwv.textContent = STATE.beamW + '°';
    scheduleDraw();
  };
  var _sr = $('siteR');
  if (_sr) _sr.oninput = function (e) {
    STATE.siteR = parseInt(e.target.value, 10);
    var _srv = $('srVal');
  if (_srv) _srv.textContent = STATE.siteR + ' px';
    scheduleDraw();
  };

  /* 地市筛选只保留顶部「地市」下拉（侧栏同名筛选已移除） */

  /* 统一搜索：经纬度 / 小区名 / CGI */
  function doJump() {
    var v = $('jump').value.trim();
    if (!v) return;
    var jtype = ($('jumpType') && $('jumpType').value) || 'auto';
    // 场景名称：搜边界层多边形属性
    if (jtype === 'scene') {
      var kw = v.toLowerCase();
      for (var vi = 0; vi < layers.length; vi++) {
        var vL = layers[vi];
        if (vL.kind !== 'vector' || !vL.visible || !vL.polygons) continue;
        for (var pi = 0; pi < vL.polygons.length; pi++) {
          var props = vL.polygons[pi].props || {};
          for (var pk in props) {
            if (String(props[pk]).toLowerCase().indexOf(kw) >= 0) {
              var vb = vL.polygons[pi]._bbox;
              if (vb) {
                var _vc = wgsMercToFrame((vb[0] + vb[2]) / 2, (vb[1] + vb[3]) / 2);   /* #3：_bbox 是 WGS84 帧，居中要换算到当前底图帧 */
                var cx = _vc[0], cy = _vc[1];
                var _pg = vL.polygons[pi];
                STATE.hlPoly = { L: vL, pg: _pg };
                if (STATE.sceneSel) { STATE.sceneSel = false; if (typeof ST !== 'undefined') ST.selScene = -1; }
                var _pprops = _pg.props || {};
                /* 优先用 name/NAME 字段，否则用匹配到的值 */
                var _sn = getSceneName(_pprops, vL);
                if (!_sn) {
                  /* 找第一个像名称的字段（非纯数字、非ID） */
                  for (var _sk in _pprops) {
                    var _sv = String(_pprops[_sk] || '');
                    if (_sv && !/^[\d\-\.]+$/.test(_sv) && _sv.length < 50) { _sn = _sv; break; }
                  }
                }
                STATE.sceneName = String(_sn || props[pk] || '');
                map.getView().animate({ center: [cx, cy], zoom: 15, duration: 400 });
                scheduleDraw();
                return;
              }
            }
          }
        }
      }
      showErr('没有找到区域场景名称：' + v);
      return;
    }
    // 1. 尝试经纬度（auto 或 ll）
    var m = (jtype === 'auto' || jtype === 'll') ? v.match(/(-?\d+(?:\.\d+)?)\s*[,，\s]\s*(-?\d+(?:\.\d+)?)/) : null;
    if (m) {
      var lon = parseFloat(m[1]), lat = parseFloat(m[2]);
      if (lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90) {
        setPin(lon, lat);
        map.getView().animate({
          center: [STATE.pin.mx, STATE.pin.my],   /* setPin 已按底图换算过 */
          zoom: Math.max(map.getView().getZoom(), 17),
          duration: 320
        });
        hideJumpResults();
        return;
      }
    }
    // 2. 先查精确匹配（哈希表，毫秒级；未建好时跳过走模糊）
    var kwLow = v.toLowerCase();
    var _foundExact = false;
    var _ratF = (typeof STATE !== 'undefined' && STATE.rat) ? STATE.rat : 'all';
    for (var li = 0; li < layers.length; li++) {
      var L = layers[li];
      if (!L.ok || L.kind !== 'site' || !L.visible || !L._nameMap || !L.mx || !L.my) continue;   /* 1229f C4 */
      if (_ratF === '4G' && L.rat !== '4G') continue;
      if (_ratF === '5G' && L.rat !== '5G') continue;
      var _idx = L._nameMap[kwLow];
      /* CGI 精确同样走哈希（auto/cgi 类型时）：此前完整 CGI 回车要掉进全量模糊扫描 */
      if (_idx === undefined && jtype !== 'cell' && L._cgiMap) _idx = L._cgiMap[kwLow];
      if (_idx !== undefined) {
        var x0 = L.mx[_idx], y0 = L.my[_idx];
        if (isFinite(x0) && isFinite(y0)) {
          STATE.hlCell = { L: L, i: _idx };
          try {
            map.getView().animate({ center: [x0, y0], zoom: 16, duration: 400 });
          } catch (e) {}
          hideJumpResults();
          _foundExact = true;
          break;
        }
      }
    }
    if (_foundExact) return;
    // 3. 模糊搜索（带上用户选的搜索类型，别混入另一类匹配）
    var res = searchCellsEx(v, 20, jtype);
    var exact = [];
    for (var ei = 0; ei < res.length; ei++) {
      var rn = String(res[ei].name || '').toLowerCase();
      var rc = String(res[ei].cgi || '').toLowerCase();
      if (rn === kwLow || rc === kwLow) exact.push(res[ei]);
    }
    if (exact.length === 1) {
      var r0 = exact[0];
      var x0 = (r0.L.mx && r0.L.my) ? r0.L.mx[r0.i] : NaN, y0 = (r0.L.mx && r0.L.my) ? r0.L.my[r0.i] : NaN;   /* 1229f C4 */
      if (isFinite(x0) && isFinite(y0)) {
        STATE.hlCell = { L: r0.L, i: r0.i };
        try {
          map.getView().animate({ center: [x0, y0], zoom: 16, duration: 400 });
        } catch (e) {}
        hideJumpResults();
        return;
      }
    }
    if (!res.length) {
      /* auto 类型：再试场景 */
      var _jtTmp = ($('jumpType') && $('jumpType').value) || 'auto';
      if (_jtTmp === 'auto') {
        var _sres = searchScenes(v, 5);
        if (_sres.length) {
          var _spg = _sres[0].pg, _sL = _sres[0].L;
          var _sb = _spg._bbox;
          if (_sb) {
            var _sc = wgsMercToFrame((_sb[0] + _sb[2]) / 2, (_sb[1] + _sb[3]) / 2);   /* #3：同上，auto 回退分支 */
            var _cx = _sc[0], _cy = _sc[1];
            STATE.hlPoly = { L: _sL, pg: _spg }; var _sp = _spg.props || {}; STATE.sceneName = getSceneName(_sp, _sL) || String(_sres[0].name || '');
            if (STATE.sceneSel) { STATE.sceneSel = false; if (typeof ST !== 'undefined') ST.selScene = -1; }
            try { map.getView().animate({ center: [_cx, _cy], zoom: 15, duration: 400 }); } catch (e) {}
            scheduleDraw();
            hideJumpResults();
            return;
          }
        }
      }
      /* 按类型+制式给具体提示 */
      var _jt2 = ($('jumpType') && $('jumpType').value) || 'auto';
      var _rat2 = (typeof STATE !== 'undefined' && STATE.rat) ? STATE.rat : 'all';
      var _ratTxt = _rat2 === '4G' ? '4G' : (_rat2 === '5G' ? '5G' : '');
      if (_jt2 === 'cell') showErr('没有找到' + _ratTxt + '小区名称：' + v);
      else if (_jt2 === 'cgi') showErr('没有找到' + _ratTxt + 'CGI：' + v);
      else if (_jt2 === 'scene') showErr('没有找到区域场景名称：' + v);
      else if (_jt2 === 'll') showErr('经纬度格式不对，示例：87.48,43.92');
      else showErr('没有找到匹配的小区/CGI/区域场景名称：' + v);
      hideJumpResults();
      return;
    }
    showJumpResults(res, v);
  }
  $('btnJump').onclick = doJump;
  $('jump').onkeydown = function (e) { if (e.key === 'Enter') doJump(); };
  /* 输入时防抖模糊搜索（不点搜索也出下拉） */
  var _jumpDeb = null;
  $('jump').oninput = function () {
    if (_jumpDeb) clearTimeout(_jumpDeb);
    var v = $('jump').value.trim();
    if (v.length < 2) { hideJumpResults(); return; }
    var jt = ($('jumpType') && $('jumpType').value) || 'auto';
    if (jt === 'll') { hideJumpResults(); return; }
    _jumpDeb = setTimeout(function () {
      var res;
      if (jt === 'scene') {
        res = searchScenes(v, 20).map(function (r) {
          return { scene: true, L: r.L, pg: r.pg, name: r.name };
        });
      } else if (jt === 'auto') {
        res = searchCellsEx(v, 15, jt);
        var sres = searchScenes(v, 5).map(function (r) {
          return { scene: true, L: r.L, pg: r.pg, name: r.name };
        });
        res = res.concat(sres);
      } else {
        res = searchCellsEx(v, 20, jt);
      }
      showJumpResults(res, v);
    }, 350);
  };
  /* 点击空白处关闭搜索结果下拉 */
  document.addEventListener('click', function (e) {
    var box = document.getElementById('jumpResults');
    if (!box || box.style.display === 'none') return;
    var t = e.target;
    if (t.closest && (t.closest('#jumpResults') || t.closest('#jump') || t.closest('#btnJump'))) return;
    box.style.display = 'none';
  });
  $('btnPinClear').onclick = function () {
    var hadHl = !!STATE.hlCell || !!STATE.hlPoly;
    var hadPin = !!STATE.pin;
    STATE.hlCell = null;
    STATE.hlPoly = null; STATE.sceneName = null; STATE.sceneSel = false;
    STATE.polyPts = []; STATE.polyDone = false; STATE.polyRings = null;
    STATE.selBox = null; STATE.selCircle = null; STATE.selStats = null;
    if (typeof ST !== 'undefined') ST.selScene = -1;
    try { updateToolPanel(); } catch (e) {}
    STATE.pin = null;
    var ji = $('jump');
    if (ji) ji.value = '';
    if (_jumpDeb) { clearTimeout(_jumpDeb); _jumpDeb = null; }
    hideJumpResults();
    // 直接清 2D 覆盖层并重绘
    try {
      var _cv = document.getElementById('pts');
      if (_cv) {
        var _cx = _cv.getContext('2d');
        _cx.setTransform(1, 0, 0, 1, 0, 0);
        _cx.clearRect(0, 0, _cv.width, _cv.height);
      }
    } catch (e) {}
    if (!hadPin && !hadHl) showErr('当前地图上没有定位标记');
    // 强制完整重绘，确保高亮清除后图层正常显示
    try { drawAll(); } catch (e) {}
    scheduleDraw();
  };
  /* 报错弹窗的关闭 X */
  $('errX').onclick = hideErr;
  /* 会话状态：移动/缩放地图、关页时保存，下次打开恢复 */
  map.on('moveend', function () { saveViewState(); });
  global.addEventListener('beforeunload', function () {
    if (!_vsSkipUnload) saveViewState(true);   /* #29：清缓存后跳过关页保存，否则复活已清的视图设置 */
    /* 刷新待写入的防抖缓存 */
    if (_rscTimer) { clearTimeout(_rscTimer); _rscTimer = null; refreshSessionCacheNow(); }
    /* 1229f B10：属性/选小区改动在 600ms 防抖内关页也要 flush（卸载期异步写不保证落盘，
       visibilitychange 切后台时提前 flush 是主防线，这里兜底） */
    if (_uiTimer) { clearTimeout(_uiTimer); _uiTimer = null; updateCacheUi(); }
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' && _uiTimer) {
      clearTimeout(_uiTimer); _uiTimer = null; updateCacheUi();   /* 1229f B10 */
    }
  });

  /* 图例：拖动 / 缩放 / 折叠 / 重置 */
  initLegendBox();
  $('popClose').onclick = hidePopup;

  /* 面板开合：宽度过渡 + 逐帧同步地图尺寸，避免黑边与跳变 */
  var panelAnim = null;
  $('btnFold').onclick = function () {
    var p = $('panel'), btn = this;
    var collapsing = !p.classList.contains('hide');
    var reduce = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var dur = reduce ? 0 : 300;

    p.classList.toggle('hide', collapsing);
    document.getElementById('app').classList.toggle('panelopen', !collapsing);
    btn.classList.toggle('closed', collapsing);
    btn.title = collapsing ? '展开左侧面板' : '收起左侧面板';
    saveViewState();

    /* 布局正在变，弹窗的像素锚点已失效：直接关掉，避免残留/闪动 */
    hidePopup();

    /* 面板现在是"浮层"，收起靠 transform 左移，**地图容器尺寸完全不变**。
       所以这里不需要逐帧 updateSize，也不需要降采样——
       原来是"面板挤地图"，动画期间地图不断变宽，OL 要去取新区域的瓦片，
       瓦片到位前右侧会露出 --mapbg 的空白带（浅色白、深色黑）。
       现在地图始终满宽，瓦片早就加载好，问题从根上消失。 */
    if (panelAnim) { cancelAnimationFrame(panelAnim); panelAnim = null; }
    STATE.fastDraw = false;
  };

  /* 键盘 */
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') hidePopup();
  });
}

/* ============================ 15. 屏幕自适应 ============================ */

function initResponsive() {
  var rt = null;

  function onViewportChange() {
    /* 拖动窗口时临时关掉面板宽度过渡，避免面板滞后于视口 */
    var p = document.getElementById('panel');
    if (p) {
      p.style.transition = 'none';
      clearTimeout(rt);
      rt = setTimeout(function () { p.style.transition = ''; }, 150);
    }
    if (map) {
      map.updateSize();          /* OL 靠 ResizeObserver 也会触发，这里保证即时 */
      scheduleDraw();
    }
  }
  global.addEventListener('resize', onViewportChange);
  global.addEventListener('orientationchange', onViewportChange);

  /* 外接显示器 / 跨屏拖动时，逻辑尺寸可能不变但 DPR 变了，
     需要按新 DPR 重建画布位图，否则点位会发虚 */
  var mq = null;
  function onDPR() {
    bindDPR();
    if (map) { map.updateSize(); scheduleDraw(); }
  }
  function bindDPR() {
    if (!global.matchMedia) return;
    if (mq) {
      if (mq.removeEventListener) mq.removeEventListener('change', onDPR);
      else if (mq.removeListener) mq.removeListener(onDPR);
    }
    mq = global.matchMedia('(resolution: ' + (global.devicePixelRatio || 1) + 'dppx)');
    if (mq.addEventListener) mq.addEventListener('change', onDPR);
    else if (mq.addListener) mq.addListener(onDPR);
  }
  bindDPR();
}

/* ============================ 16. 启动 ============================ */

/* 站点计算 Worker（城市索引、GL 数组构建，避免阻塞主线程） */
var siteWorker = null, siteWorkerSeq = 0, siteWorkerPending = {};
/* 主线程视角的 Worker 坐标缓存表：key（含图层 id 与 _coordVer）→ 1 表示 Worker 已留存该层坐标数组 */
var workerHasCoord = {};
function getSiteWorker() {
  if (siteWorker) return siteWorker;
  try {
    // Worker 与主脚本同目录：rebuild 版固定为 worker.js
    var workerUrl = 'worker.js?v=1229g';

    siteWorker = new Worker(workerUrl);
    workerHasCoord = {};   /* 新 Worker 实例缓存是空的：旧标记作废，首次重建自动整包发送 */
    siteWorker.onmessage = function (e) {
      var msg = e.data;
      var cb = siteWorkerPending[msg.id];
      if (cb) { delete siteWorkerPending[msg.id]; cb(msg); }
    };
    siteWorker.onerror = function (e) {
      console.warn('siteWorker error', e);
      siteWorker = null;
    };
  } catch (e) {
    console.warn('Worker 不可用，回退主线程', e);
    siteWorker = null;
  }
  return siteWorker;
}
function workerCall(type, payload, transfer) {
  return new Promise(function (resolve) {
    var w = getSiteWorker();
    if (!w) { resolve({ error: 'no worker' }); return; }
    var id = ++siteWorkerSeq;
    var done = false;
    var timer = setTimeout(function () {
      if (!done) {
        done = true;
        delete siteWorkerPending[id];
        resolve({ error: 'worker timeout' });
      }
    }, 30000);   /* 30 秒超时，回退主线程 */
    siteWorkerPending[id] = function (msg) {
      if (!done) { done = true; clearTimeout(timer); resolve(msg); }
    };
    try {
      w.postMessage(Object.assign({ type: type, id: id }, payload), transfer || []);
    } catch (e) {
      if (!done) { done = true; clearTimeout(timer); delete siteWorkerPending[id]; resolve({ error: String(e) }); }
    }
  });
}

/* 底图坐标系变了（高德 GCJ-02 ↔ 天地图 CGCS2000）：所有已加载图层的投影都要重算。
   新导入的数据不用管——projectLayer 每次都读 STATE.crsMode，天然跟随。
   这里的重算是为了已经在图上的图层，栅格百万行会明显停顿，给居中进度条。 */
var _reprojBusy = false, _reprojAgain = false;
async function reprojectAll() {
  /* 1229f C11：重入合并——上一轮没跑完又切底图，只记待重跑，跑完按最新坐标系再来一轮，
     不让两轮投影交错把旧帧坐标装回去 */
  if (_reprojBusy) { _reprojAgain = true; return; }
  _reprojBusy = true;
  try { await doReprojectAll(); }
  finally {
    _reprojBusy = false;
    if (_reprojAgain) { _reprojAgain = false; reprojectAll(); }
  }
}
async function doReprojectAll() {
  /* 1106o：图钉也要跟着重算。setPin 存的 mx/my 是按旧底图换算的，
     只重投影图层不管图钉，切底图后图钉会留在旧坐标系里偏两三百米，
     必须重搜一次才纠回来。lon/lat 存的是 WGS84，直接重调 setPin 即可。 */
  if (STATE.pin && typeof setPin === 'function') {
    try { setPin(STATE.pin.lon, STATE.pin.lat); } catch (e) { }
  }
  /* 边界层不走 projectLayer，清掉墨卡托缓存即可，下次绘制按新坐标系重建 */
  var vi;
  for (vi = 0; vi < layers.length; vi++) {
    var VL = layers[vi];
    if (VL.kind === 'vector' && VL.polygons) {
      for (var pj = 0; pj < VL.polygons.length; pj++) VL.polygons[pj]._ringsMerc = null;
    }
  }
  var todo = layers.filter(function (L) { return L.ok && L.kind !== 'vector'; });
  if (!todo.length) {
    scheduleDraw(); scheduleLabels();
    if (currentSel()) { try { applySelection(); } catch (e) { } }   /* 1229f C11：只有边界层时选区统计也要按新帧刷新 */
    return;
  }
  busy('正在按底图坐标系校正数据…');
  busyPct(0, '共 ' + todo.length + ' 个图层');
  for (var i = 0; i < todo.length; i++) {
    var L = todo[i];
    busyPct(i / todo.length, '校正 ' + (i + 1) + ' / ' + todo.length + '：' + L.name);
    await yieldFrame();
    try {
      await projectLayerAsync(L);
      if (L.kind === 'grid') {
        rebuildBuckets(L, true);
        await yieldFrame();
        try { await buildGridGLAsync(L); } catch (e) { L.glOk = false; }
      } else if (L.kind === 'site') {
        buildSiteColors(L);
        try { await buildSiteGL(L); } catch (e) { L.siteGlOk = false; }
      }
    } catch (e) { }
  }
  busyOff();
  scheduleDraw();
  scheduleLabels();
  if (currentSel()) { try { applySelection(); } catch (e) { } }
}

function boot() {
  initMap();
  bindLabelMapEvents();   /* 注记跟着地图平移/缩放刷新，必须在 initMap 之后 */
  bindUI();
  initTopbarPopMutex();
  bindRatToggle();
  initStatsPanel();
  initFieldPop();
  bindFoldAll();
  bindPopupResize('popup');
  bindPopupResize('tkPop');
  bindPopupResize('fieldPop');
  getSiteWorker();   /* 预热 Worker */
  initTheme();
  initResponsive();
  renderLayerList();
  renderLegend();
  rebuildBase();
  var _vsBoot = readViewState();
  if (_vsBoot && _vsBoot.c && isFinite(_vsBoot.z)) applyMapView(_vsBoot);
  else { map.getView().setCenter(wgsMercToFrame(lonToMercX(87.6), latToMercY(43.8))); map.getView().setZoom(6); }   /* #3：默认中心是 WGS84 经纬度，高德下要换算成 GCJ 帧 */
  if (!STATE.tk) {
    setTimeout(function () {
      var sec = document.getElementById('secTdt');
      if (sec) sec.open = true;
      showErr('还没有天地图密钥：在左侧「天地图密钥」里填入 key 后底图才会显示，数据图层不受影响。');
    }, 500);
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}

/* 调试/自动化测试钩子 */
if (typeof window !== 'undefined') {
  window.__viewer = {
    loadFiles: loadFiles,
    layers: layers,
    STATE: STATE,
    map: function () { return map; },
    selected: function () { return selected; },
    drawAll: drawAll,
    rebuildBuckets: rebuildBuckets,
    applySelection: applySelection,
    saveViewState: saveViewState,
    refreshSessionCache: refreshSessionCache,
    idbGetCache: idbGetCache,
    restoreFromCache: restoreFromCache,
    removeLayer: removeLayer,
    clearAllLayers: clearAllLayers,
    fitLayer: fitLayer,
    fitToBox: fitToBox,
    fitCitySelection: fitCitySelection,
    lastCityBox: null,   /* fitCitySelection 每次写入，供自动化断言盒子 */
    layerBox: layerBox,
    showPopup: showPopup,
    hidePopup: hidePopup,
    tdtUrl: tdtUrl,
    src: {
      ok: FSA_OK,
      idbSet: idbSet,
      idbGet: idbGet,
      idbDel: idbDel,
      bar: updateRestoreBar,
      entries: function () { return srcEntries; },
      setEntries: function (v) { srcEntries = v || []; }
    }
  };
}

/* 供 Node 端测试 */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    parseDelimited: parseDelimited,
    splitRow: splitRow,
    scanFloat: scanFloat,
    bandOf: bandOf,
    bandOfSINR: bandOfSINR,
    bandOfCov: bandOfCov,
    bandCountOf: bandCountOf,
    GRID_MODES: GRID_MODES,
    STATE: STATE,
    rebuildBuckets: rebuildBuckets,
    gcj02ToWgs84: gcj02ToWgs84,
    wgs84ToGcj02: wgs84ToGcj02,
    classifyLayer: classifyLayer,
    ChunkStore: ChunkStore
  };
}


/* ========== 场景指标统计（统计面板：选图层 → 搜场景查询/清除 → 导出） ========== */
var ST = { layerId: -1, selScene: -1, busy: false };
var LAST_STAT = null;   /* 最近一次统计的逐场景结果 { L, rows:[{idx,cov,poor,total}] }，供排行榜用 */

function stVectorLayerIdxs() {
  var out = [];
  for (var i = 0; i < layers.length; i++) {
    var L = layers[i];
    if (L.kind === 'vector' && L.ok && L.polygons && L.polygons.length) out.push(i);
  }
  return out;
}

function stCityName(props) {
  if (!props) return '';
  /* 与地市匹配同口径：CITYID 优先换名（查不到名不输出数字），
     否则认城市字段（F/CITY* 或中文「地州/地市/城市」） */
  var nameKey = null;
  for (var k in props) {
    if (/cityid/i.test(k)) {
      var cid = String(props[k] == null ? '' : props[k]).trim();
      if (cid && CITY_NAMES[cid]) return CITY_NAMES[cid];
    }
    if (nameKey === null) {
      var kl = k.toLowerCase();
      if (kl === 'f' || kl === 'city' || kl === 'cityname' || kl.indexOf('city') === 0 ||
          kl.indexOf('地州') >= 0 || kl.indexOf('地市') >= 0 || kl.indexOf('城市') >= 0) nameKey = k;
    }
  }
  if (nameKey) return String(props[nameKey] == null ? '' : props[nameKey]).trim();
  return '';
}

function stRangeStr(bb) {
  if (!bb) return '';
  var a = mercToLonLat(bb[0], bb[1]), b = mercToLonLat(bb[2], bb[3]);
  return a[0].toFixed(4) + ',' + a[1].toFixed(4) + ' ~ ' + b[0].toFixed(4) + ',' + b[1].toFixed(4);
}

/* 单个点在环内（射线法），stPolyAreaKm2 判断环的嵌套层级用 */
function stPointInRing(x, y, ring) {
  var ins = false;
  for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) ins = !ins;
  }
  return ins;
}

/* 球面多边形面积（km²）。参数可以是单环（点数组）或多环数组。
   多部件（MultiPolygon）的各部件累加，不再只算第一块；
   洞按 even-odd 判嵌套层级扣减，不依赖环的绕向——数据方向不规范也不会把洞加成实心。 */
function stPolyAreaKm2(rings) {
  if (!rings || !rings.length) return 0;
  /* 传进来的是单个环（[[x,y],...]）时包一层，兼容旧调用 */
  if (typeof rings[0][0] === 'number') rings = [rings];
  var R = 6371000, parts = [];
  for (var ri = 0; ri < rings.length; ri++) {
    var ring = rings[ri];
    if (!ring || ring.length < 3) { parts.push(0); continue; }
    var prev = null, a2 = 0;
    for (var i = 0; i <= ring.length; i++) {
      var p = ring[i % ring.length];
      var ll = mercToWgs(p[0], p[1]);   /* 1229f C7：高德帧环先反解 GCJ，导出面积不随底图漂移 */
      if (prev) {
        var dLon = (ll[0] - prev[0]) * Math.PI / 180;
        a2 += dLon * (Math.sin(prev[1] * Math.PI / 180) + Math.sin(ll[1] * Math.PI / 180)) / 2;
      }
      prev = ll;
    }
    parts.push(Math.abs(a2));
  }
  var total = 0;
  for (var k = 0; k < rings.length; k++) {
    if (!parts[k]) continue;
    var pt = rings[k][0];
    var depth = 0;
    for (var j = 0; j < rings.length; j++) {
      if (j === k || !parts[j]) continue;
      if (stPointInRing(pt[0], pt[1], rings[j])) depth++;
    }
    total += (depth % 2 === 0) ? parts[k] : -parts[k];
  }
  return Math.abs(total) * R * R / 1e6;
}

/* 跨全部环 even-odd：多部件场景每个外环都算、带洞场景洞内不算（与地图拾取 ptInPoly 同口径） */
function stInRing(x, y, rings) {
  var ins = false;
  for (var ri = 0; ri < rings.length; ri++) {
    var ring = rings[ri];
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) ins = !ins;
    }
  }
  return ins;
}

function initStatsPanel() {
  var q = document.getElementById('stQuery');
  if (!q || q._stInit) return;
  q._stInit = true;
  var search = document.getElementById('stSearch');
  q.onclick = function () { stDoQuery(); };
  if (search) search.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); stDoQuery(); } };
  /* 输入时防抖模糊建议（与左侧定位搜索一致的体验）：不点查询也出下拉，点建议直接选中场景 */
  var _stDeb = null;
  if (search) search.oninput = function () {
    if (_stDeb) clearTimeout(_stDeb);
    var v0 = search.value.trim();
    if (v0.length < 2) {
      var l0 = document.getElementById('stList');
      if (l0) l0.style.display = 'none';
      return;
    }
    _stDeb = setTimeout(function () {
      if (ST.busy) return;
      if (!stEnsureLayer()) return;
      var kw = search.value.trim();
      if (kw.length < 2) return;
      var hits = stFindScenes(kw);
      var list = document.getElementById('stList');
      if (!hits.length) { list.style.display = 'none'; return; }
      var L = layers[ST.layerId];
      var html = '', MAX = 30;
      for (var i = 0; i < Math.min(hits.length, MAX); i++) {
        var pg = L.polygons[hits[i]];
        var _snm = getSceneName(pg.props || {}, L) || ('场景 ' + (hits[i] + 1));
        html += '<div class="st-item" data-i="' + hits[i] + '" title="' + esc(_snm) + '"><span class="st-city">'
          + esc(stCityName(pg.props || {})) + '</span>'
          + esc(_snm) + '</div>';
      }
      if (hits.length > MAX) html += '<div class="st-empty">共 ' + hits.length + ' 个匹配，仅显示前 ' + MAX + ' 个</div>';
      list.innerHTML = html;
      list.style.display = '';
      Array.prototype.forEach.call(list.querySelectorAll('.st-item'), function (el) {
        el.onclick = function () {
          list.style.display = 'none';
          stSelectScene(parseInt(el.getAttribute('data-i'), 10));
        };
      });
    }, 350);
  };
  document.getElementById('stClear').onclick = function () { stDoClear(false); };
  document.getElementById('stExport').onclick = function () {
    /* 1107f：导出按勾选走路——
       ① 边界＋工参都勾选 → 边界内小区清单（带场景列）；栅格勾选 → 统计指标；
          两者都有 → 一个工作簿多 sheet（小区清单＋统计指标）。
       ② 新规则不适用 → 原三路：统计查中的场景 → 该场景栅格统计；
          地图上有手动框选 → 选区内小区清单；都没有 → 统计图层全部场景栅格统计。
       注意：新规则适用时手动框选不参与（框选导出只在新规则不适用时走原路）。 */
    var hasB = false, hasS = false, hasG = false;
    if (stEnsureLayer()) {
      var _bl = layers[ST.layerId];
      hasB = !!(_bl && _bl.visible);
    }
    for (var li = 0; li < layers.length; li++) {
      var _L = layers[li];
      if (!_L.ok || !_L.visible) continue;
      if (_L.kind === 'site') hasS = true;
      if (_L.kind === 'grid') hasG = true;
    }
    /* 1229f D2：勾了栅格但无可用边界时不再劫持导出——有框选就导框选小区，
       没框选明示两条出路，不再只报「未选择边界图层」 */
    if (hasG && !hasB) {
      if (currentSel()) { exportSelection(); return; }
      showErr('勾选了栅格图层但没有可用的边界图层：勾选一个边界图层可导出场景统计，或在地图上框选后导出框选内小区');
      return;
    }
    if ((hasB && hasS) || hasG) { exportByChecked(hasB && hasS, hasG); return; }
    if (STATE.sceneSel && ST.selScene >= 0) { stExport(false); return; }
    if (currentSel()) { exportSelection(); return; }
    stExport(true);
  };
  /* 栅格模块（1107e）：统计区里的按小区筛选 */
  var gcb = document.getElementById('gridCellBtn');
  if (gcb && !gcb._gcpInit) {
    gcb._gcpInit = true;
    gcb.onclick = function (e) { e.stopPropagation(); gcpTogglePanel(); };
    var gcs = document.getElementById('gcpSearch');
    if (gcs) {
      var _gcpDeb = null;
      gcs.oninput = function () {
        if (_gcpDeb) clearTimeout(_gcpDeb);
        _gcpDeb = setTimeout(function () { gcpRenderSug(); }, 150);
      };
      gcs.onkeydown = function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          var first = document.querySelector('#gcpSug .gcp-sug-it');
          if (first) gcpSelectCell(first.textContent);
        }
      };
      gcs.onfocus = function () { gcpRenderSug(); };
    }
    var gcc = document.getElementById('gcpClear');
    if (gcc) gcc.onclick = function () { gcpClearCell(); };
    document.addEventListener('click', function (e) {
      var p = document.getElementById('gridCellPanel');
      if (!p || !p.classList.contains('show')) return;
      /* 只响应真实用户点击：XLSX.writeFile 触发下载时会在 body 上合成一次 a.click()，
         那次点击也会冒泡到 document，目标不在面板里、会把面板误关。isTrusted 区分两者。 */
      if (!e.isTrusted) return;
      /* 不能只看 e.target.closest：点图层行/候选行时 onclick 里先重建了 innerHTML，
         目标节点已脱离文档，closest 找不回面板、会误关。composedPath 是派发时算好的
         原始路径，脱离后仍含面板。 */
      var path = (e.composedPath && e.composedPath()) || [];
      for (var k = 0; k < path.length; k++) {
        if (path[k] === p) return;
        if (path[k] && path[k].id === 'gridCellBtn') return;
      }
      if (e.target.closest && (e.target.closest('#gridCellPanel') || e.target.closest('#gridCellBtn'))) return;
      p.classList.remove('show');   /* 1107o：关闭走 .show，带淡出动画 */
    });
  }
  initStLayerDropdown();
  document.addEventListener('click', function (e) {
    var list = document.getElementById('stList');
    if (list && list.style.display !== 'none' && !(e.target.closest && e.target.closest('#statsBox'))) list.style.display = 'none';
  });
}

function initStLayerDropdown() {
  var box = document.getElementById('stLayerBox');
  var btn = document.getElementById('stLayerBtn');
  if (!box || !btn) return;
  function close() { box.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); }
  btn.onclick = function (e) {
    e.stopPropagation();
    stRefreshLayers();
    var open = box.classList.toggle('open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  document.addEventListener('click', function () { if (box.classList.contains('open')) close(); });
}

/* ---- 栅格模块：按小区筛选采样点（1107e） ---- */
/* 小区单选存在 L.cellSel = {col, val} 上（data.js），与 L.filters 独立共存：
   matchConds 里先判小区再判筛选条件；清除单选只删 cellSel，原筛选一字不动。
   刷新走筛选页改筛选同一条路径：rebuildBuckets(L, true) → buildGridGLAsync → applySelection → 重绘。
   单选＋清除，不做“最近选过的小区”列表（用户 2026-12-03 定）。 */
var _gcp = { layerIdx: -1, loading: false };

function gcpGridLayers() {
  var out = [];
  for (var i = 0; i < layers.length; i++) {
    var L = layers[i];
    if (L && L.ok && L.kind === 'grid' && L.visible && L.ds) out.push(i);
  }
  return out;
}
function gcpCurLayer() {
  var L = layers[_gcp.layerIdx];
  return (L && L.kind === 'grid') ? L : null;
}
/* 给栅格层解析名称列（建层时只给工参层设了 nameCol，栅格层这里现认；
   小区名/CGI/ECI 任一种都行，列名不在别名表里就认不出来、等用户再补）。
   列名只记在 L._gcpNameCol 上、不写 L.nameCol：写 L.nameCol 会改动图层属性弹窗
   「名称」页的下拉预填（T.nameField 取 L.nameCol），属于既有行为，1107e 不碰。 */
function gcpNameCol(L) {
  if (!L || !L.ds) return null;
  if (L._gcpNameCol) return L._gcpNameCol;
  var c = null;
  try {
    if (typeof pickNameColumn === 'function') c = pickNameColumn(L.ds);
    if (!c && typeof pickColumn === 'function') c = pickColumn(L.ds.columns, ALIAS.name);
  } catch (e) { c = null; }
  if (c) L._gcpNameCol = c;
  return c || null;
}
/* 去重小区列表：懒加载、按层缓存（列文本走 ds.columnText 的列缓存）。
   同一趟扫描顺带记每个小区的经纬度包围盒（L._cellBbox，WGS84 度数，
   1107i 选小区后自动缩放用），选小区时只查缓存、不再全表扫。
   L._cellListMs 记本次构建耗时（毫秒，含 columnText 与包围盒累加），供测试与汇报核对。 */
function gcpCellList(L) {
  var col = gcpNameCol(L);
  if (!col) return null;
  if (L._cellList && L._cellListCol === col) return L._cellList;
  var t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : 0;
  var arr = null;
  try { arr = L.ds.columnText(col); } catch (e) { arr = null; }
  if (!arr) return null;
  var lonA = (L.ds.num && L.lonCol) ? L.ds.num[L.lonCol] : null;
  var latA = (L.ds.num && L.latCol) ? L.ds.num[L.latCol] : null;
  var seen = {}, out = [], bb = {};
  for (var i = 0; i < arr.length; i++) {
    var s = String(arr[i] == null ? '' : arr[i]).trim();
    if (lonA && latA) {
      var lo = lonA[i], la = latA[i];
      if (isFinite(lo) && isFinite(la)) {
        var b = bb[s];
        if (!b) bb[s] = [lo, la, lo, la];
        else {
          if (lo < b[0]) b[0] = lo;
          if (la < b[1]) b[1] = la;
          if (lo > b[2]) b[2] = lo;
          if (la > b[3]) b[3] = la;
        }
      }
    }
    if (!s || seen[s]) continue;
    seen[s] = 1; out.push(s);
  }
  out.sort();
  L._cellList = out; L._cellListCol = col;
  L._cellBbox = bb; L._cellBboxCol = col;
  L._cellListMs = t0 ? Math.round(performance.now() - t0) : 0;
  return out;
}
/* 某小区的采样点经纬度包围盒 [minLon, minLat, maxLon, maxLat]（WGS84 度数），
   只查 gcpCellList 同趟建好的缓存；未建或该小区 0 行时返回 null，
   调用方不移图、不报错（不现扫，避免 1500 万行时选小区卡住）。 */
function gcpCellBbox(L, val) {
  if (!L || !L.ds || val == null) return null;
  var col = gcpNameCol(L);
  if (!col || !L._cellBbox || L._cellBboxCol !== col) return null;
  var b = L._cellBbox[String(val)];
  return b ? b.slice() : null;
}
function gcpRenderLayers() {
  var box = document.getElementById('gcpLayers');
  if (!box) return;
  var idxs = gcpGridLayers();
  if (!idxs.length) {
    box.innerHTML = '<div class="st-empty" style="padding:8px 10px">没有栅格图层</div>';
    return;
  }
  var h = '';
  idxs.forEach(function (li) {
    var L = layers[li];
    h += '<button type="button" class="gcp-layer' + (li === _gcp.layerIdx ? ' on' : '') + '" data-li="' + li + '">'
      + '<span class="gcp-lnm" title="' + esc(L.name || '') + '">' + esc(L.name || '') + '</span>'
      + '<span class="gcp-lct">' + (L.ds ? L.ds.n.toLocaleString('en-US') : 0) + ' 行' + (L.cellSel ? ' · 已筛小区' : '') + '</span></button>';
  });
  box.innerHTML = h;
  Array.prototype.forEach.call(box.querySelectorAll('.gcp-layer'), function (b) {
    b.onclick = function () { gcpSelectLayer(parseInt(b.getAttribute('data-li'), 10)); };
  });
}
function gcpSelectLayer(li) {
  var L = layers[li];
  if (!L || L.kind !== 'grid') return;
  _gcp.layerIdx = li;
  var col = gcpNameCol(L);
  var info = document.getElementById('gcpColInfo');
  var inp = document.getElementById('gcpSearch');
  if (inp) inp.value = (L.cellSel && L.cellSel.col === col) ? L.cellSel.val : '';
  if (!col) {
    if (info) info.textContent = '该栅格没有小区列，无法按小区筛选';
    if (inp) inp.disabled = true;
    gcpRenderSug();
    gcpRenderStats();
    gcpRenderLayers();
    return;
  }
  if (inp) inp.disabled = false;
  gcpRenderLayers();
  gcpRenderStats();
  var cached = (L._cellList && L._cellListCol === col);
  if (cached) {
    if (info) info.textContent = '按列：' + col + '（共 ' + L._cellList.length.toLocaleString('en-US') + ' 个小区）';
    gcpRenderSug();
    return;
  }
  if (info) info.textContent = '按列：' + col + '（正在读取小区列表…）';
  _gcp.loading = true;
  setTimeout(function () {
    _gcp.loading = false;
    var list = gcpCellList(L);
    if (_gcp.layerIdx !== li) return;   /* 期间切了层，本次结果丢弃 */
    if (info) {
      info.textContent = list
        ? '按列：' + col + '（共 ' + list.length.toLocaleString('en-US') + ' 个小区）'
        : '按列：' + col + '（小区列表读取失败）';
    }
    gcpRenderSug();
  }, 30);
}
function gcpRenderSug() {
  var box = document.getElementById('gcpSug');
  if (!box) return;
  var L = gcpCurLayer();
  var col = gcpNameCol(L);
  if (!L || !col) { box.innerHTML = ''; return; }
  var list = (L._cellList && L._cellListCol === col) ? L._cellList : null;
  if (_gcp.loading || !list) { box.innerHTML = ''; return; }
  var inp = document.getElementById('gcpSearch');
  var kw = (inp ? inp.value : '').trim().toLowerCase();
  var hits = [], total = 0, MAX = 50;
  for (var i = 0; i < list.length; i++) {
    if (!kw || list[i].toLowerCase().indexOf(kw) >= 0) {
      total++;
      if (hits.length < MAX) hits.push(list[i]);
    }
  }
  if (!hits.length) {
    box.innerHTML = '<div class="st-empty" style="padding:6px 10px">' + (kw ? '没有匹配的小区' : '该栅格没有小区') + '</div>';
    return;
  }
  var h = '';
  hits.forEach(function (v) {
    h += '<div class="st-item gcp-sug-it" title="' + esc(v) + '">' + esc(v) + '</div>';
  });
  if (total > hits.length) h += '<div class="st-empty">共 ' + total + ' 个匹配，仅显示前 ' + hits.length + ' 个</div>';
  box.innerHTML = h;
  Array.prototype.forEach.call(box.querySelectorAll('.gcp-sug-it'), function (el) {
    el.onclick = function () { gcpSelectCell(el.textContent); };
  });
}
/* 所选小区的统计：只按选中行算（小区 ∩ 原有筛选 ∩ 地市，与图上实际显示的点同口径） */
function gcpCellStats(L) {
  if (!L || !L.cellSel || !L.ds) return null;
  var ds = L.ds, n = ds.n;
  var nameArr = cellNameArr(L);
  if (!nameArr) return null;
  var val = L.cellSel.val;
  var rsrp = ds.num[L.rsrpCol] || null, sinr = ds.num[L.sinrCol] || null;
  var hasF = L.filters && L.filters.length > 0;
  var cityOk = (L.citySel !== '*' && L.cityIdx);
  var cityWant = cityOk ? parseInt(L.citySel, 10) : -1;
  var cnt = 0, sr = 0, nr = 0, ss = 0, ns = 0;
  for (var i = 0; i < n; i++) {
    if (nameArr[i] !== val) continue;
    if (cityOk && L.cityIdx[i] !== cityWant) continue;
    if (hasF && !matchConds(L, i)) continue;
    cnt++;
    if (rsrp && isFinite(rsrp[i])) { sr += rsrp[i]; nr++; }
    if (sinr && isFinite(sinr[i])) { ss += sinr[i]; ns++; }
  }
  return { count: cnt, rsrp: nr ? sr / nr : null, sinr: ns ? ss / ns : null };
}
function gcpRenderStats() {
  var box = document.getElementById('gcpStats');
  if (!box) return;
  var L = gcpCurLayer();
  if (!L || !L.cellSel) { box.innerHTML = ''; return; }
  var st = gcpCellStats(L);
  if (!st) { box.innerHTML = ''; return; }
  var h = '<div class="gcp-stat"><span>采样点数</span><b>' + st.count.toLocaleString('en-US') + '</b></div>'
    + '<div class="gcp-stat"><span>RSRP 均值</span><b>' + (st.rsrp == null ? '—' : st.rsrp.toFixed(2) + ' dBm') + '</b></div>';
  if (L.sinrCol) {
    h += '<div class="gcp-stat"><span>SINR 均值</span><b>' + (st.sinr == null ? '—' : st.sinr.toFixed(2) + ' dB') + '</b></div>';
  }
  box.innerHTML = h;
}
/* 小区单选生效：与筛选页改筛选同一条刷新路径（先同步重建桶跳过 GL，再异步重建 GL）。
   异步 GL 缓冲落地后再重绘：立即 scheduleDraw 会画到旧缓冲上（36 行残影），
   Worker 回来后没人再触发重绘、画面就一直是旧的。走 applyFieldPop 同一条规矩。 */
function gcpApplyCellSel(L) {
  if (!L) return;
  var _glJob = null;
  if (L.ok && L.buckets) {
    rebuildBuckets(L, true);   /* 桶里只剩选中小区的行：绘制/点选/统计/导出全部同口径 */
    try { _glJob = buildGridGLAsync(L); } catch (e) { L.glOk = false; }
    if (typeof currentSel === 'function' && currentSel() && typeof applySelection === 'function') applySelection();
    renderLayerList();
    if (typeof renderLegend === 'function') renderLegend();
  }
  scheduleCacheUi();
  if (_glJob && _glJob.then) {
    _glJob.then(function () { scheduleDraw(); }, function () { L.glOk = false; scheduleDraw(); });
  } else {
    scheduleDraw();
  }
}
/* 选小区后缩放到该小区所在区域（1107i 起）：
   1107k：中心取包围盒的 WGS84 中心、单点换算到帧坐标（角点平均在 4km 包围盒上偏 1.56 米）。
   1107l：上限与搜索下拉点击同级（16 级），不再顶到 17 级；点散的大区仍按包围盒 fit。
   1107n：改固定 14 级、不再 fit（用户拍板）。1107l 只降上限治不了点散的小区：
   fit 按小区全部采样点最外圈 min/max、无离群处理，H5H-0743 的 811 个点散在
   十几公里农田里、fit 缩到约 13-14 级，而直接搜索固定 16/17，两边差三四级。
   1107p：用户拍板搜索缩放全统一，小区全部固定 16 级——本函数 14 改 16。
   固定级别后每次距离一样，跟直接搜索一个做法；点散的采样点会出视野（同口径）。
   1107q：中心跟工参小区站址走（复用 1107j 的 gcpMatchSite 同名/CGI 匹配；
   无匹配时回落到采样点包围盒中心）。
   只在用户主动选小区时调用（gcpSelectCell，联想点选与回车都走它）；
   面板打开/切层/刷新恢复/清除都不调。 */
function gcpZoomToCell(L, duration) {
  if (!L || !L.cellSel || !L.ds || typeof map === 'undefined' || !map) return;
  var bb = gcpCellBbox(L, L.cellSel.val);
  if (!bb) return;   /* 包围盒未建或该小区 0 行：不移图、不报错 */
  var d = (duration === undefined) ? 350 : duration;
  /* 1107q：中心优先跟工参小区站址——复用 1107j 的 gcpMatchSite（同名/CGI 精确
     匹配，每层有缓存；随后的 gcpRefreshSiteLink 会复用同一份缓存）；
     同站多行取该站址，不同站取第一条匹配行（可预测）；无匹配时回落到
     采样点包围盒中心（现行行为）。站址按 view.js/drawSites 同口径读
     ds.num[lonCol/latCol]，WGS84 度数单点换算（1107k 算法）。 */
  var c = null;
  var m = null;
  try { m = gcpMatchSite(L.cellSel.val); } catch (e) { m = null; }
  if (m) {
    for (var li in m) {
      var SL = layers[li];
      var idx = m[li];
      if (!SL || !SL.ds || !idx || !idx.length) continue;
      var lonA = (SL.ds.num && SL.lonCol) ? SL.ds.num[SL.lonCol] : null;
      var latA = (SL.ds.num && SL.latCol) ? SL.ds.num[SL.latCol] : null;
      if (!lonA || !latA) continue;
      for (var k = 0; k < idx.length; k++) {
        var lo = lonA[idx[k]], la = latA[idx[k]];
        if (isFinite(lo) && isFinite(la)) { c = wgsMercToFrame(lonToMercX(lo), latToMercY(la)); break; }
      }
      if (c) break;
    }
  }
  if (!c) {
    var midLon = (bb[0] + bb[2]) / 2, midLat = (bb[1] + bb[3]) / 2;
    c = wgsMercToFrame(lonToMercX(midLon), latToMercY(midLat));
  }
  if (d > 0 && L.ds.n > SITE_FAST_LIMIT) d = 0;   /* heavy：无动画直接定位（fitToBox 同规则） */
  if (d > 0) {
    try { map.getView().animate({ center: c, zoom: 16, duration: d }); }
    catch (e) { map.getView().setCenter(c); map.getView().setZoom(16); }
  } else { map.getView().setCenter(c); map.getView().setZoom(16); }
}
function gcpSelectCell(val) {
  var L = gcpCurLayer();
  var col = gcpNameCol(L);
  if (!L || !col || val == null || val === '') return;
  L.cellSel = { col: col, val: String(val) };
  if (typeof ST !== 'undefined') ST.gen = (ST.gen || 0) + 1;   /* 1229b C2：计算中选小区作废在途统计导出 */
  var inp = document.getElementById('gcpSearch');
  if (inp) inp.value = String(val);
  gcpRenderSug();
  gcpApplyCellSel(L);
  gcpZoomToCell(L);   /* 1107i：只在主动选小区时缩放；恢复/切层/清除不走这里 */
  gcpRefreshSiteLink();   /* 1107j：联动工参高亮＋注记聚焦 */
  gcpRenderStats();
  gcpRenderLayers();
  gcpSyncBtn();
}
function gcpClearCell() {
  if (typeof ST !== 'undefined') ST.gen = (ST.gen || 0) + 1;   /* 1229b C2 */
  /* 1228a：清全部栅格层的选区（勾没勾都清）——面板只列勾选层，关层后当前层为空，
     只清当前层会让隐藏层的选区成孤儿、高亮与注记聚焦清不掉 */
  for (var i = 0; i < layers.length; i++) {
    var L = layers[i];
    if (L && L.kind === 'grid' && L.cellSel) {
      L.cellSel = null;   /* 只删单选，原有 L.filters 一字不动 */
      gcpApplyCellSel(L);
    }
  }
  var inp = document.getElementById('gcpSearch');
  if (inp) inp.value = '';
  gcpRefreshSiteLink();   /* 1107j：清掉高亮与注记聚焦（1228a 起全部栅格层选区一并清） */
  gcpRenderStats();
  gcpRenderLayers();
  gcpRenderSug();
  gcpSyncBtn();
}
/* ---- 栅格模块联动工参（1107j） ----
   选小区后到全部工参层找同名/CGI 的行：画搜索同款高亮圈、注记只留匹配行。
   高亮存 L.gcpHlIdx（每工参层一个行下标数组，与搜索 STATE.hlCell、选择 L.selIdx
   分开存，清联动时只清自己的）；注记聚焦复用同一份下标，drawLabels 里判（view.js）。
   匹配不看工参层勾选/筛选；清除/换选时按勾选着的栅格层的 cellSel 重新推导
   （多栅格层各选一小区时取并集；1228a 起隐藏层选区保留但不参与联动，
   关层高亮/聚焦自动失效、重开自动回来）。 */
function gcpMatchSite(val) {
  var v = String(val == null ? '' : val).trim();
  var out = {};
  if (!v) return out;
  var vl = v.toLowerCase();
  for (var li = 0; li < layers.length; li++) {
    var L = layers[li];
    if (!L || !L.ok || L.kind !== 'site' || !L.ds) continue;
    /* 按层缓存（键=选中值；索引数组引用变了说明名称列被改过重建，缓存失效重扫） */
    if (L._gcpMatchVal === v && L._gcpMatchIdx && L._gcpMatchLc === L._lcNames && L._gcpMatchCg === L._cgiArr) {
      out[li] = L._gcpMatchIdx; continue;
    }
    var t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : 0;
    var idx = [];
    var n = L.ds.n;
    var lc = L._lcNames || null, cg = L._cgiArr || null;
    if (lc || cg) {
      /* 名列用 buildNameIndex 预建的小写数组、CGI 用同批建的数组：列级直读，不逐行 ds.value */
      for (var i = 0; i < n; i++) {
        if (lc) {
          var s = lc[i];
          if (s === vl || (s && s.trim() === vl)) { idx.push(i); continue; }
        }
        if (cg) {
          var c = cg[i];
          if (c != null && String(c).trim() === v) idx.push(i);
        }
      }
    } else {
      var nmArr = null, cgArr = null;
      try { if (L.nameCol) nmArr = L.ds.columnText(L.nameCol); } catch (e) { nmArr = null; }
      try { if (L._cgiCol) cgArr = L.ds.columnText(L._cgiCol); } catch (e) { cgArr = null; }
      for (var j = 0; j < n; j++) {
        var nm = nmArr ? String(nmArr[j] == null ? '' : nmArr[j]).trim().toLowerCase() : '';
        if (nm && nm === vl) { idx.push(j); continue; }
        var cv = cgArr ? String(cgArr[j] == null ? '' : cgArr[j]).trim() : '';
        if (cv && cv === v) idx.push(j);
      }
    }
    L._gcpMatchVal = v; L._gcpMatchIdx = idx;
    L._gcpMatchLc = L._lcNames; L._gcpMatchCg = L._cgiArr;
    L._gcpMatchMs = t0 ? Math.round((performance.now() - t0) * 10) / 10 : 0;
    out[li] = idx;
  }
  return out;
}
/* 按勾选着的栅格层的 cellSel 重新推导联动状态：有选区→匹配行进 L.gcpHlIdx，
   无选区→全清。匹配 0 行时不高亮、注记保持原样（无聚焦）。
   1228a：只收 visible 且 ok 的栅格层（与 gcpGridLayers 同口径）——隐藏层选区
   保留但不参与联动，否则关层后高亮残留、注记聚焦压掉全部工参名字且清不掉。 */
function gcpRefreshSiteLink() {
  var sels = [];
  for (var gi = 0; gi < layers.length; gi++) {
    var G = layers[gi];
    if (G && G.kind === 'grid' && G.ok && G.visible && G.ds && G.cellSel && G.cellSel.val != null && String(G.cellSel.val) !== '') sels.push(String(G.cellSel.val));
  }
  for (var li = 0; li < layers.length; li++) {
    var L = layers[li];
    if (!L || L.kind !== 'site') continue;
    var idx = [];
    for (var k = 0; k < sels.length; k++) {
      var m = gcpMatchSite(sels[k]);
      var a = m[li];
      if (a && a.length) idx = idx.concat(a);
    }
    if (idx.length > 1) {   /* 同一行被名与 CGI 各命中一次、或两个选区撞同一行时去重 */
      var seen = {}, uq = [];
      for (var q = 0; q < idx.length; q++) { if (!seen[idx[q]]) { seen[idx[q]] = 1; uq.push(idx[q]); } }
      idx = uq;
    }
    L.gcpHlIdx = idx.length ? idx : null;
  }
  scheduleDraw();
  if (typeof scheduleLabels === 'function') scheduleLabels();
}
function gcpSyncBtn() {
  var b = document.getElementById('gridCellBtn');
  if (!b) return;
  var on = false;
  for (var i = 0; i < layers.length; i++) {
    /* 1228a：与联动同口径，只数勾选着的栅格层的选区 */
    if (layers[i] && layers[i].kind === 'grid' && layers[i].ok && layers[i].visible && layers[i].cellSel) { on = true; break; }
  }
  b.classList.toggle('on', on);
}
function gcpTogglePanel() {
  var p = document.getElementById('gridCellPanel');
  if (!p) return;
  if (p.classList.contains('show')) {
    p.classList.remove('show');
  } else {
    p.classList.add('show');
    gcpOpen();
  }
}
function gcpOpen() {
  var idxs = gcpGridLayers();
  if (!idxs.length) {
    _gcp.layerIdx = -1;
    gcpRenderLayers();
    var info0 = document.getElementById('gcpColInfo');
    if (info0) info0.textContent = '没有栅格图层';
    gcpRenderStats();
    return;
  }
  if (idxs.indexOf(_gcp.layerIdx) < 0) {
    var withSel = -1;
    for (var k = 0; k < idxs.length; k++) { if (layers[idxs[k]].cellSel) { withSel = idxs[k]; break; } }
    _gcp.layerIdx = withSel >= 0 ? withSel : idxs[0];
  }
  gcpSelectLayer(_gcp.layerIdx);
  gcpSyncBtn();
  gcpRefreshSiteLink();   /* 1107w：打开面板时按当前 cellSel 重新推导聚焦（缓存恢复后选区与注记一致） */
}

/* 1107t：导入完成时面板若开着，按打开面板同一路子刷新一遍（新层立刻进列表）；
   面板关着时什么也不做，下次打开自然是新的。只刷新面板，不动导入流程与缓存。 */
function gcpRefreshAfterImport() {
  gcpRefreshSiteLink();   /* 1107w：导入后按当前 cellSel 重新推导聚焦，防陈旧聚焦残留 */
  var p = document.getElementById('gridCellPanel');
  if (!p || !p.classList.contains('show')) return;
  gcpOpen();
}

/* 1228a：栅格层显隐变化（勾选开关/制式筛选/删层/缓存恢复）后统一走这里：
   联动按新显隐重推导、按钮态同步，面板开着时按打开面板同一路子刷新
   （当前层被关掉时面板切到别的勾选层或显示「没有栅格图层」）。 */
function gcpAfterVisChange() {
  gcpRefreshSiteLink();
  gcpSyncBtn();
  var p = document.getElementById('gridCellPanel');
  if (p && p.classList.contains('show')) gcpOpen();
}

function stEnsureLayer() {
  var idxs = stVectorLayerIdxs();
  if (!idxs.length) return false;
  if (ST.layerId >= 0 && layers[ST.layerId] && layers[ST.layerId].kind === 'vector') {
    /* 1229f D3：当前统计层未勾选、但另有勾选的边界层时切到勾选的那层，
       不再误报「未选择边界图层」；全都未勾时保持原指向（报错口径不变） */
    if (!layers[ST.layerId].visible) {
      for (var vi = 0; vi < idxs.length; vi++) {
        if (layers[idxs[vi]].visible) {
          ST.layerId = idxs[vi];
          ST.gen = (ST.gen || 0) + 1;
          stSyncLayerCur();
          break;
        }
      }
    }
    return true;
  }
  ST.layerId = idxs[0];
  stSyncLayerCur();
  return true;
}

function stSyncLayerCur() {
  var cur = document.getElementById('stLayerCur');
  var L = layers[ST.layerId];
  if (!L || L.kind !== 'vector') ST.layerId = -1;
  if (cur) cur.textContent = (ST.layerId >= 0 && layers[ST.layerId]) ? layers[ST.layerId].name : '统计';
}

function stShowStatus(html) {
  var list = document.getElementById('stList');
  if (!list) return;
  list.innerHTML = '<div class="st-empty" style="padding:9px 10px">' + html + '</div>';
  list.style.display = '';
}

function stInfoMsg() { /* 状态提示改走 stShowStatus（顶栏模块内） */ }

/* 这次统计会用到哪些栅格图层（勾选 + 制式匹配），给用户一个明确的"统计范围" */
function stGridScopeNames() {
  var ratWant = stRatWant();
  var out = [];
  for (var i = 0; i < layers.length; i++) {
    var g = layers[i];
    if (!g.ok || g.kind !== 'grid' || !g.visible || !g.ds) continue;
    if ((ratWant === '4G' || ratWant === '5G') && g.rat !== ratWant) continue;
    out.push(shortName(g.name));
  }
  return out;
}
/* 1229f D4：栅格勾了却进不了统计时区分原因，不再一律误报「未勾选栅格」 */
function stGridEmptyReason() {
  var ratWant = stRatWant();
  var checked = [], ratBad = [], notReady = [];
  for (var i = 0; i < layers.length; i++) {
    var g = layers[i];
    if (g.kind !== 'grid' || !g.visible) continue;
    checked.push(g);
    if ((ratWant === '4G' || ratWant === '5G') && g.rat !== ratWant) ratBad.push(g);
    else if (!g.ok || !g.ds || !g.mx || !g.my) notReady.push(g);
  }
  if (!checked.length) return '未勾选栅格图层';
  var parts = [];
  if (ratBad.length) parts.push('勾选的栅格与当前制式（' + ratWant + '）不匹配：' + ratBad.map(function (g) { return shortName(g.name); }).join('、'));
  if (notReady.length) parts.push('栅格尚未就绪（数据/坐标未加载完）：' + notReady.map(function (g) { return shortName(g.name); }).join('、'));
  return parts.length ? parts.join('；') : '勾选的栅格暂不可用';
}

function stRefreshLayers() {
  var pop = document.getElementById('stLayerPop');
  if (!pop) return;
  var idxs = stVectorLayerIdxs();
  pop.innerHTML = '<div class="dsel-h">统计图层（边界图层）</div>';
  /* 统计范围先摆出来：漏勾一个运营商或制式筛错了，这里一眼能看出来 */
  var _scope = stGridScopeNames();
  pop.innerHTML += '<div class="st-scope">' + (_scope.length
    ? '将统计栅格：' + _scope.join('、')
    : esc(stGridEmptyReason()) + '（只导出场景信息）') + '</div>';   /* 1229f D4 */
  if (!idxs.length) {
    pop.innerHTML += '<div class="st-empty" style="padding:8px 10px">未加载边界图层</div>';
    ST.layerId = -1;
    stSyncLayerCur();
    return;
  }
  if (ST.layerId < 0 || !layers[ST.layerId] || layers[ST.layerId].kind !== 'vector') ST.layerId = -1;
  idxs.forEach(function (li) {
    var L = layers[li];
    var b = document.createElement('button');
    b.type = 'button';
    var nm = document.createElement('span');
    nm.className = 'st-nm';
    nm.textContent = L.name;
    nm.title = L.name;
    var ct = document.createElement('span');
    ct.className = 'st-ct';
    ct.textContent = L.polygons.length + ' 个场景' + (L.visible ? '' : ' · 未显示');
    b.appendChild(nm);
    b.appendChild(ct);
    if (li === ST.layerId) b.classList.add('on');
    b.onclick = function (e) {
      e.stopPropagation();
      ST.layerId = li; ST.gen = (ST.gen || 0) + 1;
      stDoClear(false);
      stSyncLayerCur();
      document.getElementById('stLayerBox').classList.remove('open');
    };
    pop.appendChild(b);
  });
  stSyncLayerCur();
}

/* 在当前图层里按名称模糊找场景，返回 [idx] */
function stFindScenes(kw) {
  var L = layers[ST.layerId];
  if (!L || !L.polygons) return [];
  kw = (kw || '').trim().toLowerCase();
  var _cm = (STATE.cityFilter && STATE.cityFilter !== '*' && typeof vecCityMatcher === 'function')
    ? vecCityMatcher(L.polygons, CITY_NAMES[STATE.cityFilter] || STATE.cityFilter, STATE.cityFilter) : null;
  var out = [];
  for (var i = 0; i < L.polygons.length; i++) {
    if (L.polygons[i]._pass === false) continue;   /* 被筛选掉的场景不进统计查询 */
    if (_cm && !_cm(L.polygons[i].props || {})) continue;
    var nm = getSceneName(L.polygons[i].props || {}, L) || '';
    if (!kw || nm.toLowerCase().indexOf(kw) >= 0) out.push(i);
  }
  return out;
}

function stDoQuery() {
  if (ST.busy) { showErr('正在计算中，请等当前导出完成后再查询'); return; }
  if (!stEnsureLayer()) { showErr('先加载一个边界图层'); return; }
  var kw = document.getElementById('stSearch').value.trim();
  if (!kw) { showErr('先输入要查询的场景名称'); return; }
  var hits = stFindScenes(kw);
  var list = document.getElementById('stList');
  if (!hits.length) {
    list.style.display = 'none';
    showErr('没有找到场景：' + kw);
    return;
  }
  if (hits.length === 1) {
    list.style.display = 'none';
    stSelectScene(hits[0]);
    return;
  }
  /* 多个匹配：列出来点选 */
  var L = layers[ST.layerId];
  var html = '', MAX = 30;
  for (var i = 0; i < Math.min(hits.length, MAX); i++) {
    var pg = L.polygons[hits[i]];
    var _snm2 = getSceneName(pg.props || {}, L) || ('场景 ' + (hits[i] + 1));
    html += '<div class="st-item" data-i="' + hits[i] + '" title="' + esc(_snm2) + '"><span class="st-city">'
      + esc(stCityName(pg.props || {})) + '</span>'
      + esc(_snm2) + '</div>';
  }
  if (hits.length > MAX) html += '<div class="st-empty">共 ' + hits.length + ' 个匹配，仅显示前 ' + MAX + ' 个，请输入更完整的名称</div>';
  list.innerHTML = html;
  list.style.display = '';
  Array.prototype.forEach.call(list.querySelectorAll('.st-item'), function (el) {
    el.onclick = function () {
      list.style.display = 'none';
      stSelectScene(parseInt(el.getAttribute('data-i'), 10));
    };
  });
}

/* 选中单个场景：红色高亮 + 建选区出统计（原顶部搜场景的那套） */
function stSelectScene(si) {
  var L = layers[ST.layerId];
  if (!L || !L.polygons || !L.polygons[si]) return;
  var pg = L.polygons[si];
  /* 1229f B16：旧列表残留点击复核——已不在当前地市/被筛选掉的场景不选中 */
  if (pg._pass === false) return;
  var _vcSt = (typeof vecCitySelOf === 'function') ? vecCitySelOf(L) : null;
  if (_vcSt && _vcSt.on && !_vcSt.match(pg.props || {})) return;
  vRingsOf(pg);
  ST.selScene = si;
  STATE.hlPoly = { L: L, pg: pg };
  STATE.sceneName = getSceneName(pg.props || {}, L) || ('场景 ' + (si + 1));
  var bb = frameBboxOf(pg._bbox || polyBBoxMerc(pg));   /* #3：_bbox 是 WGS84 帧，fit 要换算到当前底图帧 */
  if (bb) {
    /* 1107p：场景固定 15 级（用户拍板搜索缩放全统一）；中心取帧包围盒中心，
       与搜索场景居中同口径（1107k 级约 1–2 米偏差在 15 级下不可见，不单点换算） */
    var _ccx = (bb[0] + bb[2]) / 2, _ccy = (bb[1] + bb[3]) / 2;
    try { map.getView().animate({ center: [_ccx, _ccy], zoom: 15, duration: 400 }); } catch (e) {}
  }
  if (pg._ringsMerc.length && pg._ringsMerc[0].length >= 3) {
    /* 不抽稀：面板统计必须和导出（完整环）口径一致，抽稀会把边界附近的点判错；
       多部件/带洞场景把全部环存进 polyRings，判定走 even-odd */
    STATE.polyPts = pg._ringsMerc[0];
    STATE.polyRings = pg._ringsMerc;
    STATE.polyDone = true;
    STATE.sceneSel = true;
    STATE.selBox = null;
    STATE.selCircle = null;
    try { applySelection(); } catch (e2) {}
  }
  scheduleDraw();
  stInfoMsg();
}

function stDoClear(keepInput) {
  ST.selScene = -1;
  if (!keepInput) {
    var inp = document.getElementById('stSearch');
    if (inp) inp.value = '';
  }
  var list = document.getElementById('stList');
  if (list) list.style.display = 'none';
  STATE.hlPoly = null;
  STATE.sceneName = null;
  STATE.sceneSel = false;
  STATE.polyPts = [];
  STATE.polyDone = false;
  STATE.polyRings = null;
  STATE.selStats = null;
  try { updateToolPanel(); } catch (e) {}
  scheduleDraw();
}

/* 异步逐点归类到场景并累计指标；done(rowsByRat, err) */
/* 当前制式：优先工具栏记录的 STATE.rat；没有时（恢复的会话）从栅格图层可见性推导 */
function stRatWant() {
  var r = (typeof STATE !== 'undefined' && STATE.rat) ? STATE.rat : null;
  if (r === '4G' || r === '5G' || r === 'all') return r;
  var has4 = false, has5 = false;
  for (var i = 0; i < layers.length; i++) {
    var L = layers[i];
    if (L.kind === 'grid' && L.ok && L.visible) {
      if (L.rat === '5G') has5 = true; else if (L.rat === '4G') has4 = true;
    }
  }
  if (has4 && !has5) return '4G';
  if (has5 && !has4) return '5G';
  return 'all';
}

/* 统计 sheet 名：优先「运营商+制式」（如 移动4G、联通5G），识别不出运营商时用图层名 */
function stSheetName(g) {
  var nm = String(g.name || '');
  var m = /(移动|电信|联通|广电)/.exec(nm);
  if (m) return m[1] + (g.rat === '5G' ? '5G' : (g.rat === '4G' ? '4G' : '未识别'));   /* 1229f D9 */
  return nm.replace(/\.(csv|txt|tsv|xlsx|xls)$/i, '') || (g.rat || '栅格');
}

/* 均值：优先采样加权（权重为该行 MRCnt），无权重时退回栅格算术平均，都没有则留空 */
function stMean(sumW, wSum, sum, n) {
  if (wSum > 0) return Math.round(sumW / wSum * 100) / 100;
  if (n > 0) return Math.round(sum / n * 100) / 100;
  return '';
}

function stCompute(sceneIdxs, done) {
  var _stGen = ST.gen || 0;
  var L = layers[ST.layerId];
  /* #28：边界图层取消勾选 = 未选择边界图层（统计/导出都报"未选择边界图层"，不再照常出数） */
  var ratWant = stRatWant();
  var grids = [];
  for (var gi = 0; gi < layers.length; gi++) {
    var g = layers[gi];
    if (!g.ok || g.kind !== 'grid' || !g.visible || !g.ds || !g.mx || !g.my) continue;   /* 只统计勾选的栅格图层 */
    if ((ratWant === '4G' || ratWant === '5G') && g.rat !== ratWant) continue;
    grids.push(g);
  }
  if (!L || !L.visible) { done(null, '未选择边界图层'); return; }

  var scenes = [];
  for (var si = 0; si < sceneIdxs.length; si++) {
    var pg = L.polygons[sceneIdxs[si]];
    if (!pg || pg._pass === false) continue;   /* 1229b D1：被边界筛选掉的场景不进统计（与查询/清单同口径） */
    vRingsOf(pg);
    if (!pg._ringsMerc || !pg._ringsMerc.length) continue;
    var bb = pg._bbox || polyBBoxMerc(pg);
    /* #2：bb 是 WGS84 帧（供 stRangeStr 显示用），空间判定另存一份当前底图帧的 bbF；
       _ringsMerc 本来就是当前底图帧，判定口径全是底图帧，高德下不再丢东/北边缘 200–300 米 */
    scenes.push({ idx: sceneIdxs[si], pg: pg, L: L, rings: pg._ringsMerc, bb: bb, bbF: frameBboxOf(bb) });
  }
  if (!scenes.length) { done(null, '所选场景无有效边界'); return; }
  /* 没有勾选任何栅格图层：不算指标，只返回场景自身信息（地市/名称/范围/面积） */
  if (!grids.length) {
    var infoRows = scenes.map(function (sc) {
      var props = sc.pg.props || {};
      return [
        sc.idx + 1,
        stCityName(props),
        getSceneName(props, sc.L) || ('场景 ' + (sc.idx + 1)),
        stRangeStr(sc.bb),
        Math.round(stPolyAreaKm2(sc.rings) * 150000) / 100   /* 面积(亩)：球面 km²×1500，2 位小数 */
      ];
    });
    done({ info: infoRows, infoReason: stGridEmptyReason() }, null);   /* 1229f D4 */
    return;
  }

  var gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
  scenes.forEach(function (sc) {
    if (sc.bbF[0] < gx0) gx0 = sc.bbF[0]; if (sc.bbF[2] > gx1) gx1 = sc.bbF[2];
    if (sc.bbF[1] < gy0) gy0 = sc.bbF[1]; if (sc.bbF[3] > gy1) gy1 = sc.bbF[3];
  });
  var cell = Math.max(gx1 - gx0, gy1 - gy0) / 48 || 1000;
  var gidx = new Map();
  scenes.forEach(function (sc, pos) {
    var cx0 = Math.floor((sc.bbF[0] - gx0) / cell), cx1 = Math.floor((sc.bbF[2] - gx0) / cell);
    var cy0 = Math.floor((sc.bbF[1] - gy0) / cell), cy1 = Math.floor((sc.bbF[3] - gy0) / cell);
    for (var cx = cx0; cx <= cx1; cx++) for (var cy = cy0; cy <= cy1; cy++) {
      var k = cx * 128 + cy;
      var arr = gidx.get(k);
      if (arr) arr.push(pos); else gidx.set(k, [pos]);
    }
  });

  /* 均值口径：有采样数列(MRCnt)的图层按采样数加权，没有则退化为栅格算术平均。
     MR 栅格每行的 RSRP 已是该栅格内的采样平均，再对栅格做算术平均是「平均的平均」，
     结果会随栅格粒度漂移；加权口径与覆盖率一致，两个指标能互相印证 */
  function newAcc() { return { total: 0, poor: 0, rsum: 0, rn: 0, rsumW: 0, rw: 0, ssum: 0, sn: 0, ssumW: 0, sw: 0, mrcnt: 0, mrpass: 0 }; }
  /* 按栅格图层分别累计：多个运营商/制式的栅格不再汇总到一起，导出时一层一个 sheet */
  var acc = grids.map(function () { return scenes.map(newAcc); });
  var work = grids.map(function (g, gi2) {
    /* 1229b D1：栅格行认地市与图例档位过滤（与选区统计面板同口径） */
    var _gm2 = g.bandMode || gridModeOf(g);
    return { g: g, gi: gi2, i: 0, n: g.mx.length, useW: !!g.ds.num[g.cntCol], drop: 0,
             cityOk: !!(g.citySel && g.citySel !== '*' && g.cityIdx),
             cityWant: (g.citySel && g.citySel !== '*') ? parseInt(g.citySel, 10) : -1,
             cityNone: g.citySel === 'none',
             bfOn: !!(STATE.bandFilter && STATE.bandFilter.size && (!STATE.bandFilterMode || _gm2 === STATE.bandFilterMode)),
             bfMode: _gm2 };
  });
  var totalPts = 0;
  work.forEach(function (w) { totalPts += w.n; });
  var wi = 0;

  function step() {
    if ((ST.gen || 0) !== _stGen) { done(null, '计算期间图层发生了变化（增删图层、改勾选/筛选/地市/底图、切换统计图层或制式），请重新导出'); return; }
    var t0 = Date.now();
    while (wi < work.length && Date.now() - t0 < 40) {
      var w = work[wi], g = w.g, mx = g.mx, my = g.my;
      var rsrp = g.ds.num[g.rsrpCol], sinr = g.ds.num[g.sinrCol];
      var cntAll = g.ds.num[g.cntCol];
      var cntThr = g.ds.num[(g.rat === '5G' ? g.cnt105Col : g.cnt110Col)];
      var accR = acc[w.gi];
      var end = Math.min(w.n, w.i + 60000);
      for (; w.i < end; w.i++) {
        var x = mx[w.i], y = my[w.i];
        if (x < gx0 || x > gx1 || y < gy0 || y > gy1) continue;
        var cand = gidx.get(Math.floor((x - gx0) / cell) * 128 + Math.floor((y - gy0) / cell));
        if (!cand) continue;
        if (w.cityNone) continue;   /* 1229b D1 */
        if (w.cityOk && g.cityIdx[w.i] !== w.cityWant) continue;
        if (w.bfOn) { var _bb2 = gridRowBand(g, w.i, w.bfMode); if (_bb2 < 0 || !STATE.bandFilter.has(_bb2)) continue; }
        if (rowFilterOn(g) && !matchConds(g, w.i)) continue;   /* #12：场景统计也认栅格筛选；1107e：小区单选同理 */
        for (var ci = 0; ci < cand.length; ci++) {
          var sc = scenes[cand[ci]];
          if (x < sc.bbF[0] || x > sc.bbF[2] || y < sc.bbF[1] || y > sc.bbF[3]) continue;
          if (!stInRing(x, y, sc.rings)) continue;
          /* 只有带有效指标值的点才算一个栅格：与地图框选统计（只遍历有档位的点）同口径。
             否则两个入口的「栅格点数」对不上，差的是有坐标但缺 RSRP/SINR/MRCnt 的行 */
          var a = accR[cand[ci]];
          var _has = false;
          if (rsrp) {
            var r = rsrp[w.i];
            if (isFinite(r)) {
              _has = true;
              if (w.useW) {
                var _rw = cntAll[w.i];
                if (isFinite(_rw) && _rw > 0) { a.rsumW += r * _rw; a.rw += _rw; }
              } else { a.rsum += r; a.rn++; }
            }
          }
          if (sinr) {
            var s2 = sinr[w.i];
            if (isFinite(s2)) {
              _has = true;
              if (w.useW) {
                var _sw = cntAll[w.i];
                if (isFinite(_sw) && _sw > 0) { a.ssumW += s2 * _sw; a.sw += _sw; }
              } else { a.ssum += s2; a.sn++; }
            }
          }
          if (cntAll && cntThr) {
            var av = cntAll[w.i], tv = cntThr[w.i];
            if (isFinite(av) && isFinite(tv)) { _has = true; a.mrcnt += av; a.mrpass += tv; }
          }
          if (_has) a.total++; else w.drop++;
          var _poor2 = false;
          if (cntAll && cntThr) {
            var _av2 = cntAll[w.i], _tv2 = cntThr[w.i];
            if (isFinite(_av2) && isFinite(_tv2) && _av2 > 0 && _tv2 / _av2 < 0.8) _poor2 = true;
          }
          if (!_poor2 && g.rat === '5G' && sinr) {
            var _sv3 = sinr[w.i];
            if (isFinite(_sv3) && _sv3 < -3) _poor2 = true;
          }
          if (_poor2) a.poor++;
          break;
        }
      }
      if (w.i >= w.n) wi++;
    }
    var donePts = 0;
    for (var _wi = 0; _wi < work.length; _wi++) donePts += (_wi < wi ? work[_wi].n : (_wi === wi ? work[_wi].i : 0));
    stShowStatus('统计 ' + scenes.length + ' 个场景… ' + Math.min(99, Math.round(donePts / Math.max(1, totalPts) * 100)) + '%');
    if (wi < work.length) { setTimeout(step, 0); return; }
    function rowsFor(gi) {
      var rows = [];
      for (var i = 0; i < scenes.length; i++) {
        var sc = scenes[i], a = acc[gi][i];
        var props = sc.pg.props || {};
        var cov = a.mrcnt > 0 ? (a.mrpass / a.mrcnt * 100) : null;
        rows.push([
          sc.idx + 1,
          stCityName(props),
          getSceneName(props, sc.L) || ('场景 ' + (sc.idx + 1)),
          stRangeStr(sc.bb),
          Math.round(stPolyAreaKm2(sc.rings) * 150000) / 100,   /* 面积(亩)：球面 km²×1500，2 位小数 */
          a.total,
          a.poor,
          a.mrcnt > 0 ? a.mrcnt : 0,
          a.mrcnt > 0 ? Math.max(0, a.mrcnt - a.mrpass) : 0,
          stMean(a.rsumW, a.rw, a.rsum, a.rn),
          stMean(a.ssumW, a.sw, a.ssum, a.sn),
          cov == null ? '' : Math.round(cov * 100) / 100
        ]);
      }
      return rows;
    }
    var out = { sheets: grids.map(function (g, gi3) {
      return { name: stSheetName(g), rat: (g.rat === '5G' ? '5G' : (g.rat === '4G' ? '4G' : '未识别')), useW: work[gi3].useW, rows: rowsFor(gi3) };   /* 1229f D9：未识别按 -110 门限算、sheet 明示 */
    }) };
    /* 第一个栅格图层的逐场景结果，供「标到地图上」用（多图层时以首个为准，避免叠加） */
    if (grids.length) {
      out.stat = scenes.map(function (sc2, si2) {
        var a2 = acc[0][si2];
        return {
          idx: sc2.idx,
          cov: a2.mrcnt > 0 ? (a2.mrpass / a2.mrcnt * 100) : null,
          poor: a2.poor,
          total: a2.total
        };
      });
    }
    /* 落在场景内但没有任何有效指标值的行：不计入栅格点数，但要让用户知道丢了多少 */
    var _dropN = 0, _dropLayer = '';
    for (var _wi2 = 0; _wi2 < work.length; _wi2++) {
      if (work[_wi2].drop > 0) { _dropN += work[_wi2].drop; _dropLayer = work[_wi2].g.name; }
    }
    if (_dropN > 0) out.dropped = { n: _dropN, layer: _dropLayer };
    done(out, null);
  }
  setTimeout(step, 0);
}

/* 质差场景排行：统计完直接把最差的列出来，点一行定位到地图。
   原来导出完只弹一句"已导出 N 个场景"，还要自己打开 Excel 排序找问题场景。 */
function showStatRanking(L, stat, note) {
  var list = document.getElementById('stList');
  if (!list || !stat || !stat.length) return;
  var rows = stat.filter(function (s) { return s.cov != null && isFinite(s.cov); });
  if (!rows.length) return;
  rows.sort(function (a, b) { return a.cov - b.cov; });
  var n = Math.min(rows.length, 30);
  var html = '<div class="dsel-h">' + esc(note || '质差场景（覆盖率升序）') + '</div>';
  for (var i = 0; i < n; i++) {
    var s = rows[i];
    var pg = L.polygons[s.idx];
    var nm = getSceneName((pg && pg.props) || {}, L) || ('场景 ' + (s.idx + 1));
    var cls = s.cov >= 95 ? 'g' : (s.cov >= 90 ? 'y' : (s.cov >= 80 ? 'o' : 'r'));
    html += '<button type="button" class="st-rank" data-idx="' + s.idx + '" title="' + esc(nm) + '（点击定位到该场景）">' +
      '<span class="rk">' + (i + 1) + '</span>' +
      '<span class="rn">' + esc(nm) + '</span>' +
      '<span class="rc ' + cls + '">' + s.cov.toFixed(2) + '%</span></button>';
  }
  list.innerHTML = html;
  list.style.display = '';
  Array.prototype.forEach.call(list.querySelectorAll('.st-rank'), function (b) {
    b.onclick = function (e) {
      e.stopPropagation();
      stSelectScene(parseInt(b.getAttribute('data-idx'), 10));
      list.style.display = 'none';
    };
  });
}

function stExport(all, opts) {
  if (ST.busy) return;
  var L = layers[ST.layerId];
  if (!L) {
    if (!stEnsureLayer()) { showErr('先加载一个边界图层'); return; }
    L = layers[ST.layerId];
  }
  var idxs = [];
  var cityFilter = (typeof STATE !== 'undefined' && STATE.cityFilter) ? STATE.cityFilter : '*';
  if (all) {
    for (var i = 0; i < L.polygons.length; i++) idxs.push(i);
  }
  else {
    if (ST.selScene < 0) { showErr('先查询并选中一个场景，或清除后导出全部'); return; }
    idxs.push(ST.selScene);
  }
  /* 1229b D1：导出与画面同口径——被边界筛选掉的场景不进统计导出（与小区清单一致），
     地市对单场景同样生效 */
  idxs = idxs.filter(function (ix) { var _pg = L.polygons[ix]; return _pg && _pg._pass !== false; });
  if (cityFilter && cityFilter !== '*' && typeof vecCityMatcher === 'function') {
    var cityMatcher = vecCityMatcher(L.polygons, CITY_NAMES[cityFilter] || cityFilter, cityFilter);
    if (cityMatcher) idxs = idxs.filter(function (ix) { return cityMatcher(L.polygons[ix].props || {}); });
  }
  if (!idxs.length) { showErr(all ? '当前地市/筛选下该图层没有场景' : '当前场景不在当前地市/筛选范围内，请重新选择或清除后导出全部'); return; }
  ST.busy = true;
  var bq = document.getElementById('stQuery'), bc = document.getElementById('stClear'), be = document.getElementById('stExport');
  if (bq) bq.disabled = true; if (bc) bc.disabled = true; if (be) be.disabled = true;
  stCompute(idxs, function (res, err) {
    ST.busy = false;
    if (bq) bq.disabled = false; if (bc) bc.disabled = false; if (be) be.disabled = false;
    if (err || !res) { showErr(err || '统计失败'); stInfoMsg(); return; }
    /* 统计结果挂到多边形上：地图标注和质差榜单都读这里，不必重算 */
    if (res.stat && L && L.polygons) {
      for (var si3 = 0; si3 < res.stat.length; si3++) {
        var pgS = L.polygons[res.stat[si3].idx];
        if (pgS) pgS._stat = res.stat[si3];
      }
      LAST_STAT = { L: L, rows: res.stat.slice() };
      if (STATE.statLabel) scheduleLabels();
    }
    var _site = (opts && opts.site) || null;   /* 1107f：合并导出时的小区清单（无则为 null，走原来路径） */
    var _siteEmpty = !!(opts && opts.siteEmpty);   /* 1107f：边界内没有小区时统计照常出，只在状态里注明 */
    var _siteNote = _site ? '；边界内小区 ' + _site.totalRows + ' 条同工作簿' : (_siteEmpty ? '；边界内没有小区' : '');   /* 1229f D5：CSV 分文件时下方改写此注 */
    if (res.info) {
      /* 未勾选栅格：只导出场景自身信息 */
      var IH = ['序号', '地市名', '区域场景名称', '范围', '面积(亩)'];
      var baseI = safeFilePart(L.name || '场景统计', '场景统计');   /* 1229f D8 */
      /* #22：单场景导出也带 _地市 后缀（原来只在导出全部时加） */
      if (cityFilter && cityFilter !== '*') baseI += '_' + safeFilePart(CITY_NAMES[cityFilter] || cityFilter, '地市');
      try {
        if (res.info.length <= 1000000 && typeof XLSX !== 'undefined') {
          var wbI = XLSX.utils.book_new();
          if (_site) appendSiteSheets(wbI, _site);   /* 1107f：小区清单与场景信息同工作簿 */
          XLSX.utils.book_append_sheet(wbI, XLSX.utils.aoa_to_sheet([IH].concat(res.info)), '场景信息');
          XLSX.writeFile(wbI, stampDate() + '_' + baseI + (_site ? '_边界小区_场景信息.xlsx' : '_场景信息.xlsx'));
        } else {
          if (_site) { var _wbS = XLSX.utils.book_new(); appendSiteSheets(_wbS, _site); XLSX.writeFile(_wbS, _site.fileName); }
          stDownloadCsv(stampDate() + '_' + baseI + '_场景信息.csv', IH, res.info);
        }
        var _infoCsv = !(res.info.length <= 1000000 && typeof XLSX !== 'undefined');
        stShowStatus('已导出 ' + res.info.length + ' 个场景（仅场景信息，' + esc(res.infoReason || '未勾选栅格图层') + '）' +
          (_site ? (_infoCsv ? '；边界内小区 ' + _site.totalRows + ' 条另存 xlsx、场景信息为 CSV，共 2 个文件，请允许本站多文件下载' : '；边界内小区 ' + _site.totalRows + ' 条同工作簿') : (_siteEmpty ? '；边界内没有小区' : '')));   /* 1229f D4/D5 */
        setTimeout(function () { var l2 = document.getElementById('stList'); if (l2) l2.style.display = 'none'; }, 2500);
      } catch (eI) { showErr('导出失败：' + eI.message); stInfoMsg(); }
      return;
    }
    /* 表头按层动态生成：均值列标注实际口径（采样加权 / 栅格平均），覆盖率按制式标门限 */
    function stHeader(rat, useW) {
      var w = useW ? '采样加权' : '栅格平均';
      return ['序号', '地市名', '区域场景名称', '范围', '面积(亩)', '栅格点数', '质差栅格数',
              '栅格采样点数', '弱覆盖采样点数',
              'RSRP均值(' + w + ',dBm)', 'SINR均值(' + w + ',dB)',
              rat === '5G' ? '覆盖率≥-105dBm(%)' : '覆盖率≥-110dBm(%)'];
    }
    var sheets = (res.sheets || []).filter(function (sh) { return sh.rows && sh.rows.length; });
    if (!sheets.length) {
      if (_site) {   /* 1107f：统计 sheet 为空但小区清单有数：只写小区工作簿 */
        var _wb0 = XLSX.utils.book_new(); appendSiteSheets(_wb0, _site);
        XLSX.writeFile(_wb0, _site.fileName);
        stShowStatus('已导出边界内小区 ' + _site.totalRows + ' 条；统计 sheet 为空');
        setTimeout(function () { var l0 = document.getElementById('stList'); if (l0) l0.style.display = 'none'; }, 2500);
        return;
      }
      showErr('没有可导出的数据'); stInfoMsg(); return;
    }
    var totalScenes = sheets[0].rows.length;
    /* F7：>100 万转 CSV 的口径是栅格点数（不是场景数——sheets[0].rows.length 只是场景数，
       多场景 × 多栅格点时早就超 100 万却还走 xlsx）；第 5 列是「栅格点数」 */
    var total = 0;
    sheets.forEach(function (sh) {
      for (var _ri = 0; _ri < sh.rows.length; _ri++) total += (+sh.rows[_ri][5] || 0);
    });
    var base = safeFilePart(L.name || '场景统计', '场景统计');   /* 1229f D8 */
    /* #22：单场景导出也带 _地市 后缀（原来只在导出全部时加） */
    if (cityFilter && cityFilter !== '*') base += '_' + safeFilePart(CITY_NAMES[cityFilter] || cityFilter, '地市');
    if (sheets.length === 1) base += '_' + safeFilePart(sheets[0].name, '栅格');
    /* sheet 名合法化 + 去重（Excel 上限 31 字符，禁 []:*?/\） */
    var usedNm = {};
    if (_site) {   /* 1107f：统计 sheet 名不得撞小区 sheet 名（4G/5G…），先把小区 sheet 名占位 */
      siteSheetNames(_site).forEach(function (nm) { usedNm[nm] = 1; });
    }
    sheets.forEach(function (sh) {
      var nm = String(sh.name || '栅格').replace(/[\[\]\:\*\?\/\\]/g, '_').slice(0, 31) || '栅格';
      if (usedNm[nm]) {   /* 1229f D7：去重后缀不突破 31 字符上限 */
        var kk = 2, cand;
        do { var suf = '_' + kk; cand = nm.slice(0, 31 - suf.length) + suf; kk++; } while (usedNm[cand]);
        nm = cand;
      }
      usedNm[nm] = 1; sh._sheet = nm;
    });
    /* 1229f D6：转 CSV 判据同时看 sheet 行数（场景数），超 Excel 行限不走 xlsx；
       D5：CSV 分文件时状态文案改写并提示多文件下载 */
    var _rowsOver = sheets.some(function (sh) { return sh.rows.length > XLSX_MAX_ROWS - 1; });
    var _toCsv = !(total <= 1000000 && !_rowsOver && typeof XLSX !== 'undefined');
    if (_toCsv && _site) _siteNote = '；边界内小区 ' + _site.totalRows + ' 条另存 xlsx、统计按 sheet 分 CSV 共 ' + (sheets.length + 1) + ' 个文件，请允许本站多文件下载';
    else if (_toCsv) _siteNote += '；统计按 sheet 分 CSV 共 ' + sheets.length + ' 个文件，请允许本站多文件下载';
    if (sheets.some(function (sh) { return sh.rat === '未识别'; })) _siteNote += '；含未识别制式栅格，覆盖率按 -110dBm 门限计';
    try {
      if (!_toCsv) {
        var wb = XLSX.utils.book_new();
        if (_site) appendSiteSheets(wb, _site);   /* 1107f：小区清单在前，统计 sheet 在后 */
        sheets.forEach(function (sh) {
          XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stHeader(sh.rat, sh.useW)].concat(sh.rows)), sh._sheet);
        });
        XLSX.writeFile(wb, stampDate() + '_' + base + (_site ? '_边界小区_场景指标.xlsx' : '_场景指标.xlsx'));
      } else {
        /* 1107f：统计总点数 >100 万转 CSV 时，小区清单仍写 xlsx 另存（与原来口径一致，无法同工作簿） */
        if (_site) { var _wbC = XLSX.utils.book_new(); appendSiteSheets(_wbC, _site); XLSX.writeFile(_wbC, _site.fileName); }
        sheets.forEach(function (sh, ri) {
          setTimeout(function () { stDownloadCsv(stampDate() + '_' + base + '_' + sh._sheet + '.csv', stHeader(sh.rat, sh.useW), sh.rows); }, ri * 400);
        });
      }
      var _dropTip = res.dropped
        ? '；另有 ' + res.dropped.n.toLocaleString() + ' 个栅格无有效指标（RSRP/SINR/采样数全空），未计入栅格点数'
        : '';
      /* 有覆盖率结果时顺势给出质差排行（点一行定位）；没有就只报导出结果 */
      if (res.stat && res.stat.length) {
        /* #24：丢弃行提示拼进排行表头（原来只在无排行分支显示，有排行时被盖住） */
        /* 多栅格层导出时每层一个 sheet，排行榜只取第一层，表头写明来自哪层避免与其它 sheet 对不上 */
        var _rankScope = (sheets.length > 1 && res.sheets && res.sheets[0]) ? '（排行仅取「' + res.sheets[0].name + '」层）' : '';
        showStatRanking(L, res.stat, '已导出 ' + totalScenes + ' 个场景 · 按覆盖率排序' + _rankScope + _siteNote + _dropTip);
      } else {
        stShowStatus('已导出 ' + totalScenes + ' 个场景（' + sheets.length + ' 个图层）' + _siteNote + _dropTip);
        setTimeout(function () { var l = document.getElementById('stList'); if (l) l.style.display = 'none'; }, 2500);
      }
    } catch (e) {
      showErr('导出失败：' + e.message);
      stInfoMsg();
    }
  });
}

/* 导出文件名用的日期戳（YYYYMMDD）：同一天多次导出由浏览器自动加 (1)(2)，
   但文件名能按天归档，不用打开表才知道是哪天的数据 */
function stampDate() {
  var d = new Date();
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return '' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate());
}

function stDownloadCsv(name, header, rows) {
  name = String(name || '导出.csv').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');   /* 1229f D8 */
  if (name.length > 180) name = name.slice(0, 176) + '.csv';
  function cell(v) {
    v = v == null ? '' : String(v);
    return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;   /* 1229f D10：单独 \r 也要引号 */
  }
  var lines = [header.map(cell).join(',')];
  for (var i = 0; i < rows.length; i++) lines.push(rows[i].map(cell).join(','));
  var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

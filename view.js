'use strict';
/* ============================ 8. 地图 ============================ */

var map, cv, ctx, baseSource = null, baseLayer = null, overlayLayers = {};
/* 是否用 file:// 直接打开：此时 origin 为 null，跨域瓦片不能带 crossOrigin，
   否则浏览器按 CORS 失败处理，底图整片空白 */
var FILE_MODE = (location.protocol === 'file:');
var lodBuf = null;

function tdtUrl(layer, tk, sub) {
  var host = (!sub || sub === 'random') ? 't{0-7}' : sub;
  return 'https://' + host + '.tianditu.gov.cn/' + layer + '_w/wmts' +
    '?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
    '&LAYER=' + layer + '&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles' +
    '&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=' + encodeURIComponent(tk || '');
}

/* ---- 底图下拉 ---- */
function syncBaseDropdown() {
  var cur = document.getElementById('baseCur');
  if (cur) cur.textContent = BASE_NAME[STATE.base] || '';
  var box = document.getElementById('baseBox');
  if (!box) return;
  Array.prototype.forEach.call(box.querySelectorAll('.dsel-pop button'), function (b) {
    b.classList.toggle('on', b.getAttribute('data-v') === STATE.base);
  });
}

/* ---- 搜索类型下拉 ---- */
function initJumpTypeDropdown() {
  var box = document.getElementById('jumpTypeBox');
  var btn = document.getElementById('jumpTypeBtn');
  if (!box || !btn) return;
  var cur = document.getElementById('jumpTypeCur');
  var hidden = document.getElementById('jumpType');
  function close() {
    box.classList.remove('open');
    btn.setAttribute('aria-expanded', 'false');
  }
  btn.onclick = function (e) {
    e.stopPropagation();
    var open = box.classList.toggle('open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  Array.prototype.forEach.call(box.querySelectorAll('.dsel-pop button'), function (b) {
    b.onclick = function (e) {
      e.stopPropagation();
      var v = b.getAttribute('data-v');
      if (hidden) hidden.value = v;
      if (cur) cur.textContent = b.textContent.trim();
      Array.prototype.forEach.call(box.querySelectorAll('.dsel-pop button'), function (x) {
        x.classList.toggle('on', x === b);
      });
      close();
    };
  });
  document.addEventListener('click', function () {
    if (box.classList.contains('open')) close();
  });
}

function initBaseDropdown() {
  var box = document.getElementById('baseBox');
  var btn = document.getElementById('baseBtn');
  if (!box || !btn) return;

  function close() {
    box.classList.remove('open');
    btn.setAttribute('aria-expanded', 'false');
  }
  btn.onclick = function (e) {
    e.stopPropagation();
    var open = box.classList.toggle('open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    /* 每次打开重建列表：天地图项取决于当前有没有密钥 */
    if (open) renderBaseList();
  };
  document.addEventListener('click', function () {
    if (box.classList.contains('open')) close();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && box.classList.contains('open')) close();
  });
  syncBaseDropdown();
}

/* ---- 顶部「城市」下拉：CityID → 地市名，选单城只显示该地市，新疆=全疆 ----
   注意：侧栏城市下拉的 value 是图层内城市列表的索引（L.cities 下标），
   顶部按钮用的是 CityID，经 setLayerCity 换算后写 L.citySel */
var CITY_NAMES = {
  '6501': '乌鲁木齐', '6502': '克拉玛依', '6521': '吐鲁番', '6522': '哈密',
  '6523': '昌吉', '6527': '博州', '6528': '巴州', '6529': '阿克苏',
  '6530': '克州', '6531': '喀什', '6532': '和田', '6540': '伊犁',
  '6542': '塔城', '6543': '阿勒泰', '6590': '奎屯', '6591': '石河子'
};

/* 把城市选择写到单个图层：CityID → 该图层城市列表的索引。
   图层没有城市字段时不动；有字段但不含该城市 → 'none'（显示为空，
   与"只显示该地市数据"的语义一致），不能用 '*'（那会显示全部） */
function setLayerCity(L, cityId) {
  if (!L.cities || !L.cityIdx) return false;   /* 无城市列：不参与城市筛选 */
  var nv;
  if (!cityId) nv = '*';
  else {
    var k = L.cities.indexOf(String(cityId));
    /* 站点存的是中文名（如"博州"），下拉给的是数字 ID（如"6527"）：经映射表换算 */
    if (k < 0 && typeof CITY_NAMES !== 'undefined' && CITY_NAMES[cityId]) {
      k = L.cities.indexOf(CITY_NAMES[cityId]);
    }
    nv = k >= 0 ? String(k) : 'none';
  }
  /* 值没变返回 false：applyCityToAllLayers 只在真变化时重建 buckets/GL
     （旧实现恒返回 true，切一次地市/导入收尾会把所有栅格层整套重建，白耗数秒） */
  if (L.citySel === nv) return false;
  L.citySel = nv;
  return true;
}

/* 把当前地市筛选写到三类图层（工具栏点击、导入完成、恢复完成共用；
   栅格已在构建时写过时 setLayerCity 返回未变化，不会重复重建 buckets） */
function applyCityToAllLayers() {
  var v = STATE.cityFilter || '*';
  var _glLs = [];
  for (var i = 0; i < layers.length; i++) {
    var L = layers[i];
    if (!L.ok) continue;
    if (L.kind === 'grid') {
      if (setLayerCity(L, v === '*' ? null : v)) {
        /* 先同步重建桶（跳过同步 GL 构建），GL 缓冲走异步队列逐层重建：
           多个百万行栅格换地市时不再在主线程里连续建 Float32Array + 上传 */
        rebuildBuckets(L, true);
        _glLs.push(L);
      }
    } else if (L.kind === 'site') {
      /* 地市筛选走 shader u_citySel，不重建缓冲（快） */
      setLayerCity(L, v === '*' ? null : v);
    } else if (L.kind === 'vector') {
      /* 边界层：存 citySel（名称）和 cityCode（代码），绘制时按属性过滤 */
      L.citySel = (v === '*') ? '*' : (CITY_NAMES[v] || v);
      L.cityCode = (v === '*') ? '*' : v;
    }
  }
  if (_glLs.length) {
    var _gi = 0;
    (function _next() {
      if (_gi >= _glLs.length) { scheduleDraw(); return; }
      var _L = _glLs[_gi++];
      buildGridGLAsync(_L).then(_next, function () { _L.glOk = false; _next(); });
    })();
  }
}

function applyToolbarCity() {
  if (typeof ST !== 'undefined') ST.gen = (ST.gen || 0) + 1;   /* 1229b C2：计算中切地市作废在途统计导出 */
  /* 1229f B16：切地市后旧弹窗/场景列表是上一地市的瞬时 UI，清掉免得点旧项选中已不在当前地市的场景 */
  try { hidePopup(); } catch (e) {}
  var _sl16 = document.getElementById('stList');
  if (_sl16) _sl16.style.display = 'none';
  var v = STATE.cityFilter || '*';
  applyCityToAllLayers();
  if (v && v !== '*') zoomToCity();
  else if (v === '*') zoomToAll();
  /* 选区还开着时重算统计（地市变了点数就变了） */
  if (currentSel()) applySelection();
  renderLegend();
  scheduleDraw();
  scheduleLabels();   /* 地市变了，注记也要跟着重绘 */
  saveViewState();
}

/* 缩放到指定地市：汇总所有可见图层在该地市的数据范围 */
function zoomToCity() {
  var v = STATE.cityFilter;
  if (!v || !map) return;
  if (v === '*') { try { zoomToAll(); } catch (e) {} return; }
  var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  var found = false;
  for (var i = 0; i < layers.length; i++) {
    var L = layers[i];
    if (!L.visible || !L.ok || !L.mx || !L.my || !L.cityIdx) continue;
    var cs = (L.citySel !== undefined && L.citySel !== '*' && L.citySel !== 'none') ? parseInt(L.citySel, 10) : -1;
    if (cs < 0) continue;
    if (!L._cityBounds) L._cityBounds = {};
    var b = L._cityBounds[cs + '|' + (L._coordVer || 0)];   /* 1229f C10：切底图重投影后旧帧范围作废 */
    if (!b) {
      var bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      var mx = L.mx, my = L.my, cidx = L.cityIdx, n = L.ds.n;
      for (var k = 0; k < n; k++) {
        if (cidx[k] !== cs) continue;
        var x = mx[k], y = my[k];
        if (!isFinite(x) || !isFinite(y)) continue;
        if (x < bx0) bx0 = x; if (x > bx1) bx1 = x;
        if (y < by0) by0 = y; if (y > by1) by1 = y;
      }
      if (!isFinite(bx0)) continue;
      b = [bx0, by0, bx1, by1];
      L._cityBounds[cs + '|' + (L._coordVer || 0)] = b;
    }
    found = true;
    if (b[0] < x0) x0 = b[0]; if (b[2] > x1) x1 = b[2];
    if (b[1] < y0) y0 = b[1]; if (b[3] > y1) y1 = b[3];
  }
  /* 边界层：按地市过滤多边形算范围（与绘制同口径，认 CITYID 与中文地州/地市/城市字段） */
  var cityName = CITY_NAMES[v] || v;
  for (var vi = 0; vi < layers.length; vi++) {
    var vL = layers[vi];
    if (!vL.visible || !vL.ok || vL.kind !== 'vector' || !vL.polygons) continue;
    var zMatcher = vecCityMatcher(vL.polygons, cityName, v);
    if (!zMatcher) continue;
    for (var pi = 0; pi < vL.polygons.length; pi++) {
      var pg = vL.polygons[pi];
      if (!zMatcher(pg.props || {})) continue;
      var bb = frameBboxOf(pg._bbox || polyBBoxMerc(pg));   /* #3：_bbox 是 WGS84 帧，fit 要换算到当前底图帧 */
      if (bb) {
        found = true;
        if (bb[0] < x0) x0 = bb[0]; if (bb[2] > x1) x1 = bb[2];
        if (bb[1] < y0) y0 = bb[1]; if (bb[3] > y1) y1 = bb[3];
      }
    }
  }
  if (!found) return;
  var pad = Math.max(x1 - x0, y1 - y0) * 0.08 + 1000;
  try {
    map.getView().fit([x0 - pad, y0 - pad, x1 + pad, y1 + pad], { duration: 400, maxZoom: 12 });
  } catch (e) {}
}
/* 新疆（全疆）：缩放到全部数据范围 */
function zoomToAll() {
  var v = STATE.cityFilter;
  if (!v || v !== '*' || !map) return;
  var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  var found = false;
  for (var i = 0; i < layers.length; i++) {
    var L = layers[i];
    if (!L.visible || !L.ok || !L.mx || !L.my) continue;
    /* 全疆：不过滤城市，直接算全部点范围（无城市列的图层也参与） */
    var cs = -1;
    if (!L._cityBounds) L._cityBounds = {};
    var b = L._cityBounds[cs + '|' + (L._coordVer || 0)];   /* 1229f C10：切底图重投影后旧帧范围作废 */
    if (!b) {
      var bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      var mx = L.mx, my = L.my, n = L.ds.n;
      for (var k = 0; k < n; k++) {
        var x = mx[k], y = my[k];
        if (!isFinite(x) || !isFinite(y)) continue;
        if (x < bx0) bx0 = x; if (x > bx1) bx1 = x;
        if (y < by0) by0 = y; if (y > by1) by1 = y;
      }
      if (!isFinite(bx0)) continue;
      b = [bx0, by0, bx1, by1];
      L._cityBounds[cs + '|' + (L._coordVer || 0)] = b;
    }
    found = true;
    if (b[0] < x0) x0 = b[0]; if (b[2] > x1) x1 = b[2];
    if (b[1] < y0) y0 = b[1]; if (b[3] > y1) y1 = b[3];
  }
  if (!found) {
    try { map.getView().fit([8100000, 4000000, 10700000, 6200000], { duration: 400 }); } catch (e) {}
    return;
  }
  var pad = Math.max(x1 - x0, y1 - y0) * 0.08 + 1000;
  try {
    map.getView().fit([x0 - pad, y0 - pad, x1 + pad, y1 + pad], { duration: 400, maxZoom: 12 });
  } catch (e) {}
}

/* 城市名 → 数字 ID 反查（工参层的城市列表存中文名，与栅格层的 ID 对齐用） */
var _cityName2Id = null;
function cityNameToId(name) {
  if (!_cityName2Id) {
    _cityName2Id = {};
    if (typeof CITY_NAMES !== 'undefined') {
      for (var id in CITY_NAMES) _cityName2Id[CITY_NAMES[id]] = id;
    }
  }
  return _cityName2Id[name] || null;
}

/* 顶部按钮上的文字：各图层当前城市一致 → 显示该地市名；不一致 → 多值。
   比较统一折算到数字 ID 空间（工参层城市列表是中文名，直接比会永远"多值"）；
   某层没有所选地市数据（citySel='none'）→ 不参与投票，不污染标签 */
function syncCityDropdown() {
  var cur = document.getElementById('cityCur');
  var box = document.getElementById('cityBox');
  var common = null;
  for (var i = 0; i < layers.length; i++) {
    var L = layers[i];
    if (!L.ok || !L.cities) continue;
    var raw;
    if (L.citySel === '*') raw = '*';
    else if (L.citySel === 'none') continue;
    else {
      var cv = L.cities[parseInt(L.citySel, 10)] || '';
      raw = (typeof CITY_NAMES !== 'undefined' && CITY_NAMES[cv]) ? cv : (cityNameToId(cv) || cv);
    }
    if (common === null) common = raw;
    else if (common !== raw) { common = 'mixed'; break; }
  }
  if (common === null || common === 'none') common = STATE.cityFilter || '*';
  if (cur) cur.textContent = common === '*' ? '全部地市' : common === 'mixed' ? '多值'
    : (CITY_NAMES[common] || common);
  if (box) {
    Array.prototype.forEach.call(box.querySelectorAll('.dsel-pop button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-v') === common);
    });
  }
  /* 侧栏下拉同步到选中图层 */
  var sel = document.getElementById('citySel');
  if (sel && selected && selected.cities) {
    sel.value = selected.citySel;
  }
}

function initCityDropdown() {
  var box = document.getElementById('cityBox');
  var btn = document.getElementById('cityBtn');
  if (!box || !btn) return;

  function close() {
    box.classList.remove('open');
    btn.setAttribute('aria-expanded', 'false');
  }
  btn.onclick = function (e) {
    e.stopPropagation();
    var open = box.classList.toggle('open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  Array.prototype.forEach.call(box.querySelectorAll('.dsel-pop button'), function (b) {
    b.onclick = function (e) {
      e.stopPropagation();
      STATE.cityFilter = b.getAttribute('data-v');
      applyToolbarCity();
      syncCityDropdown();
      close();
    };
  });
  document.addEventListener('click', function () {
    if (box.classList.contains('open')) close();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && box.classList.contains('open')) close();
  });
  syncCityDropdown();
}

/* ---- 顶部「着色」下拉：与侧栏「栅格着色」共用同一 applyGridColorMode ---- */
var GMODE_NAME = { rsrp: 'RSRP均值', sinr: 'SINR均值', cov: '覆盖率' };

/* 切换栅格着色模式：含字段支持检查（缺字段回退 RSRP 并提示），
   重建所有栅格图层的分桶，并同步侧栏下拉与顶部按钮两处 UI */
function applyGridColorMode(mode) {
  STATE.bandFilter.clear(); STATE.bandFilterMode = null;   /* 换了指标档位含义全变，之前的档位过滤作废 */
  if (typeof ST !== 'undefined') ST.gen = (ST.gen || 0) + 1;   /* 1229b C2：着色模式变了，作废在途统计导出 */
  /* 字段支持检查：以选中图层（或第一个栅格图层）为准，缺字段则回退并提示 */
  var chk = (selected && selected.kind === 'grid') ? selected : null;
  if (!chk) {
    for (var i0 = 0; i0 < layers.length; i0++) {
      if (layers[i0].kind === 'grid' && layers[i0].ok) { chk = layers[i0]; break; }
    }
  }
  if (mode === 'sinr' && chk && !(chk.sinrCol && chk.ds.num[chk.sinrCol])) {
    showErr('当前栅格数据没有 SINR 字段（需要 SINRMean 列），无法按 SINR 着色。');
    mode = STATE.gridColorMode;
  } else if (mode === 'cov' && chk) {
    var thrCol = chk.rat === '5G' ? chk.cnt105Col : chk.cnt110Col;
    if (!(chk.cntCol && chk.ds.num[chk.cntCol]) || !(thrCol && chk.ds.num[thrCol])) {
      showErr('当前栅格数据缺少 MRCnt / MRCnt_' + (chk.rat === '5G' ? '105' : '110') +
        ' 字段，无法计算 MR 覆盖率。');
      mode = STATE.gridColorMode;
    }
  }
  STATE.gridColorMode = mode;
  var _gridLs = [], _fbNames = [];
  for (var i = 0; i < layers.length; i++) {
    var L = layers[i];
    if (L.kind === 'grid' && L.ok && L.buckets) {
      rebuildBuckets(L, true);  /* 跳过同步 GL 构建，避免卡顿 */
      if (L.bandFallback) _fbNames.push(shortName(L.name));
      _gridLs.push(L);
    }
  }
  /* 只有「部分图层」缺字段时才提示：全缺的情况上面已经报过「没有 SINR 字段」了。
     不提示的话，同一张图上并存两套配色而图例只解释一套，看着像某层数据坏了 */
  if (_fbNames.length && _gridLs.length > _fbNames.length) {
    showErr('这些图层缺少' + (mode === 'sinr' ? 'SINR' : '采样数') +
      '字段，仍按 RSRP 着色：' + _fbNames.join('、'));
    renderLayerList();
  }
  /* WebGL 缓冲异步重建 */
  (function (_ls) {
    var _idx = 0;
    function _next() {
      if (_idx >= _ls.length) { scheduleDraw(); return; }
      var _L = _ls[_idx++];
      buildGridGLAsync(_L).then(_next, _next);
    }
    _next();
  })(_gridLs);
  /* 选区还开着时重算统计（档位分布要跟新指标走） */
  if (currentSel()) applySelection();
  renderLegend();
  /* 重绘等异步 GL 重建完成后统一触发，避免中间黑闪 */
  saveViewState();
  /* 两端 UI 同步：侧栏下拉 + 顶部按钮 */
  var sidebar = document.getElementById('gridColor');
  if (sidebar) sidebar.value = mode;
  var gmCur = document.getElementById('gmodeCur');
  if (gmCur) gmCur.textContent = GMODE_NAME[mode] || 'RSRP';
  var gmBox = document.getElementById('gmodeBox');
  if (gmBox) {
    Array.prototype.forEach.call(gmBox.querySelectorAll('.dsel-pop button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-v') === mode);
    });
  }
}

function initColorModeDropdown() {
  var box = document.getElementById('gmodeBox');
  var btn = document.getElementById('gmodeBtn');
  if (!box || !btn) return;

  function close() {
    box.classList.remove('open');
    btn.setAttribute('aria-expanded', 'false');
  }
  btn.onclick = function (e) {
    e.stopPropagation();
    var open = box.classList.toggle('open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  Array.prototype.forEach.call(box.querySelectorAll('.dsel-pop button'), function (b) {
    b.onclick = function (e) {
      e.stopPropagation();
      applyGridColorMode(b.getAttribute('data-v'));
      close();
    };
  });
  document.addEventListener('click', function () {
    if (box.classList.contains('open')) close();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && box.classList.contains('open')) close();
  });
  var cur = document.getElementById('gmodeCur');
  if (cur) cur.textContent = GMODE_NAME[STATE.gridColorMode] || 'RSRP';
}

function initMap() {
  map = new ol.Map({
    target: 'map',
    layers: [],
    view: new ol.View({
      center: [0, 0],
      zoom: 4,
      minZoom: 3,
      maxZoom: 19,
      constrainResolution: false
    })
  });
  cv = document.getElementById('pts');
  ctx = cv.getContext('2d');

  map.on('postrender', scheduleDraw);

  /* 缩放/平移动画过程中只画快速圆点：动画每帧都重绘，画全扇区会把动画卡成 PPT。
     停稳 250ms 后再补画一次全扇区，避免连续缩放时每停一下就卡一次 */
  map.on('movestart', function () { STATE.navigating = true; STATE._dragging = true; });
  map.on('moveend', function () {
    STATE._dragging = false;
    STATE.navigating = false;
    clearTimeout(map._navT);
    map._navT = setTimeout(scheduleDraw, 250);
  });

  /* 实时经纬度显示已移除（v114） */

  map.on('singleclick', function (evt) {
    pickAt(evt.pixel);
  });

  /* 去掉 OL 自带的多余控件：
     - attribution：点击会展开「© 天地图」，该位置改放主题切换按钮
     - rotate：「指北/旋转复位」按钮，默认停在**右上角**，本应用不旋转地图用不到；
       它靠 ol-hidden 类隐藏，而该类带 .25s 过渡，一旦被重新触发就会闪出一个
       跟随主题配色的方块（浅色白、深色黑）
     注意：判断依据用**元素类名**而不是 c.getClassName()——
     OL 10 的控件对象没有这个方法，用它判断会静默失效（这段代码以前就没生效过，
     一直是靠 CSS 兜住的） */
  map.getControls().forEach(function (c) {
    var el = c && c.element;
    var cn = (el && el.className) ? String(el.className) : '';
    if (cn.indexOf('ol-attribution') >= 0 || cn.indexOf('ol-rotate') >= 0) {
      map.removeControl(c);
    }
  });
}

/* ---- 深色 / 浅色主题 ---- */
function applyTheme(mode) {
  var light = (mode === 'light');
  document.documentElement.classList.toggle('light', light);
  var btn = document.getElementById('btnTheme');
  if (btn) {
    /* 图标=当前模式，提示文字写清楚点击后的动作 */
    var tip = light ? '当前：浅色模式 · 点击切换到深色' : '当前：深色模式 · 点击切换到浅色';
    btn.title = tip;
    btn.setAttribute('aria-label', tip);
  }
  if (map) scheduleDraw();
}

function initTheme() {
  var saved = lsGet('theme', '');
  if (saved !== 'light' && saved !== 'dark') {
    saved = (global.matchMedia && global.matchMedia('(prefers-color-scheme: light)').matches)
      ? 'light' : 'dark';
  }
  applyTheme(saved);
  var btn = document.getElementById('btnTheme');
  if (btn) {
    btn.onclick = function () {
      var next = document.documentElement.classList.contains('light') ? 'dark' : 'light';
      lsSet('theme', next);
      applyTheme(next);
    };
  }
}

/* 可用底图：高德走免密钥接口（GCJ-02），天地图需密钥（CGCS2000）。
   选高德时自动开启坐标纠偏（数据 WGS84 → GCJ-02），不需要用户手动开。 */
var BASE_LAYERS = [
  { id: 'amapVec', name: '高德矢量', gcj: true,  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 12l9 4 9-4"/><path d="M3 17l9 4 9-4"/></svg>' },
  { id: 'amapImg', name: '高德影像', gcj: true,  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 15l5-5 4 4 3-3 6 6"/><circle cx="8.5" cy="8.5" r="1.3"/></svg>' },
  { id: 'tdVec',   name: '天地图矢量', gcj: false, needKey: true, icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 12l9 4 9-4"/><path d="M3 17l9 4 9-4"/></svg>' },
  { id: 'tdImg',   name: '天地图影像', gcj: false, needKey: true, icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 15l5-5 4 4 3-3 6 6"/><circle cx="8.5" cy="8.5" r="1.3"/></svg>' },
  { id: 'tdTer',   name: '天地图地形', gcj: false, needKey: true, icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 19l6-8 4 4 3-5 7 9z"/><path d="M2 22h20"/></svg>' },
  { id: 'none',    name: '无底图', gcj: false, icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/></svg>' }
];
/* 天地图底图与配套注记（注记随底图一起加载） */
var BASE_ANNO = { tdImg: 'cia', tdVec: 'cva', tdTer: 'cta' };
var BASE_NAME = {
  amapImg: '高德影像', amapVec: '高德矢量',
  tdImg: '天地图影像', tdVec: '天地图矢量', tdTer: '天地图地形', none: '无底图'
};
/* 旧版只存了 img/vec/ter（都指天地图），读回来时映射一次 */
function normBaseId(id) {
  var m = { img: 'tdImg', vec: 'tdVec', ter: 'tdTer' };
  return m[id] || id || 'amapImg';
}
function baseDef(id) {
  for (var i = 0; i < BASE_LAYERS.length; i++) if (BASE_LAYERS[i].id === id) return BASE_LAYERS[i];
  return BASE_LAYERS[0];
}

/* 高德免密钥瓦片：四个域名轮询，影像 style=6，矢量含中文标注 style=8 */
function amapSource(kind) {
  var urls = ['1', '2', '3', '4'].map(function (s) {
    return kind === 'img'
      ? 'https://webst0' + s + '.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}'
      : 'https://webrd0' + s + '.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}';
  });
  return new ol.source.XYZ({
    urls: urls,
    /* file:// 打开时 origin 是 null，带 crossOrigin 会被 CORS 拦掉整张瓦片；
       本工具不读瓦片像素，不需要画布同源，所以本地文件模式直接不设 */
    crossOrigin: FILE_MODE ? null : 'anonymous',
    maxZoom: 18,
    attributions: '© 高德地图'
  });
}

/* 高德影像注记层：style=8 + ltype=4 是透明底的地名/POI 标注，
   单独叠在卫星图上才有字（style=6 是纯影像，不带任何文字） */
function amapAnnoSource() {
  var urls = ['1', '2', '3', '4'].map(function (s) {
    return 'https://wprd0' + s + '.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scl=1&style=8&ltype=4&x={x}&y={y}&z={z}';
  });
  return new ol.source.XYZ({
    urls: urls,
    crossOrigin: FILE_MODE ? null : 'anonymous',
    maxZoom: 18
  });
}

function makeTileSource(layer, tk) {
  if (layer === 'amapImg') return amapSource('img');
  if (layer === 'amapVec') return amapSource('vec');
  /* 内部底图 ID（tdImg/tdVec/tdTer）→ 天地图 WMTS 图层名（img/vec/ter）。
     直接拿内部 ID 当 LAYER 会 404（模块化重构引入的回归） */
  var tdtLayer = ({ tdImg: 'img', tdVec: 'vec', tdTer: 'ter' })[layer] || layer;
  var src = new ol.source.XYZ({
    url: tdtUrl(tdtLayer, tk, STATE.sub),
    crossOrigin: FILE_MODE ? null : 'anonymous',
    maxZoom: 18,
    attributions: '© 天地图'
  });
  src.on('tileloadend', function () { setTdtStatus('底图正常', 'ok'); });
  src.on('tileloaderror', function () {
    setTdtStatus('密钥无效或未开通该服务', 'warn');
    showErr('天地图瓦片加载失败：请检查密钥（tk）是否有效、是否已开通对应服务。');
  });
  return src;
}

function rebuildBase() {
  if (baseLayer) { map.removeLayer(baseLayer); baseLayer = null; }
  Object.keys(overlayLayers).forEach(function (k) {
    map.removeLayer(overlayLayers[k]);
  });
  overlayLayers = {};
  map.getLayers().clear();
  updateTdtStatus();

  var id = normBaseId(STATE.base);
  var def = baseDef(id);
  /* 没配天地图密钥时天地图项不可用，自动退回高德 */
  var _fbCrsChanged = false;
  if (def.needKey && !STATE.tk) {
    id = 'amapImg'; STATE.base = id; def = baseDef(id);
    /* 1229f C8：回退到高德（GCJ-02）必须同步坐标系——恢复存档是天地图底图但密钥已删时，
       crsMode 还停在 0，图层按 WGS84 投影压在高德底图上偏两三百米 */
    if (STATE.crsMode !== 1) { STATE.crsMode = 1; _fbCrsChanged = true; }
  }
  if (id === 'none') { scheduleDraw(); return; }

  baseSource = makeTileSource(id, STATE.tk);
  baseLayer = new ol.layer.Tile({ source: baseSource, zIndex: 1 });
  map.addLayer(baseLayer);

  /* 高德影像：叠加透明注记层，否则卫星图上一个字都没有 */
  if (id === 'amapImg') {
    var aanoSrc = amapAnnoSource();
    var aanoLay = new ol.layer.Tile({ source: aanoSrc, zIndex: 2 });
    overlayLayers['amapAnno'] = aanoLay;
    map.addLayer(aanoLay);
  }
  /* 天地图影像/矢量/地形：配配套注记（cia/cva/cta） */
  var anno = BASE_ANNO[id];
  if (anno && STATE.tk) {
    var anoSrc = makeTileSource(anno, STATE.tk);
    var anoLay = new ol.layer.Tile({ source: anoSrc, zIndex: 2 });
    overlayLayers[anno] = anoLay;
    map.addLayer(anoLay);
  }
  scheduleDraw();
  /* 1229f C8：坐标系被回退改掉时与 applyBase 同口径重投影（标记/选区/测量/图层） */
  if (_fbCrsChanged) {
    try { syncBaseDropdown(); } catch (e) {}
    if (typeof reprojectUserMarkers === 'function') reprojectUserMarkers(false);
    if (typeof reprojectSelections === 'function') reprojectSelections(false);
    if (typeof reprojectMeasurements === 'function') reprojectMeasurements(false);
    if (typeof ST !== 'undefined') ST.gen = (ST.gen || 0) + 1;
    if (layers.length && typeof reprojectAll === 'function') reprojectAll();
  }
}

/* 底图下拉按「是否配了天地图密钥」动态生成 */
function renderBaseList() {
  var box = document.getElementById('baseList');
  if (!box) return;
  var h = '';
  for (var i = 0; i < BASE_LAYERS.length; i++) {
    var b = BASE_LAYERS[i];
    /* 没配密钥的天地图项也列出来，置灰并提示怎么配——
       直接不显示会让人以为"这个版本没有天地图" */
    var locked = !!(b.needKey && !STATE.tk);
    var cls = (STATE.base === b.id ? 'on ' : '') + (locked ? 'off' : '');
    h += '<button type="button" role="option" data-v="' + b.id + '"' +
      (cls.trim() ? ' class="' + cls.trim() + '"' : '') +
      (locked ? ' data-lock="1" title="需要在顶栏「天地图」里配置密钥"' : '') +
      '>' + (b.icon || '') + '<span>' + b.name + (locked ? '（需密钥）' : '') + '</span></button>';
  }
  box.innerHTML = h;
  Array.prototype.forEach.call(box.querySelectorAll('button'), function (el) {
    el.onclick = function (e) {
      e.stopPropagation();
      if (el.getAttribute('data-lock')) {
        var bb0 = document.getElementById('baseBox');
        if (bb0) bb0.classList.remove('open');
        var tp = document.getElementById('tkPop');
        if (tp) tp.classList.add('show');
        showErr('天地图需要密钥：粘贴密钥后点保存，底图列表里即可切换。');
        return;
      }
      applyBase(el.getAttribute('data-v'));
      var bb = document.getElementById('baseBox');
      if (bb) bb.classList.remove('open');
    };
  });
}

/* 切底图时坐标系变了：把用户放的标记（图钉、拾取点）按存的 WGS84 经纬度重新换算
   到新底图上，视图中心也换到同一个真实点——切图前后看的是同一处，不用重新搜。
   图钉/拾取点存的 lon/lat 本来就是 WGS84（1106j 起），直接换算即可。
   注意：只动用户放的标记；选区（场景/框选/圆形）存的是旧墨卡托坐标，
   切图后仍按旧坐标画，那是另一处待修，不在这里动。 */
function reprojectUserMarkers(oldGcj) {
  var newGcj = (STATE.crsMode === 1);
  if (oldGcj === newGcj) return;
  function toNew(lon, lat) {   /* WGS84 -> 当前底图坐标系的墨卡托 */
    var g = (newGcj && typeof wgs84ToGcj02 === 'function') ? wgs84ToGcj02(lon, lat) : [lon, lat];
    return [lonToMercX(g[0]), latToMercY(g[1])];
  }
  /* 视图中心：旧墨卡托 -> 经纬度 -> 反解回 WGS84（旧底图是高德时）-> 新墨卡托 */
  if (typeof map !== 'undefined' && map && map.getView) {
    var c = map.getView().getCenter();
    if (c) {
      var ll = mercToLonLat(c[0], c[1]);
      if (oldGcj && typeof gcj02ToWgs84 === 'function') ll = gcj02ToWgs84(ll[0], ll[1]);
      map.getView().setCenter(toNew(ll[0], ll[1]));
    }
  }
  if (STATE.pin) {
    var pc = toNew(STATE.pin.lon, STATE.pin.lat);
    STATE.pin.mx = pc[0]; STATE.pin.my = pc[1];
  }
  var cp = STATE.coordPick;
  if (cp) {
    var cc = toNew(cp.lon, cp.lat);
    cp.x = cc[0]; cp.y = cc[1];
    if (cp.near) {
      var nc = toNew(cp.near.lon, cp.near.lat);
      cp.near.x = nc[0]; cp.near.y = nc[1];
      /* 切底图后最近栅格距离也要保持地面米（与拾取时同口径），不能退回墨卡托差 */
      if (cp.near.lon !== undefined && cp.near.lat !== undefined) cp.near.dist = groundDist([cp.lon, cp.lat], [cp.near.lon, cp.near.lat]);
    }
  }
  if (typeof scheduleDraw === 'function') scheduleDraw();
}

/* 切底图：同步坐标纠偏开关（高德 GCJ-02 要纠偏，天地图不纠），
   纠偏状态变了就重投影所有图层 */
function applyBase(id) {
  id = normBaseId(id);
  var def = baseDef(id);
  if (def.needKey && !STATE.tk) { showErr('天地图需要先在左侧配置密钥'); return; }
  STATE.base = id;
  var wantGcj = !!def.gcj;
  var changed = (STATE.crsMode === 1) !== wantGcj;
  STATE.crsMode = wantGcj ? 1 : 0;
  rebuildBase();
  syncBaseDropdown();
  if (changed) reprojectUserMarkers(!wantGcj);   /* 旧底图是不是高德 */
  if (changed && typeof reprojectSelections === 'function') reprojectSelections(!wantGcj);
  if (changed && typeof reprojectMeasurements === 'function') reprojectMeasurements(!wantGcj);
  saveViewState();
  if (changed && typeof ST !== 'undefined') ST.gen = (ST.gen || 0) + 1;   /* 1229b C2：计算中切底图作废在途统计导出（旧环判新帧点会混算） */
  if (changed && typeof reprojectAll === 'function') reprojectAll();
}

function setTdtStatus(text, kind) {
  var st = document.getElementById('tkStat');           /* 弹窗头部状态 */
  if (st) { st.textContent = text; st.className = 'tk-stat' + (kind ? ' ' + kind : ''); }
  clearTimeout(setTdtStatus._t);
  if (kind === 'ok') {
    setTdtStatus._t = setTimeout(updateTdtStatus, 4000);
  }
}

function updateTdtStatus() {
  var st = document.getElementById('tkStat');
  if (!st) return;
  if (!STATE.tk) {
    st.textContent = '未配置密钥';
    st.className = 'tk-stat warn';
    return;
  }
  st.textContent = maskKey(STATE.tk);
  st.className = 'tk-stat ok';
}

/* ---- 密钥下拉与输入联动 ---- */
function renderKeySelect() {
  var sel = document.getElementById('tkSel');
  if (!STATE.keys.length) {
    sel.innerHTML = '<option value="">（还没有保存的密钥）</option>';
    sel.disabled = true;
  } else {
    var h = '';
    for (var i = 0; i < STATE.keys.length; i++) {
      h += '<option value="' + i + '"' +
        (STATE.keys[i] === STATE.tk ? ' selected' : '') + '>' + esc(maskKey(STATE.keys[i])) + '</option>';
    }
    sel.innerHTML = h;
    sel.disabled = false;
  }
  updateTdtStatus();
}

/* ============================ 9. 渲染 ============================ */

var drawPending = false;

function scheduleDraw() {
  if (drawPending) return;
  drawPending = true;
  requestAnimationFrame(function () { drawPending = false; drawAll(); });
}

function transformOf(map, size) {
  var p0 = map.getPixelFromCoordinate([0, 0]);
  var p1 = map.getPixelFromCoordinate([1, 0]);
  var p2 = map.getPixelFromCoordinate([0, 1]);
  if (!p0 || !p1 || !p2) return null;
  return [p1[0] - p0[0], p1[1] - p0[1], p2[0] - p0[0], p2[1] - p0[1], p0[0], p0[1]];
}

function drawAll() {
  if (!map) return;
  var size = map.getSize();
  if (!size || !size[0]) return;
  var w = size[0], h = size[1];
  var dpr = Math.min(global.devicePixelRatio || 1, 2);
  /* 4K / 多屏拼接时限制画布总像素，避免显存与逐帧重绘压力 */
  while (dpr > 1 && w * dpr * (h * dpr) > 16000000) dpr -= 0.25;
  var cw = Math.round(w * dpr), chh = Math.round(h * dpr);
  if (cv.width !== cw || cv.height !== chh) {
    cv.width = cw; cv.height = chh;
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cw, chh);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  var t = transformOf(map, size);
  if (!t) return;
  var view = map.getView();
  var res = view.getResolution();
  var ext = view.calculateExtent(size);
  var pad = 10 * res;
  var box = [ext[0] - pad, ext[1] - pad, ext[2] + pad, ext[3] + pad];

  var glUsed = false;
  var siteGlUsed = false;
  /* 1229a：多边形选区判定掩膜每帧只建一次，多栅格层共用（此前每层 drawGrid
     各建一遍，手绘顶点多时重复扫描线填充，是多层同开时变慢/像没画的原因之一） */
  var _frameSel = (typeof currentSelDraw === 'function') ? currentSelDraw() : ((typeof currentSel === 'function') ? currentSel() : null);   /* 1229f C9：矩形/圆形拖拽中实时压暗 */
  var _frameSelTest = (_frameSel && _frameSel.type === 'poly' && typeof makeSelTest === 'function')
    ? makeSelTest(_frameSel) : null;
  for (var i = 0; i < layers.length; i++) {
    var L = layers[i];
    if (!L.visible || !L.ok) continue;
    if (L.kind === 'grid') {
      /* WebGL 优先（千万级也不卡），不可用时回退 Canvas */
      if (glDrawGrid(L, t, w, h, box, dpr, !glUsed)) glUsed = true;
      else drawGrid(ctx, L, t, w, h, box, _frameSel, _frameSelTest);
    }
    else if (L.kind === 'site') {
      /* 1106g 图层不透明度：Canvas 路径靠 ctx.globalAlpha 乘，WebGL 路径靠着色器 uniform 乘 */
      var _sao = ctx.globalAlpha;
      if (L.opacity != null) ctx.globalAlpha = _sao * L.opacity;
      if (!siteGlUsed && !glsClearFrame(w, h, dpr)) { drawSites(ctx, L, t, w, h, box); }
      else if (glDrawSites(L, t, w, h, box, dpr)) siteGlUsed = true;
      else drawSites(ctx, L, t, w, h, box);
      ctx.globalAlpha = _sao;
    }
    else if (L.kind === 'vector') {
      var _vao = ctx.globalAlpha;
      if (L.opacity != null) ctx.globalAlpha = _vao * L.opacity;
      drawVector(ctx, L, t, w, h, box);
      ctx.globalAlpha = _vao;
    }
  }
  /* 本帧没有任何可见栅格层走 WebGL 时补一次清屏：
     #glpts 是共享画布，不清的话取消勾选/移除图层后上一帧的采样点会残留 */
  if (GLR && GLR.ok && !glUsed) glClearFrame(w, h, dpr);
  /* 站点画布同理：无可见站点层走 WebGL 时清掉残留 */
  if (GLS && GLS.ok && !siteGlUsed) glsClearFrame(w, h, dpr);

  if (STATE.selBox || STATE.selDrag || STATE.selCircle || STATE.selCircleDrag ||
      STATE.coordPick || (STATE.polyPts && STATE.polyPts.length)) drawSelection(ctx, t, w, h);
  if (STATE.measPts && STATE.measPts.length) drawMeasure(ctx, t, w, h);
  if (STATE.pin) drawPin(ctx, t, w, h);
  if (STATE.hlCell) drawHlCell(ctx, t, w, h);
  drawSelRings(ctx, t, w, h, box);
  drawGcpHl(ctx, t, w, h, box);
}

/* 搜索命中小区红框：持久显示，点清除才消失 */
function drawHlCell(c, t, w, h) {
  var hl = STATE.hlCell;
  var L = hl.L, i = hl.i;
  if (!L || !L.ok || layers.indexOf(L) < 0) { STATE.hlCell = null; return; }
  if (!L.visible) return;   /* 1229f B1：关层/切制式后圈不悬空，状态保留、重开自动回来 */
  strokeSiteHl(c, L, i, t, w, h);
}

/* 1229f B1/B2：工参行当前是否画在图上（显隐+地市+筛选+图例分组，与拾取 consider 同口径）。
   联动圈/选择圈绘制前逐行判，状态本身不清，条件恢复后圈自动回来。 */
function siteRowShown(L, i) {
  if (!L || !L.ok || !L.visible) return false;
  if (L.citySel === 'none') return false;
  if (L.citySel !== undefined && L.citySel !== '*' && L.cityIdx && L.cityIdx[i] !== parseInt(L.citySel, 10)) return false;
  if (L.rowPass && !L.rowPass[i]) return false;
  if (STATE.siteGroupFilter && STATE.siteGroupFilter.size && L.colorGroups && L._grpOf) {
    var _g = L.colorGroups[L._grpOf[i]];
    if (!_g || !STATE.siteGroupFilter.has(_g.key)) return false;
  }
  return true;
}

/* 工参单要素高亮圈：扇区边框（室分画圆），搜索高亮与选择页共用同一画法 */
function strokeSiteHl(c, L, i, t, w, h) {
  if (!L.mx || !L.my) return;   /* 未投影时无内容可画，下一帧补画（与 drawLabels 同口径） */
  var x = L.mx[i], y = L.my[i];
  if (!isFinite(x) || !isFinite(y)) return;
  var px = t[0] * x + t[2] * y + t[4];
  var py = t[1] * x + t[3] * y + t[5];
  // 判断是否室分
  var stypeArr = L.ds.stype;
  var sv = stypeArr ? stypeArr[i] : '';
  var isIndoor = typeof sv === 'string' && /室分|室内/.test(sv);
  var is5g = (L.rat === '5G');
  /* 1107a：扇区形状（图层级全局值）优先于制式默认值；室分圆固定 */
  var _shpHl = sectorShapeOf(L);
  var mR = isIndoor ? (is5g ? 15 : 20) : _shpHl.r;
  var beamHl = _shpHl.beam;
  if (!isIndoor && siteUseBand(L)) {
    var _bkHl = buildBandInfo(L);
    var _kHl = _bkHl && _bkHl[i] ? _bkHl[i] : null;
    var _bstHl = _kHl ? BAND_STYLE[_kHl] : null;
    var _ovHl = (_kHl && L.bandOverride && L.bandOverride[_kHl]) ? L.bandOverride[_kHl] : null;
    if (_ovHl) {
      if (isFinite(_ovHl.r)) mR = _ovHl.r;
      if (isFinite(_ovHl.beam)) beamHl = _ovHl.beam;
    } else if (_bstHl) {
      mR = _bstHl.r; beamHl = _bstHl.beam;
    }
  }
  var _cosHl = viewCosLat();
  var rp = mR * Math.abs(t[0]) / _cosHl;   /* #1：地面米除 cos(纬度)，与扇形绘制同尺度；#15：统一钳 500px（室分圆 200px） */
  if (!(rp > 0)) rp = 40;
  if (rp < 2) rp = 2;
  if (rp > (isIndoor ? 200 : 500)) rp = (isIndoor ? 200 : 500);
  if (px < -rp - 20 || py < -rp - 20 || px > w + rp + 20 || py > h + rp + 20) return;
  /* 1106w：高亮圈加粗加深（4G 扇区同为红色，旧 2.5px 易与扇区糊在一起）；与栅格/边界高亮同一套 */
  c.strokeStyle = '#c0392b';
  c.lineWidth = 4;
  c.beginPath();
  if (isIndoor) {
    c.arc(px, py, rp, 0, Math.PI * 2);
  } else {
    var azArr = L.azCol ? L.ds.num[L.azCol] : null;
    var az = azArr ? azArr[i] : 0;
    var beam = beamHl;
    // 方位角 0=北顺时针，转 canvas 弧度（0=东逆时针为正？canvas 用 0=东顺时针）
    // 统一：azDeg 北起顺时针 → canvas 角 = azDeg*PI/180 - PI/2
    var a0 = (az - beam / 2) * Math.PI / 180 - Math.PI / 2;
    var a1 = (az + beam / 2) * Math.PI / 180 - Math.PI / 2;
    c.moveTo(px, py);
    c.arc(px, py, rp, a0, a1);
    c.closePath();
  }
  c.stroke();
}

/* 选择页的圈：每个有选择的可见图层，命中的要素各画一个搜索同款高亮圈。
   栅格画格子边框（与 paintCells 同一尺寸公式），工参复用搜索的扇区/圆圈画法；
   边界在 drawVectorHighlight 里画（与搜索高亮同一路径）。 */
function drawSelRings(c, t, w, h, box) {
  for (var li = 0; li < layers.length; li++) {
    var L = layers[li];
    if (!L || !L.ok || !L.visible) continue;
    var idx = L.selIdx;
    if (!idx || !idx.length) continue;
    if (!L.mx || !L.my) continue;   /* 未投影时无内容可画，下一帧补画 */
    /* 地市筛选：圈也要跟着过滤（与工参注记同口径），否则切了地市、别的城市的圈还画着 */
    if (L.citySel === 'none') continue;
    var _csIdx = (L.citySel && L.citySel !== '*') ? parseInt(L.citySel, 10) : -1;
    if (L.kind === 'grid') {
      var yc = (box[1] + box[3]) * 0.5;
      var latRad = 2 * Math.atan(Math.exp(yc / 6378137)) - Math.PI / 2;
      var cosLat = Math.cos(latRad);
      if (!(cosLat > 0.05)) cosLat = 0.05;
      var cw = Math.max(0.8, (L.dLon || 0.0002) * DEG2MERC * Math.abs(t[0]));
      var ch = Math.max(0.8, (L.dLat || 0.00018) * DEG2MERC / cosLat * Math.abs(t[3]));
      var hw = cw * 0.5, hh = ch * 0.5;
      /* 1106w：与搜索高亮同一套（深红、4px） */
      c.strokeStyle = '#c0392b';
      c.lineWidth = 4;
      c.beginPath();
      var _bfOn2 = !!(STATE.bandFilter && STATE.bandFilter.size && (!STATE.bandFilterMode || (L.bandMode || 'rsrp') === STATE.bandFilterMode));   /* 1229f B2 */
      for (var k = 0; k < idx.length; k++) {
        if (_csIdx >= 0 && L.cityIdx && L.cityIdx[idx[k]] !== _csIdx) continue;
        if (L.rowPass && !L.rowPass[idx[k]]) continue;   /* 1229f B2：被筛选掉的行不画圈 */
        if (_bfOn2 && typeof gridRowBand === 'function' && !STATE.bandFilter.has(gridRowBand(L, idx[k], L.bandMode || 'rsrp'))) continue;   /* 1229f B2：非所选档不画圈 */
        var x = L.mx[idx[k]], y = L.my[idx[k]];
        if (!isFinite(x) || !isFinite(y)) continue;
        var px = t[0] * x + t[2] * y + t[4];
        var py = t[1] * x + t[3] * y + t[5];
        if (px < -cw - 4 || py < -ch - 4 || px > w + cw + 4 || py > h + ch + 4) continue;
        c.rect(px - hw, py - hh, cw, ch);
      }
      c.stroke();
    } else if (L.kind === 'site') {
      for (var k2 = 0; k2 < idx.length; k2++) {
        if (!siteRowShown(L, idx[k2])) continue;   /* 1229f B2：地市/筛选/图例分组过滤掉的行不画圈 */
        strokeSiteHl(c, L, idx[k2], t, w, h);
      }
    }
  }
}


/* 栅格模块联动工参的高亮圈（1107j）：每个匹配到的工参行画一个搜索同款圈。
   与选择页 drawSelRings 同画法（strokeSiteHl，深红 4px）；
   1229f B1：绘制认图层勾选/地市/筛选/图例分组（状态保留，重开自动回来，与 1228a cellSel 口径一致），
   状态存在各工参层的 L.gcpHlIdx 里，与搜索 STATE.hlCell、选择 L.selIdx 分开。 */
function drawGcpHl(c, t, w, h, box) {
  for (var li = 0; li < layers.length; li++) {
    var L = layers[li];
    if (!L || !L.ok || L.kind !== 'site' || !L.visible) continue;
    var idx = L.gcpHlIdx;
    if (!idx || !idx.length) continue;
    if (!L.mx || !L.my) continue;   /* 未投影时无内容可画，下一帧补画 */
    for (var k = 0; k < idx.length; k++) {
      if (!siteRowShown(L, idx[k])) continue;
      strokeSiteHl(c, L, idx[k], t, w, h);
    }
  }
}


/* 定位标记 */
function drawPin(c, t, w, h) {
  var p = STATE.pin;
  var px = t[0] * p.mx + t[2] * p.my + t[4];
  var py = t[1] * p.mx + t[3] * p.my + t[5];
  if (px < -260 || py < -260 || px > w + 260 || py > h + 260) return;

  c.beginPath();
  c.arc(px, py, 11, 0, Math.PI * 2);
  c.fillStyle = 'rgba(59,130,246,0.22)';
  c.fill();
  c.beginPath();
  c.arc(px, py, 5, 0, Math.PI * 2);
  c.fillStyle = '#3b82f6';
  c.fill();
  c.lineWidth = 1.8;
  c.strokeStyle = '#ffffff';
  c.stroke();

  c.strokeStyle = 'rgba(59,130,246,0.95)';
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(px - 18, py); c.lineTo(px - 8, py);
  c.moveTo(px + 8, py); c.lineTo(px + 18, py);
  c.moveTo(px, py - 18); c.lineTo(px, py - 8);
  c.moveTo(px, py + 8); c.lineTo(px, py + 18);
  c.stroke();

  var txt = p.lon.toFixed(6) + ', ' + p.lat.toFixed(6);
  c.font = '12px "Microsoft YaHei","PingFang SC",sans-serif';
  c.textBaseline = 'middle';
  var tw = c.measureText(txt).width;
  var bw = tw + 16, bh = 24;
  var bx = px + 16, by = py + 12;
  if (bx + bw > w - 6) bx = px - 16 - bw;
  if (by + bh > h - 6) by = py - 12 - bh;
  roundRect(c, bx, by, bw, bh, 6);
  c.fillStyle = 'rgba(20,22,26,0.94)';
  c.fill();
  c.strokeStyle = 'rgba(59,130,246,0.75)';
  c.lineWidth = 1;
  c.stroke();
  c.fillStyle = '#e6e8ec';
  c.fillText(txt, bx + 8, by + bh / 2 + 0.5);
}

function roundRect(c, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/* 逐点绘制格子。selTest 存在时按 inside 只画选中/未选中的那一批。
   无描边时每档合成一个 path 一次 fill：原来每格一次 fillRect，几十万次 canvas 调用是主要耗时；
   合并后只有 6 次 fill。格子本身不重叠（栅格），近看与逐个 fillRect 像素一致；
   远看亚像素格子不再重复叠加，颜色反而更干净 */
/* 1229g 缝线修复：mx/my 是 Float32Array，墨卡托坐标量级（x 约 1.3e7、y 约 4e6）
   下量化步长约 1m/0.5m，相邻格中心间距周期性比真实步长多出近 1m，而绘制宽度
   按精确步长算，周期性透出底图细白线（实测 z17 缝距 443px≈22 格，与量化周期
   吻合）。修法：绘制尺寸按量化步长外扩（只动绘制，拾取/统计口径不变）；
   同档重叠无副作用，异档边界糊不到 1px。返回 [padW, padH]（CSS px，总外扩量）。 */
function gridSeamPad(box, t) {
  function ulp(v) {
    var a = Math.abs(v);
    if (!(a > 1)) return 0;
    return Math.pow(2, Math.floor(Math.log2(a)) - 23);
  }
  var cx = (box[0] + box[2]) * 0.5, cy = (box[1] + box[3]) * 0.5;
  return [ulp(cx) * Math.abs(t[0]) + 0.6, ulp(cy) * Math.abs(t[3]) + 0.6];
}

function paintCells(c, L, t, w, h, box, cw, ch, selTest, inside) {
  var mx = L.mx, my = L.my;
  var t0 = t[0], t1 = t[1], t2 = t[2], t3 = t[3], t4 = t[4], t5 = t[5];
  var b0 = box[0], b1 = box[1], b2 = box[2], b3 = box[3];
  var hw = cw * 0.5, hh = ch * 0.5;
  var bandsFill = gridFill(L);
  /* 1229a 图例点选过滤：非所选档完全不画（此前降到 10% 不透明度，其余颜色变浅发绿；
     与工参分组「仅显示所选」同口径，可多选） */
  var _bfSet = STATE.bandFilter;
  var _bfOn = !!(_bfSet && _bfSet.size && (!STATE.bandFilterMode || (L.bandMode || 'rsrp') === STATE.bandFilterMode));   /* 1229b B3：只过滤同指标模式层 */
  var _a0 = c.globalAlpha;
  for (var b = 0; b < L.bandCount; b++) {
    if (_bfOn && !_bfSet.has(b)) continue;
    var idx = L.buckets[b];
    if (!idx.length) continue;
    c.fillStyle = bandsFill[b];
    c.beginPath();
    var _pending = 0;   /* 1229a：分批 fill，避免多边形选区下几十万 rect 堆成一个巨型 path 后整批不画 */
    for (var k = 0; k < idx.length; k++) {
      var i = idx[k];
      var x = mx[i], y = my[i];
      if (x < b0 || x > b2 || y < b1 || y > b3) continue;
      if (selTest && (selTest(x, y) !== inside)) continue;
      var px = t0 * x + t2 * y + t4;
      var py = t1 * x + t3 * y + t5;
      if (px < -cw || py < -ch || px > w + cw || py > h + ch) continue;
        c.rect(px - hw, py - hh, cw, ch);
        if (++_pending >= 50000) { c.fill(); c.beginPath(); _pending = 0; }
    }
    c.fill();
  }
  if (_bfOn) c.globalAlpha = _a0;
}

function drawGrid(c, L, t, w, h, box, frameSel, frameSelTest) {
  if (!L.mx || !L.my || !L.buckets) return;   /* 1229f C5：恢复窗口未投影/未分桶不画 */
  var mx = L.mx, my = L.my;
  var t0 = t[0], t1 = t[1], t2 = t[2], t3 = t[3], t4 = t[4], t5 = t[5];
  var b0 = box[0], b1 = box[1], b2 = box[2], b3 = box[3];

  /* 锁死真实尺寸：格子宽高 = 栅格步长在当前缩放下的像素跨度。
     经向用墨卡托 x 直接换算；纬向需按当前纬度做 1/cos 补偿。 */
  var yc = (b1 + b3) * 0.5;
  var latRad = 2 * Math.atan(Math.exp(yc / 6378137)) - Math.PI / 2;
  var cosLat = Math.cos(latRad);
  if (!(cosLat > 0.05)) cosLat = 0.05;
  var cw = Math.max(0.8, (L.dLon || 0.0002) * DEG2MERC * Math.abs(t0));
  var ch = Math.max(0.8, (L.dLat || 0.00018) * DEG2MERC / cosLat * Math.abs(t3));
  /* 全自动聚合，无需手动开关：格子在屏幕上不足 2px（缩得太远、单个格子已不可辨）
     时按屏幕网格聚合绘制；放大到格子清晰时自动恢复全细节绘制。
     缩放动画中点很多时也聚合，保证动画不卡。
     有选区时保持逐点绘制，以保留选区压暗效果 */
  var _selNow = (arguments.length >= 7) ? frameSel : ((typeof currentSelDraw === 'function') ? currentSelDraw() : currentSel());   /* 1229f C9 */
  /* 1229a：格子不足 2px 时选区内也走屏幕聚合（判定仍逐点走 selTest，只是不再
     把几十万亚像素格子逐个塞进 Canvas path）；导航降级仍只在无选区时用 */
  var agg = (cw < 2 && ch < 2) || (!_selNow && STATE.navigating && L.total > 80000);
  if (global.__viewer) global.__viewer.lastCell = { cw: cw, ch: ch, agg: agg };

  /* 半透明叠加：让底图透出来，便于对照地物（30% 透明 = 不透明度 0.7） */
  var alpha0 = c.globalAlpha;
  var gAlpha = GRID_ALPHA * (L.opacity == null ? 1 : L.opacity);

  var st = (arguments.length >= 7)
    ? (_selNow ? (frameSelTest || makeSelTest(_selNow)) : null)
    : makeSelTest(_selNow);
  if (!agg) {
    var _pad = gridSeamPad(box, t);   /* 1229g：外扩盖量化缝 */
    if (st) {
      /* 有选区时：只画选区内，选区外不画 */
      c.globalAlpha = gAlpha;
      paintCells(c, L, t, w, h, box, cw + _pad[0], ch + _pad[1], st, true);
    } else {
      c.globalAlpha = gAlpha;
      paintCells(c, L, t, w, h, box, cw + _pad[0], ch + _pad[1], null, false);
    }
    c.globalAlpha = alpha0;
    return;
  }

  /* 低缩放：此时 20m 已不足 1 像素，按屏幕网格聚合、取每格最差档 */
  var cell = 2;
  var cols = Math.ceil(w / cell) + 2, rows = Math.ceil(h / cell) + 2;
  var need = cols * rows;
  if (!lodBuf || lodBuf.length < need) lodBuf = new Int8Array(need);
  var buf = lodBuf;
  buf.fill(-1, 0, need);

  var nb = L.bandCount;
  var _aggBf0 = STATE.bandFilter;
  var _aggBfOn0 = !!(_aggBf0 && _aggBf0.size && (!STATE.bandFilterMode || (L.bandMode || 'rsrp') === STATE.bandFilterMode));   /* 1229b B3 */
  for (var b2i = 0; b2i < nb; b2i++) {
    if (_aggBfOn0 && !_aggBf0.has(b2i)) continue;   /* 1229a：聚合也只留所选档 */
    var idx2 = L.buckets[b2i];
    if (!idx2.length) continue;
    /* 面板动画期间隔点采样，点数极多时也能保住帧率 */
    var stride = STATE.fastDraw ? 4 : 1;
    for (var k2 = 0; k2 < idx2.length; k2 += stride) {
      var i2 = idx2[k2];
      var x2 = mx[i2], y2 = my[i2];
      if (x2 < b0 || x2 > b2 || y2 < b1 || y2 > b3) continue;
      if (st && !st(x2, y2)) continue;   /* 1229a：聚合也只画选区内 */
      var px2 = t0 * x2 + t2 * y2 + t4;
      var py2 = t1 * x2 + t3 * y2 + t5;
      if (px2 < 0 || py2 < 0 || px2 >= w || py2 >= h) continue;
      var cx = (px2 / cell) | 0, cy = (py2 / cell) | 0;
      var o = cy * cols + cx;
      if (buf[o] < 0 || b2i < buf[o]) buf[o] = b2i;
    }
  }
  var byBand = [];
  for (var bb2 = 0; bb2 < nb; bb2++) byBand.push([]);
  for (var o2 = 0; o2 < need; o2++) {
    var bb = buf[o2];
    if (bb >= 0) byBand[bb].push(o2);
  }
  c.globalAlpha = gAlpha;
  var aggFill = gridFill(L);
  /* 1229a：非所选档已在聚合建桶时跳过，这里只画所选档（完全隐藏，不压暗） */
  for (var b4 = 0; b4 < nb; b4++) {
    var arr = byBand[b4];
    if (!arr.length) continue;
    c.fillStyle = aggFill[b4];
    for (var q = 0; q < arr.length; q++) {
      var oo = arr[q];
      var gx = (oo % cols) * cell;
      var gy = ((oo / cols) | 0) * cell;
      c.fillRect(gx - 0.25, gy - 0.25, cell + 0.5, cell + 0.5);   /* 1229g：外扩盖 AA 缝 */
    }
  }
  c.globalAlpha = alpha0;
}

/* ============================ 9b. 栅格 WebGL 绘制 ============================
   千万级点数时 Canvas2D 逐点绘制撑不住（批量 path 也有上限）。
   WebGL 方案：每个点 = 1 个实例（中心墨卡托坐标 + 档位），4 顶点 quad 由着色器
   按当前屏幕像素尺寸展开，全层一次 drawArraysInstanced 画完。
   CPU 每帧只传几个 uniform，点数再多也是毫秒级。
   不支持 WebGL2 时自动回退到 Canvas 绘制（drawGrid 原逻辑保留）。 */

var GLR = null;   /* {cv, gl, prog, loc, cornerBuf, ok} */

/* 档位颜色展平，供 uniform3fv：按图层着色模式缓存（shader 数组声明为 7 组，
   档位不足的模式尾部补 0） */
var GRID_RGB_CACHE = {};
function gridBandRgb(L) {
  var m = (L && L.bandMode) ? L.bandMode : 'rsrp';
  if (!GRID_RGB_CACHE[m]) {
    var bands = GRID_MODES[m].bands, out = [];
    for (var i = 0; i < bands.length; i++) {
      out.push(bands[i].rgb[0] / 255, bands[i].rgb[1] / 255, bands[i].rgb[2] / 255);
    }
    while (out.length < 7 * 3) out.push(0, 0, 0);
    GRID_RGB_CACHE[m] = new Float32Array(out);
  }
  return GRID_RGB_CACHE[m];
}

function glrCompile(gl, type, src) {
  var sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { gl.deleteShader(sh); return null; }
  return sh;
}

function glrInit() {
  if (GLR) return GLR.ok;
  GLR = { ok: false };
  try {
    var cv = document.createElement('canvas');
    cv.id = 'glpts';
    cv.style.position = 'absolute';
    cv.style.left = '0'; cv.style.top = '0';
    cv.style.width = '100%'; cv.style.height = '100%';
    cv.style.pointerEvents = 'none';
    cv.style.zIndex = '1';
    var wrap = document.getElementById('mapwrap');
    wrap.insertBefore(cv, document.getElementById('pts'));
    var gl = cv.getContext('webgl2', {
      antialias: false, alpha: true, depth: false,
      stencil: false, powerPreference: 'high-performance'
    });
    if (!gl) return false;

    var vsrc =
      '#version 300 es\n' +
      'in vec2 a_pos;\n' +     /* 实例：墨卡托中心 */
      'in float a_band;\n' +   /* 实例：档位 0..5 */
      'in vec2 a_corner;\n' +  /* quad 角点 -1..1 */
      'uniform vec4 u_t0;\n' + /* t0,t1,t2,t3 */
      'uniform vec2 u_t1;\n' + /* t4,t5 */
      'uniform vec2 u_size;\n' +/* CSS 像素画布尺寸 */
      'uniform vec2 u_half;\n' +/* 格子半尺寸，CSS px */
      'uniform float u_alpha;\n' +
      'uniform vec3 u_colors[7];\n' +
      'uniform vec4 u_sel;\n' + /* rect: minx,miny,maxx,maxy；circle: cx,cy,r,0 */
      'uniform int u_selType;\n' + /* 0 无 1 矩形 2 圆（多边形选区走 Canvas）；选区外完全不画 */
      'uniform int u_bandMask;\n' + /* 图例多选掩码：0 不过滤；否则只画置位档，其余裁掉不画（1229a） */
      'out vec4 v_color;\n' +
      'void main() {\n' +
      '  int bk = int(a_band + 0.5);\n' +
      '  if (u_bandMask != 0 && (u_bandMask & (1 << bk)) == 0) {\n' +
      '    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); v_color = vec4(0.0); return;\n' +
      '  }\n' +
      '  float px = u_t0.x * a_pos.x + u_t0.z * a_pos.y + u_t1.x + a_corner.x * u_half.x;\n' +
      '  float py = u_t0.y * a_pos.x + u_t0.w * a_pos.y + u_t1.y + a_corner.y * u_half.y;\n' +
      '  gl_Position = vec4(px / (u_size.x * 0.5) - 1.0, 1.0 - py / (u_size.y * 0.5), 0.0, 1.0);\n' +
      '  float dim = 1.0;\n' +
      '  if (u_selType == 1) {\n' +
      '    if (a_pos.x < u_sel.x || a_pos.x > u_sel.z || a_pos.y < u_sel.y || a_pos.y > u_sel.w) dim = 0.0;\n' +
      '  } else if (u_selType == 2) {\n' +
      '    vec2 d = a_pos - u_sel.xy;\n' +
      '    if (dot(d, d) > u_sel.z * u_sel.z) dim = 0.0;\n' +
      '  }\n' +
      '  v_color = vec4(u_colors[bk], u_alpha * dim);\n' +
      '}\n';
    var fsrc =
      '#version 300 es\n' +
      'precision mediump float;\n' +
      'in vec4 v_color;\n' +
      'out vec4 o_color;\n' +
      'void main() { o_color = v_color; }\n';

    var vs = glrCompile(gl, gl.VERTEX_SHADER, vsrc);
    var fs = glrCompile(gl, gl.FRAGMENT_SHADER, fsrc);
    if (!vs || !fs) return false;
    var prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs); gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;

    var loc = {};
    var unames = ['u_t0', 'u_t1', 'u_size', 'u_half', 'u_alpha', 'u_colors', 'u_sel', 'u_selType', 'u_bandMask'];
    for (var ui = 0; ui < unames.length; ui++) loc[unames[ui]] = gl.getUniformLocation(prog, unames[ui]);
    loc.a_pos = gl.getAttribLocation(prog, 'a_pos');
    loc.a_band = gl.getAttribLocation(prog, 'a_band');
    loc.a_corner = gl.getAttribLocation(prog, 'a_corner');

    var cornerBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    gl.enable(gl.BLEND);
    /* RGB 预乘（配合默认 premultipliedAlpha:true 的页面合成），alpha 直通不平方：
       否则 a_out = a²，实际透明度会比 Canvas 路径多透 9% 的底图（色差来源之一） */
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    cv.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      GLR.ok = false;
    });
    cv.addEventListener('webglcontextrestored', function () {
      /* 旧上下文的程序/缓冲已全部失效：删掉旧画布，从零重建并重跑各栅格层缓冲 */
      var old = document.getElementById('glpts');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      GLR = null;
      for (var gi = 0; gi < layers.length; gi++) {
        var gL = layers[gi];
        if (gL.kind === 'grid' && gL.buckets) { gL.glOk = false; try { buildGridGL(gL); } catch (e2) { gL.glOk = false; } }
      }
      scheduleDraw();
    });

    GLR.cv = cv; GLR.gl = gl; GLR.prog = prog; GLR.loc = loc;
    GLR.cornerBuf = cornerBuf; GLR.ok = true;
    return true;
  } catch (e) {
    return false;
  }
}

/* 为栅格图层构建 WebGL 实例缓冲（中心坐标 + 档位），在 rebuildBuckets 末尾调用。
   每实例 12 字节（x,y,band），1000 万点约 120MB 显存。 */
function buildGridGL(L) {
  L.glOk = false;
  L.glCount = 0;
  if (!glrInit()) return;
  var gl = GLR.gl;
  var total = 0, b, k;
  var nb = L.bandCount || 6;
  for (b = 0; b < nb; b++) total += L.buckets[b].length;
  /* 参考点：取图层质心，实例坐标存"相对偏移"。
     墨卡托坐标上千万米，float32 在此量级只有约 1 米精度，20 米格子的
     顶点抖动可达 5%，相邻格子重叠/留缝形成条纹；减去参考点后偏移量小，
     float32 精度足够，大数运算留在 CPU 用 float64 做 */
  var sx = 0, sy = 0, sc = 0, mx = L.mx, my = L.my;
  for (b = 0; b < nb; b++) {
    var idx0 = L.buckets[b];
    for (k = 0; k < idx0.length; k += 97) { var _cx = mx[idx0[k]], _cy = my[idx0[k]]; if (!isFinite(_cx) || !isFinite(_cy)) continue; sx += _cx; sy += _cy; sc++; }
  }
  var refX = sc ? sx / sc : 0, refY = sc ? sy / sc : 0;
  L.glRefX = refX; L.glRefY = refY;
  var pos = new Float32Array(total * 2);
  var bnd = new Float32Array(total);
  var p = 0;
  for (b = 0; b < nb; b++) {
    var idx = L.buckets[b];
    for (k = 0; k < idx.length; k++) {
      var i = idx[k];
      pos[p * 2] = mx[i] - refX;
      pos[p * 2 + 1] = my[i] - refY;
      bnd[p] = b;
      p++;
    }
  }
  if (L.glPosBuf) {
    gl.deleteBuffer(L.glPosBuf);
    gl.deleteBuffer(L.glBandBuf);
    L.glPosBuf = null;
  }
  var pb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, pb);
  gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
  var bb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bb);
  gl.bufferData(gl.ARRAY_BUFFER, bnd, gl.STATIC_DRAW);
  L.glPosBuf = pb; L.glBandBuf = bb;
  L.glCount = total;
  L.glOk = true;
}

/* buildGridGL 的 Worker 异步版：数组构建放 Worker，主线程只做 GPU 上传 */
async function buildGridGLAsync(L) {
  var _gen = (L._glGen = (L._glGen || 0) + 1);   /* 1229f C11：代次守卫，删层/重建后旧 Worker 结果作废 */
  var _w = getSiteWorker();
  if (_w && L.buckets && L.mx && L.my) {
    try {
      /* Worker 按 cacheKey 缓存 mx/my：首次整包发，之后只发 buckets 索引（百万点省 ~8MB/次拷贝）；
         _coordVer 变化（换投影/切底图）或 Worker 重启后 key 变/未命中，自动回退整包重发 */
      var _wk = 'g|' + L.id + '|' + (L._coordVer || 0);
      var _res = null;
      if (typeof workerHasCoord !== 'undefined' && workerHasCoord[_wk]) {
        _res = await workerCall('gridArrays', { data: { cacheKey: _wk, buckets: L.buckets } });
        if (_res && _res.miss) _res = null;
      }
      if (!_res) {
        _res = await workerCall('gridArrays', { data: { cacheKey: _wk, mx: L.mx, my: L.my, buckets: L.buckets } });
        if (_res && !_res.error && _res.count > 0 && typeof workerHasCoord !== 'undefined') {
          var _wp = _wk.slice(0, _wk.lastIndexOf('|') + 1);
          for (var _wk2 in workerHasCoord) { if (_wk2 !== _wk && _wk2.indexOf(_wp) === 0) delete workerHasCoord[_wk2]; }   /* 1229b C3 */
          workerHasCoord[_wk] = 1;
        }
      }
      if (_res && !_res.error && _res.count > 0) {
        /* 1229f C11：await 期间图层被删/坐标系已变，旧结果不许装回（删层后缓冲复活、旧帧点压新底图） */
        if (layers.indexOf(L) < 0 || L._glGen !== _gen) return;
        if (_wk !== 'g|' + L.id + '|' + (L._coordVer || 0)) return;
        if (!glrInit()) return;
        var gl = GLR.gl;
        /* 先建新缓冲，再删旧的，避免中间黑屏 */
        var pb = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, pb);
        gl.bufferData(gl.ARRAY_BUFFER, _res.pos, gl.STATIC_DRAW);
        var bb = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, bb);
        gl.bufferData(gl.ARRAY_BUFFER, _res.bnd, gl.STATIC_DRAW);
        var _oldPb = L.glPosBuf, _oldBb = L.glBandBuf;
        L.glPosBuf = pb; L.glBandBuf = bb;
        if (_oldPb) {
          try { gl.deleteBuffer(_oldPb); gl.deleteBuffer(_oldBb); } catch (e) {}
        }
        L.glRefX = _res.refX; L.glRefY = _res.refY;
        L.glCount = _res.count;
        L.glOk = true;
        return;
      }
    } catch (e3) {
      console.warn('Worker buildGridGL 失败，回退主线程', e3);
    }
  }
  /* 回退主线程同步版（1229f C11：图层已删就不再建） */
  if (layers.indexOf(L) >= 0 && L._glGen === _gen) buildGridGL(L);
}

/* 每帧清空一次 WebGL 画布（含按需重设尺寸）。
   glDrawGrid 画层时调用；所有栅格层都隐藏/移除后由 drawAll 补调一次，
   否则上一帧画上去的采样点会残留在地图上取消不掉（bug：勾选取消后点仍在） */
function glClearFrame(w, h, dpr) {
  if (!glrInit()) return false;
  var gl = GLR.gl, cv = GLR.cv;
  var cw = Math.round(w * dpr), chh = Math.round(h * dpr);
  if (cv.width !== cw || cv.height !== chh) { cv.width = cw; cv.height = chh; }
  gl.viewport(0, 0, cw, chh);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  return true;
}

/* ============================ 站点 WebGL（工参） ============================
   实例化三角扇：一个站点 = 一个实例，一次 draw call 画全层。
   扇区/室分圆点/无方位角小点 都用同一个扇形几何，shader 按类型展开。 */

var GLS = null;   /* {cv, gl, progFan, locFan, fanBuf, fanN, progPt, locPt, ok} */
var SITE_FAN_SEG = 24;   /* 扇形弧段数：室分圆 24 边更圆滑 */

function glsInit() {
  if (GLS) return GLS.ok;
  GLS = { ok: false };
  try {
    var cv = document.createElement('canvas');
    cv.id = 'glsites';
    cv.style.position = 'absolute';
    cv.style.left = '0'; cv.style.top = '0';
    cv.style.width = '100%'; cv.style.height = '100%';
    cv.style.pointerEvents = 'none';
    cv.style.zIndex = '2';   /* 站点画在栅格上层 */
    var wrap = document.getElementById('mapwrap');
    wrap.appendChild(cv);
    cv.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      if (GLS) GLS.ok = false;   /* glDrawSites/glsInit 返回 false → drawAll 回退 Canvas 画扇区 */
    });
    cv.addEventListener('webglcontextrestored', function () {
      var oldS = document.getElementById('glsites');
      if (oldS && oldS.parentNode) oldS.parentNode.removeChild(oldS);
      GLS = null;
      for (var si = 0; si < layers.length; si++) {
        var sL = layers[si];
        if (sL.kind === 'site' && sL.mx) { sL.siteGlOk = false; try { buildSiteGL(sL); } catch (e3) { sL.siteGlOk = false; } }
      }
      setTimeout(scheduleDraw, 600);
    });
    var gl = cv.getContext('webgl2', {
      antialias: false, alpha: true, depth: false,
      stencil: false, powerPreference: 'high-performance'
    });
    if (!gl) return false;

    /* 扇形 vertex：a_t=-1 中心，a_t=0..1 弧参数 */
    var vsFan =
      '#version 300 es\n' +
      'in vec2 a_pos;\n' +
      'in vec3 a_col;\n' +
      'in vec2 a_azk;\n' +
      'in vec2 a_rb;\n' +
      'in float a_city;\n' +
      'in float a_t;\n' +
      'in float a_grp;\n' +          /* 该实例所属分组序号：图例过滤在 GPU 里裁，不重建缓冲 */
      'uniform vec4 u_t0;\n' +
      'uniform vec2 u_t1;\n' +
      'uniform vec2 u_size;\n' +
      'uniform float u_R;\n' +
      'uniform float u_half;\n' +
      'uniform float u_dotR;\n' +
      'uniform float u_citySel;\n' +
      'uniform float u_band;\n' +
      'uniform float u_sub;\n' +
      'uniform float u_cosLat;\n' + /* #1：频段模式的 a_rb.x 是地面米，画成像素要除 cos(纬度) */
      'uniform int u_grpFltOn;\n' + /* 0 不过滤；1 按 u_grpOn 数组裁（图例多选） */
      'uniform int u_grpOn[128];\n' + /* 分组序号→1 画 / 0 不画；过滤开启时序号 ≥128 的分组不画（与 Canvas 路径一致） */
      'out vec3 v_col;\n' +
      'out vec2 v_off;\n' +    /* 1229g 边缘羽化：距站址像素偏移 */
      'out vec2 v_par;\n' +    /* (半径px, 半波束弧度) */
      'out vec2 v_dir;\n' +    /* 扇区中心方向 (cos,sin) */
      'void main() {\n' +
      '  if (u_sub > 1.5 && mod(float(gl_InstanceID), u_sub) > 0.5) {\n' +
      '    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); v_col = vec3(0.0); v_off = vec2(0.0); v_par = vec2(1.0, 3.1415926); v_dir = vec2(1.0, 0.0); return;\n' +
      '  }\n' +
      '  if (u_citySel > -0.5 && abs(a_city - u_citySel) > 0.5) {\n' +
      '    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); v_col = vec3(0.0); v_off = vec2(0.0); v_par = vec2(1.0, 3.1415926); v_dir = vec2(1.0, 0.0); return;\n' +
      '  }\n' +
      '  if (u_grpFltOn > 0) {\n' +
      '    int _gi = int(a_grp + 0.5);\n' +
      '    if (_gi >= 128 || u_grpOn[_gi] == 0) {\n' +
      '      gl_Position = vec4(2.0, 2.0, 2.0, 1.0); v_col = vec3(0.0); v_off = vec2(0.0); v_par = vec2(1.0, 3.1415926); v_dir = vec2(1.0, 0.0); return;\n' +
      '    }\n' +
      '  }\n' +
      '  vec2 sp = vec2(u_t0.x*a_pos.x + u_t0.z*a_pos.y + u_t1.x,\n' +
      '                u_t0.y*a_pos.x + u_t0.w*a_pos.y + u_t1.y);\n' +
      '  vec2 off = vec2(0.0);\n' +
      '  float rad, hb, azc;\n' +
      '  if (a_azk.y < 0.5) {\n' +
      '    hb = (u_band > 0.5 && a_rb.y > 0.0) ? a_rb.y : u_half;\n' +
      '    rad = (u_band > 0.5 && a_rb.x > 0.0) ? a_rb.x*u_t0.x/u_cosLat : u_R;\n' +
      '    azc = a_azk.x - 1.5707963;\n' +
      '  } else if (a_azk.y < 1.5) {\n' +
      '    hb = 3.1415926; rad = u_dotR; azc = 0.0;\n' +
      '  } else {\n' +
      '    hb = 3.1415926; rad = 1.5; azc = 0.0;\n' +
      '  }\n' +
      '  v_par = vec2(rad, hb);\n' +
      '  v_dir = vec2(cos(azc), sin(azc));\n' +
      '  if (a_t > -0.5) {\n' +
      '    float hbx = hb + 1.0/max(rad, 1.0);\n' +   /* 1229g：几何外扩约1px供羽化 */
      '    float ang = (a_azk.y < 0.5) ? (azc - hbx + a_t*hbx*2.0) : (a_t*6.2831853);\n' +
      '    off = vec2(cos(ang), sin(ang))*(rad + 1.0);\n' +
      '  }\n' +
      '  v_off = off;\n' +
      '  vec2 px = sp + off;\n' +
      '  vec2 ndc = vec2(px.x/u_size.x*2.0-1.0, 1.0-px.y/u_size.y*2.0);\n' +
      '  gl_Position = vec4(ndc, 0.0, 1.0);\n' +
      '  v_col = a_col;\n' +
      '}\n';
    var fsFan =
      '#version 300 es\n' +
      'precision mediump float;\n' +
      'in vec3 v_col;\n' +
      'in vec2 v_off;\n' +
      'in vec2 v_par;\n' +
      'in vec2 v_dir;\n' +
      'uniform float u_alpha;\n' +
      'out vec4 o_col;\n' +
      'void main() {\n' +
      '  float r = length(v_off);\n' +
      '  float dArc = v_par.x - r;\n' +
      '  float lx = dot(v_off, v_dir);\n' +
      '  float ly = dot(v_off, vec2(-v_dir.y, v_dir.x));\n' +
      '  float dEdge = (v_par.y > 3.0) ? 1000.0 : (lx*sin(v_par.y) - abs(ly)*cos(v_par.y));\n' +
      '  float d = min(dArc, dEdge);\n' +
      '  float cov = smoothstep(-0.5, 0.5, d);\n' +   /* 1229g：约1px羽化去阶梯（无MSAA） */
      '  o_col = vec4(v_col, u_alpha*cov);\n' +
      '}\n';
    var vs = glrCompile(gl, gl.VERTEX_SHADER, vsFan);
    var fs = glrCompile(gl, gl.FRAGMENT_SHADER, fsFan);
    if (!vs || !fs) return false;
    var progFan = gl.createProgram();
    gl.attachShader(progFan, vs); gl.attachShader(progFan, fs);
    gl.linkProgram(progFan);
    if (!gl.getProgramParameter(progFan, gl.LINK_STATUS)) return false;

    /* 扇形几何：中心 + (SEG+1) 个弧点 */
    var SEG = SITE_FAN_SEG;
    var tArr = new Float32Array(SEG + 2);
    tArr[0] = -1;
    for (var i = 0; i <= SEG; i++) tArr[i + 1] = i / SEG;
    var fanBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, fanBuf);
    gl.bufferData(gl.ARRAY_BUFFER, tArr, gl.STATIC_DRAW);

    /* 站址中心点：gl.POINTS 白色圆点 */
    var vsPt =
      '#version 300 es\n' +
      'in vec2 a_pos;\n' +
      'uniform vec4 u_t0;\n' +
      'uniform vec2 u_t1;\n' +
      'uniform vec2 u_size;\n' +
      'uniform float u_ptSize;\n' +
      'void main() {\n' +
      '  vec2 sp = vec2(u_t0.x*a_pos.x + u_t0.z*a_pos.y + u_t1.x,\n' +
      '                u_t0.y*a_pos.x + u_t0.w*a_pos.y + u_t1.y);\n' +
      '  vec2 ndc = vec2(sp.x/u_size.x*2.0-1.0, 1.0-sp.y/u_size.y*2.0);\n' +
      '  gl_Position = vec4(ndc, 0.0, 1.0);\n' +
      '  gl_PointSize = u_ptSize;\n' +
      '}\n';
    var fsPt =
      '#version 300 es\n' +
      'precision mediump float;\n' +
      'out vec4 o_col;\n' +
      'void main() {\n' +
      '  vec2 pc = gl_PointCoord - vec2(0.5);\n' +
      '  float d = length(pc) * 2.0;\n' +
      '  if (d > 1.0) discard;\n' +
      '  vec3 col = vec3(1.0);\n' +
      '  if (d > 0.72) col = vec3(0.1);\n' +
      '  o_col = vec4(col, smoothstep(1.0, 0.82, d));\n' +
      '}\n';
    var vs2 = glrCompile(gl, gl.VERTEX_SHADER, vsPt);
    var fs2 = glrCompile(gl, gl.FRAGMENT_SHADER, fsPt);
    if (!vs2 || !fs2) return false;
    var progPt = gl.createProgram();
    gl.attachShader(progPt, vs2); gl.attachShader(progPt, fs2);
    gl.linkProgram(progPt);
    if (!gl.getProgramParameter(progPt, gl.LINK_STATUS)) return false;

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    GLS = {
      ok: true, cv: cv, gl: gl,
      progFan: progFan, fanBuf: fanBuf, fanN: SEG + 2,
      locFan: {
        a_pos: gl.getAttribLocation(progFan, 'a_pos'),
        a_col: gl.getAttribLocation(progFan, 'a_col'),
        a_azk: gl.getAttribLocation(progFan, 'a_azk'),
        a_rb: gl.getAttribLocation(progFan, 'a_rb'),
        a_city: gl.getAttribLocation(progFan, 'a_city'),
        a_t: gl.getAttribLocation(progFan, 'a_t'),
        a_grp: gl.getAttribLocation(progFan, 'a_grp'),
        u_t0: gl.getUniformLocation(progFan, 'u_t0'),
        u_t1: gl.getUniformLocation(progFan, 'u_t1'),
        u_size: gl.getUniformLocation(progFan, 'u_size'),
        u_R: gl.getUniformLocation(progFan, 'u_R'),
        u_half: gl.getUniformLocation(progFan, 'u_half'),
        u_dotR: gl.getUniformLocation(progFan, 'u_dotR'),
        u_alpha: gl.getUniformLocation(progFan, 'u_alpha'),
        u_citySel: gl.getUniformLocation(progFan, 'u_citySel'),
        u_sub: gl.getUniformLocation(progFan, 'u_sub'),
        u_band: gl.getUniformLocation(progFan, 'u_band'),
        u_cosLat: gl.getUniformLocation(progFan, 'u_cosLat'),
        u_grpFltOn: gl.getUniformLocation(progFan, 'u_grpFltOn'),
        u_grpOn: gl.getUniformLocation(progFan, 'u_grpOn[0]')
      },
      progPt: progPt,
      locPt: {
        a_pos: gl.getAttribLocation(progPt, 'a_pos'),
        u_t0: gl.getUniformLocation(progPt, 'u_t0'),
        u_t1: gl.getUniformLocation(progPt, 'u_t1'),
        u_size: gl.getUniformLocation(progPt, 'u_size'),
        u_ptSize: gl.getUniformLocation(progPt, 'u_ptSize')
      }
    };
    return true;
  } catch (e) { return false; }
}

/* 'rgba(r,g,b,a)' -> [r,g,b,a] 0..1 */
function parseRgba(str) {
  var m = /rgba?\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/i.exec(str || '');
  if (!m) return [0.2, 0.5, 1.0, 0.6];
  return [m[1] / 255, m[2] / 255, m[3] / 255, m[4] === undefined ? 1 : parseFloat(m[4])];
}

/* 构建站点 WebGL 实例缓冲：从 colorGroups 展平（异步分块，不堵主线程） */
async function buildSiteGL(L) {

  var _glGen = (L._glGen = (L._glGen || 0) + 1);   /* 代次守卫：频段连点/恢复并发时旧结果作废 */
  L.siteGlOk = false;
  L.siteGlCount = 0;
  if (!glsInit()) return;
  /* 缓冲始终包含全部分组，图例过滤由着色器按 a_grp 裁，切换零成本 */
  var groups = L.colorGroups || [];
  var mx = L.mx, my = L.my;
  if (!mx || !my) return;

  /* Worker 路径：把数组填充放 Worker，避免阻塞主线程 */
  var _w = getSiteWorker();
  if (_w && groups.length) {
    try {
      var _azArr = L.azCol ? L.ds.num[L.azCol] : null;
      /* mx/my/azArr/cityIdx 按图层缓存（cacheKey 含 _coordVer），之后重建只发 groups 索引 */
      var _wKey = 's|' + L.id + '|' + (L._coordVer || 0);
      var _groups = groups.map(function (g) {
        var _rgba = parseRgba(g.color);
        return { color: _rgba, indoor: !!g.indoor, idx: g.idx, rM: g.rM || 0, beam: g.beam || 0 };
      });
      var _res = null;
      if (typeof workerHasCoord !== 'undefined' && workerHasCoord[_wKey]) {
        _res = await workerCall('siteArrays', { data: { cacheKey: _wKey, groups: _groups } });
        if (_res && _res.miss) _res = null;
      }
      if (!_res) {
        _res = await workerCall('siteArrays', {
          data: {
            cacheKey: _wKey,
            mx: mx, my: my, n: L.ds.n,
            groups: _groups,
            azArr: _azArr,
            cityIdx: L.cityIdx || null
          }
        });
        if (_res && !_res.error && _res.count > 0 && typeof workerHasCoord !== 'undefined') {
          var _wp2 = _wKey.slice(0, _wKey.lastIndexOf('|') + 1);
          for (var _wk3 in workerHasCoord) { if (_wk3 !== _wKey && _wk3.indexOf(_wp2) === 0) delete workerHasCoord[_wk3]; }   /* 1229b C3 */
          workerHasCoord[_wKey] = 1;
        }
      }
      if (_res && !_res.error && _res.count > 0) {
        var gl = GLS.gl;
        /* 先建新缓冲，代次校验通过后再删旧缓冲并挂上：旧任务早退时释放自己新建的缓冲，
           不会毁掉新任务正在用的旧缓冲，也不再泄漏显存 */
        var pb = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, pb);
        gl.bufferData(gl.ARRAY_BUFFER, _res.pos, gl.STATIC_DRAW);
        var cb = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, cb);
        gl.bufferData(gl.ARRAY_BUFFER, _res.col, gl.STATIC_DRAW);
        var ab = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, ab);
        gl.bufferData(gl.ARRAY_BUFFER, _res.azk, gl.STATIC_DRAW);
        var cib = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, cib);
        gl.bufferData(gl.ARRAY_BUFFER, _res.cityA, gl.STATIC_DRAW);
        var rbb = null, gpb = null;
        if (_res.rb) {
          rbb = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, rbb);
          gl.bufferData(gl.ARRAY_BUFFER, _res.rb, gl.STATIC_DRAW);
        }
        if (_res.grp) {
          gpb = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, gpb);
          gl.bufferData(gl.ARRAY_BUFFER, _res.grp, gl.STATIC_DRAW);
        }
        if (_glGen !== L._glGen) {
          try {
            [pb, cb, ab, cib, rbb, gpb].forEach(function (b) { if (b) gl.deleteBuffer(b); });
          } catch (e6) { }
          return;
        }
        if (L.sitePosBuf) {
          try { gl.deleteBuffer(L.sitePosBuf); gl.deleteBuffer(L.siteColBuf); gl.deleteBuffer(L.siteAzkBuf); } catch (e) {}
          if (L.siteCityBuf) { try { gl.deleteBuffer(L.siteCityBuf); } catch (e2) {} }
          if (L.siteRbBuf) { try { gl.deleteBuffer(L.siteRbBuf); } catch (e4) {} }
          if (L.siteGrpBuf) { try { gl.deleteBuffer(L.siteGrpBuf); } catch (e5) {} }
        }
        L.sitePosBuf = pb; L.siteColBuf = cb; L.siteAzkBuf = ab; L.siteCityBuf = cib;
        L.siteRbBuf = rbb; L.siteGrpBuf = gpb;
        L.siteRefX = _res.refX; L.siteRefY = _res.refY;
        L.siteAlpha = _res.alpha;
        L.siteGlCount = _res.count;
        L.siteGlOk = true;
        return;
      }
    } catch (e3) {
      console.warn('Worker buildSiteGL 失败，回退主线程', e3);
    }
  }
  /* 主线程回退（原有逻辑） */
  var azArr = L.azCol ? L.ds.num[L.azCol] : null;
  var DEG = Math.PI / 180;

  /* 先数有效点 */
  var total = 0, gi, k, i;
  for (gi = 0; gi < groups.length; gi++) {
    var idx0 = groups[gi].idx;
    for (k = 0; k < idx0.length; k++) {
      i = idx0[k];
      if (isFinite(mx[i]) && isFinite(my[i])) total++;
    }
  }
  if (!total) return;

  /* 参考点：质心（与栅格同理，float32 精度） */
  var sx = 0, sy = 0, sc = 0;
  for (gi = 0; gi < groups.length; gi++) {
    var idx1 = groups[gi].idx;
    for (k = 0; k < idx1.length; k += 97) {
      i = idx1[k];
      if (!isFinite(mx[i]) || !isFinite(my[i])) continue;
      sx += mx[i]; sy += my[i]; sc++;
    }
  }
  var refX = sc ? sx / sc : 0, refY = sc ? sy / sc : 0;

  var pos = new Float32Array(total * 2);
  var col = new Float32Array(total * 3);
  var azk = new Float32Array(total * 2);
  var rbA = new Float32Array(total * 2);
  var cityA = new Float32Array(total);
  var grpA = new Float32Array(total);
  var alpha = 0.6;
  var p = 0;
  var cityIdxAll = L.cityIdx || null;
  /* 注：4° 错开已移除（性能：每次重建建 35 万哈希键太慢），重叠扇区靠点击列表区分 */
  /* 地市筛选走 shader（u_citySel），此处不跳过，保证缓冲一次构建 */
  for (gi = 0; gi < groups.length; gi++) {
    var g = groups[gi];
    var rgba = parseRgba(g.color);
    if (gi === 0) alpha = rgba[3];
    var isIndoor = !!g.indoor;
    var idx = g.idx;
    for (k = 0; k < idx.length; k++) {
      if ((p & 0xFFFF) === 0) await yieldFrame();   /* 每 6.5 万个让一帧，初始构建一次 */
      i = idx[k];
      var x = mx[i], y = my[i];
      if (!isFinite(x) || !isFinite(y)) continue;
      pos[p * 2] = x - refX;
      pos[p * 2 + 1] = y - refY;
      cityA[p] = cityIdxAll ? cityIdxAll[i] : -1;
      grpA[p] = gi;
      col[p * 3] = rgba[0]; col[p * 3 + 1] = rgba[1]; col[p * 3 + 2] = rgba[2];
      var kind, azr = 0;
      if (isIndoor) {
        kind = 1;
      } else {
        var az = azArr ? azArr[i] : NaN;
        if (isFinite(az)) {
          kind = 0;
          azr = az * DEG;
        }
        else kind = 2;
      }
      azk[p * 2] = azr; azk[p * 2 + 1] = kind;
      rbA[p * 2] = g.rM || 0; rbA[p * 2 + 1] = g.beam ? g.beam * DEG * 0.5 : 0;
      p++;
    }
  }
  /* 数组构建期间有 await：先校验代次，旧任务不碰当前已挂的旧缓冲，也不新建 GPU 缓冲 */
  if (_glGen !== L._glGen) return;
  var gl = GLS.gl;
  L.siteRefX = refX; L.siteRefY = refY; L.siteAlpha = alpha;
  var pb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, pb);
  gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
  var cb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, cb);
  gl.bufferData(gl.ARRAY_BUFFER, col, gl.STATIC_DRAW);
  var ab = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, ab);
  gl.bufferData(gl.ARRAY_BUFFER, azk, gl.STATIC_DRAW);
  var cib = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, cib);
  gl.bufferData(gl.ARRAY_BUFFER, cityA, gl.STATIC_DRAW);
  var rbb2 = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, rbb2);
  gl.bufferData(gl.ARRAY_BUFFER, rbA, gl.STATIC_DRAW);
  var gpb2 = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, gpb2);
  gl.bufferData(gl.ARRAY_BUFFER, grpA, gl.STATIC_DRAW);
  if (L.sitePosBuf) {
    try { gl.deleteBuffer(L.sitePosBuf); gl.deleteBuffer(L.siteColBuf); gl.deleteBuffer(L.siteAzkBuf); } catch (e) {}
    if (L.siteCityBuf) { try { gl.deleteBuffer(L.siteCityBuf); } catch (e) {} }
    if (L.siteRbBuf) { try { gl.deleteBuffer(L.siteRbBuf); } catch (e) {} }
    if (L.siteGrpBuf) { try { gl.deleteBuffer(L.siteGrpBuf); } catch (e) {} }
  }
  L.sitePosBuf = pb; L.siteColBuf = cb; L.siteAzkBuf = ab; L.siteCityBuf = cib;
  L.siteRbBuf = rbb2; L.siteGrpBuf = gpb2;
  L.siteGlCount = p;
  L.siteGlOk = true;
}

function glsClearFrame(w, h, dpr) {
  if (!glsInit()) return false;
  var gl = GLS.gl, cv = GLS.cv;
  var cw = Math.round(w * dpr), chh = Math.round(h * dpr);
  if (cv.width !== cw || cv.height !== chh) { cv.width = cw; cv.height = chh; }
  gl.viewport(0, 0, cw, chh);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  return true;
}

/* 绑定实例属性的 helper */
function glsBindInst(gl, loc, buf, size, prog) {
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(loc, 1);
}

/* 图例多选 uniform 数组的复用缓冲：每帧每层都填，避免逐帧分配 */
var _grpOnScratch = new Int32Array(128);

/* 视图中心纬度的 cos（地面米 → 墨卡托米换算用，#1）：
   绘制侧用 box 中心（与 glDrawGrid/drawGrid 同口径），拾取/高亮侧用视图中心，
   两者都是当前视野的纬度、口径一致；纬度越高 cos 越小，扇区画得越大才对 */
function viewCosLat() {
  var lat = 43.8;
  try {
    var c = map.getView().getCenter();
    if (c && isFinite(c[1])) lat = 2 * Math.atan(Math.exp(c[1] / 6378137)) - Math.PI / 2;
  } catch (e) {}
  var cl = Math.cos(lat);
  return (cl > 0.05) ? cl : 0.05;
}

function glDrawSites(L, t, w, h, box, dpr) {
  if (!L.siteGlOk || !glsInit()) return false;
  var gl = GLS.gl;

  /* 实地尺寸：宏站 80 米，室分 4G 20 米 / 5G 15 米。#1：view 分辨率是墨卡托米/像素，
     地面米要先除 cos(纬度) 换成墨卡托米再除分辨率，否则纬度 43.8 处扇区小约 28% */
  var _res = 0;
  try { _res = map.getView().getResolution() || 0; } catch (e) {}
  var _yc = (box[1] + box[3]) * 0.5;
  var _latRad = 2 * Math.atan(Math.exp(_yc / 6378137)) - Math.PI / 2;
  var _cosLat = Math.cos(_latRad);
  if (!(_cosLat > 0.05)) _cosLat = 0.05;
  /* 4G/5G 分规格：4G 80米/35°，5G 60米/45°，室分按比例；
     1107a：扇区形状（图层级全局值）优先于制式默认值；室分圆固定 */
  var _is5g = (L.rat === '5G');
  var _shp = sectorShapeOf(L);
  var _sectorM = _shp.r;
  var _dotM = _is5g ? 15 : 20;
  var _beamW = _shp.beam;
  var R, dotR;
  if (_res > 0 && isFinite(_res)) {
    /* 半径必须是 CSS 像素（着色器 u_size 是 CSS 尺寸、实例坐标也是 CSS 像素）：
       旧公式多乘了设备倍率，高分屏上扇形画大 1.5~2 倍、拾取按真实米数算 → 点不中。
       频段模式走 a_rb×t[0] 没被乘，所以只有制式模式出问题 */
    R = _sectorM / _res / _cosLat;
    dotR = _dotM / _res / _cosLat;
    /* 钳位：太小看不见，太大卡死（#15：GL/Canvas/拾取/高亮四处统一 500px；室分圆 200px 不动） */
    if (R < 2) R = 2; if (R > 500) R = 500;
    if (dotR < 2) dotR = 2; if (dotR > 200) dotR = 200;
  } else {
    R = STATE.siteR; dotR = Math.max(4, R * 0.25);
  }
  var half = _beamW * Math.PI / 180 * 0.5;

  /* 参考点偏移进平移量：实例存 (x-refX)，u_t1 = t0*refX + t2*refY + t4（与栅格一致） */
  var t4 = (t[0] * L.siteRefX + t[2] * L.siteRefY + t[4]);
  var t5 = (t[1] * L.siteRefX + t[3] * L.siteRefY + t[5]);

  /* ---- 第一遍：扇区/圆点 ---- */
  var loc = GLS.locFan;
  gl.useProgram(GLS.progFan);
  gl.uniform4f(loc.u_t0, t[0], t[1], t[2], t[3]);
  gl.uniform2f(loc.u_t1, t4, t5);
  gl.uniform2f(loc.u_size, w, h);
  gl.uniform1f(loc.u_R, R);
  gl.uniform1f(loc.u_half, half);
  gl.uniform1f(loc.u_dotR, dotR);
  if (loc.u_cosLat) gl.uniform1f(loc.u_cosLat, _cosLat);   /* #1：频段模式 a_rb 半径除 cosLat */
  gl.uniform1f(loc.u_alpha, (L.siteAlpha || 0.6) * (L.opacity == null ? 1 : L.opacity));
  var _cs = (L.citySel !== undefined && L.citySel !== '*' && L.citySel !== 'none') ? parseFloat(L.citySel) : -1;
  if (loc.u_citySel) gl.uniform1f(loc.u_citySel, _cs);
  /* 自适应抽稀：扇区 < 6px 时抽稀，远看只画骨架 */
  var _sub = 1;
  if (R < 6) _sub = Math.min(32, Math.ceil(12 / Math.max(0.5, R)));
  if (loc.u_sub) gl.uniform1f(loc.u_sub, _sub);
  if (loc.u_band) gl.uniform1f(loc.u_band, siteUseBand(L) ? 1 : 0);
  /* 图例点选过滤：只改这两个 uniform，不重建缓冲（数组按本层分组序号填 1/0，
     本层没有选中分组时全 0，整层不画，与旧的 -2 语义一致） */
  if (loc.u_grpFltOn) {
    var _filtering = !!(STATE.siteGroupFilter && STATE.siteGroupFilter.size);
    gl.uniform1i(loc.u_grpFltOn, _filtering ? 1 : 0);
    if (_filtering && loc.u_grpOn) {
      _grpOnScratch.fill(0);
      var _groups = L.colorGroups || [];
      for (var _gfi = 0; _gfi < _groups.length && _gfi < 128; _gfi++) {
        if (STATE.siteGroupFilter.has(_groups[_gfi].key)) _grpOnScratch[_gfi] = 1;
      }
      gl.uniform1iv(loc.u_grpOn, _grpOnScratch);
    }
  }

  glsBindInst(gl, loc.a_pos, L.sitePosBuf, 2);
  glsBindInst(gl, loc.a_col, L.siteColBuf, 3);
  glsBindInst(gl, loc.a_azk, L.siteAzkBuf, 2);
  if (loc.a_grp >= 0 && L.siteGrpBuf) glsBindInst(gl, loc.a_grp, L.siteGrpBuf, 1);
  if (loc.a_rb >= 0) {
    if (L.siteRbBuf) glsBindInst(gl, loc.a_rb, L.siteRbBuf, 2);
    else { gl.disableVertexAttribArray(loc.a_rb); gl.vertexAttrib2f(loc.a_rb, 0, 0); }
  }
  if (loc.a_city >= 0 && L.siteCityBuf) glsBindInst(gl, loc.a_city, L.siteCityBuf, 1);
  /* 扇形几何（非实例） */
  gl.bindBuffer(gl.ARRAY_BUFFER, GLS.fanBuf);
  gl.enableVertexAttribArray(loc.a_t);
  gl.vertexAttribPointer(loc.a_t, 1, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(loc.a_t, 0);

  gl.drawArraysInstanced(gl.TRIANGLE_FAN, 0, GLS.fanN, L.siteGlCount);

  /* 清理 divisor，避免影响后续 */
  gl.vertexAttribDivisor(loc.a_pos, 0);
  gl.vertexAttribDivisor(loc.a_col, 0);
  if (loc.a_city >= 0) gl.vertexAttribDivisor(loc.a_city, 0);
  gl.vertexAttribDivisor(loc.a_azk, 0);
  if (loc.a_rb >= 0) gl.vertexAttribDivisor(loc.a_rb, 0);
  return true;
}

function glDrawGrid(L, t, w, h, box, dpr, clear) {
  if (!L.glOk) return false;
  /* 多边形选区 WebGL 不支持压暗，走 Canvas（Canvas 的 makeSelTest 支持多边形） */
  var _sel = (typeof currentSelDraw === 'function') ? currentSelDraw() : ((typeof currentSel === 'function') ? currentSel() : null);   /* 1229f C9 */
  if (_sel && _sel.type === 'poly') return false;
  /* 多栅格层共存时只清一次屏，否则后画的层会擦掉先画的层 */
  if (clear && !glClearFrame(w, h, dpr)) return false;
  var gl = GLR.gl, loc = GLR.loc;
  if (!L.glCount) return true;

  /* 格子屏幕半尺寸（与 drawGrid 同一公式；GPU 光栅化亚像素是准的，不做 0.8 钳制） */
  var yc = (box[1] + box[3]) * 0.5;
  var latRad = 2 * Math.atan(Math.exp(yc / 6378137)) - Math.PI / 2;
  var cosLat = Math.cos(latRad);
  if (!(cosLat > 0.05)) cosLat = 0.05;
  var cellW = Math.max(0.8, (L.dLon || 0.0002) * DEG2MERC * Math.abs(t[0]));
  var cellH = Math.max(0.8, (L.dLat || 0.00018) * DEG2MERC / cosLat * Math.abs(t[3]));
  var _gpad = gridSeamPad(box, t);   /* 1229g：外扩盖 Float32 量化缝 */
  cellW += _gpad[0]; cellH += _gpad[1];

  gl.useProgram(GLR.prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, GLR.cornerBuf);
  gl.enableVertexAttribArray(loc.a_corner);
  gl.vertexAttribPointer(loc.a_corner, 2, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(loc.a_corner, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, L.glPosBuf);
  gl.enableVertexAttribArray(loc.a_pos);
  gl.vertexAttribPointer(loc.a_pos, 2, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(loc.a_pos, 1);
  gl.bindBuffer(gl.ARRAY_BUFFER, L.glBandBuf);
  gl.enableVertexAttribArray(loc.a_band);
  gl.vertexAttribPointer(loc.a_band, 1, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(loc.a_band, 1);

  gl.uniform4f(loc.u_t0, t[0], t[1], t[2], t[3]);
  /* 实例坐标已减参考点，平移量在 CPU 用 float64 把参考点加回去 */
  var rX = L.glRefX || 0, rY = L.glRefY || 0;
  gl.uniform2f(loc.u_t1, t[0] * rX + t[2] * rY + t[4], t[1] * rX + t[3] * rY + t[5]);
  gl.uniform2f(loc.u_size, w, h);
  gl.uniform2f(loc.u_half, cellW * 0.5, cellH * 0.5);
  gl.uniform1f(loc.u_alpha, GRID_ALPHA * (L.opacity == null ? 1 : L.opacity));
  gl.uniform3fv(loc.u_colors, gridBandRgb(L));
  /* 选区压暗：矩形/圆形在着色器里判，拖拽选区零重建成本；多边形选区不支持压暗 */
  var sel = (typeof currentSelDraw === 'function') ? currentSelDraw() : currentSel(), st = 0, sx = 0, sy = 0, sz = 0, sw = 0;   /* 1229f C9 */
  /* 选区判交在着色器里用实例坐标做，实例坐标已减参考点，选区同步偏移 */
  var rX2 = L.glRefX || 0, rY2 = L.glRefY || 0;
  if (sel && sel.type === 'rect' && sel.b) {
    st = 1;
    sx = Math.min(sel.b[0], sel.b[2]) - rX2; sy = Math.min(sel.b[1], sel.b[3]) - rY2;
    sz = Math.max(sel.b[0], sel.b[2]) - rX2; sw = Math.max(sel.b[1], sel.b[3]) - rY2;
  } else if (sel && sel.type === 'circle' && sel.c) {
    st = 2; sx = sel.c[0] - rX2; sy = sel.c[1] - rY2; sz = sel.r;
  }
  gl.uniform4f(loc.u_sel, sx, sy, sz, sw);
  gl.uniform1i(loc.u_selType, st);
  /* 图例点选过滤：掩码裁掉非所选档（1229a 完全隐藏），不改缓冲、切换零成本（可多选） */
  var _bm = 0;
  if (STATE.bandFilter && STATE.bandFilter.size && (!STATE.bandFilterMode || (L.bandMode || 'rsrp') === STATE.bandFilterMode)) {   /* 1229b B3 */
    STATE.bandFilter.forEach(function (_b) { if (_b >= 0 && _b < 30) _bm |= (1 << _b); });
  }
  if (loc.u_bandMask) gl.uniform1i(loc.u_bandMask, _bm);

  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, L.glCount);
  return true;
}

/* 面的墨卡托包围盒（loadVectorFiles 会预先算好放进 _bbox；
 * 合成/恢复出来的图层没有就现算一次并缓存，保证裁剪和 LOD 始终有效） */
function polyBBoxMerc(pg) {
  var rings = pg.rings || [];
  var x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (var i = 0; i < rings.length; i++) {
    var ring = rings[i];
    for (var k = 0; k < ring.length; k++) {
      var x = lonToMercX(ring[k][0]), y = latToMercY(ring[k][1]);
      if (!isFinite(x) || !isFinite(y)) continue;
      if (x < x1) x1 = x; if (x > x2) x2 = x;
      if (y < y1) y1 = y; if (y > y2) y2 = y;
    }
  }
  pg._bbox = (x1 <= x2) ? [x1, y1, x2, y2] : null;
  return pg._bbox;
}

/* 矢量边界图层：多边形描边（视野外裁剪 + 亚像素面塌点）
 * 三个坑：
 * 1) 每个环都必须以 moveTo 起笔。环首点若是非法值（NaN/Inf），旧写法直接 continue，
 *    接下来的 lineTo 会从上一个环的落笔处连过来 —— 画出来就是横穿全图的一条长线，
 *    和 TAB 解析出来的蜘蛛网长得一模一样，但锅在绘制端。
 * 2) 整个面在当前缩放下不足约 1px 时，不再逐顶点描边，塌成一个点：
 *    十万级的 POI/工参小面每帧全量描一遍，缩到全省视野时一帧要 8 秒，直接卡死；
 *    塌点只看 bbox，两次 canvas 调用，密度观感还在。
 * 3) 描边样式要 save/restore，别把 lineWidth/lineJoin 漏给后面的图层。 */
/* 边界图层地市匹配器：先从样本属性里一次性认出地市字段，再返回判定函数。
   有 CITYID 只认代码精确匹配；否则认城市字段（F / CITY* / 中文「地州」「地市」「城市」），
   值与地市名相等或以其开头。认不出字段返回 null（该图层不参与地市过滤）。 */
function vecCityMatcher(polys, cityName, cityCode) {
  var mode = 0, key = null;
  var lim = Math.min(polys.length, 50);
  for (var i = 0; i < lim && !key; i++) {
    var p = polys[i].props || {};
    for (var k in p) { if (/cityid/i.test(k)) { mode = 1; key = k; break; } }
  }
  if (!key) {
    for (var j = 0; j < lim && !key; j++) {
      var p2 = polys[j].props || {};
      for (var k2 in p2) {
        var kl = k2.toLowerCase();
        if (kl === 'f' || kl === 'city' || kl === 'cityname' || kl.indexOf('city') === 0 ||
            kl.indexOf('地州') >= 0 || kl.indexOf('地市') >= 0 || kl.indexOf('城市') >= 0) { mode = 2; key = k2; break; }
      }
    }
  }
  if (!key) return null;
  if (mode === 1) {
    return function (props) {
      return !!(cityCode && cityCode !== '*' && String((props || {})[key] || '') === String(cityCode));
    };
  }
  return function (props) {
    var pv = String((props || {})[key] || '');
    return pv === cityName || (cityName && pv.indexOf(cityName) === 0);
  };
}

/* 边界层地市谓词（绘制/注记/选择圈/图例计数共用，与 vecRenderInit 同口径）：
   citySel 为 '*' 或无城市字段时不过滤；有字段但一个都匹配不上时也视为不过滤
   （兜底：避免字段口径不一致导致整层消失）。返回 {on, match}。 */
function vecCitySelOf(L) {
  var cityF = L.citySel, cityC = L.cityCode;
  var on = !!(cityF && cityF !== '*');
  var match = null;
  if (on) {
    match = vecCityMatcher(L.polygons, cityF, cityC);
    var any = false;
    if (match) {
      for (var i = 0; i < L.polygons.length; i++) {
        if (match(L.polygons[i].props || {})) { any = true; break; }
      }
    }
    if (!any) { on = false; match = null; }
  }
  return { on: on, match: match };
}

/* 把离屏缓存按当前视图变换贴到主画布（平移 + 缩放） */
function vecBlit(c, vc, t) {
  var kx = t[0] / vc.t0, ky = t[3] / vc.t3;
  var dx = t[4] - kx * vc.tc4, dy = t[5] - ky * vc.tc5;
  c.save();
  c.translate(dx, dy);
  c.scale(kx, ky);
  c.drawImage(vc.cv, 0, 0, vc.wCss, vc.hCss);
  c.restore();
}
function vecIntersects(vc, box) {
  return !(box[2] < vc.ext[0] || box[0] > vc.ext[2] || box[3] < vc.ext[1] || box[1] > vc.ext[3]);
}
/* 渲染准备：地市匹配器 + 抽稀参数。settled=true 表示画缓存用的清晰版（不做拖动降级） */
function vecRenderInit(L, t, box, settled) {
  var polys = L.polygons;
  var _cs = vecCitySelOf(L);
  var cityOn = _cs.on, cityMatcher = _cs.match;
  var dragging = !settled && (typeof STATE !== 'undefined') && (STATE._dragging || STATE.navigating);
  return {
    pi: 0, cityOn: cityOn, cityMatcher: cityMatcher,
    scale: Math.abs(t[0]) || 0,
    dotLim: dragging ? 18 : 1,
    thinPx: dragging ? 2.0 : 0.75,
    miter: dragging
  };
}
/* 从 st.pi 起续画一片（自带 beginPath/stroke，可跨帧续画），画完返回 true */
function vecRenderChunk(c, L, t, box, st, budgetMs) {
  var polys = L.polygons;
  var t0 = t[0], t1 = t[1], t2 = t[2], t3 = t[3], t4 = t[4], t5 = t[5];
  var b0 = box[0], b1 = box[1], b2 = box[2], b3 = box[3];
  /* _bbox 是 WGS84 墨卡托，box 是当前底图坐标系：把裁剪范围换算回 WGS84 再比，
     否则高德下视野东/北边缘的多边形会提前 200 多米被裁掉（塌点中心仍用 WGS84，
     塌点只在多边形不足几像素时画，200 多米差不到 1 像素，不值得逐个换算） */
  var _wbox = (typeof wgsBboxOf === 'function') ? wgsBboxOf(box) : box;
  var w0 = _wbox[0], w1 = _wbox[1], w2 = _wbox[2], w3 = _wbox[3];
  var scale = st.scale, dotLim = st.dotLim, thinPx = st.thinPx;
  var cityOn = st.cityOn, cityMatcher = st.cityMatcher;
  var startT = performance.now();
  c.save();
  c.strokeStyle = L.strokeColor || '#c86bff';
  c.lineWidth = L.lineWidth || 2.5;
  c.lineJoin = st.miter ? 'miter' : 'round';
  c.lineCap = 'round';
  c.beginPath();
  var dotPath = null;
  var pi = st.pi;
  for (; pi < polys.length; pi++) {
    if (pi > st.pi && (pi & 255) === 0 && performance.now() - startT > budgetMs) break;
    var pg = polys[pi];
    if (pg._pass === false) continue;   /* 被筛选掉的多边形不画 */
    if (cityOn && !cityMatcher(pg.props || {})) continue;
    var pb = pg._bbox;
    if (pb === undefined) pb = polyBBoxMerc(pg);
    if (pb) {
      if (pb[2] < w0 || pb[0] > w2 || pb[3] < w1 || pb[1] > w3) continue;
      if (scale > 0 && (pb[2] - pb[0]) * scale < dotLim && (pb[3] - pb[1]) * scale < dotLim) {
        var cxm = (pb[0] + pb[2]) * 0.5, cym = (pb[1] + pb[3]) * 0.5;
        var cpx = t0 * cxm + t2 * cym + t4;
        var cpy = t1 * cxm + t3 * cym + t5;
        if (!dotPath) dotPath = new Path2D();
        dotPath.rect(cpx - 1.25, cpy - 1.25, 2.5, 2.5);
        continue;
      }
    }
    /* 用预计算的墨卡托环绘制：逐帧把经纬度现算成墨卡托，几万个多边形直接卡死 */
    var rings = vRingsOf(pg);   /* 统一入口：内部按当前坐标系缓存，切底图后自动重建 */
    for (var ri = 0; ri < rings.length; ri++) {
      var ring = rings[ri];
      var n = ring.length;
      if (n < 2) continue;
      var started = false, lpx = 0, lpy = 0;
      for (var vi = 0; vi < n; vi++) {
        var pt = ring[vi];
        var mxv = pt[0], myv = pt[1];
        if (!isFinite(mxv) || !isFinite(myv)) { started = false; continue; }
        var px = t0 * mxv + t2 * myv + t4;
        var py = t1 * mxv + t3 * myv + t5;
        if (!started) { c.moveTo(px, py); started = true; lpx = px; lpy = py; }
        else {
          /* 屏幕抽稀：离上一个落点不足 thinPx 的顶点跳过，低缩放下顶点数骤降 */
          var dx = px - lpx, dy = py - lpy;
          if (dx < thinPx && dx > -thinPx && dy < thinPx && dy > -thinPx) continue;
          c.lineTo(px, py); lpx = px; lpy = py;
        }
      }
      if (started) c.closePath();
    }
  }
  st.pi = pi;
  c.stroke();
  if (dotPath) { c.fillStyle = L.strokeColor || '#c86bff'; c.fill(dotPath); }
  c.restore();
  return pi >= polys.length;
}
function renderVectorInto(c, L, t, w, h, box) {
  var st = vecRenderInit(L, t, box, false);
  while (!vecRenderChunk(c, L, t, box, st, 1e9)) { /* 一次画完 */ }
}

function drawVector(c, L, t, w, h, box) {
  var polys = L.polygons;
  if (!polys || !polys.length) return;
  /* 小图层直接绘制；大图层（几万多边形）走离屏缓存 + 分片渲染：
     拖动/缩放中只贴缓存图，停稳后分片把新图画完（每帧约 28ms），不再整屏卡一下 */
  if (polys.length < 1500) {
    renderVectorInto(c, L, t, w, h, box);
    drawVectorHighlight(c, L, t, box);
    return;
  }
  var dpr = Math.min(global.devicePixelRatio || 1, 2);
  while (dpr > 1 && w * dpr * (h * dpr) > 16000000) dpr -= 0.25;
  var dragging = (typeof STATE !== 'undefined') && (STATE._dragging || STATE.navigating);
  var rotated = Math.abs(t[1]) > 1e-9 || Math.abs(t[2]) > 1e-9;
  if (rotated) {
    renderVectorInto(c, L, t, w, h, box);
    drawVectorHighlight(c, L, t, box);
    return;
  }
  var vc = L._vcache;
  var _fltSig = L._fltSig || 0;
  /* 1229b C1：缓存键含坐标系与描边样式——原来切高德↔天地图贴旧帧整层错位、
     改描边颜色/线宽不生效，要等平移出缓存范围才重建 */
  var _vcSig = (STATE.crsMode || 0) + '|' + (L.strokeColor || '') + '|' + (L.lineWidth || '');
  var vcOk = vc && vc.citySel === L.citySel && vc.cityCode === L.cityCode && vc.dpr === dpr && vc.fltSig === _fltSig && vc.vcSig === _vcSig;
  /* —— 有进行中的分片任务 —— */
  var job = L._vcJob;
  if (job && !(job.citySel === L.citySel && job.cityCode === L.cityCode && job.dpr === dpr && job.fltSig === _fltSig && job.vcSig === _vcSig)) {
    L._vcJob = null; job = null;
  }
  if (job) {
    var jobView = Math.abs(t[0] - job.t0) < 1e-9 &&
      box[0] >= job.ext[0] && box[1] >= job.ext[1] && box[2] <= job.ext[2] && box[3] <= job.ext[3];
    if (!dragging && jobView) {
      var done = vecRenderChunk(job.c2, L, job.tc, job.ext, job.st, 28);
      if (done) {
        L._vcache = { cv: job.cv2, wCss: job.wCss, hCss: job.hCss, ext: job.ext,
                      t0: job.t0, t3: job.t3, tc4: job.tc4, tc5: job.tc5,
                      dpr: dpr, citySel: L.citySel, cityCode: L.cityCode, fltSig: _fltSig, vcSig: _vcSig };
        L._vcJob = null;
        vecBlit(c, L._vcache, t);
      } else {
        /* 画完四分之一前先贴旧缓存（画面完整），之后贴渐进的新图 */
        if (vcOk && job.st.pi < polys.length * 0.25 && vecIntersects(vc, box)) vecBlit(c, vc, t);
        else vecBlit(c, { cv: job.cv2, wCss: job.wCss, hCss: job.hCss, t0: job.t0, t3: job.t3, tc4: job.tc4, tc5: job.tc5 }, t);
        scheduleDraw();
      }
      drawVectorHighlight(c, L, t, box);
      return;
    }
    if (dragging) {
      if (vcOk && vecIntersects(vc, box)) vecBlit(c, vc, t);
      else vecBlit(c, { cv: job.cv2, wCss: job.wCss, hCss: job.hCss, t0: job.t0, t3: job.t3, tc4: job.tc4, tc5: job.tc5 }, t);
      drawVectorHighlight(c, L, t, box);
      return;
    }
    L._vcJob = null; job = null;   /* 停稳但视野已离开任务范围：弃任务，下面新建 */
  }
  /* —— 缓存可直接用 —— */
  if (vcOk) {
    var sameScale = Math.abs(t[0] - vc.t0) < 1e-9 && Math.abs(t[3] - vc.t3) < 1e-9;
    var covered = box[0] >= vc.ext[0] && box[1] >= vc.ext[1] && box[2] <= vc.ext[2] && box[3] <= vc.ext[3];
    if ((sameScale && covered) || (dragging && vecIntersects(vc, box))) {
      vecBlit(c, vc, t);
      drawVectorHighlight(c, L, t, box);
      return;
    }
    if (dragging && !vecIntersects(vc, box)) {
      /* 缓存完全不覆盖当前视野：拖动中逐帧全量画 7 万多边形必卡死，
         拖动期跳过本层，停稳后由下面的分片任务补画（高亮照常） */
      drawVectorHighlight(c, L, t, box);
      return;
    }
  } else if (dragging) {
    drawVectorHighlight(c, L, t, box);
    return;
  }
  /* —— 新建分片任务：渲染范围 = 当前视野外扩一圈 —— */
  var padFrac = 0.4;
  while (padFrac > 0 && (w * (1 + 2 * padFrac)) * dpr * ((h * (1 + 2 * padFrac)) * dpr) > 30000000) padFrac -= 0.1;
  var bw = box[2] - box[0], bh = box[3] - box[1];
  var ext = [box[0] - bw * padFrac, box[1] - bh * padFrac, box[2] + bw * padFrac, box[3] + bh * padFrac];
  var scale = Math.abs(t[0]);
  var wCss = Math.max(2, Math.round((ext[2] - ext[0]) * scale));
  var hCss = Math.max(2, Math.round((ext[3] - ext[1]) * scale));
  var cv2 = document.createElement('canvas');
  cv2.width = Math.round(wCss * dpr); cv2.height = Math.round(hCss * dpr);
  var c2 = cv2.getContext('2d');
  c2.setTransform(dpr, 0, 0, dpr, 0, 0);
  var tlx = t[0] * ext[0] + t[2] * ext[3] + t[4];
  var tly = t[1] * ext[0] + t[3] * ext[3] + t[5];
  var tc = [t[0], t[1], t[2], t[3], t[4] - tlx, t[5] - tly];
  var nJob = { cv2: cv2, c2: c2, tc: tc, ext: ext, wCss: wCss, hCss: hCss,
               t0: t[0], t3: t[3], tc4: tc[4], tc5: tc[5],
               dpr: dpr, citySel: L.citySel, cityCode: L.cityCode, fltSig: _fltSig, vcSig: _vcSig,
               st: vecRenderInit(L, tc, ext, true) };
  L._vcJob = nJob;
  if (vecRenderChunk(c2, L, tc, ext, nJob.st, 28)) {
    L._vcache = { cv: cv2, wCss: wCss, hCss: hCss, ext: ext, t0: t[0], t3: t[3], tc4: tc[4], tc5: tc[5],
                  dpr: dpr, citySel: L.citySel, cityCode: L.cityCode, fltSig: _fltSig, vcSig: _vcSig };
    L._vcJob = null;
    vecBlit(c, L._vcache, t);
  } else {
    if (vcOk && vecIntersects(vc, box)) vecBlit(c, vc, t);
    else vecBlit(c, { cv: cv2, wCss: wCss, hCss: hCss, t0: t[0], t3: t[3], tc4: tc[4], tc5: tc[5] }, t);
    scheduleDraw();
  }
  drawVectorHighlight(c, L, t, box);
}

function drawVectorHighlight(c, L, t, box) {
  var t0 = t[0], t1 = t[1], t2 = t[2], t3 = t[3], t4 = t[4], t5 = t[5];
  var b0 = box[0], b1 = box[1], b2 = box[2], b3 = box[3];
  /* _bbox 是 WGS84 墨卡托：裁剪范围换算回 WGS84 再比，与 vecRenderChunk 同口径 */
  var _wbox = (typeof wgsBboxOf === 'function') ? wgsBboxOf(box) : box;
  var w0 = _wbox[0], w1 = _wbox[1], w2 = _wbox[2], w3 = _wbox[3];
  /* 搜索高亮：深红色边框（拖动时跳过，moveend 再画） */
  if (typeof STATE !== 'undefined' && STATE.hlPoly && STATE.hlPoly.L === L && !STATE._dragging) {
    var hpg = STATE.hlPoly.pg;
    var hbb = hpg._bbox;
    if (hbb && !(hbb[2] < w0 || hbb[0] > w2 || hbb[3] < w1 || hbb[1] > w3)) {
      c.save();
      /* 1106w：与工参/栅格高亮同一套（深红、4px） */
      c.strokeStyle = '#c0392b';
      c.lineWidth = 4;
      c.beginPath();
      strokePgRings(c, hpg, t);
      c.stroke();
      c.restore();
    }
  }
  /* 选择页的圈：与搜索高亮同样式，命中的多边形各描一遍 */
  var selPgs = L.selPgs;
  if (selPgs && selPgs.length && !STATE._dragging) {
    var _vcSel2 = vecCitySelOf(L);   /* 地市筛选：圈与多边形绘制同口径 */
    c.save();
    /* 1106w：与搜索高亮同一套（深红、4px） */
    c.strokeStyle = '#c0392b';
    c.lineWidth = 4;
    c.beginPath();
    for (var si = 0; si < selPgs.length; si++) {
      var spg = selPgs[si];
      if (spg._pass === false) continue;   /* 1229f B2：被筛选掉的场景不画选择圈 */
      if (_vcSel2.on && !_vcSel2.match(spg.props || {})) continue;
      var sbb = spg._bbox;
      if (sbb && (sbb[2] < w0 || sbb[0] > w2 || sbb[3] < w1 || sbb[1] > w3)) continue;
      strokePgRings(c, spg, t);
    }
    c.stroke();
    c.restore();
  }
}

/* 把一个多边形的全部环追加到当前路径（搜索高亮与选择页共用） */
function strokePgRings(c, pg, t) {
  var t0 = t[0], t1 = t[1], t2 = t[2], t3 = t[3], t4 = t[4], t5 = t[5];
  var rings;
  try { rings = vRingsOf(pg); }   /* 1229b C1：按当前坐标系取环，切底图后不用旧帧环描高亮 */
  catch (e0) { rings = []; }
  for (var ri = 0; ri < rings.length; ri++) {
    var ring = rings[ri];
    for (var vi = 0; vi < ring.length; vi++) {
      var px = t0 * ring[vi][0] + t2 * ring[vi][1] + t4;
      var py = t1 * ring[vi][0] + t3 * ring[vi][1] + t5;
      if (vi === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
  }
}

function drawSites(c, L, t, w, h, box) {
  var t0 = t[0], t1 = t[1], t2 = t[2], t3 = t[3], t4 = t[4], t5 = t[5];
  var b0 = box[0], b1 = box[1], b2 = box[2], b3 = box[3];
  var scSel = (L.citySel !== undefined && L.citySel !== '*' && L.citySel !== 'none') ? parseInt(L.citySel, 10) : -1;
  var scIdx = (scSel >= 0 && L.cityIdx) ? L.cityIdx : null;
  /* 实地尺寸分制式（与 WebGL 一致）：4G 80米/35°，5G 60米/45°；
     1107a：扇区形状（图层级全局值）优先于制式默认值；室分圆固定。
     #1：t[0] 是像素/墨卡托米，地面米先除 cos(纬度，取 box 中心、与 drawGrid 同口径） */
  var _scale = Math.abs(t0) || 0;
  var _shpCv = sectorShapeOf(L);
  var _ycCv = (b1 + b3) * 0.5;
  var _cosLatCv = Math.cos(2 * Math.atan(Math.exp(_ycCv / 6378137)) - Math.PI / 2);
  if (!(_cosLatCv > 0.05)) _cosLatCv = 0.05;
  var R = (_scale > 0) ? _shpCv.r * _scale / _cosLatCv : STATE.siteR;
  if (R < 2) R = 2; if (R > 500) R = 500;   /* #15：Canvas 钳位与 GL 统一成 500px */
  var half = _shpCv.beam * DEG * 0.5;
  var azArr = L.azCol ? L.ds.num[L.azCol] : null;
  var mx = L.mx, my = L.my;
  /* 缓存恢复时图层先入 layers、投影在 yield 后才跑，中间帧 mx/my 为空：没东西可画直接跳过，
     投影完下一帧再画（注记 drawLabels 同口径已判 !L.mx）。否则 mx[i] 在 null 上抛错。 */
  if (!mx || !my) return;
  /* 与 WebGL 路径同口径：图例点选过滤时只画目标分组（可多选） */
  var groups = (L.colorGroups || []).filter(function (g) {
    if (!STATE.siteGroupFilter.size) return true;
    return STATE.siteGroupFilter.has(g.key);
  });
  var gi, g, k, i, x, y, px, py, idx;

  /* 先数可见点：纯算术循环，比一次 canvas 调用便宜两个量级 */
  var vis = 0;
  for (gi = 0; gi < groups.length; gi++) {
    idx = groups[gi].idx;
    for (k = 0; k < idx.length; k++) {
      i = idx[k];
      if (scIdx && scIdx[i] !== scSel) continue;
      x = mx[i]; y = my[i];
      if (!isFinite(x) || !isFinite(y)) continue;
      if (x < b0 || x > b2 || y < b1 || y > b3) continue;
      px = t0 * x + t2 * y + t4;
      py = t1 * x + t3 * y + t5;
      if (px < -R || py < -R || px > w + R || py > h + R) continue;
      if (++vis > SITE_FAST_LIMIT) break;
    }
    if (vis > SITE_FAST_LIMIT) break;
  }

  /* 缩放/平移动画过程中也走快速通道：动画每帧都重绘，画全扇区会把动画卡成 PPT。
     6000 点以下全扇区本来就够快，不必降级 */
  var navigating = STATE.navigating && vis > 6000;
  /* 自动聚合：站点屏幕密度过高时（平均每点 < 3px），按 3px 网格聚合，
     每格只画一个点，参考栅格的聚合逻辑 */
  var aggCell = 0;
  if (vis > 20000) {
    var approxPxPerSite = (w * h) / vis;
    if (approxPxPerSite < 9) aggCell = 3;
  }
  if (vis > SITE_SECTOR_LIMIT || navigating) {
    /* 快速通道：只画圆点、不画扇区不描边，一次成形。
       圆点半径随可见点数渐变（点越少圆点越大，阈值处约 0.8R，远处收到 0.22R），
       缩放时站点大小连续变化，不会在阈值处忽大忽小 */
    var _t = Math.max(0, Math.min(1, (vis - SITE_SECTOR_LIMIT) / 120000));
    var fr = Math.max(2.5, R * (0.8 - 0.58 * _t));
    /* 聚合模式：3px 网格去重，每格只画一个点 */
    var aggSeen = aggCell > 0 ? new Uint8Array(Math.ceil(w / aggCell) * Math.ceil(h / aggCell)) : null;
    var aggGW = aggCell > 0 ? Math.ceil(w / aggCell) : 0;
    for (gi = 0; gi < groups.length; gi++) {
      g = groups[gi];
      c.fillStyle = g.color;
      c.beginPath();
      idx = g.idx;
      for (k = 0; k < idx.length; k++) {
        i = idx[k];
        if (scIdx && scIdx[i] !== scSel) continue;
        x = mx[i]; y = my[i];
        if (!isFinite(x) || !isFinite(y)) continue;
        if (x < b0 || x > b2 || y < b1 || y > b3) continue;
        px = t0 * x + t2 * y + t4;
        py = t1 * x + t3 * y + t5;
        if (px < -fr || py < -fr || px > w + fr || py > h + fr) continue;
        if (aggSeen) {
          var acx = (px / aggCell) | 0, acy = (py / aggCell) | 0;
          var akey = acy * aggGW + acx;
          if (aggSeen[akey]) continue;
          aggSeen[akey] = 1;
        }
        c.moveTo(px + fr, py);
        c.arc(px, py, fr, 0, Math.PI * 2);
      }
      c.fill();
    }
    return;
  }

  /* 全扇区模式只在可见点 <= 8000 时进入（见 SITE_SECTOR_LIMIT），这个密度下描边和站址圆点都看得见，保留完整画法 */

  for (gi = 0; gi < groups.length; gi++) {
    g = groups[gi];
    c.fillStyle = g.color;
    c.strokeStyle = 'rgba(0,0,0,0.5)';
    c.lineWidth = 0.6;
    idx = g.idx;
    /* 频段模式：按组半径/波束角（R 对应扇区形状半径，按比例换算，继承钳位） */
    var gR = (g.rM != null) ? R * g.rM / _shpCv.r : R;
    var gHalf = (g.beam != null) ? g.beam * DEG * 0.5 : half;
    c.beginPath();
    for (k = 0; k < idx.length; k++) {
      i = idx[k];
      if (scIdx && scIdx[i] !== scSel) continue;
      x = mx[i]; y = my[i];
      if (!isFinite(x) || !isFinite(y)) continue;
      if (x < b0 || x > b2 || y < b1 || y > b3) continue;
      px = t0 * x + t2 * y + t4;
      py = t1 * x + t3 * y + t5;
      if (px < -gR || py < -gR || px > w + gR || py > h + gR) continue;
      if (g.indoor) {
        /* 室分：无方向性，画明显圆点 */
        var cr = Math.max(4, R * 0.25);
        c.moveTo(px + cr, py);
        c.arc(px, py, cr, 0, Math.PI * 2);
        c.closePath();
        continue;
      }
      var az = azArr ? azArr[i] : NaN;
      if (isFinite(az)) {
        var a0 = az * DEG - gHalf - Math.PI / 2;
        var a1 = az * DEG + gHalf - Math.PI / 2;
        c.moveTo(px, py);
        c.arc(px, py, gR, a0, a1);
        c.closePath();
      } else {
        c.moveTo(px + 1, py);
        c.arc(px, py, 1, 0, Math.PI * 2);
      }
    }
    c.fill();
    c.stroke();
  }

}

/* ============================ 10. 拾取 / 弹窗 ============================ */

/* 站点扇形命中：返回被点击扇区对应的行号数组（可能多个重叠），无命中返回空数组。
   扇区为 80 米半径、STATE.beamW 波束的扇形，方位角 0=北顺时针 */
function pickSiteSector(L, pixel, t, res) {
  if (!L.mx || !L.my) return [];
  /* 半径尺度与绘制严格一致：直接用坐标变换 t 的像素/墨卡托米（t[0]）。
     旧公式 半径/res×devicePixelRatio 在高分屏下比画出来的扇形大 1.5~2 倍，
     点在扇形外也会命中——频段模式下表现为点外圈粉色却选中里层小扇区 */
  var _pxPerMerc = Math.abs(t[0]) || 0;
  if (!(_pxPerMerc > 0)) _pxPerMerc = 1 / (res || 1);
  /* 按制式分规格（与绘制一致）：4G 80米/35°，5G 60米/45°；
     1107a：扇区形状（图层级全局值）优先于制式默认值 */
  var _is5g = (L.rat === '5G');
  var _shpPk = sectorShapeOf(L);
  var _sectorM = _shpPk.r;
  var _beamW = _shpPk.beam;
  var _indoorM = _is5g ? 15 : 20;
  /* #1/#15：拾取半径与绘制同口径——地面米除 cos(视图中心纬度)，再统一钳到 500px
     （室分圆 200px）；之前不除 cosLat，拾取区比画出来的扇区小约 28%，
     不钳制时巨半径（100000 米）会让命中区失控 */
  var _cosPk = viewCosLat();
  var Rpx = Math.min(500, Math.max(2, _sectorM * _pxPerMerc / _cosPk));
  var RpxIndoor = Math.min(200, Math.max(2, _indoorM * _pxPerMerc / _cosPk));
  var half = _beamW * Math.PI / 360;
  /* 频段模式：每行按频段表取半径/波束角，与绘制同口径 */
  var _bandKeys = (siteUseBand(L) && L.bandCol) ? buildBandInfo(L) : null;
  var azArr = L.azCol ? L.ds.num[L.azCol] : null;
  var n = L.ds.n, mx = L.mx, my = L.my;
  /* 地市口径与绘制一致：被地市筛掉的扇区不可点（citySel 是城市索引；'none' 表示该层无此地市） */
  var _csIdx = (L.citySel !== undefined && L.citySel !== '*' && L.citySel !== 'none') ? parseInt(L.citySel, 10) : -1;
  var hits = [];
  /* 图例点选过滤：被隐藏的分组不可点（先按本层分组建允许表，行循环里 O(1) 判） */
  var _fAllow = null;
  if (STATE.siteGroupFilter.size) {
    _fAllow = new Uint8Array((L.colorGroups || []).length);
    var _anyF = false;
    for (var _fg = 0; _fg < (L.colorGroups || []).length; _fg++) {
      if (STATE.siteGroupFilter.has(L.colorGroups[_fg].key)) { _fAllow[_fg] = 1; _anyF = true; }
    }
    if (!_anyF) return [];   /* 该层没有选中的分组，整层不可点 */
  }
  for (var i = 0; i < n; i++) {
    if (L.citySel === 'none') break;
    if (_csIdx >= 0 && L.cityIdx && L.cityIdx[i] !== _csIdx) continue;
    if (L.rowPass && !L.rowPass[i]) continue;   /* 被筛选掉的行点不中 */
    if (_fAllow && L._grpOf && !_fAllow[L._grpOf[i]]) continue;
    var x = mx[i], y = my[i];
    if (!isFinite(x) || !isFinite(y)) continue;
    var sx = t[0] * x + t[2] * y + t[4];
    var sy = t[1] * x + t[3] * y + t[5];
    var dx = pixel[0] - sx, dy = pixel[1] - sy;
    var d2 = dx * dx + dy * dy;
    var RpxI = Rpx, halfI = half;
    if (_bandKeys) {
      /* 命中范围必须和绘制同口径：优先图层覆写的半径/波束角，
         否则调过参数后扇区变大、点击区还是旧的 */
      var _bkP = _bandKeys[i];
      var _bstP = _bkP ? BAND_STYLE[_bkP] : null;
      var _ovP = (_bkP && L.bandOverride && L.bandOverride[_bkP]) ? L.bandOverride[_bkP] : null;
      var _rP = (_ovP && isFinite(_ovP.r)) ? _ovP.r : (_bstP ? _bstP.r : null);
      var _bP = (_ovP && isFinite(_ovP.beam)) ? _ovP.beam : (_bstP ? _bstP.beam : null);
      if (isFinite(_rP)) RpxI = Math.min(500, Math.max(2, _rP * _pxPerMerc / _cosPk));
      if (isFinite(_bP)) halfI = _bP * Math.PI / 360;
    }
    if (d2 > RpxI * RpxI) continue;
    var az = azArr ? azArr[i] : NaN;
    var indoor = L.isIndoor && L.isIndoor[i];
    if (indoor) {
      /* 室分：按圆处理，半径 4G 20米 / 5G 15米 */
      if (d2 <= RpxIndoor * RpxIndoor) hits.push({ i: i, d2: d2 });
      continue;
    }
    if (!isFinite(az)) {
      /* 无方位角：GL 只画小点，拾取同步为小圆（9px），不按整扇区半径吞掉下层点击 */
      if (d2 <= 81) hits.push({ i: i, d2: d2 });
      continue;
    }
    var clickAng = Math.atan2(dx, -dy);
    var azRad = az * Math.PI / 180;
    var diff = clickAng - azRad;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (Math.abs(diff) <= halfI) hits.push({ i: i, d2: d2 });
  }
  hits.sort(function (a, b) { return a.d2 - b.d2; });
  return hits.map(function (h) { return h.i; });
}

/* 点是否在多边形内（射线法），坐标系需一致 */
function ptInPoly(px, py, rings) {
  var inside = false;
  for (var ri = 0; ri < rings.length; ri++) {
    var ring = rings[ri];
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1];
      var xj = ring[j][0], yj = ring[j][1];
      if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) {
        inside = !inside;
      }
    }
  }
  return inside;
}

function pickAt(pixel) {
  var t = transformOf(map, map.getSize());
  if (!t) return;
  var res = map.getView().getResolution();
  var tol = 9;
  var best = null, bestD = tol * tol;

  function consider(L, i) {
    if (!L.mx || !L.my) return;   /* 缓存恢复窗口：图层已入 layers 但尚未投影，mx/my 仍为 null */
    if (L.citySel === 'none') return;
    if (L.citySel !== undefined && L.citySel !== '*' && L.cityIdx && L.cityIdx[i] !== parseInt(L.citySel, 10)) return;
    /* 与扇区拾取同口径：被筛选/图例分组过滤掉的工参行点不中（扇区拾取 miss 后的最近点路径原先漏判） */
    if (L.rowPass && !L.rowPass[i]) return;
    if (L.kind === 'site' && STATE.siteGroupFilter && STATE.siteGroupFilter.size && L.colorGroups && L._grpOf) {
      var _g = L.colorGroups[L._grpOf[i]];
      if (!_g || !STATE.siteGroupFilter.has(_g.key)) return;
    }
    var x = L.mx[i], y = L.my[i];
    if (!isFinite(x) || !isFinite(y)) return;
    var px = t[0] * x + t[2] * y + t[4];
    var py = t[1] * x + t[3] * y + t[5];
    var dx = px - pixel[0], dy = py - pixel[1];
    var d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = { L: L, i: i }; }
  }

  /* 点击优先级（2026-10-21 定）：工参扇区 > 栅格点/工参中心点 > 边界多边形。
     原先按图层倒序查、边界层最先命中，点在多边形里的扇区永远弹不出小区信息 */
  for (var li = layers.length - 1; li >= 0 && !best; li--) {
    var L = layers[li];
    if (!L.visible || !L.ok || L.kind !== 'site') continue;
    var secHits = pickSiteSector(L, pixel, t, res);
    if (secHits.length === 1) best = { L: L, i: secHits[0], sector: true };
    else if (secHits.length > 1) best = { L: L, i: secHits[0], rows: secHits, sector: true };
  }
  if (!best) {
    /* 预筛：先用墨卡托距离把点击容差外的点挡在 consider（逐点仿射变换）之外，
       千万级栅格/19 万工参点击时不再全量扫描；bestD 已 ≤1px 时不可能更优，提前收工 */
    var _cc = map.getCoordinateFromPixel(pixel);
    var _tolM = (tol + 2) * (res || 1);
    for (var li2 = layers.length - 1; li2 >= 0 && !best; li2--) {
      var L2 = layers[li2];
      if (!L2.visible || !L2.ok || !L2.mx || !L2.my) continue;   /* 缓存恢复窗口：mx/my 仍为 null 时跳过本层预筛 */
      if (L2.kind === 'grid' && L2.buckets) {
        for (var b = 0; b < (L2.bandCount || 6) && !best; b++) {
          /* 图例档位过滤：只点中突出显示的档（与工参点选认图例分组同口径） */
          if (STATE.bandFilter && STATE.bandFilter.size && (!STATE.bandFilterMode || (L2.bandMode || 'rsrp') === STATE.bandFilterMode) && !STATE.bandFilter.has(b)) continue;   /* 1229b B3 */
          var idx = L2.buckets[b];
          for (var k = 0; k < idx.length; k++) {
            var _gi = idx[k];
            if (_cc && (Math.abs(L2.mx[_gi] - _cc[0]) > _tolM || Math.abs(L2.my[_gi] - _cc[1]) > _tolM)) continue;
            consider(L2, _gi);
            if (bestD <= 1) { best = best || null; break; }
          }
        }
      } else if (L2.kind === 'site') {
        for (var k2 = 0; k2 < L2.ds.n; k2++) {
          if (_cc && (Math.abs(L2.mx[k2] - _cc[0]) > _tolM || Math.abs(L2.my[k2] - _cc[1]) > _tolM)) continue;
          consider(L2, k2);
          if (bestD <= 1) break;
        }
      }
      if (bestD <= 1 && !best) { /* bestD 已最优但本层未命中时 best 仍为 null：用 bestD 标记收工 */ }
      if (bestD <= 1) break;
    }
  }
  if (!best) {
    for (var li3 = layers.length - 1; li3 >= 0; li3--) {
      var L3 = layers[li3];
      if (!L3.visible || !L3.ok || L3.kind !== 'vector' || !L3.polygons) continue;
      var coord = map.getCoordinateFromPixel(pixel);
      if (!coord) break;
      var mxx = coord[0], myy = coord[1];
      /* _bbox 是 WGS84 墨卡托：先把点击点换算回 WGS84 再做包围盒预筛，环判定仍用原始点击点 */
      var _wpt = (typeof frameMercToWgs === 'function') ? frameMercToWgs(mxx, myy) : [mxx, myy];
      var wxx = _wpt[0], wyy = _wpt[1];
      var pMatcher = (L3.citySel && L3.citySel !== '*') ? vecCityMatcher(L3.polygons, L3.citySel, L3.cityCode) : null;
      var pAny = false;
      if (pMatcher) {
        for (var pai = 0; pai < L3.polygons.length; pai++) {
          if (pMatcher(L3.polygons[pai].props || {})) { pAny = true; break; }
        }
        if (!pAny) pMatcher = null;
      }
      for (var pi = 0; pi < L3.polygons.length; pi++) {
        var pg = L3.polygons[pi];
        if (pg._pass === false) continue;   /* 被筛选掉的场景点不中 */
        if (pMatcher && !pMatcher(pg.props || {})) continue;
        var bb = pg._bbox;
        if (bb && (wxx < bb[0] || wxx > bb[2] || wyy < bb[1] || wyy > bb[3])) continue;
        vRingsOf(pg);
        if (ptInPoly(mxx, myy, pg._ringsMerc)) { best = { L: L3, poly: pg }; break; }
      }
      if (best) break;
    }
  }

  if (!best) { hidePopup(); return; }
  if (best.poly) { showVectorPopup(best.L, best.poly, pixel); return; }
  if (best.rows && best.rows.length > 1) showMultiSectorPopup(best.L, best.rows, pixel);
  else showPopup(best.L, best.i, pixel);
}

/* 多扇区重叠弹窗：每个扇区一个键值小节，上下堆叠 */
function showMultiSectorPopup(L, rows, pixel) {
  var ds = L.ds;
  var title = '重叠扇区（' + rows.length + ' 个）';
  var html = '';
  for (var r = 0; r < rows.length; r++) {
    var cells = ds.cells(rows[r]);
    // 取小区名做小节标题
    var secName = '';
    for (var ci = 0; ci < ds.columns.length; ci++) {
      var cn = ds.columns[ci] || '';
      if (cn.indexOf('小区名') >= 0 && cells[ci]) { secName = String(cells[ci]); break; }
    }
    if (!secName) secName = '扇区 ' + (r + 1);
    html += '<div class="msec"><table><tr><td colspan="2" class="msec-h">' + esc(secName) + '</td></tr>';
    for (var c = 0; c < ds.columns.length; c++) {
      var colName = ds.columns[c] || '';
      var v = cells[c];
      if (v === undefined || v === '' || v === null) continue;
      html += '<tr><td>' + esc(colName) + '</td><td>' + esc(String(v)) + '</td></tr>';
    }
    html += '</table></div>';
  }
  var _pt = document.getElementById('popTitle'); _pt.textContent = title; _pt.title = title;   /* 1229f A4 */
  document.getElementById('popTable').innerHTML = html;
  var subEl = document.getElementById('popSub');
  if (subEl) { subEl.textContent = L.name; subEl.title = L.name; }
  var _pf = document.getElementById('popFoot'); if (_pf) _pf.innerHTML = '';
  var el = document.getElementById('popup');
  el.style.maxWidth = 'min(860px,92vw)';
  /* 拉伸后的尺寸换显示器时按当前视口钳住 */
  if (el.style.width) {
    var pw = parseFloat(el.style.width);
    if (pw > window.innerWidth * 0.9) el.style.width = Math.floor(window.innerWidth * 0.9) + 'px';
  }
  if (el.style.height) {
    var ph2 = parseFloat(el.style.height);
    if (ph2 > window.innerHeight * 0.85) el.style.height = Math.floor(window.innerHeight * 0.85) + 'px';
  }
  el.classList.add('show');
  var wrap = document.getElementById('mapwrap');
  var W = wrap.clientWidth, H = wrap.clientHeight;
  var pw = el.offsetWidth, ph = el.offsetHeight;
  var x = (pixel ? pixel[0] : W / 2) + 14;
  var y = (pixel ? pixel[1] : H / 2) - 12;
  if (x + pw > W - 8) x = (pixel ? pixel[0] : W / 2) - pw - 14;
  if (x < 8) x = 8;
  if (y + ph > H - 8) y = H - ph - 8;
  if (y < 8) y = 8;
  el.style.left = x + 'px';
  el.style.top = y + 'px';
}

/* 弹窗拖动：记住手动拖出的偏移，后续点选沿用，避免每次又弹回鼠标边 */
var popOffset = { x: 0, y: 0 };
var popAnchor = { x: 0, y: 0 };

function clampPopup() {
  var el = document.getElementById('popup');
  var wrap = document.getElementById('mapwrap');
  if (!el || !wrap || !el.offsetParent) return;
  var W = wrap.clientWidth, H = wrap.clientHeight;
  var r = el.getBoundingClientRect();
  var l = el.offsetLeft, t = el.offsetTop;
  l = Math.min(Math.max(l, 6), Math.max(6, W - r.width - 6));
  t = Math.min(Math.max(t, 6), Math.max(6, H - r.height - 6));
  el.style.left = l + 'px';
  el.style.top = t + 'px';
}

function initPopupDrag() {
  var el = document.getElementById('popup');
  if (!el) return;
  var head = el.querySelector('.ph');
  if (!head) return;
  var drag = null;
  head.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    /* 头部里的按钮（✕）照常工作：不拦、不抢指针捕获 */
    if (e.target && e.target.closest && e.target.closest('button')) return;
    e.stopPropagation();
    e.preventDefault();
    drag = { x: e.clientX, y: e.clientY, l: el.offsetLeft, t: el.offsetTop, moved: false };
    try { head.setPointerCapture(e.pointerId); } catch (er) { }
  });
  head.addEventListener('pointermove', function (e) {
    if (!drag) return;
    e.stopPropagation();
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
    el.style.left = (drag.l + dx) + 'px';
    el.style.top = (drag.t + dy) + 'px';
  });
  head.addEventListener('pointerup', function (e) {
    if (!drag) return;
    e.stopPropagation();
    var moved = drag.moved;
    drag = null;
    if (!moved) return;
    clampPopup();
    /* 记下相对"本次锚点"的偏移；夹取后再算，保证与显示位置一致 */
    popOffset.x = el.offsetLeft - popAnchor.x;
    popOffset.y = el.offsetTop - popAnchor.y;
  });
  global.addEventListener('resize', function () { if (popOffset.x || popOffset.y) clampPopup(); });
}

/* 采样点弹窗（点栅格）：头部数值 + 下方小色条都跟随当前着色模式。
   RSRP 6 档 / SINR 7 档 / 覆盖率 5 档，当前值所在档位高亮描边 */
/* 边界多边形弹窗：显示属性表 */
function showVectorPopup(L, pg, pixel) {
  var props = pg.props || {};
  /* 标题自适应取名称 */
  var title = getSceneName(props, L) || L.name;
  if (!title) {
    title = L.name;
    for (var k in props) {
      var vv = String(props[k] || '').trim();
      if (vv && vv.indexOf('\uFFFD') < 0) { title = vv; break; }
    }
  } else {
    title = String(title);
  }
  var html = '';
  for (var k2 in props) {
    var v2 = String(props[k2] == null ? '' : props[k2]).trim();
    html += '<tr><td>' + esc(k2) + '</td><td>' + esc(v2) + '</td></tr>';
  }
  if (!html) html = '<tr><td colspan="2">无属性</td></tr>';
  var _pt = document.getElementById('popTitle'); _pt.textContent = title; _pt.title = title;   /* 1229f A4 */
  document.getElementById('popTable').innerHTML = html;
  var subEl = document.getElementById('popSub');
  if (subEl) { subEl.textContent = L.name; subEl.title = L.name; }
  var el = document.getElementById('popup');
  el.style.maxWidth = '';
  el.classList.add('show');
  var wrap = document.getElementById('mapwrap');
  var W = wrap.clientWidth, H = wrap.clientHeight;
  var pw = el.offsetWidth, ph = el.offsetHeight;
  var x = (pixel ? pixel[0] : W / 2) + 14;
  var y = (pixel ? pixel[1] : H / 2) - 12;
  if (x + pw > W - 8) x = (pixel ? pixel[0] : W / 2) - pw - 14;
  if (x < 8) x = 8;
  if (y + ph > H - 8) y = H - ph - 8;
  if (y < 8) y = 8;
  el.style.left = x + 'px';
  el.style.top = y + 'px';
}

function showPopup(L, i, pixel) {
  STATE._popLayer = L;   /* 1229f B16：记弹窗归属，删该层时一并关弹窗 */
  var ds = L.ds;
  var cells = ds.cells(i);
  var title = ds.name;
  if (L.kind === 'site' && L.nameCol) {
    var nv = ds.value(i, L.nameCol);
    /* 兜底：名字值是纯数字（数值列）时不当标题，退到 CGI，再退到文件名 */
    if (nv && typeof nv !== 'number' && !/^-?\d+(\.\d+)?$/.test(String(nv).trim())) {
      title = String(nv);
    } else {
      for (var _ci = 0; _ci < ds.columns.length; _ci++) {
        var _cn = String(ds.columns[_ci]).toLowerCase();
        if (_cn === 'cgi' || _cn === 'ecgi') { var _cv2 = cells[_ci]; if (_cv2) title = String(_cv2); break; }
      }
    }
  } else if (L.kind === 'grid') {
    /* 标题跟随着色模式：RSRP / SINR / 覆盖率 */
    var gmode = L.bandMode || 'rsrp';
    if (gmode === 'sinr' && L.sinrCol && ds.num[L.sinrCol]) {
      var sv = ds.num[L.sinrCol][i];
      title = isFinite(sv) ? ('SINR ' + sv.toFixed(2) + ' dB') : ds.name;
    } else if (gmode === 'cov') {
      var cv = gridCovValue(L, i);
      title = isFinite(cv) ? ('\u8986\u76d6\u7387 ' + cv.toFixed(1) + '%') : ds.name;
    } else if (L.rsrpCol && ds.num[L.rsrpCol]) {
      var rv = ds.num[L.rsrpCol][i];
      title = isFinite(rv) ? ('RSRP ' + rv.toFixed(2) + ' dBm') : ds.name;
    }
  }

  var html = '';
  var hlCols = L.kind === 'grid'
    ? [L.rsrpCol, L.sinrCol, L.cntCol]
    : [L.azCol, L.bandCol, L.tiltCol, L.hgtCol];

  for (var c = 0; c < ds.columns.length; c++) {
    var v = cells[c];
    if (v === undefined) v = '';
    v = String(v).trim();
    var isHl = hlCols.indexOf(ds.columns[c]) >= 0;
    var extra = '';
    if (L.kind === 'grid' && v !== '' && isFinite(Number(v))) {
      /* 色块跟随着色模式：RSRP行/SINR行显示对应档位色，覆盖率模式不显示色块 */
      var gmode2 = L.bandMode || 'rsrp';
      var bb = -1, bfill = null;
      if (gmode2 === 'sinr' && ds.columns[c] === L.sinrCol) {
        bb = bandOfSINR(Number(v));
        if (bb >= 0 && bb < SINR_FILL.length) bfill = SINR_FILL[bb];
      } else if (gmode2 === 'rsrp' && ds.columns[c] === L.rsrpCol) {
        bb = bandOf(Number(v));
        if (bb >= 0 && bb < BAND_FILL.length) bfill = BAND_FILL[bb];
      }
      if (bfill) {
        extra = '<span class="sw" style="' +
          'background:' + bfill + ';vertical-align:-1px"></span>';
      }
    }
    html += '<tr><td>' + esc(ds.columns[c]) + '</td><td class="' +
      (isHl ? 'hl' : '') + '">' + esc(v) + extra + '</td></tr>';
  }
  var _pt = document.getElementById('popTitle'); _pt.textContent = title; _pt.title = title;   /* 1229f A4 */
  document.getElementById('popTable').innerHTML = html;

  var lon = ds.num[L.lonCol] ? ds.num[L.lonCol][i] : NaN;
  var lat = ds.num[L.latCol] ? ds.num[L.latCol][i] : NaN;
  var subEl = document.getElementById('popSub');
  if (subEl) { subEl.textContent = L.name; subEl.title = L.name; }
  /* 底部经纬度已去掉，表格内已有 */

  var el = document.getElementById('popup');
  el.style.maxWidth = '';
  /* 拉伸后的尺寸换显示器时按当前视口钳住 */
  if (el.style.width) {
    var pw = parseFloat(el.style.width);
    if (pw > window.innerWidth * 0.9) el.style.width = Math.floor(window.innerWidth * 0.9) + 'px';
  }
  if (el.style.height) {
    var ph2 = parseFloat(el.style.height);
    if (ph2 > window.innerHeight * 0.85) el.style.height = Math.floor(window.innerHeight * 0.85) + 'px';
  }
  el.classList.add('show');

  /* 定位到点击处，越界自动翻转 */
  var wrap = document.getElementById('mapwrap');
  var W = wrap.clientWidth, H = wrap.clientHeight;
  var pw = el.offsetWidth, ph = el.offsetHeight;
  var x = (pixel ? pixel[0] : W / 2) + 14;
  var y = (pixel ? pixel[1] : H / 2) - 12;
  if (x + pw > W - 8) x = (pixel ? pixel[0] : W / 2) - pw - 14;
  if (x < 8) x = 8;
  if (y + ph > H - 8) y = H - ph - 8;
  if (y < 8) y = 8;
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  popAnchor = { x: x, y: y };
  /* 沿用上次手动拖出的偏移 */
  if (popOffset.x || popOffset.y) {
    el.style.left = (x + popOffset.x) + 'px';
    el.style.top = (y + popOffset.y) + 'px';
    clampPopup();
    popOffset.x = el.offsetLeft - x;
    popOffset.y = el.offsetTop - y;
  }
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, function (m) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m];
  });
}
function hidePopup() { STATE._popLayer = null; document.getElementById('popup').classList.remove('show'); }   /* 1229f B16 */

/* ============================ 11. 图例 / 统计 ============================ */

/* ---- 经纬度定位标记 ---- */
/* 图钉：对外一律按 WGS84 收（用户输入 / 搜索框显示），画的位置按当前底图换算。
   高德 GCJ-02 时先正向转成火星坐标再投影，否则图钉会落在数据点西南两三百米外；
   天地图不转。lon/lat 字段保持用户输入的 WGS84，搜索框显示不变。 */
function setPin(lon, lat) {
  var g = (typeof STATE !== 'undefined' && STATE.crsMode === 1 && typeof wgs84ToGcj02 === 'function')
    ? wgs84ToGcj02(lon, lat) : [lon, lat];
  STATE.pin = { lon: lon, lat: lat, mx: lonToMercX(g[0]), my: latToMercY(g[1]) };
  var el = document.getElementById('jump');
  if (el) el.value = lon.toFixed(6) + ',' + lat.toFixed(6);
  scheduleDraw();
}

/* ---- 图例拖动 / 缩放 ---- */
var legendBox = { l: null, t: null, w: null, h: null };

/* 图例内容随尺寸等比缩放：以默认宽度 172px 为基准算系数
   1107r：钳制 [0.85, 2.4] 只是兜底——宽度可拖范围已限在 [148, 412]（k∈[0.86, 2.40)），
   正常拖动到不了钳制点，图标全程跟框走 */
function applyLegendScale() {
  var el = document.getElementById('legend');
  if (!el) return;
  var w = el.getBoundingClientRect().width;
  if (!w) return;
  var k = w / 172;
  if (k < 0.85) k = 0.85;
  if (k > 2.4) k = 2.4;
  el.style.setProperty('--ls', k.toFixed(3));
}

function initLegendBox() {
  var el = document.getElementById('legend');
  var head = document.getElementById('legendHead');
  var wrap = document.getElementById('mapwrap');
  if (!el || !head || !wrap) return;

  /* 八向缩放手柄：边=单轴，角=双轴，按住 Shift 等比 */
  var DIRS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
  var CURSOR = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize',
                 ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' };
  var handleEls = {};
  DIRS.forEach(function (d) {
    var h = document.createElement('div');
    h.className = 'lz lz-' + d;
    h.title = '拖动调整大小（按住 Shift 等比缩放）';
    el.appendChild(h);
    handleEls[d] = h;
  });

  /* 1107r：宽度钳制与 CSS 同一套（min-width:148px）＋上限 412px（--ls=2.4 的分界，
     再宽图标也不再跟着变）；窄屏再按图宽 60% 收紧，防止桌面拖宽的值在手机上复原成巨卡。
     高度不再是盒子高：legendBox.h 改为 .body 可见行高上限（--lbh），盒子高度跟内容走；
     旧存档的 h 是盒子高、复用为上限也无害（大了只显示全部行、不留白，小了行滚动、不裁切）。 */
  var MINW = 148, MAXW = 412, EDGE = 4;
  var bodyEl = document.getElementById('legendBody');
  function maxWAllowed() {
    var W = wrap.clientWidth || 0;
    return Math.max(MINW, Math.min(MAXW, Math.floor(W * 0.6), W - EDGE * 2));
  }
  /* 一行在当前缩放下的高度（行上下 padding 2.5px + 字 12.5px×1.5 行高），作上限的下限 */
  function minCap() {
    var k = el.getBoundingClientRect().width / 172;
    if (!isFinite(k) || k <= 0) k = 1;
    return Math.max(30, Math.ceil(24 * k));
  }
  function applyBodyCap() {
    el.style.setProperty('--lbh', (legendBox.h !== null && isFinite(legendBox.h)) ? Math.round(legendBox.h) + 'px' : '');
  }
  /* 键名带版本：默认尺寸调整后丢弃旧的保存值，避免沿用旧宽度。
     v3：默认宽度改为随屏幕自适应（7.8vw），丢弃 v2 的固定 172px 存档 */
  var BOX_KEY = 'legend_box_v3';

  try {
    var saved = JSON.parse(lsGet(BOX_KEY, 'null'));
    if (saved && typeof saved === 'object') {
      if (typeof saved.l === 'number') legendBox.l = saved.l;
      if (typeof saved.t === 'number') legendBox.t = saved.t;
      if (typeof saved.w === 'number') legendBox.w = saved.w;
      if (typeof saved.h === 'number') legendBox.h = saved.h;
    }
  } catch (e) { }

  function applyBox() {
    if (legendBox.l !== null) { el.style.left = legendBox.l + 'px'; el.style.right = 'auto'; }
    if (legendBox.t !== null) { el.style.top = legendBox.t + 'px'; el.style.bottom = 'auto'; }
    if (legendBox.w !== null) el.style.width = legendBox.w + 'px';
    /* 1107r：盒子高度跟内容走（不设 inline height），只设 .body 上限 --lbh；
       折叠时 .body 的 max-height:0 规则（特异度更高）盖过 --lbh，展开即恢复 */
    applyBodyCap();
    applyLegendScale();
  }
  function saveBox() { lsSet(BOX_KEY, JSON.stringify(legendBox)); }

  /* 丢弃保存的位置与尺寸，回到 CSS 默认的右下角锚定（随窗口自适应） */
  function resetLegendBox() {
    legendBox = { l: null, t: null, w: null, h: null };
    el.style.left = ''; el.style.top = '';
    el.style.right = ''; el.style.bottom = '';
    el.style.width = '';
    el.style.removeProperty('--lbh');
    applyLegendScale();
    saveBox();
  }

  function clampToMap() {
    var W = wrap.clientWidth, H = wrap.clientHeight;
    if (!W || !H) return;
    var r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;

    /* 1107r：先限尺寸（无论是否已拖过位置、无论是否折叠——折叠时标题栏仍占宽，
       桌面拖宽的存档值在手机上复原时，以前这里直接 return，导致 400px 宽的图例
       在 390px 屏上占 94% 宽；上限 --lbh 折叠时被 max-height:0 盖过，设了也无害） */
    var maxW = maxWAllowed();
    if (r.width > maxW) {
      legendBox.w = maxW;
      el.style.width = maxW + 'px';
      r = el.getBoundingClientRect();
    }
    var capMax = Math.max(minCap(), H - EDGE * 2);
    if (legendBox.h !== null && legendBox.h > capMax) {
      legendBox.h = capMax;
      applyBodyCap();
      r = el.getBoundingClientRect();
    }
    if (legendBox.l === null) { applyLegendScale(); return; }   /* 仍是 CSS 右下角锚定，天然在图内 */

    var o = wrap.getBoundingClientRect();
    var l = r.left - o.left, t = r.top - o.top;

    /* 保存的位置在当前窗口下几乎看不见 → 直接丢回右下角默认锚定 */
    if (l + r.width < 60 || l > W - 60 || t + r.height < 24 || t > H - 24) {
      resetLegendBox();
      return;
    }

    /* 再限位置，保证整体落在图内 */
    var w2 = r.width, h2 = r.height;
    var maxX = Math.max(EDGE, W - w2);
    var maxY = Math.max(EDGE, H - h2);
    var nl = Math.max(EDGE, Math.min(l, maxX));
    var nt = Math.max(EDGE, Math.min(t, maxY));
    if (nl !== l) { legendBox.l = nl; el.style.left = nl + 'px'; }
    if (nt !== t) { legendBox.t = nt; el.style.top = nt + 'px'; }
    applyLegendScale();
  }

  applyBox();
  clampToMap();          /* 载入即校正，避免上次保存的位置把图例顶到视野外 */
  /* 首帧后再校正一次，等布局稳定（面板宽度/滚动条就位） */
  requestAnimationFrame(function () {
    requestAnimationFrame(function () { clampToMap(); saveBox(); });
  });

  var drag = null, moved = false;

  /* 首次真正移动时才把 right/bottom 锚定换成 left/top 绝对定位 */
  function pinToAbsolute() {
    if (drag.pinned) return;
    var r = el.getBoundingClientRect(), o = wrap.getBoundingClientRect();
    var l = r.left - o.left, t = r.top - o.top;
    el.style.left = l + 'px';
    el.style.top = t + 'px';
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    if (drag.mode === 'resize') {
      el.style.width = r.width + 'px';
      legendBox.w = r.width;
      /* 1107r：只有带竖直分量的拖动才把当前 .body 高度存为上限——纯横向拖动不动上限，
         默认上限（200px×--ls）继续跟宽度自动缩放，行数不变；已设上限时 Shift 等比才跟着走 */
      if (drag.dir.indexOf('s') >= 0 || drag.dir.indexOf('n') >= 0) {
        legendBox.h = bodyEl.getBoundingClientRect().height;
        applyBodyCap();
      }
    }
    legendBox.l = l;
    legendBox.t = t;
    drag.l0 = l;
    drag.t0 = t;
    drag.pinned = true;
  }

  function startDrag(e, mode, dir) {
    if (e.button !== undefined && e.button !== 0) return;
    var r = el.getBoundingClientRect(), o = wrap.getBoundingClientRect();
    drag = {
      mode: mode, dir: dir || '',
      folded: el.classList.contains('fold'),
      pinned: false,
      x0: e.clientX, y0: e.clientY,
      lastX: e.clientX, lastY: e.clientY,
      l0: r.left - o.left, t0: r.top - o.top,
      w0: r.width, h0: r.height
    };
    moved = false;
    el.classList.add('lz-drag');   /* 1107r：拖动时关掉尺寸过渡，否则跟不上指针 */
    document.body.style.cursor = (mode === 'move') ? 'move' : CURSOR[dir];
    if (e.target.setPointerCapture && e.pointerId !== undefined) {
      try { e.target.setPointerCapture(e.pointerId); } catch (er) { }
    }
    e.preventDefault();
  }

  head.addEventListener('pointerdown', function (e) {
    if (e.target.closest && e.target.closest('#legendReset')) return;
    startDrag(e, 'move');
  });
  DIRS.forEach(function (d) {
    handleEls[d].addEventListener('pointerdown', function (e) {
      startDrag(e, 'resize', d);
      e.stopPropagation();
    });
  });

  document.addEventListener('pointermove', function (e) {
    if (!drag) return;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    var dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!moved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
      moved = true;
      pinToAbsolute();                 /* 只有真的拖动时才固定位置 */
    }
    if (!moved) return;

    var W = wrap.clientWidth, H = wrap.clientHeight;

    if (drag.mode === 'move') {
      /* 只有真正拖动了才展开；单击不展开，否则会"展开又折叠"地闪一下 */
      if (drag.folded) {
        drag.folded = false;
        var hBefore = el.getBoundingClientRect().height;
        el.classList.remove('fold');
        /* 1107r：盒子高度跟内容走，不设 inline height；--lbh 已在 applyBox 时设好 */
        var hAfter = el.getBoundingClientRect().height;
        drag.t0 -= (hAfter - hBefore);      /* 展开时让下边界不动，避免跳动 */
      }
      /* 横向至少留 90px 在图内；纵向保持整块在图内 */
      var minX = 90 - el.offsetWidth, maxX = W - 90;
      var maxY = Math.max(EDGE, H - el.offsetHeight);
      var nl = Math.max(minX, Math.min(drag.l0 + dx, Math.max(minX, maxX)));
      var nt = Math.max(EDGE, Math.min(drag.t0 + dy, maxY));
      el.style.left = nl + 'px';
      el.style.top = nt + 'px';
      legendBox.l = nl;
      legendBox.t = nt;
      return;
    }

    var d = drag.dir;
    var hasE = d.indexOf('e') >= 0, hasW = d.indexOf('w') >= 0;
    var hasS = d.indexOf('s') >= 0, hasN = d.indexOf('n') >= 0;
    var w0 = drag.w0;
    /* 1107r：高度语义改掉——drag.h0 只是拖动开始时的盒子高（Shift 比例已不用它）；
       真正改的是 .body 可见行高上限（--lbh），初值取当前 .body 渲染高度 */
    var cap0 = (drag.cap0 !== undefined) ? drag.cap0 : bodyEl.getBoundingClientRect().height;
    drag.cap0 = cap0;
    var wantW = w0 + (hasE ? dx : 0) - (hasW ? dx : 0);
    var wantCap = cap0 + (hasS ? dy : 0) - (hasN ? dy : 0);

    if (e.shiftKey) {
      var sx = (hasE || hasW) ? wantW / w0 : null;
      var sy = (hasS || hasN) ? wantCap / cap0 : null;
      var s = (sx !== null && sy !== null) ? Math.max(sx, sy) : (sx !== null ? sx : sy);
      if (isFinite(s) && s > 0) { wantW = w0 * s; wantCap = cap0 * s; }
    }

    var maxW = maxWAllowed();
    wantW = Math.max(MINW, Math.min(maxW, wantW));
    wantCap = Math.max(minCap(), wantCap);

    var l = hasW ? drag.l0 + (w0 - wantW) : drag.l0;
    if (hasW && l < EDGE) { l = EDGE; wantW = Math.max(MINW, Math.min(maxW, drag.l0 + w0 - EDGE)); }
    if (l + wantW > W - EDGE) wantW = Math.max(MINW, W - EDGE - l);

    /* 先落宽度，再按需落上限：带竖直分量才改上限；纯横向不动上限（默认上限自带 --ls 缩放），
       纯横向 + Shift 等比且上限已设时，上限跟着同比例走；上限未设时不用管 */
    var hBefore = el.getBoundingClientRect().height;
    el.style.width = Math.round(wantW) + 'px';
    legendBox.w = Math.round(wantW);
    if (hasS || hasN) {
      legendBox.h = Math.round(wantCap);
      applyBodyCap();
    } else if (e.shiftKey && legendBox.h !== null) {
      /* 纯横向 + Shift：上限按拖动开始时的值同比例走（不能拿当前 body 高算，内容比上限矮时会算错） */
      if (drag.capStart === undefined) drag.capStart = legendBox.h;
      legendBox.h = Math.round(drag.capStart * (wantW / w0));
      applyBodyCap();
    }
    applyLegendScale();
    var hAfter = el.getBoundingClientRect().height;
    var t = hasN ? drag.t0 + (hBefore - hAfter) : drag.t0;
    if (hasN && t < EDGE) t = EDGE;   /* 顶到上沿就钉住，盒子改为向下长 */
    if (hasS && !hasN && t + hAfter > H - EDGE) {
      var over = (t + hAfter) - (H - EDGE);
      legendBox.h = Math.max(minCap(), Math.round(legendBox.h - over));
      applyBodyCap();
      hAfter = el.getBoundingClientRect().height;
    }
    el.style.left = Math.round(l) + 'px';
    el.style.top = Math.round(t) + 'px';
    legendBox.l = Math.round(l);
    legendBox.t = Math.round(t);
  });

  document.addEventListener('pointerup', function () {
    if (!drag) return;
    var wasDrag = moved, mode = drag.mode;
    drag = null;
    document.body.style.cursor = '';
    el.classList.remove('lz-drag');
    if (wasDrag) {
      clampToMap();
      saveBox();
    } else if (mode === 'move') {
      /* 没拖动 = 点击标题栏 → 折叠 / 展开（不改动锚定方式；盒子高度跟内容走） */
      el.classList.toggle('fold');
    }
  });

  document.getElementById('legendReset').onclick = function (e) {
    e.stopPropagation();
    resetLegendBox();      /* 回到右下角默认锚定 + 自适应尺寸 */
    clampToMap();
  };

  global.addEventListener('resize', function () { clampToMap(); saveBox(); });
}


/* ---- 图例开合：无数据时折叠、有数据时展开 ----
   只在「有数据 / 没数据」这个状态真正切换时才干预，
   避免用户手动折叠后又被强行展开。 */
var legendHadData = null;

function syncLegendFold() {
  var el = document.getElementById('legend');
  if (!el) return;
  var hasData = layers.length > 0;
  if (legendHadData === hasData) return;
  legendHadData = hasData;
  el.classList.toggle('fold', !hasData);
  /* 1107r：盒子高度跟内容走，展开即按 --lbh（applyBox 时已设）显示，不设 inline height */
}

/* 重建所有工参图层的 GL 缓冲（切换过滤条件后必须重建，因为顶点是按过滤裁剪生成的） */
function rebuildAllSiteGL() {
  var jobs = [];
  for (var i = 0; i < layers.length; i++) {
    var LL = layers[i];
    if (LL.kind !== 'site' || !LL.ok) continue;
    var p = null;
    try { p = buildSiteGL(LL); } catch (e) { LL.siteGlOk = false; }
    if (p && p.then) jobs.push(p.catch(function () { }));
  }
  return Promise.all(jobs);
}

/* 工参图例点选过滤：点一下选中该分组，再点取消；可同时选多个，全不选=全部显示 */
function bindSiteLegendClick(body) {
  Array.prototype.forEach.call(body.querySelectorAll('.li[data-g]'), function (el) {
    el.onclick = function () {
      var g = el.getAttribute('data-g');
      if (STATE.siteGroupFilter.has(g)) STATE.siteGroupFilter.delete(g);
      else STATE.siteGroupFilter.add(g);
      /* GL 缓冲是异步重建的，必须等它完成再重绘——否则画的还是旧缓冲，
         要等下一次缩放才更新 */
      renderLegend();   /* 选中态立即反馈 */
      /* 过滤由着色器按 a_grp 裁，改 uniform 即可，不重建缓冲 */
      scheduleDraw();
      scheduleLabels();
      if (typeof saveViewState === 'function') saveViewState();   /* 1229f B15：分组过滤持久化 */
    };
  });
}

/* 图例行选中态（工参/栅格共用逻辑）：集合空时不标；非空时成员 on、非成员 dim */
function lgRowCls(isMember, anySel) {
  if (!anySel) return '';
  return isMember ? ' on' : ' dim';
}
/* 图例副标题：0 个为空、1 个走 singleFn、多于 1 个走 multiFn */
function lgSubText(set, singleFn, multiFn) {
  var n = set ? set.size : 0;
  if (!n) return '';
  if (n === 1) return singleFn(set.values().next().value);
  return multiFn(n);
}

/* 1229b B3：图例只渲染选中层，但过滤是全局的——当前分支看不到的那类过滤
   还在压图时，副标题常显指示，避免「图被过滤了却找不到开关」 */
function lgFilterNote(shown) {
  var notes = [];
  if (shown !== 'site' && STATE.siteGroupFilter && STATE.siteGroupFilter.size) notes.push('工参分组过滤生效中');
  if (shown !== 'grid' && STATE.bandFilter && STATE.bandFilter.size) notes.push('栅格档位过滤生效中');
  return notes.length ? ' · ' + notes.join(' · ') : '';
}

function renderLegend() {
  var body = document.getElementById('legendBody');
  var sub = document.getElementById('legendSub');
  var title = document.getElementById('legendTitle');
  var L = selected;

  var html = '';
  if (L && L.kind === 'vector') {
    /* 边界图层：以前落到下面的公共分支，选中的是边界却在显示 RSRP 档位图例 */
    title.textContent = '边界';
    html += '<div class="li"><i style="background:' + (L.strokeColor || '#c86bff') + ';border-radius:0"></i><span>多边形边界（描边）</span></div>';
    body.innerHTML = html;
    /* 总数与绘制同口径：只计通过地市且未被筛选掉的多边形（单次遍历） */
    var _vcn = 0;
    if (L.polygons) {
      var _vcSel3 = vecCitySelOf(L);
      for (var _vi = 0; _vi < L.polygons.length; _vi++) {
        var _vpg = L.polygons[_vi];
        if (_vpg._pass === false) continue;
        if (_vcSel3.on && !_vcSel3.match(_vpg.props || {})) continue;
        _vcn++;
      }
    }
    sub.textContent = (L.polygons ? (_vcn.toLocaleString() + ' 个多边形') : '') + lgFilterNote('vector');
    return;
  }
  if (L && L.kind === 'site') {
    /* 工参图层：频段模式下图例跟随频段表（每频段一行：色 + 半径/波束角） */
    if (siteUseBand(L)) {
      title.textContent = '工参 · 频段';
      var bhtml = '';
      var seenB = {};
      var indoorColor = null;
      for (var bg = 0; bg < (L.colorGroups || []).length; bg++) {
        var bgv = L.colorGroups[bg];
        if (bgv.indoor) { indoorColor = bgv.color; continue; }
        var bk = bgv.key || 'rat';
        if (bk === 'rat') continue;   /* 未识别频段不在图例单列（用户定） */
        if (seenB[bk]) continue;
        seenB[bk] = 1;
        var _onB = lgRowCls(STATE.siteGroupFilter.has(bk), STATE.siteGroupFilter.size);
        bhtml += '<div class="li lgi' + _onB + '" data-g="' + esc(bk) + '" title="点击切换该频段的显示，可多选">' +
          '<i style="background:' + bgv.color + ';border-radius:0;' +
          'clip-path:polygon(50% 100%,0 0,100% 0)"></i><span>' + bk + '</span></div>';
      }
      /* 室分：用图层里室分的实际颜色（与扇区同制式色，4G 红 / 5G 蓝），不再用灰色 */
      if (!indoorColor) indoorColor = (L.rat === '5G') ? 'rgba(52,152,219,0.7)' : 'rgba(231,76,60,0.7)';
      var _onI = lgRowCls(STATE.siteGroupFilter.has('indoor'), STATE.siteGroupFilter.size);
      bhtml += '<div class="li lgi' + _onI + '" data-g="indoor" title="点击切换室分的显示，可多选">' +
        '<i style="background:' + indoorColor + ';border-radius:50%"></i><span class="lg-name">室分（圆点）</span></div>';
      body.innerHTML = bhtml;
      bindSiteLegendClick(body);
      sub.textContent = lgSubText(STATE.siteGroupFilter, function (_k) { return '仅显示 ' + (_k === 'indoor' ? '室分' : _k); }, function (_n) { return '已选 ' + _n + ' 组'; }) + lgFilterNote('site');
      return;
    }
    /* 工参图层：分级模式下图例跟随档位（每档一行：色 + 区间 + 数量），点行可过滤该档 */
    if (L.styleMode === 'grade' && L.gradeBreaks && L.gradeBreaks.edges) {
      title.textContent = '工参 · 分级';
      var ghtml = '';
      var nG = L.gradeBreaks.edges.length - 1;
      var indoorG = null;
      var fb = function (v) { return String(Math.round(v * 100) / 100); };
      /* 全部档位都列出（含空档 0 个），只按已出现分组取色会漏档，所以先建键表 */
      var gByKey = {};
      /* 分组个数与扇区绘制同口径：只计通过当前地市的行（筛选已在 buildSiteColors 里处理） */
      var _csIdxG = (L.citySel && L.citySel !== '*' && L.citySel !== 'none') ? parseInt(L.citySel, 10) : -1;
      var _grpCnt = function (gv) {
        if (!gv || !gv.idx) return 0;
        if (L.citySel === 'none') return 0;
        if (!(_csIdxG >= 0) || !L.cityIdx) return gv.idx.length;
        var _n = 0;
        for (var _q = 0; _q < gv.idx.length; _q++) if (L.cityIdx[gv.idx[_q]] === _csIdxG) _n++;
        return _n;
      };
      for (var gg = 0; gg < (L.colorGroups || []).length; gg++) {
        var gv0 = L.colorGroups[gg];
        if (gv0.indoor) { indoorG = gv0.color; continue; }
        gByKey[gv0.key] = gv0;
      }
      for (var gi2 = 0; gi2 < nG; gi2++) {
        var gv = gByKey['g' + gi2];
        var gcol = gv ? gv.color : ((L.gradeColors && L.gradeColors[gi2]) || '#888888');
        var gcnt = _grpCnt(gv);
        var lo = fb(L.gradeBreaks.edges[gi2]), hi = fb(L.gradeBreaks.edges[gi2 + 1]);
        var range = (gi2 === nG - 1) ? ('[' + lo + ', ' + hi + ']') : ('[' + lo + ', ' + hi + ')');
        var _onG = lgRowCls(STATE.siteGroupFilter.has('g' + gi2), STATE.siteGroupFilter.size);
        ghtml += '<div class="li lgi' + _onG + '" data-g="g' + gi2 + '" title="' + esc(range + '（' + gcnt.toLocaleString() + ' 个）') + ' · 点击切换该档的显示，可多选">' +
          '<i style="background:' + gcol + ';border-radius:0"></i><span class="lg-name">' + range +
          '</span><span class="lg-cnt">（' + gcnt.toLocaleString() + ' 个）</span></div>';
      }
      for (var ge = 0; ge < (L.colorGroups || []).length; ge++) {
        if (L.colorGroups[ge].key === '（空）') {
          var _onE = lgRowCls(STATE.siteGroupFilter.has('（空）'), STATE.siteGroupFilter.size);
          ghtml += '<div class="li lgi' + _onE + '" data-g="（空）" title="空值（' + _grpCnt(L.colorGroups[ge]).toLocaleString() + ' 个）· 点击切换空值的显示，可多选">' +
            '<i style="background:rgba(127,127,127,0.55);border-radius:0"></i><span class="lg-name">空值</span><span class="lg-cnt">（' +
            _grpCnt(L.colorGroups[ge]).toLocaleString() + ' 个）</span></div>';
          break;
        }
      }
      if (!indoorG) indoorG = (L.rat === '5G') ? 'rgba(52,152,219,0.7)' : 'rgba(231,76,60,0.7)';
      var _onIG = lgRowCls(STATE.siteGroupFilter.has('indoor'), STATE.siteGroupFilter.size);
      ghtml += '<div class="li lgi' + _onIG + '" data-g="indoor" title="点击切换室分的显示，可多选">' +
        '<i style="background:' + indoorG + ';border-radius:50%"></i><span class="lg-name">室分（圆点）</span></div>';
      body.innerHTML = ghtml;
      bindSiteLegendClick(body);
      sub.textContent = (L.gradeField ? ('按 ' + L.gradeField + ' 分级') : '') + lgFilterNote('site');
      sub.title = sub.textContent;   /* 1229f A5 */
      return;
    }
    /* 工参图层：按字段分类模式下图例跟随分类（每类一行：色 + 取值 + 数量），点行可过滤该类 */
    if (L.styleMode === 'field' && L.colorField) {
      title.textContent = '工参 · 分类';
      var fhtml = '';
      var indoorF = null;
      /* 分组个数与扇区绘制同口径：只计通过当前地市的行（筛选已在 buildSiteColors 里处理） */
      var _csIdxF = (L.citySel && L.citySel !== '*' && L.citySel !== 'none') ? parseInt(L.citySel, 10) : -1;
      var _grpCntF = function (gv) {
        if (!gv || !gv.idx) return 0;
        if (L.citySel === 'none') return 0;
        if (!(_csIdxF >= 0) || !L.cityIdx) return gv.idx.length;
        var _n = 0;
        for (var _q = 0; _q < gv.idx.length; _q++) if (L.cityIdx[gv.idx[_q]] === _csIdxF) _n++;
        return _n;
      };
      var fGroups = [];
      for (var fg = 0; fg < (L.colorGroups || []).length; fg++) {
        var fgv = L.colorGroups[fg];
        if (fgv.indoor) { indoorF = fgv.color; continue; }
        fGroups.push(fgv);
      }
      /* 只列前 60 类（与弹窗分类清单同口径），多了末尾提示总数 */
      var fShown = fGroups.slice(0, 60);
      for (var fi2 = 0; fi2 < fShown.length; fi2++) {
        var fv = fShown[fi2];
        var _onF = lgRowCls(STATE.siteGroupFilter.has(fv.key), STATE.siteGroupFilter.size);
        fhtml += '<div class="li lgi' + _onF + '" data-g="' + esc(String(fv.key)) + '" title="' + esc(String(fv.key) + '（' + _grpCntF(fv).toLocaleString() + ' 个）') + ' · 点击切换该类的显示，可多选">' +
          '<i style="background:' + fv.color + ';border-radius:0"></i><span class="lg-name">' + esc(String(fv.key)) +
          '</span><span class="lg-cnt">（' + _grpCntF(fv).toLocaleString() + ' 个）</span></div>';
      }
      if (fGroups.length > 60) {
        fhtml += '<div class="li"><span style="color:var(--fg3);font-size:11.5px">共 ' + fGroups.length + ' 类，仅显示前 60 类</span></div>';
      }
      if (!indoorF) indoorF = (L.rat === '5G') ? 'rgba(52,152,219,0.7)' : 'rgba(231,76,60,0.7)';
      var _onIF = lgRowCls(STATE.siteGroupFilter.has('indoor'), STATE.siteGroupFilter.size);
      fhtml += '<div class="li lgi' + _onIF + '" data-g="indoor" title="点击切换室分的显示，可多选">' +
        '<i style="background:' + indoorF + ';border-radius:50%"></i><span class="lg-name">室分（圆点）</span></div>';
      body.innerHTML = fhtml;
      bindSiteLegendClick(body);
      sub.textContent = '按 ' + L.colorField + ' 分类' + lgFilterNote('site');
      sub.title = sub.textContent;   /* 1229f A5 */
      return;
    }
    /* 工参图层：显示制式色 + 形状说明（圆=室分，扇区=宏站） */
    title.textContent = '工参';
    var ratColor = 'rgba(56,132,255,0.6)';
    for (var gi = 0; gi < (L.colorGroups || []).length; gi++) {
      var g = L.colorGroups[gi];
      if (g.key === 'rat' || !g.indoor) { ratColor = g.color; break; }
    }
    var ratName = (L.rat === '5G') ? '5G' : (L.rat === '4G') ? '4G' : '扇区';
    /* #7：单色模式的宏站分组键是 'one'（buildSiteColors keyOf），不是 'rat'；
       从 colorGroups 取第一个非室分组的实际键（回退 'one'），点选过滤才能对上绘制的分组。
       之前写死 'rat'，点"宏站扇区"行只改了过滤集合里的 'rat'，图上分组键是 'one'，等于没点 */
    var _macroKey = 'one';
    for (var _mk = 0; _mk < (L.colorGroups || []).length; _mk++) {
      if (!L.colorGroups[_mk].indoor) { _macroKey = L.colorGroups[_mk].key || 'one'; break; }
    }
    /* 制式模式下同样支持点选过滤（按 group key：宏站实际键 / indoor，可多选） */
    var _onR = lgRowCls(STATE.siteGroupFilter.has(_macroKey), STATE.siteGroupFilter.size);
    var _onIR = lgRowCls(STATE.siteGroupFilter.has('indoor'), STATE.siteGroupFilter.size);
    html += '<div class="li lgi' + _onR + '" data-g="' + esc(_macroKey) + '" title="点击切换宏站扇区的显示，可多选">' +
      '<i style="background:' + ratColor + ';border-radius:0;' +
      'clip-path:polygon(50% 100%,0 0,100% 0)"></i><span>' + ratName + ' 宏站扇区</span></div>';
    html += '<div class="li lgi' + _onIR + '" data-g="indoor" title="点击切换室分的显示，可多选">' +
      '<i style="background:' + ratColor + ';border-radius:50%"></i><span class="lg-name">室分（圆点）</span></div>';
    body.innerHTML = html;
    bindSiteLegendClick(body);
    sub.textContent = lgSubText(STATE.siteGroupFilter, function (_k) { return '仅显示 ' + (_k === 'indoor' ? '室分' : '宏站扇区'); }, function (_n) { return '已选 ' + _n + ' 组'; }) + lgFilterNote('site');
    return;
  }

  /* 纯图例：档位跟随图层当前着色模式；没有任何栅格数据时标题就叫「图例」 */
  var gridLayer = (selected && selected.kind === 'grid' && selected.ok) ? selected : null;
  if (!gridLayer) {
    for (var g0 = 0; g0 < layers.length; g0++) {
      if (layers[g0].kind === 'grid' && layers[g0].ok) { gridLayer = layers[g0]; break; }
    }
  }
  var mode = gridLayer ? (gridLayer.bandMode || 'rsrp') : STATE.gridColorMode;
  var gm = GRID_MODES[mode];
  title.textContent = gridLayer ? (GMODE_NAME[mode] || 'RSRP均值') : '图例';
  /* 档位行可点：点一下只显示这一档（其余完全隐藏，1229a），再点取消；可同时选多个档 */
  /* 1229b B3：生效中的档位过滤若属别的指标模式，本图例行不标选中（档位号含义不同），副标题明示 */
  var _bfMatch = !STATE.bandFilterMode || STATE.bandFilterMode === mode;
  var _bfSet = _bfMatch ? STATE.bandFilter : new Set();
  for (var b = 0; b < gm.bands.length; b++) {
    html += '<div class="li lgi' + lgRowCls(_bfSet.has(b), _bfSet.size) +
      '" data-band="' + b + '" title="点击只显示这一档，可多选">' +
      '<i style="background:' + gm.fill[b] + '"></i>' +
      '<span>' + gm.bands[b].label + '</span></div>';
  }
  body.innerHTML = html;
  Array.prototype.forEach.call(body.querySelectorAll('.li[data-band]'), function (el) {
    el.onclick = function () {
      var bi = parseInt(el.getAttribute('data-band'), 10);
      if (STATE.bandFilterMode && STATE.bandFilterMode !== mode) STATE.bandFilter.clear();   /* 1229b B3：换指标点档，旧模式档位号作废 */
      if (STATE.bandFilter.has(bi)) STATE.bandFilter.delete(bi);
      else STATE.bandFilter.add(bi);
      STATE.bandFilterMode = STATE.bandFilter.size ? mode : null;   /* 1229b B3：档位号只在该指标模式内有意义 */
      if (typeof ST !== 'undefined') ST.gen = (ST.gen || 0) + 1;   /* 1229b C2 */
      renderLegend();
      scheduleDraw();
      if (currentSel()) applySelection();   /* 1229b B4：选区统计跟着档位过滤走 */
      if (typeof saveViewState === 'function') saveViewState();   /* 1229f B15：档位过滤持久化 */
    };
  });

  sub.textContent = (_bfMatch
    ? lgSubText(STATE.bandFilter, function (_b) { return '仅显示 ' + gm.bands[_b].label; }, function (_n) { return '已选 ' + _n + ' 档'; })
    : (STATE.bandFilter.size ? (GMODE_NAME[STATE.bandFilterMode] || STATE.bandFilterMode) + '档位过滤生效中' : ''))
    + lgFilterNote('grid');
}


/* ============================ 小区注记 ============================ */
/* 注记按图层开关（L.labelOn），不再按制式统一控制：
   导入多个 4G/5G 工参时，才能分别关掉不想看的那一层名字。
   缩放阈值 14 级：再小字会糊成一片，反而不如看扇区颜色。 */
var LABEL_MIN_ZOOM = 14;
var LABEL_MAX = 3000;

/* 是否有任何可见图层开了注记——全部关掉时直接跳过整个绘制 */
function anyLabelOn() {
  for (var i = 0; i < layers.length; i++) {
    if (layers[i].labelOn && layers[i].visible) return true;
  }
  return false;
}
/* 1107j：是否有栅格联动注记聚焦（任一工参层有匹配行下标） */
function gcpLabelFocus() {
  for (var i = 0; i < layers.length; i++) {
    var L = layers[i];
    /* 1229f B13：匹配层已隐藏时不算聚焦，否则其余可见工参注记被整层压掉全灭 */
    if (L && L.kind === 'site' && L.visible && L.ok && L.gcpHlIdx && L.gcpHlIdx.length) return true;
  }
  return false;
}
/* 1229a：注记色跟随实际绘制色。把扇区/圆的 CSS 颜色（rgba()/rgb()/#hex）
   解析成 rgb 并压暗到 72%（沿用原频段注记口径保可读性）；解析不了返回 null。 */
function labelDimColor(css) {
  if (!css) return null;
  var str = String(css).trim();
  var r = null, g = null, b = null;
  var m = str.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) { r = +m[1]; g = +m[2]; b = +m[3]; }
  else {
    var h = str.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (h) {
      var hex = h[1];
      if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
      r = parseInt(hex.slice(0, 2), 16); g = parseInt(hex.slice(2, 4), 16); b = parseInt(hex.slice(4, 6), 16);
    }
  }
  if (r == null || !isFinite(r) || !isFinite(g) || !isFinite(b)) return null;
  return 'rgb(' + Math.round(r * 0.72) + ',' + Math.round(g * 0.72) + ',' + Math.round(b * 0.72) + ')';
}
function drawLabels() {
  var cv = document.getElementById('labelCanvas');
  if (!cv) return;
  var wrap = document.getElementById('mapwrap');
  var W = wrap.clientWidth, H = wrap.clientHeight;
  var _ldpr = Math.min(window.devicePixelRatio || 1, 2);
  var _bw = Math.round(W * _ldpr), _bh = Math.round(H * _ldpr);
  if (cv.width !== _bw) cv.width = _bw;
  if (cv.height !== _bh) cv.height = _bh;
  var ctx = cv.getContext('2d');
  ctx.setTransform(_ldpr, 0, 0, _ldpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  /* 1107j 注记聚焦：栅格模块选了小区时，只画匹配到的工参行；
     聚焦时无视注记开关与 14 级阈值，开关关着也显示这一个。 */
  var _gcpFocus = gcpLabelFocus();
  /* 1229f B13：搜索命中行也是注记聚焦——栅格小区模式下名字只跟搜索走，搜到了就要显名 */
  var _hlFocus = (STATE.hlCell && STATE.hlCell.L && STATE.hlCell.L.visible && STATE.hlCell.L.ok &&
                  STATE.hlCell.L.kind === 'site') ? STATE.hlCell : null;
  /* 1107w：有小区级栅格层（能解析出名称列）显示时，工参注记只跟搜索走——
     只画聚焦行，没搜就不画名字；无此类栅格层时注记按 labelOn 原样（浏览模式不变）。
     边界场景名与统计标注不受此规则影响。 */
  var _gridCellMode = false;
  for (var _gmi = 0; _gmi < layers.length; _gmi++) {
    var _GM = layers[_gmi];
    if (_GM && _GM.kind === 'grid' && _GM.visible && _GM.ok && typeof gcpNameCol === 'function' && gcpNameCol(_GM)) { _gridCellMode = true; break; }
  }
  if (!map || (!anyLabelOn() && !_gcpFocus && !_hlFocus)) return;
  var zoom = map.getView().getZoom();
  if (zoom < LABEL_MIN_ZOOM && !_gcpFocus && !_hlFocus) return;   /* 1229f B13：搜索聚焦与联动聚焦同口径绕过注记开关/14 级门 */
  var extent = map.getView().calculateExtent(map.getSize());
  // extent 是墨卡托坐标 [minx, miny, maxx, maxy]
  ctx.font = '11px -apple-system,"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';
  ctx.textBaseline = 'middle';
  var drawn = 0;
  var placed = [];
  /* 注记重叠检测用 64px 网格哈希：原来是每个标签线性扫 placed（最多 3000 条 → O(n²)，
     实测最坏单次重绘 18ms）；按包围盒覆盖的格子入桶，查询只看相交格子 */
  var PG_C = 64, pgrid = {};
  function placedFind(x0, y0, x1, y1) {
    var cx0 = Math.floor(x0 / PG_C), cx1 = Math.floor(x1 / PG_C);
    var cy0 = Math.floor(y0 / PG_C), cy1 = Math.floor(y1 / PG_C);
    for (var cy = cy0; cy <= cy1; cy++) for (var cx = cx0; cx <= cx1; cx++) {
      var arr = pgrid[cx + ',' + cy];
      if (!arr) continue;
      for (var ii = 0; ii < arr.length; ii++) {
        var pb = placed[arr[ii]];
        if (x0 < pb[0] + pb[2] && x1 > pb[0] && y0 < pb[1] + pb[3] && y1 > pb[1]) return pb;
      }
    }
    return null;
  }
  function placedAdd(box) {
    var ix = placed.push(box) - 1;
    var cx0 = Math.floor(box[0] / PG_C), cx1 = Math.floor((box[0] + box[2]) / PG_C);
    var cy0 = Math.floor(box[1] / PG_C), cy1 = Math.floor((box[1] + box[3]) / PG_C);
    for (var cy = cy0; cy <= cy1; cy++) for (var cx = cx0; cx <= cx1; cx++) {
      var kk = cx + ',' + cy, a2 = pgrid[kk];
      if (a2) a2.push(ix); else pgrid[kk] = [ix];
    }
  }
  var res = map.getView().getResolution() || 1; // 米/像素
  /* 1107m：注记锚点 cos(纬度)——与扇区绘制同口径。GL 绘制用视野框中心纬度、
     高亮/拾取用 viewCosLat()（视图中心纬度），两者数值相同（框中心即视图中心）。 */
  var _cosLb = (typeof viewCosLat === 'function') ? viewCosLat() : 0.72;
  for (var li = 0; li < layers.length && drawn < LABEL_MAX; li++) {
    var L = layers[li];
    if (!L.visible || !L.ok) continue;
    /* 边界层地市谓词：注记与多边形绘制同口径，否则别的地市的名字还挂在图上 */
    var _vcSel = (L.kind === 'vector' && L.polygons) ? vecCitySelOf(L) : null;
    /* 场景指标：统计结果直接标在场景中心，颜色按覆盖率分级。
       扫一眼就能看出哪片差，不用导出表格再回头找位置 */
    if (L.kind === 'vector' && STATE.statLabel && L.polygons) {
      ctx.font = '600 12px -apple-system,"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';
      for (var mi = 0; mi < L.polygons.length && drawn < LABEL_MAX; mi++) {
        var mpg = L.polygons[mi];
        if (mpg._pass === false) continue;   /* 被筛选掉的不画统计标注 */
        if (_vcSel && _vcSel.on && !_vcSel.match(mpg.props || {})) continue;   /* 不在所选地市的不画 */
        var mst = mpg._stat;
        if (!mst || mst.cov == null || !isFinite(mst.cov)) continue;
        var mbb = mpg._bbox;
        if (!mbb) continue;
        var mcx = (mbb[0] + mbb[2]) / 2, mcy = (mbb[1] + mbb[3]) / 2;
        /* _bbox 中心是 WGS84 墨卡托：换算到当前底图坐标系再定位，否则高德下标注偏离多边形 200 多米 */
        var _mc = (typeof wgsMercToFrame === 'function') ? wgsMercToFrame(mcx, mcy) : [mcx, mcy];
        mcx = _mc[0]; mcy = _mc[1];
        if (mcx < extent[0] || mcx > extent[2] || mcy < extent[1] || mcy > extent[3]) continue;
        var mpx = map.getPixelFromCoordinate([mcx, mcy]);
        if (!mpx) continue;
        var covV = mst.cov;
        var covTxt = covV.toFixed(1) + '%';
        ctx.textAlign = 'center';
        var mcol = covV >= 95 ? '#0a8f3c' : (covV >= 90 ? '#a8741a' : (covV >= 80 ? '#c2571a' : '#c0392b'));
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255,255,255,.95)';
        ctx.lineJoin = 'round';
        ctx.strokeText(covTxt, mpx[0], mpx[1]);
        ctx.fillStyle = mcol;
        ctx.fillText(covTxt, mpx[0], mpx[1]);
        drawn++;
      }
      ctx.font = '11px -apple-system,"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';
    }
    /* 场景名称：边界层多边形 */
    if (L.kind === 'vector' && L.labelOn && L.polygons) {
      for (var vpi = 0; vpi < L.polygons.length && drawn < LABEL_MAX; vpi++) {
        var vpg = L.polygons[vpi];
        if (vpg._pass === false) continue;   /* 被筛选掉的不画场景名 */
        if (_vcSel && _vcSel.on && !_vcSel.match(vpg.props || {})) continue;   /* 不在所选地市的不画场景名 */
        var vbb = vpg._bbox;
        if (!vbb) continue;
        /* _bbox 是 WGS84：换算到当前底图坐标系，中心与分位点、范围判定、环内判定才与绘制同口径 */
        if (typeof frameBboxOf === 'function') vbb = frameBboxOf(vbb);
        var vcx = (vbb[0] + vbb[2]) / 2, vcy = (vbb[1] + vbb[3]) / 2;
        if (vcx < extent[0] || vcx > extent[2] || vcy < extent[1] || vcy > extent[3]) continue;
        /* 确保中心点在多边形内部（凹多边形 bbox 中心可能在外） */
        vRingsOf(vpg);
        if (!ptInPoly(vcx, vcy, vpg._ringsMerc)) {
          /* 中心在外：试 bbox 的 1/4 分位点 */
          var found = false;
          var cand = [
            [vbb[0] + (vbb[2]-vbb[0])*0.25, vbb[1] + (vbb[3]-vbb[1])*0.25],
            [vbb[0] + (vbb[2]-vbb[0])*0.75, vbb[1] + (vbb[3]-vbb[1])*0.25],
            [vbb[0] + (vbb[2]-vbb[0])*0.25, vbb[1] + (vbb[3]-vbb[1])*0.75],
            [vbb[0] + (vbb[2]-vbb[0])*0.75, vbb[1] + (vbb[3]-vbb[1])*0.75],
            [vbb[0] + (vbb[2]-vbb[0])*0.5, vbb[1] + (vbb[3]-vbb[1])*0.25],
            [vbb[0] + (vbb[2]-vbb[0])*0.5, vbb[1] + (vbb[3]-vbb[1])*0.75]
          ];
          for (var ci = 0; ci < cand.length; ci++) {
            if (ptInPoly(cand[ci][0], cand[ci][1], vpg._ringsMerc)) {
              vcx = cand[ci][0]; vcy = cand[ci][1]; found = true; break;
            }
          }
          if (!found) continue;
        }
        var vprops = vpg.props || {};
        var vnm = getSceneName(vprops, L);
        vnm = String(vnm || '').trim();
        if (!vnm) continue;
        var vpx = map.getPixelFromCoordinate([vcx, vcy]);
        if (!vpx) continue;
        ctx.font = '14px -apple-system,"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 2.5;
        ctx.strokeText(vnm, vpx[0], vpx[1]);
        ctx.fillStyle = L.strokeColor || '#c86bff';   /* 1229a：场景名跟边界边框色（未设时与边框默认色一致） */
        ctx.fillText(vnm, vpx[0], vpx[1]);
        ctx.font = '11px -apple-system,"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';
        drawn++;
      }
      continue;
    }
    if (L.kind !== 'site' || !L.mx || !L.my || !L.nameCol) continue;
    /* 1107j 注记聚焦：本层有聚焦行时只画聚焦行（无视注记开关/分组/地市/筛选）；
       无聚焦行且开关关着整层跳过。图层未勾选仍不画注记（只放开注记开关，不放开显隐）。 */
    var _focusSet = null;
    if (_gcpFocus && L.gcpHlIdx && L.gcpHlIdx.length) {
      _focusSet = {};
      for (var _fi = 0; _fi < L.gcpHlIdx.length; _fi++) _focusSet[L.gcpHlIdx[_fi]] = 1;
    }
    if (_hlFocus && _hlFocus.L === L) {   /* 1229f B13：搜索命中行并入聚焦集合 */
      if (!_focusSet) _focusSet = {};
      _focusSet[_hlFocus.i] = 1;
    }
    /* 1107w 注记开关门：无聚焦行时整层跳过——栅格小区模式下名字只跟搜索走；
       聚焦激活时所有工参层都只画聚焦行，labelOn 一律不兜底（防另一层注记开着漏显全部名字）；
       聚焦清除且非栅格小区模式时，才按本层 labelOn 开关走（浏览模式）。 */
    if (!_focusSet && (_gridCellMode || _gcpFocus || !L.labelOn)) continue;
    /* 图例点选过滤：只画目标分组，其余行跳过（先按本层分组建允许表，行循环里 O(1) 判） */
    var _lbAllow = null;
    if (STATE.siteGroupFilter.size) {
      _lbAllow = new Uint8Array((L.colorGroups || []).length);
      var _anyLb = false;
      for (var _gi2 = 0; _gi2 < (L.colorGroups || []).length; _gi2++) {
        if (STATE.siteGroupFilter.has(L.colorGroups[_gi2].key)) { _lbAllow[_gi2] = 1; _anyLb = true; }
      }
      if (!_focusSet && !_anyLb) continue;   /* 该层没有选中的分组，整层跳过 */
    }
    /* 地市筛选：扇区已被 shader 过滤，注记也要跟着过滤，否则别的城市名字还挂在图上 */
    if (!_focusSet && L.citySel === 'none') continue;
    var _csIdx = (L.citySel && L.citySel !== '*') ? parseInt(L.citySel, 10) : -1;
    var mx = L.mx, my = L.my, n = L.ds.n;
    var nameCol = L.nameCol;
    var azArr = L.azCol ? L.ds.num[L.azCol] : null;
    var stypeArr = L.ds.stype;
    /* 名字优先用加载时预建的 _nameArr（数组直接读），改名称字段后由 buildNameIndex 重建；
       没有时才退回 ds.str 或逐行取值 */
    var _sarr = (L.ds.str && L.ds.str[nameCol]) ? L.ds.str[nameCol] : null;
    /* 频段模式：注记锚点/颜色按每行频段走（与绘制同口径） */
    var _bandKeysL = (siteUseBand(L) && L.bandCol && typeof buildBandInfo === 'function') ? buildBandInfo(L) : null;
    /* 1229a：注记色按行所属 colorGroup 的实际扇区/圆色取（单色/频段/分类/分级/室分全覆盖），
       每层先把各组颜色压暗算好，行循环只查 _grpOf，不逐条重算分组 */
    var _lbGroupColors = (L.colorGroups || []).map(function (g) { return labelDimColor(g && g.color); });
    var _lbFallback = labelDimColor(L.singleColor ||
      (L.rat === '5G' ? 'rgba(52,152,219,0.7)' : 'rgba(231,76,60,0.7)'));
    for (var i = 0; i < n && drawn < LABEL_MAX; i++) {
      if (_focusSet && !_focusSet[i]) continue;
      if (!_focusSet && _csIdx >= 0 && L.cityIdx && L.cityIdx[i] !== _csIdx) continue;
      if (!_focusSet && L.rowPass && !L.rowPass[i]) continue;   /* 被筛选掉的行不画注记 */
      if (!_focusSet && _lbAllow && L._grpOf && !_lbAllow[L._grpOf[i]]) continue;
      var x = mx[i], y = my[i];
      if (x < extent[0] || x > extent[2] || y < extent[1] || y > extent[3]) continue;
      var nm = L._nameArr ? L._nameArr[i] : (_sarr ? _sarr[i] : L.ds.value(i, nameCol));
      if (!nm) continue;
      nm = String(nm);
      // 贴边：锚点 = 该行实际绘制半径 + 小间隙（宏站 6 米 / 室分 5 米），文字紧贴扇区边缘；
      // 频段模式按频段半径（700M 120 / A 频段 40 等），不再用制式固定距离——旧值会压扇面或飘远
      // 1107m：_dist 是地面米，mx/my 是墨卡托米，必须除 cos(纬度) 再加，否则 1107b #1
      // 把扇区改成真实地面米后注记落在扇面里（43.8° 时 4G 字在 62 米处、扇区边在 80 米处）
      var _sv = stypeArr ? stypeArr[i] : '';
      var _isIndoor = typeof _sv === 'string' && /室分|室内/.test(_sv);
      var _is5gLb = (L.rat === '5G');
      var _bkeyL = _bandKeysL ? _bandKeysL[i] : null;
      var _bstL = _bkeyL ? BAND_STYLE[_bkeyL] : null;
      /* 注记锚点必须和扇区同口径：用户在图层面板调过半径就优先用覆写值 */
      var _ovL = (_bkeyL && L.bandOverride && L.bandOverride[_bkeyL]) ? L.bandOverride[_bkeyL] : null;
      var _rM = _isIndoor ? (_is5gLb ? 15 : 20)
        : ((_ovL && isFinite(_ovL.r)) ? _ovL.r : (_bstL ? _bstL.r : sectorShapeOf(L).r));
      var _dist = _rM + (_isIndoor ? 5 : 6);
      var az = azArr ? azArr[i] : 0;
      var rad = (az || 0) * Math.PI / 180;
      var _distMc = _dist / _cosLb;   /* 1107m：地面米→墨卡托米，与扇区绘制同口径 */
      var lx = x + Math.sin(rad) * _distMc;
      var ly = y + Math.cos(rad) * _distMc;
      var px = map.getPixelFromCoordinate([lx, ly]);
      if (!px) continue;
      // 按方位角决定对齐：东向左对齐（向右延伸），西向右对齐（向左延伸），南北居中
      var sinAz = Math.sin(rad);
      var align = 'center';
      if (sinAz > 0.35) align = 'left';
      else if (sinAz < -0.35) align = 'right';
      ctx.textAlign = align;
      var tw0 = ctx.measureText(nm).width;
      var bx0 = align === 'left' ? px[0] : (align === 'right' ? px[0] - tw0 : px[0] - tw0 / 2);
      var by0 = px[1] - 8;
      var _hitPb = placedFind(bx0, by0, bx0 + tw0, by0 + 16);
      var overlap = !!_hitPb;
      // 不同制式（4G/5G）同位置则错开而非跳过
      var overlapDiffRat = !!(overlap && _hitPb[4] && _hitPb[4] !== L.rat);
      var fpx = px[0], fpy = px[1], falign = align;
      if (overlap && !overlapDiffRat) continue; // 同制式重叠跳过
      if (overlapDiffRat) fpy += 18; // 不同制式下移 18px 错开
      var tw2 = ctx.measureText(nm).width;
      // 错开后重新计算包围盒并记进网格
      var _nbx = falign === 'left' ? fpx : (falign === 'right' ? fpx - tw2 : fpx - tw2 / 2);
      placedAdd([_nbx, fpy - 8, tw2, 16, L.rat]);
      ctx.textAlign = falign;
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = 'rgba(255,255,255,.95)';
      ctx.lineJoin = 'round';
      ctx.strokeText(nm, fpx, fpy);
      /* 1229a：跟该行扇区/圆的实际颜色（colorGroups 已含单色自定义/频段覆写/
         按字段分类/分级/室分圆色）；被筛选掉的行不在任何分组（_grpOf 默认为 0），
         二分核对成员身份后才用组色，聚焦行被筛掉时回退频段色/单色/制式色 */
      var _fillL = null;
      var _gIdxL = (L._grpOf && L.colorGroups) ? L._grpOf[i] : -1;
      var _grpL = (_gIdxL >= 0 && L.colorGroups) ? L.colorGroups[_gIdxL] : null;
      if (_grpL && _grpL.idx) {
        var _lo = 0, _hi = _grpL.idx.length - 1, _inGrp = false;
        while (_lo <= _hi) {
          var _mid = (_lo + _hi) >> 1;
          if (_grpL.idx[_mid] === i) { _inGrp = true; break; }
          if (_grpL.idx[_mid] < i) _lo = _mid + 1; else _hi = _mid - 1;
        }
        if (_inGrp) _fillL = _lbGroupColors[_gIdxL];
      }
      if (!_fillL) {
        var _colL = (_ovL && _ovL.c) ? _ovL.c : (_bstL ? _bstL.c : null);
        _fillL = (_colL && labelDimColor('rgb(' + _colL + ')')) || _lbFallback ||
          (L.rat === '5G' ? '#2471a3' : '#b03a2e');
      }
      ctx.fillStyle = _fillL;
      ctx.fillText(nm, fpx, fpy);
      drawn++;
    }
  }
}
var _labelTimer = null;
function scheduleLabels() {
  if (_labelTimer) clearTimeout(_labelTimer);
  _labelTimer = setTimeout(drawLabels, 200);
}
/* 多边形的墨卡托环：按当前坐标系缓存，切底图（纠偏状态变）后自动重建。
   原来各处内联写 lonToMercX/latToMercY，纠偏接上后必须统一走这里。 */
function vRingsOf(pg) {
  if (pg._ringsMerc && pg._ringsMode === STATE.crsMode) return pg._ringsMerc;
  var fix = (STATE.crsMode === 1);
  /* 畸形几何防御：个别多边形 rings 缺失/结构不对时，一个坏数据不能炸掉
     整个拾取/标注流程（否则点击无反应、标注全消失） */
  var rings = pg.rings;
  if (!Array.isArray(rings)) { pg._ringsMerc = []; pg._ringsMode = STATE.crsMode; return pg._ringsMerc; }
  try {
    pg._ringsMerc = rings.map(function (ring) {
      if (!Array.isArray(ring)) return [];
      return ring.map(function (pt) {
        if (!pt || pt.length < 2) return [NaN, NaN];
        var x = pt[0], y = pt[1];
        if (fix) { var p = wgs84ToGcj02(x, y); x = p[0]; y = p[1]; }
        return [lonToMercX(x), latToMercY(y)];
      }).filter(function (p2) { return isFinite(p2[0]) && isFinite(p2[1]); });
    }).filter(function (r2) { return Array.isArray(r2) && r2.length >= 3; });
  } catch (e) {
    pg._ringsMerc = [];
  }
  pg._ringsMode = STATE.crsMode;
  return pg._ringsMerc;
}

/* 地图平移/缩放与注记的联动：移动开始清空（否则标签钉在屏幕上、和扇区错位），
   停下后重绘。独立成函数——原来写在注记下拉的初始化里，
   顶部下拉删掉后整段被跳过，标签就不跟手了。 */
function bindLabelMapEvents() {
  if (!map || map._labelEv) return;
  map._labelEv = true;
  map.on('moveend', scheduleLabels);
  map.on('movestart', function () {
    /* 1107w：聚焦名字在平移时也要清屏跟手，无 labelOn 且无聚焦时才跳过 */
    if (!anyLabelOn() && !(typeof gcpLabelFocus === 'function' && gcpLabelFocus())) return;
    var cv = document.getElementById('labelCanvas');
    if (cv) cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
    if (_labelTimer) clearTimeout(_labelTimer);
  });
}
/* 注记下拉已随顶部控件移除：开关并入图层属性「名称」页。 */

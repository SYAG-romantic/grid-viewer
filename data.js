/* ==========================================================================
   图层查看
   依赖：OpenLayers 10（底图/交互）、SheetJS（可选，读 xlsx）
   设计：所有要素用自绘 Canvas 叠加层渲染，支持百万级点
   ========================================================================== */
'use strict';
var global = (typeof window !== 'undefined') ? window : globalThis; /* 全局垫片（原 IIFE 参数） */

/* ============================ 1. 常量 ============================ */

var BANDS = [
  { max: -110,     rgb: [255, 0, 0],    label: '(-150 到 -110]' },
  { max: -100,     rgb: [247, 165, 24], label: '(-110 到 -100]' },
  { max: -90,      rgb: [237, 240, 56], label: '(-100 到 -90]' },
  { max: -80,      rgb: [79, 243, 128], label: '(-90 到 -80]' },
  { max: -40,      rgb: [12, 172, 15],  label: '(-80 到 -40]' },
  { max: Infinity, rgb: [0, 42, 255],   label: '(-40 到 0]' }
];
var BAND_FILL = BANDS.map(function (b) { return 'rgb(' + b.rgb.join(',') + ')'; });

/* SINR 七档 / MR 覆盖率五档：档位与配色来自用户提供的图例截图（2026-10-15）。
   SINR 单位 dB、右闭区间，超出 (-50,50] 的值按最近端档归并；
   覆盖率单位 %、左闭右开区间，100 归最后一档（计算值 >100 时同样归末档） */
var SINR_BANDS = [
  { rgb: [255, 0, 0],    label: '(-50,-3]' },
  { rgb: [255, 165, 0],  label: '(-3,0]' },
  { rgb: [255, 255, 0],  label: '(0,3]' },
  { rgb: [0, 255, 255],  label: '(3,6]' },
  { rgb: [0, 0, 255],    label: '(6,9]' },
  { rgb: [0, 255, 0],    label: '(9,15]' },
  { rgb: [0, 128, 0],    label: '(15,50]' }
];
var COV_BANDS = [
  { rgb: [255, 0, 0],   label: '[0,70)' },
  { rgb: [255, 165, 0], label: '[70,80)' },
  { rgb: [255, 255, 0], label: '[80,90)' },
  { rgb: [0, 255, 0],   label: '[90,95)' },
  { rgb: [0, 128, 0],   label: '[95,100]' }
];
var SINR_FILL = SINR_BANDS.map(function (b) { return 'rgb(' + b.rgb.join(',') + ')'; });
var COV_FILL = COV_BANDS.map(function (b) { return 'rgb(' + b.rgb.join(',') + ')'; });
/* 栅格着色模式：rsrp（默认）/ sinr / cov（MR 覆盖率） */
var GRID_MODES = {
  rsrp: { bands: BANDS, fill: BAND_FILL },
  sinr: { bands: SINR_BANDS, fill: SINR_FILL },
  cov: { bands: COV_BANDS, fill: COV_FILL }
};
/* 栅格绘制不透明度：0.9 = 轻微透明（用户参考截图定的效果）——
   颜色基本与图例一致，只隐约透出底图。曾试过 1.0（完全实心）和 0.7（太透、色差明显） */
var GRID_ALPHA = 0.9;

var SITE_PALETTE = [
  [56, 132, 255], [255, 138, 0], [0, 200, 150], [220, 70, 160],
  [250, 210, 60], [140, 110, 255], [0, 190, 220], [255, 90, 90],
  [130, 200, 60], [180, 180, 190], [90, 220, 255], [240, 130, 220]
];
/* 点数超过此数的图层做缩放到范围时跳过动画（动画本身已用快速圆点，不卡；跳过纯为更快定位） */
var SITE_FAST_LIMIT = 60000;
/* 静止时画全扇区的上限：超过此数只画圆点。这个密度下扇区互相重叠成一坨，
   圆点反而更清楚，且能避开巨型 path fill 导致的数秒卡顿 */
var SITE_SECTOR_LIMIT = 8000;

var R_EARTH = 6378137;
var DEG = Math.PI / 180;

/* 字段别名表（小写比对） */
var ALIAS = {
  lon:   ['jingdu', 'lon', 'lng', 'longi', 'longitude', '经度', 'x', 'jd', '经度(x)', '经度x',
          '经纬'],   /* 「经纬」是某批工参的经度列名笔误 */
  lat:   ['weidu', 'lat', 'lati', 'latitude', '纬度', 'y', 'wd', '纬度(y)', '纬度y'],
  az:    ['azimuth', '方位角', '方向角', 'az', '天线方位角', '方位角(度)', 'angle'],
  name:  ['小区名', '小区名称', 'cellname', 'cell_name', '小区', '扇区', 'cell',
          'cellid', 'name', 'cgi', 'eci', 'ecgi'],
  band:  ['频段', 'band', '频点', '工作频段', '中心频率', '频率', 'freq', '频段信息'],
  tilt:  ['下倾角', 'downtilt', '电下倾', '机械下倾', '倾角', 'tilt'],
  hgt:   ['挂高', '天线挂高', 'height', '天线高度', 'altitude'],
  stype: ['基站类型', '站型'],   /* 宏站 / 室分 / 室外微站 等 */
  rsrp:  ['rsrpmean', 'rsrp', 'rsrp均值', '平均rsrp', 'rsrp(dbm)'],
  sinr:  ['sinrmean', 'sinr', 'sinr均值', '平均sinr', 'sinr(db)'],
  cnt:   ['mrcnt', '采样数', '采样点数', '样本数', 'count'],
  cnt105: ['mrcnt_105', 'mrcnt105', 'rsrp≥-105采样数', 'rsrp>=-105采样数'],
  cnt110: ['mrcnt_110', 'mrcnt110', 'rsrp≥-110采样数', 'rsrp>=-110采样数']
};

/* ============================ 2. 坐标转换 ============================ */

var GCJ_A = 6378245.0, GCJ_EE = 0.00669342162296594323;

function outOfChina(lon, lat) {
  return !(lon > 73.66 && lon < 135.05 && lat > 3.86 && lat < 53.55);
}
function gcjTLat(x, y) {
  var r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  r += (20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2 / 3;
  r += (20 * Math.sin(y * Math.PI) + 40 * Math.sin(y / 3 * Math.PI)) * 2 / 3;
  r += (160 * Math.sin(y / 12 * Math.PI) + 320 * Math.sin(y * Math.PI / 30)) * 2 / 3;
  return r;
}
function gcjTLon(x, y) {
  var r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  r += (20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2 / 3;
  r += (20 * Math.sin(x * Math.PI) + 40 * Math.sin(x / 3 * Math.PI)) * 2 / 3;
  r += (150 * Math.sin(x / 12 * Math.PI) + 300 * Math.sin(x / 30 * Math.PI)) * 2 / 3;
  return r;
}
function wgs84ToGcj02(lon, lat) {
  if (outOfChina(lon, lat)) return [lon, lat];
  var dLat = gcjTLat(lon - 105, lat - 35);
  var dLon = gcjTLon(lon - 105, lat - 35);
  var radLat = lat * DEG;
  var magic = Math.sin(radLat);
  magic = 1 - GCJ_EE * magic * magic;
  var sq = Math.sqrt(magic);
  dLat = (dLat * 180) / ((GCJ_A * (1 - GCJ_EE)) / (magic * sq) * Math.PI);
  dLon = (dLon * 180) / (GCJ_A / sq * Math.cos(radLat) * Math.PI);
  return [lon + dLon, lat + dLat];
}
function gcj02ToWgs84(lon, lat) {
  if (outOfChina(lon, lat)) return [lon, lat];
  var wLon = lon, wLat = lat;
  for (var i = 0; i < 3; i++) {
    var g = wgs84ToGcj02(wLon, wLat);
    wLon += lon - g[0];
    wLat += lat - g[1];
  }
  return [wLon, wLat];
}
function lonToMercX(lon) { return lon * R_EARTH * DEG; }
function latToMercY(lat) {
  var s = Math.sin(lat * DEG);
  if (s > 0.999999) s = 0.999999;
  if (s < -0.999999) s = -0.999999;
  return R_EARTH * 0.5 * Math.log((1 + s) / (1 - s));
}
function mercXToLon(x) { return x / (R_EARTH * DEG); }
function mercYToLat(y) { return (2 * Math.atan(Math.exp(y / R_EARTH)) - Math.PI / 2) / DEG; }

/* ============================ 3. 快速数值扫描 ============================ */

function scanFloat(s, i0, end) {
  var i = i0, c, neg = false;
  if (i < end) {
    c = s.charCodeAt(i);
    if (c === 45) { neg = true; i++; } else if (c === 43) { i++; }
  }
  var v = 0, digits = 0;
  while (i < end) {
    c = s.charCodeAt(i) - 48;
    if (c < 0 || c > 9) break;
    v = v * 10 + c; i++; digits++;
  }
  if (i < end && s.charCodeAt(i) === 46) {
    i++;
    var f = 0, d = 1;
    while (i < end) {
      c = s.charCodeAt(i) - 48;
      if (c < 0 || c > 9) break;
      f = f * 10 + c; d *= 10; i++; digits++;
    }
    v += f / d;
  }
  if (i < end) {
    c = s.charCodeAt(i);
    if (c === 101 || c === 69) {
      var pe = parseFloat(s.slice(i0, end));
      return isNaN(pe) ? NaN : pe;
    }
  }
  if (digits === 0) {
    var t = s.slice(i0, end).replace(/[\s\r]+$/, '');
    if (t === '') return NaN;
    var pt = parseFloat(t);
    return isNaN(pt) ? NaN : pt;
  }
  return neg ? -v : v;
}

function splitRow(s, delim) {
  var d = delim || ',';
  var out = [], cur = '', i = 0, len = s.length, inQ = false;
  while (i < len) {
    var c = s.charAt(i);
    if (inQ) {
      if (c === '"') {
        if (s.charAt(i + 1) === '"') { cur += '"'; i += 2; continue; }
        inQ = false; i++; continue;
      }
      cur += c; i++;
    } else {
      if (c === '"') { inQ = true; i++; continue; }
      if (c === d) { out.push(cur); cur = ''; i++; continue; }
      cur += c; i++;
    }
  }
  out.push(cur);
  return out;
}

function detectDelim(line) {
  var best = ',', bestN = -1, cands = [',', '\t', ';'];
  for (var i = 0; i < cands.length; i++) {
    var n = line.split(cands[i]).length - 1;
    if (n > bestN) { bestN = n; best = cands[i]; }
  }
  if (bestN <= 0) return null;
  return best;
}

/* ============================ 4. 分块文本存储 ============================ */

function ChunkStore() { this.parts = []; this.bases = []; this.total = 0; }
ChunkStore.prototype.push = function (s) {
  this.bases.push(this.total); this.parts.push(s); this.total += s.length;
};
ChunkStore.prototype.at = function (pos) {
  var lo = 0, hi = this.bases.length - 1;
  while (lo < hi) {
    var mid = (lo + hi + 1) >> 1;
    if (this.bases[mid] <= pos) lo = mid; else hi = mid - 1;
  }
  return lo;
};
ChunkStore.prototype.range = function (a, b) {
  if (b <= a || a >= this.total) return '';
  if (b > this.total) b = this.total;
  var i = this.at(a), j = this.at(b - 1);
  if (i === j) return this.parts[i].slice(a - this.bases[i], b - this.bases[i]);
  var out = this.parts[i].slice(a - this.bases[i]);
  for (var k = i + 1; k < j; k++) out += this.parts[k];
  out += this.parts[j].slice(0, b - this.bases[j]);
  return out;
};

/* ============================ 5. 数据表 ============================ */

function Dataset(name) {
  this.name = name;
  this.columns = [];
  this.rows = [];
  this.n = 0;
  this.num = {};          // 列名 -> Float64Array
  this.numeric = [];      // bool
  this.lineOff = null;    // Uint32Array(n+1)
  this.store = null;
  this.delim = ',';
  this.cities = [];
  this.cityIdx = null;    // Int16Array
  this.extra = {};        // xlsx 单元格原文
}
Dataset.prototype.lineText = function (i) {
  var a = this.lineOff[i], b = this.lineOff[i + 1];
  /* 行尾换行连同行与行之间被跳过的空白行一起去掉（lineOff 记的是保留下来的行的起点） */
  return this.store.range(a, b).replace(/(?:[\r\n]+[ \t\r\f\v,;]*)+$/, '');
};
Dataset.prototype.cells = function (i) {
  if (this.extra && this.extra[i]) return this.extra[i];
  if (this.aoa) {
    /* xlsx：原始行按需转字符串（数值保持数值存储，不再为全表预建字符串副本）；
       读过的行进小缓存，上限 4096 行——弹窗等零星读受益，全表扫描不会把缓存撑成第二份全量副本 */
    var r = this.aoa[i] || [];
    var out = new Array(r.length);
    for (var c = 0; c < r.length; c++) out[c] = (r[c] === null || r[c] === undefined) ? '' : String(r[c]);
    if (!this.extra) this.extra = {};
    if ((this._extraN || 0) < 4096) { this.extra[i] = out; this._extraN = (this._extraN || 0) + 1; }
    return out;
  }
  return splitRow(this.lineText(i), this.delim);
};
Dataset.prototype.value = function (i, col) {
  var arr = this.num[col];
  if (arr) return arr[i];
  var c = this.columns.indexOf(col);
  var cells = this.cells(i);
  return c >= 0 && c < cells.length ? cells[c] : '';
};

/* 快速提取某一文本列整列（带缓存）。
   比逐行 value() 快约一个量级：只做 c+1 次 indexOf 扫描定位字段边界，
   不为每行构造全部 31 个字符串。工参的「频段」等文本列分色时用它，
   避免 15 万行逐行 splitRow 卡死 */
Dataset.prototype.columnText = function (col) {
  var c = this.columns.indexOf(col);
  if (c < 0) return null;
  if (!this._colCache) this._colCache = {};
  if (this._colCache[col]) return this._colCache[col];
  var out = new Array(this.n);
  /* 无原始文本存储（如 xlsx 导入）：逐行 value() 兜底，不能直接读 this.store（为 null 会抛错） */
  if (!this.store || !this.lineOff) {
    for (var vi = 0; vi < this.n; vi++) out[vi] = String(this.value(vi, col) || '');
    this._colCache[col] = out;
    return out;
  }
  var delim = this.delim, len, p, fi, k, start, end, s;
  for (var i = 0; i < this.n; i++) {
    s = this.store.range(this.lineOff[i], this.lineOff[i + 1]);
    /* 含引号的行必须走 splitRow：与 cells()/value() 同口径。引号内的逗号、"" 转义不能按
       indexOf 切，否则该列及之后所有列整体错位（"备注,带逗号" 会把备注读成纬度列） */
    if (s.indexOf('"') >= 0) {
      var _cs = splitRow(s.replace(/(?:[\r\n]+[ \t\r\f\v,;]*)+$/, ''), delim);
      out[i] = c < _cs.length ? String(_cs[c] == null ? '' : _cs[c]).trim() : '';
      continue;
    }
    len = s.length;
    p = 0;
    for (fi = 0; fi < c; fi++) {
      k = s.indexOf(delim, p);
      if (k < 0) { p = len; break; }
      p = k + 1;
    }
    start = p;
    end = s.indexOf(delim, p);
    if (end < 0) end = len;
    out[i] = s.slice(start, end).replace(/(?:[\r\n]+[ \t\r\f\v,;]*)+$/, '').trim();
  }
  this._colCache[col] = out;
  return out;
};

/* ---- 建表：CSV/TXT 分块流式解析 ---- */
async function parseDelimited(src, name, onProgress) {
  var CHUNK = 4 << 20;
  var ds = new Dataset(name);

  /* --- 阶段 A：表头 + 样本，判断编码 / 分隔符 / 列类型 --- */
  var headLen = Math.min(src.size, 512 * 1024);
  var headBuf = await src.read(0, headLen);
  /* read() 可能返回 ArrayBuffer（浏览器 file.slice().arrayBuffer()）或 Buffer，
     统一转成 Uint8Array 才能按下标取字节 */
  var headU8 = (headBuf instanceof Uint8Array) ? headBuf : new Uint8Array(headBuf);
  /* 探测前先把末尾可能被 512KB 截断的多字节字符剔掉：
     否则截断产生的 U+FFFD 会被误判成"不是 UTF-8"，整个文件按 GBK 解码导致全表乱码 */
  var probeLen = headU8.length;
  while (probeLen > 0 && (headU8[probeLen - 1] & 0xC0) === 0x80) probeLen--;  /* 回退过连续字节 */
  if (probeLen > 0 && (headU8[probeLen - 1] & 0xC0) === 0xC0) probeLen--;     /* 回退过前导字节 */
  var probe = new TextDecoder('utf-8').decode(headU8.subarray(0, probeLen));
  var dec;
  if (probe.indexOf('\uFFFD') >= 0) {
    try { dec = new TextDecoder('gbk'); } catch (e) { dec = new TextDecoder('utf-8'); }
  } else {
    dec = new TextDecoder('utf-8');
  }
  var headText = dec.decode(headU8).replace(/^\uFEFF/, '');
  var nl = headText.indexOf('\n');
  if (nl < 0) nl = headText.length;
  var headerLine = headText.slice(0, nl).replace(/\r$/, '');
  var delim = detectDelim(headerLine);
  if (delim === null) delim = ',';
  ds.delim = delim;
  /* 表头里的空列名（连续逗号、行尾多逗号、Excel 导出留白列）给个占位名，
     否则下拉/表头里会出现一行空白，看不出那是哪一列 */
  var columns = dedupeColumns(splitRow(headerLine, delim).map(function (s, ci) {
    var v = s.trim().replace(/^"|"$/g, '');
    return v || ('未命名列' + (ci + 1));
  }));
  var nCols = columns.length;
  ds.columns = columns;

  /* 站型列（宏站/室分）是文本列，不进数值数组。
     为免后续 buildSiteColors 对每行重切 CSV（O(n·行宽) 卡死 15 万行工参），
     这里在解析阶段直接把它存成字符串数组，之后 O(1) 读 */
  var stypeName = pickColumn(columns, ALIAS.stype);
  ds.stypeIdx = stypeName ? columns.indexOf(stypeName) : -1;
  ds.stype = ds.stypeIdx >= 0 ? [] : null;

  var sampleLines = headText.slice(nl + 1).split('\n').slice(0, 300)
    .filter(function (l) { return l.replace(/\r$/, '').length > 0; });

  var numeric = new Array(nCols);
  for (var c = 0; c < nCols; c++) {
    var ok = 0, tot = 0;
    for (var r = 0; r < sampleLines.length; r++) {
      var f = splitRow(sampleLines[r].replace(/\r$/, ''), delim);
      if (c >= f.length) continue;
      var g = f[c].trim();
      if (g === '') continue;   /* 空值不进分母：与 parseXlsx 同口径（否则半数列空就被判成文本列） */
      tot++;
      if (isFinite(Number(g))) ok++;
    }
    numeric[c] = tot > 0 && ok / tot >= 0.6;
  }
  ds.numeric = numeric;

  /* --- 阶段 B：全量流式解析 --- */
  var grow = numeric.map(function (isN) {
    return isN ? { buf: new Float64Array(1024), len: 0 } : null;
  });
  var lineOffGrow = { buf: new Uint32Array(1025), len: 0 };

  var store = new ChunkStore();
  ds.store = store;
  var rowCount = 0;
  var headerDone = false;
  var lineStartGlobal = 0;
  var _inQ = false;     /* 当前在引号字段内：引号内换行不作行结束 */
  var _fldStart = true; /* 当前在字段起始位置：只有字段开头的 " 才是进入引号字段（未转义的裸引号忽略，与 splitRow 同口径） */
  var _pendQ = false;   /* 引号恰好落在分块末尾：等下一块第一个字符判断是 "" 转义还是结束引号 */
  var delimCharCode = delim.charCodeAt(0);
  var avgLine = Math.max(24, headerLine.length + 16);
  var totalChars = 0;
  var safeCap = 0;

  /* 保证 lineOff 与数值数组都能容纳 len+extra 行；上层按块批量预留在前，此处通常只是一次比较 */
  function ensureCap(extra) {
    var need = lineOffGrow.len + extra;
    if (need <= safeCap) return;
    var cap = safeCap;
    while (cap < need) cap = cap < 1024 ? 1024 : cap * 2;
    var nb = new Uint32Array(cap + 1);
    nb.set(lineOffGrow.buf.subarray(0, lineOffGrow.len));
    lineOffGrow.buf = nb;
    for (var i = 0; i < nCols; i++) {
      var g = grow[i];
      if (!g) continue;
      var nb2 = new Float64Array(cap);
      nb2.set(g.buf.subarray(0, lineOffGrow.len));
      g.buf = nb2;
    }
    safeCap = cap;
  }

  function emit(s, a, b, hasQ) {
    var rowLen = b - a;
    if (!headerDone) { headerDone = true; lineStartGlobal += rowLen; return; }
    /* 整行空白（中间空行）跳过：与 parseXlsx 去空行同口径，否则空行会变成一条全空数据行，
       混进栅格点数/筛选统计里。只跳纯空白行；被跳过的行文本由 lineText/columnText 在行尾一并剥掉 */
    var _blank = true;
    for (var _bq = a; _bq < b; _bq++) { var _bc = s.charCodeAt(_bq); if (_bc > 32 && _bc !== delimCharCode) { _blank = false; break; } }
    if (_blank) { lineStartGlobal += rowLen; return; }
    ensureCap(1);
    lineOffGrow.buf[lineOffGrow.len++] = lineStartGlobal;
    var n = rowCount;
    var i = a, fi = 0, g;
    var sIdx = ds.stypeIdx;
    while (fi < nCols) {
      if (i > b) {
        for (; fi < nCols; fi++) { g = grow[fi]; if (g) g.buf[n] = NaN; else if (fi === sIdx) ds.stype[n] = ''; }
        break;
      }
      if (!hasQ || s.charCodeAt(i) !== 34) {
        var k = s.indexOf(delim, i);
        if (k === -1 || k > b) k = b;
        g = grow[fi];
        if (g) g.buf[n] = scanFloat(s, i, k);
        else if (fi === sIdx) ds.stype[n] = s.slice(i, k).trim();
        i = k + 1;
      } else {
        var j = i + 1;
        while (j < b) {
          if (s.charCodeAt(j) === 34) {
            if (s.charCodeAt(j + 1) === 34) { j += 2; continue; }
            break;
          }
          j++;
        }
        g = grow[fi];
        if (g) {
          var raw = s.slice(i + 1, j).replace(/\s+$/, '');
          g.buf[n] = raw === '' ? NaN : Number(raw);
        } else if (fi === sIdx) ds.stype[n] = s.slice(i + 1, j).trim();
        j++;
        if (s.charCodeAt(j) === delimCharCode) j++;
        i = j;
      }
      fi++;
    }
    rowCount++;
    lineStartGlobal += rowLen;
  }

  var offset = 0;
  while (offset < src.size) {
    var end = Math.min(offset + CHUNK, src.size);
    var ab = await src.read(offset, end);
    var s = dec.decode(ab, { stream: end < src.size });
    var gb = store.total;
    store.push(s);
    totalChars += s.length;
    ensureCap(Math.ceil(s.length / avgLine) + 8);

    var hasQ = s.indexOf('"') !== -1;
    var localStart = 0, k2;
    function nextNl(from) {
      var p = from;
      if (_pendQ) {
        _pendQ = false;
        if (p >= s.length) return -1;
        if (s.charCodeAt(p) === 34) { _inQ = true; p++; }   /* 跨块的 "" 转义：仍在引号内 */
        else { _inQ = false; }                              /* 上一个引号是结束引号，p 处字符未消费 */
      }
      for (; p < s.length; p++) {
        var ch = s.charCodeAt(p);
        if (_inQ) {
          if (ch === 34) {
            if (p + 1 < s.length) {
              if (s.charCodeAt(p + 1) === 34) { p++; continue; }   /* "" 转义 */
              _inQ = false;
            } else { _pendQ = true; }                               /* 分块末尾：下块开头再判 */
          }
          continue;
        }
        if (ch === 34 && _fldStart) { _inQ = true; _fldStart = false; continue; }
        if (ch === 10) { _fldStart = true; return p; }
        _fldStart = (ch === delimCharCode);
      }
      return -1;
    }
    while ((k2 = nextNl(localStart)) !== -1) {
      if (lineStartGlobal >= gb) {
        emit(s, localStart, k2, hasQ);
      } else {
        var tx = store.range(lineStartGlobal, gb + k2);
        emit(tx, 0, tx.length, tx.indexOf('"') !== -1);
      }
      lineStartGlobal = gb + k2 + 1;
      localStart = k2 + 1;
    }
    avgLine = Math.max(16, Math.round(totalChars / Math.max(1, rowCount + 1)));
    offset = end;
    if (onProgress) onProgress(end / src.size, rowCount);
  }
  if (lineStartGlobal < store.total) {
    var tail = store.range(lineStartGlobal, store.total);
    if (tail.replace(/[\r\n\s]+/g, '') !== '') {
      emit(tail, 0, tail.length, tail.indexOf('"') !== -1);
    }
  }
  ensureCap(1);
  lineOffGrow.buf[lineOffGrow.len++] = lineStartGlobal;

  ds.n = rowCount;
  ds.lineOff = lineOffGrow.buf.subarray(0, rowCount + 1);
  for (var ci = 0; ci < nCols; ci++) {
    if (grow[ci]) ds.num[columns[ci]] = grow[ci].buf.subarray(0, rowCount);
  }
  return ds;
}

/* ---- 建表：xlsx ---- */
function parseXlsx(file, name) {
  return new Promise(function (resolve, reject) {
    if (typeof XLSX === 'undefined') {
      reject(new Error('SheetJS 未加载成功，无法读取 xlsx。请改用 CSV 导出。'));
      return;
    }
    var fr = new FileReader();
    fr.onerror = function () { reject(new Error('文件读取失败')); };
    fr.onload = function () {
      try {
        var wb = XLSX.read(new Uint8Array(fr.result), { type: 'array' });
        var ws = wb.Sheets[wb.SheetNames[0]];
        var aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
        if (!aoa.length) { reject(new Error('工作表为空')); return; }
        var columns = dedupeColumns(aoa[0].map(function (v, ci) {
          /* v 可能是 null（空单元格）：直接 String(null) 会得到字面量 "null" 当列名 */
          var s = (v == null) ? '' : String(v).trim();
          return s || ('未命名列' + (ci + 1));
        }));
        var nCols = columns.length;
        var data = aoa.slice(1).filter(function (r) {
          return r.some(function (v) { return v !== '' && v !== null && v !== undefined; });
        });
        var ds = new Dataset(name);
        ds.columns = columns;
        ds.n = data.length;
        var numeric = new Array(nCols);
        var grow = new Array(nCols);
        for (var c = 0; c < nCols; c++) {
          var ok = 0, tot = 0;
          for (var r = 0; r < Math.min(data.length, 300); r++) {
            var v = data[r][c];
            if (v === '' || v === null || v === undefined) continue;
            tot++;
            if (isFinite(Number(v))) ok++;
          }
          var isN = tot > 0 && ok / tot >= 0.6;
          numeric[c] = isN;
          grow[c] = isN ? new Float64Array(ds.n) : null;
        }
        for (var r2 = 0; r2 < ds.n; r2++) {
          for (var c2 = 0; c2 < nCols; c2++) {
            if (grow[c2]) {
              var v2 = data[r2][c2];
              grow[c2][r2] = (v2 === '' || v2 === null || v2 === undefined) ? NaN : Number(v2);
            }
          }
        }
        ds.numeric = numeric;
        for (var c3 = 0; c3 < nCols; c3++) {
          if (grow[c3]) ds.num[columns[c3]] = grow[c3];
        }
        /* 只保留解析原始行（数值是数值、文本是原字符串引用）作为唯一数据源：
           旧做法再把每格复制成字符串存一份 ds.extra，19 万行×31 列约 600 万个
           字符串、几百 MB。cells() 现在按需转换（见 Dataset.prototype.cells） */
        ds.aoa = data;
        /* 站型列（与 parseDelimited 一致）：室分识别依赖它 */
        var stypeNameX = pickColumn(columns, ALIAS.stype);
        var stypeIdxX = stypeNameX ? columns.indexOf(stypeNameX) : -1;
        ds.stypeIdx = stypeIdxX;
        ds.stype = null;
        if (stypeIdxX >= 0) {
          ds.stype = new Array(ds.n);
          for (var r4 = 0; r4 < ds.n; r4++) {
            var sv = data[r4][stypeIdxX];
            ds.stype[r4] = (sv === null || sv === undefined) ? '' : String(sv).trim();
          }
        }
        resolve(ds);
      } catch (e) { reject(e); }
    };
    fr.readAsArrayBuffer(file);
  });
}

/* ---- 类型判别 / 字段识别 ---- */
/* 小区名列挑选：列名打分 + 内容验证（用户口径：按列名和小区名称模糊识别）。
   只在"列名像名字"的候选里选，再用内容否决掉值全是数字或 CGI 形态的列——
   避免同名数字列（如值全是 4.85 的列）或 CGI 列冒充小区名 */
function pickNameColumn(ds) {
  var best = null, bestScore = -1;
  for (var c = 0; c < ds.columns.length; c++) {
    var col = ds.columns[c], low = String(col).trim().toLowerCase();
    var score = 0;
    if (low === '小区名' || low === '小区名称' || low === 'cellname' || low === 'cell_name') score = 50;
    else if (low.indexOf('小区名') >= 0) score = 40;
    else if (low.indexOf('小区') >= 0 || low.indexOf('扇区') >= 0) score = 25;
    else if (low === 'name' || low.indexOf('cellname') >= 0 || low.indexOf('cell_name') >= 0) score = 20;
    if (score === 0) continue;
    var chk = 0, bad = 0;
    for (var i = 0; i < ds.n && chk < 40; i++) {
      var v = ds.value(i, col);
      if (v === '' || v == null) continue;
      chk++;
      var sv = String(v).trim();
      if (typeof v === 'number' || /^-?\d+(\.\d+)?$/.test(sv) || /^\d{3}-\d{2}-/.test(sv)) bad++;
    }
    if (chk >= 5 && bad === chk) continue;   /* 内容全是数字/CGI → 不是名字列 */
    if (score > bestScore) { bestScore = score; best = col; }
  }
  return best;
}

/* 建工参图层的名称搜索索引：精确哈希 + 小写名字数组 + CGI 数组，一次建好。
   名称列可被用户手动改（L.nameCol），改完要重新调一次本函数重建。
   注意 ds.str 在 CSV 解析时不填充，逐行 ds.value() 等于每行 splitRow 整列，
   31 列 × 33 万行时模糊搜索会卡三四秒；所以这里每行只 cells() 一次，同批取名字与 CGI。 */
function buildNameIndex(L) {
  var ds = L && L.ds;
  if (!ds || !L.nameCol) return;
  try {
    var n = ds.n;
    var map = {}, lc = new Array(n), nmArr = new Array(n);
    var nc = ds.columns.indexOf(L.nameCol);
    /* CGI 列（cgi/ecgi）：模糊搜索的第二匹配列，同批建好 */
    var cgiCol = null;
    for (var scc = 0; scc < ds.columns.length; scc++) {
      var scn = String(ds.columns[scc] || '').toLowerCase();
      if (scn === 'cgi' || scn === 'ecgi') { cgiCol = ds.columns[scc]; break; }
    }
    /* 名称列本身就是 CGI 列时，不再单独建 CGI 索引——否则搜索同一行会被两个数组各命中一次 */
    if (cgiCol === L.nameCol) cgiCol = null;
    var cc = cgiCol ? ds.columns.indexOf(cgiCol) : -1;
    var cgArr = cgiCol ? new Array(n) : null;
    /* CGI 小写数组与 CGI 精确哈希同批建好：模糊搜索不再逐行 toLowerCase，
       回车输完整 CGI 走哈希毫秒跳转（此前 CGI 精确要掉进全量模糊扫描） */
    var lcCg = cgiCol ? new Array(n) : null;
    var cgMap = cgiCol ? {} : null;
    /* 按列整列取文本（columnText 引号感知 + 列缓存），不再逐行 cells() 拆整行：
       12 万行 × 30 列实测 1022ms → 约 200ms；值统一 trim（与搜索框输入口径一致） */
    var nameTxt = nc >= 0 ? ds.columnText(L.nameCol) : null;
    var cgiTxt = cgiCol ? ds.columnText(cgiCol) : null;
    for (var j = 0; j < n; j++) {
      var raw = nameTxt ? nameTxt[j] : '';
      nmArr[j] = raw == null ? '' : String(raw);
      var nm = nmArr[j].toLowerCase();
      lc[j] = nm;
      if (nm && !(nm in map)) map[nm] = j;
      if (cgArr) {
        var cgRaw = cgiTxt ? cgiTxt[j] : '';
        cgArr[j] = cgRaw == null ? '' : String(cgRaw);
        var _cgLc = cgArr[j].toLowerCase();
        lcCg[j] = _cgLc;
        if (_cgLc && !(_cgLc in cgMap)) cgMap[_cgLc] = j;
      }
    }
    L._nameMap = map;
    L._lcNames = lc;
    L._nameArr = nmArr;
    L._cgiCol = cgiCol;
    L._cgiArr = cgArr;
    L._lcCgi = lcCg;
    L._cgiMap = cgMap;
  } catch (e) { }
}

/* 一列的内容是否"全是纯数字"：数值列集合里有它，或抽样 30 个非空值全是纯数字。
   （有的数值列混了空值/个别文本，解析时没进 ds.num，只能靠内容抽样识别；
   CGI 这类带横杠的值不算纯数字，不会被误判） */
function colLooksNumeric(ds, col) {
  if (ds.num[col]) return true;
  var chk = 0;
  for (var i = 0; i < ds.n && chk < 30; i++) {
    var v = ds.value(i, col);
    if (v === '' || v == null) continue;
    chk++;
    if (typeof v !== 'number' && !/^-?\d+(\.\d+)?$/.test(String(v).trim())) return false;
  }
  return chk >= 5;
}

/* 文本列专用挑选：与 pickColumn 同口径，但跳过内容全是数字的列。
   名字类列若选到数字列，弹窗标题/注记/搜索索引都会变成一串数字 */
function pickTextColumn(ds, keys) {
  var low = ds.columns.map(function (c) { return String(c).trim().toLowerCase(); });
  for (var i = 0; i < keys.length; i++) {
    for (var j = 0; j < low.length; j++) {
      if (low[j] === keys[i] && !colLooksNumeric(ds, ds.columns[j])) return ds.columns[j];
    }
    for (var j2 = 0; j2 < low.length; j2++) {
      if (colLooksNumeric(ds, ds.columns[j2])) continue;
      if (keys[i].length >= 2 ? (low[j2].indexOf(keys[i]) >= 0) : (low[j2].indexOf(keys[i]) === 0)) return ds.columns[j2];
    }
  }
  return null;
}

function pickColumn(columns, keys) {
  var low = columns.map(function (c) { return String(c).trim().toLowerCase(); });
  /* #8：全部 key 的精确匹配先跑完，再跑模糊匹配——否则高优先级 key 的模糊匹配
     会抢占低优先级 key 的精确匹配（mrcnt 模糊命中 mrcnt_105，盖掉「采样点数」的
     精确命中，总数列与 105 列变成同一列、覆盖率全格 100%） */
  var i, j;
  for (i = 0; i < keys.length; i++) {
    for (j = 0; j < low.length; j++) {
      if (low[j] === keys[i]) return columns[j];
    }
  }
  for (i = 0; i < keys.length; i++) {
    for (j = 0; j < low.length; j++) {
      /* 单字符 key（x/y）只认"以它开头"的列（x坐标），避免 max/county 之类中间含字母的列被误认 */
      if (keys[i].length >= 2 ? (low[j].indexOf(keys[i]) >= 0) : (low[j].indexOf(keys[i]) === 0)) return columns[j];
    }
  }
  return null;
}

/* 从文件名/列名判断制式：'5G' | '4G' | null。
   弱覆盖门限分制式：5G = -105，4G = -110，对应 cnt105Col / cnt110Col */
/* 表头重名去重：同名列在 ds.num 里按列名存会互相覆盖（后者赢），而 pickColumn
   取的是首个同名列 → 经纬度/RSRP/频段会静默读到另一列的数据。解析时把重名列
   改成「名#2」式唯一名（首个保持原名），弹窗里也能看出是重复列 */
function dedupeColumns(cols) {
  var seen = {}, out = [];
  for (var i = 0; i < cols.length; i++) {
    var c = String(cols[i]);
    if (seen[c]) { var k = 2; while (seen[c + '#' + k]) k++; c = c + '#' + k; }
    seen[c] = 1; out.push(c);
  }
  return out;
}

function detectRat(ds) {
  /* 文件名优先：列名里出现「5G共站」之类字样不能把 4G 文件误判成 5G（门限列会跟着选错）。
     识别范围要覆盖业界常见写法：5G / NR / NR5G / 5GNR / 5G-NR / LTE / 4G。
     「5G共站」「5G共址」只是标注，先整体剔掉再判断 */
  var name = String(ds.name || '').toLowerCase()
    .replace(/(19|20)\d{2}/g, ' ')
    .replace(/5\s?g\s*共\s*[站址]/g, ' ');
  if (/5\s?g/.test(name) || /(^|[^a-z])nr(?![a-z])/.test(name)) return '5G';
  if (/4\s?g/.test(name) || /(^|[^a-z])lte(?![a-z])/.test(name)) return '4G';
  var cols = ds.columns.map(function (c) { return String(c).toLowerCase(); }).join(' ')
    .replace(/5\s?g\s*共\s*[站址]/g, ' ');
  if (cols.indexOf('5g') >= 0 || cols.indexOf('5 g') >= 0) return '5G';
  if (/(^|[^a-z])nr(?![a-z])/.test(cols)) return '5G';
  if (cols.indexOf('4g') >= 0 || cols.indexOf('4 g') >= 0) return '4G';
  if (/(^|[^a-z])lte(?![a-z])/.test(cols)) return '4G';
  /* 第三级：频段列兜底——文件名、列名都未标明制式时才走。
     频段→制式：5G 为 700M/2.6G/4.9G；4G 为 FDD900/FDD1800/F 频段，
     以及 A、D、E 三个分开的频段（bandKeyOf 统归 'ADE' 键）。
     数值口径注意：D 频段 2570-2620MHz 落在 2.6G 的数值区间里，
     裸数字分不清 D（4G）与 2.6G（5G），该段数值直接弃权、不投票；
     bandKeyOf 全局的数值映射不动（还管着 5G n41 的显示）。
     只采样前 200 个非空值，一个文件正常只有一个制式；票多者胜，平票或无票返回 null */
  var bandCol = pickColumn(ds.columns, ALIAS.band);
  if (bandCol) {
    var v5 = 0, v4 = 0, n = 0, i, k;
    var numArr = ds.num ? ds.num[bandCol] : null;
    if (numArr) {
      for (i = 0; i < numArr.length && n < 200; i++) {
        var v = numArr[i];
        if (v == null || !isFinite(v) || v <= 0) continue;
        n++;
        var mhz = v < 10 ? v * 1000 : v;
        if (mhz >= 2570 && mhz <= 2620) continue;   /* D 频段数值段：与 2.6G 歧义，弃权 */
        k = bandKeyOf(null, v);
        if (k === '700M' || k === '2.6G' || k === '4.9G') v5++;
        else if (k) v4++;
      }
    } else if (typeof ds.columnText === 'function') {
      var txtArr = ds.columnText(bandCol);
      if (txtArr) {
        for (i = 0; i < txtArr.length && n < 200; i++) {
          var t = txtArr[i];
          if (t == null || String(t).trim() === '') continue;
          n++;
          k = bandKeyOf(t, null);
          if (k === '700M' || k === '2.6G' || k === '4.9G') v5++;
          else if (k) v4++;
        }
      }
    }
    if (v5 > v4) return '5G';
    if (v4 > v5) return '4G';
  }
  /* 第四级：小区名后缀兜底——前三级都未标明制式时才走。
     取小区名最后一个 `_`（兼顾 `-`）之后的一段，如「景苑小区_FK-HLH-1-FDD1800」取 `FDD1800`；
     后缀走同一套 bandKeyOf → 频段→制式映射；只采样前 200 个非空小区名，票多者胜，平票或无票返回 null */
  var nameCol = null;
  if (typeof ds.value === 'function' && typeof ds.columnText === 'function') {
    nameCol = pickNameColumn(ds) || pickColumn(ds.columns, ALIAS.name);
  }
  if (nameCol) {
    var nmArr = ds.columnText(nameCol);
    if (nmArr) {
      var s5 = 0, s4 = 0, sn = 0;
      for (var j = 0; j < nmArr.length && sn < 200; j++) {
        var nm = nmArr[j];
        if (nm == null || String(nm).trim() === '') continue;
        sn++;
        var parts = String(nm).trim().split(/[_-]+/);
        var suf = parts.length ? parts[parts.length - 1] : '';
        if (!suf) continue;
        var sk = bandKeyOf(suf, null);
        if (sk === '700M' || sk === '2.6G' || sk === '4.9G') s5++;
        else if (sk) s4++;
      }
      if (s5 > s4) return '5G';
      if (s4 > s5) return '4G';
    }
  }
  return null;
}

function classifyLayer(name, columns) {
  /* 1106v：纯内容判定，不再看文件名。name 参数保留（签名/导出不动），不再使用。
     工参唯一项是方位角列，栅格唯一项是 RSRP/SINR/采样数列；只有经纬度是点图，进工参画小点。 */
  var hasAz = !!pickColumn(columns, ALIAS.az);
  var hasRsrp = !!pickColumn(columns, ALIAS.rsrp);
  var hasSinr = !!pickColumn(columns, ALIAS.sinr);
  var hasCnt = !!pickColumn(columns, ALIAS.cnt);
  var hasLonLat = !!pickColumn(columns, ALIAS.lon) && !!pickColumn(columns, ALIAS.lat);

  if (hasAz) return 'site';
  if (hasRsrp || hasSinr || hasCnt) return 'grid';
  if (hasLonLat) return 'site';
  return 'unknown';
}

/* ============================ 6. 图层 ============================ */

var layers = [];
var layerSeq = 1;
var selected = null;

function makeLayer(ds, kind, skipCity) {
  var L = {
    id: 'L' + (layerSeq++),
    name: ds.name,
    kind: kind,
    ds: ds,
    visible: true,
    labelOn: false,   /* 是否在地图上显示该图层的名称注记（按图层开关，见注记下拉） */
    /* 图层级符号化（null = 跟随全局默认）：
       site  → styleMode: 'single' | 'field'
       vector→ strokeColor / fillColor / lineWidth */
    styleMode: null,
    singleColor: null,
    colorField: null,
    colorMap: null,
    strokeColor: null,
    fillColor: null,
    lineWidth: null,
    ok: true,
    mx: null, my: null,
    lonCol: null, latCol: null,
    buckets: null,
    total: 0,
    cntCol: null, cnt105Col: null, cnt110Col: null, rat: null,
    azCol: null, bandCol: null, tiltCol: null, hgtCol: null, stypeCol: null,
    citySel: '*',
    filters: [],
    cellSel: null,   /* 1107e 栅格模块：{col, val}，只显示该小区的采样点；与 filters 独立共存 */
    rowPass: null,   /* 筛选行级掩码：null=不过滤，否则 Uint8Array，1=通过筛选 */
    projected: false,
    crsFix: null,
    colorGroups: null,
    error: null
  };

  L.lonCol = pickColumn(ds.columns, ALIAS.lon);
  L.latCol = pickColumn(ds.columns, ALIAS.lat);

  if (kind === 'grid') {
    L.rsrpCol = pickColumn(ds.columns, ALIAS.rsrp);
    L.sinrCol = pickColumn(ds.columns, ALIAS.sinr);
    L.cntCol = pickColumn(ds.columns, ALIAS.cnt);
    L.cnt105Col = pickColumn(ds.columns, ALIAS.cnt105);
    L.cnt110Col = pickColumn(ds.columns, ALIAS.cnt110);
    L.rat = detectRat(ds);            /* '5G' | '4G' | null，决定弱覆盖门限字段 */
  } else if (kind === 'site') {
    L.azCol = pickColumn(ds.columns, ALIAS.az);
    /* 名字列：列名打分 + 内容验证（数字/CGI 内容的同名列会被否决），找不到再退回别名表。
       用户可在图层面板里手工改 L.nameCol，改完调 buildNameIndex 重建索引 */
    L.nameCol = pickNameColumn(ds) || pickColumn(ds.columns, ALIAS.name);
    L._nameColAuto = L.nameCol;   /* 自动识别的原始值：用户手工改过后，「恢复自动识别」回落到这里 */
    buildNameIndex(L);
    L.bandCol = pickColumn(ds.columns, ALIAS.band);
    L.tiltCol = pickColumn(ds.columns, ALIAS.tilt);
    L.hgtCol = pickColumn(ds.columns, ALIAS.hgt);
    L.stypeCol = pickColumn(ds.columns, ALIAS.stype);   /* 宏站 / 室分 / 微站 */
    L.rat = detectRat(ds);                             /* '5G' | '4G'，用于颜色区分 */
  }

  if (!L.lonCol || !L.latCol) {
    L.ok = false;
    L.error = '未识别到经纬度字段';
  } else if (kind === 'grid' && !L.rsrpCol && !L.sinrCol && !(L.cntCol && (L.cnt105Col || L.cnt110Col))) {
    /* #9：只有采样数列、没有 RSRP/SINR/覆盖率门限列，成不了图；但报错要说清原因，
       不能再顶着"未识别到 RSRP 字段"当死图层。有 SINR 或有覆盖率列的都不进这里 */
    L.ok = false;
    L.error = '只有采样数列，没有 RSRP / SINR / 覆盖率字段，无法成图';
  }

  // 城市编码（用于筛选）：数值列按原逻辑；文本列（如工参的"地市"）按字符串分组
  var cityCol = pickColumn(ds.columns, ['cityid', 'city', '城市', '地市', '行政区']);
  if (cityCol && !skipCity) {
    var arr = ds.num[cityCol];
    var map = {}, list = [];
    var idx = new Int16Array(ds.n);
    if (arr) {
      for (var i = 0; i < ds.n; i++) {
        if (!isFinite(arr[i])) { idx[i] = -1; continue; }   /* 空单元格是 NaN，不能当成一个叫 'NaN' 的城市 */
        var k = String(Math.round(arr[i]));
        var v = map[k];
        if (v === undefined) { v = list.length; map[k] = v; list.push(k); }
        idx[i] = v;
      }
      L.cities = list; L.cityIdx = idx; L.cityCol = cityCol;
    } else {
      /* 文本城市列：优先用缓存的 str，否则逐行 value() 提取 */
      var sarr = (ds.str && ds.str[cityCol]) ? ds.str[cityCol] : null;
      for (var si = 0; si < ds.n; si++) {

        var sk = sarr ? String(sarr[si] || '').trim() : String(ds.value(si, cityCol) || '').trim();
        if (!sk) { idx[si] = -1; continue; }
        var sv = map[sk];
        if (sv === undefined) { sv = list.length; map[sk] = sv; list.push(sk); }
        idx[si] = sv;
      }
      if (list.length) { L.cities = list; L.cityIdx = idx; L.cityCol = cityCol; }
    }
  }
  /* 坐标/城市索引版本号：Worker 按 它 判别缓存的坐标数组是否还能复用（换投影/换城市索引都要 +1） */
  if (L.mx || L.cityIdx) L._coordVer = (L._coordVer || 0) + 1;
  return L;
}

/* Worker 异步构建城市索引 */
async function buildCityIdxAsync(L) {
  var _w = getSiteWorker();
  var ds = L.ds;
  var cityCol = pickColumn(ds.columns, ['cityid', 'city', '城市', '地市', '行政区']);
  if (!cityCol) return;
  if (_w) {
    try {
      var numCols = {}, strCols = {};
      if (ds.num[cityCol]) numCols[cityCol] = ds.num[cityCol];
      if (ds.str && ds.str[cityCol]) strCols[cityCol] = ds.str[cityCol];
      /* 文本城市列 ds.str 从不填充：必须逐行 value() 取出真实值再给 Worker，
         否则 Worker 拿不到数据会把所有行归成一类、索引整体作废 */
      if (!numCols[cityCol] && !strCols[cityCol]) {
        var _sa = new Array(ds.n);
        for (var _vi = 0; _vi < ds.n; _vi++) _sa[_vi] = String(ds.value(_vi, cityCol) || '');
        strCols[cityCol] = _sa;
      }
      var _res = await workerCall('cityIndex', {
        n: ds.n, columns: ds.columns,
        numCols: numCols, strCols: strCols, cityCol: cityCol
      });
      if (_res && !_res.error && _res.idx) {
        L.cities = _res.list; L.cityIdx = _res.idx; L.cityCol = cityCol;
        L._coordVer = (L._coordVer || 0) + 1;
        return;
      }
    } catch (e) { console.warn('Worker cityIndex 失败，回退主线程', e); }
  }
  /* 回退：主线程同步构建（与 makeLayer 一致，含文本列分支） */
  var arr = ds.num[cityCol];
  var map = {}, list = [];
  var idx = new Int16Array(ds.n);
  if (arr) {
    for (var i = 0; i < ds.n; i++) {
      if (!isFinite(arr[i])) { idx[i] = -1; continue; }
      var k = String(Math.round(arr[i]));
      var v = map[k];
      if (v === undefined) { v = list.length; map[k] = v; list.push(k); }
      idx[i] = v;
    }
    L.cities = list; L.cityIdx = idx; L.cityCol = cityCol;
    L._coordVer = (L._coordVer || 0) + 1;
  } else {
    var sarr = (ds.str && ds.str[cityCol]) ? ds.str[cityCol] : null;
    for (var si = 0; si < ds.n; si++) {
      var sk = sarr ? String(sarr[si] || '').trim() : String(ds.value(si, cityCol) || '').trim();
      if (!sk) { idx[si] = -1; continue; }
      var sv = map[sk];
      if (sv === undefined) { sv = list.length; map[sk] = sv; list.push(sk); }
      idx[si] = sv;
    }
    if (list.length) { L.cities = list; L.cityIdx = idx; L.cityCol = cityCol; L._coordVer = (L._coordVer || 0) + 1; }
  }
}

/* Worker 异步投影（栅格大数据量时避免阻塞） */
async function projectLayerAsync(L) {
  var _w = getSiteWorker();
  var ds = L.ds, n = ds.n;
  var lon = ds.num[L.lonCol], lat = ds.num[L.latCol];
  if (!lon || !lat) { L.ok = false; L.error = '经纬度列不是数值'; return; }
  /* 大数据量（>50万）才走 Worker，小数据量主线程更快；
     坐标纠偏模式（crsMode=1）Worker 不支持，强制主线程保证各图层口径一致 */
  if (_w && n > 500000 && STATE.crsMode !== 1) {
    try {
      var _res = await workerCall('projectGrid', {
        data: { lon: lon, lat: lat, n: n }
      });
      /* 1229f C11：await 期间切到高德（crsMode=1）或图层被删，Worker 的 WGS84 结果作废，
         按当前坐标系主线程重投影，不把旧帧坐标装回去 */
      if (typeof layers !== 'undefined' && layers.indexOf(L) < 0) return;
      if (STATE.crsMode === 1) { projectLayer(L); return; }
      if (_res && !_res.error && _res.mx) {
        L.mx = _res.mx; L.my = _res.my;
        L._coordVer = (L._coordVer || 0) + 1;
        L.projectRaw = { lon: lon, lat: lat };
        L.projected = true;
        L.crsFix = false;
        if (L.kind === 'grid') detectGridStep(L);
        if (L.kind === 'site') buildSiteColors(L);
        return;
      }
    } catch (e) { console.warn('Worker projectGrid 失败，回退主线程', e); }
  }
  projectLayer(L);
}

function projectLayer(L) {
  var ds = L.ds, n = ds.n;
  var lon = ds.num[L.lonCol], lat = ds.num[L.latCol];
  if (!lon || !lat) { L.ok = false; L.error = '经纬度列不是数值'; return; }
  /* 纠偏方向：源数据是 WGS84（工参/MR/AOI 均如此），配高德时需要
     正向转成 GCJ-02 再投影；配天地图则保持原样。原来这里调的是
     gcj02ToWgs84（反了），只有"数据本身是火星坐标"的旧场景才对。 */
  var fix = (STATE.crsMode === 1);
  var mx = new Float32Array(n), my = new Float32Array(n);
  for (var i = 0; i < n; i++) {
    var x = lon[i], y = lat[i];
    if (!isFinite(x) || !isFinite(y)) { mx[i] = NaN; my[i] = NaN; continue; }
    if (fix) { var p = wgs84ToGcj02(x, y); x = p[0]; y = p[1]; }
    mx[i] = lonToMercX(x);
    my[i] = latToMercY(y);
  }
  L.mx = mx; L.my = my;
  L._coordVer = (L._coordVer || 0) + 1;
  L.projectRaw = { lon: lon, lat: lat };
  L.projected = true;
  L.crsFix = fix;
  if (L.kind === 'grid') detectGridStep(L);
  if (L.kind === 'site') buildSiteColors(L);
}

/* 每度经度对应的墨卡托米数 */
var DEG2MERC = 111319.4908;
/* 每度纬度对应的地面米数（子午线） */
var DEG2GROUND = 111132.0;

/* 从坐标自动反推栅格步长（度），用于「锁死真实尺寸」绘制。
   做法：取开头一段连续点（行优先导出时必然覆盖整行），
   收集去重后的经纬度值，取相邻最小间隔即为步长。 */
function detectGridStep(L) {
  var ds = L.ds;
  var lon = ds.num[L.lonCol], lat = ds.num[L.latCol];
  var n = ds.n;
  var N = Math.min(n, 200000);
  var sl = {}, sa = {}, i, x, y;

  for (i = 0; i < N; i++) {
    x = lon[i]; y = lat[i];
    if (isFinite(x)) sl[x.toFixed(6)] = 1;
    if (isFinite(y)) sa[y.toFixed(6)] = 1;
  }
  function minGap(o) {
    var a = Object.keys(o);
    if (a.length < 2) return 0;
    a.sort(function (x, y) { return Number(x) - Number(y); });
    var m = Infinity, prev = Number(a[0]);
    for (var k = 1; k < a.length; k++) {
      var cur = Number(a[k]);
      var d = cur - prev;
      if (d > 1e-9 && d < m) m = d;
      prev = cur;
    }
    return isFinite(m) ? m : 0;
  }

  var dl = minGap(sl), da = minGap(sa);
  var okk = dl > 1e-7 && dl < 0.01 && da > 1e-7 && da < 0.01;
  if (!okk) { dl = 0.0002; da = 0.00018; }
  L.dLon = dl;
  L.dLat = da;
  L.stepDetected = okk;

  /* 均值纬度下的真实地面尺寸 */
  var s = 0, c = 0;
  for (i = 0; i < N; i += Math.max(1, Math.floor(N / 2000))) {
    y = lat[i];
    if (isFinite(y)) { s += y; c++; }
  }
  var latMean = c ? (s / c) : 40;
  L.stepLatM = da * DEG2GROUND;
  L.stepLonM = dl * DEG2MERC * Math.cos(latMean * Math.PI / 180);
  L.latMean = latMean;
}

/* 频段样式表（用户定版）：颜色 RGB / 半径（米） / 波束角（度） */
var BAND_STYLE = {
  '700M':    { c: '231,76,60',   r: 120, beam: 30 },
  '2.6G':    { c: '52,152,219',  r: 80,  beam: 40 },
  '4.9G':    { c: '230,126,34',  r: 60,  beam: 50 },
  'F':       { c: '52,152,219',  r: 80,  beam: 40 },
  'FDD1800': { c: '255,123,172', r: 100, beam: 30 },
  'FDD900':  { c: '231,76,60',   r: 120, beam: 20 },
  'ADE':     { c: '230,126,34',  r: 40,  beam: 50 }
};
/* 原始频段值 → 标准频段键。文本如 "700MHz"/"FDD1800"/"F频段"；数值按 MHz（<10 视为 GHz） */
function bandKeyOf(text, num) {
  if (num != null && isFinite(num) && num > 0) {
    var mhz = num < 10 ? num * 1000 : num;
    if (mhz >= 640 && mhz <= 760) return '700M';
    if (mhz >= 2400 && mhz <= 2780) return '2.6G';
    if (mhz >= 4600 && mhz <= 5200) return '4.9G';
    if (mhz >= 850 && mhz <= 960) return 'FDD900';
    if (mhz >= 1700 && mhz <= 1980) return 'FDD1800';
    return null;
  }
  var t = String(text == null ? '' : text).toUpperCase().replace(/\s+/g, '');
  if (!t) return null;
  if (t.indexOf('1800') >= 0 || t.indexOf('1700') >= 0 || t.indexOf('1900') >= 0) return 'FDD1800';
  if (t.indexOf('2.6') >= 0 || t.indexOf('2600') >= 0) return '2.6G';
  if (t.indexOf('4.9') >= 0 || t.indexOf('4900') >= 0) return '4.9G';
  if (t.indexOf('900') >= 0) return 'FDD900';
  if (t.indexOf('700') >= 0) return '700M';
  if (t.indexOf('F频') >= 0 || /^F\d*$/.test(t)) return 'F';
  if (t.indexOf('A/D/E') >= 0 || t.indexOf('A频') >= 0 || t.indexOf('D频') >= 0 || t.indexOf('E频') >= 0 ||
      t === 'A' || t === 'D' || t === 'E' || t === 'ADE' || /^D\d*$/.test(t) || /^E\d*$/.test(t)) return 'ADE';
  return null;
}
/* 每行的标准频段键（缓存）：绘制/拾取共用 */
function buildBandInfo(L) {
  if (L.bandKeys) return L.bandKeys;
  var ds = L.ds, n = ds.n, out = new Array(n);
  var bandArr = L.bandCol ? ds.num[L.bandCol] : null;
  var bandTextArr = (L.bandCol && !bandArr) ? ds.columnText(L.bandCol) : null;
  for (var i = 0; i < n; i++) {
    out[i] = L.bandCol ? bandKeyOf(bandTextArr ? bandTextArr[i] : null, bandArr ? bandArr[i] : null) : null;
  }
  L.bandKeys = out;
  return out;
}

/* 该图层是否按频段样式绘制。图层显式设了 styleMode 就听它的；
   没设（旧缓存、未配置的图层）才回退到全局开关 STATE.bandStyle。
   渲染层（GL/Canvas/图例/注记/点击）原本统一读全局，改为逐层判断后
   才能做到「4G 按频段、5G 按制式」。 */
/* 每行所属的分组序号，供图例过滤时 O(1) 判断（别的办法是逐个 idx.indexOf，19 万行会很慢） */
function buildGroupIndex(L) {
  var gs = L.colorGroups || [], n = L.ds ? L.ds.n : 0;
  if (!n) { L._grpOf = null; return; }
  var arr = new Uint16Array(n);
  for (var gi = 0; gi < gs.length; gi++) {
    var idx = gs[gi].idx;
    if (!idx) continue;
    for (var k = 0; k < idx.length; k++) arr[idx[k]] = gi;
  }
  L._grpOf = arr;
}

function siteUseBand(L) {
  if (!L || L.kind !== 'site') return false;
  if (L.styleMode) return L.styleMode === 'band';
  return !!STATE.bandStyle;
}

/* 扇区形状（1107a）：图层级全局半径/波束角，优先于制式默认值（4G 80米/35°、5G 60米/45°）；
   室分不用（圆固定 20/15 米）。band 模式已删，bandOverride 不再被读。 */
function sectorShapeOf(L) {
  var is5g = L && L.rat === '5G';
  var r = is5g ? 60 : 80, beam = is5g ? 45 : 35;
  var ss = L && L.sectorShape;
  if (ss) {
    if (isFinite(ss.r) && ss.r > 0) r = ss.r;
    if (isFinite(ss.beam) && ss.beam > 0) beam = ss.beam;
  }
  return { r: r, beam: beam };
}

/* 按字段分级着色的色带（每条 7 色，分级数不足 7 时等距采样） */
var GRADE_RAMPS = [
  { name: '红 → 绿', colors: ['#d73027', '#f46d43', '#fdae61', '#fee08b', '#d9ef8b', '#a6d96a', '#1a9850'] },
  { name: '蓝', colors: ['#eff3ff', '#bdd7e7', '#6baed6', '#3182bd', '#08519c', '#08306b', '#041a3d'] },
  { name: '紫 → 橙', colors: ['#2d004b', '#5e3c99', '#b2abd2', '#f7f7f7', '#fdb863', '#e08214', '#b35806'] },
  { name: '彩虹', colors: ['#ff0000', '#f7a518', '#edf038', '#4ff380', '#0cac0f', '#002aff', '#7b2d8b'] }
];
function gradeRampColors(rampIdx, n) {
  var ramp = GRADE_RAMPS[rampIdx] || GRADE_RAMPS[0];
  var src = ramp.colors, out = [];
  if (n <= 1) return [src[src.length - 1]];
  for (var i = 0; i < n; i++) {
    var idx = Math.round(i * (src.length - 1) / (n - 1));
    out.push(src[idx]);
  }
  return out;
}
/* 分级断点：等距（min~max 均分）或分位数（排序后按比例取位）。
   返回 edges（n+1 个，首尾为 min/max）与每档计数；数值不足或无数值列时返回 null */
function computeGradeBreaks(L, field, method, n) {
  if (!L || !L.ds || !field || !n || n < 2) return null;
  var vals = [];
  var numArr = L.ds.num[field];
  if (numArr) {
    for (var i = 0; i < numArr.length; i++) { var v = numArr[i]; if (isFinite(v)) vals.push(v); }
  } else {
    var txt = null;
    try { txt = L.ds.columnText(field); } catch (e) { txt = null; }
    if (!txt) return null;
    for (var j = 0; j < txt.length; j++) {
      var pv = parseFloat(String(txt[j]).trim());
      if (isFinite(pv)) vals.push(pv);
    }
  }
  if (vals.length < 2) return null;
  var min = Infinity, max = -Infinity;
  for (var k = 0; k < vals.length; k++) { if (vals[k] < min) min = vals[k]; if (vals[k] > max) max = vals[k]; }
  if (!(max > min)) return null;
  var edges = [];
  if (method === 'quantile') {
    var srt = vals.slice().sort(function (a, b) { return a - b; });
    for (var q = 0; q <= n; q++) {
      var pos = q * (srt.length - 1) / n;
      edges.push(srt[Math.floor(pos)]);
    }
    edges[0] = min; edges[n] = max;
  } else {
    for (var e2 = 0; e2 <= n; e2++) edges.push(min + (max - min) * e2 / n);
  }
  /* 断点去重：重复值会产生空档，显示与分组都按实际档位走（空档计数为 0） */
  var counts = [];
  for (var c = 0; c < n; c++) counts.push(0);
  for (var m = 0; m < vals.length; m++) {
    var vv = vals[m], b = 0;
    while (b < n - 1 && vv >= edges[b + 1]) b++;
    counts[b]++;
  }
  return { edges: edges, counts: counts, total: vals.length };
}
function gradeBucket(breaks, v) {
  if (!breaks || !isFinite(v)) return -1;
  var edges = breaks.edges, n = edges.length - 1;
  var b = 0;
  while (b < n - 1 && v >= edges[b + 1]) b++;
  return b;
}

function buildSiteColors(L) {
  var ds = L.ds, n = ds.n;
  var mode = L.styleMode || STATE.siteColor;   /* 图层级样式优先于全局 */
  var groups = {}, order = [];
  var bandArr = L.bandCol ? ds.num[L.bandCol] : null;
  /* 按字段分类时的整列取值：一次性提取，避免十几万行逐行 value() */
  var fieldArr = (mode === 'field' && L.colorField) ? ds.columnText(L.colorField) : null;
  /* 按字段分级时的整列数值：优先 ds.num，否则文本列转数值（分级断点在应用时算好存在 L 上） */
  var gradeVals = null;
  if (mode === 'grade' && L.gradeField) {
    if (ds.num[L.gradeField]) gradeVals = ds.num[L.gradeField];
    else {
      try {
        var _gt = ds.columnText(L.gradeField);
        if (_gt) {
          gradeVals = new Float64Array(_gt.length);
          for (var _gi = 0; _gi < _gt.length; _gi++) {
            var _pv = parseFloat(String(_gt[_gi]).trim());
            gradeVals[_gi] = isFinite(_pv) ? _pv : NaN;
          }
        }
      } catch (e) { gradeVals = null; }
    }
  }
  /* 文本频段列（如 4G 的「频段」= FDD900/F1）一次性提取整列，别逐行 value() */
  var bandTextArr = (L.bandCol && !bandArr) ? ds.columnText(L.bandCol) : null;
  var stypeArr = L.ds.stype;   /* 解析时已存成字符串数组，O(1) 读 */
  /* 按制式配色：4G 橙、5G 蓝，室分与同制式宏站同色（靠形状区分：圆 vs 扇区） */
  var ratColor = (L.rat === '5G') ? 'rgba(52,152,219,0.7)' : 'rgba(231,76,60,0.7)';
  function isIndoor(i) {
    if (!stypeArr) return false;
    var v = stypeArr[i];
    return typeof v === 'string' && /室分|室内/.test(v);
  }

  function keyOf(i) {
    if (isIndoor(i)) return 'indoor';            /* 室分独立分组（画圆用） */
    if (mode === 'rat') return 'rat';
    if (mode === 'one') return 0;
    if (mode === 'single') return 'one';
    /* 按字段分类：分组键就是该列的取值（空值单独归一类） */
    if (mode === 'field') {
      var fv = fieldArr ? fieldArr[i] : '';
      return String(fv == null || fv === '' ? '（空）' : fv);
    }
    /* 按字段分级：分组键就是档位号（空值 / 无断点单独归一类） */
    if (mode === 'grade') {
      var gv = gradeVals ? gradeVals[i] : NaN;
      if (!isFinite(gv)) return '（空）';
      var gb = L.gradeBreaks ? gradeBucket(L.gradeBreaks, gv) : -1;
      return gb < 0 ? '（空）' : ('g' + gb);
    }
    if (mode === 'az') {
      var a = L.azCol ? ds.num[L.azCol][i] : NaN;
      if (!isFinite(a)) return SITE_PALETTE.length - 1;
      return Math.floor(((a % 360) + 360) % 360 / 45) % 8;
    }
    if (!L.bandCol) return 0;
    var v;
    if (bandArr) v = 'F' + Math.round(bandArr[i]);
    else v = String((bandTextArr && bandTextArr[i]) || '');
    var h = 0;
    for (var k = 0; k < v.length; k++) h = (h * 31 + v.charCodeAt(k)) >>> 0;
    /* 按制式偏移色板：4G 用冷色段(0~5)，5G 用暖色段(6~11)，避免 4G/5G 撞色 */
    var half = Math.floor(SITE_PALETTE.length / 2);
    var base = (L.rat === '5G') ? half : 0;
    return base + (h % half);
  }

  if (siteUseBand(L)) {
    /* 按频段样式：颜色/半径/波束角查 BAND_STYLE；识别不出的频段回退制式样式；室分仍画圆 */
    var bkeys = buildBandInfo(L);
    var bgroups = {}, border = [];
    for (var bi = 0; bi < n; bi++) {
      if (L.rowPass && !L.rowPass[bi]) continue;   /* 被筛选掉的行不进任何分组 */
      var bk = isIndoor(bi) ? 'indoor' : (bkeys[bi] || 'rat');
      if (!bgroups[bk]) { bgroups[bk] = []; border.push(bk); }
      bgroups[bk].push(bi);
    }
    var defR = (L.rat === '5G') ? 60 : 80, defBeam = (L.rat === '5G') ? 45 : 35;
    L.colorGroups = border.map(function (k) {
      var st = (k !== 'indoor' && k !== 'rat') ? BAND_STYLE[k] : null;
      /* 图层级覆写优先于 BAND_STYLE 默认表：用户在属性面板里调过的颜色/半径/波束角 */
      var ov = (L.bandOverride && L.bandOverride[k]) ? L.bandOverride[k] : null;
      var oc = ov && ov.c ? ov.c : null;
      return {
        key: k,
        indoor: (k === 'indoor'),
        color: oc ? ('rgba(' + oc + ',0.7)') : (st ? ('rgba(' + st.c + ',0.7)') : ratColor),
        rM: (ov && isFinite(ov.r)) ? ov.r : (st ? st.r : defR),
        beam: (ov && isFinite(ov.beam)) ? ov.beam : (st ? st.beam : defBeam),
        idx: new Uint32Array(bgroups[k])
      };
    });
  } else {
    for (var i = 0; i < n; i++) {
      if (L.rowPass && !L.rowPass[i]) continue;   /* 被筛选掉的行不进任何分组 */
      var key = keyOf(i);
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(i);
    }
    /* 按字段分类时保持出现顺序（便于和表格对照），其余模式按键排序 */
    if (mode !== 'field') order.sort(function (a, b) { return a - b; });
    L.colorGroups = order.map(function (k, ki) {
      var col;
      if (k === 'indoor') col = ratColor;                       /* 室分始终跟制式色，靠形状区分 */
      else if (mode === 'rat') col = ratColor;
      else if (mode === 'one' || mode === 'single') col = L.singleColor || ratColor;   /* 1107a：默认已是 single，新鲜图层 singleColor 为空时按制式补色（4G 红/5G 蓝），不能回退写死蓝，否则 4G 图层视觉变色 */
      else if (mode === 'field') {
        col = (L.colorMap && L.colorMap[k]) ||
          ('rgba(' + SITE_PALETTE[ki % SITE_PALETTE.length].join(',') + ',0.55)');
      } else if (mode === 'grade') {
        if (k === '（空）') col = 'rgba(127,127,127,0.55)';
        else {
          var _gi2 = parseInt(String(k).slice(1), 10);
          col = (L.gradeColors && L.gradeColors[_gi2]) ||
            ('rgba(' + SITE_PALETTE[_gi2 % SITE_PALETTE.length].join(',') + ',0.55)');
        }
      } else col = 'rgba(' + SITE_PALETTE[k % SITE_PALETTE.length].join(',') + ',0.55)';
      return {
        key: k,
        indoor: (k === 'indoor'),
        color: col,
        idx: new Uint32Array(groups[k])
      };
    });
  }
  /* 室内行标记（点击时按圆处理，不按扇区角度） */
  try {
    var _indoor = new Uint8Array(n);
    for (var _gi = 0; _gi < L.colorGroups.length; _gi++) {
      if (L.colorGroups[_gi].indoor) {
        var _idx = L.colorGroups[_gi].idx;
        for (var _k = 0; _k < _idx.length; _k++) _indoor[_idx[_k]] = 1;
      }
    }
    L.isIndoor = _indoor;
  } catch (e) { L.isIndoor = null; }
  buildGroupIndex(L);   /* 行→分组索引，图例过滤用 */
  /* 站点 WebGL 实例缓冲异步重建（失败则 siteGlOk=false，走 Canvas 回退） */
  try {
    buildSiteGL(L).catch(function () { L.siteGlOk = false; });
  } catch (e) { L.siteGlOk = false; }
}

/* ---- 筛选 / 分档 ---- */
function bandOf(v) {
  if (!isFinite(v)) return -1;
  if (v <= -110) return 0;
  if (v <= -100) return 1;
  if (v <= -90) return 2;
  if (v <= -80) return 3;
  if (v <= -40) return 4;
  return 5;
}

function bandOfSINR(v) {
  if (!isFinite(v)) return -1;
  if (v <= -3) return 0;    /* 含 ≤-50 的极端差值，图例下限外的归最差档 */
  if (v <= 0) return 1;
  if (v <= 3) return 2;
  if (v <= 6) return 3;
  if (v <= 9) return 4;
  if (v <= 15) return 5;
  return 6;                 /* >50（含超上限）归最好档 */
}

function bandOfCov(p) {
  if (!isFinite(p)) return -1;
  if (p < 70) return 0;
  if (p < 80) return 1;
  if (p < 90) return 2;
  if (p < 95) return 3;
  return 4;
}

function bandCountOf(mode) {
  return mode === 'sinr' ? 7 : mode === 'cov' ? 5 : 6;
}
/* 单点覆盖率：与 rebuildBuckets 同口径（5G 用 MRCnt_105，4G/未知用 MRCnt_110） */
function gridCovValue(L, i) {
  var ds = L.ds;
  var all = L.cntCol && ds.num[L.cntCol] ? ds.num[L.cntCol][i] : NaN;
  var thrCol = (L.rat === '5G') ? L.cnt105Col : L.cnt110Col;
  var thr = thrCol && ds.num[thrCol] ? ds.num[thrCol][i] : NaN;
  return (all > 0 && isFinite(thr)) ? thr * 100 / all : NaN;
}
/* 图层当前着色模式的档位定义 / 色板 */
function gridBands(L) {
  return GRID_MODES[L && L.bandMode ? L.bandMode : 'rsrp'].bands;
}
function gridFill(L) {
  return GRID_MODES[L && L.bandMode ? L.bandMode : 'rsrp'].fill;
}

/* 行级过滤是否开启：用户筛选条件或小区单选任一存在即开启。
   rebuildBuckets / 选区统计 / 场景统计等处的 hasFilter 关口统一走这里，
   否则只有小区单选、没有筛选条件时关口会跳过 matchConds。 */
function rowFilterOn(L) {
  return !!((L.filters && L.filters.length) || (L && L.cellSel));
}
/* 小区单选用名称列缓存：ds.columnText 自带列缓存，层上再记一份引用与列名，
   避免 matchConds 每行都做 indexOf 查列。 */
function cellNameArr(L) {
  if (!L || !L.cellSel || !L.ds) return null;
  if (L._cellArr && L._cellArrCol === L.cellSel.col) return L._cellArr;
  var a = null;
  try { a = L.ds.columnText(L.cellSel.col); } catch (e) { a = null; }
  L._cellArr = a;
  L._cellArrCol = L.cellSel.col;
  return a;
}

function matchConds(L, i) {
  /* 小区单选（1107e 栅格模块）：与 L.filters 是两路独立的判定，互不覆盖。
     先判小区再判筛选条件；清除单选只删 L.cellSel，原筛选一字不动。 */
  if (L.cellSel) {
    var ca = cellNameArr(L);
    if (!ca || ca[i] !== L.cellSel.val) return false;
  }
  for (var f = 0; f < L.filters.length; f++) {
    var ft = L.filters[f];
    if (ft.colIdx === undefined) {
      ft.colIdx = L.ds.columns.indexOf(ft.field);
      ft.isNum = !!L.ds.num[ft.field];
      /* 文本条件整列取一次（columnText 自带列缓存、引号感知）：原来是每行 cells(i) 重切整行，
         12 万行单条件实测 560ms → 5ms；多条件、栅格百万行筛选同样受益 */
      ft._txt = (!ft.isNum && ft.colIdx >= 0) ? (L.ds.columnText(ft.field) || null) : null;
    }
    var v;
    if (ft.isNum) v = L.ds.num[ft.field][i];
    else if (ft._txt) v = ft._txt[i];
    else v = ft.colIdx >= 0 ? L.ds.cells(i)[ft.colIdx] : '';
    if (ft.op === 'between') {
      var nv = Number(v);
      if (!isFinite(nv)) return false;
      if (ft.v1 !== null && nv < ft.v1) return false;
      if (ft.v2 !== null && nv > ft.v2) return false;
    } else if (ft.op === 'eq') {
      if (String(v) !== ft.s) return false;
    } else if (ft.op === 'ne') {
      if (String(v) === ft.s) return false;
    } else if (ft.op === 'gt') {
      if (!(Number(v) > ft.v1)) return false;
    } else if (ft.op === 'lt') {
      if (!(Number(v) < ft.v1)) return false;
    } else if (ft.op === 'contains') {
      if (String(v).indexOf(ft.s) < 0) return false;
    }
  }
  return true;
}

/* 边界多边形的筛选判定：与 matchConds 同一套 op 语义，取值走 pg.props（边界层没有 ds）。
   ft 上的 colIdx/isNum 缓存是 ds 专用的，这里不用、也不写。 */
function matchVecConds(pg, filters) {
  var props = (pg && pg.props) || {};
  for (var f = 0; f < filters.length; f++) {
    var ft = filters[f];
    var v = props[ft.field];
    if (v == null) v = '';
    if (ft.op === 'between') {
      var nv = Number(v);
      if (!isFinite(nv)) return false;
      if (ft.v1 !== null && nv < ft.v1) return false;
      if (ft.v2 !== null && nv > ft.v2) return false;
    } else if (ft.op === 'eq') {
      if (String(v) !== ft.s) return false;
    } else if (ft.op === 'ne') {
      if (String(v) === ft.s) return false;
    } else if (ft.op === 'gt') {
      if (!(Number(v) > ft.v1)) return false;
    } else if (ft.op === 'lt') {
      if (!(Number(v) < ft.v1)) return false;
    } else if (ft.op === 'contains') {
      if (String(v).indexOf(ft.s) < 0) return false;
    }
  }
  return true;
}

/* ---- 栅格行口径（面板统计 / 场景统计 / 导出共用，#4/#5/#6 统一口径） ---- */
/* 有效着色模式：按全局选择，缺字段的图层按 RSRP→SINR→覆盖率顺序回退（#9：
   只有 SINR / 只有覆盖率列的文件也能成图，不再全行掉档变死图层） */
function gridModeOf(L) {
  var want = STATE.gridColorMode;
  var hasR = !!L.ds.num[L.rsrpCol], hasS = !!L.ds.num[L.sinrCol];
  var hasC = !!(L.ds.num[L.cntCol] && L.ds.num[(L.rat === '5G' ? L.cnt105Col : L.cnt110Col)]);
  if (want === 'rsrp' && hasR) return 'rsrp';
  if (want === 'sinr' && hasS) return 'sinr';
  if (want === 'cov' && hasC) return 'cov';
  if (hasR) return 'rsrp';
  if (hasS) return 'sinr';
  if (hasC) return 'cov';
  return want;
}
/* 单行在指定模式下的档位：-1 = 该模式下无有效值 */
function gridRowBand(L, i, mode) {
  var ds = L.ds;
  if (mode === 'sinr') {
    var s = ds.num[L.sinrCol];
    return s ? bandOfSINR(s[i]) : -1;
  }
  if (mode === 'cov') {
    var ca = ds.num[L.cntCol], ct = ds.num[(L.rat === '5G' ? L.cnt105Col : L.cnt110Col)];
    if (!ca || !ct) return -1;
    var a = ca[i], t = ct[i];
    return (isFinite(a) && isFinite(t) && a > 0) ? bandOfCov(t * 100 / a) : -1;
  }
  var r = ds.num[L.rsrpCol];
  return r ? bandOf(r[i]) : -1;
}
/* 单行是否带任一有效指标值（与 stCompute 的 _has 同口径）：RSRP/SINR 任一有限，
   或采样总数与门限数同有限。面板统计的「栅格点数」与场景统计的 total 都认这一条 */
function gridRowHas(L, i) {
  var ds = L.ds, r = ds.num[L.rsrpCol], s = ds.num[L.sinrCol];
  if (r && isFinite(r[i])) return true;
  if (s && isFinite(s[i])) return true;
  var ca = ds.num[L.cntCol], ct = ds.num[(L.rat === '5G' ? L.cnt105Col : L.cnt110Col)];
  return !!(ca && ct && isFinite(ca[i]) && isFinite(ct[i]));
}

function rebuildBuckets(L, skipGL) {
  var ds = L.ds, n = ds.n;
  var cityOk = (L.citySel !== '*' && L.cityIdx);
  var cityWant = cityOk ? parseInt(L.citySel, 10) : -1;

  /* 着色模式：全局选择，字段缺失的图层按 RSRP→SINR→覆盖率回退（gridModeOf，#9） */
  var modeWant = STATE.gridColorMode;
  var mode = gridModeOf(L);
  var rsrp = (mode === 'rsrp') ? ds.num[L.rsrpCol] : null;
  var sinr = (mode === 'sinr') ? ds.num[L.sinrCol] : null;
  var cntAll = (mode === 'cov') ? ds.num[L.cntCol] : null;
  /* 覆盖率门限分制式：5G 用 cnt105，4G/未知用 cnt110 */
  var cntThr = (mode === 'cov') ? ds.num[(L.rat === '5G' ? L.cnt105Col : L.cnt110Col)] : null;
  L.bandMode = mode;
  /* 被回退过：下拉选的是 SINR，这层却按 RSRP 上色。图层条目上会标出来，
     否则同一张图上两套配色、图例只解释一套，看着像数据坏了 */
  L.bandFallback = (mode !== modeWant);
  L.bandCount = bandCountOf(mode);
  var bfn = mode === 'sinr' ? bandOfSINR : (mode === 'cov' ? bandOfCov : bandOf);
  var nb = L.bandCount;
  /* 1229f C5：恢复窗口 mx/my 仍为 null 时不分桶——旧写法把全部行入桶，
     投影完成前点选/绘制拿桶里的行去读 null 坐标 */
  if (!L.mx || !L.my) {
    L.buckets = []; L.counts = [];
    for (var _nb0 = 0; _nb0 < nb; _nb0++) { L.buckets.push(new Uint32Array(0)); L.counts.push(0); }
    L.total = 0;
    return;
  }

  var counts = [], pos = [], bi;
  for (bi = 0; bi < nb; bi++) { counts.push(0); pos.push(0); }
  var i;
  var hasFilter = rowFilterOn(L);
  /* 每行档位缓存：-1 = 未通过（预筛/筛选落选）或该模式下无有效值，>=0 = 档位号。
     初值 fill(-1) 让所有 continue 掉的行自然落选，第二遍直接按 bbuf 写桶，
     不再维护一个百万长度的 JS 中间数组 sel */
  var bbuf = new Int8Array(n);
  bbuf.fill(-1);
  var selCount = 0;

  for (i = 0; i < n; i++) {
    if (L.mx && (!isFinite(L.mx[i]) || !isFinite(L.my[i]))) continue;
    if (cityOk && L.cityIdx[i] !== cityWant) continue;
    if (hasFilter && !matchConds(L, i)) continue;
    var v;
    if (mode === 'sinr') v = sinr[i];
    else if (mode === 'cov') v = cntAll[i] > 0 ? cntThr[i] * 100 / cntAll[i] : NaN;
    else v = rsrp ? rsrp[i] : NaN;
    var b = bfn(v);
    if (b < 0) continue;
    bbuf[i] = b;
    counts[b]++;
    selCount++;
  }
  var bufs = [];
  for (var b2 = 0; b2 < nb; b2++) bufs.push(new Uint32Array(counts[b2]));
  for (var i2 = 0; i2 < n; i2++) {
    var b3 = bbuf[i2];
    if (b3 < 0) continue;
    bufs[b3][pos[b3]++] = i2;
  }
  L.buckets = bufs;
  L.counts = counts;
  L.total = selCount;
  /* 栅格：构建 WebGL 实例缓冲（失败则保持 L.glOk=false，走 Canvas 回退） */
  if (L.kind === 'grid' && !skipGL) { try { buildGridGL(L); } catch (e) { L.glOk = false; } }
}

/* ---- 图层包围盒 ---- */
function layerBox(L) {
  if (!L.mx) return null;
  var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  var n = L.ds.n;
  for (var i = 0; i < n; i++) {
    var x = L.mx[i], y = L.my[i];
    if (!isFinite(x) || !isFinite(y)) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (minX > maxX) return null;
  return [minX, minY, maxX, maxY];
}

/* ============================ 7. 状态 ============================ */

var STATE = {
  tk: '',
  sub: 'random',
  keys: [],
  base: 'amapVec',   /* 默认高德矢量：免密钥，配套开启坐标纠偏 */
  crsMode: 1,             /* 默认纠偏：底图默认高德（GCJ-02），数据 WGS84 需正向转换 */
  beamW: 65,
  siteR: 34,
  siteColor: 'single',
  bandStyle: false,          /* 按频段样式（颜色/半径/波束角查 BAND_STYLE 表） */
  gridColorMode: 'rsrp',   /* 栅格着色：rsrp | sinr | cov（字段缺失的图层自动回退 rsrp） */
  bandFilter: new Set(),   /* 栅格图例点选过滤：空=不过滤，否则只画集合内的档（其余完全隐藏，1229a），可多选 */
  bandFilterMode: null,    /* 1229b B3：档位过滤所属指标模式（rsrp/sinr/cov），档位号跨模式含义不同，只过滤同模式层 */
  siteGroupFilter: new Set(), /* 工参图例点选过滤：空=全部，否则只画集合内的 group（频段名/rat/indoor），可多选 */
  statLabel: false,        /* 把场景统计结果（覆盖率）直接标在地图上 */
  cityFilter: '*',         /* 顶部城市按钮：'*'=全疆，或 CityID 字符串 */
  pin: null,
  fastDraw: false,
  navigating: false,          /* 缩放/平移动画中：只画快速圆点，停稳后再画全扇区 */
  tool: '',                /* '' | 'measure' | 'select' | 'poly' */
  measPts: [], measCursor: null, measDone: false, measKind: '',
  lastResult: '',
  selBox: null, selDrag: null, selStats: null,
  polyPts: [], polyCursor: null, polyDone: false,
  selCircle: null, selCircleDrag: null,
  coordPick: null,
  busy: false
};

/* ---- 密钥持久化 ---- */
function lsGet(k, d) {
  try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; }
}
function lsSet(k, v) {
  try { localStorage.setItem(k, v); } catch (e) { }
}
function lsDel(k) {
  try { localStorage.removeItem(k); } catch (e) { }
}
function loadKeys() {
  var arr = [];
  try { arr = JSON.parse(lsGet('tdt_keys', '[]')) || []; } catch (e) { arr = []; }
  if (!Array.isArray(arr)) arr = [];
  arr = arr.filter(function (x) { return typeof x === 'string' && x.trim(); });
  var legacy = lsGet('tdt_tk', '');
  if (legacy && arr.indexOf(legacy) < 0) arr.push(legacy);
  STATE.keys = arr;
  var act = lsGet('tdt_tk_active', '');
  STATE.tk = (act && arr.indexOf(act) >= 0) ? act : (arr.length ? arr[0] : '');
  /* 子域固定随机：天地图 t0~t7 负载均衡，浏览器对单域名并发有限制，
     随机挑子域就是最优解；手动固定仅排障时有用，没必要常驻 */
  STATE.sub = 'random';
}
function persistKeys() {
  lsSet('tdt_keys', JSON.stringify(STATE.keys));
  lsSet('tdt_tk_active', STATE.tk);
}
/* 密钥掩码：前 8 位 + ***** */
function maskKey(k) {
  if (!k) return '';
  return (k.length > 8 ? k.slice(0, 8) : k.slice(0, 3)) + '*****';
}


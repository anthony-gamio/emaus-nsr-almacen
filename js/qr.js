/**
 * Generador de Códigos QR 100% offline en JavaScript puro (ISO/IEC 18004 Modelo 2, ECC M).
 * Soporta versiones 1 a 10 (hasta ~213 bytes UTF-8) y genera SVG nítido para pantalla e impresión.
 */
(function (global) {
  'use strict';

  // Capacidad ECC Level M: [version, dataCodewords, ecCodewordsPerBlock, numBlocks]
  var ECC_M_TABLE = [
    null,
    [1, 16, 10, 1],
    [2, 28, 16, 1],
    [3, 44, 26, 1],
    [4, 64, 18, 2],
    [5, 86, 24, 2],
    [6, 108, 16, 4],
    [7, 124, 18, 4],
    [8, 154, 22, 4],
    [9, 182, 22, 5],
    [10, 216, 26, 5]
  ];

  function toUtf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return Array.from(new TextEncoder().encode(str));
    }
    var utf8 = unescape(encodeURIComponent(str));
    var out = [];
    for (var i = 0; i < utf8.length; i++) out.push(utf8.charCodeAt(i));
    return out;
  }

  function reedSolomonDivisor(degree) {
    var res = new Array(degree).fill(0);
    res[degree - 1] = 1;
    var root = 1;
    for (var i = 0; i < degree; i++) {
      for (var j = 0; j < degree; j++) {
        res[j] = gfMul(res[j], root);
        if (j + 1 < degree) res[j] ^= res[j + 1];
      }
      root = gfMul(root, 0x02);
    }
    return res;
  }

  function gfMul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }

  function reedSolomonRemainder(data, divisor) {
    var res = new Array(divisor.length).fill(0);
    for (var i = 0; i < data.length; i++) {
      var factor = data[i] ^ res.shift();
      res.push(0);
      for (var j = 0; j < divisor.length; j++) {
        res[j] ^= gfMul(divisor[j], factor);
      }
    }
    return res;
  }

  function appendBits(arr, val, len) {
    for (var i = len - 1; i >= 0; i--) arr.push((val >>> i) & 1);
  }

  function alignmentPositions(ver) {
    if (ver === 1) return [];
    var numAlign = Math.floor(ver / 7) + 2;
    var step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (numAlign * 2 - 2)) * 2;
    var res = [6];
    for (var pos = ver * 4 + 10; res.length < numAlign; pos -= step) {
      res.splice(1, 0, pos);
    }
    return res;
  }

  function encodeQR(text) {
    var bytes = toUtf8Bytes(String(text || ''));
    var ver = 0;
    for (var v = 1; v < ECC_M_TABLE.length; v++) {
      var capBits = ECC_M_TABLE[v][1] * 8;
      var ccBits = v >= 10 ? 16 : 8;
      var reqBits = 4 + ccBits + bytes.length * 8;
      if (reqBits <= capBits) {
        ver = v;
        break;
      }
    }
    if (!ver) {
      throw new Error('Texto demasiado largo para QR (máx. ~213 bytes).');
    }

    var spec = ECC_M_TABLE[ver];
    var dataCapBytes = spec[1];
    var ecPerBlock = spec[2];
    var numBlocks = spec[3];

    var bb = [];
    appendBits(bb, 4, 4); // Modo Byte (0100)
    appendBits(bb, bytes.length, ver >= 10 ? 16 : 8);
    for (var i = 0; i < bytes.length; i++) appendBits(bb, bytes[i], 8);

    var capBitsTotal = dataCapBytes * 8;
    appendBits(bb, 0, Math.min(4, capBitsTotal - bb.length));
    while (bb.length % 8 !== 0) bb.push(0);
    for (var pad = 0xEC; bb.length < capBitsTotal; pad ^= 0xEC ^ 0x11) {
      appendBits(bb, pad, 8);
    }

    var dataCodewords = new Array(dataCapBytes).fill(0);
    for (var b = 0; b < bb.length; b++) {
      dataCodewords[b >>> 3] |= bb[b] << (7 - (b & 7));
    }

    // Dividir en bloques y calcular ECC
    var numShortBlocks = numBlocks - (dataCapBytes % numBlocks);
    var shortBlockLen = Math.floor(dataCapBytes / numBlocks);
    var divisor = reedSolomonDivisor(ecPerBlock);
    var blocks = [];
    var idx = 0;
    for (var bi = 0; bi < numBlocks; bi++) {
      var len = shortBlockLen + (bi >= numShortBlocks ? 1 : 0);
      var dat = dataCodewords.slice(idx, idx + len);
      idx += len;
      var ecc = reedSolomonRemainder(dat, divisor);
      blocks.push({ dat: dat, ecc: ecc });
    }

    var allCodewords = [];
    var maxDatLen = shortBlockLen + (numShortBlocks < numBlocks ? 1 : 0);
    for (var j = 0; j < maxDatLen; j++) {
      for (var k = 0; k < numBlocks; k++) {
        if (j < blocks[k].dat.length) allCodewords.push(blocks[k].dat[j]);
      }
    }
    for (var e = 0; e < ecPerBlock; e++) {
      for (var k2 = 0; k2 < numBlocks; k2++) {
        allCodewords.push(blocks[k2].ecc[e]);
      }
    }

    var size = ver * 4 + 17;
    var modules = [];
    var isFunction = [];
    for (var r = 0; r < size; r++) {
      modules.push(new Array(size).fill(false));
      isFunction.push(new Array(size).fill(false));
    }

    function setFunc(x, y, dark) {
      modules[y][x] = !!dark;
      isFunction[y][x] = true;
    }

    function drawFinder(cx, cy) {
      for (var dy = -4; dy <= 4; dy++) {
        for (var dx = -4; dx <= 4; dx++) {
          var xx = cx + dx, yy = cy + dy;
          if (xx >= 0 && xx < size && yy >= 0 && yy < size) {
            var dist = Math.max(Math.abs(dx), Math.abs(dy));
            setFunc(xx, yy, dist !== 2 && dist !== 4);
          }
        }
      }
    }

    function drawAlign(cx, cy) {
      for (var dy = -2; dy <= 2; dy++) {
        for (var dx = -2; dx <= 2; dx++) {
          setFunc(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }

    // Timing patterns
    for (var t = 0; t < size; t++) {
      setFunc(6, t, t % 2 === 0);
      setFunc(t, 6, t % 2 === 0);
    }

    // Finder patterns
    drawFinder(3, 3);
    drawFinder(size - 4, 3);
    drawFinder(3, size - 4);

    // Alignment patterns
    var alignPos = alignmentPositions(ver);
    for (var ai = 0; ai < alignPos.length; ai++) {
      for (var aj = 0; aj < alignPos.length; aj++) {
        var skip = (ai === 0 && aj === 0) ||
                   (ai === 0 && aj === alignPos.length - 1) ||
                   (ai === alignPos.length - 1 && aj === 0);
        if (!skip) drawAlign(alignPos[ai], alignPos[aj]);
      }
    }

    // Version info (v >= 7)
    if (ver >= 7) {
      var vRem = ver;
      for (var vi = 0; vi < 12; vi++) vRem = (vRem << 1) ^ ((vRem >>> 11) * 0x1F25);
      var vBits = (ver << 12) | vRem;
      for (var vb = 0; vb < 18; vb++) {
        var darkV = ((vBits >>> vb) & 1) !== 0;
        var a = Math.floor(vb / 3);
        var b2 = size - 11 + (vb % 3);
        setFunc(b2, a, darkV);
        setFunc(a, b2, darkV);
      }
    }

    function drawFormat(mask) {
      // ECC M = 00
      var data = (0 << 3) | mask;
      var rem = data;
      for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var bits = ((data << 10) | rem) ^ 0x5412;

      for (var i1 = 0; i1 <= 5; i1++) setFunc(8, i1, ((bits >>> i1) & 1) !== 0);
      setFunc(8, 7, ((bits >>> 6) & 1) !== 0);
      setFunc(8, 8, ((bits >>> 7) & 1) !== 0);
      setFunc(7, 8, ((bits >>> 8) & 1) !== 0);
      for (var i2 = 9; i2 < 15; i2++) setFunc(14 - i2, 8, ((bits >>> i2) & 1) !== 0);

      for (var i3 = 0; i3 < 8; i3++) setFunc(size - 1 - i3, 8, ((bits >>> i3) & 1) !== 0);
      for (var i4 = 8; i4 < 15; i4++) setFunc(8, size - 15 + i4, ((bits >>> i4) & 1) !== 0);
      setFunc(8, size - 8, true);
    }

    drawFormat(0);

    // Colocar bits en zigzag
    var bitIdx = 0;
    var totalBits = allCodewords.length * 8;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j2 = 0; j2 < 2; j2++) {
          var x = right - j2;
          var upward = ((right + 1) & 2) === 0;
          var y = upward ? size - 1 - vert : vert;
          if (!isFunction[y][x] && bitIdx < totalBits) {
            modules[y][x] = ((allCodewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) !== 0;
            bitIdx++;
          }
        }
      }
    }

    function applyMask(mask) {
      for (var y = 0; y < size; y++) {
        for (var x = 0; x < size; x++) {
          if (isFunction[y][x]) continue;
          var inv = false;
          switch (mask) {
            case 0: inv = (x + y) % 2 === 0; break;
            case 1: inv = y % 2 === 0; break;
            case 2: inv = x % 3 === 0; break;
            case 3: inv = (x + y) % 3 === 0; break;
            case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
            case 5: inv = ((x * y) % 2 + (x * y) % 3) === 0; break;
            case 6: inv = ((x * y) % 2 + (x * y) % 3) % 2 === 0; break;
            case 7: inv = ((x + y) % 2 + (x * y) % 3) % 2 === 0; break;
          }
          if (inv) modules[y][x] = !modules[y][x];
        }
      }
    }

    function penaltyScore() {
      var score = 0;
      for (var y = 0; y < size; y++) {
        var runColor = false, runLen = 0;
        for (var x = 0; x < size; x++) {
          if (modules[y][x] === runColor) {
            runLen++;
            if (runLen === 5) score += 3;
            else if (runLen > 5) score += 1;
          } else {
            runColor = modules[y][x];
            runLen = 1;
          }
        }
      }
      for (var x2 = 0; x2 < size; x2++) {
        var rc2 = false, rl2 = 0;
        for (var y2 = 0; y2 < size; y2++) {
          if (modules[y2][x2] === rc2) {
            rl2++;
            if (rl2 === 5) score += 3;
            else if (rl2 > 5) score += 1;
          } else {
            rc2 = modules[y2][x2];
            rl2 = 1;
          }
        }
      }
      for (var y3 = 0; y3 < size - 1; y3++) {
        for (var x3 = 0; x3 < size - 1; x3++) {
          var c = modules[y3][x3];
          if (c === modules[y3][x3 + 1] && c === modules[y3 + 1][x3] && c === modules[y3 + 1][x3 + 1]) {
            score += 3;
          }
        }
      }
      return score;
    }

    var bestMask = 0;
    var bestPenalty = Infinity;
    for (var m = 0; m < 8; m++) {
      applyMask(m);
      drawFormat(m);
      var p = penaltyScore();
      if (p < bestPenalty) {
        bestPenalty = p;
        bestMask = m;
      }
      applyMask(m);
    }
    applyMask(bestMask);
    drawFormat(bestMask);

    return { size: size, modules: modules };
  }

  function toSvg(text, pxSize) {
    var qr = encodeQR(text);
    var border = 2;
    var vb = qr.size + border * 2;
    var parts = [];
    for (var y = 0; y < qr.size; y++) {
      for (var x = 0; x < qr.size; x++) {
        if (qr.modules[y][x]) {
          parts.push('M' + (x + border) + ',' + (y + border) + 'h1v1h-1z');
        }
      }
    }
    var sz = pxSize || 160;
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + sz + '" height="' + sz + '" viewBox="0 0 ' + vb + ' ' + vb + '" shape-rendering="crispEdges">' +
           '<rect width="' + vb + '" height="' + vb + '" fill="#FFFFFF"/>' +
           '<path d="' + parts.join('') + '" fill="#0F172A"/>' +
           '</svg>';
  }

  global.EmausQR = { encode: encodeQR, toSvg: toSvg };
})(window);

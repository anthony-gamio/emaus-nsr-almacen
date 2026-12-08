(function (global) {
  'use strict';

  var Store = global.EmausStore;
  var QR = global.EmausQR;

  var ui = {
    view: 'resumen',
    selectedCaja: null,
    cajaFilter: 'ALL',
    cajaSearch: '',
    catSearch: '',
    catFilterCat: 'ALL',
    catFilterNat: 'ALL',
    catFilterSem: 'ALL',
    centroTab: 'qr',
    authTab: 'login', // 'login' | 'donar'
    installPrompt: null
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(msg, isErr) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.style.background = isErr ? '#991B1B' : '#0F172A';
    el.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.add('hidden'); }, 3400);
  }

  function badgeForEstado(est) {
    if (!est || est === 'OK') return '<span class="badge ok">OK</span>';
    if (['PREPARAR_URGENTE', 'COMPRAR_URGENTE', 'PEDIR', 'NO_ENCONTRADO'].indexOf(est) !== -1) {
      return '<span class="badge danger">' + esc(est.replace(/_/g, ' ')) + '</span>';
    }
    return '<span class="badge warn">' + esc(est.replace(/_/g, ' ')) + '</span>';
  }

  function badgeForSemaforo(sem) {
    if (sem === 'OK') return '<span class="badge ok">OK</span>';
    if (sem === 'FALTANTE') return '<span class="badge danger">FALTANTE</span>';
    if (sem === 'EXCESO') return '<span class="badge warn">EXCESO</span>';
    return '<span class="badge info">PENDIENTE REQ</span>';
  }

  function openModal(title, bodyHtml) {
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-body').innerHTML = bodyHtml;
    document.getElementById('modal-backdrop').classList.remove('hidden');
  }

  function closeModal() {
    document.getElementById('modal-backdrop').classList.add('hidden');
  }

  function canEditReq() {
    var ses = Store.state.session;
    return ses && !ses.isPublicDonor && (ses.rol === 'COORDINADOR' || ses.rol === 'LOGISTICA');
  }

  function isCoord() {
    var ses = Store.state.session;
    return ses && !ses.isPublicDonor && ses.rol === 'COORDINADOR';
  }

  function parseHashRoute() {
    var h = (global.location.hash || '').replace(/^#/, '');
    var m = h.match(/^\/caja\/(CAJ-\d{2})$/i);
    if (m) {
      ui.view = 'cajas';
      ui.selectedCaja = m[1].toUpperCase();
    }
  }

  // --- Render principal ---
  function render() {
    var ses = Store.getStoredSession();
    var authEl = document.getElementById('auth-screen');
    var appEl = document.getElementById('app-shell');

    if (!ses) {
      authEl.classList.remove('hidden');
      appEl.classList.add('hidden');
      renderAuth();
      return;
    }

    authEl.classList.add('hidden');
    appEl.classList.remove('hidden');
    renderTopbar();
    renderNav();

    if (ses.isPublicDonor) {
      renderPublicDonorView();
      return;
    }

    if (ui.view === 'resumen') renderResumen();
    else if (ui.view === 'cajas') renderCajas();
    else if (ui.view === 'catalogo') renderCatalogo();
    else if (ui.view === 'donaciones') renderDonaciones();
    else if (ui.view === 'centro') renderCentro();
    else renderResumen();
  }

  function renderAuth() {
    var pill = document.getElementById('auth-mode-pill');
    var hint = document.getElementById('auth-demo-hint');
    if (Store.state.mode === 'supabase') {
      pill.textContent = 'Conectado a Supabase Tiempo Real';
      pill.className = 'mode-pill online';
      hint.classList.add('hidden');
    } else {
      pill.textContent = 'Modo Local / Demo Viva';
      pill.className = 'mode-pill demo';
      hint.classList.remove('hidden');
    }

    var loginTab = document.getElementById('auth-panel-login');
    var donarTab = document.getElementById('auth-panel-donar');
    document.getElementById('btn-tab-login').className = ui.authTab === 'login' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm';
    document.getElementById('btn-tab-donar').className = ui.authTab === 'donar' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm';

    if (ui.authTab === 'login') {
      loginTab.classList.remove('hidden');
      donarTab.classList.add('hidden');
    } else {
      loginTab.classList.add('hidden');
      donarTab.classList.remove('hidden');
    }
  }

  function renderTopbar() {
    var ses = Store.state.session;
    var pill = document.getElementById('top-mode-pill');
    pill.textContent = Store.state.mode === 'supabase' ? 'En vivo (Supabase)' : 'Modo Local';
    pill.className = Store.state.mode === 'supabase' ? 'mode-pill online' : 'mode-pill demo';

    var userChip = document.getElementById('top-user-chip');
    userChip.textContent = ses.isPublicDonor ? 'Portal Donante' : (ses.nombre + ' (' + ses.rol + ')');

    var installBtn = document.getElementById('btn-install-pwa');
    if (ui.installPrompt) installBtn.classList.remove('hidden');
    else installBtn.classList.add('hidden');
  }

  function renderNav() {
    var ses = Store.state.session;
    var sidebar = document.getElementById('sidebar-nav');
    var bnav = document.getElementById('bottom-nav');

    if (ses.isPublicDonor) {
      sidebar.classList.add('hidden');
      bnav.classList.add('hidden');
      return;
    }
    sidebar.classList.remove('hidden');
    bnav.classList.remove('hidden');

    var btns = document.querySelectorAll('[data-nav]');
    btns.forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-nav') === ui.view);
    });
  }

  // --- VISTA 1: Resumen & Semáforo ---
  function renderResumen() {
    var main = document.getElementById('main-content');
    var cfg = Store.state.config;
    var skus = Store.computeAllSkusWithCalc();
    var okCount = skus.filter(function (s) { return s.semaforo === 'OK'; }).length;
    var faltCount = skus.filter(function (s) { return s.semaforo === 'FALTANTE'; }).length;
    var pendReqCount = skus.filter(function (s) { return s.semaforo === 'PENDIENTE_REQ'; }).length;
    var alertStock = Store.state.stock.filter(function (l) { return l.estado_hallazgo && l.estado_hallazgo !== 'OK'; });

    var urgentes = alertStock.filter(function (l) {
      return ['PREPARAR_URGENTE', 'COMPRAR_URGENTE', 'PEDIR', 'POR_IMPRIMIR_CONFIRMAR', 'COMPRADO_EN_ESPERA', 'POR_INVENTARIAR_TBD', 'POR_CONTAR', 'NO_ENCONTRADO'].indexOf(l.estado_hallazgo) !== -1;
    });

    var editable = canEditReq();
    var html = '' +
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Parámetros del Retiro Activo</h2>' +
          '<span class="badge info">' + esc(cfg.nombre_retiro) + '</span>' +
        '</div>' +
        '<div class="form-row cols-3">' +
          '<div class="field"><label>Caminantes (prom. 50-60)</label><input id="inp-cam" type="number" min="0" value="' + esc(cfg.caminantes_base) + '" ' + (editable ? '' : 'disabled') + '></div>' +
          '<div class="field"><label>Servidores</label><input id="inp-srv" type="number" min="0" value="' + esc(cfg.servidores_base) + '" ' + (editable ? '' : 'disabled') + '></div>' +
          '<div class="field" style="display:flex;align-items:flex-end;">' +
            (editable ? '<button id="btn-save-params" class="btn btn-primary" style="width:100%">Actualizar Cálculo</button>' : '<span class="badge info">Solo lectura para tu rol</span>') +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="kpi-grid">' +
        '<div class="kpi ok"><div class="kpi-label">SKUs Completos (OK)</div><div class="kpi-val">' + okCount + '</div></div>' +
        '<div class="kpi danger"><div class="kpi-label">Faltantes Calculados</div><div class="kpi-val">' + faltCount + '</div></div>' +
        '<div class="kpi warn"><div class="kpi-label">Alertas en Cajas</div><div class="kpi-val">' + alertStock.length + '</div></div>' +
        '<div class="kpi"><div class="kpi-label">Req. Por Definir</div><div class="kpi-val">' + pendReqCount + '</div></div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Pendientes Prioritarios de Conteo y Reposición (' + urgentes.length + ')</h2>' +
          '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.goView(\'cajas\')">Ver 16 Cajas</button>' +
        '</div>' +
        '<div class="table-wrap"><table><thead><tr><th>Caja</th><th>Ítem</th><th>Estado</th><th>Stock</th><th>Detalle</th><th></th></tr></thead><tbody>' +
        urgentes.slice(0, 20).map(function (ln) {
          var sk = Store.state.padron.find(function (p) { return p.id_sku === ln.id_sku; }) || {};
          var cj = Store.state.cajas.find(function (c) { return c.id_caja === ln.id_caja; }) || {};
          return '<tr>' +
            '<td><strong>' + esc(ln.id_caja) + '</strong><br><small style="color:var(--muted)">' + esc(cj.nombre_caja || '') + '</small></td>' +
            '<td><strong>' + esc(sk.descripcion_canonica || ln.id_sku) + '</strong><br><small style="color:var(--muted)">' + esc(sk.atributo_variante || '') + '</small></td>' +
            '<td>' + badgeForEstado(ln.estado_hallazgo) + '</td>' +
            '<td><strong>' + esc(ln.stock_disponible) + '</strong> ' + esc(sk.um_estandar || '') + '</td>' +
            '<td><small>' + esc(ln.por_verificar || ln.desglose_original || (ln.stock_no_encontrado > 0 ? ('No encontrado: ' + ln.stock_no_encontrado) : '')) + '</small></td>' +
            '<td><button class="btn btn-outline btn-sm" onclick="window.EmausUI.openBox(\'' + esc(ln.id_caja) + '\')">Abrir caja</button></td>' +
          '</tr>';
        }).join('') +
        '</tbody></table></div>' +
      '</div>';

    main.innerHTML = html;
    var btnSave = document.getElementById('btn-save-params');
    if (btnSave) {
      btnSave.addEventListener('click', async function () {
        try {
          await Store.updateRetiroParams(cfg.nombre_retiro, document.getElementById('inp-cam').value, document.getElementById('inp-srv').value);
          toast('Parámetros del retiro actualizados.');
          renderResumen();
        } catch (err) { toast(err.message, true); }
      });
    }
  }

  // --- VISTA 2: 16 Cajas + Conteo Rápido ---
  function renderCajas() {
    var main = document.getElementById('main-content');
    if (ui.selectedCaja) {
      renderCajaDetalle(ui.selectedCaja);
      return;
    }

    var cards = Store.state.cajas.map(function (c) {
      var lines = Store.state.stock.filter(function (l) { return l.id_caja === c.id_caja; });
      var disp = lines.reduce(function (a, l) { return a + Number(l.stock_disponible || 0); }, 0);
      var alerts = lines.filter(function (l) { return l.estado_hallazgo && l.estado_hallazgo !== 'OK'; }).length;
      return '' +
        '<div class="box-card" onclick="window.EmausUI.openBox(\'' + esc(c.id_caja) + '\')" style="cursor:pointer">' +
          '<div style="display:flex;justify-content:space-between;align-items:center">' +
            '<span class="badge info">' + esc(c.id_caja) + '</span>' +
            (alerts > 0 ? '<span class="badge warn">' + alerts + ' alertas</span>' : '<span class="badge ok">Sin alertas</span>') +
          '</div>' +
          '<div style="font-size:1.05rem;font-weight:800;color:var(--primary)">' + esc(c.nombre_caja) + '</div>' +
          '<div style="font-size:0.8rem;color:var(--muted)">Área: ' + esc(c.area_retiro) + '</div>' +
          '<div style="display:flex;justify-content:space-between;font-size:0.82rem;margin-top:4px;padding-top:8px;border-top:1px solid var(--border)">' +
            '<span><strong>' + lines.length + '</strong> ítems</span>' +
            '<span><strong>' + disp + '</strong> unid. disp.</span>' +
          '</div>' +
        '</div>';
    }).join('');

    main.innerHTML = '' +
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Las 16 Cajas Físicas del Almacén</h2>' +
          '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.goCentro(\'qr\')">Imprimir QRs</button>' +
        '</div>' +
        '<p style="margin:0 0 12px;font-size:0.86rem;color:var(--muted)">Toca cualquier caja para contar físicamente, revisar retornables post-retiro o resolver pendientes.</p>' +
        '<div class="grid-boxes">' + cards + '</div>' +
      '</div>';
  }

  function renderCajaDetalle(idCaja) {
    var main = document.getElementById('main-content');
    var caja = Store.state.cajas.find(function (c) { return c.id_caja === idCaja; });
    if (!caja) {
      ui.selectedCaja = null;
      renderCajas();
      return;
    }

    var lines = Store.state.stock.filter(function (l) { return l.id_caja === idCaja; }).map(function (l) {
      var sk = Store.state.padron.find(function (p) { return p.id_sku === l.id_sku; }) || {};
      return Object.assign({}, l, { skuObj: sk });
    });

    var filtered = lines.filter(function (l) {
      if (ui.cajaFilter === 'ALERTS' && l.estado_hallazgo === 'OK') return false;
      if (ui.cajaFilter === 'RET' && !(l.skuObj.naturaleza || '').startsWith('RET')) return false;
      if (ui.cajaSearch) {
        var q = ui.cajaSearch.toLowerCase();
        var hay = (l.id_sku + ' ' + (l.skuObj.descripcion_canonica || '') + ' ' + (l.skuObj.atributo_variante || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var rowsHtml = filtered.map(function (l) {
      var sk = l.skuObj;
      return '' +
        '<tr>' +
          '<td><code>' + esc(l.id_sku) + '</code><br><small style="color:var(--muted)">' + esc((sk.naturaleza || '').split(' - ')[0]) + '</small></td>' +
          '<td><strong>' + esc(sk.descripcion_canonica || l.descripcion || l.id_sku) + '</strong>' +
            (sk.atributo_variante ? '<br><small style="color:var(--muted)">' + esc(sk.atributo_variante) + '</small>' : '') +
            (l.sub_ubicacion ? '<br><span class="badge info" style="margin-top:3px">' + esc(l.sub_ubicacion) + '</span>' : '') +
          '</td>' +
          '<td>' + badgeForEstado(l.estado_hallazgo) +
            (l.por_verificar ? '<br><small style="color:var(--warn)">' + esc(l.por_verificar) + '</small>' : '') +
            (l.stock_no_encontrado > 0 ? '<br><small style="color:var(--danger)">No enc.: ' + esc(l.stock_no_encontrado) + '</small>' : '') +
            (l.stock_en_espera > 0 ? '<br><small style="color:var(--warn)">En espera: ' + esc(l.stock_en_espera) + '</small>' : '') +
          '</td>' +
          '<td>' +
            '<div class="qty-ctrl">' +
              '<button class="qty-btn" onclick="window.EmausUI.stepStock(\'' + esc(l.id_linea) + '\', -1)">-</button>' +
              '<input class="qty-input" type="number" min="0" value="' + esc(l.stock_disponible) + '" onchange="window.EmausUI.setStockExact(\'' + esc(l.id_linea) + '\', this.value)">' +
              '<button class="qty-btn" onclick="window.EmausUI.stepStock(\'' + esc(l.id_linea) + '\', 1)">+</button>' +
            '</div>' +
            '<small style="margin-left:4px;color:var(--muted)">' + esc(sk.um_estandar || l.um || 'UND') + '</small>' +
          '</td>' +
          '<td><button class="btn btn-outline btn-sm" onclick="window.EmausUI.editLineModal(\'' + esc(l.id_linea) + '\')">Detalle</button></td>' +
        '</tr>';
    }).join('');

    main.innerHTML = '' +
      '<div class="card">' +
        '<div class="card-header">' +
          '<div>' +
            '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.closeBox()">← Volver a 16 Cajas</button>' +
            '<h2 class="card-title" style="margin-top:8px">' + esc(caja.id_caja) + ' · ' + esc(caja.nombre_caja) + '</h2>' +
            '<small style="color:var(--muted)">Área: ' + esc(caja.area_retiro) + ' · Anterior: ' + esc(caja.nombre_anterior) + '</small>' +
          '</div>' +
          '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.showBoxQrModal(\'' + esc(caja.id_caja) + '\')">Ver QR de Caja</button>' +
        '</div>' +

        '<div class="form-row cols-2" style="margin-bottom:12px">' +
          '<div class="field"><input id="inp-box-search" type="search" placeholder="Buscar en esta caja..." value="' + esc(ui.cajaSearch) + '"></div>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
            '<button class="btn btn-sm ' + (ui.cajaFilter === 'ALL' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setBoxFilter(\'ALL\')">Todos (' + lines.length + ')</button>' +
            '<button class="btn btn-sm ' + (ui.cajaFilter === 'ALERTS' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setBoxFilter(\'ALERTS\')">Solo Alertas</button>' +
            '<button class="btn btn-sm ' + (ui.cajaFilter === 'RET' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setBoxFilter(\'RET\')">Check-in Retornables</button>' +
          '</div>' +
        '</div>' +

        '<div class="table-wrap"><table><thead><tr><th>SKU</th><th>Ítem</th><th>Estado</th><th>Conteo Disponible</th><th></th></tr></thead><tbody>' +
        (rowsHtml || '<tr><td colspan="5" style="text-align:center;color:var(--muted)">Sin ítems con ese filtro.</td></tr>') +
        '</tbody></table></div>' +
      '</div>';

    document.getElementById('inp-box-search').addEventListener('input', function (e) {
      ui.cajaSearch = e.target.value;
      renderCajaDetalle(idCaja);
    });
  }

  // --- VISTA 3: Catálogo Maestro & Requerimientos ---
  function renderCatalogo() {
    var main = document.getElementById('main-content');
    var skus = Store.computeAllSkusWithCalc();
    var cats = Array.from(new Set(skus.map(function (s) { return s.categoria; }))).sort();

    var filtered = skus.filter(function (s) {
      if (ui.catFilterCat !== 'ALL' && s.categoria !== ui.catFilterCat) return false;
      if (ui.catFilterNat !== 'ALL' && !s.naturaleza.startsWith(ui.catFilterNat)) return false;
      if (ui.catFilterSem !== 'ALL' && s.semaforo !== ui.catFilterSem) return false;
      if (ui.catSearch) {
        var q = ui.catSearch.toLowerCase();
        var hay = (s.id_sku + ' ' + s.descripcion_canonica + ' ' + s.atributo_variante + ' ' + s.cajas_ubicacion).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var editable = canEditReq();
    var rows = filtered.map(function (s) {
      return '' +
        '<tr>' +
          '<td><code>' + esc(s.id_sku) + '</code><br><small style="color:var(--muted)">' + esc(s.naturaleza.split(' - ')[0]) + '</small></td>' +
          '<td><strong>' + esc(s.descripcion_canonica) + '</strong>' +
            (s.atributo_variante ? '<br><small style="color:var(--muted)">' + esc(s.atributo_variante) + '</small>' : '') +
            (s.archivo_fuente ? '<br><span class="badge info" style="margin-top:2px">Fuente: ' + esc(s.archivo_fuente) + '</span>' : '') +
          '</td>' +
          '<td><small>' + esc(s.cajas_ubicacion) + '</small></td>' +
          '<td><strong>' + esc(s.stock_disponible) + '</strong> ' + esc(s.um_estandar) + '</td>' +
          '<td>' + (s.req_total === null ? '<span style="color:var(--muted)">-</span>' : '<strong>' + esc(s.req_total) + '</strong>') +
            '<br><small style="color:var(--muted)">' + esc(s.aplica_a) + '</small>' +
          '</td>' +
          '<td>' + badgeForSemaforo(s.semaforo) +
            (s.diferencia !== null && s.diferencia < 0 ? '<br><small style="color:var(--danger)">Falta: ' + esc(Math.abs(s.diferencia)) + '</small>' : '') +
          '</td>' +
          '<td>' + (editable ? '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.editReqModal(\'' + esc(s.id_sku) + '\')">Editar Req.</button>' : '') + '</td>' +
        '</tr>';
    }).join('');

    main.innerHTML = '' +
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Catálogo Maestro (' + filtered.length + ' / ' + skus.length + ' SKUs)</h2>' +
          '<button class="btn btn-outline btn-sm" onclick="window.EmausStore.exportBackupWorkbook()">Exportar Excel</button>' +
        '</div>' +
        '<div class="form-row cols-4">' +
          '<div class="field"><label>Buscar</label><input id="cat-search" type="search" placeholder="Código, ítem o caja..." value="' + esc(ui.catSearch) + '"></div>' +
          '<div class="field"><label>Categoría</label><select id="cat-sel-cat"><option value="ALL">Todas</option>' + cats.map(function (c) { return '<option value="' + esc(c) + '"' + (ui.catFilterCat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label>Naturaleza</label><select id="cat-sel-nat"><option value="ALL">Todas</option><option value="RET"' + (ui.catFilterNat === 'RET' ? ' selected' : '') + '>RET - Retornable</option><option value="CON"' + (ui.catFilterNat === 'CON' ? ' selected' : '') + '>CON - Consumible</option><option value="IMP"' + (ui.catFilterNat === 'IMP' ? ' selected' : '') + '>IMP - Impreso/Talla</option></select></div>' +
          '<div class="field"><label>Semáforo</label><select id="cat-sel-sem"><option value="ALL">Todos</option><option value="FALTANTE"' + (ui.catFilterSem === 'FALTANTE' ? ' selected' : '') + '>Faltantes</option><option value="PENDIENTE_REQ"' + (ui.catFilterSem === 'PENDIENTE_REQ' ? ' selected' : '') + '>Pendiente Req.</option><option value="OK"' + (ui.catFilterSem === 'OK' ? ' selected' : '') + '>OK</option><option value="EXCESO"' + (ui.catFilterSem === 'EXCESO' ? ' selected' : '') + '>Exceso</option></select></div>' +
        '</div>' +
        '<div class="table-wrap"><table><thead><tr><th>SKU</th><th>Descripción</th><th>Cajas</th><th>Disp.</th><th>Req. Calc.</th><th>Estado</th><th></th></tr></thead><tbody>' +
        rows +
        '</tbody></table></div>' +
      '</div>';

    document.getElementById('cat-search').addEventListener('input', function (e) { ui.catSearch = e.target.value; renderCatalogo(); });
    document.getElementById('cat-sel-cat').addEventListener('change', function (e) { ui.catFilterCat = e.target.value; renderCatalogo(); });
    document.getElementById('cat-sel-nat').addEventListener('change', function (e) { ui.catFilterNat = e.target.value; renderCatalogo(); });
    document.getElementById('cat-sel-sem').addEventListener('change', function (e) { ui.catFilterSem = e.target.value; renderCatalogo(); });
  }

  // --- VISTA 4: Donaciones & Compras ---
  function renderDonaciones() {
    var main = document.getElementById('main-content');
    var skus = Store.computeAllSkusWithCalc();
    var faltantes = skus.filter(function (s) {
      return (s.diferencia !== null && s.diferencia < 0) || s.alertas_stock.some(function (a) { return ['COMPRAR_URGENTE', 'PEDIR', 'PREPARAR_URGENTE', 'POR_IMPRIMIR_CONFIRMAR'].indexOf(a) !== -1; });
    });

    var editable = canEditReq();
    var rowsFalt = faltantes.map(function (s) {
      var faltaNum = s.diferencia !== null && s.diferencia < 0 ? Math.abs(s.diferencia) : 0;
      var resta = Math.max(0, faltaNum - s.donaciones_comprometidas);
      return '' +
        '<tr>' +
          '<td><strong>' + esc(s.descripcion_canonica) + '</strong><br><small style="color:var(--muted)">' + esc(s.id_sku) + ' · ' + esc(s.atributo_variante) + '</small></td>' +
          '<td>' + esc(s.modo_reposicion || 'POR DEFINIR') + '</td>' +
          '<td>' + esc(s.stock_disponible) + ' / ' + (s.req_total === null ? '?' : esc(s.req_total)) + ' ' + esc(s.um_estandar) + '</td>' +
          '<td><strong style="color:var(--danger)">' + (faltaNum > 0 ? faltaNum : 'Ver alerta') + '</strong></td>' +
          '<td><span class="badge info">' + esc(s.donaciones_comprometidas) + ' ' + esc(s.um_estandar) + '</span></td>' +
          '<td><strong>' + (faltaNum > 0 ? resta : '-') + '</strong></td>' +
          '<td><button class="btn btn-accent btn-sm" onclick="window.EmausUI.donateModal(\'' + esc(s.id_sku) + '\', ' + (resta || 1) + ')">Registrar Donación</button></td>' +
        '</tr>';
    }).join('');

    var donRows = (Store.state.donaciones || []).map(function (d) {
      var b = d.estado === 'RECIBIDO' ? 'ok' : (d.estado === 'CANCELADO' ? 'danger' : 'warn');
      return '' +
        '<tr>' +
          '<td><strong>' + esc(d.item_nombre) + '</strong><br><small style="color:var(--muted)">' + esc(d.id_sku || 'Libre') + '</small></td>' +
          '<td><strong>' + esc(d.cantidad_comprometida) + '</strong> ' + esc(d.um) + '</td>' +
          '<td>' + esc(d.donante_nombre) + '<br><small style="color:var(--muted)">' + esc(d.donante_celular || '') + '</small></td>' +
          '<td><span class="badge ' + b + '">' + esc(d.estado) + '</span></td>' +
          '<td>' +
            (editable && d.estado === 'COMPROMETIDO'
              ? '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
                  '<button class="btn btn-primary btn-sm" onclick="window.EmausUI.markDon(\'' + esc(d.id) + '\', \'RECIBIDO\', true)">Recibido (+Stock)</button>' +
                  '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.markDon(\'' + esc(d.id) + '\', \'CANCELADO\', false)">Cancelar</button>' +
                '</div>'
              : '<small style="color:var(--muted)">' + esc(d.notas || '') + '</small>') +
          '</td>' +
        '</tr>';
    }).join('');

    main.innerHTML = '' +
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Necesidades del Retiro (Compras, Impresión y Donaciones)</h2>' +
          '<button class="btn btn-accent btn-sm" onclick="window.EmausUI.donateModal(\'\', 1)">+ Donación Libre</button>' +
        '</div>' +
        '<div class="table-wrap"><table><thead><tr><th>Ítem</th><th>Modo</th><th>Stock / Req.</th><th>Faltante</th><th>Comprometido</th><th>Resta</th><th></th></tr></thead><tbody>' +
        (rowsFalt || '<tr><td colspan="7" style="text-align:center;color:var(--muted)">Aún no hay faltantes calculados. Llena REQ_FIJO o REQ_POR_PERSONA en Catálogo.</td></tr>') +
        '</tbody></table></div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">Compromisos de Donación Registrados (' + (Store.state.donaciones || []).length + ')</h2></div>' +
        '<div class="table-wrap"><table><thead><tr><th>Ítem</th><th>Cantidad</th><th>Donante</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>' +
        (donRows || '<tr><td colspan="5" style="text-align:center;color:var(--muted)">Sin donaciones registradas aún.</td></tr>') +
        '</tbody></table></div>' +
      '</div>';
  }

  function renderPublicDonorView() {
    var main = document.getElementById('main-content');
    var necs = Store.state.necesidadesPublicas || [];
    var res = Store.state.donacionesResumenPublico || [];

    main.innerHTML = '' +
      '<div class="card">' +
        '<div class="card-header">' +
          '<div>' +
            '<h2 class="card-title">Portal Comunitario de Donaciones Emaús NSR</h2>' +
            '<small style="color:var(--muted)">Aquí puedes ver lo que falta para el próximo retiro y ofrecer tu apoyo sin acceder a datos privados.</small>' +
          '</div>' +
          '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.logout()">Salir / Ingresar como Servidor</button>' +
        '</div>' +
        '<button class="btn btn-accent" onclick="window.EmausUI.donateModal(\'\', 1)" style="margin-bottom:12px">+ Registrar Donación</button>' +
        '<div class="table-wrap"><table><thead><tr><th>Ítem Necesario</th><th>Faltante aprox.</th><th></th></tr></thead><tbody>' +
        (necs.length
          ? necs.map(function (n) {
              return '<tr><td><strong>' + esc(n.descripcion_canonica) + '</strong><br><small style="color:var(--muted)">' + esc(n.atributo_variante || '') + '</small></td>' +
                '<td><strong>' + esc(n.faltante) + '</strong> ' + esc(n.um_estandar) + '</td>' +
                '<td><button class="btn btn-accent btn-sm" onclick="window.EmausUI.donateModal(\'' + esc(n.id_sku) + '\', ' + esc(n.faltante) + ')">Yo dono esto</button></td></tr>';
            }).join('')
          : '<tr><td colspan="3" style="color:var(--muted)">Los requerimientos por retiro están cargándose. Igual puedes registrar una donación libre arriba (ej. vasos, café, agua).</td></tr>') +
        '</tbody></table></div>' +
      '</div>' +
      '<div class="card">' +
        '<h3 class="card-title" style="margin-bottom:10px">Últimos Compromisos de la Comunidad</h3>' +
        '<div class="table-wrap"><table><thead><tr><th>Ítem</th><th>Cantidad</th><th>Hermano/a</th><th>Estado</th></tr></thead><tbody>' +
        (res.length
          ? res.map(function (d) { return '<tr><td>' + esc(d.item_nombre) + '</td><td>' + esc(d.cantidad_comprometida) + ' ' + esc(d.um) + '</td><td>' + esc(d.donante_alias) + '</td><td><span class="badge info">' + esc(d.estado) + '</span></td></tr>'; }).join('')
          : '<tr><td colspan="4" style="color:var(--muted)">Sé el primero en registrar un apoyo para este retiro.</td></tr>') +
        '</tbody></table></div>' +
      '</div>';
  }

  // --- VISTA 5: Centro de Mando (QRs, Auditoría, Usuarios, Sync, Roadmap) ---
  async function renderCentro() {
    var main = document.getElementById('main-content');
    var tabs = '' +
      '<div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">' +
        '<button class="btn btn-sm ' + (ui.centroTab === 'qr' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goCentro(\'qr\')">Etiquetas QR (16 Cajas)</button>' +
        '<button class="btn btn-sm ' + (ui.centroTab === 'audit' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goCentro(\'audit\')">Auditoría</button>' +
        (isCoord() ? '<button class="btn btn-sm ' + (ui.centroTab === 'users' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goCentro(\'users\')">Usuarios y Roles</button>' : '') +
        '<button class="btn btn-sm ' + (ui.centroTab === 'sync' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goCentro(\'sync\')">Excel & Supabase</button>' +
        '<button class="btn btn-sm ' + (ui.centroTab === 'roadmap' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goCentro(\'roadmap\')">Módulos 2 y 3</button>' +
      '</div>';

    if (ui.centroTab === 'qr') {
      var cfg = Store.getSavedSbConfig();
      var defaultBase = cfg.appBaseUrl || (global.location.protocol.startsWith('http') ? (global.location.origin + global.location.pathname) : 'https://tu-usuario.github.io/emaus-logistica/');
      var labelsHtml = Store.state.cajas.map(function (c) {
        var lines = Store.state.stock.filter(function (l) { return l.id_caja === c.id_caja; });
        var targetUrl = defaultBase.replace(/#.*$/, '') + '#/caja/' + c.id_caja;
        var preview = lines.slice(0, 4).map(function (l) {
          var sk = Store.state.padron.find(function (p) { return p.id_sku === l.id_sku; }) || {};
          return (sk.descripcion_canonica || l.id_sku) + ' (' + l.stock_disponible + ')';
        }).join(', ') + (lines.length > 4 ? '...' : '');
        return '' +
          '<div class="qr-label">' +
            '<div class="qr-label-svg">' + QR.toSvg(targetUrl, 112) + '</div>' +
            '<div class="qr-label-info">' +
              '<div class="qr-label-code">' + esc(c.id_caja) + '</div>' +
              '<div class="qr-label-name">' + esc(c.nombre_caja) + '</div>' +
              '<div class="qr-label-meta"><strong>Área:</strong> ' + esc(c.area_retiro) + '<br><strong>Ítems (' + lines.length + '):</strong> ' + esc(preview) + '</div>' +
            '</div>' +
          '</div>';
      }).join('');

      main.innerHTML = tabs +
        '<div class="card">' +
          '<div class="card-header no-print">' +
            '<div><h2 class="card-title">Etiquetas QR para las 16 Cajas</h2><small style="color:var(--muted)">Escanea con cualquier celular para abrir directo la caja en la app.</small></div>' +
            '<button class="btn btn-primary" onclick="window.print()">Imprimir Etiquetas</button>' +
          '</div>' +
          '<div class="field no-print" style="margin-bottom:14px"><label>URL base para los QRs (tu enlace de GitHub Pages)</label><input id="inp-qr-base" type="url" value="' + esc(defaultBase) + '"></div>' +
          '<div class="qr-grid" id="qr-grid">' + labelsHtml + '</div>' +
        '</div>';

      document.getElementById('inp-qr-base').addEventListener('change', function (e) {
        var cur = Store.getSavedSbConfig();
        Store.saveSbConfig(cur.supabaseUrl, cur.supabaseAnonKey, e.target.value);
        renderCentro();
      });
      return;
    }

    if (ui.centroTab === 'audit') {
      main.innerHTML = tabs + '<div class="card"><p>Cargando auditoría...</p></div>';
      try {
        var evs = await Store.loadAudit();
        main.innerHTML = tabs +
          '<div class="card">' +
            '<div class="card-header"><h2 class="card-title">Bitácora de Auditoría de Accesos y Cambios</h2></div>' +
            '<div class="table-wrap"><table><thead><tr><th>Fecha / Hora</th><th>Usuario</th><th>Rol</th><th>Módulo</th><th>Acción</th><th>Detalle</th></tr></thead><tbody>' +
            evs.map(function (ev) {
              var dt = ev.created_at ? new Date(ev.created_at).toLocaleString('es-PE') : '';
              return '<tr><td><small>' + esc(dt) + '</small></td><td><strong>' + esc(ev.actor_nombre) + '</strong></td><td><span class="badge info">' + esc(ev.actor_rol) + '</span></td><td>' + esc(ev.modulo) + '</td><td>' + esc(ev.accion) + '</td><td><small><code>' + esc(JSON.stringify(ev.detalle || {})) + '</code></small></td></tr>';
            }).join('') +
            '</tbody></table></div>' +
          '</div>';
      } catch (err) { main.innerHTML = tabs + '<div class="card"><p style="color:var(--danger)">' + esc(err.message) + '</p></div>'; }
      return;
    }

    if (ui.centroTab === 'users' && isCoord()) {
      main.innerHTML = tabs + '<div class="card"><p>Cargando usuarios...</p></div>';
      try {
        var users = await Store.loadUsers();
        main.innerHTML = tabs +
          '<div class="card">' +
            '<div class="card-header"><h2 class="card-title">Crear / Actualizar Servidor Autorizado</h2></div>' +
            '<div class="form-row cols-4">' +
              '<div class="field"><label>Nombre completo</label><input id="u-nom" type="text" placeholder="Ej. Juan Pérez"></div>' +
              '<div class="field"><label>Celular (solo dígitos)</label><input id="u-cel" type="tel" placeholder="999888777"></div>' +
              '<div class="field"><label>PIN (mín. 4 dígitos)</label><input id="u-pin" type="password" placeholder="****"></div>' +
              '<div class="field"><label>Rol</label><select id="u-rol"><option value="SERVIDOR">SERVIDOR (Conteo y cajas)</option><option value="LOGISTICA">LOGISTICA (+ Req. y Donaciones)</option><option value="COORDINADOR">COORDINADOR (Total)</option></select></div>' +
            '</div>' +
            '<button id="btn-save-user" class="btn btn-primary">Guardar Usuario</button>' +
          '</div>' +
          '<div class="card">' +
            '<h3 class="card-title" style="margin-bottom:10px">Personal Autorizado (' + users.length + ')</h3>' +
            '<div class="table-wrap"><table><thead><tr><th>Nombre</th><th>Celular</th><th>Rol</th><th>Estado</th></tr></thead><tbody>' +
            users.map(function (u) {
              return '<tr><td><strong>' + esc(u.nombre_completo) + '</strong></td><td>' + esc(u.celular) + '</td><td><span class="badge info">' + esc(u.rol) + '</span></td><td>' + (u.activo ? '<span class="badge ok">ACTIVO</span>' : '<span class="badge danger">INACTIVO</span>') + '</td></tr>';
            }).join('') +
            '</tbody></table></div>' +
          '</div>';

        document.getElementById('btn-save-user').addEventListener('click', async function () {
          try {
            await Store.saveUser({
              nombre_completo: document.getElementById('u-nom').value,
              celular: document.getElementById('u-cel').value,
              pin: document.getElementById('u-pin').value,
              rol: document.getElementById('u-rol').value,
              activo: true
            });
            toast('Usuario guardado.');
            renderCentro();
          } catch (err) { toast(err.message, true); }
        });
      } catch (err) { main.innerHTML = tabs + '<div class="card"><p style="color:var(--danger)">' + esc(err.message) + '</p></div>'; }
      return;
    }

    if (ui.centroTab === 'sync') {
      var cur = Store.getSavedSbConfig();
      main.innerHTML = tabs +
        '<div class="card">' +
          '<h2 class="card-title" style="margin-bottom:8px">Sincronizar con Excel Maestro</h2>' +
          '<p style="font-size:0.86rem;color:var(--muted)">Cuando actualices requerimientos o conteos en <code>Emaus_Inventario_Maestro_V1.xlsx</code>, súbelo aquí para actualizar la app.</p>' +
          '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">' +
            '<input id="inp-excel-file" type="file" accept=".xlsx,.xls">' +
            '<button id="btn-export-xlsx" class="btn btn-outline">Descargar Respaldo Excel</button>' +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<h2 class="card-title" style="margin-bottom:8px">Conexión Supabase (Tiempo Real Multi-Celular)</h2>' +
          '<div class="form-row cols-2">' +
            '<div class="field"><label>Supabase Project URL</label><input id="sb-url" type="url" placeholder="https://xyz.supabase.co" value="' + esc(cur.supabaseUrl) + '"></div>' +
            '<div class="field"><label>Supabase Anon Public Key</label><input id="sb-key" type="text" placeholder="eyJ..." value="' + esc(cur.supabaseAnonKey) + '"></div>' +
          '</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<button id="btn-save-sb" class="btn btn-primary">Conectar Supabase</button>' +
            '<button id="btn-clear-sb" class="btn btn-outline">Volver a Modo Local</button>' +
            '<button id="btn-reset-demo" class="btn btn-outline">Reiniciar Datos Demo Local</button>' +
          '</div>' +
        '</div>';

      document.getElementById('inp-excel-file').addEventListener('change', async function (e) {
        var f = e.target.files[0];
        if (!f) return;
        try {
          var r = await Store.importExcelFile(f);
          toast('Importado Excel: ' + r.skus + ' SKUs y ' + r.lineas + ' líneas.');
        } catch (err) { toast(err.message, true); }
      });
      document.getElementById('btn-export-xlsx').addEventListener('click', function () { Store.exportBackupWorkbook(); });
      document.getElementById('btn-save-sb').addEventListener('click', async function () {
        Store.saveSbConfig(document.getElementById('sb-url').value, document.getElementById('sb-key').value, cur.appBaseUrl);
        await Store.logout();
        toast('Configuración guardada. Inicia sesión en tu proyecto Supabase.');
        render();
      });
      document.getElementById('btn-clear-sb').addEventListener('click', async function () {
        Store.clearSbConfig();
        await Store.logout();
        toast('Modo Local activado.');
        render();
      });
      document.getElementById('btn-reset-demo').addEventListener('click', function () {
        Store.resetLocalDemo();
        toast('Datos locales restaurados.');
        render();
      });
      return;
    }

    if (ui.centroTab === 'roadmap') {
      main.innerHTML = tabs +
        '<div class="grid-boxes">' +
          '<div class="box-card"><span class="badge ok">ACTIVO · MÓDULO 1</span><h3 style="margin:4px 0;color:var(--primary)">Logística y Almacén</h3><p style="margin:0;font-size:0.85rem;color:var(--muted)">16 Cajas con QR, 155 SKUs, semáforo de requerimientos, compras/donaciones, auditoría y sincronización Excel.</p></div>' +
          '<div class="box-card"><span class="badge warn">PRÓXIMO · MÓDULO 2</span><h3 style="margin:4px 0;color:var(--primary)">Comunidad y Caminantes</h3><p style="margin:0;font-size:0.85rem;color:var(--muted)">Padrón protegido de caminantes, servidores y sacerdotes (tabla <code>comunidad_personas</code> ya creada en Supabase) para llamadas, cumpleaños y asistencia.</p></div>' +
          '<div class="box-card"><span class="badge warn">PRÓXIMO · MÓDULO 3</span><h3 style="margin:4px 0;color:var(--primary)">Centro de Mando y Formaciones</h3><p style="margin:0;font-size:0.85rem;color:var(--muted)">Calendario compartido de retiros y reuniones, links de capacitaciones y checklists operativos (tabla <code>calendario_actividades</code> ya creada en Supabase).</p></div>' +
        '</div>';
    }
  }

  // --- Acciones Globales expuestas para eventos inline limpios ---
  global.EmausUI = {
    goView: function (v) { ui.view = v; ui.selectedCaja = null; render(); },
    openBox: function (idCaja) { ui.view = 'cajas'; ui.selectedCaja = idCaja; ui.cajaSearch = ''; ui.cajaFilter = 'ALL'; render(); },
    closeBox: function () { ui.selectedCaja = null; if (global.location.hash) history.replaceState(null, '', global.location.pathname); renderCajas(); },
    setBoxFilter: function (f) { ui.cajaFilter = f; renderCajaDetalle(ui.selectedCaja); },
    goCentro: function (tab) { ui.view = 'centro'; ui.centroTab = tab || 'qr'; render(); },
    logout: async function () { await Store.logout(); ui.selectedCaja = null; render(); },
    stepStock: async function (idLinea, delta) {
      var ln = Store.state.stock.find(function (s) { return s.id_linea === idLinea; });
      if (!ln) return;
      var next = Math.max(0, Number(ln.stock_disponible || 0) + delta);
      try {
        await Store.updateStockLine(idLinea, { stock_disponible: next });
        renderCajaDetalle(ui.selectedCaja);
      } catch (err) { toast(err.message, true); }
    },
    setStockExact: async function (idLinea, val) {
      var num = Math.max(0, Number(val) || 0);
      try {
        await Store.updateStockLine(idLinea, { stock_disponible: num });
        toast('Conteo guardado.');
      } catch (err) { toast(err.message, true); }
    },
    editLineModal: function (idLinea) {
      var ln = Store.state.stock.find(function (s) { return s.id_linea === idLinea; });
      if (!ln) return;
      var sk = Store.state.padron.find(function (p) { return p.id_sku === ln.id_sku; }) || {};
      var estados = ['OK', 'NO_ENCONTRADO', 'POR_INVENTARIAR_TBD', 'POR_CONTAR', 'ESTIMAR_UNIDADES', 'CONFIRMAR_PRESENTACION', 'COMPRADO_EN_ESPERA', 'PREPARAR_URGENTE', 'COMPRAR_URGENTE', 'PEDIR', 'EXCESO', 'TALLA_MATRIZ_VERIFICAR', 'POR_IMPRIMIR_CONFIRMAR'];
      openModal(sk.descripcion_canonica || ln.id_sku,
        '<div class="form-row cols-3">' +
          '<div class="field"><label>Stock Disponible</label><input id="ml-disp" type="number" min="0" value="' + esc(ln.stock_disponible) + '"></div>' +
          '<div class="field"><label>No Encontrado</label><input id="ml-ne" type="number" min="0" value="' + esc(ln.stock_no_encontrado) + '"></div>' +
          '<div class="field"><label>En Espera (Comprado)</label><input id="ml-esp" type="number" min="0" value="' + esc(ln.stock_en_espera) + '"></div>' +
        '</div>' +
        '<div class="form-row cols-2">' +
          '<div class="field"><label>Estado Hallazgo</label><select id="ml-est">' + estados.map(function (e) { return '<option value="' + e + '"' + (ln.estado_hallazgo === e ? ' selected' : '') + '>' + e + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label>Por verificar / Estimar</label><input id="ml-ver" type="text" value="' + esc(ln.por_verificar || '') + '"></div>' +
        '</div>' +
        '<div class="field" style="margin-bottom:12px"><label>Observación de conteo</label><textarea id="ml-obs" rows="2">' + esc(ln.obs_conteo || '') + '</textarea></div>' +
        '<button id="btn-ml-save" class="btn btn-primary" style="width:100%">Guardar Cambios</button>'
      );
      document.getElementById('btn-ml-save').addEventListener('click', async function () {
        try {
          await Store.updateStockLine(idLinea, {
            stock_disponible: document.getElementById('ml-disp').value,
            stock_no_encontrado: document.getElementById('ml-ne').value,
            stock_en_espera: document.getElementById('ml-esp').value,
            estado_hallazgo: document.getElementById('ml-est').value,
            por_verificar: document.getElementById('ml-ver').value,
            obs_conteo: document.getElementById('ml-obs').value
          });
          closeModal();
          toast('Línea actualizada.');
          renderCajaDetalle(ui.selectedCaja);
        } catch (err) { toast(err.message, true); }
      });
    },
    editReqModal: function (idSku) {
      var sk = Store.state.padron.find(function (p) { return p.id_sku === idSku; });
      if (!sk) return;
      openModal('Requerimiento: ' + sk.descripcion_canonica,
        '<div class="form-row cols-2">' +
          '<div class="field"><label>Requerido Fijo por Retiro</label><input id="mr-fijo" type="number" min="0" step="0.1" value="' + esc(sk.req_fijo_retiro == null ? '' : sk.req_fijo_retiro) + '"></div>' +
          '<div class="field"><label>Requerido por Persona</label><input id="mr-pp" type="number" min="0" step="0.01" value="' + esc(sk.req_por_persona == null ? '' : sk.req_por_persona) + '"></div>' +
        '</div>' +
        '<div class="form-row cols-2">' +
          '<div class="field"><label>Aplica a</label><select id="mr-apl">' + ['POR_DEFINIR', 'FIJO', 'CAMINANTES', 'SERVIDORES', 'AMBOS'].map(function (a) { return '<option value="' + a + '"' + (sk.aplica_a === a ? ' selected' : '') + '>' + a + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label>Modo Reposición</label><select id="mr-mod">' + ['', 'COMPRA', 'DONACION', 'IMPRESION', 'NO_APLICA'].map(function (m) { return '<option value="' + m + '"' + (sk.modo_reposicion === m ? ' selected' : '') + '>' + (m || '(Sin definir)') + '</option>'; }).join('') + '</select></div>' +
        '</div>' +
        '<div class="field" style="margin-bottom:12px"><label>Notas</label><textarea id="mr-not" rows="2">' + esc(sk.notas || '') + '</textarea></div>' +
        '<button id="btn-mr-save" class="btn btn-primary" style="width:100%">Guardar Requerimiento</button>'
      );
      document.getElementById('btn-mr-save').addEventListener('click', async function () {
        try {
          await Store.updateSkuRequirement(idSku, {
            req_fijo_retiro: document.getElementById('mr-fijo').value,
            req_por_persona: document.getElementById('mr-pp').value,
            aplica_a: document.getElementById('mr-apl').value,
            modo_reposicion: document.getElementById('mr-mod').value,
            notas: document.getElementById('mr-not').value
          });
          closeModal();
          toast('Requerimiento actualizado.');
          renderCatalogo();
        } catch (err) { toast(err.message, true); }
      });
    },
    donateModal: function (idSku, cant) {
      var itemNom = '';
      var um = 'UND';
      if (idSku) {
        var sk = Store.state.padron.find(function (p) { return p.id_sku === idSku; }) ||
                 (Store.state.necesidadesPublicas || []).find(function (n) { return n.id_sku === idSku; });
        if (sk) {
          itemNom = sk.descripcion_canonica || '';
          um = sk.um_estandar || 'UND';
        }
      }
      openModal('Registrar Compromiso de Donación',
        '<div class="field" style="margin-bottom:10px"><label>Ítem a donar</label><input id="dn-item" type="text" value="' + esc(itemNom || '') + '" placeholder="Ej. Vasos de cartón / Café"></div>' +
        '<div class="form-row cols-2">' +
          '<div class="field"><label>Cantidad</label><input id="dn-cant" type="number" min="1" value="' + esc(cant || 1) + '"></div>' +
          '<div class="field"><label>Unidad</label><input id="dn-um" type="text" value="' + esc(um || 'UND') + '"></div>' +
        '</div>' +
        '<div class="form-row cols-2">' +
          '<div class="field"><label>Tu Nombre y Apellido</label><input id="dn-nom" type="text" placeholder="Ej. María Torres"></div>' +
          '<div class="field"><label>Tu Celular (privado para coordinar)</label><input id="dn-cel" type="tel" placeholder="999888777"></div>' +
        '</div>' +
        '<div class="field" style="margin-bottom:12px"><label>Nota (opcional)</label><input id="dn-not" type="text" placeholder="Ej. Lo llevo el viernes"></div>' +
        '<button id="btn-dn-send" class="btn btn-accent" style="width:100%">Confirmar Donación</button>'
      );
      document.getElementById('btn-dn-send').addEventListener('click', async function () {
        try {
          await Store.submitDonation({
            id_sku: idSku,
            item_nombre: document.getElementById('dn-item').value,
            cantidad: document.getElementById('dn-cant').value,
            um: document.getElementById('dn-um').value,
            donante_nombre: document.getElementById('dn-nom').value,
            donante_celular: document.getElementById('dn-cel').value,
            notas: document.getElementById('dn-not').value
          });
          closeModal();
          toast('¡Gracias! Compromiso de donación registrado.');
          render();
        } catch (err) { toast(err.message, true); }
      });
    },
    markDon: async function (id, estado, sumar) {
      try {
        await Store.updateDonationStatus(id, estado, sumar);
        toast(estado === 'RECIBIDO' ? 'Donación recibida y stock actualizado.' : 'Donación cancelada.');
        renderDonaciones();
      } catch (err) { toast(err.message, true); }
    },
    showBoxQrModal: function (idCaja) {
      var caja = Store.state.cajas.find(function (c) { return c.id_caja === idCaja; });
      var cfg = Store.getSavedSbConfig();
      var base = cfg.appBaseUrl || (global.location.protocol.startsWith('http') ? (global.location.origin + global.location.pathname) : 'https://tu-usuario.github.io/emaus-logistica/');
      var url = base.replace(/#.*$/, '') + '#/caja/' + idCaja;
      openModal('QR ' + idCaja + ' · ' + (caja ? caja.nombre_caja : ''),
        '<div style="text-align:center">' +
          '<div style="display:inline-block;padding:12px;border:1px solid var(--border);border-radius:12px">' + QR.toSvg(url, 210) + '</div>' +
          '<p style="font-size:0.8rem;color:var(--muted);word-break:break-all">' + esc(url) + '</p>' +
          '<button class="btn btn-primary" onclick="window.EmausUI.goCentro(\'qr\');document.getElementById(\'modal-backdrop\').classList.add(\'hidden\')">Ir a Imprimir Todas</button>' +
        '</div>'
      );
    }
  };

  // --- Inicialización ---
  function bindEvents() {
    document.getElementById('btn-tab-login').addEventListener('click', function () { ui.authTab = 'login'; renderAuth(); });
    document.getElementById('btn-tab-donar').addEventListener('click', async function () {
      ui.authTab = 'donar';
      renderAuth();
    });
    document.getElementById('btn-enter-donor').addEventListener('click', async function () {
      try {
        Store.setSession({ token: null, nombre: 'Hermano Donante', rol: 'DONANTE', isPublicDonor: true });
        await Store.loadPublicNeeds();
        render();
      } catch (err) { toast(err.message, true); }
    });
    document.getElementById('form-login').addEventListener('submit', async function (e) {
      e.preventDefault();
      try {
        await Store.login(document.getElementById('login-cel').value, document.getElementById('login-pin').value);
        await Store.loadAllData();
        toast('Bienvenido/a al Almacén Emaús.');
        render();
      } catch (err) { toast(err.message, true); }
    });
    document.getElementById('btn-open-sb-auth').addEventListener('click', function () {
      var cur = Store.getSavedSbConfig();
      openModal('Conectar Supabase (Opcional)',
        '<div class="field" style="margin-bottom:10px"><label>Supabase URL</label><input id="m-sb-url" type="url" value="' + esc(cur.supabaseUrl) + '" placeholder="https://xyz.supabase.co"></div>' +
        '<div class="field" style="margin-bottom:12px"><label>Supabase Anon Key</label><input id="m-sb-key" type="text" value="' + esc(cur.supabaseAnonKey) + '" placeholder="eyJ..."></div>' +
        '<button id="btn-m-sb-save" class="btn btn-primary" style="width:100%">Guardar Conexión</button>'
      );
      document.getElementById('btn-m-sb-save').addEventListener('click', function () {
        Store.saveSbConfig(document.getElementById('m-sb-url').value, document.getElementById('m-sb-key').value, cur.appBaseUrl);
        closeModal();
        toast('Configuración actualizada.');
        renderAuth();
      });
    });

    document.querySelectorAll('[data-nav]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        ui.view = btn.getAttribute('data-nav');
        ui.selectedCaja = null;
        render();
      });
    });
    document.getElementById('btn-logout').addEventListener('click', function () { global.EmausUI.logout(); });
    document.getElementById('modal-close').addEventListener('click', closeModal);
    document.getElementById('modal-backdrop').addEventListener('click', function (e) {
      if (e.target.id === 'modal-backdrop') closeModal();
    });

    global.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      ui.installPrompt = e;
      if (Store.state.session) renderTopbar();
    });
    document.getElementById('btn-install-pwa').addEventListener('click', async function () {
      if (!ui.installPrompt) return;
      ui.installPrompt.prompt();
      await ui.installPrompt.userChoice;
      ui.installPrompt = null;
      renderTopbar();
    });

    global.addEventListener('hashchange', function () {
      parseHashRoute();
      if (Store.state.session && !Store.state.session.isPublicDonor) render();
    });
  }

  document.addEventListener('DOMContentLoaded', async function () {
    Store.initConnection();
    parseHashRoute();
    bindEvents();

    Store.setOnSync(async function () {
      if (Store.state.session && !Store.state.session.isPublicDonor) {
        try { await Store.loadAllData(); render(); } catch (e) {}
      }
    });

    var ses = Store.getStoredSession();
    if (ses) {
      try {
        if (ses.isPublicDonor) await Store.loadPublicNeeds();
        else await Store.loadAllData();
      } catch (err) {
        Store.setSession(null);
      }
    }
    render();

    if ('serviceWorker' in navigator && global.location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    }
  });
})(window);

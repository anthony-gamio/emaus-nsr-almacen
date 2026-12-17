/**
 * Interfaz V3 — Centro de Mando Emaús NSR.
 * - Login único simplificado: Celular + Clave (año de nacimiento o 0000)
 * - Pilar 1: Calendario Mensual Interactivo (semanas horizontales x 7 días) + Apuntarse ("con quién vas")
 * - Pilar 2: Asistencia logueada, Mis Días Asistidos, Quiénes están ahí y Generador de Miércoles
 * - Pilar 3: Comunidad (Padrón protegido + Cumpleaños del mes + Sync Superadmin)
 * - Pilar 4: Logística y Almacén (16 Cajas, Catálogo, Donaciones/Aportes, Mando de Caja)
 * - Botón aislado "Donar" + "Mi Clave" siempre accesibles en barra superior
 */
(function (global) {
  'use strict';

  var Store = global.EmausStore;
  var QR = global.EmausQR;

  var ROLE_LABELS = {
    LIDER_GENERAL: 'Líder General',
    COORDINADOR: 'Coordinador',
    LIDER_FINANZAS: 'Líder Finanzas',
    LIDER_SUBAREA: 'Líder Subárea',
    LOGISTICA: 'Logística',
    SERVIDOR: 'Servidor',
    USUARIO: 'Usuario'
  };

  var MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  var WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

  var nowDate = new Date();
  var ui = {
    view: 'inicio',          // 'inicio' | 'asistencia' | 'comunidad' | 'logistica'
    calYear: nowDate.getFullYear(),
    calMonth: nowDate.getMonth(),
    asistTab: 'sesiones',    // 'sesiones' | 'mias'
    asistSearch: '',
    asistProgFilter: 'ALL',
    comSearch: '',
    comFilter: 'ALL',
    comLimit: 60,
    logTab: 'resumen',       // 'resumen' | 'cajas' | 'catalogo' | 'donaciones' | 'mando'
    selectedCaja: null,
    cajaFilter: 'ALL',
    cajaSearch: '',
    catSearch: '',
    catFilterCat: 'ALL',
    catFilterNat: 'ALL',
    catFilterSem: 'ALL',
    donFilterTipo: 'ALL',
    mandoTab: 'qr',          // 'qr' | 'audit' | 'users' | 'sync'
    editingUserId: '',
    installPrompt: null
  };

  // --- Helpers ---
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

  function openModal(title, bodyHtml) {
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-body').innerHTML = bodyHtml;
    document.getElementById('modal-backdrop').classList.remove('hidden');
  }

  function closeModal() {
    document.getElementById('modal-backdrop').classList.add('hidden');
  }

  function formatDatePe(iso) {
    if (!iso) return '-';
    var s = String(iso).slice(0, 10);
    var p = s.split('-');
    if (p.length === 3) return p[2] + '/' + p[1] + '/' + p[0];
    return s;
  }

  function daysSinceIso(iso) {
    if (!iso) return 9999;
    var s = String(iso).slice(0, 10);
    var d = new Date(s + 'T00:00:00');
    if (isNaN(d.getTime())) return 9999;
    var hoy = new Date();
    var hoyMid = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
    return Math.round((hoyMid - d) / 86400000);
  }

  function buildWaHref(cel, text) {
    var dig = String(cel || '').replace(/[^0-9]/g, '');
    if (dig.length < 7) return '';
    var full = dig.length === 9 ? ('51' + dig) : dig;
    return 'https://wa.me/' + full + (text ? ('?text=' + encodeURIComponent(text)) : '');
  }

  function getAppBaseUrl() {
    var cfg = Store.getSavedSbConfig();
    if (cfg.appBaseUrl) return cfg.appBaseUrl.replace(/#.*$/, '');
    if (global.location.protocol && global.location.protocol.indexOf('http') === 0) {
      return (global.location.origin + global.location.pathname).replace(/#.*$/, '');
    }
    return 'https://tu-usuario.github.io/emaus-logistica/';
  }

  function sesRol() {
    var ses = Store.state.session;
    return ses ? (ses.rol || '') : '';
  }

  function isLiderOrCoord() {
    var r = sesRol();
    return r === 'LIDER_GENERAL' || r === 'COORDINADOR';
  }

  function canEditReq() {
    var r = sesRol();
    return r === 'LIDER_GENERAL' || r === 'COORDINADOR' || r === 'LOGISTICA' || r === 'LIDER_SUBAREA';
  }

  function canEditParamsAndExcel() {
    var r = sesRol();
    return r === 'LIDER_GENERAL' || r === 'COORDINADOR' || r === 'LOGISTICA';
  }

  function canManageDonations() {
    var r = sesRol();
    return r === 'LIDER_GENERAL' || r === 'COORDINADOR' || r === 'LIDER_FINANZAS' || r === 'LOGISTICA';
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

  function parseHashRoute() {
    var h = (global.location.hash || '').replace(/^#/, '');
    var mCaja = h.match(/^\/caja\/(CAJ-\d{2})$/i);
    if (mCaja) {
      ui.view = 'logistica';
      ui.logTab = 'cajas';
      ui.selectedCaja = mCaja[1].toUpperCase();
      return;
    }
    if (/^\/asistencia/i.test(h)) {
      ui.view = 'asistencia';
      return;
    }
    if (/^\/donar/i.test(h)) {
      if (Store.state.session) {
        setTimeout(function () { donateModalFn('', 1, 'BIEN'); }, 50);
      }
    }
  }

  // --- Render Principal ---
  function render() {
    var ses = Store.state.session || Store.getStoredSession();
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

    if (ui.view === 'comunidad' && !Store.state.verComunidad) ui.view = 'inicio';
    if (ui.view === 'logistica' && !Store.state.verLogistica && !Store.state.verFinanzas) ui.view = 'inicio';

    if (ui.view === 'inicio') renderInicio();
    else if (ui.view === 'asistencia') renderAsistencia();
    else if (ui.view === 'comunidad') renderComunidad();
    else if (ui.view === 'logistica') renderLogistica();
    else renderInicio();
  }

  function renderAuth() {
    var pill = document.getElementById('auth-mode-pill');
    var hint = document.getElementById('auth-demo-hint');
    if (Store.state.mode === 'supabase') {
      pill.textContent = 'En línea · Supabase';
      pill.className = 'mode-pill online';
      hint.classList.add('hidden');
    } else {
      pill.textContent = 'Modo Local / Demo Viva';
      pill.className = 'mode-pill demo';
      hint.classList.remove('hidden');
    }
  }

  function renderTopbar() {
    var ses = Store.state.session;
    var pill = document.getElementById('top-mode-pill');
    pill.textContent = Store.state.mode === 'supabase' ? 'En vivo' : 'Local';
    pill.className = Store.state.mode === 'supabase' ? 'mode-pill online' : 'mode-pill demo';

    var userChip = document.getElementById('top-user-chip');
    userChip.textContent = ses.nombre + ' · ' + (ROLE_LABELS[ses.rol] || ses.rol);

    var installBtn = document.getElementById('btn-install-pwa');
    if (ui.installPrompt) installBtn.classList.remove('hidden');
    else installBtn.classList.add('hidden');
  }

  function renderNav() {
    var sidebar = document.getElementById('sidebar-nav');
    var bnav = document.getElementById('bottom-nav');
    sidebar.classList.remove('hidden');
    bnav.classList.remove('hidden');

    var hideCom = !Store.state.verComunidad;
    var hideLog = !Store.state.verLogistica && !Store.state.verFinanzas;

    document.getElementById('side-btn-comunidad').classList.toggle('hidden', hideCom);
    document.getElementById('bot-btn-comunidad').classList.toggle('hidden', hideCom);
    document.getElementById('side-btn-logistica').classList.toggle('hidden', hideLog);
    document.getElementById('bot-btn-logistica').classList.toggle('hidden', hideLog);

    document.querySelectorAll('[data-nav]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-nav') === ui.view);
    });
  }

  // ============================================================================
  // PILAR 1: INICIO = GRAN CALENDARIO MENSUAL INTERACTIVO
  // ============================================================================
  function renderInicio() {
    var main = document.getElementById('main-content');
    var ses = Store.state.session;
    var canAdmin = isLiderOrCoord();

    var y = ui.calYear;
    var m = ui.calMonth;
    var first = new Date(y, m, 1);
    var offset = (first.getDay() + 6) % 7; // 0 = Lunes ... 6 = Domingo
    var daysInMonth = new Date(y, m + 1, 0).getDate();
    var totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;

    var hoy = new Date();
    var hoyIso = hoy.getFullYear() + '-' + String(hoy.getMonth() + 1).padStart(2, '0') + '-' + String(hoy.getDate()).padStart(2, '0');
    var monthPrefix = y + '-' + String(m + 1).padStart(2, '0');

    var acts = (Store.state.calendario || []).slice();
    var actsByDate = {};
    var monthActs = [];
    acts.forEach(function (a) {
      var f = String(a.fecha || '').slice(0, 10);
      if (!f) return;
      actsByDate[f] = actsByDate[f] || [];
      actsByDate[f].push(a);
      if (f.indexOf(monthPrefix) === 0) monthActs.push(a);
    });
    monthActs.sort(function (a, b) {
      return (String(a.fecha) + ' ' + (a.hora_inicio || '')).localeCompare(String(b.fecha) + ' ' + (b.hora_inicio || ''));
    });

    var gridHtml = '<div class="cal-grid">';
    WEEKDAYS.forEach(function (wd) {
      gridHtml += '<div class="cal-hdr">' + wd + '</div>';
    });

    for (var i = 0; i < totalCells; i++) {
      var dayNum = i - offset + 1;
      if (dayNum < 1 || dayNum > daysInMonth) {
        gridHtml += '<div class="cal-cell muted"></div>';
        continue;
      }
      var iso = monthPrefix + '-' + String(dayNum).padStart(2, '0');
      var dayActs = actsByDate[iso] || [];
      var isToday = iso === hoyIso;

      var evPills = dayActs.map(function (ev) {
        var voyCnt = (ev.participantes || []).filter(function (p) { return p.estado === 'VOY'; }).length;
        var myPart = (ev.participantes || []).find(function (p) { return p.perfil_id === ses.perfil_id; });
        var cls = 'cal-ev ' + String(ev.tipo || 'reunion').toLowerCase() + (myPart && myPart.estado === 'VOY' ? ' joined' : '');
        return '<button type="button" class="' + cls + '" onclick="window.EmausUI.openActividadModal(\'' + esc(ev.id) + '\')" title="' + esc(ev.titulo) + '">' +
          (ev.hora_inicio ? esc(ev.hora_inicio.slice(0, 5)) + ' ' : '') + esc(ev.titulo) + (voyCnt > 0 ? (' (' + voyCnt + ')') : '') +
        '</button>';
      }).join('');

      gridHtml += '<div class="cal-cell' + (isToday ? ' today' : '') + '">' +
        '<div class="cal-day-top">' +
          '<span>' + dayNum + (isToday ? ' · Hoy' : '') + '</span>' +
          (canAdmin ? '<button type="button" class="cal-add-btn" title="Crear actividad este día" onclick="window.EmausUI.openNewActividadModal(\'' + esc(iso) + '\')">+</button>' : '') +
        '</div>' +
        evPills +
      '</div>';
    }
    gridHtml += '</div>';

    var listHtml = monthActs.length
      ? monthActs.map(function (ev) {
          var voyList = (ev.participantes || []).filter(function (p) { return p.estado === 'VOY'; });
          var myP = (ev.participantes || []).find(function (p) { return p.perfil_id === ses.perfil_id; });
          var badgeMe = myP
            ? ('<span class="badge ' + (myP.estado === 'VOY' ? 'ok' : (myP.estado === 'TAL_VEZ' ? 'warn' : 'danger')) + '">' +
                (myP.estado === 'VOY' ? '✓ Voy' : (myP.estado === 'TAL_VEZ' ? 'Por confirmar' : 'No voy')) +
              '</span>')
            : '';
          var namesPreview = voyList.slice(0, 6).map(function (p) {
            return esc(p.nombre_mostrar) + (p.con_quien ? (' (' + esc(p.con_quien) + ')') : '');
          }).join(' · ') + (voyList.length > 6 ? (' +' + (voyList.length - 6) + ' más') : '');

          return '<div class="box-card" style="margin-bottom:10px">' +
            '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">' +
              '<div>' +
                '<span class="badge info">' + esc(formatDatePe(ev.fecha)) + (ev.hora_inicio ? (' · ' + esc(ev.hora_inicio)) : '') + '</span> ' +
                '<span class="badge ' + (ev.tipo === 'SERVICIO' ? 'warn' : 'ok') + '">' + esc(ev.tipo) + '</span> ' +
                badgeMe +
                '<div style="font-size:1.02rem;font-weight:800;color:var(--primary);margin-top:6px">' + esc(ev.titulo) + '</div>' +
                (ev.ubicacion ? '<div style="font-size:0.8rem;color:var(--muted)">Lugar: ' + esc(ev.ubicacion) + '</div>' : '') +
              '</div>' +
              '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
                '<button class="btn btn-primary btn-sm" onclick="window.EmausUI.openActividadModal(\'' + esc(ev.id) + '\')">' + (myP ? 'Ver / Cambiar' : 'Apuntarme') + ' (' + voyList.length + ')</button>' +
                (canAdmin ? '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.openEditActividadModal(\'' + esc(ev.id) + '\')">Editar</button>' : '') +
              '</div>' +
            '</div>' +
            (voyList.length
              ? '<div style="font-size:0.8rem;color:var(--text);padding-top:6px;border-top:1px solid var(--border)"><strong>Confirmados:</strong> ' + namesPreview + '</div>'
              : '<div style="font-size:0.78rem;color:var(--muted)">Aún nadie se ha apuntado. ¡Sé el primero!</div>') +
          '</div>';
        }).join('')
      : '<p style="margin:0;color:var(--muted);font-size:0.88rem">No hay actividades programadas en ' + esc(MONTH_NAMES[m]) + ' ' + y + '.</p>';

    var pinTip = ses.debe_cambiar_pin
      ? '<div class="card" style="border-left:4px solid var(--accent);background:var(--accent-soft);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">' +
          '<div style="font-size:0.86rem"><strong>Sugerencia:</strong> Ingresaste con tu clave inicial <code>0000</code>. Puedes personalizar tu PIN ahora.</div>' +
          '<button class="btn btn-primary btn-sm" onclick="window.EmausUI.openChangePinModal()">Cambiar mi Clave</button>' +
        '</div>'
      : '';

    main.innerHTML = pinTip +
      '<div class="card">' +
        '<div class="card-header">' +
          '<div>' +
            '<h2 class="card-title">Calendario de Actividades · ' + esc(MONTH_NAMES[m]) + ' ' + y + '</h2>' +
            '<small style="color:var(--muted)">Toca cualquier actividad para apuntarte e indicar con quién vas.</small>' +
          '</div>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
            '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.shiftMonth(-1)">← Anterior</button>' +
            '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.goTodayMonth()">Hoy</button>' +
            '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.shiftMonth(1)">Siguiente →</button>' +
            (canAdmin ? '<button class="btn btn-primary btn-sm" onclick="window.EmausUI.openNewActividadModal(\'\')">+ Actividad</button>' : '') +
            '<button class="btn btn-accent btn-sm" onclick="window.EmausUI.openDonateIsolated()">Donar / Aportar</button>' +
          '</div>' +
        '</div>' +
        gridHtml +
      '</div>' +
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Actividades en ' + esc(MONTH_NAMES[m]) + ' (' + monthActs.length + ')</h2>' +
          '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.goView(\'asistencia\')">Ir a Asistencia</button>' +
        '</div>' +
        listHtml +
      '</div>';
  }

  // ============================================================================
  // PILAR 2: ASISTENCIA (MARCACIÓN LOGUEADA + MIS DÍAS + QUIÉNES ESTÁN + MIÉRCOLES)
  // ============================================================================
  function renderAsistencia() {
    var main = document.getElementById('main-content');
    var canAdmin = isLiderOrCoord();
    var programas = Store.state.programas || [];
    var sessions = (Store.state.sesiones || []).slice().sort(function (a, b) {
      return String(b.fecha || '').localeCompare(String(a.fecha || ''));
    });
    var mis = Store.state.misAsistencias || [];
    var misSet = {};
    mis.forEach(function (x) { misSet[x.sesion_id] = x; });

    var subtabs = '' +
      '<div class="subtabs no-print">' +
        '<button class="btn btn-sm ' + (ui.asistTab === 'sesiones' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setAsistTab(\'sesiones\')">Reunión Activa y Sesiones</button>' +
        '<button class="btn btn-sm ' + (ui.asistTab === 'mias' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setAsistTab(\'mias\')">Mis Días Asistidos (' + mis.length + ')</button>' +
      '</div>';

    if (ui.asistTab === 'mias') {
      var myRows = mis.map(function (a) {
        return '<tr>' +
          '<td><strong>' + esc(formatDatePe(a.fecha)) + '</strong></td>' +
          '<td><strong>' + esc(a.titulo_tema) + '</strong><br><small style="color:var(--muted)">' + esc(a.programa_nombre || '') + '</small></td>' +
          '<td><span class="badge ' + (a.es_servidor ? 'ok' : 'info') + '">' + (a.es_servidor ? 'Servidor' : 'Caminante') + '</span></td>' +
          '<td>' + esc(a.colaboro_en || '-') + '</td>' +
          '<td><button class="btn btn-outline btn-sm" onclick="window.EmausUI.openSesionDetalleModal(\'' + esc(a.sesion_id) + '\')">Ver quiénes fueron</button></td>' +
        '</tr>';
      }).join('');

      main.innerHTML = subtabs +
        '<div class="card">' +
          '<div class="card-header"><h2 class="card-title">Mis Asistencias Registradas (' + mis.length + ')</h2></div>' +
          '<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Reunión / Tema</th><th>Participación</th><th>Área</th><th></th></tr></thead><tbody>' +
          (myRows || '<tr><td colspan="5" style="text-align:center;color:var(--muted)">Aún no tienes asistencias registradas con tu usuario.</td></tr>') +
          '</tbody></table></div>' +
        '</div>';
      return;
    }

    var openSessions = sessions.filter(function (s) { return s.abierta; });
    var activeCard = '';
    if (openSessions.length) {
      activeCard = openSessions.map(function (s) {
        var already = misSet[s.id];
        return '<div class="card" style="border-left:4px solid ' + (already ? 'var(--ok)' : 'var(--primary)') + ';background:' + (already ? '#F0FDF4' : '#fff') + '">' +
          '<div class="card-header">' +
            '<div>' +
              '<span class="badge ok">PERÍODO DE ASISTENCIA ABIERTO</span> ' +
              '<span class="badge info">' + esc(formatDatePe(s.fecha)) + '</span>' +
              '<h2 class="card-title" style="margin-top:6px">' + esc(s.titulo_tema) + '</h2>' +
              '<small style="color:var(--muted)">' + esc(s.programa_nombre || s.tipo) + ' · ' + esc(s.total_asistentes || 0) + ' hermanos presentes</small>' +
            '</div>' +
            '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.openSesionDetalleModal(\'' + esc(s.id) + '\')">Ver quiénes están (' + esc(s.total_asistentes || 0) + ')</button>' +
          '</div>' +
          (already
            ? '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
                '<span class="badge ok" style="font-size:0.84rem;padding:6px 12px">✓ Ya marcaste tu asistencia hoy</span>' +
                (already.colaboro_en ? '<small style="color:var(--muted)">Área: ' + esc(already.colaboro_en) + '</small>' : '') +
              '</div>'
            : '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
                '<input id="inp-colab-' + esc(s.id) + '" type="text" placeholder="Área / servicio opcional (ej. Palancas, Cocinita)" style="flex:1;min-width:200px;padding:9px 11px;border:1px solid var(--border);border-radius:10px">' +
                '<button class="btn btn-primary" onclick="window.EmausUI.markPresentNow(\'' + esc(s.id) + '\')">Marcar Mi Asistencia Ahora</button>' +
              '</div>') +
        '</div>';
      }).join('');
    } else {
      activeCard = '<div class="card" style="background:var(--bg)"><p style="margin:0;color:var(--muted);font-size:0.88rem">No hay ninguna reunión abierta para marcación en este momento. Cuando el líder o coordinador abra la reunión de hoy aparecerá aquí arriba.</p></div>';
    }

    var filtered = sessions.filter(function (s) {
      if (ui.asistProgFilter !== 'ALL' && s.programa_id !== ui.asistProgFilter) return false;
      if (ui.asistSearch) {
        var q = ui.asistSearch.toLowerCase();
        var hay = (s.titulo_tema + ' ' + s.programa_nombre + ' ' + s.codigo_sesion + ' ' + s.fecha).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var progChips = '<div class="subtabs" style="margin-bottom:10px">' +
      '<button class="btn btn-sm ' + (ui.asistProgFilter === 'ALL' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setAsistProg(\'ALL\')">Todas (' + sessions.length + ')</button>' +
      programas.map(function (p) {
        return '<button class="btn btn-sm ' + (ui.asistProgFilter === p.id ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setAsistProg(\'' + esc(p.id) + '\')">' + esc(p.nombre) + '</button>';
      }).join('') +
    '</div>';

    var rowsHtml = filtered.map(function (s) {
      var yo = !!misSet[s.id];
      return '<tr>' +
        '<td><strong>' + esc(formatDatePe(s.fecha)) + '</strong><br><small style="color:var(--muted)"><code>' + esc(s.codigo_sesion) + '</code></small></td>' +
        '<td><strong>' + esc(s.titulo_tema) + '</strong><br><small style="color:var(--muted)">' + esc(s.programa_nombre || s.tipo) + '</small> ' + (yo ? '<span class="badge ok">Asistí</span>' : '') + '</td>' +
        '<td><span class="badge ' + (s.abierta ? 'ok' : 'info') + '">' + (s.abierta ? 'Abierta' : 'Cerrada') + '</span></td>' +
        '<td><strong>' + esc(s.total_asistentes || 0) + '</strong><br><small style="color:var(--muted)">' + esc(s.total_servidores || 0) + ' serv.</small></td>' +
        '<td>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
            '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.openSesionDetalleModal(\'' + esc(s.id) + '\')">Quiénes están</button>' +
            (canAdmin ? '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.toggleSesionAbierta(\'' + esc(s.id) + '\')">' + (s.abierta ? 'Cerrar' : 'Abrir') + '</button>' : '') +
            (canAdmin ? '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.openSesionModal(\'' + esc(s.id) + '\')">Editar Tema</button>' : '') +
          '</div>' +
        '</td>' +
      '</tr>';
    }).join('');

    main.innerHTML = subtabs + activeCard +
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Reuniones y Temas (' + filtered.length + ')</h2>' +
          (canAdmin ? '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
            '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.openProgramaModal()">+ Programa</button>' +
            '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.openGenerarMiercolesModal()">+ Generar Miércoles</button>' +
            '<button class="btn btn-primary btn-sm" onclick="window.EmausUI.openSesionModal(\'\')">+ Nueva Sesión</button>' +
          '</div>' : '') +
        '</div>' +
        progChips +
        '<div class="field" style="margin-bottom:12px"><input id="inp-asist-search" type="search" placeholder="Buscar por tema, fecha o código..." value="' + esc(ui.asistSearch) + '"></div>' +
        '<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Tema / Programa</th><th>Estado</th><th>Asistentes</th><th>Acciones</th></tr></thead><tbody>' +
        (rowsHtml || '<tr><td colspan="5" style="text-align:center;color:var(--muted)">Sin sesiones con ese filtro.</td></tr>') +
        '</tbody></table></div>' +
      '</div>';

    document.getElementById('inp-asist-search').addEventListener('input', function (e) {
      var pos = e.target.selectionStart;
      ui.asistSearch = e.target.value;
      renderAsistencia();
      var el = document.getElementById('inp-asist-search');
      if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (err) {} }
    });
  }

  // ============================================================================
  // PILAR 3: COMUNIDAD (SOLO LÍDER GENERAL / COORDINADOR · CUMPLEAÑOS DEL MES + SYNC)
  // ============================================================================
  function renderComunidad() {
    var main = document.getElementById('main-content');
    if (!Store.state.verComunidad) {
      main.innerHTML = '<div class="card"><p style="color:var(--danger)">Acceso restringido al Líder General o Coordinador.</p></div>';
      return;
    }

    var all = Store.state.comunidad || [];
    var curMonth = new Date().getMonth() + 1;
    var celCount = {};
    all.forEach(function (p) { if (p.celular_9) celCount[p.celular_9] = (celCount[p.celular_9] || 0) + 1; });

    var filtered = all.filter(function (p) {
      if (ui.comFilter === 'SERVIDOR' && p.tipo !== 'SERVIDOR') return false;
      if (ui.comFilter === 'CUMPLE' && Number(p.mes_cumple) !== curMonth) return false;
      if (ui.comFilter === 'SIN_CEL' && p.celular_9) return false;
      if (ui.comFilter === 'INACTIVOS' && !(p.estado === 'ACTIVO' && p.asistencias_total > 0 && daysSinceIso(p.ultima_asistencia) > 45)) return false;
      if (ui.comSearch) {
        var q = ui.comSearch.toLowerCase();
        var hay = ((p.nombre_completo || '') + ' ' + (p.codigo_persona || '') + ' ' + (p.celular || '') + ' ' + (p.celular_9 || '') + ' ' + (p.retiro_origen || '') + ' ' + (p.parroquia || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    if (ui.comFilter === 'CUMPLE') {
      filtered.sort(function (a, b) { return Number(a.dia_cumple || 99) - Number(b.dia_cumple || 99); });
    }

    var visible = filtered.slice(0, ui.comLimit);
    var cumpleMesCount = all.filter(function (p) { return Number(p.mes_cumple) === curMonth; }).length;
    var sinCelCount = all.filter(function (p) { return !p.celular_9; }).length;
    var servCount = all.filter(function (p) { return p.tipo === 'SERVIDOR'; }).length;

    var rowsHtml = visible.map(function (p) {
      var sharedBadge = (p.celular_9 && celCount[p.celular_9] > 1) ? '<br><span class="badge warn">Compartido</span>' : '';
      var celHtml = p.celular_9
        ? ('<strong>' + esc(p.celular_9) + '</strong>' + (p.rol_acceso ? '<br><span class="badge info">' + esc(p.rol_acceso) + '</span>' : '') + sharedBadge)
        : '<span class="badge danger">Sin celular</span>';
      var cumpleLabel = (p.dia_cumple && p.mes_cumple) ? (String(p.dia_cumple).padStart(2, '0') + '/' + String(p.mes_cumple).padStart(2, '0')) : '-';
      var wa = buildWaHref(p.celular_9 || p.celular, ui.comFilter === 'CUMPLE'
        ? ('¡Feliz cumpleaños ' + (p.cumpleanero || p.nombre_completo.split(' ')[0]) + '! De parte de tu comunidad Emaús NSR te deseamos muchas bendiciones.')
        : ('Hola ' + p.nombre_completo.split(' ')[0] + ', te saludo de la comunidad Emaús NSR.'));

      return '<tr>' +
        '<td><code>' + esc(p.codigo_persona) + '</code><br><span class="badge ' + (p.tipo === 'SERVIDOR' ? 'ok' : 'info') + '">' + esc(p.tipo || 'SERVIDOR') + '</span></td>' +
        '<td><strong>' + esc(p.nombre_completo) + '</strong><br><small style="color:var(--muted)">Retiro: ' + esc(p.retiro_origen || '-') + ' · Cumple: ' + esc(cumpleLabel) + '</small></td>' +
        '<td>' + celHtml + '</td>' +
        '<td><strong>' + esc(p.asistencias_total || 0) + '</strong> asist.<br><small style="color:var(--muted)">Últ: ' + esc(formatDatePe(p.ultima_asistencia)) + '</small></td>' +
        '<td>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
            (wa ? '<a class="pill-link" href="' + esc(wa) + '" target="_blank" rel="noopener">WA</a>' : '') +
            '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.openPersonaDetailModal(\'' + esc(p.id) + '\')">Ver</button>' +
            '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.openPersonaModal(\'' + esc(p.id) + '\')">Editar / Clave</button>' +
          '</div>' +
        '</td>' +
      '</tr>';
    }).join('');

    main.innerHTML = '' +
      '<div class="kpi-grid">' +
        '<div class="kpi ok"><div class="kpi-label">Padrón Total</div><div class="kpi-val">' + all.length + '</div></div>' +
        '<div class="kpi"><div class="kpi-label">Servidores</div><div class="kpi-val">' + servCount + '</div></div>' +
        '<div class="kpi info"><div class="kpi-label">Cumpleaños (' + esc(MONTH_NAMES[curMonth - 1]) + ')</div><div class="kpi-val">' + cumpleMesCount + '</div></div>' +
        '<div class="kpi warn"><div class="kpi-label">Sin Celular</div><div class="kpi-val">' + sinCelCount + '</div></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Maestro de Comunidad (' + filtered.length + ' registros)</h2>' +
          '<button class="btn btn-primary btn-sm" onclick="window.EmausUI.openPersonaModal(\'\')">+ Nueva Persona y Acceso</button>' +
        '</div>' +
        '<div class="subtabs">' +
          '<button class="btn btn-sm ' + (ui.comFilter === 'ALL' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setComFilter(\'ALL\')">Todos</button>' +
          '<button class="btn btn-sm ' + (ui.comFilter === 'CUMPLE' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setComFilter(\'CUMPLE\')">Cumpleaños del Mes (' + cumpleMesCount + ')</button>' +
          '<button class="btn btn-sm ' + (ui.comFilter === 'SERVIDOR' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setComFilter(\'SERVIDOR\')">Servidores</button>' +
          '<button class="btn btn-sm ' + (ui.comFilter === 'SIN_CEL' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setComFilter(\'SIN_CEL\')">Sin Celular (' + sinCelCount + ')</button>' +
          '<button class="btn btn-sm ' + (ui.comFilter === 'INACTIVOS' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setComFilter(\'INACTIVOS\')">Alejados (+45d)</button>' +
        '</div>' +
        '<div class="field" style="margin-bottom:12px"><input id="inp-com-search" type="search" placeholder="Buscar por nombre, celular (9 dígitos), retiro o parroquia..." value="' + esc(ui.comSearch) + '"></div>' +
        '<div class="table-wrap"><table><thead><tr><th>Código</th><th>Nombre y Cumpleaños</th><th>Celular / Acceso</th><th>Asistencia</th><th>Acciones</th></tr></thead><tbody>' +
        (rowsHtml || '<tr><td colspan="5" style="text-align:center;color:var(--muted)">Sin registros con ese filtro.</td></tr>') +
        '</tbody></table></div>' +
        (filtered.length > visible.length ? '<button id="btn-com-more" class="btn btn-outline btn-sm" style="margin-top:12px;width:100%">Mostrar más (' + (filtered.length - visible.length) + ' restantes)</button>' : '') +
      '</div>';

    document.getElementById('inp-com-search').addEventListener('input', function (e) {
      var pos = e.target.selectionStart;
      ui.comSearch = e.target.value;
      ui.comLimit = 60;
      renderComunidad();
      var el = document.getElementById('inp-com-search');
      if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (err) {} }
    });
    var moreBtn = document.getElementById('btn-com-more');
    if (moreBtn) {
      moreBtn.addEventListener('click', function () { ui.comLimit += 100; renderComunidad(); });
    }
  }

  // ============================================================================
  // PILAR 4: LOGÍSTICA Y ALMACÉN
  // ============================================================================
  function renderLogistica() {
    var main = document.getElementById('main-content');
    var hasLog = Store.state.verLogistica;
    var hasFin = Store.state.verFinanzas;

    if (!hasLog && hasFin) ui.logTab = 'donaciones';

    var subtabs = '<div class="subtabs no-print">' +
      (hasLog ? '<button class="btn btn-sm ' + (ui.logTab === 'resumen' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goLogTab(\'resumen\')">Resumen</button>' : '') +
      (hasLog ? '<button class="btn btn-sm ' + (ui.logTab === 'cajas' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goLogTab(\'cajas\')">16 Cajas</button>' : '') +
      (hasLog ? '<button class="btn btn-sm ' + (ui.logTab === 'catalogo' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goLogTab(\'catalogo\')">Catálogo y Req.</button>' : '') +
      '<button class="btn btn-sm ' + (ui.logTab === 'donaciones' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goLogTab(\'donaciones\')">Donaciones y Aportes</button>' +
      (hasLog ? '<button class="btn btn-sm ' + (ui.logTab === 'mando' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goLogTab(\'mando\')">Mando de Caja</button>' : '') +
    '</div>';

    if (ui.logTab === 'cajas' && hasLog) {
      if (ui.selectedCaja) { renderCajaDetalle(main, subtabs, ui.selectedCaja); return; }
      renderCajas(main, subtabs); return;
    }
    if (ui.logTab === 'catalogo' && hasLog) { renderCatalogo(main, subtabs); return; }
    if (ui.logTab === 'donaciones') { renderDonaciones(main, subtabs); return; }
    if (ui.logTab === 'mando' && hasLog) { renderMando(main, subtabs); return; }
    renderResumen(main, subtabs);
  }

  function renderResumen(main, subtabs) {
    var cfg = Store.state.config;
    var skus = Store.computeAllSkusWithCalc();
    var okCount = skus.filter(function (s) { return s.semaforo === 'OK'; }).length;
    var faltCount = skus.filter(function (s) { return s.semaforo === 'FALTANTE'; }).length;
    var pendReqCount = skus.filter(function (s) { return s.semaforo === 'PENDIENTE_REQ'; }).length;
    var alertStock = Store.state.stock.filter(function (l) { return l.estado_hallazgo && l.estado_hallazgo !== 'OK'; });
    var urgentes = alertStock.filter(function (l) {
      return ['PREPARAR_URGENTE', 'COMPRAR_URGENTE', 'PEDIR', 'POR_IMPRIMIR_CONFIRMAR', 'COMPRADO_EN_ESPERA', 'POR_INVENTARIAR_TBD', 'POR_CONTAR', 'NO_ENCONTRADO'].indexOf(l.estado_hallazgo) !== -1;
    });
    var editable = canEditParamsAndExcel();

    main.innerHTML = subtabs +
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
          '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.goLogTab(\'cajas\')">Ver 16 Cajas</button>' +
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

    var btnSave = document.getElementById('btn-save-params');
    if (btnSave) {
      btnSave.addEventListener('click', async function () {
        try {
          await Store.updateRetiroParams(cfg.nombre_retiro, document.getElementById('inp-cam').value, document.getElementById('inp-srv').value);
          toast('Parámetros del retiro actualizados.');
          renderLogistica();
        } catch (err) { toast(err.message, true); }
      });
    }
  }

  function renderCajas(main, subtabs) {
    var cards = Store.state.cajas.map(function (c) {
      var lines = Store.state.stock.filter(function (l) { return l.id_caja === c.id_caja; });
      var disp = lines.reduce(function (a, l) { return a + Number(l.stock_disponible || 0); }, 0);
      var alerts = lines.filter(function (l) { return l.estado_hallazgo && l.estado_hallazgo !== 'OK'; }).length;
      return '<div class="box-card" onclick="window.EmausUI.openBox(\'' + esc(c.id_caja) + '\')" style="cursor:pointer">' +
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

    main.innerHTML = subtabs +
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Las 16 Cajas Físicas del Almacén</h2>' +
          '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.goMando(\'qr\')">Imprimir QRs</button>' +
        '</div>' +
        '<p style="margin:0 0 12px;font-size:0.86rem;color:var(--muted)">Toca cualquier caja para contar físicamente, revisar retornables post-retiro o resolver pendientes.</p>' +
        '<div class="grid-boxes">' + cards + '</div>' +
      '</div>';
  }

  function renderCajaDetalle(main, subtabs, idCaja) {
    var caja = Store.state.cajas.find(function (c) { return c.id_caja === idCaja; });
    if (!caja) { ui.selectedCaja = null; renderCajas(main, subtabs); return; }

    var lines = Store.state.stock.filter(function (l) { return l.id_caja === idCaja; }).map(function (l) {
      var sk = Store.state.padron.find(function (p) { return p.id_sku === l.id_sku; }) || {};
      return Object.assign({}, l, { skuObj: sk });
    });

    var filtered = lines.filter(function (l) {
      if (ui.cajaFilter === 'ALERTS' && l.estado_hallazgo === 'OK') return false;
      if (ui.cajaFilter === 'RET' && String(l.skuObj.naturaleza || '').indexOf('RET') !== 0) return false;
      if (ui.cajaSearch) {
        var q = ui.cajaSearch.toLowerCase();
        var hay = (l.id_sku + ' ' + (l.skuObj.descripcion_canonica || '') + ' ' + (l.skuObj.atributo_variante || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var rowsHtml = filtered.map(function (l) {
      var sk = l.skuObj;
      return '<tr>' +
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

    main.innerHTML = subtabs +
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
      var pos = e.target.selectionStart;
      ui.cajaSearch = e.target.value;
      renderCajaDetalle(main, subtabs, idCaja);
      var el = document.getElementById('inp-box-search');
      if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (err) {} }
    });
  }

  function renderCatalogo(main, subtabs) {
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
      return '<tr>' +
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

    main.innerHTML = subtabs +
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

    document.getElementById('cat-search').addEventListener('input', function (e) {
      var pos = e.target.selectionStart;
      ui.catSearch = e.target.value;
      renderLogistica();
      var el = document.getElementById('cat-search');
      if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (err) {} }
    });
    document.getElementById('cat-sel-cat').addEventListener('change', function (e) { ui.catFilterCat = e.target.value; renderLogistica(); });
    document.getElementById('cat-sel-nat').addEventListener('change', function (e) { ui.catFilterNat = e.target.value; renderLogistica(); });
    document.getElementById('cat-sel-sem').addEventListener('change', function (e) { ui.catFilterSem = e.target.value; renderLogistica(); });
  }

  function renderDonaciones(main, subtabs) {
    var skus = Store.computeAllSkusWithCalc();
    var faltantes = skus.filter(function (s) {
      return (s.diferencia !== null && s.diferencia < 0) || s.alertas_stock.some(function (a) { return ['COMPRAR_URGENTE', 'PEDIR', 'PREPARAR_URGENTE', 'POR_IMPRIMIR_CONFIRMAR'].indexOf(a) !== -1; });
    });

    var editable = canManageDonations();
    var rowsFalt = faltantes.map(function (s) {
      var faltaNum = s.diferencia !== null && s.diferencia < 0 ? Math.abs(s.diferencia) : 0;
      var resta = Math.max(0, faltaNum - s.donaciones_comprometidas);
      return '<tr>' +
        '<td><strong>' + esc(s.descripcion_canonica) + '</strong><br><small style="color:var(--muted)">' + esc(s.id_sku) + ' · ' + esc(s.atributo_variante) + '</small></td>' +
        '<td>' + esc(s.modo_reposicion || 'POR DEFINIR') + '</td>' +
        '<td>' + esc(s.stock_disponible) + ' / ' + (s.req_total === null ? '?' : esc(s.req_total)) + ' ' + esc(s.um_estandar) + '</td>' +
        '<td><strong style="color:var(--danger)">' + (faltaNum > 0 ? faltaNum : 'Ver alerta') + '</strong></td>' +
        '<td><span class="badge info">' + esc(s.donaciones_comprometidas) + ' ' + esc(s.um_estandar) + '</span></td>' +
        '<td><strong>' + (faltaNum > 0 ? resta : '-') + '</strong></td>' +
        '<td><button class="btn btn-accent btn-sm" onclick="window.EmausUI.donateModal(\'' + esc(s.id_sku) + '\', ' + (resta || 1) + ', \'BIEN\')">Registrar Donación</button></td>' +
      '</tr>';
    }).join('');

    var dons = Store.state.donaciones || [];
    var totPenRec = 0, totPenComp = 0;
    dons.forEach(function (d) {
      if (d.estado !== 'CANCELADO' && d.tipo_aporte === 'DINERO') {
        if (d.estado === 'RECIBIDO') totPenRec += Number(d.monto_pen || d.cantidad_comprometida || 0);
        else totPenComp += Number(d.monto_pen || d.cantidad_comprometida || 0);
      }
    });

    var donsFiltered = dons.filter(function (d) {
      if (ui.donFilterTipo === 'BIEN') return (d.tipo_aporte || 'BIEN') !== 'DINERO';
      if (ui.donFilterTipo === 'DINERO') return d.tipo_aporte === 'DINERO';
      return true;
    });

    var finCard = Store.state.verFinanzas
      ? '<div class="kpi-grid">' +
          '<div class="kpi ok"><div class="kpi-label">Aportes Recibidos (S/)</div><div class="kpi-val">S/ ' + totPenRec.toFixed(2) + '</div></div>' +
          '<div class="kpi warn"><div class="kpi-label">Comprometidos por Recibir (S/)</div><div class="kpi-val">S/ ' + totPenComp.toFixed(2) + '</div></div>' +
          '<div class="kpi"><div class="kpi-label">Total Registros</div><div class="kpi-val">' + dons.length + '</div></div>' +
        '</div>'
      : '';

    var donRows = donsFiltered.map(function (d) {
      var b = d.estado === 'RECIBIDO' ? 'ok' : (d.estado === 'CANCELADO' ? 'danger' : 'warn');
      var isMoney = d.tipo_aporte === 'DINERO';
      var cantLabel = isMoney
        ? ('<strong style="color:var(--ok)">S/ ' + esc(Number(d.monto_pen || d.cantidad_comprometida || 0).toFixed(2)) + '</strong>')
        : ('<strong>' + esc(d.cantidad_comprometida) + '</strong> ' + esc(d.um));
      return '<tr>' +
        '<td>' + esc(formatDatePe(d.fecha_aporte || d.created_at)) + '<br><span class="badge ' + (isMoney ? 'warn' : 'info') + '">' + (isMoney ? 'DINERO S/' : 'BIEN') + '</span></td>' +
        '<td><strong>' + esc(d.item_nombre) + '</strong><br><small style="color:var(--muted)">' + esc(d.id_sku || 'Aporte libre') + '</small></td>' +
        '<td>' + cantLabel + '</td>' +
        '<td><strong>' + esc(d.donante_nombre) + '</strong>' +
          (d.persona_nombre ? '<br><small style="color:var(--ok)">Vinculado: ' + esc(d.persona_nombre) + '</small>' : '') +
          (d.donante_celular ? '<br><small style="color:var(--muted)">' + esc(d.donante_celular) + '</small>' : '') +
        '</td>' +
        '<td><span class="badge ' + b + '">' + esc(d.estado) + '</span></td>' +
        '<td>' +
          (editable && d.estado === 'COMPROMETIDO'
            ? '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
                '<button class="btn btn-primary btn-sm" onclick="window.EmausUI.markDon(\'' + esc(d.id) + '\', \'RECIBIDO\', ' + (!isMoney && d.id_sku ? 'true' : 'false') + ')">' + (!isMoney && d.id_sku ? 'Recibido (+Stock)' : 'Marcar Recibido') + '</button>' +
                '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.markDon(\'' + esc(d.id) + '\', \'CANCELADO\', false)">Cancelar</button>' +
              '</div>'
            : '<small style="color:var(--muted)">' + esc(d.notas || '') + '</small>') +
        '</td>' +
      '</tr>';
    }).join('');

    main.innerHTML = subtabs + finCard +
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Necesidades del Retiro</h2>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
            '<button class="btn btn-accent btn-sm" onclick="window.EmausUI.donateModal(\'\', 1, \'BIEN\')">+ Donar Ítem</button>' +
            '<button class="btn btn-primary btn-sm" onclick="window.EmausUI.donateModal(\'\', 50, \'DINERO\')">+ Aporte S/</button>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap"><table><thead><tr><th>Ítem</th><th>Modo</th><th>Stock / Req.</th><th>Faltante</th><th>Comprometido</th><th>Resta</th><th></th></tr></thead><tbody>' +
        (rowsFalt || '<tr><td colspan="7" style="text-align:center;color:var(--muted)">Sin faltantes calculados. Usa los botones de arriba para registrar una donación o aporte.</td></tr>') +
        '</tbody></table></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Registro de Donaciones y Aportes (' + donsFiltered.length + ')</h2>' +
          '<div style="display:flex;gap:6px">' +
            '<button class="btn btn-sm ' + (ui.donFilterTipo === 'ALL' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setDonFilter(\'ALL\')">Todos</button>' +
            '<button class="btn btn-sm ' + (ui.donFilterTipo === 'BIEN' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setDonFilter(\'BIEN\')">Bienes</button>' +
            '<button class="btn btn-sm ' + (ui.donFilterTipo === 'DINERO' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setDonFilter(\'DINERO\')">Dinero S/</button>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap"><table><thead><tr><th>Fecha / Tipo</th><th>Concepto / Ítem</th><th>Cantidad / Monto</th><th>Donante</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>' +
        (donRows || '<tr><td colspan="6" style="text-align:center;color:var(--muted)">Sin donaciones o aportes registrados aún.</td></tr>') +
        '</tbody></table></div>' +
      '</div>';
  }

  async function renderMando(main, subtabs) {
    var tabs = subtabs +
      '<div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">' +
        '<button class="btn btn-sm ' + (ui.mandoTab === 'qr' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goMando(\'qr\')">Etiquetas QR (16 Cajas)</button>' +
        '<button class="btn btn-sm ' + (ui.mandoTab === 'audit' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goMando(\'audit\')">Auditoría</button>' +
        (isLiderOrCoord() ? '<button class="btn btn-sm ' + (ui.mandoTab === 'users' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goMando(\'users\')">Usuarios y Roles</button>' : '') +
        (canEditParamsAndExcel() ? '<button class="btn btn-sm ' + (ui.mandoTab === 'sync' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goMando(\'sync\')">Excel & Supabase</button>' : '') +
      '</div>';

    if (ui.mandoTab === 'qr') {
      var defaultBase = getAppBaseUrl();
      var labelsHtml = Store.state.cajas.map(function (c) {
        var lines = Store.state.stock.filter(function (l) { return l.id_caja === c.id_caja; });
        var targetUrl = defaultBase + '#/caja/' + c.id_caja;
        var preview = lines.slice(0, 4).map(function (l) {
          var sk = Store.state.padron.find(function (p) { return p.id_sku === l.id_sku; }) || {};
          return (sk.descripcion_canonica || l.id_sku) + ' (' + l.stock_disponible + ')';
        }).join(', ') + (lines.length > 4 ? '...' : '');
        return '<div class="qr-label">' +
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
            '<div><h2 class="card-title">Etiquetas QR para las 16 Cajas</h2><small style="color:var(--muted)">Escanea para abrir la caja directamente (tras ingresar sesión).</small></div>' +
            '<button class="btn btn-primary" onclick="window.print()">Imprimir Etiquetas</button>' +
          '</div>' +
          '<div class="field no-print" style="margin-bottom:14px"><label>URL base para los QRs (tu enlace de GitHub Pages)</label><input id="inp-qr-base" type="url" value="' + esc(defaultBase) + '"></div>' +
          '<div class="qr-grid" id="qr-grid">' + labelsHtml + '</div>' +
        '</div>';

      document.getElementById('inp-qr-base').addEventListener('change', function (e) {
        var cur = Store.getSavedSbConfig();
        Store.saveSbConfig(cur.supabaseUrl, cur.supabaseAnonKey, e.target.value);
        renderLogistica();
      });
      return;
    }

    if (ui.mandoTab === 'audit') {
      main.innerHTML = tabs + '<div class="card"><p>Cargando auditoría...</p></div>';
      try {
        var evs = await Store.loadAudit();
        main.innerHTML = tabs +
          '<div class="card">' +
            '<div class="card-header"><h2 class="card-title">Bitácora de Auditoría</h2></div>' +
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

    if (ui.mandoTab === 'users' && isLiderOrCoord()) {
      main.innerHTML = tabs + '<div class="card"><p>Cargando usuarios...</p></div>';
      try {
        var users = await Store.loadUsers();
        var rolesOpts = ['USUARIO', 'SERVIDOR', 'LOGISTICA', 'LIDER_SUBAREA', 'LIDER_FINANZAS', 'COORDINADOR', 'LIDER_GENERAL'];
        main.innerHTML = tabs +
          '<div class="card">' +
            '<div class="card-header"><h2 class="card-title">Superadmin · Crear / Editar Usuario, Celular, Clave y Módulos</h2></div>' +
            '<div class="form-row cols-3">' +
              '<div class="field"><label>Nombre completo *</label><input id="u-nom" type="text" placeholder="Ej. Juan Pérez"></div>' +
              '<div class="field"><label>Celular (sincroniza login y padrón) *</label><input id="u-cel" type="tel" placeholder="999888777"></div>' +
              '<div class="field"><label>Nueva Clave / PIN (vacío para conservar)</label><input id="u-pin" type="password" placeholder="****"></div>' +
            '</div>' +
            '<div class="form-row cols-3" style="margin-top:8px">' +
              '<div class="field"><label>Rol</label><select id="u-rol">' + rolesOpts.map(function (r) { return '<option value="' + r + '">' + esc(r + ' · ' + (ROLE_LABELS[r] || r)) + '</option>'; }).join('') + '</select></div>' +
              '<div class="field"><label>Subárea asignada</label><input id="u-sub" type="text" value="TODAS" placeholder="Ej. TODAS, Palancas, Cocinita"></div>' +
              '<div class="field"><label>Estado</label><select id="u-act"><option value="1">ACTIVO</option><option value="0">INACTIVO</option></select></div>' +
            '</div>' +
            '<div class="field" style="margin:8px 0 12px"><label>Módulos extra habilitados para este usuario</label>' +
              '<div class="mod-chips">' +
                '<label><input type="checkbox" id="u-mod-com" value="comunidad"> Comunidad</label>' +
                '<label><input type="checkbox" id="u-mod-fin" value="finanzas"> Finanzas</label>' +
                '<label><input type="checkbox" id="u-mod-log" value="logistica"> Logística / Cajas</label>' +
              '</div>' +
            '</div>' +
            '<div style="display:flex;gap:8px">' +
              '<button id="btn-save-user" class="btn btn-primary">Guardar Usuario</button>' +
              '<button id="btn-clear-uform" class="btn btn-outline btn-sm" type="button">Nuevo / Limpiar</button>' +
            '</div>' +
          '</div>' +
          '<div class="card">' +
            '<h3 class="card-title" style="margin-bottom:10px">Cuentas Registradas (' + users.length + ')</h3>' +
            '<div class="field" style="margin-bottom:10px"><input id="u-search" type="search" placeholder="Filtrar usuarios por nombre o celular..."></div>' +
            '<div class="table-wrap"><table><thead><tr><th>Nombre</th><th>Celular</th><th>Rol / Módulos</th><th>Estado</th><th>Acciones</th></tr></thead><tbody id="u-tbody">' +
            users.slice(0, 80).map(function (u) {
              var modsStr = (u.modulos_permitidos || []).join(', ');
              return '<tr data-uname="' + esc((u.nombre_completo + ' ' + u.celular).toLowerCase()) + '">' +
                '<td><strong>' + esc(u.nombre_completo) + '</strong></td>' +
                '<td>' + esc(u.celular) + '</td>' +
                '<td><span class="badge info">' + esc(u.rol) + '</span>' + (modsStr ? '<br><small style="color:var(--muted)">+' + esc(modsStr) + '</small>' : '') + '</td>' +
                '<td>' + (u.activo ? '<span class="badge ok">ACTIVO</span>' : '<span class="badge danger">INACTIVO</span>') + '</td>' +
                '<td>' +
                  '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
                    '<button class="btn btn-outline btn-sm u-edit-btn" data-uid="' + esc(u.id) + '">Editar / Clave</button>' +
                    '<button class="btn ' + (u.activo ? 'btn-outline' : 'btn-primary') + ' btn-sm u-toggle-btn" data-uid="' + esc(u.id) + '">' + (u.activo ? 'Desactivar' : 'Reactivar') + '</button>' +
                  '</div>' +
                '</td>' +
              '</tr>';
            }).join('') +
            '</tbody></table></div>' +
          '</div>';

        function resetUForm() {
          ui.editingUserId = '';
          document.getElementById('u-nom').value = '';
          document.getElementById('u-cel').value = '';
          document.getElementById('u-pin').value = '';
          document.getElementById('u-rol').value = 'USUARIO';
          document.getElementById('u-sub').value = 'TODAS';
          document.getElementById('u-act').value = '1';
          document.getElementById('u-mod-com').checked = false;
          document.getElementById('u-mod-fin').checked = false;
          document.getElementById('u-mod-log').checked = false;
        }
        document.getElementById('btn-clear-uform').addEventListener('click', resetUForm);

        document.getElementById('btn-save-user').addEventListener('click', async function () {
          var mods = [];
          if (document.getElementById('u-mod-com').checked) mods.push('comunidad');
          if (document.getElementById('u-mod-fin').checked) mods.push('finanzas');
          if (document.getElementById('u-mod-log').checked) mods.push('logistica');
          try {
            await Store.saveUser({
              id: ui.editingUserId || null,
              nombre_completo: document.getElementById('u-nom').value,
              celular: document.getElementById('u-cel').value,
              pin: document.getElementById('u-pin').value,
              rol: document.getElementById('u-rol').value,
              subarea_asignada: document.getElementById('u-sub').value || 'TODAS',
              modulos_permitidos: mods,
              activo: document.getElementById('u-act').value === '1'
            });
            ui.editingUserId = '';
            toast('Usuario y acceso actualizados.');
            renderLogistica();
          } catch (err) { toast(err.message, true); }
        });

        function bindUserTbodyClick() {
          var tbody = document.getElementById('u-tbody');
          if (!tbody) return;
          tbody.addEventListener('click', async function (e) {
            var editBtn = e.target.closest ? e.target.closest('.u-edit-btn') : null;
            if (editBtn) {
              var u = users.find(function (x) { return String(x.id) === editBtn.getAttribute('data-uid'); });
              if (!u) return;
              ui.editingUserId = u.id;
              document.getElementById('u-nom').value = u.nombre_completo || '';
              document.getElementById('u-cel').value = u.celular || '';
              document.getElementById('u-pin').value = '';
              document.getElementById('u-rol').value = u.rol || 'USUARIO';
              document.getElementById('u-sub').value = u.subarea_asignada || 'TODAS';
              document.getElementById('u-act').value = u.activo ? '1' : '0';
              var ms = u.modulos_permitidos || [];
              document.getElementById('u-mod-com').checked = ms.indexOf('comunidad') !== -1;
              document.getElementById('u-mod-fin').checked = ms.indexOf('finanzas') !== -1;
              document.getElementById('u-mod-log').checked = ms.indexOf('logistica') !== -1;
              document.getElementById('u-nom').focus();
              toast('Edita arriba (incluso celular o clave) y pulsa Guardar Usuario.');
              return;
            }
            var togBtn = e.target.closest ? e.target.closest('.u-toggle-btn') : null;
            if (togBtn) {
              var u2 = users.find(function (x) { return String(x.id) === togBtn.getAttribute('data-uid'); });
              if (!u2) return;
              try {
                await Store.saveUser({
                  id: u2.id,
                  persona_id: u2.persona_id || null,
                  nombre_completo: u2.nombre_completo,
                  celular: u2.celular,
                  pin: '',
                  rol: u2.rol,
                  subarea_asignada: u2.subarea_asignada || 'TODAS',
                  modulos_permitidos: u2.modulos_permitidos || [],
                  activo: !u2.activo
                });
                toast(u2.activo ? 'Usuario desactivado.' : 'Usuario reactivado.');
                renderLogistica();
              } catch (err) { toast(err.message, true); }
            }
          });
        }
        bindUserTbodyClick();

        var uSearchInp = document.getElementById('u-search');
        if (uSearchInp) {
          uSearchInp.addEventListener('input', function (e) {
            var q = e.target.value.toLowerCase();
            var filteredUsers = users.filter(function (u) {
              return (u.nombre_completo + ' ' + u.celular + ' ' + u.rol).toLowerCase().indexOf(q) !== -1;
            }).slice(0, 80);
            document.getElementById('u-tbody').innerHTML = filteredUsers.map(function (u) {
              var modsStr = (u.modulos_permitidos || []).join(', ');
              return '<tr>' +
                '<td><strong>' + esc(u.nombre_completo) + '</strong></td>' +
                '<td>' + esc(u.celular) + '</td>' +
                '<td><span class="badge info">' + esc(u.rol) + '</span>' + (modsStr ? '<br><small style="color:var(--muted)">+' + esc(modsStr) + '</small>' : '') + '</td>' +
                '<td>' + (u.activo ? '<span class="badge ok">ACTIVO</span>' : '<span class="badge danger">INACTIVO</span>') + '</td>' +
                '<td><div style="display:flex;gap:6px;flex-wrap:wrap">' +
                  '<button class="btn btn-outline btn-sm u-edit-btn" data-uid="' + esc(u.id) + '">Editar / Clave</button>' +
                  '<button class="btn ' + (u.activo ? 'btn-outline' : 'btn-primary') + ' btn-sm u-toggle-btn" data-uid="' + esc(u.id) + '">' + (u.activo ? 'Desactivar' : 'Reactivar') + '</button>' +
                '</div></td>' +
              '</tr>';
            }).join('');
          });
        }
      } catch (err) { main.innerHTML = tabs + '<div class="card"><p style="color:var(--danger)">' + esc(err.message) + '</p></div>'; }
      return;
    }

    if (ui.mandoTab === 'sync' && canEditParamsAndExcel()) {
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
          '<h2 class="card-title" style="margin-bottom:8px">Conexión Supabase (Solo Administradores)</h2>' +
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
        toast('Configuración guardada.');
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
    }
  }

  // ============================================================================
  // MODALES (Calendario / Apuntarse / Mi Clave / Donar Aislado / Superadmin)
  // ============================================================================
  function openChangePinModalFn() {
    openModal('Cambiar Mi Clave (PIN)',
      '<p style="margin-top:0;font-size:0.84rem;color:var(--muted)">Tu número celular sigue siendo tu usuario. Cambia tu clave de acceso por una de 4 o más dígitos que recuerdes fácilmente.</p>' +
      '<div class="field" style="margin-bottom:10px"><label>Clave actual (ej. año nacimiento o 0000)</label><input id="cp-old" type="password" placeholder="****"></div>' +
      '<div class="form-row cols-2" style="margin-bottom:12px">' +
        '<div class="field"><label>Nueva clave (mín. 4 dígitos)</label><input id="cp-new1" type="password" placeholder="****"></div>' +
        '<div class="field"><label>Repetir nueva clave</label><input id="cp-new2" type="password" placeholder="****"></div>' +
      '</div>' +
      '<button id="btn-cp-save" class="btn btn-primary" style="width:100%">Guardar Nueva Clave</button>'
    );
    document.getElementById('btn-cp-save').addEventListener('click', async function () {
      var oldP = document.getElementById('cp-old').value;
      var n1 = document.getElementById('cp-new1').value.trim();
      var n2 = document.getElementById('cp-new2').value.trim();
      if (n1.length < 4) { toast('La nueva clave debe tener al menos 4 dígitos.', true); return; }
      if (n1 !== n2) { toast('Las claves nuevas no coinciden.', true); return; }
      try {
        await Store.changeMyPin(oldP, n1);
        closeModal();
        toast('¡Clave actualizada correctamente!');
        render();
      } catch (err) { toast(err.message, true); }
    });
  }

  function openActividadModalFn(actId) {
    var ev = (Store.state.calendario || []).find(function (x) { return String(x.id) === String(actId); });
    if (!ev) return;
    var ses = Store.state.session;
    var canAdmin = isLiderOrCoord();
    var parts = ev.participantes || [];
    var myP = parts.find(function (p) { return p.perfil_id === ses.perfil_id; });
    var voy = parts.filter(function (p) { return p.estado === 'VOY'; });
    var talVez = parts.filter(function (p) { return p.estado === 'TAL_VEZ'; });

    openModal(formatDatePe(ev.fecha) + ' · ' + ev.titulo,
      '<div style="margin-bottom:12px">' +
        '<span class="badge ' + (ev.tipo === 'SERVICIO' ? 'warn' : 'info') + '">' + esc(ev.tipo) + '</span> ' +
        (ev.hora_inicio ? '<span class="badge ok">' + esc(ev.hora_inicio) + '</span> ' : '') +
        (ev.ubicacion ? '<div style="font-size:0.86rem;margin-top:6px"><strong>Lugar:</strong> ' + esc(ev.ubicacion) + '</div>' : '') +
        (ev.descripcion ? '<div style="font-size:0.86rem;color:var(--muted);margin-top:4px">' + esc(ev.descripcion) + '</div>' : '') +
      '</div>' +

      '<div style="background:var(--primary-soft);padding:12px;border-radius:12px;margin-bottom:14px">' +
        '<div style="font-weight:800;color:var(--primary);margin-bottom:8px">Confirmar Mi Participación</div>' +
        '<div class="form-row cols-2">' +
          '<div class="field"><label>¿Vas a asistir?</label><select id="rsvp-est">' +
            '<option value="VOY"' + (!myP || myP.estado === 'VOY' ? ' selected' : '') + '>Sí, voy</option>' +
            '<option value="TAL_VEZ"' + (myP && myP.estado === 'TAL_VEZ' ? ' selected' : '') + '>Por confirmar</option>' +
            '<option value="NO_VOY"' + (myP && myP.estado === 'NO_VOY' ? ' selected' : '') + '>No podré ir</option>' +
          '</select></div>' +
          '<div class="field"><label>¿Con quién vas / qué llevas?</label><input id="rsvp-con" type="text" value="' + esc((myP && myP.con_quien) || '') + '" placeholder="Ej. Voy con mi esposa / llevo agua"></div>' +
        '</div>' +
        '<button id="btn-rsvp-save" class="btn btn-primary" style="width:100%">Guardar Confirmación</button>' +
      '</div>' +

      '<div>' +
        '<div style="font-weight:800;color:var(--primary);margin-bottom:6px">Confirmados (' + voy.length + ')' + (talVez.length ? (' · Por confirmar (' + talVez.length + ')') : '') + '</div>' +
        (voy.length || talVez.length
          ? '<div class="table-wrap" style="max-height:220px;overflow:auto"><table><thead><tr><th>Hermano/a</th><th>Estado</th><th>Con quién va / Nota</th></tr></thead><tbody>' +
            voy.concat(talVez).map(function (p) {
              return '<tr><td><strong>' + esc(p.nombre_mostrar) + '</strong></td>' +
                '<td><span class="badge ' + (p.estado === 'VOY' ? 'ok' : 'warn') + '">' + (p.estado === 'VOY' ? 'Va' : 'Por conf.') + '</span></td>' +
                '<td><small>' + esc(p.con_quien || '-') + '</small></td></tr>';
            }).join('') +
            '</tbody></table></div>'
          : '<p style="font-size:0.84rem;color:var(--muted);margin:0">Todavía nadie se ha apuntado.</p>') +
      '</div>' +

      (canAdmin
        ? '<div style="display:flex;gap:8px;margin-top:14px;padding-top:10px;border-top:1px solid var(--border)">' +
            '<button id="btn-act-edit" class="btn btn-outline btn-sm">Editar Actividad</button>' +
            '<button id="btn-act-del" class="btn btn-outline btn-sm" style="color:var(--danger);border-color:var(--danger)">Eliminar</button>' +
          '</div>'
        : '')
    );

    document.getElementById('btn-rsvp-save').addEventListener('click', async function () {
      try {
        await Store.rsvpActividad(ev.id, document.getElementById('rsvp-est').value, document.getElementById('rsvp-con').value.trim());
        closeModal();
        toast('Participación actualizada.');
        render();
      } catch (err) { toast(err.message, true); }
    });

    if (canAdmin) {
      document.getElementById('btn-act-edit').addEventListener('click', function () {
        openEditActividadModalFn(ev.id);
      });
      document.getElementById('btn-act-del').addEventListener('click', async function () {
        try {
          await Store.deleteActividad(ev.id);
          closeModal();
          toast('Actividad eliminada.');
          render();
        } catch (err) { toast(err.message, true); }
      });
    }
  }

  function openActividadFormModal(ev, defaultDate) {
    var eObj = ev || { id: '', fecha: defaultDate || new Date().toISOString().slice(0, 10), hora_inicio: '19:30', titulo: '', tipo: 'SERVICIO', ubicacion: 'Parroquia NSR', descripcion: '' };
    openModal(eObj.id ? 'Editar Actividad del Calendario' : 'Nueva Actividad en Calendario',
      '<div class="form-row cols-2">' +
        '<div class="field"><label>Fecha *</label><input id="ma-fec" type="date" value="' + esc(String(eObj.fecha).slice(0, 10)) + '"></div>' +
        '<div class="field"><label>Hora</label><input id="ma-hor" type="text" value="' + esc(eObj.hora_inicio || '') + '" placeholder="Ej. 09:00 o 19:30"></div>' +
      '</div>' +
      '<div class="form-row cols-2" style="margin-top:8px">' +
        '<div class="field"><label>Título *</label><input id="ma-tit" type="text" value="' + esc(eObj.titulo || '') + '" placeholder="Ej. Entrega Caja del Amor"></div>' +
        '<div class="field"><label>Tipo</label><select id="ma-tip">' + ['SERVICIO', 'REUNION', 'FORMACION', 'RETIRO', 'ENCUENTRO', 'OTRO'].map(function (t) { return '<option value="' + t + '"' + (eObj.tipo === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div>' +
      '</div>' +
      '<div class="field" style="margin-top:8px"><label>Lugar / Link</label><input id="ma-ubi" type="text" value="' + esc(eObj.ubicacion || '') + '" placeholder="Parroquia NSR"></div>' +
      '<div class="field" style="margin:8px 0 12px"><label>Descripción / Qué llevar</label><textarea id="ma-des" rows="2">' + esc(eObj.descripcion || '') + '</textarea></div>' +
      '<button id="btn-ma-save" class="btn btn-primary" style="width:100%">Guardar Actividad</button>'
    );

    document.getElementById('btn-ma-save').addEventListener('click', async function () {
      var fec = document.getElementById('ma-fec').value;
      var tit = document.getElementById('ma-tit').value.trim();
      if (!fec || !tit) { toast('Fecha y título obligatorios.', true); return; }
      try {
        await Store.saveActividad({
          id: eObj.id || null,
          fecha: fec,
          hora_inicio: document.getElementById('ma-hor').value.trim(),
          titulo: tit,
          tipo: document.getElementById('ma-tip').value,
          ubicacion: document.getElementById('ma-ubi').value.trim(),
          descripcion: document.getElementById('ma-des').value.trim()
        });
        var dt = new Date(fec + 'T00:00:00');
        if (!isNaN(dt.getTime())) { ui.calYear = dt.getFullYear(); ui.calMonth = dt.getMonth(); }
        closeModal();
        toast(eObj.id ? 'Actividad actualizada.' : 'Actividad creada en el calendario.');
        render();
      } catch (err) { toast(err.message, true); }
    });
  }

  function openNewActividadModalFn(isoDate) { openActividadFormModal(null, isoDate); }
  function openEditActividadModalFn(actId) {
    var ev = (Store.state.calendario || []).find(function (x) { return String(x.id) === String(actId); });
    if (ev) openActividadFormModal(ev, '');
  }

  function openPersonaModalFn(idPersona) {
    var p = idPersona ? (Store.state.comunidad || []).find(function (x) { return x.id === idPersona; }) : null;
    p = p || { id: '', nombre_completo: '', cumpleanero: '', celular: '', email: '', fecha_nacimiento: '', retiro_origen: '', parroquia: 'NSR', num_servicios: 0, tipo: 'SERVIDOR', estado: 'ACTIVO', equipo_habitual: '', notas: '', rol_acceso: '', modulos_permitidos: [] };
    var rolesOpts = ['', 'USUARIO', 'SERVIDOR', 'LOGISTICA', 'LIDER_SUBAREA', 'LIDER_FINANZAS', 'COORDINADOR', 'LIDER_GENERAL'];
    var mods = p.modulos_permitidos || [];

    openModal(p.id ? ('Editar: ' + p.nombre_completo) : 'Nueva Persona en Comunidad',
      '<div class="form-row cols-2">' +
        '<div class="field"><label>Nombre Completo *</label><input id="mp-nom" type="text" value="' + esc(p.nombre_completo) + '"></div>' +
        '<div class="field"><label>Nombre saludo (Cumpleaños)</label><input id="mp-cum" type="text" value="' + esc(p.cumpleanero || '') + '"></div>' +
      '</div>' +
      '<div class="form-row cols-2" style="margin-top:8px">' +
        '<div class="field"><label>Celular (actualiza también el login)</label><input id="mp-cel" type="tel" value="' + esc(p.celular || p.celular_9 || '') + '" placeholder="999888777"></div>' +
        '<div class="field"><label>Correo electrónico</label><input id="mp-ema" type="email" value="' + esc(p.email || '') + '"></div>' +
      '</div>' +
      '<div class="form-row cols-3" style="margin-top:8px">' +
        '<div class="field"><label>Fecha nacimiento</label><input id="mp-fnac" type="date" value="' + esc(p.fecha_nacimiento ? String(p.fecha_nacimiento).slice(0, 10) : '') + '"></div>' +
        '<div class="field"><label>Retiro origen</label><input id="mp-ret" type="text" value="' + esc(p.retiro_origen || '') + '"></div>' +
        '<div class="field"><label>Parroquia</label><input id="mp-par" type="text" value="' + esc(p.parroquia || 'NSR') + '"></div>' +
      '</div>' +
      '<div class="form-row cols-3" style="margin-top:8px">' +
        '<div class="field"><label>Tipo en comunidad</label><select id="mp-tip">' + ['SERVIDOR', 'CAMINANTE', 'SACERDOTE', 'COLABORADOR'].map(function (t) { return '<option value="' + t + '"' + (p.tipo === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>Estado</label><select id="mp-est">' + ['ACTIVO', 'PAUSA', 'INACTIVO'].map(function (e) { return '<option value="' + e + '"' + (p.estado === e ? ' selected' : '') + '>' + e + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label># Servicios</label><input id="mp-srv" type="number" min="0" value="' + esc(p.num_servicios || 0) + '"></div>' +
      '</div>' +
      '<div style="background:var(--bg);padding:10px;border-radius:10px;margin:10px 0">' +
        '<div style="font-size:0.8rem;font-weight:800;color:var(--primary);margin-bottom:6px">Superadmin · Acceso Login, Clave y Permisos</div>' +
        '<div class="form-row cols-2">' +
          '<div class="field"><label>Asignar / Cambiar Clave (PIN)</label><input id="mp-pin" type="password" placeholder="Vacío para mantener actual"></div>' +
          '<div class="field"><label>Rol de acceso</label><select id="mp-rol">' + rolesOpts.map(function (r) { return '<option value="' + r + '"' + (p.rol_acceso === r ? ' selected' : '') + '>' + (r || '(Automático según Tipo)') + '</option>'; }).join('') + '</select></div>' +
        '</div>' +
        '<div class="mod-chips" style="margin-top:6px">' +
          '<label><input type="checkbox" id="mp-mod-com"' + (mods.indexOf('comunidad') !== -1 ? ' checked' : '') + '> Comunidad</label>' +
          '<label><input type="checkbox" id="mp-mod-fin"' + (mods.indexOf('finanzas') !== -1 ? ' checked' : '') + '> Finanzas</label>' +
          '<label><input type="checkbox" id="mp-mod-log"' + (mods.indexOf('logistica') !== -1 ? ' checked' : '') + '> Logística</label>' +
        '</div>' +
      '</div>' +
      '<div class="field"><label>Equipo habitual</label><input id="mp-equ" type="text" value="' + esc(p.equipo_habitual || '') + '"></div>' +
      '<div class="field" style="margin:8px 0 12px"><label>Notas</label><textarea id="mp-not" rows="2">' + esc(p.notas || '') + '</textarea></div>' +
      '<button id="btn-mp-save" class="btn btn-primary" style="width:100%">Guardar Persona y Sincronizar Acceso</button>'
    );

    document.getElementById('btn-mp-save').addEventListener('click', async function () {
      var nom = document.getElementById('mp-nom').value.trim();
      if (!nom) { toast('El nombre completo es obligatorio.', true); return; }
      var newMods = [];
      if (document.getElementById('mp-mod-com').checked) newMods.push('comunidad');
      if (document.getElementById('mp-mod-fin').checked) newMods.push('finanzas');
      if (document.getElementById('mp-mod-log').checked) newMods.push('logistica');
      try {
        await Store.savePersona({
          id: p.id || null,
          nombre_completo: nom,
          cumpleanero: document.getElementById('mp-cum').value.trim(),
          celular: document.getElementById('mp-cel').value.trim(),
          email: document.getElementById('mp-ema').value.trim(),
          fecha_nacimiento: document.getElementById('mp-fnac').value || null,
          retiro_origen: document.getElementById('mp-ret').value.trim(),
          parroquia: document.getElementById('mp-par').value.trim() || 'NSR',
          num_servicios: Number(document.getElementById('mp-srv').value || 0),
          tipo: document.getElementById('mp-tip').value,
          estado: document.getElementById('mp-est').value,
          equipo_habitual: document.getElementById('mp-equ').value.trim(),
          notas: document.getElementById('mp-not').value.trim(),
          pin_nuevo: document.getElementById('mp-pin').value.trim(),
          rol_acceso: document.getElementById('mp-rol').value,
          modulos_permitidos: newMods
        });
        closeModal();
        toast(p.id ? 'Persona y acceso actualizados.' : 'Persona y acceso creados.');
        render();
      } catch (err) { toast(err.message, true); }
    });
  }

  function openPersonaDetailModalFn(idPersona) {
    var p = (Store.state.comunidad || []).find(function (x) { return x.id === idPersona; });
    if (!p) return;
    var wa = buildWaHref(p.celular_9 || p.celular, 'Hola ' + p.nombre_completo.split(' ')[0] + ', te saludo de la comunidad Emaús NSR.');
    openModal(p.codigo_persona + ' · ' + p.nombre_completo,
      '<div style="display:grid;gap:8px;font-size:0.9rem">' +
        '<div><span class="badge ' + (p.tipo === 'SERVIDOR' ? 'ok' : 'info') + '">' + esc(p.tipo) + '</span> <span class="badge info">' + esc(p.estado) + '</span> ' + (p.rol_acceso ? '<span class="badge warn">Login: ' + esc(p.rol_acceso) + '</span>' : '') + '</div>' +
        '<div><strong>Celular (Login 9d):</strong> ' + esc(p.celular_9 || 'Sin celular') + (p.celular && p.celular !== p.celular_9 ? (' (Orig: ' + esc(p.celular) + ')') : '') + '</div>' +
        '<div><strong>Retiro / Parroquia:</strong> ' + esc(p.retiro_origen || '-') + ' · ' + esc(p.parroquia || 'NSR') + ' · <strong>Servicios:</strong> ' + esc(p.num_servicios || 0) + '</div>' +
        '<div><strong>Cumpleaños:</strong> ' + (p.dia_cumple && p.mes_cumple ? (esc(String(p.dia_cumple).padStart(2, '0')) + '/' + esc(String(p.mes_cumple).padStart(2, '0'))) : '-') + '</div>' +
        '<div><strong>Asistencias registradas:</strong> ' + esc(p.asistencias_total || 0) + ' (90d: ' + esc(p.asistencias_90d || 0) + ', última: ' + esc(formatDatePe(p.ultima_asistencia)) + ')</div>' +
        '<div><strong>Donaciones / Aportes vinculados:</strong> ' + esc(p.total_donaciones || 0) + (p.total_aportado_pen > 0 ? (' (S/ ' + esc(p.total_aportado_pen) + ' recibidos)') : '') + '</div>' +
      '</div>' +
      '<div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">' +
        (wa ? '<a class="pill-link" href="' + esc(wa) + '" target="_blank" rel="noopener">Abrir WhatsApp</a>' : '') +
        '<button id="btn-pd-edit" class="btn btn-primary btn-sm">Editar Datos / Celular / Clave</button>' +
      '</div>'
    );
    document.getElementById('btn-pd-edit').addEventListener('click', function () { openPersonaModalFn(p.id); });
  }

  function openProgramaModalFn() {
    openModal('Nuevo Programa o Formación',
      '<div class="field" style="margin-bottom:10px"><label>Nombre del Programa *</label><input id="mpr-nom" type="text" placeholder="Ej. Capacitación Logística 2027"></div>' +
      '<div class="field" style="margin-bottom:12px"><label>Descripción</label><input id="mpr-desc" type="text" placeholder="Propósito o frecuencia"></div>' +
      '<button id="btn-mpr-save" class="btn btn-primary" style="width:100%">Guardar Programa</button>'
    );
    document.getElementById('btn-mpr-save').addEventListener('click', async function () {
      var nom = document.getElementById('mpr-nom').value.trim();
      if (!nom) { toast('Escribe un nombre.', true); return; }
      try {
        await Store.savePrograma(nom, document.getElementById('mpr-desc').value.trim());
        closeModal();
        toast('Programa creado.');
        render();
      } catch (err) { toast(err.message, true); }
    });
  }

  function openGenerarMiercolesModalFn() {
    var progs = Store.state.programas || [];
    var nextYear = new Date().getFullYear() + 1;
    openModal('Generar Miércoles Semanales',
      '<p style="margin-top:0;font-size:0.84rem;color:var(--muted)">Crea automáticamente todos los miércoles del rango elegido como "Reunión Semanal". Luego podrás editar el tema específico de cada miércoles.</p>' +
      '<div class="form-row cols-2">' +
        '<div class="field"><label>Desde</label><input id="gm-ini" type="date" value="' + nextYear + '-01-01"></div>' +
        '<div class="field"><label>Hasta</label><input id="gm-fin" type="date" value="' + nextYear + '-12-31"></div>' +
      '</div>' +
      '<div class="form-row cols-2" style="margin-top:8px;margin-bottom:12px">' +
        '<div class="field"><label>Programa</label><select id="gm-prg"><option value="">(Sin programa)</option>' + progs.map(function (pr) { return '<option value="' + esc(pr.id) + '">' + esc(pr.nombre) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>Título base</label><input id="gm-tit" type="text" value="Reunión Semanal Miércoles"></div>' +
      '</div>' +
      '<button id="btn-gm-go" class="btn btn-primary" style="width:100%">Generar Miércoles</button>'
    );
    document.getElementById('btn-gm-go').addEventListener('click', async function () {
      try {
        var r = await Store.generateWednesdays({
          fecha_inicio: document.getElementById('gm-ini').value,
          fecha_fin: document.getElementById('gm-fin').value,
          programa_id: document.getElementById('gm-prg').value || null,
          titulo_base: document.getElementById('gm-tit').value.trim()
        });
        closeModal();
        toast('Se generaron ' + r.creadas + ' reuniones de miércoles.');
        render();
      } catch (err) { toast(err.message, true); }
    });
  }

  function openSesionModalFn(sesionId) {
    var s = sesionId ? (Store.state.sesiones || []).find(function (x) { return x.id === sesionId; }) : null;
    var hoyIso = new Date().toISOString().slice(0, 10);
    s = s || { id: '', fecha: hoyIso, titulo_tema: '', tipo: 'REUNION', programa_id: (Store.state.programas[0] && Store.state.programas[0].id) || '', abierta: true, notas: '' };
    var progs = Store.state.programas || [];

    openModal(s.id ? ('Editar Sesión: ' + s.codigo_sesion) : 'Nueva Reunión / Tema',
      '<div class="form-row cols-2">' +
        '<div class="field"><label>Fecha *</label><input id="ms-fec" type="date" value="' + esc(String(s.fecha || hoyIso).slice(0, 10)) + '"></div>' +
        '<div class="field"><label>Tipo</label><select id="ms-tip">' + ['REUNION', 'CAPACITACION', 'RETIRO', 'JORNADA', 'OTRO'].map(function (t) { return '<option value="' + t + '"' + (s.tipo === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div>' +
      '</div>' +
      '<div class="field" style="margin-top:8px"><label>Tema o Título *</label><input id="ms-tem" type="text" value="' + esc(s.titulo_tema) + '" placeholder="Ej. Preparación del próximo retiro"></div>' +
      '<div class="form-row cols-2" style="margin-top:8px">' +
        '<div class="field"><label>Programa</label><select id="ms-prg"><option value="">(Sin programa)</option>' + progs.map(function (pr) { return '<option value="' + esc(pr.id) + '"' + (s.programa_id === pr.id ? ' selected' : '') + '>' + esc(pr.nombre) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>Registro de asistencia</label><select id="ms-abi"><option value="1"' + (s.abierta !== false ? ' selected' : '') + '>Abierto (hermanos marcan hoy)</option><option value="0"' + (s.abierta === false ? ' selected' : '') + '>Cerrado</option></select></div>' +
      '</div>' +
      '<div class="field" style="margin:8px 0 12px"><label>Notas</label><textarea id="ms-not" rows="2">' + esc(s.notas || '') + '</textarea></div>' +
      '<button id="btn-ms-save" class="btn btn-primary" style="width:100%">Guardar Sesión</button>'
    );

    document.getElementById('btn-ms-save').addEventListener('click', async function () {
      var tem = document.getElementById('ms-tem').value.trim();
      var fec = document.getElementById('ms-fec').value;
      if (!tem || !fec) { toast('Fecha y tema son obligatorios.', true); return; }
      try {
        await Store.saveSesion({
          id: s.id || null, fecha: fec, titulo_tema: tem,
          tipo: document.getElementById('ms-tip').value,
          programa_id: document.getElementById('ms-prg').value || null,
          abierta: document.getElementById('ms-abi').value === '1',
          notas: document.getElementById('ms-not').value.trim()
        });
        closeModal();
        toast(s.id ? 'Sesión actualizada.' : 'Sesión creada.');
        render();
      } catch (err) { toast(err.message, true); }
    });
  }

  async function openSesionDetalleModalFn(sesionId) {
    var sesEv = (Store.state.sesiones || []).find(function (x) { return x.id === sesionId; });
    if (!sesEv) return;
    var canAdmin = isLiderOrCoord();
    openModal('Quiénes están · ' + formatDatePe(sesEv.fecha), '<p style="color:var(--muted)">Cargando lista de asistentes...</p>');
    try {
      var list = await Store.loadSesionDetalle(sesionId);
      var presentIds = {};
      list.forEach(function (a) { presentIds[a.persona_id] = true; });

      function paintBody(qManual) {
        var manualHtml = '';
        if (canAdmin && Store.state.verComunidad) {
          var manualMatches = qManual
            ? (Store.state.comunidad || []).filter(function (cp) {
                return !presentIds[cp.id] && ((cp.nombre_completo || '').toLowerCase().indexOf(qManual.toLowerCase()) !== -1 || (cp.celular_9 || '').indexOf(qManual) !== -1);
              }).slice(0, 8)
            : [];
          manualHtml = '<div style="background:var(--bg);padding:10px;border-radius:10px;margin-bottom:12px">' +
            '<div class="field"><label>Agregar asistencia manual (solo Líder / Coordinador)</label><input id="inp-man-q" type="search" value="' + esc(qManual || '') + '" placeholder="Busca por nombre o celular..."></div>' +
            (manualMatches.length
              ? '<div style="margin-top:8px;display:flex;flex-direction:column;gap:6px">' +
                  manualMatches.map(function (m) {
                    return '<div style="display:flex;justify-content:space-between;align-items:center;font-size:0.84rem"><span>' + esc(m.nombre_completo) + '</span>' +
                      '<button type="button" class="btn btn-primary btn-sm man-add-btn" data-pid="' + esc(m.id) + '" data-srv="' + (m.tipo === 'SERVIDOR' ? '1' : '0') + '">+ Presente</button></div>';
                  }).join('') +
                '</div>'
              : '') +
          '</div>';
        }

        document.getElementById('modal-body').innerHTML = '' +
          '<div style="margin-bottom:10px"><strong>' + esc(sesEv.titulo_tema) + '</strong><br><small style="color:var(--muted)">Total presentes: ' + list.length + '</small></div>' +
          manualHtml +
          '<div class="table-wrap" style="max-height:320px;overflow:auto"><table><thead><tr><th>Nombre</th><th>Participación</th>' + (canAdmin ? '<th></th>' : '') + '</tr></thead><tbody>' +
          (list.length
            ? list.map(function (a) {
                return '<tr><td><strong>' + esc(a.nombre_completo) + '</strong>' + (a.retiro_origen ? '<br><small style="color:var(--muted)">Retiro ' + esc(a.retiro_origen) + (a.colaboro_en ? (' · ' + esc(a.colaboro_en)) : '') + '</small>' : (a.colaboro_en ? '<br><small style="color:var(--muted)">' + esc(a.colaboro_en) + '</small>' : '')) + '</td>' +
                  '<td><span class="badge ' + (a.es_servidor ? 'ok' : 'info') + '">' + (a.es_servidor ? 'Servidor' : 'Caminante') + '</span></td>' +
                  (canAdmin ? '<td><button type="button" class="btn btn-outline btn-sm man-del-btn" data-pid="' + esc(a.persona_id) + '">Quitar</button></td>' : '') +
                '</tr>';
              }).join('')
            : '<tr><td colspan="' + (canAdmin ? 3 : 2) + '" style="color:var(--muted)">Aún no hay asistentes registrados.</td></tr>') +
          '</tbody></table></div>';

        var inpQ = document.getElementById('inp-man-q');
        if (inpQ) {
          inpQ.focus();
          try { inpQ.setSelectionRange(inpQ.value.length, inpQ.value.length); } catch (err) {}
          inpQ.addEventListener('input', function (e) { paintBody(e.target.value); });
        }

        document.getElementById('modal-body').querySelectorAll('.man-add-btn').forEach(function (btn) {
          btn.addEventListener('click', async function () {
            try {
              await Store.markManualAttendance(sesionId, btn.getAttribute('data-pid'), true, btn.getAttribute('data-srv') === '1');
              toast('Asistencia agregada.');
              openSesionDetalleModalFn(sesionId);
              render();
            } catch (err) { toast(err.message, true); }
          });
        });

        document.getElementById('modal-body').querySelectorAll('.man-del-btn').forEach(function (btn) {
          btn.addEventListener('click', async function () {
            try {
              await Store.markManualAttendance(sesionId, btn.getAttribute('data-pid'), false, true);
              toast('Asistencia quitada.');
              openSesionDetalleModalFn(sesionId);
              render();
            } catch (err) { toast(err.message, true); }
          });
        });
      }
      paintBody('');
    } catch (err) {
      document.getElementById('modal-body').innerHTML = '<p style="color:var(--danger)">' + esc(err.message) + '</p>';
    }
  }

  function openDonateIsolatedFn() {
    var necs = Store.state.verLogistica
      ? Store.computeAllSkusWithCalc().filter(function (x) { return x.diferencia !== null && x.diferencia < 0; }).map(function (x) {
          return { id_sku: x.id_sku, descripcion_canonica: x.descripcion_canonica, um_estandar: x.um_estandar, faltante: Math.abs(x.diferencia) };
        })
      : (Store.state.necesidadesPublicas || []);

    var listHtml = necs.length
      ? '<div style="margin-bottom:14px"><div style="font-weight:700;font-size:0.86rem;color:var(--primary);margin-bottom:6px">Ítems que faltan para el próximo retiro</div>' +
          '<div class="table-wrap" style="max-height:190px;overflow:auto"><table><thead><tr><th>Ítem</th><th>Falta aprox.</th><th></th></tr></thead><tbody>' +
          necs.slice(0, 15).map(function (n) {
            return '<tr><td><strong>' + esc(n.descripcion_canonica) + '</strong></td><td>' + esc(n.faltante) + ' ' + esc(n.um_estandar) + '</td>' +
              '<td><button type="button" class="btn btn-accent btn-sm iso-pick-sku" data-sku="' + esc(n.id_sku) + '" data-cant="' + esc(n.faltante) + '">Yo lo llevo</button></td></tr>';
          }).join('') +
          '</tbody></table></div></div>'
      : '';

    var ses = Store.state.session || {};
    var misDons = (Store.state.donaciones || []).filter(function (d) {
      return ses.persona_id ? (d.persona_id === ses.persona_id) : (d.donante_nombre === ses.nombre);
    });
    var misDonsHtml = misDons.length
      ? '<div style="margin-top:14px;padding-top:10px;border-top:1px solid var(--border)">' +
          '<div style="font-weight:700;font-size:0.84rem;color:var(--primary);margin-bottom:6px">Mis Compromisos Registrados (' + misDons.length + ')</div>' +
          '<div class="table-wrap" style="max-height:140px;overflow:auto"><table><thead><tr><th>Concepto</th><th>Cantidad</th><th>Estado</th></tr></thead><tbody>' +
          misDons.map(function (d) {
            return '<tr><td>' + esc(d.item_nombre) + '</td><td>' + (d.tipo_aporte === 'DINERO' ? ('S/ ' + esc(d.monto_pen || d.cantidad_comprometida)) : (esc(d.cantidad_comprometida) + ' ' + esc(d.um))) + '</td><td><span class="badge info">' + esc(d.estado) + '</span></td></tr>';
          }).join('') +
          '</tbody></table></div>' +
        '</div>'
      : '';

    openModal('Donar / Aportar al Retiro',
      '<p style="margin-top:0;font-size:0.85rem;color:var(--muted)">Apúntate para traer algún ítem que falte o compromete un aporte económico para compras del retiro.</p>' +
      listHtml +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button id="btn-iso-bien" class="btn btn-accent" style="flex:1">+ Comprometer Ítem / Bien</button>' +
        '<button id="btn-iso-dinero" class="btn btn-primary" style="flex:1">+ Aporte Económico (S/)</button>' +
      '</div>' +
      misDonsHtml
    );

    document.getElementById('btn-iso-bien').addEventListener('click', function () { donateModalFn('', 1, 'BIEN'); });
    document.getElementById('btn-iso-dinero').addEventListener('click', function () { donateModalFn('', 50, 'DINERO'); });
    document.getElementById('modal-body').querySelectorAll('.iso-pick-sku').forEach(function (b) {
      b.addEventListener('click', function () {
        donateModalFn(b.getAttribute('data-sku'), Number(b.getAttribute('data-cant') || 1), 'BIEN');
      });
    });
  }

  function donateModalFn(idSku, cant, defaultTipo) {
    var ses = Store.state.session || {};
    var itemNom = '';
    var um = 'UND';
    if (idSku) {
      var sk = Store.state.padron.find(function (p) { return p.id_sku === idSku; }) ||
               (Store.state.necesidadesPublicas || []).find(function (n) { return n.id_sku === idSku; });
      if (sk) { itemNom = sk.descripcion_canonica || ''; um = sk.um_estandar || 'UND'; }
    }
    var tipoIni = defaultTipo === 'DINERO' ? 'DINERO' : 'BIEN';
    openModal('Registrar Compromiso de Donación / Aporte',
      '<div class="field" style="margin-bottom:10px"><label>Tipo de Aporte</label>' +
        '<select id="dn-tipo"><option value="BIEN"' + (tipoIni === 'BIEN' ? ' selected' : '') + '>Traer Ítem / Bien</option><option value="DINERO"' + (tipoIni === 'DINERO' ? ' selected' : '') + '>Aporte en Efectivo / Yape (S/ PEN)</option></select>' +
      '</div>' +
      '<div class="field" style="margin-bottom:10px"><label id="lbl-dn-item">' + (tipoIni === 'DINERO' ? 'Concepto del aporte' : 'Ítem a traer') + '</label><input id="dn-item" type="text" value="' + esc(itemNom || (tipoIni === 'DINERO' ? 'Aporte general para retiro / compras' : '')) + '" placeholder="Ej. Vasos de cartón / Café"></div>' +
      '<div class="form-row cols-2">' +
        '<div class="field"><label id="lbl-dn-cant">' + (tipoIni === 'DINERO' ? 'Monto (S/)' : 'Cantidad') + '</label><input id="dn-cant" type="number" min="1" step="0.01" value="' + esc(cant || 1) + '"></div>' +
        '<div class="field"><label>Unidad</label><input id="dn-um" type="text" value="' + esc(tipoIni === 'DINERO' ? 'PEN' : (um || 'UND')) + '"></div>' +
      '</div>' +
      '<div class="form-row cols-2" style="margin-top:8px">' +
        '<div class="field"><label>Nombre *</label><input id="dn-nom" type="text" value="' + esc(ses.nombre || '') + '"></div>' +
        '<div class="field"><label>Celular *</label><input id="dn-cel" type="tel" value="' + esc(ses.celular || '') + '"></div>' +
      '</div>' +
      '<div class="field" style="margin:8px 0 12px"><label>Fecha estimada de entrega / Nota</label><input id="dn-not" type="text" placeholder="Ej. Lo llevo el miércoles 20"></div>' +
      '<button id="btn-dn-send" class="btn btn-accent" style="width:100%">Confirmar Compromiso</button>'
    );

    var selTipo = document.getElementById('dn-tipo');
    selTipo.addEventListener('change', function () {
      var isMoney = selTipo.value === 'DINERO';
      document.getElementById('lbl-dn-item').textContent = isMoney ? 'Concepto del aporte' : 'Ítem a traer';
      document.getElementById('lbl-dn-cant').textContent = isMoney ? 'Monto (S/)' : 'Cantidad';
      document.getElementById('dn-um').value = isMoney ? 'PEN' : (um || 'UND');
      if (isMoney && !document.getElementById('dn-item').value) {
        document.getElementById('dn-item').value = 'Aporte general para retiro / compras';
      }
    });

    document.getElementById('btn-dn-send').addEventListener('click', async function () {
      var tp = document.getElementById('dn-tipo').value;
      var valNum = document.getElementById('dn-cant').value;
      try {
        await Store.submitDonation({
          id_sku: tp === 'DINERO' ? '' : idSku,
          item_nombre: document.getElementById('dn-item').value,
          cantidad: valNum,
          monto_pen: tp === 'DINERO' ? valNum : null,
          tipo_aporte: tp,
          um: document.getElementById('dn-um').value,
          donante_nombre: document.getElementById('dn-nom').value,
          donante_celular: document.getElementById('dn-cel').value,
          notas: document.getElementById('dn-not').value
        });
        closeModal();
        toast('¡Gracias! Tu compromiso fue registrado.');
        render();
      } catch (err) { toast(err.message, true); }
    });
  }

  global.EmausUI = {
    goView: function (v) { ui.view = v; ui.selectedCaja = null; render(); },
    shiftMonth: function (delta) {
      var d = new Date(ui.calYear, ui.calMonth + delta, 1);
      ui.calYear = d.getFullYear();
      ui.calMonth = d.getMonth();
      renderInicio();
    },
    goTodayMonth: function () {
      var n = new Date();
      ui.calYear = n.getFullYear();
      ui.calMonth = n.getMonth();
      renderInicio();
    },
    setAsistTab: function (t) { ui.asistTab = t; renderAsistencia(); },
    setAsistProg: function (pid) { ui.asistProgFilter = pid; renderAsistencia(); },
    markPresentNow: async function (sesionId) {
      var inp = document.getElementById('inp-colab-' + sesionId);
      var colab = inp ? inp.value.trim() : '';
      try {
        await Store.markMyAttendance(sesionId, colab);
        toast('¡Asistencia registrada!');
        renderAsistencia();
      } catch (err) { toast(err.message, true); }
    },
    toggleSesionAbierta: async function (sesionId) {
      var s = (Store.state.sesiones || []).find(function (x) { return x.id === sesionId; });
      if (!s) return;
      try {
        await Store.saveSesion({
          id: s.id, fecha: String(s.fecha).slice(0, 10), titulo_tema: s.titulo_tema,
          tipo: s.tipo, programa_id: s.programa_id || null, abierta: !s.abierta, notas: s.notas || ''
        });
        toast(s.abierta ? 'Sesión cerrada.' : 'Sesión abierta para marcar asistencia.');
        renderAsistencia();
      } catch (err) { toast(err.message, true); }
    },
    setComFilter: function (f) { ui.comFilter = f; ui.comLimit = 60; renderComunidad(); },
    goLogTab: function (tab) { ui.view = 'logistica'; ui.logTab = tab || 'resumen'; ui.selectedCaja = null; render(); },
    goMando: function (tab) { ui.view = 'logistica'; ui.logTab = 'mando'; ui.mandoTab = tab || 'qr'; ui.selectedCaja = null; render(); },
    openBox: function (idCaja) { ui.view = 'logistica'; ui.logTab = 'cajas'; ui.selectedCaja = idCaja; ui.cajaSearch = ''; ui.cajaFilter = 'ALL'; render(); },
    closeBox: function () { ui.selectedCaja = null; if (global.location.hash) history.replaceState(null, '', global.location.pathname); renderLogistica(); },
    setBoxFilter: function (f) { ui.cajaFilter = f; renderLogistica(); },
    setDonFilter: function (tp) { ui.donFilterTipo = tp; renderLogistica(); },
    logout: async function () { await Store.logout(); ui.selectedCaja = null; render(); },
    stepStock: async function (idLinea, delta) {
      var ln = Store.state.stock.find(function (s) { return s.id_linea === idLinea; });
      if (!ln) return;
      var next = Math.max(0, Number(ln.stock_disponible || 0) + delta);
      try { await Store.updateStockLine(idLinea, { stock_disponible: next }); renderLogistica(); } catch (err) { toast(err.message, true); }
    },
    setStockExact: async function (idLinea, val) {
      var num = Math.max(0, Number(val) || 0);
      try { await Store.updateStockLine(idLinea, { stock_disponible: num }); toast('Conteo guardado.'); } catch (err) { toast(err.message, true); }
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
        '<div class="form-row cols-2" style="margin-top:8px">' +
          '<div class="field"><label>Estado Hallazgo</label><select id="ml-est">' + estados.map(function (e) { return '<option value="' + e + '"' + (ln.estado_hallazgo === e ? ' selected' : '') + '>' + e + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label>Por verificar / Estimar</label><input id="ml-ver" type="text" value="' + esc(ln.por_verificar || '') + '"></div>' +
        '</div>' +
        '<div class="field" style="margin:8px 0 12px"><label>Observación de conteo</label><textarea id="ml-obs" rows="2">' + esc(ln.obs_conteo || '') + '</textarea></div>' +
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
          closeModal(); toast('Línea actualizada.'); renderLogistica();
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
        '<div class="form-row cols-2" style="margin-top:8px">' +
          '<div class="field"><label>Aplica a</label><select id="mr-apl">' + ['POR_DEFINIR', 'FIJO', 'CAMINANTES', 'SERVIDORES', 'AMBOS'].map(function (a) { return '<option value="' + a + '"' + (sk.aplica_a === a ? ' selected' : '') + '>' + a + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label>Modo Reposición</label><select id="mr-mod">' + ['', 'COMPRA', 'DONACION', 'IMPRESION', 'NO_APLICA'].map(function (m) { return '<option value="' + m + '"' + (sk.modo_reposicion === m ? ' selected' : '') + '>' + (m || '(Sin definir)') + '</option>'; }).join('') + '</select></div>' +
        '</div>' +
        '<div class="field" style="margin:8px 0 12px"><label>Notas</label><textarea id="mr-not" rows="2">' + esc(sk.notas || '') + '</textarea></div>' +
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
          closeModal(); toast('Requerimiento actualizado.'); renderLogistica();
        } catch (err) { toast(err.message, true); }
      });
    },
    openDonateIsolated: openDonateIsolatedFn,
    donateModal: donateModalFn,
    markDon: async function (id, estado, sumar) {
      try { await Store.updateDonationStatus(id, estado, sumar); toast(estado === 'RECIBIDO' ? 'Aporte marcado como recibido.' : 'Registro cancelado.'); renderLogistica(); } catch (err) { toast(err.message, true); }
    },
    showBoxQrModal: function (idCaja) {
      var caja = Store.state.cajas.find(function (c) { return c.id_caja === idCaja; });
      var url = getAppBaseUrl() + '#/caja/' + idCaja;
      openModal('QR ' + idCaja + ' · ' + (caja ? caja.nombre_caja : ''),
        '<div style="text-align:center">' +
          '<div style="display:inline-block;padding:12px;border:1px solid var(--border);border-radius:12px">' + QR.toSvg(url, 210) + '</div>' +
          '<p style="font-size:0.8rem;color:var(--muted);word-break:break-all">' + esc(url) + '</p>' +
          '<button class="btn btn-primary" onclick="window.EmausUI.goMando(\'qr\');document.getElementById(\'modal-backdrop\').classList.add(\'hidden\')">Ir a Imprimir Todas</button>' +
        '</div>'
      );
    },
    openChangePinModal: openChangePinModalFn,
    openActividadModal: openActividadModalFn,
    openNewActividadModal: openNewActividadModalFn,
    openEditActividadModal: openEditActividadModalFn,
    openPersonaModal: openPersonaModalFn,
    openPersonaDetailModal: openPersonaDetailModalFn,
    openProgramaModal: openProgramaModalFn,
    openGenerarMiercolesModal: openGenerarMiercolesModalFn,
    openSesionModal: openSesionModalFn,
    openSesionDetalleModal: openSesionDetalleModalFn
  };

  // --- Inicialización y Eventos ---
  function bindEvents() {
    document.getElementById('form-login').addEventListener('submit', async function (e) {
      e.preventDefault();
      try {
        await Store.login(document.getElementById('login-cel').value, document.getElementById('login-pin').value);
        await Store.loadAllData();
        ui.view = 'inicio';
        parseHashRoute();
        toast('Bienvenido/a a Emaús NSR.');
        render();
      } catch (err) { toast(err.message, true); }
    });

    document.getElementById('btn-open-donate').addEventListener('click', openDonateIsolatedFn);
    document.getElementById('btn-change-pin').addEventListener('click', openChangePinModalFn);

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
      if (Store.state.session) render();
    });
  }

  document.addEventListener('DOMContentLoaded', async function () {
    Store.initConnection();
    bindEvents();

    Store.setOnSync(async function () {
      if (Store.state.session) {
        try { await Store.loadAllData(); render(); } catch (e) {}
      }
    });

    var ses = Store.getStoredSession();
    if (ses) {
      try {
        await Store.loadAllData();
        parseHashRoute();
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

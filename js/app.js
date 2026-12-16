/**
 * Interfaz V2 — Centro de Mando General Emaús NSR.
 * Pilares:
 *   1. Inicio / Líder (Cumpleaños, pulso asistencia, alertas >45d, resumen Logística y Finanzas)
 *   2. Asistencia y Temas (Sesiones, Programas, Check-in público QR por últimos 9 dígitos, lista nominal/manual)
 *   3. Comunidad (Padrón protegido 937+ hermanos para Líder General / Coordinador)
 *   4. Logística y Almacén (Resumen, 16 Cajas, Catálogo y Req., Donaciones/Aportes BIEN/DINERO, Mando de Caja)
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
    DONANTE: 'Portal Donante'
  };

  var ui = {
    view: 'inicio',          // 'inicio' | 'asistencia' | 'comunidad' | 'logistica'
    logTab: 'resumen',       // 'resumen' | 'cajas' | 'catalogo' | 'donaciones' | 'mando'
    selectedCaja: null,
    cajaFilter: 'ALL',
    cajaSearch: '',
    catSearch: '',
    catFilterCat: 'ALL',
    catFilterNat: 'ALL',
    catFilterSem: 'ALL',
    donFilterTipo: 'ALL',    // 'ALL' | 'BIEN' | 'DINERO'
    mandoTab: 'qr',          // 'qr' | 'audit' | 'users' | 'sync'
    authTab: 'login',        // 'login' | 'asist' | 'donar'
    qrSessionCode: '',
    qrSessionData: null,
    qrSessionErr: '',
    qrState: { step: 'form', candidatos: [], lastResult: null, cel: '', esServidor: true, colab: '', nombreNuevo: '' },
    asistSearch: '',
    asistProgFilter: 'ALL',
    comSearch: '',
    comFilter: 'ALL',        // 'ALL' | 'SERVIDOR' | 'CUMPLE' | 'SIN_CEL' | 'INACTIVOS'
    comLimit: 60,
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
    toast._t = setTimeout(function () { el.classList.add('hidden'); }, 3600);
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

  // --- Permisos por Rol ---
  function sesRol() {
    var ses = Store.state.session;
    return (ses && !ses.isPublicDonor) ? ses.rol : '';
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

  // --- Rutas Hash (Deep links QR) ---
  function parseHashRoute() {
    var h = (global.location.hash || '').replace(/^#/, '');
    var mCaja = h.match(/^\/caja\/(CAJ-\d{2})$/i);
    if (mCaja) {
      ui.view = 'logistica';
      ui.logTab = 'cajas';
      ui.selectedCaja = mCaja[1].toUpperCase();
      return;
    }
    var mAsist = h.match(/^\/asistencia(?:\/([A-Za-z0-9_-]+))?$/i);
    if (mAsist) {
      ui.qrSessionCode = mAsist[1] ? mAsist[1].toUpperCase() : '';
      ui.authTab = 'asist';
      if (Store.state.session && !Store.state.session.isPublicDonor) {
        ui.view = 'asistencia';
      }
      return;
    }
    if (/^\/donar/i.test(h)) {
      ui.authTab = 'donar';
      if (Store.state.session && !Store.state.session.isPublicDonor) {
        ui.view = 'logistica';
        ui.logTab = 'donaciones';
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

    if (ses.isPublicDonor) {
      renderPublicDonorView();
      return;
    }

    if (ui.view === 'comunidad' && !Store.state.verComunidad) {
      ui.view = 'inicio';
    }

    if (ui.view === 'inicio') renderInicio();
    else if (ui.view === 'asistencia') renderAsistencia();
    else if (ui.view === 'comunidad') renderComunidad();
    else if (ui.view === 'logistica') renderLogistica();
    else renderInicio();
  }

  // --- PORTAL DE ACCESO / AUTH (3 TABS: PIN, ASISTENCIA QR, DONAR) ---
  async function loadPublicQrSessionForPanel() {
    ui.qrSessionErr = '';
    try {
      ui.qrSessionData = await Store.loadQrSession(ui.qrSessionCode);
    } catch (err) {
      ui.qrSessionData = null;
      ui.qrSessionErr = err.message || 'No hay sesión abierta.';
    }
    renderQrCheckinPanel();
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
    var asistTab = document.getElementById('auth-panel-asist');
    var donarTab = document.getElementById('auth-panel-donar');

    document.getElementById('btn-tab-login').className = ui.authTab === 'login' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm';
    document.getElementById('btn-tab-asist').className = ui.authTab === 'asist' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm';
    document.getElementById('btn-tab-donar').className = ui.authTab === 'donar' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm';

    loginTab.classList.toggle('hidden', ui.authTab !== 'login');
    asistTab.classList.toggle('hidden', ui.authTab !== 'asist');
    donarTab.classList.toggle('hidden', ui.authTab !== 'donar');

    if (ui.authTab === 'asist') {
      if (!ui.qrSessionData && !ui.qrSessionErr) {
        loadPublicQrSessionForPanel();
      } else {
        renderQrCheckinPanel();
      }
    }
  }

  function renderQrCheckinPanel() {
    var box = document.getElementById('qr-asist-box');
    if (!box) return;

    var rem = Store.getQrRemember() || {};
    var curCel = ui.qrState.cel || rem.celular || '';
    var curEsSrv = ui.qrState.cel ? ui.qrState.esServidor : (rem.es_servidor !== false);
    var curColab = ui.qrState.cel ? ui.qrState.colab : (rem.colaboro_en || '');

    if (ui.qrSessionErr) {
      box.innerHTML = '' +
        '<div style="background:var(--warn-soft);color:var(--warn);padding:12px;border-radius:10px;font-size:0.86rem;margin-bottom:10px">' +
          '<strong>' + esc(ui.qrSessionErr) + '</strong>' +
          '<p style="margin:6px 0 0">Si estás en una reunión, pide al coordinador abrir la sesión o ingresa el código manual.</p>' +
        '</div>' +
        '<div style="display:flex;gap:6px">' +
          '<input id="qr-manual-code" type="text" placeholder="Código (ej. SES-2026...)" value="' + esc(ui.qrSessionCode) + '" style="flex:1;padding:8px;border:1px solid var(--border);border-radius:8px">' +
          '<button id="btn-qr-reload-code" class="btn btn-outline btn-sm" type="button">Buscar</button>' +
        '</div>';
      document.getElementById('btn-qr-reload-code').addEventListener('click', function () {
        ui.qrSessionCode = document.getElementById('qr-manual-code').value.trim();
        ui.qrSessionErr = '';
        ui.qrSessionData = null;
        loadPublicQrSessionForPanel();
      });
      return;
    }

    var ev = ui.qrSessionData;
    if (!ev) {
      box.innerHTML = '<p style="font-size:0.86rem;color:var(--muted)">Buscando reunión o formación activa...</p>';
      return;
    }

    var headerHtml = '' +
      '<div style="background:var(--primary-soft);border:1px solid var(--border);padding:10px 12px;border-radius:10px;margin-bottom:12px">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px">' +
          '<span class="badge info">' + esc(ev.tipo || 'REUNION') + ' · ' + esc(formatDatePe(ev.fecha)) + '</span>' +
          (ev.abierta ? '<span class="badge ok">Registro Abierto</span>' : '<span class="badge danger">Cerrado</span>') +
        '</div>' +
        '<div style="font-weight:800;color:var(--primary);font-size:0.98rem">' + esc(ev.titulo_tema) + '</div>' +
        (ev.programa_nombre ? '<div style="font-size:0.78rem;color:var(--muted)">Programa: ' + esc(ev.programa_nombre) + '</div>' : '') +
      '</div>';

    if (ui.qrState.step === 'done' && ui.qrState.lastResult) {
      var res = ui.qrState.lastResult;
      box.innerHTML = headerHtml +
        '<div style="background:var(--ok-soft);color:var(--ok);padding:14px;border-radius:12px;text-align:center;margin-bottom:12px">' +
          '<div style="font-size:1.3rem;font-weight:800;margin-bottom:4px">¡Asistencia Registrada!</div>' +
          '<div style="font-weight:700;font-size:1rem">' + esc(res.nombre) + '</div>' +
          '<div style="font-size:0.82rem;margin-top:4px">Código: <code>' + esc(res.codigo_persona || '') + '</code> · Tema: ' + esc(res.tema || ev.titulo_tema) + '</div>' +
        '</div>' +
        '<button id="btn-qr-another" class="btn btn-outline btn-sm" type="button" style="width:100%">Registrar a otro hermano / familiar</button>';
      document.getElementById('btn-qr-another').addEventListener('click', function () {
        ui.qrState = { step: 'form', candidatos: [], lastResult: null, cel: '', esServidor: true, colab: '', nombreNuevo: '' };
        renderQrCheckinPanel();
      });
      return;
    }

    if (ui.qrState.step === 'desempate') {
      box.innerHTML = headerHtml +
        '<div style="background:var(--warn-soft);color:var(--warn);padding:10px;border-radius:10px;font-size:0.85rem;margin-bottom:10px">' +
          'Este celular está compartido entre dos integrantes de la familia. Toca tu nombre para marcar asistencia:' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:10px">' +
          ui.qrState.candidatos.map(function (c) {
            return '<button type="button" class="btn btn-primary qr-pick-btn" data-pick-id="' + esc(c.id) + '" style="width:100%;justify-content:flex-start">' + esc(c.nombre_completo) + '</button>';
          }).join('') +
        '</div>' +
        '<button id="btn-qr-back-form" class="btn btn-outline btn-sm" type="button" style="width:100%">← Corregir celular</button>';

      box.querySelectorAll('.qr-pick-btn').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          try {
            var r = await Store.submitQrAttendance({
              codigo_sesion: ev.codigo_sesion,
              celular: ui.qrState.cel,
              persona_id: btn.getAttribute('data-pick-id'),
              es_servidor: ui.qrState.esServidor,
              colaboro_en: ui.qrState.colab
            });
            if (!r.ok) throw new Error(r.error || 'No se pudo registrar.');
            Store.setQrRemember({ celular: ui.qrState.cel, nombre: r.nombre, es_servidor: ui.qrState.esServidor, colaboro_en: ui.qrState.colab });
            ui.qrState.step = 'done';
            ui.qrState.lastResult = r;
            toast('Asistencia confirmada.');
            renderQrCheckinPanel();
          } catch (err) { toast(err.message, true); }
        });
      });
      document.getElementById('btn-qr-back-form').addEventListener('click', function () {
        ui.qrState.step = 'form';
        renderQrCheckinPanel();
      });
      return;
    }

    if (ui.qrState.step === 'nuevo') {
      box.innerHTML = headerHtml +
        '<div style="background:var(--accent-soft);color:var(--warn);padding:10px;border-radius:10px;font-size:0.84rem;margin-bottom:10px">' +
          'El número terminado en <code>' + esc(Store.normLast9(ui.qrState.cel)) + '</code> no figura aún en el padrón. Escribe tu nombre y apellido para registrarte hoy:' +
        '</div>' +
        '<div class="field" style="margin-bottom:10px">' +
          '<label for="qr-nombre-nuevo">Nombre y Apellido completo</label>' +
          '<input id="qr-nombre-nuevo" type="text" placeholder="Ej. Carlos Mendoza Pérez" value="' + esc(ui.qrState.nombreNuevo) + '">' +
        '</div>' +
        '<div style="display:flex;gap:8px">' +
          '<button id="btn-qr-back-form2" class="btn btn-outline" type="button">Volver</button>' +
          '<button id="btn-qr-save-new" class="btn btn-accent" type="button" style="flex:1">Registrarme y Marcar Asistencia</button>' +
        '</div>';

      document.getElementById('btn-qr-back-form2').addEventListener('click', function () {
        ui.qrState.step = 'form';
        renderQrCheckinPanel();
      });
      document.getElementById('btn-qr-save-new').addEventListener('click', async function () {
        var nom = document.getElementById('qr-nombre-nuevo').value.trim();
        if (nom.length < 3) { toast('Escribe tu nombre y apellido.', true); return; }
        try {
          var r = await Store.submitQrAttendance({
            codigo_sesion: ev.codigo_sesion,
            celular: ui.qrState.cel,
            es_servidor: ui.qrState.esServidor,
            colaboro_en: ui.qrState.colab,
            nombre_nuevo: nom
          });
          if (!r.ok) throw new Error(r.error || 'Error registrando asistencia.');
          Store.setQrRemember({ celular: ui.qrState.cel, nombre: r.nombre, es_servidor: ui.qrState.esServidor, colaboro_en: ui.qrState.colab });
          ui.qrState.step = 'done';
          ui.qrState.lastResult = r;
          toast('¡Bienvenido/a y asistencia registrada!');
          renderQrCheckinPanel();
        } catch (err) { toast(err.message, true); }
      });
      return;
    }

    // Paso principal del formulario QR
    box.innerHTML = headerHtml +
      (rem.nombre ? '<div style="font-size:0.78rem;color:var(--ok);margin-bottom:8px">Último registro en este celular: <strong>' + esc(rem.nombre) + '</strong></div>' : '') +
      '<form id="form-qr-checkin">' +
        '<div class="field" style="margin-bottom:10px">' +
          '<label for="qr-cel">Tu número de celular (9 dígitos)</label>' +
          '<input id="qr-cel" type="tel" required placeholder="Ej. 999111222" value="' + esc(curCel) + '" autocomplete="tel">' +
          '<small style="color:var(--muted);font-size:0.74rem">Si es número extranjero, inclúyelo completo (usamos los últimos 9 dígitos como identificador).</small>' +
        '</div>' +
        '<div class="form-row cols-2" style="margin-bottom:12px">' +
          '<div class="field"><label for="qr-srv">Participación</label>' +
            '<select id="qr-srv">' +
              '<option value="1"' + (curEsSrv ? ' selected' : '') + '>Servidor / Equipo</option>' +
              '<option value="0"' + (!curEsSrv ? ' selected' : '') + '>Caminante / Invitado</option>' +
            '</select>' +
          '</div>' +
          '<div class="field"><label for="qr-colab">Área donde sirves (opcional)</label>' +
            '<input id="qr-colab" type="text" placeholder="Ej. Palancas, Cocinita, Logística" value="' + esc(curColab) + '">' +
          '</div>' +
        '</div>' +
        '<button class="btn btn-primary" type="submit" style="width:100%"' + (ev.abierta ? '' : ' disabled') + '>Confirmar Mi Asistencia</button>' +
      '</form>';

    document.getElementById('form-qr-checkin').addEventListener('submit', async function (e) {
      e.preventDefault();
      var celVal = document.getElementById('qr-cel').value;
      var esSrvVal = document.getElementById('qr-srv').value === '1';
      var colabVal = document.getElementById('qr-colab').value.trim();
      ui.qrState.cel = celVal;
      ui.qrState.esServidor = esSrvVal;
      ui.qrState.colab = colabVal;

      try {
        var r = await Store.submitQrAttendance({
          codigo_sesion: ev.codigo_sesion,
          celular: celVal,
          es_servidor: esSrvVal,
          colaboro_en: colabVal
        });
        if (r && r.estado === 'DESEMPATE_REQUERIDO') {
          ui.qrState.step = 'desempate';
          ui.qrState.candidatos = r.candidatos || [];
          renderQrCheckinPanel();
          return;
        }
        if (r && r.estado === 'NO_ENCONTRADO') {
          ui.qrState.step = 'nuevo';
          renderQrCheckinPanel();
          return;
        }
        if (!r || !r.ok) throw new Error((r && r.error) || 'No se pudo registrar.');
        Store.setQrRemember({ celular: celVal, nombre: r.nombre, es_servidor: esSrvVal, colaboro_en: colabVal });
        ui.qrState.step = 'done';
        ui.qrState.lastResult = r;
        toast('¡Asistencia confirmada!');
        renderQrCheckinPanel();
      } catch (err) { toast(err.message, true); }
    });
  }

  // --- TOPBAR & NAVEGACIÓN 4 PILARES ---
  function renderTopbar() {
    var ses = Store.state.session;
    var pill = document.getElementById('top-mode-pill');
    pill.textContent = Store.state.mode === 'supabase' ? 'En vivo (Supabase)' : 'Modo Local';
    pill.className = Store.state.mode === 'supabase' ? 'mode-pill online' : 'mode-pill demo';

    var userChip = document.getElementById('top-user-chip');
    userChip.textContent = ses.isPublicDonor ? 'Portal Donante' : (ses.nombre + ' · ' + (ROLE_LABELS[ses.rol] || ses.rol));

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

    var hideCom = !Store.state.verComunidad;
    var sCom = document.getElementById('side-btn-comunidad');
    var bCom = document.getElementById('bot-btn-comunidad');
    if (sCom) sCom.classList.toggle('hidden', hideCom);
    if (bCom) bCom.classList.toggle('hidden', hideCom);

    document.querySelectorAll('[data-nav]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-nav') === ui.view);
    });
  }

  // ============================================================================
  // PILAR 1: INICIO / LÍDER
  // ============================================================================
  function renderInicio() {
    var main = document.getElementById('main-content');
    var ses = Store.state.session;
    var cfg = Store.state.config;
    var verCom = Store.state.verComunidad;
    var verFin = Store.state.verFinanzas;

    var skus = Store.computeAllSkusWithCalc();
    var okCount = skus.filter(function (s) { return s.semaforo === 'OK'; }).length;
    var faltCount = skus.filter(function (s) { return s.semaforo === 'FALTANTE'; }).length;
    var alertStock = Store.state.stock.filter(function (l) { return l.estado_hallazgo && l.estado_hallazgo !== 'OK'; }).length;

    var sessionsSorted = (Store.state.sesiones || []).slice().sort(function (a, b) {
      return String(b.fecha || '').localeCompare(String(a.fecha || ''));
    });
    var latestSes = sessionsSorted[0];
    var openSes = sessionsSorted.find(function (s) { return s.abierta; });

    var comunidadMap = {};
    var alejados = [];
    if (verCom) {
      (Store.state.comunidad || []).forEach(function (p) {
        comunidadMap[p.id] = p;
        if (p.estado === 'ACTIVO' && p.asistencias_total > 0 && daysSinceIso(p.ultima_asistencia) > 45) {
          alejados.push(p);
        }
      });
      alejados.sort(function (a, b) {
        return daysSinceIso(a.ultima_asistencia) - daysSinceIso(b.ultima_asistencia);
      });
    }

    // Finanzas acotada (sin bancos ni conciliaciones)
    var dons = Store.state.donaciones || [];
    var penRec = 0, penComp = 0, bienesComp = 0;
    dons.forEach(function (d) {
      if (d.estado === 'CANCELADO') return;
      if (d.tipo_aporte === 'DINERO') {
        if (d.estado === 'RECIBIDO') penRec += Number(d.monto_pen || d.cantidad_comprometida || 0);
        else penComp += Number(d.monto_pen || d.cantidad_comprometida || 0);
      } else {
        bienesComp++;
      }
    });

    // KPIs superiores
    var kpiHtml = '<div class="kpi-grid">';
    if (verCom) {
      var actCount = (Store.state.comunidad || []).filter(function (p) { return p.estado === 'ACTIVO'; }).length;
      var act90 = (Store.state.comunidad || []).filter(function (p) { return p.asistencias_90d > 0; }).length;
      kpiHtml += '<div class="kpi ok"><div class="kpi-label">Comunidad Activa</div><div class="kpi-val">' + actCount + '</div><small style="color:var(--muted)">' + act90 + ' asistieron últimos 90d</small></div>';
    } else {
      kpiHtml += '<div class="kpi ok"><div class="kpi-label">Sesiones Registradas</div><div class="kpi-val">' + sessionsSorted.length + '</div><small style="color:var(--muted)">' + (latestSes ? ('Última: ' + esc(latestSes.total_asistentes || 0) + ' asistentes') : 'Sin sesiones') + '</small></div>';
    }
    kpiHtml += '<div class="kpi ' + (faltCount > 0 ? 'danger' : 'ok') + '"><div class="kpi-label">Logística Almacén</div><div class="kpi-val">' + okCount + ' / ' + skus.length + '</div><small style="color:var(--muted)">' + faltCount + ' faltantes · ' + alertStock + ' alertas</small></div>';
    if (verFin) {
      kpiHtml += '<div class="kpi warn"><div class="kpi-label">Aportes Recibidos (S/)</div><div class="kpi-val">S/ ' + penRec.toFixed(0) + '</div><small style="color:var(--muted)">Pendiente: S/ ' + penComp.toFixed(0) + ' · ' + bienesComp + ' bienes</small></div>';
    } else {
      kpiHtml += '<div class="kpi"><div class="kpi-label">Cumpleaños (30d)</div><div class="kpi-val">' + (Store.state.cumpleanosProximos || []).length + '</div><small style="color:var(--muted)">Para saludar en comunidad</small></div>';
    }
    kpiHtml += '<div class="kpi"><div class="kpi-label">Retiro Base</div><div class="kpi-val">' + (Number(cfg.caminantes_base || 0) + Number(cfg.servidores_base || 0)) + '</div><small style="color:var(--muted)">' + esc(cfg.caminantes_base) + ' cam. + ' + esc(cfg.servidores_base) + ' serv.</small></div>';
    kpiHtml += '</div>';

    // Banner de sesión abierta hoy
    var openBanner = '';
    if (openSes) {
      openBanner = '' +
        '<div class="card" style="border-left:4px solid var(--ok);background:#F0FDF4">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">' +
            '<div>' +
              '<span class="badge ok">REUNIÓN ABIERTA PARA QR</span> ' +
              '<strong style="color:var(--primary);margin-left:6px">' + esc(openSes.titulo_tema) + '</strong>' +
              '<div style="font-size:0.82rem;color:var(--muted);margin-top:4px">' + esc(formatDatePe(openSes.fecha)) + ' · ' + esc(openSes.total_asistentes || 0) + ' registrados</div>' +
            '</div>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
              '<button class="btn btn-primary btn-sm" onclick="window.EmausUI.showSessionQrModal(\'' + esc(openSes.id) + '\')">Proyectar QR Asistencia</button>' +
              '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.goView(\'asistencia\')">Ir a Asistencia</button>' +
            '</div>' +
          '</div>' +
        '</div>';
    }

    // Cumpleaños próximos (30 días)
    var cumples = Store.state.cumpleanosProximos || [];
    var cumplesHtml = '' +
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Próximos Cumpleaños (30 días · ' + cumples.length + ')</h2>' +
          (verCom ? '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.openComFilter(\'CUMPLE\')">Ver todo el mes</button>' : '') +
        '</div>' +
        (cumples.length
          ? '<div class="table-wrap"><table><thead><tr><th>Hermano/a</th><th>Fecha</th><th>Retiro</th><th>Saludo</th></tr></thead><tbody>' +
            cumples.slice(0, 12).map(function (c) {
              var per = verCom ? comunidadMap[c.id] : null;
              var wa = (per && (per.celular_9 || per.celular)) ? buildWaHref(per.celular_9 || per.celular, '¡Feliz cumpleaños ' + c.nombre_mostrar + '! De parte de tu comunidad Emaús NSR te deseamos muchas bendiciones y un gran día. ¡Jesucristo ha resucitado!') : '';
              var cuandoBadge = c.dias_faltantes === 0
                ? '<span class="badge ok">¡HOY!</span>'
                : '<span class="badge info">En ' + esc(c.dias_faltantes) + 'd (' + esc(String(c.dia_cumple).padStart(2, '0')) + '/' + esc(String(c.mes_cumple).padStart(2, '0')) + ')</span>';
              return '<tr>' +
                '<td><strong>' + esc(c.nombre_mostrar) + '</strong><br><small style="color:var(--muted)">' + esc(c.tipo || '') + '</small></td>' +
                '<td>' + cuandoBadge + '</td>' +
                '<td>' + esc(c.retiro_origen || '-') + '</td>' +
                '<td>' + (wa ? '<a class="pill-link" href="' + esc(wa) + '" target="_blank" rel="noopener">WhatsApp</a>' : '<small style="color:var(--muted)">En oración</small>') + '</td>' +
              '</tr>';
            }).join('') +
            '</tbody></table></div>'
          : '<p style="margin:0;color:var(--muted);font-size:0.86rem">Sin cumpleaños registrados en los próximos 30 días.</p>') +
      '</div>';

    // Pulso de Asistencia y Temas
    var pulsoHtml = '' +
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Pulso de Asistencia y Temas</h2>' +
          '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.goView(\'asistencia\')">Historial Completo (' + sessionsSorted.length + ')</button>' +
        '</div>' +
        (sessionsSorted.length
          ? '<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Tema / Programa</th><th>Asistentes</th><th>Servidores</th></tr></thead><tbody>' +
            sessionsSorted.slice(0, 6).map(function (s) {
              return '<tr>' +
                '<td>' + esc(formatDatePe(s.fecha)) + '</td>' +
                '<td><strong>' + esc(s.titulo_tema) + '</strong><br><small style="color:var(--muted)">' + esc(s.programa_nombre || s.tipo || '') + '</small></td>' +
                '<td><strong>' + esc(s.total_asistentes || 0) + '</strong></td>' +
                '<td>' + esc(s.total_servidores || 0) + '</td>' +
              '</tr>';
            }).join('') +
            '</tbody></table></div>'
          : '<p style="margin:0;color:var(--muted);font-size:0.86rem">Aún no hay sesiones registradas.</p>') +
      '</div>';

    // Acercamiento pastoral (>45d sin asistir) solo para Líder General / Coordinador
    var pastoralHtml = '';
    if (verCom) {
      pastoralHtml = '' +
        '<div class="card">' +
          '<div class="card-header">' +
            '<h2 class="card-title">Por Acercar / Llamar (+45 días sin asistir · ' + alejados.length + ')</h2>' +
            '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.openComFilter(\'INACTIVOS\')">Ver Lista Completa</button>' +
          '</div>' +
          '<p style="margin:0 0 10px;font-size:0.82rem;color:var(--muted)">Hermanos que han venido antes y llevan más de 45 días sin registrar asistencia, para saludarlos y saber cómo están.</p>' +
          (alejados.length
            ? '<div class="table-wrap"><table><thead><tr><th>Nombre</th><th>Última Asist.</th><th>Total</th><th>Contacto</th></tr></thead><tbody>' +
              alejados.slice(0, 8).map(function (p) {
                var wa = buildWaHref(p.celular_9 || p.celular, 'Hola ' + p.nombre_completo.split(' ')[0] + ', ¿cómo estás? Te extrañamos en las reuniones de Emaús NSR los miércoles. ¡Un abrazo en Cristo!');
                return '<tr>' +
                  '<td><strong>' + esc(p.nombre_completo) + '</strong><br><small style="color:var(--muted)">' + esc(p.retiro_origen || '') + ' · ' + esc(p.tipo || '') + '</small></td>' +
                  '<td>' + esc(formatDatePe(p.ultima_asistencia)) + '<br><small style="color:var(--warn)">hace ' + esc(daysSinceIso(p.ultima_asistencia)) + ' días</small></td>' +
                  '<td>' + esc(p.asistencias_total) + '</td>' +
                  '<td>' + (wa ? '<a class="pill-link" href="' + esc(wa) + '" target="_blank" rel="noopener">Escribir WA</a>' : '<small style="color:var(--muted)">Sin cel.</small>') + '</td>' +
                '</tr>';
              }).join('') +
              '</tbody></table></div>'
            : '<p style="margin:0;color:var(--ok);font-size:0.86rem">¡Toda la comunidad con historial previo ha asistido en los últimos 45 días!</p>') +
        '</div>';
    }

    main.innerHTML = '' +
      '<div class="card">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">' +
          '<div>' +
            '<h2 class="card-title">Hola, ' + esc(ses.nombre) + '</h2>' +
            '<small style="color:var(--muted)">Centro de Mando · ' + esc(cfg.nombre_retiro) + ' · Rol: ' + esc(ROLE_LABELS[ses.rol] || ses.rol) + '</small>' +
          '</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.goLogTab(\'cajas\')">Abrir 16 Cajas</button>' +
            '<button class="btn btn-accent btn-sm" onclick="window.EmausUI.goLogTab(\'donaciones\')">Aportes y Donaciones</button>' +
            (verCom ? '<button class="btn btn-primary btn-sm" onclick="window.EmausUI.goView(\'comunidad\')">Padrón Comunidad</button>' : '') +
          '</div>' +
        '</div>' +
      '</div>' +
      openBanner +
      kpiHtml +
      cumplesHtml +
      pulsoHtml +
      pastoralHtml;
  }

  // ============================================================================
  // PILAR 2: ASISTENCIA Y TEMAS (QR + SESIONES + PROGRAMAS)
  // ============================================================================
  function renderAsistencia() {
    var main = document.getElementById('main-content');
    var canAdmin = isLiderOrCoord();
    var programas = Store.state.programas || [];
    var sessions = (Store.state.sesiones || []).slice().sort(function (a, b) {
      return String(b.fecha || '').localeCompare(String(a.fecha || ''));
    });

    var filtered = sessions.filter(function (s) {
      if (ui.asistProgFilter !== 'ALL' && s.programa_id !== ui.asistProgFilter) return false;
      if (ui.asistSearch) {
        var q = ui.asistSearch.toLowerCase();
        var hay = (s.titulo_tema + ' ' + s.programa_nombre + ' ' + s.codigo_sesion + ' ' + s.fecha).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var avgAsist = filtered.length
      ? Math.round(filtered.reduce(function (acc, s) { return acc + Number(s.total_asistentes || 0); }, 0) / filtered.length)
      : 0;

    var openSes = sessions.find(function (s) {
      return ui.qrSessionCode ? (s.codigo_sesion === ui.qrSessionCode) : s.abierta;
    });

    var progChips = '<div class="subtabs" style="margin-bottom:10px">' +
      '<button class="btn btn-sm ' + (ui.asistProgFilter === 'ALL' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setAsistProg(\'ALL\')">Todos los Programas (' + sessions.length + ')</button>' +
      programas.map(function (p) {
        return '<button class="btn btn-sm ' + (ui.asistProgFilter === p.id ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setAsistProg(\'' + esc(p.id) + '\')">' + esc(p.nombre) + '</button>';
      }).join('') +
    '</div>';

    var activeCard = '';
    if (openSes) {
      activeCard = '' +
        '<div class="card" style="border-left:4px solid var(--primary)">' +
          '<div class="card-header">' +
            '<div>' +
              '<span class="badge ' + (openSes.abierta ? 'ok' : 'warn') + '">' + (openSes.abierta ? 'SESIÓN ACTIVA PARA QR' : 'SESIÓN SELECCIONADA') + '</span>' +
              '<h2 class="card-title" style="margin-top:6px">' + esc(openSes.titulo_tema) + '</h2>' +
              '<small style="color:var(--muted)">' + esc(formatDatePe(openSes.fecha)) + ' · Código: <code>' + esc(openSes.codigo_sesion) + '</code> · ' + esc(openSes.programa_nombre || openSes.tipo) + '</small>' +
            '</div>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
              '<button class="btn btn-primary btn-sm" onclick="window.EmausUI.showSessionQrModal(\'' + esc(openSes.id) + '\')">Ver / Imprimir QR</button>' +
              (openSes.abierta ? '<button class="btn btn-accent btn-sm" onclick="window.EmausUI.openSelfCheckinModal(\'' + esc(openSes.codigo_sesion) + '\')">Registrar Mi Asistencia</button>' : '') +
            '</div>' +
          '</div>' +
        '</div>';
    }

    var rowsHtml = filtered.map(function (s) {
      return '<tr>' +
        '<td><strong>' + esc(formatDatePe(s.fecha)) + '</strong><br><small style="color:var(--muted)"><code>' + esc(s.codigo_sesion) + '</code></small></td>' +
        '<td><strong>' + esc(s.titulo_tema) + '</strong><br><small style="color:var(--muted)">' + esc(s.programa_nombre || s.tipo) + '</small></td>' +
        '<td><span class="badge ' + (s.abierta ? 'ok' : 'info') + '">' + (s.abierta ? 'Abierta' : 'Cerrada') + '</span></td>' +
        '<td><strong>' + esc(s.total_asistentes || 0) + '</strong><br><small style="color:var(--muted)">' + esc(s.total_servidores || 0) + ' serv.</small></td>' +
        '<td>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
            '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.showSessionQrModal(\'' + esc(s.id) + '\')">QR</button>' +
            (canAdmin ? '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.openSesionDetalleModal(\'' + esc(s.id) + '\')">Asistentes / Manual</button>' : '') +
            (canAdmin ? '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.openSesionModal(\'' + esc(s.id) + '\')">Editar</button>' : '') +
          '</div>' +
        '</td>' +
      '</tr>';
    }).join('');

    main.innerHTML = '' +
      activeCard +
      '<div class="kpi-grid">' +
        '<div class="kpi ok"><div class="kpi-label">Sesiones Filtradas</div><div class="kpi-val">' + filtered.length + '</div></div>' +
        '<div class="kpi"><div class="kpi-label">Afluencia Promedio</div><div class="kpi-val">' + avgAsist + '</div></div>' +
        '<div class="kpi"><div class="kpi-label">Programas Activos</div><div class="kpi-val">' + programas.length + '</div></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Reuniones, Temas y Formaciones</h2>' +
          (canAdmin ? '<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn btn-outline btn-sm" onclick="window.EmausUI.openProgramaModal()">+ Programa</button><button class="btn btn-primary btn-sm" onclick="window.EmausUI.openSesionModal(\'\')">+ Nueva Sesión</button></div>' : '') +
        '</div>' +
        progChips +
        '<div class="field" style="margin-bottom:12px"><input id="inp-asist-search" type="search" placeholder="Buscar por tema, fecha o código..." value="' + esc(ui.asistSearch) + '"></div>' +
        '<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Tema / Programa</th><th>Estado</th><th>Afluencia</th><th>Acciones</th></tr></thead><tbody>' +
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
  // PILAR 3: COMUNIDAD (SOLO LÍDER GENERAL / COORDINADOR)
  // ============================================================================
  function renderComunidad() {
    var main = document.getElementById('main-content');
    if (!Store.state.verComunidad) {
      main.innerHTML = '<div class="card"><p style="color:var(--danger)">Acceso restringido al Líder General o Coordinador.</p></div>';
      return;
    }

    var all = Store.state.comunidad || [];
    var curMonth = new Date().getMonth() + 1;

    // Detectar celulares compartidos (últimos 9 dígitos > 1 persona)
    var celCount = {};
    all.forEach(function (p) {
      if (p.celular_9) celCount[p.celular_9] = (celCount[p.celular_9] || 0) + 1;
    });

    var filtered = all.filter(function (p) {
      if (ui.comFilter === 'SERVIDOR' && p.tipo !== 'SERVIDOR') return false;
      if (ui.comFilter === 'CUMPLE' && Number(p.mes_cumple) !== curMonth) return false;
      if (ui.comFilter === 'SIN_CEL' && p.celular_9) return false;
      if (ui.comFilter === 'INACTIVOS' && !(p.estado === 'ACTIVO' && p.asistencias_total > 0 && daysSinceIso(p.ultima_asistencia) > 45)) return false;
      if (ui.comSearch) {
        var q = ui.comSearch.toLowerCase();
        var hay = ((p.nombre_completo || '') + ' ' + (p.codigo_persona || '') + ' ' + (p.celular || '') + ' ' + (p.celular_9 || '') + ' ' + (p.retiro_origen || '') + ' ' + (p.parroquia || '') + ' ' + (p.equipo_habitual || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var visible = filtered.slice(0, ui.comLimit);
    var sinCelCount = all.filter(function (p) { return !p.celular_9; }).length;
    var servCount = all.filter(function (p) { return p.tipo === 'SERVIDOR'; }).length;

    var rowsHtml = visible.map(function (p) {
      var sharedBadge = (p.celular_9 && celCount[p.celular_9] > 1) ? '<br><span class="badge warn">Compartido</span>' : '';
      var celHtml = p.celular_9
        ? ('<strong>' + esc(p.celular_9) + '</strong>' + (p.celular && p.celular !== p.celular_9 ? '<br><small style="color:var(--muted)">Orig: ' + esc(p.celular) + '</small>' : '') + sharedBadge)
        : '<span class="badge danger">Sin celular</span>';
      return '<tr>' +
        '<td><code>' + esc(p.codigo_persona) + '</code><br><span class="badge ' + (p.tipo === 'SERVIDOR' ? 'ok' : 'info') + '">' + esc(p.tipo || 'SERVIDOR') + '</span></td>' +
        '<td><strong>' + esc(p.nombre_completo) + '</strong><br><small style="color:var(--muted)">Retiro: ' + esc(p.retiro_origen || '-') + ' · ' + esc(p.parroquia || 'NSR') + '</small></td>' +
        '<td>' + celHtml + '</td>' +
        '<td><strong>' + esc(p.asistencias_total || 0) + '</strong> asist.<br><small style="color:var(--muted)">Últ: ' + esc(formatDatePe(p.ultima_asistencia)) + '</small></td>' +
        '<td>' + (p.total_donaciones > 0 ? ('<strong>' + esc(p.total_donaciones) + '</strong> ap.' + (p.total_aportado_pen > 0 ? '<br><small>S/ ' + esc(p.total_aportado_pen) + '</small>' : '')) : '<small style="color:var(--muted)">-</small>') + '</td>' +
        '<td>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
            '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.openPersonaDetailModal(\'' + esc(p.id) + '\')">Ver</button>' +
            '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.openPersonaModal(\'' + esc(p.id) + '\')">Editar</button>' +
          '</div>' +
        '</td>' +
      '</tr>';
    }).join('');

    main.innerHTML = '' +
      '<div class="kpi-grid">' +
        '<div class="kpi ok"><div class="kpi-label">Padrón Total</div><div class="kpi-val">' + all.length + '</div></div>' +
        '<div class="kpi"><div class="kpi-label">Servidores</div><div class="kpi-val">' + servCount + '</div></div>' +
        '<div class="kpi warn"><div class="kpi-label">Sin Celular</div><div class="kpi-val">' + sinCelCount + '</div></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Maestro de Comunidad (' + filtered.length + ' encontrados)</h2>' +
          '<button class="btn btn-primary btn-sm" onclick="window.EmausUI.openPersonaModal(\'\')">+ Nueva Persona</button>' +
        '</div>' +
        '<div class="subtabs">' +
          '<button class="btn btn-sm ' + (ui.comFilter === 'ALL' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setComFilter(\'ALL\')">Todos</button>' +
          '<button class="btn btn-sm ' + (ui.comFilter === 'SERVIDOR' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setComFilter(\'SERVIDOR\')">Servidores</button>' +
          '<button class="btn btn-sm ' + (ui.comFilter === 'CUMPLE' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setComFilter(\'CUMPLE\')">Cumpleaños Mes</button>' +
          '<button class="btn btn-sm ' + (ui.comFilter === 'SIN_CEL' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setComFilter(\'SIN_CEL\')">Sin Celular (' + sinCelCount + ')</button>' +
          '<button class="btn btn-sm ' + (ui.comFilter === 'INACTIVOS' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.setComFilter(\'INACTIVOS\')">Alejados (+45d)</button>' +
        '</div>' +
        '<div class="field" style="margin-bottom:12px"><input id="inp-com-search" type="search" placeholder="Buscar por nombre, celular (9 dígitos), retiro o parroquia..." value="' + esc(ui.comSearch) + '"></div>' +
        '<div class="table-wrap"><table><thead><tr><th>Código</th><th>Nombre y Retiro</th><th>Celular (ID 9d)</th><th>Asistencia</th><th>Aportes</th><th>Acciones</th></tr></thead><tbody>' +
        (rowsHtml || '<tr><td colspan="6" style="text-align:center;color:var(--muted)">Sin registros con ese filtro.</td></tr>') +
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
      moreBtn.addEventListener('click', function () {
        ui.comLimit += 100;
        renderComunidad();
      });
    }
  }

  // ============================================================================
  // PILAR 4: LOGÍSTICA Y ALMACÉN (SUB-PESTAÑAS V1 + FINANZAS ACOTADA)
  // ============================================================================
  function renderLogistica() {
    var main = document.getElementById('main-content');
    var subtabs = '' +
      '<div class="subtabs no-print">' +
        '<button class="btn btn-sm ' + (ui.logTab === 'resumen' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goLogTab(\'resumen\')">Resumen</button>' +
        '<button class="btn btn-sm ' + (ui.logTab === 'cajas' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goLogTab(\'cajas\')">16 Cajas</button>' +
        '<button class="btn btn-sm ' + (ui.logTab === 'catalogo' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goLogTab(\'catalogo\')">Catálogo y Req.</button>' +
        '<button class="btn btn-sm ' + (ui.logTab === 'donaciones' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goLogTab(\'donaciones\')">Donaciones y Aportes</button>' +
        '<button class="btn btn-sm ' + (ui.logTab === 'mando' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goLogTab(\'mando\')">Mando de Caja</button>' +
      '</div>';

    if (ui.logTab === 'cajas') {
      if (ui.selectedCaja) { renderCajaDetalle(main, subtabs, ui.selectedCaja); return; }
      renderCajas(main, subtabs);
      return;
    }
    if (ui.logTab === 'catalogo') { renderCatalogo(main, subtabs); return; }
    if (ui.logTab === 'donaciones') { renderDonaciones(main, subtabs); return; }
    if (ui.logTab === 'mando') { renderMando(main, subtabs); return; }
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
    if (!caja) {
      ui.selectedCaja = null;
      renderCajas(main, subtabs);
      return;
    }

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
          '<h2 class="card-title">Necesidades del Retiro (Compras, Impresión y Donaciones)</h2>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
            '<button class="btn btn-accent btn-sm" onclick="window.EmausUI.donateModal(\'\', 1, \'BIEN\')">+ Donar Ítem</button>' +
            '<button class="btn btn-primary btn-sm" onclick="window.EmausUI.donateModal(\'\', 50, \'DINERO\')">+ Aporte S/</button>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap"><table><thead><tr><th>Ítem</th><th>Modo</th><th>Stock / Req.</th><th>Faltante</th><th>Comprometido</th><th>Resta</th><th></th></tr></thead><tbody>' +
        (rowsFalt || '<tr><td colspan="7" style="text-align:center;color:var(--muted)">Aún no hay faltantes calculados. Llena REQ_FIJO o REQ_POR_PERSONA en Catálogo.</td></tr>') +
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

  function renderPublicDonorView() {
    var main = document.getElementById('main-content');
    var necs = Store.state.necesidadesPublicas || [];
    var res = Store.state.donacionesResumenPublico || [];

    main.innerHTML = '' +
      '<div class="card">' +
        '<div class="card-header">' +
          '<div>' +
            '<h2 class="card-title">Portal Comunitario de Donaciones Emaús NSR</h2>' +
            '<small style="color:var(--muted)">Consulta lo que falta para el próximo retiro u ofrece un aporte económico. Por privacidad, no se muestran datos personales.</small>' +
          '</div>' +
          '<button class="btn btn-outline btn-sm" onclick="window.EmausUI.logout()">Salir / Ingresar como Servidor</button>' +
        '</div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">' +
          '<button class="btn btn-accent" onclick="window.EmausUI.donateModal(\'\', 1, \'BIEN\')">+ Donar Ítem</button>' +
          '<button class="btn btn-primary" onclick="window.EmausUI.donateModal(\'\', 50, \'DINERO\')">+ Ofrecer Aporte Económico (S/)</button>' +
        '</div>' +
        '<div class="table-wrap"><table><thead><tr><th>Ítem Necesario</th><th>Faltante aprox.</th><th></th></tr></thead><tbody>' +
        (necs.length
          ? necs.map(function (n) {
              return '<tr><td><strong>' + esc(n.descripcion_canonica) + '</strong><br><small style="color:var(--muted)">' + esc(n.atributo_variante || '') + '</small></td>' +
                '<td><strong>' + esc(n.faltante) + '</strong> ' + esc(n.um_estandar) + '</td>' +
                '<td><button class="btn btn-accent btn-sm" onclick="window.EmausUI.donateModal(\'' + esc(n.id_sku) + '\', ' + esc(n.faltante) + ', \'BIEN\')">Yo dono esto</button></td></tr>';
            }).join('')
          : '<tr><td colspan="3" style="color:var(--muted)">Los requerimientos por retiro están cargándose. Igual puedes registrar una donación libre o aporte económico arriba.</td></tr>') +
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

  // --- Mando de Caja (QRs 16 Cajas, Auditoría, Usuarios/Roles con Activar/Desactivar, Excel/Supabase) ---
  async function renderMando(main, subtabs) {
    var tabs = subtabs +
      '<div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">' +
        '<button class="btn btn-sm ' + (ui.mandoTab === 'qr' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goMando(\'qr\')">Etiquetas QR (16 Cajas)</button>' +
        '<button class="btn btn-sm ' + (ui.mandoTab === 'audit' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goMando(\'audit\')">Auditoría</button>' +
        (isLiderOrCoord() ? '<button class="btn btn-sm ' + (ui.mandoTab === 'users' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goMando(\'users\')">Usuarios y Roles</button>' : '') +
        '<button class="btn btn-sm ' + (ui.mandoTab === 'sync' ? 'btn-primary' : 'btn-outline') + '" onclick="window.EmausUI.goMando(\'sync\')">Excel & Supabase</button>' +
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

    if (ui.mandoTab === 'users' && isLiderOrCoord()) {
      main.innerHTML = tabs + '<div class="card"><p>Cargando usuarios...</p></div>';
      try {
        var users = await Store.loadUsers();
        var rolesOpts = ['SERVIDOR', 'LOGISTICA', 'LIDER_SUBAREA', 'LIDER_FINANZAS', 'COORDINADOR', 'LIDER_GENERAL'];
        main.innerHTML = tabs +
          '<div class="card">' +
            '<div class="card-header"><h2 class="card-title">Crear / Actualizar Usuario Autorizado (PIN)</h2></div>' +
            '<div class="form-row cols-3">' +
              '<div class="field"><label>Nombre completo</label><input id="u-nom" type="text" placeholder="Ej. Juan Pérez"></div>' +
              '<div class="field"><label>Celular (solo dígitos)</label><input id="u-cel" type="tel" placeholder="999888777"></div>' +
              '<div class="field"><label>PIN (mín. 4 dígitos o vacío si editas)</label><input id="u-pin" type="password" placeholder="****"></div>' +
            '</div>' +
            '<div class="form-row cols-3" style="margin-top:8px;margin-bottom:12px">' +
              '<div class="field"><label>Rol</label><select id="u-rol">' + rolesOpts.map(function (r) { return '<option value="' + r + '">' + esc(r + ' · ' + (ROLE_LABELS[r] || r)) + '</option>'; }).join('') + '</select></div>' +
              '<div class="field"><label>Subárea asignada</label><input id="u-sub" type="text" value="TODAS" placeholder="Ej. TODAS, Palancas, Cocinita"></div>' +
              '<div class="field"><label>Estado</label><select id="u-act"><option value="1">ACTIVO</option><option value="0">INACTIVO</option></select></div>' +
            '</div>' +
            '<button id="btn-save-user" class="btn btn-primary">Guardar Usuario</button>' +
          '</div>' +
          '<div class="card">' +
            '<h3 class="card-title" style="margin-bottom:10px">Personal Autorizado con PIN (' + users.length + ')</h3>' +
            '<div class="table-wrap"><table><thead><tr><th>Nombre</th><th>Celular</th><th>Rol / Subárea</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>' +
            users.map(function (u) {
              return '<tr>' +
                '<td><strong>' + esc(u.nombre_completo) + '</strong></td>' +
                '<td>' + esc(u.celular) + '</td>' +
                '<td><span class="badge info">' + esc(u.rol) + '</span><br><small style="color:var(--muted)">' + esc(u.subarea_asignada || 'TODAS') + '</small></td>' +
                '<td>' + (u.activo ? '<span class="badge ok">ACTIVO</span>' : '<span class="badge danger">INACTIVO</span>') + '</td>' +
                '<td>' +
                  '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
                    '<button class="btn btn-outline btn-sm u-edit-btn" data-uid="' + esc(u.id) + '">Editar</button>' +
                    '<button class="btn ' + (u.activo ? 'btn-outline' : 'btn-primary') + ' btn-sm u-toggle-btn" data-uid="' + esc(u.id) + '">' + (u.activo ? 'Desactivar' : 'Reactivar') + '</button>' +
                  '</div>' +
                '</td>' +
              '</tr>';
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
              subarea_asignada: document.getElementById('u-sub').value || 'TODAS',
              activo: document.getElementById('u-act').value === '1'
            });
            toast('Usuario guardado.');
            renderLogistica();
          } catch (err) { toast(err.message, true); }
        });

        main.querySelectorAll('.u-edit-btn').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var u = users.find(function (x) { return String(x.id) === btn.getAttribute('data-uid'); });
            if (!u) return;
            document.getElementById('u-nom').value = u.nombre_completo || '';
            document.getElementById('u-cel').value = u.celular || '';
            document.getElementById('u-pin').value = '';
            document.getElementById('u-rol').value = u.rol || 'SERVIDOR';
            document.getElementById('u-sub').value = u.subarea_asignada || 'TODAS';
            document.getElementById('u-act').value = u.activo ? '1' : '0';
            document.getElementById('u-nom').focus();
            toast('Edita los campos arriba y pulsa Guardar Usuario.');
          });
        });

        main.querySelectorAll('.u-toggle-btn').forEach(function (btn) {
          btn.addEventListener('click', async function () {
            var u = users.find(function (x) { return String(x.id) === btn.getAttribute('data-uid'); });
            if (!u) return;
            try {
              await Store.saveUser({
                nombre_completo: u.nombre_completo,
                celular: u.celular,
                pin: '',
                rol: u.rol,
                subarea_asignada: u.subarea_asignada || 'TODAS',
                activo: !u.activo
              });
              toast(u.activo ? 'Usuario desactivado.' : 'Usuario reactivado.');
              renderLogistica();
            } catch (err) { toast(err.message, true); }
          });
        });
      } catch (err) { main.innerHTML = tabs + '<div class="card"><p style="color:var(--danger)">' + esc(err.message) + '</p></div>'; }
      return;
    }

    if (ui.mandoTab === 'sync') {
      var cur = Store.getSavedSbConfig();
      var editableExcel = canEditParamsAndExcel();
      main.innerHTML = tabs +
        '<div class="card">' +
          '<h2 class="card-title" style="margin-bottom:8px">Sincronizar con Excel Maestro</h2>' +
          '<p style="font-size:0.86rem;color:var(--muted)">Cuando actualices requerimientos o conteos en <code>Emaus_Inventario_Maestro_V1.xlsx</code>, súbelo aquí para actualizar la app.</p>' +
          '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">' +
            (editableExcel ? '<input id="inp-excel-file" type="file" accept=".xlsx,.xls">' : '<span class="badge info">Importar reservado para Logística / Coordinación</span>') +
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

      var fImp = document.getElementById('inp-excel-file');
      if (fImp) {
        fImp.addEventListener('change', async function (e) {
          var f = e.target.files[0];
          if (!f) return;
          try {
            var r = await Store.importExcelFile(f);
            toast('Importado Excel: ' + r.skus + ' SKUs y ' + r.lineas + ' líneas.');
          } catch (err) { toast(err.message, true); }
        });
      }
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
    }
  }

  // ============================================================================
  // MODALES Y ACCIONES GLOBALES (window.EmausUI)
  // ============================================================================
  function openPersonaModalFn(idPersona) {
    var p = idPersona ? (Store.state.comunidad || []).find(function (x) { return x.id === idPersona; }) : null;
    p = p || { id: '', nombre_completo: '', cumpleanero: '', celular: '', email: '', fecha_nacimiento: '', retiro_origen: '', parroquia: 'NSR', num_servicios: 0, tipo: 'SERVIDOR', estado: 'ACTIVO', equipo_habitual: '', notas: '' };
    openModal(p.id ? ('Editar: ' + p.nombre_completo) : 'Nueva Persona en Comunidad',
      '<div class="form-row cols-2">' +
        '<div class="field"><label>Nombre Completo *</label><input id="mp-nom" type="text" value="' + esc(p.nombre_completo) + '"></div>' +
        '<div class="field"><label>Nombre para saludo (Cumpleaños)</label><input id="mp-cum" type="text" value="' + esc(p.cumpleanero || '') + '" placeholder="Ej. Juan"></div>' +
      '</div>' +
      '<div class="form-row cols-2" style="margin-top:8px">' +
        '<div class="field"><label>Celular (se indexan últimos 9 dígitos)</label><input id="mp-cel" type="tel" value="' + esc(p.celular || p.celular_9 || '') + '" placeholder="999888777"></div>' +
        '<div class="field"><label>Correo electrónico</label><input id="mp-ema" type="email" value="' + esc(p.email || '') + '"></div>' +
      '</div>' +
      '<div class="form-row cols-3" style="margin-top:8px">' +
        '<div class="field"><label>Fecha nacimiento</label><input id="mp-fnac" type="date" value="' + esc(p.fecha_nacimiento ? String(p.fecha_nacimiento).slice(0, 10) : '') + '"></div>' +
        '<div class="field"><label>Retiro origen</label><input id="mp-ret" type="text" value="' + esc(p.retiro_origen || '') + '" placeholder="Ej. XVII"></div>' +
        '<div class="field"><label>Parroquia</label><input id="mp-par" type="text" value="' + esc(p.parroquia || 'NSR') + '"></div>' +
      '</div>' +
      '<div class="form-row cols-3" style="margin-top:8px">' +
        '<div class="field"><label>Tipo</label><select id="mp-tip">' + ['SERVIDOR', 'CAMINANTE', 'SACERDOTE', 'COLABORADOR'].map(function (t) { return '<option value="' + t + '"' + (p.tipo === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>Estado</label><select id="mp-est">' + ['ACTIVO', 'PAUSA', 'INACTIVO'].map(function (e) { return '<option value="' + e + '"' + (p.estado === e ? ' selected' : '') + '>' + e + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label># Servicios</label><input id="mp-srv" type="number" min="0" value="' + esc(p.num_servicios || 0) + '"></div>' +
      '</div>' +
      '<div class="field" style="margin-top:8px"><label>Equipo / Área habitual</label><input id="mp-equ" type="text" value="' + esc(p.equipo_habitual || '') + '"></div>' +
      '<div class="field" style="margin:8px 0 12px"><label>Notas</label><textarea id="mp-not" rows="2">' + esc(p.notas || '') + '</textarea></div>' +
      '<button id="btn-mp-save" class="btn btn-primary" style="width:100%">Guardar en Padrón</button>'
    );

    document.getElementById('btn-mp-save').addEventListener('click', async function () {
      var nom = document.getElementById('mp-nom').value.trim();
      if (!nom) { toast('El nombre completo es obligatorio.', true); return; }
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
          notas: document.getElementById('mp-not').value.trim()
        });
        closeModal();
        toast(p.id ? 'Persona actualizada.' : 'Persona agregada al padrón.');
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
        '<div><span class="badge ' + (p.tipo === 'SERVIDOR' ? 'ok' : 'info') + '">' + esc(p.tipo) + '</span> <span class="badge info">' + esc(p.estado) + '</span></div>' +
        '<div><strong>Celular (ID 9d):</strong> ' + esc(p.celular_9 || 'Sin celular') + (p.celular && p.celular !== p.celular_9 ? (' (Original: ' + esc(p.celular) + ')') : '') + '</div>' +
        '<div><strong>Retiro / Parroquia:</strong> ' + esc(p.retiro_origen || '-') + ' · ' + esc(p.parroquia || 'NSR') + ' · <strong>Servicios:</strong> ' + esc(p.num_servicios || 0) + '</div>' +
        '<div><strong>Cumpleaños:</strong> ' + (p.dia_cumple && p.mes_cumple ? (esc(String(p.dia_cumple).padStart(2, '0')) + '/' + esc(String(p.mes_cumple).padStart(2, '0'))) : '-') + '</div>' +
        '<div><strong>Asistencias registradas:</strong> ' + esc(p.asistencias_total || 0) + ' (90d: ' + esc(p.asistencias_90d || 0) + ', última: ' + esc(formatDatePe(p.ultima_asistencia)) + ')</div>' +
        '<div><strong>Donaciones / Aportes vinculados:</strong> ' + esc(p.total_donaciones || 0) + (p.total_aportado_pen > 0 ? (' (S/ ' + esc(p.total_aportado_pen) + ' recibidos)') : '') + '</div>' +
        (p.equipo_habitual ? '<div><strong>Equipo habitual:</strong> ' + esc(p.equipo_habitual) + '</div>' : '') +
        (p.notas ? '<div><strong>Notas:</strong> ' + esc(p.notas) + '</div>' : '') +
      '</div>' +
      '<div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">' +
        (wa ? '<a class="pill-link" href="' + esc(wa) + '" target="_blank" rel="noopener">Abrir WhatsApp</a>' : '') +
        '<button id="btn-pd-edit" class="btn btn-primary btn-sm">Editar Datos / Celular</button>' +
      '</div>'
    );
    document.getElementById('btn-pd-edit').addEventListener('click', function () {
      openPersonaModalFn(p.id);
    });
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

  function openSesionModalFn(sesionId) {
    var s = sesionId ? (Store.state.sesiones || []).find(function (x) { return x.id === sesionId; }) : null;
    var hoyIso = new Date().toISOString().slice(0, 10);
    s = s || { id: '', fecha: hoyIso, titulo_tema: '', tipo: 'REUNION', programa_id: (Store.state.programas[0] && Store.state.programas[0].id) || '', abierta: true, notas: '' };
    var progs = Store.state.programas || [];

    openModal(s.id ? ('Editar Sesión: ' + s.codigo_sesion) : 'Nueva Reunión / Tema con QR',
      '<div class="form-row cols-2">' +
        '<div class="field"><label>Fecha *</label><input id="ms-fec" type="date" value="' + esc(String(s.fecha || hoyIso).slice(0, 10)) + '"></div>' +
        '<div class="field"><label>Tipo</label><select id="ms-tip">' + ['REUNION', 'CAPACITACION', 'RETIRO', 'JORNADA', 'OTRO'].map(function (t) { return '<option value="' + t + '"' + (s.tipo === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div>' +
      '</div>' +
      '<div class="field" style="margin-top:8px"><label>Tema o Título *</label><input id="ms-tem" type="text" value="' + esc(s.titulo_tema) + '" placeholder="Ej. Preparación logística y servicio"></div>' +
      '<div class="form-row cols-2" style="margin-top:8px">' +
        '<div class="field"><label>Programa</label><select id="ms-prg"><option value="">(Sin programa específico)</option>' + progs.map(function (pr) { return '<option value="' + esc(pr.id) + '"' + (s.programa_id === pr.id ? ' selected' : '') + '>' + esc(pr.nombre) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>Registro por QR</label><select id="ms-abi"><option value="1"' + (s.abierta !== false ? ' selected' : '') + '>Abierto (recibe QR)</option><option value="0"' + (s.abierta === false ? ' selected' : '') + '>Cerrado</option></select></div>' +
      '</div>' +
      '<div class="field" style="margin:8px 0 12px"><label>Notas</label><textarea id="ms-not" rows="2">' + esc(s.notas || '') + '</textarea></div>' +
      '<button id="btn-ms-save" class="btn btn-primary" style="width:100%">Guardar Sesión y Generar QR</button>'
    );

    document.getElementById('btn-ms-save').addEventListener('click', async function () {
      var tem = document.getElementById('ms-tem').value.trim();
      var fec = document.getElementById('ms-fec').value;
      if (!tem || !fec) { toast('Fecha y tema son obligatorios.', true); return; }
      try {
        await Store.saveSesion({
          id: s.id || null,
          fecha: fec,
          titulo_tema: tem,
          tipo: document.getElementById('ms-tip').value,
          programa_id: document.getElementById('ms-prg').value || null,
          abierta: document.getElementById('ms-abi').value === '1',
          notas: document.getElementById('ms-not').value.trim()
        });
        closeModal();
        toast(s.id ? 'Sesión actualizada.' : 'Sesión creada y lista para QR.');
        render();
      } catch (err) { toast(err.message, true); }
    });
  }

  async function openSesionDetalleModalFn(sesionId) {
    var sesEv = (Store.state.sesiones || []).find(function (x) { return x.id === sesionId; });
    if (!sesEv) return;
    openModal('Asistentes · ' + formatDatePe(sesEv.fecha), '<p style="color:var(--muted)">Cargando lista nominal...</p>');
    try {
      var list = await Store.loadSesionDetalle(sesionId);
      var presentIds = {};
      list.forEach(function (a) { presentIds[a.persona_id] = true; });

      function paintBody(qManual) {
        var manualMatches = [];
        if (qManual && Store.state.verComunidad) {
          var q = qManual.toLowerCase();
          manualMatches = (Store.state.comunidad || []).filter(function (cp) {
            return !presentIds[cp.id] && ((cp.nombre_completo || '').toLowerCase().indexOf(q) !== -1 || (cp.celular_9 || '').indexOf(q) !== -1);
          }).slice(0, 8);
        }

        document.getElementById('modal-body').innerHTML = '' +
          '<div style="margin-bottom:10px"><strong>' + esc(sesEv.titulo_tema) + '</strong><br><small style="color:var(--muted)">Total presentes: ' + list.length + '</small></div>' +
          '<div style="background:var(--bg);padding:10px;border-radius:10px;margin-bottom:12px">' +
            '<div class="field"><label>Agregar / marcar asistencia manual</label><input id="inp-man-q" type="search" value="' + esc(qManual || '') + '" placeholder="Busca por nombre o celular..."></div>' +
            (manualMatches.length
              ? '<div style="margin-top:8px;display:flex;flex-direction:column;gap:6px">' +
                  manualMatches.map(function (m) {
                    return '<div style="display:flex;justify-content:space-between;align-items:center;font-size:0.84rem"><span>' + esc(m.nombre_completo) + ' <small style="color:var(--muted)">(' + esc(m.celular_9 || 'Sin cel.') + ')</small></span>' +
                      '<button type="button" class="btn btn-primary btn-sm man-add-btn" data-pid="' + esc(m.id) + '" data-srv="' + (m.tipo === 'SERVIDOR' ? '1' : '0') + '">+ Presente</button></div>';
                  }).join('') +
                '</div>'
              : '') +
          '</div>' +
          '<div class="table-wrap" style="max-height:320px;overflow:auto"><table><thead><tr><th>Nombre</th><th>Tipo</th><th>Origen</th><th></th></tr></thead><tbody>' +
          (list.length
            ? list.map(function (a) {
                return '<tr><td><strong>' + esc(a.nombre_completo) + '</strong><br><small style="color:var(--muted)">' + esc(a.codigo_persona || '') + (a.colaboro_en ? (' · ' + esc(a.colaboro_en)) : '') + '</small></td>' +
                  '<td><span class="badge ' + (a.es_servidor ? 'ok' : 'info') + '">' + (a.es_servidor ? 'Servidor' : 'Caminante') + '</span></td>' +
                  '<td><small>' + esc(a.origen || '') + '</small></td>' +
                  '<td><button type="button" class="btn btn-outline btn-sm man-del-btn" data-pid="' + esc(a.persona_id) + '">Quitar</button></td></tr>';
              }).join('')
            : '<tr><td colspan="4" style="color:var(--muted)">Sin asistentes registrados en esta sesión.</td></tr>') +
          '</tbody></table></div>';

        var inpQ = document.getElementById('inp-man-q');
        inpQ.focus();
        inpQ.setSelectionRange(inpQ.value.length, inpQ.value.length);
        inpQ.addEventListener('input', function (e) { paintBody(e.target.value); });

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

  function showSessionQrModalFn(sesionId) {
    var ev = (Store.state.sesiones || []).find(function (s) { return s.id === sesionId; });
    if (!ev) return;
    var url = getAppBaseUrl() + '#/asistencia/' + ev.codigo_sesion;
    openModal('QR de Asistencia · ' + formatDatePe(ev.fecha),
      '<div style="text-align:center">' +
        '<div style="font-weight:800;color:var(--primary);font-size:1.05rem;margin-bottom:4px">' + esc(ev.titulo_tema) + '</div>' +
        '<div style="font-size:0.82rem;color:var(--muted);margin-bottom:12px">' + esc(ev.programa_nombre || ev.tipo) + ' · ' + (ev.abierta ? 'Registro Abierto' : 'Cerrado') + '</div>' +
        '<div style="display:inline-block;padding:14px;border:2px solid var(--primary);border-radius:14px;background:#fff">' + QR.toSvg(url, 220) + '</div>' +
        '<p style="font-size:0.8rem;color:var(--muted);margin:10px 0">Escanea desde tu celular e ingresa tus 9 dígitos para marcar asistencia.</p>' +
        '<p style="font-size:0.74rem;color:var(--muted);word-break:break-all"><code>' + esc(url) + '</code></p>' +
        '<button class="btn btn-primary no-print" onclick="window.print()">Imprimir / Guardar PDF</button>' +
      '</div>'
    );
  }

  function openSelfCheckinModalFn(codigoSesion) {
    var rem = Store.getQrRemember() || {};
    var ses = Store.state.session || {};
    openModal('Marcar Mi Asistencia',
      '<div class="field" style="margin-bottom:10px"><label>Celular (9 dígitos)</label><input id="msc-cel" type="tel" value="' + esc(rem.celular || '') + '" placeholder="999888777"></div>' +
      '<div class="form-row cols-2" style="margin-bottom:12px">' +
        '<div class="field"><label>Participación</label><select id="msc-srv"><option value="1">Servidor</option><option value="0">Caminante</option></select></div>' +
        '<div class="field"><label>Área (opcional)</label><input id="msc-col" type="text" value="' + esc(rem.colaboro_en || '') + '" placeholder="Ej. Logística"></div>' +
      '</div>' +
      '<button id="btn-msc-go" class="btn btn-primary" style="width:100%">Confirmar Asistencia (' + esc(ses.nombre || '') + ')</button>'
    );
    document.getElementById('btn-msc-go').addEventListener('click', async function () {
      try {
        var r = await Store.submitQrAttendance({
          codigo_sesion: codigoSesion,
          celular: document.getElementById('msc-cel').value,
          es_servidor: document.getElementById('msc-srv').value === '1',
          colaboro_en: document.getElementById('msc-col').value.trim(),
          nombre_nuevo: ses.nombre || ''
        });
        if (!r || !r.ok) throw new Error((r && r.error) || 'No se pudo registrar.');
        if (r.estado === 'DESEMPATE_REQUERIDO') throw new Error('Celular compartido; usa la pestaña pública Asistencia QR para elegir tu nombre.');
        Store.setQrRemember({ celular: document.getElementById('msc-cel').value, nombre: r.nombre, es_servidor: true, colaboro_en: document.getElementById('msc-col').value.trim() });
        closeModal();
        toast('¡Asistencia registrada!');
        await Store.loadAllData();
        render();
      } catch (err) { toast(err.message, true); }
    });
  }

  function donateModalFn(idSku, cant, defaultTipo) {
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
    var tipoIni = defaultTipo === 'DINERO' ? 'DINERO' : 'BIEN';
    openModal('Registrar Donación o Aporte',
      '<div class="field" style="margin-bottom:10px"><label>Tipo de Aporte</label>' +
        '<select id="dn-tipo"><option value="BIEN"' + (tipoIni === 'BIEN' ? ' selected' : '') + '>Donación de Ítem / Bien</option><option value="DINERO"' + (tipoIni === 'DINERO' ? ' selected' : '') + '>Aporte Económico (S/ PEN)</option></select>' +
      '</div>' +
      '<div class="field" style="margin-bottom:10px"><label id="lbl-dn-item">' + (tipoIni === 'DINERO' ? 'Concepto del aporte' : 'Ítem a donar') + '</label><input id="dn-item" type="text" value="' + esc(itemNom || (tipoIni === 'DINERO' ? 'Aporte general para retiro / compras' : '')) + '" placeholder="Ej. Vasos de cartón / Compra de café"></div>' +
      '<div class="form-row cols-2">' +
        '<div class="field"><label id="lbl-dn-cant">' + (tipoIni === 'DINERO' ? 'Monto (S/)' : 'Cantidad') + '</label><input id="dn-cant" type="number" min="1" step="0.01" value="' + esc(cant || 1) + '"></div>' +
        '<div class="field"><label>Unidad</label><input id="dn-um" type="text" value="' + esc(tipoIni === 'DINERO' ? 'PEN' : (um || 'UND')) + '"></div>' +
      '</div>' +
      '<div class="form-row cols-2" style="margin-top:8px">' +
        '<div class="field"><label>Tu Nombre y Apellido *</label><input id="dn-nom" type="text" placeholder="Ej. María Torres"></div>' +
        '<div class="field"><label>Tu Celular (privado para coordinar) *</label><input id="dn-cel" type="tel" placeholder="999888777"></div>' +
      '</div>' +
      '<div class="field" style="margin:8px 0 12px"><label>Nota (opcional)</label><input id="dn-not" type="text" placeholder="Ej. Lo llevo el miércoles o yapeado hoy"></div>' +
      '<button id="btn-dn-send" class="btn btn-accent" style="width:100%">Confirmar Registro</button>'
    );

    var selTipo = document.getElementById('dn-tipo');
    selTipo.addEventListener('change', function () {
      var isMoney = selTipo.value === 'DINERO';
      document.getElementById('lbl-dn-item').textContent = isMoney ? 'Concepto del aporte' : 'Ítem a donar';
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
        toast('¡Gracias! Compromiso registrado.');
        render();
      } catch (err) { toast(err.message, true); }
    });
  }

  global.EmausUI = {
    goView: function (v) { ui.view = v; ui.selectedCaja = null; render(); },
    goLogTab: function (tab) { ui.view = 'logistica'; ui.logTab = tab || 'resumen'; ui.selectedCaja = null; render(); },
    goMando: function (tab) { ui.view = 'logistica'; ui.logTab = 'mando'; ui.mandoTab = tab || 'qr'; ui.selectedCaja = null; render(); },
    openBox: function (idCaja) { ui.view = 'logistica'; ui.logTab = 'cajas'; ui.selectedCaja = idCaja; ui.cajaSearch = ''; ui.cajaFilter = 'ALL'; render(); },
    closeBox: function () { ui.selectedCaja = null; if (global.location.hash) history.replaceState(null, '', global.location.pathname); renderLogistica(); },
    setBoxFilter: function (f) { ui.cajaFilter = f; renderLogistica(); },
    setAsistProg: function (pid) { ui.asistProgFilter = pid; renderAsistencia(); },
    setDonFilter: function (tp) { ui.donFilterTipo = tp; renderLogistica(); },
    setComFilter: function (f) { ui.comFilter = f; ui.comLimit = 60; renderComunidad(); },
    openComFilter: function (f) { ui.view = 'comunidad'; ui.comFilter = f; ui.comLimit = 60; render(); },
    logout: async function () { await Store.logout(); ui.selectedCaja = null; render(); },
    stepStock: async function (idLinea, delta) {
      var ln = Store.state.stock.find(function (s) { return s.id_linea === idLinea; });
      if (!ln) return;
      var next = Math.max(0, Number(ln.stock_disponible || 0) + delta);
      try {
        await Store.updateStockLine(idLinea, { stock_disponible: next });
        renderLogistica();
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
          closeModal();
          toast('Línea actualizada.');
          renderLogistica();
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
          closeModal();
          toast('Requerimiento actualizado.');
          renderLogistica();
        } catch (err) { toast(err.message, true); }
      });
    },
    donateModal: donateModalFn,
    markDon: async function (id, estado, sumar) {
      try {
        await Store.updateDonationStatus(id, estado, sumar);
        toast(estado === 'RECIBIDO' ? 'Aporte marcado como recibido.' : 'Registro cancelado.');
        renderLogistica();
      } catch (err) { toast(err.message, true); }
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
    openPersonaModal: openPersonaModalFn,
    openPersonaDetailModal: openPersonaDetailModalFn,
    openProgramaModal: openProgramaModalFn,
    openSesionModal: openSesionModalFn,
    openSesionDetalleModal: openSesionDetalleModalFn,
    showSessionQrModal: showSessionQrModalFn,
    openSelfCheckinModal: openSelfCheckinModalFn
  };

  // --- Inicialización y Eventos ---
  function bindEvents() {
    document.getElementById('btn-tab-login').addEventListener('click', function () { ui.authTab = 'login'; renderAuth(); });
    document.getElementById('btn-tab-asist').addEventListener('click', function () { ui.authTab = 'asist'; renderAuth(); });
    document.getElementById('btn-tab-donar').addEventListener('click', function () { ui.authTab = 'donar'; renderAuth(); });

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
        if (Store.state.session) Store.setSession(Store.state.session);
        toast('Bienvenido/a al Centro de Mando Emaús.');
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
        ui.qrSessionData = null;
        ui.qrSessionErr = '';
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
      else {
        ui.qrSessionData = null;
        ui.qrSessionErr = '';
        renderAuth();
      }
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
        else {
          await Store.loadAllData();
          if (Store.state.session) Store.setSession(Store.state.session);
        }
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

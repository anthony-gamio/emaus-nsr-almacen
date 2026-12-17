/**
 * Store unificado V3 del Centro de Mando Emaús NSR.
 * Pilares:
 *   - Inicio: Calendario Mensual Interactivo + Confirmación ("con quién vas")
 *   - Asistencia: Marcación logueada, Mis Asistencias, Quiénes están, Generador de Miércoles
 *   - Comunidad: Padrón maestro protegido + Sync Superadmin (teléfonos, claves, roles, módulos)
 *   - Logística: 16 Cajas, Catálogo, Donaciones/Aportes BIEN/DINERO y Mando de Caja
 */
(function (global) {
  'use strict';

  var LS_SB_CFG = 'emaus_sb_cfg_v1';
  var LS_SESSION = 'emaus_session_v1';
  var LS_LOCAL_DB = 'emaus_local_db_v3';

  var sbClient = null;
  var sbChannel = null;
  var onSyncCallback = null;

  var state = {
    mode: 'local',
    session: null,
    config: { nombre_retiro: 'Retiro Emaús NSR', caminantes_base: 60, servidores_base: 40 },
    cajas: [],
    padron: [],
    stock: [],
    donaciones: [],
    necesidadesPublicas: [],
    donacionesResumenPublico: [],
    auditoria: [],
    usuarios: [],
    programas: [],
    sesiones: [],
    misAsistencias: [],
    calendario: [],
    comunidad: [],
    verComunidad: false,
    verFinanzas: false,
    verLogistica: true
  };

  var localSeq = 0;
  function localUid(prefix) {
    localSeq += 1;
    return prefix + '-' + Date.now() + '-' + localSeq;
  }

  function normCel(cel) { return String(cel || '').replace(/[^0-9]/g, ''); }
  function normLast9(cel) {
    var d = normCel(cel);
    return d.length >= 9 ? d.slice(-9) : '';
  }

  function hasModulo(mod) {
    var ses = state.session;
    if (!ses) return false;
    var r = ses.rol || '';
    var mods = Array.isArray(ses.modulos) ? ses.modulos : [];
    if (mod === 'comunidad') return r === 'LIDER_GENERAL' || r === 'COORDINADOR' || mods.indexOf('comunidad') !== -1;
    if (mod === 'finanzas') return r === 'LIDER_GENERAL' || r === 'COORDINADOR' || r === 'LIDER_FINANZAS' || mods.indexOf('finanzas') !== -1;
    if (mod === 'logistica') return ['LIDER_GENERAL', 'COORDINADOR', 'LOGISTICA', 'LIDER_SUBAREA', 'SERVIDOR'].indexOf(r) !== -1 || mods.indexOf('logistica') !== -1;
    return false;
  }

  // --- Conexión Supabase ---
  function getSavedSbConfig() {
    var base = global.EMAUS_CONFIG || {};
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem(LS_SB_CFG) || '{}'); } catch (e) {}
    return {
      supabaseUrl: (saved.supabaseUrl || base.supabaseUrl || '').trim(),
      supabaseAnonKey: (saved.supabaseAnonKey || base.supabaseAnonKey || '').trim(),
      appBaseUrl: (saved.appBaseUrl || base.appBaseUrl || '').trim()
    };
  }

  function saveSbConfig(url, key, appBaseUrl) {
    localStorage.setItem(LS_SB_CFG, JSON.stringify({
      supabaseUrl: (url || '').trim(),
      supabaseAnonKey: (key || '').trim(),
      appBaseUrl: (appBaseUrl || '').trim()
    }));
    sbClient = null;
    initConnection();
  }

  function clearSbConfig() {
    localStorage.removeItem(LS_SB_CFG);
    sbClient = null;
    initConnection();
  }

  function initConnection() {
    var cfg = getSavedSbConfig();
    if (cfg.supabaseUrl && cfg.supabaseAnonKey && global.supabase && typeof global.supabase.createClient === 'function') {
      try {
        sbClient = global.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
        state.mode = 'supabase';
        setupRealtimeBroadcast();
        return true;
      } catch (err) {
        console.error('Error iniciando Supabase:', err);
      }
    }
    sbClient = null;
    state.mode = 'local';
    loadLocalDb();
    return false;
  }

  function setupRealtimeBroadcast() {
    if (!sbClient) return;
    if (sbChannel) {
      try { sbClient.removeChannel(sbChannel); } catch (e) {}
    }
    sbChannel = sbClient.channel('emaus-sync')
      .on('broadcast', { event: 'sync' }, function () {
        if (typeof onSyncCallback === 'function') onSyncCallback();
      })
      .subscribe();
  }

  function notifyPeers(tipo) {
    if (sbChannel) {
      try { sbChannel.send({ type: 'broadcast', event: 'sync', payload: { tipo: tipo, ts: Date.now() } }); } catch (e) {}
    }
  }

  // --- Base de Datos Demo Local (SIN datos personales reales) ---
  function buildSeedLocalDb() {
    var def = global.EMAUS_DEFAULT_DATA;
    var hoy = new Date();
    var isoHoy = hoy.toISOString().slice(0, 10);
    var ym = isoHoy.slice(0, 7);
    var satIso = ym + '-19';
    var nextDay = new Date(hoy.getTime() + 3 * 86400000).toISOString().slice(0, 10);
    var in5 = new Date(hoy.getTime() + 5 * 86400000);

    return {
      config: JSON.parse(JSON.stringify(def.config)),
      cajas: JSON.parse(JSON.stringify(def.cajas)),
      padron: JSON.parse(JSON.stringify(def.padron)),
      stock: JSON.parse(JSON.stringify(def.stock)),
      donaciones: [],
      auditoria: [
        {
          id: 1,
          created_at: hoy.toISOString(),
          actor_nombre: 'Sistema Emaús',
          actor_rol: 'SISTEMA',
          modulo: 'SISTEMA',
          accion: 'CARGA_INICIAL_V3',
          entidad_id: 'V3',
          detalle: { nota: 'Datos demo locales (sin PII real)' }
        }
      ],
      programas: [
        { id: 'prog-1', nombre: 'Reunión Semanal Miércoles', descripcion: 'Reuniones semanales de comunidad' },
        { id: 'prog-2', nombre: 'Escuela de Servidores', descripcion: 'Capacitación espiritual y logística' }
      ],
      sesiones: [
        { id: 'ses-1', codigo_sesion: 'SES-HOY-DEMO', programa_id: 'prog-1', programa_nombre: 'Reunión Semanal Miércoles', fecha: isoHoy, titulo_tema: 'Reunión Activa · Servicio y Retiro', tipo: 'REUNION', abierta: true, notas: '' },
        { id: 'ses-0', codigo_sesion: 'SES-20261216', programa_id: 'prog-1', programa_nombre: 'Reunión Semanal Miércoles', fecha: '2026-12-16', titulo_tema: 'Última Reunión del Año 2026', tipo: 'REUNION', abierta: false, notas: '' }
      ],
      comunidad: [
        { id: 'per-1', codigo_persona: 'PER-0001', nombre_completo: 'Líder General Demo', cumpleanero: 'Líder Demo', celular: '999000111', celular_9: '999000111', email: '', retiro_origen: 'X', parroquia: 'NSR', num_servicios: 5, dia_cumple: 15, mes_cumple: 5, fecha_nacimiento: '1980-05-15', tipo: 'SERVIDOR', estado: 'ACTIVO', equipo_habitual: 'Coordinación', notas: '' },
        { id: 'per-2', codigo_persona: 'PER-0002', nombre_completo: 'Servidor Demo Sin Fecha', cumpleanero: 'Servidor Demo', celular: '999111222', celular_9: '999111222', email: '', retiro_origen: 'XV', parroquia: 'NSR', num_servicios: 2, dia_cumple: in5.getDate(), mes_cumple: in5.getMonth() + 1, fecha_nacimiento: '', tipo: 'SERVIDOR', estado: 'ACTIVO', equipo_habitual: 'Palancas', notas: 'Clave inicial 0000' },
        { id: 'per-3', codigo_persona: 'PER-0003', nombre_completo: 'Caminante Demo Usuario', cumpleanero: 'Caminante Demo', celular: '999333444', celular_9: '999333444', email: '', retiro_origen: 'XX', parroquia: 'NSR', num_servicios: 0, dia_cumple: hoy.getDate(), mes_cumple: hoy.getMonth() + 1, fecha_nacimiento: '1990-' + String(hoy.getMonth() + 1).padStart(2, '0') + '-' + String(hoy.getDate()).padStart(2, '0'), tipo: 'CAMINANTE', estado: 'ACTIVO', equipo_habitual: '', notas: '' }
      ],
      usuarios: [
        { id: 'u-1', persona_id: 'per-1', nombre_completo: 'Líder General Demo', celular: '999000111', pin: '1234', rol: 'LIDER_GENERAL', subarea_asignada: 'TODAS', modulos_permitidos: [], activo: true },
        { id: 'u-2', persona_id: 'per-2', nombre_completo: 'Servidor Demo Sin Fecha', celular: '999111222', pin: '0000', rol: 'SERVIDOR', subarea_asignada: 'Palancas', modulos_permitidos: [], activo: true },
        { id: 'u-3', persona_id: 'per-3', nombre_completo: 'Caminante Demo Usuario', celular: '999333444', pin: '1990', rol: 'USUARIO', subarea_asignada: 'TODAS', modulos_permitidos: [], activo: true }
      ],
      asistencias: [
        { id: 'asi-1', sesion_id: 'ses-0', persona_id: 'per-1', es_servidor: true, colaboro_en: 'Coordinación', origen: 'MIGRACION_2026', created_at: hoy.toISOString() },
        { id: 'asi-2', sesion_id: 'ses-0', persona_id: 'per-2', es_servidor: true, colaboro_en: 'Palancas', origen: 'MIGRACION_2026', created_at: hoy.toISOString() }
      ],
      calendario: [
        {
          id: 'act-1',
          titulo: 'Entrega Caja del Amor',
          tipo: 'SERVICIO',
          fecha: satIso,
          hora_inicio: '09:00',
          ubicacion: 'Parroquia NSR - Atrio',
          descripcion: 'Entrega y reparto solidario con hermanos confirmados.',
          creado_por: 'Líder General Demo',
          participantes: [
            { id: 'cp-1', perfil_id: 'u-1', persona_id: 'per-1', nombre_mostrar: 'Líder General Demo', estado: 'VOY', con_quien: 'Voy con mi familia y llevo movilidad' }
          ]
        },
        {
          id: 'act-2',
          titulo: 'Reunión Semanal de Comunidad',
          tipo: 'REUNION',
          fecha: nextDay,
          hora_inicio: '19:30',
          ubicacion: 'Salón Parroquial',
          descripcion: 'Encuentro semanal de oración y coordinación.',
          creado_por: 'Líder General Demo',
          participantes: []
        }
      ]
    };
  }

  function loadLocalDb() {
    var db = null;
    try {
      var raw = localStorage.getItem(LS_LOCAL_DB);
      if (raw) db = JSON.parse(raw);
    } catch (e) {}
    if (!db || !Array.isArray(db.padron) || db.padron.length === 0) {
      db = buildSeedLocalDb();
      localStorage.setItem(LS_LOCAL_DB, JSON.stringify(db));
    }
    if (!Array.isArray(db.calendario)) db.calendario = [];
    syncStateFromLocalDb(db);
    return db;
  }

  function computeLocalV2Aggregates(db) {
    var hoy = new Date();
    var hoyMidnight = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
    var sesMap = {};
    (db.sesiones || []).forEach(function (s) { sesMap[s.id] = s; });

    var asistByPer = {};
    var asistBySes = {};
    (db.asistencias || []).forEach(function (a) {
      asistBySes[a.sesion_id] = asistBySes[a.sesion_id] || { tot: 0, srv: 0 };
      asistBySes[a.sesion_id].tot++;
      if (a.es_servidor) asistBySes[a.sesion_id].srv++;

      var sObj = sesMap[a.sesion_id];
      if (!asistByPer[a.persona_id]) asistByPer[a.persona_id] = { cnt: 0, c90: 0, maxDate: null };
      asistByPer[a.persona_id].cnt++;
      if (sObj && sObj.fecha) {
        if (!asistByPer[a.persona_id].maxDate || sObj.fecha > asistByPer[a.persona_id].maxDate) {
          asistByPer[a.persona_id].maxDate = sObj.fecha;
        }
        var dSes = new Date(sObj.fecha + 'T00:00:00');
        if ((hoyMidnight - dSes) / 86400000 <= 90) asistByPer[a.persona_id].c90++;
      }
    });

    var donByPer = {};
    (db.donaciones || []).forEach(function (d) {
      if (d.persona_id && d.estado !== 'CANCELADO') {
        donByPer[d.persona_id] = donByPer[d.persona_id] || { cnt: 0, pen: 0 };
        donByPer[d.persona_id].cnt++;
        if (d.tipo_aporte === 'DINERO' && d.estado === 'RECIBIDO') donByPer[d.persona_id].pen += Number(d.monto_pen || 0);
      }
    });

    var userByPer = {};
    (db.usuarios || []).forEach(function (u) {
      if (u.persona_id) userByPer[u.persona_id] = u;
    });

    var comunidadAgg = (db.comunidad || []).map(function (cp) {
      var st = asistByPer[cp.id] || { cnt: 0, c90: 0, maxDate: null };
      var dn = donByPer[cp.id] || { cnt: 0, pen: 0 };
      var ua = userByPer[cp.id] || null;
      return Object.assign({}, cp, {
        asistencias_total: st.cnt,
        asistencias_90d: st.c90,
        ultima_asistencia: st.maxDate,
        total_donaciones: dn.cnt,
        total_aportado_pen: dn.pen,
        perfil_id: ua ? ua.id : null,
        rol_acceso: ua ? ua.rol : '',
        modulos_permitidos: ua ? (ua.modulos_permitidos || []) : [],
        acceso_activo: ua ? !!ua.activo : false
      });
    });

    var sesionesAgg = (db.sesiones || []).map(function (s) {
      var c = asistBySes[s.id] || { tot: 0, srv: 0 };
      return Object.assign({}, s, { total_asistentes: c.tot, total_servidores: c.srv });
    });

    var myPerId = state.session ? state.session.persona_id : null;
    var misAsist = [];
    if (myPerId) {
      misAsist = (db.asistencias || []).filter(function (a) { return a.persona_id === myPerId; }).map(function (a) {
        var s = sesMap[a.sesion_id] || {};
        return {
          sesion_id: a.sesion_id,
          codigo_sesion: s.codigo_sesion || '',
          fecha: s.fecha || '',
          titulo_tema: s.titulo_tema || '',
          programa_nombre: s.programa_nombre || '',
          es_servidor: a.es_servidor,
          colaboro_en: a.colaboro_en || ''
        };
      }).sort(function (a, b) { return String(b.fecha).localeCompare(String(a.fecha)); });
    }

    return { comunidad: comunidadAgg, sesiones: sesionesAgg, misAsistencias: misAsist };
  }

  function syncStateFromLocalDb(db) {
    state.config = db.config;
    state.programas = db.programas || [];
    state.calendario = JSON.parse(JSON.stringify(db.calendario || []));
    state.auditoria = db.auditoria || [];
    state.usuarios = db.usuarios || [];

    state.verComunidad = hasModulo('comunidad');
    state.verFinanzas = hasModulo('finanzas');
    state.verLogistica = hasModulo('logistica');

    state.padron = state.verLogistica ? db.padron : [];
    state.cajas = state.verLogistica ? db.cajas : [];
    state.stock = state.verLogistica ? db.stock : [];
    var myPerId = state.session ? state.session.persona_id : null;
    state.donaciones = (db.donaciones || []).filter(function (d) {
      return state.verLogistica || state.verFinanzas || (myPerId && d.persona_id === myPerId);
    });

    var agg = computeLocalV2Aggregates(db);
    state.sesiones = agg.sesiones;
    state.misAsistencias = agg.misAsistencias;
    state.comunidad = state.verComunidad ? agg.comunidad : [];

    // Necesidades públicas para el botón aislado Donar
    var allSkusCalc = computeAllSkusWithCalc(db);
    state.necesidadesPublicas = allSkusCalc.filter(function (x) { return x.diferencia !== null && x.diferencia < 0; }).map(function (x) {
      return {
        id_sku: x.id_sku, categoria: x.categoria, descripcion_canonica: x.descripcion_canonica,
        atributo_variante: x.atributo_variante, um_estandar: x.um_estandar, modo_reposicion: x.modo_reposicion,
        stock_disponible: x.stock_disponible, req_total: x.req_total, faltante: Math.abs(x.diferencia)
      };
    });
  }

  function saveLocalDb(db) {
    localStorage.setItem(LS_LOCAL_DB, JSON.stringify(db));
    syncStateFromLocalDb(db);
  }

  function resetLocalDemo() {
    var db = buildSeedLocalDb();
    saveLocalDb(db);
    return db;
  }

  function getStoredSession() {
    try {
      var s = JSON.parse(localStorage.getItem(LS_SESSION) || 'null');
      state.session = s;
      return s;
    } catch (e) { return null; }
  }

  function setSession(ses) {
    state.session = ses;
    if (ses) localStorage.setItem(LS_SESSION, JSON.stringify(ses));
    else localStorage.removeItem(LS_SESSION);
  }

  function addLocalAudit(modulo, accion, entidadId, detalle) {
    var db = loadLocalDb();
    var ses = state.session || { nombre: 'Invitado', rol: 'INVITADO' };
    var nextId = (db.auditoria.length ? db.auditoria[0].id : 0) + 1;
    db.auditoria.unshift({
      id: nextId,
      created_at: new Date().toISOString(),
      actor_nombre: ses.nombre,
      actor_rol: ses.rol,
      modulo: modulo,
      accion: accion,
      entidad_id: entidadId || '',
      detalle: detalle || {}
    });
    if (db.auditoria.length > 250) db.auditoria.length = 250;
    saveLocalDb(db);
  }

  async function rpc(name, params) {
    if (!sbClient) throw new Error('Supabase no configurado.');
    var res = await sbClient.rpc(name, params || {});
    if (res.error) throw new Error(res.error.message || 'Error en servidor');
    return res.data;
  }

  // --- Auth y Cambio de PIN ---
  async function login(celular, pin) {
    var cel = normCel(celular);
    var cel9 = normLast9(celular);
    var pStr = String(pin || '').trim();
    if (state.mode === 'supabase') {
      var data = await rpc('fn_login_servidor', { p_celular: cel, p_pin: pStr });
      if (!data || !data.ok) throw new Error((data && data.error) || 'Credenciales inválidas.');
      var ses = {
        token: data.token,
        perfil_id: data.perfil_id || null,
        persona_id: data.persona_id || null,
        celular: cel9 || cel,
        nombre: data.nombre,
        rol: data.rol,
        subarea: data.subarea || 'TODAS',
        modulos: Array.isArray(data.modulos) ? data.modulos : [],
        debe_cambiar_pin: !!data.debe_cambiar_pin
      };
      setSession(ses);
      return ses;
    } else {
      var db = loadLocalDb();
      var found = (db.usuarios || []).find(function (u) {
        if (!u.activo) return false;
        var u9 = normLast9(u.celular);
        var uDig = normCel(u.celular);
        var phoneMatch = (cel9 && u9 === cel9) || (uDig === cel);
        return phoneMatch && String(u.pin) === pStr;
      });
      if (!found) {
        addLocalAudit('SEGURIDAD', 'LOGIN_FALLIDO', cel.slice(-4), { nota: 'Modo local' });
        throw new Error('Celular o clave incorrecta (Demo: 999000111 / 1234, o 999111222 / 0000, o 999333444 / 1990).');
      }
      var ses2 = {
        token: 'local-' + Date.now(),
        perfil_id: found.id,
        persona_id: found.persona_id || null,
        celular: cel9 || cel,
        nombre: found.nombre_completo,
        rol: found.rol,
        subarea: found.subarea_asignada || 'TODAS',
        modulos: Array.isArray(found.modulos_permitidos) ? found.modulos_permitidos : [],
        debe_cambiar_pin: pStr === '0000'
      };
      setSession(ses2);
      addLocalAudit('SEGURIDAD', 'LOGIN_OK', found.id, { modo: 'local' });
      return ses2;
    }
  }

  async function logout() {
    var ses = state.session;
    if (state.mode === 'supabase' && ses && ses.token) {
      try { await rpc('fn_logout_servidor', { p_token: ses.token }); } catch (e) {}
    } else if (ses) {
      addLocalAudit('SEGURIDAD', 'LOGOUT', '', {});
    }
    setSession(null);
  }

  async function changeMyPin(pinActual, pinNuevo) {
    var pn = String(pinNuevo || '').trim();
    if (pn.length < 4) throw new Error('La nueva clave debe tener al menos 4 dígitos.');
    if (state.mode === 'supabase') {
      var res = await rpc('fn_cambiar_mi_pin', { p_token: state.session.token, p_pin_actual: String(pinActual || ''), p_pin_nuevo: pn });
      if (!res || !res.ok) throw new Error((res && res.error) || 'No se pudo cambiar la clave.');
      if (state.session) {
        state.session.debe_cambiar_pin = false;
        setSession(state.session);
      }
      return res;
    } else {
      var db = loadLocalDb();
      var u = db.usuarios.find(function (x) { return x.id === (state.session && state.session.perfil_id); });
      if (!u || String(u.pin) !== String(pinActual || '')) throw new Error('Tu clave actual no coincide.');
      u.pin = pn;
      saveLocalDb(db);
      if (state.session) {
        state.session.debe_cambiar_pin = false;
        setSession(state.session);
      }
      addLocalAudit('SEGURIDAD', 'CAMBIAR_PROPIO_PIN', u.id, {});
      return { ok: true };
    }
  }

  async function loadPublicNeeds() {
    if (state.mode === 'supabase') {
      var pub = await rpc('fn_obtener_necesidades_publicas', {});
      state.config = (pub && pub.config) || state.config;
      state.necesidadesPublicas = (pub && pub.necesidades) || [];
      state.donacionesResumenPublico = (pub && pub.donaciones_resumen) || [];
      return pub;
    } else {
      var db = loadLocalDb();
      return { config: state.config, necesidades: state.necesidadesPublicas, donaciones_resumen: [] };
    }
  }

  async function loadAllData() {
    if (state.mode === 'supabase') {
      if (!state.session || !state.session.token) throw new Error('Sesión requerida.');
      var data = await rpc('fn_obtener_datos_logistica', { p_token: state.session.token });
      if (!data || !data.ok) throw new Error('Sesión expirada.');
      state.config = data.config || state.config;
      state.cajas = data.cajas || [];
      state.padron = data.padron || [];
      state.stock = data.stock || [];
      state.donaciones = data.donaciones || [];
      if (data.usuario) {
        state.session.perfil_id = data.usuario.id || state.session.perfil_id;
        state.session.persona_id = data.usuario.persona_id || state.session.persona_id;
        state.session.nombre = data.usuario.nombre || state.session.nombre;
        state.session.rol = data.usuario.rol || state.session.rol;
        state.session.subarea = data.usuario.subarea || 'TODAS';
        state.session.modulos = Array.isArray(data.usuario.modulos) ? data.usuario.modulos : [];
        setSession(state.session);
      }
      var v2 = await rpc('fn_obtener_datos_v2', { p_token: state.session.token });
      if (v2 && v2.ok) {
        state.programas = v2.programas || [];
        state.sesiones = v2.sesiones || [];
        state.misAsistencias = v2.mis_asistencias || [];
        state.calendario = v2.calendario || [];
        state.comunidad = v2.comunidad || [];
        state.verComunidad = !!v2.ver_comunidad;
        state.verFinanzas = !!v2.ver_finanzas;
        state.verLogistica = v2.ver_logistica !== undefined ? !!v2.ver_logistica : hasModulo('logistica');
      }
      if (!state.verLogistica) {
        try { await loadPublicNeeds(); } catch (e) {}
      }
      return state;
    } else {
      loadLocalDb();
      return state;
    }
  }

  // --- Calendario Mensual V3 ---
  async function saveActividad(act) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_guardar_actividad', {
        p_token: state.session.token,
        p_id: act.id || null,
        p_fecha: act.fecha,
        p_hora_inicio: act.hora_inicio || '',
        p_titulo: act.titulo,
        p_tipo: act.tipo || 'REUNION',
        p_ubicacion: act.ubicacion || '',
        p_descripcion: act.descripcion || ''
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('calendario');
      await loadAllData();
      return res;
    } else {
      var db = loadLocalDb();
      if (!act.fecha || !String(act.titulo || '').trim()) throw new Error('Fecha y título obligatorios.');
      if (act.id) {
        var ex = db.calendario.find(function (x) { return x.id === act.id; });
        if (ex) Object.assign(ex, { fecha: act.fecha, hora_inicio: act.hora_inicio || '', titulo: act.titulo.trim(), tipo: act.tipo || 'REUNION', ubicacion: act.ubicacion || '', descripcion: act.descripcion || '' });
      } else {
        db.calendario.push({
          id: localUid('act'),
          titulo: act.titulo.trim(),
          tipo: act.tipo || 'REUNION',
          fecha: act.fecha,
          hora_inicio: act.hora_inicio || '',
          ubicacion: act.ubicacion || '',
          descripcion: act.descripcion || '',
          creado_por: state.session ? state.session.nombre : 'Líder',
          participantes: []
        });
      }
      saveLocalDb(db);
      addLocalAudit('CALENDARIO', act.id ? 'EDITAR_ACTIVIDAD' : 'CREAR_ACTIVIDAD', act.id || 'NEW', { fecha: act.fecha, titulo: act.titulo });
      return { ok: true };
    }
  }

  async function deleteActividad(id) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_eliminar_actividad', { p_token: state.session.token, p_id: id });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('calendario');
      await loadAllData();
    } else {
      var db = loadLocalDb();
      db.calendario = db.calendario.filter(function (x) { return x.id !== id; });
      saveLocalDb(db);
    }
  }

  async function rsvpActividad(actividadId, estado, conQuien) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_apuntarse_actividad', {
        p_token: state.session.token,
        p_actividad_id: actividadId,
        p_estado: estado || 'VOY',
        p_con_quien: conQuien || ''
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('calendario');
      await loadAllData();
    } else {
      var db = loadLocalDb();
      var ev = db.calendario.find(function (x) { return x.id === actividadId; });
      if (!ev) throw new Error('Actividad no encontrada.');
      ev.participantes = ev.participantes || [];
      var pId = state.session.perfil_id;
      var ex = ev.participantes.find(function (p) { return p.perfil_id === pId; });
      if (ex) {
        ex.estado = estado || 'VOY';
        ex.con_quien = conQuien || '';
        ex.nombre_mostrar = state.session.nombre;
      } else {
        ev.participantes.push({
          id: localUid('cp'),
          perfil_id: pId,
          persona_id: state.session.persona_id || null,
          nombre_mostrar: state.session.nombre,
          estado: estado || 'VOY',
          con_quien: conQuien || ''
        });
      }
      saveLocalDb(db);
    }
  }

  // --- Asistencia Logueada & Miércoles ---
  async function markMyAttendance(sesionId, colaboroEn) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_marcar_mi_asistencia', {
        p_token: state.session.token,
        p_sesion_id: sesionId,
        p_colaboro_en: colaboroEn || ''
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('asistencia');
      await loadAllData();
      return res;
    } else {
      var db = loadLocalDb();
      var ev = db.sesiones.find(function (s) { return s.id === sesionId; });
      if (!ev || !ev.abierta) throw new Error('Esta sesión está cerrada.');
      var perId = state.session.persona_id;
      if (!perId) {
        var newPer = { id: localUid('per'), codigo_persona: 'PER-' + String(db.comunidad.length + 1).padStart(4, '0'), nombre_completo: state.session.nombre, celular: '', celular_9: '', tipo: 'SERVIDOR', estado: 'ACTIVO' };
        db.comunidad.push(newPer);
        perId = newPer.id;
        state.session.persona_id = perId;
        setSession(state.session);
      }
      var ex = db.asistencias.find(function (a) { return a.sesion_id === ev.id && a.persona_id === perId; });
      if (ex) {
        if (colaboroEn) ex.colaboro_en = colaboroEn;
      } else {
        db.asistencias.push({
          id: localUid('asi'), sesion_id: ev.id, persona_id: perId,
          es_servidor: state.session.rol !== 'USUARIO', colaboro_en: colaboroEn || '',
          origen: 'APP_LOGUEADO', created_at: new Date().toISOString()
        });
      }
      saveLocalDb(db);
      addLocalAudit('ASISTENCIA', 'MARCAR_PROPIA', ev.codigo_sesion, { fecha: ev.fecha });
      return { ok: true, nombre: state.session.nombre, fecha: ev.fecha, tema: ev.titulo_tema };
    }
  }

  async function generateWednesdays(params) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_generar_miercoles', {
        p_token: state.session.token,
        p_fecha_inicio: params.fecha_inicio,
        p_fecha_fin: params.fecha_fin,
        p_programa_id: params.programa_id || null,
        p_titulo_base: params.titulo_base || 'Reunión Semanal Miércoles'
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('asistencia');
      await loadAllData();
      return res;
    } else {
      var db = loadLocalDb();
      var d = new Date(params.fecha_inicio + 'T00:00:00');
      var end = new Date(params.fecha_fin + 'T00:00:00');
      var hoyIso = new Date().toISOString().slice(0, 10);
      var base = (params.titulo_base || 'Reunión Semanal Miércoles').trim();
      var pr = (db.programas || []).find(function (x) { return x.id === params.programa_id; });
      var cnt = 0;
      while (d <= end && cnt < 80) {
        if (d.getDay() === 3) {
          var iso = d.toISOString().slice(0, 10);
          var cod = 'SES-' + iso.replace(/-/g, '');
          if (!db.sesiones.some(function (s) { return s.codigo_sesion === cod; })) {
            var p = iso.split('-');
            db.sesiones.push({
              id: localUid('ses'), codigo_sesion: cod, programa_id: params.programa_id || null,
              programa_nombre: pr ? pr.nombre : '', fecha: iso,
              titulo_tema: base + ' (' + p[2] + '/' + p[1] + '/' + p[0] + ')',
              tipo: 'REUNION', abierta: iso === hoyIso, notas: ''
            });
            cnt++;
          }
        }
        d.setDate(d.getDate() + 1);
      }
      saveLocalDb(db);
      return { ok: true, creadas: cnt };
    }
  }

  // --- Operaciones Logística ---
  async function updateRetiroParams(nombre, caminantes, servidores) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_actualizar_parametros_retiro', {
        p_token: state.session.token, p_nombre_retiro: nombre, p_caminantes: Number(caminantes), p_servidores: Number(servidores)
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('config');
      await loadAllData();
    } else {
      var db = loadLocalDb();
      db.config.nombre_retiro = nombre || db.config.nombre_retiro;
      db.config.caminantes_base = Math.max(0, Number(caminantes) || 0);
      db.config.servidores_base = Math.max(0, Number(servidores) || 0);
      saveLocalDb(db);
      addLocalAudit('RETIRO', 'ACTUALIZAR_PARAMETROS', '1', { caminantes: db.config.caminantes_base, servidores: db.config.servidores_base });
    }
  }

  async function updateStockLine(idLinea, fields) {
    var existing = state.stock.find(function (s) { return s.id_linea === idLinea; }) || {};
    var merged = {
      stock_disponible: fields.stock_disponible !== undefined ? Math.max(0, Number(fields.stock_disponible) || 0) : Number(existing.stock_disponible || 0),
      stock_no_encontrado: fields.stock_no_encontrado !== undefined ? Math.max(0, Number(fields.stock_no_encontrado) || 0) : Number(existing.stock_no_encontrado || 0),
      stock_en_espera: fields.stock_en_espera !== undefined ? Math.max(0, Number(fields.stock_en_espera) || 0) : Number(existing.stock_en_espera || 0),
      por_verificar: fields.por_verificar !== undefined ? fields.por_verificar : (existing.por_verificar || ''),
      estado_hallazgo: fields.estado_hallazgo !== undefined ? fields.estado_hallazgo : (existing.estado_hallazgo || 'OK'),
      obs_conteo: fields.obs_conteo !== undefined ? fields.obs_conteo : (existing.obs_conteo || '')
    };

    if (state.mode === 'supabase') {
      var res = await rpc('fn_actualizar_stock', {
        p_token: state.session.token, p_id_linea: idLinea,
        p_stock_disponible: merged.stock_disponible, p_stock_no_encontrado: merged.stock_no_encontrado,
        p_stock_en_espera: merged.stock_en_espera, p_por_verificar: merged.por_verificar,
        p_estado_hallazgo: merged.estado_hallazgo, p_obs_conteo: merged.obs_conteo
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('stock');
      await loadAllData();
    } else {
      var db = loadLocalDb();
      var ln = db.stock.find(function (s) { return s.id_linea === idLinea; });
      if (!ln) throw new Error('Línea no encontrada.');
      var prev = ln.stock_disponible;
      ln.stock_disponible = merged.stock_disponible;
      ln.stock_no_encontrado = merged.stock_no_encontrado;
      ln.stock_en_espera = merged.stock_en_espera;
      ln.por_verificar = merged.por_verificar;
      ln.estado_hallazgo = merged.estado_hallazgo;
      ln.obs_conteo = merged.obs_conteo;
      saveLocalDb(db);
      addLocalAudit('LOGISTICA', 'ACTUALIZAR_STOCK', idLinea, { sku: ln.id_sku, caja: ln.id_caja, antes: prev, despues: ln.stock_disponible, estado: ln.estado_hallazgo });
    }
  }

  async function updateSkuRequirement(idSku, fields) {
    var reqFijo = fields.req_fijo_retiro === '' || fields.req_fijo_retiro === null ? null : Number(fields.req_fijo_retiro);
    var reqPp = fields.req_por_persona === '' || fields.req_por_persona === null ? null : Number(fields.req_por_persona);
    if (state.mode === 'supabase') {
      var res = await rpc('fn_actualizar_requerimiento', {
        p_token: state.session.token, p_id_sku: idSku, p_req_fijo: reqFijo, p_req_pp: reqPp,
        p_aplica_a: fields.aplica_a || 'POR_DEFINIR', p_modo_rep: fields.modo_reposicion || '', p_notas: fields.notas || ''
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('padron');
      await loadAllData();
    } else {
      var db = loadLocalDb();
      var sk = db.padron.find(function (p) { return p.id_sku === idSku; });
      if (!sk) throw new Error('SKU no encontrado.');
      sk.req_fijo_retiro = reqFijo; sk.req_por_persona = reqPp;
      sk.aplica_a = fields.aplica_a || 'POR_DEFINIR'; sk.modo_reposicion = fields.modo_reposicion || '';
      if (fields.notas !== undefined) sk.notas = fields.notas;
      saveLocalDb(db);
      addLocalAudit('REQUERIMIENTOS', 'ACTUALIZAR_REQ', idSku, { req_fijo: reqFijo, req_pp: reqPp, aplica_a: sk.aplica_a });
    }
  }

  async function submitDonation(payload) {
    var tipoAp = payload.tipo_aporte === 'DINERO' ? 'DINERO' : 'BIEN';
    var cant = tipoAp === 'DINERO' ? Number(payload.monto_pen || payload.cantidad) : Number(payload.cantidad);
    if (state.mode === 'supabase') {
      var res = await rpc('fn_registrar_donacion_publica', {
        p_id_sku: payload.id_sku || '', p_item_nombre: payload.item_nombre, p_cantidad: cant,
        p_um: tipoAp === 'DINERO' ? 'PEN' : (payload.um || 'UND'),
        p_donante_nombre: payload.donante_nombre, p_donante_celular: payload.donante_celular,
        p_notas: payload.notas || '', p_tipo_aporte: tipoAp, p_monto_pen: tipoAp === 'DINERO' ? cant : null
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('donacion');
      await loadAllData();
    } else {
      var cel = normCel(payload.donante_celular);
      if (!payload.item_nombre || !(cant > 0) || !payload.donante_nombre || cel.length < 6) {
        throw new Error('Completa ítem/concepto, cantidad o monto válido, nombre y celular.');
      }
      var db = loadLocalDb();
      var cel9 = normLast9(cel);
      var match = (db.comunidad || []).filter(function (p) { return p.celular_9 === cel9; });
      var persId = match.length === 1 ? match[0].id : (state.session ? state.session.persona_id : null);
      var persNom = match.length === 1 ? match[0].nombre_completo : (state.session ? state.session.nombre : '');
      var item = {
        id: localUid('don'), id_sku: payload.id_sku || null,
        persona_id: persId, persona_nombre: persNom,
        tipo_aporte: tipoAp, monto_pen: tipoAp === 'DINERO' ? cant : null,
        fecha_aporte: new Date().toISOString().slice(0, 10),
        item_nombre: payload.item_nombre, cantidad_comprometida: cant,
        um: tipoAp === 'DINERO' ? 'PEN' : (payload.um || 'UND'),
        donante_nombre: payload.donante_nombre, donante_celular: cel,
        estado: 'COMPROMETIDO', notas: payload.notas || '', created_at: new Date().toISOString()
      };
      db.donaciones.unshift(item);
      saveLocalDb(db);
      addLocalAudit('DONACIONES', 'COMPROMISO_DONACION', item.id, { tipo: tipoAp, item: item.item_nombre, cantidad: cant });
    }
  }

  async function updateDonationStatus(id, nuevoEstado, sumarStock) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_actualizar_estado_donacion', {
        p_token: state.session.token, p_id: id, p_nuevo_estado: nuevoEstado, p_sumar_al_stock: !!sumarStock
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('donacion');
      await loadAllData();
    } else {
      var db = loadLocalDb();
      var don = db.donaciones.find(function (d) { return d.id === id; });
      if (!don) throw new Error('Donación no encontrada.');
      var was = don.estado;
      don.estado = nuevoEstado;
      if (nuevoEstado === 'RECIBIDO' && was !== 'RECIBIDO' && sumarStock && don.tipo_aporte !== 'DINERO' && don.id_sku) {
        var ln = db.stock.find(function (s) { return s.id_sku === don.id_sku; });
        if (ln) ln.stock_disponible = Number(ln.stock_disponible || 0) + Number(don.cantidad_comprometida || 0);
      }
      saveLocalDb(db);
      addLocalAudit('DONACIONES', 'CAMBIO_ESTADO', id, { estado: nuevoEstado, sumado_stock: !!sumarStock });
    }
  }

  // --- Comunidad, Sesiones y Usuarios con Sync Superadmin ---
  async function savePersona(p) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_guardar_persona', {
        p_token: state.session.token, p_id: p.id || null, p_nombre_completo: p.nombre_completo,
        p_cumpleanero: p.cumpleanero || '', p_celular: p.celular || '', p_email: p.email || '',
        p_fecha_nac: p.fecha_nacimiento || null, p_retiro: p.retiro_origen || '',
        p_parroquia: p.parroquia || 'NSR', p_num_servicios: Number(p.num_servicios || 0),
        p_tipo: p.tipo || 'SERVIDOR', p_estado: p.estado || 'ACTIVO',
        p_equipo: p.equipo_habitual || '', p_notas: p.notas || '',
        p_pin_nuevo: p.pin_nuevo || '', p_rol_acceso: p.rol_acceso || '',
        p_modulos: Array.isArray(p.modulos_permitidos) ? p.modulos_permitidos : null
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('comunidad');
      await loadAllData();
      return res;
    } else {
      var db = loadLocalDb();
      var cel = normCel(p.celular);
      var cel9 = normLast9(p.celular);
      var dia = null, mes = null, yr = null;
      if (p.fecha_nacimiento && /^\d{4}-\d{2}-\d{2}$/.test(p.fecha_nacimiento)) {
        var pts = p.fecha_nacimiento.split('-');
        yr = Number(pts[0]); mes = Number(pts[1]); dia = Number(pts[2]);
      }
      var targetId = p.id;
      if (targetId) {
        var ex = db.comunidad.find(function (x) { return x.id === targetId; });
        if (ex) Object.assign(ex, p, { celular: cel, celular_9: cel9, dia_cumple: dia, mes_cumple: mes });
      } else {
        targetId = localUid('per');
        db.comunidad.push(Object.assign({}, p, {
          id: targetId, codigo_persona: 'PER-' + String(db.comunidad.length + 1).padStart(4, '0'),
          celular: cel, celular_9: cel9, dia_cumple: dia, mes_cumple: mes
        }));
      }
      // Sync con usuarios (login)
      var ua = db.usuarios.find(function (u) { return u.persona_id === targetId; });
      var defaultRol = p.rol_acceso || (p.tipo === 'SERVIDOR' || p.tipo === 'SACERDOTE' ? 'SERVIDOR' : 'USUARIO');
      if (ua) {
        ua.nombre_completo = p.nombre_completo;
        if (cel) ua.celular = cel;
        if (p.rol_acceso) ua.rol = p.rol_acceso;
        if (Array.isArray(p.modulos_permitidos)) ua.modulos_permitidos = p.modulos_permitidos;
        if (p.pin_nuevo && String(p.pin_nuevo).trim().length >= 4) ua.pin = String(p.pin_nuevo).trim();
        if (p.estado === 'INACTIVO') ua.activo = false;
      } else if (cel9.length === 9) {
        var pinIni = (p.pin_nuevo && String(p.pin_nuevo).trim().length >= 4)
          ? String(p.pin_nuevo).trim()
          : ((yr && yr >= 1920 && yr <= 2009) ? String(yr) : '0000');
        db.usuarios.push({
          id: localUid('u'), persona_id: targetId, nombre_completo: p.nombre_completo,
          celular: cel9, pin: pinIni, rol: defaultRol, subarea_asignada: 'TODAS',
          modulos_permitidos: Array.isArray(p.modulos_permitidos) ? p.modulos_permitidos : [], activo: true
        });
      }
      saveLocalDb(db);
      addLocalAudit('COMUNIDAD', p.id ? 'EDITAR_PERSONA' : 'CREAR_PERSONA', targetId, { nombre: p.nombre_completo });
      return { ok: true, id: targetId };
    }
  }

  async function savePrograma(nombre, desc) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_gestionar_programa', { p_token: state.session.token, p_nombre: nombre, p_desc: desc || '' });
      if (!res.ok) throw new Error(res.error);
      await loadAllData();
      return res;
    } else {
      var db = loadLocalDb();
      var pr = { id: localUid('prog'), nombre: nombre.trim(), descripcion: desc || '' };
      db.programas.push(pr);
      saveLocalDb(db);
      return { ok: true, id: pr.id };
    }
  }

  async function saveSesion(s) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_guardar_sesion_evento', {
        p_token: state.session.token, p_id: s.id || null, p_fecha: s.fecha,
        p_titulo_tema: s.titulo_tema, p_tipo: s.tipo || 'REUNION',
        p_programa_id: s.programa_id || null, p_abierta: s.abierta !== false, p_notas: s.notas || ''
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('asistencia');
      await loadAllData();
      return res;
    } else {
      var db = loadLocalDb();
      var pr = (db.programas || []).find(function (x) { return x.id === s.programa_id; });
      if (s.id) {
        var ex = db.sesiones.find(function (x) { return x.id === s.id; });
        if (ex) Object.assign(ex, s, { programa_nombre: pr ? pr.nombre : '' });
      } else {
        db.sesiones.unshift({
          id: localUid('ses'), codigo_sesion: 'SES-' + s.fecha.replace(/-/g, '') + '-' + String(Math.floor(1000 + Math.random() * 8999)),
          programa_id: s.programa_id || null, programa_nombre: pr ? pr.nombre : '',
          fecha: s.fecha, titulo_tema: s.titulo_tema, tipo: s.tipo || 'REUNION', abierta: s.abierta !== false, notas: s.notas || ''
        });
      }
      saveLocalDb(db);
      return { ok: true };
    }
  }

  async function loadSesionDetalle(sesionId) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_obtener_detalle_sesion', { p_token: state.session.token, p_sesion_id: sesionId });
      if (!res.ok) throw new Error(res.error);
      return res.asistentes || [];
    } else {
      var db = loadLocalDb();
      return (db.asistencias || []).filter(function (a) { return a.sesion_id === sesionId; }).map(function (a) {
        var cp = (db.comunidad || []).find(function (p) { return p.id === a.persona_id; }) || {};
        return {
          id: a.id, persona_id: a.persona_id, codigo_persona: cp.codigo_persona || '',
          nombre_completo: cp.nombre_completo || '', retiro_origen: cp.retiro_origen || '',
          es_servidor: a.es_servidor, colaboro_en: a.colaboro_en, origen: a.origen, created_at: a.created_at
        };
      });
    }
  }

  async function markManualAttendance(sesionId, personaId, presente, esServidor) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_marcar_asistencia_manual', {
        p_token: state.session.token, p_sesion_id: sesionId, p_persona_id: personaId,
        p_presente: !!presente, p_es_servidor: esServidor !== false
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('asistencia');
      await loadAllData();
    } else {
      var db = loadLocalDb();
      if (presente) {
        if (!db.asistencias.some(function (a) { return a.sesion_id === sesionId && a.persona_id === personaId; })) {
          db.asistencias.push({ id: localUid('asi'), sesion_id: sesionId, persona_id: personaId, es_servidor: esServidor !== false, colaboro_en: '', origen: 'MANUAL', created_at: new Date().toISOString() });
        }
      } else {
        db.asistencias = db.asistencias.filter(function (a) { return !(a.sesion_id === sesionId && a.persona_id === personaId); });
      }
      saveLocalDb(db);
    }
  }

  // --- Auditoría y Usuarios ---
  async function loadAudit() {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_listar_auditoria', { p_token: state.session.token, p_limit: 120 });
      if (!res.ok) throw new Error(res.error);
      state.auditoria = res.eventos || [];
      return state.auditoria;
    } else { loadLocalDb(); return state.auditoria; }
  }

  async function loadUsers() {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_listar_usuarios', { p_token: state.session.token });
      if (!res.ok) throw new Error(res.error);
      state.usuarios = res.usuarios || [];
      return state.usuarios;
    } else { loadLocalDb(); return state.usuarios; }
  }

  async function saveUser(u) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_gestionar_usuario', {
        p_token: state.session.token,
        p_id: u.id || null,
        p_nombre: u.nombre_completo,
        p_celular: u.celular,
        p_pin: u.pin || '',
        p_rol: u.rol,
        p_activo: u.activo !== false,
        p_subarea: u.subarea_asignada || 'TODAS',
        p_modulos: Array.isArray(u.modulos_permitidos) ? u.modulos_permitidos : [],
        p_persona_id: u.persona_id || null
      });
      if (!res.ok) throw new Error(res.error);
      await loadUsers();
      await loadAllData();
    } else {
      var db = loadLocalDb();
      var cel = normCel(u.celular);
      var cel9 = normLast9(u.celular);
      if (cel.length < 6 || !u.nombre_completo) throw new Error('Nombre y celular válidos obligatorios.');
      var ex = u.id
        ? db.usuarios.find(function (x) { return x.id === u.id; })
        : (u.persona_id
          ? db.usuarios.find(function (x) { return x.persona_id === u.persona_id; })
          : db.usuarios.find(function (x) { return normCel(x.celular) === cel; }));

      var persId = u.persona_id || (ex ? ex.persona_id : null);
      if (!persId && cel9) {
        var cpMatch = db.comunidad.filter(function (c) { return c.celular_9 === cel9; });
        if (cpMatch.length === 1) persId = cpMatch[0].id;
      }

      if (ex) {
        ex.nombre_completo = u.nombre_completo;
        ex.celular = cel;
        ex.rol = u.rol;
        ex.subarea_asignada = u.subarea_asignada || ex.subarea_asignada || 'TODAS';
        ex.modulos_permitidos = Array.isArray(u.modulos_permitidos) ? u.modulos_permitidos : (ex.modulos_permitidos || []);
        ex.activo = u.activo !== false;
        ex.persona_id = persId;
        if (u.pin && String(u.pin).trim().length >= 4) ex.pin = String(u.pin).trim();
      } else {
        if (!u.pin || String(u.pin).trim().length < 4) throw new Error('PIN inicial mínimo 4 dígitos.');
        db.usuarios.push({
          id: localUid('u'), persona_id: persId, nombre_completo: u.nombre_completo, celular: cel,
          pin: String(u.pin).trim(), rol: u.rol, subarea_asignada: u.subarea_asignada || 'TODAS',
          modulos_permitidos: Array.isArray(u.modulos_permitidos) ? u.modulos_permitidos : [],
          activo: u.activo !== false
        });
      }
      if (persId) {
        var cp = db.comunidad.find(function (c) { return c.id === persId; });
        if (cp) {
          cp.nombre_completo = u.nombre_completo;
          cp.celular = cel;
          cp.celular_9 = cel9;
        }
      }
      saveLocalDb(db);
      addLocalAudit('SEGURIDAD', 'GESTION_USUARIO', cel.slice(-4), { nombre: u.nombre_completo, rol: u.rol, activo: u.activo !== false });
    }
  }

  // --- Cálculos compartidos Logística ---
  function computeRequirement(sku, cfg) {
    var c = cfg || state.config;
    var hasFijo = sku.req_fijo_retiro !== null && sku.req_fijo_retiro !== undefined && sku.req_fijo_retiro !== '';
    var hasPp = sku.req_por_persona !== null && sku.req_por_persona !== undefined && sku.req_por_persona !== '';
    if (!hasFijo && !hasPp) return null;
    var fijo = Number(sku.req_fijo_retiro || 0);
    var pp = Number(sku.req_por_persona || 0);
    var cam = Number(c.caminantes_base || 0);
    var srv = Number(c.servidores_base || 0);
    var mult = 0;
    if (sku.aplica_a === 'CAMINANTES') mult = cam;
    else if (sku.aplica_a === 'SERVIDORES') mult = srv;
    else if (sku.aplica_a === 'AMBOS') mult = cam + srv;
    return Math.round((fijo + pp * mult) * 100) / 100;
  }

  function computeAllSkusWithCalc(sourceDb) {
    var pad = sourceDb ? (sourceDb.padron || []) : state.padron;
    var stk = sourceDb ? (sourceDb.stock || []) : state.stock;
    var caj = sourceDb ? (sourceDb.cajas || []) : state.cajas;
    var don = sourceDb ? (sourceDb.donaciones || []) : state.donaciones;
    var cfg = sourceDb ? (sourceDb.config || state.config) : state.config;

    var stockMap = {}; var boxMap = {}; var donMap = {};
    stk.forEach(function (ln) {
      if (!stockMap[ln.id_sku]) stockMap[ln.id_sku] = { disp: 0, noEnc: 0, esp: 0, alerts: [] };
      stockMap[ln.id_sku].disp += Number(ln.stock_disponible || 0);
      stockMap[ln.id_sku].noEnc += Number(ln.stock_no_encontrado || 0);
      stockMap[ln.id_sku].esp += Number(ln.stock_en_espera || 0);
      if (ln.estado_hallazgo && ln.estado_hallazgo !== 'OK') stockMap[ln.id_sku].alerts.push(ln.estado_hallazgo);

      if (!boxMap[ln.id_sku]) boxMap[ln.id_sku] = [];
      var cajaObj = caj.find(function (cx) { return cx.id_caja === ln.id_caja; });
      var label = ln.id_caja + (cajaObj ? ' ' + cajaObj.nombre_caja : '');
      if (boxMap[ln.id_sku].indexOf(label) === -1) boxMap[ln.id_sku].push(label);
    });
    don.forEach(function (d) {
      if (d.id_sku && d.estado === 'COMPROMETIDO' && d.tipo_aporte !== 'DINERO') {
        donMap[d.id_sku] = (donMap[d.id_sku] || 0) + Number(d.cantidad_comprometida || 0);
      }
    });
    return pad.map(function (sk) {
      var agg = stockMap[sk.id_sku] || { disp: 0, noEnc: 0, esp: 0, alerts: [] };
      var reqTotal = computeRequirement(sk, cfg);
      var diff = reqTotal === null ? null : Math.round((agg.disp - reqTotal) * 100) / 100;
      var sem = 'PENDIENTE_REQ';
      if (reqTotal !== null) {
        if (diff < 0) sem = 'FALTANTE';
        else if (diff > reqTotal * 0.5) sem = 'EXCESO';
        else sem = 'OK';
      }
      return Object.assign({}, sk, {
        stock_disponible: agg.disp, stock_no_encontrado: agg.noEnc, stock_en_espera: agg.esp,
        cajas_ubicacion: (boxMap[sk.id_sku] || []).join(' | ') || sk.cajas_ubicacion || '',
        donaciones_comprometidas: donMap[sk.id_sku] || 0, req_total: reqTotal, diferencia: diff,
        semaforo: sem, alertas_stock: agg.alerts
      });
    });
  }

  // --- Excel Import/Export ---
  async function importExcelFile(file) {
    if (!global.XLSX) throw new Error('La librería Excel (SheetJS) requiere conexión a internet.');
    var buf = await file.arrayBuffer();
    var wb = global.XLSX.read(buf, { type: 'array' });
    if (!wb.Sheets.Padron_Maestro || !wb.Sheets.Stock_por_Caja) {
      throw new Error('El archivo debe tener las hojas Padron_Maestro y Stock_por_Caja de Emaus_Inventario_Maestro_V1.xlsx.');
    }
    var padronRows = global.XLSX.utils.sheet_to_json(wb.Sheets.Padron_Maestro, { defval: '' });
    var stockRows = global.XLSX.utils.sheet_to_json(wb.Sheets.Stock_por_Caja, { defval: '' });

    var padronUpdates = padronRows.filter(function (r) { return r.ID_SKU; }).map(function (r) {
      return {
        id_sku: String(r.ID_SKU).trim(),
        req_fijo_retiro: r.REQ_FIJO_RETIRO === '' ? '' : Number(r.REQ_FIJO_RETIRO),
        req_por_persona: r.REQ_POR_PERSONA === '' ? '' : Number(r.REQ_POR_PERSONA),
        aplica_a: String(r.APLICA_A || 'POR_DEFINIR').trim().toUpperCase(),
        modo_reposicion: String(r.MODO_REPOSICION || '').trim().toUpperCase(),
        notas: String(r.NOTAS_ESTANDARIZACION || '')
      };
    });
    var stockUpdates = stockRows.filter(function (r) { return r.ID_LINEA; }).map(function (r) {
      var hasNewCount = r.CONTEO_FISICO_NUEVO !== '' && r.CONTEO_FISICO_NUEVO !== null && !isNaN(Number(r.CONTEO_FISICO_NUEVO));
      var disp = hasNewCount ? Number(r.CONTEO_FISICO_NUEVO) : Number(r.STOCK_DISPONIBLE || 0);
      var est = String(r.ESTADO_HALLAZGO || 'OK').trim();
      if (hasNewCount && ['POR_CONTAR', 'POR_INVENTARIAR_TBD', 'ESTIMAR_UNIDADES', 'TALLA_MATRIZ_VERIFICAR'].indexOf(est) !== -1) est = 'OK';
      return {
        id_linea: String(r.ID_LINEA).trim(), stock_disponible: disp,
        stock_no_encontrado: Number(r.STOCK_NO_ENCONTRADO || 0), stock_en_espera: Number(r.STOCK_EN_ESPERA || 0),
        estado_hallazgo: est, obs_conteo: String(r.OBSERVACIONES_CONTEO || '')
      };
    });

    if (state.mode === 'supabase') {
      var res = await rpc('fn_importar_lote_excel', { p_token: state.session.token, p_padron: padronUpdates, p_stock: stockUpdates });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('excel');
      await loadAllData();
      return res;
    } else {
      var db = loadLocalDb();
      var pMap = {}; db.padron.forEach(function (p) { pMap[p.id_sku] = p; });
      padronUpdates.forEach(function (u) {
        if (pMap[u.id_sku]) {
          pMap[u.id_sku].req_fijo_retiro = u.req_fijo_retiro === '' ? null : u.req_fijo_retiro;
          pMap[u.id_sku].req_por_persona = u.req_por_persona === '' ? null : u.req_por_persona;
          pMap[u.id_sku].aplica_a = u.aplica_a; pMap[u.id_sku].modo_reposicion = u.modo_reposicion; pMap[u.id_sku].notas = u.notas;
        }
      });
      var sMap = {}; db.stock.forEach(function (s) { sMap[s.id_linea] = s; });
      stockUpdates.forEach(function (u) {
        if (sMap[u.id_linea]) {
          sMap[u.id_linea].stock_disponible = u.stock_disponible; sMap[u.id_linea].stock_no_encontrado = u.stock_no_encontrado;
          sMap[u.id_linea].stock_en_espera = u.stock_en_espera; sMap[u.id_linea].estado_hallazgo = u.estado_hallazgo; sMap[u.id_linea].obs_conteo = u.obs_conteo;
        }
      });
      saveLocalDb(db);
      addLocalAudit('SINCRONIZACION', 'IMPORTAR_EXCEL', file.name, { skus: padronUpdates.length, lineas: stockUpdates.length });
      return { ok: true, skus: padronUpdates.length, lineas: stockUpdates.length };
    }
  }

  function exportBackupWorkbook() {
    var skus = computeAllSkusWithCalc();
    if (!global.XLSX) {
      var headers = ['ID_SKU', 'CATEGORIA', 'NATURALEZA', 'DESCRIPCION_CANONICA', 'ATRIBUTO_VARIANTE', 'UM_ESTANDAR', 'STOCK_DISPONIBLE', 'REQ_TOTAL', 'DIFERENCIA', 'SEMAFORO'];
      var lines = [headers.join(',')].concat(skus.map(function (s) {
        return [s.id_sku, s.categoria, s.naturaleza, s.descripcion_canonica, s.atributo_variante, s.um_estandar, s.stock_disponible, s.req_total === null ? '' : s.req_total, s.diferencia === null ? '' : s.diferencia, s.semaforo]
          .map(function (v) { return '"' + String(v || '').replace(/"/g, '""') + '"'; }).join(',');
      }));
      var blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'Emaus_Respaldo_Padron.csv'; a.click();
      return;
    }
    var wb = global.XLSX.utils.book_new();
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.json_to_sheet(skus.map(function (s) {
      return {
        ID_SKU: s.id_sku, CATEGORIA: s.categoria, NATURALEZA: s.naturaleza, DESCRIPCION_CANONICA: s.descripcion_canonica,
        ATRIBUTO_VARIANTE: s.atributo_variante, UM_ESTANDAR: s.um_estandar, STOCK_DISPONIBLE: s.stock_disponible,
        STOCK_NO_ENCONTRADO: s.stock_no_encontrado, STOCK_EN_ESPERA: s.stock_en_espera, CAJAS_UBICACION: s.cajas_ubicacion,
        REQ_FIJO_RETIRO: s.req_fijo_retiro === null ? '' : s.req_fijo_retiro, REQ_POR_PERSONA: s.req_por_persona === null ? '' : s.req_por_persona,
        APLICA_A: s.aplica_a, REQ_TOTAL_CALC: s.req_total === null ? '' : s.req_total, DIFERENCIA_NETA: s.diferencia === null ? '' : s.diferencia,
        SEMAFORO_REQ: s.semaforo, MODO_REPOSICION: s.modo_reposicion, ARCHIVO_FUENTE: s.archivo_fuente, NOTAS_ESTANDARIZACION: s.notas
      };
    })), 'Padron_Maestro');
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.json_to_sheet(state.stock.map(function (ln) {
      var sk = state.padron.find(function (p) { return p.id_sku === ln.id_sku; }) || {};
      var cj = state.cajas.find(function (c) { return c.id_caja === ln.id_caja; }) || {};
      return {
        ID_LINEA: ln.id_linea, ID_SKU: ln.id_sku, ID_CAJA: ln.id_caja, NOMBRE_CAJA: cj.nombre_caja || '',
        DESCRIPCION_CANONICA: sk.descripcion_canonica || '', ATRIBUTO_VARIANTE: sk.atributo_variante || '', UM: sk.um_estandar || '',
        STOCK_DISPONIBLE: ln.stock_disponible, STOCK_NO_ENCONTRADO: ln.stock_no_encontrado, STOCK_EN_ESPERA: ln.stock_en_espera,
        POR_VERIFICAR_O_ESTIMAR: ln.por_verificar, ESTADO_HALLAZGO: ln.estado_hallazgo, SUB_UBICACION: ln.sub_ubicacion,
        DESGLOSE_ORIGINAL: ln.desglose_original, CONTEO_FISICO_NUEVO: '', OBSERVACIONES_CONTEO: ln.obs_conteo || ''
      };
    })), 'Stock_por_Caja');
    global.XLSX.utils.book_append_sheet(wb, global.XLSX.utils.json_to_sheet((state.donaciones || []).map(function (d) {
      return {
        ID: d.id, TIPO: d.tipo_aporte || 'BIEN', ID_SKU: d.id_sku || '', ITEM: d.item_nombre,
        CANTIDAD: d.cantidad_comprometida, UM: d.um, MONTO_PEN: d.monto_pen || '', DONANTE: d.donante_nombre,
        CELULAR: d.donante_celular || '', ESTADO: d.estado, NOTAS: d.notas || '', FECHA: d.fecha_aporte || d.created_at
      };
    })), 'Donaciones');
    global.XLSX.writeFile(wb, 'Emaus_Inventario_Actualizado.xlsx');
  }

  global.EmausStore = {
    state: state,
    hasModulo: hasModulo,
    initConnection: initConnection,
    getSavedSbConfig: getSavedSbConfig,
    saveSbConfig: saveSbConfig,
    clearSbConfig: clearSbConfig,
    resetLocalDemo: resetLocalDemo,
    getStoredSession: getStoredSession,
    setSession: setSession,
    normLast9: normLast9,
    setOnSync: function (cb) { onSyncCallback = cb; },
    login: login,
    logout: logout,
    changeMyPin: changeMyPin,
    loadAllData: loadAllData,
    loadPublicNeeds: loadPublicNeeds,
    saveActividad: saveActividad,
    deleteActividad: deleteActividad,
    rsvpActividad: rsvpActividad,
    markMyAttendance: markMyAttendance,
    generateWednesdays: generateWednesdays,
    updateRetiroParams: updateRetiroParams,
    updateStockLine: updateStockLine,
    updateSkuRequirement: updateSkuRequirement,
    submitDonation: submitDonation,
    updateDonationStatus: updateDonationStatus,
    savePersona: savePersona,
    savePrograma: savePrograma,
    saveSesion: saveSesion,
    loadSesionDetalle: loadSesionDetalle,
    markManualAttendance: markManualAttendance,
    loadAudit: loadAudit,
    loadUsers: loadUsers,
    saveUser: saveUser,
    computeAllSkusWithCalc: computeAllSkusWithCalc,
    importExcelFile: importExcelFile,
    exportBackupWorkbook: exportBackupWorkbook
  };
})(window);

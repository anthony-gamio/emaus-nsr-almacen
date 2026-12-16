/**
 * Store unificado V2 del Centro de Mando Emaús NSR.
 * Pilares: Inicio/Líder, Asistencia y Temas (QR), Comunidad (Maestro), Logística y Finanzas acotada.
 * Soporta Modo Supabase Tiempo Real (RPCs seguras + Broadcast) y Modo Local / Demo Viva.
 */
(function (global) {
  'use strict';

  var LS_SB_CFG = 'emaus_sb_cfg_v1';
  var LS_SESSION = 'emaus_session_v1';
  var LS_LOCAL_DB = 'emaus_local_db_v2';
  var LS_QR_REMEMBER = 'emaus_qr_remember_v1';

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
    // V2: Comunidad, Asistencia, Programas y Cumpleaños
    programas: [],
    sesiones: [],
    cumpleanosProximos: [],
    comunidad: [],
    verComunidad: false,
    verFinanzas: false
  };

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

  function buildSeedLocalDb() {
    var def = global.EMAUS_DEFAULT_DATA;
    var hoy = new Date();
    var isoHoy = hoy.toISOString().slice(0, 10);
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
          modulo: 'LOGISTICA',
          accion: 'CARGA_INICIAL_V2',
          entidad_id: 'V2',
          detalle: { nota: 'Datos demo locales (sin datos reales personales)' }
        }
      ],
      usuarios: [
        { id: 'u-1', nombre_completo: 'Líder General Demo', celular: '999000111', pin: '1234', rol: 'LIDER_GENERAL', subarea_asignada: 'TODAS', activo: true }
      ],
      programas: [
        { id: 'prog-1', nombre: 'Reunión Semanal Miércoles', descripcion: 'Reuniones semanales de comunidad' },
        { id: 'prog-2', nombre: 'Escuela de Servidores', descripcion: 'Capacitación espiritual y logística' }
      ],
      sesiones: [
        { id: 'ses-1', codigo_sesion: 'SES-HOY-DEMO', programa_id: 'prog-1', programa_nombre: 'Reunión Semanal Miércoles', fecha: isoHoy, titulo_tema: 'Preparación de Retiro y Palancas', tipo: 'REUNION', abierta: true, notas: '' }
      ],
      comunidad: [
        { id: 'per-1', codigo_persona: 'PER-0001', nombre_completo: 'Servidor Demo Uno', cumpleanero: 'Servidor Demo', celular: '999111222', celular_9: '999111222', email: '', retiro_origen: 'XV', parroquia: 'NSR', num_servicios: 3, dia_cumple: in5.getDate(), mes_cumple: in5.getMonth() + 1, fecha_nacimiento: '1985-' + String(in5.getMonth() + 1).padStart(2, '0') + '-' + String(in5.getDate()).padStart(2, '0'), tipo: 'SERVIDOR', estado: 'ACTIVO', equipo_habitual: 'Palancas', notas: '' },
        { id: 'per-2', codigo_persona: 'PER-0002', nombre_completo: 'Caminante Demo Dos', cumpleanero: 'Caminante Demo', celular: '999333444', celular_9: '999333444', email: '', retiro_origen: 'XX', parroquia: 'NSR', num_servicios: 0, dia_cumple: hoy.getDate(), mes_cumple: hoy.getMonth() + 1, fecha_nacimiento: '1990-' + String(hoy.getMonth() + 1).padStart(2, '0') + '-' + String(hoy.getDate()).padStart(2, '0'), tipo: 'CAMINANTE', estado: 'ACTIVO', equipo_habitual: '', notas: '' }
      ],
      asistencias: [
        { id: 'asi-1', sesion_id: 'ses-1', persona_id: 'per-1', es_servidor: true, colaboro_en: 'Logística', origen: 'DEMO', created_at: hoy.toISOString() }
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

    var cumples = [];
    var comunidadAgg = (db.comunidad || []).map(function (cp) {
      var st = asistByPer[cp.id] || { cnt: 0, c90: 0, maxDate: null };
      var dn = donByPer[cp.id] || { cnt: 0, pen: 0 };
      if (cp.mes_cumple >= 1 && cp.mes_cumple <= 12 && cp.dia_cumple >= 1 && cp.dia_cumple <= 31 && cp.estado === 'ACTIVO') {
        var bDate = new Date(hoy.getFullYear(), cp.mes_cumple - 1, Math.min(cp.dia_cumple, cp.mes_cumple === 2 ? 28 : 30));
        if (bDate < hoyMidnight) bDate = new Date(hoy.getFullYear() + 1, cp.mes_cumple - 1, Math.min(cp.dia_cumple, cp.mes_cumple === 2 ? 28 : 30));
        var diff = Math.round((bDate - hoyMidnight) / 86400000);
        if (diff >= 0 && diff <= 30) {
          cumples.push({
            id: cp.id,
            nombre_mostrar: cp.cumpleanero || cp.nombre_completo.split(' ')[0],
            retiro_origen: cp.retiro_origen,
            dia_cumple: cp.dia_cumple,
            mes_cumple: cp.mes_cumple,
            tipo: cp.tipo,
            dias_faltantes: diff
          });
        }
      }
      return Object.assign({}, cp, {
        asistencias_total: st.cnt,
        asistencias_90d: st.c90,
        ultima_asistencia: st.maxDate,
        total_donaciones: dn.cnt,
        total_aportado_pen: dn.pen
      });
    });
    cumples.sort(function (a, b) { return a.dias_faltantes - b.dias_faltantes; });

    var sesionesAgg = (db.sesiones || []).map(function (s) {
      var c = asistBySes[s.id] || { tot: 0, srv: 0 };
      return Object.assign({}, s, { total_asistentes: c.tot, total_servidores: c.srv });
    });

    return { cumples: cumples, comunidad: comunidadAgg, sesiones: sesionesAgg };
  }

  function syncStateFromLocalDb(db) {
    state.config = db.config;
    state.cajas = db.cajas;
    state.padron = db.padron;
    state.stock = db.stock;
    state.donaciones = db.donaciones || [];
    state.auditoria = db.auditoria || [];
    state.usuarios = db.usuarios || [];
    state.programas = db.programas || [];

    var agg = computeLocalV2Aggregates(db);
    state.sesiones = agg.sesiones;
    state.cumpleanosProximos = agg.cumples;
    var rol = state.session ? state.session.rol : '';
    state.verComunidad = rol === 'LIDER_GENERAL' || rol === 'COORDINADOR';
    state.verFinanzas = rol === 'LIDER_GENERAL' || rol === 'COORDINADOR' || rol === 'LIDER_FINANZAS';
    state.comunidad = state.verComunidad ? agg.comunidad : [];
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

  function getQrRemember() {
    try { return JSON.parse(localStorage.getItem(LS_QR_REMEMBER) || 'null'); } catch (e) { return null; }
  }
  function setQrRemember(obj) {
    if (obj) localStorage.setItem(LS_QR_REMEMBER, JSON.stringify(obj));
    else localStorage.removeItem(LS_QR_REMEMBER);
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

  // --- Auth y Carga General ---
  async function login(celular, pin) {
    var cel = normCel(celular);
    if (state.mode === 'supabase') {
      var data = await rpc('fn_login_servidor', { p_celular: cel, p_pin: String(pin || '') });
      if (!data || !data.ok) throw new Error((data && data.error) || 'Credenciales inválidas.');
      var ses = { token: data.token, nombre: data.nombre, rol: data.rol, isPublicDonor: false };
      setSession(ses);
      return ses;
    } else {
      var db = loadLocalDb();
      var found = db.usuarios.find(function (u) {
        return normCel(u.celular) === cel && String(u.pin) === String(pin || '') && u.activo;
      });
      if (!found) {
        addLocalAudit('SEGURIDAD', 'LOGIN_FALLIDO', cel.slice(-4), { nota: 'Modo local' });
        throw new Error('Celular o PIN incorrecto (Demo local: cel 999000111 / PIN 1234).');
      }
      var ses2 = { token: 'local-' + Date.now(), nombre: found.nombre_completo, rol: found.rol, subarea: found.subarea_asignada || 'TODAS', isPublicDonor: false };
      setSession(ses2);
      addLocalAudit('SEGURIDAD', 'LOGIN_OK', found.id, { modo: 'local' });
      return ses2;
    }
  }

  async function logout() {
    var ses = state.session;
    if (state.mode === 'supabase' && ses && ses.token && !ses.isPublicDonor) {
      try { await rpc('fn_logout_servidor', { p_token: ses.token }); } catch (e) {}
    } else if (ses && !ses.isPublicDonor) {
      addLocalAudit('SEGURIDAD', 'LOGOUT', '', {});
    }
    setSession(null);
  }

  async function loadAllData() {
    if (state.mode === 'supabase') {
      if (!state.session || !state.session.token || state.session.isPublicDonor) {
        return loadPublicNeeds();
      }
      var data = await rpc('fn_obtener_datos_logistica', { p_token: state.session.token });
      if (!data || !data.ok) throw new Error('Sesión expirada.');
      state.config = data.config || state.config;
      state.cajas = data.cajas || [];
      state.padron = data.padron || [];
      state.stock = data.stock || [];
      state.donaciones = data.donaciones || [];
      if (data.usuario) {
        state.session.rol = data.usuario.rol || state.session.rol;
        state.session.subarea = data.usuario.subarea || 'TODAS';
      }
      // Cargar módulo V2 con fallback elegante si aún no corren el script 03_v2
      try {
        var v2 = await rpc('fn_obtener_datos_v2', { p_token: state.session.token });
        if (v2 && v2.ok) {
          state.programas = v2.programas || [];
          state.sesiones = v2.sesiones || [];
          state.cumpleanosProximos = v2.cumpleanos_proximos || [];
          state.comunidad = v2.comunidad || [];
          state.verComunidad = !!v2.ver_comunidad;
          state.verFinanzas = !!v2.ver_finanzas;
        }
      } catch (errV2) {
        console.warn('Módulo V2 aún no migrado en Supabase:', errV2.message);
        state.verComunidad = false;
        state.verFinanzas = state.session.rol === 'COORDINADOR' || state.session.rol === 'LIDER_GENERAL' || state.session.rol === 'LIDER_FINANZAS';
      }
      return state;
    } else {
      loadLocalDb();
      return state;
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
      loadLocalDb();
      state.necesidadesPublicas = computeAllSkusWithCalc().filter(function (x) { return x.diferencia !== null && x.diferencia < 0; }).map(function (x) {
        return {
          id_sku: x.id_sku, categoria: x.categoria, descripcion_canonica: x.descripcion_canonica,
          atributo_variante: x.atributo_variante, um_estandar: x.um_estandar, modo_reposicion: x.modo_reposicion,
          stock_disponible: x.stock_disponible, req_total: x.req_total, faltante: Math.abs(x.diferencia)
        };
      });
      state.donacionesResumenPublico = (state.donaciones || []).filter(function (d) { return d.estado !== 'CANCELADO'; }).map(function (d) {
        return {
          id_sku: d.id_sku, item_nombre: d.item_nombre, cantidad_comprometida: d.cantidad_comprometida,
          um: d.um, donante_alias: String(d.donante_nombre || '').trim().split(/\s+/)[0], estado: d.estado, created_at: d.created_at
        };
      });
      return { config: state.config, necesidades: state.necesidadesPublicas, donaciones_resumen: state.donacionesResumenPublico };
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
      await loadPublicNeeds();
      if (state.session && !state.session.isPublicDonor) await loadAllData();
    } else {
      var cel = normCel(payload.donante_celular);
      if (!payload.item_nombre || !(cant > 0) || !payload.donante_nombre || cel.length < 6) {
        throw new Error('Completa ítem/concepto, cantidad o monto válido, nombre y celular.');
      }
      var db = loadLocalDb();
      var cel9 = normLast9(cel);
      var match = (db.comunidad || []).filter(function (p) { return p.celular_9 === cel9; });
      var item = {
        id: localUid('don'), id_sku: payload.id_sku || null,
        persona_id: match.length === 1 ? match[0].id : null,
        persona_nombre: match.length === 1 ? match[0].nombre_completo : '',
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
      await loadPublicNeeds();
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

  // --- Operaciones Comunidad y Asistencia V2 ---
  async function loadQrSession(codigoSesion) {
    if (state.mode === 'supabase') {
      try {
        var res = await rpc('fn_obtener_sesion_qr_publica', { p_codigo_sesion: codigoSesion || '' });
        if (!res || !res.ok) throw new Error((res && res.error) || 'No hay sesión abierta.');
        return res.sesion;
      } catch (err) {
        if (/schema cache|Could not find the function/i.test(err.message || '')) {
          throw new Error('Falta ejecutar el script SQL 03_v2_comunidad_y_asistencia.sql en Supabase para activar Asistencia QR.');
        }
        throw err;
      }
    } else {
      var db = loadLocalDb();
      var ev = codigoSesion
        ? (db.sesiones || []).find(function (s) { return s.codigo_sesion.toUpperCase() === codigoSesion.toUpperCase(); })
        : (db.sesiones || []).find(function (s) { return s.abierta; });
      if (!ev) throw new Error('No hay sesión abierta.');
      return ev;
    }
  }

  async function submitQrAttendance(payload) {
    if (state.mode === 'supabase') {
      return await rpc('fn_registrar_asistencia_qr', {
        p_codigo_sesion: payload.codigo_sesion,
        p_celular: payload.celular,
        p_persona_id: payload.persona_id || null,
        p_es_servidor: payload.es_servidor !== false,
        p_colaboro_en: payload.colaboro_en || '',
        p_nombre_nuevo: payload.nombre_nuevo || ''
      });
    } else {
      var db = loadLocalDb();
      var ev = (db.sesiones || []).find(function (s) { return s.codigo_sesion.toUpperCase() === String(payload.codigo_sesion || '').toUpperCase(); });
      if (!ev || !ev.abierta) return { ok: false, error: 'Sesión cerrada o no encontrada.' };
      var cel9 = normLast9(payload.celular);
      if (cel9.length !== 9) return { ok: false, error: 'Ingresa un celular válido (mínimo 9 dígitos).' };
      var pers = null;
      if (payload.persona_id) {
        pers = db.comunidad.find(function (p) { return p.id === payload.persona_id && p.celular_9 === cel9; });
        if (!pers) return { ok: false, error: 'La persona seleccionada no coincide con ese celular.' };
      } else {
        var cands = db.comunidad.filter(function (p) { return p.celular_9 === cel9; });
        if (cands.length === 1) pers = cands[0];
        else if (cands.length > 1) {
          return { ok: true, estado: 'DESEMPATE_REQUERIDO', candidatos: cands.map(function (c) { return { id: c.id, nombre_completo: c.nombre_completo }; }) };
        } else {
          if (!payload.nombre_nuevo) return { ok: false, estado: 'NO_ENCONTRADO', error: 'Celular no encontrado. Escribe tu nombre para registrarte.' };
          pers = {
            id: localUid('per'), codigo_persona: 'PER-' + String(db.comunidad.length + 1).padStart(4, '0'),
            nombre_completo: payload.nombre_nuevo.trim(), cumpleanero: payload.nombre_nuevo.trim(),
            celular: normCel(payload.celular), celular_9: cel9, retiro_origen: '', parroquia: 'NSR',
            num_servicios: 0, tipo: payload.es_servidor !== false ? 'SERVIDOR' : 'CAMINANTE', estado: 'ACTIVO'
          };
          db.comunidad.push(pers);
        }
      }
      var ex = db.asistencias.find(function (a) { return a.sesion_id === ev.id && a.persona_id === pers.id; });
      if (!ex) {
        db.asistencias.push({ id: localUid('asi'), sesion_id: ev.id, persona_id: pers.id, es_servidor: payload.es_servidor !== false, colaboro_en: payload.colaboro_en || '', origen: 'QR_WEB', created_at: new Date().toISOString() });
      }
      saveLocalDb(db);
      addLocalAudit('ASISTENCIA', 'CHECKIN_QR', ev.codigo_sesion, { persona: pers.nombre_completo });
      return { ok: true, estado: 'REGISTRADO', persona_id: pers.id, nombre: pers.nombre_completo, codigo_persona: pers.codigo_persona, tema: ev.titulo_tema };
    }
  }

  async function savePersona(p) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_guardar_persona', {
        p_token: state.session.token, p_id: p.id || null, p_nombre_completo: p.nombre_completo,
        p_cumpleanero: p.cumpleanero || '', p_celular: p.celular || '', p_email: p.email || '',
        p_fecha_nac: p.fecha_nacimiento || null, p_retiro: p.retiro_origen || '',
        p_parroquia: p.parroquia || 'NSR', p_num_servicios: Number(p.num_servicios || 0),
        p_tipo: p.tipo || 'SERVIDOR', p_estado: p.estado || 'ACTIVO',
        p_equipo: p.equipo_habitual || '', p_notas: p.notas || ''
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('comunidad');
      await loadAllData();
      return res;
    } else {
      var db = loadLocalDb();
      var cel = normCel(p.celular);
      var cel9 = normLast9(p.celular);
      var dia = null, mes = null;
      if (p.fecha_nacimiento && /^\d{4}-\d{2}-\d{2}$/.test(p.fecha_nacimiento)) {
        var pts = p.fecha_nacimiento.split('-');
        mes = Number(pts[1]); dia = Number(pts[2]);
      }
      if (p.id) {
        var ex = db.comunidad.find(function (x) { return x.id === p.id; });
        if (ex) Object.assign(ex, p, { celular: cel, celular_9: cel9, dia_cumple: dia, mes_cumple: mes });
      } else {
        db.comunidad.push(Object.assign({}, p, {
          id: localUid('per'), codigo_persona: 'PER-' + String(db.comunidad.length + 1).padStart(4, '0'),
          celular: cel, celular_9: cel9, dia_cumple: dia, mes_cumple: mes
        }));
      }
      saveLocalDb(db);
      addLocalAudit('COMUNIDAD', p.id ? 'EDITAR_PERSONA' : 'CREAR_PERSONA', p.id || 'NEW', { nombre: p.nombre_completo });
      return { ok: true };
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
          nombre_completo: cp.nombre_completo || '', celular_9: cp.celular_9 || '',
          retiro_origen: cp.retiro_origen || '', es_servidor: a.es_servidor, colaboro_en: a.colaboro_en, origen: a.origen, created_at: a.created_at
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
        p_token: state.session.token, p_nombre: u.nombre_completo, p_celular: u.celular,
        p_pin: u.pin || '', p_rol: u.rol, p_activo: u.activo !== false, p_subarea: u.subarea_asignada || 'TODAS'
      });
      if (!res.ok) throw new Error(res.error);
      await loadUsers();
    } else {
      var db = loadLocalDb();
      var cel = normCel(u.celular);
      if (cel.length < 6 || !u.nombre_completo) throw new Error('Nombre y celular válidos obligatorios.');
      var ex = db.usuarios.find(function (x) { return normCel(x.celular) === cel; });
      if (ex) {
        ex.nombre_completo = u.nombre_completo; ex.rol = u.rol;
        ex.subarea_asignada = u.subarea_asignada || ex.subarea_asignada || 'TODAS';
        ex.activo = u.activo !== false;
        if (u.pin && u.pin.length >= 4) ex.pin = u.pin;
      } else {
        if (!u.pin || u.pin.length < 4) throw new Error('PIN inicial mínimo 4 dígitos.');
        db.usuarios.push({
          id: localUid('u'), nombre_completo: u.nombre_completo, celular: cel, pin: u.pin,
          rol: u.rol, subarea_asignada: u.subarea_asignada || 'TODAS', activo: u.activo !== false
        });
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

  function computeAllSkusWithCalc() {
    var stockMap = {}; var boxMap = {}; var donMap = {};
    state.stock.forEach(function (ln) {
      if (!stockMap[ln.id_sku]) stockMap[ln.id_sku] = { disp: 0, noEnc: 0, esp: 0, alerts: [] };
      stockMap[ln.id_sku].disp += Number(ln.stock_disponible || 0);
      stockMap[ln.id_sku].noEnc += Number(ln.stock_no_encontrado || 0);
      stockMap[ln.id_sku].esp += Number(ln.stock_en_espera || 0);
      if (ln.estado_hallazgo && ln.estado_hallazgo !== 'OK') stockMap[ln.id_sku].alerts.push(ln.estado_hallazgo);

      if (!boxMap[ln.id_sku]) boxMap[ln.id_sku] = [];
      var cajaObj = state.cajas.find(function (cx) { return cx.id_caja === ln.id_caja; });
      var label = ln.id_caja + (cajaObj ? ' ' + cajaObj.nombre_caja : '');
      if (boxMap[ln.id_sku].indexOf(label) === -1) boxMap[ln.id_sku].push(label);
    });
    state.donaciones.forEach(function (d) {
      if (d.id_sku && d.estado === 'COMPROMETIDO' && d.tipo_aporte !== 'DINERO') {
        donMap[d.id_sku] = (donMap[d.id_sku] || 0) + Number(d.cantidad_comprometida || 0);
      }
    });
    return state.padron.map(function (sk) {
      var agg = stockMap[sk.id_sku] || { disp: 0, noEnc: 0, esp: 0, alerts: [] };
      var reqTotal = computeRequirement(sk, state.config);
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
    initConnection: initConnection,
    getSavedSbConfig: getSavedSbConfig,
    saveSbConfig: saveSbConfig,
    clearSbConfig: clearSbConfig,
    resetLocalDemo: resetLocalDemo,
    getStoredSession: getStoredSession,
    setSession: setSession,
    getQrRemember: getQrRemember,
    setQrRemember: setQrRemember,
    normLast9: normLast9,
    setOnSync: function (cb) { onSyncCallback = cb; },
    login: login,
    logout: logout,
    loadAllData: loadAllData,
    loadPublicNeeds: loadPublicNeeds,
    updateRetiroParams: updateRetiroParams,
    updateStockLine: updateStockLine,
    updateSkuRequirement: updateSkuRequirement,
    submitDonation: submitDonation,
    updateDonationStatus: updateDonationStatus,
    loadQrSession: loadQrSession,
    submitQrAttendance: submitQrAttendance,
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

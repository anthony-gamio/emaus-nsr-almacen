/**
 * Store unificado del Almacén y Centro de Mando Emaús.
 * Soporta:
 *   1) Modo Supabase Tiempo Real (RPCs seguras + Realtime Broadcast)
 *   2) Modo Local / Demo Viva (localStorage + snapshot inicial data-default.js)
 *   3) Importación y Exportación compatible con Emaus_Inventario_Maestro_V1.xlsx
 */
(function (global) {
  'use strict';

  var LS_SB_CFG = 'emaus_sb_cfg_v1';
  var LS_SESSION = 'emaus_session_v1';
  var LS_LOCAL_DB = 'emaus_local_db_v1';

  var sbClient = null;
  var sbChannel = null;
  var onSyncCallback = null;

  var state = {
    mode: 'local', // 'supabase' | 'local'
    session: null, // { token, nombre, rol, isPublicDonor }
    config: { nombre_retiro: 'Retiro Emaús NSR', caminantes_base: 60, servidores_base: 40 },
    cajas: [],
    padron: [],
    stock: [],
    donaciones: [],
    necesidadesPublicas: [],
    donacionesResumenPublico: [],
    auditoria: [],
    usuarios: []
  };

  function getSavedSbConfig() {
    var base = global.EMAUS_CONFIG || {};
    var saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(LS_SB_CFG) || '{}');
    } catch (e) {}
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
      try {
        sbChannel.send({ type: 'broadcast', event: 'sync', payload: { tipo: tipo, ts: Date.now() } });
      } catch (e) {}
    }
  }

  function buildSeedLocalDb() {
    var def = global.EMAUS_DEFAULT_DATA;
    return {
      config: JSON.parse(JSON.stringify(def.config)),
      cajas: JSON.parse(JSON.stringify(def.cajas)),
      padron: JSON.parse(JSON.stringify(def.padron)),
      stock: JSON.parse(JSON.stringify(def.stock)),
      donaciones: [],
      auditoria: [
        {
          id: 1,
          created_at: new Date().toISOString(),
          actor_nombre: 'Sistema Emaús',
          actor_rol: 'SISTEMA',
          modulo: 'LOGISTICA',
          accion: 'CARGA_INICIAL',
          entidad_id: 'V1',
          detalle: { origen: 'Inventario 05/11/2026 + Tarjeta de Sacerdotes' }
        }
      ],
      usuarios: [
        { id: 'u-1', nombre_completo: 'Coordinador Demo (Local)', celular: '999000111', pin: '1234', rol: 'COORDINADOR', activo: true }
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
    state.config = db.config;
    state.cajas = db.cajas;
    state.padron = db.padron;
    state.stock = db.stock;
    state.donaciones = db.donaciones || [];
    state.auditoria = db.auditoria || [];
    state.usuarios = db.usuarios || [];
    return db;
  }

  function saveLocalDb(db) {
    localStorage.setItem(LS_LOCAL_DB, JSON.stringify(db));
    state.config = db.config;
    state.cajas = db.cajas;
    state.padron = db.padron;
    state.stock = db.stock;
    state.donaciones = db.donaciones;
    state.auditoria = db.auditoria;
    state.usuarios = db.usuarios;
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
    } catch (e) {
      return null;
    }
  }

  function setSession(ses) {
    state.session = ses;
    if (ses) localStorage.setItem(LS_SESSION, JSON.stringify(ses));
    else localStorage.removeItem(LS_SESSION);
  }

  function normCel(cel) {
    return String(cel || '').replace(/[^0-9]/g, '');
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

  // --- Operaciones Auth y Carga ---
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
      var ses2 = { token: 'local-' + Date.now(), nombre: found.nombre_completo, rol: found.rol, isPublicDonor: false };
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
        var pub = await rpc('fn_obtener_necesidades_publicas', {});
        state.config = (pub && pub.config) || state.config;
        state.necesidadesPublicas = (pub && pub.necesidades) || [];
        state.donacionesResumenPublico = (pub && pub.donaciones_resumen) || [];
        return state;
      }
      var data = await rpc('fn_obtener_datos_logistica', { p_token: state.session.token });
      if (!data || !data.ok) throw new Error('Sesión expirada.');
      state.config = data.config || state.config;
      state.cajas = data.cajas || [];
      state.padron = data.padron || [];
      state.stock = data.stock || [];
      state.donaciones = data.donaciones || [];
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
      var nec = computeAllSkusWithCalc().filter(function (x) { return x.diferencia !== null && x.diferencia < 0; }).map(function (x) {
        return {
          id_sku: x.id_sku,
          categoria: x.categoria,
          descripcion_canonica: x.descripcion_canonica,
          atributo_variante: x.atributo_variante,
          um_estandar: x.um_estandar,
          modo_reposicion: x.modo_reposicion,
          stock_disponible: x.stock_disponible,
          req_total: x.req_total,
          faltante: Math.abs(x.diferencia)
        };
      });
      state.necesidadesPublicas = nec;
      state.donacionesResumenPublico = (state.donaciones || []).filter(function (d) { return d.estado !== 'CANCELADO'; }).map(function (d) {
        return {
          id_sku: d.id_sku,
          item_nombre: d.item_nombre,
          cantidad_comprometida: d.cantidad_comprometida,
          um: d.um,
          donante_alias: String(d.donante_nombre || '').trim().split(/\s+/)[0],
          estado: d.estado,
          created_at: d.created_at
        };
      });
      return { config: state.config, necesidades: state.necesidadesPublicas, donaciones_resumen: state.donacionesResumenPublico };
    }
  }

  async function updateRetiroParams(nombre, caminantes, servidores) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_actualizar_parametros_retiro', {
        p_token: state.session.token,
        p_nombre_retiro: nombre,
        p_caminantes: Number(caminantes),
        p_servidores: Number(servidores)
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
        p_token: state.session.token,
        p_id_linea: idLinea,
        p_stock_disponible: merged.stock_disponible,
        p_stock_no_encontrado: merged.stock_no_encontrado,
        p_stock_en_espera: merged.stock_en_espera,
        p_por_verificar: merged.por_verificar,
        p_estado_hallazgo: merged.estado_hallazgo,
        p_obs_conteo: merged.obs_conteo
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
        p_token: state.session.token,
        p_id_sku: idSku,
        p_req_fijo: reqFijo,
        p_req_pp: reqPp,
        p_aplica_a: fields.aplica_a || 'POR_DEFINIR',
        p_modo_rep: fields.modo_reposicion || '',
        p_notas: fields.notas || ''
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('padron');
      await loadAllData();
    } else {
      var db = loadLocalDb();
      var sk = db.padron.find(function (p) { return p.id_sku === idSku; });
      if (!sk) throw new Error('SKU no encontrado.');
      sk.req_fijo_retiro = reqFijo;
      sk.req_por_persona = reqPp;
      sk.aplica_a = fields.aplica_a || 'POR_DEFINIR';
      sk.modo_reposicion = fields.modo_reposicion || '';
      if (fields.notas !== undefined) sk.notas = fields.notas;
      saveLocalDb(db);
      addLocalAudit('REQUERIMIENTOS', 'ACTUALIZAR_REQ', idSku, { req_fijo: reqFijo, req_pp: reqPp, aplica_a: sk.aplica_a, modo: sk.modo_reposicion });
    }
  }

  async function submitDonation(payload) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_registrar_donacion_publica', {
        p_id_sku: payload.id_sku || '',
        p_item_nombre: payload.item_nombre,
        p_cantidad: Number(payload.cantidad),
        p_um: payload.um || 'UND',
        p_donante_nombre: payload.donante_nombre,
        p_donante_celular: payload.donante_celular,
        p_notas: payload.notas || ''
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('donacion');
      await loadPublicNeeds();
      if (state.session && !state.session.isPublicDonor) await loadAllData();
    } else {
      var cel = normCel(payload.donante_celular);
      if (!payload.item_nombre || !(Number(payload.cantidad) > 0) || !payload.donante_nombre || cel.length < 6) {
        throw new Error('Completa ítem, cantidad válida, nombre y celular.');
      }
      var db = loadLocalDb();
      var item = {
        id: 'don-' + Date.now(),
        id_sku: payload.id_sku || null,
        item_nombre: payload.item_nombre,
        cantidad_comprometida: Number(payload.cantidad),
        um: payload.um || 'UND',
        donante_nombre: payload.donante_nombre,
        donante_celular: cel,
        estado: 'COMPROMETIDO',
        notas: payload.notas || '',
        created_at: new Date().toISOString()
      };
      db.donaciones.unshift(item);
      saveLocalDb(db);
      addLocalAudit('DONACIONES', 'COMPROMISO_DONACION', item.id, { item: item.item_nombre, cantidad: item.cantidad_comprometida, donante: item.donante_nombre });
      await loadPublicNeeds();
    }
  }

  async function updateDonationStatus(id, nuevoEstado, sumarStock) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_actualizar_estado_donacion', {
        p_token: state.session.token,
        p_id: id,
        p_nuevo_estado: nuevoEstado,
        p_sumar_al_stock: !!sumarStock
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
      if (nuevoEstado === 'RECIBIDO' && was !== 'RECIBIDO' && sumarStock && don.id_sku) {
        var ln = db.stock.find(function (s) { return s.id_sku === don.id_sku; });
        if (ln) ln.stock_disponible = Number(ln.stock_disponible || 0) + Number(don.cantidad_comprometida || 0);
      }
      saveLocalDb(db);
      addLocalAudit('DONACIONES', 'CAMBIO_ESTADO', id, { estado: nuevoEstado, sumado_stock: !!sumarStock });
    }
  }

  async function loadAudit() {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_listar_auditoria', { p_token: state.session.token, p_limit: 120 });
      if (!res.ok) throw new Error(res.error);
      state.auditoria = res.eventos || [];
      return state.auditoria;
    } else {
      loadLocalDb();
      return state.auditoria;
    }
  }

  async function loadUsers() {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_listar_usuarios', { p_token: state.session.token });
      if (!res.ok) throw new Error(res.error);
      state.usuarios = res.usuarios || [];
      return state.usuarios;
    } else {
      loadLocalDb();
      return state.usuarios;
    }
  }

  async function saveUser(u) {
    if (state.mode === 'supabase') {
      var res = await rpc('fn_gestionar_usuario', {
        p_token: state.session.token,
        p_nombre: u.nombre_completo,
        p_celular: u.celular,
        p_pin: u.pin || '',
        p_rol: u.rol,
        p_activo: u.activo !== false
      });
      if (!res.ok) throw new Error(res.error);
      await loadUsers();
    } else {
      var db = loadLocalDb();
      var cel = normCel(u.celular);
      if (cel.length < 6 || !u.nombre_completo) throw new Error('Nombre y celular válidos obligatorios.');
      var ex = db.usuarios.find(function (x) { return normCel(x.celular) === cel; });
      if (ex) {
        ex.nombre_completo = u.nombre_completo;
        ex.rol = u.rol;
        ex.activo = u.activo !== false;
        if (u.pin && u.pin.length >= 4) ex.pin = u.pin;
      } else {
        if (!u.pin || u.pin.length < 4) throw new Error('PIN inicial mínimo 4 dígitos.');
        db.usuarios.push({
          id: 'u-' + Date.now(),
          nombre_completo: u.nombre_completo,
          celular: cel,
          pin: u.pin,
          rol: u.rol,
          activo: u.activo !== false
        });
      }
      saveLocalDb(db);
      addLocalAudit('SEGURIDAD', 'GESTION_USUARIO', cel.slice(-4), { nombre: u.nombre_completo, rol: u.rol });
    }
  }

  // --- Cálculos locales compartidos ---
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
    var stockMap = {};
    var boxMap = {};
    var donMap = {};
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
      if (d.id_sku && d.estado === 'COMPROMETIDO') {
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
        stock_disponible: agg.disp,
        stock_no_encontrado: agg.noEnc,
        stock_en_espera: agg.esp,
        cajas_ubicacion: (boxMap[sk.id_sku] || []).join(' | ') || sk.cajas_ubicacion || '',
        donaciones_comprometidas: donMap[sk.id_sku] || 0,
        req_total: reqTotal,
        diferencia: diff,
        semaforo: sem,
        alertas_stock: agg.alerts
      });
    });
  }

  // --- Importar / Exportar Excel (SheetJS) ---
  async function importExcelFile(file) {
    if (!global.XLSX) throw new Error('La librería Excel (SheetJS) requiere conexión a internet para cargar.');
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
      if (hasNewCount && ['POR_CONTAR', 'POR_INVENTARIAR_TBD', 'ESTIMAR_UNIDADES', 'TALLA_MATRIZ_VERIFICAR'].indexOf(est) !== -1) {
        est = 'OK';
      }
      return {
        id_linea: String(r.ID_LINEA).trim(),
        stock_disponible: disp,
        stock_no_encontrado: Number(r.STOCK_NO_ENCONTRADO || 0),
        stock_en_espera: Number(r.STOCK_EN_ESPERA || 0),
        estado_hallazgo: est,
        obs_conteo: String(r.OBSERVACIONES_CONTEO || '')
      };
    });

    if (state.mode === 'supabase') {
      var res = await rpc('fn_importar_lote_excel', {
        p_token: state.session.token,
        p_padron: padronUpdates,
        p_stock: stockUpdates
      });
      if (!res.ok) throw new Error(res.error);
      notifyPeers('excel');
      await loadAllData();
      return res;
    } else {
      var db = loadLocalDb();
      var pMap = {};
      db.padron.forEach(function (p) { pMap[p.id_sku] = p; });
      padronUpdates.forEach(function (u) {
        if (pMap[u.id_sku]) {
          pMap[u.id_sku].req_fijo_retiro = u.req_fijo_retiro === '' ? null : u.req_fijo_retiro;
          pMap[u.id_sku].req_por_persona = u.req_por_persona === '' ? null : u.req_por_persona;
          pMap[u.id_sku].aplica_a = u.aplica_a;
          pMap[u.id_sku].modo_reposicion = u.modo_reposicion;
          pMap[u.id_sku].notas = u.notas;
        }
      });
      var sMap = {};
      db.stock.forEach(function (s) { sMap[s.id_linea] = s; });
      stockUpdates.forEach(function (u) {
        if (sMap[u.id_linea]) {
          sMap[u.id_linea].stock_disponible = u.stock_disponible;
          sMap[u.id_linea].stock_no_encontrado = u.stock_no_encontrado;
          sMap[u.id_linea].stock_en_espera = u.stock_en_espera;
          sMap[u.id_linea].estado_hallazgo = u.estado_hallazgo;
          sMap[u.id_linea].obs_conteo = u.obs_conteo;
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
      // Respaldo CSV limpio si no hay internet para SheetJS
      var headers = ['ID_SKU', 'CATEGORIA', 'NATURALEZA', 'DESCRIPCION_CANONICA', 'ATRIBUTO_VARIANTE', 'UM_ESTANDAR', 'STOCK_DISPONIBLE', 'REQ_TOTAL', 'DIFERENCIA', 'SEMAFORO'];
      var lines = [headers.join(',')].concat(skus.map(function (s) {
        return [s.id_sku, s.categoria, s.naturaleza, s.descripcion_canonica, s.atributo_variante, s.um_estandar, s.stock_disponible, s.req_total === null ? '' : s.req_total, s.diferencia === null ? '' : s.diferencia, s.semaforo]
          .map(function (v) { return '"' + String(v || '').replace(/"/g, '""') + '"'; }).join(',');
      }));
      var blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'Emaus_Respaldo_Padron.csv';
      a.click();
      return;
    }

    var wb = global.XLSX.utils.book_new();
    var wsPadron = global.XLSX.utils.json_to_sheet(skus.map(function (s) {
      return {
        ID_SKU: s.id_sku,
        CATEGORIA: s.categoria,
        NATURALEZA: s.naturaleza,
        DESCRIPCION_CANONICA: s.descripcion_canonica,
        ATRIBUTO_VARIANTE: s.atributo_variante,
        UM_ESTANDAR: s.um_estandar,
        STOCK_DISPONIBLE: s.stock_disponible,
        STOCK_NO_ENCONTRADO: s.stock_no_encontrado,
        STOCK_EN_ESPERA: s.stock_en_espera,
        CAJAS_UBICACION: s.cajas_ubicacion,
        REQ_FIJO_RETIRO: s.req_fijo_retiro === null ? '' : s.req_fijo_retiro,
        REQ_POR_PERSONA: s.req_por_persona === null ? '' : s.req_por_persona,
        APLICA_A: s.aplica_a,
        REQ_TOTAL_CALC: s.req_total === null ? '' : s.req_total,
        DIFERENCIA_NETA: s.diferencia === null ? '' : s.diferencia,
        SEMAFORO_REQ: s.semaforo,
        MODO_REPOSICION: s.modo_reposicion,
        ARCHIVO_FUENTE: s.archivo_fuente,
        NOTAS_ESTANDARIZACION: s.notas
      };
    }));
    var wsStock = global.XLSX.utils.json_to_sheet(state.stock.map(function (ln) {
      var sk = state.padron.find(function (p) { return p.id_sku === ln.id_sku; }) || {};
      var cj = state.cajas.find(function (c) { return c.id_caja === ln.id_caja; }) || {};
      return {
        ID_LINEA: ln.id_linea,
        ID_SKU: ln.id_sku,
        ID_CAJA: ln.id_caja,
        NOMBRE_CAJA: cj.nombre_caja || ln.nombre_caja || '',
        DESCRIPCION_CANONICA: sk.descripcion_canonica || ln.descripcion || '',
        ATRIBUTO_VARIANTE: sk.atributo_variante || ln.variante || '',
        UM: sk.um_estandar || ln.um || '',
        STOCK_DISPONIBLE: ln.stock_disponible,
        STOCK_NO_ENCONTRADO: ln.stock_no_encontrado,
        STOCK_EN_ESPERA: ln.stock_en_espera,
        POR_VERIFICAR_O_ESTIMAR: ln.por_verificar,
        ESTADO_HALLAZGO: ln.estado_hallazgo,
        SUB_UBICACION: ln.sub_ubicacion,
        DESGLOSE_ORIGINAL: ln.desglose_original,
        CONTEO_FISICO_NUEVO: '',
        OBSERVACIONES_CONTEO: ln.obs_conteo || ''
      };
    }));
    var wsDon = global.XLSX.utils.json_to_sheet((state.donaciones || []).map(function (d) {
      return {
        ID: d.id,
        ID_SKU: d.id_sku || '',
        ITEM: d.item_nombre,
        CANTIDAD: d.cantidad_comprometida,
        UM: d.um,
        DONANTE: d.donante_nombre,
        CELULAR: d.donante_celular || '',
        ESTADO: d.estado,
        NOTAS: d.notas || '',
        FECHA: d.created_at
      };
    }));

    global.XLSX.utils.book_append_sheet(wb, wsPadron, 'Padron_Maestro');
    global.XLSX.utils.book_append_sheet(wb, wsStock, 'Stock_por_Caja');
    global.XLSX.utils.book_append_sheet(wb, wsDon, 'Donaciones');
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
    loadAudit: loadAudit,
    loadUsers: loadUsers,
    saveUser: saveUser,
    computeAllSkusWithCalc: computeAllSkusWithCalc,
    importExcelFile: importExcelFile,
    exportBackupWorkbook: exportBackupWorkbook
  };
})(window);

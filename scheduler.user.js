// ==UserScript==
// @name         Super Scheduler (jarvis)
// @namespace    super-scheduler
// @version      2.1.5-jarvis
// @description  [JARVIS] Panel mínimo · lote paralelo Reserva/Creo · buffer audit · timeout compartido watchdog+Validador 3/6/10 min (default 6) · poll API ~250ms. Sin Soft/intervalo ni Horas local. Máscara PII fija.
// @match        https://agendamiento.dian.gov.co/*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// @connect      script.google.com
// @connect      script.googleusercontent.com
// @connect      127.0.0.1
// @connect      localhost
// @connect      192.168.40.5
// @downloadURL  https://github.com/fernandoavila44/super-scheduler/raw/jarvis/scheduler.user.js
// @updateURL    https://github.com/fernandoavila44/super-scheduler/raw/jarvis/scheduler.user.js
// ==/UserScript==
//
// jarvis-only: poll API local (vigilante hace Horas). No Soft/intervalo UI. No Fechas/Horas en agendador.
//

(function () {
    'use strict';

    const CLIENTES_INICIALES = [];
    const TITULO_PAGINA_ORIGINAL = document.title || 'Agendamiento';

    const CONFIG = {
        urlInicio: 'https://agendamiento.dian.gov.co',

        // Página DIAN rota (JS=HTML / jQuery caído):
        // 1) health-check antes del POST (solo jQuery.ajax; Sys NO es obligatorio)
        // 2) watchdog si activo sin progreso → recarga
        paginaRota: {
            healthCheck: true,
            healthReintentos: 8,
            healthEsperaMs: 1000,
            watchdog: true,
            // 360s default: Creo/Reserva en página lenta puede superar 3 min.
            // Panel dropdown 3/6/10 min (GM ssJarvisWatchdogSeg) override.
            watchdogMinSegundos: 360,
            watchdogTickMs: 5000,
        },

        validador: {
            url: '/Player.aspx/ValidadorValidar',
            nombre: 'ValidadorDatos.CitasWeb',
            recurso: 'CitasDIAN',
            // Devoluciones
            categoriaCodigo: '13',
            tipoEspecialidadVirtual: '2',
            // Misma fuente que watchdog hang: ssJarvisWatchdogSeg → watchdogSegundos().
            // Valor inicial = default 6 min; sincronizarTimeoutsCompartidos() lo mantiene al día.
            timeoutMs: 360000,
            infoServicioWeb:
                'B6gSx1jrtrvdoc4pcVdirINR7P8xoQ5IklP9PrUAsdSdu1c9ImEmjsrph3zrOh2yK2z5itWhmB4PdKiUNylhmc7QST68YbrSbB7rlug+9ObO+ffBIbtuB6cLBt8jdJ5IoNOsM3N2DO3d6foQ/uT/NaynHzR/nuKnVHbpiQLJF2t7ee5AqkYf8QgWris6up9KXNUgOiu0H7+aHT5EQhhWTlC/PK4lCMRMRfhikcGgZNnQRnnf6EKbX/nT+47aVi7X5zgKiPkFAv3EtojQIpLPLKGBT4bOeEOH8HOcUh4waXoA94sYwTh3Qy44XCCf9cPiUUDIHmAON9flWg2DxgdR+3YTV+1KF1DlKJWccbLsT8/HAZ/RQuqZe5j+68FOooIco8PpHSoWeA06qhwM/sTkwQO0U5E769EJExRnVY/lPW0PS5ijcTmy9sisHimhjEZJ',
            blobEncriptado:
                'n6ch/SV/k+dI4u2UFdFZt/brXMA9zVn5kM201dC5IYv7J3PpQUXUWqySuM59vvO2Emx2PVFvYTtaJ7Rd6sSsRSlPtbn2zrNctjIsohWmnJHvHUPuBieiBA0jm0eX62xUQ+6BFWhtYjg1ePMyZSQYL79D2dZBRPWvmBFKvDrg50aJU/0Tsgpc2oALqH1hAXFJfBsx+jJJ6QvEZWmJH+3a/g==',
            // PII fija para Reserva/Creo (no por-cliente). Solo cédula real del row.
            mascaraPii: {
                nombre: 'A****D G******O',
                apellido: 'B***C D*****U',
                correo: 'co******tr@gm***.com',
                celular: '3000056',
                direccion: '********************',
            },
            direccionMascara: '********************',
            idTipoDocumento: '2',
            // Si hay match ciudad → Id, se salta manejadorEncontroColas (4 POSTs).
            // Si no hay match, fallback a EncontroColas.
            usarMapaIds: true,
            idEspecialidadPorCiudad: {
                bogota: {
                    id: 972,
                    nombre:
                        'Solicitud de devolución y/o compensación Vehículos eléctricos o Híbridos persona natural',
                },
                manizales: {
                    id: 970,
                    nombre:
                        'Solicitud de devolución y/o compensación vehículos eléctricos o híbridos',
                },
                cali: {
                    id: 976,
                    nombre:
                        'Solicitud de devolución y/o compensación Vehículos eléctricos o Híbridos persona natural',
                },
                medellin: {
                    id: 978,
                    nombre:
                        'Solicitud de devolución y/o compensación Vehículos eléctricos o Híbridos persona natural',
                },
                bucaramanga: {
                    id: 974,
                    nombre:
                        'Solicitud de devolución y/o compensación Vehículos eléctricos o Híbridos persona natural',
                },
            },
        },

        sheet: {
            activo: true,
            url: '',
            hoja: '',
            ciudades: ['Bogota', 'Medellin', 'Cali', 'Bucaramanga', 'Manizales'],
            colas: ['A', 'B', 'C', 'D', 'E', 'F'],
            timeoutMs: 30000,
            reintentosSchedule: 3,
            refrescoSegundos: 60,
            edadMaximaCacheSegundos: 300,
            // 30 min: evita que un sync borre un true local si la Sheet falló al escribir.
            proteccionAgendadoMs: 30 * 60 * 1000,
        },

        segundosAntesDelSiguienteCliente: 0,

        // Jarvis: vigilante publica slots en API local; este script solo Reserva→Creo.
        // apiBase: misma PC → 127.0.0.1; otras PCs en LAN → IP de Fernando-PC.
        // loteSize: N clientes en paralelo por ts (panel «Tamaño lote»; empty/invalid → 1).
        jarvis: {
            activo: true,
            apiBase: 'http://192.168.40.5:8787',
            pollMs: 250,
            timeoutMs: 5000,
            loteSize: 1,
        },

        textosClienteConCita: [
            'El usuario excedió el número máximo de citas por día para el mismo servicio',
            'El usuario excedió el número máximo de citas solicitadas abiertas',
        ],

        alarma: {
            bipsPorRafaga: 3,
            segundosEntreRafagas: 4,
            volumen: 0.28,
        },

        // Una sola vez al agendar (distinto de la alarma urgente).
        sonidoExito: {
            notas: [523.25, 659.25, 783.99], // Do–Mi–Sol
            duracionNota: 0.16,
            gap: 0.04,
            tipo: 'triangle',
            volumen: 0.22,
        },
    };

    const CLAVE = 'ssMonitorState';
    const CLAVE_CLIENTES = 'ssMonitorClientes';
    const CLAVE_SHEET_URL = 'ssSheetUrl';
    const CLAVE_HOJA = 'ssSheetHoja';
    const CLAVE_COLA = 'ssSheetCola';
    const CLAVE_VALIDADOR_BLOB = 'ssValidadorBlob';
    const CLAVE_LOG = 'ssMonitorLog';
    const CLAVE_JARVIS_TS = 'ssJarvisLastTs';
    const CLAVE_LOTE = 'ssJarvisLote';
    /** Watchdog hang timeout (segundos): GM_setValue preferido + localStorage fallback. */
    const CLAVE_WATCHDOG_SEG = 'ssJarvisWatchdogSeg';
    const WATCHDOG_PRESETS_SEG = [180, 360, 600];
    /** Buffer audit local (Creo OK): GM_setValue preferido + localStorage fallback. */
    const CLAVE_AGENDADOS_BUFFER = 'jarvisAgendadosBuffer';

    /** @type {Record<string, string|number>} last consumed API ts per ciudad */
    let jarvisLastTs = (() => {
        try {
            return JSON.parse(localStorage.getItem(CLAVE_JARVIS_TS) || '{}') || {};
        } catch (_) {
            return {};
        }
    })();
    let timerReintento = null;
    let timerWatchdog = null;
    let clienteActual = null;
    /** Serializa lecturas/escrituras locales de clientes (lote paralelo). */
    let colaEscrituraClientes = Promise.resolve();
    function conLockClientes(fn) {
        const corrida = colaEscrituraClientes.then(fn, fn);
        colaEscrituraClientes = corrida.then(
            () => undefined,
            () => undefined,
        );
        return corrida;
    }

    /** ISO-like local time America/Bogota; fallback Date.now(). */
    function tsLocalBogota() {
        try {
            const parts = new Intl.DateTimeFormat('en-CA', {
                timeZone: 'America/Bogota',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hour12: false,
            }).formatToParts(new Date());
            const get = (t) => {
                const p = parts.find((x) => x.type === t);
                return p ? p.value : '';
            };
            const hh = get('hour') === '24' ? '00' : get('hour');
            return `${get('year')}-${get('month')}-${get('day')}T${hh}:${get('minute')}:${get('second')}-05:00`;
        } catch (_) {
            return Date.now();
        }
    }

    /** In-memory cache so parallel Creo OK paths don't clobber each other. */
    let bufferAgendadosCache = null;

    function leerBufferAgendadosDesdeStorage() {
        try {
            if (typeof GM_getValue === 'function') {
                const raw = GM_getValue(CLAVE_AGENDADOS_BUFFER, '[]');
                const parsed = typeof raw === 'string' ? JSON.parse(raw || '[]') : raw;
                if (Array.isArray(parsed)) return parsed;
            }
        } catch (_) {
            /* fall through */
        }
        try {
            const parsed = JSON.parse(localStorage.getItem(CLAVE_AGENDADOS_BUFFER) || '[]');
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            return [];
        }
    }

    function cargarBufferAgendados() {
        if (!bufferAgendadosCache) bufferAgendadosCache = leerBufferAgendadosDesdeStorage();
        return bufferAgendadosCache;
    }

    function guardarBufferAgendados(arr) {
        const lista = Array.isArray(arr) ? arr : [];
        bufferAgendadosCache = lista;
        const json = JSON.stringify(lista);
        try {
            if (typeof GM_setValue === 'function') GM_setValue(CLAVE_AGENDADOS_BUFFER, json);
        } catch (_) {
            /* ignore */
        }
        try {
            localStorage.setItem(CLAVE_AGENDADOS_BUFFER, json);
        } catch (_) {
            /* ignore */
        }
        return lista;
    }

    /**
     * Append audit entry on Creo OK (sheetOk starts false; update after Sheet write).
     * @returns {number} index in buffer
     */
    function appendBufferAgendado(entry) {
        const arr = cargarBufferAgendados();
        arr.push(entry);
        guardarBufferAgendados(arr);
        return arr.length - 1;
    }

    function actualizarBufferSheetOk(index, sheetOk) {
        if (index == null || index < 0) return;
        const arr = cargarBufferAgendados();
        if (index >= arr.length) return;
        arr[index] = { ...arr[index], sheetOk: !!sheetOk };
        guardarBufferAgendados(arr);
    }

    function descargarBufferAgendadosJson() {
        const arr = cargarBufferAgendados();
        const blob = new Blob([JSON.stringify(arr, null, 2)], {
            type: 'application/json',
        });
        const ts = tsLocalBogota();
        const stamp =
            typeof ts === 'number'
                ? String(ts)
                : String(ts).replace(/[:]/g, '-').slice(0, 19);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `jarvis-agendados-${stamp}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        return arr.length;
    }

    function limpiarBufferAgendados() {
        guardarBufferAgendados([]);
    }

    let configValidador = null;
    let origenBlobValidador = '';
    let hookValidadorListo = false;
    let refrescarEstadoBlob = () => {};
    let $panel = null;
    let $estado = null;
    let refrescarBoton = () => {};
    let pararSonido = () => {};
    let pararTitulo = () => {};

    const vistaPagina = () => (typeof unsafeWindow !== 'undefined' ? unsafeWindow : window);
    const urlSheet = () => (CONFIG.sheet.url || localStorage.getItem(CLAVE_SHEET_URL) || '').trim();
    const nombreHoja = () => (CONFIG.sheet.hoja || localStorage.getItem(CLAVE_HOJA) || '').trim();
    const nombreCola = () => (localStorage.getItem(CLAVE_COLA) || '').trim();

    /** Tamaño lote: localStorage (o CONFIG.jarvis.loteSize). Empty/invalid → 1. */
    function tamañoLote() {
        let raw = localStorage.getItem(CLAVE_LOTE);
        if (raw == null || String(raw).trim() === '') {
            const cfg = CONFIG.jarvis && CONFIG.jarvis.loteSize;
            raw = cfg == null ? '' : String(cfg);
        }
        const n = Number(String(raw).trim());
        if (!Number.isFinite(n) || n < 1) return 1;
        return Math.min(50, Math.floor(n));
    }

    function watchdogDefaultSegundos() {
        const cfg = CONFIG.paginaRota || {};
        const n = Number(cfg.watchdogMinSegundos);
        return Number.isFinite(n) && n >= 30 ? Math.floor(n) : 360;
    }

    /** Watchdog hang: GM (preferido) → localStorage → CONFIG default (360). Solo presets 180/360/600. */
    function watchdogSegundos() {
        let raw = null;
        try {
            if (typeof GM_getValue === 'function') {
                const gm = GM_getValue(CLAVE_WATCHDOG_SEG, '');
                if (gm != null && String(gm).trim() !== '') raw = String(gm).trim();
            }
        } catch {
            /* ignore */
        }
        if (raw == null || raw === '') {
            try {
                const ls = localStorage.getItem(CLAVE_WATCHDOG_SEG);
                if (ls != null && String(ls).trim() !== '') raw = String(ls).trim();
            } catch {
                /* ignore */
            }
        }
        if (raw == null || raw === '') return watchdogDefaultSegundos();
        const n = Number(raw);
        if (!Number.isFinite(n) || !WATCHDOG_PRESETS_SEG.includes(Math.floor(n))) {
            return watchdogDefaultSegundos();
        }
        return Math.floor(n);
    }

    function persistirWatchdogSegundos(seg) {
        const n = Number(seg);
        const v = WATCHDOG_PRESETS_SEG.includes(Math.floor(n))
            ? Math.floor(n)
            : watchdogDefaultSegundos();
        const s = String(v);
        try {
            if (typeof GM_setValue === 'function') GM_setValue(CLAVE_WATCHDOG_SEG, s);
        } catch {
            /* ignore */
        }
        try {
            localStorage.setItem(CLAVE_WATCHDOG_SEG, s);
        } catch {
            /* ignore */
        }
        sincronizarTimeoutsCompartidos();
        return v;
    }

    /** Hang watchdog + Validador POST: misma duración (ssJarvisWatchdogSeg). */
    function hangTimeoutMs() {
        return Math.max(30, watchdogSegundos()) * 1000;
    }

    function sincronizarTimeoutsCompartidos() {
        const ms = hangTimeoutMs();
        if (CONFIG.validador) CONFIG.validador.timeoutMs = ms;
        return ms;
    }

    const claveClientes = () => {
        const hoja = nombreHoja();
        if (!hoja) return CLAVE_CLIENTES;
        const cola = nombreCola();
        return cola ? `${CLAVE_CLIENTES}:${hoja}:${cola}` : `${CLAVE_CLIENTES}:${hoja}`;
    };

    const claveSync = () => {
        const hoja = nombreHoja();
        const cola = nombreCola();
        return cola ? `ssSheetSyncAt:${hoja}:${cola}` : `ssSheetSyncAt:${hoja}`;
    };

    function normalizarTipoPersonaCliente(v) {
        const s = String(v == null ? '' : v)
            .trim()
            .toLowerCase();
        if (s === '2' || s.includes('jurid') || s.includes('juríd')) return '2';
        return '1';
    }

    const leerEstado = () => {
        try {
            return JSON.parse(localStorage.getItem(CLAVE)) || {};
        } catch {
            return {};
        }
    };
    const guardarEstado = (parcial) => {
        const nuevo = { ...leerEstado(), ...parcial };
        localStorage.setItem(CLAVE, JSON.stringify(nuevo));
        return nuevo;
    };
    const guardarClientes = (lista) => localStorage.setItem(claveClientes(), JSON.stringify(lista));

    function leerClientesGuardados() {
        try {
            const raw = JSON.parse(localStorage.getItem(claveClientes()));
            return Array.isArray(raw) ? raw : [];
        } catch {
            return [];
        }
    }

    function parseCiudadTramite(raw) {
        if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
        const s = String(raw == null ? '' : raw).trim();
        if (!s) return '';
        if (s.startsWith('[')) {
            try {
                const arr = JSON.parse(s);
                if (Array.isArray(arr)) return arr.map((x) => String(x).trim()).filter(Boolean);
            } catch {
                /* texto */
            }
        }
        if (s.includes('|')) return s.split('|').map((x) => x.trim()).filter(Boolean);
        return s;
    }

    function parseScheduled(v) {
        if (v === true || v === 1) return true;
        if (v === false || v === 0 || v == null || v === '') return false;
        const s = String(v).trim().toLowerCase();
        return s === 'true' || s === '1' || s === 'yes' || s === 'si' || s === 'sí';
    }

    function normalizarClienteRemoto(c) {
        if (!c || c.cedula == null || c.cedula === '') return null;
        const ciudadTramite = parseCiudadTramite(c.ciudadTramite);
        if (!ciudadTramite || (Array.isArray(ciudadTramite) && !ciudadTramite.length)) return null;
        const cedula = String(c.cedula).replace(/\D/g, '') || String(c.cedula);
        const scheduled = parseScheduled(c.scheduled);
        const fecha = (c.date || (c.cita && c.cita.fecha) || '').toString().trim();
        const hora = (c.hour || (c.cita && c.cita.hora) || '').toString().trim();
        const entrada = {
            cedula: /^\d+$/.test(cedula) ? Number(cedula) : c.cedula,
            ciudadTramite,
            tipoPersona: normalizarTipoPersonaCliente(c.tipoPersona),
            scheduled,
            nombre: String(c.nombre || c.name || '').trim(),
            apellido: String(c.apellido || '').trim(),
            email: String(c.email || c.correo || '').trim(),
            celular: String(c.celular || c.phone || '').trim(),
        };
        if (fecha || hora || (c.cita && c.cita.tramite)) {
            entrada.cita = {
                fecha,
                hora,
                tramite: (c.cita && c.cita.tramite) || '',
                agendadoEn: (c.cita && c.cita.agendadoEn) || '',
            };
        }
        return entrada;
    }

    function agendadoReciente(c) {
        if (!c || !c.scheduled || !c.cita || !c.cita.agendadoEn) return false;
        const edad = Date.now() - Date.parse(c.cita.agendadoEn);
        return edad >= 0 && edad < CONFIG.sheet.proteccionAgendadoMs;
    }

    function fusionarClientes(base, { sheetManda = false } = {}) {
        const guardados = leerClientesGuardados();
        const porCedula = new Map(guardados.map((c) => [String(c.cedula), c]));
        const lista = base
            .map((c) => normalizarClienteRemoto(c))
            .filter((c) => c && c.cedula != null && c.ciudadTramite)
            .map((c) => {
                const previo = porCedula.get(String(c.cedula));
                if (sheetManda) {
                    if (!c.scheduled && agendadoReciente(previo)) {
                        return {
                            ...c,
                            scheduled: true,
                            cita: previo.cita,
                            nombre: c.nombre || previo.nombre,
                            apellido: c.apellido || previo.apellido,
                            email: c.email || previo.email,
                            celular: c.celular || previo.celular,
                        };
                    }
                    return c;
                }
                const entrada = {
                    ...c,
                    scheduled: !!(c.scheduled || (previo && previo.scheduled)),
                };
                if (!entrada.cita && previo && previo.cita) entrada.cita = previo.cita;
                return entrada;
            });
        guardarClientes(lista);
        return lista;
    }

    function cargarClientes() {
        return leerClientesGuardados();
    }

    function gmRequest({ method, url, data }) {
        const { timeoutMs } = CONFIG.sheet;
        return new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest !== 'function') {
                reject(new Error('falta el permiso GM_xmlhttpRequest en Tampermonkey'));
                return;
            }
            GM_xmlhttpRequest({
                method,
                url,
                data,
                timeout: timeoutMs,
                anonymous: true,
                headers: data ? { 'Content-Type': 'application/json' } : undefined,
                onload: (res) => {
                    if (res.status < 200 || res.status >= 300) {
                        reject(new Error('HTTP ' + res.status));
                        return;
                    }
                    try {
                        resolve(JSON.parse(res.responseText));
                    } catch (e) {
                        reject(e);
                    }
                },
                onerror: () => reject(new Error('error de red al hablar con la Sheet')),
                ontimeout: () => reject(new Error('timeout al hablar con la Sheet')),
            });
        });
    }

    function pedirClientesSheet() {
        const url = urlSheet();
        const hoja = nombreHoja();
        if (!url) return Promise.reject(new Error('no hay URL de Sheet configurada'));
        if (!hoja) return Promise.reject(new Error('no hay ciudad/hoja configurada'));
        const sep = url.includes('?') ? '&' : '?';
        const qs = new URLSearchParams({ hoja });
        const cola = nombreCola();
        if (cola) qs.set('cola', cola);
        return gmRequest({ method: 'GET', url: url + sep + qs.toString() }).then((data) => {
            const arr = Array.isArray(data) ? data : data && data.clientes;
            if (!Array.isArray(arr)) throw new Error('la respuesta no trae un arreglo de clientes');
            return arr.map(normalizarClienteRemoto).filter(Boolean);
        });
    }

    function actualizarClienteSheet(opts = {}) {
        const { cedula, date, hour, name, email, detalle, scheduled } = opts;
        const base = urlSheet();
        const hoja = nombreHoja();
        if (!base) return Promise.reject(new Error('no hay URL de Sheet configurada'));
        if (!hoja) return Promise.reject(new Error('no hay ciudad/hoja configurada'));
        const sep = base.includes('?') ? '&' : '?';
        const qs = new URLSearchParams({
            action: 'schedule',
            hoja,
            cedula: String(cedula),
        });
        if (scheduled !== undefined) qs.set('scheduled', scheduled ? 'true' : 'false');
        if (date !== undefined) qs.set('date', date || '');
        if (hour !== undefined) qs.set('hour', hour || '');
        if (name !== undefined) qs.set('name', name || '');
        if (email !== undefined) qs.set('email', email || '');
        if (detalle !== undefined) qs.set('detalle', detalle || '');
        return gmRequest({ method: 'GET', url: base + sep + qs.toString() }).then((data) => {
            if (!data || data.ok === false) {
                throw new Error((data && data.error) || 'la Sheet rechazó la actualización');
            }
            return data;
        });
    }

    async function actualizarClienteSheetConReintentos(opts, intentos) {
        const max = Math.max(1, Number(intentos) || CONFIG.sheet.reintentosSchedule || 3);
        let ultimo = null;
        for (let i = 1; i <= max; i++) {
            try {
                return await actualizarClienteSheet(opts);
            } catch (e) {
                ultimo = e;
                log(`Sheet schedule intento ${i}/${max} falló: ${(e && e.message) || e}`);
                if (i < max) await new Promise((r) => setTimeout(r, 800 * i));
            }
        }
        throw ultimo || new Error('Sheet schedule falló');
    }

    let refrescoEnCurso = false;
    function refrescarSheetEnFondo() {
        if (refrescoEnCurso) return;
        refrescoEnCurso = true;
        pedirClientesSheet()
            .then((remotos) => {
                if (!remotos.length) return;
                fusionarClientes(remotos, { sheetManda: true });
                localStorage.setItem(claveSync(), String(Date.now()));
                log(
                    `Sheet refrescada (${remotos.filter((c) => !c.scheduled).length} pendiente(s))`,
                );
            })
            .catch((e) => log('Sheet fondo: ' + e.message))
            .finally(() => {
                refrescoEnCurso = false;
            });
    }

    async function sincronizarClientes() {
        const { activo, edadMaximaCacheSegundos, refrescoSegundos } = CONFIG.sheet;
        if (!activo) {
            if (CLIENTES_INICIALES.length) fusionarClientes(CLIENTES_INICIALES);
            return cargarClientes();
        }
        const cache = cargarClientes();
        const syncAt = Number(localStorage.getItem(claveSync()) || 0);
        const edad = syncAt ? Date.now() - syncAt : Infinity;
        if (cache.some((c) => !c.scheduled) && edad < edadMaximaCacheSegundos * 1000) {
            if (edad >= refrescoSegundos * 1000) refrescarSheetEnFondo();
            return cache;
        }
        try {
            const remotos = await pedirClientesSheet();
            localStorage.setItem(claveSync(), String(Date.now()));
            return fusionarClientes(remotos.length ? remotos : CLIENTES_INICIALES, {
                sheetManda: !!remotos.length,
            });
        } catch (e) {
            log('Sheet sync falló: ' + e.message);
            if (cache.length) return cache;
            if (CLIENTES_INICIALES.length) return fusionarClientes(CLIENTES_INICIALES);
            throw e;
        }
    }

    function clienteListoParaPost(c) {
        if (!c || c.scheduled) return false;
        // nombre/apellido/correo/celular: máscara fija; del row solo cédula (+ tipo).
        return !!(c.cedula != null && String(c.cedula).trim());
    }

    function textoCiudadPreferida(cliente) {
        const ct = cliente && cliente.ciudadTramite;
        if (Array.isArray(ct)) return ct[0] || '';
        return String(ct || '');
    }

    // ─── Blob / Validador ────────────────────────────────────────────────────

    function extraerObjetoBalanceado(texto, desde) {
        if (!texto || texto[desde] !== '{') return null;
        let profundidad = 0;
        let enString = false;
        let escape = false;
        let comilla = '';
        for (let i = desde; i < texto.length; i++) {
            const ch = texto[i];
            if (enString) {
                if (escape) {
                    escape = false;
                    continue;
                }
                if (ch === '\\') {
                    escape = true;
                    continue;
                }
                if (ch === comilla) enString = false;
                continue;
            }
            if (ch === '"' || ch === "'") {
                enString = true;
                comilla = ch;
                continue;
            }
            if (ch === '{') profundidad++;
            else if (ch === '}') {
                profundidad--;
                if (profundidad === 0) return texto.slice(desde, i + 1);
            }
        }
        return null;
    }

    function parseTextoBlobValidador(texto) {
        const raw = String(texto || '').trim();
        if (!raw) return null;
        try {
            return JSON.parse(raw);
        } catch (_) {
            /* seguir */
        }
        const idxCfg = raw.search(/configuracion\s*:/);
        if (idxCfg >= 0) {
            const despues = raw.slice(idxCfg).search(/\{/);
            if (despues >= 0) {
                const bloque = extraerObjetoBalanceado(raw, idxCfg + despues);
                if (bloque) {
                    try {
                        return JSON.parse(bloque);
                    } catch (_) {
                        /* seguir */
                    }
                }
            }
        }
        try {
            const approx = raw
                .replace(/([,{]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":')
                .replace(/'/g, '"');
            return JSON.parse(approx);
        } catch (_) {
            return null;
        }
    }

    function normalizarConfigValidador(data) {
        if (!data || typeof data !== 'object') return null;
        if (data.configuracion && typeof data.configuracion === 'object') data = data.configuracion;
        else if (typeof data.configuracion === 'string') {
            try {
                data = JSON.parse(data.configuracion);
            } catch (_) {
                return null;
            }
        }
        if (
            data &&
            typeof data.ConfiguracionServicioRestEncriptado === 'string' &&
            data.ConfiguracionServicioRestEncriptado.length > 20
        ) {
            return data;
        }
        return null;
    }

    function persistirConfigValidador(cfg, origen) {
        const norm = normalizarConfigValidador(cfg);
        if (!norm) return false;
        configValidador = norm;
        origenBlobValidador = origen || origenBlobValidador || 'hook';
        try {
            localStorage.setItem(CLAVE_VALIDADOR_BLOB, JSON.stringify(norm));
        } catch (_) {
            /* quota */
        }
        try {
            refrescarEstadoBlob();
        } catch (_) {
            /* panel */
        }
        return true;
    }

    function cargarBlobValidadorGuardado() {
        try {
            const raw = localStorage.getItem(CLAVE_VALIDADOR_BLOB);
            if (!raw) return null;
            return normalizarConfigValidador(JSON.parse(raw));
        } catch (_) {
            return null;
        }
    }

    function borrarBlobValidador() {
        configValidador = null;
        origenBlobValidador = '';
        try {
            localStorage.removeItem(CLAVE_VALIDADOR_BLOB);
        } catch (_) {
            /* ignore */
        }
        refrescarEstadoBlob();
    }

    function etiquetaOrigenBlob() {
        if (configValidadorLista()) {
            if (origenBlobValidador === 'pegado') return 'Blob: pegado';
            if (origenBlobValidador === 'hook') return 'Blob: hook';
            if (origenBlobValidador === 'fallback') return 'Blob: fallback';
            return 'Blob: guardado';
        }
        return 'Blob: no';
    }

    function guardarConfigSiValidador(url, body) {
        try {
            if (!url || String(url).indexOf('ValidadorValidar') < 0) return;
            let raw = body;
            if (raw && typeof raw !== 'string') {
                if (typeof URLSearchParams !== 'undefined' && raw instanceof URLSearchParams) {
                    raw = raw.toString();
                } else if (typeof raw === 'object') {
                    if (persistirConfigValidador(raw, 'hook')) return;
                    raw = JSON.stringify(raw);
                } else raw = String(raw);
            }
            if (!raw) return;
            persistirConfigValidador(JSON.parse(raw), 'hook');
        } catch (_) {
            /* ignore */
        }
    }

    function instalarHookValidador() {
        if (hookValidadorListo) return;
        const win = vistaPagina();
        try {
            const XO = win.XMLHttpRequest;
            if (XO && XO.prototype) {
                const open = XO.prototype.open;
                const send = XO.prototype.send;
                XO.prototype.open = function (method, url) {
                    this.__ssUrl = url;
                    return open.apply(this, arguments);
                };
                XO.prototype.send = function (body) {
                    guardarConfigSiValidador(this.__ssUrl, body);
                    return send.apply(this, arguments);
                };
            }
        } catch (_) {
            /* ignore */
        }
        try {
            if (typeof win.fetch === 'function') {
                const origFetch = win.fetch.bind(win);
                win.fetch = function (input, init) {
                    try {
                        const url = typeof input === 'string' ? input : input && input.url;
                        guardarConfigSiValidador(url, init && init.body);
                    } catch (_) {
                        /* ignore */
                    }
                    return origFetch(input, init);
                };
            }
        } catch (_) {
            /* ignore */
        }
        try {
            const jq = win.jQuery || win.$;
            if (jq && typeof jq.ajaxPrefilter === 'function') {
                jq.ajaxPrefilter((options) => {
                    try {
                        guardarConfigSiValidador(options && options.url, options && options.data);
                    } catch (_) {
                        /* ignore */
                    }
                });
            }
        } catch (_) {
            /* ignore */
        }
        hookValidadorListo = true;
    }

    function asegurarBlobFallback() {
        const enc = String((CONFIG.validador && CONFIG.validador.blobEncriptado) || '').trim();
        if (enc.length < 20) return null;
        const minimo = {
            ConfiguracionServicioRestEncriptado: enc,
            ControlesGeolocalizacion: [],
            FormatoCitas:
                '{cita.codigo}    {cita.fecha}    {cita.Oficina.Nombre}    img/icono1.png    img/icono2.png    img/icono3.png',
            IdPais: 1,
            DistanciaMinima: 0,
            TopOficinasCercanas: 0,
            FormatoEncabezadoOficina: '',
            FormatoOficina: '{0}',
            ModoWebPlayer: true,
            TipoPolitica: 0,
            ObtenerEspecialidadesVirtuales: false,
            ObtenerEspecialidadesPresenciales: false,
            GenerarTurno: false,
        };
        persistirConfigValidador(minimo, 'fallback');
        return configValidador;
    }

    function configValidadorLista() {
        instalarHookValidador();
        if (configValidador && configValidador.ConfiguracionServicioRestEncriptado) return true;
        const guardado = cargarBlobValidadorGuardado();
        if (guardado) {
            configValidador = guardado;
            if (!origenBlobValidador) origenBlobValidador = 'guardado';
            return true;
        }
        return !!asegurarBlobFallback();
    }

    function asegurarConfigValidador() {
        if (configValidadorLista()) return configValidador;
        return null;
    }

    function plantillaCita(tipoCliente, tipoEspecialidad) {
        const virtual = String(tipoEspecialidad || '0') === '2';
        return {
            CodigoCita: null,
            CodigoCitaModificada: null,
            Cola: { IdEspecialidad: '0', Nombre: null },
            TipoEspecialidad: {
                IdTipoEspecialidad: virtual ? 2 : Number(tipoEspecialidad) || 0,
                Nombre: virtual ? 'Virtual' : null,
            },
            Oficina: {
                IdOficina: virtual ? '001' : 0,
                Nombre: null,
                Latitud: 0,
                Longitud: 0,
            },
            UsuarioCliente: {
                IdTipoCliente: String(tipoCliente || '1'),
                IdTipoDocumento: 0,
                Nombre: null,
                Apellido: null,
                NumeroDocumento: null,
                CorreoElectronico: null,
                Celular: null,
                Telefono: null,
                Direccion: null,
                IdCiudad: 0,
                IdEstado: 0,
                AceptaPoliticaDatos: false,
            },
            Fecha: '2001-01-01T17:00:00.000Z',
            Hora: '2001-01-01T17:00:00.000Z',
            IdAgenda: 0,
            Estado: { IdEstado: 0, Nombre: null },
            Funcionario: { NombreAMostrar: null, Id: null },
            Archivo: null,
            CamposAdicionales: null,
            EsFlujoCitaCreacion: 'true',
        };
    }

    function parseRespuestaValidador(data) {
        if (data == null) return null;
        if (typeof data === 'string') {
            try {
                return JSON.parse(data);
            } catch (_) {
                return null;
            }
        }
        if (typeof data.d === 'string') {
            try {
                return JSON.parse(data.d);
            } catch (_) {
                return data;
            }
        }
        if (data.d && typeof data.d === 'object') return data.d;
        return data;
    }

    async function postValidadorValidar(respuestaBase, opts = {}) {
        const cfg = CONFIG.validador || {};
        const configuracion = opts.configuracion || asegurarConfigValidador();
        if (!configuracion) throw new Error('sin blob del Validador');

        const win = vistaPagina();
        const jq = win.jQuery || win.$;
        if (!jq || typeof jq.ajax !== 'function') {
            throw new Error('jQuery no disponible en la página');
        }

        const nombre = opts.nombre || cfg.nombre || 'ValidadorDatos.CitasWeb';
        const url = (cfg.url || 'Player.aspx/ValidadorValidar').replace(/^\//, '');
        const data =
            "{nombre:'" +
            nombre +
            "',configuracion:" +
            JSON.stringify(configuracion) +
            ', respuestaBase: ' +
            JSON.stringify(respuestaBase) +
            '}';

        // Misma fuente que watchdog hang (dropdown / ssJarvisWatchdogSeg).
        const timeoutMs = hangTimeoutMs();
        return await new Promise((resolve, reject) => {
            let listo = false;
            const timer = setTimeout(() => {
                if (listo) return;
                listo = true;
                reject(new Error('Validador timeout'));
            }, timeoutMs);

            jq.ajax({
                url,
                type: 'POST',
                data,
                contentType: 'application/json; charset=UTF-8',
                dataType: 'json',
                success: (d) => {
                    if (listo) return;
                    listo = true;
                    clearTimeout(timer);
                    try {
                        const parsed = parseRespuestaValidador(d);
                        if (!parsed) reject(new Error('Validador: respuesta vacía'));
                        else resolve(parsed);
                    } catch (e) {
                        reject(e);
                    }
                },
                error: (xhr) => {
                    if (listo) return;
                    listo = true;
                    clearTimeout(timer);
                    const status = xhr && xhr.status;
                    const body = (xhr && xhr.responseText) || '';
                    reject(
                        new Error(
                            'Validador HTTP ' +
                                status +
                                (body ? ' ' + String(body).slice(0, 120) : ''),
                        ),
                    );
                },
            });
        });
    }

    function deserializarObjValidador(valor) {
        let v = valor;
        if (typeof v === 'string') {
            try {
                v = JSON.parse(v);
            } catch (_) {
                return null;
            }
        }
        return v;
    }

    function listaDesdeObjetosEncontrados(resp) {
        const objs = resp && resp.ObjetosEncontrados;
        if (!Array.isArray(objs) || !objs.length) return [];
        let first = deserializarObjValidador(objs[0]);
        if (first == null) return [];
        if (Array.isArray(first) && first.length && Array.isArray(first[0])) first = first[0];
        return Array.isArray(first) ? first : [first];
    }

    function fechaIsoParaHoras(iso) {
        const s = String(iso || '');
        if (/T00:00:00(\.000)?Z$/i.test(s)) {
            return s.replace(/T00:00:00(\.000)?Z$/i, 'T05:00:00.000Z');
        }
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s + 'T05:00:00.000Z';
        return s;
    }

    /** YYYY-MM-DD del día de la cita según el ISO que lista DIAN. */
    function ymdDeIsoCita(iso) {
        const m = String(iso || '').match(/^(\d{4}-\d{2}-\d{2})/);
        return m ? m[1] : '';
    }

    /** Hoy en America/Bogota como YYYY-MM-DD. */
    function ymdHoyBogota() {
        try {
            return new Intl.DateTimeFormat('en-CA', {
                timeZone: 'America/Bogota',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            }).format(new Date());
        } catch (_) {
            const d = new Date();
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${y}-${m}-${day}`;
        }
    }

    // Festivos nacionales Colombia (año actual + siguiente). Incluye Emiliani + Chiquinquirá 2026.
    const FESTIVOS_CO = [
        '2025-01-01',
        '2025-01-06',
        '2025-03-24',
        '2025-04-17',
        '2025-04-18',
        '2025-05-01',
        '2025-06-02',
        '2025-06-23',
        '2025-06-30',
        '2025-07-20',
        '2025-08-07',
        '2025-08-18',
        '2025-10-13',
        '2025-11-03',
        '2025-11-17',
        '2025-12-08',
        '2025-12-25',
        '2026-01-01',
        '2026-01-12',
        '2026-03-23',
        '2026-04-02',
        '2026-04-03',
        '2026-05-01',
        '2026-05-18',
        '2026-06-08',
        '2026-06-15',
        '2026-06-29',
        '2026-07-13',
        '2026-07-20',
        '2026-08-07',
        '2026-08-17',
        '2026-10-12',
        '2026-11-02',
        '2026-11-16',
        '2026-12-08',
        '2026-12-25',
    ];
    const FESTIVOS_CO_SET = new Set(FESTIVOS_CO);

    function ymdSumarDias(ymd, dias) {
        const parts = String(ymd || '').split('-').map(Number);
        if (parts.length !== 3 || parts.some((n) => !n && n !== 0)) return '';
        const utc = Date.UTC(parts[0], parts[1] - 1, parts[2] + Number(dias || 0));
        const d = new Date(utc);
        const y = d.getUTCFullYear();
        const m = String(d.getUTCMonth() + 1).padStart(2, '0');
        const day = String(d.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }

    function esFinDeSemanaYmd(ymd) {
        const parts = String(ymd || '').split('-').map(Number);
        if (parts.length !== 3) return true;
        const dow = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay();
        return dow === 0 || dow === 6;
    }

    function esDiaHabilColombia(ymd) {
        if (!ymd) return false;
        if (esFinDeSemanaYmd(ymd)) return false;
        if (FESTIVOS_CO_SET.has(ymd)) return false;
        return true;
    }

    /** Siguiente día hábil CO (después de hoy Bogotá); no mismo día. */
    function siguienteDiaHabilColombiaYmd(desdeYmd) {
        let ymd = ymdSumarDias(desdeYmd || ymdHoyBogota(), 1);
        for (let i = 0; i < 60 && ymd; i++) {
            if (esDiaHabilColombia(ymd)) return ymd;
            ymd = ymdSumarDias(ymd, 1);
        }
        return ymd;
    }

    // Cache una vez al cargar el script (fechaIsoParaHoras → …T05:00:00.000Z).
    const FECHA_ISO_HORAS_CACHE = fechaIsoParaHoras(
        siguienteDiaHabilColombiaYmd(ymdHoyBogota()),
    );

    /** Fecha limpia para la Sheet (sin hora). */
    function fechaLimpiaParaSheet(iso) {
        return ymdDeIsoCita(iso) || '';
    }

    function horaLimpiaParaSheet(slot) {
        if (!slot) return '';
        const c = String(slot.Contenido || '').trim();
        if (c) return c;
        const h = String(slot.HoraAgenda || '');
        const m = h.match(/T(\d{2}:\d{2})/);
        return m ? m[1] : h;
    }

    function mensajeErrorValidador(r) {
        const objs = r && r.ObjetosEncontrados;
        if (Array.isArray(objs) && objs.length) {
            const o0 = objs[0];
            if (typeof o0 === 'string') {
                const t = o0.trim();
                if (t && !/^manejador/i.test(t)) return t;
            }
        }
        const a = String((r && r.ErrorString) || '').trim();
        if (a) return a;
        const b = String((r && r.MensajeAdicional) || '').trim();
        if (b) return b;
        return String((r && r.DetalleAdicional) || '').trim();
    }

    function esMensajeClienteConCita(msg) {
        const s = String(msg || '');
        if (!s) return false;
        if (/excede|excedi[oó]/i.test(s) && /m[aá]ximo/i.test(s) && /citas/i.test(s)) {
            return true;
        }
        const n = normalizarTextoMatch(s);
        const textos = CONFIG.textosClienteConCita || [];
        for (let i = 0; i < textos.length; i++) {
            const t = normalizarTextoMatch(textos[i]);
            if (t && (n.includes(t) || t.includes(n))) return true;
        }
        return false;
    }

    function tokenInfo() {
        return String((CONFIG.validador && CONFIG.validador.infoServicioWeb) || '').trim();
    }

    function normalizarTextoMatch(s) {
        return String(s || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    /** Clave de ciudad canónica (bogota, medellin, …) desde hoja o texto libre. */
    function claveCiudadDesdeTexto(s) {
        const n = normalizarTextoMatch(s);
        if (!n) return '';
        const claves = Object.keys((CONFIG.validador && CONFIG.validador.idEspecialidadPorCiudad) || {});
        for (let i = 0; i < claves.length; i++) {
            const k = claves[i];
            if (n === k || n.indexOf(k) === 0 || n.indexOf(k + ' ') >= 0) return k;
        }
        return '';
    }

    function colaDesdeMapaIds(cliente) {
        const cfg = CONFIG.validador || {};
        if (cfg.usarMapaIds === false) return null;
        const mapa = cfg.idEspecialidadPorCiudad || {};
        const candidatos = [];
        const hoja = nombreHoja();
        if (hoja) candidatos.push(hoja);
        const preferida = textoCiudadPreferida(cliente);
        if (preferida) candidatos.push(preferida);
        if (Array.isArray(cliente && cliente.ciudadTramite)) {
            for (let i = 0; i < cliente.ciudadTramite.length; i++) {
                candidatos.push(cliente.ciudadTramite[i]);
            }
        }
        for (let i = 0; i < candidatos.length; i++) {
            const clave = claveCiudadDesdeTexto(candidatos[i]);
            const hit = clave && mapa[clave];
            if (hit && hit.id) {
                return {
                    IdEspecialidad: Number(hit.id),
                    Nombre: hit.nombre || clave,
                    origen: 'mapa:' + clave,
                };
            }
        }
        return null;
    }

    async function resolverColaPorTramite(cliente) {
        const desdeMapa = colaDesdeMapaIds(cliente);
        if (desdeMapa) {
            log(
                `Cola desde mapa ${desdeMapa.origen} IdEspecialidad=${desdeMapa.IdEspecialidad} (sin EncontroColas)`,
            );
            return desdeMapa;
        }

        const cfg = CONFIG.validador || {};
        const recurso = cfg.recurso || 'CitasDIAN';
        const tipo = String(cliente.tipoPersona || '1');
        const tipoVirt = String(cfg.tipoEspecialidadVirtual || '2');
        const codCat = String(cfg.categoriaCodigo || '13');
        const preferida = textoCiudadPreferida(cliente);
        const preferidas = Array.isArray(cliente.ciudadTramite)
            ? cliente.ciudadTramite
            : [preferida];

        log('Cola: sin match en mapa → EncontroColas');
        const r = await postValidadorValidar({
            Fuente: 'Validador',
            Encontrado: false,
            DetalleAdicional: 'manejadorEncontroColas',
            ObjetosEncontrados: [
                JSON.stringify(plantillaCita(tipo, tipoVirt)),
                'Nombre',
                tipo,
                codCat,
                tipoVirt,
            ],
            Recurso: recurso,
        });

        if (!r.Encontrado) {
            throw new SinCupo('Validador: sin colas (' + (r.DetalleAdicional || '') + ')');
        }

        const colas = listaDesdeObjetosEncontrados(r).filter((c) => c && c.IdEspecialidad);
        if (!colas.length) throw new SinCupo('Validador: lista de colas vacía');

        for (const pref of preferidas) {
            const nPref = normalizarTextoMatch(pref);
            if (!nPref) continue;
            const hit = colas.find((c) => normalizarTextoMatch(c.Nombre) === nPref);
            if (hit) {
                return { IdEspecialidad: hit.IdEspecialidad, Nombre: hit.Nombre };
            }
        }
        for (const pref of preferidas) {
            const nPref = normalizarTextoMatch(pref);
            if (!nPref || nPref.length < 8) continue;
            const hit = colas.find((c) => {
                const n = normalizarTextoMatch(c.Nombre);
                return n.includes(nPref) || nPref.includes(n);
            });
            if (hit) {
                return { IdEspecialidad: hit.IdEspecialidad, Nombre: hit.Nombre };
            }
        }

        throw new SinCupo(
            'ninguna cola coincide con ciudadTramite: ' + preferidas.join(' | '),
        );
    }

    function jarvisApiBase() {
        return String((CONFIG.jarvis && CONFIG.jarvis.apiBase) || 'http://127.0.0.1:8787').replace(
            /\/+$/,
            '',
        );
    }

    function jarvisPollMs() {
        return Math.max(50, Number((CONFIG.jarvis && CONFIG.jarvis.pollMs) || 250));
    }

    function persistirJarvisTs() {
        try {
            localStorage.setItem(CLAVE_JARVIS_TS, JSON.stringify(jarvisLastTs));
        } catch (_) {
            /* ignore */
        }
    }

    function gmGetJson(url, timeoutMs) {
        return new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest !== 'function') {
                reject(new Error('falta GM_xmlhttpRequest'));
                return;
            }
            GM_xmlhttpRequest({
                method: 'GET',
                url,
                timeout: timeoutMs || 5000,
                anonymous: true,
                onload: (res) => {
                    if (res.status === 404) {
                        resolve(null);
                        return;
                    }
                    if (res.status < 200 || res.status >= 300) {
                        reject(new Error('Jarvis API HTTP ' + res.status));
                        return;
                    }
                    try {
                        resolve(JSON.parse(res.responseText));
                    } catch (e) {
                        reject(e);
                    }
                },
                onerror: () => reject(new Error('Jarvis API red')),
                ontimeout: () => reject(new Error('Jarvis API timeout')),
            });
        });
    }

    function ciudadClaveParaJarvis(cliente, cola) {
        const hoja = nombreHoja();
        const desdeHoja = claveCiudadDesdeTexto(hoja);
        if (desdeHoja) return desdeHoja;
        const preferida = textoCiudadPreferida(cliente);
        const desdePref = claveCiudadDesdeTexto(preferida);
        if (desdePref) return desdePref;
        if (cola && cola.origen && String(cola.origen).indexOf('mapa:') === 0) {
            return String(cola.origen).slice(6);
        }
        return claveCiudadDesdeTexto((cola && cola.Nombre) || '') || 'bogota';
    }

    /**
     * Poll GET /slots?ciudad= until a payload with new ts and non-empty slots,
     * or until script detenido. Returns { fechaConsultada, slots, ts }.
     */
    async function esperarSlotsJarvis(ciudadKey) {
        const cfg = CONFIG.jarvis || {};
        const pollMs = jarvisPollMs();
        const timeoutMs = Number(cfg.timeoutMs) || 5000;
        const base = jarvisApiBase();
        const url = base + '/slots?ciudad=' + encodeURIComponent(ciudadKey);
        let polls = 0;

        while (true) {
            if (!leerEstado().activo) throw new FinCola('detenido mientras poll Jarvis');
            polls += 1;
            let payload = null;
            try {
                payload = await gmGetJson(url, timeoutMs);
            } catch (e) {
                if (polls === 1 || polls % 40 === 0) {
                    log('Jarvis poll ERR: ' + ((e && e.message) || e));
                }
                await new Promise((r) => setTimeout(r, pollMs));
                continue;
            }

            if (payload && Array.isArray(payload.slots) && payload.slots.length) {
                const ts = payload.ts;
                const prev = jarvisLastTs[ciudadKey];
                // Solo ignora ts ya consumidos tras Creo OK (si Reserva falla, reintenta mismo ts).
                if (ts != null && String(ts) !== String(prev)) {
                    const slots = payload.slots.filter(
                        (h) => h && h.IdentificadoresAgendas && h.HoraAgenda,
                    );
                    if (slots.length) {
                        const fecha =
                            payload.fecha ||
                            FECHA_ISO_HORAS_CACHE ||
                            fechaIsoParaHoras(siguienteDiaHabilColombiaYmd(ymdHoyBogota()));
                        log(
                            `Jarvis hit ${ciudadKey} ts=${ts} slots=${slots.length} (polls=${polls})`,
                        );
                        return {
                            fechas: [fecha],
                            fechaConsultada: fecha,
                            slots,
                            ts,
                        };
                    }
                }
            }

            if (polls === 1 || polls % 40 === 0) {
                pintar(
                    `Jarvis poll ${ciudadKey}… (${polls}, ~${pollMs}ms) API ${base}`,
                );
                marcarProgreso();
            }
            await new Promise((r) => setTimeout(r, pollMs));
        }
    }

    async function obtenerSlotsParaCiclo(cliente, cola) {
        const ciudadKey = ciudadClaveParaJarvis(cliente, cola);
        pintar('Jarvis: esperando slots API (' + ciudadKey + ')…');
        return await esperarSlotsJarvis(ciudadKey);
    }

    function usuarioDesdeCliente(cliente) {
        const cfg = CONFIG.validador || {};
        const mask = cfg.mascaraPii || {};
        return {
            IdTipoCliente: String(cliente.tipoPersona || '1'),
            IdTipoDocumento: String(cfg.idTipoDocumento || '2'),
            Nombre: String(mask.nombre || 'A****D G******O'),
            Apellido: String(mask.apellido || 'B***C D*****U'),
            NumeroDocumento: String(cliente.cedula || '').replace(/\D/g, ''),
            CorreoElectronico: String(mask.correo || 'co******tr@gm***.com'),
            Celular: String(mask.celular || '3000056'),
            Telefono: null,
            Direccion: String(
                mask.direccion || cfg.direccionMascara || '********************',
            ),
            IdCiudad: 0,
            IdEstado: 0,
            AceptaPoliticaDatos: true,
        };
    }

    function citaBaseDesdeSlot(cliente, cola, fechaIso, slot) {
        const cfg = CONFIG.validador || {};
        const tipoVirt = String(cfg.tipoEspecialidadVirtual || '2');
        const cita = plantillaCita(cliente.tipoPersona || '1', tipoVirt);
        cita.Cola = {
            IdEspecialidad: Number(cola.IdEspecialidad),
            Nombre: cola.Nombre || null,
        };
        cita.Fecha = fechaIso;
        cita.Hora = slot.HoraAgenda;
        // Misma lista GUID del slot para cada Reserva del lote (no repartir GUIDs).
        cita.IdAgenda = slot.IdentificadoresAgendas;
        cita.UsuarioCliente = usuarioDesdeCliente(cliente);
        return cita;
    }

    /** Reserva → AgendaDisponibleId propio del cliente. No hace Creo. */
    async function hacerReserva(cliente, cola, fechaIso, slot) {
        const cfg = CONFIG.validador || {};
        const recurso = cfg.recurso || 'CitasDIAN';
        const token = tokenInfo();
        const cita = citaBaseDesdeSlot(cliente, cola, fechaIso, slot);

        const rReserva = await postValidadorValidar({
            Fuente: 'Validador',
            Encontrado: false,
            DetalleAdicional: 'manejadorReservaAgenda',
            ObjetosEncontrados: [JSON.stringify(cita), token, true],
            Recurso: recurso,
        });
        if (!rReserva.Encontrado) {
            const err = mensajeErrorValidador(rReserva) || 'Reserva falló';
            if (esMensajeClienteConCita(err)) throw new ClienteConCita(err);
            throw new ErrorAgendamiento('Reserva: ' + err, err);
        }

        const reservaObj = deserializarObjValidador(
            (rReserva.ObjetosEncontrados && rReserva.ObjetosEncontrados[0]) || null,
        );
        const agendaId =
            (reservaObj && reservaObj.AgendaDisponibleId) || cita.IdAgenda;
        if (!agendaId) {
            throw new ErrorAgendamiento(
                'Reserva: sin AgendaDisponibleId',
                'sin AgendaDisponibleId',
            );
        }
        return {
            cliente,
            agendaId,
            citaPayload: { ...cita, IdAgenda: agendaId },
        };
    }

    /** Creo con el AgendaDisponibleId de ESE cliente (no mezclar entre pipelines). */
    async function hacerCreo(reservaOk, slot, fechaIso) {
        const cfg = CONFIG.validador || {};
        const recurso = cfg.recurso || 'CitasDIAN';
        const token = tokenInfo();
        const cita = {
            ...reservaOk.citaPayload,
            IdAgenda: reservaOk.agendaId,
            UsuarioCliente: usuarioDesdeCliente(reservaOk.cliente),
        };

        const rCreo = await postValidadorValidar({
            Fuente: 'Validador',
            Encontrado: false,
            DetalleAdicional: 'manejadorCreoCita',
            ObjetosEncontrados: [JSON.stringify(cita), token, true],
            Recurso: recurso,
        });
        if (!rCreo.Encontrado) {
            const err = mensajeErrorValidador(rCreo) || 'CreoCita falló';
            if (esMensajeClienteConCita(err)) throw new ClienteConCita(err);
            throw new ErrorAgendamiento('CreoCita: ' + err, err);
        }

        const objs = Array.isArray(rCreo.ObjetosEncontrados) ? rCreo.ObjetosEncontrados : [];
        return {
            codigoCita: objs[0],
            idInterno: objs[1],
            fecha: fechaIso,
            fechaSheet: fechaLimpiaParaSheet(fechaIso),
            hora: horaLimpiaParaSheet(slot),
            idAgenda: cita.IdAgenda,
            cliente: reservaOk.cliente,
        };
    }

    async function reservarYCrear(cliente, cola, fechaIso, slot) {
        const reservaOk = await hacerReserva(cliente, cola, fechaIso, slot);
        return await hacerCreo(reservaOk, slot, fechaIso);
    }

    /**
     * Lote paralelo: N Reservas (mismo GUID list) → N Creos (cada uno con su
     * AgendaDisponibleId). Sheet se escribe por cliente al terminar SU Creo.
     * @returns {{ oks: number, fallos: number, msgs: string[] }}
     */
    async function reservarYCrearLote(lote, cola, fechaIso, slot) {
        const n = lote.length;
        pintar(`Reserva×${n} en paralelo…`);
        const reservaSettled = await Promise.allSettled(
            lote.map((c) => hacerReserva(c, cola, fechaIso, slot)),
        );

        const listosCreo = [];
        let fallos = 0;
        const msgs = [];

        for (let i = 0; i < n; i++) {
            const cliente = lote[i];
            const settled = reservaSettled[i];
            if (settled.status === 'fulfilled') {
                listosCreo.push(settled.value);
                continue;
            }
            fallos += 1;
            const e = settled.reason;
            clienteActual = cliente;
            if (esClienteConCita(e)) {
                log(`Reserva ${cliente.cedula}: con cita — ${e.message}`);
                await marcarAgendado({
                    date: '',
                    hour: '',
                    detalle: e.message || 'cliente con cita',
                    cliente,
                });
                msgs.push(`${cliente.cedula}: con cita`);
            } else if (esErrorAgendamiento(e)) {
                log(`Reserva ${cliente.cedula}: ${e.message}`);
                await marcarSoloDetalle(e.detalle || e.message, cliente);
                msgs.push(`${cliente.cedula}: Reserva fail`);
            } else {
                log(`Reserva ${cliente.cedula}: ${((e && e.message) || e)}`);
                await marcarSoloDetalle(String((e && e.message) || e || 'Reserva error'), cliente);
                msgs.push(`${cliente.cedula}: Reserva err`);
            }
        }

        if (!listosCreo.length) {
            return { oks: 0, fallos, msgs, algunaReservaOk: false };
        }

        pintar(`Creo×${listosCreo.length} en paralelo…`);

        const creoSettled = await Promise.allSettled(
            listosCreo.map((reservaOk) =>
                (async () => {
                    const cliente = reservaOk.cliente;
                    clienteActual = cliente;
                    try {
                        const cita = await hacerCreo(reservaOk, slot, fechaIso);
                        const fechaSheet =
                            cita.fechaSheet || fechaLimpiaParaSheet(cita.fecha);
                        const fechaHora = [fechaSheet, cita.hora]
                            .filter(Boolean)
                            .join(' ')
                            .trim();
                        // Audit buffer: Creo OK → append before/alongside Sheet write.
                        const bufIdx = appendBufferAgendado({
                            tsLocal: tsLocalBogota(),
                            cedula: cliente.cedula,
                            ciudad: nombreHoja(),
                            cola: nombreCola() || (cola && cola.Nombre) || '',
                            cita: cita.codigoCita,
                            fechaHora,
                            sheetOk: false,
                        });
                        const sheetRes = await marcarAgendado({
                            date: fechaSheet,
                            hour: cita.hora,
                            name: `${cliente.nombre} ${cliente.apellido}`.trim(),
                            email: cliente.email,
                            cliente,
                        });
                        let sheetOkFinal = !!(sheetRes && sheetRes.sheetOk);
                        if (!sheetOkFinal) {
                            log(
                                'AVISO: cita DIAN OK pero Sheet no confirmó true — se reintentará escribir',
                            );
                            try {
                                await actualizarClienteSheetConReintentos({
                                    cedula: cliente.cedula,
                                    date: fechaSheet,
                                    hour: cita.hora,
                                    name: `${cliente.nombre} ${cliente.apellido}`.trim(),
                                    email: cliente.email,
                                    scheduled: true,
                                    detalle:
                                        'Cita DIAN OK ' +
                                        cita.codigoCita +
                                        '; Sheet falló al marcar: ' +
                                        (sheetRes.error || ''),
                                });
                                sheetOkFinal = true;
                            } catch (e2) {
                                log(
                                    'Sheet aún falló tras OK DIAN: ' +
                                        ((e2 && e2.message) || e2),
                                );
                                sheetOkFinal = false;
                            }
                        }
                        actualizarBufferSheetOk(bufIdx, sheetOkFinal);
                        const msg = `Cita ${cita.codigoCita} · ${cita.hora} · ${fechaSheet || ''} · ${cliente.cedula}`;
                        log('OK ' + msg);
                        celebracionExito(msg);
                        return { ok: true, msg };
                    } catch (e) {
                        if (esClienteConCita(e)) {
                            log(`Creo ${cliente.cedula}: con cita — ${e.message}`);
                            await marcarAgendado({
                                date: '',
                                hour: '',
                                detalle: e.message || 'cliente con cita',
                                cliente,
                            });
                            return { ok: false, msg: `${cliente.cedula}: con cita (Creo)` };
                        }
                        if (esErrorAgendamiento(e)) {
                            log(`Creo ${cliente.cedula}: ${e.message}`);
                            await marcarSoloDetalle(e.detalle || e.message, cliente);
                            return { ok: false, msg: `${cliente.cedula}: Creo fail` };
                        }
                        log(`Creo ${cliente.cedula}: ${((e && e.message) || e)}`);
                        await marcarSoloDetalle(
                            String((e && e.message) || e || 'Creo error'),
                            cliente,
                        );
                        return { ok: false, msg: `${cliente.cedula}: Creo err` };
                    }
                })(),
            ),
        );

        let oks = 0;
        for (let i = 0; i < creoSettled.length; i++) {
            const s = creoSettled[i];
            if (s.status === 'fulfilled' && s.value && s.value.ok) {
                oks += 1;
                if (s.value.msg) msgs.push(s.value.msg);
            } else {
                fallos += 1;
                const msg =
                    (s.status === 'fulfilled' && s.value && s.value.msg) ||
                    (s.reason && s.reason.message) ||
                    'Creo err';
                msgs.push(msg);
            }
        }

        return { oks, fallos, msgs, algunaReservaOk: true };
    }

    // ─── Errores de control ──────────────────────────────────────────────────

    function SinCupo(msg) {
        this.name = 'SinCupo';
        this.message = msg || 'sin cupo';
    }
    SinCupo.prototype = Object.create(Error.prototype);

    function ClienteConCita(msg) {
        this.name = 'ClienteConCita';
        this.message = msg || 'cliente con cita';
    }
    ClienteConCita.prototype = Object.create(Error.prototype);

    function ErrorAgendamiento(msg, detalle) {
        this.name = 'ErrorAgendamiento';
        this.message = msg || 'error agendamiento';
        this.detalle = detalle || msg || '';
    }
    ErrorAgendamiento.prototype = Object.create(Error.prototype);

    function FinCola(msg) {
        this.name = 'FinCola';
        this.message = msg || 'cola vacía';
    }
    FinCola.prototype = Object.create(Error.prototype);

    function esSinCupo(e) {
        return e && (e.name === 'SinCupo' || e instanceof SinCupo);
    }
    function esClienteConCita(e) {
        return e && (e.name === 'ClienteConCita' || e instanceof ClienteConCita);
    }
    function esErrorAgendamiento(e) {
        return e && (e.name === 'ErrorAgendamiento' || e instanceof ErrorAgendamiento);
    }
    function esFinCola(e) {
        return e && (e.name === 'FinCola' || e instanceof FinCola);
    }

    // ─── Agendado / alarma ───────────────────────────────────────────────────

    async function marcarAgendado({ date, hour, name, email, detalle, cliente } = {}) {
        const ref = cliente || clienteActual;
        const cedula = ref && ref.cedula;
        if (cedula == null) return { sheetOk: false };
        const dateSheet = date || '';
        const hourSheet = hour || '';
        let prevNombre = '';
        let prevEmail = '';
        let encontrado = false;
        await conLockClientes(() => {
            const clientes = cargarClientes();
            const idx = clientes.findIndex((c) => String(c.cedula) === String(cedula));
            if (idx < 0) return;
            encontrado = true;
            const prev = clientes[idx];
            prevNombre = prev.nombre || '';
            prevEmail = prev.email || '';
            clientes[idx] = {
                ...prev,
                scheduled: true,
                detalle: detalle !== undefined ? detalle : prev.detalle || '',
                cita: {
                    fecha: dateSheet,
                    hora: hourSheet,
                    tramite: textoCiudadPreferida(prev),
                    agendadoEn: new Date().toISOString(),
                },
                name: name || prev.nombre,
                email: email || prev.email,
            };
            guardarClientes(clientes);
        });
        if (!encontrado) return { sheetOk: false };
        if (!(CONFIG.sheet.activo && urlSheet())) return { sheetOk: true };
        try {
            const payload = {
                cedula,
                date: dateSheet,
                hour: hourSheet,
                name: name || prevNombre || '',
                email: email || prevEmail || '',
                scheduled: true,
            };
            if (detalle !== undefined) payload.detalle = detalle;
            await actualizarClienteSheetConReintentos(payload);
            return { sheetOk: true };
        } catch (e) {
            log('Sheet schedule falló tras reintentos: ' + ((e && e.message) || e));
            return { sheetOk: false, error: (e && e.message) || String(e) };
        }
    }

    /** Solo escribe columna detalle (no marca scheduled). */
    async function marcarSoloDetalle(detalle, cliente) {
        const ref = cliente || clienteActual;
        const cedula = ref && ref.cedula;
        if (cedula == null || detalle == null) return;
        await conLockClientes(() => {
            const clientes = cargarClientes();
            const idx = clientes.findIndex((c) => String(c.cedula) === String(cedula));
            if (idx >= 0) {
                clientes[idx] = { ...clientes[idx], detalle: String(detalle) };
                guardarClientes(clientes);
            }
        });
        if (!(CONFIG.sheet.activo && urlSheet())) return;
        try {
            await actualizarClienteSheetConReintentos({ cedula, detalle: String(detalle) });
        } catch (e) {
            log('Sheet detalle falló: ' + ((e && e.message) || e));
        }
    }

    function restaurarTituloPagina(fallback) {
        pararTitulo();
        document.title = fallback || TITULO_PAGINA_ORIGINAL;
    }

    function detener(mensaje, opts = {}) {
        pararWatchdog();
        if (timerReintento) {
            clearTimeout(timerReintento);
            timerReintento = null;
        }
        guardarEstado({ activo: false, ejecutando: false, ultimo: mensaje });
        pintar(mensaje, true);
        refrescarBoton();
        // Stop never leaves "*** CUPOS ***"; restore page title or set Jarvis detenido.
        if (opts.titulo === false || opts.sonido === false) {
            restaurarTituloPagina(opts.tituloTexto || 'Jarvis detenido');
            if (opts.sonido !== false) alarma(mensaje, { ...opts, titulo: false });
            return;
        }
        alarma(mensaje, opts);
    }

    function pararAlarma() {
        pararSonido();
        pararTitulo();
    }

    /** Arpegio Do–Mi–Sol una sola vez (éxito de cita). */
    function tocarSonidoExito() {
        const cfg = CONFIG.sonidoExito || {};
        const notas = cfg.notas || [523.25, 659.25, 783.99];
        const dur = Number(cfg.duracionNota) || 0.16;
        const gap = Number(cfg.gap) || 0.04;
        const vol = Number(cfg.volumen) || 0.22;
        const tipo = cfg.tipo || 'triangle';
        pararSonido();
        let ctx = null;
        try {
            const AC = vistaPagina().AudioContext || vistaPagina().webkitAudioContext;
            ctx = new AC();
            if (ctx.resume) ctx.resume().catch(() => {});
            let t = ctx.currentTime;
            for (let i = 0; i < notas.length; i++) {
                const osc = ctx.createOscillator();
                const gan = ctx.createGain();
                osc.type = tipo;
                osc.frequency.value = notas[i];
                gan.gain.setValueAtTime(0, t);
                gan.gain.linearRampToValueAtTime(vol, t + 0.015);
                gan.gain.setValueAtTime(vol, t + dur * 0.7);
                gan.gain.linearRampToValueAtTime(0, t + dur);
                osc.connect(gan).connect(ctx.destination);
                osc.start(t);
                osc.stop(t + dur + 0.02);
                t += dur + gap;
            }
            const cierreMs = (notas.length * (dur + gap) + 0.4) * 1000;
            const tid = setTimeout(() => {
                if (ctx) ctx.close().catch(() => {});
                pararSonido = () => {};
            }, cierreMs);
            pararSonido = () => {
                clearTimeout(tid);
                if (ctx) ctx.close().catch(() => {});
                pararSonido = () => {};
            };
        } catch (e) {
            log('sin audio éxito: ' + e.message);
        }
    }

    /** Notifica cita agendada: título + sonido victoria (sin loop). */
    function celebracionExito(cuerpo) {
        pararTitulo();
        const original = TITULO_PAGINA_ORIGINAL;
        document.title = '*** CITA OK ***';
        let on = true;
        const idTitulo = setInterval(() => {
            document.title = (on = !on) ? '*** CITA OK ***' : original;
        }, 900);
        pararTitulo = () => {
            clearInterval(idTitulo);
            document.title = original;
            pararTitulo = () => {};
        };
        tocarSonidoExito();
        if (window.Notification && Notification.permission === 'granted') {
            new Notification('Cita agendada', { body: cuerpo });
        }
    }

    /** Alarma urgente (bips en loop). No usar para éxito de cita ni para Detener. */
    function alarma(cuerpo, opts = {}) {
        const conSonido = opts.sonido !== false;
        const conTitulo = opts.titulo !== false;
        const { bipsPorRafaga, segundosEntreRafagas, volumen } = CONFIG.alarma;

        if (conTitulo) {
            pararTitulo();
            const original = TITULO_PAGINA_ORIGINAL;
            const tituloAlarma = opts.tituloTexto || 'Jarvis';
            document.title = '*** ' + tituloAlarma + ' ***';
            let on = true;
            const idTitulo = setInterval(() => {
                document.title = (on = !on) ? '*** ' + tituloAlarma + ' ***' : original;
            }, 800);
            pararTitulo = () => {
                clearInterval(idTitulo);
                document.title = original;
                pararTitulo = () => {};
            };
        }

        if (!conSonido) return;
        pararSonido();
        const temporizadores = [];
        let ctx = null;
        try {
            const AC = vistaPagina().AudioContext || vistaPagina().webkitAudioContext;
            ctx = new AC();
            const intentarResume = () => ctx && ctx.resume && ctx.resume().catch(() => {});
            intentarResume();
            const rafaga = () => {
                if (!ctx || ctx.state === 'closed') return;
                intentarResume();
                let t = ctx.currentTime;
                for (let i = 0; i < bipsPorRafaga; i++) {
                    const osc = ctx.createOscillator();
                    const gan = ctx.createGain();
                    osc.type = 'sine';
                    osc.frequency.value = i % 2 ? 740 : 980;
                    gan.gain.setValueAtTime(0, t);
                    gan.gain.linearRampToValueAtTime(volumen, t + 0.02);
                    gan.gain.setValueAtTime(volumen, t + 0.22);
                    gan.gain.linearRampToValueAtTime(0, t + 0.3);
                    osc.connect(gan).connect(ctx.destination);
                    osc.start(t);
                    osc.stop(t + 0.32);
                    t += 0.4;
                }
            };
            rafaga();
            temporizadores.push(setInterval(rafaga, segundosEntreRafagas * 1000));
        } catch (e) {
            log('sin audio: ' + e.message);
        }
        if (window.Notification && Notification.permission === 'granted') {
            new Notification('Scheduler', { body: cuerpo });
        }
        pararSonido = () => {
            temporizadores.forEach(clearInterval);
            if (ctx) ctx.close().catch(() => {});
            pararSonido = () => {};
        };
    }

    // ─── Página rota (health-check + watchdog) ───────────────────────────────

    function paginaDianLista() {
        const win = vistaPagina();
        const jq = win.jQuery || win.$;
        // El POST solo necesita jQuery.ajax. Sys a menudo falta aunque la página sirva
        // para ValidadorValidar; no bloquear el arranque por Sys.
        return !!(jq && typeof jq.ajax === 'function');
    }

    function sleepMs(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    async function asegurarPaginaLista() {
        const cfg = CONFIG.paginaRota || {};
        if (cfg.healthCheck === false) return true;
        const intentos = Math.max(1, Number(cfg.healthReintentos) || 8);
        const espera = Math.max(200, Number(cfg.healthEsperaMs) || 1000);
        for (let i = 0; i < intentos; i++) {
            if (paginaDianLista()) {
                const win = vistaPagina();
                if (typeof win.Sys === 'undefined') {
                    log('Health-check: jQuery OK (Sys ausente; se sigue igual)');
                }
                return true;
            }
            log('Health-check: jQuery no listo ' + (i + 1) + '/' + intentos);
            if (i < intentos - 1) await sleepMs(espera);
        }
        return false;
    }

    function watchdogMs() {
        return hangTimeoutMs();
    }

    function marcarProgreso(extra = {}) {
        guardarEstado({ ultimoProgresoAt: Date.now(), ...extra });
    }

    function pararWatchdog() {
        if (timerWatchdog) {
            clearInterval(timerWatchdog);
            timerWatchdog = null;
        }
    }

    function iniciarWatchdog() {
        const cfg = CONFIG.paginaRota || {};
        if (cfg.watchdog === false) return;
        pararWatchdog();
        const tick = Math.max(2000, Number(cfg.watchdogTickMs) || 5000);
        timerWatchdog = setInterval(() => {
            const est = leerEstado();
            if (!est.activo) {
                pararWatchdog();
                return;
            }
            const progreso = Number(est.ultimoProgresoAt) || 0;
            if (!progreso) {
                marcarProgreso();
                return;
            }
            const limite = watchdogMs();
            const edad = Date.now() - progreso;
            if (edad < limite) return;
            log(
                'Watchdog: sin progreso ' +
                    Math.round(edad / 1000) +
                    's (límite ' +
                    Math.round(limite / 1000) +
                    's) → recarga',
            );
            pararWatchdog();
            if (timerReintento) {
                clearTimeout(timerReintento);
                timerReintento = null;
            }
            recargarInicio('watchdog sin progreso');
        }, tick);
    }

    // ─── Ciclo POST ──────────────────────────────────────────────────────────

    function recargarInicio(motivo) {
        log('Recarga: ' + motivo);
        pararWatchdog();
        if (timerReintento) {
            clearTimeout(timerReintento);
            timerReintento = null;
        }
        // Mantener activo para retomar tras reload; limpiar ejecutando trabado.
        guardarEstado({
            ejecutando: false,
            proximo: 0,
            ultimoProgresoAt: Date.now(),
        });
        location.href = CONFIG.urlInicio;
    }

    function esperaReintentoMs() {
        return Math.max(500, jarvisPollMs() * 2);
    }

    function programarSiguiente(esperaMs = esperaReintentoMs()) {
        if (timerReintento) clearTimeout(timerReintento);
        marcarProgreso({
            activo: true,
            ejecutando: false,
            proximo: Date.now() + esperaMs,
        });
        iniciarWatchdog();
        timerReintento = setTimeout(() => ejecutarCiclo(), esperaMs);
        pintar(`Siguiente ciclo en ${Math.round(esperaMs / 1000)}s…`);
    }

    async function ejecutarCiclo() {
        const est = leerEstado();
        if (!est.activo) return;
        if (est.ejecutando) return;
        guardarEstado({ ejecutando: true, ciclos: (est.ciclos || 0) + 1 });
        marcarProgreso();
        iniciarWatchdog();
        pararAlarma();
        clienteActual = null;

        try {
            if (!(await asegurarPaginaLista())) {
                recargarInicio('página rota (health-check sin jQuery)');
                return;
            }
            marcarProgreso();

            if (!configValidadorLista()) {
                throw new Error('sin blob Validador (pega en panel)');
            }
            if (!tokenInfo()) throw new Error('falta infoServicioWeb en CONFIG');

            pintar('Sincronizando Sheet…');
            const clientes = await sincronizarClientes();
            const pendientes = clientes.filter((c) => !c.scheduled);
            if (!pendientes.length) {
                detener('No hay clientes pendientes en la Sheet.', { sonido: false });
                return;
            }

            const listos = pendientes.filter(clienteListoParaPost);
            if (!listos.length) {
                throw new SinCupo('ningún pendiente con cédula para POST');
            }

            const nLote = tamañoLote();
            const lote = listos.slice(0, nLote);
            clienteActual = lote[0];
            const maskCel =
                (CONFIG.validador &&
                    CONFIG.validador.mascaraPii &&
                    CONFIG.validador.mascaraPii.celular) ||
                '3000056';
            log(
                `Lote ${lote.length}/${nLote} · cédulas=${lote.map((c) => c.cedula).join(',')} · cel máscara=${maskCel} · PII fija`,
            );

            pintar('Resolviendo cola…');
            // Misma cola (ciudad hoja + selección) para todo el lote.
            const cola = await resolverColaPorTramite(lote[0]);
            log(`Cola IdEspecialidad=${cola.IdEspecialidad} · ${cola.Nombre}`);

            pintar('Jarvis: poll API…');
            const slotsPack = await obtenerSlotsParaCiclo(lote[0], cola);
            const { fechaConsultada, slots } = slotsPack;
            const jarvisTs = slotsPack.ts;
            const slot = slots[0];
            log(
                `Slot ${slot.Contenido || slot.HoraAgenda} → ${slot.IdentificadoresAgendas} (${slots.length} disponibles) · lote=${lote.length}`,
            );

            const resultado = await reservarYCrearLote(
                lote,
                cola,
                fechaConsultada,
                slot,
            );

            // Consumir ts si hubo ≥1 Reserva OK (GUID usado). Si todas fallaron Reserva, reintentar mismo ts.
            if (resultado.algunaReservaOk && jarvisTs != null) {
                const ck = ciudadClaveParaJarvis(lote[0], cola);
                jarvisLastTs[ck] = jarvisTs;
                persistirJarvisTs();
            }

            const resumen =
                `Lote OK ${resultado.oks}/${lote.length}` +
                (resultado.fallos ? ` · fail ${resultado.fallos}` : '');
            log(resumen + (resultado.msgs.length ? ' · ' + resultado.msgs.join(' | ') : ''));

            const quedan = cargarClientes().filter((c) => !c.scheduled && clienteListoParaPost(c));
            if (!leerEstado().activo) {
                pintar(resumen + ' · detenido');
                return;
            }
            if (quedan.length) {
                // Siguiente lote en el próximo ts nuevo (mismo ts ya consumido se salta en poll).
                const espera = (CONFIG.segundosAntesDelSiguienteCliente || 0) * 1000;
                pintar(resumen + ` · quedan ${quedan.length} → poll próximo ts`, true);
                programarSiguiente(
                    Math.max(espera, resultado.algunaReservaOk ? 500 : esperaReintentoMs()),
                );
            } else {
                detener(resumen + ' · cola completa', { sonido: false });
            }
        } catch (e) {
            if (esFinCola(e)) {
                detener(e.message, { sonido: false });
                return;
            }
            if (esClienteConCita(e)) {
                log('Cliente con cita: ' + e.message);
                await marcarAgendado({
                    date: '',
                    hour: '',
                    detalle: e.message || 'cliente con cita',
                });
                programarSiguiente(1000);
                return;
            }
            if (esErrorAgendamiento(e)) {
                log('Error agendamiento (sin marcar true): ' + e.message);
                await marcarSoloDetalle(e.detalle || e.message);
                programarSiguiente(esperaReintentoMs());
                return;
            }
            if (esSinCupo(e)) {
                log('Sin cupo: ' + e.message);
                programarSiguiente(esperaReintentoMs());
                return;
            }
            log('Error ciclo: ' + ((e && e.message) || e));
            programarSiguiente(esperaReintentoMs());
        } finally {
            guardarEstado({ ejecutando: false });
        }
    }

    // ─── Panel ───────────────────────────────────────────────────────────────

    function log(msg) {
        console.log('[scheduler]', msg);
        try {
            const linea = `${new Date().toISOString()} ${msg}`;
            const prev = JSON.parse(localStorage.getItem(CLAVE_LOG) || '[]');
            const arr = Array.isArray(prev) ? prev : [];
            arr.push(linea);
            localStorage.setItem(CLAVE_LOG, JSON.stringify(arr.slice(-80)));
        } catch {
            /* ignore */
        }
    }

    function pintar(texto, exito = false) {
        if (!$estado) return;
        $estado.textContent = texto;
        $estado.style.color = exito ? '#0a0' : '#333';
        log(texto);
    }

    function crearPanel() {
        $panel = document.createElement('div');
        $panel.style.cssText =
            'position:fixed;z-index:999999;right:12px;bottom:12px;background:#fff;border:1px solid #999;' +
            'border-radius:8px;padding:10px 12px;font:12px/1.4 system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.25);max-width:340px';

        const titulo = document.createElement('strong');
        titulo.textContent = 'Super Scheduler · Jarvis';

        $estado = document.createElement('div');
        $estado.style.margin = '6px 0';

        const $jarvisMeta = document.createElement('div');
        $jarvisMeta.style.cssText = 'margin:0 0 6px;color:#555;font-size:11px';
        $jarvisMeta.textContent =
            'API ' + jarvisApiBase() + ' · poll ' + jarvisPollMs() + 'ms';

        const botones = document.createElement('div');
        botones.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap';

        const estiloBtn =
            'cursor:pointer;padding:4px 10px;border:1px solid #666;border-radius:4px;background:#f3f3f3';

        const $blobEstado = document.createElement('div');
        $blobEstado.style.cssText = 'margin:4px 0 0;color:#555;font-size:11px';
        refrescarEstadoBlob = () => {
            $blobEstado.textContent = etiquetaOrigenBlob();
        };

        const bloqueBlob = document.createElement('div');
        bloqueBlob.style.cssText = 'display:none;margin-top:8px;';
        const areaBlob = document.createElement('textarea');
        areaBlob.placeholder = 'Pega Payload ValidadorValidar o configuracion JSON';
        areaBlob.style.cssText =
            'width:100%;min-height:72px;box-sizing:border-box;font:11px/1.3 ui-monospace,monospace;' +
            'border:1px solid #bbb;border-radius:4px;padding:4px;resize:vertical';
        const filaBlob = document.createElement('div');
        filaBlob.style.cssText = 'display:flex;gap:6px;margin-top:4px;flex-wrap:wrap';
        const btnGuardarBlob = document.createElement('button');
        btnGuardarBlob.textContent = 'Guardar blob';
        btnGuardarBlob.style.cssText = estiloBtn;
        btnGuardarBlob.onclick = () => {
            const parsed = parseTextoBlobValidador(areaBlob.value.trim());
            if (!parsed || !persistirConfigValidador(parsed, 'pegado')) {
                pintar('Blob inválido.');
                return;
            }
            areaBlob.value = '';
            bloqueBlob.style.display = 'none';
            pintar('Blob guardado.');
        };
        const btnBorrarBlob = document.createElement('button');
        btnBorrarBlob.textContent = 'Borrar blob';
        btnBorrarBlob.style.cssText = estiloBtn;
        btnBorrarBlob.onclick = () => {
            borrarBlobValidador();
            asegurarBlobFallback();
            pintar('Blob borrado (queda fallback si hay).');
        };
        filaBlob.append(btnGuardarBlob, btnBorrarBlob);
        bloqueBlob.append(areaBlob, filaBlob);

        const boton = document.createElement('button');
        boton.style.cssText = estiloBtn;
        const botonBlob = document.createElement('button');
        botonBlob.textContent = 'Blob…';
        botonBlob.style.cssText = estiloBtn;
        botonBlob.onclick = () => {
            const abierto = bloqueBlob.style.display !== 'none';
            bloqueBlob.style.display = abierto ? 'none' : 'block';
            if (!abierto) {
                const g = cargarBlobValidadorGuardado();
                areaBlob.value = g ? JSON.stringify(g) : '';
            }
        };

        const botonSheet = document.createElement('button');
        botonSheet.textContent = 'Sheet URL';
        botonSheet.style.cssText = estiloBtn;
        botonSheet.onclick = () => {
            const actual = urlSheet();
            const nueva = window.prompt('URL /exec Apps Script:', actual);
            if (nueva === null) return;
            const limpia = nueva.trim();
            if (limpia) localStorage.setItem(CLAVE_SHEET_URL, limpia);
            else localStorage.removeItem(CLAVE_SHEET_URL);
            pintar(limpia ? 'URL Sheet guardada.' : 'URL Sheet borrada.');
        };

        const selectCiudad = document.createElement('select');
        selectCiudad.style.cssText = estiloBtn + ';max-width:140px';
        selectCiudad.appendChild(new Option('Ciudad…', ''));
        for (const ciudad of CONFIG.sheet.ciudades || []) {
            selectCiudad.appendChild(new Option(ciudad, ciudad));
        }
        selectCiudad.value = nombreHoja();
        if (nombreHoja() && selectCiudad.value !== nombreHoja()) {
            selectCiudad.appendChild(new Option(nombreHoja(), nombreHoja()));
            selectCiudad.value = nombreHoja();
        }
        selectCiudad.onchange = () => {
            const v = selectCiudad.value.trim();
            if (v) localStorage.setItem(CLAVE_HOJA, v);
            else localStorage.removeItem(CLAVE_HOJA);
            guardarEstado({ ejecutando: false, proximo: 0 });
            pintar(v ? `Ciudad: ${v}` : 'Ciudad borrada.');
        };

        const selectCola = document.createElement('select');
        selectCola.style.cssText = estiloBtn + ';max-width:90px';
        selectCola.appendChild(new Option('Cola…', ''));
        for (const cola of CONFIG.sheet.colas || ['A', 'B', 'C']) {
            selectCola.appendChild(new Option(`Cola ${cola}`, cola));
        }
        selectCola.value = nombreCola();
        selectCola.onchange = () => {
            const v = selectCola.value.trim();
            if (v) localStorage.setItem(CLAVE_COLA, v);
            else localStorage.removeItem(CLAVE_COLA);
            guardarEstado({ ejecutando: false, proximo: 0 });
            pintar(v ? `Cola ${v}` : 'Cola: toda la hoja');
        };

        const labelLote = document.createElement('label');
        labelLote.style.cssText =
            'display:inline-flex;align-items:center;gap:4px;font-size:11px;color:#333';
        labelLote.textContent = 'Tamaño lote';
        const inputLote = document.createElement('input');
        inputLote.type = 'number';
        inputLote.min = '1';
        inputLote.max = '50';
        inputLote.step = '1';
        inputLote.title = 'Clientes en paralelo por ts (vacío/ inválido → 1)';
        inputLote.style.cssText =
            estiloBtn + ';width:52px;padding:4px 6px;text-align:center';
        inputLote.value = String(tamañoLote());
        const persistirLote = () => {
            const raw = String(inputLote.value || '').trim();
            if (raw === '') {
                localStorage.removeItem(CLAVE_LOTE);
                inputLote.value = '1';
                pintar('Tamaño lote: 1');
                return;
            }
            const n = Number(raw);
            if (!Number.isFinite(n) || n < 1) {
                localStorage.removeItem(CLAVE_LOTE);
                inputLote.value = '1';
                pintar('Tamaño lote inválido → 1');
                return;
            }
            const v = Math.min(50, Math.floor(n));
            localStorage.setItem(CLAVE_LOTE, String(v));
            inputLote.value = String(v);
            pintar(`Tamaño lote: ${v}`);
        };
        inputLote.onchange = persistirLote;
        inputLote.onblur = persistirLote;
        labelLote.appendChild(inputLote);

        const labelWatchdog = document.createElement('label');
        labelWatchdog.style.cssText =
            'display:inline-flex;align-items:center;gap:4px;font-size:11px;color:#333';
        labelWatchdog.textContent = 'Timeout';
        labelWatchdog.title = 'Watchdog hang + Validador POST (3 / 6 / 10 min)';
        const selectWatchdog = document.createElement('select');
        selectWatchdog.style.cssText = estiloBtn + ';max-width:90px';
        selectWatchdog.title = 'Hang + Validador timeout compartido';
        const watchdogLabels = { 180: '3 min', 360: '6 min', 600: '10 min' };
        for (const seg of WATCHDOG_PRESETS_SEG) {
            selectWatchdog.appendChild(new Option(watchdogLabels[seg], String(seg)));
        }
        selectWatchdog.value = String(watchdogSegundos());
        selectWatchdog.onchange = () => {
            const v = persistirWatchdogSegundos(selectWatchdog.value);
            selectWatchdog.value = String(v);
            if (leerEstado().activo) iniciarWatchdog();
            pintar(
                `Timeout: ${watchdogLabels[v] || v + 's'} (watchdog+Validador ${v}s)`,
            );
        };
        labelWatchdog.appendChild(selectWatchdog);

        const botonDescargarBuffer = document.createElement('button');
        botonDescargarBuffer.textContent = 'Descargar JSON';
        botonDescargarBuffer.title = 'Descargar buffer local de agendados (Creo OK)';
        botonDescargarBuffer.style.cssText = estiloBtn;
        botonDescargarBuffer.onclick = () => {
            const n = descargarBufferAgendadosJson();
            pintar(n ? `Buffer: ${n} entrada(s) descargada(s).` : 'Buffer vacío.');
        };

        const botonLimpiarBuffer = document.createElement('button');
        botonLimpiarBuffer.textContent = 'Limpiar buffer';
        botonLimpiarBuffer.title = 'Borrar buffer local jarvisAgendadosBuffer';
        botonLimpiarBuffer.style.cssText = estiloBtn;
        botonLimpiarBuffer.onclick = () => {
            const n = cargarBufferAgendados().length;
            if (!n) {
                pintar('Buffer ya vacío.');
                return;
            }
            if (!window.confirm(`¿Limpiar buffer de agendados (${n})?`)) return;
            limpiarBufferAgendados();
            pintar('Buffer limpio.');
        };

        refrescarBoton = () => {
            boton.textContent = leerEstado().activo ? 'Detener' : 'Iniciar';
        };
        boton.onclick = async () => {
            if (leerEstado().activo) {
                if (timerReintento) {
                    clearTimeout(timerReintento);
                    timerReintento = null;
                }
                pararWatchdog();
                pararAlarma();
                guardarEstado({
                    activo: false,
                    ejecutando: false,
                    proximo: 0,
                });
                restaurarTituloPagina('Jarvis detenido');
                pintar('Jarvis detenido.');
            } else {
                if (window.Notification && Notification.permission === 'default') {
                    await Notification.requestPermission();
                }
                localStorage.removeItem(claveSync());
                // Forzar ejecutando=false: si quedó true de un ciclo a medias,
                // ejecutarCiclo hacía return silencioso tras «Iniciando…».
                marcarProgreso({
                    activo: true,
                    ejecutando: false,
                    ciclos: 0,
                    proximo: 0,
                });
                iniciarWatchdog();
                pintar('Iniciando Jarvis… lote=' + tamañoLote());
                ejecutarCiclo();
            }
            refrescarBoton();
        };

        refrescarBoton();
        botones.append(
            boton,
            botonSheet,
            botonBlob,
            selectCiudad,
            selectCola,
            labelLote,
            labelWatchdog,
            botonDescargarBuffer,
            botonLimpiarBuffer,
        );
        $panel.append(titulo, $estado, $jarvisMeta, $blobEstado, botones, bloqueBlob);
        document.body.appendChild($panel);
        configValidadorLista();
        refrescarEstadoBlob();
    }

    // ─── Arranque ────────────────────────────────────────────────────────────

    instalarHookValidador();
    sincronizarTimeoutsCompartidos();
    crearPanel();
    log(
        `jarvis 2.1.5 · lote=${tamañoLote()} · hang+Validador=${watchdogSegundos()}s (${hangTimeoutMs()}ms) · buffer=${cargarBufferAgendados().length} · API ${jarvisApiBase()} · poll ${jarvisPollMs()}ms · fecha ref ${FECHA_ISO_HORAS_CACHE}`,
    );

    const estado = leerEstado();
    if (!estado.activo) {
        pintar('Inactivo. Pulsa Iniciar (Jarvis: API→Reserva×N→Creo×N).');
    } else {
        // Tras hang/página rota: no retomar con ejecutando trabado.
        marcarProgreso({ ejecutando: false });
        iniciarWatchdog();
        if (!estado.proximo || Date.now() >= estado.proximo) {
            ejecutarCiclo();
        } else {
            programarSiguiente(Math.max(0, estado.proximo - Date.now()));
        }
    }
})();

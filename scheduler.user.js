// ==UserScript==
// @name         Super Scheduler (sandbox)
// @namespace    super-scheduler
// @version      2.0.21-sandbox
// @description  [SANDBOX] Agendamiento DIAN ValidadorValidar (un POST Horas al siguiente día hábil cacheado; Reserva/Creo). Correo inválido marca scheduled. Máscara PII fija. Timeout compartido watchdog+Validador 3/6/10 min (default 6). Health-check. WAF Azure captcha via GM_cookie + cooldown 60s (máx 5) + Limpiar cookies.
// @match        https://agendamiento.dian.gov.co/*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_cookie
// @grant        GM.cookie
// @grant        unsafeWindow
// @connect      script.google.com
// @connect      script.googleusercontent.com
// @connect      agendamiento.dian.gov.co
// @downloadURL  https://github.com/fernandoavila44/super-scheduler/raw/sandbox/scheduler.user.js
// @updateURL    https://github.com/fernandoavila44/super-scheduler/raw/sandbox/scheduler.user.js
// ==/UserScript==
//
// sandbox = POST (nueva vía). master = oficial con clics (no tocar desde aquí).
//

(function () {
    'use strict';

    const CLIENTES_INICIALES = [];

    const CONFIG = {
        urlInicio: 'https://agendamiento.dian.gov.co',

        reintento: {
            softMaxSeguidos: 20,
            // 0 = sin tope (no recargar por soft consecutivos)
            softMaxOpciones: [0, 10, 20, 30, 50, 100],
        },

        // Página DIAN rota (JS=HTML / jQuery caído, Detener sin ciclo):
        // 1) health-check antes del POST (solo jQuery.ajax; Sys NO es obligatorio)
        // 2) watchdog si activo sin progreso → recarga
        paginaRota: {
            healthCheck: true,
            healthReintentos: 8,
            healthEsperaMs: 1000,
            watchdog: true,
            // 360s default: Creo/Reserva en página lenta puede superar 3 min.
            // Panel dropdown 3/6/10 min (GM ssSandboxWatchdogSeg) override.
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
            // Misma fuente que watchdog hang: ssSandboxWatchdogSeg → watchdogSegundos().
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
            colas: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'],
            timeoutMs: 30000,
            reintentosSchedule: 3,
            refrescoSegundos: 60,
            edadMaximaCacheSegundos: 300,
            // 30 min: evita que un sync borre un true local si la Sheet falló al escribir.
            proteccionAgendadoMs: 30 * 60 * 1000,
        },

        intervaloSegundos: 30,
        intervalosSegundos: [5, 10, 15, 30, 45, 60],
        segundosAntesDelSiguienteCliente: 0,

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
    const CLAVE_INTERVALO = 'ssIntervaloSegundos';
    const CLAVE_SOFT_MAX = 'ssSoftMaxSeguidos';
    const CLAVE_VALIDADOR_BLOB = 'ssValidadorBlob';
    const CLAVE_LOG = 'ssMonitorLog';
    /** Watchdog hang + Validador timeout (segundos): GM_setValue preferido + localStorage fallback. */
    const CLAVE_WATCHDOG_SEG = 'ssSandboxWatchdogSeg';
    const WATCHDOG_PRESETS_SEG = [180, 360, 600];
    /** Azure Front Door / WAF captcha cookie (JWT-like, HttpOnly). Persistida en localStorage. */
    const WAF_COOKIE_NAME = 'afd_azwaf_captcha';
    /** Alias por si DevTools/Azure usa camel distinto. */
    const WAF_COOKIE_NAMES = ['afd_azwaf_captcha', 'afd_azwafCaptcha'];
    const CLAVE_WAF_CAPTCHA = 'ssAfdAzwafCaptcha';
    const WAF_403_UMBRAL = 5;
    const WAF_COOKIE_URL = 'https://agendamiento.dian.gov.co/';
    const WAF_SET_REINTENTOS = 4;
    const WAF_SET_BACKOFF_MS = 450;
    /** Tras ≥5×403: pausa 60s («en cooldown»), reinject + auto-start. Máx 5 seguidos sin OK. */
    const WAF_COOLDOWN_MS = 60000;
    const WAF_COOLDOWN_MAX = 5;
    const WAF_GM_HINT =
        'TM: Config Mode=Advanced → Security → Allow scripts to access cookies = All; concede @grant GM_cookie / GM.cookie.';

    let softSeguidos = 0;
    let waf403Seguidos = 0;
    /** Cooldowns WAF seguidos sin Validador OK (se resetea en éxito). */
    let wafCooldownsSeguidos = 0;
    let timerReintento = null;
    let timerWatchdog = null;
    let timerWafCooldown = null;
    let timerWafCooldownTick = null;
    let clienteActual = null;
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

    function intervaloSegundos() {
        const permitidos = CONFIG.intervalosSegundos || [5, 10, 15, 30, 45, 60];
        const guardado = Number(localStorage.getItem(CLAVE_INTERVALO));
        if (permitidos.includes(guardado)) return guardado;
        const def = Number(CONFIG.intervaloSegundos) || 30;
        return permitidos.includes(def) ? def : permitidos[0];
    }
    const intervaloMs = () => intervaloSegundos() * 1000;

    function softMaxSeguidos() {
        const rein = CONFIG.reintento || {};
        const permitidos = rein.softMaxOpciones || [0, 10, 20, 30, 50, 100];
        const raw = localStorage.getItem(CLAVE_SOFT_MAX);
        if (raw === null || raw === '') {
            const def = Number(rein.softMaxSeguidos) || 20;
            return permitidos.includes(def) ? def : 20;
        }
        const guardado = Number(raw);
        if (permitidos.includes(guardado)) return guardado;
        const def = Number(rein.softMaxSeguidos) || 20;
        return permitidos.includes(def) ? def : 20;
    }

    function watchdogDefaultSegundos() {
        const cfg = CONFIG.paginaRota || {};
        const n = Number(cfg.watchdogMinSegundos);
        return Number.isFinite(n) && n >= 30 ? Math.floor(n) : 360;
    }

    /** Hang + Validador: GM (preferido) → localStorage → CONFIG default (360). Solo presets 180/360/600. */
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

    /** Hang watchdog + Validador POST: misma duración (ssSandboxWatchdogSeg). */
    function hangTimeoutMs() {
        return Math.max(30, watchdogSegundos()) * 1000;
    }

    function sincronizarTimeoutsCompartidos() {
        const ms = hangTimeoutMs();
        if (CONFIG.validador) CONFIG.validador.timeoutMs = ms;
        return ms;
    }

    // ─── WAF Azure captcha (afd_azwaf_captcha, HttpOnly → GM_cookie) ──────────

    /** Exp (unix s) del payload JWT si el valor es JWT-like; si no, null. */
    function parseJwtExp(token) {
        try {
            const parts = String(token || '').split('.');
            if (parts.length < 2) return null;
            let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
            while (b64.length % 4) b64 += '=';
            const json = JSON.parse(atob(b64));
            const exp = Number(json && json.exp);
            return Number.isFinite(exp) && exp > 0 ? Math.floor(exp) : null;
        } catch (_) {
            return null;
        }
    }

    function gmCookieDisponible() {
        try {
            if (typeof GM !== 'undefined' && GM.cookie && typeof GM.cookie.list === 'function') {
                return true;
            }
        } catch (_) {
            /* ignore */
        }
        try {
            if (typeof GM_cookie !== 'undefined') {
                if (typeof GM_cookie.list === 'function') return true;
                if (typeof GM_cookie === 'function') return true;
            }
        } catch (_) {
            /* ignore */
        }
        return false;
    }

    function errorGmCookieAusente() {
        return new Error(
            'GM_cookie/GM.cookie no disponible — no se puede leer cookie HttpOnly afd_azwaf_captcha. ' +
                WAF_GM_HINT +
                ' (document.cookie no sirve: la cookie es HttpOnly).',
        );
    }

    /** Lista cookie WAF vía Tampermonkey (ve HttpOnly). */
    function listarWafCookieGm() {
        if (!gmCookieDisponible()) {
            return Promise.reject(errorGmCookieAusente());
        }
        const details = { url: WAF_COOKIE_URL, name: WAF_COOKIE_NAME };
        return new Promise((resolve, reject) => {
            try {
                if (typeof GM !== 'undefined' && GM.cookie && typeof GM.cookie.list === 'function') {
                    Promise.resolve(GM.cookie.list(details)).then(
                        (cookies) => resolve(Array.isArray(cookies) ? cookies : []),
                        (err) => reject(err instanceof Error ? err : new Error(String(err))),
                    );
                    return;
                }
                if (typeof GM_cookie !== 'undefined' && typeof GM_cookie.list === 'function') {
                    GM_cookie.list(details, (cookies, error) => {
                        if (error) reject(new Error(String(error)));
                        else resolve(Array.isArray(cookies) ? cookies : []);
                    });
                    return;
                }
                if (typeof GM_cookie === 'function') {
                    GM_cookie('list', details, (cookies, error) => {
                        if (error) reject(new Error(String(error)));
                        else resolve(Array.isArray(cookies) ? cookies : []);
                    });
                    return;
                }
                reject(errorGmCookieAusente());
            } catch (e) {
                reject(e instanceof Error ? e : new Error(String(e)));
            }
        });
    }

    async function leerWafCookieGm() {
        const cookies = await listarWafCookieGm();
        if (!cookies.length) return '';
        // Preferir la de mayor expirationDate si hay varias.
        let best = cookies[0];
        for (let i = 1; i < cookies.length; i++) {
            const a = Number(best.expirationDate) || 0;
            const b = Number(cookies[i].expirationDate) || 0;
            if (b > a) best = cookies[i];
        }
        return best && best.value != null ? String(best.value) : '';
    }

    function wafCookieUrlLocator() {
        return typeof location !== 'undefined' && location.href ? location.href : WAF_COOKIE_URL;
    }

    /** Solo name+value (como inject manual); url = locator del host. Sin httpOnly/secure/sameSite/domain/exp. */
    function setWafCookieGm(valor) {
        if (!gmCookieDisponible()) {
            return Promise.reject(errorGmCookieAusente());
        }
        const v = String(valor || '').trim();
        if (!v) return Promise.reject(new Error('WAF: valor vacío al set'));
        const details = {
            // Locator para que TM sepa el host; no forzamos flags de cookie.
            url: wafCookieUrlLocator(),
            name: WAF_COOKIE_NAME,
            value: v,
        };
        return new Promise((resolve, reject) => {
            try {
                if (typeof GM !== 'undefined' && GM.cookie && typeof GM.cookie.set === 'function') {
                    Promise.resolve(GM.cookie.set(details)).then(
                        () => resolve(true),
                        (err) => reject(err instanceof Error ? err : new Error(String(err))),
                    );
                    return;
                }
                if (typeof GM_cookie !== 'undefined' && typeof GM_cookie.set === 'function') {
                    GM_cookie.set(details, (error) => {
                        if (error) reject(new Error(String(error)));
                        else resolve(true);
                    });
                    return;
                }
                if (typeof GM_cookie === 'function') {
                    GM_cookie('set', details, (error) => {
                        if (error) reject(new Error(String(error)));
                        else resolve(true);
                    });
                    return;
                }
                reject(errorGmCookieAusente());
            } catch (e) {
                reject(e instanceof Error ? e : new Error(String(e)));
            }
        });
    }

    /** GM_cookie.delete: solo name + url (locator). */
    function deleteWafCookieGm(nombre) {
        if (!gmCookieDisponible()) {
            return Promise.reject(errorGmCookieAusente());
        }
        const details = {
            url: wafCookieUrlLocator(),
            name: String(nombre || WAF_COOKIE_NAME),
        };
        return new Promise((resolve, reject) => {
            try {
                if (typeof GM !== 'undefined' && GM.cookie && typeof GM.cookie.delete === 'function') {
                    Promise.resolve(GM.cookie.delete(details)).then(
                        () => resolve(true),
                        (err) => reject(err instanceof Error ? err : new Error(String(err))),
                    );
                    return;
                }
                if (typeof GM_cookie !== 'undefined' && typeof GM_cookie.delete === 'function') {
                    GM_cookie.delete(details, (error) => {
                        if (error) reject(new Error(String(error)));
                        else resolve(true);
                    });
                    return;
                }
                if (typeof GM_cookie === 'function') {
                    GM_cookie('delete', details, (error) => {
                        if (error) reject(new Error(String(error)));
                        else resolve(true);
                    });
                    return;
                }
                reject(errorGmCookieAusente());
            } catch (e) {
                reject(e instanceof Error ? e : new Error(String(e)));
            }
        });
    }

    /**
     * Borra LS ssAfdAzwafCaptcha + cookies WAF vía GM_cookie.delete.
     * Deja el scheduler sin cookie (hay que resolver captcha de nuevo).
     * @returns {Promise<{ ok: boolean, mensaje: string }>}
     */
    async function limpiarWafCaptchaCompleto() {
        cancelarWafCooldown();
        resetWaf403Tracking();
        resetWafCooldownCounter();
        if (timerReintento) {
            clearTimeout(timerReintento);
            timerReintento = null;
        }
        pararWatchdog();
        guardarEstado({
            activo: false,
            ejecutando: false,
            reintentoSoft: false,
            proximo: 0,
            ultimo: 'WAF cookies limpiadas',
        });
        refrescarBoton();

        let lsOk = false;
        try {
            localStorage.removeItem(CLAVE_WAF_CAPTCHA);
            lsOk = localStorage.getItem(CLAVE_WAF_CAPTCHA) == null;
            log('WAF: localStorage ' + CLAVE_WAF_CAPTCHA + (lsOk ? ' borrado' : ' aún presente'));
        } catch (e) {
            log('WAF ERROR borrando localStorage: ' + ((e && e.message) || e));
        }

        const erroresCookie = [];
        if (!gmCookieDisponible()) {
            const msg =
                'localStorage ' +
                (lsOk ? 'OK' : 'falló') +
                '; GM_cookie no disponible — no se pudo borrar cookie HttpOnly. ' +
                WAF_GM_HINT;
            log('WAF ERROR Limpiar cookies: ' + msg);
            return { ok: false, mensaje: msg };
        }

        for (const nombre of WAF_COOKIE_NAMES) {
            try {
                await deleteWafCookieGm(nombre);
                log('WAF: GM_cookie.delete OK → ' + nombre);
            } catch (e) {
                const err = (e && e.message) || String(e);
                erroresCookie.push(nombre + ': ' + err);
                log('WAF ERROR GM_cookie.delete (' + nombre + '): ' + err);
            }
        }

        // Verificar que ya no se vea la cookie principal.
        let aunHay = '';
        try {
            aunHay = await leerWafCookieGm();
        } catch (_) {
            aunHay = '';
        }

        if (!lsOk) {
            return {
                ok: false,
                mensaje: 'No se pudo borrar localStorage ' + CLAVE_WAF_CAPTCHA,
            };
        }
        if (erroresCookie.length) {
            return {
                ok: false,
                mensaje:
                    'localStorage OK; cookie delete falló: ' +
                    erroresCookie.join(' · ') +
                    (aunHay ? ' (cookie aún visible)' : ''),
            };
        }
        if (aunHay) {
            return {
                ok: false,
                mensaje:
                    'localStorage OK; GM_cookie.delete sin error pero afd_azwaf_captcha sigue visible',
            };
        }
        return {
            ok: true,
            mensaje:
                'Cookies WAF limpiadas. Resuelve el captcha Azure de nuevo antes de Iniciar.',
        };
    }

    function cargarWafCaptchaGuardado() {
        try {
            const raw = localStorage.getItem(CLAVE_WAF_CAPTCHA);
            if (!raw) return null;
            const o = JSON.parse(raw);
            if (!o || !o.value) return null;
            return {
                value: String(o.value),
                savedAt: Number(o.savedAt) || 0,
                exp: o.exp != null ? Number(o.exp) : null,
            };
        } catch (_) {
            return null;
        }
    }

    function persistirWafCaptcha(valor, meta = {}) {
        const v = String(valor || '').trim();
        if (!v) return null;
        const exp =
            meta.exp != null && Number.isFinite(Number(meta.exp))
                ? Math.floor(Number(meta.exp))
                : parseJwtExp(v);
        const entry = {
            value: v,
            savedAt: Number(meta.savedAt) || Date.now(),
            exp: exp || null,
        };
        try {
            localStorage.setItem(CLAVE_WAF_CAPTCHA, JSON.stringify(entry));
        } catch (_) {
            /* ignore */
        }
        return entry;
    }

    /** Soft: UI DIAN ya cargó (captcha probablemente resuelto); no sustituye GM_cookie. */
    function dianUiListaTrasCaptcha() {
        try {
            const win = vistaPagina();
            const jq = win.jQuery || win.$;
            if (!jq || typeof jq.ajax !== 'function') return false;
            const txt = String((document.body && document.body.innerText) || '').slice(0, 4000);
            if (
                /completar\s+el\s+captcha|azure\s+front\s+door|human\s+verification|afd_azwaf/i.test(
                    txt,
                )
            ) {
                return false;
            }
            if (document.querySelector('#form1, form[action*="Player"], #MainContent')) {
                return true;
            }
            if (typeof win.Sys !== 'undefined') return true;
            return !!document.querySelector('form') && /agendamiento\.dian\.gov\.co/i.test(location.hostname);
        } catch (_) {
            return false;
        }
    }

    /**
     * Cookie viva (GM_cookie) vs localStorage: gana la más nueva (exp JWT).
     * Si list vacío pero hay LS → auto-reinject (sin reload).
     * @returns {Promise<object|null>}
     */
    async function sincronizarWafCaptchaDesdePagina() {
        let cookieVal = '';
        try {
            cookieVal = await leerWafCookieGm();
        } catch (e) {
            log('WAF ERROR sync: ' + ((e && e.message) || e));
            throw e;
        }
        if (!cookieVal) {
            const guardadoAusente = cargarWafCaptchaGuardado();
            if (guardadoAusente && guardadoAusente.value) {
                log('WAF: cookie ausente pero hay ' + CLAVE_WAF_CAPTCHA + ' → auto-reinject (sin reload)');
                const ok = await inyectarWafCookie(guardadoAusente.value);
                if (ok) {
                    try {
                        cookieVal = await leerWafCookieGm();
                    } catch (_) {
                        cookieVal = guardadoAusente.value;
                    }
                    if (!cookieVal) cookieVal = guardadoAusente.value;
                } else {
                    return guardadoAusente;
                }
            } else {
                return null;
            }
        }
        if (!cookieVal) return cargarWafCaptchaGuardado();
        const guardado = cargarWafCaptchaGuardado();
        const cookieExp = parseJwtExp(cookieVal);
        if (!guardado || !guardado.value) {
            log('WAF: GM_cookie → localStorage ' + CLAVE_WAF_CAPTCHA);
            return persistirWafCaptcha(cookieVal, { exp: cookieExp, savedAt: Date.now() });
        }
        if (guardado.value === cookieVal) {
            return persistirWafCaptcha(cookieVal, {
                exp: cookieExp || guardado.exp,
                savedAt: Date.now(),
            });
        }
        const gExp = Number(guardado.exp) || 0;
        const cExp = Number(cookieExp) || 0;
        if (cExp && gExp && cExp < gExp) {
            log('WAF: cookie GM más vieja que localStorage (exp) — se conserva storage');
            return guardado;
        }
        log('WAF: sincronizo afd_azwaf_captcha → localStorage (GM_cookie)');
        return persistirWafCaptcha(cookieVal, { exp: cookieExp, savedAt: Date.now() });
    }

    /**
     * Reinyecta HttpOnly vía GM_cookie.set con reintentos + backoff (unknown error, etc.).
     * No usa document.cookie.
     */
    async function inyectarWafCookie(valor) {
        const v = String(valor || '').trim();
        if (!v) return false;
        let ultimoErr = '';
        for (let i = 1; i <= WAF_SET_REINTENTOS; i++) {
            try {
                await setWafCookieGm(v);
                let ahora = '';
                try {
                    ahora = await leerWafCookieGm();
                } catch (_) {
                    ahora = '';
                }
                if (ahora === v || (ahora && ahora.length > 20)) {
                    log(
                        'WAF: cookie afd_azwaf_captcha reinyectada vía GM_cookie.set (solo name+value, intento ' +
                            i +
                            '/' +
                            WAF_SET_REINTENTOS +
                            ')',
                    );
                    return true;
                }
                log(
                    'WAF: set sin error pero list vacío (intento ' +
                        i +
                        '/' +
                        WAF_SET_REINTENTOS +
                        ') — reintento',
                );
            } catch (e) {
                ultimoErr = (e && e.message) || String(e);
                log(
                    'WAF ERROR al set GM_cookie (intento ' +
                        i +
                        '/' +
                        WAF_SET_REINTENTOS +
                        '): ' +
                        ultimoErr,
                );
            }
            if (i < WAF_SET_REINTENTOS) {
                await sleepMs(WAF_SET_BACKOFF_MS * i);
            }
        }
        if (ultimoErr) {
            log('WAF: reinject agotó reintentos (' + ultimoErr + ') — queda valor en localStorage');
        }
        return false;
    }

    /**
     * Asegura cookie WAF vía GM_cookie; si falta, reinyecta desde LS (auto, sin reload).
     * @returns {Promise<{ ok: boolean, source: string, error?: string }>}
     */
    async function asegurarWafCaptcha() {
        if (!gmCookieDisponible()) {
            const err = errorGmCookieAusente();
            log('WAF ERROR: ' + err.message);
            return { ok: false, source: 'ninguno', error: err.message };
        }
        try {
            await sincronizarWafCaptchaDesdePagina();
        } catch (e) {
            // Si list falló pero hay LS, aún intentamos set.
            const guardado = cargarWafCaptchaGuardado();
            if (guardado && guardado.value) {
                log('WAF: sync falló; intento reinject desde localStorage…');
                if (await inyectarWafCookie(guardado.value)) {
                    return { ok: true, source: 'localStorage' };
                }
            }
            return { ok: false, source: 'ninguno', error: (e && e.message) || String(e) };
        }
        let cookieVal = '';
        try {
            cookieVal = await leerWafCookieGm();
        } catch (e) {
            const guardado = cargarWafCaptchaGuardado();
            if (guardado && guardado.value && (await inyectarWafCookie(guardado.value))) {
                return { ok: true, source: 'localStorage' };
            }
            return { ok: false, source: 'ninguno', error: (e && e.message) || String(e) };
        }
        if (cookieVal) {
            return { ok: true, source: 'cookie' };
        }
        const guardado = cargarWafCaptchaGuardado();
        if (guardado && guardado.value) {
            if (await inyectarWafCookie(guardado.value)) {
                return { ok: true, source: 'localStorage' };
            }
            return {
                ok: false,
                source: 'ninguno',
                error: 'tenía localStorage pero GM_cookie.set falló tras reintentos',
            };
        }
        return { ok: false, source: 'ninguno' };
    }

    /**
     * Tras captcha / carga: poll GM_cookie hasta hallar cookie o timeout.
     * @returns {Promise<{ ok: boolean, source: string, error?: string }>}
     */
    async function esperarYAsegurarWafCaptcha(opts = {}) {
        const maxMs = Math.max(2000, Number(opts.maxMs) || 20000);
        const tickMs = Math.max(400, Number(opts.tickMs) || 1000);
        const t0 = Date.now();
        let ultimo = { ok: false, source: 'ninguno' };
        let avisadoGm = false;
        let avisadoUi = false;

        while (Date.now() - t0 < maxMs) {
            ultimo = await asegurarWafCaptcha();
            if (ultimo.ok) return ultimo;
            if (ultimo.error && /GM_cookie|GM\.cookie no disponible/i.test(ultimo.error)) {
                if (!avisadoGm) {
                    avisadoGm = true;
                    log('WAF ERROR: ' + ultimo.error);
                }
                // Sin API no tiene sentido seguir poll-eando.
                return ultimo;
            }
            if (dianUiListaTrasCaptcha() && !avisadoUi) {
                avisadoUi = true;
                log(
                    'WAF: UI DIAN parece lista (soft) pero GM_cookie aún no ve afd_azwaf_captcha — sigo poll… ' +
                        WAF_GM_HINT,
                );
                pintar('WAF: UI lista; esperando cookie HttpOnly (GM_cookie)…');
            }
            await sleepMs(tickMs);
        }
        if (dianUiListaTrasCaptcha() && !ultimo.ok) {
            log(
                'WAF: timeout poll — UI lista pero sin cookie vía GM_cookie. ' + WAF_GM_HINT,
            );
        }
        return ultimo;
    }

    function resetWaf403Tracking() {
        waf403Seguidos = 0;
    }

    function resetWafCooldownCounter() {
        wafCooldownsSeguidos = 0;
    }

    function cancelarWafCooldown() {
        if (timerWafCooldown) {
            clearTimeout(timerWafCooldown);
            timerWafCooldown = null;
        }
        if (timerWafCooldownTick) {
            clearInterval(timerWafCooldownTick);
            timerWafCooldownTick = null;
        }
    }

    function mensajeWafCaptchaNecesaria(extra) {
        const base =
            'WAF captcha necesaria: resuelve el captcha Azure en la página DIAN (recarga si hace falta). ' +
            'Sin cookie afd_azwaf_captcha (HttpOnly vía GM_cookie) el scheduler no arranca.';
        return extra ? base + ' ' + extra : base;
    }

    function pausarPorWafCaptcha(extra) {
        cancelarWafCooldown();
        resetWaf403Tracking();
        const msg =
            extra && /cooldown agotado/i.test(String(extra))
                ? String(extra)
                : mensajeWafCaptchaNecesaria(extra);
        // Sin sonido en ruta WAF (Fernando).
        detener(msg, { sonido: false, titulo: false });
        const err = new Error(msg);
        err.name = 'WafBloqueo';
        throw err;
    }

    function esWafBloqueo(e) {
        return (
            e &&
            (e.name === 'WafBloqueo' ||
                e.name === 'WafCooldown' ||
                /WAF captcha necesaria/i.test(String(e.message || '')) ||
                /cooldown agotado/i.test(String(e.message || '')))
        );
    }

    function esErrorHttp403(e) {
        const msg = String((e && e.message) || e || '');
        return /\bHTTP\s*403\b/i.test(msg) || (/\b403\b/.test(msg) && /Validador/i.test(msg));
    }

    /**
     * ≥5×403 → cooldown 60s (máx 5 seguidos sin OK). Sin reload / sin sonido.
     * @returns {'seguir'|'cooldown'|'agotado'}
     */
    function alRecibir403Dian() {
        waf403Seguidos += 1;
        log('WAF/DIAN 403 consecutivos: ' + waf403Seguidos + '/' + WAF_403_UMBRAL);
        if (waf403Seguidos < WAF_403_UMBRAL) return 'seguir';
        if (wafCooldownsSeguidos >= WAF_COOLDOWN_MAX) {
            log(
                'WAF: cooldowns agotados (' +
                    wafCooldownsSeguidos +
                    '/' +
                    WAF_COOLDOWN_MAX +
                    ') sin Validador OK',
            );
            return 'agotado';
        }
        return 'cooldown';
    }

    /**
     * Para el loop, muestra «en cooldown» con countdown, espera 60s,
     * reinject desde LS y auto-arranca (sin click).
     */
    async function iniciarWafCooldown(motivo) {
        cancelarWafCooldown();
        if (timerReintento) {
            clearTimeout(timerReintento);
            timerReintento = null;
        }
        pararWatchdog();

        wafCooldownsSeguidos += 1;
        const n = wafCooldownsSeguidos;
        waf403Seguidos = 0;

        marcarProgreso({
            activo: true,
            ejecutando: false,
            reintentoSoft: false,
            proximo: Date.now() + WAF_COOLDOWN_MS,
            ultimo: 'WAF en cooldown ' + n + '/' + WAF_COOLDOWN_MAX,
        });
        refrescarBoton();

        const fin = Date.now() + WAF_COOLDOWN_MS;
        const pintarCd = () => {
            const left = Math.max(0, Math.ceil((fin - Date.now()) / 1000));
            pintar('en cooldown (' + left + 's) · ' + n + '/' + WAF_COOLDOWN_MAX);
        };
        pintarCd();
        log('WAF: en cooldown ' + n + '/' + WAF_COOLDOWN_MAX + ' — ' + motivo + ' (sin sonido/reload)');
        timerWafCooldownTick = setInterval(pintarCd, 1000);

        await new Promise((resolve) => {
            timerWafCooldown = setTimeout(resolve, WAF_COOLDOWN_MS);
        });
        cancelarWafCooldown();

        if (!leerEstado().activo) {
            log('WAF: cooldown cancelado (Detener)');
            return;
        }

        const guardado = cargarWafCaptchaGuardado();
        if (!guardado || !guardado.value) {
            try {
                pausarPorWafCaptcha(
                    'Cooldown acabó sin ' + CLAVE_WAF_CAPTCHA + ' — resuelve captcha o Iniciar',
                );
            } catch (_) {
                /* WafBloqueo */
            }
            return;
        }

        pintar('WAF: reinject tras cooldown…');
        const ok = await inyectarWafCookie(guardado.value);
        if (!leerEstado().activo) return;
        if (!ok) {
            detener('cooldown: reinject falló — resuelve captcha o Iniciar', {
                sonido: false,
                titulo: false,
            });
            return;
        }

        marcarProgreso({
            activo: true,
            ejecutando: false,
            reintentoSoft: false,
            proximo: 0,
        });
        refrescarBoton();
        iniciarWatchdog();
        pintar('WAF: fin cooldown — reanudando POST…');
        ejecutarCiclo();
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

        // Misma fuente que watchdog hang (dropdown / ssSandboxWatchdogSeg).
        const timeoutMs = hangTimeoutMs();
        const unaVez = () =>
            new Promise((resolve, reject) => {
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

        const trasExito = async (parsed) => {
            resetWaf403Tracking();
            // Validador OK (no-403) → reinicia tope de cooldowns WAF.
            resetWafCooldownCounter();
            try {
                await sincronizarWafCaptchaDesdePagina();
            } catch (_) {
                /* sync best-effort tras OK */
            }
            return parsed;
        };

        try {
            return await trasExito(await unaVez());
        } catch (e) {
            if (esWafBloqueo(e)) throw e;
            if (!esErrorHttp403(e)) {
                // Otro error rompe la racha de 403 consecutivos.
                waf403Seguidos = 0;
                throw e;
            }
            const accion = alRecibir403Dian();
            if (accion === 'cooldown') {
                const err = new Error('WAF cooldown');
                err.name = 'WafCooldown';
                throw err;
            }
            if (accion === 'agotado') {
                pausarPorWafCaptcha('cooldown agotado — resuelve captcha o Iniciar');
            }
            throw e;
        }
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

    const TEXTO_CORREO_INVALIDO = 'El campo CorreoElectronico de cliente es inválido';

    function esMensajeCorreoInvalido(msg) {
        const n = normalizarTextoMatch(msg);
        if (!n) return false;
        return n.includes(normalizarTextoMatch(TEXTO_CORREO_INVALIDO));
    }

    function textoRespuestaValidador(r) {
        if (r == null) return '';
        if (typeof r === 'string') return r;
        const partes = [
            mensajeErrorValidador(r),
            r.ErrorString,
            r.MensajeAdicional,
            r.DetalleAdicional,
        ];
        try {
            partes.push(JSON.stringify(r));
        } catch (_) {
            partes.push(String(r));
        }
        return partes.filter(Boolean).join(' ');
    }

    function respuestaTieneCorreoInvalido(r) {
        return esMensajeCorreoInvalido(textoRespuestaValidador(r));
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

    async function postHorasParaFecha(cola, tipoCliente, fechaElegida) {
        const cfg = CONFIG.validador || {};
        const recurso = cfg.recurso || 'CitasDIAN';
        const tipoVirt = String(cfg.tipoEspecialidadVirtual || '2');
        const tipo = String(tipoCliente || '1');
        const citaHoras = plantillaCita(tipo, tipoVirt);
        citaHoras.Cola = {
            IdEspecialidad: Number(cola.IdEspecialidad),
            Nombre: cola.Nombre || null,
        };
        citaHoras.Fecha = fechaElegida;

        const rHoras = await postValidadorValidar({
            Fuente: 'Validador',
            Encontrado: false,
            DetalleAdicional: 'manejadorEncontroHoras',
            ObjetosEncontrados: [JSON.stringify(citaHoras)],
            Recurso: recurso,
        });
        if (!rHoras.Encontrado) {
            throw new SinCupo('Horas: ' + (rHoras.DetalleAdicional || 'sin cupo'));
        }
        const slots = listaDesdeObjetosEncontrados(rHoras).filter(
            (h) => h && h.IdentificadoresAgendas && h.HoraAgenda,
        );
        if (!slots.length) throw new SinCupo('sin horas disponibles');
        return slots;
    }

    async function consultarFechasHoras(cola, tipoCliente) {
        const fechaElegida = FECHA_ISO_HORAS_CACHE;
        log(`Horas único POST fecha hábil cacheada ${fechaElegida} (sin POST Fechas)`);
        const slots = await postHorasParaFecha(cola, tipoCliente, fechaElegida);
        return {
            fechas: [fechaElegida],
            fechaConsultada: fechaElegida,
            slots,
        };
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

    async function reservarYCrear(cliente, cola, fechaIso, slot) {
        const cfg = CONFIG.validador || {};
        const recurso = cfg.recurso || 'CitasDIAN';
        const token = tokenInfo();
        const tipoVirt = String(cfg.tipoEspecialidadVirtual || '2');
        const cita = plantillaCita(cliente.tipoPersona || '1', tipoVirt);
        cita.Cola = {
            IdEspecialidad: Number(cola.IdEspecialidad),
            Nombre: cola.Nombre || null,
        };
        cita.Fecha = fechaIso;
        cita.Hora = slot.HoraAgenda;
        cita.IdAgenda = slot.IdentificadoresAgendas;
        cita.UsuarioCliente = usuarioDesdeCliente(cliente);

        const rReserva = await postValidadorValidar({
            Fuente: 'Validador',
            Encontrado: false,
            DetalleAdicional: 'manejadorReservaAgenda',
            ObjetosEncontrados: [JSON.stringify(cita), token, true],
            Recurso: recurso,
        });
        if (respuestaTieneCorreoInvalido(rReserva)) {
            throw new CorreoClienteInvalido(
                mensajeErrorValidador(rReserva) || TEXTO_CORREO_INVALIDO,
            );
        }
        if (!rReserva.Encontrado) {
            const err = mensajeErrorValidador(rReserva) || 'Reserva falló';
            if (esMensajeCorreoInvalido(err)) throw new CorreoClienteInvalido(err);
            if (esMensajeClienteConCita(err)) throw new ClienteConCita(err);
            throw new ErrorAgendamiento('Reserva: ' + err, err);
        }

        const reservaObj = deserializarObjValidador(
            (rReserva.ObjetosEncontrados && rReserva.ObjetosEncontrados[0]) || null,
        );
        if (reservaObj && reservaObj.AgendaDisponibleId) {
            cita.IdAgenda = reservaObj.AgendaDisponibleId;
        }

        const rCreo = await postValidadorValidar({
            Fuente: 'Validador',
            Encontrado: false,
            DetalleAdicional: 'manejadorCreoCita',
            ObjetosEncontrados: [JSON.stringify(cita), token, true],
            Recurso: recurso,
        });
        if (respuestaTieneCorreoInvalido(rCreo)) {
            throw new CorreoClienteInvalido(
                mensajeErrorValidador(rCreo) || TEXTO_CORREO_INVALIDO,
            );
        }
        if (!rCreo.Encontrado) {
            const err = mensajeErrorValidador(rCreo) || 'CreoCita falló';
            if (esMensajeCorreoInvalido(err)) throw new CorreoClienteInvalido(err);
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
        };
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

    function CorreoClienteInvalido(msg) {
        this.name = 'CorreoClienteInvalido';
        this.message = msg || TEXTO_CORREO_INVALIDO;
    }
    CorreoClienteInvalido.prototype = Object.create(Error.prototype);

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
    function esCorreoClienteInvalido(e) {
        if (!e) return false;
        if (e.name === 'CorreoClienteInvalido' || e instanceof CorreoClienteInvalido) {
            return true;
        }
        return esMensajeCorreoInvalido((e && e.message) || e);
    }
    function esErrorAgendamiento(e) {
        return e && (e.name === 'ErrorAgendamiento' || e instanceof ErrorAgendamiento);
    }
    function esFinCola(e) {
        return e && (e.name === 'FinCola' || e instanceof FinCola);
    }

    // ─── Agendado / alarma ───────────────────────────────────────────────────

    async function marcarAgendado({ date, hour, name, email, detalle } = {}) {
        const clientes = cargarClientes();
        const cedula = clienteActual && clienteActual.cedula;
        if (cedula == null) return { sheetOk: false };
        const idx = clientes.findIndex((c) => String(c.cedula) === String(cedula));
        if (idx < 0) return { sheetOk: false };
        const prev = clientes[idx];
        const dateSheet = date || '';
        const hourSheet = hour || '';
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
        if (!(CONFIG.sheet.activo && urlSheet())) return { sheetOk: true };
        try {
            const payload = {
                cedula,
                date: dateSheet,
                hour: hourSheet,
                name: name || prev.nombre || '',
                email: email || prev.email || '',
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
    async function marcarSoloDetalle(detalle) {
        const cedula = clienteActual && clienteActual.cedula;
        if (cedula == null || detalle == null) return;
        const clientes = cargarClientes();
        const idx = clientes.findIndex((c) => String(c.cedula) === String(cedula));
        if (idx >= 0) {
            clientes[idx] = { ...clientes[idx], detalle: String(detalle) };
            guardarClientes(clientes);
        }
        if (!(CONFIG.sheet.activo && urlSheet())) return;
        try {
            await actualizarClienteSheetConReintentos({ cedula, detalle: String(detalle) });
        } catch (e) {
            log('Sheet detalle falló: ' + ((e && e.message) || e));
        }
    }

    function detener(mensaje, opts = {}) {
        cancelarWafCooldown();
        pararWatchdog();
        if (timerReintento) {
            clearTimeout(timerReintento);
            timerReintento = null;
        }
        guardarEstado({ activo: false, ejecutando: false, ultimo: mensaje });
        pintar(mensaje, true);
        refrescarBoton();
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
        const original = document.title.includes('CUPOS')
            ? 'Agendamiento'
            : document.title.includes('CITA OK')
              ? 'Agendamiento'
              : document.title;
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

    /** Alarma urgente (bips en loop). No usar para éxito de cita. */
    function alarma(cuerpo, opts = {}) {
        const conSonido = opts.sonido !== false;
        const conTitulo = opts.titulo !== false;
        const { bipsPorRafaga, segundosEntreRafagas, volumen } = CONFIG.alarma;

        if (conTitulo) {
            pararTitulo();
            const original = document.title.includes('CUPOS') ? 'Agendamiento' : document.title;
            document.title = '*** CUPOS ***';
            let on = true;
            const idTitulo = setInterval(() => {
                document.title = (on = !on) ? '*** CUPOS ***' : original;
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
            reintentoSoft: false,
            proximo: 0,
            ultimoProgresoAt: Date.now(),
        });
        location.href = CONFIG.urlInicio;
    }

    function programarSiguiente(esperaMs = intervaloMs(), { soft = false } = {}) {
        if (timerReintento) clearTimeout(timerReintento);
        marcarProgreso({
            activo: true,
            ejecutando: false,
            reintentoSoft: !!soft,
            proximo: Date.now() + esperaMs,
        });
        iniciarWatchdog();
        timerReintento = setTimeout(() => ejecutarCiclo({ soft }), esperaMs);
        pintar(
            soft
                ? `Reintento soft en ${Math.round(esperaMs / 1000)}s…`
                : `Siguiente ciclo en ${Math.round(esperaMs / 1000)}s…`,
        );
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
            const waf = await asegurarWafCaptcha();
            if (!waf.ok) {
                pausarPorWafCaptcha(
                    waf.error
                        ? '(' + waf.error + ')'
                        : '(ni cookie GM ni localStorage ' + CLAVE_WAF_CAPTCHA + ')',
                );
                return;
            }
            if (waf.source === 'localStorage') {
                log('WAF: cookie restaurada desde localStorage al inicio del ciclo');
            }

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

            const cliente = listos[0];
            clienteActual = cliente;
            const maskCel =
                (CONFIG.validador &&
                    CONFIG.validador.mascaraPii &&
                    CONFIG.validador.mascaraPii.celular) ||
                '3000056';
            log(
                `Cliente ${cliente.cedula} · cel máscara=${maskCel} · tipo=${cliente.tipoPersona} · PII fija`,
            );

            pintar('Resolviendo cola…');
            const cola = await resolverColaPorTramite(cliente);
            log(`Cola IdEspecialidad=${cola.IdEspecialidad} · ${cola.Nombre}`);

            pintar('Consultando Horas…');
            const { fechaConsultada, slots } = await consultarFechasHoras(
                cola,
                cliente.tipoPersona,
            );
            const slot = slots[0];
            log(
                `Slot ${slot.Contenido || slot.HoraAgenda} → ${slot.IdentificadoresAgendas} (${slots.length} disponibles)`,
            );

            pintar('Reserva → Creo…');
            const cita = await reservarYCrear(cliente, cola, fechaConsultada, slot);
            softSeguidos = 0;

            const sheetRes = await marcarAgendado({
                date: cita.fechaSheet || fechaLimpiaParaSheet(cita.fecha),
                hour: cita.hora,
                name: `${cliente.nombre} ${cliente.apellido}`.trim(),
                email: cliente.email,
            });
            if (!sheetRes.sheetOk) {
                log('AVISO: cita DIAN OK pero Sheet no confirmó true — se reintentará escribir');
                try {
                    await actualizarClienteSheetConReintentos({
                        cedula: cliente.cedula,
                        date: cita.fechaSheet || fechaLimpiaParaSheet(cita.fecha),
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
                } catch (e2) {
                    log('Sheet aún falló tras OK DIAN: ' + ((e2 && e2.message) || e2));
                }
            }

            const msg = `Cita ${cita.codigoCita} · ${cita.hora} · ${cita.fechaSheet || ''} · ${cliente.cedula}`;
            log('OK ' + msg);
            celebracionExito(msg);

            const quedan = cargarClientes().filter((c) => !c.scheduled && clienteListoParaPost(c));
            if (quedan.length) {
                const espera = (CONFIG.segundosAntesDelSiguienteCliente || 0) * 1000;
                pintar(msg + ` · quedan ${quedan.length}`, true);
                programarSiguiente(Math.max(espera, 2000), { soft: false });
            } else {
                detener(msg + ' · cola completa', { sonido: false });
            }
        } catch (e) {
            if (e && e.name === 'WafCooldown') {
                // Para el loop; cooldown arranca tras liberar ejecutando (finally).
                setTimeout(() => {
                    void iniciarWafCooldown('≥' + WAF_403_UMBRAL + '×403');
                }, 0);
                return;
            }
            if (esWafBloqueo(e)) {
                // detener() ya corrió dentro de pausarPorWafCaptcha
                return;
            }
            if (!leerEstado().activo) return;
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
                softSeguidos = 0;
                programarSiguiente(1000, { soft: false });
                return;
            }
            if (esCorreoClienteInvalido(e)) {
                const detalle =
                    TEXTO_CORREO_INVALIDO +
                    (e && e.message && e.message !== TEXTO_CORREO_INVALIDO
                        ? ' · ' + e.message
                        : '');
                log(
                    'Correo inválido — scheduled=true + detalle; sigue al siguiente: ' +
                        ((e && e.message) || e),
                );
                pintar(
                    'Correo inválido ' +
                        ((clienteActual && clienteActual.cedula) || '') +
                        ' · marcado scheduled',
                );
                const sheetRes = await marcarAgendado({
                    date: '',
                    hour: '',
                    detalle,
                });
                if (!sheetRes.sheetOk) {
                    log(
                        'AVISO: correo inválido pero Sheet no confirmó true — ' +
                            (sheetRes.error || ''),
                    );
                    try {
                        await actualizarClienteSheetConReintentos({
                            cedula: clienteActual && clienteActual.cedula,
                            scheduled: true,
                            detalle,
                        });
                    } catch (e2) {
                        log(
                            'Sheet aún falló tras correo inválido: ' +
                                ((e2 && e2.message) || e2),
                        );
                    }
                }
                softSeguidos = 0;
                programarSiguiente(1000, { soft: false });
                return;
            }
            if (esErrorAgendamiento(e)) {
                log('Error agendamiento (sin marcar true): ' + e.message);
                await marcarSoloDetalle(e.detalle || e.message);
                softSeguidos += 1;
                const softMax = softMaxSeguidos();
                if (softMax > 0 && softSeguidos >= softMax) {
                    softSeguidos = 0;
                    recargarInicio('soft máx error agendamiento');
                    return;
                }
                programarSiguiente(intervaloMs(), { soft: true });
                return;
            }
            if (esSinCupo(e)) {
                softSeguidos += 1;
                const softMax = softMaxSeguidos();
                log(
                    softMax > 0
                        ? `Sin cupo (${softSeguidos}/${softMax}): ${e.message}`
                        : `Sin cupo (${softSeguidos}/∞): ${e.message}`
                );
                // softMax 0 = sin tope de recarga por soft consecutivos
                if (softMax > 0 && softSeguidos >= softMax) {
                    softSeguidos = 0;
                    recargarInicio('soft máx sin cupo');
                    return;
                }
                programarSiguiente(intervaloMs(), { soft: true });
                return;
            }
            softSeguidos += 1;
            const softMax = softMaxSeguidos();
            log(`Error ciclo (${softSeguidos}): ${(e && e.message) || e}`);
            // softMax 0 = sin tope de recarga por soft consecutivos
            if (softMax > 0 && softSeguidos >= softMax) {
                softSeguidos = 0;
                recargarInicio('soft máx error');
                return;
            }
            programarSiguiente(intervaloMs(), { soft: true });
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
        titulo.textContent = 'Super Scheduler · POST';

        $estado = document.createElement('div');
        $estado.style.margin = '6px 0';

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

        const botonLimpiarWaf = document.createElement('button');
        botonLimpiarWaf.textContent = 'Limpiar cookies';
        botonLimpiarWaf.title =
            'Borra ssAfdAzwafCaptcha + afd_azwaf_captcha (GM_cookie.delete). Hay que resolver captcha de nuevo.';
        botonLimpiarWaf.style.cssText = estiloBtn;
        botonLimpiarWaf.onclick = async () => {
            botonLimpiarWaf.disabled = true;
            pintar('WAF: limpiando cookies…');
            try {
                const res = await limpiarWafCaptchaCompleto();
                log('WAF Limpiar cookies → ' + (res.ok ? 'OK' : 'FALLÓ') + ': ' + res.mensaje);
                if (res.ok) {
                    pintar(res.mensaje);
                } else {
                    pintar('Limpiar cookies falló: ' + res.mensaje);
                }
            } catch (e) {
                const msg = (e && e.message) || String(e);
                log('WAF ERROR Limpiar cookies: ' + msg);
                pintar('Limpiar cookies falló: ' + msg);
            } finally {
                botonLimpiarWaf.disabled = false;
                refrescarBoton();
            }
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
        for (const cola of CONFIG.sheet.colas || [
            'A',
            'B',
            'C',
            'D',
            'E',
            'F',
            'G',
            'H',
            'I',
            'J',
        ]) {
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

        const selectIntervalo = document.createElement('select');
        selectIntervalo.style.cssText = estiloBtn + ';max-width:100px';
        for (const segs of CONFIG.intervalosSegundos || [5, 10, 15, 30, 45, 60]) {
            selectIntervalo.appendChild(new Option(`${segs} s`, String(segs)));
        }
        selectIntervalo.value = String(intervaloSegundos());
        selectIntervalo.onchange = () => {
            localStorage.setItem(CLAVE_INTERVALO, selectIntervalo.value);
            pintar(`Reintento cada ${selectIntervalo.value}s.`);
        };

        const selectSoftMax = document.createElement('select');
        selectSoftMax.style.cssText = estiloBtn + ';max-width:110px';
        for (const n of (CONFIG.reintento && CONFIG.reintento.softMaxOpciones) || [
            0, 10, 20, 30, 50, 100,
        ]) {
            selectSoftMax.appendChild(
                new Option(n === 0 ? 'Soft 0 (off)' : `Soft ${n}`, String(n))
            );
        }
        selectSoftMax.value = String(softMaxSeguidos());
        selectSoftMax.onchange = () => {
            localStorage.setItem(CLAVE_SOFT_MAX, selectSoftMax.value);
            const v = Number(selectSoftMax.value);
            pintar(v === 0 ? 'Soft máx: off (sin tope)' : `Soft máx: ${selectSoftMax.value}`);
        };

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

        refrescarBoton = () => {
            boton.textContent = leerEstado().activo ? 'Detener' : 'Iniciar';
        };
        boton.onclick = async () => {
            if (leerEstado().activo) {
                if (timerReintento) {
                    clearTimeout(timerReintento);
                    timerReintento = null;
                }
                cancelarWafCooldown();
                pararWatchdog();
                softSeguidos = 0;
                pararAlarma();
                guardarEstado({
                    activo: false,
                    ejecutando: false,
                    reintentoSoft: false,
                    proximo: 0,
                });
                pintar('Detenido.');
            } else {
                pintar('WAF: comprobando cookie HttpOnly (GM_cookie)…');
                const waf = await asegurarWafCaptcha();
                if (!waf.ok) {
                    pintar(
                        mensajeWafCaptchaNecesaria(
                            waf.error
                                ? '(' + waf.error + ')'
                                : '(ni cookie GM ni ' + CLAVE_WAF_CAPTCHA + ')',
                        ),
                    );
                    refrescarBoton();
                    return;
                }
                if (window.Notification && Notification.permission === 'default') {
                    await Notification.requestPermission();
                }
                softSeguidos = 0;
                resetWaf403Tracking();
                resetWafCooldownCounter();
                cancelarWafCooldown();
                localStorage.removeItem(claveSync());
                // Forzar ejecutando=false: si quedó true de un ciclo a medias,
                // ejecutarCiclo hacía return silencioso tras «Iniciando POST…».
                marcarProgreso({
                    activo: true,
                    ejecutando: false,
                    ciclos: 0,
                    proximo: 0,
                    reintentoSoft: false,
                });
                iniciarWatchdog();
                pintar(
                    waf.source === 'localStorage'
                        ? 'Iniciando POST… (WAF cookie desde localStorage)'
                        : 'Iniciando POST…',
                );
                ejecutarCiclo();
            }
            refrescarBoton();
        };

        refrescarBoton();
        botones.append(
            boton,
            botonSheet,
            botonLimpiarWaf,
            botonBlob,
            selectCiudad,
            selectCola,
            selectIntervalo,
            selectSoftMax,
            labelWatchdog,
        );
        $panel.append(titulo, $estado, $blobEstado, botones, bloqueBlob);
        document.body.appendChild($panel);
        configValidadorLista();
        refrescarEstadoBlob();
    }

    // ─── Arranque ────────────────────────────────────────────────────────────

    instalarHookValidador();
    sincronizarTimeoutsCompartidos();
    crearPanel();
    pintar('WAF: comprobando cookie HttpOnly vía GM_cookie…');

    (async () => {
        // Si falta cookie pero hay LS → auto-reinject (sin reload) dentro de asegurar/esperar.
        const wafInicio = await esperarYAsegurarWafCaptcha({ maxMs: 20000, tickMs: 800 });
        log(
            `sandbox 2.0.21 · hang+Validador=${watchdogSegundos()}s (${hangTimeoutMs()}ms) · fecha Horas cache ${FECHA_ISO_HORAS_CACHE} · WAF=${wafInicio.source}` +
                (wafInicio.error ? ` · err=${wafInicio.error}` : ''),
        );

        const estado = leerEstado();
        if (!wafInicio.ok) {
            if (estado.activo) {
                guardarEstado({
                    activo: false,
                    ejecutando: false,
                    reintentoSoft: false,
                    proximo: 0,
                });
                refrescarBoton();
            }
            pintar(
                mensajeWafCaptchaNecesaria(
                    wafInicio.error
                        ? '(' + wafInicio.error + ')'
                        : '(ni cookie GM ni localStorage)',
                ),
            );
            return;
        }

        // Cookie hallada (o reinyectada desde LS): limpia el bloqueo WAF del panel.
        if (!estado.activo) {
            pintar(
                wafInicio.source === 'localStorage'
                    ? 'Inactivo. WAF cookie restaurada desde localStorage (GM_cookie). Pulsa Iniciar (solo POST).'
                    : 'Inactivo. WAF cookie OK (GM_cookie → localStorage). Pulsa Iniciar (solo POST).',
            );
        } else {
            // Tras hang/página rota: no retomar con ejecutando trabado.
            marcarProgreso({ ejecutando: false });
            iniciarWatchdog();
            if (!estado.proximo || Date.now() >= estado.proximo) {
                ejecutarCiclo();
            } else {
                programarSiguiente(Math.max(0, estado.proximo - Date.now()), {
                    soft: !!estado.reintentoSoft,
                });
            }
        }
    })().catch((e) => {
        log('WAF arranque ERROR: ' + ((e && e.message) || e));
        pintar(mensajeWafCaptchaNecesaria('(' + ((e && e.message) || e) + ')'));
    });
})();

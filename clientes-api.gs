function doGet(e) {
  e = e || { parameter: {} };
  var p = e.parameter || {};
  if (p.action === 'schedule') {
    return schedule_(p);
  }
  return listar_(p);
}

function doPost(e) {
  var body = {};
  try {
    body = JSON.parse((e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'JSON inválido' });
  }
  return schedule_(body);
}

function listar_(datos) {
  var ctx = hojaConIndices_(datos && datos.hoja);
  if (ctx.error) return json_({ error: ctx.error, clientes: [] });

  // Filtro opcional: ?cola=A → solo filas con esa cola. Sin parámetro = toda la hoja.
  // Si la pestaña no tiene columna "cola", se ignora el filtro (compatibilidad).
  var filtroCola = normalizarCola_(datos && datos.cola);
  var clientes = [];
  for (var r = 1; r < ctx.valores.length; r++) {
    var fila = ctx.valores[r];
    var cedula = fila[ctx.iCedula];
    var ciudadTramite = fila[ctx.iTramite];
    if (cedula === '' || cedula == null) continue;
    if (ciudadTramite === '' || ciudadTramite == null) continue;

    var colaFila = '';
    if (ctx.iCola >= 0) {
      colaFila = textoCelda_(fila[ctx.iCola]);
      if (filtroCola && normalizarCola_(colaFila) !== filtroCola) continue;
    }

    var scheduled = ctx.iScheduled >= 0 ? esVerdadero_(fila[ctx.iScheduled]) : false;
    var date = ctx.iDate >= 0 ? textoCelda_(fila[ctx.iDate]) : '';
    var hour = ctx.iHour >= 0 ? textoCelda_(fila[ctx.iHour]) : '';
    // 1 = natural, 2 = jurídica. Sin columna o vacío → 1 (compatibilidad).
    var tipoPersona = '1';
    if (ctx.iTipoPersona >= 0) {
      var rawTipo = textoCelda_(fila[ctx.iTipoPersona]);
      if (rawTipo === '2') tipoPersona = '2';
      else if (rawTipo === '1') tipoPersona = '1';
      else if (rawTipo) tipoPersona = normalizarTipoPersona_(rawTipo);
    }

    var cliente = {
      cedula: String(cedula).replace(/\D/g, '') || String(cedula),
      ciudadTramite: String(ciudadTramite).trim(),
      cola: colaFila,
      tipoPersona: tipoPersona,
      scheduled: scheduled,
      date: date,
      hour: hour,
    };
    // PII enmascarada (opcional): la escribe FormularioCitas al bajar del form.
    // emailRut = correo enmascarado para POST. «email» es otra columna (post-agendar).
    if (ctx.iNombre >= 0) cliente.nombre = textoCelda_(fila[ctx.iNombre]);
    if (ctx.iApellido >= 0) cliente.apellido = textoCelda_(fila[ctx.iApellido]);
    if (ctx.iEmailRut >= 0) cliente.email = textoCelda_(fila[ctx.iEmailRut]);
    // Compat: columna legacy "name" si no hay "nombre".
    if (!cliente.nombre && ctx.iName >= 0) cliente.nombre = textoCelda_(fila[ctx.iName]);
    if (ctx.iCelular >= 0) cliente.celular = textoCelda_(fila[ctx.iCelular]);
    clientes.push(cliente);
  }

  return json_({
    clientes: clientes,
    hoja: ctx.nombreHoja,
    cola: filtroCola || null,
  });
}

function schedule_(datos) {
  var cedula = String((datos && datos.cedula) || '').replace(/\D/g, '');
  if (!cedula) return json_({ ok: false, error: 'Falta cedula' });

  var ctx = hojaConIndices_(datos && datos.hoja);
  if (ctx.error) return json_({ ok: false, error: ctx.error });

  var fila = -1;
  for (var r = 1; r < ctx.valores.length; r++) {
    var celda = String(ctx.valores[r][ctx.iCedula] || '').replace(/\D/g, '');
    if (celda === cedula) {
      fila = r + 1;
      break;
    }
  }
  if (fila < 0) return json_({ ok: false, error: 'No se encontró la cédula ' + cedula });

  var scheduled =
    datos.scheduled === undefined || datos.scheduled === null || datos.scheduled === ''
      ? true
      : esVerdadero_(datos.scheduled);

  // Solo toca scheduled/date/hour si vienen en el payload (permite solo-detalle).
  var tocaSchedule =
    datos.scheduled !== undefined ||
    datos.date !== undefined ||
    datos.hour !== undefined ||
    datos.name !== undefined ||
    datos.email !== undefined;

  if (tocaSchedule) {
    if (ctx.iScheduled < 0 || ctx.iDate < 0 || ctx.iHour < 0) {
      return json_({
        ok: false,
        error: 'Faltan columnas scheduled, date y/o hour en la fila 1',
      });
    }
    ctx.hoja.getRange(fila, ctx.iScheduled + 1).setValue(scheduled);
    if (datos.date !== undefined) {
      ctx.hoja.getRange(fila, ctx.iDate + 1).setValue(textoCelda_(datos.date));
    }
    if (datos.hour !== undefined) {
      ctx.hoja.getRange(fila, ctx.iHour + 1).setValue(textoCelda_(datos.hour));
    }
    if (ctx.iName >= 0 && datos.name !== undefined) {
      ctx.hoja.getRange(fila, ctx.iName + 1).setValue(textoCelda_(datos.name));
    }
    if (ctx.iEmail >= 0 && datos.email !== undefined) {
      ctx.hoja.getRange(fila, ctx.iEmail + 1).setValue(textoCelda_(datos.email));
    }
  }

  // Columna «detalle»: mensaje de error DIAN u observación. Se crea si falta.
  if (datos.detalle !== undefined) {
    var iDetalle = ctx.iDetalle;
    if (iDetalle < 0) {
      iDetalle = asegurarColumnaDetalle_(ctx.hoja);
      ctx.iDetalle = iDetalle;
    }
    if (iDetalle >= 0) {
      ctx.hoja.getRange(fila, iDetalle + 1).setValue(textoCelda_(datos.detalle));
    }
  }

  return json_({
    ok: true,
    hoja: ctx.nombreHoja,
    cedula: cedula,
    scheduled: tocaSchedule ? scheduled : null,
    date: datos.date !== undefined ? textoCelda_(datos.date) : null,
    hour: datos.hour !== undefined ? textoCelda_(datos.hour) : null,
    name: ctx.iName >= 0 && datos.name !== undefined ? textoCelda_(datos.name) : null,
    email: ctx.iEmail >= 0 && datos.email !== undefined ? textoCelda_(datos.email) : null,
    detalle: datos.detalle !== undefined ? textoCelda_(datos.detalle) : null,
  });
}

function obtenerHoja_(nombre) {
  nombre = String(nombre || '').trim();
  if (!nombre) return { error: 'Falta el parámetro hoja (nombre de la pestaña / ciudad)' };

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hoja = ss.getSheetByName(nombre);
  if (hoja) return { hoja: hoja, nombreHoja: hoja.getName() };

  var objetivo = nombre.toLowerCase();
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (sheets[i].getName().toLowerCase() === objetivo) {
      return { hoja: sheets[i], nombreHoja: sheets[i].getName() };
    }
  }
  return { error: 'No existe la hoja "' + nombre + '"' };
}

function hojaConIndices_(nombreHoja) {
  var encontrada = obtenerHoja_(nombreHoja);
  if (encontrada.error) return encontrada;

  var hoja = encontrada.hoja;
  var valores = hoja.getDataRange().getValues();
  if (!valores.length) {
    return { error: 'La hoja "' + encontrada.nombreHoja + '" está vacía', hoja: hoja, valores: [] };
  }

  var headers = valores[0].map(function (h) {
    return String(h).trim().toLowerCase();
  });
  var iCedula = headers.indexOf('cedula');
  var iTramite = headers.indexOf('ciudadtramite');
  if (iCedula < 0 || iTramite < 0) {
    return { error: 'Faltan columnas cedula y/o ciudadTramite en la fila 1' };
  }

  return {
    hoja: hoja,
    nombreHoja: encontrada.nombreHoja,
    valores: valores,
    iCedula: iCedula,
    iTramite: iTramite,
    iScheduled: headers.indexOf('scheduled'),
    iDate: headers.indexOf('date'),
    iHour: headers.indexOf('hour'),
    iName: headers.indexOf('name'),
    iNombre: headers.indexOf('nombre'),
    iApellido: headers.indexOf('apellido'),
    iEmail: headers.indexOf('email'),
    iEmailRut: headers.indexOf('emailrut'),
    iCelular: headers.indexOf('celular'),
    iCola: headers.indexOf('cola'),
    iTipoPersona: headers.indexOf('tipopersona'),
    iDetalle: headers.indexOf('detalle'),
  };
}

/** Crea la columna «detalle» al final del encabezado si no existe. @return {number} índice 0-based */
function asegurarColumnaDetalle_(hoja) {
  if (!hoja) return -1;
  var lastCol = Math.max(hoja.getLastColumn(), 1);
  var headers = hoja.getRange(1, 1, 1, lastCol).getValues()[0];
  for (var i = 0; i < headers.length; i++) {
    if (String(headers[i] || '').trim().toLowerCase() === 'detalle') return i;
  }
  var col = lastCol + 1;
  hoja.getRange(1, col).setValue('detalle').setFontWeight('bold');
  return col - 1;
}

// Comparación de cola sin mayúsculas ni espacios (A == a == " A ").
function normalizarCola_(v) {
  return String(v == null ? '' : v)
    .trim()
    .toLowerCase();
}

// Acepta 1/2 o textos típicos; cualquier otra cosa → 1 (natural).
function normalizarTipoPersona_(v) {
  var s = String(v == null ? '' : v)
    .trim()
    .toLowerCase();
  if (s === '2' || s.indexOf('jurid') >= 0 || s.indexOf('juríd') >= 0) return '2';
  return '1';
}

function esVerdadero_(v) {
  if (v === true || v === 1) return true;
  if (v === false || v === 0 || v === '' || v == null) return false;
  var s = String(v).trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes' || s === 'si' || s === 'sí';
}

function textoCelda_(v) {
  if (v == null) return '';
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'dd/MM/yyyy');
  }
  return String(v).trim();
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

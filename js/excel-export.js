// Generador de Excel con estilo (título centrado, encabezado rojo COPASA,
// bordes, filas alternas, columnas ajustadas, y franjas de color completo
// para días especiales como "SUBSIDIO" o "A CUENTA DE HORAS ACUMULADAS",
// igual que el formato del Excel original). Usa ExcelJS (cargado por CDN en
// cada página) en vez de la librería XLSX simple, que no permite estilos en
// su versión gratuita.

const COLOR_ENCABEZADO = "FFC00000"; // rojo del formato original
const COLOR_FRANJA = "FFF6F6F6";     // gris muy claro para filas pares
const COLOR_BORDE = "FFDDDDDD";
const COLOR_TITULO = "FF8F101F";
const NOMBRE_PLANTILLA = "REPORTE DE ASISTENCIA DEL 27 DE AGOSTO AL 08 DE SEPTIEMBRE 2026.xlsx";
export const FORMATO_DURACION_EXCEL = "[hh]:mm;-[hh]:mm";
const FORMATO_HORAS_EXCEL = FORMATO_DURACION_EXCEL;
const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const DIAS_SEMANA = ["DOMINGO", "LUNES", "MARTES", "MIÉRCOLES", "JUEVES", "VIERNES", "SÁBADO"];

function normalizarFormulaExcel(formula) {
  return String(formula).replace(/^=/, "");
}

export function formulaSumaDuraciones(rango) {
  return `ROUND(SUM(${rango})*24,2)/24`;
}

export function etiquetasFechasExcel(fechas) {
  const etiquetasBase = fechas.map((fecha) => {
    const [anio, mes, dia] = fecha.split("-").map(Number);
    return { anio, base: `${dia}-${MESES_CORTOS[mes - 1]}` };
  });
  const frecuencias = new Map();
  etiquetasBase.forEach(({ base }) => frecuencias.set(base, (frecuencias.get(base) || 0) + 1));
  return etiquetasBase.map(({ anio, base }) => (
    frecuencias.get(base) > 1 ? `${base}-${anio}` : base
  ));
}

function normalizarValorExcel(valor, formato, omitirCero = false) {
  const esDuracion = /^\[h+\]:mm(?:;[^;]*){0,2}$/i.test(formato || "");
  const convertirHoras = (resultado) => (
    esDuracion && typeof resultado === "number" ? resultado / 24 : resultado
  );

  if (valor && typeof valor === "object" && valor.formula) {
    const resultado = omitirCero && valor.result === 0 ? "" : convertirHoras(valor.result);
    return { formula: normalizarFormulaExcel(valor.formula), result: resultado };
  }
  if (esDuracion && typeof valor === "number") {
    if (omitirCero && valor === 0) return "";
    return valor / 24;
  }
  return valor ?? "";
}

function adaptarFormulaPlantilla(formula) {
  const columnas = { D: "C", E: "D", F: "E", G: "F", H: "G", I: "H" };
  return formula.replace(/\b([D-I])(\d+)\b/g, (referencia, columna, fila) => (
    `${columnas[columna]}${fila}`
  ));
}

function numeroColumna(letras) {
  return letras.split("").reduce((total, letra) => total * 26 + letra.charCodeAt(0) - 64, 0);
}

// Borde para una celda según su posición dentro de la tabla: lados que tocan
// el exterior salen gruesos, lados internos quedan delgados (grid normal).
function bordeSegunPosicion({ arriba = false, abajo = false, izquierda = false, derecha = false } = {}) {
  const delgado = { style: "thin", color: { argb: COLOR_BORDE } };
  const grueso = { style: "medium", color: { argb: "FF1F2937" } };
  return {
    top: arriba ? grueso : delgado,
    bottom: abajo ? grueso : delgado,
    left: izquierda ? grueso : delgado,
    right: derecha ? grueso : delgado
  };
}

function copiarEstiloFila(origen, destino) {
  destino.height = origen.height;
  origen.eachCell({ includeEmpty: true }, (celda, numero) => {
    const nueva = destino.getCell(numero);
    nueva.style = { ...celda.style };
  });
}

function limpiarFila(fila) {
  fila.eachCell({ includeEmpty: true }, (celda) => {
    celda.value = null;
  });
}

function normalizarCuerpoDiario(ws, filaInicial) {
  for (let numero = filaInicial; numero <= ws.rowCount; numero++) {
    const fila = ws.getRow(numero);
    fila.eachCell({ includeEmpty: true }, (celda) => {
      celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
    });
  }
}

function limpiarZonaFechas(ws, columnaInicial, filaInicial, filaFinal) {
  const ultimaColumna = ws.name === "Reporte de Acumulado" ? 388 : 218;
  ws.model.merges.slice().forEach((rango) => {
    const coincidencia = rango.match(/([A-Z]+)(\d+):([A-Z]+)(\d+)/);
    if (!coincidencia) return;
    const inicio = numeroColumna(coincidencia[1]);
    if (inicio >= columnaInicial) ws.unMergeCells(rango);
  });
  for (let filaNumero = filaInicial; filaNumero <= filaFinal; filaNumero++) {
    const fila = ws.getRow(filaNumero);
    for (let columna = columnaInicial; columna <= ultimaColumna; columna++) {
      const celda = fila.getCell(columna);
      celda.value = null;
      celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
    }
  }
}

function prepararEncabezadosFechas(ws, fechas, columnaInicial, filaMes, filaDia, fechaComoTexto) {
  const estiloMes = { ...ws.getCell(filaMes, columnaInicial).style };
  const estiloDia = { ...ws.getCell(filaDia, columnaInicial).style };
  const grupos = [];
  fechas.forEach((fecha, indice) => {
    const actual = new Date(`${fecha}T00:00:00`);
    const mes = actual.getMonth();
    const ultimo = grupos[grupos.length - 1];
    if (!ultimo || ultimo.mes !== mes) grupos.push({ mes, inicio: indice, fin: indice });
    else ultimo.fin = indice;
    const columna = ws.getCell(filaDia, columnaInicial + indice);
    columna.style = estiloDia;
    columna.value = fechaComoTexto(actual);
  });
  grupos.forEach((grupo) => {
    const inicio = columnaInicial + grupo.inicio;
    const fin = columnaInicial + grupo.fin;
    if (fin > inicio) ws.mergeCells(filaMes, inicio, filaMes, fin);
    const celda = ws.getCell(filaMes, inicio);
    celda.style = estiloMes;
    celda.value = MESES_CORTOS[grupo.mes].toUpperCase();
  });
}

function quitarColoresDelCuerpo(ws, filaInicial, ultimaColumna) {
  if (!ws) return;
  for (let numero = filaInicial; numero <= ws.rowCount; numero++) {
    const fila = ws.getRow(numero);
    for (let columna = 1; columna <= ultimaColumna; columna++) {
      const celda = fila.getCell(columna);
      celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
    }
  }
}

function clonarHojaPlantilla(wb, origen, nombre) {
  const existente = wb.getWorksheet(nombre);
  if (existente) return existente;
  const ws = wb.addWorksheet(nombre);
  ws.properties = { ...origen.properties, tabColor: origen.properties.tabColor };
  ws.pageSetup = { ...origen.pageSetup };
  ws.pageMargins = { ...origen.pageMargins };
  ws.views = origen.views.map((vista) => ({ ...vista }));
  origen.columns.forEach((columna, indice) => {
    const nueva = ws.getColumn(indice + 1);
    nueva.width = columna.width;
    nueva.hidden = columna.hidden;
    nueva.outlineLevel = columna.outlineLevel;
  });
  origen.eachRow({ includeEmpty: true }, (fila, numero) => {
    const nueva = ws.getRow(numero);
    nueva.height = fila.height;
    fila.eachCell({ includeEmpty: true }, (celda, columna) => {
      const destino = nueva.getCell(columna);
      destino.value = celda.value;
      destino.style = { ...celda.style };
    });
  });
  origen.model.merges.forEach((rango) => ws.mergeCells(rango));
  return ws;
}

function escribirFilaDiaria(ws, datos, numero, plantillaFila) {
  const filaExcel = ws.getRow(numero);
  if (numero > plantillaFila) copiarEstiloFila(ws.getRow(plantillaFila), filaExcel);
  const rangoFusionado = `C${numero}:I${numero}`;
  try { ws.unMergeCells(rangoFusionado); } catch (_) { /* no estaba fusionada */ }
  limpiarFila(filaExcel);
  const valores = [
    datos.Cargo,
    datos.Nombre,
    datos.Entrada,
    datos.Salida,
    datos._especial ? datos._especial.texto : datos["Llegada Tarde"],
    datos._especial ? "" : datos["HORAS ACUMULADAS ENTRADA"],
    datos._especial ? "" : datos["HORAS ACUMULADAS SALIDAS"],
    datos._especial ? "" : datos.Total,
    datos._especial ? datos._especial.texto : datos.Observaciones
  ];
  valores.forEach((valor, columna) => {
    const celda = filaExcel.getCell(columna + 1);
    if (valor && typeof valor === "object" && valor.formula) {
      const formula = adaptarFormulaPlantilla(valor.formula);
      celda.value = normalizarValorExcel(
        { formula, result: valor.result },
        columna >= 4 && columna <= 7 ? FORMATO_HORAS_EXCEL : "",
        columna >= 4 && columna <= 6
      );
    } else {
      celda.value = normalizarValorExcel(
        valor,
        columna >= 4 && columna <= 7 ? FORMATO_HORAS_EXCEL : "",
        columna >= 4 && columna <= 6
      );
    }
  });
  const borde = { style: "thin", color: { argb: "FF000000" } };
  const rellenoNormal = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
  for (let columna = 1; columna <= 9; columna++) {
    const celda = filaExcel.getCell(columna);
    celda.font = { name: "Arial", size: 10, color: { argb: "FF000000" } };
    celda.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    celda.border = { top: borde, left: borde, bottom: borde, right: borde };
    celda.fill = rellenoNormal;
  }
  // Entrada y salida quedan como valores de hora reales; las diferencias
  // visibles usan formatos de horas y pueden contener fórmulas recalculables.
  filaExcel.getCell(3).numFmt = "hh:mm AM/PM";
  filaExcel.getCell(4).numFmt = "hh:mm AM/PM";
  for (let columna = 5; columna <= 8; columna++) {
    filaExcel.getCell(columna).numFmt = FORMATO_HORAS_EXCEL;
  }
  if (datos._especial) {
    ws.mergeCells(rangoFusionado);
    const especial = filaExcel.getCell(3);
    especial.value = datos._especial.texto;
    especial.fill = { type: "pattern", pattern: "solid", fgColor: { argb: datos._especial.color } };
    especial.font = { name: "Arial", size: 10, bold: false, color: { argb: "FF000000" } };
  } else {
    // Si llegó tarde, pintar la celda de Entrada (columna 3) en rojo
    if (datos._llegadaTarde) {
      const celdaEntrada = filaExcel.getCell(3);
      celdaEntrada.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFB71C1C" } };
      celdaEntrada.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEE2E2" } };
    }
    // Si salió temprano, pintar la celda de Salida (columna 4) en rojo
    if (datos._salidaTemprano) {
      const celdaSalida = filaExcel.getCell(4);
      celdaSalida.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFB71C1C" } };
      celdaSalida.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEE2E2" } };
    }
  }
}

async function exportarConPlantilla(hojas, nombreArchivo) {
  const respuesta = await fetch(encodeURI(NOMBRE_PLANTILLA));
  if (!respuesta.ok) throw new Error("No se pudo cargar la plantilla de Excel original.");
  const wb = new ExcelJS.Workbook();
  wb.calcProperties.fullCalcOnLoad = true;
  await wb.xlsx.load(await respuesta.arrayBuffer());
  wb.calcProperties.fullCalcOnLoad = true;

  const hojasDiarias = hojas.filter((hoja) => /^\d{2}-\d{2}$/.test(hoja.nombre));
  const machote = wb.getWorksheet("MACHOTE");
  const nombresPermitidos = new Set(["MACHOTE", "Reporte de Ausencias", ...hojas.map((hoja) => hoja.nombre)]);
  wb.worksheets.slice().forEach((ws) => {
    if (!nombresPermitidos.has(ws.name)) wb.removeWorksheet(ws.id);
  });

  hojasDiarias.forEach((hoja) => {
    const ws = wb.getWorksheet(hoja.nombre) || clonarHojaPlantilla(wb, machote, hoja.nombre);
    if (!ws) return;
    const titulo = ws.getCell("D1");
    titulo.value = hoja.titulo || titulo.value;
    const filasExistentes = Math.max(ws.rowCount, 3);
    for (let numero = 3; numero <= filasExistentes; numero++) limpiarFila(ws.getRow(numero));
    normalizarCuerpoDiario(ws, 3);
    hoja.filas.forEach((fila, indice) => escribirFilaDiaria(ws, fila, indice + 3, 3));

    const filaTotalDiaria = 3 + hoja.filas.length;
    const filaTotales = ws.getRow(filaTotalDiaria);
    filaTotales.getCell(1).value = "";
    filaTotales.getCell(2).value = "TOTAL DEL DÍA";
    for (const [columna, letra] of [[5, "E"], [6, "F"], [7, "G"], [8, "H"]]) {
      filaTotales.getCell(columna).value = {
        formula: formulaSumaDuraciones(`${letra}3:${letra}${Math.max(3, 2 + hoja.filas.length)}`),
        result: null
      };
      filaTotales.getCell(columna).numFmt = FORMATO_HORAS_EXCEL;
    }
    for (let columna = 1; columna <= 9; columna++) {
      const celda = filaTotales.getCell(columna);
      celda.font = { name: "Arial", size: 10, bold: true, color: { argb: "FF7F1D1D" } };
      celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF5F5" } };
      celda.border = { top: { style: "medium", color: { argb: "FFD62839" } }, bottom: { style: "thin", color: { argb: "FFDDDDDD" } }, left: { style: "thin", color: { argb: "FFDDDDDD" } }, right: { style: "thin", color: { argb: "FFDDDDDD" } } };
      celda.alignment = { horizontal: "center", vertical: "middle" };
    }

    // Asegurar que la barra roja de títulos tenga altura y ajuste de texto perfecto
    const filaEncabezado = ws.getRow(2);
    filaEncabezado.height = 36;
    for (let c = 1; c <= 9; c++) {
      const celda = filaEncabezado.getCell(c);
      if (celda) celda.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    }
    const colG = ws.getColumn(7);
    if (colG) colG.width = 23;
    const colH = ws.getColumn(8);
    if (colH) colH.width = 23;

    ws.views = [{ state: "frozen", ySplit: 2 }];
  });

  const resumenAcumulado = hojas.find((hoja) => hoja.nombre === "Reporte de Acumulado");
  const resumenDeducido = hojas.find((hoja) => hoja.nombre === "Reporte de horas deducidos");
  escribirResumenPlantilla(wb.getWorksheet("Reporte de Ausencias"), [], 3);
  const fechas = resumenAcumulado?.fechas || resumenDeducido?.fechas || [];
  const acumulado = wb.getWorksheet("Reporte de Acumulado");
  const deducido = wb.getWorksheet("Reporte de horas deducidos");
  const fechasExcel = fechas.map((fecha) => new Date(`${fecha}T00:00:00`));
  if (acumulado) {
    limpiarZonaFechas(acumulado, 9, 13, acumulado.rowCount);
    prepararEncabezadosFechas(acumulado, fechasExcel, 9, 13, 14, (fecha) => fecha.getDate());
  }
  if (deducido) {
    limpiarZonaFechas(deducido, 4, 3, deducido.rowCount);
    prepararEncabezadosFechas(deducido, fechasExcel, 4, 3, 4, (fecha) => `${fecha.getDate()}-${MESES_CORTOS[fecha.getMonth()]}`);
  }
  escribirResumenPlantilla(acumulado, resumenAcumulado?.filas || [], 15, "acumulado", fechasExcel, 9);
  escribirResumenPlantilla(deducido, resumenDeducido?.filas || [], 5, "deducido", fechasExcel, 4);
  quitarColoresDelCuerpo(wb.getWorksheet("Reporte de Acumulado"), 15, 388);
  quitarColoresDelCuerpo(wb.getWorksheet("Reporte de horas deducidos"), 5, 218);

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombreArchivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function escribirResumenPlantilla(ws, filas, filaInicial, tipo, fechas, columnaFechas) {
  if (!ws) return;
  const filaModelo = ws.getRow(filaInicial);
  for (let numero = filaInicial; numero <= ws.rowCount; numero++) limpiarFila(ws.getRow(numero));
  filas.forEach((datos, indice) => {
    const fila = ws.getRow(filaInicial + indice);
    if (indice > 0) copiarEstiloFila(filaModelo, fila);
    let valores;
    if (tipo === "acumulado") {
      valores = [
        indice + 1,
        datos.Empleado,
        datos.Cargo,
        datos["Días disponibles"],
        datos["Ganado en periodo"] || datos["Ganado periodo"] || "",
        datos["Gastado en periodo"] || datos["Gastado periodo"] || "",
        datos["Saldo final"] || "",
        ...fechas.map((fecha) => datos[etiquetaFechaExportacion(fecha)])
      ];
    } else {
      valores = [indice + 1, datos.Empleado, datos.Cargo, ...fechas.map((fecha) => datos[etiquetaFechaExportacion(fecha)])];
    }
    valores.forEach((valor, columna) => {
      const celda = fila.getCell(columna + 1);
      if (valor && typeof valor === "object" && valor.formula) {
        celda.value = { formula: normalizarFormulaExcel(valor.formula), result: valor.result };
      } else {
        celda.value = valor ?? "";
      }
    });
    if (tipo === "acumulado") {
      fila.getCell(5).numFmt = FORMATO_HORAS_EXCEL;
      fila.getCell(6).numFmt = FORMATO_HORAS_EXCEL;
      fila.getCell(7).numFmt = FORMATO_HORAS_EXCEL;
      for (let columna = 9; columna <= 8 + fechas.length; columna++) {
        fila.getCell(columna).numFmt = FORMATO_HORAS_EXCEL;
      }
    } else {
      for (let columna = 4; columna <= 3 + fechas.length; columna++) {
        fila.getCell(columna).numFmt = FORMATO_HORAS_EXCEL;
      }
    }
  });

  if (filas.length > 0) {
    const filaTotal = ws.getRow(filaInicial + filas.length);
    filaTotal.height = 24;
    filaTotal.getCell(1).value = "";
    filaTotal.getCell(2).value = "TOTAL";
    if (tipo === "acumulado") {
      const ultimaColumna = 8 + fechas.length;
      for (let columna = 9; columna <= ultimaColumna; columna++) {
        const letra = ws.getColumn(columna).letter;
        filaTotal.getCell(columna).value = {
          formula: `SUM(${letra}${filaInicial}:${letra}${filaInicial + filas.length - 1})`,
          result: null
        };
        filaTotal.getCell(columna).numFmt = FORMATO_HORAS_EXCEL;
      }
    } else if (tipo === "deducido") {
      const ultimaColumna = 3 + fechas.length;
      for (let columna = 4; columna <= ultimaColumna; columna++) {
        const letra = ws.getColumn(columna).letter;
        filaTotal.getCell(columna).value = {
          formula: `SUM(${letra}${filaInicial}:${letra}${filaInicial + filas.length - 1})`,
          result: null
        };
        filaTotal.getCell(columna).numFmt = FORMATO_HORAS_EXCEL;
      }
    }
    for (let columna = 1; columna <= (tipo === "acumulado" ? 8 + fechas.length : 3 + fechas.length); columna++) {
      const celda = filaTotal.getCell(columna);
      celda.font = { name: "Arial", size: 10, bold: true, color: { argb: "FF7F1D1D" } };
      celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF5F5" } };
      celda.border = { top: { style: "medium", color: { argb: "FFD62839" } }, bottom: { style: "thin", color: { argb: "FFDDDDDD" } }, left: { style: "thin", color: { argb: "FFDDDDDD" } }, right: { style: "thin", color: { argb: "FFDDDDDD" } } };
      celda.alignment = { horizontal: "center", vertical: "middle" };
    }
  }
}

function etiquetaFechaExportacion(fecha) {
  return `${fecha.getDate()}-${MESES_CORTOS[fecha.getMonth()]}`;
}

function escribirHojaAsistenciaPeriodo(wb, hoja) {
  const ws = wb.addWorksheet(hoja.nombre.slice(0, 31), {
    views: [{ state: "frozen", xSplit: 4, ySplit: 5, topLeftCell: "E6" }]
  });
  ws.properties.tabColor = { argb: hoja.colorPestana || COLOR_TITULO };

  const fechas = hoja.fechas || [];
  const columnaAvisos = 5 + fechas.length * 3;
  const ultimaColumna = columnaAvisos;
  const borde = { style: "thin", color: { argb: "FF7F7F7F" } };
  const rellenoTitulo = { type: "pattern", pattern: "solid", fgColor: { argb: "FF7A1722" } };
  const rellenoEncabezado = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4E3E5" } };
  const rellenoHoras = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF6D9DC" } };
  const alinearCentro = { horizontal: "center", vertical: "middle", wrapText: true };

  ws.getColumn(1).width = 7;
  ws.getColumn(2).width = 34;
  ws.getColumn(3).width = 22;
  ws.getColumn(4).width = 16;
  ws.getColumn(columnaAvisos).width = 52;
  fechas.forEach((fecha, indice) => {
    const primeraColumna = 5 + indice * 3;
    ws.getColumn(primeraColumna).width = 14;
    ws.getColumn(primeraColumna + 1).width = 14;
    ws.getColumn(primeraColumna + 2).width = 15;
  });

  ws.mergeCells(1, 1, 1, 4);
  ws.getCell(1, 1).value = hoja.titulo;
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: "FFFFFFFF" } };
  ws.getCell(1, 1).alignment = { vertical: "middle", horizontal: "left" };
  ws.getRow(1).height = 30;
  for (let columna = 1; columna <= 4; columna++) {
    ws.getCell(1, columna).fill = rellenoTitulo;
    ws.getCell(1, columna).border = { top: borde, bottom: borde, left: borde, right: borde };
  }

  ws.mergeCells(2, 1, 2, 4);
  ws.getCell(2, 1).value = hoja.periodo || "";
  ws.getCell(2, 1).font = { bold: true, color: { argb: "FF7A1722" } };
  ws.getCell(2, 1).alignment = { vertical: "middle", horizontal: "left" };
  ws.mergeCells(3, 1, 3, 4);
  ws.getCell(3, 1).value = "Las horas extras muestran el tiempo acumulado; las deducciones y saldos por colaborador están en sus hojas respectivas.";
  ws.getCell(3, 1).font = { italic: true, size: 9, color: { argb: "FF555555" } };
  ws.getCell(3, 1).alignment = { vertical: "middle", horizontal: "left", wrapText: true };
  ws.getRow(2).height = 22;
  ws.getRow(3).height = 28;

  const encabezadosFijos = ["N.º", "NOMBRES Y APELLIDOS", "CARGO", "TOTAL DE HORAS"];
  encabezadosFijos.forEach((texto, indice) => {
    const columna = indice + 1;
    ws.mergeCells(4, columna, 5, columna);
    const celda = ws.getCell(4, columna);
    celda.value = texto;
    celda.font = { bold: true, size: 10, color: { argb: "FF3F1D22" } };
    celda.fill = indice === 3 ? rellenoHoras : rellenoEncabezado;
    celda.alignment = alinearCentro;
    celda.border = { top: borde, bottom: borde, left: borde, right: borde };
  });

  fechas.forEach((fecha, indice) => {
    const fechaActual = new Date(`${fecha.fecha}T00:00:00`);
    const primeraColumna = 5 + indice * 3;
    const filaGrupo = ws.getRow(4);
    ws.mergeCells(4, primeraColumna, 4, primeraColumna + 2);
    const tituloFecha = `${DIAS_SEMANA[fechaActual.getDay()]} - ${String(fechaActual.getDate()).padStart(2, "0")}/${String(fechaActual.getMonth() + 1).padStart(2, "0")}/${fechaActual.getFullYear()}`;
    const celdaGrupo = filaGrupo.getCell(primeraColumna);
    celdaGrupo.value = tituloFecha;
    celdaGrupo.font = { bold: true, size: 9, color: { argb: "FF3F1D22" } };
    celdaGrupo.fill = rellenoEncabezado;
    celdaGrupo.alignment = alinearCentro;
    celdaGrupo.border = { top: borde, bottom: borde, left: borde, right: borde };

    ["ENTRADA", "SALIDA", "HORAS EXTRAS"].forEach((texto, subindice) => {
      const celda = ws.getCell(5, primeraColumna + subindice);
      celda.value = texto;
      celda.font = { bold: true, size: 9, color: { argb: "FF3F1D22" } };
      celda.fill = subindice === 2 ? rellenoHoras : rellenoEncabezado;
      celda.alignment = alinearCentro;
      celda.border = { top: borde, bottom: borde, left: borde, right: borde };
    });
  });

  ws.mergeCells(4, columnaAvisos, 5, columnaAvisos);
  const encabezadoAvisos = ws.getCell(4, columnaAvisos);
  encabezadoAvisos.value = "AVISOS Y OBSERVACIONES";
  encabezadoAvisos.font = { bold: true, size: 10, color: { argb: "FF3F1D22" } };
  encabezadoAvisos.fill = rellenoEncabezado;
  encabezadoAvisos.alignment = alinearCentro;
  encabezadoAvisos.border = { top: borde, bottom: borde, left: borde, right: borde };
  ws.getRow(4).height = 28;
  ws.getRow(5).height = 28;

  const filaInicial = 6;
  const filas = hoja.filas || [];
  filas.forEach((datos, indiceFila) => {
    const numeroFila = filaInicial + indiceFila;
    const fila = ws.getRow(numeroFila);
    const rellenoFila = indiceFila % 2 === 1
      ? { type: "pattern", pattern: "solid", fgColor: { argb: COLOR_FRANJA } }
      : { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
    const aviso = datos["Avisos y observaciones"] || "";
    fila.height = Math.min(90, Math.max(24, 18 * Math.ceil(String(aviso).length / 52)));

    const valoresFijos = [
      datos["N°"],
      datos["Nombres y apellidos"],
      datos.Cargo,
      datos["Total de horas"]
    ];
    valoresFijos.forEach((valor, indice) => {
      const celda = fila.getCell(indice + 1);
      celda.value = normalizarValorExcel(valor, indice === 3 ? FORMATO_DURACION_EXCEL : "");
      celda.font = { size: 10, color: { argb: "FF000000" } };
      celda.fill = indice === 3 ? rellenoHoras : rellenoFila;
      celda.alignment = { horizontal: indice === 1 ? "left" : "center", vertical: "middle", wrapText: true };
      celda.border = { top: borde, bottom: borde, left: borde, right: borde };
      if (indice === 3) celda.numFmt = FORMATO_DURACION_EXCEL;
    });

    fechas.forEach((fecha, indiceFecha) => {
      const primeraColumna = 5 + indiceFecha * 3;
      const claves = [fecha.entrada, fecha.salida, fecha.extras];
      claves.forEach((clave, indiceSubcolumna) => {
        const celda = fila.getCell(primeraColumna + indiceSubcolumna);
        celda.value = normalizarValorExcel(
          datos[clave],
          indiceSubcolumna === 2 ? FORMATO_DURACION_EXCEL : "hh:mm AM/PM"
        );
        celda.font = { size: 9, color: { argb: "FF000000" } };
        celda.fill = indiceSubcolumna === 2 ? rellenoHoras : rellenoFila;
        celda.alignment = alinearCentro;
        celda.border = { top: borde, bottom: borde, left: borde, right: borde };
        if (indiceSubcolumna === 2) celda.numFmt = FORMATO_DURACION_EXCEL;
        else celda.numFmt = "hh:mm AM/PM";
      });

      const colorEspecial = datos._especiales?.[indiceFecha];
      if (colorEspecial) {
        for (let columna = primeraColumna; columna <= primeraColumna + 2; columna++) {
          fila.getCell(columna).fill = { type: "pattern", pattern: "solid", fgColor: { argb: colorEspecial } };
        }
        ws.mergeCells(numeroFila, primeraColumna, numeroFila, primeraColumna + 2);
        fila.getCell(primeraColumna).alignment = alinearCentro;
        fila.getCell(primeraColumna).font = { size: 9, color: { argb: "FF000000" } };
      }
    });

    const celdaAvisos = fila.getCell(columnaAvisos);
    celdaAvisos.value = aviso;
    celdaAvisos.font = { size: 9, color: { argb: "FF000000" } };
    celdaAvisos.fill = aviso
      ? { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF2CC" } }
      : rellenoFila;
    celdaAvisos.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
    celdaAvisos.border = { top: borde, bottom: borde, left: borde, right: borde };
  });

  const filaTotal = ws.getRow(filaInicial + filas.length);
  filaTotal.height = 26;
  filaTotal.getCell(2).value = "TOTAL DEL PERIODO";
  filaTotal.getCell(4).value = filas.length
    ? { formula: `SUM(D${filaInicial}:D${filaInicial + filas.length - 1})`, result: null }
    : 0;
  filaTotal.getCell(4).numFmt = FORMATO_DURACION_EXCEL;
  for (let columna = 1; columna <= ultimaColumna; columna++) {
    const celda = filaTotal.getCell(columna);
    celda.font = { bold: true, size: 10, color: { argb: "FF7F1D1D" } };
    celda.fill = rellenoHoras;
    celda.border = { top: { style: "medium", color: { argb: "FFD62839" } }, bottom: borde, left: borde, right: borde };
    celda.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  }
  fechas.forEach((fecha, indice) => {
    const columna = 7 + indice * 3;
    const letra = ws.getColumn(columna).letter;
    filaTotal.getCell(columna).value = filas.length
      ? { formula: `SUM(${letra}${filaInicial}:${letra}${filaInicial + filas.length - 1})`, result: null }
      : 0;
    filaTotal.getCell(columna).numFmt = FORMATO_DURACION_EXCEL;
  });

  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  ws.views = [{ state: "frozen", xSplit: 4, ySplit: 5, topLeftCell: "E6" }];
}

// Cada elemento define una hoja simple o, con tipo "asistencia-periodo",
// una planilla con fechas agrupadas y tres columnas por día.
export async function exportarExcelBonito(hojas, nombreArchivo) {
  if (hojas.some((hoja) => hoja.usarPlantilla)) {
    try {
      await exportarConPlantilla(hojas, nombreArchivo);
      return;
    } catch (error) {
      console.error("No se pudo generar el Excel con la plantilla original:", error);
      const hojasSinPlantilla = hojas.map((hoja) => ({ ...hoja, usarPlantilla: false }));
      await exportarExcelBonito(hojasSinPlantilla, nombreArchivo);
      return;
    }
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = "COPASA";
  wb.created = new Date();
  // El sistema 1904 permite mostrar saldos de duración negativos en Excel.
  wb.properties.date1904 = true;
  wb.calcProperties.fullCalcOnLoad = true;

  hojas.forEach((hoja) => {
    if (hoja.tipo === "asistencia-periodo") {
      escribirHojaAsistenciaPeriodo(wb, hoja);
      return;
    }

    const { nombre, titulo } = hoja;
    const filas = hoja.filas && hoja.filas.length ? hoja.filas : [{ "Sin datos": "Sin registros en este periodo" }];
    const filaModelo = filas.find((f) => !f._especial) || filas[0];
    const columnas = hoja.columnas || Object.keys(filaModelo).filter((k) => k !== "_especial" && !k.startsWith("_"));
    const especialDesde = hoja.especialDesde ?? 2;

    const ws = wb.addWorksheet(nombre.slice(0, 31), {
      views: [{ state: "frozen", ySplit: titulo ? 2 : 1 }]
    });
    ws.properties.tabColor = { argb: hoja.colorPestana || COLOR_ENCABEZADO };

    ws.columns = columnas.map((c, indice) => ({
      key: c,
      width: hoja.anchos?.[indice] ?? Math.min(Math.max(c.length, ...filas.map((f) => String(f[c]?.result ?? f[c] ?? "").length)) + 4, 44),
      hidden: hoja.columnasOcultas?.includes(c) || false
    }));

    let filaActual = 1;
    const ultimaColumna = columnas.length - 1;

    if (titulo) {
      const columnaTitulo = hoja.tituloColumna || 1;
      if (!hoja.tituloColumna) ws.mergeCells(1, 1, 1, columnas.length);
      const filaTitulo = ws.getRow(1);
      columnas.forEach((c, i) => {
        const cell = filaTitulo.getCell(i + 1);
        cell.border = bordeSegunPosicion({ arriba: true, izquierda: i === 0, derecha: i === ultimaColumna });
      });
      const celdaTitulo = ws.getCell(1, columnaTitulo);
      celdaTitulo.value = titulo;
      celdaTitulo.font = { bold: true, size: 14, color: { argb: COLOR_TITULO } };
      celdaTitulo.alignment = { horizontal: "center", vertical: "middle" };
      filaTitulo.height = 30;
      filaActual = 2;
    }

    // Encabezado
    const filaEncabezado = ws.getRow(filaActual);
    columnas.forEach((c, i) => {
      const cell = filaEncabezado.getCell(i + 1);
      cell.value = c;
      cell.font = { bold: true, size: 11, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLOR_ENCABEZADO } };
      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      cell.border = bordeSegunPosicion({ arriba: !titulo, izquierda: i === 0, derecha: i === ultimaColumna });
    });
    filaEncabezado.height = 36;
    filaActual++;

    filas.forEach((fila, indiceDatos) => {
      const filaExcel = ws.getRow(filaActual);
      filaExcel.height = 22;
      const esUltimaFila = indiceDatos === filas.length - 1;

      if (fila._especial) {
        columnas.forEach((c, i) => {
          const cell = filaExcel.getCell(i + 1);
          cell.value = i < especialDesde ? (fila[c] ?? "") : "";
          if (i >= especialDesde) {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fila._especial.color } };
            cell.font = { bold: true, size: 11, color: { argb: "FFFFFFFF" } };
          } else {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
            cell.font = { size: 11, color: { argb: "FF000000" } };
          }
          cell.border = bordeSegunPosicion({ abajo: esUltimaFila, izquierda: i === 0, derecha: i === ultimaColumna });
          cell.alignment = { vertical: "middle", horizontal: "center" };
        });
        if (columnas.length > especialDesde) {
          ws.mergeCells(filaActual, especialDesde + 1, filaActual, columnas.length);
          const celdaEspecial = filaExcel.getCell(especialDesde + 1);
          celdaEspecial.value = fila._especial.texto;
          celdaEspecial.font = { bold: true, size: 11, color: { argb: "FFFFFFFF" } };
          celdaEspecial.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fila._especial.color } };
          celdaEspecial.alignment = { vertical: "middle", horizontal: "center" };
        }
      } else {
        columnas.forEach((c, i) => {
          const cell = filaExcel.getCell(i + 1);
          const valor = fila[c];
          const formato = hoja.formatos?.[c] || "";
          cell.value = normalizarValorExcel(
            valor,
            formato,
            hoja.omitirCerosEnColumnas?.includes(c) || false
          );
          if (formato) cell.numFmt = formato;
          cell.font = { size: 11 };
          cell.border = bordeSegunPosicion({ abajo: esUltimaFila, izquierda: i === 0, derecha: i === ultimaColumna });
          cell.alignment = { vertical: "middle", horizontal: "center" };
          if (indiceDatos % 2 === 1) {
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLOR_FRANJA } };
          }
          if (c === "Entrada" && fila._llegadaTarde) {
            cell.font = { size: 11, bold: true, color: { argb: "FFB71C1C" } };
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEE2E2" } };
          }
          if (c === "Salida" && fila._salidaTemprano) {
            cell.font = { size: 11, bold: true, color: { argb: "FFB71C1C" } };
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEE2E2" } };
          }
        });
      }
      filaActual++;
    });

    if (hoja.totalFila) {
      const filaTotal = ws.getRow(filaActual);
      filaTotal.height = 24;
      columnas.forEach((c, i) => {
        const cell = filaTotal.getCell(i + 1);
        if (i === 0) {
          cell.value = "";
        } else if (i === 1) {
          cell.value = "TOTAL";
        } else if (hoja.totalFila[c] !== undefined) {
          cell.value = normalizarValorExcel(hoja.totalFila[c], hoja.formatos?.[c] || "");
        } else {
          cell.value = "";
        }
        cell.font = { bold: true, size: 11, color: { argb: "FF7F1D1D" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF5F5" } };
        cell.border = bordeSegunPosicion({ arriba: true, izquierda: i === 0, derecha: i === ultimaColumna });
        cell.alignment = { horizontal: "center", vertical: "middle" };
        if (hoja.formatos?.[c]) cell.numFmt = hoja.formatos[c];
      });
    }
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombreArchivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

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
const ZOOM_ESCALA_EXCEL = 100;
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
  return fechas.map((fecha) => {
    const [anio, mes, dia] = fecha.split("-").map(Number);
    const fechaActual = new Date(anio, mes - 1, dia);
    return `${DIAS_SEMANA[fechaActual.getDay()].toUpperCase()} - ${String(dia).padStart(2, "0")}-${String(mes).padStart(2, "0")}-${anio}`;
  });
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

function configurarZoomExcel(wb) {
  wb.worksheets.forEach((ws) => {
    ws.views = ws.views.map((vista) => ({ ...vista, zoomScale: ZOOM_ESCALA_EXCEL }));
  });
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
  const ultimaColumna = ws.name === "Reporte de Acumulado" || ws.name === "Reporte de horas acumuladas" ? 388 : 218;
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
      if (datos._notaLlegadaTarde) celdaEntrada.note = datos._notaLlegadaTarde;
    }
    // Si salió temprano, pintar la celda de Salida (columna 4) en rojo
    if (datos._salidaTemprano) {
      const celdaSalida = filaExcel.getCell(4);
      celdaSalida.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFB71C1C" } };
      celdaSalida.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEE2E2" } };
      if (datos._notaSalidaTemprano) celdaSalida.note = datos._notaSalidaTemprano;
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
    prepararEncabezadosFechas(acumulado, fechasExcel, 9, 13, 14, (fecha) => `${DIAS_SEMANA[fecha.getDay()].toUpperCase()} - ${String(fecha.getDate()).padStart(2, "0")}-${String(fecha.getMonth() + 1).padStart(2, "0")}-${fecha.getFullYear()}`);
  }
  if (deducido) {
    limpiarZonaFechas(deducido, 4, 3, deducido.rowCount);
    prepararEncabezadosFechas(deducido, fechasExcel, 4, 3, 4, (fecha) => `${DIAS_SEMANA[fecha.getDay()].toUpperCase()} - ${String(fecha.getDate()).padStart(2, "0")}-${String(fecha.getMonth() + 1).padStart(2, "0")}-${fecha.getFullYear()}`);
  }
  escribirResumenPlantilla(acumulado, resumenAcumulado?.filas || [], 15, "acumulado", fechasExcel, 9);
  escribirResumenPlantilla(deducido, resumenDeducido?.filas || [], 5, "deducido", fechasExcel, 4);
  quitarColoresDelCuerpo(wb.getWorksheet("Reporte de Acumulado"), 15, 388);
  quitarColoresDelCuerpo(wb.getWorksheet("Reporte de horas deducidos"), 5, 218);

  configurarZoomExcel(wb);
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
  const ultimaColumna = 4 + fechas.length * 3;
  const borde = { style: "thin", color: { argb: "FF7F7F7F" } };
  const rellenoTitulo = { type: "pattern", pattern: "solid", fgColor: { argb: "FF7A1722" } };
  const rellenoEncabezado = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4E3E5" } };
  const rellenoHoras = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF6D9DC" } };
  const alinearCentro = { horizontal: "center", vertical: "middle", wrapText: true };

  ws.getColumn(1).width = 7;
  ws.getColumn(2).width = 34;
  ws.getColumn(3).width = 22;
  ws.getColumn(4).width = 16;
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
  ws.getRow(1).height = 25;
  for (let columna = 1; columna <= 4; columna++) {
    ws.getCell(1, columna).fill = rellenoTitulo;
    ws.getCell(1, columna).border = { top: borde, bottom: borde, left: borde, right: borde };
  }

  ws.mergeCells(2, 1, 2, 4);
  ws.getCell(2, 1).value = hoja.periodo || "";
  ws.getCell(2, 1).font = { bold: true, color: { argb: "FF7A1722" } };
  ws.getCell(2, 1).alignment = { vertical: "middle", horizontal: "left" };
  ws.mergeCells(3, 1, 3, 4);
  ws.getCell(3, 1).value = "Comercializadora Panamericana S. A. (COPASA).";
  ws.getCell(3, 1).font = { italic: true, size: 9, color: { argb: "FF555555" } };
  ws.getCell(3, 1).alignment = { vertical: "middle", horizontal: "left", wrapText: true };
  ws.getRow(2).height = 20;
  ws.getRow(3).height = 22;

  ws.mergeCells(4, 1, 4, 4);
  const encabezadoDatos = ws.getCell(4, 1);
  encabezadoDatos.value = "DATOS DEL COLABORADOR";
  encabezadoDatos.font = { bold: true, size: 9, color: { argb: "FF3F1D22" } };
  encabezadoDatos.fill = rellenoEncabezado;
  encabezadoDatos.alignment = alinearCentro;
  encabezadoDatos.border = { top: borde, bottom: borde, left: borde, right: borde };

  const encabezadosFijos = ["N.º", "NOMBRES Y APELLIDOS", "CARGO", "TOTAL HORAS ACUMULADAS"];
  encabezadosFijos.forEach((texto, indice) => {
    const columna = indice + 1;
    const celda = ws.getCell(5, columna);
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
    celdaGrupo.font = { bold: true, size: 10, color: { argb: "FF3F1D22" } };
    celdaGrupo.fill = rellenoEncabezado;
    celdaGrupo.alignment = alinearCentro;
    celdaGrupo.border = { top: borde, bottom: borde, left: borde, right: borde };

    ["ENTRADA", "SALIDA", "HORAS ACUMULADAS"].forEach((texto, subindice) => {
      const celda = ws.getCell(5, primeraColumna + subindice);
      celda.value = texto;
      celda.font = { bold: true, size: 10, color: { argb: "FF3F1D22" } };
      celda.fill = subindice === 2 ? rellenoHoras : rellenoEncabezado;
      celda.alignment = alinearCentro;
      celda.border = { top: borde, bottom: borde, left: borde, right: borde };
    });
  });

  ws.getRow(4).height = 24;
  ws.getRow(5).height = 30;

  const filaInicial = 6;
  const filas = hoja.filas || [];
  const horasResultado = (valor) => {
    const resultado = valor && typeof valor === "object" && valor.formula
      ? valor.result
      : valor;
    return typeof resultado === "number" ? resultado : 0;
  };
  filas.forEach((datos, indiceFila) => {
    const numeroFila = filaInicial + indiceFila;
    const fila = ws.getRow(numeroFila);
    const rellenoFila = indiceFila % 2 === 1
      ? { type: "pattern", pattern: "solid", fgColor: { argb: COLOR_FRANJA } }
      : { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
    fila.height = 27;

    const valoresFijos = [
      datos["N°"],
      datos["Nombres y apellidos"],
      datos.Cargo,
      null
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

    const celdasHorasDia = fechas.map((_, indiceFecha) => (
      ws.getColumn(7 + indiceFecha * 3).letter + numeroFila
    ));
    const totalHorasAcumuladas = fechas.reduce((total, fecha) => (
      total + horasResultado(datos[fecha.extras])
    ), 0);
    const celdaTotalHoras = fila.getCell(4);
    celdaTotalHoras.value = celdasHorasDia.length
      ? { formula: `SUM(${celdasHorasDia.join(",")})`, result: totalHorasAcumuladas / 24 }
      : 0;
    celdaTotalHoras.numFmt = FORMATO_DURACION_EXCEL;

    fechas.forEach((fecha, indiceFecha) => {
      const primeraColumna = 5 + indiceFecha * 3;
      const claves = [fecha.entrada, fecha.salida, fecha.extras];
      claves.forEach((clave, indiceSubcolumna) => {
        const celda = fila.getCell(primeraColumna + indiceSubcolumna);
        celda.value = normalizarValorExcel(
          datos[clave],
          indiceSubcolumna === 2 ? FORMATO_DURACION_EXCEL : "hh:mm AM/PM"
        );
        celda.font = { size: 10, color: { argb: "FF000000" } };
        celda.fill = indiceSubcolumna === 2 ? rellenoHoras : rellenoFila;
        celda.alignment = alinearCentro;
        celda.border = { top: borde, bottom: borde, left: borde, right: borde };
        if (indiceSubcolumna === 2) celda.numFmt = FORMATO_DURACION_EXCEL;
        else celda.numFmt = "hh:mm AM/PM";
      });

      if (datos._llegadaTardePorFecha?.[indiceFecha]) {
        const celdaEntrada = fila.getCell(primeraColumna);
        celdaEntrada.font = { size: 10, bold: true, color: { argb: "FFB71C1C" } };
        celdaEntrada.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEE2E2" } };
        const notaEntrada = datos._notaLlegadaTardePorFecha?.[indiceFecha];
        if (notaEntrada) celdaEntrada.note = notaEntrada;
      }
      const diasCruce = Number(datos._cruceSalidaPorFecha?.[indiceFecha]) || 0;
      if (diasCruce > 0) {
        const celdaSalida = fila.getCell(primeraColumna + 1);
        celdaSalida.note = diasCruce === 1
          ? "Salida al día siguiente."
          : `Salida ${diasCruce} días después del día de entrada.`;
      }
      if (datos._salidaTempranoPorFecha?.[indiceFecha] && diasCruce === 0) {
        const celdaSalida = fila.getCell(primeraColumna + 1);
        celdaSalida.font = { size: 10, bold: true, color: { argb: "FFB71C1C" } };
        celdaSalida.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEE2E2" } };
        const notaSalida = datos._notaSalidaTempranoPorFecha?.[indiceFecha];
        if (notaSalida) celdaSalida.note = notaSalida;
      }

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

  });

  const filaTotal = ws.getRow(filaInicial + filas.length);
  filaTotal.height = 24;
  filaTotal.getCell(2).value = "TOTAL GENERAL";
  filaTotal.getCell(4).value = filas.length
    ? {
        formula: `SUM(D${filaInicial}:D${filaInicial + filas.length - 1})`,
        result: filas.reduce((total, datos) => total + Number(datos["Total de horas"] || 0), 0) / 24
      }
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
      ? {
          formula: `SUM(${letra}${filaInicial}:${letra}${filaInicial + filas.length - 1})`,
          result: filas.reduce((total, datos) => (
            total + horasResultado(datos[fecha.extras])
          ), 0) / 24
        }
      : 0;
    filaTotal.getCell(columna).numFmt = FORMATO_DURACION_EXCEL;
  });

  ws.autoFilter = {
    from: { row: 5, column: 1 },
    to: { row: 5 + filas.length, column: ultimaColumna }
  };
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  ws.views = [{ state: "frozen", xSplit: 4, ySplit: 5, topLeftCell: "E6" }];
}

function escribirHojaResumenPeriodo(wb, hoja) {
  const columnas = [
    "N°", "Colaborador", "Cargo", "Horas acumuladas", "Horas deducidas",
    "Horas netas", "Horas extra pagadas", "Deducciones salario",
    "Deducciones vacaciones", "Días gozados", "Saldo inicial de horas",
    "Saldo final de horas", "Avisos y observaciones"
  ];
  const ws = wb.addWorksheet(hoja.nombre.slice(0, 31), {
    views: [{ state: "frozen", xSplit: 3, ySplit: 11, topLeftCell: "D12", showGridLines: false }]
  });
  ws.properties.tabColor = { argb: hoja.colorPestana || COLOR_TITULO };
  const filas = hoja.filas || [];
  const filaEncabezado = 11;
  const filaInicial = 12;
  const filaFinal = filaInicial + filas.length - 1;
  const filaTotal = filaInicial + filas.length;
  const borde = { style: "thin", color: { argb: "FFD7C4C7" } };
  const rellenoTitulo = { type: "pattern", pattern: "solid", fgColor: { argb: "FF7A1722" } };
  const rellenoKpi = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4E3E5" } };
  const rellenoKpiValor = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF8F8" } };
  const rellenoEncabezado = { type: "pattern", pattern: "solid", fgColor: { argb: "FF9F2636" } };
  const rellenoFila = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8F9FA" } };
  const formatoDuracion = FORMATO_DURACION_EXCEL;
  const alinearCentro = { horizontal: "center", vertical: "middle", wrapText: true };

  [6, 30, 18, 16, 16, 14, 18, 17, 18, 12, 16, 16, 62]
    .forEach((ancho, indice) => { ws.getColumn(indice + 1).width = ancho; });

  ws.mergeCells(1, 1, 1, columnas.length);
  ws.getCell(1, 1).value = hoja.titulo;
  ws.getCell(1, 1).font = { bold: true, size: 16, color: { argb: "FFFFFFFF" } };
  ws.getCell(1, 1).alignment = { horizontal: "center", vertical: "middle" };
  ws.getRow(1).height = 28;
  ws.mergeCells(2, 1, 2, columnas.length);
  ws.getCell(2, 1).value = hoja.periodo || "";
  ws.getCell(2, 1).font = { bold: true, size: 11, color: { argb: "FF7A1722" } };
  ws.getCell(2, 1).alignment = { horizontal: "center", vertical: "middle" };
  ws.mergeCells(3, 1, 3, columnas.length);
  ws.getCell(3, 1).value = "Comercializadora Panamericana S. A. (COPASA).";
  ws.getCell(3, 1).font = { italic: true, size: 9, color: { argb: "FF555555" } };
  ws.getCell(3, 1).alignment = { horizontal: "left", vertical: "middle", wrapText: true };
  ws.getRow(2).height = 20;
  ws.getRow(3).height = 22;
  for (let columna = 1; columna <= columnas.length; columna++) {
    ws.getCell(1, columna).fill = rellenoTitulo;
    ws.getCell(1, columna).border = { top: borde, bottom: borde, left: borde, right: borde };
  }

  const formulaSumaColumna = (columna) => filas.length
    ? `SUM(${ws.getColumn(columna).letter}${filaInicial}:${ws.getColumn(columna).letter}${filaFinal})`
    : "0";
  const totalColumna = (clave) => filas.reduce((total, fila) => {
    const valor = fila[clave];
    const resultado = valor && typeof valor === "object" && valor.result !== undefined
      ? valor.result
      : valor;
    return total + (typeof resultado === "number" ? resultado : 0);
  }, 0);
  const indicadores = [
    { titulo: "COLABORADORES", columna: 2, formato: "0", resultado: filas.length, formula: filas.length ? `COUNTA(B${filaInicial}:B${filaFinal})` : "0" },
    { titulo: "HORAS ACUMULADAS", columna: 4, formato: formatoDuracion, clave: "Horas acumuladas" },
    { titulo: "DEDUCCIONES DE HORAS", columna: 5, formato: formatoDuracion, clave: "Horas deducidas" },
    { titulo: "HORAS NETAS", columna: 6, formato: formatoDuracion, clave: "Horas netas" },
    { titulo: "HORAS EXTRA PAGADAS", columna: 7, formato: formatoDuracion, clave: "Horas extra pagadas" },
    { titulo: "DEDUCCIONES DE SALARIO", columna: 8, formato: formatoDuracion, clave: "Deducciones salario" },
    { titulo: "DEDUCCIONES DE VACACIONES", columna: 9, formato: formatoDuracion, clave: "Deducciones vacaciones" },
    { titulo: "SALDO DE HORAS AL CIERRE", columna: 12, formato: formatoDuracion, clave: "Saldo final de horas" }
  ];
  indicadores.forEach((indicador, indice) => {
    const filaTitulo = indice < 4 ? 5 : 8;
    const filaValor = filaTitulo + 1;
    const inicioColumna = ((indice % 4) * 3) + 1;
    const finColumna = inicioColumna + 2;
    ws.mergeCells(filaTitulo, inicioColumna, filaTitulo, finColumna);
    ws.mergeCells(filaValor, inicioColumna, filaValor, finColumna);
    for (let columna = inicioColumna; columna <= finColumna; columna++) {
      [filaTitulo, filaValor].forEach((numeroFila) => {
        const celda = ws.getCell(numeroFila, columna);
        celda.fill = numeroFila === filaTitulo ? rellenoKpi : rellenoKpiValor;
        celda.border = { top: borde, bottom: borde, left: borde, right: borde };
      });
    }
    const celdaTitulo = ws.getCell(filaTitulo, inicioColumna);
    celdaTitulo.value = indicador.titulo;
    celdaTitulo.font = { bold: true, size: 9, color: { argb: "FF7A1722" } };
    celdaTitulo.alignment = alinearCentro;
    const celdaValor = ws.getCell(filaValor, inicioColumna);
    const formula = indicador.formula || formulaSumaColumna(indicador.columna);
    const resultado = indicador.resultado ?? totalColumna(indicador.clave);
    celdaValor.value = normalizarValorExcel({ formula, result: resultado }, indicador.formato);
    celdaValor.numFmt = indicador.formato;
    celdaValor.font = { bold: true, size: 15, color: { argb: "FF7A1722" } };
    celdaValor.alignment = alinearCentro;
    ws.getRow(filaTitulo).height = 22;
    ws.getRow(filaValor).height = 27;
  });

  columnas.forEach((texto, indice) => {
    const celda = ws.getCell(filaEncabezado, indice + 1);
    celda.value = texto;
    celda.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    celda.fill = rellenoEncabezado;
    celda.alignment = alinearCentro;
    celda.border = { top: borde, bottom: borde, left: borde, right: borde };
  });
  ws.getRow(filaEncabezado).height = 34;

  const formatos = {
    "Horas acumuladas": formatoDuracion,
    "Horas deducidas": formatoDuracion,
    "Horas netas": formatoDuracion,
    "Horas extra pagadas": formatoDuracion,
    "Deducciones salario": formatoDuracion,
    "Deducciones vacaciones": formatoDuracion,
    "Días gozados": "0",
    "Saldo inicial de horas": formatoDuracion,
    "Saldo final de horas": formatoDuracion
  };
  filas.forEach((datos, indiceFila) => {
    const numeroFila = filaInicial + indiceFila;
    const fila = ws.getRow(numeroFila);
    const aviso = datos["Avisos y observaciones"] || "";
    const avisoEnLineas = String(aviso).split(/\s*\|\s*/).join("\n");
    const lineasAviso = avisoEnLineas.split("\n").reduce(
      (total, linea) => total + Math.max(1, Math.ceil(linea.length / 62)),
      0
    );
    fila.height = aviso ? Math.min(78, Math.max(26, lineasAviso * 14)) : 26;
    columnas.forEach((columna, indiceColumna) => {
      const celda = fila.getCell(indiceColumna + 1);
      const valor = datos[columna];
      const formato = formatos[columna] || "";
      celda.value = columna === "Avisos y observaciones"
        ? avisoEnLineas
        : normalizarValorExcel(valor, formato);
      if (formato) celda.numFmt = formato;
      celda.font = { size: 10, color: { argb: "FF202124" } };
      celda.fill = indiceFila % 2 ? rellenoFila : { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
      celda.alignment = {
        horizontal: columna === "Colaborador" || columna === "Cargo" || columna === "Avisos y observaciones" ? "left" : "center",
        vertical: "middle",
        wrapText: true
      };
      celda.border = { top: borde, bottom: borde, left: borde, right: borde };
      if (columna === "Horas acumuladas") celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5F3E8" } };
      if (columna === "Horas deducidas" || columna === "Deducciones salario" || columna === "Deducciones vacaciones") {
        celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFE9E5" } };
      }
      if (columna === "Horas netas") celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEAF0F7" } };
      if (columna === "Saldo final de horas") celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE6F4F1" } };
      if (columna === "Avisos y observaciones" && aviso) {
        celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF2CC" } };
      }
    });
  });

  const filaTotalExcel = ws.getRow(filaTotal);
  filaTotalExcel.height = 26;
  filaTotalExcel.getCell(2).value = "TOTAL GENERAL";
  columnas.forEach((columna, indice) => {
    const celda = filaTotalExcel.getCell(indice + 1);
    if (formatos[columna]) {
      const letra = ws.getColumn(indice + 1).letter;
      const formula = filas.length
        ? `SUM(${letra}${filaInicial}:${letra}${filaFinal})`
        : "0";
      celda.value = normalizarValorExcel({ formula, result: totalColumna(columna) }, formatos[columna]);
      celda.numFmt = formatos[columna];
    } else if (indice !== 1) {
      celda.value = "";
    }
    celda.font = { bold: true, size: 10, color: { argb: "FF7A1722" } };
    celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4E3E5" } };
    celda.alignment = alinearCentro;
    celda.border = { top: { style: "medium", color: { argb: "FFD62839" } }, bottom: borde, left: borde, right: borde };
  });

  ws.autoFilter = {
    from: { row: filaEncabezado, column: 1 },
    to: { row: filaEncabezado + filas.length, column: columnas.length }
  };
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  ws.views = [{ state: "frozen", xSplit: 3, ySplit: filaEncabezado, topLeftCell: "D12", showGridLines: false }];
}

function escribirHojaHorasExtrasPeriodo(wb, hoja) {
  const ws = wb.addWorksheet(hoja.nombre.slice(0, 31), {
    views: [{ state: "frozen", xSplit: 4, ySplit: 5, topLeftCell: "E6" }]
  });
  ws.properties.tabColor = { argb: hoja.colorPestana || "FFD62839" };

  const fechas = hoja.fechas || [];
  const ultimaColumna = 4 + fechas.length * 3;
  const borde = { style: "thin", color: { argb: "FF7F7F7F" } };
  const rellenoTitulo = { type: "pattern", pattern: "solid", fgColor: { argb: "FF7A1722" } };
  const rellenoEncabezado = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4E3E5" } };
  const rellenoHoras = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF6D9DC" } };
  const alinearCentro = { horizontal: "center", vertical: "middle", wrapText: true };

  ws.getColumn(1).width = 7;
  ws.getColumn(2).width = 34;
  ws.getColumn(3).width = 22;
  ws.getColumn(4).width = 18;
  fechas.forEach((_, indice) => {
    const primeraColumna = 5 + indice * 3;
    ws.getColumn(primeraColumna).width = 14;
    ws.getColumn(primeraColumna + 1).width = 14;
    ws.getColumn(primeraColumna + 2).width = 15;
  });

  ws.mergeCells(1, 1, 1, ultimaColumna);
  ws.getCell(1, 1).value = hoja.titulo;
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: "FFFFFFFF" } };
  ws.getCell(1, 1).alignment = { vertical: "middle", horizontal: "left" };
  for (let columna = 1; columna <= ultimaColumna; columna++) {
    ws.getCell(1, columna).fill = rellenoTitulo;
    ws.getCell(1, columna).border = { top: borde, bottom: borde, left: borde, right: borde };
  }

  ws.mergeCells(2, 1, 2, ultimaColumna);
  ws.getCell(2, 1).value = hoja.periodo || "";
  ws.getCell(2, 1).font = { bold: true, color: { argb: "FF7A1722" } };
  ws.getCell(2, 1).alignment = { vertical: "middle", horizontal: "left" };
  ws.mergeCells(3, 1, 3, ultimaColumna);
  ws.getCell(3, 1).value = "Comercializadora Panamericana S. A. (COPASA).";
  ws.getCell(3, 1).font = { italic: true, size: 9, color: { argb: "FF555555" } };
  ws.getCell(3, 1).alignment = { vertical: "middle", horizontal: "left", wrapText: true };

  ws.mergeCells(4, 1, 4, 4);
  ws.getCell(4, 1).value = "DATOS DEL COLABORADOR";
  ws.getCell(4, 1).font = { bold: true, size: 9, color: { argb: "FF3F1D22" } };
  ws.getCell(4, 1).fill = rellenoEncabezado;
  ws.getCell(4, 1).alignment = alinearCentro;
  ws.getCell(4, 1).border = { top: borde, bottom: borde, left: borde, right: borde };

  ["N.º", "NOMBRES Y APELLIDOS", "CARGO", "TOTAL HORAS EXTRA"].forEach((texto, indice) => {
    const celda = ws.getCell(5, indice + 1);
    celda.value = texto;
    celda.font = { bold: true, size: 10, color: { argb: "FF3F1D22" } };
    celda.fill = indice === 3 ? rellenoHoras : rellenoEncabezado;
    celda.alignment = alinearCentro;
    celda.border = { top: borde, bottom: borde, left: borde, right: borde };
  });

  fechas.forEach((fecha, indice) => {
    const primeraColumna = 5 + indice * 3;
    ws.mergeCells(4, primeraColumna, 4, primeraColumna + 2);
    const fechaActual = new Date(`${fecha.fecha}T00:00:00`);
    const celdaGrupo = ws.getCell(4, primeraColumna);
    celdaGrupo.value = `${DIAS_SEMANA[fechaActual.getDay()]} - ${String(fechaActual.getDate()).padStart(2, "0")}/${String(fechaActual.getMonth() + 1).padStart(2, "0")}/${fechaActual.getFullYear()}`;
    celdaGrupo.font = { bold: true, size: 10, color: { argb: "FF3F1D22" } };
    celdaGrupo.fill = rellenoEncabezado;
    celdaGrupo.alignment = alinearCentro;
    celdaGrupo.border = { top: borde, bottom: borde, left: borde, right: borde };

    ["ENTRADA", "SALIDA", "HORAS EXTRA"].forEach((texto, subindice) => {
      const celda = ws.getCell(5, primeraColumna + subindice);
      celda.value = texto;
      celda.font = { bold: true, size: 10, color: { argb: "FF3F1D22" } };
      celda.fill = subindice === 2 ? rellenoHoras : rellenoEncabezado;
      celda.alignment = alinearCentro;
      celda.border = { top: borde, bottom: borde, left: borde, right: borde };
    });
  });
  ws.getRow(4).height = 24;
  ws.getRow(5).height = 30;

  const filaInicial = 6;
  const filas = hoja.filas || [];
  filas.forEach((datos, indiceFila) => {
    const numeroFila = filaInicial + indiceFila;
    const fila = ws.getRow(numeroFila);
    const rellenoFila = indiceFila % 2 === 1
      ? { type: "pattern", pattern: "solid", fgColor: { argb: COLOR_FRANJA } }
      : { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
    fila.height = 27;

    [datos["N°"], datos["Nombres y apellidos"], datos.Cargo, datos["Total horas extra"]].forEach((valor, indice) => {
      const celda = fila.getCell(indice + 1);
      celda.value = normalizarValorExcel(valor, indice === 3 ? FORMATO_DURACION_EXCEL : "");
      if (indice === 3) celda.numFmt = FORMATO_DURACION_EXCEL;
      celda.font = { size: 10, color: { argb: "FF000000" } };
      celda.fill = indice === 3 ? rellenoHoras : rellenoFila;
      celda.alignment = { horizontal: indice === 1 ? "left" : "center", vertical: "middle", wrapText: true };
      celda.border = { top: borde, bottom: borde, left: borde, right: borde };
    });

    fechas.forEach((fecha, indiceFecha) => {
      const primeraColumna = 5 + indiceFecha * 3;
      [fecha.entrada, fecha.salida, fecha.extras].forEach((clave, indiceSubcolumna) => {
        const celda = fila.getCell(primeraColumna + indiceSubcolumna);
        const formato = indiceSubcolumna === 2 ? FORMATO_DURACION_EXCEL : "hh:mm AM/PM";
        celda.value = normalizarValorExcel(datos[clave], formato);
        celda.numFmt = formato;
        celda.font = { size: 10, color: { argb: "FF000000" } };
        celda.fill = indiceSubcolumna === 2 ? rellenoHoras : rellenoFila;
        celda.alignment = alinearCentro;
        celda.border = { top: borde, bottom: borde, left: borde, right: borde };
      });

      if (datos[`_${fecha.entrada}LlegadaTarde`] && datos[fecha.entrada] !== "") {
        const celdaEntrada = fila.getCell(primeraColumna);
        celdaEntrada.font = { size: 10, bold: true, color: { argb: "FFB71C1C" } };
        celdaEntrada.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEE2E2" } };
        const notaEntrada = datos[`_${fecha.entrada}NotaLlegadaTarde`];
        if (notaEntrada) celdaEntrada.note = notaEntrada;
      }
      const diasCruce = Number(datos[`_${fecha.salida}CruceDias`] || 0);
      if (diasCruce > 0) {
        const celdaSalida = fila.getCell(primeraColumna + 1);
        celdaSalida.note = diasCruce === 1
          ? "Salida al día siguiente."
          : `Salida ${diasCruce} días después del día de entrada.`;
      }
      if (datos[`_${fecha.salida}SalidaTemprano`] && datos[fecha.salida] !== "" && diasCruce === 0) {
        const celdaSalida = fila.getCell(primeraColumna + 1);
        celdaSalida.font = { size: 10, bold: true, color: { argb: "FFB71C1C" } };
        celdaSalida.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEE2E2" } };
        const notaSalida = datos[`_${fecha.salida}NotaSalidaTemprano`];
        if (notaSalida) celdaSalida.note = notaSalida;
      }
    });
  });

  const filaTotal = filaInicial + filas.length;
  const filaTotalExcel = ws.getRow(filaTotal);
  filaTotalExcel.height = 24;
  filaTotalExcel.getCell(2).value = "TOTAL GENERAL";
  for (let columna = 1; columna <= ultimaColumna; columna++) {
    const celda = filaTotalExcel.getCell(columna);
    celda.font = { bold: true, size: 10, color: { argb: "FF7F1D1D" } };
    celda.fill = rellenoHoras;
    celda.border = { top: { style: "medium", color: { argb: "FFD62839" } }, bottom: borde, left: borde, right: borde };
    celda.alignment = alinearCentro;
  }
  filaTotalExcel.getCell(4).value = filas.length
    ? { formula: `SUM(D${filaInicial}:D${filaTotal - 1})`, result: filas.reduce((total, datos) => total + Number(datos["Total horas extra"] || 0), 0) / 24 }
    : 0;
  filaTotalExcel.getCell(4).numFmt = FORMATO_DURACION_EXCEL;
  fechas.forEach((fecha, indiceFecha) => {
    const columna = 7 + indiceFecha * 3;
    const letra = ws.getColumn(columna).letter;
    filaTotalExcel.getCell(columna).value = filas.length
      ? { formula: `SUM(${letra}${filaInicial}:${letra}${filaTotal - 1})`, result: filas.reduce((total, datos) => total + Number(datos[fecha.extras] || 0), 0) / 24 }
      : 0;
    filaTotalExcel.getCell(columna).numFmt = FORMATO_DURACION_EXCEL;
  });

  ws.autoFilter = {
    from: { row: 5, column: 1 },
    to: { row: 5 + filas.length, column: ultimaColumna }
  };
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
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
  wb.creator = "Comercializadora Panamericana S. A. (COPASA)";
  wb.lastModifiedBy = "Comercializadora Panamericana S. A. (COPASA)";
  wb.created = new Date();
  // El sistema 1904 permite mostrar saldos de duración negativos en Excel.
  wb.properties.date1904 = true;
  wb.calcProperties.fullCalcOnLoad = true;

  hojas.forEach((hoja) => {
    if (hoja.tipo === "asistencia-periodo") {
      escribirHojaAsistenciaPeriodo(wb, hoja);
      return;
    }
    if (hoja.tipo === "horas-extras-periodo") {
      escribirHojaHorasExtrasPeriodo(wb, hoja);
      return;
    }
    if (hoja.tipo === "resumen-periodo") {
      escribirHojaResumenPeriodo(wb, hoja);
      return;
    }

    const { nombre, titulo } = hoja;
    const esAcumulado = nombre === "Reporte de Acumulado" || nombre === "Reporte de horas acumuladas";
    const esDeducido = nombre === "Reporte de horas deducidos" || nombre === "Reporte de horas deducidas";
    const filas = hoja.filas && hoja.filas.length ? hoja.filas : [{ "Sin datos": "Sin registros en este periodo" }];
    const filaModelo = filas.find((f) => !f._especial) || filas[0];
    const columnas = hoja.columnas || Object.keys(filaModelo).filter((k) => k !== "_especial" && !k.startsWith("_"));
    const especialDesde = hoja.especialDesde ?? 2;

    const vistas = [{ state: "frozen", ySplit: titulo ? 2 : 1 }];
    if (esAcumulado || esDeducido) {
      vistas[0].xSplit = 3;
      vistas[0].topLeftCell = `D${titulo ? 3 : 2}`;
    }
    const ws = wb.addWorksheet(nombre.slice(0, 31), { views: vistas });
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
      celdaTitulo.font = {
        bold: true,
        size: 14,
        color: { argb: esAcumulado || esDeducido ? "FFFFFFFF" : COLOR_TITULO }
      };
      celdaTitulo.alignment = { horizontal: "center", vertical: "middle" };
      if (esAcumulado || esDeducido) {
        for (let columna = 1; columna <= columnas.length; columna++) {
          const celda = filaTitulo.getCell(columna);
          celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF7A1722" } };
          celda.border = bordeSegunPosicion({ arriba: true, izquierda: columna === 1, derecha: columna === columnas.length });
        }
      }
      filaTitulo.height = 30;
      filaActual = 2;
    }

    // Encabezado
    const filaEncabezado = ws.getRow(filaActual);
    const numeroFilaEncabezado = filaActual;
    columnas.forEach((c, i) => {
      const cell = filaEncabezado.getCell(i + 1);
      cell.value = c;
      cell.font = { bold: true, size: 11, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: esAcumulado || esDeducido ? "FF9F2636" : COLOR_ENCABEZADO }
      };
      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      cell.border = bordeSegunPosicion({ arriba: !titulo, izquierda: i === 0, derecha: i === ultimaColumna });
    });
    filaEncabezado.height = 36;
    filaActual++;

    filas.forEach((fila, indiceDatos) => {
      const filaExcel = ws.getRow(filaActual);
      filaExcel.height = 26;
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
          if (esAcumulado) {
            const valorNumerico = typeof valor === "object" && valor !== null ? valor.result : valor;
            const rellenosResumen = {
              "Saldo inicial": "FFEAF0F7",
              "Ganado en periodo": "FFE5F3E8",
              "Gastado en periodo": "FFFFE9E5",
              "Días disponibles": "FFE6F4F1",
              "Días gozados en periodo": "FFF2ECFA"
            };
            if (c === "Saldo final") {
              const negativo = typeof valorNumerico === "number" && valorNumerico < 0;
              cell.fill = {
                type: "pattern",
                pattern: "solid",
                fgColor: { argb: negativo ? "FFFCE0E0" : "FFE5F3E8" }
              };
              if (negativo) cell.font = { size: 11, bold: true, color: { argb: "FFB71C1C" } };
            } else if (rellenosResumen[c]) {
              cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: rellenosResumen[c] } };
            } else if (/^\d{1,2}-[a-z]{3}(?:-\d{4})?$/i.test(c)) {
              cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F8F5" } };
            }
          } else if (esDeducido) {
            const esColumnaDia = i >= 3 && c !== "Total periodo";
            const valorNumerico = typeof valor === "object" && valor !== null ? valor.result : valor;
            if (c === "Total periodo") {
              cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7DDE0" } };
              cell.font = { size: 11, bold: true, color: { argb: "FF7A1722" } };
            } else if (esColumnaDia && typeof valorNumerico === "number" && valorNumerico > 0) {
              cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFE9E5" } };
              cell.font = { size: 11, bold: true, color: { argb: "FF9F2636" } };
            } else if (esColumnaDia && typeof valor === "string" && valor && valor !== "—") {
              cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF4D6" } };
            }
          }
          if (c === "Entrada" && fila._llegadaTarde) {
            cell.font = { size: 11, bold: true, color: { argb: "FFB71C1C" } };
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEE2E2" } };
            if (fila._notaLlegadaTarde) cell.note = fila._notaLlegadaTarde;
          }
          if (c === "Salida" && fila._salidaTemprano) {
            cell.font = { size: 11, bold: true, color: { argb: "FFB71C1C" } };
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEE2E2" } };
            if (fila._notaSalidaTemprano) cell.note = fila._notaSalidaTemprano;
          }
        });
      }
      filaActual++;
    });

    if (hoja.totalFila) {
      const filaTotal = ws.getRow(filaActual);
      filaTotal.height = 28;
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

    if (esAcumulado || esDeducido) {
      ws.getColumn(1).width = 7;
      ws.getColumn(2).width = 34;
      ws.getColumn(3).width = 22;
      if (esAcumulado) {
        for (let columna = 4; columna <= 9; columna++) ws.getColumn(columna).width = 18;
        for (let columna = 10; columna <= columnas.length; columna++) {
          if (!hoja.columnasOcultas?.includes(columnas[columna - 1])) ws.getColumn(columna).width = 13;
        }
      } else {
        for (let columna = 4; columna <= columnas.length; columna++) {
          if (!hoja.columnasOcultas?.includes(columnas[columna - 1])) ws.getColumn(columna).width = 13;
        }
        ws.getColumn(columnas.length).width = 17;
      }
      ws.autoFilter = {
        from: { row: numeroFilaEncabezado, column: 1 },
        to: { row: numeroFilaEncabezado + filas.length, column: columnas.length }
      };
      ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    }
  });

  configurarZoomExcel(wb);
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

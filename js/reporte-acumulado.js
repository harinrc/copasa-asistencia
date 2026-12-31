// Reporte de horas acumuladas día por día (pestaña "Reporte de Acumulado" del Excel).
import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, doc, onSnapshot, query, orderBy
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { formatoHHMM, formatoDiasHoras, formatoFechaDMY, ordenarEmpleados, coincideBusqueda, minutosSinAlmuerzo } from "./formato.js";
import {
  exportarExcelBonito, FORMATO_DURACION_EXCEL, formulaSumaDuraciones, etiquetasFechasExcel
} from "./excel-export.js";

let empleados = [];
let registros = [];
let temporadas = [];
let feriados = [];
let horario = { entrada: "08:00", salida: "17:00", entradaSabado: "08:00", salidaSabado: "12:00" };

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

onAuthStateChanged(auth, (user) => {
  if (!user) {
    window.location.replace("login.html");
    return;
  }
  document.getElementById("user-email").textContent = user.email;
  iniciarListeners();
});

document.getElementById("logout-btn").addEventListener("click", () => signOut(auth));

function iniciarListeners() {
  onSnapshot(collection(db, "empleados"), (snap) => {
    empleados = ordenarEmpleados(snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(e => e.activo !== false));
    renderGrid();
  });
  onSnapshot(query(collection(db, "registros"), orderBy("fecha", "desc")), (snap) => {
    registros = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderGrid();
  });
  onSnapshot(query(collection(db, "temporadas"), orderBy("fechaInicio", "desc")), (snap) => {
    temporadas = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderGrid();
  });
  onSnapshot(collection(db, "feriados"), (snap) => {
    feriados = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderGrid();
  });
  onSnapshot(doc(db, "config", "horario"), (snap) => {
    if (snap.exists()) {
      horario = {
        entrada: snap.data().entrada || "08:00",
        salida: snap.data().salida || "17:00",
        entradaSabado: snap.data().entradaSabado || "08:00",
        salidaSabado: snap.data().salidaSabado || "12:00"
      };
    }
    renderGrid();
  });
}

document.getElementById("fecha-inicio").addEventListener("change", renderGrid);
document.getElementById("fecha-fin").addEventListener("change", renderGrid);

function getRangoFechas() {
  return {
    desde: document.getElementById("fecha-inicio").value || null,
    hasta: document.getElementById("fecha-fin").value || null
  };
}

function listarFechas(desde, hasta) {
  const fechas = [];
  let actual = new Date(`${desde}T00:00:00`);
  const fin = new Date(`${hasta}T00:00:00`);
  while (actual <= fin) {
    fechas.push(`${actual.getFullYear()}-${String(actual.getMonth() + 1).padStart(2, "0")}-${String(actual.getDate()).padStart(2, "0")}`);
    actual.setDate(actual.getDate() + 1);
  }
  return fechas;
}

function etiquetaFecha(fechaStr) {
  const [, mes, dia] = fechaStr.split("-").map(Number);
  return `${dia}-${MESES_CORTOS[mes - 1]}`;
}

function toMinutos(hhmm) {
  if (!hhmm) return null;
  if (typeof hhmm === "number") return round2(hhmm) * 60;
  const partes = String(hhmm).trim().split(":");
  if (partes.length < 2) return null;
  const hora = Number(partes[0]);
  const minuto = Number(partes[1]);
  if (!Number.isFinite(hora) || !Number.isFinite(minuto)) return null;
  return hora * 60 + (minuto || 0);
}
function round2(n) { return Math.round(n * 100) / 100; }
function calculoSeguro(nombre, fn, valorFallback = 0) {
  try {
    const valor = fn();
    if (typeof valor === "number") return Number.isFinite(valor) ? valor : valorFallback;
    return valor == null ? valorFallback : valor;
  } catch (error) {
    console.error(`Error al calcular ${nombre}:`, error);
    return valorFallback;
  }
}
function esTemporada(fecha) {
  return temporadas.some(t =>
    t.activa &&
    fecha >= t.fechaInicio &&
    (!t.fechaFin || fecha <= t.fechaFin)
  );
}
function esGuardadaComoExtraPagada(r) {
  return (r.horasExtraPagadas || 0) > 0 &&
    (r.horasAcumuladasEntrada || 0) === 0 &&
    (r.horasAcumuladasSalidas || 0) === 0;
}
function gananciaBanco(r) {
  if (r.tipo === "normal") {
    const especial = feriados.some(f => f.fecha === r.fecha) || new Date(`${r.fecha}T00:00:00`).getDay() === 0;
    const entrada = toMinutos(r.horaEntrada);
    let salida = toMinutos(r.horaSalida);
    if (especial) {
      if (r.modoDiaEspecial === "banco") {
        if (entrada == null || salida == null) {
          return round2((r.horasAcumuladasEntrada || 0) + (r.horasAcumuladasSalidas || 0));
        }
        const dias = Number(r.diasDespuesSalida) || 0;
        salida += dias * 24 * 60;
        if (dias === 0 && salida < entrada) salida += 24 * 60;
        return round2(Math.max(0, salida - entrada) / 60);
      }
      return 0;
    }
    if (esTemporada(r.fecha) || esGuardadaComoExtraPagada(r)) return 0;
    if (entrada == null || salida == null) {
      return round2((r.horasAcumuladasEntrada || 0) + (r.horasAcumuladasSalidas || 0));
    }
    const esSabado = new Date(`${r.fecha}T00:00:00`).getDay() === 6;
    const entradaEsperada = toMinutos(esSabado ? horario.entradaSabado : horario.entrada);
    const salidaEsperada = toMinutos(esSabado ? horario.salidaSabado : horario.salida);
    const dias = Number(r.diasDespuesSalida) || 0;
    salida += dias * 24 * 60;
    if (dias === 0 && salida < entrada) salida += 24 * 60;
    const recalculadas = round2((Math.max(0, entradaEsperada - entrada) + Math.max(0, salida - salidaEsperada)) / 60);
    if (recalculadas > 0) return recalculadas;
    return round2((r.horasAcumuladasEntrada || 0) + (r.horasAcumuladasSalidas || 0));
  }
  if (r.modoDiaEspecial === "banco") {
    return round2((r.horasAcumuladasEntrada || 0) + (r.horasAcumuladasSalidas || 0));
  }
  if (esTemporada(r.fecha)) return 0;
  return round2((r.horasAcumuladasEntrada || 0) + (r.horasAcumuladasSalidas || 0));
}
function deduccionBanco(r) {
  if (r.coberturaTardanza === "acumulado") {
    const entrada = toMinutos(r.horaEntrada);
    let salida = toMinutos(r.horaSalida);
    if (entrada == null || salida == null) return 0;
    const especial = feriados.some(f => f.fecha === r.fecha) || new Date(`${r.fecha}T00:00:00`).getDay() === 0;
    if (especial) return 0;
    const dias = Number(r.diasDespuesSalida) || 0;
    salida += dias * 24 * 60;
    if (dias === 0 && salida < entrada) salida += 24 * 60;
    const esSabado = new Date(`${r.fecha}T00:00:00`).getDay() === 6;
    const entradaEsperada = toMinutos(esSabado ? horario.entradaSabado : horario.entrada);
    const salidaEsperada = toMinutos(esSabado ? horario.salidaSabado : horario.salida);
    return round2((
      minutosSinAlmuerzo(entradaEsperada, entrada, entradaEsperada, salidaEsperada) +
      minutosSinAlmuerzo(salida, salidaEsperada, entradaEsperada, salidaEsperada)
    ) / 60);
  }
  if ((r.horasDeducidasBanco || 0) > 0) return round2(r.horasDeducidasBanco);
  if (r.tipo === "a_cuenta_acumulado") return 8;
  return 0;
}

function celdaAcumulado(reg) {
  if (!reg) return { texto: "—", clase: "celda-vacia" };
  switch (reg.tipo) {
    case "subsidio": return { texto: "SUB", clase: "celda-especial" };
    case "falta": return { texto: "FALTA", clase: "celda-especial" };
    case "permiso": return { texto: "PERMISO AUTORIZADO", clase: "celda-especial" };
    case "vacaciones": return { texto: "VAC", clase: "celda-especial" };
    case "sucursal_fosforera": return { texto: "SUC. FOSFORERA", clase: "celda-especial" };
    case "a_cuenta_acumulado": return { texto: "—", clase: "celda-vacia" };
    default: {
      const g = gananciaBanco(reg);
      return g > 0 ? { texto: formatoHHMM(g), clase: "celda-normal" } : { texto: "—", clase: "celda-vacia" };
    }
  }
}

function calcularBancoEmpleado(emp, hasta = null) {
  if (hasta && emp.saldoInicialFecha && hasta < emp.saldoInicialFecha) return 0;
  const relevantes = registros.filter(r =>
    r.employeeId === emp.id &&
    (!emp.saldoInicialFecha || r.fecha >= emp.saldoInicialFecha) &&
    (!hasta || r.fecha <= hasta)
  );
  const ganado = relevantes.reduce((a, r) => a + gananciaBanco(r), 0);
  const gastado = relevantes.reduce((a, r) => a + deduccionBanco(r), 0);
  const saldoInicial = !hasta || !emp.saldoInicialFecha || hasta >= emp.saldoInicialFecha
    ? (emp.saldoInicialHoras || 0)
    : 0;
  return round2(saldoInicial + ganado - gastado);
}

function calcularSaldoBancoInicioPeriodo(emp, desde, hasta = null) {
  if (!desde) return emp.saldoInicialHoras || 0;
  if (emp.saldoInicialFecha && desde < emp.saldoInicialFecha) {
    if (hasta && hasta < emp.saldoInicialFecha) return 0;
    return emp.saldoInicialHoras || 0;
  }
  const anteriores = registros.filter(r =>
    r.employeeId === emp.id &&
    r.fecha < desde &&
    (!emp.saldoInicialFecha || r.fecha >= emp.saldoInicialFecha)
  );
  return round2(
    (emp.saldoInicialHoras || 0) +
    anteriores.reduce((total, r) => total + gananciaBanco(r) - deduccionBanco(r), 0)
  );
}

function renderGridCalculado() {
  const tabla = document.getElementById("grid-acumulado");
  const thead = tabla.querySelector("thead tr");
  const tbody = tabla.querySelector("tbody");
  const { desde, hasta } = getRangoFechas();
  if (!desde || !hasta) {
    thead.innerHTML = "<th>N°</th><th>Empleado</th><th>Cargo</th>";
    tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;padding:1rem;">Seleccione las fechas “Desde” y “Hasta”.</td></tr>';
    return;
  }
  let fechas;
  try {
    fechas = listarFechas(desde, hasta);
  } catch (error) {
    console.error("Error al construir el rango acumulado:", error);
    tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:#b71c1c;padding:1rem;">No se pudo construir el rango de fechas.</td></tr>';
    return;
  }
  const columnasResumen = ["Saldo al inicio", "Ganado periodo", "Gastado periodo", "Saldo al cierre", "Días disp.", "Neto periodo"];
  const busqueda = document.getElementById("buscar-acumulado")?.value || "";
  const empleadosFiltrados = empleados.filter(emp => coincideBusqueda(emp.nombre, busqueda) || coincideBusqueda(emp.cargo, busqueda));
  const registrosPeriodo = registros.filter(r => r?.fecha >= desde && r?.fecha <= hasta);
  const estado = document.getElementById("estado-acumulado");
  if (estado) {
    estado.textContent = `${empleadosFiltrados.length} empleados activos · ${registrosPeriodo.length} registros en el rango · ${fechas.length} días incluidos.`;
  }

  thead.innerHTML = `<th>N°</th><th>Empleado</th><th>Cargo</th>${columnasResumen.map(c => `<th>${c}</th>`).join("")}${fechas.map(f => `<th>${etiquetaFecha(f)}</th>`).join("")}`;

  tbody.innerHTML = "";
  empleadosFiltrados
    .forEach((emp, indice) => {
    const propios = registros.filter(r => r?.employeeId === emp.id);
    if (!emp?.id) return;
    const enPeriodo = propios.filter(r =>
      r.fecha >= fechas[0] &&
      r.fecha <= fechas[fechas.length - 1] &&
      (!emp.saldoInicialFecha || r.fecha >= emp.saldoInicialFecha)
    );
    const ganadoPeriodo = round2(enPeriodo.reduce((a, r) => a + calculoSeguro("ganancia acumulada", () => gananciaBanco(r)), 0));
    const gastadoPeriodo = round2(enPeriodo.reduce((a, r) => a + calculoSeguro("deducción acumulada", () => deduccionBanco(r)), 0));
    const saldoInicialPeriodo = calculoSeguro("saldo inicial acumulado", () => calcularSaldoBancoInicioPeriodo(emp, fechas[0], fechas[fechas.length - 1]));
    const saldoTotal = calculoSeguro("saldo acumulado", () => calcularBancoEmpleado(emp, fechas[fechas.length - 1]));
    const netoPeriodo = round2(ganadoPeriodo - gastadoPeriodo);
    const resumenHtml = `
      <td class="resumen">${formatoHHMM(saldoInicialPeriodo)}</td>
      <td class="resumen">${formatoHHMM(ganadoPeriodo)}</td>
      <td class="resumen">${formatoHHMM(gastadoPeriodo)}</td>
      <td class="resumen">${formatoHHMM(saldoTotal)}</td>
      <td class="resumen">${formatoDiasHoras(saldoTotal)}</td>
      <td class="resumen">${formatoHHMM(netoPeriodo)}</td>`;

    const celdas = fechas.map(f => {
      const reg = propios.find(r => r.fecha === f);
      if (emp.saldoInicialFecha && f < emp.saldoInicialFecha) {
        return `<td class="celda-vacia">—</td>`;
      }
      const celda = calculoSeguro("celda acumulada", () => celdaAcumulado(reg), { texto: "—", clase: "celda-vacia" });
      return `<td class="${celda.clase}">${celda.texto}</td>`;
    }).join("");

    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${indice + 1}</td><td>${escapeHtml(emp.nombre)}</td><td>${escapeHtml(emp.cargo || "")}</td>${resumenHtml}${celdas}`;
    tbody.appendChild(tr);
  });

  const totalesDia = fechas.map(fecha => {
    return registros
      .filter(r => r.fecha === fecha)
      .reduce((total, r) => {
        const emp = empleados.find(e => e.id === r.employeeId);
        return emp?.saldoInicialFecha && fecha < emp.saldoInicialFecha
          ? total
          : total + calculoSeguro("ganancia diaria acumulada", () => gananciaBanco(r));
      }, 0);
  });
  const totalGeneral = round2(totalesDia.reduce((total, horas) => total + horas, 0));
  const netoGeneral = round2(empleados.reduce((total, emp) => {
    const periodo = registros.filter(r =>
      r.employeeId === emp.id &&
      r.fecha >= fechas[0] &&
      r.fecha <= fechas[fechas.length - 1] &&
      (!emp.saldoInicialFecha || r.fecha >= emp.saldoInicialFecha)
    );
    return total + periodo.reduce((saldo, r) =>
      saldo +
      calculoSeguro("ganancia neta acumulada", () => gananciaBanco(r)) -
      calculoSeguro("deducción neta acumulada", () => deduccionBanco(r)), 0);
  }, 0));
  const tfoot = tabla.querySelector("tfoot") || tabla.createTFoot();
  tfoot.innerHTML = `
    <tr>
      <td></td>
      <td>TOTAL</td>
      <td></td>
      ${columnasResumen.map((columna, indice) => {
        if (indice === 5) return `<td>${formatoHHMM(netoGeneral)}</td>`;
        if (indice === 1) return `<td>${formatoHHMM(totalGeneral)}</td>`;
        return "<td></td>";
      }).join("")}
      ${totalesDia.map(horas => `<td>${horas > 0 ? formatoHHMM(round2(horas)) : "—"}</td>`).join("")}
    </tr>`;
}

function renderGrid() {
  try {
    renderGridCalculado();
  } catch (error) {
    console.error("Error al renderizar reporte acumulado:", error);
    const tabla = document.getElementById("grid-acumulado");
    if (tabla) {
      const thead = tabla.querySelector("thead tr");
      const tbody = tabla.querySelector("tbody");
      if (thead) thead.innerHTML = "<th>N°</th><th>Empleado</th><th>Cargo</th>";
      if (tbody) tbody.innerHTML = `<tr><td colspan="3" style="text-align:center;color:#b71c1c;padding:1rem;">No se pudo cargar el reporte: ${escapeHtml(error?.message || "error desconocido")}.</td></tr>`;
    }
  }
}
document.getElementById("buscar-acumulado").addEventListener("input", renderGrid);

// ---------------- Exportar a Excel ----------------
document.getElementById("btn-exportar").addEventListener("click", async () => {
  const btn = document.getElementById("btn-exportar");
  const { desde, hasta } = getRangoFechas();
  if (!desde || !hasta) return alert("Elige un rango de fechas primero.");
  const fechas = listarFechas(desde, hasta);
  const etiquetasFechas = etiquetasFechasExcel(fechas);

  function letraColumna(numero) {
    let letra = "";
    while (numero > 0) {
      const resto = (numero - 1) % 26;
      letra = String.fromCharCode(65 + resto) + letra;
      numero = Math.floor((numero - 1) / 26);
    }
    return letra;
  }
  const filaInicial = 3;
  const primeraFechaColumna = 9;
  const ultimaFechaColumna = primeraFechaColumna + fechas.length - 1;
  const columnaNetoPeriodo = ultimaFechaColumna + 1;
  const columnaGastadoOculta = ultimaFechaColumna + 2;
  const columnaAjusteOculta = ultimaFechaColumna + 3;
  const filas = empleados.map((emp, indice) => {
    const propios = registros.filter(r => r.employeeId === emp.id);
    const enPeriodo = propios.filter(r =>
      r.fecha >= desde &&
      r.fecha <= hasta &&
      (!emp.saldoInicialFecha || r.fecha >= emp.saldoInicialFecha)
    );
    const saldoInicialPeriodo = calcularSaldoBancoInicioPeriodo(emp, desde, hasta);
    const saldoTotal = calcularBancoEmpleado(emp, hasta);
    const filaExcel = filaInicial + indice;
    const gastadoPeriodo = round2(enPeriodo.reduce((a, r) => a + deduccionBanco(r), 0));
    const ganadoPeriodo = round2(enPeriodo.reduce((a, r) => a + gananciaBanco(r), 0));
    const netoPeriodo = round2(ganadoPeriodo - gastadoPeriodo);
    const fila = {
      "N°": indice + 1,
      "Empleado": emp.nombre,
      "Cargo": emp.cargo || "",
      "Saldo inicial": saldoInicialPeriodo,
      "Ganado periodo": {
        formula: formulaSumaDuraciones(`${letraColumna(primeraFechaColumna)}${filaExcel}:${letraColumna(ultimaFechaColumna)}${filaExcel}`),
        result: ganadoPeriodo
      },
      "Gastado periodo": {
        formula: `${letraColumna(columnaGastadoOculta)}${filaExcel}`,
        result: gastadoPeriodo
      },
      "Saldo final": {
        formula: `ROUND((D${filaExcel}+E${filaExcel}-F${filaExcel}+${letraColumna(columnaAjusteOculta)}${filaExcel})*24,2)/24`,
        result: saldoTotal
      },
      "Días disponibles": formatoDiasHoras(saldoTotal),
      "Neto periodo": {
        formula: `ROUND((E${filaExcel}-F${filaExcel})*24,2)/24`,
        result: netoPeriodo
      },
      "_GastadoPeriodo": gastadoPeriodo,
      "_AjusteFueraPeriodo": round2(saldoTotal - (saldoInicialPeriodo + ganadoPeriodo - gastadoPeriodo))
    };
    fechas.forEach((f, indiceFecha) => {
      const etiqueta = etiquetasFechas[indiceFecha];
      const reg = propios.find(r => r.fecha === f);
      if (!reg || (emp.saldoInicialFecha && f < emp.saldoInicialFecha)) {
        fila[etiqueta] = "";
      } else if (["subsidio", "falta", "permiso", "vacaciones", "a_cuenta_acumulado", "sucursal_fosforera"].includes(reg.tipo)) {
        fila[etiqueta] = celdaAcumulado(reg).texto;
      } else {
        fila[etiqueta] = gananciaBanco(reg);
      }
    });
    return fila;
  });
  const totalFila = {
    "N°": "",
    "Empleado": "TOTAL",
    "Cargo": "",
    "Saldo inicial": round2(filas.reduce((total, fila) => total + (fila["Saldo inicial"] || 0), 0)),
    "Ganado periodo": {
      formula: formulaSumaDuraciones(`E${filaInicial}:E${Math.max(filaInicial, filaInicial + filas.length - 1)}`),
      result: round2(filas.reduce((total, fila) => total + (fila["Ganado periodo"]?.result || 0), 0))
    },
    "Gastado periodo": {
      formula: formulaSumaDuraciones(`F${filaInicial}:F${Math.max(filaInicial, filaInicial + filas.length - 1)}`),
      result: round2(filas.reduce((total, fila) => total + (fila["Gastado periodo"]?.result || 0), 0))
    },
    "Saldo final": {
      formula: formulaSumaDuraciones(`G${filaInicial}:G${Math.max(filaInicial, filaInicial + filas.length - 1)}`),
      result: round2(filas.reduce((total, fila) => total + (fila["Saldo final"]?.result || 0), 0))
    },
    "Días disponibles": "",
    "Neto periodo": {
      formula: `SUM(${letraColumna(columnaNetoPeriodo)}${filaInicial}:${letraColumna(columnaNetoPeriodo)}${Math.max(filaInicial, filaInicial + filas.length - 1)})`,
      result: round2(filas.reduce((total, fila) => total + (fila["Neto periodo"]?.result || 0), 0))
    },
    "_GastadoPeriodo": "",
    "_AjusteFueraPeriodo": round2(filas.reduce((total, fila) => total + fila._AjusteFueraPeriodo, 0))
  };
  fechas.forEach((fecha, indiceFecha) => {
    const etiqueta = etiquetasFechas[indiceFecha];
    const columna = primeraFechaColumna + indiceFecha;
    const totalDia = round2(filas.reduce((total, fila) => (
      total + (typeof fila[etiqueta] === "number" ? fila[etiqueta] : 0)
    ), 0));
    totalFila[etiqueta] = {
      formula: formulaSumaDuraciones(`${letraColumna(columna)}${filaInicial}:${letraColumna(columna)}${Math.max(filaInicial, filaInicial + filas.length - 1)}`),
      result: totalDia
    };
  });

  const textoOriginal = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Generando...";
  try {
    await exportarExcelBonito(
      [{
        nombre: "Control de horas - Acumulado",
        titulo: `REPORTE DE HORAS ACUMULADAS DEL ${formatoFechaDMY(desde)} AL ${formatoFechaDMY(hasta)}.`,
        filas,
        columnas: [
          "N°", "Empleado", "Cargo", "Saldo inicial", "Ganado periodo",
          "Gastado periodo", "Saldo final", "Días disponibles",
          ...etiquetasFechas, "Neto periodo",
          "_GastadoPeriodo", "_AjusteFueraPeriodo"
        ],
        columnasOcultas: ["_GastadoPeriodo", "_AjusteFueraPeriodo"],
        formatos: {
          "Saldo inicial": FORMATO_DURACION_EXCEL,
          "Ganado periodo": FORMATO_DURACION_EXCEL,
          "Gastado periodo": FORMATO_DURACION_EXCEL,
          "Saldo final": FORMATO_DURACION_EXCEL,
          "Neto periodo": FORMATO_DURACION_EXCEL,
          "_GastadoPeriodo": FORMATO_DURACION_EXCEL,
          "_AjusteFueraPeriodo": FORMATO_DURACION_EXCEL,
          ...Object.fromEntries(etiquetasFechas.map(etiqueta => [etiqueta, FORMATO_DURACION_EXCEL]))
        },
        omitirCerosEnColumnas: etiquetasFechas,
        totalFila
      }],
      `Reporte_Control_Horas_Acumulado_${formatoFechaDMY(desde)}_a_${formatoFechaDMY(hasta)}.xlsx`
    );
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
});

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

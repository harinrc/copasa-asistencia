// Reporte de horas deducidas día por día (pestaña "Reporte de horas deducidos" del Excel).
import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, doc, onSnapshot, query, orderBy
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { formatoHHMM, formatoFechaDMY, ordenarEmpleados, coincideBusqueda, minutosSinAlmuerzo } from "./formato.js";
import {
  exportarExcelBonito, FORMATO_DURACION_EXCEL, formulaSumaDuraciones, etiquetasFechasExcel
} from "./excel-export.js";

let empleados = [];
let feriados = [];
let horario = { entrada: "08:00", salida: "17:00", entradaSabado: "08:00", salidaSabado: "12:00" };
let registros = [];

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

function round2(n) { return Math.round(n * 100) / 100; }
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
function incidenciaReal(r) {
  if (r.tipo !== "normal" || !r.horaEntrada || !r.horaSalida) return { llegada: 0, salida: 0 };
  const esEspecial = feriados.some(f => f.fecha === r.fecha) || new Date(`${r.fecha}T00:00:00`).getDay() === 0;
  if (esEspecial) return { llegada: 0, salida: 0 };
  const entrada = toMinutos(r.horaEntrada);
  let salida = toMinutos(r.horaSalida);
  const dias = Number(r.diasDespuesSalida) || 0;
  salida += dias * 24 * 60;
  if (dias === 0 && salida < entrada) salida += 24 * 60;
  const esSabado = new Date(`${r.fecha}T00:00:00`).getDay() === 6;
  const entradaEsperada = toMinutos(esSabado ? horario.entradaSabado : horario.entrada);
  const salidaEsperada = toMinutos(esSabado ? horario.salidaSabado : horario.salida);
  return {
    llegada: round2(minutosSinAlmuerzo(entradaEsperada, entrada, entradaEsperada, salidaEsperada) / 60),
    salida: round2(minutosSinAlmuerzo(salida, salidaEsperada, entradaEsperada, salidaEsperada) / 60)
  };
}
function deduccionBanco(r) {
  if (r.coberturaTardanza === "acumulado") {
    const incidencia = incidenciaReal(r);
    return round2(incidencia.llegada + incidencia.salida);
  }
  if ((r.horasDeducidasBanco || 0) > 0) return round2(r.horasDeducidasBanco);
  if (r.tipo === "a_cuenta_acumulado") return 8;
  return 0;
}

function celdaDeducida(reg) {
  if (!reg) return { texto: "—", clase: "celda-vacia" };
  switch (reg.tipo) {
    case "subsidio": return { texto: "SUB", clase: "celda-especial" };
    case "falta": return { texto: "FALTA", clase: "celda-especial" };
    case "permiso": return { texto: "PERMISO AUTORIZADO", clase: "celda-especial" };
    case "vacaciones": return { texto: "VAC", clase: "celda-especial" };
    case "sucursal_fosforera": return { texto: "SUC. FOSFORERA", clase: "celda-especial" };
    default: {
      const horas = deduccionBanco(reg);
      if (horas > 0) {
        return { texto: formatoHHMM(horas), clase: "celda-deduccion" };
      }
      return { texto: "—", clase: "celda-vacia" };
    }
  }
}

function renderGridCalculado() {
  const tabla = document.getElementById("grid-deducidas");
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
    console.error("Error al construir el rango deducido:", error);
    tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:#b71c1c;padding:1rem;">No se pudo construir el rango de fechas.</td></tr>';
    return;
  }
  const busqueda = document.getElementById("buscar-deducidas-grid")?.value || "";
  const empleadosFiltrados = empleados.filter(emp =>
    coincideBusqueda(emp.nombre, busqueda) || coincideBusqueda(emp.cargo, busqueda)
  );
  const registrosPeriodo = registros.filter(r => r?.fecha >= desde && r?.fecha <= hasta);
  const estado = document.getElementById("estado-deducidas");
  if (estado) {
    estado.textContent = `${empleadosFiltrados.length} empleados activos · ${registrosPeriodo.length} registros en el rango · ${fechas.length} días incluidos.`;
  }

  thead.innerHTML = `<th>N°</th><th>Empleado</th><th>Cargo</th>${fechas.map(f => `<th>${etiquetaFecha(f)}</th>`).join("")}<th>Total periodo</th>`;

  tbody.innerHTML = "";
  empleadosFiltrados
    .forEach((emp, indice) => {
    const propios = registros.filter(r => r.employeeId === emp.id);
    const propiosPeriodo = propios.filter(r => r.fecha >= desde && r.fecha <= hasta);
    const totalEmpleado = round2(propiosPeriodo.reduce((total, r) => total + deduccionBanco(r), 0));
    const celdas = fechas.map(f => {
      const reg = propios.find(r => r.fecha === f);
      const { texto, clase } = celdaDeducida(reg);
      const titulo = reg?.observaciones ? ` title="${escapeHtml(reg.observaciones)}"` : "";
      return `<td class="${clase}"${titulo}>${texto}</td>`;
    }).join("");

    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${indice + 1}</td><td>${escapeHtml(emp.nombre)}</td><td>${escapeHtml(emp.cargo || "")}</td>${celdas}<td class="resumen">${totalEmpleado > 0 ? formatoHHMM(totalEmpleado) : "—"}</td>`;
    tbody.appendChild(tr);
  });

  const totalesDia = fechas.map(fecha => {
    return registros
      .filter(r => r.fecha === fecha)
      .reduce((total, r) => total + deduccionBanco(r), 0);
  });
  const totalGeneral = round2(totalesDia.reduce((total, horas) => total + horas, 0));
  const tfoot = tabla.querySelector("tfoot") || tabla.createTFoot();
  tfoot.innerHTML = `
    <tr>
      <td></td>
      <td>TOTAL</td>
      <td></td>
      ${totalesDia.map(horas => `<td>${horas > 0 ? formatoHHMM(round2(horas)) : "—"}</td>`).join("")}
      <td>${formatoHHMM(totalGeneral)}</td>
    </tr>`;
}

function renderGrid() {
  try {
    renderGridCalculado();
  } catch (error) {
    console.error("Error al renderizar reporte deducido:", error);
    const tabla = document.getElementById("grid-deducidas");
    if (tabla) {
      const thead = tabla.querySelector("thead tr");
      const tbody = tabla.querySelector("tbody");
      if (thead) thead.innerHTML = "<th>N°</th><th>Empleado</th><th>Cargo</th>";
      if (tbody) tbody.innerHTML = `<tr><td colspan="3" style="text-align:center;color:#b71c1c;padding:1rem;">No se pudo cargar el reporte: ${escapeHtml(error?.message || "error desconocido")}.</td></tr>`;
    }
  }
}
document.getElementById("buscar-deducidas-grid").addEventListener("input", renderGrid);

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
  const ultimaFechaColumna = 3 + fechas.length;
  const columnaTotalPeriodo = ultimaFechaColumna + 1;
  const filas = empleados.map((emp, indice) => {
    const propios = registros.filter(r => r.employeeId === emp.id);
    const filaExcel = filaInicial + indice;
    const fila = {
      "N°": indice + 1,
      "Empleado": emp.nombre,
      "Cargo": emp.cargo || ""
    };
    fechas.forEach((f, indiceFecha) => {
      const etiqueta = etiquetasFechas[indiceFecha];
      const reg = propios.find(r => r.fecha === f);
      if (!reg) {
        fila[etiqueta] = "";
      } else if (["subsidio", "falta", "permiso", "vacaciones", "sucursal_fosforera"].includes(reg.tipo)) {
        fila[etiqueta] = celdaDeducida(reg).texto;
      } else {
        fila[etiqueta] = deduccionBanco(reg);
      }
    });
    fila["Total periodo"] = {
      formula: formulaSumaDuraciones(`D${filaExcel}:${letraColumna(ultimaFechaColumna)}${filaExcel}`),
      result: round2(propios
        .filter(r => r.fecha >= desde && r.fecha <= hasta)
        .reduce((total, r) => total + deduccionBanco(r), 0))
    };
    return fila;
  });
  const totalFila = { "N°": "", "Empleado": "TOTAL", "Cargo": "" };
  fechas.forEach((fecha, indiceFecha) => {
    const columna = 4 + indiceFecha;
    const etiqueta = etiquetasFechas[indiceFecha];
    const totalDia = round2(filas.reduce((total, fila) => (
      total + (typeof fila[etiqueta] === "number" ? fila[etiqueta] : 0)
    ), 0));
    totalFila[etiqueta] = {
      formula: formulaSumaDuraciones(`${letraColumna(columna)}${filaInicial}:${letraColumna(columna)}${Math.max(filaInicial, filaInicial + filas.length - 1)}`),
      result: totalDia
    };
  });
  const totalGeneral = round2(filas.reduce((total, fila) => total + (fila["Total periodo"]?.result || 0), 0));
  totalFila["Total periodo"] = {
    formula: formulaSumaDuraciones(`${letraColumna(columnaTotalPeriodo)}${filaInicial}:${letraColumna(columnaTotalPeriodo)}${Math.max(filaInicial, filaInicial + filas.length - 1)}`),
    result: totalGeneral
  };

  const textoOriginal = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Generando...";
  try {
    await exportarExcelBonito(
      [{
        nombre: "Control de horas - Deducido",
        titulo: `REPORTE DE HORAS DEDUCIDAS DEL ${formatoFechaDMY(desde)} AL ${formatoFechaDMY(hasta)}.`,
        filas,
        columnas: [
          "N°", "Empleado", "Cargo",
          ...etiquetasFechas,
          "Total periodo"
        ],
        omitirCerosEnColumnas: etiquetasFechas,
        formatos: {
          "Total periodo": FORMATO_DURACION_EXCEL,
          ...Object.fromEntries(etiquetasFechas.map(etiqueta => [etiqueta, FORMATO_DURACION_EXCEL]))
        },
        totalFila
      }],
      `Reporte_Control_Horas_Deducido_${formatoFechaDMY(desde)}_a_${formatoFechaDMY(hasta)}.xlsx`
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

// Reporte de horas acumuladas día por día (pestaña "Reporte de Acumulado" del Excel).
import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, onSnapshot, query, orderBy
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { formatoHHMM, formatoDiasHoras, ordenarEmpleados, coincideBusqueda } from "./formato.js";
import { exportarExcelBonito } from "./excel-export.js";

let empleados = [];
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
    fechas.push(actual.toISOString().slice(0, 10));
    actual.setDate(actual.getDate() + 1);
  }
  return fechas;
}

function etiquetaFecha(fechaStr) {
  const [, mes, dia] = fechaStr.split("-").map(Number);
  return `${dia}-${MESES_CORTOS[mes - 1]}`;
}

function round2(n) { return Math.round(n * 100) / 100; }
function gananciaBanco(r) { return (r.horasAcumuladasEntrada || 0) + (r.horasAcumuladasSalidas || 0); }
function deduccionBanco(r) {
  if ((r.horasDeducidasBanco || 0) > 0) return round2(r.horasDeducidasBanco);
  if (r.tipo === "a_cuenta_acumulado") return 8;
  if (r.coberturaTardanza === "acumulado") {
    return round2((r.llegadaTardeHoras || 0) + (r.salidaTempranoHoras || 0));
  }
  return 0;
}

function celdaAcumulado(reg) {
  if (!reg) return { texto: "—", clase: "celda-vacia" };
  switch (reg.tipo) {
    case "subsidio": return { texto: "SUB", clase: "celda-especial" };
    case "falta": return { texto: "FALTA", clase: "celda-especial" };
    case "permiso": return { texto: "PERMISO AUTORIZADO", clase: "celda-especial" };
    case "vacaciones": return { texto: "VAC", clase: "celda-especial" };
    case "a_cuenta_acumulado": return { texto: "—", clase: "celda-vacia" };
    default: {
      const g = gananciaBanco(reg);
      return g > 0 ? { texto: formatoHHMM(g), clase: "celda-normal" } : { texto: "—", clase: "celda-vacia" };
    }
  }
}

function calcularBancoEmpleado(emp) {
  const relevantes = registros.filter(r =>
    r.employeeId === emp.id &&
    (!emp.saldoInicialFecha || r.fecha >= emp.saldoInicialFecha)
  );
  const ganado = relevantes.reduce((a, r) => a + gananciaBanco(r), 0);
  const gastado = relevantes.reduce((a, r) => a + deduccionBanco(r), 0);
  return round2((emp.saldoInicialHoras || 0) + ganado - gastado);
}

function renderGrid() {
  const { desde, hasta } = getRangoFechas();
  if (!desde || !hasta) return;
  const fechas = listarFechas(desde, hasta);

  const tabla = document.getElementById("grid-acumulado");
  const thead = tabla.querySelector("thead tr");
  const tbody = tabla.querySelector("tbody");
  const columnasResumen = ["Saldo inicial", "Ganado periodo", "Gastado periodo", "Total acumulado", "Días disp.", "Total periodo"];

  thead.innerHTML = `<th>N°</th><th>Empleado</th><th>Cargo</th>${columnasResumen.map(c => `<th>${c}</th>`).join("")}${fechas.map(f => `<th>${etiquetaFecha(f)}</th>`).join("")}`;

  tbody.innerHTML = "";
  const busqueda = document.getElementById("buscar-acumulado")?.value || "";
  empleados
    .filter(emp => coincideBusqueda(emp.nombre, busqueda) || coincideBusqueda(emp.cargo, busqueda))
    .forEach((emp, indice) => {
    const propios = registros.filter(r => r.employeeId === emp.id);
    const enPeriodo = propios.filter(r => r.fecha >= fechas[0] && r.fecha <= fechas[fechas.length - 1]);
    const ganadoPeriodo = round2(enPeriodo.reduce((a, r) => a + gananciaBanco(r), 0));
    const gastadoPeriodo = round2(enPeriodo.reduce((a, r) => a + deduccionBanco(r), 0));
    const saldoTotal = calcularBancoEmpleado(emp);
    const resumenHtml = `
      <td class="resumen">${formatoHHMM(emp.saldoInicialHoras || 0)}</td>
      <td class="resumen">${formatoHHMM(ganadoPeriodo)}</td>
      <td class="resumen">${formatoHHMM(gastadoPeriodo)}</td>
      <td class="resumen">${formatoHHMM(saldoTotal)}</td>
      <td class="resumen">${formatoDiasHoras(saldoTotal)}</td>
      <td class="resumen">${formatoHHMM(ganadoPeriodo)}</td>`;

    const celdas = fechas.map(f => {
      const reg = propios.find(r => r.fecha === f);
      const { texto, clase } = celdaAcumulado(reg);
      return `<td class="${clase}">${texto}</td>`;
    }).join("");

    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${indice + 1}</td><td>${escapeHtml(emp.nombre)}</td><td>${escapeHtml(emp.cargo || "")}</td>${resumenHtml}${celdas}`;
    tbody.appendChild(tr);
  });

  const totalesDia = fechas.map(fecha => {
    return registros
      .filter(r => r.fecha === fecha)
      .reduce((total, r) => total + gananciaBanco(r), 0);
  });
  const totalGeneral = round2(totalesDia.reduce((total, horas) => total + horas, 0));
  const tfoot = tabla.querySelector("tfoot") || tabla.createTFOOT();
  tfoot.innerHTML = `
    <tr>
      <td></td>
      <td>TOTAL</td>
      <td></td>
      ${columnasResumen.map((columna, indice) => {
        if (indice === 5) return `<td>${formatoHHMM(totalGeneral)}</td>`;
        if (indice === 1) return `<td>${formatoHHMM(totalGeneral)}</td>`;
        return "<td></td>";
      }).join("")}
      ${totalesDia.map(horas => `<td>${horas > 0 ? formatoHHMM(round2(horas)) : "—"}</td>`).join("")}
    </tr>`;
}
document.getElementById("buscar-acumulado").addEventListener("input", renderGrid);

// ---------------- Exportar a Excel ----------------
document.getElementById("btn-exportar").addEventListener("click", async () => {
  const btn = document.getElementById("btn-exportar");
  const { desde, hasta } = getRangoFechas();
  if (!desde || !hasta) return alert("Elige un rango de fechas primero.");
  const fechas = listarFechas(desde, hasta);

  const filas = empleados.map((emp, indice) => {
    const propios = registros.filter(r => r.employeeId === emp.id);
    const enPeriodo = propios.filter(r => r.fecha >= desde && r.fecha <= hasta);
    const saldoTotal = calcularBancoEmpleado(emp);
    const filaExcel = indice + 2;
    const primeraFechaColumna = 9;
    const ultimaFechaColumna = primeraFechaColumna + fechas.length - 1;
    function letraColumna(numero) {
      let letra = "";
      while (numero > 0) {
        const resto = (numero - 1) % 26;
        letra = String.fromCharCode(65 + resto) + letra;
        numero = Math.floor((numero - 1) / 26);
      }
      return letra;
    }
    const columnaGastadoOculta = ultimaFechaColumna + 1;
    const gastadoPeriodo = round2(enPeriodo.reduce((a, r) => a + deduccionBanco(r), 0));
    const ganadoPeriodo = round2(enPeriodo.reduce((a, r) => a + gananciaBanco(r), 0));
    const fila = {
      "N°": indice + 1,
      "Empleado": emp.nombre,
      "Cargo": emp.cargo || "",
      "Saldo inicial": emp.saldoInicialHoras || 0,
      "Ganado periodo": {
        formula: `=SUM(${letraColumna(primeraFechaColumna)}${filaExcel}:${letraColumna(ultimaFechaColumna)}${filaExcel})`,
        result: ganadoPeriodo
      },
      "Gastado periodo": {
        formula: `=${letraColumna(columnaGastadoOculta)}${filaExcel}`,
        result: gastadoPeriodo
      },
      "Saldo final": {
        formula: `=D${filaExcel}+E${filaExcel}-F${filaExcel}`,
        result: saldoTotal
      },
      "Días disponibles": formatoDiasHoras(saldoTotal),
      "_GastadoPeriodo": gastadoPeriodo
    };
    fechas.forEach(f => {
      const reg = propios.find(r => r.fecha === f);
      if (!reg) {
        fila[etiquetaFecha(f)] = 0;
      } else if (["subsidio", "falta", "permiso", "vacaciones", "a_cuenta_acumulado"].includes(reg.tipo)) {
        fila[etiquetaFecha(f)] = celdaAcumulado(reg).texto;
      } else {
        fila[etiquetaFecha(f)] = gananciaBanco(reg);
      }
    });
    return fila;
  });
  const totalFila = {
    "N°": "",
    "Empleado": "TOTAL",
    "Cargo": ""
  };
  fechas.forEach(fecha => {
    const totalDia = round2(registros
      .filter(r => r.fecha === fecha)
      .reduce((total, r) => total + gananciaBanco(r), 0));
    totalFila[etiquetaFecha(fecha)] = totalDia;
  });
  const totalGeneral = round2(filas.reduce((total, fila) => total + (fila["Ganado periodo"]?.result || 0), 0));
  totalFila["Ganado periodo"] = totalGeneral;

  const textoOriginal = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Generando...";
  try {
    await exportarExcelBonito(
      [{
        nombre: "Control de horas - Acumulado",
        titulo: `REPORTE DE HORAS ACUMULADAS DEL ${desde} AL ${hasta}.`,
        filas,
        columnas: [
          "N°", "Empleado", "Cargo", "Saldo inicial", "Ganado periodo",
          "Gastado periodo", "Saldo final", "Días disponibles",
          ...fechas.map(etiquetaFecha),
          "_GastadoPeriodo"
        ],
        columnasOcultas: ["_GastadoPeriodo"],
        formatos: {
          "Saldo inicial": "[h]:mm",
          "Ganado periodo": "[h]:mm",
          "Gastado periodo": "[h]:mm",
          "Saldo final": "[h]:mm",
          ...Object.fromEntries(fechas.map(f => [etiquetaFecha(f), "[h]:mm"]))
        },
        totalFila
      }],
      `Reporte_Control_Horas_Acumulado_${desde}_a_${hasta}.xlsx`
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

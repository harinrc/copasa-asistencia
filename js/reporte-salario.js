// Reporte "Deducido a cuenta de salario": llegadas tarde/salidas tempranas sin
// constancia médica, y faltas injustificadas. NO afecta el banco de horas.
import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, doc, onSnapshot, query, orderBy
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { formatoHHMM, formatoFechaDMY, ordenarEmpleados, coincideBusqueda, minutosSinAlmuerzo } from "./formato.js";
import { exportarExcelBonito, FORMATO_DURACION_EXCEL, formulaSumaDuraciones } from "./excel-export.js";

let empleados = [];
let registros = [];
let feriados = [];
let horario = { entrada: "08:00", salida: "17:00", entradaSabado: "08:00", salidaSabado: "12:00" };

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
    empleados = ordenarEmpleados(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    render();
  });
  onSnapshot(query(collection(db, "registros"), orderBy("fecha", "desc")), (snap) => {
    registros = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    render();
  });
  onSnapshot(collection(db, "feriados"), (snap) => {
    feriados = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    render();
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
    render();
  });
}

document.getElementById("fecha-inicio").addEventListener("change", render);
document.getElementById("fecha-fin").addEventListener("change", render);

function getRangoFechas() {
  return {
    desde: document.getElementById("fecha-inicio").value || null,
    hasta: document.getElementById("fecha-fin").value || null
  };
}

function motivo(r) {
  if (r.tipo === "falta") return "Falta injustificada";
  const incidencia = incidenciaReal(r);
  const partes = [];
  if (incidencia.llegada > 0) partes.push("Llegada tarde");
  if (incidencia.salida > 0) partes.push("Salida temprano");
  return partes.join(" + ") || "—";
}

function round2(n) { return Math.round(n * 100) / 100; }
function toMinutos(hhmm) {
  if (!hhmm) return null;
  const [hora, minuto] = hhmm.split(":").map(Number);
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
function deduccionSalario(r) {
  if (r.tipo === "falta") return round2(r.horasDeducidasSalario || 8);
  if (r.coberturaTardanza === "salario") {
    const incidencia = incidenciaReal(r);
    return round2(incidencia.llegada + incidencia.salida);
  }
  return round2(r.horasDeducidasSalario || 0);
}

function filasPeriodo() {
  const { desde, hasta } = getRangoFechas();
  return registros
    .filter(r => r.tipo === "falta" || deduccionSalario(r) > 0)
    .filter(r => (!desde || r.fecha >= desde) && (!hasta || r.fecha <= hasta));
}

function render() {
  const tbody = document.querySelector("#tabla-salario tbody");
  tbody.innerHTML = "";
  const tabla = document.querySelector("#tabla-salario");
  const busqueda = document.getElementById("buscar-salario")?.value || "";
  filasPeriodo().forEach((r, indice) => {
    const emp = empleados.find(e => e.id === r.employeeId);
    const nombre = emp ? emp.nombre : r.employeeNombre || "";
    const cargo = emp?.cargo || "";
    if (!coincideBusqueda(nombre, busqueda) && !coincideBusqueda(cargo, busqueda)) return;
    const horasDeduccion = deduccionSalario(r);
    const textoDeduccion = r.tipo === "falta" && horasDeduccion === 8
      ? "1 día"
      : formatoHHMM(horasDeduccion);
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${indice + 1}</td>
      <td>${escapeHtml(nombre)}</td>
      <td>${escapeHtml(cargo)}</td>
      <td>${formatoFechaDMY(r.fecha)}</td>
      <td>${motivo(r)}</td>
      <td>${textoDeduccion}</td>
      <td>${escapeHtml(r.observaciones || "")}</td>`;
    tbody.appendChild(tr);
  });

  const totalGeneral = round2(filasPeriodo().reduce((total, r) =>
    total + deduccionSalario(r), 0));
  const tfoot = tabla.querySelector("tfoot") || tabla.createTFoot();
  tfoot.innerHTML = `
    <tr>
      <td></td><td></td><td></td><td></td><td><strong>TOTAL</strong></td>
      <td>${formatoHHMM(totalGeneral)}</td><td></td>
    </tr>`;
}
document.getElementById("buscar-salario").addEventListener("input", render);

document.getElementById("btn-exportar").addEventListener("click", async () => {
  const btn = document.getElementById("btn-exportar");
  const { desde, hasta } = getRangoFechas();
  const filas = filasPeriodo().map((r, indice) => {
    const emp = empleados.find(e => e.id === r.employeeId);
    const filaExcel = indice + 3;
    const horasDecimal = deduccionSalario(r);
    return {
      "N°": indice + 1,
      "Empleado": emp ? emp.nombre : r.employeeNombre || "",
      "Cargo": emp?.cargo || "",
      "Fecha": formatoFechaDMY(r.fecha),
      "Motivo": motivo(r),
      "Horas deducidas": {
        formula: `H${filaExcel}`,
        result: horasDecimal
      },
      "Observaciones": r.observaciones || "",
      "_HorasDecimal": horasDecimal
    };
  });
  const totalGeneral = round2(filas.reduce((total, fila) =>
    total + (fila["Horas deducidas"]?.result || 0), 0));
  const totalFila = {
    "N°": "",
    "Empleado": "",
    "Cargo": "",
    "Fecha": "",
    "Motivo": "TOTAL",
    "Horas deducidas": {
      formula: formulaSumaDuraciones(`F3:F${Math.max(3, 2 + filas.length)}`),
      result: totalGeneral
    },
    "Observaciones": ""
  };
  const textoOriginal = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Generando...";
  try {
    await exportarExcelBonito(
      [{
        nombre: "Deducido a salario",
        titulo: `DEDUCIDO A CUENTA DE SALARIO DEL ${desde ? formatoFechaDMY(desde) : "inicio"} AL ${hasta ? formatoFechaDMY(hasta) : "hoy"}.`,
        filas,
        columnas: ["N°", "Empleado", "Cargo", "Fecha", "Motivo", "Horas deducidas", "Observaciones", "_HorasDecimal"],
        columnasOcultas: ["_HorasDecimal"],
        formatos: {
          "Horas deducidas": FORMATO_DURACION_EXCEL,
          "_HorasDecimal": FORMATO_DURACION_EXCEL
        },
        totalFila
      }],
      `Deducido_Salario_${desde ? formatoFechaDMY(desde) : "inicio"}_a_${hasta ? formatoFechaDMY(hasta) : "hoy"}.xlsx`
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

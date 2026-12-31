// Dashboard: gestión de empleados, resumen del banco de horas y exportación.
// El horario, temporadas, feriados y registro diario viven en sus propias páginas.
import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, doc, addDoc, updateDoc, deleteDoc, setDoc, getDoc,
  getDocs, onSnapshot, query, orderBy, where, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { formatoHHMM, parseHHMM, formatoDiasHoras, fechaLocalHoy, formatoHora12, formatoFechaDMY, ordenarEmpleados, coincideBusqueda, cubreHoraAlmuerzo, minutosSinAlmuerzo } from "./formato.js";
import {
  exportarExcelBonito, FORMATO_DURACION_EXCEL, formulaSumaDuraciones, etiquetasFechasExcel
} from "./excel-export.js";

let currentUser = null;
let isAdmin = false;
let empleados = [];
let registros = [];
let feriados = [];
let temporadas = [];
let horario = { entrada: "08:00", salida: "17:00", entradaSabado: "08:00", salidaSabado: "12:00" };

const ETIQUETAS_TIPO = {
  normal: "Normal", subsidio: "Subsidio (INSS)", a_cuenta_acumulado: "A cuenta de horas acumuladas",
  falta: "A cuenta de salario", permiso: "Permiso autorizado (clínico, emergencia, familiar u otro)", vacaciones: "Vacaciones",
  sucursal_fosforera: "Laborando en Sucursal Fosforera"
};

const MESES_LARGOS = [
  "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
  "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"
];

// Color de franja para cada tipo de día especial (igual estilo que el Excel original)
const COLOR_TIPO_ESPECIAL = {
  subsidio: "FF92D050",           // verde claro
  a_cuenta_acumulado: "FF00B0F0", // celeste
  falta: "FFFF0000",               // rojo
  permiso: "FF70AD47",             // verde oscuro
  vacaciones: "FFFFFF00",          // amarillo
  sucursal_fosforera: "FFF4B084"   // naranja suave (sin deducción)
};

const COLUMNAS_REGISTRO_DIARIO = [
  "N°", "Cargo", "Nombre", "Entrada", "Salida", "Llegada Tarde",
  "HORAS ACUMULADAS ENTRADA", "HORAS ACUMULADAS SALIDAS", "Total", "Observaciones"
];

// ---------------- Auth guard ----------------
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.replace("login.html");
    return;
  }
  currentUser = user;
  document.getElementById("user-email").textContent = user.email;
  await ensureUserProfile(user);
  iniciarListeners();
});

document.getElementById("logout-btn").addEventListener("click", () => signOut(auth));

async function ensureUserProfile(user) {
  const ref = doc(db, "users", user.uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    // El primer usuario del sistema queda como admin; los siguientes como "empleado"
    const isFirstUser = (await getDoc(doc(db, "meta", "usersCount"))).exists() === false;
    const role = isFirstUser ? "admin" : "empleado";
    await setDoc(ref, { email: user.email, role, creadoEn: serverTimestamp() });
    if (isFirstUser) await setDoc(doc(db, "meta", "usersCount"), { inicializado: true });
    isAdmin = role === "admin";
  } else {
    isAdmin = snap.data().role === "admin";
  }
  const roleBadge = document.getElementById("user-role");
  roleBadge.textContent = isAdmin ? "Administrador" : "Empleado";
  document.querySelectorAll(".admin-only").forEach(el => el.style.display = isAdmin ? "" : "none");
}

// ---------------- Listeners en tiempo real ----------------
function iniciarListeners() {
  onSnapshot(collection(db, "empleados"), (snap) => {
    empleados = ordenarEmpleados(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    actualizarSugerenciasCargo();
    renderEmpleados();
    renderBanco();
    renderDeducidas();
  });

  onSnapshot(query(collection(db, "registros"), orderBy("fecha", "desc")), (snap) => {
    registros = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderBanco();
    renderDeducidas();
  });

  onSnapshot(query(collection(db, "feriados"), orderBy("fecha", "desc")), (snap) => {
    feriados = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderBanco();
    renderDeducidas();
  });

  onSnapshot(query(collection(db, "temporadas"), orderBy("fechaInicio", "desc")), (snap) => {
    temporadas = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderBanco();
    renderDeducidas();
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
    renderBanco();
    renderDeducidas();
  });
}

// Horario esperado ese día (null si es domingo/feriado: ahí no se asume nada por defecto)
function horarioEsperado(fecha) {
  const esFeriado = feriados.some(f => f.fecha === fecha);
  const diaSemana = new Date(`${fecha}T00:00:00`).getDay();
  if (esFeriado || diaSemana === 0) return null;
  return diaSemana === 6
    ? { entrada: horario.entradaSabado, salida: horario.salidaSabado }
    : { entrada: horario.entrada, salida: horario.salida };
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

// ---------------- Render: Empleados ----------------
function actualizarSugerenciasCargo() {
  const datalist = document.getElementById("cargos-sugeridos");
  if (!datalist) return;
  const cargosUnicos = [...new Set(empleados.map(e => e.cargo).filter(Boolean))];
  datalist.innerHTML = cargosUnicos.map(c => `<option value="${escapeHtml(c)}"></option>`).join("");
}

function renderEmpleados() {
  const tbody = document.querySelector("#tabla-empleados tbody");
  tbody.innerHTML = "";
  const busqueda = document.getElementById("buscar-empleados")?.value || "";
  empleados
    .filter(emp => coincideBusqueda(emp.nombre, busqueda) || coincideBusqueda(emp.cargo, busqueda))
    .forEach((emp, indice) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${indice + 1}</td>
      <td>${escapeHtml(emp.nombre)}</td>
      <td>${escapeHtml(emp.cargo || "")}</td>
      <td>${formatoHHMM(emp.saldoInicialHoras || 0)} hrs</td>
      <td>${emp.activo === false ? "Inactivo" : "Activo"}</td>
      <td class="admin-only">
        <button class="icon-btn edit" data-action="edit-empleado" data-id="${emp.id}">✏️</button>
        <button class="icon-btn delete" data-action="delete-empleado" data-id="${emp.id}">🗑️</button>
      </td>`;
    tbody.appendChild(tr);
  });
  document.querySelectorAll("#tabla-empleados .admin-only").forEach(el => el.style.display = isAdmin ? "" : "none");
}
document.getElementById("buscar-empleados").addEventListener("input", renderEmpleados);

// ---------------- Modal genérico ----------------
const overlay = document.getElementById("modal-overlay");
const modalTitle = document.getElementById("modal-title");
const modalBody = document.getElementById("modal-body");
const btnCancel = document.getElementById("modal-cancel");
const btnConfirm = document.getElementById("modal-confirm");
let onConfirmCallback = null;

function abrirModal(titulo, camposHtml, onConfirm) {
  modalTitle.textContent = titulo;
  modalBody.innerHTML = camposHtml;
  onConfirmCallback = onConfirm;
  overlay.hidden = false;
}
function cerrarModal() { overlay.hidden = true; onConfirmCallback = null; }
btnCancel.addEventListener("click", cerrarModal);
btnConfirm.addEventListener("click", async () => {
  if (!onConfirmCallback) return;
  btnConfirm.disabled = true;
  const textoOriginal = btnConfirm.textContent;
  btnConfirm.textContent = "Guardando...";
  try {
    await Promise.race([
      onConfirmCallback(),
      new Promise((_, reject) => setTimeout(() => reject(new Error(
        "Sin respuesta del servidor en 10s. Revisa tu conexión a internet o si un firewall/antivirus está bloqueando firestore.googleapis.com."
      )), 10000))
    ]);
  } catch (err) {
    console.error(err);
    alert("No se pudo guardar: " + (err?.message || err));
  } finally {
    btnConfirm.disabled = false;
    btnConfirm.textContent = textoOriginal;
  }
});
overlay.addEventListener("click", (e) => { if (e.target === overlay) cerrarModal(); });

function campo(id, label, tipo = "text", valor = "", extra = "") {
  return `<div class="modal-body-field">
    <label for="${id}">${label}</label>
    <input type="${tipo}" id="${id}" value="${valor}" ${extra} />
  </div>`;
}

// ---------------- Empleados: alta/edición/borrado ----------------
document.getElementById("btn-nuevo-empleado").addEventListener("click", () => abrirFormEmpleado());

async function borrarRegistrosEmpleado(employeeId) {
  const consultas = [
    query(collection(db, "registros"), where("employeeId", "==", employeeId)),
    query(collection(db, "vacaciones"), where("employeeId", "==", employeeId))
  ];
  for (const consulta of consultas) {
    const snap = await getDocs(consulta);
    for (let inicio = 0; inicio < snap.docs.length; inicio += 450) {
      const lote = writeBatch(db);
      snap.docs.slice(inicio, inicio + 450).forEach((registro) => lote.delete(registro.ref));
      await lote.commit();
    }
  }
}

async function limpiarRegistrosHuerfanos() {
  const idsEmpleados = new Set(empleados.map((empleado) => empleado.id));
  const [registrosSnap, vacacionesSnap] = await Promise.all([
    getDocs(collection(db, "registros")),
    getDocs(collection(db, "vacaciones"))
  ]);
  const huerfanos = [
    ...registrosSnap.docs.filter((registro) => !idsEmpleados.has(registro.data().employeeId)),
    ...vacacionesSnap.docs.filter((registro) => !idsEmpleados.has(registro.data().employeeId))
  ];
  if (!huerfanos.length) {
    alert("No se encontraron registros sin colaborador asociado.");
    return;
  }
  if (!confirm(`Se encontraron ${huerfanos.length} registros sin colaborador asociado. ¿Deseas eliminarlos? Esta acción no se puede deshacer.`)) return;
  for (let inicio = 0; inicio < huerfanos.length; inicio += 450) {
    const lote = writeBatch(db);
    huerfanos.slice(inicio, inicio + 450).forEach((registro) => lote.delete(registro.ref));
    await lote.commit();
  }
  alert(`Se eliminaron ${huerfanos.length} registros sin colaborador asociado.`);
}

document.getElementById("btn-limpiar-huerfanos").addEventListener("click", async () => {
  const btn = document.getElementById("btn-limpiar-huerfanos");
  btn.disabled = true;
  try {
    await limpiarRegistrosHuerfanos();
  } catch (error) {
    console.error(error);
    alert("No se pudieron depurar los registros: " + (error?.message || error));
  } finally {
    btn.disabled = false;
  }
});

document.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const id = btn.dataset.id;

  if (btn.dataset.action === "edit-empleado") abrirFormEmpleado(empleados.find(x => x.id === id));
  if (btn.dataset.action === "delete-empleado") {
    const emp = empleados.find(x => x.id === id);
    if (confirm(`¿Eliminar a "${emp?.nombre}"?`)) {
      const borrarHistorial = confirm(
        `¿También deseas borrar todos los registros diarios y vacaciones de "${emp?.nombre}"?\n\n` +
        "Aceptar = borrar ficha e historial.\nCancelar = conservar el historial."
      );
      if (borrarHistorial) await borrarRegistrosEmpleado(id);
      await deleteDoc(doc(db, "empleados", id));
    }
  }
});

function abrirFormEmpleado(emp = null) {
  const html = `
    ${campo("f-nombre", "Nombre completo", "text", emp?.nombre || "")}
    ${campo("f-cargo", "Cargo", "text", emp?.cargo || "", 'list="cargos-sugeridos" placeholder="Ej. Conductor"')}
    ${campo("f-saldo-inicial", "Saldo inicial de control de horas HH:MM (migración del Excel)", "text", formatoHHMM(emp?.saldoInicialHoras ?? 0), 'placeholder="00:00" pattern="-?[0-9]+:[0-9]{2}"')}
    ${campo("f-saldo-fecha", "Fecha del saldo inicial (movimientos anteriores no cuentan)", "date", emp?.saldoInicialFecha || fechaLocalHoy())}
  `;
  abrirModal(emp ? "Editar empleado" : "Nuevo empleado", html, async () => {
    const data = {
      nombre: document.getElementById("f-nombre").value.trim(),
      cargo: document.getElementById("f-cargo").value.trim(),
      saldoInicialHoras: parseHHMM(document.getElementById("f-saldo-inicial").value),
      saldoInicialFecha: document.getElementById("f-saldo-fecha").value,
      activo: true,
      ...(emp ? { creadoEn: emp.creadoEn || serverTimestamp() } : { creadoEn: serverTimestamp() })
    };
    if (!data.nombre) return alert("El nombre es obligatorio.");
    if (emp) await updateDoc(doc(db, "empleados", emp.id), data);
    else await addDoc(collection(db, "empleados"), data);
    cerrarModal();
  });
}

// ---------------- Render: Banco de horas ----------------
function registrosFiltrados(desde, hasta) {
  return registros.filter(r => {
    if (desde && r.fecha < desde) return false;
    if (hasta && r.fecha > hasta) return false;
    return true;
  });
}

function getRangoFechas() {
  return {
    desde: document.getElementById("fecha-inicio").value || null,
    hasta: document.getElementById("fecha-fin").value || null
  };
}

document.getElementById("fecha-inicio").addEventListener("change", () => { renderBanco(); renderDeducidas(); });
document.getElementById("fecha-fin").addEventListener("change", () => { renderBanco(); renderDeducidas(); });

function round2(n) { return Math.round(n * 100) / 100; }
function minutosHora(hhmm) {
  if (!hhmm) return null;
  const [hora, minuto] = hhmm.split(":").map(Number);
  return (hora || 0) * 60 + (minuto || 0);
}
function salidaAjustadaHoras(horaEntrada, horaSalida, diasDespuesSalida = 0) {
  const entrada = minutosHora(horaEntrada);
  let salida = minutosHora(horaSalida);
  if (entrada == null || salida == null) return salida;
  salida += Math.max(0, diasDespuesSalida) * 24 * 60;
  if (diasDespuesSalida === 0 && salida < entrada) salida += 24 * 60;
  return salida / 60;
}
function duracionJornadaHoras(horaEntrada, horaSalida, diasDespuesSalida = 0) {
  const entrada = minutosHora(horaEntrada);
  let salida = minutosHora(horaSalida);
  if (entrada == null || salida == null) return 0;
  salida += Math.max(0, diasDespuesSalida) * 24 * 60;
  if (diasDespuesSalida === 0 && salida < entrada) salida += 24 * 60;
  return round2((salida - entrada) / 60);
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
function calculoJornadaReal(r) {
  if (r.tipo !== "normal") {
    return {
      horasAcumuladasEntrada: r.horasAcumuladasEntrada || 0,
      horasAcumuladasSalidas: r.horasAcumuladasSalidas || 0,
      horasExtraPagadas: r.horasExtraPagadas || 0,
      llegadaTardeHoras: r.llegadaTardeHoras || 0,
      salidaTempranoHoras: r.salidaTempranoHoras || 0
    };
  }
  if (!r.horaEntrada || !r.horaSalida) {
    return { horasAcumuladasEntrada: 0, horasAcumuladasSalidas: 0, horasExtraPagadas: 0, llegadaTardeHoras: 0, salidaTempranoHoras: 0 };
  }

  const entrada = parseHHMM(r.horaEntrada);
  const diasDespuesSalida = Number(r.diasDespuesSalida) || 0;
  const salida = salidaAjustadaHoras(r.horaEntrada, r.horaSalida, diasDespuesSalida);
  const horarioDia = horarioEsperado(r.fecha);
  if (!horarioDia) {
    if (r.modoDiaEspecial === "banco") {
      return {
        horasAcumuladasEntrada: 0,
        horasAcumuladasSalidas: duracionJornadaHoras(r.horaEntrada, r.horaSalida, diasDespuesSalida),
        horasExtraPagadas: 0,
        llegadaTardeHoras: 0,
        salidaTempranoHoras: 0
      };
    }
    return {
      horasAcumuladasEntrada: 0,
      horasAcumuladasSalidas: 0,
      horasExtraPagadas: duracionJornadaHoras(r.horaEntrada, r.horaSalida, diasDespuesSalida),
      llegadaTardeHoras: 0,
      salidaTempranoHoras: 0
    };
  }

  const entradaEsperada = parseHHMM(horarioDia.entrada);
  const salidaEsperada = parseHHMM(horarioDia.salida);
  const antes = round2(Math.max(0, entradaEsperada - entrada));
  const despues = round2(Math.max(0, salida - salidaEsperada));
  const entradaMin = minutosHora(r.horaEntrada);
  let salidaMin = minutosHora(r.horaSalida);
  salidaMin += Math.max(0, diasDespuesSalida) * 24 * 60;
  if (diasDespuesSalida === 0 && salidaMin < entradaMin) salidaMin += 24 * 60;
  const entradaEsperadaMin = minutosHora(horarioDia.entrada);
  const salidaEsperadaMin = minutosHora(horarioDia.salida);
  const llegadaTardeHoras = round2(minutosSinAlmuerzo(entradaEsperadaMin, entradaMin, entradaEsperadaMin, salidaEsperadaMin) / 60);
  const salidaTempranoHoras = round2(minutosSinAlmuerzo(salidaMin, salidaEsperadaMin, entradaEsperadaMin, salidaEsperadaMin) / 60);
  if (esTemporada(r.fecha) || esGuardadaComoExtraPagada(r)) {
    return {
      horasAcumuladasEntrada: 0,
      horasAcumuladasSalidas: 0,
      horasExtraPagadas: round2(antes + despues) || round2(r.horasExtraPagadas || 0),
      llegadaTardeHoras,
      salidaTempranoHoras
    };
  }
  const acumuladasCalculadas = round2(antes + despues);
  if (acumuladasCalculadas === 0) {
    const guardadas = round2((r.horasAcumuladasEntrada || 0) + (r.horasAcumuladasSalidas || 0));
    if (guardadas > 0) {
      return {
        horasAcumuladasEntrada: round2(r.horasAcumuladasEntrada || 0),
        horasAcumuladasSalidas: round2(r.horasAcumuladasSalidas || 0),
        horasExtraPagadas: 0,
        llegadaTardeHoras,
        salidaTempranoHoras
      };
    }
  }
  return { horasAcumuladasEntrada: antes, horasAcumuladasSalidas: despues, horasExtraPagadas: 0, llegadaTardeHoras, salidaTempranoHoras };
}
function gananciaBanco(r) {
  if (r.tipo === "normal") {
    const horarioDia = horarioEsperado(r.fecha);
    if (!horarioDia && r.modoDiaEspecial !== "banco") return 0;
    if (horarioDia && (esTemporada(r.fecha) || esGuardadaComoExtraPagada(r))) return 0;
    const calculo = calculoJornadaReal(r);
    const recalculadas = round2(calculo.horasAcumuladasEntrada + calculo.horasAcumuladasSalidas);
    if (recalculadas > 0) return recalculadas;
    if (esGuardadaComoExtraPagada(r)) return 0;
    return round2((r.horasAcumuladasEntrada || 0) + (r.horasAcumuladasSalidas || 0));
  }
  if (r.modoDiaEspecial === "banco") {
    return round2((r.horasAcumuladasEntrada || 0) + (r.horasAcumuladasSalidas || 0));
  }
  if (esTemporada(r.fecha)) return 0;
  const entrada = r.horasAcumuladasEntrada || 0;
  const salida = r.horasAcumuladasSalidas || 0;
  return round2(entrada + salida);
}

function horasExtraPagadasReal(r) {
  return round2(calculoJornadaReal(r).horasExtraPagadas);
}
function deduccionBanco(r) {
  if (r.coberturaTardanza === "acumulado") {
    const incidencia = calculoJornadaReal(r);
    return round2(incidencia.llegadaTardeHoras + incidencia.salidaTempranoHoras);
  }
  if ((r.horasDeducidasBanco || 0) > 0) return round2(r.horasDeducidasBanco);
  if (r.tipo === "a_cuenta_acumulado") return 8;
  return 0;
}
function deduccionVacaciones(r) {
  if (r.tipo === "vacaciones") return 8;
  if (r.coberturaTardanza === "vacaciones") {
    const incidencia = calculoJornadaReal(r);
    return round2(incidencia.llegadaTardeHoras + incidencia.salidaTempranoHoras);
  }
  if ((r.horasDeducidasVacaciones || 0) > 0) return round2(r.horasDeducidasVacaciones);
  return 0;
}
function deduccionSalario(r) {
  if (r.tipo === "falta") return round2(r.horasDeducidasSalario || 8);
  if (r.coberturaTardanza === "salario") {
    const incidencia = calculoJornadaReal(r);
    return round2(incidencia.llegadaTardeHoras + incidencia.salidaTempranoHoras);
  }
  return round2(r.horasDeducidasSalario || 0);
}

function calcularBancoEmpleado(emp) {
  const desdeMigracion = registros.filter(r =>
    r.employeeId === emp.id &&
    (!emp.saldoInicialFecha || r.fecha >= emp.saldoInicialFecha)
  );
  const ganadoTotal = desdeMigracion.reduce((a, r) => a + gananciaBanco(r), 0);
  const gastadoTotal = desdeMigracion.reduce((a, r) => a + deduccionBanco(r), 0);
  return round2((emp.saldoInicialHoras || 0) + ganadoTotal - gastadoTotal);
}

function calcularSaldoBancoInicioPeriodo(emp, desde, hasta = null) {
  if (!desde) {
    return emp.saldoInicialFecha && hasta && hasta < emp.saldoInicialFecha
      ? 0
      : (emp.saldoInicialHoras || 0);
  }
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

function renderBanco() {
  const tbody = document.querySelector("#tabla-banco tbody");
  tbody.innerHTML = "";
  const { desde, hasta } = getRangoFechas();
  const enPeriodo = registrosFiltrados(desde, hasta);
  const busqueda = document.getElementById("buscar-banco")?.value || "";
  let ganadoGeneral = 0;
  let gastadoGeneral = 0;
  let saldoGeneral = 0;

  empleados
    .filter(emp => coincideBusqueda(emp.nombre, busqueda) || coincideBusqueda(emp.cargo, busqueda))
    .forEach((emp, indice) => {
    const propios = enPeriodo.filter(r =>
      r.employeeId === emp.id &&
      (!emp.saldoInicialFecha || r.fecha >= emp.saldoInicialFecha)
    );
    const ganadoPeriodo = round2(propios.reduce((a, r) => a + gananciaBanco(r), 0));
    const gastadoPeriodo = round2(propios.reduce((a, r) => a + deduccionBanco(r), 0));
    const saldoInicialPeriodo = calcularSaldoBancoInicioPeriodo(emp, desde, hasta);
    const saldoFinal = desde || hasta
      ? round2(saldoInicialPeriodo + ganadoPeriodo - gastadoPeriodo)
      : calcularBancoEmpleado(emp);
    const diasGozados = propios.filter(r => r.tipo === "a_cuenta_acumulado").length;
    ganadoGeneral = round2(ganadoGeneral + ganadoPeriodo);
    gastadoGeneral = round2(gastadoGeneral + gastadoPeriodo);
    saldoGeneral = round2(saldoGeneral + saldoFinal);

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${indice + 1}</td>
      <td>${escapeHtml(emp.nombre)}</td>
      <td>${escapeHtml(emp.cargo || "")}</td>
      <td>${formatoHHMM(saldoInicialPeriodo)}</td>
      <td>${formatoHHMM(ganadoPeriodo)}</td>
      <td>${formatoHHMM(gastadoPeriodo)}</td>
      <td>${formatoHHMM(saldoFinal)}</td>
      <td>${formatoDiasHoras(saldoFinal)}</td>
      <td>${diasGozados}</td>`;
    tbody.appendChild(tr);
  });
  const tabla = document.getElementById("tabla-banco");
  const tfoot = tabla.querySelector("tfoot") || tabla.createTFoot();
  tfoot.innerHTML = `
    <tr>
      <td></td><td><strong>TOTAL</strong></td><td></td>
      <td></td>
      <td>${formatoHHMM(ganadoGeneral)}</td>
      <td>${formatoHHMM(gastadoGeneral)}</td>
      <td>${formatoHHMM(saldoGeneral)}</td>
      <td>${formatoDiasHoras(saldoGeneral)}</td>
      <td></td>
    </tr>`;
}
document.getElementById("buscar-banco").addEventListener("input", renderBanco);

// ---------------- Render: Horas deducidas ----------------
function renderDeducidas() {
  const tbody = document.querySelector("#tabla-deducidas tbody");
  tbody.innerHTML = "";
  const { desde, hasta } = getRangoFechas();
  const busquedaDeducidas = document.getElementById("buscar-deducidas")?.value || "";
  let totalBanco = 0;
  registrosFiltrados(desde, hasta)
    .filter(r => deduccionBanco(r) > 0)
    .forEach((r, indice) => {
      const emp = empleados.find(e => e.id === r.employeeId);
      const nombre = emp ? emp.nombre : r.employeeNombre || "";
      const cargo = emp?.cargo || "";
      if (!coincideBusqueda(nombre, busquedaDeducidas) && !coincideBusqueda(cargo, busquedaDeducidas)) return;
      const horasBanco = deduccionBanco(r);
      totalBanco = round2(totalBanco + horasBanco);
      const textoBanco = formatoDiasHoras(horasBanco);
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${indice + 1}</td>
        <td>${escapeHtml(nombre)}</td>
        <td>${escapeHtml(cargo)}</td>
        <td>${r.fecha}</td>
        <td>${textoBanco}</td>
        <td>${escapeHtml(r.observaciones || "")}</td>`;
      tbody.appendChild(tr);
    });
  const tablaBanco = document.getElementById("tabla-deducidas");
  const tfootBanco = tablaBanco.querySelector("tfoot") || tablaBanco.createTFoot();
  tfootBanco.innerHTML = `
    <tr><td></td><td><strong>TOTAL</strong></td><td></td><td></td>
    <td>${formatoHHMM(totalBanco)}</td><td></td></tr>`;

  const tbodyVac = document.querySelector("#tabla-vacaciones-horas tbody");
  tbodyVac.innerHTML = "";
  const busquedaVacaciones = document.getElementById("buscar-vacaciones-horas")?.value || "";
  let totalVacaciones = 0;
  registrosFiltrados(desde, hasta)
    .filter(r => deduccionVacaciones(r) > 0)
    .forEach((r, indice) => {
      const emp = empleados.find(e => e.id === r.employeeId);
      const nombre = emp ? emp.nombre : r.employeeNombre || "";
      const cargo = emp?.cargo || "";
      if (!coincideBusqueda(nombre, busquedaVacaciones) && !coincideBusqueda(cargo, busquedaVacaciones)) return;
      const horasVac = deduccionVacaciones(r);
      totalVacaciones = round2(totalVacaciones + horasVac);
      const textoVac = formatoDiasHoras(horasVac);
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${indice + 1}</td>
        <td>${escapeHtml(nombre)}</td>
        <td>${escapeHtml(cargo)}</td>
        <td>${r.fecha}</td>
        <td>${textoVac}</td>
        <td>${escapeHtml(r.observaciones || "")}</td>`;
      tbodyVac.appendChild(tr);
    });
  const tablaVacaciones = document.getElementById("tabla-vacaciones-horas");
  const tfootVacaciones = tablaVacaciones.querySelector("tfoot") || tablaVacaciones.createTFoot();
  tfootVacaciones.innerHTML = `
    <tr><td></td><td><strong>TOTAL</strong></td><td></td><td></td>
    <td>${formatoHHMM(totalVacaciones)}</td><td></td></tr>`;
}
document.getElementById("buscar-deducidas").addEventListener("input", renderDeducidas);
document.getElementById("buscar-vacaciones-horas").addEventListener("input", renderDeducidas);

function textoCoberturaIncidencia(reg) {
  if (reg?.constanciaMedica || reg?.coberturaTardanza === "constancia") {
    return "Sin deducción (constancia médica/clínica)";
  }
  switch (reg?.coberturaTardanza) {
    case "acumulado":
      return "Se deduce del control de horas acumuladas";
    case "vacaciones":
      return "Se deduce de vacaciones";
    case "salario":
    default:
      return "Se deduce del salario";
  }
}

function notaIncidenciaExcel(tipo, horasFaltantes, reg) {
  if (!(horasFaltantes > 0)) return "";
  const etiqueta = tipo === "llegada" ? "Llegada tarde" : "Salida temprano";
  const lineas = [
    `${etiqueta}: ${formatoHHMM(horasFaltantes)} (${formatoDiasHoras(horasFaltantes)})`,
    textoCoberturaIncidencia(reg)
  ];
  if (reg?.observaciones) lineas.push(`Obs.: ${reg.observaciones}`);
  return lineas.join("\n");
}

function formatoVacaciones(horas, tipo = "") {
  return formatoDiasHoras(tipo === "vacaciones" ? 8 : (horas || 0));
}

// ---------------- Exportar a Excel ----------------
document.getElementById("btn-exportar").addEventListener("click", async () => {
  const btn = document.getElementById("btn-exportar");
  const { desde, hasta } = getRangoFechas();
  if (!desde || !hasta) return alert("Elige la fecha 'Desde' y 'Hasta' del periodo primero.");
  const enPeriodo = registrosFiltrados(desde, hasta);

  // Preparar los registros por día con las mismas reglas de horario y horas
  // que se usan en el control diario.
  const fechasPeriodo = listarFechas(desde, hasta);
  const etiquetasFechasPeriodo = etiquetasFechasExcel(fechasPeriodo);
  const nombresUsados = new Set();
  const hojasPorDia = fechasPeriodo.map(fecha => {
    const filas = empleados.filter(e => e.activo !== false).map((emp, indice) => {
      const reg = registros.find(r => r.employeeId === emp.id && r.fecha === fecha);

      // Días especiales (Subsidio, A cuenta de acumulado, Falta, Permiso,
      // Vacaciones) se muestran como una franja de color de una sola línea,
      // igual que en el Excel original.
      if (reg && reg.tipo !== "normal" && COLOR_TIPO_ESPECIAL[reg.tipo]) {
        return {
          "N°": indice + 1,
          "Cargo": emp.cargo || "",
          "Nombre": emp.nombre,
          _especial: { texto: ETIQUETAS_TIPO[reg.tipo].toUpperCase(), color: COLOR_TIPO_ESPECIAL[reg.tipo] }
        };
      }

      // Registro normal guardado
      if (reg && reg.tipo === "normal") {
        function horaExcel(hhmm) {
          if (!hhmm) return "";
          const [hora, minuto] = hhmm.split(":").map(Number);
          return ((hora || 0) * 60 + (minuto || 0)) / 1440;
        }
        const calculoReal = calculoJornadaReal(reg);

        const filaExcel = indice + 3;
        const horarioDia = horarioEsperado(fecha);
        let formulaLlegada = { formula: '""', result: "" };
        let formulaEntradaAntes = { formula: '""', result: "" };
        let formulaSalidaDespues = { formula: '""', result: "" };
        let formulaTotal = gananciaBanco(reg) - deduccionBanco(reg);

        if (horarioDia) {
          const entradaEsperada = horarioDia.entrada.split(":").map(Number);
          const salidaEsperada = horarioDia.salida.split(":").map(Number);
          const horaEntradaFormula = `${entradaEsperada[0]},${entradaEsperada[1] || 0},0`;
          const horaSalidaFormula = `${salidaEsperada[0]},${salidaEsperada[1] || 0},0`;
          const enTemporada = esTemporada(fecha);
          const conAlmuerzo = cubreHoraAlmuerzo(minutosHora(horarioDia.entrada), minutosHora(horarioDia.salida));
          const expresionLlegada = conAlmuerzo
            ? `((D${filaExcel}-TIME(${horaEntradaFormula}))-MAX(0,MIN(D${filaExcel},TIME(13,0,0))-TIME(12,0,0)))`
            : `(D${filaExcel}-TIME(${horaEntradaFormula}))`;
          formulaLlegada = {
            formula: `IF(OR(D${filaExcel}="",D${filaExcel}<=TIME(${horaEntradaFormula})),"",ROUND(${expresionLlegada}*24,2)/24)`,
            result: calculoReal.llegadaTardeHoras || ""
          };
          formulaEntradaAntes = enTemporada
            ? { formula: '""', result: "" }
            : {
                formula: `IF(OR(D${filaExcel}="",D${filaExcel}>=TIME(${horaEntradaFormula})),"",ROUND((TIME(${horaEntradaFormula})-D${filaExcel})*24,2)/24)`,
                result: calculoReal.horasAcumuladasEntrada || ""
              };
          formulaSalidaDespues = enTemporada
            ? { formula: '""', result: "" }
            : {
                formula: `IF(OR(D${filaExcel}="",E${filaExcel}=""),"",ROUND(MAX(0,(E${filaExcel}+${Number(reg.diasDespuesSalida) || 0}+${(Number(reg.diasDespuesSalida) === 0 ? `IF(D${filaExcel}>E${filaExcel},1,0)` : "0")}-TIME(${horaSalidaFormula})))*24,2)/24)`,
                result: calculoReal.horasAcumuladasSalidas || ""
              };
        } else {
          formulaSalidaDespues = reg.modoDiaEspecial === "banco"
            ? {
                formula: `IF(OR(D${filaExcel}="",E${filaExcel}=""),"",ROUND(MAX(0,(E${filaExcel}+${Number(reg.diasDespuesSalida) || 0}+${(Number(reg.diasDespuesSalida) === 0 ? `IF(D${filaExcel}>E${filaExcel},1,0)` : "0")}-D${filaExcel})*24),2)/24)`,
                result: calculoReal.horasAcumuladasSalidas || ""
              }
            : { formula: '""', result: "" };
        }

        if (horarioDia && (reg.horasExtraPagadas || 0) > 0 && (reg.horasAcumuladasSalidas || 0) === 0) {
          formulaSalidaDespues = { formula: '""', result: "" };
        }

        return {
          "N°": indice + 1,
          "Cargo": emp.cargo || "",
          "Nombre": emp.nombre,
          "Entrada": horaExcel(reg.horaEntrada),
          "Salida": horaExcel(reg.horaSalida),
          "Llegada Tarde": formulaLlegada,
          "HORAS ACUMULADAS ENTRADA": formulaEntradaAntes,
          "HORAS ACUMULADAS SALIDAS": formulaSalidaDespues,
          "Total": {
            formula: `ROUND((SUM(G${filaExcel}:H${filaExcel})-${Number(deduccionBanco(reg)) / 24})*24,2)/24`,
            result: formulaTotal
          },
          "Observaciones": reg.observaciones || "",
          _llegadaTarde: calculoReal.llegadaTardeHoras > 0,
          _salidaTemprano: calculoReal.salidaTempranoHoras > 0,
          _notaLlegadaTarde: notaIncidenciaExcel("llegada", calculoReal.llegadaTardeHoras, reg),
          _notaSalidaTemprano: notaIncidenciaExcel("salida", calculoReal.salidaTempranoHoras, reg),
          _diasDespuesSalida: Number(reg.diasDespuesSalida) || 0
        };
      }

      // Sin registro guardado en la base de datos para este día
      return {
        "N°": indice + 1,
        "Cargo": emp.cargo || "",
        "Nombre": emp.nombre,
        "Entrada": "",
        "Salida": "",
        "Llegada Tarde": "",
        "HORAS ACUMULADAS ENTRADA": "",
        "HORAS ACUMULADAS SALIDAS": "",
        "Total": "",
        "Observaciones": ""
      };
    });

    // Nombre de pestaña estilo "12-09"; evita duplicados si el periodo cruza años
    const [anio, mes, dia] = fecha.split("-");
    let nombreHoja = `${dia}-${mes}`;
    if (nombresUsados.has(nombreHoja)) nombreHoja = `${dia}-${mes}-${anio}`;
    nombresUsados.add(nombreHoja);

    const titulo = `REPORTE DE ASISTENCIA ${Number(dia)} DE ${MESES_LARGOS[Number(mes) - 1]} DEL ${anio}.`;
    const totalDia = filas.reduce((total, fila) => {
      if (fila._especial) return total;
      total.entrada += fila["HORAS ACUMULADAS ENTRADA"]?.result || 0;
      total.salida += fila["HORAS ACUMULADAS SALIDAS"]?.result || 0;
      total.tarde += fila["Llegada Tarde"]?.result || 0;
      total.control += fila.Total?.result || 0;
      return total;
    }, { entrada: 0, salida: 0, tarde: 0, control: 0 });
    const totalFila = {
      "N°": "",
      "Cargo": "",
      "Nombre": "TOTAL DEL DÍA",
      "Entrada": "",
      "Salida": "",
      "Llegada Tarde": {
        formula: formulaSumaDuraciones(`F3:F${Math.max(3, 2 + filas.length)}`),
        result: totalDia.tarde
      },
      "HORAS ACUMULADAS ENTRADA": {
        formula: formulaSumaDuraciones(`G3:G${Math.max(3, 2 + filas.length)}`),
        result: totalDia.entrada
      },
      "HORAS ACUMULADAS SALIDAS": {
        formula: formulaSumaDuraciones(`H3:H${Math.max(3, 2 + filas.length)}`),
        result: totalDia.salida
      },
      "Total": {
        formula: formulaSumaDuraciones(`I3:I${Math.max(3, 2 + filas.length)}`),
        result: totalDia.control
      },
      "Observaciones": ""
    };

    return {
      fecha,
      nombre: nombreHoja,
      titulo,
      tituloColumna: 5,
      especialDesde: 3,
      anchos: [6, 16.85546875, 43.140625, 20, 19.140625, 19.140625, 23.5, 23.5, 17.5703125, 26.140625],
      columnas: COLUMNAS_REGISTRO_DIARIO,
      formatos: {
        "Entrada": "hh:mm AM/PM",
        "Salida": "hh:mm AM/PM",
        "Llegada Tarde": FORMATO_DURACION_EXCEL,
        "HORAS ACUMULADAS ENTRADA": FORMATO_DURACION_EXCEL,
        "HORAS ACUMULADAS SALIDAS": FORMATO_DURACION_EXCEL,
        "Total": FORMATO_DURACION_EXCEL
      },
      omitirCerosEnColumnas: ["Llegada Tarde", "HORAS ACUMULADAS ENTRADA", "HORAS ACUMULADAS SALIDAS"],
      totalFila,
      filas
    };
  });

  const columnasPorFecha = fechasPeriodo.map((fecha, indice) => ({
    fecha,
    entrada: `dia${indice}Entrada`,
    salida: `dia${indice}Salida`,
    extras: `dia${indice}Extras`
  }));
  const empleadosActivos = empleados.filter(emp => emp.activo !== false);
  function formulaHorasAcumuladasDia(fecha, reg, indiceEmpleado, indiceFecha, horarioDia) {
    const filaExcel = indiceEmpleado + 6;
    const columnaEntrada = `${letraColumnaExcel(5 + indiceFecha * 3)}${filaExcel}`;
    const columnaSalida = `${letraColumnaExcel(6 + indiceFecha * 3)}${filaExcel}`;
    const enTemporada = temporadas.some(temporada => (
      temporada.activa &&
      fecha >= temporada.fechaInicio &&
      (!temporada.fechaFin || fecha <= temporada.fechaFin)
    ));
    if (enTemporada) return null;

    const horaExcel = (hora) => {
      const [horaDia, minuto] = hora.split(":").map(Number);
      return `TIME(${horaDia},${minuto || 0},0)`;
    };
    const componentes = [];

    if (horarioDia) {
      componentes.push(`MAX(0,${horaExcel(horarioDia.entrada)}-${columnaEntrada})`);
      const extraPagada = reg &&
        (reg.horasExtraPagadas || 0) > 0 &&
        (reg.horasAcumuladasSalidas || 0) === 0;
      if (!enTemporada && !extraPagada) {
        componentes.push(`MAX(0,IF(${columnaSalida}<${columnaEntrada},${columnaSalida}+1,${columnaSalida})-${horaExcel(horarioDia.salida)})`);
      }
    } else if (reg?.tipo === "normal" && reg.modoDiaEspecial === "banco") {
      const diasCruce = Number(reg.diasDespuesSalida) || 0;
      componentes.push(`MAX(0,${columnaSalida}+${diasCruce}-${columnaEntrada} + ${diasCruce === 0 ? `IF(${columnaSalida}<${columnaEntrada},1,0)` : "0"})`);
    } else {
      return null;
    }

    const sumaHoras = `(${componentes.join("+")})`;
    return `IF(COUNT(${columnaEntrada},${columnaSalida})<2,"",IF(${sumaHoras}>0,ROUND(${sumaHoras}*24,2)/24,""))`;
  }
  const filasAsistencia = empleadosActivos.map((emp, indiceEmpleado) => {
    const fila = {
      "N°": indiceEmpleado + 1,
      "Nombres y apellidos": emp.nombre,
      "Cargo": emp.cargo || "",
      "Total de horas": 0,
      "Avisos y observaciones": "",
      _employeeId: emp.id,
      _especiales: {},
      _llegadaTardePorFecha: {},
      _salidaTempranoPorFecha: {},
      _notaLlegadaTardePorFecha: {},
      _notaSalidaTempranoPorFecha: {},
      _cruceSalidaPorFecha: {}
    };
    const avisos = [];

    hojasPorDia.forEach((hoja, indiceFecha) => {
      const columnas = columnasPorFecha[indiceFecha];
      const datosDia = hoja.filas[indiceEmpleado];
      const reg = registros.find(r => r.employeeId === emp.id && r.fecha === hoja.fecha);
      if (!datosDia) return;
      const fechaAviso = hoja.fecha.split("-").reverse().join("/");

      if (datosDia._especial) {
        fila[columnas.entrada] = datosDia._especial.texto;
        fila._especiales[indiceFecha] = datosDia._especial.color;
        avisos.push(`${fechaAviso}: ${datosDia._especial.texto}`);
      } else if (!reg) {
        const horarioDia = horarioEsperado(hoja.fecha);
        const formula = formulaHorasAcumuladasDia(hoja.fecha, null, indiceEmpleado, indiceFecha, horarioDia);
        if (formula) fila[columnas.extras] = { formula, result: "" };
      } else if (reg.tipo === "normal") {
        fila[columnas.entrada] = datosDia.Entrada;
        fila[columnas.salida] = datosDia.Salida;
        const calculoReal = calculoJornadaReal(reg);
        fila._llegadaTardePorFecha[indiceFecha] = calculoReal.llegadaTardeHoras > 0;
        fila._salidaTempranoPorFecha[indiceFecha] = calculoReal.salidaTempranoHoras > 0;
        if (calculoReal.llegadaTardeHoras > 0) {
          fila._notaLlegadaTardePorFecha[indiceFecha] = notaIncidenciaExcel("llegada", calculoReal.llegadaTardeHoras, reg);
        }
        if (calculoReal.salidaTempranoHoras > 0) {
          fila._notaSalidaTempranoPorFecha[indiceFecha] = notaIncidenciaExcel("salida", calculoReal.salidaTempranoHoras, reg);
        }
        const entradaDecimal = parseHHMM(reg.horaEntrada);
        const salidaDecimal = parseHHMM(reg.horaSalida);
        fila._cruceSalidaPorFecha[indiceFecha] = Number(reg.diasDespuesSalida) ||
          (salidaDecimal < entradaDecimal ? 1 : 0);
        const horarioDia = horarioEsperado(hoja.fecha);
        const horasAcumuladas = (datosDia["HORAS ACUMULADAS ENTRADA"]?.result || 0)
          + (datosDia["HORAS ACUMULADAS SALIDAS"]?.result || 0);
        const formula = formulaHorasAcumuladasDia(
          hoja.fecha,
          reg,
          indiceEmpleado,
          indiceFecha,
          horarioDia
        );
        fila[columnas.extras] = formula
          ? { formula, result: horasAcumuladas || "" }
          : horasAcumuladas || "";
        fila["Total de horas"] += horasAcumuladas;

        const horasExtraPagadas = horasExtraPagadasReal(reg);
        if (horasExtraPagadas > 0) {
          avisos.push(`${fechaAviso}: horas extras pagadas ${formatoHHMM(horasExtraPagadas)}`);
        }
        const incidenciaReal = calculoJornadaReal(reg);
        if (incidenciaReal.llegadaTardeHoras > 0) {
          avisos.push(`${fechaAviso}: llegada tarde ${formatoHHMM(incidenciaReal.llegadaTardeHoras)}`);
        }
        if (incidenciaReal.salidaTempranoHoras > 0) {
          avisos.push(`${fechaAviso}: salida antes de hora ${formatoHHMM(incidenciaReal.salidaTempranoHoras)}`);
        }
        const horasDeducidas = deduccionBanco(reg);
        if (horasDeducidas > 0) {
          avisos.push(`${fechaAviso}: deducción de ${formatoHHMM(horasDeducidas)} del control de horas`);
        }
      }

      if (reg?.observaciones) avisos.push(`${fechaAviso}: ${reg.observaciones}`);
    });

    fila["Total de horas"] = round2(fila["Total de horas"]);
    fila["Avisos y observaciones"] = avisos.join(" | ");
    return fila;
  });

  // Hoja separada de horas extra pagadas. Solo contiene entrada, salida y
  // horas extra por día; no mezcla avisos, deducciones ni acumulados.
  const filasHorasExtras = empleadosActivos.map((emp, indiceEmpleado) => {
    const fila = {
      "N°": indiceEmpleado + 1,
      "Nombres y apellidos": emp.nombre,
      "Cargo": emp.cargo || "",
      "Total horas extra": 0,
      _employeeId: emp.id
    };
    let totalHorasExtra = 0;

    fechasPeriodo.forEach((fecha, indiceFecha) => {
      const columnas = columnasPorFecha[indiceFecha];
      const reg = registros.find(r => r.employeeId === emp.id && r.fecha === fecha);
      if (!reg || reg.tipo !== "normal") {
        fila[columnas.entrada] = "";
        fila[columnas.salida] = "";
        fila[columnas.extras] = "";
        return;
      }

      const horaExcel = (hhmm) => {
        if (!hhmm) return "";
        const [hora, minuto] = hhmm.split(":").map(Number);
        return ((hora || 0) * 60 + (minuto || 0)) / 1440;
      };
      fila[columnas.entrada] = horaExcel(reg.horaEntrada);
      fila[columnas.salida] = horaExcel(reg.horaSalida);

      const horasExtra = horasExtraPagadasReal(reg);
      fila[columnas.extras] = horasExtra > 0 ? horasExtra : "";
      fila._diasDespuesSalida = Number(reg.diasDespuesSalida) || 0;
      const calculoReal = calculoJornadaReal(reg);
      fila[`_${columnas.entrada}LlegadaTarde`] = calculoReal.llegadaTardeHoras > 0;
      fila[`_${columnas.salida}SalidaTemprano`] = calculoReal.salidaTempranoHoras > 0;
      if (calculoReal.llegadaTardeHoras > 0) {
        fila[`_${columnas.entrada}NotaLlegadaTarde`] = notaIncidenciaExcel("llegada", calculoReal.llegadaTardeHoras, reg);
      }
      if (calculoReal.salidaTempranoHoras > 0) {
        fila[`_${columnas.salida}NotaSalidaTemprano`] = notaIncidenciaExcel("salida", calculoReal.salidaTempranoHoras, reg);
      }
      const entradaDecimal = parseHHMM(reg.horaEntrada);
      const salidaDecimal = parseHHMM(reg.horaSalida);
      fila[`_${columnas.salida}CruceDias`] = Number(reg.diasDespuesSalida) ||
        (salidaDecimal < entradaDecimal ? 1 : 0);
      totalHorasExtra = round2(totalHorasExtra + horasExtra);
    });

    fila["Total horas extra"] = totalHorasExtra;
    return fila;
  });
  const hayExtrasPagadasEnPeriodo = enPeriodo.some(reg =>
    reg.tipo === "normal" && horasExtraPagadasReal(reg) > 0
  );

  // Igual que las páginas "Acumuladas"/"Deducidas": una fila por colaborador
  // y una columna por cada día del periodo, mostrando cuánto se ganó o
  // dedujo del control de horas ese día puntual.
  function celdaAcumuladoTexto(reg) {
    if (!reg) return "—";
    switch (reg.tipo) {
      case "subsidio": return "SUB";
      case "falta": return "FALTA";
      case "permiso": return "PERMISO AUTORIZADO";
      case "vacaciones": return "VAC";
      case "sucursal_fosforera": return "SUC. FOSFORERA";
      case "a_cuenta_acumulado": return "—";
      default: {
        const g = gananciaBanco(reg);
        return g > 0 ? formatoHHMM(g) : "—";
      }
    }
  }
  function celdaDeducidaTexto(reg) {
    if (!reg) return "—";
    switch (reg.tipo) {
      case "subsidio": return "SUB";
      case "falta": return "FALTA";
      case "permiso": return "PERMISO AUTORIZADO";
      case "vacaciones": return "VAC";
      case "sucursal_fosforera": return "SUC. FOSFORERA";
      default: {
        const horas = deduccionBanco(reg);
        if (horas > 0) {
          return formatoHHMM(horas);
        }
        return "—";
      }
    }
  }

  function letraColumnaExcel(numero) {
    let letra = "";
    while (numero > 0) {
      const resto = (numero - 1) % 26;
      letra = String.fromCharCode(65 + resto) + letra;
      numero = Math.floor((numero - 1) / 26);
    }
    return letra;
  }
  const filaInicialReportes = 3;
  const primeraColumnaFechaAcumulado = 10;
  const ultimaColumnaFechaAcumulado = primeraColumnaFechaAcumulado + fechasPeriodo.length - 1;
  const primeraColumnaFechaDeducido = 4;
  const ultimaColumnaFechaDeducido = primeraColumnaFechaDeducido + fechasPeriodo.length - 1;
  const columnaAjusteFueraPeriodo = ultimaColumnaFechaAcumulado + 1;
  const filasBanco = empleados.map((emp, indice) => {
    const propios = enPeriodo.filter(r =>
      r.employeeId === emp.id &&
      (!emp.saldoInicialFecha || r.fecha >= emp.saldoInicialFecha)
    );
    const ganadoPeriodo = round2(propios.reduce((a, r) => a + gananciaBanco(r), 0));
    const gastadoPeriodo = round2(propios.reduce((a, r) => a + deduccionBanco(r), 0));
    const saldoInicialPeriodo = calcularSaldoBancoInicioPeriodo(emp, desde, hasta);
    const saldoFinal = round2(saldoInicialPeriodo + ganadoPeriodo - gastadoPeriodo);
    const filaExcel = filaInicialReportes + indice;
    const ajusteFueraPeriodo = round2(
      saldoFinal - (saldoInicialPeriodo + ganadoPeriodo - gastadoPeriodo)
    );
    const fila = {
      "N°": indice + 1,
      "Empleado": emp.nombre,
      "Cargo": emp.cargo || "",
      "Saldo inicial": saldoInicialPeriodo,
      "Ganado en periodo": {
        formula: formulaSumaDuraciones(`${letraColumnaExcel(primeraColumnaFechaAcumulado)}${filaExcel}:${letraColumnaExcel(ultimaColumnaFechaAcumulado)}${filaExcel}`),
        result: ganadoPeriodo
      },
      "Gastado en periodo": {
        formula: formulaSumaDuraciones(`'Reporte de horas deducidas'!${letraColumnaExcel(primeraColumnaFechaDeducido)}${filaExcel}:${letraColumnaExcel(ultimaColumnaFechaDeducido)}${filaExcel}`),
        result: gastadoPeriodo
      },
      "Saldo final": {
        formula: `ROUND((D${filaExcel}+E${filaExcel}-F${filaExcel}+${letraColumnaExcel(columnaAjusteFueraPeriodo)}${filaExcel})*24,2)/24`,
        result: saldoFinal
      },
      "Días disponibles": formatoDiasHoras(saldoFinal),
      "Días gozados en periodo": propios.filter(r => r.tipo === "a_cuenta_acumulado").length || "",
      "_AjusteFueraPeriodo": ajusteFueraPeriodo
    };
    fechasPeriodo.forEach((f, indiceFecha) => {
      const etiqueta = etiquetasFechasPeriodo[indiceFecha];
      const reg = registros.find(r => r.employeeId === emp.id && r.fecha === f);
      if (!reg || (emp.saldoInicialFecha && f < emp.saldoInicialFecha)) {
        fila[etiqueta] = "";
      } else if (["subsidio", "falta", "permiso", "vacaciones", "a_cuenta_acumulado", "sucursal_fosforera"].includes(reg.tipo)) {
        fila[etiqueta] = celdaAcumuladoTexto(reg);
      } else {
        const indiceAsistencia = empleadosActivos.findIndex(empleado => empleado.id === emp.id);
        if (indiceAsistencia >= 0) {
          const filaAsistencia = indiceAsistencia + 6;
          const columnaAsistencia = letraColumnaExcel(7 + indiceFecha * 3);
          fila[etiqueta] = {
            formula: `'Asistencia por periodo'!${columnaAsistencia}${filaAsistencia}`,
            result: gananciaBanco(reg)
          };
        } else {
          fila[etiqueta] = gananciaBanco(reg);
        }
      }
    });
    return fila;
  });

  const filasDeducidas = empleados.map((emp, indice) => {
    const fila = { "N°": indice + 1, "Empleado": emp.nombre, "Cargo": emp.cargo || "" };
    fechasPeriodo.forEach((f, indiceFecha) => {
      const etiqueta = etiquetasFechasPeriodo[indiceFecha];
      const reg = registros.find(r => r.employeeId === emp.id && r.fecha === f);
      if (!reg || (emp.saldoInicialFecha && f < emp.saldoInicialFecha)) {
        fila[etiqueta] = "";
      } else if (["subsidio", "falta", "permiso", "vacaciones", "sucursal_fosforera"].includes(reg.tipo)) {
        fila[etiqueta] = celdaDeducidaTexto(reg);
      } else {
        fila[etiqueta] = deduccionBanco(reg);
      }
    });
      const filaExcel = filaInicialReportes + indice;
      fila["Total periodo"] = {
        formula: formulaSumaDuraciones(`${letraColumnaExcel(primeraColumnaFechaDeducido)}${filaExcel}:${letraColumnaExcel(ultimaColumnaFechaDeducido)}${filaExcel}`),
        result: round2(enPeriodo
          .filter(r => r.employeeId === emp.id && (!emp.saldoInicialFecha || r.fecha >= emp.saldoInicialFecha))
          .reduce((total, r) => total + deduccionBanco(r), 0))
      };
    return fila;
  });

  const ultimaFilaReportes = Math.max(filaInicialReportes, filaInicialReportes + empleados.length - 1);
  const totalGanadoPeriodo = round2(filasBanco.reduce((total, fila) => total + fila["Ganado en periodo"].result, 0));
  const totalGastadoPeriodo = round2(filasBanco.reduce((total, fila) => total + fila["Gastado en periodo"].result, 0));
  const totalSaldoInicial = round2(filasBanco.reduce((total, fila) => total + (fila["Saldo inicial"] || 0), 0));
  const totalSaldoFinal = round2(filasBanco.reduce((total, fila) => total + fila["Saldo final"].result, 0));
  const totalAjusteFueraPeriodo = round2(filasBanco.reduce((total, fila) => total + fila._AjusteFueraPeriodo, 0));
  const totalFilaBanco = {
      "N°": "",
      "Empleado": "TOTAL",
      "Cargo": "",
      "Saldo inicial": totalSaldoInicial,
      "Ganado en periodo": {
        formula: formulaSumaDuraciones(`E${filaInicialReportes}:E${ultimaFilaReportes}`),
        result: totalGanadoPeriodo
      },
      "Gastado en periodo": {
        formula: formulaSumaDuraciones(`F${filaInicialReportes}:F${ultimaFilaReportes}`),
        result: totalGastadoPeriodo
      },
      "Saldo final": {
        formula: formulaSumaDuraciones(`G${filaInicialReportes}:G${ultimaFilaReportes}`),
        result: totalSaldoFinal
      },
      "Días disponibles": "",
      "Días gozados en periodo": "",
      "_AjusteFueraPeriodo": {
        formula: `SUM(${letraColumnaExcel(columnaAjusteFueraPeriodo)}${filaInicialReportes}:${letraColumnaExcel(columnaAjusteFueraPeriodo)}${ultimaFilaReportes})`,
        result: totalAjusteFueraPeriodo
      }
  };
  fechasPeriodo.forEach((fecha, indiceFecha) => {
      const columna = primeraColumnaFechaAcumulado + indiceFecha;
      const etiqueta = etiquetasFechasPeriodo[indiceFecha];
      const totalDia = round2(filasBanco.reduce((total, fila) => (
        total + (
          typeof fila[etiqueta] === "number"
            ? fila[etiqueta]
            : (fila[etiqueta]?.result || 0)
        )
      ), 0));
      totalFilaBanco[etiqueta] = {
        formula: formulaSumaDuraciones(`${letraColumnaExcel(columna)}${filaInicialReportes}:${letraColumnaExcel(columna)}${ultimaFilaReportes}`),
        result: totalDia
      };
  });
  const totalFilaDeducidas = {
      "N°": "",
      "Empleado": "TOTAL",
      "Cargo": "",
      "Total periodo": {
        formula: formulaSumaDuraciones(`${letraColumnaExcel(ultimaColumnaFechaDeducido + 1)}${filaInicialReportes}:${letraColumnaExcel(ultimaColumnaFechaDeducido + 1)}${ultimaFilaReportes}`),
        result: totalGastadoPeriodo
      }
  };
  fechasPeriodo.forEach((fecha, indiceFecha) => {
      const columna = primeraColumnaFechaDeducido + indiceFecha;
      const etiqueta = etiquetasFechasPeriodo[indiceFecha];
      const totalDia = round2(filasDeducidas.reduce((total, fila) => (
        total + (typeof fila[etiqueta] === "number" ? fila[etiqueta] : 0)
      ), 0));
      totalFilaDeducidas[etiqueta] = {
        formula: formulaSumaDuraciones(`${letraColumnaExcel(columna)}${filaInicialReportes}:${letraColumnaExcel(columna)}${ultimaFilaReportes}`),
        result: totalDia
      };
  });

  const avisosPorEmpleado = new Map(
    filasAsistencia.map(fila => [fila._employeeId, fila["Avisos y observaciones"]])
  );
  const filasResumenPeriodo = empleados.map((emp, indice) => {
    const filaBanco = filasBanco[indice];
    const registrosEmpleadoPeriodo = enPeriodo.filter(reg => reg.employeeId === emp.id);
    const horasExtraPagadas = round2(registrosEmpleadoPeriodo.reduce(
      (total, reg) => total + horasExtraPagadasReal(reg), 0
    ));
    const horasSalario = round2(registrosEmpleadoPeriodo.reduce(
      (total, reg) => total + deduccionSalario(reg), 0
    ));
    const horasVacaciones = round2(registrosEmpleadoPeriodo.reduce(
      (total, reg) => total + deduccionVacaciones(reg), 0
    ));
    const filaExcelBanco = filaInicialReportes + indice;
    const filaExcelAsistencia = 6 + indice;
    const filaExcelResumen = 12 + indice;
    const referenciasHorasAcumuladas = fechasPeriodo
      .map((fecha, indiceFecha) => ({ fecha, indiceFecha }))
      .filter(({ fecha }) => !emp.saldoInicialFecha || fecha >= emp.saldoInicialFecha)
      .map(({ indiceFecha }) => `'Asistencia por periodo'!${letraColumnaExcel(7 + indiceFecha * 3)}${filaExcelAsistencia}`);
    const formulaHorasAcumuladas = referenciasHorasAcumuladas.length
      ? formulaSumaDuraciones(referenciasHorasAcumuladas.join(","))
      : "0";
    const columnaTotalDeducido = letraColumnaExcel(4 + fechasPeriodo.length);

    return {
      "N°": indice + 1,
      "Colaborador": emp.nombre,
      "Cargo": emp.cargo || "",
      "Horas acumuladas": {
        formula: formulaHorasAcumuladas,
        result: filaBanco["Ganado en periodo"].result
      },
      "Horas deducidas": {
        formula: `'Reporte de horas deducidas'!${columnaTotalDeducido}${filaExcelBanco}`,
        result: filaBanco["Gastado en periodo"].result
      },
      "Horas netas": {
        formula: `ROUND((D${filaExcelResumen}-E${filaExcelResumen})*24,2)/24`,
        result: round2(filaBanco["Ganado en periodo"].result - filaBanco["Gastado en periodo"].result)
      },
      "Horas extra pagadas": horasExtraPagadas,
      "Deducciones salario": horasSalario,
      "Deducciones vacaciones": horasVacaciones,
      "Días gozados": {
        formula: `'Reporte de horas acumuladas'!I${filaExcelBanco}`,
        result: Number(filaBanco["Días gozados en periodo"]) || 0
      },
      "Saldo inicial de horas": {
        formula: `'Reporte de horas acumuladas'!D${filaExcelBanco}`,
        result: filaBanco["Saldo inicial"]
      },
      "Saldo final de horas": {
        formula: `ROUND((K${filaExcelResumen}+F${filaExcelResumen})*24,2)/24`,
        result: filaBanco["Saldo final"].result
      },
      "Avisos y observaciones": avisosPorEmpleado.get(emp.id) || ""
    };
  });

  const nombreArchivo = `Reporte_Asistencia_${desde ? formatoFechaDMY(desde) : "inicio"}_a_${hasta ? formatoFechaDMY(hasta) : "hoy"}.xlsx`;
  const textoOriginal = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Generando...";
  try {
    const hojasExportadas = [
      {
        tipo: "asistencia-periodo",
        nombre: "Asistencia por periodo",
        titulo: `REPORTE DE ASISTENCIA DEL ${formatoFechaDMY(desde)} AL ${formatoFechaDMY(hasta)}.`,
        periodo: `Período: ${formatoFechaDMY(desde)} al ${formatoFechaDMY(hasta)}`,
        fechas: columnasPorFecha,
        filas: filasAsistencia,
        colorPestana: "FF8F101F"
      }
    ];
    if (hayExtrasPagadasEnPeriodo) {
      hojasExportadas.push({
        tipo: "horas-extras-periodo",
        nombre: "Reporte de horas extras",
        titulo: `REPORTE DE HORAS EXTRAS DEL ${formatoFechaDMY(desde)} AL ${formatoFechaDMY(hasta)}.`,
        periodo: `Período: ${formatoFechaDMY(desde)} al ${formatoFechaDMY(hasta)}`,
        fechas: columnasPorFecha,
        filas: filasHorasExtras,
        colorPestana: "FFD62839"
      });
    }
    hojasExportadas.push(
      {
        nombre: "Reporte de horas acumuladas",
        titulo: `REPORTE DE HORAS ACUMULADAS DEL ${formatoFechaDMY(desde)} AL ${formatoFechaDMY(hasta)}.`,
        filas: filasBanco,
        columnas: [
          "N°", "Empleado", "Cargo", "Saldo inicial", "Ganado en periodo",
          "Gastado en periodo", "Saldo final", "Días disponibles",
          "Días gozados en periodo", ...etiquetasFechasPeriodo, "_AjusteFueraPeriodo"
        ],
        columnasOcultas: ["_AjusteFueraPeriodo"],
        formatos: {
          "Saldo inicial": FORMATO_DURACION_EXCEL,
          "Ganado en periodo": FORMATO_DURACION_EXCEL,
          "Gastado en periodo": FORMATO_DURACION_EXCEL,
          "Saldo final": FORMATO_DURACION_EXCEL,
          "_AjusteFueraPeriodo": FORMATO_DURACION_EXCEL,
          ...Object.fromEntries(etiquetasFechasPeriodo.map(etiqueta => [etiqueta, FORMATO_DURACION_EXCEL]))
        },
        omitirCerosEnColumnas: etiquetasFechasPeriodo,
        totalFila: totalFilaBanco,
        colorPestana: "FF8F101F"
      },
      {
        nombre: "Reporte de horas deducidas",
        titulo: `REPORTE DE HORAS DEDUCIDAS DEL ${formatoFechaDMY(desde)} AL ${formatoFechaDMY(hasta)}.`,
        filas: filasDeducidas,
        columnas: ["N°", "Empleado", "Cargo", ...etiquetasFechasPeriodo, "Total periodo"],
        formatos: {
          "Total periodo": FORMATO_DURACION_EXCEL,
          ...Object.fromEntries(etiquetasFechasPeriodo.map(etiqueta => [etiqueta, FORMATO_DURACION_EXCEL]))
        },
        omitirCerosEnColumnas: etiquetasFechasPeriodo,
        totalFila: totalFilaDeducidas,
        colorPestana: "FFB71C1C"
      },
      {
        tipo: "resumen-periodo",
        nombre: "Resumen del periodo",
        titulo: "RESUMEN GENERAL DEL PERIODO",
        periodo: `Período: ${formatoFechaDMY(desde)} al ${formatoFechaDMY(hasta)}`,
        filas: filasResumenPeriodo,
        colorPestana: "FF8F101F"
      }
    );
    await exportarExcelBonito(hojasExportadas, nombreArchivo);
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
});

// ---------------- Utilidades ----------------
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

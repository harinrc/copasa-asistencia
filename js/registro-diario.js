// Registro diario: entrada/salida por empleado, cálculo del banco de horas.
// Esta página solo LEE temporadas/feriados/horario (se configuran en sus
// propias páginas) y ESCRIBE únicamente en la colección "registros".
import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, doc, addDoc, deleteDoc, setDoc, getDoc,
  onSnapshot, query, orderBy, serverTimestamp, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { formatoHHMM, parseHHMM, fechaLocalHoy, ordenarEmpleados, coincideBusqueda, minutosSinAlmuerzo } from "./formato.js";

let currentUser = null;
let isAdmin = false;
let empleados = [];
let registros = [];
let temporadas = [];
let feriados = [];
let horario = { entrada: "08:00", salida: "17:00", entradaSabado: "08:00", salidaSabado: "12:00" };

const ETIQUETAS_TIPO = {
  normal: "Normal", subsidio: "Subsidio (INSS)", a_cuenta_acumulado: "A cuenta de horas acumuladas",
  falta: "A cuenta de salario", permiso: "Permiso autorizado (clínico, emergencia, familiar u otro)", vacaciones: "Vacaciones",
  sucursal_fosforera: "Laborando en Sucursal Fosforera"
};

// ---------------- Auth guard ----------------
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.replace("login.html");
    return;
  }
  currentUser = user;
  document.getElementById("user-email").textContent = user.email;
  const snap = await getDoc(doc(db, "users", user.uid));
  isAdmin = snap.exists() && snap.data().role === "admin";
  document.getElementById("user-role").textContent = isAdmin ? "Administrador" : "Empleado";
  document.querySelectorAll(".dia-menu.admin-only").forEach(el => el.style.display = isAdmin ? "" : "none");
  iniciarListeners();
});

document.getElementById("logout-btn").addEventListener("click", () => signOut(auth));

// ---------------- Listeners en tiempo real ----------------
function iniciarListeners() {
  onSnapshot(collection(db, "empleados"), (snap) => {
    empleados = ordenarEmpleados(snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(e => e.activo !== false));
    renderRegistroDiario();
  });

  onSnapshot(query(collection(db, "registros"), orderBy("fecha", "desc")), (snap) => {
    registros = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderRegistroDiario();
  });

  onSnapshot(query(collection(db, "temporadas"), orderBy("fechaInicio", "desc")), (snap) => {
    temporadas = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderTemporadaIndicador();
    renderRegistroDiario();
  });

  onSnapshot(query(collection(db, "feriados"), orderBy("fecha", "desc")), (snap) => {
    feriados = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderTemporadaIndicador();
    actualizarMenuFeriado();
    renderRegistroDiario();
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
    renderRegistroDiario();
  });
}

// ---------------- Helpers de reglas (solo lectura) ----------------
function esFeriado(fecha) {
  return feriados.some(f => f.fecha === fecha);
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

  const entrada = toMinutos(r.horaEntrada);
  const diasDespuesSalida = Number(r.diasDespuesSalida) || 0;
  const salidaAjustada = salidaConCruce(r.horaEntrada, r.horaSalida, diasDespuesSalida);
  const horarioDia = horarioEsperado(r.fecha);
  if (!horarioDia) {
    const trabajadas = round2(duracionJornadaMinutosConDias(r.horaEntrada, r.horaSalida, diasDespuesSalida) / 60);
    if (r.modoDiaEspecial === "banco") {
      return { horasAcumuladasEntrada: 0, horasAcumuladasSalidas: trabajadas, horasExtraPagadas: 0, llegadaTardeHoras: 0, salidaTempranoHoras: 0 };
    }
    return { horasAcumuladasEntrada: 0, horasAcumuladasSalidas: 0, horasExtraPagadas: trabajadas, llegadaTardeHoras: 0, salidaTempranoHoras: 0 };
  }

  const entradaEsperada = toMinutos(horarioDia.entrada);
  const salidaEsperada = toMinutos(horarioDia.salida);
  const antes = round2(Math.max(0, entradaEsperada - entrada) / 60);
  const despues = round2(Math.max(0, salidaAjustada - salidaEsperada) / 60);
  const llegadaTardeHoras = round2(minutosSinAlmuerzo(entradaEsperada, entrada, entradaEsperada, salidaEsperada) / 60);
  const salidaTempranoHoras = round2(minutosSinAlmuerzo(salidaAjustada, salidaEsperada, entradaEsperada, salidaEsperada) / 60);
  if (esTemporada(r.fecha) || esGuardadaComoExtraPagada(r)) {
    return {
      horasAcumuladasEntrada: 0,
      horasAcumuladasSalidas: 0,
      horasExtraPagadas: round2(antes + despues) || round2(r.horasExtraPagadas || 0),
      llegadaTardeHoras,
      salidaTempranoHoras
    };
  }
  if (round2(antes + despues) === 0) {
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
function esDiaEspecial(fecha) {
  return esFeriado(fecha) || new Date(`${fecha}T00:00:00`).getDay() === 0;
}

// Horario esperado ese día como {entrada, salida} en "HH:MM", o null si es
// domingo/feriado (ahí no se asume nada por defecto).
function horarioEsperado(fecha) {
  if (esDiaEspecial(fecha)) return null;
  const esSabado = new Date(`${fecha}T00:00:00`).getDay() === 6;
  return esSabado
    ? { entrada: horario.entradaSabado, salida: horario.salidaSabado }
    : { entrada: horario.entrada, salida: horario.salida };
}

// Duración de la jornada esperada ese día en horas (0 si domingo/feriado).
function horasJornadaEsperada(fecha) {
  const h = horarioEsperado(fecha);
  if (!h) return 0;
  const entradaMin = toMinutos(h.entrada);
  const salidaMin = toMinutos(h.salida);
  return round2(minutosSinAlmuerzo(entradaMin, salidaMin, entradaMin, salidaMin) / 60);
}

// ---------------- Saldo del banco de horas (para avisar deudas) ----------------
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
  return round2((r.horasAcumuladasEntrada || 0) + (r.horasAcumuladasSalidas || 0));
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

// Saldo del banco de un empleado justo ANTES de una fecha (no incluye ese día),
// para poder avisar si ya debe horas antes de deducirle más.
function saldoBancoAntesDe(empId, fecha) {
  const emp = empleados.find(e => e.id === empId);
  if (!emp) return 0;
  if (emp.saldoInicialFecha && fecha < emp.saldoInicialFecha) return 0;
  const relevantes = registros.filter(r =>
    r.employeeId === empId &&
    (!emp.saldoInicialFecha || r.fecha >= emp.saldoInicialFecha) &&
    r.fecha < fecha
  );
  const ganado = relevantes.reduce((a, r) => a + gananciaBanco(r), 0);
  const gastado = relevantes.reduce((a, r) => a + deduccionBanco(r), 0);
  return round2((emp.saldoInicialHoras || 0) + ganado - gastado);
}

function mensajeSaldo(saldo) {
  if (saldo < 0) return `⚠️ Este colaborador ya DEBE ${formatoHHMM(Math.abs(saldo))} de horas acumuladas. Si continúas, la deuda aumentará.`;
  return `💰 Control de horas disponible antes de este día: ${formatoHHMM(saldo)}.`;
}

function renderTemporadaIndicador() {
  const fecha = document.getElementById("registro-fecha").value;
  const el = document.getElementById("temporada-indicador");
  if (!fecha || !el) return;
  if (esFeriado(fecha)) {
    el.textContent = "📅 Este día está marcado como feriado.";
  } else if (new Date(`${fecha}T00:00:00`).getDay() === 0) {
    el.textContent = "📅 Este día es domingo.";
  } else if (esTemporada(fecha)) {
    el.textContent = "⚠️ Esta fecha está en temporada: las horas después del horario se pagan como extra (no se acumulan al control de horas).";
  } else {
    el.textContent = "Fuera de temporada: las horas después del horario se acumulan al control de horas.";
  }
}

// ---------------- Navegación de fecha ----------------
document.getElementById("registro-fecha").addEventListener("change", () => {
  renderRegistroDiario();
  renderTemporadaIndicador();
  actualizarMenuFeriado();
});

function sumarDias(fechaStr, dias) {
  const fecha = new Date(`${fechaStr}T00:00:00`);
  fecha.setDate(fecha.getDate() + dias);
  return fecha.toISOString().slice(0, 10);
}

document.getElementById("btn-dia-anterior").addEventListener("click", () => {
  const input = document.getElementById("registro-fecha");
  input.value = sumarDias(getFechaRegistro(), -1);
  renderRegistroDiario();
  renderTemporadaIndicador();
  actualizarMenuFeriado();
});
document.getElementById("btn-dia-siguiente").addEventListener("click", () => {
  const input = document.getElementById("registro-fecha");
  input.value = sumarDias(getFechaRegistro(), 1);
  renderRegistroDiario();
  renderTemporadaIndicador();
  actualizarMenuFeriado();
});
document.getElementById("btn-dia-hoy").addEventListener("click", () => {
  const input = document.getElementById("registro-fecha");
  input.value = fechaLocalHoy();
  renderRegistroDiario();
  renderTemporadaIndicador();
  actualizarMenuFeriado();
});

// ---------------- Menú discreto: marcar/quitar feriado del día actual ----------------
function actualizarMenuFeriado() {
  const btnMarcar = document.getElementById("btn-marcar-feriado");
  const btnQuitar = document.getElementById("btn-quitar-feriado");
  if (!btnMarcar || !btnQuitar) return;
  const esFeriadoHoy = feriados.some(f => f.fecha === getFechaRegistro());
  btnMarcar.hidden = esFeriadoHoy;
  btnQuitar.hidden = !esFeriadoHoy;
}

document.getElementById("btn-dia-menu")?.addEventListener("click", (e) => {
  e.stopPropagation();
  actualizarMenuFeriado();
  const panel = document.getElementById("dia-menu-panel");
  panel.hidden = !panel.hidden;
});
document.addEventListener("click", () => {
  const panel = document.getElementById("dia-menu-panel");
  if (panel) panel.hidden = true;
});

document.getElementById("btn-marcar-feriado")?.addEventListener("click", () => {
  document.getElementById("dia-menu-panel").hidden = true;
  const fecha = getFechaRegistro();
  const html = `
    <p class="auth-hint" style="text-align:left;margin:0 0 0.75rem;">
      Se marcará <strong>${fecha}</strong> como feriado. Ese día dejará de
      asumir el horario por defecto para todos.
    </p>
    ${campo("f-nombre-feriado", "Nombre (opcional, ej. Día de la Independencia)", "text", "")}
  `;
  abrirModal("Marcar como feriado", html, async () => {
    const nombre = document.getElementById("f-nombre-feriado").value.trim();
    await addDoc(collection(db, "feriados"), { fecha, nombre });
    cerrarModal();
  });
});

document.getElementById("btn-quitar-feriado")?.addEventListener("click", async () => {
  document.getElementById("dia-menu-panel").hidden = true;
  const fecha = getFechaRegistro();
  const feriado = feriados.find(f => f.fecha === fecha);
  if (!feriado) return;
  if (confirm(`¿Quitar el feriado registrado en ${fecha}?`)) {
    await deleteDoc(doc(db, "feriados", feriado.id));
  }
});

document.getElementById("btn-marcar-todos-normal")?.addEventListener("click", async () => {
  const fecha = getFechaRegistro();
  const horarioHoy = horarioEsperado(fecha);
  if (!horarioHoy) {
    return alert("Este día es domingo o feriado, no tiene horario laboral estándar configurado.");
  }
  const pendientes = empleados.filter(emp => !registros.some(r => r.employeeId === emp.id && r.fecha === fecha));
  if (pendientes.length === 0) {
    return alert("Todos los colaboradores ya tienen registro para esta fecha.");
  }
  if (!confirm(`¿Aplicar horario estándar (${horarioHoy.entrada} a ${horarioHoy.salida}) a los ${pendientes.length} colaboradores pendientes del ${fecha}?`)) {
    return;
  }

  const btn = document.getElementById("btn-marcar-todos-normal");
  const textoOriginal = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Aplicando...";
  try {
    const batch = writeBatch(db);
    pendientes.forEach(emp => {
      const docRef = doc(db, "registros", `${emp.id}_${fecha}`);
      batch.set(docRef, {
        employeeId: emp.id,
        employeeNombre: emp.nombre,
        fecha,
        tipo: "normal",
        horaEntrada: horarioHoy.entrada,
        horaSalida: horarioHoy.salida,
        modoDiaEspecial: "",
        coberturaTardanza: "",
        constanciaMedica: false,
        llegadaTardeHoras: 0,
        salidaTempranoHoras: 0,
        horasAcumuladasEntrada: 0,
        horasAcumuladasSalidas: 0,
        horasExtraPagadas: 0,
        horasDeducidasBanco: 0,
        horasDeducidasSalario: 0,
        horasDeducidasVacaciones: 0,
        observaciones: "",
        actualizadoEn: serverTimestamp(),
        actualizadoPor: currentUser?.email || "admin"
      });
    });
    await batch.commit();
  } catch (err) {
    console.error(err);
    alert("Error al aplicar horario: " + (err?.message || err));
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
});

document.getElementById("btn-limpiar-dia")?.addEventListener("click", async () => {
  document.getElementById("dia-menu-panel").hidden = true;
  const fecha = getFechaRegistro();
  const delDia = registros.filter(r => r.fecha === fecha);
  if (delDia.length === 0) return alert("No hay registros guardados en esta fecha.");
  if (!confirm(`¿Estás seguro de limpiar los ${delDia.length} registros del día ${fecha}? Volverán a quedar en 'Sin registro'.`)) return;

  const batch = writeBatch(db);
  delDia.forEach(r => {
    batch.delete(doc(db, "registros", r.id));
  });
  await batch.commit();
});

function getFechaRegistro() {
  const input = document.getElementById("registro-fecha");
  if (!input.value) input.value = fechaLocalHoy();
  return input.value;
}

// ---------------- Render ----------------
function renderRegistroDiario() {
  const fecha = getFechaRegistro();
  const tbody = document.querySelector("#tabla-registro-diario tbody");
  tbody.innerHTML = "";
  const busqueda = document.getElementById("buscar-registro")?.value || "";
  empleados
    .filter(emp => coincideBusqueda(emp.nombre, busqueda) || coincideBusqueda(emp.cargo, busqueda))
    .forEach((emp, indice) => {
    const regReal = registros.find(r => r.employeeId === emp.id && r.fecha === fecha);
    const tr = document.createElement("tr");
    const registrosHastaFecha = registros.filter(r =>
      r.employeeId === emp.id &&
      r.fecha <= fecha &&
      (!emp.saldoInicialFecha || r.fecha >= emp.saldoInicialFecha)
    );
    const saldoBaseActivo = !emp.saldoInicialFecha || fecha >= emp.saldoInicialFecha;
    const acumuladoHastaFecha = round2(
      (saldoBaseActivo ? (emp.saldoInicialHoras || 0) : 0) +
      registrosHastaFecha.reduce((total, r) =>
        total + gananciaBanco(r) - deduccionBanco(r), 0)
    );

    if (!regReal) {
      tr.innerHTML = `
        <td>${indice + 1}</td>
        <td>${escapeHtml(emp.cargo || "")}</td>
        <td>${escapeHtml(emp.nombre)}</td>
        <td><span class="badge" style="background:#e5e7eb;color:#6b7280;">Sin registro</span></td>
        <td>—</td>
        <td>—</td>
        <td>—</td>
        <td>—</td>
        <td>—</td>
        <td>—</td>
        <td>—</td>
        <td>—</td>
        <td>${formatoHHMM(acumuladoHastaFecha)}</td>
        <td>—</td>
        <td class="admin-only">
          <button class="icon-btn quick-apply" data-action="aplicar-estandar" data-emp="${emp.id}" data-fecha="${fecha}" title="Aplicar horario estándar en 1 clic">⚡</button>
          <button class="icon-btn edit" data-action="editar-registro" data-emp="${emp.id}" data-fecha="${fecha}" title="Editar o registrar excepción">✏️</button>
        </td>`;
    } else {
      const reg = regReal;
      const esNormal = reg.tipo === "normal";
      const totalDia = gananciaBanco(reg) - deduccionBanco(reg);
      const calculoReal = calculoJornadaReal(reg);
      tr.innerHTML = `
        <td>${indice + 1}</td>
        <td>${escapeHtml(emp.cargo || "")}</td>
        <td>${escapeHtml(emp.nombre)}</td>
        <td>${ETIQUETAS_TIPO[reg.tipo] || "—"}${reg.modoDiaEspecial ? ` <span class="badge" style="background:${reg.modoDiaEspecial === "banco" ? "#0ea5e9" : "#f59e0b"};color:#fff;">${reg.modoDiaEspecial === "banco" ? "control" : "salario"}</span>` : ""}${reg.coberturaTardanza === "vacaciones" ? ` <span class="badge" style="background:#a855f7;color:#fff;">a cta. vacaciones</span>` : ""}${reg.coberturaTardanza === "acumulado" ? ` <span class="badge" style="background:#0ea5e9;color:#fff;">a cta. acumulado</span>` : ""}${reg.constanciaMedica ? ` <span class="badge" style="background:var(--primary-dark);color:#fff;">constancia médica</span>` : ""}</td>
        <td class="${calculoReal.llegadaTardeHoras > 0 ? "celda-incidencia" : ""}">${reg.horaEntrada || (esNormal ? "—" : "—")}</td>
        <td class="${calculoReal.salidaTempranoHoras > 0 ? "celda-incidencia" : ""}">${reg.horaSalida || (esNormal ? "—" : "—")}</td>
        <td>${esNormal ? formatoHHMM(calculoReal.llegadaTardeHoras) : "—"}</td>
        <td>${esNormal ? formatoHHMM(calculoReal.salidaTempranoHoras) : "—"}</td>
        <td>${esNormal ? formatoHHMM(calculoReal.horasExtraPagadas) : "—"}</td>
        <td>${esNormal ? formatoHHMM(calculoReal.horasAcumuladasEntrada) : "—"}</td>
        <td>${esNormal ? formatoHHMM(calculoReal.horasAcumuladasSalidas) : "—"}</td>
        <td>${formatoHHMM(totalDia)}</td>
        <td>${formatoHHMM(acumuladoHastaFecha)}</td>
        <td>${escapeHtml(reg.observaciones || "")}</td>
        <td class="admin-only">
          <button class="icon-btn edit" data-action="editar-registro" data-emp="${emp.id}" data-fecha="${fecha}" title="Editar">✏️</button>
          <button class="icon-btn delete" data-action="eliminar-registro" data-id="${reg.id}" title="Eliminar">🗑️</button>
        </td>`;
    }
    tbody.appendChild(tr);
  });
  document.querySelectorAll("#tabla-registro-diario .admin-only").forEach(el => el.style.display = isAdmin ? "" : "none");
  const empleadosFiltrados = empleados.filter(emp =>
    coincideBusqueda(emp.nombre, busqueda) || coincideBusqueda(emp.cargo, busqueda)
  );
  const totalesDia = empleadosFiltrados.reduce((total, emp) => {
    const reg = registros.find(r => r.employeeId === emp.id && r.fecha === fecha);
    if (!reg) return total;
    const calculoReal = calculoJornadaReal(reg);
    total.llegadaTarde += calculoReal.llegadaTardeHoras;
    total.salidaTemprano += calculoReal.salidaTempranoHoras;
    total.extrasPagadas += calculoReal.horasExtraPagadas;
    total.entrada += calculoReal.horasAcumuladasEntrada;
    total.salida += calculoReal.horasAcumuladasSalidas;
    total.control += gananciaBanco(reg) - deduccionBanco(reg);
    return total;
  }, { llegadaTarde: 0, salidaTemprano: 0, extrasPagadas: 0, entrada: 0, salida: 0, control: 0 });
  const tabla = document.getElementById("tabla-registro-diario");
  const tfoot = tabla.querySelector("tfoot") || tabla.createTFoot();
  tfoot.innerHTML = `
    <tr>
      <td></td><td></td><td><strong>TOTAL DEL DÍA</strong></td><td></td><td></td><td></td>
      <td>${formatoHHMM(round2(totalesDia.llegadaTarde))}</td>
      <td>${formatoHHMM(round2(totalesDia.salidaTemprano))}</td>
      <td>${formatoHHMM(round2(totalesDia.extrasPagadas))}</td>
      <td>${formatoHHMM(round2(totalesDia.entrada))}</td>
      <td>${formatoHHMM(round2(totalesDia.salida))}</td>
      <td>${formatoHHMM(round2(totalesDia.control))}</td>
      <td></td><td></td><td></td>
    </tr>`;
  renderTemporadaIndicador();
}
document.getElementById("buscar-registro").addEventListener("input", renderRegistroDiario);

// ---------------- Cálculo del día (banco de horas) ----------------
function toMinutos(hhmm) {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function duracionJornadaMinutos(horaEntrada, horaSalida) {
  return duracionJornadaMinutosConDias(horaEntrada, horaSalida, 0);
}

function duracionJornadaMinutosConDias(horaEntrada, horaSalida, diasDespuesSalida = 0) {
  const entrada = toMinutos(horaEntrada);
  let salida = toMinutos(horaSalida);
  if (entrada == null || salida == null) return 0;
  salida += Math.max(0, diasDespuesSalida) * 24 * 60;
  if (diasDespuesSalida === 0 && salida < entrada) salida += 24 * 60;
  return Math.max(0, salida - entrada);
}

function salidaConCruce(horaEntrada, horaSalida, diasDespuesSalida = 0) {
  const entrada = toMinutos(horaEntrada);
  let salida = toMinutos(horaSalida);
  if (entrada == null || salida == null) return salida;
  salida += Math.max(0, diasDespuesSalida) * 24 * 60;
  if (diasDespuesSalida === 0 && salida < entrada) salida += 24 * 60;
  return salida;
}

function calcularDia({ horaEntrada, horaSalida, fecha, modoDiaEspecial, diasDespuesSalida = 0 }) {
  const entrada = toMinutos(horaEntrada);
  const salida = toMinutos(horaSalida);
  if (entrada == null || salida == null) {
    return { llegadaTardeHoras: 0, salidaTempranoHoras: 0, horasAcumuladasEntrada: 0, horasAcumuladasSalidas: 0, horasExtraPagadas: 0 };
  }

  const esDomingo = new Date(`${fecha}T00:00:00`).getDay() === 0;

  // Feriado o domingo trabajado: no hay horario "estándar" ese día. Administración
  // decide si esas horas se pagan como salario (por defecto) o se acumulan al banco.
  if (esFeriado(fecha) || esDomingo) {
    const horasTrabajadas = round2(duracionJornadaMinutosConDias(horaEntrada, horaSalida, diasDespuesSalida) / 60);
    if (modoDiaEspecial === "banco") {
      return { llegadaTardeHoras: 0, salidaTempranoHoras: 0, horasAcumuladasEntrada: 0, horasAcumuladasSalidas: horasTrabajadas, horasExtraPagadas: 0 };
    }
    return { llegadaTardeHoras: 0, salidaTempranoHoras: 0, horasAcumuladasEntrada: 0, horasAcumuladasSalidas: 0, horasExtraPagadas: horasTrabajadas };
  }

  const esSabado = new Date(`${fecha}T00:00:00`).getDay() === 6;
  const entradaEst = toMinutos(esSabado ? horario.entradaSabado : horario.entrada);
  const salidaEst = toMinutos(esSabado ? horario.salidaSabado : horario.salida);

  const salidaAjustada = salidaConCruce(horaEntrada, horaSalida, diasDespuesSalida);
  const llegadaTardeHoras = round2(minutosSinAlmuerzo(entradaEst, entrada, entradaEst, salidaEst) / 60);
  const salidaTempranoHoras = round2(minutosSinAlmuerzo(salidaAjustada, salidaEst, entradaEst, salidaEst) / 60);
  const horasAcumuladasEntrada = round2(Math.max(0, entradaEst - entrada) / 60);
  const extraSalida = round2(Math.max(0, salidaAjustada - salidaEst) / 60);
  const extraEntrada = round2(Math.max(0, entradaEst - entrada) / 60);
  const enTemporada = esTemporada(fecha);
  return {
    llegadaTardeHoras,
    salidaTempranoHoras,
    horasAcumuladasEntrada: enTemporada ? 0 : horasAcumuladasEntrada,
    horasAcumuladasSalidas: enTemporada ? 0 : extraSalida,
    horasExtraPagadas: enTemporada ? round2(extraEntrada + extraSalida) : 0
  };
}

function round2(n) { return Math.round(n * 100) / 100; }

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

// ---------------- Acciones de la tabla ----------------
document.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;

  if (btn.dataset.action === "aplicar-estandar") {
    const emp = empleados.find(x => x.id === btn.dataset.emp);
    const fecha = btn.dataset.fecha;
    const horarioHoy = horarioEsperado(fecha);
    if (!horarioHoy) {
      return alert("Este día es domingo o feriado, no tiene horario laboral estándar configurado. Usa el botón ✏️ para registrar la jornada.");
    }
    const data = {
      employeeId: emp.id,
      employeeNombre: emp.nombre,
      fecha,
      tipo: "normal",
      horaEntrada: horarioHoy.entrada,
      horaSalida: horarioHoy.salida,
      modoDiaEspecial: "",
      coberturaTardanza: "",
      constanciaMedica: false,
      llegadaTardeHoras: 0,
      salidaTempranoHoras: 0,
      horasAcumuladasEntrada: 0,
      horasAcumuladasSalidas: 0,
      horasExtraPagadas: 0,
      horasDeducidasBanco: 0,
      horasDeducidasSalario: 0,
      horasDeducidasVacaciones: 0,
      observaciones: "",
      actualizadoEn: serverTimestamp(),
      actualizadoPor: currentUser?.email || "admin"
    };
    await setDoc(doc(db, "registros", `${emp.id}_${fecha}`), data);
  }
  if (btn.dataset.action === "editar-registro") {
    const emp = empleados.find(x => x.id === btn.dataset.emp);
    const fecha = btn.dataset.fecha;
    const reg = registros.find(r => r.employeeId === emp.id && r.fecha === fecha);
    abrirFormRegistro(emp, fecha, reg);
  }
  if (btn.dataset.action === "eliminar-registro") {
    if (confirm("¿Eliminar este registro del día? Esto NO borra al empleado ni ningún otro dato, solo este día puntual. El control de horas se recalculará al instante.")) {
      await deleteDoc(doc(db, "registros", btn.dataset.id));
    }
  }
});

function abrirFormRegistro(emp, fecha, reg = null) {
  const tipoActual = reg?.tipo || "normal";
  const horarioHoy = horarioEsperado(fecha);
  const entradaPrellenada = reg?.horaEntrada || (!reg && tipoActual === "normal" ? horarioHoy?.entrada || "" : "");
  const salidaPrellenada = reg?.horaSalida || (!reg && tipoActual === "normal" ? horarioHoy?.salida || "" : "");
  const diasSalidaPrellenado = Number(reg?.diasDespuesSalida) || (entradaPrellenada && salidaPrellenada && toMinutos(salidaPrellenada) < toMinutos(entradaPrellenada) ? 1 : 0);
  const html = `
    <p class="auth-hint" style="text-align:left;margin:0 0 0.5rem;"><strong>${escapeHtml(emp.nombre)}</strong> · ${fecha}</p>
    <div class="modal-body-field">
      <label for="f-tipo">Tipo de día</label>
      <select id="f-tipo">
        <option value="normal" ${tipoActual === "normal" ? "selected" : ""}>Normal (marca entrada/salida)</option>
        <option value="subsidio" ${tipoActual === "subsidio" ? "selected" : ""}>Subsidio (INSS, no descuenta nada)</option>
        <option value="a_cuenta_acumulado" ${tipoActual === "a_cuenta_acumulado" ? "selected" : ""}>A cuenta de horas acumuladas</option>
        <option value="falta" ${tipoActual === "falta" ? "selected" : ""}>A cuenta de salario</option>
        <option value="permiso" ${tipoActual === "permiso" ? "selected" : ""}>Permiso autorizado (clínico, emergencia, familiar u otro)</option>
        <option value="vacaciones" ${tipoActual === "vacaciones" ? "selected" : ""}>Vacaciones</option>
        <option value="sucursal_fosforera" ${tipoActual === "sucursal_fosforera" ? "selected" : ""}>Laborando en Sucursal Fosforera (no descuenta nada)</option>
      </select>
    </div>
    <div id="campos-normal" ${(tipoActual !== "normal" && tipoActual !== "subsidio") ? "hidden" : ""}>
      ${campo("f-entrada", "Hora de entrada" , "time", entradaPrellenada)}
      ${campo("f-salida", "Hora de salida (informativo si es subsidio)", "time", salidaPrellenada)}
      <div class="modal-body-field">
        <label for="f-dias-salida">¿En qué día ocurre la salida?</label>
        <select id="f-dias-salida">
          <option value="0" ${diasSalidaPrellenado === 0 ? "selected" : ""}>Mismo día</option>
          <option value="1" ${diasSalidaPrellenado === 1 ? "selected" : ""}>1 día después (24 horas máximo al mismo horario)</option>
          <option value="2" ${diasSalidaPrellenado === 2 ? "selected" : ""}>2 días después</option>
          <option value="3" ${diasSalidaPrellenado === 3 ? "selected" : ""}>3 días después</option>
          <option value="4" ${diasSalidaPrellenado === 4 ? "selected" : ""}>4 días después</option>
          <option value="5" ${diasSalidaPrellenado === 5 ? "selected" : ""}>5 días después</option>
          <option value="6" ${diasSalidaPrellenado === 6 ? "selected" : ""}>6 días después</option>
          <option value="7" ${diasSalidaPrellenado === 7 ? "selected" : ""}>7 días después</option>
        </select>
        <p class="auth-hint" style="text-align:left;margin:0.35rem 0 0;">Selecciona la diferencia real entre el día de entrada y el día de salida. Esto permite turnos de más de 24 horas sin asumirlos automáticamente.</p>
      </div>
      ${esDiaEspecial(fecha) ? `
      <div class="modal-body-field">
        <label for="f-modo-especial">Este día es domingo/feriado. ¿Cómo se paga lo trabajado?</label>
        <select id="f-modo-especial">
          <option value="pago" ${(!reg || reg.modoDiaEspecial !== "banco") ? "selected" : ""}>Pago de horas extra (salario)</option>
          <option value="banco" ${reg?.modoDiaEspecial === "banco" ? "selected" : ""}>Horas acumuladas (control de horas)</option>
        </select>
      </div>` : `
      <div class="modal-body-field">
        <label for="f-cobertura">Si llegó tarde o salió temprano, ¿cómo se cubre?</label>
        <select id="f-cobertura">
          <option value="salario" ${(!reg || reg.coberturaTardanza === "salario" || !reg.coberturaTardanza) ? "selected" : ""}>Se descuenta del salario</option>
          <option value="acumulado" ${reg?.coberturaTardanza === "acumulado" ? "selected" : ""}>Se descuenta del control de horas acumuladas</option>
          <option value="vacaciones" ${reg?.coberturaTardanza === "vacaciones" ? "selected" : ""}>Se descuenta de sus vacaciones</option>
          <option value="constancia" ${reg?.coberturaTardanza === "constancia" ? "selected" : ""}>Constancia médica/clínica (no se descuenta nada)</option>
        </select>
        <p class="auth-hint" style="text-align:left;margin:0.35rem 0 0;">Solo aplica si la hora de entrada/salida quedó fuera del horario. Si coincide con el horario normal, no se descuenta nada de todas formas.</p>
      </div>`}
    </div>
    <div id="campos-acuenta" ${tipoActual !== "a_cuenta_acumulado" ? "hidden" : ""}>
      ${campo("f-horas-deducidas", "Horas a descontar del control de horas HH:MM (día completo = 08:00)", "text", formatoHHMM(reg?.horasDeducidasBanco ?? 8), 'placeholder="08:00" pattern="-?[0-9]+:[0-9]{2}"')}
      <p class="auth-hint" style="text-align:left;margin:0.35rem 0 0;">${mensajeSaldo(saldoBancoAntesDe(emp.id, fecha))}</p>
    </div>
    <div id="campos-falta" ${tipoActual !== "falta" ? "hidden" : ""}>
      ${campo("f-horas-salario", "Horas a deducir del salario HH:MM (día completo por defecto)", "text", formatoHHMM(reg?.horasDeducidasSalario ?? horasJornadaEsperada(fecha)), 'placeholder="08:00" pattern="-?[0-9]+:[0-9]{2}"')}
    </div>
    <div class="modal-body-field">
      <label for="f-notas">Observaciones</label>
      <textarea id="f-notas" rows="2">${escapeHtml(reg?.observaciones || "")}</textarea>
    </div>
  `;

  abrirModal(reg ? "Editar registro diario" : "Nuevo registro diario", html, async () => {
    const tipo = document.getElementById("f-tipo").value;
    const horaEntrada = document.getElementById("f-entrada")?.value || "";
    const horaSalida = document.getElementById("f-salida")?.value || "";
    const diasDespuesSalida = Number(document.getElementById("f-dias-salida")?.value || 0);
    let diasDespuesConfirmados = diasDespuesSalida;
    let horasDeducidasBanco = tipo === "a_cuenta_acumulado"
      ? parseHHMM(document.getElementById("f-horas-deducidas").value)
      : 0;
    const coberturaTardanza = document.getElementById("f-cobertura")?.value || "salario";

    let calculo = { llegadaTardeHoras: 0, salidaTempranoHoras: 0, horasAcumuladasEntrada: 0, horasAcumuladasSalidas: 0, horasExtraPagadas: 0 };
    const modoDiaEspecial = document.getElementById("f-modo-especial")?.value || "pago";
    if (tipo === "normal") {
      if (!horaEntrada || !horaSalida) return alert("Debes indicar hora de entrada y salida.");
      if (horaEntrada === horaSalida && diasDespuesSalida === 0) {
        const duro24Horas = confirm("La entrada y salida tienen la misma hora. ¿Confirmas que la salida fue al día siguiente y el turno duró 24 horas?");
        if (duro24Horas) diasDespuesConfirmados = 1;
      } else if (horaEntrada === horaSalida && diasDespuesSalida >= 1) {
        const confirmado = confirm(`La entrada y salida son iguales. ¿Confirmas que la salida ocurre ${diasDespuesSalida} día(s) después y que el turno durará ${diasDespuesSalida * 24} horas?`);
        if (!confirmado) return;
      }
      calculo = calcularDia({ horaEntrada, horaSalida, fecha, modoDiaEspecial, diasDespuesSalida: diasDespuesConfirmados });
    }

    // La llegada tarde/salida temprano se cubre según lo seleccionado:
    // salario (por defecto), horas acumuladas, vacaciones o constancia médica.
    const horasTardanza = round2((calculo.llegadaTardeHoras || 0) + (calculo.salidaTempranoHoras || 0));
    let horasDeducidasSalario = 0;
    let horasDeducidasVacaciones = 0;
    if (tipo === "vacaciones") {
      horasDeducidasVacaciones = 8;
    }
    if (tipo === "normal" && !esDiaEspecial(fecha) && horasTardanza > 0) {
      if (coberturaTardanza === "vacaciones") horasDeducidasVacaciones = horasTardanza;
      else if (coberturaTardanza === "acumulado") horasDeducidasBanco = horasTardanza;
      else if (coberturaTardanza === "salario") horasDeducidasSalario = horasTardanza;
      // "constancia": todas quedan en 0, no se descuenta nada
    }
    if (tipo === "falta") {
      horasDeducidasSalario = parseHHMM(document.getElementById("f-horas-salario").value);
    }

    const seGuardaHorario = tipo === "normal" || tipo === "subsidio";
    const data = {
      employeeId: emp.id,
      employeeNombre: emp.nombre,
      fecha,
      tipo,
      horaEntrada: seGuardaHorario ? horaEntrada : "",
      horaSalida: seGuardaHorario ? horaSalida : "",
      diasDespuesSalida: seGuardaHorario ? diasDespuesConfirmados : 0,
      modoDiaEspecial: tipo === "normal" && esDiaEspecial(fecha) ? modoDiaEspecial : "",
      coberturaTardanza: tipo === "normal" && !esDiaEspecial(fecha) ? coberturaTardanza : "",
      constanciaMedica: tipo === "normal" && coberturaTardanza === "constancia",
      horasDeducidasBanco,
      horasDeducidasSalario,
      horasDeducidasVacaciones,
      ...calculo,
      observaciones: document.getElementById("f-notas").value.trim(),
      actualizadoEn: serverTimestamp(),
      actualizadoPor: currentUser.email
    };

    // ID determinístico: un solo registro por empleado y fecha (evita duplicados)
    await setDoc(doc(db, "registros", `${emp.id}_${fecha}`), data);
    cerrarModal();
  });

  document.getElementById("f-tipo").addEventListener("change", (e) => {
    const tipo = e.target.value;
    document.getElementById("campos-normal").hidden = tipo !== "normal" && tipo !== "subsidio";
    document.getElementById("campos-acuenta").hidden = tipo !== "a_cuenta_acumulado";
    document.getElementById("campos-falta").hidden = tipo !== "falta";
  });
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

# Control de Asistencia - Comercializadora Panamericana S. A. (COPASA)

Sistema web para registrar asistencia, control de horas, horas extra, deducciones,
vacaciones y feriados. Está diseñado como PWA y utiliza Firebase Authentication y
Firestore para sincronizar los datos entre usuarios autorizados.

## Publicación

El proyecto se publica directamente desde la raíz del repositorio, sin proceso de
compilación. GitHub Pages sirve los archivos HTML, CSS y JavaScript.

## Inicio rápido

1. Configure el proyecto Firebase y las reglas de Firestore.
2. Cree el primer usuario administrador.
3. Copie la configuración web en `js/firebase-config.js`.
4. Ejecute un servidor local:

```powershell
npx serve .
```

5. Abra `http://localhost:3000/login.html`.

## Flujo operativo

### 1. Horario

Configure la entrada y salida de lunes a viernes y el horario diferente del sábado.
Domingos y feriados no tienen horario estándar automático.

### 2. Empleados

Registre nombre, cargo, estado activo, saldo inicial y fecha del saldo inicial.
Los movimientos anteriores a esa fecha no afectan el cálculo migrado.

### 3. Registro diario

Use **Marcar todos normal** para aplicar el horario estándar. Use el lápiz para
registrar excepciones.

Para llegada tarde o salida temprano, elija:

- Descuento de salario.
- Descuento del banco de horas acumuladas.
- Descuento de vacaciones.
- Constancia médica sin descuento.

### 4. Jornadas que cruzan medianoche

Si la salida es menor que la entrada, el sistema considera que ocurre al día
siguiente de manera automática. Para jornadas que duran varios días, seleccione
cuántos días después ocurre la salida y confirme turnos iguales que puedan durar
24 horas o más.

El turno se atribuye al día de entrada.

### 5. Temporadas

Dentro de una temporada activa:

- El tiempo adicional normal se paga como hora extra.
- Los días fuera del rango continúan acumulándose al banco.
- El rango puede modificarse retroactivamente.
- La fecha final puede quedar abierta y completarse cuando Recursos Humanos confirme el cierre.

### 6. Domingos y feriados

Cada registro puede marcarse como:

- Pago de horas extra: todo el turno trabajado se paga.
- Horas acumuladas: todo el turno se suma al banco.

### 7. Reportes

- **Acumuladas:** saldo ganado, gastado y saldo al cierre.
- **Deducidas:** deducciones del banco día por día.
- **Ded. Salario:** faltas y incidencias cubiertas por salario.
- **Vacaciones:** vacaciones asignadas por empleado y año.

## Exportación a Excel

Seleccione “Desde” y “Hasta” en el Dashboard y presione **Exportar a Excel**.
El archivo incluye:

- Asistencia por periodo.
- Reporte de horas extra cuando existen extras pagadas.
- Reporte de horas acumuladas.
- Reporte de horas deducidas.
- Resumen general del periodo.

Los nombres de archivo y títulos usan el formato día-mes-año. Las jornadas
cruzadas, temporadas, feriados y deducciones se calculan con las reglas actuales
del sistema y luego se presentan en el Excel.

## Nombre formal en Excel

Los archivos se identifican como creados por:

**Comercializadora Panamericana S. A. (COPASA)**

## Seguridad

- Solo usuarios autenticados pueden acceder.
- Los administradores pueden editar configuraciones y registros.
- Los empleados tienen acceso de consulta según las reglas configuradas.
- Las eliminaciones son individuales y requieren confirmación.
- No existe una operación automática para borrar toda la base de datos.

## Prueba local

```powershell
npx serve .
```

Abra `http://localhost:3000/login.html`.

# Control de Asistencia · Bodega COPASA

Sistema web para reemplazar el reporte de asistencia en Excel. Funciona en tiempo
real (Firestore): si dos personas lo abren al mismo tiempo, ambas ven los
mismos datos actualizados al instante. Incluye inicio de sesión, y exportación
a Excel para enviar el reporte a Recursos Humanos.

## Imágenes de marca (logo y fondo del login)

El sistema espera estas imágenes en una carpeta `img/` en la raíz del
proyecto (créala si no existe):

- `img/logo.png` — el logo redondo de COPASA. Se usa en el login y en la
  barra superior de todas las páginas.
- `img/banner-1.jpg` — la foto de electrodomésticos (o la que quieras) que
  aparece de fondo en el login con un efecto de zoom suave.

Para agregar más fotos al fondo del login (se van alternando al azar con un
fundido suave), guarda los archivos como `img/banner-2.jpg`,
`img/banner-3.jpg`, etc. y agrégalos al arreglo `IMAGENES` en
[js/login-slideshow.js](js/login-slideshow.js). No hace falta tocar el HTML.

Los colores (rojo COPASA) están centralizados en las variables `--primary` y
`--primary-dark` al inicio de [css/styles.css](css/styles.css) — cámbialos
ahí si el rojo exacto de tu marca es distinto.

## App instalable (PWA)

El sistema se puede "instalar" como si fuera una app nativa en **Windows** y
**Android** (en iPhone/iOS, Safari no ofrece este botón — ahí solo se puede
agregar a inicio manualmente desde el menú compartir, es una limitación de
Apple, no del sistema).

- [manifest.webmanifest](manifest.webmanifest) define el nombre, ícono y
  colores de la app instalada. Los íconos (`img/icon-192.png` e
  `img/icon-512.png`) se generan a partir de `img/logo.png` — si cambias el
  logo, regenera estos dos archivos del mismo tamaño.
- [sw.js](sw.js) es el service worker (obligatorio para que el navegador
  considere la página instalable). Usa "red primero, caché de respaldo", así
  que siempre se ve la versión más reciente cuando hay internet.
- [js/pwa.js](js/pwa.js) muestra un botón **"⬇️ Instalar app"** en la barra
  superior cuando el navegador detecta que se puede instalar, y lo oculta
  automáticamente si ya está instalada o después de instalarla.

## Estructura de páginas

Cada sección vive en su propia página (más fácil de usar y más liviano con
~60 colaboradores), todas conectadas a la misma base de datos en tiempo real:

- [dashboard.html](dashboard.html) — Empleados (alta/edición) + resumen del
  banco de horas + exportar a Excel.
- [registro-diario.html](registro-diario.html) — la hoja del día, con
  navegación ← Hoy →.
- [configuracion.html](configuracion.html) — horario estándar (lunes-viernes
  y sábado).
- [temporadas.html](temporadas.html) — rangos de fechas de pago de horas
  extra en vez de banco.
- [feriados.html](feriados.html) — fechas puntuales de feriado oficial (los
  domingos ya se detectan solos, no hace falta agregarlos).
- [reporte-acumulado.html](reporte-acumulado.html) — detalle día por día del
  banco de horas ganado.
- [reporte-deducidas.html](reporte-deducidas.html) — detalle día por día de
  horas gastadas del banco.
- [reporte-salario.html](reporte-salario.html) — horas descontadas del
  **salario** (no del banco): faltas injustificadas, llegadas tarde o
  salidas tempranas sin constancia médica.
- [vacaciones.html](vacaciones.html) — control anual de vacaciones.

## ¿Qué incluye?

- **Login** con Firebase Authentication (correo/contraseña).
- **Empleados**: alta, edición y baja del personal de bodega, con su **saldo
  inicial** del banco de horas (para migrar lo que ya tenían acumulado en el
  Excel).
- **Registro diario** (una fila por empleado y fecha): **el horario configurado
  se aplica automáticamente a todo el personal activo** (se ve como "Normal" con 0
  horas de más/de menos sin necesidad de crear nada). Solo edita las
  excepciones del día: alguien con vacaciones, subsidio, permiso, horas
  acumuladas, llegada tarde, salida temprano, etc. Cálculo automático de:
  - **Llegada tarde** y **salida temprano**: minutos/horas fuera del horario
    estándar. Al guardarlas, eliges cómo se cubren:
    - **Se descuenta del salario** (por defecto) — aparece en el reporte
      "Deducido a cuenta de salario".
    - **Se descuenta de sus vacaciones** — aparece en la sección "Horas
      descontadas de vacaciones" del Dashboard.
    - **Constancia médica/clínica** — la hora real se sigue mostrando (queda
      la evidencia) pero **no se descuenta nada**, ni de salario ni de
      vacaciones.
    Ninguna de las tres opciones afecta el banco de horas.
  - **Horas acumuladas de entrada**: si llega antes de la hora estándar.
  - **Horas acumuladas de salida**: si sale después de la hora estándar
    **y no hay una temporada activa** ese día.
  - **Horas extra pagadas**: igual que las anteriores, pero **si hay una
    temporada activa** ese día, en vez de ir al banco se pagan directamente.
  - **Tipos de día especiales**: `Subsidio` (incapacidad del INSS, no
    descuenta nada), `A cuenta de horas acumuladas` (gasta horas del banco —
    el formulario avisa si la persona ya debe horas o cuántas tiene
    disponibles antes de descontar más), `Falta` (ausencia sin aviso ni
    constancia — descuenta el día completo del **salario**, editable),
    `Permiso`, `Vacaciones`.
- **Temporadas**: rangos de fechas (ej. abril-junio, octubre-diciembre) donde
  las horas después del horario se pagan como extra en vez de acumularse al
  banco. Se activan/desactivan con un botón desde **Configuración**.
- **Horario de sábado**: los sábados usan un horario distinto (por defecto
  8:00 a.m.–12:00 p.m.), configurable en **Configuración**. Las horas después
  de esa hora se acumulan al banco igual que un día normal.
- **Feriados y domingos trabajados**: si alguien trabaja un feriado o un
  domingo, el sistema pregunta cómo se paga ese día: **"Pago de horas extra
  (salario)"** (por defecto, solo se registra el total de horas trabajadas
  para que RRHH lo pague) o **"Horas acumuladas (banco)"** (si administración
  decide compensarlo con descanso en vez de pago). Se elige por cada registro
  individual, no queda fijo.
- **Llegadas tarde y permisos**: si alguien llega tarde o sale antes sin
  autorización, esas horas son un descuento de pago aparte y no tocan el
  banco. Si administración autoriza un permiso (parcial o de día completo),
  esas horas se registran como "A cuenta de acumulado / permiso autorizado"
  y sí se descuentan del banco. Los días de incapacidad (Subsidio INSS) no
  descuentan nada; solo se guarda la hora de entrada/salida como referencia.
- **Reporte de acumulado (banco de horas)**: saldo al inicio del periodo +
  ganado − gastado = saldo al cierre por empleado, convertido a días
  disponibles, y días ya gozados con cargo al banco. Vista día por día en su
  propia página
  (`reporte-acumulado.html`).
- **Reporte de horas deducidas**: detalle día por día de cuándo se gastaron
  horas del banco, en su propia página (`reporte-deducidas.html`).
- **Vacaciones anuales** (`vacaciones.html`): control por año de las
  vacaciones obligatorias de cada empleado. Estado calculado automáticamente
  a partir de las fechas: `Pendiente` (por defecto) → `En solicitud` →
  `Aprobado` → `En vacaciones` (mientras dura) → `Ya estuvo de vacaciones`
  (al terminar). Cada año usa su propio registro, así que el periodo
  siguiente siempre empieza en `Pendiente` para todos sin arrastrar nada.
- **Exportar a Excel** en cada reporte. El reporte general organiza la
  asistencia del periodo en una planilla compacta, con columnas por fecha y
  horas acumuladas. Incluye hojas separadas de horas acumuladas y deducidas,
  más un resumen final con los avisos y observaciones de cada colaborador;
  las horas acumuladas diarias se calculan desde Entrada y Salida; al editarlas
  en Excel, se actualizan también los totales por colaborador y periodo.
  Las horas extra pagadas se muestran por separado de las horas acumuladas.
- **Roles**: el primer usuario que se registra queda como `admin` (edita
  todo). Los siguientes quedan como `empleado` (solo lectura).
- **Tiempo real**: todos los usuarios conectados ven los cambios sin recargar
  la página (Firestore `onSnapshot`).

### Cómo migrar tus datos actuales del Excel

1. Crea cada empleado con su **cargo** y su **saldo inicial de horas**
   (el total que ya tenía acumulado según tu "Reporte de Acumulado" actual,
   convertido a horas) y la fecha en que empiezas a usar el sistema. Los
   movimientos anteriores a esa fecha no se suman ni se descuentan del saldo.
2. A partir de esa fecha, registra los días normalmente desde la app; el
   sistema calcula el resto automáticamente.
3. Si tu horario estándar no es 8:00 a.m.–5:00 p.m., ajústalo en
   **Configuración**.
4. Si aplican temporadas de pago de horas extra (ej. abril–junio), créalas en
   **Configuración > Temporadas**.

### Seguridad de los datos (nada se borra solo)

- **Ningún botón del sistema borra datos en bloque.** Todas las acciones de
  eliminar (empleado, registro del día, temporada, feriado, vacación) actúan
  sobre **un solo documento a la vez** y siempre piden confirmación explícita
  antes de ejecutarse. No existe ninguna función de "borrar todo" ni "reset"
  en el código.
- Borrar un empleado **no borra** sus registros diarios históricos; solo dejar
  de aparecer en el Registro diario.
- Para mayor tranquilidad, puedes activar copias de seguridad automáticas de
  Firestore desde Firebase Console → Firestore Database → **Copias de
  seguridad** (recuperación a un punto en el tiempo), sin costo adicional
  relevante para este volumen de datos.


---

## 1. Crear el proyecto en Firebase

1. Ve a https://console.firebase.google.com y crea un proyecto nuevo (por
   ejemplo `asistencia-copasa`).
2. En el menú lateral entra a **Compilación > Authentication** →
   pestaña **Sign-in method** → habilita **Correo electrónico/contraseña**.
3. En **Compilación > Authentication > Users**, crea manualmente el primer
   usuario (tu correo) con una contraseña, o regístralo la primera vez que
   entres si agregas una pantalla de registro (este proyecto asume que tú
   creas los usuarios desde la consola de Firebase, para controlar quién
   entra).
4. Entra a **Compilación > Firestore Database** → **Crear base de datos** →
   elige modo **producción** y la región más cercana.
5. Ve a **Configuración del proyecto** (ícono de engranaje) → pestaña
   **General** → sección "Tus apps" → clic en el ícono `</>` (Web) → registra
   una app (nombre: "Web COPASA").
6. Copia el objeto `firebaseConfig` que te muestra y pégalo en
   [js/firebase-config.js](js/firebase-config.js), reemplazando los valores
   `TU_API_KEY`, `TU_PROYECTO`, etc.

## 2. Publicar las reglas de seguridad de Firestore

Las reglas ([firestore.rules](firestore.rules)) ya están escritas: solo
usuarios autenticados pueden leer, y solo el `admin` puede escribir. Para
publicarlas:

```powershell
npm install -g firebase-tools
firebase login
firebase init firestore   # selecciona el proyecto que creaste
firebase deploy --only firestore:rules
```

## 3. Probar en local

Como el proyecto no tiene build (HTML/CSS/JS puro), solo necesitas un
servidor local simple para evitar problemas de módulos ES:

```powershell
npx serve .
# o
python -m http.server 5500
```

Abre `http://localhost:5500/login.html`, entra con el usuario que creaste en
Firebase, y prueba agregar empleados y registros.

## 4. Subir el código a GitHub

```powershell
git init
git add .
git commit -m "Sistema de control de asistencia COPASA"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/TU_REPO.git
git push -u origin main
```

(Crea antes el repositorio vacío en https://github.com/new)

## 5. Desplegar el sitio (Firebase Hosting, gratis)

```powershell
firebase init hosting   # public directory: "." (raíz), single-page app: No
firebase deploy --only hosting
```

Al terminar te dará una URL tipo `https://TU_PROYECTO.web.app` que puedes
compartir con quien deba usar el sistema. También puedes conectar el deploy
automático a GitHub Actions desde `firebase init hosting` (te pregunta si
quieres configurar despliegue continuo con GitHub).

## 6. Agregar más usuarios

Cada persona que deba usar el sistema necesita una cuenta creada en
**Authentication > Users** (correo + contraseña). Si quieres que un usuario
sea administrador (puede editar), ve a **Firestore Database > users >
{su uid}** y cambia el campo `role` a `"admin"`. Por defecto todos los nuevos
usuarios quedan como `"empleado"` (solo lectura).

## Estructura del proyecto

```
├── index.html            # redirige a login
├── login.html            # pantalla de inicio de sesión
├── dashboard.html         # pantalla principal (empleados, asistencia, resumen)
├── css/styles.css
├── js/
│   ├── firebase-config.js # ⚠️ pon aquí tus credenciales de Firebase
│   ├── auth.js             # lógica de login
│   └── app.js              # CRUD, tiempo real, cálculo de horas, export Excel
├── firestore.rules
├── firestore.indexes.json
└── firebase.json
```

## Próximos pasos sugeridos

- Ajustar las columnas del Excel exportado a tu formato exacto de RRHH.
- Agregar reglas de negocio específicas (recargo nocturno, feriados, tarifa
  por hora) si RRHH las necesita calculadas dentro del sistema.
- Agregar una pantalla de administración de usuarios/roles dentro de la app
  (hoy se hace manualmente desde la consola de Firebase).

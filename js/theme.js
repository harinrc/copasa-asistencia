(() => {
  const storageKey = "copasa-theme";
  const root = document.documentElement;
  const temaGuardado = localStorage.getItem(storageKey);

  function aplicarTema(tema) {
    const oscuro = tema === "dark";
    root.dataset.theme = oscuro ? "dark" : "light";
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.content = oscuro ? "#111827" : "#d62839";

    const boton = document.getElementById("theme-toggle");
    if (boton) {
      boton.textContent = oscuro ? "☀ Tema claro" : "☾ Tema oscuro";
      boton.setAttribute("aria-label", oscuro ? "Activar tema claro" : "Activar tema oscuro");
      boton.setAttribute("aria-pressed", String(oscuro));
      boton.title = oscuro ? "Cambiar a tema claro" : "Cambiar a tema oscuro";
    }
  }

  aplicarTema(temaGuardado === "dark" ? "dark" : "light");

  function crearBotonTema() {
    const contenedor = document.querySelector(".topbar-user");
    const boton = document.createElement("button");
    boton.id = "theme-toggle";
    boton.type = "button";
    boton.className = `theme-toggle${document.body.classList.contains("auth-body") ? " theme-toggle-auth" : ""}`;
    boton.addEventListener("click", () => {
      const siguienteTema = root.dataset.theme === "dark" ? "light" : "dark";
      localStorage.setItem(storageKey, siguienteTema);
      aplicarTema(siguienteTema);
    });

    if (contenedor) {
      const botonCerrarSesion = contenedor.querySelector("#logout-btn");
      contenedor.insertBefore(boton, botonCerrarSesion || null);
    } else {
      document.body.appendChild(boton);
    }
    aplicarTema(root.dataset.theme);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", crearBotonTema, { once: true });
  } else {
    crearBotonTema();
  }
})();

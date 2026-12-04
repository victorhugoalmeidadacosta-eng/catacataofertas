// Detalhes de interface das telas de login: mostrar/ocultar senha e máscara do WhatsApp.
document.addEventListener("click", e => {
  const b = e.target.closest("[data-ver]");
  if (!b) return;
  const campo = b.parentElement.querySelector("input");
  const mostrar = campo.type === "password";
  campo.type = mostrar ? "text" : "password";
  b.textContent = mostrar ? "🙈" : "👁";
  b.setAttribute("aria-label", mostrar ? "Ocultar senha" : "Mostrar senha");
});
document.addEventListener("input", e => {
  if (!e.target.matches("[data-mascara-whats]")) return;
  const d = e.target.value.replace(/\D/g, "").slice(0, 11);
  let t = d;
  if (d.length > 6) t = `(${d.slice(0, 2)}) ${d.slice(2, d.length > 10 ? 7 : 6)}-${d.slice(d.length > 10 ? 7 : 6)}`;
  else if (d.length > 2) t = `(${d.slice(0, 2)}) ${d.slice(2)}`;
  e.target.value = t;
});

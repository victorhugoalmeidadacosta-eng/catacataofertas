// Tema claro/escuro: lembra a escolha e, na primeira visita, segue o tema do aparelho.
(function () {
  var k = "tema", t = null;
  try { t = localStorage.getItem(k); } catch (e) {}
  if (t !== "light" && t !== "dark") t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", t);
  document.addEventListener("DOMContentLoaded", function () {
    var b = document.createElement("button");
    b.type = "button"; b.className = "tema-btn";
    function pintar(v) { document.documentElement.setAttribute("data-theme", v); b.textContent = v === "dark" ? "☀" : "☾"; b.title = b.ariaLabel = v === "dark" ? "Mudar para o tema claro" : "Mudar para o tema escuro"; }
    pintar(t);
    b.addEventListener("click", function () { t = t === "dark" ? "light" : "dark"; pintar(t); try { localStorage.setItem(k, t); } catch (e) {} });
    (document.querySelector("header.topo nav") || document.querySelector("header.topo .container") || document.body).appendChild(b);
  });
})();

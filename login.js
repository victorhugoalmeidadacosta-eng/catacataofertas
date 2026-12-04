const autTxt = x => x.autorizacao === "pendente" ? " · ⏳ aguardando autorização" : x.autorizacao === "recusada" ? " · ❌ pedido recusado" : "";
// ===== Área do cliente: login, cadastro, meus pedidos (com fotos) e meus interesses =====
const telaAuth = document.getElementById("telaAuth");
const telaConta = document.getElementById("telaConta");
const formEntrar = document.getElementById("formEntrar");
const formCriar = document.getElementById("formCriar");
const PAGINAS_VOLTAR = ["vender.html", "index.html"];
const voltar = new URLSearchParams(location.search).get("voltar");
const voltarSeguro = PAGINAS_VOLTAR.includes(voltar) ? voltar : null;

iniciarComum();
if (voltarSeguro) document.getElementById("avisoVoltar").classList.remove("oculto");

document.querySelectorAll(".aba").forEach(b => b.addEventListener("click", () => {
  document.querySelectorAll(".aba").forEach(x => x.classList.toggle("ativa", x === b));
  const entrar = b.dataset.aba === "entrar";
  formEntrar.classList.toggle("oculto", !entrar);
  formCriar.classList.toggle("oculto", entrar);
}));

let conta = null;

function cartaoVenda(s, max) {
  const final = ["vendido", "cancelado"].includes(s.status);
  const fotos = s.fotos.map((f, i) => `<div class="foto-mini">
      <button type="button" data-ver="${s.id}" data-idx="${i}" aria-label="Ver foto ${i + 1}"><img src="${esc(f.url)}" alt="Foto ${i + 1} de ${esc(s.produto)}" loading="lazy"></button>
      ${final ? "" : `<button type="button" class="foto-x" data-del="${s.id}:${f.id}" aria-label="Apagar foto ${i + 1}">✕</button>`}</div>`).join("");
  const adicionar = !final && s.fotos.length < max
    ? `<label class="foto-add-card"><input type="file" accept="image/*" multiple hidden data-add="${s.id}"><span>📷<br>Adicionar fotos</span></label>` : "";
  return `<article class="sol-card" data-sol="${s.id}">
    <header><div><strong>${esc(s.produto)}</strong><br><small>${esc(s.protocolo)} · ${esc(s.categoria)} · ${esc(s.estado)} · ${esc(dataBR(s.criadoEm))}${s.valor ? " · " + brl(s.valor) : ""}${autTxt(s)}</small></div>${tagStatus(s.status)}</header>
    <div class="fotos-grade">${fotos}${adicionar}</div>
    <small class="msg-foto" data-msg="${s.id}">${s.fotos.length} de ${max} fotos${final ? "" : " · fotos claras ajudam a equipe a avaliar o estado do produto"}</small>
    ${linhaDoTempo(s.historico)}
  </article>`;
}

function mostrarConta(dados) {
  conta = dados;
  telaAuth.classList.add("oculto");
  telaConta.classList.remove("oculto");
  document.getElementById("areaConta").classList.remove("oculto");
  iniciarComum(); // atualiza o nome no topo
  document.getElementById("boasVindas").textContent = `Olá, ${dados.cliente.nome.split(" ")[0]}!`;

  document.getElementById("listaVendas").innerHTML = dados.solicitacoes.length
    ? dados.solicitacoes.map(s => cartaoVenda(s, dados.maxFotos)).join("")
    : `<p class="vazio">Você ainda não pediu para vender nada. <a href="vender.html" class="link-vermelho">Quero vender →</a></p>`;

  document.getElementById("tbCompras").innerHTML = dados.interesses.length
    ? dados.interesses.map(x => `<tr>
        <td>${esc(x.protocolo)}<br><small>${esc(dataBR(x.criadoEm))}</small></td>
        <td>${esc(x.produto)}</td><td>${brl(x.valor)}</td><td>${tagStatus(x.status)}<br><small>${autTxt(x).replace(" · ", "")}</small></td></tr>`).join("")
    : `<tr><td colspan="4" class="vazio-td">Você ainda não demonstrou interesse em nenhum produto.</td></tr>`;
}

async function carregarConta() {
  mostrarConta(await api("/api/clientes/eu"));
}

function depoisDeEntrar() {
  if (voltarSeguro) location.href = voltarSeguro; else carregarConta();
}

formEntrar.addEventListener("submit", async e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(formEntrar));
  const erro = document.getElementById("erroEntrar");
  erro.textContent = "";
  try { await api("/api/clientes/entrar", { metodo: "POST", corpo: f }); depoisDeEntrar(); }
  catch (err) { erro.textContent = err.message; }
});

formCriar.addEventListener("submit", async e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(formCriar));
  const erro = document.getElementById("erroCriar");
  erro.textContent = "";
  try { await api("/api/clientes/registrar", { metodo: "POST", corpo: f }); depoisDeEntrar(); }
  catch (err) { erro.textContent = err.message; }
});

document.getElementById("btnSair").addEventListener("click", async () => {
  try { await api("/api/clientes/sair", { metodo: "POST" }); } catch { /* ignora */ }
  iniciarComum();
  location.href = "login.html";
});

// ---------- Fotos dos pedidos ----------
const lista = document.getElementById("listaVendas");

lista.addEventListener("click", async e => {
  const ver = e.target.closest("[data-ver]");
  if (ver) {
    const s = conta.solicitacoes.find(x => x.id === Number(ver.dataset.ver));
    abrirFotos(s.fotos.map(f => f.url), Number(ver.dataset.idx));
    return;
  }
  const del = e.target.closest("[data-del]");
  if (del && confirm("Apagar esta foto?")) {
    const [sid, fid] = del.dataset.del.split(":");
    try { await api(`/api/solicitacoes/${sid}/fotos/${fid}`, { metodo: "DELETE" }); await carregarConta(); }
    catch (err) { alert(err.message); }
  }
});

lista.addEventListener("change", async e => {
  const entrada = e.target.closest("[data-add]");
  if (!entrada) return;
  const sid = Number(entrada.dataset.add);
  const arquivos = [...entrada.files];
  entrada.value = "";
  const msg = lista.querySelector(`[data-msg="${sid}"]`);
  const s = conta.solicitacoes.find(x => x.id === sid);
  const espaco = conta.maxFotos - s.fotos.length;
  const erros = [];
  let enviadas = 0;
  for (const [i, arq] of arquivos.slice(0, Math.max(0, espaco)).entries()) {
    msg.textContent = `Enviando foto ${i + 1} de ${Math.min(arquivos.length, espaco)}...`;
    try { await enviarFoto(sid, await prepararFoto(arq)); enviadas++; }
    catch (err) { erros.push(err.message); }
  }
  if (arquivos.length > espaco) erros.push(`Limite de ${conta.maxFotos} fotos por pedido.`);
  await carregarConta();
  if (erros.length) lista.querySelector(`[data-msg="${sid}"]`).innerHTML = `<span class="msg-erro">${esc(erros.join(" "))}</span>`;
});

// ---------- Início: já está logado? ----------
(async () => {
  try { await carregarConta(); if (voltarSeguro) location.href = voltarSeguro; }
  catch (e) { if (e.status !== 401) document.getElementById("erroEntrar").textContent = e.message; }
})();

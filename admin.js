// ===== Painel administrativo =====
// Toda a autenticação e as regras ficam no servidor; aqui só mostramos e enviamos pedidos.
const telaLogin = document.getElementById("telaLogin");
const telaAdmin = document.getElementById("telaAdmin");
const erroAdmin = document.getElementById("erroAdmin");

let vendas = [];
let filtroStatus = "";
let produtos = [];

function mostrarLogin(mensagem = "") {
  telaAdmin.classList.add("oculto");
  document.getElementById("areaAdmin").classList.add("oculto");
  telaLogin.classList.remove("oculto");
  erroAdmin.textContent = mensagem;
}

// Qualquer chamada que volte "não autorizado" leva de volta ao login.
async function chamar(caminho, opcoes) {
  try { return await api(caminho, opcoes); }
  catch (e) { if (e.status === 401) mostrarLogin("Sua sessão expirou. Entre novamente."); throw e; }
}

async function entrar() {
  telaLogin.classList.add("oculto");
  telaAdmin.classList.remove("oculto");
  document.getElementById("areaAdmin").classList.remove("oculto");
  iniciarComum();
  await recarregarTudo();
}

document.getElementById("formAdmin").addEventListener("submit", async e => {
  e.preventDefault();
  erroAdmin.textContent = "";
  try {
    await api("/api/admin/entrar", { metodo: "POST", corpo: { usuario: document.getElementById("usuario").value, senha: document.getElementById("senha").value } });
    document.getElementById("senha").value = "";
    await entrar();
  } catch (err) { erroAdmin.textContent = err.message; }
});

document.getElementById("btnSairAdmin").addEventListener("click", async () => {
  try { await api("/api/admin/sair", { metodo: "POST" }); } catch { /* ignora */ }
  mostrarLogin();
});

// ---------- Abas ----------
document.querySelectorAll("[data-aba]").forEach(b => b.addEventListener("click", () => {
  document.querySelectorAll("[data-aba]").forEach(x => x.classList.toggle("ativa", x === b));
  document.querySelectorAll(".aba-painel").forEach(p => p.classList.toggle("oculto", p.id !== "aba-" + b.dataset.aba));
}));

// ---------- Resumo ----------
async function carregarResumo() {
  const r = await chamar("/api/admin/resumo");
  document.getElementById("kVendas").textContent = r.pedidosVenda;
  document.getElementById("kNovos").textContent = r.novosPedidos;
  document.getElementById("kAguardando").textContent = r.aguardando;
  document.title = (r.aguardando ? `(${r.aguardando}) ` : "") + "Admin — Cata Ofertas";
  document.getElementById("kInteresses").textContent = r.interesses;
  document.getElementById("kVolume").textContent = brl(r.volumeVendido);
  document.getElementById("kPagar").textContent = brl(r.comissoesAPagar);
  document.getElementById("kParc").textContent = r.parceiras;
  document.getElementById("kFotos").textContent = r.fotos;
}

// ---------- Pedidos de venda ----------
function filtrosVendas() {
  const contagem = {};
  vendas.forEach(v => { contagem[v.status] = (contagem[v.status] || 0) + 1; });
  const itens = [["", "Todos", vendas.length], ...STATUS_VENDA.map(s => [s, rotulo(s), contagem[s] || 0])];
  document.getElementById("filtrosVendas").innerHTML = itens
    .map(([v, t, n]) => `<button class="chip ${filtroStatus === v ? "ativo" : ""}" data-filtro="${v}">${esc(t)} (${n})</button>`).join("");
}

const tagAut = x => x.autorizacao === "pendente" ? '<span class="tag novo">⏳ aguardando autorização</span>' : x.autorizacao === "recusada" ? '<span class="tag cancelado">❌ recusado</span>' : "";
const botoesAut = (x, t) => x.autorizacao === "pendente" ? `<span><button class="btn verde pequeno" data-aut="${t}:${x.id}:autorizada">✅ Autorizar</button> <button class="btn sec pequeno" data-aut="${t}:${x.id}:recusada">❌ Recusar</button></span>` : "";
async function decidir(chave) {
  const [t, id, decisao] = chave.split(":");
  if (!confirm(`${decisao === "autorizada" ? "Autorizar" : "Recusar"} este pedido?`)) return;
  await chamar(`/api/admin/${t === "V" ? "solicitacoes" : "interesses"}/${id}`, { metodo: "PATCH", corpo: { autorizacao: decisao } });
  if (t === "V") await carregarVendas(); else await carregarInteresses();
  carregarResumo();
}
function cartaoAdmin(s) {
  const miniaturas = s.fotos.map((f, i) => `<div class="foto-mini">
      <button type="button" data-ver="${s.id}" data-idx="${i}" aria-label="Ver foto ${i + 1}"><img src="${esc(f.url)}" alt="Foto ${i + 1}" loading="lazy"></button>
      <button type="button" class="foto-x" data-del="${s.id}:${f.id}" aria-label="Apagar foto">✕</button>
      ${f.enviadaPor === "admin" ? '<span class="foto-selo">equipe</span>' : ""}</div>`).join("");
  const msgWhats = `Olá, ${s.nome.split(" ")[0]}! Aqui é da Cata Ofertas, sobre o seu produto "${s.produto}" (protocolo ${s.protocolo}).`;
  const comissao = s.parceira
    ? `<p><b>Parceira:</b> ${esc(s.parceira)} · comissão ${brl(s.comissao)} ${s.status === "vendido"
        ? `<button class="btn pequeno ${s.comissaoPaga ? "sec" : ""}" data-paga="V:${s.id}">${s.comissaoPaga ? "Paga ✅" : "Marcar paga"}</button>` : ""}</p>` : "";
  return `<article class="sol-card admin" data-sol="${s.id}">
    <header>
      <div><strong>${esc(s.produto)}</strong> ${tagStatus(s.status)} ${tagAut(s)}<br>
        <small>${esc(s.protocolo)} · ${esc(s.categoria)} · ${esc(s.estado)} · ${esc(s.cidade)} · ${esc(dataHoraBR(s.criadoEm))}</small></div>
      <a class="btn sec pequeno" href="${esc(linkWhats(s.whatsapp, msgWhats))}" target="_blank" rel="noopener">💬 Chamar no WhatsApp</a>
      ${botoesAut(s, "V")}
    </header>
    <div class="sol-corpo">
      <div class="sol-fotos">
        <div class="rotulo-sec">Fotos do produto (${s.fotos.length})</div>
        <div class="fotos-grade">${miniaturas}
          <label class="foto-add-card"><input type="file" accept="image/*" multiple hidden data-add="${s.id}"><span>📷<br>Adicionar fotos</span></label></div>
        ${s.fotos.length ? "" : '<p class="aviso-sem-fotos">O cliente ainda não enviou fotos.</p>'}
        <small class="msg-foto" data-msg="${s.id}"></small>
      </div>
      <div class="sol-info">
        <p><b>Vendedor:</b> ${esc(s.nome)} · ${esc(s.whatsapp)}</p>
        <p><b>Preço desejado:</b> ${s.valor ? brl(s.valor) : "a combinar"} <button class="btn sec pequeno" data-valor="V:${s.id}" title="Editar valor">✎</button></p>
        ${s.descricao ? `<p class="descricao">${esc(s.descricao)}</p>` : ""}
        ${comissao}
        <div class="controle">
          <label class="campo">Andamento
            <select data-status ${s.autorizacao === "pendente" ? "disabled" : ""}>${STATUS_VENDA.map(x => `<option value="${x}" ${x === s.status ? "selected" : ""}>${esc(rotulo(x))}</option>`).join("")}</select></label>
          <label class="campo">Mensagem para o cliente (ele vê na conta dele)
            <textarea data-nota rows="2" maxlength="500" placeholder="Ex.: Precisamos de uma foto da traseira e do número de série."></textarea></label>
          <div class="acoes">
            <button class="btn pequeno" data-salvar="${s.id}">Salvar andamento</button>
            ${s.fotos.length && s.autorizacao === "autorizada" ? `<button class="btn verde pequeno" data-anunciar="${s.id}">📢 Anunciar no site</button>` : ""}
          </div>
        </div>
        ${linhaDoTempo(s.historico)}
      </div>
    </div>
  </article>`;
}

function desenharVendas() {
  filtrosVendas();
  const lista = vendas.filter(v => !filtroStatus || v.status === filtroStatus);
  document.getElementById("listaVendas").innerHTML = lista.length
    ? lista.map(cartaoAdmin).join("")
    : `<p class="vazio">Nenhum pedido ${filtroStatus ? "com esse andamento" : "ainda"}.</p>`;
}

async function carregarVendas() {
  vendas = (await chamar("/api/admin/solicitacoes")).solicitacoes;
  desenharVendas();
}

document.getElementById("filtrosVendas").addEventListener("click", e => {
  const b = e.target.closest("[data-filtro]");
  if (!b) return;
  filtroStatus = b.dataset.filtro;
  desenharVendas();
});

// Substitui só o cartão alterado (assim não perde o que está digitado nos outros).
function atualizarCartao(solicitacao) {
  const i = vendas.findIndex(v => v.id === solicitacao.id);
  if (i >= 0) vendas[i] = solicitacao;
  const atual = document.querySelector(`#listaVendas [data-sol="${solicitacao.id}"]`);
  if (atual) atual.outerHTML = cartaoAdmin(solicitacao);
  filtrosVendas();
}

function lerValor(texto) {
  const n = parseFloat(String(texto).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

document.getElementById("listaVendas").addEventListener("click", async e => {
  const alvo = e.target.closest("button");
  if (!alvo) return;
  try {
    if (alvo.dataset.aut) {
      await decidir(alvo.dataset.aut);
    } else if (alvo.dataset.ver) {
      const s = vendas.find(v => v.id === Number(alvo.dataset.ver));
      abrirFotos(s.fotos.map(f => f.url), Number(alvo.dataset.idx));
    } else if (alvo.dataset.del) {
      if (!confirm("Apagar esta foto?")) return;
      const [sid, fid] = alvo.dataset.del.split(":");
      await chamar(`/api/solicitacoes/${sid}/fotos/${fid}`, { metodo: "DELETE" });
      await carregarVendas(); carregarResumo();
    } else if (alvo.dataset.salvar) {
      const cartao = alvo.closest("[data-sol]");
      const r = await chamar(`/api/admin/solicitacoes/${alvo.dataset.salvar}`, {
        metodo: "PATCH", corpo: { status: cartao.querySelector("[data-status]").value, nota: cartao.querySelector("[data-nota]").value }
      });
      atualizarCartao(r.solicitacao); carregarResumo();
    } else if (alvo.dataset.valor) {
      const id = Number(alvo.dataset.valor.split(":")[1]);
      const s = vendas.find(v => v.id === id);
      const txt = prompt("Valor final da venda (R$):", s.valor || "");
      if (txt === null) return;
      const n = lerValor(txt);
      if (n === null) return alert("Valor inválido.");
      atualizarCartao((await chamar(`/api/admin/solicitacoes/${id}`, { metodo: "PATCH", corpo: { valor: n } })).solicitacao); carregarResumo();
    } else if (alvo.dataset.paga) {
      const id = Number(alvo.dataset.paga.split(":")[1]);
      const s = vendas.find(v => v.id === id);
      atualizarCartao((await chamar(`/api/admin/solicitacoes/${id}`, { metodo: "PATCH", corpo: { comissaoPaga: !s.comissaoPaga } })).solicitacao); carregarResumo();
    } else if (alvo.dataset.anunciar) {
      const id = Number(alvo.dataset.anunciar);
      const s = vendas.find(v => v.id === id);
      const txt = prompt(`Preço do anúncio de "${s.produto}" no site (R$):`, s.valor || "");
      if (txt === null) return;
      const n = lerValor(txt);
      if (n === null || n <= 0) return alert("Informe um preço válido.");
      await chamar(`/api/admin/solicitacoes/${id}/anunciar`, { metodo: "POST", corpo: { preco: n } });
      alert("Pronto! O produto já aparece em \"Ofertas anunciadas\" no site.");
      await Promise.all([carregarVendas(), carregarProdutos(), carregarResumo()]);
    }
  } catch (err) { if (err.status !== 401) alert(err.message); }
});

// A equipe também pode enviar as próprias fotos (a Cata Ofertas fotografa o produto).
document.getElementById("listaVendas").addEventListener("change", async e => {
  const entrada = e.target.closest("[data-add]");
  if (!entrada) return;
  const sid = Number(entrada.dataset.add);
  const arquivos = [...entrada.files];
  entrada.value = "";
  const msg = document.querySelector(`#listaVendas [data-msg="${sid}"]`);
  const erros = [];
  for (const [i, arq] of arquivos.entries()) {
    msg.textContent = `Enviando foto ${i + 1} de ${arquivos.length}...`;
    try { await enviarFoto(sid, await prepararFoto(arq, 2000, 0.9)); }
    catch (err) { erros.push(err.message); }
  }
  await carregarVendas(); carregarResumo();
  if (erros.length) {
    const m = document.querySelector(`#listaVendas [data-msg="${sid}"]`);
    if (m) m.innerHTML = `<span class="msg-erro">${esc(erros.join(" "))}</span>`;
  }
});

// ---------- Interesses de compra ----------
async function carregarInteresses() {
  const lista = (await chamar("/api/admin/interesses")).interesses;
  document.getElementById("tbInteresses").innerHTML = lista.length
    ? lista.map(x => `<tr data-int="${x.id}">
        <td>${esc(x.protocolo)}<br><small>${esc(dataBR(x.criadoEm))}</small></td>
        <td>${esc(x.nome)}<br><small><a class="link-vermelho" href="${esc(linkWhats(x.whatsapp, `Olá, ${x.nome.split(" ")[0]}! Aqui é da Cata Ofertas, sobre o seu interesse em "${x.produto}" (protocolo ${x.protocolo}).`))}" target="_blank" rel="noopener">${esc(x.whatsapp)}</a></small></td>
        <td>${esc(x.produto)}<br><small>${x.obs ? esc(x.obs) : "sem observações"}</small></td>
        <td>${brl(x.valor)} <button class="btn sec pequeno" data-valor="${x.id}" title="Editar valor">✎</button></td>
        <td>${esc(x.parceira || "—")}</td>
        <td>${x.parceira ? brl(x.comissao) : "—"}</td>
        <td>${x.autorizacao === "autorizada" ? `<select data-status="${x.id}">${STATUS_INTERESSE.map(s => `<option value="${s}" ${s === x.status ? "selected" : ""}>${esc(rotulo(s))}</option>`).join("")}</select>` : tagAut(x) + "<br>" + botoesAut(x, "I")}</td>
        <td>${x.parceira && x.status === "vendido" && x.comissao > 0
          ? `<button class="btn pequeno ${x.comissaoPaga ? "sec" : ""}" data-paga="${x.id}" data-pago="${x.comissaoPaga ? 1 : 0}">${x.comissaoPaga ? "Paga ✅" : "Marcar paga"}</button>` : "—"}</td>
      </tr>`).join("")
    : `<tr><td colspan="8" class="vazio-td">Nenhum interesse de compra ainda.</td></tr>`;
}

document.getElementById("tbInteresses").addEventListener("change", async e => {
  const id = e.target.dataset.status;
  if (!id) return;
  try { await chamar(`/api/admin/interesses/${id}`, { metodo: "PATCH", corpo: { status: e.target.value } }); await Promise.all([carregarInteresses(), carregarResumo()]); }
  catch (err) { if (err.status !== 401) alert(err.message); }
});
document.getElementById("tbInteresses").addEventListener("click", async e => {
  const b = e.target.closest("button");
  if (!b) return;
  try {
    if (b.dataset.aut) {
      await decidir(b.dataset.aut); return;
    } else if (b.dataset.paga) {
      await chamar(`/api/admin/interesses/${b.dataset.paga}`, { metodo: "PATCH", corpo: { comissaoPaga: b.dataset.pago !== "1" } });
    } else if (b.dataset.valor) {
      const txt = prompt("Valor final da venda (R$):");
      if (txt === null) return;
      const n = lerValor(txt);
      if (n === null) return alert("Valor inválido.");
      await chamar(`/api/admin/interesses/${b.dataset.valor}`, { metodo: "PATCH", corpo: { valor: n } });
    } else return;
    await Promise.all([carregarInteresses(), carregarResumo()]);
  } catch (err) { if (err.status !== 401) alert(err.message); }
});

// ---------- Ofertas anunciadas (produtos do site) ----------
const opcoes = (lista, atual) => lista.map(x => `<option value="${esc(x)}" ${x === atual ? "selected" : ""}>${esc(rotulo(x))}</option>`).join("");

function linhaProduto(p) {
  const foto = p.foto ? `<img src="${esc(p.foto)}" alt="${esc(p.nome)}">` : `<span class="emoji-mini">${esc(p.emoji)}</span>`;
  return `<article class="prod-linha" data-prod="${p.id}">
    <div class="prod-foto">${foto}
      <label class="btn sec pequeno">Trocar foto<input type="file" accept="image/*" hidden data-foto="${p.id}"></label>
      <label class="btn sec pequeno">${p.fotoReal ? "Trocar foto real" : "Enviar foto real"}<input type="file" accept="image/*" hidden data-foto-real="${p.id}"></label>
      ${p.fotoReal ? `<small class="nota-pequena">📷 Tem aba “Foto real”</small>` : ""}</div>
    <div class="prod-campos">
      <label class="campo">Nome <input data-f="nome" value="${esc(p.nome)}" maxlength="120"></label>
      <div class="linha3">
        <label class="campo">Preço (R$) <input data-f="preco" value="${esc(String(p.preco).replace(".", ","))}" inputmode="decimal"></label>
        <label class="campo">Estado <select data-f="estado">${opcoes(ESTADOS_PRODUTO, p.estado)}</select></label>
        <label class="campo">Situação <select data-f="status">${opcoes(STATUS_PRODUTO, p.status)}</select></label>
      </div>
      <label class="campo">Categoria <select data-f="categoria">${opcoes(CATEGORIAS_VENDA, p.categoria)}</select></label>
      <label class="campo">Descrição <textarea data-f="descricao" rows="2" maxlength="1500">${esc(p.descricao)}</textarea></label>
      <div class="acoes"><button class="btn pequeno" data-salvar-prod="${p.id}">Salvar</button><button class="btn sec pequeno" data-excluir-prod="${p.id}">Excluir</button></div>
    </div>
  </article>`;
}

async function carregarProdutos() {
  produtos = (await chamar("/api/admin/produtos")).produtos;
  document.getElementById("listaProdutos").innerHTML = produtos.length ? produtos.map(linhaProduto).join("") : `<p class="vazio">Nenhum produto cadastrado.</p>`;
}

function camposDoProduto(raiz) {
  const g = n => raiz.querySelector(`[data-f="${n}"]`).value;
  return { nome: g("nome"), preco: g("preco"), estado: g("estado"), status: g("status"), categoria: g("categoria"), descricao: g("descricao") };
}

document.getElementById("listaProdutos").addEventListener("click", async e => {
  const b = e.target.closest("button");
  if (!b) return;
  try {
    if (b.dataset.salvarProd) {
      await chamar(`/api/admin/produtos/${b.dataset.salvarProd}`, { metodo: "PATCH", corpo: camposDoProduto(b.closest("[data-prod]")) });
      b.textContent = "Salvo ✓"; setTimeout(() => { b.textContent = "Salvar"; }, 1500);
    } else if (b.dataset.excluirProd) {
      if (!confirm("Excluir este produto do site?")) return;
      await chamar(`/api/admin/produtos/${b.dataset.excluirProd}`, { metodo: "DELETE" });
      await carregarProdutos();
    }
  } catch (err) { if (err.status !== 401) alert(err.message); }
});
document.getElementById("listaProdutos").addEventListener("change", async e => {
  const real = e.target.closest("[data-foto-real]");
  const entrada = real || e.target.closest("[data-foto]");
  if (!entrada || !entrada.files[0]) return;
  try {
    const blob = await prepararFoto(entrada.files[0], 1600, 0.88);
    await chamar(`/api/admin/produtos/${real ? real.dataset.fotoReal : entrada.dataset.foto}/${real ? "foto-real" : "foto"}`, { metodo: "POST", binario: blob });
    await carregarProdutos();
  } catch (err) { if (err.status !== 401) alert(err.message); }
});

const formProduto = document.getElementById("formProduto");
formProduto.categoria.innerHTML = CATEGORIAS_VENDA.map(c => `<option>${esc(c)}</option>`).join("");
formProduto.estado.innerHTML = ESTADOS_PRODUTO.map(c => `<option>${esc(c)}</option>`).join("");
formProduto.addEventListener("submit", async e => {
  e.preventDefault();
  const erro = document.getElementById("erroProduto");
  erro.textContent = "";
  const f = Object.fromEntries(new FormData(formProduto));
  try {
    const r = await chamar("/api/admin/produtos", { metodo: "POST", corpo: { nome: f.nome, categoria: f.categoria, estado: f.estado, preco: f.preco, descricao: f.descricao } });
    const arq = formProduto.foto.files[0];
    if (arq) await chamar(`/api/admin/produtos/${r.produto.id}/foto`, { metodo: "POST", binario: await prepararFoto(arq, 1200, 0.88) });
    formProduto.reset();
    await carregarProdutos();
  } catch (err) { if (err.status !== 401) erro.textContent = err.message; }
});

// ---------- Parceiras ----------
async function carregarParceiras() {
  const lista = (await chamar("/api/admin/parceiras")).parceiras;
  document.getElementById("tbParceiras").innerHTML = lista.length
    ? lista.map(p => `<tr><td>${esc(p.codigo)}</td><td>${esc(p.nome)}</td><td>${esc(p.whatsapp)}</td><td>${esc(p.cidade)}</td><td>${esc(p.pix)}</td><td>${brl(p.aPagar)}</td></tr>`).join("")
    : `<tr><td colspan="6" class="vazio-td">Nenhuma parceira cadastrada.</td></tr>`;
}

async function recarregarTudo() {
  carregarAdmins().catch(() => {});
  try { await Promise.all([carregarResumo(), carregarVendas(), carregarInteresses(), carregarProdutos(), carregarParceiras()]); }
  catch (e) { if (e.status !== 401) alert(e.message); }
}

iniciarComum();
api("/api/admin/eu").then(r => { if (r.admin) entrar(); }).catch(() => {});

// ---------- Administradores ----------
async function carregarAdmins() {
  const { admins } = await chamar("/api/admin/admins");
  document.getElementById("tbAdmins").innerHTML = admins.map(a => `<tr><td>${esc(a.usuario)}${a.voce ? " <small>(você)</small>" : ""}</td><td>${esc(a.criadoPor)}</td><td>${esc(dataHoraBR(a.criadoEm))}</td>
    <td>${a.voce ? "—" : `<button class="btn sec pequeno" data-rm-admin="${a.id}" data-nome="${esc(a.usuario)}">Remover</button>`}</td></tr>`).join("");
}
document.getElementById("formNovoAdmin").addEventListener("submit", async e => {
  e.preventDefault();
  const erro = document.getElementById("erroNovoAdmin"); erro.textContent = "";
  const f = Object.fromEntries(new FormData(e.target));
  try { await chamar("/api/admin/admins", { metodo: "POST", corpo: { usuario: f.usuario, senha: f.senha } }); e.target.reset(); await carregarAdmins(); }
  catch (err) { if (err.status !== 401) erro.textContent = err.message; }
});
document.getElementById("tbAdmins").addEventListener("click", async e => {
  const b = e.target.closest("[data-rm-admin]");
  if (!b || !confirm(`Remover o admin "${b.dataset.nome}"? Ele perde o acesso na hora.`)) return;
  try { await chamar(`/api/admin/admins/${b.dataset.rmAdmin}`, { metodo: "DELETE" }); await carregarAdmins(); }
  catch (err) { if (err.status !== 401) alert(err.message); }
});
document.getElementById("btnTrocarSenha").addEventListener("click", async () => {
  const atual = prompt("Senha atual:"); if (atual === null) return;
  const nova = prompt("Nova senha (mínimo 8 caracteres):"); if (nova === null) return;
  try { await chamar("/api/admin/senha", { metodo: "POST", corpo: { atual, nova } }); alert("Senha alterada."); }
  catch (err) { if (err.status !== 401) alert(err.message); }
});

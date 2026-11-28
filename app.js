// ===== Página inicial: indicação, produtos, "Tenho interesse", carrossel e vídeo =====
(async function () {
  const params = new URLSearchParams(location.search);
  if (params.get("ref")) await guardarIndicacao(params.get("ref"));

  const faixa = document.getElementById("faixaIndicacao");
  const ind = indicacaoAtual();
  if (ind) {
    faixa.textContent = `Você chegou por indicação de ${ind.nome} 💚`;
    faixa.style.display = "block";
    document.getElementById("codigo").value = ind.codigo;
  }
  document.getElementById("txtComissao").textContent = CONFIG.comissaoPercentual + "%";
  const cliente = await iniciarComum();
  if (cliente) {
    document.getElementById("nome").value = cliente.nome;
    document.getElementById("whats").value = cliente.whatsapp;
  }
})();

// ===== Catálogo de produtos à venda =====
const grade = document.getElementById("grade");
const busca = document.getElementById("busca");
const chips = document.getElementById("chips");
let PRODUTOS = [];
let categoriaAtiva = "";

const ROTULO = { disponivel: "● Disponível", reservado: "Reservado", vendido: "Vendido" };

function desenharChips() {
  const categorias = [...new Set(PRODUTOS.map(p => p.categoria))];
  chips.innerHTML = ["Todos", ...categorias].map((c, i) =>
    `<button class="chip ${(i === 0 && !categoriaAtiva) || c === categoriaAtiva ? "ativo" : ""}" data-cat="${i === 0 ? "" : esc(c)}">${esc(c)}</button>`).join("");
}
chips.addEventListener("click", e => {
  const b = e.target.closest(".chip");
  if (!b) return;
  categoriaAtiva = b.dataset.cat;
  desenharChips();
  desenharCatalogo();
});

function desenharCatalogo() {
  const termo = busca.value.trim().toLowerCase();
  const lista = PRODUTOS.filter(p => (!categoriaAtiva || p.categoria === categoriaAtiva) &&
    (!termo || (p.nome + " " + p.descricao + " " + p.categoria).toLowerCase().includes(termo)));
  if (!lista.length) { grade.innerHTML = "<p class='vazio'>Nenhum produto encontrado.</p>"; return; }
  grade.innerHTML = lista.map(p => {
    const livre = p.status === "disponivel";
    const visual = p.foto ? `<img src="${esc(p.foto)}" alt="${esc(p.nome)}" loading="lazy">` : `<span class="emoji">${esc(p.emoji)}</span>`;
    return `
    <article class="card ${esc(p.status)}" data-det="${p.id}" tabindex="0" role="button" aria-label="Ver detalhes de ${esc(p.nome)}">
      <div class="card-visual ${p.foto ? "foto" : ""}">
        ${visual}
        <span class="estoque ${p.status === "reservado" ? "res" : p.status === "vendido" ? "zero" : ""}">${ROTULO[p.status] || ""}</span>
        ${p.fotoReal ? '<span class="selo-real">📷 Foto real</span>' : ""}
      </div>
      <div class="card-corpo">
        <span class="cat">${esc(p.categoria)} · ${esc(p.estado)}</span>
        <h3>${esc(p.nome)}</h3>
        <p>${esc(p.descricao)}</p>
        <div class="card-rodape">
          <div class="preco"><strong>${brl(p.preco)}</strong></div>
          <button class="btn" data-int="${p.id}" ${livre ? "" : "disabled"}>${livre ? "Tenho interesse" : p.status === "reservado" ? "Reservado" : "Vendido"}</button>
        </div>
      </div>
    </article>`;
  }).join("");
}
busca.addEventListener("input", desenharCatalogo);
grade.addEventListener("click", e => {
  const b = e.target.closest("[data-int]");
  if (b) return abrirInteresse(Number(b.dataset.int));
  const c = e.target.closest("[data-det]");
  if (c) abrirDetalhe(Number(c.dataset.det));
});
grade.addEventListener("keydown", e => {
  const c = e.target.closest("[data-det]");
  if (c && e.target === c && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); abrirDetalhe(Number(c.dataset.det)); }
});

// ===== Detalhe do produto (abas: fotos ilustrativas / foto real) =====
const detalhe = document.getElementById("detalhe");
const detCorpo = document.getElementById("detCorpo");
let detProduto = null, detFotoIdx = 0, detAba = "ilustrativas";

function fotosIlustrativas(p) { return [p.foto, ...(p.galeria || [])].filter(Boolean); }

function desenharDetalhe() {
  const p = detProduto;
  const tabs = p.fotoReal
    ? `<div class="abas det-abas" role="tablist">
         <button type="button" class="aba ${detAba === "ilustrativas" ? "ativa" : ""}" data-det-aba="ilustrativas" role="tab">Fotos ilustrativas</button>
         <button type="button" class="aba ${detAba === "real" ? "ativa" : ""}" data-det-aba="real" role="tab">📷 Foto real</button>
       </div>` : "";
  let galeria;
  if (detAba === "real" && p.fotoReal) {
    galeria = `<div class="det-foto"><img src="${esc(p.fotoReal)}" alt="Foto real de ${esc(p.nome)}"></div>
      <p class="det-aviso real">✅ Esta é a foto real do produto que você vai receber.</p>`;
  } else {
    const fotos = fotosIlustrativas(p);
    galeria = fotos.length
      ? `<div class="det-foto"><img src="${esc(fotos[detFotoIdx] || fotos[0])}" alt="${esc(p.nome)}"></div>
         ${fotos.length > 1 ? `<div class="det-mini">${fotos.map((f, i) => `<button type="button" class="${i === detFotoIdx ? "ativa" : ""}" data-det-foto="${i}" aria-label="Foto ${i + 1}"><img src="${esc(f)}" alt=""></button>`).join("")}</div>` : ""}`
      : `<div class="det-foto emoji">${esc(p.emoji)}</div>`;
    if (p.fotoReal) galeria += `<p class="det-aviso">🎨 Imagens ilustrativas, geradas por IA. Veja a aba <b>Foto real</b> para o produto de verdade.</p>`;
  }
  const livre = p.status === "disponivel";
  detCorpo.innerHTML = `${tabs}${galeria}
    <span class="cat">${esc(p.categoria)} · ${esc(p.estado)}</span>
    <h3>${esc(p.nome)}</h3>
    <p class="det-desc">${esc(p.descricao)}</p>
    <div class="det-rodape"><strong class="resumo-preco">${brl(p.preco)}</strong>
      <button class="btn" id="detInteresse" ${livre ? "" : "disabled"}>${livre ? "Tenho interesse" : p.status === "reservado" ? "Reservado" : "Vendido"}</button></div>`;
}
function abrirDetalhe(id) {
  detProduto = PRODUTOS.find(p => p.id === id);
  if (!detProduto) return;
  detAba = "ilustrativas"; detFotoIdx = 0;
  desenharDetalhe();
  detalhe.classList.remove("oculto");
  document.body.classList.add("sem-rolagem");
}
function fecharDetalhe() { detalhe.classList.add("oculto"); document.body.classList.remove("sem-rolagem"); }
detalhe.addEventListener("click", e => {
  if (e.target === detalhe || e.target.closest("#detFechar")) return fecharDetalhe();
  const a = e.target.closest("[data-det-aba]");
  if (a) { detAba = a.dataset.detAba; desenharDetalhe(); return; }
  const f = e.target.closest("[data-det-foto]");
  if (f) { detFotoIdx = Number(f.dataset.detFoto); desenharDetalhe(); return; }
  if (e.target.closest("#detInteresse")) { const id = detProduto.id; fecharDetalhe(); abrirInteresse(id); }
});
document.addEventListener("keydown", e => { if (e.key === "Escape") fecharDetalhe(); });

async function carregarProdutos() {
  try {
    PRODUTOS = (await api("/api/produtos")).produtos;
    desenharChips();
    desenharCatalogo();
  } catch (e) {
    grade.innerHTML = `<p class="vazio">${esc(e.message)}</p>`;
  }
}
carregarProdutos();

// ===== Gaveta "Tenho interesse" =====
const gaveta = document.getElementById("gaveta");
const fundo = document.getElementById("fundo");
const resumo = document.getElementById("resumo");
const formInteresse = document.getElementById("interesseForm");
const okInteresse = document.getElementById("interesseOk");
let produtoAtual = null;

function abrirInteresse(id) {
  produtoAtual = PRODUTOS.find(p => p.id === id);
  if (!produtoAtual) return;
  resumo.innerHTML = `<div><strong>${esc(produtoAtual.nome)}</strong><br><small>${esc(produtoAtual.categoria)} · ${esc(produtoAtual.estado)}</small></div>
    <strong class="resumo-preco">${brl(produtoAtual.preco)}</strong>`;
  formInteresse.classList.remove("oculto");
  okInteresse.classList.add("oculto");
  document.getElementById("erroInteresse").textContent = "";
  gaveta.classList.add("aberta"); fundo.classList.add("aberto");
}
const fechar = () => { gaveta.classList.remove("aberta"); fundo.classList.remove("aberto"); };
document.getElementById("fechar").onclick = fechar;
fundo.onclick = fechar;
document.addEventListener("keydown", e => { if (e.key === "Escape") fechar(); });

document.getElementById("enviarInteresse").addEventListener("click", async e => {
  const botao = e.currentTarget;
  const erro = document.getElementById("erroInteresse");
  erro.textContent = "";
  if (!produtoAtual) return;
  const nome = document.getElementById("nome").value.trim();
  const whats = document.getElementById("whats").value.trim();
  if (!nome || soDigitos(whats).length < 10) { erro.textContent = "Informe seu nome e um WhatsApp válido, com DDD."; return; }
  botao.disabled = true;
  try {
    const r = await api("/api/interesses", {
      metodo: "POST",
      corpo: { produtoId: produtoAtual.id, nome, whatsapp: whats, obs: document.getElementById("obs").value, parceira: document.getElementById("codigo").value }
    });
    const msg = `Olá! Tenho interesse neste produto da Cata Ofertas (protocolo ${r.protocolo}):\n\n• ${r.produto} — ${brl(r.valor)}\n\nNome: ${nome}\nWhatsApp: ${whats}` +
      (document.getElementById("obs").value.trim() ? `\nObservação: ${document.getElementById("obs").value.trim()}` : "");
    document.getElementById("protocoloInteresse").textContent = r.protocolo;
    document.getElementById("zapInteresse").href = linkWhats(CONFIG.whatsapp, msg);
    formInteresse.classList.add("oculto");
    okInteresse.classList.remove("oculto");
    document.getElementById("obs").value = "";
    carregarProdutos();
  } catch (err) {
    erro.textContent = err.message;
  } finally { botao.disabled = false; }
});

// ===== Carrossel =====
(function iniciarCarrossel() {
  const trilho = document.getElementById("trilho");
  const pontos = document.getElementById("pontos");
  const caixa = document.getElementById("carrossel");
  if (!trilho || !SLIDES.length) { if (caixa) caixa.style.display = "none"; return; }

  trilho.innerHTML = SLIDES.map(s => {
    const fundoSlide = s.tipo === "imagem" ? "#000" : (s.fundo || "#111");
    const img = s.img ? `<img src="${esc(s.img)}" alt="${esc(s.alt || "")}">` : "";
    const botao = s.botao ? `<a class="btn" href="${esc(s.link || "#")}">${esc(s.botao)}</a>` : "";
    return `<div class="slide" style="background:${fundoSlide}">
      <div class="conteudo"><h2>${esc(s.titulo || "")}</h2><p>${esc(s.texto || "")}</p>${botao}</div>${img}</div>`;
  }).join("");
  pontos.innerHTML = SLIDES.map((_, i) => `<button aria-label="Ir para o slide ${i + 1}" data-i="${i}"></button>`).join("");

  let atual = 0, timer = null;
  function ir(i) {
    atual = (i + SLIDES.length) % SLIDES.length;
    trilho.style.transform = `translateX(-${atual * 100}%)`;
    [...pontos.children].forEach((b, n) => b.classList.toggle("ativo", n === atual));
  }
  function iniciarAuto() { pararAuto(); timer = setInterval(() => ir(atual + 1), 6000); }
  function pararAuto() { if (timer) clearInterval(timer); timer = null; }

  document.getElementById("setaEsq").onclick = () => { ir(atual - 1); iniciarAuto(); };
  document.getElementById("setaDir").onclick = () => { ir(atual + 1); iniciarAuto(); };
  pontos.addEventListener("click", e => { if (e.target.dataset.i) { ir(Number(e.target.dataset.i)); iniciarAuto(); } });
  caixa.addEventListener("mouseenter", pararAuto);
  caixa.addEventListener("mouseleave", iniciarAuto);

  let x0 = null;
  caixa.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; pararAuto(); }, { passive: true });
  caixa.addEventListener("touchend", e => {
    if (x0 !== null) {
      const dx = e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 40) ir(atual + (dx < 0 ? 1 : -1));
    }
    x0 = null; iniciarAuto();
  });
  ir(0);
  iniciarAuto();
})();

// ===== Vídeo de apresentação (sem som): toca só quando está visível =====
(function () {
  const v = document.getElementById("video");
  const b = document.getElementById("videoBtn");
  if (!v || !b) return;
  v.muted = true;
  let pausadoPeloUsuario = false;
  const atualizar = () => { b.textContent = v.paused ? "▶" : "⏸"; };
  v.addEventListener("play", atualizar);
  v.addEventListener("pause", atualizar);
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(entradas => {
      entradas.forEach(e => {
        if (pausadoPeloUsuario) return;
        if (e.isIntersecting) v.play().catch(() => {}); else v.pause();
      });
    }, { threshold: 0.35 }).observe(v);
  } else { v.play().catch(() => {}); }
  const alternar = () => {
    if (v.paused) { pausadoPeloUsuario = false; v.play().catch(() => {}); }
    else { pausadoPeloUsuario = true; v.pause(); }
  };
  b.addEventListener("click", alternar);
  v.addEventListener("click", alternar);
})();

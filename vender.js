// ===== Quero vender: formulário + envio de fotos do produto =====
(async function () {
  const params = new URLSearchParams(location.search);
  if (params.get("ref")) await guardarIndicacao(params.get("ref"));

  const form = document.getElementById("formVender");
  const portao = document.getElementById("portaoLogin");
  const cliente = await iniciarComum();

  // Para enviar o produto (e as fotos) é preciso ter conta: assim só você e a equipe veem suas fotos.
  if (!cliente) { form.classList.add("oculto"); portao.classList.remove("oculto"); return; }

  form.categoria.innerHTML = '<option value="">Selecione...</option>' + CATEGORIAS_VENDA.map(c => `<option>${esc(c)}</option>`).join("");
  form.estado.innerHTML = '<option value="">Selecione...</option>' + ESTADOS_PRODUTO.map(c => `<option>${esc(c)}</option>`).join("");
  form.nome.value = cliente.nome;
  form.whatsapp.value = cliente.whatsapp;
  const ind = indicacaoAtual();
  if (ind) form.parceira.value = ind.codigo;

  // ---------- Fotos escolhidas ----------
  const MAX = CONFIG.maxFotosPorPedido;
  const entrada = document.getElementById("fotosInput");
  const previa = document.getElementById("fotosPrev");
  const erroFotos = document.getElementById("erroFotos");
  const contador = document.getElementById("fotosContador");
  let fotos = []; // { blob, url, enviada }
  document.getElementById("fotosMax").textContent = MAX;

  function desenharFotos() {
    contador.textContent = fotos.length;
    previa.innerHTML = fotos.map((f, i) => `<div class="foto-mini"><img src="${f.url}" alt="Foto ${i + 1}"><button type="button" class="foto-x" data-i="${i}" aria-label="Remover foto ${i + 1}">✕</button></div>`).join("");
    document.getElementById("fotosAdd").classList.toggle("oculto", fotos.length >= MAX);
  }
  previa.addEventListener("click", e => {
    const b = e.target.closest(".foto-x");
    if (!b) return;
    const [f] = fotos.splice(Number(b.dataset.i), 1);
    URL.revokeObjectURL(f.url);
    desenharFotos();
  });
  entrada.addEventListener("change", async () => {
    erroFotos.textContent = "";
    const escolhidas = [...entrada.files];
    entrada.value = "";
    const erros = [];
    for (const arq of escolhidas) {
      if (fotos.length >= MAX) { erros.push(`Limite de ${MAX} fotos atingido.`); break; }
      try { const blob = await prepararFoto(arq); fotos.push({ blob, url: URL.createObjectURL(blob), enviada: false }); }
      catch (e) { erros.push(e.message); }
    }
    erroFotos.textContent = erros.join(" ");
    desenharFotos();
  });
  desenharFotos();

  // ---------- Envio ----------
  let pedido = null;
  const erro = document.getElementById("erroVender");
  const botao = form.querySelector("button[type=submit]");

  form.addEventListener("submit", async e => {
    e.preventDefault();
    erro.textContent = "";
    const f = Object.fromEntries(new FormData(form));
    if (soDigitos(f.whatsapp).length < 10) { erro.textContent = "Informe um WhatsApp válido, com DDD."; return; }
    botao.disabled = true;
    botao.textContent = "Enviando...";
    try {
      pedido = await api("/api/solicitacoes", {
        metodo: "POST",
        corpo: { produto: f.produto, categoria: f.categoria, estado: f.estado, preco: f.preco, cidade: f.cidade, descricao: f.descricao, nome: f.nome, whatsapp: f.whatsapp, parceira: f.parceira }
      });
    } catch (err) {
      erro.textContent = err.message;
      botao.disabled = false; botao.textContent = "Enviar para a Cata Ofertas";
      if (err.status === 401) { form.classList.add("oculto"); portao.classList.remove("oculto"); }
      return;
    }
    pedido.dados = f;
    form.classList.add("oculto");
    document.getElementById("sucesso").classList.remove("oculto");
    document.getElementById("protocolo").textContent = pedido.protocolo;
    await enviarPendentes();
  });

  async function enviarPendentes() {
    const area = document.getElementById("progresso");
    const retentar = document.getElementById("btnRetentar");
    retentar.classList.add("oculto");
    const faltam = fotos.filter(f => !f.enviada);
    let falhou = 0, ultimoErro = "";
    for (let i = 0; i < faltam.length; i++) {
      area.textContent = `Enviando foto ${i + 1} de ${faltam.length}...`;
      try { await enviarFoto(pedido.id, faltam[i].blob); faltam[i].enviada = true; }
      catch (err) { falhou++; ultimoErro = err.message; }
    }
    const enviadas = fotos.filter(f => f.enviada).length;
    if (falhou) {
      area.innerHTML = `<span class="msg-erro">${falhou} foto(s) não foram enviadas: ${esc(ultimoErro)}</span>`;
      retentar.classList.remove("oculto");
    } else {
      area.textContent = fotos.length ? `✓ ${enviadas} foto(s) enviada(s) para a nossa equipe.` : "Você não adicionou fotos. Você pode enviar depois, na sua conta.";
    }
    const d = pedido.dados;
    const preco = soDigitos(d.preco) ? d.preco : "";
    const msg = `Olá! Acabei de enviar um produto para vender pela Cata Ofertas (protocolo ${pedido.protocolo}).\n\n` +
      `Produto: ${d.produto}\nPreço desejado: ${preco ? "R$ " + preco : "a combinar"}\nFotos enviadas pelo site: ${enviadas}\n\nNome: ${d.nome}`;
    document.getElementById("btnWhats").href = linkWhats(CONFIG.whatsapp, msg);
  }
  document.getElementById("btnRetentar").addEventListener("click", enviarPendentes);
})();

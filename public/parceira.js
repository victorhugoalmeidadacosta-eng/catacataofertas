// ===== Área da parceira: cadastro, login e extrato de comissões =====
iniciarComum();
document.getElementById("txtComissao").textContent = CONFIG.comissaoPercentual + "%";
document.getElementById("diasValidade").textContent = CONFIG.diasValidadeIndicacao;

const telaEntrada = document.getElementById("telaEntrada");
const telaPainel = document.getElementById("telaPainel");

function mostrarPainel(d, { novo = false } = {}) {
  telaEntrada.classList.add("oculto");
  telaPainel.classList.remove("oculto");
  document.getElementById("boasVindas").textContent = `Olá, ${d.parceira.nome}!`;
  document.getElementById("meuLink").value = `${location.origin}/index.html?ref=${d.parceira.codigo}`;
  document.getElementById("meuCodigo").textContent = d.parceira.codigo;
  document.getElementById("avisoNovo").classList.toggle("oculto", !novo);
  document.getElementById("kIndicacoes").textContent = d.totais.indicacoes;
  document.getElementById("kPendente").textContent = brl(d.totais.pendente);
  document.getElementById("kPaga").textContent = brl(d.totais.paga);
  document.getElementById("tbody").innerHTML = d.itens.length
    ? d.itens.map(x => `<tr>
        <td>${esc(x.tipo)}<br><small>${esc(x.protocolo)} · ${esc(dataBR(x.criadoEm))}</small></td>
        <td>${esc(x.produto)}</td>
        <td>${x.valor ? brl(x.valor) : "—"}</td>
        <td>${brl(x.comissao)}${x.comissaoPaga ? " ✅" : ""}</td>
        <td>${tagStatus(x.status)}</td></tr>`).join("")
    : `<tr><td colspan="5" class="vazio-td">Ainda sem indicações. Compartilhe seu link!</td></tr>`;
}

async function carregarPainel(opcoes) { mostrarPainel(await api("/api/parceiras/eu"), opcoes); }

document.getElementById("formLogin").addEventListener("submit", async e => {
  e.preventDefault();
  const erro = document.getElementById("erroLogin");
  erro.textContent = "";
  try {
    await api("/api/parceiras/entrar", { metodo: "POST", corpo: Object.fromEntries(new FormData(e.target)) });
    await carregarPainel();
  } catch (err) { erro.textContent = err.message; }
});

document.getElementById("formCadastro").addEventListener("submit", async e => {
  e.preventDefault();
  const erro = document.getElementById("erroCadastro");
  erro.textContent = "";
  try {
    await api("/api/parceiras/registrar", { metodo: "POST", corpo: Object.fromEntries(new FormData(e.target)) });
    await carregarPainel({ novo: true });
  } catch (err) { erro.textContent = err.message; }
});

document.getElementById("btnCopiar").addEventListener("click", async () => {
  const input = document.getElementById("meuLink");
  try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand("copy"); }
  const b = document.getElementById("btnCopiar");
  b.textContent = "Copiado ✓";
  setTimeout(() => { b.textContent = "Copiar"; }, 1800);
});

document.getElementById("btnSair").addEventListener("click", async () => {
  try { await api("/api/parceiras/sair", { metodo: "POST" }); } catch { /* ignora */ }
  location.reload();
});

carregarPainel().catch(() => { /* não logada: mostra a tela de entrada */ });

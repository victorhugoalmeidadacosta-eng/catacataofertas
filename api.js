// Cliente da API + utilidades usadas por todas as páginas.
// Todos os dados vêm do servidor: o navegador não guarda mais nada importante.

class ApiErro extends Error {
  constructor(mensagem, status) { super(mensagem); this.status = status; }
}

async function api(caminho, { metodo = "GET", corpo, binario, cabecalhos = {} } = {}) {
  const opcoes = { method: metodo, credentials: "same-origin", headers: { ...cabecalhos } };
  if (corpo !== undefined) { opcoes.body = JSON.stringify(corpo); opcoes.headers["Content-Type"] = "application/json"; }
  if (binario) { opcoes.body = binario; opcoes.headers["Content-Type"] = binario.type; }
  let r;
  try { r = await fetch(caminho, opcoes); }
  catch { throw new ApiErro("Não consegui falar com o servidor. Confira se ele está ligado (iniciar.bat) e abra o site por http://localhost:3000.", 0); }
  let dados = {};
  try { dados = await r.json(); } catch { /* resposta sem corpo */ }
  if (!r.ok) throw new ApiErro(dados.erro || "Algo deu errado. Tente novamente.", r.status);
  return dados;
}

// ---------- Formatação e segurança de texto ----------
const brl = v => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = iso => new Date(iso).toLocaleDateString("pt-BR");
const dataHoraBR = iso => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
const soDigitos = s => String(s || "").replace(/\D/g, "");
const ROTULO_STATUS = { recebido: "Recebido", fotografando: "Fotografando", anunciado: "Anunciado", negociando: "Negociando", vendido: "Vendido", cancelado: "Cancelado", novo: "Novo", disponivel: "Disponível", reservado: "Reservado" };
const rotulo = s => ROTULO_STATUS[s] || s;
const tagStatus = s => `<span class="tag ${esc(s)}">${esc(rotulo(s))}</span>`;
const linkWhats = (numero, texto) => `https://wa.me/${soDigitos(numero)}${texto ? "?text=" + encodeURIComponent(texto) : ""}`;

// ---------- Indicação de parceira (guardada por alguns dias no navegador) ----------
function lerLocal(chave) { try { return JSON.parse(localStorage.getItem(chave)); } catch { return null; } }
function gravarLocal(chave, valor) { try { localStorage.setItem(chave, JSON.stringify(valor)); } catch { /* ignora */ } }

async function guardarIndicacao(codigo) {
  const c = String(codigo || "").trim().toUpperCase();
  if (!c || c.length > 20) return;
  try {
    const r = await api("/api/indicacao/" + encodeURIComponent(c));
    if (r.valida) gravarLocal("indicacao", { codigo: r.codigo, nome: r.nome, expira: Date.now() + CONFIG.diasValidadeIndicacao * 86400000 });
  } catch { /* sem servidor: ignora */ }
}
function indicacaoAtual() {
  const i = lerLocal("indicacao");
  return i && i.expira > Date.now() ? i : null;
}

// ---------- Fotos: reduz antes de enviar (foto de celular pode ter vários MB) ----------
const TIPOS_FOTO = ["image/jpeg", "image/png", "image/webp"];
async function prepararFoto(arquivo, maxLado = 1600, qualidade = 0.85) {
  if (!arquivo.type.startsWith("image/")) throw new Error(`"${arquivo.name}" não é uma imagem.`);
  let bmp;
  try { bmp = await createImageBitmap(arquivo, { imageOrientation: "from-image" }); }
  catch {
    if (TIPOS_FOTO.includes(arquivo.type) && arquivo.size <= 8 * 1024 * 1024) return arquivo;
    throw new Error(`Não consegui abrir "${arquivo.name}". Use fotos JPG ou PNG.`);
  }
  const escala = Math.min(1, maxLado / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * escala)), h = Math.max(1, Math.round(bmp.height * escala));
  const tela = document.createElement("canvas");
  tela.width = w; tela.height = h;
  const c2d = tela.getContext("2d");
  c2d.fillStyle = "#fff"; c2d.fillRect(0, 0, w, h);
  c2d.drawImage(bmp, 0, 0, w, h);
  if (bmp.close) bmp.close();
  const blob = await new Promise(res => tela.toBlob(res, "image/jpeg", qualidade));
  if (!blob) throw new Error(`Não consegui processar "${arquivo.name}".`);
  return blob;
}
const enviarFoto = (solicitacaoId, blob) => api(`/api/solicitacoes/${solicitacaoId}/fotos`, { metodo: "POST", binario: blob });

// ---------- Visualizador de fotos em tela cheia ----------
function abrirFotos(urls, indice = 0) {
  if (!urls.length) return;
  let i = indice;
  const caixa = document.createElement("div");
  caixa.className = "visualizador";
  caixa.setAttribute("role", "dialog");
  caixa.setAttribute("aria-label", "Foto do produto");
  caixa.innerHTML = `<button class="vz-fechar" aria-label="Fechar">✕</button>
    <button class="vz-seta vz-esq" aria-label="Anterior">‹</button>
    <img alt="Foto do produto"><button class="vz-seta vz-dir" aria-label="Próxima">›</button>
    <div class="vz-conta"></div>`;
  const img = caixa.querySelector("img"), conta = caixa.querySelector(".vz-conta");
  const mostrar = () => { img.src = urls[i]; conta.textContent = `${i + 1} / ${urls.length}`; };
  const fechar = () => { document.removeEventListener("keydown", tecla); caixa.remove(); };
  const ir = d => { i = (i + d + urls.length) % urls.length; mostrar(); };
  const tecla = e => { if (e.key === "Escape") fechar(); else if (e.key === "ArrowLeft") ir(-1); else if (e.key === "ArrowRight") ir(1); };
  caixa.addEventListener("click", e => { if (e.target === caixa) fechar(); });
  caixa.querySelector(".vz-fechar").onclick = fechar;
  caixa.querySelector(".vz-esq").onclick = () => ir(-1);
  caixa.querySelector(".vz-dir").onclick = () => ir(1);
  if (urls.length < 2) caixa.querySelectorAll(".vz-seta").forEach(b => b.remove());
  document.addEventListener("keydown", tecla);
  document.body.appendChild(caixa);
  mostrar();
}

// ---------- Linha do tempo de um pedido ----------
function linhaDoTempo(historico) {
  if (!historico.length) return "";
  return `<ol class="tempo">${historico.map(h => `<li>
    <div>${tagStatus(h.status)} <small>${esc(dataHoraBR(h.criadoEm))}${h.autor === "admin" ? " · equipe Cata Ofertas" : ""}</small></div>
    ${h.nota ? `<p>${esc(h.nota)}</p>` : ""}</li>`).join("")}</ol>`;
}

// ---------- Itens comuns a todas as páginas ----------
async function iniciarComum() {
  const ano = document.getElementById("ano");
  if (ano) ano.textContent = new Date().getFullYear();
  document.querySelectorAll(".link-whats").forEach(a => {
    a.href = linkWhats(CONFIG.whatsapp, "Olá! Vim pelo site da Cata Ofertas.");
  });
  const botao = document.getElementById("linkEntrar");
  let cliente = null;
  try {
    const r = await api("/api/clientes/sessao");
    if (r.cliente) {
      cliente = r.cliente;
      if (botao) { botao.textContent = "👤 " + cliente.nome.split(" ")[0]; botao.href = "login.html"; botao.title = "Minha conta"; }
    } else {
      const a = await api("/api/admin/eu");
      if (a.admin && botao) { botao.textContent = "🛡️ " + a.usuario.charAt(0).toUpperCase() + a.usuario.slice(1); botao.href = "admin.html"; botao.title = "Abrir o painel administrativo"; }
      else if (botao) { botao.textContent = "👤 Entrar"; botao.href = "login.html"; botao.title = ""; }
    }
  } catch { /* servidor desligado: mantém "Entrar" */ }
  return cliente;
}
// Ao voltar para a página pelo botão "voltar" do navegador, atualiza o nome no topo.
window.addEventListener("pageshow", e => { if (e.persisted) iniciarComum(); });

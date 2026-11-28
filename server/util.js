// Utilidades gerais do servidor (sem dependências externas).
const crypto = require("node:crypto");

class ErroHttp extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}

// ---------- Respostas ----------
function enviarJson(res, status, dados, cabecalhos = {}) {
  const corpo = JSON.stringify(dados);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(corpo),
    "Cache-Control": "no-store",
    ...cabecalhos
  });
  res.end(corpo);
}

// ---------- Leitura do corpo da requisição (com limite de tamanho) ----------
function lerCorpo(req, limiteBytes) {
  return new Promise((resolve, reject) => {
    const declarado = Number(req.headers["content-length"] || 0);
    if (declarado > limiteBytes) {
      req.resume();
      return reject(new ErroHttp(413, "Arquivo ou texto grande demais."));
    }
    const partes = [];
    let total = 0;
    let estourou = false;
    req.on("data", c => {
      if (estourou) return;
      total += c.length;
      if (total > limiteBytes) { estourou = true; partes.length = 0; return reject(new ErroHttp(413, "Arquivo ou texto grande demais.")); }
      partes.push(c);
    });
    req.on("end", () => { if (!estourou) resolve(Buffer.concat(partes)); });
    req.on("error", reject);
  });
}

async function lerJson(req, limiteBytes = 100 * 1024) {
  const tipo = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (tipo !== "application/json") throw new ErroHttp(415, "Envie os dados em formato JSON.");
  const buf = await lerCorpo(req, limiteBytes);
  if (!buf.length) return {};
  try {
    const obj = JSON.parse(buf.toString("utf8"));
    if (obj === null || typeof obj !== "object" || Array.isArray(obj)) throw new Error();
    return obj;
  } catch { throw new ErroHttp(400, "Dados inválidos."); }
}

// ---------- Cookies ----------
function lerCookies(req) {
  const out = {};
  for (const par of String(req.headers.cookie || "").split(";")) {
    const i = par.indexOf("=");
    if (i < 0) continue;
    out[par.slice(0, i).trim()] = decodeURIComponent(par.slice(i + 1).trim());
  }
  return out;
}

function montarCookie(nome, valor, { maxAgeSeg, seguro }) {
  let c = `${nome}=${encodeURIComponent(valor)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeg}`;
  if (seguro) c += "; Secure";
  return c;
}

// ---------- Limite de tentativas (em memória) ----------
const contadores = new Map();
function limitar(chave, maximo, janelaMs) {
  const agora = Date.now();
  let c = contadores.get(chave);
  if (!c || c.expira < agora) { c = { n: 0, expira: agora + janelaMs }; contadores.set(chave, c); }
  c.n++;
  if (c.n > maximo) throw new ErroHttp(429, "Muitas tentativas. Aguarde alguns minutos e tente de novo.");
}
setInterval(() => { const agora = Date.now(); for (const [k, v] of contadores) if (v.expira < agora) contadores.delete(k); }, 60 * 1000).unref();

// ---------- Validação de campos ----------
function texto(valor, { max = 200, obrigatorio = false, nome = "campo" } = {}) {
  const s = typeof valor === "string" ? valor.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim() : "";
  if (obrigatorio && !s) throw new ErroHttp(400, `Preencha o campo: ${nome}.`);
  if (s.length > max) throw new ErroHttp(400, `O campo "${nome}" aceita no máximo ${max} caracteres.`);
  return s;
}
function numero(valor, { min = 0, max = 10_000_000, nome = "valor" } = {}) {
  if (valor === undefined || valor === null || valor === "") return 0;
  const n = typeof valor === "number" ? valor : parseFloat(String(valor).replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(n) || n < min || n > max) throw new ErroHttp(400, `Valor inválido em: ${nome}.`);
  return Math.round(n * 100) / 100;
}
function somenteDigitos(s) { return String(s || "").replace(/\D/g, ""); }
function whatsappValido(valor) {
  const d = somenteDigitos(valor);
  if (d.length < 10 || d.length > 13) throw new ErroHttp(400, "Informe um WhatsApp válido, com DDD.");
  return d;
}
function escolher(valor, lista, padrao) { return lista.includes(valor) ? valor : padrao; }

// ---------- Tipo de imagem pelo CONTEÚDO (não confia na extensão nem no cabeçalho) ----------
function detectarImagem(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return { mime: "image/jpeg", ext: "jpg" };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return { mime: "image/png", ext: "png" };
  if (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return { mime: "image/webp", ext: "webp" };
  return null;
}

const MIME_ESTATICO = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".mp4": "video/mp4", ".webm": "video/webm", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2"
};

const aleatorio = (bytes = 24) => crypto.randomBytes(bytes).toString("hex");
const sha256 = s => crypto.createHash("sha256").update(s).digest("hex");

module.exports = { ErroHttp, enviarJson, lerCorpo, lerJson, lerCookies, montarCookie, limitar, texto, numero, somenteDigitos, whatsappValido, escolher, detectarImagem, MIME_ESTATICO, aleatorio, sha256 };

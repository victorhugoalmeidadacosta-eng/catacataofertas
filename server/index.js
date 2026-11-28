// Confere a versão do Node antes de carregar o banco embutido (node:sqlite).
{ const [maj, min] = process.versions.node.split(".").map(Number);
  if (maj < 22 || (maj === 22 && min < 5)) { console.error(`\nEste site precisa do Node.js 22.13 ou mais novo (versão atual: ${process.versions.node}).\n`); process.exit(1); } }
// Servidor da Cata Ofertas: entrega o site (pasta public/) e a API (/api/...).
// Não usa nenhum pacote externo: só o que já vem no Node.js 22.13 ou mais novo.
const [maior, menor] = process.versions.node.split(".").map(Number);
if (maior < 22 || (maior === 22 && menor < 13)) {
  console.error(`\nEste projeto precisa do Node.js 22.13 ou mais novo. Você está com a versão ${process.versions.node}.\nBaixe a versão LTS em https://nodejs.org e tente de novo.\n`);
  process.exit(1);
}

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { abrir, RAIZ, PASTA_UPLOADS } = require("./db");
const auth = require("./auth");
const { rotas } = require("./rotas");
const { ErroHttp, enviarJson, MIME_ESTATICO } = require("./util");

// ---------- Configuração (config.json) ----------
const PADRAO = { nomeLoja: "Cata Ofertas", whatsapp: "5511999999999", comissaoPercentual: 5, diasValidadeIndicacao: 30, porta: 3000, host: "127.0.0.1", maxFotosPorPedido: 8, cookieSeguro: false };
function carregarConfig() {
  let lido = {};
  try { lido = JSON.parse(fs.readFileSync(path.join(RAIZ, "config.json"), "utf8")); }
  catch (e) { console.warn("Aviso: não consegui ler o config.json, usando valores padrão.", e.message); }
  const cfg = { ...PADRAO, ...lido };
  cfg.porta = Number(process.env.PORT || cfg.porta);
  cfg.host = process.env.HOST || (process.env.PORT ? "0.0.0.0" : cfg.host); // hospedagens definem PORT
  if (process.env.COOKIE_SEGURO) cfg.cookieSeguro = process.env.COOKIE_SEGURO === "1";
  cfg.confiarProxy = process.env.TRUST_PROXY === "1" || cfg.confiarProxy === true; // atrás de HTTPS/proxy: usa o IP real
  cfg.comissaoPercentual = Math.max(0, Math.min(100, Number(cfg.comissaoPercentual) || 0));
  cfg.maxFotosPorPedido = Math.max(1, Math.min(20, Number(cfg.maxFotosPorPedido) || 8));
  if (process.env.WHATSAPP) cfg.whatsapp = process.env.WHATSAPP;
  cfg.whatsapp = String(cfg.whatsapp).replace(/\D/g, "");
  return cfg;
}
const cfg = carregarConfig();
const db = abrir();
const persist = require("./persistencia");
persist.iniciar(db);
const PUBLICO = path.join(RAIZ, "public");

// ---------- Senha do admin (guardada só como hash) ----------
function iniciarSenhaAdmin() {
  if (db.prepare("SELECT 1 FROM admins LIMIT 1").get()) return null;
  const senha = process.env.ADMIN_SENHA || "admin123"; // padrão: usuário victor / senha admin123 (troque no painel ou com ADMIN_SENHA)
  db.prepare("INSERT INTO admins (usuario, senha_hash) VALUES (?, ?)").run(process.env.ADMIN_USUARIO || "victor", auth.gerarHash(senha));
  return { senha, gerada: false };
}

// ---------- Cabeçalhos de segurança ----------
const CSP = [
  "default-src 'self'", "img-src 'self' data: blob:", "media-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src https://fonts.gstatic.com",
  "script-src 'self'", "connect-src 'self'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'"
].join("; ");

function cabecalhosSeguranca(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Content-Security-Policy", CSP);
  if (cfg.cookieSeguro) res.setHeader("Strict-Transport-Security", "max-age=15552000");
}

// ---------- Arquivos estáticos ----------
function servirArquivo(req, res, arquivoAbs, { cache }) {
  let st;
  try { st = fs.statSync(arquivoAbs); } catch { return false; }
  if (!st.isFile()) return false;
  const tipo = MIME_ESTATICO[path.extname(arquivoAbs).toLowerCase()];
  if (!tipo) return false;
  const etag = `W/"${st.size}-${Math.floor(st.mtimeMs)}"`;
  const cab = { "Content-Type": tipo, "ETag": etag, "Last-Modified": st.mtime.toUTCString(), "Cache-Control": cache, "Accept-Ranges": "bytes" };
  if (req.headers["if-none-match"] === etag) { res.writeHead(304, cab); res.end(); return true; }

  let inicio = 0, fim = st.size - 1, status = 200;
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ""));
  if (range && st.size > 0) {
    if (range[1] === "" && range[2] !== "") { inicio = Math.max(0, st.size - Number(range[2])); }
    else { inicio = Number(range[1] || 0); if (range[2] !== "") fim = Math.min(Number(range[2]), st.size - 1); }
    if (!(inicio <= fim) || inicio >= st.size) { res.writeHead(416, { "Content-Range": `bytes */${st.size}` }); res.end(); return true; }
    status = 206;
    cab["Content-Range"] = `bytes ${inicio}-${fim}/${st.size}`;
  }
  cab["Content-Length"] = st.size === 0 ? 0 : fim - inicio + 1;
  res.writeHead(status, cab);
  if (req.method === "HEAD" || st.size === 0) { res.end(); return true; }
  const fluxo = fs.createReadStream(arquivoAbs, { start: inicio, end: fim });
  fluxo.on("error", () => res.destroy());
  res.on("close", () => fluxo.destroy());
  fluxo.pipe(res);
  return true;
}

function servirEstatico(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return enviarJson(res, 400, { erro: "Endereço inválido." }); }
  if (rel.includes("\0")) return enviarJson(res, 400, { erro: "Endereço inválido." });
  if (rel.endsWith("/")) rel += "index.html";
  const abs = path.resolve(PUBLICO, "." + path.posix.normalize("/" + rel));
  const dentro = abs === PUBLICO || abs.startsWith(PUBLICO + path.sep);
  const oculto = rel.split("/").some(p => p.startsWith("."));
  if (!dentro || oculto) return paginaNaoEncontrada(res);
  const midia = /\.(png|jpe?g|webp|gif|ico|mp4|webm|woff2)$/i.test(abs);
  if (!servirArquivo(req, res, abs, { cache: midia ? "public, max-age=86400" : "no-cache" })) paginaNaoEncontrada(res);
}

function paginaNaoEncontrada(res) {
  const corpo = "<!doctype html><meta charset=utf-8><title>Não encontrado</title><body style=\"font-family:sans-serif;background:#0a0a0b;color:#fff;padding:40px\"><h1>Página não encontrada</h1><p><a style=\"color:#ff3131\" href=\"/\">Voltar ao início</a></p>";
  res.writeHead(404, { "Content-Type": "text/html; charset=utf-8", "Content-Length": Buffer.byteLength(corpo) });
  res.end(corpo);
}

// ---------- Contexto de cada requisição ----------
const RESPONDIDO = Symbol("respondido");
function criarContexto(req, res, url) {
  const memo = {};
  const ctx = {
    req, res, db, cfg, url, params: {}, RESPONDIDO,
    ip: (cfg.confiarProxy && String(req.headers["x-forwarded-for"] || "").split(",")[0].trim()) || req.socket.remoteAddress || "?",
    seguro: !!cfg.cookieSeguro,
    cliente() {
      if (!("c" in memo)) { const s = auth.obterSessao(db, req, "cliente"); memo.c = s ? db.prepare("SELECT * FROM clientes WHERE id = ?").get(s.refId) || null : null; }
      return memo.c;
    },
    parceira() {
      if (!("p" in memo)) { const s = auth.obterSessao(db, req, "parceira"); memo.p = s ? db.prepare("SELECT * FROM parceiras WHERE id = ?").get(s.refId) || null : null; }
      return memo.p;
    },
    admin() {
      if (!("a" in memo)) { const s = auth.obterSessao(db, req, "admin"); memo.a = s ? db.prepare("SELECT id, usuario FROM admins WHERE id = ?").get(s.refId) || null : null; }
      return memo.a;
    }
  };
  return ctx;
}

// Proteção contra CSRF: pedidos que alteram dados só valem se vierem do próprio site.
function origemPermitida(req) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return true;
  const origem = req.headers.origin;
  if (!origem) return true; // ferramentas fora do navegador (curl etc.); navegadores sempre enviam Origin em POST
  try { return new URL(origem).host === req.headers.host; } catch { return false; }
}

async function tratarApi(req, res, url) {
  const ctx = criarContexto(req, res, url);
  let achouCaminho = false;
  try {
    if (!origemPermitida(req)) throw new ErroHttp(403, "Origem não permitida.");
    for (const r of rotas) {
      const m = r.re.exec(url.pathname);
      if (!m) continue;
      achouCaminho = true;
      if (r.metodo !== req.method) continue;
      r.nomes.forEach((n, i) => { ctx.params[n] = decodeURIComponent(m[i + 1]); });
      const resultado = await r.handler(ctx);
      if (resultado !== RESPONDIDO && !res.headersSent) enviarJson(res, 200, resultado);
      return;
    }
    throw new ErroHttp(achouCaminho ? 405 : 404, achouCaminho ? "Método não permitido." : "Não encontrado.");
  } catch (e) {
    if (res.headersSent) { res.destroy(); return; }
    if (e instanceof ErroHttp) return enviarJson(res, e.status, { erro: e.message });
    console.error("Erro interno em", req.method, url.pathname, "\n", e);
    enviarJson(res, 500, { erro: "Erro interno do servidor. Tente novamente." });
  }
}

const servidor = http.createServer((req, res) => {
  cabecalhosSeguranca(res);
  let url;
  try { url = new URL(req.url, "http://localhost"); } catch { return enviarJson(res, 400, { erro: "Endereço inválido." }); }

  if (url.pathname === "/config.js" && (req.method === "GET" || req.method === "HEAD")) {
    const publico = { nomeLoja: cfg.nomeLoja, whatsapp: cfg.whatsapp, comissaoPercentual: cfg.comissaoPercentual, diasValidadeIndicacao: cfg.diasValidadeIndicacao, maxFotosPorPedido: cfg.maxFotosPorPedido };
    const js = `const CONFIG = ${JSON.stringify(publico)};\n`;
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store", "Content-Length": Buffer.byteLength(js) });
    return res.end(req.method === "HEAD" ? undefined : js);
  }

  const midia = /^\/media\/produtos\/([a-f0-9]{32}\.(?:jpg|png|webp))$/.exec(url.pathname);
  if (midia && (req.method === "GET" || req.method === "HEAD")) {
    if (!servirArquivo(req, res, path.join(PASTA_UPLOADS, "produtos", midia[1]), { cache: "public, max-age=86400" })) paginaNaoEncontrada(res);
    return;
  }

  if (url.pathname.startsWith("/api/")) { tratarApi(req, res, url); return; }

  if (req.method !== "GET" && req.method !== "HEAD") return enviarJson(res, 405, { erro: "Método não permitido." });
  servirEstatico(req, res, url.pathname);
});

servidor.requestTimeout = 120 * 1000;
servidor.headersTimeout = 30 * 1000;

servidor.on("error", e => {
  if (e.code === "EADDRINUSE") console.error(`\nA porta ${cfg.porta} já está em uso. Feche o outro programa ou mude "porta" no config.json.\n`);
  else console.error(e);
  process.exit(1);
});

const novaSenha = iniciarSenhaAdmin();
servidor.listen(cfg.porta, cfg.host, () => {
  const linhas = [
    "",
    "  ┌──────────────────────────────────────────────┐",
    "  │   Cata Ofertas no ar!                        │",
    "  └──────────────────────────────────────────────┘",
    `  Site:   http://localhost:${cfg.porta}`,
    `  Admin:  http://localhost:${cfg.porta}/admin.html`
  ];
  if (novaSenha) {
    linhas.push("", "  PRIMEIRO ACESSO — senha do admin" + (novaSenha.gerada ? " (gerada agora):" : ":"), `      ${novaSenha.senha}`,
      "  Anote em local seguro: ela não será mostrada de novo.", "  Para trocar depois:  npm run senha-admin");
  }
  linhas.push("", "  Para desligar: Ctrl + C", "");
  console.log(linhas.join("\n"));
});

setInterval(() => { try { auth.limparSessoesExpiradas(db); } catch { /* ignora */ } }, 3600 * 1000).unref();

function encerrar() {
  servidor.close(() => persist.sincronizar().finally(() => { try { db.close(); } catch { /* ignora */ } process.exit(0); }));
  setTimeout(() => process.exit(0), 12000).unref();
}
process.on("SIGINT", encerrar);
process.on("SIGTERM", encerrar);
process.on("unhandledRejection", e => console.error("Erro não tratado:", e));

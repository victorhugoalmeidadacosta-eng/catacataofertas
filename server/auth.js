// Senhas (scrypt) e sessões por cookie. O token só existe no navegador; no banco fica o hash dele.
const crypto = require("node:crypto");
const { lerCookies, montarCookie, aleatorio, sha256 } = require("./util");

const COOKIES = { cliente: "cata_cliente", parceira: "cata_parceira", admin: "cata_admin" };
const DURACAO = {
  cliente: 30 * 24 * 3600 * 1000,
  parceira: 30 * 24 * 3600 * 1000,
  admin: 12 * 3600 * 1000
};

function gerarHash(senha) {
  const sal = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(senha), sal, 64);
  return `scrypt$${sal.toString("hex")}$${hash.toString("hex")}`;
}

function conferirSenha(senha, guardado) {
  try {
    const [alg, salHex, hashHex] = String(guardado).split("$");
    if (alg !== "scrypt") return false;
    const esperado = Buffer.from(hashHex, "hex");
    const calculado = crypto.scryptSync(String(senha), Buffer.from(salHex, "hex"), esperado.length);
    return crypto.timingSafeEqual(esperado, calculado);
  } catch { return false; }
}

// Hash "falso" usado para gastar o mesmo tempo quando o usuário não existe (evita revelar quem tem conta).
const HASH_FALSO = gerarHash("nao-existe");

function criarSessao(db, req, res, tipo, refId, seguro) {
  const antigo = lerCookies(req)[COOKIES[tipo]];
  if (antigo) db.prepare("DELETE FROM sessoes WHERE token_hash = ?").run(sha256(antigo));
  const token = aleatorio(32);
  db.prepare("INSERT INTO sessoes (token_hash, tipo, ref_id, expira_em) VALUES (?,?,?,?)")
    .run(sha256(token), tipo, refId ?? null, Date.now() + DURACAO[tipo]);
  adicionarCookie(res, montarCookie(COOKIES[tipo], token, { maxAgeSeg: Math.floor(DURACAO[tipo] / 1000), seguro }));
}

function adicionarCookie(res, valor) {
  const atual = res.getHeader("Set-Cookie");
  res.setHeader("Set-Cookie", atual ? [].concat(atual, valor) : [valor]);
}

function obterSessao(db, req, tipo) {
  const token = lerCookies(req)[COOKIES[tipo]];
  if (!token || token.length < 20) return null;
  const s = db.prepare("SELECT ref_id, expira_em FROM sessoes WHERE token_hash = ? AND tipo = ?").get(sha256(token), tipo);
  if (!s) return null;
  if (s.expira_em < Date.now()) { db.prepare("DELETE FROM sessoes WHERE token_hash = ?").run(sha256(token)); return null; }
  return { refId: s.ref_id };
}

function encerrarSessao(db, req, res, tipo, seguro) {
  const token = lerCookies(req)[COOKIES[tipo]];
  if (token) db.prepare("DELETE FROM sessoes WHERE token_hash = ?").run(sha256(token));
  adicionarCookie(res, montarCookie(COOKIES[tipo], "", { maxAgeSeg: 0, seguro }));
}

function limparSessoesExpiradas(db) {
  db.prepare("DELETE FROM sessoes WHERE expira_em < ?").run(Date.now());
}

module.exports = { gerarHash, conferirSenha, HASH_FALSO, criarSessao, obterSessao, encerrarSessao, limparSessoesExpiradas };

// Persistência para hospedagem gratuita (Render free apaga os arquivos a cada reinício).
// Guarda o banco e as fotos num bucket compatível com S3 (Backblaze B2, Cloudflare R2, etc.) e restaura ao iniciar.
// Sem as variáveis S3_*, não faz nada (uso local normal).
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const { PASTA_DADOS, PASTA_UPLOADS } = require("./db");

const E = process.env, ATIVO = !!(E.S3_ENDPOINT && E.S3_BUCKET && E.S3_KEY_ID && E.S3_SECRET);
const REGIAO = E.S3_REGION || "us-east-1", PREFIXO = "cata/";
const sha = d => crypto.createHash("sha256").update(d).digest("hex");
const hmac = (k, d) => crypto.createHmac("sha256", k).update(d).digest();

// Assinatura AWS Signature V4 (sem bibliotecas).
function assinar(metodo, url, corpo = "", extras = {}, agora = new Date(), cred = { id: E.S3_KEY_ID, segredo: E.S3_SECRET, regiao: REGIAO }) {
  const u = new URL(url), amz = agora.toISOString().replace(/[:-]|\.\d{3}/g, ""), dia = amz.slice(0, 8);
  const cab = { host: u.host, "x-amz-content-sha256": sha(corpo), "x-amz-date": amz, ...extras };
  const nomes = Object.keys(cab).map(n => n.toLowerCase()).sort();
  const consulta = [...u.searchParams.entries()].map(([k, v]) => [encodeURIComponent(k), encodeURIComponent(v)]).sort((a, b) => a[0] < b[0] ? -1 : 1).map(p => p.join("=")).join("&");
  const canonico = [metodo, u.pathname, consulta, nomes.map(n => `${n}:${String(cab[n]).trim()}\n`).join(""), nomes.join(";"), cab["x-amz-content-sha256"]].join("\n");
  const escopo = `${dia}/${cred.regiao}/s3/aws4_request`;
  const aSignar = ["AWS4-HMAC-SHA256", amz, escopo, sha(canonico)].join("\n");
  const chave = hmac(hmac(hmac(hmac("AWS4" + cred.segredo, dia), cred.regiao), "s3"), "aws4_request");
  const assinatura = crypto.createHmac("sha256", chave).update(aSignar).digest("hex");
  return { ...cab, authorization: `AWS4-HMAC-SHA256 Credential=${cred.id}/${escopo}, SignedHeaders=${nomes.join(";")}, Signature=${assinatura}` };
}
const urlDe = (chave, q = "") => `${E.S3_ENDPOINT.replace(/\/+$/, "")}/${E.S3_BUCKET}/${PREFIXO}${chave.split("/").map(encodeURIComponent).join("/")}${q}`;
async function s3(metodo, url, corpo) {
  const r = await fetch(url, { method: metodo, headers: assinar(metodo, url, corpo || ""), body: corpo || undefined });
  if (!r.ok && r.status !== 404) throw new Error(`${metodo} ${r.status} ${(await r.text()).slice(0, 120)}`);
  return r;
}
const put = (k, buf) => s3("PUT", urlDe(k), buf);
const del = k => s3("DELETE", urlDe(k));
async function listar() {
  const chaves = []; let token = "";
  do {
    const q = `?list-type=2&prefix=${encodeURIComponent(PREFIXO)}${token ? "&continuation-token=" + encodeURIComponent(token) : ""}`;
    const r = await s3("GET", `${E.S3_ENDPOINT.replace(/\/+$/, "")}/${E.S3_BUCKET}/${q}`);
    if (r.status === 404) throw new Error("Bucket não encontrado: confira S3_BUCKET e S3_ENDPOINT.");
    const x = await r.text();
    for (const m of x.matchAll(/<Key>([^<]+)<\/Key>/g)) chaves.push(m[1].slice(PREFIXO.length));
    token = (/<IsTruncated>true<\/IsTruncated>/.test(x) && (/<NextContinuationToken>([^<]+)</.exec(x) || [])[1]) || "";
  } while (token);
  return chaves;
}

const enviados = new Map(); // arquivo -> "tamanho:data" já guardado no bucket
const assin = f => { const s = fs.statSync(f); return `${s.size}:${Math.floor(s.mtimeMs)}`; };
function varrer(pasta, rel, saida) {
  for (const n of fs.existsSync(pasta) ? fs.readdirSync(pasta) : []) {
    const c = path.join(pasta, n), k = rel + "/" + n;
    fs.statSync(c).isDirectory() ? varrer(c, k, saida) : saida.set(k, c);
  }
}

// Chamado ANTES de abrir o banco. Se falhar, o servidor não sobe (evita sobrescrever o backup com um banco vazio).
async function restaurar() {
  if (!ATIVO) { if (E.RENDER) console.warn("⚠ S3_* não configurado: no plano gratuito do Render os dados serão PERDIDOS a cada reinício."); return; }
  fs.mkdirSync(PASTA_DADOS, { recursive: true });
  const chaves = await listar();
  let n = 0;
  for (const k of chaves) {
    const destino = k === "cata.db" ? path.join(PASTA_DADOS, "cata.db") : k.startsWith("uploads/") ? path.join(PASTA_DADOS, k) : null;
    if (!destino || path.relative(PASTA_DADOS, destino).startsWith("..")) continue;
    const r = await s3("GET", urlDe(k)); if (r.status === 404) continue;
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, Buffer.from(await r.arrayBuffer()));
    if (k !== "cata.db") enviados.set(k, assin(destino));
    n++;
  }
  for (const s of ["-wal", "-shm"]) fs.rmSync(path.join(PASTA_DADOS, "cata.db" + s), { force: true });
  console.log(`Armazenamento externo: ${n} arquivo(s) restaurado(s).`);
}

let db = null, ultimo = -1, ocupado = false;
async function sincronizar() {
  if (!ATIVO || !db || ocupado) return;
  ocupado = true;
  try {
    const n = db.prepare("SELECT total_changes() AS n").get().n;
    if (n !== ultimo) {
      const tmp = path.join(PASTA_DADOS, "snapshot.tmp");
      fs.rmSync(tmp, { force: true });
      db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
      await put("cata.db", fs.readFileSync(tmp));
      fs.rmSync(tmp, { force: true });
      ultimo = n;
    }
    const atuais = new Map(); varrer(PASTA_UPLOADS, "uploads", atuais);
    for (const [k, c] of atuais) { const a = assin(c); if (enviados.get(k) !== a) { await put(k, fs.readFileSync(c)); enviados.set(k, a); } }
    for (const k of [...enviados.keys()]) if (!atuais.has(k)) { await del(k); enviados.delete(k); }
  } catch (e) { console.error("Falha ao sincronizar com o armazenamento externo:", e.message); }
  finally { ocupado = false; }
}
function iniciar(banco) { db = banco; if (ATIVO) setInterval(sincronizar, 15000).unref(); }
module.exports = { ATIVO, restaurar, iniciar, sincronizar, assinar };

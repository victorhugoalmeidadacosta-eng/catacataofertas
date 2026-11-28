// Banco de dados SQLite (embutido no Node 22+: nenhum pacote para instalar).
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const RAIZ = path.join(__dirname, "..");
const PASTA_DADOS = process.env.DATA_DIR || path.join(RAIZ, "data");
const PASTA_UPLOADS = path.join(PASTA_DADOS, "uploads");

function abrir() {
  fs.mkdirSync(path.join(PASTA_UPLOADS, "solicitacoes"), { recursive: true });
  fs.mkdirSync(path.join(PASTA_UPLOADS, "produtos"), { recursive: true });
  const db = new DatabaseSync(path.join(PASTA_DADOS, "cata.db"));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  criarTabelas(db);
  migrarAutorizacao(db);
  migrarAdmins(db);
  semearProdutos(db);
  return db;
}

function criarTabelas(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS config (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);

    CREATE TABLE IF NOT EXISTS clientes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      whatsapp TEXT NOT NULL UNIQUE,
      senha_hash TEXT NOT NULL,
      criado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS parceiras (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      codigo TEXT NOT NULL UNIQUE,
      nome TEXT NOT NULL,
      whatsapp TEXT NOT NULL,
      cidade TEXT NOT NULL,
      pix TEXT NOT NULL,
      senha_hash TEXT NOT NULL,
      criada_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario TEXT NOT NULL UNIQUE COLLATE NOCASE,
      senha_hash TEXT NOT NULL,
      criado_por TEXT NOT NULL DEFAULT 'sistema',
      criado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessoes (
      token_hash TEXT PRIMARY KEY,
      tipo TEXT NOT NULL CHECK (tipo IN ('cliente','parceira','admin')),
      ref_id INTEGER,
      expira_em INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS produtos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      categoria TEXT NOT NULL,
      preco REAL NOT NULL DEFAULT 0,
      estado TEXT NOT NULL DEFAULT 'Usado',
      emoji TEXT NOT NULL DEFAULT '📦',
      foto TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'disponivel' CHECK (status IN ('disponivel','reservado','vendido')),
      descricao TEXT NOT NULL DEFAULT '',
      ordem INTEGER NOT NULL DEFAULT 0,
      criado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS solicitacoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
      nome TEXT NOT NULL,
      whatsapp TEXT NOT NULL,
      cidade TEXT NOT NULL,
      produto TEXT NOT NULL,
      categoria TEXT NOT NULL,
      estado TEXT NOT NULL,
      valor REAL NOT NULL DEFAULT 0,
      descricao TEXT NOT NULL DEFAULT '',
      parceira_codigo TEXT,
      comissao REAL NOT NULL DEFAULT 0,
      comissao_paga INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'recebido',
      token_upload_hash TEXT,
      criado_em TEXT NOT NULL DEFAULT (datetime('now')),
      atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fotos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solicitacao_id INTEGER NOT NULL REFERENCES solicitacoes(id) ON DELETE CASCADE,
      arquivo TEXT NOT NULL,
      mime TEXT NOT NULL,
      tamanho INTEGER NOT NULL,
      enviada_por TEXT NOT NULL DEFAULT 'cliente',
      criado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS interesses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
      produto_id INTEGER,
      produto TEXT NOT NULL,
      nome TEXT NOT NULL,
      whatsapp TEXT NOT NULL,
      obs TEXT NOT NULL DEFAULT '',
      valor REAL NOT NULL DEFAULT 0,
      parceira_codigo TEXT,
      comissao REAL NOT NULL DEFAULT 0,
      comissao_paga INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'novo',
      criado_em TEXT NOT NULL DEFAULT (datetime('now')),
      atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS historico (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo TEXT NOT NULL CHECK (tipo IN ('V','I')),
      registro_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      nota TEXT NOT NULL DEFAULT '',
      autor TEXT NOT NULL DEFAULT 'sistema',
      criado_em TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_fotos_sol ON fotos(solicitacao_id);
    CREATE INDEX IF NOT EXISTS idx_hist ON historico(tipo, registro_id);
    CREATE INDEX IF NOT EXISTS idx_sol_cliente ON solicitacoes(cliente_id);
    CREATE INDEX IF NOT EXISTS idx_int_cliente ON interesses(cliente_id);
    CREATE INDEX IF NOT EXISTS idx_sol_parc ON solicitacoes(parceira_codigo);
    CREATE INDEX IF NOT EXISTS idx_int_parc ON interesses(parceira_codigo);
  `);
}

// Bancos antigos tinham um único admin (senha em config): ele vira o admin "victor".
function migrarAdmins(db) {
  if (db.prepare("SELECT 1 FROM admins LIMIT 1").get()) return;
  const antigo = db.prepare("SELECT valor FROM config WHERE chave = 'admin_hash'").get();
  if (antigo) db.prepare("INSERT INTO admins (usuario, senha_hash) VALUES ('victor', ?)").run(antigo.valor);
}

// Todo pedido novo nasce "pendente" e só anda depois que o admin autoriza. Pedidos que já existiam ficam "autorizada".
function migrarAutorizacao(db) {
  for (const t of ["solicitacoes", "interesses"]) {
    const cols = db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
    if (cols.includes("autorizacao")) continue;
    db.exec(`ALTER TABLE ${t} ADD COLUMN autorizacao TEXT NOT NULL DEFAULT 'pendente'`);
    db.exec(`UPDATE ${t} SET autorizacao = 'autorizada'`);
  }
}

// Colunas novas em bancos já existentes (foto real + fotos ilustrativas extras).
function migrarProdutos(db) {
  const cols = db.prepare("PRAGMA table_info(produtos)").all().map(c => c.name);
  if (!cols.includes("foto_real")) db.exec("ALTER TABLE produtos ADD COLUMN foto_real TEXT NOT NULL DEFAULT ''");
  if (!cols.includes("galeria")) db.exec("ALTER TABLE produtos ADD COLUMN galeria TEXT NOT NULL DEFAULT '[]'");
}

// Produtos que entram uma única vez em bancos que já existem (se o admin apagar, não voltam).
function semearExtras(db) {
  const chave = "seed_kit_monitor";
  if (db.prepare("SELECT 1 FROM config WHERE chave = ?").get(chave)) return;
  const { m } = db.prepare("SELECT COALESCE(MAX(ordem),0) AS m FROM produtos").get();
  db.prepare("INSERT INTO produtos (nome, categoria, preco, estado, emoji, foto, foto_real, galeria, status, descricao, ordem) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .run("Kit monitor LG + teclado e mouse Logitech sem fio", "Informática", 200, "Usado", "🖥️",
      "images/ofertas/kit-capa.jpg", "images/ofertas/kit-monitor-real.jpg",
      JSON.stringify(["images/ofertas/kit-monitor-ia.jpg", "images/ofertas/kit-teclado-mouse-ia.jpg"]),
      "disponivel", "Monitor LG Flatron W1752T com teclado e mouse sem fio Logitech. As fotos ilustrativas são geradas por IA; veja a aba \"Foto real\" para o produto de verdade.", m + 1);
  db.prepare("INSERT INTO config (chave, valor) VALUES (?, '1')").run(chave);
}

function semearProdutos(db) {
  migrarProdutos(db);
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM produtos").get();
  if (n > 0) { semearExtras(db); return; }
  const arquivo = path.join(__dirname, "produtos-iniciais.json");
  if (!fs.existsSync(arquivo)) return;
  const lista = JSON.parse(fs.readFileSync(arquivo, "utf8"));
  const ins = db.prepare("INSERT INTO produtos (nome, categoria, preco, estado, emoji, foto, status, descricao, ordem) VALUES (?,?,?,?,?,?,?,?,?)");
  db.exec("BEGIN");
  try { for (const p of lista) ins.run(p.nome, p.categoria, p.preco, p.estado, p.emoji, p.foto, p.status, p.descricao, p.ordem); db.exec("COMMIT"); }
  catch (e) { db.exec("ROLLBACK"); throw e; }
  semearExtras(db);
}

// Executa várias operações como uma transação única.
function transacao(db, fn) {
  db.exec("BEGIN");
  try { const r = fn(); db.exec("COMMIT"); return r; }
  catch (e) { db.exec("ROLLBACK"); throw e; }
}

module.exports = { abrir, transacao, RAIZ, PASTA_DADOS, PASTA_UPLOADS };

// Rotas da API. Todas as regras de negócio e de permissão ficam AQUI (no servidor),
// nunca no navegador: preço, comissão e status são sempre calculados/validados no servidor.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { transacao, PASTA_UPLOADS } = require("./db");
const auth = require("./auth");
const U = require("./util");
const { ErroHttp, enviarJson, lerJson, lerCorpo, limitar, texto, numero, whatsappValido, escolher, detectarImagem, aleatorio, sha256 } = U;

const STATUS_VENDA = ["recebido", "fotografando", "anunciado", "negociando", "vendido", "cancelado"];
const STATUS_INTERESSE = ["novo", "negociando", "vendido", "cancelado"];
const STATUS_PRODUTO = ["disponivel", "reservado", "vendido"];
const CATEGORIAS = ["Eletrodomésticos", "Casa e móveis", "Lazer e viagem", "Eletrônicos e games", "Veículos", "Instrumentos musicais", "Roupas e acessórios", "Ferramentas", "Esporte e lazer", "Eletrônicos", "Outros"];
const ESTADOS = ["Novo", "Seminovo", "Usado"];
const EMOJI_CATEGORIA = { "Eletrodomésticos": "🧺", "Casa e móveis": "🛋️", "Lazer e viagem": "🎒", "Eletrônicos e games": "🎮", "Veículos": "🚗", "Instrumentos musicais": "🎺", "Roupas e acessórios": "👕", "Ferramentas": "🛠️", "Esporte e lazer": "⚽", "Eletrônicos": "💻" };
const LIMITE_FOTO = 8 * 1024 * 1024;
const FINALIZADOS = ["vendido", "cancelado"];

const rotas = [];
function rota(metodo, caminho, handler) {
  const nomes = [];
  const re = new RegExp("^" + caminho.replace(/:([a-z]+)/gi, (_, n) => { nomes.push(n); return "([^/]+)"; }) + "$");
  rotas.push({ metodo, re, nomes, handler });
}

// ---------- Auxiliares ----------
const iso = s => (s ? String(s).replace(" ", "T") + "Z" : null);
const protocolo = (tipo, id) => tipo + String(id).padStart(4, "0");
const calcComissao = (cfg, valor) => Math.round((valor || 0) * cfg.comissaoPercentual) / 100;

function idDaUrl(valor) {
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 1) throw new ErroHttp(404, "Não encontrado.");
  return n;
}

function parceiraPorCodigo(db, codigo) {
  const c = texto(codigo, { max: 20 }).toUpperCase();
  return c ? db.prepare("SELECT * FROM parceiras WHERE codigo = ?").get(c) : null;
}

function historicoDe(db, tipo, id) {
  return db.prepare("SELECT status, nota, autor, criado_em FROM historico WHERE tipo = ? AND registro_id = ? ORDER BY id DESC").all(tipo, id)
    .map(h => ({ status: h.status, nota: h.nota, autor: h.autor, criadoEm: iso(h.criado_em) }));
}
function registrarHistorico(db, tipo, id, status, nota, autor) {
  db.prepare("INSERT INTO historico (tipo, registro_id, status, nota, autor) VALUES (?,?,?,?,?)").run(tipo, id, status, nota || "", autor);
}
function fotosDe(db, solId) {
  return db.prepare("SELECT id, enviada_por, criado_em FROM fotos WHERE solicitacao_id = ? ORDER BY id").all(solId)
    .map(f => ({ id: f.id, url: `/api/fotos/${f.id}`, enviadaPor: f.enviada_por, criadoEm: iso(f.criado_em) }));
}

function solicitacaoSaida(db, s, { admin = false } = {}) {
  const base = {
    id: s.id, protocolo: protocolo("V", s.id), produto: s.produto, categoria: s.categoria, estado: s.estado,
    valor: s.valor, descricao: s.descricao, cidade: s.cidade, status: s.status, autorizacao: s.autorizacao,
    criadoEm: iso(s.criado_em), atualizadoEm: iso(s.atualizado_em),
    fotos: fotosDe(db, s.id), historico: historicoDe(db, "V", s.id)
  };
  if (!admin) return base;
  return { ...base, nome: s.nome, whatsapp: s.whatsapp, clienteId: s.cliente_id, parceira: s.parceira_codigo, comissao: s.comissao, comissaoPaga: !!s.comissao_paga };
}
function interesseSaida(db, i, { admin = false } = {}) {
  const base = { id: i.id, protocolo: protocolo("I", i.id), produtoId: i.produto_id, produto: i.produto, valor: i.valor, obs: i.obs, status: i.status, autorizacao: i.autorizacao, criadoEm: iso(i.criado_em), historico: historicoDe(db, "I", i.id) };
  if (!admin) return base;
  return { ...base, nome: i.nome, whatsapp: i.whatsapp, parceira: i.parceira_codigo, comissao: i.comissao, comissaoPaga: !!i.comissao_paga };
}
function produtoSaida(p) {
  return { id: p.id, nome: p.nome, categoria: p.categoria, preco: p.preco, estado: p.estado, emoji: p.emoji, foto: p.foto, fotoReal: p.foto_real || "", galeria: JSON.parse(p.galeria || "[]"), status: p.status, descricao: p.descricao };
}

function exigirTipoImagem(req) {
  const t = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (!["image/jpeg", "image/png", "image/webp"].includes(t)) throw new ErroHttp(415, "Envie a foto em JPG, PNG ou WEBP.");
}

async function lerImagem(req) {
  exigirTipoImagem(req);
  const buf = await lerCorpo(req, LIMITE_FOTO);
  const tipo = detectarImagem(buf);
  if (!tipo) throw new ErroHttp(415, "O arquivo não é uma imagem válida (use JPG, PNG ou WEBP).");
  return { buf, ...tipo };
}

function removerArquivo(caminho) { try { fs.unlinkSync(caminho); } catch { /* já não existe */ } }

// Quem pode mexer nas fotos de uma solicitação?
function papelNaSolicitacao(ctx, sol) {
  if (ctx.admin()) return "admin";
  const c = ctx.cliente();
  if (c && sol.cliente_id === c.id) return "cliente";
  return null;
}

function nomeBaseCodigo(nome) {
  const letras = nome.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z]/g, "").toUpperCase().slice(0, 5);
  return letras || "PARC";
}

// =====================================================================
// PÚBLICO
// =====================================================================
rota("GET", "/api/produtos", ctx => {
  const lista = ctx.db.prepare(`SELECT * FROM produtos ORDER BY CASE status WHEN 'disponivel' THEN 0 WHEN 'reservado' THEN 1 ELSE 2 END, ordem, id`).all();
  return { produtos: lista.map(produtoSaida) };
});

rota("GET", "/api/indicacao/:codigo", ctx => {
  limitar("ind:" + ctx.ip, 60, 10 * 60 * 1000);
  const p = parceiraPorCodigo(ctx.db, ctx.params.codigo);
  return p ? { valida: true, codigo: p.codigo, nome: p.nome.split(" ")[0] } : { valida: false };
});

rota("POST", "/api/interesses", async ctx => {
  limitar("int:" + ctx.ip, 20, 3600 * 1000);
  const b = await lerJson(ctx.req);
  const produtoId = idDaUrl(b.produtoId);
  const prod = ctx.db.prepare("SELECT * FROM produtos WHERE id = ?").get(produtoId);
  if (!prod) throw new ErroHttp(404, "Produto não encontrado.");
  if (prod.status !== "disponivel") throw new ErroHttp(409, "Este produto não está mais disponível.");
  const nome = texto(b.nome, { max: 100, obrigatorio: true, nome: "nome" });
  const whatsapp = whatsappValido(b.whatsapp);
  const obs = texto(b.obs, { max: 500 });
  let parceira = null;
  if (texto(b.parceira, { max: 20 })) {
    parceira = parceiraPorCodigo(ctx.db, b.parceira);
    if (!parceira) throw new ErroHttp(400, "Código de parceira não encontrado. Confira ou deixe em branco.");
  }
  const cli = ctx.cliente();
  const id = transacao(ctx.db, () => {
    const r = ctx.db.prepare(`INSERT INTO interesses (cliente_id, produto_id, produto, nome, whatsapp, obs, valor, parceira_codigo, comissao) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(cli ? cli.id : null, prod.id, prod.nome, nome, whatsapp, obs, prod.preco, parceira ? parceira.codigo : null, parceira ? calcComissao(ctx.cfg, prod.preco) : 0);
    const novo = Number(r.lastInsertRowid);
    registrarHistorico(ctx.db, "I", novo, "novo", "Interesse recebido", "sistema");
    return novo;
  });
  return { id, protocolo: protocolo("I", id), produto: prod.nome, valor: prod.preco };
});

// ---------- Pedido de venda ----------
rota("POST", "/api/solicitacoes", async ctx => {
  limitar("sol:" + ctx.ip, 15, 3600 * 1000);
  const cli = ctx.cliente();
  if (!cli) throw new ErroHttp(401, "Entre na sua conta (ou crie uma) para enviar o seu produto.");
  const b = await lerJson(ctx.req);
  const produto = texto(b.produto, { max: 120, obrigatorio: true, nome: "produto" });
  const categoria = escolher(b.categoria, CATEGORIAS, "Outros");
  const estado = escolher(b.estado, ESTADOS, "Usado");
  const valor = numero(b.preco, { nome: "preço desejado" });
  const cidade = texto(b.cidade, { max: 80, obrigatorio: true, nome: "cidade" });
  const descricao = texto(b.descricao, { max: 1500 });
  const nome = texto(b.nome, { max: 100, obrigatorio: true, nome: "nome" });
  const whatsapp = whatsappValido(b.whatsapp);
  let parceira = null;
  if (texto(b.parceira, { max: 20 })) {
    parceira = parceiraPorCodigo(ctx.db, b.parceira);
    if (!parceira) throw new ErroHttp(400, "Código de parceira não encontrado. Confira ou deixe em branco.");
  }
  const id = transacao(ctx.db, () => {
    const r = ctx.db.prepare(`INSERT INTO solicitacoes (cliente_id, nome, whatsapp, cidade, produto, categoria, estado, valor, descricao, parceira_codigo, comissao)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(cli.id, nome, whatsapp, cidade, produto, categoria, estado, valor, descricao, parceira ? parceira.codigo : null, parceira ? calcComissao(ctx.cfg, valor) : 0);
    const novo = Number(r.lastInsertRowid);
    registrarHistorico(ctx.db, "V", novo, "recebido", "Pedido recebido", "sistema");
    return novo;
  });
  return { id, protocolo: protocolo("V", id), maxFotos: ctx.cfg.maxFotosPorPedido };
});

rota("POST", "/api/solicitacoes/:id/fotos", async ctx => {
  limitar("foto:" + ctx.ip, 150, 3600 * 1000);
  const id = idDaUrl(ctx.params.id);
  const sol = ctx.db.prepare("SELECT * FROM solicitacoes WHERE id = ?").get(id);
  // Mesma resposta para "não existe" e "sem permissão", para não revelar quais pedidos existem.
  const papel = sol ? papelNaSolicitacao(ctx, sol) : null;
  if (!papel) throw new ErroHttp(404, "Pedido não encontrado.");
  if (papel !== "admin" && FINALIZADOS.includes(sol.status)) throw new ErroHttp(409, "Este pedido já foi finalizado e não aceita novas fotos.");
  const { n } = ctx.db.prepare("SELECT COUNT(*) AS n FROM fotos WHERE solicitacao_id = ?").get(id);
  const maximo = papel === "admin" ? 30 : ctx.cfg.maxFotosPorPedido;
  if (n >= maximo) throw new ErroHttp(409, `Limite de ${maximo} fotos por pedido atingido.`);
  const img = await lerImagem(ctx.req);
  const pasta = path.join(PASTA_UPLOADS, "solicitacoes", String(id));
  fs.mkdirSync(pasta, { recursive: true });
  const arquivo = `${aleatorio(16)}.${img.ext}`;
  fs.writeFileSync(path.join(pasta, arquivo), img.buf);
  const r = ctx.db.prepare("INSERT INTO fotos (solicitacao_id, arquivo, mime, tamanho, enviada_por) VALUES (?,?,?,?,?)")
    .run(id, arquivo, img.mime, img.buf.length, papel);
  ctx.db.prepare("UPDATE solicitacoes SET atualizado_em = datetime('now') WHERE id = ?").run(id);
  const fid = Number(r.lastInsertRowid);
  return { foto: { id: fid, url: `/api/fotos/${fid}`, enviadaPor: papel }, total: n + 1, maxFotos: maximo };
});

rota("DELETE", "/api/solicitacoes/:id/fotos/:fid", ctx => {
  const id = idDaUrl(ctx.params.id), fid = idDaUrl(ctx.params.fid);
  const sol = ctx.db.prepare("SELECT * FROM solicitacoes WHERE id = ?").get(id);
  const papel = sol ? papelNaSolicitacao(ctx, sol) : null;
  if (!papel) throw new ErroHttp(404, "Pedido não encontrado.");
  if (papel !== "admin" && FINALIZADOS.includes(sol.status)) throw new ErroHttp(409, "Este pedido já foi finalizado.");
  const f = ctx.db.prepare("SELECT * FROM fotos WHERE id = ? AND solicitacao_id = ?").get(fid, id);
  if (!f) throw new ErroHttp(404, "Foto não encontrada.");
  ctx.db.prepare("DELETE FROM fotos WHERE id = ?").run(fid);
  removerArquivo(path.join(PASTA_UPLOADS, "solicitacoes", String(id), f.arquivo));
  return { ok: true };
});

// Fotos dos pedidos são PRIVADAS: só o admin e o dono do pedido (conta logada) conseguem ver.
rota("GET", "/api/fotos/:id", ctx => {
  const f = ctx.db.prepare("SELECT * FROM fotos WHERE id = ?").get(idDaUrl(ctx.params.id));
  const sol = f ? ctx.db.prepare("SELECT * FROM solicitacoes WHERE id = ?").get(f.solicitacao_id) : null;
  const papel = sol ? papelNaSolicitacao(ctx, sol) : null;
  if (!papel) throw new ErroHttp(404, "Foto não encontrada.");
  const arquivo = path.join(PASTA_UPLOADS, "solicitacoes", String(f.solicitacao_id), f.arquivo);
  if (!fs.existsSync(arquivo)) throw new ErroHttp(404, "Foto não encontrada.");
  ctx.res.writeHead(200, { "Content-Type": f.mime, "Content-Length": f.tamanho, "Cache-Control": "private, max-age=300", "Content-Disposition": "inline" });
  fs.createReadStream(arquivo).pipe(ctx.res);
  return ctx.RESPONDIDO;
});

// =====================================================================
// CLIENTES
// =====================================================================
rota("POST", "/api/clientes/registrar", async ctx => {
  limitar("reg:" + ctx.ip, 10, 3600 * 1000);
  const b = await lerJson(ctx.req);
  const nome = texto(b.nome, { max: 100, obrigatorio: true, nome: "nome" });
  const whatsapp = whatsappValido(b.whatsapp);
  const senha = texto(b.senha, { max: 100, obrigatorio: true, nome: "senha" });
  if (senha.length < 6) throw new ErroHttp(400, "A senha precisa ter pelo menos 6 caracteres.");
  if (ctx.db.prepare("SELECT 1 FROM clientes WHERE whatsapp = ?").get(whatsapp)) throw new ErroHttp(409, "Já existe uma conta com esse WhatsApp. Use a aba Entrar.");
  const r = ctx.db.prepare("INSERT INTO clientes (nome, whatsapp, senha_hash) VALUES (?,?,?)").run(nome, whatsapp, auth.gerarHash(senha));
  auth.criarSessao(ctx.db, ctx.req, ctx.res, "cliente", Number(r.lastInsertRowid), ctx.seguro);
  return { cliente: { nome, whatsapp } };
});

rota("POST", "/api/clientes/entrar", async ctx => {
  const b = await lerJson(ctx.req);
  const whatsapp = U.somenteDigitos(b.whatsapp);
  limitar("login-c:" + ctx.ip + ":" + whatsapp, 8, 10 * 60 * 1000);
  const c = ctx.db.prepare("SELECT * FROM clientes WHERE whatsapp = ?").get(whatsapp);
  const ok = auth.conferirSenha(String(b.senha || ""), c ? c.senha_hash : auth.HASH_FALSO);
  if (!c || !ok) throw new ErroHttp(401, "WhatsApp ou senha incorretos.");
  auth.criarSessao(ctx.db, ctx.req, ctx.res, "cliente", c.id, ctx.seguro);
  return { cliente: { nome: c.nome, whatsapp: c.whatsapp } };
});

rota("POST", "/api/clientes/sair", ctx => { auth.encerrarSessao(ctx.db, ctx.req, ctx.res, "cliente", ctx.seguro); return { ok: true }; });

rota("GET", "/api/clientes/sessao", ctx => {
  const c = ctx.cliente();
  return { cliente: c ? { nome: c.nome, whatsapp: c.whatsapp } : null };
});

rota("GET", "/api/clientes/eu", ctx => {
  const c = ctx.cliente();
  if (!c) throw new ErroHttp(401, "Entre na sua conta.");
  const sols = ctx.db.prepare("SELECT * FROM solicitacoes WHERE cliente_id = ? ORDER BY id DESC").all(c.id);
  const ints = ctx.db.prepare("SELECT * FROM interesses WHERE cliente_id = ? ORDER BY id DESC").all(c.id);
  return {
    cliente: { nome: c.nome, whatsapp: c.whatsapp },
    maxFotos: ctx.cfg.maxFotosPorPedido,
    solicitacoes: sols.map(s => solicitacaoSaida(ctx.db, s)),
    interesses: ints.map(i => interesseSaida(ctx.db, i))
  };
});

// =====================================================================
// PARCEIRAS
// =====================================================================
rota("POST", "/api/parceiras/registrar", async ctx => {
  limitar("reg-p:" + ctx.ip, 10, 3600 * 1000);
  const b = await lerJson(ctx.req);
  const nome = texto(b.nome, { max: 100, obrigatorio: true, nome: "nome" });
  const whatsapp = whatsappValido(b.whatsapp);
  const cidade = texto(b.cidade, { max: 80, obrigatorio: true, nome: "cidade" });
  const pix = texto(b.pix, { max: 120, obrigatorio: true, nome: "chave Pix" });
  const senha = texto(b.senha, { max: 100, obrigatorio: true, nome: "senha" });
  if (senha.length < 6) throw new ErroHttp(400, "A senha precisa ter pelo menos 6 caracteres.");
  const base = nomeBaseCodigo(nome);
  let codigo;
  do { codigo = base + (100 + crypto.randomInt(900)); } while (ctx.db.prepare("SELECT 1 FROM parceiras WHERE codigo = ?").get(codigo));
  const r = ctx.db.prepare("INSERT INTO parceiras (codigo, nome, whatsapp, cidade, pix, senha_hash) VALUES (?,?,?,?,?,?)").run(codigo, nome, whatsapp, cidade, pix, auth.gerarHash(senha));
  auth.criarSessao(ctx.db, ctx.req, ctx.res, "parceira", Number(r.lastInsertRowid), ctx.seguro);
  return { codigo, nome };
});

rota("POST", "/api/parceiras/entrar", async ctx => {
  const b = await lerJson(ctx.req);
  const codigo = texto(b.codigo, { max: 20 }).toUpperCase();
  limitar("login-p:" + ctx.ip + ":" + codigo, 8, 10 * 60 * 1000);
  const p = ctx.db.prepare("SELECT * FROM parceiras WHERE codigo = ?").get(codigo);
  const ok = auth.conferirSenha(String(b.senha || ""), p ? p.senha_hash : auth.HASH_FALSO);
  if (!p || !ok) throw new ErroHttp(401, "Código ou senha incorretos.");
  auth.criarSessao(ctx.db, ctx.req, ctx.res, "parceira", p.id, ctx.seguro);
  return { codigo: p.codigo, nome: p.nome };
});

rota("POST", "/api/parceiras/sair", ctx => { auth.encerrarSessao(ctx.db, ctx.req, ctx.res, "parceira", ctx.seguro); return { ok: true }; });

// A parceira vê só o que precisa para acompanhar a comissão: NUNCA nome ou telefone de quem ela indicou.
rota("GET", "/api/parceiras/eu", ctx => {
  const p = ctx.parceira();
  if (!p) throw new ErroHttp(401, "Entre na área da parceira.");
  const itens = ctx.db.prepare(`
    SELECT 'Venda indicada' AS tipo, 'V' || printf('%04d', id) AS protocolo, produto, valor, comissao, comissao_paga, status, criado_em FROM solicitacoes WHERE parceira_codigo = ?
    UNION ALL
    SELECT 'Compra indicada', 'I' || printf('%04d', id), produto, valor, comissao, comissao_paga, status, criado_em FROM interesses WHERE parceira_codigo = ?
    ORDER BY criado_em DESC`).all(p.codigo, p.codigo)
    .map(x => ({ tipo: x.tipo, protocolo: x.protocolo, produto: x.produto, valor: x.valor, comissao: x.comissao, comissaoPaga: !!x.comissao_paga, status: x.status, criadoEm: iso(x.criado_em) }));
  const pendente = itens.filter(x => x.status === "vendido" && !x.comissaoPaga).reduce((s, x) => s + x.comissao, 0);
  const paga = itens.filter(x => x.comissaoPaga).reduce((s, x) => s + x.comissao, 0);
  return { parceira: { codigo: p.codigo, nome: p.nome }, itens, totais: { indicacoes: itens.length, pendente: Math.round(pendente * 100) / 100, paga: Math.round(paga * 100) / 100 } };
});

// =====================================================================
// ADMIN
// =====================================================================
rota("POST", "/api/admin/entrar", async ctx => {
  limitar("login-a:" + ctx.ip, 6, 10 * 60 * 1000);
  const b = await lerJson(ctx.req);
  const a = ctx.db.prepare("SELECT id, senha_hash FROM admins WHERE usuario = ? COLLATE NOCASE").get(String(b.usuario || "").trim());
  const ok = auth.conferirSenha(String(b.senha || ""), a ? a.senha_hash : auth.HASH_FALSO);
  if (!a || !ok) throw new ErroHttp(401, "Usuário ou senha incorretos.");
  auth.criarSessao(ctx.db, ctx.req, ctx.res, "admin", a.id, ctx.seguro);
  return { ok: true };
});
rota("POST", "/api/admin/sair", ctx => { auth.encerrarSessao(ctx.db, ctx.req, ctx.res, "admin", ctx.seguro); return { ok: true }; });
rota("GET", "/api/admin/eu", ctx => ({ admin: !!ctx.admin(), usuario: ctx.admin() ? ctx.admin().usuario : null }));
rota("GET", "/api/saude", () => ({ ok: true }));

// O admin precisa autorizar (ou recusar) cada pedido antes de ele andar.
function decidirAutorizacao(ctx, tipo, id, reg, b) {
  if (b.autorizacao === undefined) return null;
  if (!["autorizada", "recusada"].includes(b.autorizacao)) throw new ErroHttp(400, "Decisão inválida.");
  if (reg.autorizacao !== "pendente") throw new ErroHttp(409, "Este pedido já foi analisado.");
  const tabela = tipo === "V" ? "solicitacoes" : "interesses", ok = b.autorizacao === "autorizada";
  const status = ok ? reg.status : "cancelado";
  const nota = texto(b.nota, { max: 500 }) || (ok ? "Pedido autorizado" : "Pedido recusado");
  transacao(ctx.db, () => {
    ctx.db.prepare(`UPDATE ${tabela} SET autorizacao=?, status=?, comissao_paga=0, atualizado_em=datetime('now') WHERE id=?`).run(b.autorizacao, status, id);
    registrarHistorico(ctx.db, tipo, id, status, nota, "admin");
    if (tipo === "I") sincronizarProduto(ctx.db, reg.produto_id);
  });
  const novo = ctx.db.prepare(`SELECT * FROM ${tabela} WHERE id = ?`).get(id);
  return tipo === "V" ? { solicitacao: solicitacaoSaida(ctx.db, novo, { admin: true }) } : { interesse: interesseSaida(ctx.db, novo, { admin: true }) };
}
// Produto fica reservado enquanto há interesse autorizado em andamento e vendido quando concluído.
function sincronizarProduto(db, produtoId) {
  if (!produtoId) return;
  const p = db.prepare("SELECT status FROM produtos WHERE id = ?").get(produtoId);
  if (!p) return;
  const q = st => db.prepare(`SELECT 1 FROM interesses WHERE produto_id=? AND autorizacao='autorizada' AND status IN (${st})`).get(produtoId);
  const novo = q("'vendido'") || p.status === "vendido" ? "vendido" : q("'novo','negociando'") ? "reservado" : "disponivel";
  if (novo !== p.status) db.prepare("UPDATE produtos SET status=? WHERE id=?").run(novo, produtoId);
}
function exigirAdmin(ctx) { if (!ctx.admin()) throw new ErroHttp(401, "Acesso restrito."); }

rota("GET", "/api/admin/resumo", ctx => {
  exigirAdmin(ctx);
  const q = (sql, ...p) => ctx.db.prepare(sql).get(...p);
  const pagarV = q("SELECT COALESCE(SUM(comissao),0) AS t FROM solicitacoes WHERE parceira_codigo IS NOT NULL AND status='vendido' AND comissao_paga=0").t;
  const pagarI = q("SELECT COALESCE(SUM(comissao),0) AS t FROM interesses WHERE parceira_codigo IS NOT NULL AND status='vendido' AND comissao_paga=0").t;
  return {
    pedidosVenda: q("SELECT COUNT(*) AS n FROM solicitacoes").n,
    novosPedidos: q("SELECT COUNT(*) AS n FROM solicitacoes WHERE status='recebido'").n,
    interesses: q("SELECT COUNT(*) AS n FROM interesses").n,
    volumeVendido: q("SELECT COALESCE(SUM(valor),0) AS t FROM solicitacoes WHERE status='vendido'").t,
    comissoesAPagar: Math.round((pagarV + pagarI) * 100) / 100,
    aguardando: q("SELECT COUNT(*) AS n FROM solicitacoes WHERE autorizacao='pendente'").n + q("SELECT COUNT(*) AS n FROM interesses WHERE autorizacao='pendente'").n,
    parceiras: q("SELECT COUNT(*) AS n FROM parceiras").n,
    fotos: q("SELECT COUNT(*) AS n FROM fotos").n
  };
});

rota("GET", "/api/admin/solicitacoes", ctx => {
  exigirAdmin(ctx);
  const lista = ctx.db.prepare("SELECT * FROM solicitacoes ORDER BY id DESC").all();
  return { solicitacoes: lista.map(s => solicitacaoSaida(ctx.db, s, { admin: true })), maxFotos: 30 };
});

rota("PATCH", "/api/admin/solicitacoes/:id", async ctx => {
  exigirAdmin(ctx);
  const id = idDaUrl(ctx.params.id);
  const s = ctx.db.prepare("SELECT * FROM solicitacoes WHERE id = ?").get(id);
  if (!s) throw new ErroHttp(404, "Pedido não encontrado.");
  const b = await lerJson(ctx.req);
  const decisao = decidirAutorizacao(ctx, "V", id, s, b);
  if (decisao) return decisao;
  if (s.autorizacao !== "autorizada" && b.status !== undefined && b.status !== "cancelado") throw new ErroHttp(409, "Autorize o pedido antes de mudar o andamento.");
  const status = b.status === undefined ? s.status : escolher(b.status, STATUS_VENDA, null);
  if (!status) throw new ErroHttp(400, "Status inválido.");
  const nota = texto(b.nota, { max: 500 });
  const valor = b.valor === undefined ? s.valor : numero(b.valor, { nome: "valor" });
  const comissao = s.parceira_codigo ? calcComissao(ctx.cfg, valor) : 0;
  let paga = b.comissaoPaga === undefined ? s.comissao_paga : (b.comissaoPaga ? 1 : 0);
  if (status !== "vendido" || !s.parceira_codigo) paga = 0;
  transacao(ctx.db, () => {
    ctx.db.prepare("UPDATE solicitacoes SET status=?, valor=?, comissao=?, comissao_paga=?, atualizado_em=datetime('now') WHERE id=?").run(status, valor, comissao, paga, id);
    if (status !== s.status || nota) registrarHistorico(ctx.db, "V", id, status, nota, "admin");
  });
  return { solicitacao: solicitacaoSaida(ctx.db, ctx.db.prepare("SELECT * FROM solicitacoes WHERE id = ?").get(id), { admin: true }) };
});

// Transforma um pedido de venda (com as fotos) em oferta anunciada no site.
rota("POST", "/api/admin/solicitacoes/:id/anunciar", async ctx => {
  exigirAdmin(ctx);
  const id = idDaUrl(ctx.params.id);
  const s = ctx.db.prepare("SELECT * FROM solicitacoes WHERE id = ?").get(id);
  if (!s) throw new ErroHttp(404, "Pedido não encontrado.");
  if (s.autorizacao !== "autorizada") throw new ErroHttp(409, "Autorize o pedido antes de anunciar.");
  const b = await lerJson(ctx.req);
  const preco = numero(b.preco, { nome: "preço" });
  if (preco <= 0) throw new ErroHttp(400, "Informe o preço do anúncio.");
  const nome = texto(b.nome, { max: 120 }) || s.produto;
  const descricao = texto(b.descricao, { max: 1500 }) || s.descricao;
  const foto = b.fotoId ? ctx.db.prepare("SELECT * FROM fotos WHERE id = ? AND solicitacao_id = ?").get(idDaUrl(b.fotoId), id)
                        : ctx.db.prepare("SELECT * FROM fotos WHERE solicitacao_id = ? ORDER BY id LIMIT 1").get(id);
  if (!foto) throw new ErroHttp(400, "Adicione ao menos uma foto ao pedido antes de anunciar.");
  const origem = path.join(PASTA_UPLOADS, "solicitacoes", String(id), foto.arquivo);
  if (!fs.existsSync(origem)) throw new ErroHttp(400, "O arquivo da foto não foi encontrado.");
  const arquivo = `${aleatorio(16)}${path.extname(foto.arquivo)}`;
  fs.copyFileSync(origem, path.join(PASTA_UPLOADS, "produtos", arquivo));
  const { m } = ctx.db.prepare("SELECT COALESCE(MAX(ordem),0) AS m FROM produtos").get();
  const r = transacao(ctx.db, () => {
    const ins = ctx.db.prepare("INSERT INTO produtos (nome, categoria, preco, estado, emoji, foto, status, descricao, ordem) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(nome, s.categoria, preco, s.estado, EMOJI_CATEGORIA[s.categoria] || "📦", `/media/produtos/${arquivo}`, "disponivel", descricao, m + 1);
    ctx.db.prepare("UPDATE solicitacoes SET status='anunciado', atualizado_em=datetime('now') WHERE id=?").run(id);
    registrarHistorico(ctx.db, "V", id, "anunciado", "Produto anunciado no site", "admin");
    return Number(ins.lastInsertRowid);
  });
  return { produtoId: r };
});

rota("GET", "/api/admin/interesses", ctx => {
  exigirAdmin(ctx);
  return { interesses: ctx.db.prepare("SELECT * FROM interesses ORDER BY id DESC").all().map(i => interesseSaida(ctx.db, i, { admin: true })) };
});

rota("PATCH", "/api/admin/interesses/:id", async ctx => {
  exigirAdmin(ctx);
  const id = idDaUrl(ctx.params.id);
  const i = ctx.db.prepare("SELECT * FROM interesses WHERE id = ?").get(id);
  if (!i) throw new ErroHttp(404, "Interesse não encontrado.");
  const b = await lerJson(ctx.req);
  const decisao = decidirAutorizacao(ctx, "I", id, i, b);
  if (decisao) return decisao;
  if (i.autorizacao !== "autorizada" && b.status !== undefined && b.status !== "cancelado") throw new ErroHttp(409, "Autorize o pedido antes de mudar o andamento.");
  const status = b.status === undefined ? i.status : escolher(b.status, STATUS_INTERESSE, null);
  if (!status) throw new ErroHttp(400, "Status inválido.");
  const nota = texto(b.nota, { max: 500 });
  const valor = b.valor === undefined ? i.valor : numero(b.valor, { nome: "valor" });
  const comissao = i.parceira_codigo ? calcComissao(ctx.cfg, valor) : 0;
  let paga = b.comissaoPaga === undefined ? i.comissao_paga : (b.comissaoPaga ? 1 : 0);
  if (status !== "vendido" || !i.parceira_codigo) paga = 0;
  transacao(ctx.db, () => {
    ctx.db.prepare("UPDATE interesses SET status=?, valor=?, comissao=?, comissao_paga=?, atualizado_em=datetime('now') WHERE id=?").run(status, valor, comissao, paga, id);
    if (status !== i.status || nota) registrarHistorico(ctx.db, "I", id, status, nota, "admin");
    sincronizarProduto(ctx.db, i.produto_id);
  });
  return { interesse: interesseSaida(ctx.db, ctx.db.prepare("SELECT * FROM interesses WHERE id = ?").get(id), { admin: true }) };
});

rota("GET", "/api/admin/parceiras", ctx => {
  exigirAdmin(ctx);
  const lista = ctx.db.prepare("SELECT * FROM parceiras ORDER BY id DESC").all().map(p => {
    const a = ctx.db.prepare("SELECT COALESCE(SUM(comissao),0) AS t FROM solicitacoes WHERE parceira_codigo=? AND status='vendido' AND comissao_paga=0").get(p.codigo).t;
    const b = ctx.db.prepare("SELECT COALESCE(SUM(comissao),0) AS t FROM interesses WHERE parceira_codigo=? AND status='vendido' AND comissao_paga=0").get(p.codigo).t;
    return { codigo: p.codigo, nome: p.nome, whatsapp: p.whatsapp, cidade: p.cidade, pix: p.pix, aPagar: Math.round((a + b) * 100) / 100 };
  });
  return { parceiras: lista };
});

// ---------- Administradores (um admin pode cadastrar outros) ----------
rota("GET", "/api/admin/admins", ctx => {
  exigirAdmin(ctx);
  const eu = ctx.admin().id;
  return { admins: ctx.db.prepare("SELECT id, usuario, criado_por, criado_em FROM admins ORDER BY id").all()
    .map(a => ({ id: a.id, usuario: a.usuario, criadoPor: a.criado_por, criadoEm: iso(a.criado_em), voce: a.id === eu })) };
});
rota("POST", "/api/admin/admins", async ctx => {
  exigirAdmin(ctx);
  const b = await lerJson(ctx.req);
  const usuario = String(b.usuario || "").trim(), senha = String(b.senha || "");
  if (!/^[A-Za-z0-9._-]{3,30}$/.test(usuario)) throw new ErroHttp(400, "Usuário: de 3 a 30 letras, números, ponto, hífen ou _ (sem espaços).");
  if (senha.length < 8) throw new ErroHttp(400, "A senha precisa ter pelo menos 8 caracteres.");
  if (ctx.db.prepare("SELECT 1 FROM admins WHERE usuario = ? COLLATE NOCASE").get(usuario)) throw new ErroHttp(409, "Já existe um admin com esse usuário.");
  ctx.db.prepare("INSERT INTO admins (usuario, senha_hash, criado_por) VALUES (?,?,?)").run(usuario, auth.gerarHash(senha), ctx.admin().usuario);
  return { ok: true };
});
rota("DELETE", "/api/admin/admins/:id", ctx => {
  exigirAdmin(ctx);
  const id = idDaUrl(ctx.params.id);
  if (id === ctx.admin().id) throw new ErroHttp(400, "Você não pode remover a si mesmo.");
  if (!ctx.db.prepare("DELETE FROM admins WHERE id = ?").run(id).changes) throw new ErroHttp(404, "Admin não encontrado.");
  ctx.db.prepare("DELETE FROM sessoes WHERE tipo = 'admin' AND ref_id = ?").run(id);
  return { ok: true };
});
rota("POST", "/api/admin/senha", async ctx => {
  exigirAdmin(ctx);
  limitar("senha-a:" + ctx.ip, 6, 10 * 60 * 1000);
  const b = await lerJson(ctx.req), nova = String(b.nova || "");
  const a = ctx.db.prepare("SELECT senha_hash FROM admins WHERE id = ?").get(ctx.admin().id);
  if (!auth.conferirSenha(String(b.atual || ""), a.senha_hash)) throw new ErroHttp(403, "Senha atual incorreta.");
  if (nova.length < 8) throw new ErroHttp(400, "A nova senha precisa ter pelo menos 8 caracteres.");
  ctx.db.prepare("UPDATE admins SET senha_hash = ? WHERE id = ?").run(auth.gerarHash(nova), ctx.admin().id);
  return { ok: true };
});

// ---------- Produtos (ofertas anunciadas) ----------
rota("GET", "/api/admin/produtos", ctx => {
  exigirAdmin(ctx);
  return { produtos: ctx.db.prepare("SELECT * FROM produtos ORDER BY ordem, id").all().map(produtoSaida) };
});

function camposProduto(b, atual = {}) {
  return {
    nome: b.nome === undefined ? atual.nome : texto(b.nome, { max: 120, obrigatorio: true, nome: "nome" }),
    categoria: b.categoria === undefined ? atual.categoria : escolher(b.categoria, CATEGORIAS, "Outros"),
    preco: b.preco === undefined ? atual.preco : numero(b.preco, { nome: "preço" }),
    estado: b.estado === undefined ? atual.estado : escolher(b.estado, ESTADOS, "Usado"),
    emoji: b.emoji === undefined ? atual.emoji : (texto(b.emoji, { max: 8 }) || "📦"),
    status: b.status === undefined ? atual.status : escolher(b.status, STATUS_PRODUTO, null),
    descricao: b.descricao === undefined ? atual.descricao : texto(b.descricao, { max: 1500 })
  };
}

rota("POST", "/api/admin/produtos", async ctx => {
  exigirAdmin(ctx);
  const b = await lerJson(ctx.req);
  const c = camposProduto(b, { nome: "", categoria: "Outros", preco: 0, estado: "Usado", emoji: "📦", status: "disponivel", descricao: "" });
  if (!c.nome) throw new ErroHttp(400, "Informe o nome do produto.");
  if (!c.status) throw new ErroHttp(400, "Status inválido.");
  const { m } = ctx.db.prepare("SELECT COALESCE(MAX(ordem),0) AS m FROM produtos").get();
  const r = ctx.db.prepare("INSERT INTO produtos (nome, categoria, preco, estado, emoji, foto, status, descricao, ordem) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(c.nome, c.categoria, c.preco, c.estado, c.emoji, "", c.status, c.descricao, m + 1);
  return { produto: produtoSaida(ctx.db.prepare("SELECT * FROM produtos WHERE id = ?").get(Number(r.lastInsertRowid))) };
});

rota("PATCH", "/api/admin/produtos/:id", async ctx => {
  exigirAdmin(ctx);
  const id = idDaUrl(ctx.params.id);
  const p = ctx.db.prepare("SELECT * FROM produtos WHERE id = ?").get(id);
  if (!p) throw new ErroHttp(404, "Produto não encontrado.");
  const c = camposProduto(await lerJson(ctx.req), p);
  if (!c.status) throw new ErroHttp(400, "Status inválido.");
  ctx.db.prepare("UPDATE produtos SET nome=?, categoria=?, preco=?, estado=?, emoji=?, status=?, descricao=? WHERE id=?").run(c.nome, c.categoria, c.preco, c.estado, c.emoji, c.status, c.descricao, id);
  return { produto: produtoSaida(ctx.db.prepare("SELECT * FROM produtos WHERE id = ?").get(id)) };
});

rota("DELETE", "/api/admin/produtos/:id", ctx => {
  exigirAdmin(ctx);
  const id = idDaUrl(ctx.params.id);
  const p = ctx.db.prepare("SELECT * FROM produtos WHERE id = ?").get(id);
  if (!p) throw new ErroHttp(404, "Produto não encontrado.");
  ctx.db.prepare("DELETE FROM produtos WHERE id = ?").run(id);
  apagarFotoDeProduto(p.foto);
  apagarFotoDeProduto(p.foto_real);
  return { ok: true };
});

function apagarFotoDeProduto(foto) {
  const m = /^\/media\/produtos\/([a-f0-9]{32}\.(?:jpg|png|webp))$/.exec(foto || "");
  if (m) removerArquivo(path.join(PASTA_UPLOADS, "produtos", m[1]));
}

rota("POST", "/api/admin/produtos/:id/foto", async ctx => {
  exigirAdmin(ctx);
  const id = idDaUrl(ctx.params.id);
  const p = ctx.db.prepare("SELECT * FROM produtos WHERE id = ?").get(id);
  if (!p) throw new ErroHttp(404, "Produto não encontrado.");
  const img = await lerImagem(ctx.req);
  const arquivo = `${aleatorio(16)}.${img.ext}`;
  fs.writeFileSync(path.join(PASTA_UPLOADS, "produtos", arquivo), img.buf);
  ctx.db.prepare("UPDATE produtos SET foto = ? WHERE id = ?").run(`/media/produtos/${arquivo}`, id);
  apagarFotoDeProduto(p.foto);
  return { foto: `/media/produtos/${arquivo}` };
});

rota("POST", "/api/admin/produtos/:id/foto-real", async ctx => {
  exigirAdmin(ctx);
  const id = idDaUrl(ctx.params.id);
  const p = ctx.db.prepare("SELECT * FROM produtos WHERE id = ?").get(id);
  if (!p) throw new ErroHttp(404, "Produto não encontrado.");
  const img = await lerImagem(ctx.req);
  const arquivo = `${aleatorio(16)}.${img.ext}`;
  fs.writeFileSync(path.join(PASTA_UPLOADS, "produtos", arquivo), img.buf);
  ctx.db.prepare("UPDATE produtos SET foto_real = ? WHERE id = ?").run(`/media/produtos/${arquivo}`, id);
  apagarFotoDeProduto(p.foto_real);
  return { fotoReal: `/media/produtos/${arquivo}` };
});

module.exports = { rotas };

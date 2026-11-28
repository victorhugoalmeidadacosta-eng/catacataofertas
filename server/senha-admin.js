// Troca a senha de um admin:  npm run senha-admin
// (ou: node server/senha-admin.js usuario "NovaSenhaAqui")
const readline = require("node:readline");
const { abrir } = require("./db");
const auth = require("./auth");

function perguntar(texto) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(texto, r => { rl.close(); resolve(r); }));
}

(async () => {
  const db = abrir();
  const usuario = (process.argv[2] || await perguntar("Usuário do admin (Enter = victor): ") || "victor").trim();
  const senha = process.argv[3] || await perguntar("Nova senha (mínimo 8 caracteres): ");
  if (!senha || senha.length < 8) { console.error("Senha muito curta. Use pelo menos 8 caracteres."); process.exit(1); }
  const a = db.prepare("SELECT id FROM admins WHERE usuario = ? COLLATE NOCASE").get(usuario);
  if (!a) { console.error(`Admin "${usuario}" não encontrado.`); process.exit(1); }
  db.prepare("UPDATE admins SET senha_hash = ? WHERE id = ?").run(auth.gerarHash(senha), a.id);
  db.prepare("DELETE FROM sessoes WHERE tipo = 'admin' AND ref_id = ?").run(a.id);
  console.log("Senha atualizada. Esse admin foi desconectado.");
  db.close();
})();

// Ponto de entrada: restaura banco e fotos do armazenamento externo (se configurado) e só então sobe o servidor.
require("./persistencia").restaurar().then(() => require("./index.js")).catch(e => { console.error("Não foi possível restaurar os dados:", e.message); process.exit(1); });

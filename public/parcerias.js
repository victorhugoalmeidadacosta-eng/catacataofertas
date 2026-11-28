// ===== Página de parcerias: números vindos da configuração do servidor =====
iniciarComum();
const pct = CONFIG.comissaoPercentual;
const exemplo = 1000;
document.getElementById("nComissao").textContent = pct + "%";
document.getElementById("nDias").textContent = CONFIG.diasValidadeIndicacao;
document.querySelectorAll(".txtComissao").forEach(e => { e.textContent = pct + "%"; });
document.querySelectorAll(".txtDias").forEach(e => { e.textContent = CONFIG.diasValidadeIndicacao; });
document.getElementById("exTotal").textContent = brl(exemplo);
document.getElementById("exComissao").textContent = brl(Math.round(exemplo * pct) / 100);

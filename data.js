// ====== Textos e listas do site (edite à vontade) ======
// Os preços/produtos ficam no servidor (banco de dados) e são gerenciados no painel admin.

// Etapas de acompanhamento de um pedido de venda
const STATUS_VENDA = ["recebido", "fotografando", "anunciado", "negociando", "vendido", "cancelado"];
const STATUS_INTERESSE = ["novo", "negociando", "vendido", "cancelado"];
const STATUS_PRODUTO = ["disponivel", "reservado", "vendido"];

const CATEGORIAS_VENDA = ["Eletrodomésticos", "Casa e móveis", "Lazer e viagem", "Eletrônicos e games", "Veículos", "Instrumentos musicais", "Roupas e acessórios", "Ferramentas", "Outros"];
const ESTADOS_PRODUTO = ["Novo", "Seminovo", "Usado"];

// ====== SLIDES DO CARROSSEL ======
// tipo "imagem": usa uma imagem (coloque o arquivo em images/)
// tipo "texto": slide colorido com título, texto e botão
const SLIDES = [
  { tipo: "imagem", img: "images/banner.png", alt: "Cata Ofertas", titulo: "Quer vender, mas não tem tempo?", texto: "A Cata Ofertas cuida de tudo: fotografa, anuncia, divulga e negocia por você.", botao: "Quero vender", link: "vender.html" },
  { tipo: "texto", fundo: "linear-gradient(135deg,#04210f,#128a47)", titulo: "Do produto parado à venda feita", texto: "Fotografia do produto, anúncio atrativo, divulgação e negociação com os compradores.", botao: "Ver como funciona", link: "#como" },
  { tipo: "texto", fundo: "linear-gradient(135deg,#3a0808,#ff3131)", titulo: "Procurando uma boa oferta?", texto: "Veja os produtos que estamos anunciando e fale direto com a gente.", botao: "Ver produtos", link: "#catalogo" },
  { tipo: "texto", fundo: "linear-gradient(135deg,#111,#2a2a30)", titulo: "Indique e ganhe comissão", texto: "Seja parceira: indique quem quer vender ou comprar e ganhe em cada venda concluída.", botao: "Conhecer parcerias", link: "parcerias.html" }
];

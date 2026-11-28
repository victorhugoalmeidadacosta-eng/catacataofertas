# Cata Ofertas — site + back-end

Site de vendas por encomenda: o cliente cadastra o produto **com fotos**; a equipe (admin) autoriza cada pedido, acompanha o andamento, conversa com o cliente, anuncia no site e controla as comissões das parceiras.

## Rodar no computador
1. Instale o **Node.js 22.13 ou mais novo** (https://nodejs.org).
2. Na pasta do projeto: `npm start` (no Windows, também dá para clicar em `iniciar.bat`).
3. Abra http://localhost:3000 (site) e http://localhost:3000/admin.html (painel).

O Live Server não serve: o site precisa do servidor Node (banco, login e fotos).

## Administradores
- Primeiro acesso: usuário **victor**, senha **admin123** (ou a senha definida em `ADMIN_SENHA`). **Troque antes de divulgar.**
- Painel → aba **Administradores**: adicionar novos admins (usuário + senha de 8+ caracteres), remover admins e **trocar a própria senha**. Um admin não consegue remover a si mesmo.
- Esqueceu a senha? `npm run senha-admin` (ou `node server/senha-admin.js usuario "NovaSenha"`), rodando no servidor.

## Como funciona
- **Cliente:** cria conta → *Quero vender* (dados + até 8 fotos) ou *Tenho interesse* num produto → acompanha tudo em *Minha conta* e lê as mensagens da equipe.
- **Autorização:** todo pedido chega como **⏳ aguardando autorização** (contador no painel e no título da aba). Enquanto pendente, o andamento fica travado, não dá para anunciar e a comissão não conta. **Autorizar** libera o pedido; **Recusar** cancela. Interesse autorizado deixa o produto *reservado*; ao marcar *vendido*, o produto sai como vendido; recusado ou cancelado, volta a ficar disponível.
- **Admin:** vê pedidos e fotos, muda o andamento, escreve ao cliente, chama no WhatsApp, anuncia produtos, edita valores e marca comissões pagas.
- **Parceira:** cadastro com senha, link de indicação e painel de comissões (não vê dados dos clientes).

## Publicar no Render GRÁTIS (passo a passo)
O plano gratuito do Render **apaga os arquivos a cada reinício** e não tem disco. Por isso o site guarda o banco e as fotos num **bucket gratuito** (armazenamento externo) e restaura tudo sozinho ao ligar.

**1) Crie o bucket (Backblaze B2, grátis, 10 GB)**
1. Crie uma conta em backblaze.com → **B2 Cloud Storage → Buckets → Create a Bucket**. Nome único (ex.: `cata-ofertas-dados`), deixe **Private**.
2. Na lista de buckets, anote o **Endpoint** (ex.: `s3.us-west-004.backblazeb2.com`). A **região** é o pedaço do meio (`us-west-004`).
3. **Application Keys → Add a New Application Key** (restrinja ao bucket). Copie o **keyID** e a **applicationKey** (ela só aparece uma vez).

**2) Suba o código no GitHub** (conteúdo da pasta na raiz: `package.json`, `server/`, `public/` na primeira tela).

**3) No Render: New + → Web Service** → escolha o repositório e preencha:
- Language: **Node** · Branch: `main` · Root Directory: *(vazio)*
- Build Command: `npm install` · Start Command: `npm start`
- Instance Type: **Free**
- Advanced → Health Check Path: `/api/saude`
- Variáveis de ambiente:

| Key | Value |
|---|---|
| `NODE_VERSION` | `22` |
| `COOKIE_SEGURO` | `1` |
| `TRUST_PROXY` | `1` |
| `ADMIN_SENHA` | senha inicial do admin `victor` (8+ caracteres) |
| `WHATSAPP` | 55 + DDD + número, só números |
| `S3_ENDPOINT` | `https://s3.us-west-004.backblazeb2.com` (o seu endpoint, com https://) |
| `S3_BUCKET` | nome do bucket |
| `S3_KEY_ID` | o keyID |
| `S3_SECRET` | a applicationKey |
| `S3_REGION` | `us-west-004` (a sua região) |

4. **Create Web Service**, espere ficar **Live** e abra `/admin.html`. No log deve aparecer "Armazenamento externo: N arquivo(s) restaurado(s)".

**Como funciona no gratuito:** o site "dorme" após ~15 min sem visitas e leva cerca de 1 minuto para acordar no primeiro acesso. Para evitar isso, crie um monitor gratuito no UptimeRobot (HTTP, a cada 5 min) apontando para `https://SEU-SITE.onrender.com/api/saude`. Os dados são enviados ao bucket a cada ~15 segundos e ao desligar; se o bucket estiver fora do ar na partida, o site **não sobe** (para nunca sobrescrever o backup com um banco vazio). Quanto mais fotos, mais demora o primeiro carregamento. Cloudflare R2 (exige cartão) e outros compatíveis com S3 também servem.

**Atualizar:** troque os arquivos no GitHub; o Render publica sozinho e os dados voltam do bucket.

## Configuração
`config.json`: `nomeLoja`, `whatsapp`, `comissaoPercentual`, `diasValidadeIndicacao`, `maxFotosPorPedido`.
Variáveis de ambiente: `PORT`, `HOST`, `DATA_DIR`, `S3_ENDPOINT`/`S3_BUCKET`/`S3_KEY_ID`/`S3_SECRET`/`S3_REGION`, `ADMIN_SENHA`, `ADMIN_USUARIO`, `WHATSAPP`, `COOKIE_SEGURO=1`, `TRUST_PROXY=1`.

## Estrutura
`server/` back-end (Node, sem dependências; SQLite embutido) · `public/` páginas do site · `data/` banco e fotos (local).

## Segurança
Senhas com scrypt, sessões em cookie HttpOnly, fotos de pedidos visíveis só ao dono e ao admin, verificação do tipo real da imagem, limite de tentativas de login e proteção contra requisições de outros sites.

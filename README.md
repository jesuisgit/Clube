# Clube de Leitura: do virtual ao presencial

Sistema web de clubes de leitura. Cada clube lê um livro por etapas (checkpoints). Online, os leitores conversam em um fórum separado por checkpoint, sem spoilers. No fim de cada etapa há um **encontro presencial na biblioteca do IFSP, Campus São Paulo** (Rua Pedro Vicente, 625, Canindé), com confirmação de presença, mapa e botão para adicionar à agenda.

**Link público:** _(colar aqui a URL do Render)_
**Integrantes:** _(nomes do grupo)_

## Relação com a temática

O virtual prepara o presencial e o presencial alimenta o virtual. A conversa por trecho faz cada leitor chegar ao encontro com ideias. O encontro tem data, local, lista de quem vai e um resumo registrado depois, que volta para a plataforma e motiva a próxima leitura.

## Funcionalidades

- **Clubes:** nome, livro, autor, gênero, descrição e capa. Sem imagem, o clube recebe uma capa de cor sólida com o título do livro. Busca e filtro por gênero. Participar e sair do clube, com lista de membros.
- **Fórum por checkpoint:** comentários, respostas, curtidas, edição e exclusão do próprio comentário, ordenação (mais antigos, mais recentes, mais curtidos) e cartão do autor com foto, número de posts e data de entrada.
- **Ponte presencial:** card do encontro, confirmar presença (vou, talvez, não posso), mapa do local, arquivo `.ics` para a agenda e resumo do encontro escrito pelo admin.
- **Perfil:** foto, bio, clubes e últimos comentários.
- **Painel admin:** criar, editar e excluir clubes, criar checkpoints, mudar o papel de usuários e moderar comentários.
- **Página inicial:** números do site, próximos encontros, clubes, atividade recente, como funciona e como chegar.

## Tecnologias

- Front-end: HTML5, CSS3 e EJS (renderização no servidor)
- Back-end: Node.js, Express, `express-session` com `better-sqlite3-session-store` (sessões no banco), `bcryptjs` e `multer` (upload de imagens)
- Banco de dados: SQLite (`better-sqlite3`), em um único arquivo (`database.db`). As imagens de capa e de perfil ficam em colunas `BLOB`, então persistem junto com os dados.

## Perfis e permissões

| Ação | Visitante | `user` | `admin` |
|---|---|---|---|
| Ver clubes, checkpoints, encontros e perfis | sim | sim | sim |
| Comentar, responder, curtir, confirmar presença, participar do clube | não | sim | sim |
| Editar o próprio perfil e foto | não | sim | sim |
| Criar, editar e excluir clubes e checkpoints | não | não | sim |
| Registrar resumo do encontro, moderar comentários, gerenciar usuários | não | não | sim |

## Como rodar localmente

```bash
npm install
npm start
```

Não precisa instalar banco de dados: o arquivo `database.db` é criado sozinho na raiz do projeto.

Acesse http://localhost:3000. Na primeira execução o sistema cria as tabelas, uma conta de administrador, 4 leitores de exemplo e 5 clubes com checkpoints, comentários e presenças.

- Admin padrão: `admin@clube.com` / `admin123`
- Contas criadas em `/register` entram como `user`.

Variáveis de ambiente: `DB_PATH` (padrão: `database.db` na raiz do projeto), `SESSION_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` e `PORT`.

## Deploy no Render

1. Envie o projeto para o GitHub.
2. Crie um **Web Service** a partir do repositório. Build Command: `npm install`. Start Command: `npm start`.
3. Em *Environment*, defina `SESSION_SECRET` (texto longo e aleatório), `ADMIN_EMAIL` e `ADMIN_PASSWORD`.
4. Abra a URL pública, entre como admin e confira o fluxo.

**Atenção:** o disco do plano gratuito do Render é temporário. O arquivo SQLite é recriado (com os dados de exemplo) a cada novo deploy ou reinício, e o que foi cadastrado se perde. Para manter os dados, use um plano pago com **Disk** e aponte `DB_PATH` para ele (por exemplo, disco montado em `/data` e `DB_PATH=/data/database.db`). O web service gratuito também dorme após 15 minutos sem acesso; abra o site alguns minutos antes de apresentar.

## Estrutura

```text
clube-leitura/
├── config.js              # endereço padrão do encontro, gêneros e cores
├── db.js                  # conexão SQLite e criação das tabelas
├── seed.js                # admin e dados de exemplo (5 clubes)
├── server.js              # rotas, sessão, upload e permissões
├── middlewares/authMiddleware.js
├── views/                 # EJS: index, club, checkpoint, perfil, admin, login, register, erro e partials
├── public/style.css
└── README.md
```

const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { run, get } = require('./db');
const { DEFAULT_LOCATION, brDate } = require('./config');

const READERS = [
  ['Helena Prado', 'helena@example.com', 'Fã de clássicos e de café sem açúcar. Leio no metrô, a caminho do trabalho.'],
  ['Rafael Moura', 'rafael@example.com', 'Estudante do IFSP. Ficção científica e fantasia são o meu território.'],
  ['Marina Tavares', 'marina@example.com', 'Professora de português. Sempre com um lápis na mão para grifar.'],
  ['Joaquim Lima', 'joaquim@example.com', 'Leitor lento, mas curioso. Adoro um bom mistério.']
];

// cps: [trecho, dias a partir de hoje (null = a definir), horário, resumo do encontro]
// talk: [autor, texto, [[autor, resposta]], [quem curtiu]]
const CLUBS = [
  { name: 'Café com Capitu', title: 'Dom Casmurro', author: 'Machado de Assis', genre: 'Clássicos', color: '#7a3e3e',
    desc: 'Bento Santiago, o Bentinho, revisita a própria vida e o amor por Capitu até a dúvida que domina a narrativa: ela o traiu ou não? Um clássico para discutir com calma e muito café.',
    cps: [['Capítulos 1 a 50', -7, '15:00', 'Nos reunimos na biblioteca e a conversa girou em torno da primeira metade do livro: a infância do narrador, a promessa da mãe e o primeiro contato com Capitu. Tomamos café, comparamos edições e combinamos de ler até o capítulo 100 para o próximo encontro.'],
          ['Capítulos 51 a 100', 7, '15:00'], ['Capítulos 101 a 148', 21, '15:00']],
    talk: [[0, 'O narrador avisa logo no começo que vai contar a história do jeito dele. Já deu para desconfiar de tudo o que ele diz?', [[2, 'Desconfio desde o início. Ele se descreve de um jeito muito conveniente.']], [1, 2]],
           [1, 'Os capítulos curtos ajudam muito. Dá para ler um no intervalo da aula.', [], [0]]] },
  { name: 'Brigada dos Livros Proibidos', title: 'Fahrenheit 451', author: 'Ray Bradbury', genre: 'Distopia', color: '#b5773a',
    desc: 'Em um futuro em que os livros são proibidos e bombeiros ateiam fogo neles, Guy Montag começa a questionar o próprio ofício e a sociedade ao seu redor.',
    cps: [['Parte 1', 5, '18:30'], ['Parte 2', 19, '18:30'], ['Parte 3', 33, '18:30']],
    talk: [[1, 'A primeira cena me incomodou: o fogo é tratado como rotina. Como vocês entenderam a relação do Montag com o trabalho?', [[3, 'Para mim ele já parece cansado do ofício, só ainda não sabe dizer isso.']], [0, 2]],
           [2, 'A conversa com a vizinha parece a faísca de tudo. Uma cena simples que muda o ritmo dele.', [], [1]]] },
  { name: 'Toca do Hobbit', title: 'O Hobbit', author: 'J. R. R. Tolkien', genre: 'Fantasia', color: '#3f5e4a',
    desc: 'Bilbo Bolseiro, um hobbit tranquilo, é convidado a acompanhar treze anões e o mago Gandalf em uma jornada para recuperar um tesouro guardado por um dragão.',
    cps: [['Capítulos 1 a 6', 9, '15:00'], ['Capítulos 7 a 12', 23, '15:00'], ['Capítulos 13 a 19', 37, '15:00']],
    talk: [[3, 'A chegada dos anões na casa do Bilbo é uma das cenas mais divertidas que já li. Alguém mais ficou com fome?', [[0, 'Fiquei com vontade de levar chá e bolinhos para o próximo encontro.']], [1, 2]],
           [1, 'O que acharam do Gandalf? Ele parece saber mais do que conta.', [], [3]]] },
  { name: 'Detetives do Expresso', title: 'Assassinato no Expresso do Oriente', author: 'Agatha Christie', genre: 'Mistério', color: '#2f4a5c',
    desc: 'Preso pela neve em um trem de luxo, o detetive Hercule Poirot investiga um assassinato em que todos os passageiros parecem ter algo a esconder.',
    cps: [['Parte 1', 12, '14:00'], ['Parte 2', 26, '14:00'], ['Parte 3', 40, '14:00']],
    talk: [[2, 'Já anotei os passageiros em um caderno para não me perder. Alguém está fazendo o mesmo?', [[3, 'Estou! Já tenho um suspeito favorito, mas não vou contar para não influenciar ninguém.']], [0, 1]],
           [0, 'O clima do trem preso na neve é ótimo. Tudo acontece em um espaço só e isso aumenta a tensão.', [], [2]]] },
  { name: 'Diários do Canindé', title: 'Quarto de Despejo', author: 'Carolina Maria de Jesus', genre: 'Literatura brasileira', color: '#6b4c7a',
    desc: 'Diário de Carolina Maria de Jesus, catadora de papel e moradora da favela do Canindé, em São Paulo, que registra a fome, o trabalho e a escrita como forma de resistência.',
    cps: [['Primeira metade do diário', 3, '16:00'], ['Segunda metade do diário', 17, '16:00'], ['Conversa final', null, null]],
    talk: [[0, 'A escrita da Carolina é direta e muito viva. Me marcou como ela descreve o dia a dia com tanta precisão.', [[2, 'E o fato de escrever depois de um dia inteiro de trabalho. Muda a dimensão do diário.']], [1, 3]],
           [3, 'Curioso pensar que a história se passa no Canindé, o mesmo bairro onde a gente vai se encontrar.', [], [0, 2]]] }
];

async function seed() {
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@clube.com').toLowerCase();
  if (!(await get('SELECT id FROM users WHERE email = $1', [adminEmail]))) {
    await run(`INSERT INTO users (name, email, password, role, bio) VALUES ($1, $2, $3, 'admin', $4)`,
      ['Administração', adminEmail, await bcrypt.hash(process.env.ADMIN_PASSWORD || 'admin123', 10),
       'Cuido dos clubes e dos encontros na biblioteca do IFSP.']);
  }
  if (await get('SELECT id FROM clubs LIMIT 1')) return;

  // Leitores de exemplo (senha aleatória: não dá para entrar com essas contas)
  const locked = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10);
  const ids = [];
  for (const [name, email, bio] of READERS) {
    const u = await get(`INSERT INTO users (name, email, password, bio) VALUES ($1, $2, $3, $4)
      ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [name, email, locked, bio]);
    ids.push(u.id);
  }

  for (const [ci, c] of CLUBS.entries()) {
    const club = await get(`INSERT INTO clubs (name, book_title, book_author, genre, description, cover_color)
      VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [c.name, c.title, c.author, c.genre, c.desc, c.color]);
    for (const [ki, [label, days, time, recap]] of c.cps.entries()) {
      const date = days === null ? null : `${brDate(days)}T${time}`;
      const cp = await get(`INSERT INTO checkpoints (club_id, chapter_label, meeting_date, location, recap)
        VALUES ($1, $2, $3, $4, $5) RETURNING id`, [club.id, label, date, DEFAULT_LOCATION, recap || null]);
      if (ki !== 0) continue;

      for (const [ui, uid] of ids.entries()) {
        await run('INSERT INTO rsvps (checkpoint_id, user_id, status) VALUES ($1, $2, $3)',
          [cp.id, uid, (ui + ci) % 4 === 3 ? 'maybe' : 'going']);
      }
      let hours = 30;
      for (const [author, text, replies, likers] of c.talk) {
        const m = await get(`INSERT INTO comments (checkpoint_id, user_id, content, created_at)
          VALUES ($1, $2, $3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || $4 || ' hours')) RETURNING id`, [cp.id, ids[author], text, hours -= 4]);
        for (const [rAuthor, rText] of replies) {
          await run(`INSERT INTO comments (checkpoint_id, user_id, parent_id, content, created_at)
            VALUES ($1, $2, $3, $4, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || $5 || ' hours'))`, [cp.id, ids[rAuthor], m.id, rText, hours -= 2]);
        }
        for (const l of likers) await run('INSERT INTO likes (comment_id, user_id) VALUES ($1, $2)', [m.id, ids[l]]);
      }
    }
  }
  // Quem comentou ou confirmou presença é membro do clube
  await run(`INSERT OR IGNORE INTO members (club_id, user_id)
    SELECT k.club_id, m.user_id FROM comments m JOIN checkpoints k ON k.id = m.checkpoint_id
    UNION SELECT k.club_id, r.user_id FROM rsvps r JOIN checkpoints k ON k.id = r.checkpoint_id`);
}

module.exports = { seed };

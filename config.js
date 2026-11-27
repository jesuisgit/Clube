module.exports = {
  DEFAULT_LOCATION: 'Biblioteca do IFSP, Campus São Paulo, Rua Pedro Vicente, 625, Canindé, São Paulo, SP',
  GENRES: ['Clássicos', 'Distopia', 'Fantasia', 'Mistério', 'Literatura brasileira', 'Romance', 'Ficção científica', 'Poesia'],
  COVER_COLORS: ['#7a3e3e', '#3f5e4a', '#b5773a', '#2f4a5c', '#6b4c7a', '#8a6d3b'],
  // Data (AAAA-MM-DD) e hora atuais em Brasília, independentemente do fuso do servidor
  brDate: (offsetDays = 0) =>
    new Date(Date.now() + offsetDays * 864e5).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }),
  nowBR: () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).slice(0, 16).replace(' ', 'T')
};

function requireLogin(req, res, next) {
  if (req.session && req.session.userId) {
    return next();
  }
  req.session.returnTo = req.method === 'GET' ? req.originalUrl : null;
  return res.redirect('/login');
}

function requireAdmin(req, res, next) {
  if (req.session && req.session.userRole === 'admin') {
    return next();
  }
  return res.status(403).send('Acesso permitido apenas para administradores.');
}

module.exports = { requireLogin, requireAdmin };

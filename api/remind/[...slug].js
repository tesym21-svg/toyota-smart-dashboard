const remindApp = require('../../remind/remindApp');

module.exports = (req, res) => {
  // Rewrite /api/remind/<rest> -> /api/<rest> for the mounted Express sub-app
  if (req.url && req.url.startsWith('/api/remind')) {
    req.url = req.url.replace(/^\/api\/remind/, '/api');
  }
  return remindApp(req, res);
};

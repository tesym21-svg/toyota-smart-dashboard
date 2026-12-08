const accucareApp = require('../../accucare/accucareApp');

module.exports = (req, res) => {
  if (req.url && req.url.startsWith('/api/accucare')) {
    req.url = req.url.replace(/^\/api\/accucare/, '/api');
  }
  return accucareApp(req, res);
};

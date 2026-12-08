const handleRequest = require('../server.js');

module.exports = (req, res) => {
  const qs = req.url && req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  req.url = '/api/part-predictive' + qs;
  return handleRequest(req, res);
};

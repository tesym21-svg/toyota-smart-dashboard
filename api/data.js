const handleRequest = require('../server.js');

module.exports = (req, res) => {
  const rawUrl = req.url || '';
  const qIdx = rawUrl.indexOf('?');
  const qs = qIdx >= 0 ? rawUrl.slice(qIdx) : '';
  req.url = '/api/data' + qs;
  return handleRequest(req, res);
};

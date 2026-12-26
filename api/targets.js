const handleRequest = require('../server.js');

module.exports = (req, res) => {
  const rawUrl = req.url || '';
  const qIdx = rawUrl.indexOf('?');
  const qs = qIdx >= 0 ? rawUrl.slice(qIdx) : '';
  req.url = '/api/targets' + qs;
  return handleRequest(req, res);
};

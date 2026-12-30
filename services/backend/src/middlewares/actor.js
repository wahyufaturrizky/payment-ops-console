/** Who is acting. In a real bank this comes from SSO / the access token, never a header. */
module.exports = (req, res, next) => {
  const v = String(req.get('X-User') || 'ops.demo').toLowerCase();
  req.actor = /^[a-z0-9._-]{2,40}$/.test(v) ? v : 'ops.demo';
  next();
};

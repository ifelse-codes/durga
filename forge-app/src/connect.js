/** Tells the front door where this site's writes go, and keeps the secret it answers with. */
async function connect({ invokeRemote, kvs, webTrigger }) {
  const url = await webTrigger.getUrl('writes');
  const r = await invokeRemote('front-door', { path: '/forge/connect', method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }) });
  if (!r.ok) throw new Error(`The front door refused the connection (${r.status}).`);
  const { secret, ready } = await r.json();
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('The front door sent no secret.');
  await kvs.setSecret('front-door', secret);
  return { ready: ready === true };
}
module.exports = { connect };

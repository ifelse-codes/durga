// The part of Durga that lives in Atlassian. It connects itself to the front door, and does the few writes the front door signs.
const { invokeRemote, webTrigger } = require('@forge/api');
const { kvs } = require('@forge/kvs');
const { handle } = require('./writes');
const { connect } = require('./connect');
const atlassian = require('./atlassian');

const link = () => connect({ invokeRemote, kvs, webTrigger });
/** After an install or upgrade, and every hour. No person is involved, and the front door refuses people here. */
exports.connect = async () => { const r = await link(); console.log('Connected to the front door.', r.ready ? 'Ready.' : 'Setting up.'); };
exports.writes = async (request) => handle(request, { secret: () => kvs.getSecret('front-door'), kvs, atlassian, now: () => Date.now() });
exports.link = link;

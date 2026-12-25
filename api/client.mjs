import {origin,configured} from '../lib/config.mjs';
import {metadata} from '../lib/oauth.mjs';
export default function client(req,res) {
  res.setHeader('Cache-Control','no-store');
  if (!configured() || !['HEAD','GET'].includes(req.method) || req.headers.host!==new URL(origin()).host) {
    res.statusCode=404;
    return res.end();
  }
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.end(req.method==='HEAD'?undefined:JSON.stringify(metadata()));
}

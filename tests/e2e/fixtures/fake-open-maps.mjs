// Test-only stand-in for the open map services the address check calls
// (Nominatim search, Overpass building footprints, Panoramax street-level).
// E2E points the local server at this through NOMINATIM_URL, OVERPASS_URL and
// PANORAMAX_URL so CI never depends on a public website. The app's live
// address check is unchanged. Synthetic answers only; loopback only.
import http from 'node:http';

const port = Number(process.env.FAKE_MAPS_PORT || 3199);
const json = (res, body) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };

http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  if (req.method === 'GET' && url.pathname === '/') return json(res, { ok: true, stand_in: true });
  if (req.method === 'GET' && url.pathname === '/search') {
    const q = url.searchParams.get('q') || '';
    if (/nowhere|no such place/i.test(q)) return json(res, []);
    return json(res, [{ lat: '-26.204100', lon: '28.047300', display_name: `${q} (test stand-in)`, importance: 0.6 }]);
  }
  if (req.method === 'POST' && url.pathname === '/api/interpreter') {
    req.resume();
    return req.on('end', () => json(res, { elements: [{ type: 'way', id: 1, tags: { building: 'yes' } }] }));
  }
  if (req.method === 'GET' && url.pathname === '/api/search') return json(res, { type: 'FeatureCollection', features: [] });
  res.writeHead(404); res.end();
}).listen(port, '127.0.0.1', () => console.log(`fake open maps on 127.0.0.1:${port}`));

/* Banco de dados geral do Estúdio de Stories na Cloudflare (Pages Functions).
   Mesmo funcionamento e mesmas rotas da versão do Netlify (netlify/functions/equipe.mjs), então o app não muda.

   Onde fica cada coisa:
   - DB  (D1, banco SQL grátis até 5 GB): projetos, pastas, elementos, padrões, influenciadoras e envios.
   - IMG (R2, grátis até 10 GB): as imagens e vídeos. Se o R2 não estiver ligado, as imagens vão para o próprio D1.
   - TEAM_KEY (variável opcional): se existir, salvar e excluir exigem o cabeçalho x-team-key com esse valor.

   GET  /api/equipe?a=list                       → todas as listas e os excluídos de cada tipo
   POST /api/equipe?a=put&c=TIPO    (JSON)       → salva um item (409 + {current} se o do servidor for mais novo)
   POST /api/equipe?a=del&c=TIPO&id=ID           → exclui um item para todos
   GET  /api/equipe?a=imgmeta&id=ID              → {parts, type} da imagem (404 se não existe)
   GET  /api/equipe?a=imgpart&id=ID&n=N          → pedaço N da imagem
   POST /api/equipe?a=imgput&id=ID&n=N&total=T&type=MIME (binário) → envia um pedaço da imagem */

const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const okId = id => /^[A-Za-z0-9_-]{1,64}$/.test(id || '');
const MAX_PART = 4.5 * 1024 * 1024, D1_SLICE = 1800 * 1024;   // uma linha do D1 guarda no máximo 2 MB
// nome das listas na resposta do "list" (iguais às da versão do Netlify)
const COL = {
  template: ['templates', 'deleted'], folder: ['folders', 'deletedFolders'], asset: ['assets', 'deletedAssets'],
  preset: ['presets', 'deletedPresets'], influ: ['influs', 'deletedInflus'], envio: ['envios', 'deletedEnvios']
};
const valid = {
  template: t => okId(t.id) && Array.isArray(t.stories) && typeof t.name === 'string',
  folder: f => okId(f.id) && typeof f.name === 'string' && f.name.length <= 120,
  asset: a => okId(a.id) && okId(a.imageId) && typeof a.name === 'string',
  preset: p => okId(p.id) && typeof p.name === 'string' && p.name.length <= 120 && ['text', 'poll', 'push'].includes(p.kind)
    && p.props && typeof p.props === 'object' && JSON.stringify(p.props).length <= (p.kind === 'push' ? 40000 : 4000),
  influ: i => okId(i.id) && typeof i.name === 'string' && i.name.length <= 120 && JSON.stringify(i).length <= 8000,
  envio: e => okId(e.id) && okId(e.influId) && Array.isArray(e.ids) && e.ids.length <= 400 && JSON.stringify(e).length <= 30000
};

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS items (c TEXT NOT NULL, id TEXT NOT NULL, v TEXT, del INTEGER NOT NULL DEFAULT 0, upd INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (c, id))',
  'CREATE TABLE IF NOT EXISTS imgs (id TEXT PRIMARY KEY, parts INTEGER NOT NULL, type TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS imgparts (k TEXT PRIMARY KEY, b BLOB NOT NULL)'
];
let ready = false;
async function db(env, fn) {
  try { return await fn(); } catch (e) {
    if (ready || !/no such table/i.test(String(e && e.message))) throw e;
    await env.DB.batch(SCHEMA.map(s => env.DB.prepare(s))); ready = true; return fn();   // primeira vez: cria as tabelas
  }
}

/* imagens: no R2 se estiver ligado; senão no D1, em fatias de até 1,8 MB */
const imgStore = env => env.IMG ? {
  meta: async id => { const o = await env.IMG.get('m-' + id); return o ? o.json() : null; },
  setMeta: (id, m) => env.IMG.put('m-' + id, JSON.stringify(m)),
  part: async (id, n) => { const o = await env.IMG.get(`p-${id}-${n}`); return o ? o.arrayBuffer() : null; },
  setPart: (id, n, b) => env.IMG.put(`p-${id}-${n}`, b)
} : {
  meta: id => db(env, () => env.DB.prepare('SELECT parts, type FROM imgs WHERE id = ?').bind(id).first()),
  setMeta: (id, m) => db(env, () => env.DB.prepare('INSERT OR REPLACE INTO imgs (id, parts, type) VALUES (?, ?, ?)').bind(id, m.parts, m.type).run()),
  part: async (id, n) => {
    const { results } = await db(env, () => env.DB.prepare('SELECT b FROM imgparts WHERE k LIKE ? ORDER BY k').bind(`${id}-${String(n).padStart(3, '0')}-%`).all());
    if (!results.length) return null;
    const bs = results.map(r => new Uint8Array(r.b)), out = new Uint8Array(bs.reduce((s, b) => s + b.length, 0));
    let o = 0; for (const b of bs) { out.set(b, o); o += b.length; } return out.buffer;
  },
  setPart: async (id, n, buf) => {
    const p = `${id}-${String(n).padStart(3, '0')}-`, st = [env.DB.prepare('DELETE FROM imgparts WHERE k LIKE ?').bind(p + '%')];
    for (let j = 0, o = 0; o < buf.byteLength; j++, o += D1_SLICE) st.push(env.DB.prepare('INSERT INTO imgparts (k, b) VALUES (?, ?)').bind(p + String(j).padStart(2, '0'), buf.slice(o, o + D1_SLICE)));
    await db(env, () => env.DB.batch(st));
  }
};

export async function onRequest({ request: req, env }) {
  if (!env.DB) return json({ error: 'banco não ligado (falta o D1 com o nome DB)' }, 500);
  const url = new URL(req.url), q = url.searchParams, a = q.get('a'), id = q.get('id'), c = q.get('c') || 'template';
  if (!COL[c]) return json({ error: 'tipo' }, 400);
  const write = req.method === 'POST';
  if (write && env.TEAM_KEY && req.headers.get('x-team-key') !== env.TEAM_KEY) return json({ error: 'senha' }, 401);
  try {
    if (a === 'list' && !write) {
      const { results } = await db(env, () => env.DB.prepare('SELECT c, id, v, del FROM items').all()), out = {};
      for (const [l, d] of Object.values(COL)) { out[l] = []; out[d] = []; }
      for (const r of results) { const k = COL[r.c]; if (!k) continue; if (r.del) out[k[1]].push(r.id); else if (r.v) out[k[0]].push(JSON.parse(r.v)); }
      return json(out);
    }

    if (a === 'put' && write) {
      const t = await req.json().catch(() => null);
      if (!t || !valid[c](t)) return json({ error: 'item inválido' }, 400);
      const cur = await db(env, () => env.DB.prepare('SELECT v FROM items WHERE c = ? AND id = ? AND del = 0').bind(c, t.id).first());
      if (cur && cur.v) { const o = JSON.parse(cur.v); if ((o.updatedAt || 0) > (t.updatedAt || 0)) return json({ error: 'tem versão mais nova', current: o }, 409); }
      await env.DB.prepare('INSERT OR REPLACE INTO items (c, id, v, del, upd) VALUES (?, ?, ?, 0, ?)').bind(c, t.id, JSON.stringify(t), Date.now()).run();
      return json({ ok: true });
    }

    if (a === 'del' && write) {
      if (!okId(id)) return json({ error: 'id' }, 400);
      await db(env, () => env.DB.prepare('INSERT OR REPLACE INTO items (c, id, v, del, upd) VALUES (?, ?, NULL, 1, ?)').bind(c, id, Date.now()).run());
      return json({ ok: true });
    }

    const im = imgStore(env);
    if (a === 'imgmeta' && !write) {
      if (!okId(id)) return json({ error: 'id' }, 400);
      const m = await im.meta(id);
      return m ? json({ parts: m.parts, type: m.type }) : json({ error: 'não existe' }, 404);
    }

    if (a === 'imgpart' && !write) {
      const n = +q.get('n');
      if (!okId(id) || !Number.isInteger(n) || n < 0) return json({ error: 'id' }, 400);
      const b = await im.part(id, n);
      if (!b) return json({ error: 'não existe' }, 404);
      return new Response(b, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable' } });
    }

    if (a === 'imgput' && write) {
      const n = +q.get('n'), total = +q.get('total'), type = (q.get('type') || 'image/png').toLowerCase();
      if (!okId(id) || !Number.isInteger(n) || !Number.isInteger(total) || n < 0 || n >= total || total > 80 || !/^(image|video|audio)\/[a-z0-9+.-]+$|^application\/octet-stream$/.test(type)) return json({ error: 'dados' }, 400);
      const body = await req.arrayBuffer();
      if (body.byteLength > MAX_PART) return json({ error: 'pedaço grande demais' }, 413);
      await im.setPart(id, n, body);
      if (n === total - 1) await im.setMeta(id, { parts: total, type });   // só fica disponível depois do último pedaço
      return json({ ok: true });
    }
  } catch (e) {
    return json({ error: String(e && e.message || e) }, 500);
  }
  return json({ error: 'ação desconhecida' }, 400);
}

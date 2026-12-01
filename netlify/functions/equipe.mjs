/* Banco de dados compartilhado do Gerador de Stories (Netlify Functions + Netlify Blobs).
   Guarda os modelos publicados pela equipe e as imagens deles, para todo mundo que abre o site.

   GET  /api/equipe?a=list                       → lista de modelos publicados (modelo completo, sem as imagens)
   POST /api/equipe?a=put           (JSON)       → publica ou atualiza um modelo
   POST /api/equipe?a=del&id=ID                  → tira um modelo da equipe
   GET  /api/equipe?a=imgmeta&id=ID              → {parts, type} da imagem (404 se não existe)
   GET  /api/equipe?a=imgpart&id=ID&n=N          → pedaço N da imagem
   POST /api/equipe?a=imgput&id=ID&n=N&total=T&type=MIME (binário) → envia um pedaço da imagem

   As imagens vão em pedaços de até 4 MB porque cada chamada tem limite de tamanho.
   Senha opcional: se a variável de ambiente TEAM_KEY existir no Netlify, publicar e tirar exigem o
   cabeçalho x-team-key com esse valor. Ver e usar os modelos continua livre. */
import { getStore } from '@netlify/blobs';

const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const okId = id => /^[A-Za-z0-9_-]{1,64}$/.test(id || '');
const MAX_PART = 4.5 * 1024 * 1024;

export default async (req) => {
  const url = new URL(req.url), q = url.searchParams, a = q.get('a'), id = q.get('id');
  const modelos = getStore({ name: 'modelos', consistency: 'strong' }), imagens = getStore({ name: 'imagens', consistency: 'strong' });
  const write = req.method === 'POST';
  if (write && process.env.TEAM_KEY && req.headers.get('x-team-key') !== process.env.TEAM_KEY) return json({ error: 'senha' }, 401);
  try {
    if (a === 'list' && !write) return json((await modelos.get('index', { type: 'json' })) || []);

    if (a === 'put' && write) {
      const t = await req.json();
      if (!t || !okId(t.id) || !Array.isArray(t.stories) || typeof t.name !== 'string') return json({ error: 'modelo inválido' }, 400);
      t.publishedAt = Date.now();
      const idx = ((await modelos.get('index', { type: 'json' })) || []).filter(x => x.id !== t.id);
      idx.unshift(t);
      await modelos.setJSON('index', idx);
      return json({ ok: true });
    }

    if (a === 'del' && write) {
      if (!okId(id)) return json({ error: 'id' }, 400);
      const idx = ((await modelos.get('index', { type: 'json' })) || []).filter(x => x.id !== id);
      await modelos.setJSON('index', idx);
      return json({ ok: true });
    }

    if (a === 'imgmeta' && !write) {
      if (!okId(id)) return json({ error: 'id' }, 400);
      const m = await imagens.get('m-' + id, { type: 'json' });
      return m ? json(m) : json({ error: 'não existe' }, 404);
    }

    if (a === 'imgpart' && !write) {
      const n = +q.get('n');
      if (!okId(id) || !Number.isInteger(n) || n < 0) return json({ error: 'id' }, 400);
      const b = await imagens.get(`p-${id}-${n}`, { type: 'arrayBuffer' });
      if (!b) return json({ error: 'não existe' }, 404);
      return new Response(b, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable' } });
    }

    if (a === 'imgput' && write) {
      const n = +q.get('n'), total = +q.get('total'), type = q.get('type') || 'image/png';
      if (!okId(id) || !Number.isInteger(n) || !Number.isInteger(total) || n < 0 || n >= total || total > 20 || !/^image\/[a-z+.-]+$/.test(type)) return json({ error: 'dados' }, 400);
      const body = await req.arrayBuffer();
      if (body.byteLength > MAX_PART) return json({ error: 'pedaço grande demais' }, 413);
      await imagens.set(`p-${id}-${n}`, body);
      if (n === total - 1) await imagens.setJSON('m-' + id, { parts: total, type });   // só fica disponível depois do último pedaço
      return json({ ok: true });
    }
  } catch (e) {
    return json({ error: String(e && e.message || e) }, 500);
  }
  return json({ error: 'ação desconhecida' }, 400);
};

export const config = { path: '/api/equipe' };

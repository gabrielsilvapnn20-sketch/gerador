/* Banco de dados geral do Gerador de Stories (Netlify Functions + Netlify Blobs).
   Todo modelo salvo no app vem para cá e aparece para todo mundo que abre o site.

   Guarda seis tipos (c): template (projetos: sequências e stories), folder (pastas), asset (imagens da biblioteca),
   preset (padrões de legenda/enquete e pushes salvos), influ (influenciadoras) e envio (o que foi gerado para cada uma).
   GET  /api/equipe?a=list                       → { templates, deleted, folders, deletedFolders, assets, deletedAssets, presets, deletedPresets }
   POST /api/equipe?a=put&c=TIPO    (JSON)       → salva um item (409 + {current} se o do servidor for mais novo)
   POST /api/equipe?a=del&c=TIPO&id=ID           → exclui um item para todos
   GET  /api/equipe?a=imgmeta&id=ID              → {parts, type} da imagem (404 se não existe)
   GET  /api/equipe?a=imgpart&id=ID&n=N          → pedaço N da imagem
   POST /api/equipe?a=imgput&id=ID&n=N&total=T&type=MIME (binário) → envia um pedaço da imagem

   Cada modelo fica numa chave própria (t-ID), assim duas pessoas salvando ao mesmo tempo não se atrapalham.
   Excluídos ficam marcados (d-ID) para não voltarem a partir da cópia de outro aparelho.
   As imagens vão em pedaços de até 4 MB porque cada chamada tem limite de tamanho.
   Senha opcional: se a variável de ambiente TEAM_KEY existir no Netlify, salvar e excluir exigem o
   cabeçalho x-team-key com esse valor. Ver e usar os modelos continua livre. */
import { getStore } from '@netlify/blobs';

const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const okId = id => /^[A-Za-z0-9_-]{1,64}$/.test(id || '');
const MAX_PART = 4.5 * 1024 * 1024;
// prefixo do item e do "excluído" de cada tipo (template mantém t-/d- das versões anteriores)
const COL = { template: ['t-', 'd-'], folder: ['f-', 'xf-'], asset: ['a-', 'xa-'], preset: ['p-', 'xp-'], influ: ['i-', 'xi-'], envio: ['e-', 'xe-'] };
const valid = {
  template: t => okId(t.id) && Array.isArray(t.stories) && typeof t.name === 'string',
  folder: f => okId(f.id) && typeof f.name === 'string' && f.name.length <= 120,
  asset: a => okId(a.id) && okId(a.imageId) && typeof a.name === 'string',
  preset: p => okId(p.id) && typeof p.name === 'string' && p.name.length <= 120 && ['text', 'poll', 'push'].includes(p.kind)
    && p.props && typeof p.props === 'object' && JSON.stringify(p.props).length <= (p.kind === 'push' ? 40000 : 4000),
  // influenciadora: nome, WhatsApp e observações
  influ: i => okId(i.id) && typeof i.name === 'string' && i.name.length <= 120 && JSON.stringify(i).length <= 8000,
  // envio: o que foi gerado para uma influenciadora (quais imagens entraram), para avisar quando algo se repete
  envio: e => okId(e.id) && okId(e.influId) && Array.isArray(e.ids) && e.ids.length <= 400 && JSON.stringify(e).length <= 30000
};

export default async (req) => {
  const url = new URL(req.url), q = url.searchParams, a = q.get('a'), id = q.get('id'), c = q.get('c') || 'template';
  if (!COL[c]) return json({ error: 'tipo' }, 400);
  const [P, X] = COL[c];
  const modelos = getStore({ name: 'modelos', consistency: 'strong' }), imagens = getStore({ name: 'imagens', consistency: 'strong' });
  const write = req.method === 'POST';
  if (write && process.env.TEAM_KEY && req.headers.get('x-team-key') !== process.env.TEAM_KEY) return json({ error: 'senha' }, 401);
  try {
    if (a === 'list' && !write) {
      const get = async (p, x) => {
        const [{ blobs: is }, { blobs: ds }] = await Promise.all([modelos.list({ prefix: p }), modelos.list({ prefix: x })]);
        return [(await Promise.all(is.map(b => modelos.get(b.key, { type: 'json' })))).filter(Boolean), ds.map(b => b.key.slice(x.length))];
      };
      const [[templates, deleted], [folders, deletedFolders], [assets, deletedAssets], [presets, deletedPresets], [influs, deletedInflus], [envios, deletedEnvios]] =
        await Promise.all([get(...COL.template), get(...COL.folder), get(...COL.asset), get(...COL.preset), get(...COL.influ), get(...COL.envio)]);
      return json({ templates, deleted, folders, deletedFolders, assets, deletedAssets, presets, deletedPresets, influs, deletedInflus, envios, deletedEnvios });
    }

    if (a === 'put' && write) {
      const t = await req.json();
      if (!t || !valid[c](t)) return json({ error: 'item inválido' }, 400);
      const cur = await modelos.get(P + t.id, { type: 'json' });
      if (cur && (cur.updatedAt || 0) > (t.updatedAt || 0)) return json({ error: 'tem versão mais nova', current: cur }, 409);
      await modelos.setJSON(P + t.id, t);
      await modelos.delete(X + t.id);
      return json({ ok: true });
    }

    if (a === 'del' && write) {
      if (!okId(id)) return json({ error: 'id' }, 400);
      await modelos.delete(P + id);
      await modelos.setJSON(X + id, { at: Date.now() });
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
      const n = +q.get('n'), total = +q.get('total'), type = (q.get('type') || 'image/png').toLowerCase();
      if (!okId(id) || !Number.isInteger(n) || !Number.isInteger(total) || n < 0 || n >= total || total > 80 || !/^(image|video|audio)\/[a-z0-9+.-]+$|^application\/octet-stream$/.test(type)) return json({ error: 'dados' }, 400);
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

import { beforeAll, describe, expect, it } from 'vitest';
import fotoHandler from '../api/admin/foto';
import materiaisHandler from '../api/admin/materiais';
import materialHandler from '../api/admin/material';
import imgHandler from '../api/img';
import loteHandler from '../api/public/lote';
import { criarCookie } from '../server/auth';
import { snapshot } from '../server/datasource';
import { tokenLote } from '../server/links';

beforeAll(() => {
  process.env.DATA_SOURCE = 'mock';
  process.env.SESSION_SECRET = 'segredo-de-sessao-de-teste-1234';
  process.env.LOTE_LINK_SECRET = 'segredo-de-teste-para-links-1234';
  delete process.env.BLOB_READ_WRITE_TOKEN; // fotos vão pelo caminho do Drive (mock)
});

function resp() {
  const r: any = { code: 200, body: undefined, headers: {}, location: '' };
  r.status = (c: number) => ((r.code = c), r);
  r.json = (b: unknown) => ((r.body = b), r);
  r.send = (b: unknown) => ((r.body = b), r);
  r.end = () => r;
  r.setHeader = (k: string, v: string) => ((r.headers[k] = v), r);
  r.redirect = (c: number, u: string) => ((r.code = c), (r.location = u), r);
  return r;
}
const admin = () => ({ cookie: criarCookie().split(';')[0] });
const chamar = async (h: any, over: object) => {
  const r = resp();
  await h({ method: 'POST', query: {}, headers: {}, body: {}, ...over }, r);
  return r;
};
const jpeg = (n: number) => 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, n, 2, 3]).toString('base64');
const postFoto = (body: object, logado = true) => chamar(fotoHandler, { headers: logado ? admin() : {}, body });
const postMat = (body: object, logado = true) => chamar(materialHandler, { headers: logado ? admin() : {}, body });
const material = async (id: string) => (await snapshot(true)).materiais.find((m) => m.id === id)!;

describe('foto adicional (admin)', () => {
  it('item que já tem foto: a nova vira EXTRA e a principal fica intacta', async () => {
    const antes = await material('M001'); // seed: tem foto principal
    const r = await postFoto({ materialId: 'M001', uploadId: 'u-extra-1', imagem: jpeg(1), extra: true });
    expect(r.code).toBe(200);
    expect(r.body.extra).toBe(true);
    const depois = await material('M001');
    expect(depois.urlImagem).toBe(antes.urlImagem);
    expect(depois.extras).toHaveLength(1);
  });
  it('repetir o mesmo uploadId (toque duplo/queda de rede) não duplica a foto', async () => {
    await postFoto({ materialId: 'M002', uploadId: 'u-extra-2', imagem: jpeg(2), extra: true });
    await postFoto({ materialId: 'M002', uploadId: 'u-extra-2', imagem: jpeg(2), extra: true });
    expect((await material('M002')).extras).toHaveLength(1);
    await postFoto({ materialId: 'M002', uploadId: 'u-extra-3', imagem: jpeg(3), extra: true });
    expect((await material('M002')).extras).toHaveLength(2);
  });
  it('item SEM foto: o sinal "extra" é ignorado e a foto vira a principal', async () => {
    const r = await postFoto({ materialId: 'M003', uploadId: 'u-extra-4', imagem: jpeg(4), extra: true });
    expect(r.body.extra).toBe(false);
    const m = await material('M003');
    expect(m.urlImagem).not.toBeNull();
    expect(m.extras).toEqual([]);
  });
  it('sem o sinal "extra" continua trocando a principal (comportamento anterior)', async () => {
    const antes = await material('M005');
    await postFoto({ materialId: 'M005', uploadId: 'u-troca-1', imagem: jpeg(5) });
    const depois = await material('M005');
    expect(depois.urlImagem).not.toBe(antes.urlImagem);
    expect(depois.extras).toEqual([]);
  });
  it('foto extra não faz a troca de quantidade do fluxo da 1ª foto', async () => {
    const antes = (await material('M001')).quantidade;
    await postFoto({ materialId: 'M001', uploadId: 'u-extra-5', imagem: jpeg(6), extra: true, quantidade: 999 });
    expect((await material('M001')).quantidade).toBe(antes);
  });
  it('exige login', async () => {
    expect((await postFoto({ materialId: 'M001', uploadId: 'u-x', imagem: jpeg(7), extra: true }, false)).code).toBe(401);
  });
});

describe('foto adicional + saldo na mesma operação', () => {
  it('soma o saldo informado e repetir o envio NÃO soma de novo', async () => {
    const antes = (await material('M004')).quantidade; // seed M004 tem foto? não: garante principal primeiro
    await postFoto({ materialId: 'M004', uploadId: 'u-p-1', imagem: jpeg(8) });
    const corpo = { materialId: 'M004', uploadId: 'u-s-1', imagem: jpeg(9), extra: true, somar: 5 };
    const a = await postFoto(corpo);
    const b = await postFoto(corpo);
    expect(a.code).toBe(200);
    expect(a.body.soma).toEqual({ anterior: antes, atual: antes + 5 });
    expect(b.body.soma).toEqual({ anterior: antes, atual: antes + 5 });
    const m = await material('M004');
    expect(m.quantidade).toBe(antes + 5);
    expect(m.extras).toHaveLength(1);
  });
  it('saldo inválido recusa TUDO antes de salvar a foto', async () => {
    const antes = await material('M004');
    for (const somar of [0, -2, 'x', 1000001, 0.0001]) {
      const r = await postFoto({ materialId: 'M004', uploadId: 'u-bad-' + String(somar), imagem: jpeg(10), extra: true, somar });
      expect(r.code).toBe(400);
    }
    const depois = await material('M004');
    expect(depois.extras).toEqual(antes.extras);
    expect(depois.quantidade).toBe(antes.quantidade);
  });
});

describe('somar saldo sem foto (admin)', () => {
  const corpo = (o: object = {}) => ({ acao: 'somar', id: 'M006', quantidade: 3, requestId: 'req-soma-1', ...o });
  it('soma, repetir o requestId não soma de novo, outra soma acumula', async () => {
    const antes = (await material('M006')).quantidade;
    const a = await postMat(corpo());
    expect(a.body).toEqual({ ok: true, anterior: antes, atual: antes + 3 });
    expect((await postMat(corpo())).body.atual).toBe(antes + 3);
    expect((await material('M006')).quantidade).toBe(antes + 3);
    expect((await postMat(corpo({ requestId: 'req-soma-2', quantidade: 2 }))).body.atual).toBe(antes + 5);
  });
  it('valida: sem login 401, valor ruim 400, item inexistente 404, requestId ruim 400', async () => {
    expect((await postMat(corpo(), false)).code).toBe(401);
    for (const q of [0, -1, 'a', null, 1000001]) expect((await postMat(corpo({ requestId: 'r-' + String(q), quantidade: q }))).code).toBe(400);
    expect((await postMat(corpo({ id: 'ZZ-999', requestId: 'r-zz' }))).code).toBe(404);
    expect((await postMat(corpo({ requestId: '' }))).code).toBe(400);
  });
});

describe('página pública e proxy mostram TODAS as fotos do material', () => {
  it('o lote devolve principal + extras; cada foto abre só com o link do próprio lote', async () => {
    const tok = tokenLote(1)!;
    const lote = await chamar(loteHandler, { method: 'GET', query: { t: tok } });
    const m1 = lote.body.materiais.find((m: any) => m.descricao.startsWith('JUNTA ROTATIVA'));
    expect(m1.fotos.length).toBeGreaterThanOrEqual(3); // principal + 2 extras criadas acima
    for (const url of m1.fotos) {
      const u = new URL(url, 'http://x');
      const ok = await chamar(imgHandler, { method: 'GET', query: Object.fromEntries(u.searchParams) });
      expect(ok.code).toBe(200);
      // com o link de OUTRO lote ou sem link: nada
      expect((await chamar(imgHandler, { method: 'GET', query: { ...Object.fromEntries(u.searchParams), t: tokenLote(2)! } })).code).toBe(404);
      expect((await chamar(imgHandler, { method: 'GET', query: { m: u.searchParams.get('m')!, i: u.searchParams.get('i')! } })).code).toBe(404);
    }
  });
  it('índice inexistente ou inválido => 404', async () => {
    const q = (i: string) => ({ m: 'M001', t: tokenLote(1)!, i });
    for (const i of ['99', '-1', '1.5', 'a', '201']) expect((await chamar(imgHandler, { method: 'GET', query: q(i) })).code).toBe(404);
  });
  it('item de outro lote não vaza pelo índice: foto extra de M007 (lote 2) não abre com o link do lote 1', async () => {
    await postFoto({ materialId: 'M007', uploadId: 'u-l2-1', imagem: jpeg(11), extra: true });
    expect((await chamar(imgHandler, { method: 'GET', query: { m: 'M007', i: '1', t: tokenLote(1)! } })).code).toBe(404);
    expect((await chamar(imgHandler, { method: 'GET', query: { m: 'M007', i: '1', t: tokenLote(2)! } })).code).toBe(200);
  });
});

describe('admin vê as fotos extras', () => {
  it('a lista de materiais do admin traz `extras`', async () => {
    const r = await chamar(materiaisHandler, { method: 'GET', headers: admin() });
    expect(r.code).toBe(200);
    const m1 = r.body.materiais.find((m: any) => m.id === 'M001');
    expect(Array.isArray(m1.extras)).toBe(true);
    expect(m1.extras.length).toBeGreaterThanOrEqual(2);
  });
});

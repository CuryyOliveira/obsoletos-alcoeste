import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataSource, Material } from '../server/types';

const lotes = [{ numero: 1, nome: 'Herbicida' }];
const materiais: Material[] = [
  { id: 'M1', codigo: 'c1', descricao: 'COM FOTO', quantidade: 5, urlImagem: 'https://drive.google.com/file/d/AAAAAAAAAAAAAAAAAAAAAAAA/view', extras: [], lote: 1 },
  { id: 'M2', codigo: 'c2', descricao: 'SEM FOTO', quantidade: 2, urlImagem: null, extras: [], lote: 1 },
];
const ds = {
  suporta: vi.fn(async () => false), // script ANTIGO
  salvarFoto: vi.fn(async () => ({ urlImagem: 'https://drive.google.com/file/d/BBBBBBBBBBBBBBBBBBBBBBBB/view' })),
  registrarUrl: vi.fn(async () => {}),
  somarQuantidade: vi.fn(async () => ({ anterior: 5, atual: 6 })),
  alterarQuantidade: vi.fn(async () => ({ alterada: false, anterior: 5, atual: 5 })),
} as unknown as DataSource & Record<string, ReturnType<typeof vi.fn>>;

vi.mock('../server/datasource', () => ({
  getDataSource: () => ds,
  snapshot: async () => ({ lotes, materiais }),
  invalidate: () => {},
}));

import fotoHandler from '../api/admin/foto';
import materialHandler from '../api/admin/material';
import { criarCookie } from '../server/auth';

beforeAll(() => { process.env.SESSION_SECRET = 'segredo-de-sessao-de-teste-1234'; delete process.env.BLOB_READ_WRITE_TOKEN; });
beforeEach(() => { vi.clearAllMocks(); (ds.suporta as any).mockImplementation(async () => false); });

function resp() {
  const r: any = { code: 200, body: undefined };
  r.status = (c: number) => ((r.code = c), r);
  r.json = (b: unknown) => ((r.body = b), r);
  r.end = () => r;
  r.setHeader = () => r;
  return r;
}
const jpeg = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
const chamar = async (h: any, body: object) => {
  const r = resp();
  await h({ method: 'POST', query: {}, headers: { cookie: criarCookie().split(';')[0] }, body }, r);
  return r;
};

describe('script do Google desatualizado: recusa ANTES de gravar', () => {
  it('foto adicional: 409 com orientação e NADA é gravado (senão viraria troca da principal)', async () => {
    const r = await chamar(fotoHandler, { materialId: 'M1', uploadId: 'u1', imagem: jpeg, extra: true });
    expect(r.code).toBe(409);
    expect(r.body.erro).toMatch(/NADA foi salvo/);
    expect(r.body.erro).toMatch(/Nova versão/);
    expect(ds.salvarFoto).not.toHaveBeenCalled();
    expect(ds.registrarUrl).not.toHaveBeenCalled();
  });
  it('foto + saldo: 409 e a foto também NÃO é gravada', async () => {
    const r = await chamar(fotoHandler, { materialId: 'M2', uploadId: 'u2', imagem: jpeg, somar: 3 });
    expect(r.code).toBe(409);
    expect(ds.salvarFoto).not.toHaveBeenCalled();
    expect(ds.somarQuantidade).not.toHaveBeenCalled();
  });
  it('somar saldo isolado: 409 e nada é somado', async () => {
    const r = await chamar(materialHandler, { acao: 'somar', id: 'M1', quantidade: 3, requestId: 'r1' });
    expect(r.code).toBe(409);
    expect(r.body.erro).toMatch(/versão antiga/);
    expect(ds.somarQuantidade).not.toHaveBeenCalled();
  });
  it('o fluxo ANTIGO continua funcionando: foto principal de item sem foto não depende do recurso novo', async () => {
    const r = await chamar(fotoHandler, { materialId: 'M2', uploadId: 'u3', imagem: jpeg });
    expect(r.code).toBe(200);
    expect(ds.salvarFoto).toHaveBeenCalledTimes(1);
    expect(ds.suporta).not.toHaveBeenCalled();
  });
  it('script que responde acao_invalida no meio da operação também vira o mesmo aviso (não "erro genérico")', async () => {
    (ds.suporta as any).mockImplementation(async () => true);
    (ds.somarQuantidade as any).mockRejectedValueOnce(new Error('Apps Script: acao_invalida'));
    const r = await chamar(materialHandler, { acao: 'somar', id: 'M1', quantidade: 3, requestId: 'r2' });
    expect(r.code).toBe(409);
    expect(r.body.erro).toMatch(/versão antiga/);
  });
  it('com o script NOVO tudo segue normal', async () => {
    (ds.suporta as any).mockImplementation(async () => true);
    const a = await chamar(fotoHandler, { materialId: 'M1', uploadId: 'u4', imagem: jpeg, extra: true, somar: 1 });
    expect(a.code).toBe(200);
    expect(ds.salvarFoto).toHaveBeenCalledWith(expect.objectContaining({ extra: true }));
    expect(ds.somarQuantidade).toHaveBeenCalledTimes(1);
    expect((await chamar(materialHandler, { acao: 'somar', id: 'M1', quantidade: 2, requestId: 'r3' })).code).toBe(200);
  });
});

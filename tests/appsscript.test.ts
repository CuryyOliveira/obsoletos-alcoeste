import { describe, expect, it, vi } from 'vitest';
import { createAppsScript } from '../server/appsscript';

const resp = (o: unknown, status = 200) => Promise.resolve(new Response(typeof o === 'string' ? o : JSON.stringify(o), { status }));

describe('fonte Apps Script', () => {
  it('lê lotes e materiais em UMA chamada e envia a chave só no corpo', async () => {
    const f = vi.fn((_u: unknown, _i?: RequestInit) =>
      resp({ ok: true, lotes: [{ numero: 1, nome: 'A' }], materiais: [{ id: '01-1', codigo: 'c', descricao: 'd', quantidade: 2, urlImagem: null, lote: 1 }] }));
    const ds = createAppsScript('https://script.example/exec', 'segredo', f as unknown as typeof fetch);
    const [l, m] = await Promise.all([ds.listLotes(), ds.listMateriais()]);
    expect(l).toHaveLength(1);
    expect(m[0].id).toBe('01-1');
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0][0])).not.toContain('segredo');
    expect(JSON.parse(String(f.mock.calls[0][1]!.body)).key).toBe('segredo');
  });
  it('erro do script vira exceção sem vazar a chave', async () => {
    const ds = createAppsScript('https://x/exec', 'segredo', (() => resp({ ok: false, erro: 'nao_autorizado' })) as unknown as typeof fetch);
    await expect(ds.listLotes()).rejects.toThrow(/nao_autorizado/);
    await expect(ds.listLotes()).rejects.not.toThrow(/segredo/);
  });
  it('HTML de login do Google é tratado como erro claro', async () => {
    const ds = createAppsScript('https://x/exec', 'k', (() => resp('<html>login</html>', 200)) as unknown as typeof fetch);
    await expect(ds.listMateriais()).rejects.toThrow(/inesperado/);
  });
  it('foto sem imagem devolve null; imagem válida decodifica', async () => {
    const sem = createAppsScript('https://x/exec', 'k', (() => resp({ ok: false, erro: 'sem_imagem' })) as unknown as typeof fetch);
    expect(await sem.lerFoto('01-1')).toBeNull();
    const com = createAppsScript('https://x/exec', 'k', (() => resp({ ok: true, contentType: 'image/jpeg', data: Buffer.from('abc').toString('base64') })) as unknown as typeof fetch);
    expect((await com.lerFoto('01-1'))!.data.toString()).toBe('abc');
  });
});

describe('fonte Apps Script: versão do script publicada', () => {
  const resp2 = (o: unknown) => Promise.resolve(new Response(JSON.stringify(o), { status: 200 }));
  it('script ANTIGO (não conhece a ação "recursos") => não suporta fotos extras nem somar saldo', async () => {
    const f = vi.fn(() => resp2({ ok: false, erro: 'acao_invalida' }));
    const ds = createAppsScript('https://x/exec', 'k', f as unknown as typeof fetch);
    expect(await ds.suporta('fotos_extras')).toBe(false);
    expect(await ds.suporta('somar_saldo')).toBe(false);
  });
  it('script NOVO informa os recursos; resposta positiva é guardada (1 só chamada)', async () => {
    const f = vi.fn(() => resp2({ ok: true, recursos: ['fotos_extras', 'somar_saldo'] }));
    const ds = createAppsScript('https://x/exec', 'k', f as unknown as typeof fetch);
    expect(await ds.suporta('fotos_extras')).toBe(true);
    expect(await ds.suporta('somar_saldo')).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('resposta NEGATIVA não é guardada: ao publicar a versão nova o site passa a aceitar na hora', async () => {
    let novo = false;
    const f = vi.fn(() => resp2(novo ? { ok: true, recursos: ['somar_saldo'] } : { ok: false, erro: 'acao_invalida' }));
    const ds = createAppsScript('https://x/exec', 'k', f as unknown as typeof fetch);
    expect(await ds.suporta('somar_saldo')).toBe(false);
    novo = true;
    expect(await ds.suporta('somar_saldo')).toBe(true);
    expect(await ds.suporta('fotos_extras')).toBe(false); // recurso que a lista não traz
  });
  it('outros erros (chave errada, rede) NÃO viram "não suporta": propagam', async () => {
    const ds = createAppsScript('https://x/exec', 'k', (() => resp2({ ok: false, erro: 'nao_autorizado' })) as unknown as typeof fetch);
    await expect(ds.suporta('somar_saldo')).rejects.toThrow(/nao_autorizado/);
  });
});

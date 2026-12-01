import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { beforeEach, describe, expect, it } from 'vitest';

/** Planilha + Drive simulados para testar fotos extras (aba Fotos) e soma de saldo (aba Historico) no Code.gs real. */
class Aba {
  fmt: Record<string, string> = {};
  constructor(public nome: string, public v: unknown[][], public f: string[][] = v.map((r) => r.map(() => ''))) {}
  getLastRow() { return this.v.length; }
  getLastColumn() { return Math.max(0, ...this.v.map((r) => r.length)); }
  getDataRange() { return { getValues: () => this.v.map((r) => [...r]), getDisplayValues: () => this.v.map((r) => r.map((x) => String(x))) }; }
  getRange(r: number, c: number, nr = 1, nc = 1) {
    const aba = this;
    const garante = (rr: number) => { while (aba.v.length < rr) { aba.v.push([]); aba.f.push([]); } };
    return {
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => aba.v[r - 1 + i]?.[c - 1 + j] ?? '')),
      getValue: () => aba.v[r - 1]?.[c - 1] ?? '',
      getFormula: () => (aba.f[r - 1]?.[c - 1] ? '=' + aba.f[r - 1][c - 1] : ''),
      setValue: (x: unknown) => { garante(r); aba.v[r - 1][c - 1] = typeof x === 'string' && x.startsWith('=') && aba.fmt[`${r},${c}`] !== '@' ? `#FORMULA:${x}` : x; aba.f[r - 1][c - 1] = ''; },
      setValues: (m: unknown[][]) => m.forEach((row, i) => { garante(r + i); row.forEach((x, j) => { aba.v[r - 1 + i][c - 1 + j] = x; }); }),
      setNumberFormat(x: string) { aba.fmt[`${r},${c}`] = x; return this; },
    };
  }
}

const CAB = ['ID_MATERIAL', 'VENDA', 'LOTE', 'CODIGO', 'DESCRICAO', 'QUANTIDADE', 'CUSTO MEDIO', 'VALOR TOTAL', 'URL_IMAGEM', 'STATUS_FOTO'];
const KEY = 'k'.repeat(30);
const DRIVE_A = 'A'.repeat(25);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
const BLOB = 'https://abc123.public.blob.vercel-storage.com/fotos/03-147/u1.jpg';

function ambiente() {
  const mat = new Aba('Materiais', [
    CAB,
    ['03-147', 3, 'Colhedora JD', 335876, 'CHICOTE', 10, 10, 100, `https://drive.google.com/file/d/${DRIVE_A}/view`, 'OK'],
    ['03-157', 3, 'Colhedora JD', 308393, 'VALVULA', 2, 5, 10, '', 'PENDENTE'],
    ['03-158', 3, 'Colhedora JD', 1, 'SEM SALDO', '', 5, 0, '', 'PENDENTE'],
  ]);
  const lotes = new Aba('Lotes', [['VENDA', 'LOTE', 'ABA_CATALOGO'], [3, 'Colhedora JD', 'Lote 3']]);
  const abas: Record<string, Aba> = { Materiais: mat, Lotes: lotes };
  const props: Record<string, string> = { APPS_SCRIPT_KEY: KEY };
  const arquivos: string[] = [];
  const lidos: string[] = [];
  const ctx: Record<string, unknown> = {
    console: { ...console, error() {} },
    SpreadsheetApp: { getActive: () => ({ getSheetByName: (n: string) => abas[n] ?? null, insertSheet: (n: string) => (abas[n] = new Aba(n, [])) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props[k] ?? null, setProperty: (k: string, v: string) => { props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t: string) => ({ t, setMimeType() { return this; } }) },
    Utilities: {
      base64Decode: (s: string) => [...Buffer.from(s, 'base64')].map((b) => (b > 127 ? b - 256 : b)),
      base64Encode: (b: number[]) => Buffer.from(b.map((x) => x & 255)).toString('base64'),
      newBlob: (_b: number[], _t: string, nome: string) => ({ nome }),
      formatDate: () => '20260101-000000',
    },
    DriveApp: {
      getFolderById: () => ({ createFile: () => { const id = 'FILE' + 'X'.repeat(21) + arquivos.length; arquivos.push(id); return { getId: () => id }; } }),
      getFileById: (id: string) => { lidos.push(id); return { getBlob: () => ({ getContentType: () => 'image/jpeg', getBytes: () => [255, 216, 255, 1] }) }; },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(readFileSync('apps-script/Code.gs', 'utf8'), ctx);
  const chamar = (corpo: object) => JSON.parse((ctx.doPost as (e: unknown) => { t: string })({ postData: { contents: JSON.stringify({ key: KEY, ...corpo }) } }).t);
  const ler = () => chamar({ action: 'read' });
  return { chamar, ler, abas, mat, props, arquivos, lidos };
}
let A: ReturnType<typeof ambiente>;
beforeEach(() => { A = ambiente(); });

const foto = (o: object = {}) => ({ action: 'photo', materialId: '03-147', uploadId: 'u1', jpegBase64: jpeg, extra: true, ...o });

describe('foto EXTRA no Drive', () => {
  it('vai para a aba Fotos (criada com cabeçalho) e NÃO mexe em URL_IMAGEM', () => {
    const r = A.chamar(foto());
    expect(r.ok).toBe(true);
    expect(A.mat.v[1][8]).toBe(`https://drive.google.com/file/d/${DRIVE_A}/view`); // principal intacta
    const f = A.abas.Fotos;
    expect(f.v[0]).toEqual(['ID_MATERIAL', 'URL', 'DATA_HORA']);
    expect(f.v).toHaveLength(2);
    expect(f.v[1].slice(0, 2)).toEqual(['03-147', r.urlImagem]);
    expect(Object.prototype.toString.call(f.v[1][2])).toBe('[object Date]');
  });
  it('repetir o mesmo uploadId não cria outro arquivo nem outra linha', () => {
    const a = A.chamar(foto()); const b = A.chamar(foto());
    expect(b.urlImagem).toBe(a.urlImagem);
    expect(A.arquivos).toHaveLength(1);
    expect(A.abas.Fotos.v).toHaveLength(2);
  });
  it('várias fotos extras ficam na ordem em que foram tiradas e a leitura devolve todas', () => {
    const a = A.chamar(foto({ uploadId: 'u1' })); const b = A.chamar(foto({ uploadId: 'u2' }));
    const m = A.ler().materiais[0];
    expect(m.extras).toEqual([a.urlImagem, b.urlImagem]);
    expect(m.urlImagem).toContain(DRIVE_A);
    expect(A.ler().materiais[1].extras).toEqual([]); // outro material não recebe
  });
  it('sem o sinal "extra", a foto continua sendo a principal e não cria a aba Fotos', () => {
    const r = A.chamar(foto({ materialId: '03-157', extra: undefined }));
    expect(A.mat.v[2][8]).toBe(r.urlImagem);
    expect(A.abas.Fotos).toBeUndefined();
  });
  it('material inexistente é recusado sem criar a aba Fotos', () => {
    expect(A.chamar(foto({ materialId: '99-999' })).erro).toBe('falha_interna');
    expect(A.abas.Fotos).toBeUndefined();
    expect(A.arquivos).toHaveLength(0);
  });
});

describe('foto EXTRA no Blob (seturl)', () => {
  it('registra só URLs do nosso Blob e não repete a mesma URL', () => {
    expect(A.chamar({ action: 'seturl', materialId: '03-147', url: BLOB, extra: true }).ok).toBe(true);
    A.chamar({ action: 'seturl', materialId: '03-147', url: BLOB, extra: true });
    expect(A.abas.Fotos.v).toHaveLength(2);
    expect(A.mat.v[1][8]).toContain(DRIVE_A); // principal intacta
    expect(A.ler().materiais[0].extras).toEqual([BLOB]);
  });
  it('URL de fora é recusada', () => {
    for (const ruim of ['https://evil.example.com/a.jpg', 'http://abc.public.blob.vercel-storage.com/fotos/a/b.jpg'])
      expect(A.chamar({ action: 'seturl', materialId: '03-147', url: ruim, extra: true }).erro).toBe('dados_invalidos');
    expect(A.abas.Fotos).toBeUndefined();
  });
  it('sem "extra", seturl continua trocando a principal', () => {
    A.chamar({ action: 'seturl', materialId: '03-157', url: BLOB });
    expect(A.mat.v[2][8]).toBe(BLOB);
    expect(A.abas.Fotos).toBeUndefined();
  });
});

describe('leitura da imagem por índice', () => {
  const FOTO_B = 'B'.repeat(25);
  beforeEach(() => { A.abas.Fotos = new Aba('Fotos', [['ID_MATERIAL', 'URL', 'DATA_HORA'], ['03-147', `https://drive.google.com/file/d/${FOTO_B}/view`, new Date()], ['03-157', `https://drive.google.com/file/d/${'C'.repeat(25)}/view`, new Date()]]); });
  it('n=0 é a principal; n=1 é a 1ª extra DESTE material (não a de outro)', () => {
    expect(A.chamar({ action: 'image', materialId: '03-147', n: 0 }).ok).toBe(true);
    expect(A.chamar({ action: 'image', materialId: '03-147', n: 1 }).ok).toBe(true);
    expect(A.lidos).toEqual([DRIVE_A, FOTO_B]);
  });
  it('índice sem foto => sem_imagem; índice inválido => dados_invalidos', () => {
    expect(A.chamar({ action: 'image', materialId: '03-147', n: 2 }).erro).toBe('sem_imagem');
    for (const n of [-1, 1.5, 999, 'a']) expect(A.chamar({ action: 'image', materialId: '03-147', n }).erro).toBe('dados_invalidos');
  });
  it('só lê arquivo citado na planilha: URL que não é do Drive não abre nada', () => {
    A.abas.Fotos.v[1][1] = 'https://evil.example.com/x';
    expect(A.chamar({ action: 'image', materialId: '03-147', n: 1 }).erro).toBe('sem_imagem');
    expect(A.lidos).toEqual([]);
  });
});

describe('aba Fotos com problema', () => {
  it('sem o cabeçalho esperado, a leitura continua funcionando (sem extras)', () => {
    A.abas.Fotos = new Aba('Fotos', [['x', 'y'], ['03-147', 'u']]);
    const r = A.ler();
    expect(r.ok).toBe(true);
    expect(r.materiais[0].extras).toEqual([]);
  });
});

const soma = (o: object = {}) => ({ action: 'addqty', materialId: '03-157', requestId: 'r1', quantidade: 5, ...o });

describe('somar saldo', () => {
  it('soma ao que já existe, grava a célula QUANTIDADE e registra no Historico (8 colunas)', () => {
    const r = A.chamar(soma());
    expect(r).toEqual({ ok: true, somada: 5, anterior: 2, atual: 7 });
    expect(A.mat.v[2][5]).toBe(7);
    const h = A.abas.Historico;
    expect(h.v[0]).toEqual(['DATA_HORA', 'ID_MATERIAL', 'VENDA', 'LOTE', 'CODIGO', 'DESCRICAO', 'QTD_ANTERIOR', 'QTD_NOVA']);
    expect(h.v).toHaveLength(2);
    expect(h.v[1].slice(1)).toEqual(['03-157', 3, 'Colhedora JD', '308393', 'VALVULA', 2, 7]);
  });
  it('NÃO altera nenhuma outra coluna nem outra linha', () => {
    const antes = JSON.stringify(A.mat.v);
    A.chamar(soma());
    const depois = JSON.parse(JSON.stringify(A.mat.v));
    expect(depois[2][5]).toBe(7);
    depois[2][5] = 2;
    expect(JSON.stringify(depois)).toBe(antes);
  });
  it('repetir o mesmo requestId NÃO soma de novo (toque duplo, queda de rede)', () => {
    A.chamar(soma()); const b = A.chamar(soma());
    expect(A.mat.v[2][5]).toBe(7);
    expect(b).toEqual({ ok: true, somada: 5, anterior: 2, atual: 7 });
    expect(A.abas.Historico.v).toHaveLength(2);
  });
  it('outra soma (outro requestId) acumula e gera outra linha', () => {
    A.chamar(soma()); A.chamar(soma({ requestId: 'r2', quantidade: 1 }));
    expect(A.mat.v[2][5]).toBe(8);
    expect(A.abas.Historico.v.map((l) => l.slice(6))).toEqual([['QTD_ANTERIOR', 'QTD_NOVA'], [2, 7], [7, 8]]);
  });
  it('recupera queda no meio: o resultado já guardado para o requestId manda, mesmo que o cálculo desse outro valor', () => {
    A.props.qtys_r9 = JSON.stringify({ anterior: 2, atual: 7 }); // simulação: caiu depois de registrar a intenção, antes de gravar a célula
    const r = A.chamar(soma({ requestId: 'r9', quantidade: 6 })); // recalculando daria 8
    expect(A.mat.v[2][5]).toBe(7);
    expect(r.atual).toBe(7);
    expect(A.abas.Historico).toBeUndefined(); // o registro já tinha sido feito antes da queda; não duplica
  });
  it('aceita decimais (até 3 casas) e célula vazia conta como zero', () => {
    expect(A.chamar(soma({ quantidade: 1.5 })).atual).toBe(3.5);
    expect(A.chamar(soma({ materialId: '03-158', requestId: 'r3', quantidade: 4 })).atual).toBe(4);
  });
  it('célula QUANTIDADE com fórmula é recusada e nada é gravado', () => {
    A.mat.f[2][5] = 'R[0]C[1]*2';
    expect(A.chamar(soma()).erro).toBe('quantidade_formula');
    expect(A.abas.Historico).toBeUndefined();
    expect(A.mat.v[2][5]).toBe(2);
  });
  it('valores inválidos e total acima do limite são recusados sem gravar', () => {
    for (const q of [0, -3, NaN, '5', null, 1000001, 0.0001])
      expect(A.chamar(soma({ requestId: 'x' + String(q), quantidade: q })).erro).toBe('dados_invalidos');
    expect(A.chamar(soma({ requestId: 'rl', quantidade: 1000000 })).erro).toBe('limite_excedido');
    expect(A.mat.v[2][5]).toBe(2);
    expect(A.abas.Historico).toBeUndefined();
  });
  it('ID inexistente, ID/requestId inválidos e chave errada não gravam', () => {
    expect(A.chamar(soma({ materialId: '99-999' })).erro).toBe('falha_interna');
    expect(A.chamar(soma({ materialId: '../x' })).erro).toBe('dados_invalidos');
    expect(A.chamar(soma({ requestId: '' })).erro).toBe('dados_invalidos');
    expect(A.chamar(soma({ key: 'errada' })).erro).toBe('nao_autorizado');
    expect(A.abas.Historico).toBeUndefined();
  });
  it('texto do item que parece fórmula não vira fórmula no Historico', () => {
    A.mat.v[2][4] = '=IMPORTRANGE("x";"y")';
    A.chamar(soma());
    expect(String(A.abas.Historico.v[1][5])).not.toContain('#FORMULA');
  });
});

describe('versão do script', () => {
  it('informa o que sabe fazer (o site confere antes de gravar)', () => {
    expect(A.chamar({ action: 'recursos' })).toEqual({ ok: true, recursos: ['fotos_extras', 'somar_saldo'] });
    expect(A.chamar({ action: 'recursos', key: 'errada' }).erro).toBe('nao_autorizado'); // exige a chave
  });
});

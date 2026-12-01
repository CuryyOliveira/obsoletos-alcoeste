/** Lê o que o conferente digitou. "" => null (manter a original); "4,5" => 4.5; "1.000" => 1000; inválido => NaN. */
export function lerQuantidade(txt: string): number | null {
  const t = txt.trim().replace(/\s/g, '');
  if (t === '') return null;
  let n: string;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) n = t.replace(/\./g, '').replace(',', '.'); // 1.000 ou 1.000,5
  else if (/^\d+([.,]\d+)?$/.test(t)) n = t.replace(',', '.');
  else return NaN;
  const v = Number(n);
  return Number.isFinite(v) && v <= 1_000_000 && Math.round(v * 1000) === v * 1000 ? v : NaN;
}

/** Número para exibir ao usuário: vírgula decimal ("4,5"). */
export const fmtQtd = (n: number) => String(n).replace('.', ',');

/** Quantidade a SOMAR digitada: null = vazio; NaN = inválida (inclui zero e negativos); senão o número (> 0). */
export function lerSoma(txt: string): number | null {
  const q = lerQuantidade(txt);
  if (q === null) return null;
  return Number.isNaN(q) || q <= 0 ? NaN : q;
}

/** Saldo depois de somar, sem ruído de ponto flutuante (3 casas). */
export const somarSaldo = (atual: number, soma: number) => Math.round((atual + soma) * 1000) / 1000;

import { ehUrlBlob } from './blob.js';
import type { Lote, Material } from './types.js';

/**
 * REGRA DE PUBLICAÇÃO (decisão 3A): um lote é público se existe na aba LOTES.
 * Uma foto é pública só se o material a tem: a principal (URL_IMAGEM) e as extras (aba Fotos). A página do lote mostra TODAS.
 * Campos públicos: nome do lote, quantidades, descrição, foto. NUNCA código nem IDs de planilha.
 * Acesso: só com o link assinado do próprio lote (server/links.ts); não há lista pública nem navegação entre lotes.
 */
export interface PublicLoteDetalhe {
  numero: number;
  nome: string;
  totalItens: number;
  totalPecas: number;
  materiais: { descricao: string; quantidade: number; fotos: string[] }[];
}

export interface FotoRef {
  idx: number; // 0 = principal (URL_IMAGEM); k = k-ésima extra (aba Fotos)
  url: string;
}

/** Todas as fotos do material, principal primeiro; `idx` identifica a foto no proxy /api/img. */
export function listarFotos(m: Pick<Material, 'urlImagem' | 'extras'>): FotoRef[] {
  const r: FotoRef[] = [];
  if (m.urlImagem) r.push({ idx: 0, url: m.urlImagem });
  (m.extras ?? []).forEach((url, i) => { if (url) r.push({ idx: i + 1, url }); });
  return r;
}

/** URL da foto (por índice) ou null se o material não a tem. */
export function urlDaFoto(m: Pick<Material, 'urlImagem' | 'extras'>, idx: number): string | null {
  return listarFotos(m).find((f) => f.idx === idx)?.url ?? null;
}

/** `token` é o do próprio lote; entra no endereço das fotos servidas pelo proxy. Não existe listagem pública de lotes. */
export function detalhePublico(numero: number, lotes: Lote[], materiais: Material[], token: string): PublicLoteDetalhe | null {
  const lote = lotes.find((l) => l.numero === numero);
  if (!lote) return null;
  const ms = materiais.filter((m) => m.lote === numero);
  return {
    numero: lote.numero,
    nome: lote.nome,
    totalItens: ms.length,
    totalPecas: ms.reduce((s, m) => s + m.quantidade, 0),
    materiais: ms.map((m) => ({
      descricao: m.descricao,
      quantidade: m.quantidade,
      // Blob: URL direta e impossível de adivinhar (uuid no caminho). Drive: via proxy /api/img, que exige o token do lote.
      fotos: listarFotos(m).map((f) =>
        ehUrlBlob(f.url) ? f.url : `/api/img?m=${encodeURIComponent(m.id)}&i=${f.idx}&t=${encodeURIComponent(token)}`),
    })),
  };
}

/** O proxy de imagem só serve materiais que pertencem a um lote publicado. */
export function fotoPublica(id: string, lotes: Lote[], materiais: Material[]): boolean {
  const m = materiais.find((x) => x.id === id);
  return !!m && listarFotos(m).length > 0 && lotes.some((l) => l.numero === m.lote);
}

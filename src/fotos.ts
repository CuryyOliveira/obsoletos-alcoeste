import type { Material } from './api';

export interface FotoAdmin {
  idx: number; // 0 = principal; k = k-ésima extra
  src: string; // endereço para exibir
}

const ehBlob = (u: string) => /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/fotos\/[\w.-]+\/[\w.-]+\.jpg$/.test(u);

/** Todas as fotos do item para o administrador (principal primeiro). Blob: direto; Drive: pelo proxy (sessão do admin). */
export function fotosDoItem(m: Pick<Material, 'id' | 'urlImagem' | 'extras'>): FotoAdmin[] {
  const lista: { idx: number; url: string }[] = [];
  if (m.urlImagem) lista.push({ idx: 0, url: m.urlImagem });
  (m.extras ?? []).forEach((url, i) => { if (url) lista.push({ idx: i + 1, url }); });
  return lista.map(({ idx, url }) => ({
    idx,
    // o final da URL entra como versão: foto trocada => endereço novo => o navegador não reaproveita a antiga
    src: ehBlob(url) ? url : `/api/img?m=${encodeURIComponent(m.id)}&i=${idx}&v=${encodeURIComponent(url.slice(-24))}`,
  }));
}

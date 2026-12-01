import type { DataSource, Lote, Material, Recurso } from './types.js';

interface Resposta {
  ok: boolean;
  erro?: string;
  [k: string]: unknown;
}

/** Fonte de dados real: Google Planilhas + Drive via Apps Script publicado na conta do proprietário. */
export function createAppsScript(url: string, key: string, fetchImpl: typeof fetch = fetch): DataSource {
  async function chamar(corpo: Record<string, unknown>): Promise<Resposta> {
    let r: Response;
    try {
      r = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // evita preflight; Apps Script lê o corpo cru
        body: JSON.stringify({ ...corpo, key }),
        redirect: 'follow',
        signal: AbortSignal.timeout(25_000),
      });
    } catch {
      throw new Error('Apps Script inacessível');
    }
    const texto = await r.text();
    let j: Resposta;
    try {
      j = JSON.parse(texto) as Resposta;
    } catch {
      throw new Error(`Apps Script respondeu algo inesperado (HTTP ${r.status})`);
    }
    if (!j.ok) throw new Error(`Apps Script: ${j.erro ?? 'erro desconhecido'}`);
    return j;
  }

  // lotes e materiais saem da mesma leitura; chamadas simultâneas compartilham uma só ida ao Apps Script
  let pendente: Promise<{ lotes: Lote[]; materiais: Material[] }> | null = null;
  function ler() {
    pendente ??= chamar({ action: 'read' })
      .then((j) => {
        if (!Array.isArray(j.lotes) || !Array.isArray(j.materiais)) throw new Error('Resposta de leitura inválida');
        // versões antigas do script não mandam `extras`: tratamos como "sem fotos extras"
        const materiais = (j.materiais as Material[]).map((m) => ({ ...m, extras: Array.isArray(m.extras) ? m.extras : [] }));
        return { lotes: j.lotes as Lote[], materiais };
      })
      .finally(() => {
        pendente = null;
      });
    return pendente;
  }

  // Só guardamos respostas POSITIVAS: assim que o proprietário publica a versão nova do script, o site passa a aceitar na hora.
  let recursos: { at: number; lista: string[] } | null = null;

  return {
    async suporta(recurso: Recurso) {
      if (recursos && Date.now() - recursos.at < 5 * 60_000 && recursos.lista.includes(recurso)) return true;
      try {
        const j = await chamar({ action: 'recursos' });
        const lista = Array.isArray(j.recursos) ? (j.recursos as string[]) : [];
        recursos = { at: Date.now(), lista };
        return lista.includes(recurso);
      } catch (e) {
        if (/acao_invalida/.test((e as Error).message)) return false; // script antigo não conhece nem a pergunta
        throw e;
      }
    },
    async listLotes() {
      return (await ler()).lotes;
    },
    async listMateriais() {
      return (await ler()).materiais;
    },
    async salvarFoto({ materialId, uploadId, jpeg, extra }) {
      const j = await chamar({ action: 'photo', materialId, uploadId, jpegBase64: jpeg.toString('base64'), extra: extra === true });
      if (typeof j.urlImagem !== 'string') throw new Error('Resposta de gravação inválida');
      return { urlImagem: j.urlImagem };
    },
    async adicionarMaterial(input) {
      const j = await chamar({ action: 'add', ...input });
      if (typeof j.id !== 'string') throw new Error('Resposta de criação inválida');
      return { id: j.id };
    },
    async excluirMaterial({ materialId }) {
      await chamar({ action: 'delete', materialId });
    },
    async criarLote(input) {
      const j = await chamar({ action: 'addlote', ...input });
      if (typeof j.numero !== 'number') throw new Error('Resposta de criação de lote inválida');
      const aba = j.aba === 'criada' || j.aba === 'existente' ? j.aba : 'sem_modelo';
      return { numero: j.numero, aba };
    },
    async alterarQuantidade({ materialId, quantidade, requestId }) {
      const j = await chamar({ action: 'qty', materialId, quantidade, requestId });
      if (typeof j.anterior !== 'number' || typeof j.atual !== 'number') throw new Error('Resposta de quantidade inválida');
      return { alterada: j.alterada === true, anterior: j.anterior, atual: j.atual };
    },
    async registrarUrl({ materialId, urlImagem, extra }) {
      await chamar({ action: 'seturl', materialId, url: urlImagem, extra: extra === true });
    },
    async somarQuantidade({ materialId, quantidade, requestId }) {
      const j = await chamar({ action: 'addqty', materialId, quantidade, requestId });
      if (typeof j.anterior !== 'number' || typeof j.atual !== 'number') throw new Error('Resposta de soma inválida');
      return { anterior: j.anterior, atual: j.atual };
    },
    async lerFoto(materialId, indice = 0) {
      try {
        const j = await chamar({ action: 'image', materialId, n: indice });
        if (typeof j.data !== 'string' || typeof j.contentType !== 'string') return null;
        return { contentType: j.contentType, data: Buffer.from(j.data, 'base64') };
      } catch (e) {
        if (/sem_imagem|id_inexistente/.test((e as Error).message)) return null;
        throw e;
      }
    },
  };
}

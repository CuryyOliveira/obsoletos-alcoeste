import type { VercelRequest, VercelResponse } from '@vercel/node';
import { exigirAdmin } from '../../server/auth.js';
import { getDataSource, invalidate, snapshot } from '../../server/datasource.js';
import { MSG_SCRIPT_DESATUALIZADO, salvarFotoMaterial } from '../../server/fotos.js';
import { idValido, parseJpegDataUrl, validarQuantidade, validarSoma } from '../../server/validate.js';

export const config = { api: { bodyParser: { sizeLimit: '5mb' } } };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).end();
  if (!exigirAdmin(req, res)) return;
  const { materialId, uploadId, imagem, quantidade, extra, somar } = req.body ?? {};
  const jpeg = parseJpegDataUrl(imagem);
  if (!idValido(materialId) || !idValido(uploadId) || !jpeg)
    return res.status(400).json({ erro: 'Dados inválidos. Use uma imagem JPEG de até 3 MB.' });
  const q = validarQuantidade(quantidade);
  if ('erro' in q) return res.status(400).json({ erro: q.erro });
  // Saldo a SOMAR junto com a foto (2ª conferência). Opcional.
  const s = somar === undefined || somar === null ? { valor: null } : validarSoma(somar);
  if ('erro' in s) return res.status(400).json({ erro: s.erro });
  try {
    const { materiais } = await snapshot(); // o Apps Script revalida o ID ao gravar; não precisa reler a planilha inteira aqui
    const material = materiais.find((m) => m.id === materialId);
    if (!material) return res.status(404).json({ erro: 'Material não encontrado.' });
    // Foto ADICIONAL só vale se o item já tem a principal; senão esta passa a ser a principal.
    const ehExtra = extra === true && !!material.urlImagem;
    // Script do Google desatualizado: uma foto "extra" seria gravada como TROCA da principal. Recusa antes de gravar qualquer coisa.
    if (ehExtra && !(await getDataSource().suporta('fotos_extras'))) return res.status(409).json({ erro: MSG_SCRIPT_DESATUALIZADO });
    if (s.valor !== null && !(await getDataSource().suporta('somar_saldo'))) return res.status(409).json({ erro: MSG_SCRIPT_DESATUALIZADO });
    const r = await salvarFotoMaterial(getDataSource(), material, uploadId, jpeg, { extra: ehExtra });
    // Quantidade confirmada pelo conferente: só mexe na planilha se for diferente da que o site mostrava.
    // O uploadId serve de requestId: repetir o envio não duplica a foto nem o registro no Historico.
    let qtd: { anterior: number; atual: number } | null = null;
    if (!ehExtra && q.valor !== null && q.valor !== material.quantidade) {
      try {
        const a = await getDataSource().alterarQuantidade({ materialId, quantidade: q.valor, requestId: uploadId });
        if (a.alterada) qtd = { anterior: a.anterior, atual: a.atual };
      } catch (e) {
        invalidate();
        console.error('admin/foto quantidade', (e as Error).message);
        return res.status(502).json({ erro: 'A foto foi salva, mas a quantidade NÃO foi alterada. Toque em tentar novamente: nada será duplicado.' });
      }
    }
    // Saldo somado: o uploadId (+ sufixo) é o requestId, então repetir o envio NUNCA soma duas vezes.
    let soma: { anterior: number; atual: number } | null = null;
    if (s.valor !== null) {
      try {
        soma = await getDataSource().somarQuantidade({ materialId, quantidade: s.valor, requestId: `${uploadId}-soma` });
      } catch (e) {
        invalidate();
        console.error('admin/foto soma', (e as Error).message);
        return res.status(502).json({ erro: 'A foto foi salva, mas o saldo NÃO foi somado. Toque em tentar novamente: nada será duplicado.' });
      }
    }
    invalidate();
    res.status(200).json({ ok: true, extra: ehExtra, soma, quantidade: qtd, urlImagem: r.urlImagem.startsWith('data:') ? null : r.urlImagem });
  } catch (e) {
    console.error('admin/foto', (e as Error).message);
    if (/acao_invalida/.test((e as Error).message)) return res.status(409).json({ erro: MSG_SCRIPT_DESATUALIZADO });
    res.status(502).json({ erro: 'Falha ao salvar. Toque em tentar novamente: não será duplicado.' });
  }
}

import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, type Material } from '../api';
import { useAsync } from '../useAsync';
import { Estado } from '../components/Estado';
import { novoUploadId, reduzirImagem } from '../imagem';
import { fmtQtd, lerQuantidade, lerSoma } from '../quantidade';
import { fotosDoItem } from '../fotos';
import { SomarSaldo } from '../components/SomarSaldo';

export default function AdminFoto() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  // O item chega pronto da lista (router state): a tela abre na hora e a releitura roda em segundo plano, sem forçar a planilha.
  const doEstado = (useLocation().state as { m?: Material } | null)?.m;
  const fresco = useRef(false); // depois de salvar, a próxima leitura é "fresca" (outra instância do servidor pode estar defasada)
  const { data, error, loading, reload } = useAsync(() => api.materiais(fresco.current), [id]);
  const [previa, setPrevia] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // Confirmação da quantidade antes de gravar a foto: 'qtd' = conferente informa; 'diff' = confirma a quantidade diferente da original.
  const [etapa, setEtapa] = useState<'qtd' | 'diff' | null>(null);
  const [qtdTxt, setQtdTxt] = useState('');
  const [erroQtd, setErroQtd] = useState('');
  // 2ª foto em diante: foto ADICIONAL (a principal fica). "Substituir" volta ao fluxo antigo (troca a principal + confirma Qtd.).
  const [substituir, setSubstituir] = useState(false);
  const [ver, setVer] = useState(0); // foto exibida em tamanho grande; -1 = a última
  const [somarTxt, setSomarTxt] = useState('');
  const [erroSoma, setErroSoma] = useState('');
  const [excluindo, setExcluindo] = useState(false);
  const [erroExcluir, setErroExcluir] = useState('');
  const uploadId = useRef(novoUploadId()); // mesmo id em novas tentativas => sem duplicar
  const cam = useRef<HTMLInputElement>(null);
  const gal = useRef<HTMLInputElement>(null);
  useEffect(() => { uploadId.current = novoUploadId(); setEtapa(null); }, [previa]);

  const m = data?.materiais.find((x) => x.id === id) ?? (doEstado?.id === id ? doEstado : undefined);
  const fotos = m ? fotosDoItem(m) : [];
  const extra = !!m?.urlImagem && !substituir; // item que já tem foto: a nova é adicional
  const idxVer = fotos.length === 0 ? 0 : ver < 0 ? fotos.length - 1 : Math.min(ver, fotos.length - 1);

  async function escolher(f?: File) {
    if (!f) return;
    setMsg(null);
    try { setPrevia(await reduzirImagem(f)); }
    catch { setMsg({ tipo: 'erro', texto: 'Não foi possível ler esta imagem. Escolha outra.' }); }
  }
  function pedirQuantidade() {
    if (!m) return;
    setMsg(null); setErroQtd(''); setQtdTxt(fmtQtd(m.quantidade)); setEtapa('qtd');
  }
  /** O conferente confirmou o campo Qtd.: igual/vazio => salva direto; diferente => pede nova confirmação. */
  function confirmarQuantidade() {
    if (!m) return;
    const q = lerQuantidade(qtdTxt);
    if (q !== null && Number.isNaN(q)) { setErroQtd('Quantidade inválida. Digite um número (zero é permitido).'); return; }
    if (q === null || q === m.quantidade) { void salvar(null); return; }
    setErroQtd(''); setEtapa('diff');
  }
  async function salvar(quantidade: number | null) {
    if (!previa || !m) return;
    setBusy(true); setMsg(null);
    try {
      const r = await api.foto(m.id, uploadId.current, previa, { quantidade });
      setMsg({
        tipo: 'ok',
        texto: r.quantidade
          ? `Foto salva! Quantidade alterada de ${fmtQtd(r.quantidade.anterior)} para ${fmtQtd(r.quantidade.atual)}.`
          : 'Foto salva com sucesso!',
      });
      setPrevia(null); setSubstituir(false);
      fresco.current = true;
      reload();
    } catch (e) { setMsg({ tipo: 'erro', texto: (e as Error).message }); }
    setBusy(false);
  }
  /** Foto adicional, com saldo opcional a somar na mesma operação. */
  async function salvarExtra() {
    if (!previa || !m) return;
    const s = lerSoma(somarTxt);
    if (s !== null && Number.isNaN(s)) { setErroSoma('Digite um número maior que zero ou deixe em branco.'); return; }
    setBusy(true); setMsg(null); setErroSoma('');
    try {
      const r = await api.foto(m.id, uploadId.current, previa, { extra: true, somar: s });
      setMsg({
        tipo: 'ok',
        texto: (r.extra ? 'Foto adicional salva!' : 'Foto salva com sucesso!') +
          (r.soma ? ` Saldo somado: ${fmtQtd(r.soma.anterior)} + ${fmtQtd(s ?? 0)} = ${fmtQtd(r.soma.atual)}.` : ''),
      });
      setPrevia(null); setSomarTxt(''); setVer(-1);
      fresco.current = true;
      reload();
    } catch (e) { setMsg({ tipo: 'erro', texto: (e as Error).message }); }
    setBusy(false);
  }

  async function excluir() {
    if (!m) return;
    setBusy(true); setErroExcluir('');
    try {
      await api.excluirMaterial(m.id);
      nav(`/admin/materiais?lote=${m.lote}`);
    } catch (e) { setErroExcluir((e as Error).message); setBusy(false); }
  }

  return (
    <main className="page estreita">
      <Link className="voltar" to={m ? `/admin/materiais?lote=${m.lote}` : '/admin/materiais'}>← Lista</Link>
      <Estado loading={loading && !m} error={m ? null : error} onRetry={reload}>
        {!m ? <p className="aviso">Material não encontrado.</p> : (
          <>
            <h1>{m.descricao}</h1>
            <p>{m.codigo} · Lote {m.lote} · Quantidade {m.quantidade}</p>
            {previa ? (
              <img className="previa" src={previa} alt="Prévia da nova foto" />
            ) : fotos.length > 0 ? (
              <img className="previa" src={fotos[idxVer].src} alt={`Foto ${idxVer + 1} de ${fotos.length}`} />
            ) : <div className="previa vazio">Sem foto</div>}
            {!previa && fotos.length > 1 && (
              <>
                <p>{fotos.length} fotos neste item (a 1ª é a principal). Toque para ver:</p>
                <div className="tira" aria-label="Fotos do item">
                  {fotos.map((f, i) => (
                    <button key={f.idx} className={i === idxVer ? 'atual' : ''} aria-label={`Ver foto ${i + 1}`} onClick={() => setVer(i)}>
                      <img src={f.src} alt="" loading="lazy" decoding="async" />
                    </button>
                  ))}
                </div>
              </>
            )}
            {msg && <p className={msg.tipo === 'ok' ? 'ok' : 'erro'} role="status">{msg.texto}</p>}
            {previa && extra ? (
              <div className="aviso" role="group" aria-label="Foto adicional">
                <strong>Foto adicional deste item</strong>
                <p>A foto principal continua como está; esta entra junto, e a página do lote mostra todas.</p>
                <label>Somar ao saldo (opcional)
                  <input inputMode="decimal" value={somarTxt} disabled={busy} placeholder="Ex.: 5 — deixe em branco para não somar"
                    onChange={(e) => { setSomarTxt(e.target.value); setErroSoma(''); }} />
                </label>
                {(() => {
                  const s = lerSoma(somarTxt);
                  return s !== null && !Number.isNaN(s)
                    ? <p>Saldo: <strong>{fmtQtd(m.quantidade)} + {fmtQtd(s)} = {fmtQtd(Math.round((m.quantidade + s) * 1000) / 1000)}</strong> (fica registrado na aba Historico)</p>
                    : <p>Saldo atual: <strong>{fmtQtd(m.quantidade)}</strong></p>;
                })()}
                {erroSoma && <p className="erro" role="alert">{erroSoma}</p>}
                <div className="acoes">
                  <button className="btn primario grande" onClick={salvarExtra} disabled={busy}>{busy ? 'Salvando…' : 'Salvar foto adicional'}</button>
                  <button className="btn grande" onClick={() => { setPrevia(null); setMsg(null); setErroSoma(''); }} disabled={busy}>Cancelar</button>
                </div>
              </div>
            ) : previa && etapa === 'qtd' ? (
              <div className="aviso" role="group" aria-label="Confirmar quantidade">
                <label>
                  <strong>Confirme a quantidade (Qtd.)</strong>
                  <input inputMode="decimal" value={qtdTxt} autoFocus disabled={busy}
                    onChange={(e) => { setQtdTxt(e.target.value); setErroQtd(''); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') confirmarQuantidade(); }} />
                </label>
                <p>Quantidade na lista: <strong>{fmtQtd(m.quantidade)}</strong>. Se estiver diferente, digite a quantidade correta. Zero é permitido.</p>
                {erroQtd && <p className="erro" role="alert">{erroQtd}</p>}
                <div className="acoes">
                  <button className="btn primario grande" onClick={confirmarQuantidade} disabled={busy}>{busy ? 'Salvando…' : 'Confirmar e salvar foto'}</button>
                  <button className="btn grande" onClick={() => setEtapa(null)} disabled={busy}>Voltar</button>
                </div>
              </div>
            ) : previa && etapa === 'diff' ? (
              <div className="aviso erro" role="alertdialog" aria-label="Confirmar nova quantidade">
                <p><strong>Alterar a quantidade de {fmtQtd(m.quantidade)} para {fmtQtd(lerQuantidade(qtdTxt) ?? m.quantidade)}?</strong></p>
                <p>A nova quantidade substitui a original na planilha (aba Materiais) e no site, e a troca fica registrada na aba Historico.</p>
                <div className="acoes">
                  <button className="btn primario grande" onClick={() => salvar(lerQuantidade(qtdTxt))} disabled={busy}>{busy ? 'Salvando…' : 'Sim, alterar e salvar foto'}</button>
                  <button className="btn grande" onClick={() => setEtapa('qtd')} disabled={busy}>Corrigir</button>
                </div>
              </div>
            ) : previa ? (
              <div className="acoes">
                <button className="btn primario grande" onClick={pedirQuantidade} disabled={busy}>Salvar foto</button>
                <button className="btn grande" onClick={() => { setPrevia(null); setMsg(null); }} disabled={busy}>Cancelar</button>
              </div>
            ) : (
              <div className="acoes">
                <button className="btn primario grande" onClick={() => cam.current?.click()}>{extra ? '📷 Adicionar outra foto' : '📷 Tirar foto'}</button>
                <button className="btn grande" onClick={() => gal.current?.click()}>{extra ? '🖼️ Outra foto da galeria' : '🖼️ Escolher da galeria'}</button>
                {extra && <button className="link" onClick={() => setSubstituir(true)}>Substituir a foto principal</button>}
                {m.urlImagem && substituir && <button className="link" onClick={() => setSubstituir(false)}>Voltar a adicionar outra foto</button>}
                {msg?.tipo === 'ok' && <button className="btn grande" onClick={() => nav(`/admin/materiais?lote=${m.lote}`)}>Voltar à lista</button>}
              </div>
            )}
            <input ref={cam} type="file" accept="image/*" capture="environment" hidden
              onChange={(e) => { escolher(e.target.files?.[0]); e.target.value = ''; }} />
            <input ref={gal} type="file" accept="image/*" hidden
              onChange={(e) => { escolher(e.target.files?.[0]); e.target.value = ''; }} />
            <hr />
            <SomarSaldo id={m.id} quantidade={m.quantidade} onSomado={() => { setMsg(null); fresco.current = true; reload(); }} />
            <hr />
            {!excluindo ? (
              <button className="btn perigo" onClick={() => setExcluindo(true)} disabled={busy}>Excluir item</button>
            ) : (
              <div className="aviso erro" role="alertdialog" aria-label="Confirmar exclusão">
                <p><strong>Excluir "{m.descricao}"?</strong></p>
                <p>O item sai da lista e do site e é movido para a aba <em>Excluidos</em> da planilha, de onde pode ser recuperado. As fotos não são apagadas.</p>
                {erroExcluir && <p role="alert">{erroExcluir}</p>}
                <div className="acoes">
                  <button className="btn perigo grande" onClick={excluir} disabled={busy}>{busy ? 'Excluindo…' : 'Sim, excluir'}</button>
                  <button className="btn grande" onClick={() => { setExcluindo(false); setErroExcluir(''); }} disabled={busy}>Cancelar</button>
                </div>
              </div>
            )}
          </>
        )}
      </Estado>
    </main>
  );
}

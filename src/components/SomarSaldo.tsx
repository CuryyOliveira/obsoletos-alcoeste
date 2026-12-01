import { useRef, useState } from 'react';
import { api } from '../api';
import { novoUploadId } from '../imagem';
import { fmtQtd, lerSoma, somarSaldo } from '../quantidade';

/** Soma ao saldo do item (2ª conferência). Confirma antes; o requestId só muda após sucesso, então tentar de novo não soma em dobro. */
export function SomarSaldo({ id, quantidade, onSomado }: { id: string; quantidade: number; onSomado: () => void }) {
  const [txt, setTxt] = useState('');
  const [etapa, setEtapa] = useState<'form' | 'confirmar'>('form');
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const requestId = useRef(novoUploadId());

  const v = lerSoma(txt);
  const valido = v !== null && !Number.isNaN(v);
  const novo = valido ? somarSaldo(quantidade, v) : null;

  async function somar() {
    if (!valido) return;
    setBusy(true); setErro('');
    try {
      const r = await api.somarSaldo(id, v, requestId.current);
      setOk(`Saldo somado: ${fmtQtd(r.anterior)} + ${fmtQtd(v)} = ${fmtQtd(r.atual)}. Registrado na aba Historico.`);
      requestId.current = novoUploadId();
      setTxt(''); setEtapa('form');
      onSomado();
    } catch (e) { setErro((e as Error).message); }
    setBusy(false);
  }

  return (
    <section className="aviso" aria-label="Somar saldo">
      <strong>Somar saldo</strong>
      <p>Saldo atual: <strong>{fmtQtd(quantidade)}</strong>. Use quando a conferência encontrar mais unidades: o valor é <em>somado</em> ao saldo, não substitui.</p>
      {etapa === 'form' ? (
        <>
          <label>Quantidade a somar
            <input inputMode="decimal" value={txt} disabled={busy} placeholder="Ex.: 5"
              onChange={(e) => { setTxt(e.target.value); setErro(''); setOk(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && valido) setEtapa('confirmar'); }} />
          </label>
          {txt.trim() !== '' && !valido && <p className="erro" role="alert">Digite um número maior que zero.</p>}
          {novo !== null && <p>Novo saldo: <strong>{fmtQtd(quantidade)} + {fmtQtd(v!)} = {fmtQtd(novo)}</strong></p>}
          {ok && <p className="ok" role="status">{ok}</p>}
          {erro && <p className="erro" role="alert">{erro}</p>}
          <div className="acoes">
            <button className="btn grande" disabled={!valido || busy} onClick={() => setEtapa('confirmar')}>Somar saldo</button>
          </div>
        </>
      ) : (
        <div role="alertdialog" aria-label="Confirmar soma de saldo">
          <p><strong>Somar {fmtQtd(v!)} ao saldo de {fmtQtd(quantidade)}? O novo saldo será {fmtQtd(novo!)}.</strong></p>
          <p>A soma fica registrada na aba Historico da planilha.</p>
          {erro && <p className="erro" role="alert">{erro}</p>}
          <div className="acoes">
            <button className="btn primario grande" onClick={somar} disabled={busy}>{busy ? 'Somando…' : 'Sim, somar'}</button>
            <button className="btn grande" onClick={() => { setEtapa('form'); setErro(''); }} disabled={busy}>Voltar</button>
          </div>
        </div>
      )}
    </section>
  );
}

import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ApiError, api } from '../api';
import { PARAM_LOTE } from '../rotas';
import { useAsync } from '../useAsync';
import { Estado } from '../components/Estado';
import { Galeria } from '../components/Galeria';

export default function LotePublico({ previa = false }: { previa?: boolean }) {
  const t = useParams()[PARAM_LOTE] ?? '';
  const { data, error, loading, reload } = useAsync(() => api.lote(t), [t]);
  const voltar = (useLocation().state as { voltar?: string } | null)?.voltar;
  const [galeria, setGaleria] = useState<{ fotos: string[]; i: number; titulo: string } | null>(null);

  if (error instanceof ApiError && error.status === 404)
    return (
      <main className="page">
        <div className="aviso"><h1>Lote não encontrado</h1>
          <p>Este link não é válido ou o lote ainda não foi publicado. Escaneie novamente o QR Code da caixa.</p></div>
      </main>
    );

  return (
    <main className="page">
      {voltar && <Link to={voltar} className="voltar">← Todos os lotes</Link>}
      <Estado loading={loading} error={error} onRetry={reload}>
        {data && (
          <>
            <header className="topo">
              <h1>Lote {data.numero} — {data.nome}</h1>
              <p>{data.totalItens} itens · {data.totalPecas} peças disponíveis</p>
            </header>
            <ul className="materiais">
              {data.materiais.map((m, i) => (
                <li key={i} className="material">
                  {m.fotos.length > 0 ? (
                    <button className="thumb" onClick={() => setGaleria({ fotos: m.fotos, i: 0, titulo: m.descricao })}
                      aria-label={m.fotos.length > 1 ? `Ver as ${m.fotos.length} fotos: ${m.descricao}` : `Ampliar foto: ${m.descricao}`}>
                      <img src={m.fotos[0]} alt={m.descricao} loading="lazy" decoding="async" />
                      {m.fotos.length > 1 && <span className="mais">+{m.fotos.length - 1}</span>}
                    </button>
                  ) : <div className="thumb vazio">sem foto</div>}
                  <div>
                    <strong>{m.descricao}</strong>
                    <span>Quantidade: {m.quantidade}</span>
                    {m.fotos.length > 1 && <span>{m.fotos.length} fotos · toque na foto para ver todas</span>}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Estado>
      {galeria && (
        <Galeria fotos={galeria.fotos} indice={galeria.i} titulo={galeria.titulo}
          onMudar={(i) => setGaleria({ ...galeria, i })} onFechar={() => setGaleria(null)} />
      )}
    </main>
  );
}

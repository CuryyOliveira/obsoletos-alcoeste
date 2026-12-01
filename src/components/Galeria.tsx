import { useEffect, useRef } from 'react';

/** Visualizador de TODAS as fotos de um material: setas, toque lateral (arrastar), teclado e miniaturas. */
export function Galeria({ fotos, indice, titulo, onMudar, onFechar }: {
  fotos: string[]; indice: number; titulo: string; onMudar: (i: number) => void; onFechar: () => void;
}) {
  const total = fotos.length;
  const x0 = useRef<number | null>(null);
  const ir = (n: number) => onMudar(((n % total) + total) % total);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFechar();
      else if (total > 1 && e.key === 'ArrowRight') ir(indice + 1);
      else if (total > 1 && e.key === 'ArrowLeft') ir(indice - 1);
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  });

  return (
    <div className="zoom galeria" role="dialog" aria-modal="true" aria-label={`Fotos: ${titulo}`} onClick={onFechar}
      onTouchStart={(e) => { x0.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        if (x0.current === null || total < 2) return;
        const dx = e.changedTouches[0].clientX - x0.current;
        x0.current = null;
        if (Math.abs(dx) > 50) ir(indice + (dx < 0 ? 1 : -1));
      }}>
      <p className="galeria-titulo">{titulo}{total > 1 && ` · foto ${indice + 1} de ${total}`}</p>
      <div className="galeria-palco" onClick={(e) => e.stopPropagation()}>
        {total > 1 && <button className="btn galeria-seta" aria-label="Foto anterior" onClick={() => ir(indice - 1)}>‹</button>}
        <img src={fotos[indice]} alt={`${titulo} — foto ${indice + 1} de ${total}`} />
        {total > 1 && <button className="btn galeria-seta" aria-label="Próxima foto" onClick={() => ir(indice + 1)}>›</button>}
      </div>
      {total > 1 && (
        <div className="tira galeria-tira" onClick={(e) => e.stopPropagation()}>
          {fotos.map((src, i) => (
            <button key={i} className={i === indice ? 'atual' : ''} aria-label={`Ver foto ${i + 1}`} onClick={() => onMudar(i)}>
              <img src={src} alt="" loading="lazy" decoding="async" />
            </button>
          ))}
        </div>
      )}
      <button className="btn" onClick={onFechar}>Fechar</button>
    </div>
  );
}

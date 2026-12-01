/** Entidades internas. Mapeamento: docs/mapeamento.md */
export interface Lote {
  numero: number; // aba LOTES, coluna C (identificador estável)
  nome: string; // aba LOTES, coluna B
}

export interface Material {
  id: string; // aba MATERIAIS, coluna A (ID_MATERIAL)
  codigo: string; // coluna D — só na área administrativa
  descricao: string; // coluna E
  quantidade: number; // coluna F
  urlImagem: string | null; // coluna I — foto principal
  extras: string[]; // fotos adicionais (aba Fotos), na ordem em que foram tiradas
  lote: number;
}

export interface NovoMaterial {
  lote: number;
  codigo: string;
  descricao: string;
  quantidade: number;
  requestId: string; // repetir o mesmo requestId não cria outro item
}

export interface NovoLote {
  numero: number;
  nome: string;
  requestId: string; // repetir o mesmo requestId não cria outro lote
}

export type Recurso = 'fotos_extras' | 'somar_saldo';

export interface DataSource {
  /** A fonte de dados publicada sabe fazer isto? (o script do Google pode estar numa versão antiga) */
  suporta(recurso: Recurso): Promise<boolean>;
  listLotes(): Promise<Lote[]>;
  listMateriais(): Promise<Material[]>;
  /** Grava a foto (Drive). Principal: URL na coluna I. `extra`: acrescenta à aba Fotos, sem mexer na principal. Idempotente por uploadId. */
  salvarFoto(input: { materialId: string; uploadId: string; jpeg: Buffer; extra?: boolean }): Promise<{ urlImagem: string }>;
  /** Só grava a URL (coluna URL_IMAGEM) de uma foto que já está hospedada em outro lugar (Blob). */
  registrarUrl(input: { materialId: string; urlImagem: string; extra?: boolean }): Promise<void>;
  /** Cria o material (ID gerado pelo script). Idempotente por requestId. */
  adicionarMaterial(input: NovoMaterial): Promise<{ id: string }>;
  /** Altera só a QUANTIDADE do material e registra na aba Historico. Idempotente por requestId. */
  alterarQuantidade(input: { materialId: string; quantidade: number; requestId: string }): Promise<{ alterada: boolean; anterior: number; atual: number }>;
  /** SOMA `quantidade` ao saldo atual e registra na aba Historico. Idempotente por requestId (repetir não soma de novo). */
  somarQuantidade(input: { materialId: string; quantidade: number; requestId: string }): Promise<{ anterior: number; atual: number }>;
  /** Cria um lote (número + nome) no fim da aba Lotes. Idempotente por requestId; recusa número já existente. */
  criarLote(input: NovoLote): Promise<{ numero: number; aba: 'criada' | 'existente' | 'sem_modelo' }>;
  /** Exclusão reversível: a linha vai para a aba Excluidos antes de sair de Materiais. */
  excluirMaterial(input: { materialId: string }): Promise<void>;
  /** Bytes de uma foto do material (para o proxy /api/img). indice 0 = principal; k = k-ésima foto extra. */
  lerFoto(materialId: string, indice?: number): Promise<{ contentType: string; data: Buffer } | null>;
}

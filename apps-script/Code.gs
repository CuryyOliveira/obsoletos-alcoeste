/**
 * Fotos Obsoletos — ponte entre o site (Vercel) e esta planilha + pasta do Drive.
 * Cole este arquivo em: Planilha > Extensões > Apps Script.
 * Roda com a SUA conta. A chave de acesso fica em Propriedades do script (APPS_SCRIPT_KEY), nunca neste código.
 *
 * O script só LÊ colunas do catálogo e só ESCREVE a célula URL_IMAGEM do material informado.
 * Nunca lê CUSTO MEDIO / VALOR TOTAL e nunca apaga nada.
 */
var FOLDER_ID = '1HcHurJLG1NjRB4O1jjG2y2VoDwkZ5N7e'; // pasta "FOTOS DO CATÁLOGO"
var ABA_MATERIAIS = 'Materiais';
var ABA_LOTES = 'Lotes';
var ABA_EXCLUIDOS = 'Excluidos';
var ABA_HISTORICO = 'Historico';
// O que ESTA versão do script sabe fazer. O site recusa operações que a versão publicada não conhece (evita gravar errado).
var RECURSOS = ['fotos_extras', 'somar_saldo'];
var ABA_FOTOS = 'Fotos'; // fotos EXTRAS de um material (a 1ª continua em URL_IMAGEM)
var ABA_MODELO_LOTE = 'Lote 1'; // aba-modelo (visão do comprador) copiada para cada lote novo
var MAX_BYTES = 3 * 1024 * 1024;
var MAX_IMG_BYTES = 12 * 1024 * 1024;
// Fotos hospedadas no Vercel Blob (lote 4 em diante): só este formato de URL é aceito.
var URL_BLOB = /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/fotos\/[\w.-]+\/[\w.-]+\.jpg$/;

function doGet() {
  return out({ ok: true, servico: 'fotos-obsoletos' }); // teste de vida; não devolve dados
}

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    var key = PropertiesService.getScriptProperties().getProperty('APPS_SCRIPT_KEY');
    if (!key || key.length < 20 || !iguais(String(req.key || ''), key)) return out({ ok: false, erro: 'nao_autorizado' });
    switch (req.action) {
      case 'read': return out(lerTudo());
      case 'photo': return out(salvarFoto(req));
      case 'image': return out(lerImagem(req));
      case 'seturl': return out(registrarUrl(req));
      case 'add': return out(adicionarMaterial(req));
      case 'delete': return out(excluirMaterial(req));
      case 'qty': return out(alterarQuantidade(req));
      case 'addqty': return out(somarQuantidade(req));
      case 'recursos': return out({ ok: true, recursos: RECURSOS }); // o site confere isto antes de gravar fotos extras / somar saldo
      case 'addlote': return out(criarLote(req));
      default: return out({ ok: false, erro: 'acao_invalida' });
    }
  } catch (err) {
    console.error(String(err && err.message));
    return out({ ok: false, erro: 'falha_interna' });
  }
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function iguais(a, b) {
  if (a.length !== b.length) return false;
  var r = 0;
  for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function norm(h) {
  return String(h).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();
}

/** Lê a aba pelo NOME do cabeçalho (linha 1), não pela letra da coluna. */
function tabela(nomeAba, obrigatorias) {
  var sh = SpreadsheetApp.getActive().getSheetByName(nomeAba);
  if (!sh) throw new Error('aba_ausente:' + nomeAba);
  var rng = sh.getDataRange();
  var v = rng.getValues();
  var d = rng.getDisplayValues(); // como a célula aparece na planilha (texto)
  var idx = {};
  for (var c = 0; c < v[0].length; c++) idx[norm(v[0][c])] = c;
  obrigatorias.forEach(function (n) {
    if (idx[n] === undefined) throw new Error('coluna_ausente:' + nomeAba + ':' + n);
  });
  return { sh: sh, v: v, d: d, idx: idx };
}

/**
 * Texto de uma célula de código. O Planilhas converte códigos como "5026-3" em DATA (ano 5026, mês março);
 * nesse caso devolvemos o código como aparece na planilha, ou o reconstruímos como "ano-mês" (sem zero à esquerda).
 */
function textoCodigo(bruto, exibido) {
  if (Object.prototype.toString.call(bruto) === '[object Date]') {
    var e = String(exibido).trim();
    if (/^\d{3,5}-\d{1,2}$/.test(e)) return e;
    return bruto.getFullYear() + '-' + (bruto.getMonth() + 1);
  }
  return String(bruto).trim();
}

function lerTudo() {
  var L = tabela(ABA_LOTES, ['VENDA', 'LOTE']);
  var lotes = [];
  for (var i = 1; i < L.v.length; i++) {
    var n = Number(L.v[i][L.idx['VENDA']]);
    var nome = String(L.v[i][L.idx['LOTE']]).trim();
    if (isFinite(n) && n > 0 && nome) lotes.push({ numero: n, nome: nome });
  }
  var M = tabela(ABA_MATERIAIS, ['ID_MATERIAL', 'VENDA', 'CODIGO', 'DESCRICAO', 'QUANTIDADE', 'URL_IMAGEM']);
  var materiais = [];
  var extras = lerFotosExtras();
  for (var j = 1; j < M.v.length; j++) {
    var r = M.v[j];
    var id = String(r[M.idx['ID_MATERIAL']]).trim();
    var lote = Number(r[M.idx['VENDA']]);
    if (!id || !isFinite(lote)) continue;
    var q = Number(r[M.idx['QUANTIDADE']]);
    var url = String(r[M.idx['URL_IMAGEM']]).trim();
    materiais.push({
      id: id,
      codigo: textoCodigo(r[M.idx['CODIGO']], M.d[j][M.idx['CODIGO']]),
      descricao: String(r[M.idx['DESCRICAO']]).trim(),
      quantidade: isFinite(q) ? q : 0,
      urlImagem: url || null,
      extras: extras[id] || [],
      lote: lote,
    });
  }
  return { ok: true, lotes: lotes, materiais: materiais };
}

/** Linha (1-based) do material; recusa se o ID não existir ou estiver duplicado. */
function achar(M, id) {
  var achados = [];
  for (var i = 1; i < M.v.length; i++) if (String(M.v[i][M.idx['ID_MATERIAL']]).trim() === id) achados.push(i + 1);
  if (achados.length !== 1) throw new Error('id_' + (achados.length ? 'duplicado' : 'inexistente'));
  return achados[0];
}

/** Aba auxiliar, criada na primeira vez que for preciso (cabeçalho na linha 1). */
function garantirAba(nome, cabecalho) {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(nome);
  if (!sh) {
    sh = ss.insertSheet(nome);
    sh.getRange(1, 1, 1, cabecalho.length).setValues([cabecalho]);
  }
  return sh;
}

/** URLs das fotos EXTRAS por ID_MATERIAL, na ordem em que foram tiradas. Aba ausente ou sem cabeçalho = sem extras. */
function lerFotosExtras() {
  var sh = SpreadsheetApp.getActive().getSheetByName(ABA_FOTOS);
  var mapa = {};
  if (!sh || sh.getLastRow() < 2) return mapa;
  var v = sh.getDataRange().getValues();
  var idx = {};
  for (var c = 0; c < v[0].length; c++) idx[norm(v[0][c])] = c;
  if (idx['ID_MATERIAL'] === undefined || idx['URL'] === undefined) {
    console.error('aba Fotos sem cabeçalho ID_MATERIAL/URL');
    return mapa;
  }
  for (var i = 1; i < v.length; i++) {
    var id = String(v[i][idx['ID_MATERIAL']]).trim();
    var url = String(v[i][idx['URL']]).trim();
    if (id && url) (mapa[id] = mapa[id] || []).push(url);
  }
  return mapa;
}

/** Acrescenta uma foto extra na aba Fotos. A mesma URL não entra duas vezes para o mesmo material. */
function anexarFoto(id, url) {
  var sh = garantirAba(ABA_FOTOS, ['ID_MATERIAL', 'URL', 'DATA_HORA']);
  if ((lerFotosExtras()[id] || []).indexOf(url) >= 0) return;
  var lin = sh.getLastRow() + 1;
  var cel = sh.getRange(lin, 1);
  cel.setNumberFormat('@');
  cel.setValue(id);
  sh.getRange(lin, 2).setValue(url);
  sh.getRange(lin, 3).setValue(new Date());
}

function salvarFoto(req) {
  var id = String(req.materialId || '');
  var up = String(req.uploadId || '');
  if (!/^[\w.-]{1,64}$/.test(id) || !/^[\w.-]{1,64}$/.test(up)) return { ok: false, erro: 'dados_invalidos' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var props = PropertiesService.getScriptProperties();
    var M = tabela(ABA_MATERIAIS, ['ID_MATERIAL', 'URL_IMAGEM']);
    var linha = achar(M, id);
    var url = props.getProperty('up_' + up); // mesmo uploadId => não cria outro arquivo
    if (!url) {
      var bytes = Utilities.base64Decode(String(req.jpegBase64 || ''));
      if (!bytes.length || bytes.length > MAX_BYTES) return { ok: false, erro: 'tamanho_invalido' };
      if ((bytes[0] & 255) !== 0xff || (bytes[1] & 255) !== 0xd8 || (bytes[2] & 255) !== 0xff) return { ok: false, erro: 'nao_jpeg' };
      var nome = id + '_' + Utilities.formatDate(new Date(), 'GMT', 'yyyyMMdd-HHmmss') + '.jpg';
      var file = DriveApp.getFolderById(FOLDER_ID).createFile(Utilities.newBlob(bytes, 'image/jpeg', nome));
      url = 'https://drive.google.com/file/d/' + file.getId() + '/view';
      props.setProperty('up_' + up, url); // grava ANTES da planilha: se a escrita falhar, a repetição reaproveita o arquivo
    }
    if (req.extra === true) anexarFoto(id, url); // foto adicional: não mexe em URL_IMAGEM
    else M.sh.getRange(linha, M.idx['URL_IMAGEM'] + 1).setValue(url);
    return { ok: true, urlImagem: url };
  } finally {
    lock.releaseLock();
  }
}

/** Só devolve a imagem do material informado (arquivo citado na própria planilha), nunca um arquivo arbitrário. */
function lerImagem(req) {
  var id = String(req.materialId || '');
  if (!/^[\w.-]{1,64}$/.test(id)) return { ok: false, erro: 'dados_invalidos' };
  var n = Number(req.n || 0); // 0 = foto principal (URL_IMAGEM); k = k-ésima foto extra (aba Fotos)
  if (!isFinite(n) || n < 0 || n % 1 || n > 200) return { ok: false, erro: 'dados_invalidos' };
  var M = tabela(ABA_MATERIAIS, ['ID_MATERIAL', 'URL_IMAGEM']);
  var linhaImg = achar(M, id);
  var url = n === 0 ? String(M.v[linhaImg - 1][M.idx['URL_IMAGEM']]).trim() : (lerFotosExtras()[id] || [])[n - 1] || '';
  var m = /(?:\/d\/|[?&]id=)([-\w]{20,})/.exec(url);
  if (!m) return { ok: false, erro: 'sem_imagem' };
  var blob = DriveApp.getFileById(m[1]).getBlob();
  var bytes = blob.getBytes();
  if (bytes.length > MAX_IMG_BYTES) return { ok: false, erro: 'imagem_grande' };
  return { ok: true, contentType: blob.getContentType(), data: Utilities.base64Encode(bytes) };
}

/** Grava SÓ a célula URL_IMAGEM do material, e só com URL do nosso Blob. */
function registrarUrl(req) {
  var id = String(req.materialId || '');
  var url = String(req.url || '');
  if (!/^[\w.-]{1,64}$/.test(id) || !URL_BLOB.test(url)) return { ok: false, erro: 'dados_invalidos' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var M = tabela(ABA_MATERIAIS, ['ID_MATERIAL', 'URL_IMAGEM']);
    var linhaUrl = achar(M, id);
    if (req.extra === true) anexarFoto(id, url);
    else M.sh.getRange(linhaUrl, M.idx['URL_IMAGEM'] + 1).setValue(url);
    return { ok: true, urlImagem: url };
  } finally {
    lock.releaseLock();
  }
}

function limpaTexto(v, max) {
  var t = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? '' : t;
}

function pad(n, w) {
  var t = String(n);
  while (t.length < w) t = '0' + t;
  return t;
}

/** Texto do usuário nunca vira fórmula: formato "texto simples" antes de gravar. */
function gravaTexto(range, valor) {
  range.setNumberFormat('@');
  range.setValue(valor);
}

/**
 * Cria um material no fim da aba Materiais. Gera o ID_MATERIAL ("NN-NNN", próximo número do lote, sem reaproveitar
 * IDs já usados nem os da aba Excluidos), copia as fórmulas da última linha preenchida (ex.: STATUS_FOTO) e é
 * idempotente por requestId.
 */
function adicionarMaterial(req) {
  var rid = String(req.requestId || '');
  var lote = Number(req.lote);
  var codigo = limpaTexto(req.codigo, 40);
  var desc = limpaTexto(req.descricao, 120);
  var qtd = Number(req.quantidade);
  if (!/^[\w.-]{1,64}$/.test(rid) || !isFinite(lote) || lote < 1 || lote % 1 || !codigo || !desc || !isFinite(qtd) || qtd < 1 || qtd > 1000000 || qtd % 1)
    return { ok: false, erro: 'dados_invalidos' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var props = PropertiesService.getScriptProperties();
    var feito = props.getProperty('add_' + rid);
    if (feito) return { ok: true, id: feito };
    var L = tabela(ABA_LOTES, ['VENDA', 'LOTE']);
    var nomeLote = null;
    for (var i = 1; i < L.v.length; i++) if (Number(L.v[i][L.idx['VENDA']]) === lote) nomeLote = String(L.v[i][L.idx['LOTE']]).trim();
    if (!nomeLote) return { ok: false, erro: 'lote_inexistente' };

    var M = tabela(ABA_MATERIAIS, ['ID_MATERIAL', 'VENDA', 'LOTE', 'CODIGO', 'DESCRICAO', 'QUANTIDADE']);
    var pref = pad(lote, 2) + '-';
    var usados = {};
    var max = 0;
    var ultima = 1;
    var anota = function (id) {
      if (!id) return;
      usados[id] = true;
      if (id.indexOf(pref) === 0) max = Math.max(max, parseInt(id.slice(pref.length), 10) || 0);
    };
    for (var j = 1; j < M.v.length; j++) {
      var id = String(M.v[j][M.idx['ID_MATERIAL']]).trim();
      if (id) { anota(id); ultima = j + 1; }
    }
    var ex = SpreadsheetApp.getActive().getSheetByName(ABA_EXCLUIDOS);
    if (ex && ex.getLastRow() > 1) {
      var cab = ex.getRange(1, 1, 1, ex.getLastColumn()).getValues()[0].map(norm);
      var c = cab.indexOf('ID_MATERIAL');
      if (c >= 0) ex.getRange(2, c + 1, ex.getLastRow() - 1, 1).getValues().forEach(function (r) { anota(String(r[0]).trim()); });
    }
    var n = max + 1;
    var novoId = pref + pad(n, 3);
    while (usados[novoId]) { n++; novoId = pref + pad(n, 3); }

    var linha = ultima + 1;
    var sh = M.sh;
    var nCols = M.v[0].length;
    var f = sh.getRange(ultima, 1, 1, nCols).getFormulasR1C1()[0];
    for (var k = 0; k < nCols; k++) if (f[k]) sh.getRange(linha, k + 1).setFormulaR1C1(f[k]);
    var col = function (nome) { return sh.getRange(linha, M.idx[nome] + 1); };
    gravaTexto(col('ID_MATERIAL'), novoId);
    col('VENDA').setValue(lote);
    gravaTexto(col('LOTE'), nomeLote);
    if (/^\d{1,15}$/.test(codigo)) col('CODIGO').setValue(Number(codigo)); else gravaTexto(col('CODIGO'), codigo);
    gravaTexto(col('DESCRICAO'), desc);
    col('QUANTIDADE').setValue(qtd);
    props.setProperty('add_' + rid, novoId);
    return { ok: true, id: novoId };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Exclusão REVERSÍVEL: copia a linha para a aba Excluidos (criada se não existir, com data/hora) e só então remove
 * da aba Materiais. Fotos no Drive/Blob não são apagadas.
 */
function excluirMaterial(req) {
  var id = String(req.materialId || '');
  if (!/^[\w.-]{1,64}$/.test(id)) return { ok: false, erro: 'dados_invalidos' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var M = tabela(ABA_MATERIAIS, ['ID_MATERIAL']);
    var linha = achar(M, id);
    var nCols = M.v[0].length;
    var ss = SpreadsheetApp.getActive();
    var ex = ss.getSheetByName(ABA_EXCLUIDOS);
    if (!ex) {
      ex = ss.insertSheet(ABA_EXCLUIDOS);
      ex.getRange(1, 1, 1, nCols + 1).setValues([M.v[0].concat(['EXCLUIDO_EM'])]);
    }
    var destino = ex.getLastRow() + 1;
    ex.getRange(destino, 1, 1, nCols + 1).setValues([M.v[linha - 1].concat([new Date()])]);
    if (String(ex.getRange(destino, M.idx['ID_MATERIAL'] + 1).getValue()).trim() !== id) throw new Error('arquivo_falhou');
    M.sh.deleteRow(linha);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Confirmação da quantidade pelo conferente: altera SÓ a célula QUANTIDADE do material e registra a troca na aba
 * Historico (criada se não existir). O valor anterior é lido da própria planilha, nunca informado pelo site.
 * Idempotente por requestId: repetir não duplica o registro. Se o valor já é igual, não grava nada.
 */
function alterarQuantidade(req) {
  var id = String(req.materialId || '');
  var rid = String(req.requestId || '');
  var qtd = req.quantidade;
  if (!/^[\w.-]{1,64}$/.test(id) || !/^[\w.-]{1,64}$/.test(rid) || typeof qtd !== 'number' || !isFinite(qtd) || qtd < 0 || qtd > 1000000 || Math.round(qtd * 1000) !== qtd * 1000)
    return { ok: false, erro: 'dados_invalidos' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var props = PropertiesService.getScriptProperties();
    var M = tabela(ABA_MATERIAIS, ['ID_MATERIAL', 'VENDA', 'LOTE', 'CODIGO', 'DESCRICAO', 'QUANTIDADE']);
    var linha = achar(M, id);
    var r = M.v[linha - 1];
    var anterior = Number(r[M.idx['QUANTIDADE']]);
    if (!isFinite(anterior)) anterior = 0; // célula vazia conta como 0
    if (anterior === qtd) return { ok: true, alterada: false, anterior: anterior, atual: qtd };
    if (!props.getProperty('qtyh_' + rid)) { // histórico ANTES da troca: nenhuma alteração fica sem registro
      escreverHistorico(M, r, id, anterior, qtd);
      props.setProperty('qtyh_' + rid, '1');
    }
    M.sh.getRange(linha, M.idx['QUANTIDADE'] + 1).setValue(qtd);
    return { ok: true, alterada: true, anterior: anterior, atual: qtd };
  } finally {
    lock.releaseLock();
  }
}

/** Uma linha na aba Historico (criada se não existir). Textos vindos da planilha nunca viram fórmula. */
function escreverHistorico(M, r, id, anterior, nova) {
  var ss = SpreadsheetApp.getActive();
  var h = ss.getSheetByName(ABA_HISTORICO);
  if (!h) {
    h = ss.insertSheet(ABA_HISTORICO);
    h.getRange(1, 1, 1, 8).setValues([['DATA_HORA', 'ID_MATERIAL', 'VENDA', 'LOTE', 'CODIGO', 'DESCRICAO', 'QTD_ANTERIOR', 'QTD_NOVA']]);
  }
  var lin = h.getLastRow() + 1;
  [2, 4, 5, 6].forEach(function (c) { h.getRange(lin, c).setNumberFormat('@'); });
  h.getRange(lin, 1).setValue(new Date());
  h.getRange(lin, 2).setValue(id);
  h.getRange(lin, 3).setValue(r[M.idx['VENDA']]);
  h.getRange(lin, 4).setValue(String(r[M.idx['LOTE']]).trim());
  h.getRange(lin, 5).setValue(String(r[M.idx['CODIGO']]).trim());
  h.getRange(lin, 6).setValue(String(r[M.idx['DESCRICAO']]).trim());
  h.getRange(lin, 7).setValue(anterior);
  h.getRange(lin, 8).setValue(nova);
}

/**
 * SOMA uma quantidade ao saldo atual do material (segunda conferência: "achei mais N"). O valor anterior é lido da
 * própria planilha; a soma e o novo total ficam na aba Historico. Idempotente por requestId: repetir NÃO soma de novo.
 * Recusa quando a célula QUANTIDADE é fórmula (não seria seguro sobrescrevê-la).
 */
function somarQuantidade(req) {
  var id = String(req.materialId || '');
  var rid = String(req.requestId || '');
  var soma = req.quantidade;
  if (!/^[\w.-]{1,64}$/.test(id) || !/^[\w.-]{1,64}$/.test(rid) || typeof soma !== 'number' || !isFinite(soma) || soma <= 0 || soma > 1000000 || Math.round(soma * 1000) !== soma * 1000)
    return { ok: false, erro: 'dados_invalidos' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var props = PropertiesService.getScriptProperties();
    var M = tabela(ABA_MATERIAIS, ['ID_MATERIAL', 'VENDA', 'LOTE', 'CODIGO', 'DESCRICAO', 'QUANTIDADE']);
    var linha = achar(M, id);
    var cel = M.sh.getRange(linha, M.idx['QUANTIDADE'] + 1);
    var feito = props.getProperty('qtys_' + rid);
    if (feito) { // repetição (ex.: queda de rede depois de somar): reaplica o MESMO resultado, nunca soma outra vez
      var antes = JSON.parse(feito);
      cel.setValue(antes.atual);
      return { ok: true, somada: soma, anterior: antes.anterior, atual: antes.atual };
    }
    if (cel.getFormula && cel.getFormula()) return { ok: false, erro: 'quantidade_formula' };
    var r = M.v[linha - 1];
    var anterior = Number(r[M.idx['QUANTIDADE']]);
    if (!isFinite(anterior)) anterior = 0; // célula vazia conta como 0
    var atual = Math.round((anterior + soma) * 1000) / 1000;
    if (atual > 1000000) return { ok: false, erro: 'limite_excedido' };
    escreverHistorico(M, r, id, anterior, atual); // registro ANTES da alteração
    props.setProperty('qtys_' + rid, JSON.stringify({ anterior: anterior, atual: atual })); // intenção gravada antes de mexer na célula
    cel.setValue(atual);
    return { ok: true, somada: soma, anterior: anterior, atual: atual };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Cria um lote no fim da aba Lotes: VENDA (número), LOTE (nome) e ABA_CATALOGO ("Lote N"). As demais colunas
 * (URL_CATALOGO, QR_CODE, QR_ABRIR…) recebem as FÓRMULAS da última linha preenchida, se houver.
 * Também cria a aba "Lote N" (visão do comprador) como cópia da aba-modelo, trocando só o número em B1.
 * Recusa número já existente e é idempotente por requestId. Nunca altera nem apaga linhas existentes.
 */
function criarLote(req) {
  var rid = String(req.requestId || '');
  var numero = Number(req.numero);
  var nome = limpaTexto(req.nome, 60);
  if (!/^[\w.-]{1,64}$/.test(rid) || !isFinite(numero) || numero < 1 || numero > 999999 || numero % 1 || !nome)
    return { ok: false, erro: 'dados_invalidos' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var props = PropertiesService.getScriptProperties();
    var feito = props.getProperty('lote_' + rid);
    if (feito) return { ok: true, numero: Number(feito), aba: garantirAbaLote(Number(feito)) };
    var L = tabela(ABA_LOTES, ['VENDA', 'LOTE']);
    var ultima = 1;
    for (var i = 1; i < L.v.length; i++) {
      var v = L.v[i][L.idx['VENDA']];
      if (String(v).trim() === '') continue;
      if (Number(v) === numero) return { ok: false, erro: 'lote_existente' };
      ultima = i + 1;
    }
    var sh = L.sh;
    var linha = ultima + 1;
    var nCols = L.v[0].length;
    if (ultima > 1) {
      var f = sh.getRange(ultima, 1, 1, nCols).getFormulasR1C1()[0];
      for (var k = 0; k < nCols; k++) if (f[k]) sh.getRange(linha, k + 1).setFormulaR1C1(f[k]);
    }
    sh.getRange(linha, L.idx['VENDA'] + 1).setValue(numero);
    gravaTexto(sh.getRange(linha, L.idx['LOTE'] + 1), nome);
    if (L.idx['ABA_CATALOGO'] !== undefined) gravaTexto(sh.getRange(linha, L.idx['ABA_CATALOGO'] + 1), 'Lote ' + numero);
    props.setProperty('lote_' + rid, String(numero));
    return { ok: true, numero: numero, aba: garantirAbaLote(numero) };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Cria a aba "Lote N" copiando a aba-modelo (formatação e fórmulas) e informando o número do lote em B1.
 * Não sobrescreve aba existente. Devolve 'criada', 'existente' ou 'sem_modelo' (modelo ausente ou diferente do esperado).
 */
function garantirAbaLote(numero) {
  var ss = SpreadsheetApp.getActive();
  var nome = 'Lote ' + numero;
  if (ss.getSheetByName(nome)) return 'existente';
  var modelo = ss.getSheetByName(ABA_MODELO_LOTE);
  if (!modelo || norm(modelo.getRange(1, 1).getValue()).indexOf('LOTE') < 0) return 'sem_modelo'; // A1 = "Nº do lote:"
  // colunas de Materiais pelo NOME do cabeçalho (lido ANTES de copiar: se faltar coluna, nada é criado)
  var M = tabela(ABA_MATERIAIS, ['VENDA', 'DESCRICAO', 'QUANTIDADE', 'URL_IMAGEM']);
  var rng = function (nomeCol) { var l = letraColuna(M.idx[nomeCol]); return "'" + ABA_MATERIAIS + "'!$" + l + '$2:$' + l; };
  var col = function (nomeCol) { var l = letraColuna(M.idx[nomeCol]); return "'" + ABA_MATERIAIS + "'!$" + l + ':$' + l; };
  var f = rng('VENDA') + '=$B$1';
  var nova = modelo.copyTo(ss);
  nova.setName(nome);
  nova.getRange(1, 2).setValue(numero);
  // A3 e a lista (A6:C) do modelo são específicas do lote 1: apaga o conteúdo copiado e põe fórmulas ligadas ao B1
  nova.getRange(3, 1).clearContent();
  nova.getRange(6, 1, Math.max(nova.getLastRow() - 5, 1), 3).clearContent();
  nova.getRange(3, 1).setFormula('=COUNTIF(' + col('VENDA') + ',$B$1)&" itens · "&SUMIF(' + col('VENDA') + ',$B$1,' + col('QUANTIDADE') + ')&" peças disponíveis"');
  nova.getRange(6, 1).setFormula('=IFERROR(FILTER(' + rng('DESCRICAO') + ',' + f + '),"")');
  nova.getRange(6, 2).setFormula('=IFERROR(FILTER(' + rng('QUANTIDADE') + ',' + f + '),"")');
  nova.getRange(6, 3).setFormula('=IFERROR(ARRAYFORMULA(IF(FILTER(' + rng('URL_IMAGEM') + ',' + f + ')="","",HYPERLINK(FILTER(' + rng('URL_IMAGEM') + ',' + f + '),"Ver foto"))),"")');
  return 'criada';
}

function letraColuna(i) {
  var s = '';
  i++;
  while (i > 0) {
    var m = (i - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

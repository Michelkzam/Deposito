const SESSAO_EXPIRA_MS = 15 * 60 * 1000; // 15 minutos
const sessions = new Map();

function getSessao(telefone) {
  if (sessions.has(telefone)) {
    const s = sessions.get(telefone);
    if (Date.now() - s.ultimaAtividade > SESSAO_EXPIRA_MS) {
      sessions.delete(telefone);
      return criarSessao(telefone);
    }
    s.ultimaAtividade = Date.now();
    return s;
  }
  return criarSessao(telefone);
}

function criarSessao(telefone) {
  const s = {
    telefone,
    estado: 'SAUDACAO',
    dadosCliente: { nome: null, telefone: telefone, endereco: null, bairro: null, ponto_referencia: null },
    itensPedido: [],
    produtoAtual: null,
    tipoEntrega: null,
    enderecoEntrega: null,
    formaPagamento: null,
    trocoPara: null,
    valorTotal: 0,
    ultimaAtividade: Date.now(),
    historico: []
  };
  sessions.set(telefone, s);
  return s;
}

function atualizarEstado(telefone, novoEstado) {
  const s = sessions.get(telefone);
  if (s) {
    s.estado = novoEstado;
    s.ultimaAtividade = Date.now();
  }
}

function adicionarHistorico(telefone, tipo, mensagem) {
  const s = sessions.get(telefone);
  if (s) {
    s.historico.push({ tipo, mensagem, timestamp: new Date().toISOString() });
    if (s.historico.length > 50) s.historico.shift();
  }
}

function limparSessao(telefone) {
  sessions.delete(telefone);
}

function getSessoes() {
  const result = [];
  for (const [tel, s] of sessions) {
    result.push({
      telefone: tel,
      nome: s.dadosCliente.nome,
      estado: s.estado,
      itens: s.itensPedido.length,
      ultimaAtividade: new Date(s.ultimaAtividade).toISOString(),
      historico: s.historico
    });
  }
  return result;
}

function limparExpiradas() {
  const agora = Date.now();
  for (const [tel, s] of sessions) {
    if (agora - s.ultimaAtividade > SESSAO_EXPIRA_MS) {
      sessions.delete(tel);
    }
  }
}

setInterval(limparExpiradas, 60000);

module.exports = { getSessao, atualizarEstado, adicionarHistorico, limparSessao, getSessoes };

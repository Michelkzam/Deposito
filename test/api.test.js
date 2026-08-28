const http = require('http');

const BASE = 'http://localhost:3000';
let passou = 0, falhou = 0;

async function requisicao(method, path, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE);
    const options = { method, hostname: 'localhost', port: 3000, path: url.pathname + url.search, headers: { 'Content-Type': 'application/json' } };
    const req = http.request(options, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch(e) { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function ok(nome, condicao) {
  if (condicao) { console.log('  PASS: ' + nome); passou++; }
  else { console.log('  FALHA: ' + nome); falhou++; }
}

async function testarClientes() {
  console.log('\n[Clientes]');
  const r = await requisicao('GET', '/api/clientes');
  ok('GET /api/clientes retorna 200', r.status === 200);
  ok('Resposta e um array', Array.isArray(r.body));

  const r2 = await requisicao('POST', '/api/clientes', { nome: 'Teste', telefone: '11999999999' });
  ok('POST /api/clientes cria cliente', r2.status === 201);
  ok('Cliente tem ID', r2.body.id > 0);

  if (r2.body.id) {
    const r3 = await requisicao('GET', '/api/clientes/' + r2.body.id);
    ok('GET /api/clientes/:id retorna cliente', r3.status === 200 && r3.body.nome === 'Teste');
    const r4 = await requisicao('DELETE', '/api/clientes/' + r2.body.id);
    ok('DELETE /api/clientes/:id remove cliente', r4.status === 200);
  }
}

async function testarProdutos() {
  console.log('\n[Produtos]');
  const r = await requisicao('GET', '/api/produtos');
  ok('GET /api/produtos retorna 200', r.status === 200);
  ok('Resposta e um array', Array.isArray(r.body));

  const r2 = await requisicao('POST', '/api/produtos', { nome: 'Produto Teste', categoria: 'Agua', preco_venda: 10.50 });
  ok('POST /api/produtos cria produto', r2.status === 201);

  if (r2.body.id) {
    const r3 = await requisicao('PUT', '/api/produtos/' + r2.body.id, { nome: 'Produto Teste Updated', categoria: 'Agua', preco_venda: 12.00 });
    ok('PUT /api/produtos/:id atualiza', r3.status === 200 && r3.body.preco_venda === 12.00);
    const r4 = await requisicao('DELETE', '/api/produtos/' + r2.body.id);
    ok('DELETE /api/produtos/:id desativa', r4.status === 200);
  }
}

async function testarBairros() {
  console.log('\n[Bairros]');
  const r = await requisicao('GET', '/api/bairros');
  ok('GET /api/bairros retorna 200', r.status === 200);

  const r2 = await requisicao('POST', '/api/bairros', { nome: 'Bairro Teste', taxa_entrega: 5.00 });
  ok('POST /api/bairros cria bairro', r2.status === 201);

  if (r2.body.id) {
    const r3 = await requisicao('DELETE', '/api/bairros/' + r2.body.id);
    ok('DELETE /api/bairros/:id remove', r3.status === 200);
  }
}

async function testarEntregadores() {
  console.log('\n[Entregadores]');
  const r = await requisicao('GET', '/api/entregadores');
  ok('GET /api/entregadores retorna 200', r.status === 200);

  const r2 = await requisicao('POST', '/api/entregadores', { nome: 'Entregador Teste', telefone: '11988888888' });
  ok('POST /api/entregadores cria', r2.status === 201);

  if (r2.body.id) {
    const r3 = await requisicao('DELETE', '/api/entregadores/' + r2.body.id);
    ok('DELETE /api/entregadores/:id desativa', r3.status === 200);
  }
}

async function testarRelatorios() {
  console.log('\n[Relatorios]');
  const r = await requisicao('GET', '/api/relatorios/dashboard');
  ok('GET /api/relatorios/dashboard retorna 200', r.status === 200);
  ok('Dashboard tem campos obrigatorios', r.body.vendas_hoje !== undefined && r.body.pendentes !== undefined);

  const r2 = await requisicao('GET', '/api/relatorios/vendas-periodo');
  ok('GET /api/relatorios/vendas-periodo retorna 200', r2.status === 200);
}

async function testarConfiguracoes() {
  console.log('\n[Configuracoes]');
  const r = await requisicao('GET', '/api/configuracoes');
  ok('GET /api/configuracoes retorna 200', r.status === 200);
  ok('Config tem empresa', r.body.empresa !== undefined);
  ok('Config tem pix', r.body.pix !== undefined);
}

async function testarAuth() {
  console.log('\n[Autenticacao]');
  const r = await requisicao('POST', '/api/auth/login', { senha: 'senha_errada' });
  ok('Login com senha errada retorna 401', r.status === 401);

  const r2 = await requisicao('POST', '/api/auth/login', { senha: '' });
  ok('Login sem senha (sem config) retorna ok', r2.status === 200);
}

async function testarComodatos() {
  console.log('\n[Comodatos]');
  const r = await requisicao('GET', '/api/comodatos');
  ok('GET /api/comodatos retorna 200', r.status === 200);

  const r2 = await requisicao('GET', '/api/comodatos/resumo');
  ok('GET /api/comodatos/resumo retorna 200', r2.status === 200);

  const r3 = await requisicao('GET', '/api/comodatos/vencidos');
  ok('GET /api/comodatos/vencidos retorna 200', r3.status === 200);
}

async function executar() {
  console.log('=== TESTES AUTOMATIZADOS - Deposito PDV ===');
  console.log('Servidor: ' + BASE);

  try {
    await requisicao('GET', '/');
    console.log('Servidor esta rodando!');
  } catch(e) {
    console.log('ERRO: Servidor nao esta rodando em ' + BASE);
    console.log('Inicie com: npm start');
    process.exit(1);
  }

  await testarClientes();
  await testarProdutos();
  await testarBairros();
  await testarEntregadores();
  await testarRelatorios();
  await testarConfiguracoes();
  await testarAuth();
  await testarComodatos();

  console.log('\n=== RESULTADO ===');
  console.log('Passou: ' + passou + ' | Falhou: ' + falhou);
  process.exit(falhou > 0 ? 1 : 0);
}

executar();

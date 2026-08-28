const API = '';
const socket = io();
let carrinhoPDV = [], clienteSelecionado = null, produtosCache = [], ultimaVendaCupom = null;
let authToken = localStorage.getItem('pdv_auth_token') || null;

async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (authToken) headers['X-Auth-Token'] = authToken;
  if (options.body && typeof options.body === 'string' && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const r = await fetch(API + url, { ...options, headers });
  if (r.status === 401) {
    authToken = null;
    localStorage.removeItem('pdv_auth_token');
    mostrarTelaLogin();
    throw new Error('Nao autorizado');
  }
  return r;
}

function mostrarTelaLogin() {
  document.getElementById('loginOverlay').classList.remove('hidden');
}

async function fazerLogin() {
  const senha = document.getElementById('loginSenha').value;
  if (!senha) { showToast('Informe a senha', 'error'); return; }
  try {
    const r = await fetch(API + '/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ senha })
    });
    const d = await r.json();
    if (!r.ok) { showToast(d.error || 'Erro ao fazer login', 'error'); return; }
    if (d.token) {
      authToken = d.token;
      localStorage.setItem('pdv_auth_token', authToken);
    }
    document.getElementById('loginOverlay').classList.add('hidden');
    showToast('Login realizado!', 'success');
    location.reload();
  } catch (e) { showToast('Erro ao fazer login', 'error'); }
}

async function verificarAuth() {
  try {
    const r = await fetch(API + '/api/relatorios/dashboard', {
      headers: authToken ? { 'X-Auth-Token': authToken } : {}
    });
    if (r.status === 401) { mostrarTelaLogin(); return false; }
    return true;
  } catch (e) { return true; }
}

function toggleSection(header) {
  const items = header.nextElementSibling;
  const chevron = header.querySelector('.chevron');
  if (items.classList.contains('collapsed')) {
    items.classList.remove('collapsed');
    items.style.maxHeight = items.scrollHeight + 'px';
    chevron.style.transform = '';
  } else {
    items.classList.add('collapsed');
    chevron.style.transform = 'rotate(-90deg)';
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('currentDate').textContent = new Date().toLocaleDateString('pt-BR');
  await verificarAuth();
  carregarDashboard();
  carregarProdutosSelect();
  carregarBairrosPDV();
  carregarSidebarConfig();
  socket.on('whatsapp:status', s => {});
  socket.on('novo_pedido', d => { showToast('Novo pedido #' + d.venda_id + ' de ' + d.cliente, 'success'); carregarDashboard(); });
});

function showPage(p) {
  document.querySelectorAll('.page').forEach(x => x.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(x => x.classList.remove('active'));
  document.getElementById('page-' + p).classList.add('active');
  document.querySelectorAll('.nav-item').forEach(item => {
    const onclick = item.getAttribute('onclick') || '';
    if (onclick.includes("'" + p + "'")) item.classList.add('active');
  });
  const t = { dashboard:'Dashboard', pdv:'PDV - Ponto de Venda', pedidos:'Pedidos', clientes:'Clientes', produtos:'Produtos', bairros:'Bairros/Taxas', entregadores:'Entregadores', comodatos:'Vasilhames', estoque:'Estoque', entregas:'Entregas', whatsapp:'WhatsApp', relatorios:'Relatorios', configuracoes:'Configuracoes do Sistema' };
  document.getElementById('pageTitle').textContent = t[p] || p;
  const fn = { dashboard:carregarDashboard, pdv:()=>{carregarProdutosSelect();carregarEntregadoresSelect()}, pedidos:carregarPedidos, clientes:carregarClientes, produtos:carregarProdutos, bairros:carregarBairros, entregadores:carregarEntregadores, comodatos:carregarComodatos, estoque:carregarEstoque, entregas:carregarEntregadoresSelect2, whatsapp:carregarWhatsApp, configuracoes:carregarConfiguracoes };
  if (fn[p]) fn[p]();
  if (window.innerWidth < 1024) {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebarOverlay').classList.add('hidden');
  }
}

// navigateTo mantido para compatibilidade com cards do dashboard
function navigateTo(pageId) {
  showPage(pageId.replace('page-', ''));
}

function showToast(msg, type='info') {
  const c = document.getElementById('toast-container');
  const colors = { success:'bg-green-500', error:'bg-red-500', info:'bg-blue-500' };
  const t = document.createElement('div');
  t.className = (colors[type]||colors.info) + ' text-white px-4 py-3 rounded-lg shadow-lg mb-2 slide-in';
  t.innerHTML = '<i class="fas fa-' + (type==='success'?'check-circle':type==='error'?'exclamation-circle':'info-circle') + ' mr-2"></i>' + msg;
  c.appendChild(t); setTimeout(() => t.remove(), 4000);
}

function fmt(v) { return 'R$ ' + (v||0).toFixed(2).replace('.',','); }

function statusColor(s) {
  return { Pendente:'bg-yellow-100 text-yellow-700', 'Em Rota':'bg-blue-100 text-blue-700', Entregue:'bg-green-100 text-green-700', Cancelado:'bg-red-100 text-red-700' }[s] || 'bg-gray-100 text-gray-700';
}

// DASHBOARD
async function carregarDashboard() {
  try {
    const d = await (await apiFetch('/api/relatorios/dashboard')).json();
    document.getElementById('dashVendasHoje').textContent = d.vendas_hoje?.total||0;
    document.getElementById('dashFaturamento').textContent = fmt(d.vendas_hoje?.valor);
    document.getElementById('dashPendentes').textContent = d.pendentes||0;
    document.getElementById('dashEstoqueBaixo').textContent = d.estoque_baixo||0;
    document.getElementById('ultimasVendas').innerHTML = (d.ultimas_vendas||[]).map(v => '<div onclick="navigateTo(\'page-pedidos\')" class="flex justify-between items-center p-3 bg-gray-50 rounded-lg cursor-pointer hover:bg-gray-100 transition"><div><p class="font-medium text-sm">'+(v.cliente_nome||'-')+'</p><p class="text-xs text-gray-500">#'+v.id+' - '+new Date(v.data_hora).toLocaleString('pt-BR')+'</p></div><div class="text-right"><p class="font-semibold text-sm">'+fmt(v.valor_total)+'</p><span class="text-xs px-2 py-0.5 rounded-full '+statusColor(v.status)+'">'+v.status+'</span></div></div>').join('') || '<p class="text-gray-400 text-sm text-center py-4">Nenhum pedido</p>';
  } catch(e) { console.error(e); }
  dashCarregarWhatsApp();
}

async function dashCarregarWhatsApp() {
  try {
    const d = await (await apiFetch('/api/whatsapp/status')).json();
    const card = document.getElementById('dashWhatsAppCard');
    const status = document.getElementById('dashWAStatus');
    const icon = document.getElementById('dashWAIcon');
    const btn = document.getElementById('dashWABtn');
    if (d.status === 'Conectado') {
      card.className = 'bg-white rounded-xl shadow-sm p-5 border-l-4 border-green-500';
      status.textContent = 'Conectado';
      status.className = 'text-lg font-bold text-green-600';
      icon.className = 'w-12 h-12 bg-green-100 rounded-lg flex items-center justify-center';
      icon.innerHTML = '<i class="fab fa-whatsapp text-green-500 text-xl"></i>';
      btn.classList.add('hidden');
    } else {
      card.className = 'bg-white rounded-xl shadow-sm p-5 border-l-4 border-red-400';
      status.textContent = 'Desconectado';
      status.className = 'text-lg font-bold text-red-500';
      icon.className = 'w-12 h-12 bg-red-100 rounded-lg flex items-center justify-center';
      icon.innerHTML = '<i class="fab fa-whatsapp text-red-400 text-xl"></i>';
      btn.classList.remove('hidden');
    }
  } catch(e) {
    document.getElementById('dashWAStatus').textContent = 'Erro';
    document.getElementById('dashWABtn').classList.add('hidden');
  }
}

async function dashWAConectar() {
  try {
    document.getElementById('dashWAStatus').textContent = 'Conectando...';
    document.getElementById('dashWABtn').classList.add('hidden');
    await apiFetch('/api/whatsapp/connect', { method: 'POST' });
    setTimeout(dashCarregarWhatsApp, 3000);
  } catch(e) { console.error(e); }
}

// PDV
async function carregarProdutosSelect() {
  try {
    produtosCache = await (await apiFetch('/api/produtos')).json();
    const s = document.getElementById('pdvProduto');
    let html = '<option value="">Selecione...</option>';
    const cats = {};
    for (const p of produtosCache) {
      if (!cats[p.categoria]) cats[p.categoria] = [];
      cats[p.categoria].push(p);
    }
    for (const [cat, prods] of Object.entries(cats)) {
      html += '<optgroup label="'+cat+'">';
      for (const p of prods) {
        const est = p.qtd_cheios!=null ? p.qtd_cheios : 0;
        html += '<option value="'+p.id+'">'+p.nome+' - '+fmt(p.preco_venda)+' (Est:'+est+')</option>';
      }
      html += '</optgroup>';
    }
    s.innerHTML = html;
  } catch(e) { console.error(e); }
}

let bairrosCache = [];

async function carregarBairrosPDV() {
  try {
    bairrosCache = await (await apiFetch('/api/bairros')).json();
    const s = document.getElementById('pdvBairroTaxa');
    s.innerHTML = '<option value="0">Sem taxa (Retirada)</option>';
    bairrosCache.forEach(b => {
      s.innerHTML += '<option value="'+b.taxa_entrega+'">'+b.nome+' - '+fmt(b.taxa_entrega)+'</option>';
    });
  } catch(e) { console.error(e); }
}

function atualizarTaxaBairro() {
  const taxa = parseFloat(document.getElementById('pdvBairroTaxa').value) || 0;
  document.getElementById('pdvTaxaManual').value = taxa.toFixed(2);
  calcularTotalPDV();
}

function calcularTotalPDV() {
  let sub = 0;
  carrinhoPDV.forEach(it => { sub += it.preco * it.quantidade; });
  const taxa = parseFloat(document.getElementById('pdvTaxaManual').value) || 0;
  document.getElementById('pdvSubtotal').textContent = fmt(sub);
  document.getElementById('pdvTotal').textContent = fmt(sub + taxa);
}

async function carregarEntregadoresSelect() {
  try {
    const d = await (await apiFetch('/api/entregadores')).json();
    const s = document.getElementById('pdvEntregador');
    s.innerHTML = '<option value="">Selecione...</option>';
    d.forEach(e => { s.innerHTML += '<option value="'+e.id+'">'+e.nome+'</option>'; });
  } catch(e) { showToast('Erro ao carregar entregadores','error'); }
}

async function buscarClientePDV() {
  const b = document.getElementById('pdvBuscaCliente').value;
  if (b.length < 2) { document.getElementById('pdvClienteSel').classList.add('hidden'); return; }
  try {
    const d = await (await apiFetch('/api/clientes?busca='+encodeURIComponent(b))).json();
    if (d.length === 1) selecionarClientePDV(d[0]);
    else if (d.length > 1) {
      let h = '<div class="space-y-2">';
      d.forEach(c => { h += '<div class="p-3 bg-gray-50 rounded-lg cursor-pointer hover:bg-blue-50" onclick="selecionarClientePDV('+JSON.stringify(c).replace(/"/g,'&quot;')+')"><p class="font-medium">'+c.nome+'</p><p class="text-sm text-gray-500">'+c.telefone+'</p></div>'; });
      h += '</div>';
      document.getElementById('pdvClienteSel').classList.remove('hidden');
      document.getElementById('pdvClienteSel').innerHTML = h;
    }
  } catch(e) { showToast('Erro ao buscar clientes','error'); }
}

async function selecionarClientePDV(c) {
  clienteSelecionado = c;
  document.getElementById('pdvClienteSel').classList.remove('hidden');
  document.getElementById('pdvClienteSel').innerHTML = '<div class="flex justify-between items-start"><div><p class="font-semibold text-blue-800">'+c.nome+'</p><p class="text-sm text-blue-600">'+(c.endereco||'')+'</p><p class="text-sm text-blue-500">'+(c.bairro||'')+'</p></div><button onclick="limparClientePDV()" class="text-red-500 hover:text-red-700"><i class="fas fa-times"></i></button></div>';
  
  // Auto selecionar bairro do cliente na taxa
  if (c.bairro) {
    const bairroEncontrado = bairrosCache.find(b => b.nome.toLowerCase() === c.bairro.toLowerCase());
    if (bairroEncontrado) {
      document.getElementById('pdvBairroTaxa').value = bairroEncontrado.taxa_entrega;
      document.getElementById('pdvTaxaManual').value = bairroEncontrado.taxa_entrega.toFixed(2);
      calcularTotalPDV();
    }
  }
  
  try {
    const co = await (await apiFetch('/api/clientes/'+c.id+'/comodatos')).json();
    if (co && co.length > 0) { document.getElementById('pdvComAlert').classList.remove('hidden'); document.getElementById('pdvComTxt').textContent = co.length + ' vasilhame(s) pendente(s)'; }
    else document.getElementById('pdvComAlert').classList.add('hidden');
  } catch(e) { document.getElementById('pdvComAlert').classList.add('hidden'); }
}

function limparClientePDV() { clienteSelecionado = null; document.getElementById('pdvClienteSel').classList.add('hidden'); document.getElementById('pdvBuscaCliente').value = ''; }

function adicionarItemPDV() {
  const pid = parseInt(document.getElementById('pdvProduto').value);
  const qtd = parseInt(document.getElementById('pdvQtd').value)||1;
  const vas = document.getElementById('pdvVasilhame').value;
  if (!pid) { showToast('Selecione um produto','error'); return; }
  const p = produtosCache.find(x => x.id===pid);
  if (!p) return;
  carrinhoPDV.push({ produto_id:p.id, nome:p.nome, preco:p.preco_venda, quantidade:qtd, tipo_vasilhame:vas });
  renderizarCarrinho();
  document.getElementById('pdvQtd').value = 1;
}

function removerItemPDV(i) { carrinhoPDV.splice(i,1); renderizarCarrinho(); }

function renderizarCarrinho() {
  const tb = document.getElementById('pdvCarrinho'), vz = document.getElementById('pdvVazio');
  if (!carrinhoPDV.length) { tb.innerHTML=''; vz.classList.remove('hidden'); calcularTotalPDV(); return; }
  vz.classList.add('hidden');
  tb.innerHTML = carrinhoPDV.map((it,i) => { const s=it.preco*it.quantidade; return '<tr class="hover:bg-gray-50"><td class="px-4 py-3 font-medium">'+it.nome+'</td><td class="px-2 py-3 text-center">'+it.quantidade+'</td><td class="px-2 py-3 text-right">'+fmt(it.preco)+'</td><td class="px-2 py-3 text-right font-semibold">'+fmt(s)+'</td><td class="px-2 py-3 text-center"><span class="text-xs px-2 py-1 rounded-full bg-gray-100">'+it.tipo_vasilhame+'</span></td><td class="px-2 py-3 text-center"><button onclick="removerItemPDV('+i+')" class="text-red-500 hover:text-red-700"><i class="fas fa-trash"></i></button></td></tr>'; }).join('');
  calcularTotalPDV();
}

function calcularTroco() {
  const t = parseFloat(document.getElementById('pdvTotal').textContent.replace('R$','').replace(',','.'))||0;
  const r = parseFloat(document.getElementById('pdvValorRecebido').value)||0;
  const tr = r - t;
  document.getElementById('pdvTroco').textContent = fmt(tr>0?tr:0);
  document.getElementById('pdvTroco').className = tr>=0?'font-semibold text-green-600':'font-semibold text-red-600';
}

async function finalizarVenda() {
  if (!clienteSelecionado) { showToast('Selecione um cliente','error'); return; }
  if (!carrinhoPDV.length) { showToast('Adicione itens','error'); return; }
  try {
    const formaPagamento = document.getElementById('pdvPagamento').value;
    const r = await apiFetch('/api/vendas', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({
      cliente_id:clienteSelecionado.id,
      itens:carrinhoPDV.map(i=>({produto_id:i.produto_id,quantidade:i.quantidade,tipo_vasilhame:i.tipo_vasilhame})),
      forma_pagamento:formaPagamento,
      valor_troco:parseFloat(document.getElementById('pdvTroco').textContent.replace('R$','').replace(',','.'))||0,
      entregador_id:document.getElementById('pdvEntregador').value||null,
      taxa_entrega:parseFloat(document.getElementById('pdvTaxaManual').value)||0,
      origem:'Balcao'
    })});
    if (!r.ok) { const e=await r.json(); showToast(e.error,'error'); return; }
    const vendaCriada = await r.json();
    showToast('Venda realizada!','success');
    // Salvar dados para cupom antes de limpar
    ultimaVendaCupom = {
      itens: [...carrinhoPDV],
      cliente: clienteSelecionado ? {...clienteSelecionado} : null,
      taxa: parseFloat(document.getElementById('pdvTaxaManual').value)||0,
      pagamento: formaPagamento
    };
    const isAPrazo = formaPagamento === 'A_Prazo';
    if (isAPrazo) { imprimirCupom(true); }
    carrinhoPDV=[]; clienteSelecionado=null;
    document.getElementById('pdvBuscaCliente').value='';
    document.getElementById('pdvClienteSel').classList.add('hidden');
    document.getElementById('pdvCarrinho').innerHTML='';
    document.getElementById('pdvVazio').classList.remove('hidden');
    document.getElementById('pdvTaxaManual').value='0';
    calcularTotalPDV();
    carregarProdutosSelect();
  } catch(e) { showToast('Erro ao finalizar','error'); }
}

function imprimirCupom(aPrazo = false) {
  // Usar ultima venda salva se carrinho estiver vazio
  let itensImpressao = carrinhoPDV;
  let clienteImpressao = clienteSelecionado;
  let taxaImpressao = parseFloat(document.getElementById('pdvTaxaManual')?.value) || 0;
  let pagamentoImpressao = document.getElementById('pdvPagamento')?.value || 'A_Definir';

  if (!itensImpressao.length && ultimaVendaCupom) {
    itensImpressao = ultimaVendaCupom.itens;
    clienteImpressao = ultimaVendaCupom.cliente;
    taxaImpressao = ultimaVendaCupom.taxa;
    pagamentoImpressao = ultimaVendaCupom.pagamento;
  }
  if (!itensImpressao.length) { showToast('Nenhum dado para imprimir','error'); return; }
  aPrazo = aPrazo || pagamentoImpressao === 'A_Prazo';
  const e = configCache.empresa || {};
  const valorRecebido = parseFloat(document.getElementById('pdvValorRecebido')?.value) || 0;
  const total = itensImpressao.reduce((acc, i) => acc + (i.preco * i.quantidade), 0);
  const taxa = taxaImpressao;
  const totalGeral = total + taxa;
  const pagamento = pagamentoImpressao;
  const isBonificacao = pagamento === 'Bonificacao';
  const isAPrazo = aPrazo || pagamento === 'A_Prazo' || pagamento === 'A_Definir';

  let html = '<html><head><title>Cupom</title><style>';
  html += 'body{font-family:monospace;font-size:14px;margin:20px;}';
  html += 'pre{white-space:pre-wrap;}';
  html += '.logo-img{max-width:200px;max-height:80px;margin:0 auto 10px;display:block;}';
  html += '.center{text-align:center;}';
  html += '.destaque{font-size:18px;font-weight:bold;text-transform:uppercase;background:#000;color:#fff;padding:10px;margin:15px 0;text-align:center;border-radius:4px;letter-spacing:2px;}';
  html += '.alerta{font-size:16px;font-weight:bold;text-transform:uppercase;color:#c00;border:3px solid #c00;padding:10px;margin:10px 0;text-align:center;border-radius:4px;}';
  html += '</style></head><body>';
  if (e.logo) html += '<div class="center"><img src="'+e.logo+'" class="logo-img"></div>';
  let c = '================================\n';
  c += '  ' + (e.nome_fantasia || e.razao_social || 'DEPOSITO') + '\n';
  if (e.razao_social && e.nome_fantasia) c += '  ' + e.razao_social + '\n';
  if (e.cnpj) c += '  CNPJ: ' + e.cnpj + '\n';
  if (e.endereco) c += '  ' + e.endereco + (e.numero ? ', ' + e.numero : '') + '\n';
  if (e.bairro || e.cidade) c += '  ' + (e.bairro || '') + (e.bairro && e.cidade ? ' - ' : '') + (e.cidade || '') + (e.uf ? '/' + e.uf : '') + '\n';
  if (e.telefone) c += '  Tel: ' + e.telefone + '\n';
  c += '================================\n';
  c += '       CUPOM FISCAL\n';
  c += 'Data: '+new Date().toLocaleString('pt-BR')+'\n';
  c += '--------------------------------\n';
  if (clienteImpressao) {
    c += 'Cliente: '+clienteImpressao.nome+'\n';
    if (clienteImpressao.endereco) c += '  End: '+clienteImpressao.endereco+'\n';
    if (clienteImpressao.bairro) c += '  Bairro: '+clienteImpressao.bairro+'\n';
  }
  c += '--------------------------------\n';
  let t=0;
  itensImpressao.forEach(i => { const s=i.preco*i.quantidade; t+=s; c+=i.quantidade+'x '+i.nome+'\n  R$ '+s.toFixed(2)+'\n'; });
  c += '--------------------------------\n';
  if (taxa > 0) c += 'Taxa Entrega: R$ '+taxa.toFixed(2)+'\n';
  c += 'TOTAL: R$ '+totalGeral.toFixed(2)+'\n';
  c += 'Pagamento: '+pagamento+'\n';
  if (isBonificacao) {
    c += '*** PRODUTO BONIFICADO ***\n';
    c += '***   SEM COBRANCA    ***\n';
  }
  if (valorRecebido > 0) c += 'Recebido: R$ '+valorRecebido.toFixed(2)+'\n';
  if (valorRecebido > 0 && valorRecebido > totalGeral) c += 'Troco: R$ '+(valorRecebido - totalGeral).toFixed(2)+'\n';
  c += '================================\n';
  if (isAPrazo && !isBonificacao) {
    c += '\n';
    c += '!!!!!!!!!!!!!!!!!!!!!!!!!!!!\n';
    c += '!!!  RECEBER NO MOMENTO  !!!\n';
    c += '!!!    DA ENTREGA        !!!\n';
    c += '!!!!!!!!!!!!!!!!!!!!!!!!!!!!\n';
    c += '\n';
  }
  const pix = configCache.pix || {};
  if (pix.chave_pix) {
    c += '  PAGAMENTO PIX:\n';
    c += '  Chave: '+pix.chave_pix+'\n';
    if (pix.banco_pix) c += '  Banco: '+pix.banco_pix+'\n';
    c += '================================\n';
  }
  c += '   Obrigado pela preferencia!\n';
  c += '================================\n';
  html += '<pre>'+c+'</pre>';
  if (isBonificacao) {
    html += '<div class="destaque" style="background:#22c55e;">PRODUTO BONIFICADO - SEM COBRANCA</div>';
  } else if (isAPrazo) {
    html += '<div class="destaque">RECEBER NO MOMENTO DA ENTREGA</div>';
    html += '<div class="alerta">ATENCAO: PAGAMENTO PENDENTE</div>';
  }
  html += '</body></html>';
  if (window.electronAPI && window.electronAPI.imprimir) {
    window.electronAPI.imprimir(html);
  } else {
    const w = window.open('','_blank');
    w.document.write(html);
    w.document.close();
    w.print();
  }
}

// PEDIDOS
async function carregarPedidos() {
  try {
    const s = document.getElementById('filtroStatus').value;
    const d = await (await apiFetch('/api/vendas'+(s?'?status='+s:''))).json();
    document.getElementById('listaPedidos').innerHTML = d.map(v => '<tr class="hover:bg-gray-50"><td class="px-4 py-3 font-semibold">#'+v.id+'</td><td class="px-4 py-3">'+(v.cliente_nome||'-')+'</td><td class="px-4 py-3 text-sm">'+new Date(v.data_hora).toLocaleString('pt-BR')+'</td><td class="px-4 py-3 text-right font-semibold">'+fmt(v.valor_total)+'</td><td class="px-4 py-3 text-center"><span class="text-xs px-2 py-1 rounded-full '+statusColor(v.status)+'">'+v.status+'</span></td><td class="px-4 py-3 text-center"><button onclick="atStatus('+v.id+',\'Em Rota\')" class="text-blue-500 mx-1"><i class="fas fa-truck"></i></button><button onclick="atStatus('+v.id+',\'Entregue\')" class="text-green-500 mx-1"><i class="fas fa-check"></i></button><button onclick="atStatus('+v.id+',\'Cancelado\')" class="text-red-500 mx-1"><i class="fas fa-times"></i></button></td></tr>').join('');
  } catch(e) { console.error(e); }
}

async function atStatus(id, s) {
  try { await apiFetch('/api/vendas/'+id+'/status',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:s})}); showToast('Status atualizado','success'); carregarPedidos(); } catch(e) { showToast('Erro','error'); }
}

// CLIENTES
async function carregarClientes() {
  try {
    const b = document.getElementById('buscaClientes')?.value||'';
    const d = await (await apiFetch('/api/clientes?busca='+encodeURIComponent(b))).json();
    document.getElementById('listaClientes').innerHTML = d.map(c => '<tr class="hover:bg-gray-50"><td class="px-4 py-3 font-medium">'+c.nome+'</td><td class="px-4 py-3">'+c.telefone+'</td><td class="px-4 py-3">'+(c.bairro||'-')+'</td><td class="px-4 py-3 text-center"><button onclick="editarCliente('+c.id+')" class="text-blue-500 mx-1"><i class="fas fa-edit"></i></button><button onclick="excluirCliente('+c.id+')" class="text-red-500 mx-1"><i class="fas fa-trash"></i></button></td></tr>').join('');
  } catch(e) {}
}

function abrirModalCliente(c) {
  const ie = !!c;
  document.getElementById('modalContent').innerHTML = '<div class="p-5"><div class="flex justify-between items-center mb-4"><h3 class="font-semibold">'+(ie?'Editar':'Novo')+' Cliente</h3><button onclick="fecharModal()" class="text-gray-400 hover:text-gray-600"><i class="fas fa-times"></i></button></div><form id="formCliente" class="space-y-3"><div><label class="text-sm font-medium text-gray-600">Nome *</label><input type="text" id="cNome" value="'+(c?.nome||'')+'" class="w-full border rounded-lg px-4 py-2.5" required></div><div><label class="text-sm font-medium text-gray-600">Telefone *</label><input type="text" id="cTelefone" value="'+(c?.telefone||'')+'" class="w-full border rounded-lg px-4 py-2.5" required></div><div><label class="text-sm font-medium text-gray-600">Endereco</label><input type="text" id="cEndereco" value="'+(c?.endereco||'')+'" class="w-full border rounded-lg px-4 py-2.5"></div><div><label class="text-sm font-medium text-gray-600">Bairro</label><input type="text" id="cBairro" value="'+(c?.bairro||'')+'" class="w-full border rounded-lg px-4 py-2.5"></div><div><label class="text-sm font-medium text-gray-600">Referencia</label><input type="text" id="cRef" value="'+(c?.ponto_referencia||'')+'" class="w-full border rounded-lg px-4 py-2.5"></div><div><label class="text-sm font-medium text-gray-600">Observacoes</label><textarea id="cObs" class="w-full border rounded-lg px-4 py-2.5" rows="2">'+(c?.observacoes_entrega||'')+'</textarea></div><div class="flex gap-3 pt-2"><button type="submit" class="flex-1 bg-blue-600 text-white py-2.5 rounded-lg font-medium">Salvar</button><button type="button" onclick="fecharModal()" class="px-4 py-2.5 border rounded-lg">Cancelar</button></div></form></div>';
  document.getElementById('modalOverlay').classList.remove('hidden');
  document.getElementById('formCliente').onsubmit = async e => {
    e.preventDefault();
    const data = { nome:document.getElementById('cNome').value, telefone:document.getElementById('cTelefone').value, endereco:document.getElementById('cEndereco').value, bairro:document.getElementById('cBairro').value, ponto_referencia:document.getElementById('cRef').value, observacoes_entrega:document.getElementById('cObs').value };
    try {
      const r = await apiFetch('/api/clientes'+(ie?'/'+c.id:''), { method:ie?'PUT':'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data) });
      if (!r.ok) { const er=await r.json(); showToast(er.error,'error'); return; }
      showToast('Salvo!','success'); fecharModal(); carregarClientes();
    } catch(e) { showToast('Erro','error'); }
  };
}

async function editarCliente(id) { try { const c = await (await apiFetch('/api/clientes/'+id)).json(); abrirModalCliente(c);   } catch(e) { showToast('Erro','error'); }
}

// CONFIGURACOES
let configCache = {};

async function carregarSidebarConfig() {
  try {
    const c = await (await apiFetch('/api/configuracoes')).json();
    configCache = c;
    const logo = document.getElementById('sidebarLogo');
    const nome = document.getElementById('sidebarNomeEmpresa');
    const sub = document.getElementById('sidebarSubNome');
    const nomeEmpresa = c.empresa?.nome_fantasia || c.empresa?.razao_social || 'Deposito';
    if (c.empresa?.logo) {
      logo.innerHTML = '<img src="'+c.empresa.logo+'" class="w-full h-full object-contain">';
      logo.className = 'rounded-xl flex items-center justify-center flex-shrink-0 overflow-hidden bg-white';
      logo.style.width = '140px';
      logo.style.height = '140px';
      let favicon = document.getElementById('dynamicFavicon');
      if (!favicon) {
        favicon = document.createElement('link');
        favicon.id = 'dynamicFavicon';
        favicon.rel = 'icon';
        document.head.appendChild(favicon);
      }
      favicon.href = c.empresa.logo;
      favicon.type = c.empresa.logo.includes('image/png') ? 'image/png' : 'image/jpeg';
    }
    document.title = nomeEmpresa + ' - PDV';
    if (c.empresa?.nome_fantasia) nome.textContent = c.empresa.nome_fantasia;
    else if (c.empresa?.razao_social) nome.textContent = c.empresa.razao_social;
    if (c.empresa?.telefone) sub.textContent = c.empresa.telefone;
  } catch(e) {}
}

async function carregarConfiguracoes() {
  try {
    const c = await (await apiFetch('/api/configuracoes')).json();
    configCache = c;
    const e = c.empresa || {};
    document.getElementById('cfgRazaoSocial').value = e.razao_social || '';
    document.getElementById('cfgNomeFantasia').value = e.nome_fantasia || '';
    document.getElementById('cfgCnpj').value = e.cnpj || '';
    document.getElementById('cfgIe').value = e.inscricao_estadual || '';
    document.getElementById('cfgEndereco').value = e.endereco || '';
    document.getElementById('cfgNumero').value = e.numero || '';
    document.getElementById('cfgBairro').value = e.bairro || '';
    document.getElementById('cfgCidade').value = e.cidade || '';
    document.getElementById('cfgUf').value = e.uf || '';
    document.getElementById('cfgCep').value = e.cep || '';
    document.getElementById('cfgTelefone').value = e.telefone || '';
    document.getElementById('cfgEmail').value = e.email || '';
    document.getElementById('cfgWebsite').value = e.website || '';
    const preview = document.getElementById('logoPreview');
    if (e.logo) {
      preview.innerHTML = '<img src="'+e.logo+'" class="w-full h-full object-contain">';
    } else {
      preview.innerHTML = '<i class="fas fa-image text-4xl text-gray-300"></i>';
    }
    const b = c.banco || {};
    document.getElementById('cfgBancoNome').value = b.banco_nome || '';
    document.getElementById('cfgBancoCodigo').value = b.banco_codigo || '';
    document.getElementById('cfgAgencia').value = b.agencia || '';
    document.getElementById('cfgConta').value = b.conta || '';
    document.getElementById('cfgTipoConta').value = b.tipo_conta || 'Corrente';
    document.getElementById('cfgTitularNome').value = b.titular_nome || '';
    document.getElementById('cfgTitularCpf').value = b.titular_cpf || '';
    const px = c.pix || {};
    document.getElementById('cfgTipoChave').value = px.tipo_chave || 'CNPJ';
    document.getElementById('cfgChavePix').value = px.chave_pix || '';
    document.getElementById('cfgBancoPix').value = px.banco_pix || '';
    document.getElementById('cfgDescricaoPix').value = px.descricao_pix || '';
    if (px.chave_pix) {
      document.getElementById('pixPreview').classList.remove('hidden');
      document.getElementById('pixPreviewChave').textContent = px.chave_pix;
      document.getElementById('pixPreviewBanco').textContent = px.banco_pix || '';
      document.getElementById('pixPreviewDesc').textContent = px.descricao_pix || '';
    } else {
      document.getElementById('pixPreview').classList.add('hidden');
    }
    document.getElementById('cfgSenhaAdmin').value = c.sistema?.senha_admin || '';
    document.getElementById('cfgChaveDeposito').value = c.sistema?.chaveDeposito || '';
    document.getElementById('cfgUrlCardapio').value = c.sistema?.urlCardapio || '';
    carregarListaBackups();
  } catch(e) { console.error(e); showToast('Erro ao carregar configuracoes','error'); }
}

document.getElementById('formEmpresa')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await apiFetch('/api/configuracoes', {
      method: 'PUT',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ empresa: {
        razao_social: document.getElementById('cfgRazaoSocial').value,
        nome_fantasia: document.getElementById('cfgNomeFantasia').value,
        cnpj: document.getElementById('cfgCnpj').value,
        inscricao_estadual: document.getElementById('cfgIe').value,
        endereco: document.getElementById('cfgEndereco').value,
        numero: document.getElementById('cfgNumero').value,
        bairro: document.getElementById('cfgBairro').value,
        cidade: document.getElementById('cfgCidade').value,
        uf: document.getElementById('cfgUf').value,
        cep: document.getElementById('cfgCep').value,
        telefone: document.getElementById('cfgTelefone').value,
        email: document.getElementById('cfgEmail').value,
        website: document.getElementById('cfgWebsite').value
      }})
    });
    showToast('Dados da empresa salvos!','success');
    carregarSidebarConfig();
  } catch(err) { showToast('Erro ao salvar','error'); }
});

document.getElementById('formBanco')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await apiFetch('/api/configuracoes', {
      method: 'PUT',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ banco: {
        banco_nome: document.getElementById('cfgBancoNome').value,
        banco_codigo: document.getElementById('cfgBancoCodigo').value,
        agencia: document.getElementById('cfgAgencia').value,
        conta: document.getElementById('cfgConta').value,
        tipo_conta: document.getElementById('cfgTipoConta').value,
        titular_nome: document.getElementById('cfgTitularNome').value,
        titular_cpf: document.getElementById('cfgTitularCpf').value
      }})
    });
    showToast('Dados bancarios salvos!','success');
  } catch(err) { showToast('Erro ao salvar','error'); }
});

document.getElementById('formPix')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const pixData = {
      tipo_chave: document.getElementById('cfgTipoChave').value,
      chave_pix: document.getElementById('cfgChavePix').value,
      banco_pix: document.getElementById('cfgBancoPix').value,
      descricao_pix: document.getElementById('cfgDescricaoPix').value
    };
    await apiFetch('/api/configuracoes', {
      method: 'PUT',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ pix: pixData })
    });
    if (pixData.chave_pix) {
      document.getElementById('pixPreview').classList.remove('hidden');
      document.getElementById('pixPreviewChave').textContent = pixData.chave_pix;
      document.getElementById('pixPreviewBanco').textContent = pixData.banco_pix;
      document.getElementById('pixPreviewDesc').textContent = pixData.descricao_pix;
    } else {
      document.getElementById('pixPreview').classList.add('hidden');
    }
    showToast('Chave PIX salva!','success');
  } catch(err) { showToast('Erro ao salvar','error'); }
});

document.getElementById('formSeguranca')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await apiFetch('/api/configuracoes', {
      method: 'PUT',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ sistema: { senha_admin: document.getElementById('cfgSenhaAdmin').value } })
    });
    showToast('Senha salva!','success');
  } catch(err) { showToast('Erro ao salvar','error'); }
});

document.getElementById('formCardapio')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await apiFetch('/api/configuracoes', {
      method: 'PUT',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ sistema: {
        chaveDeposito: document.getElementById('cfgChaveDeposito').value.trim(),
        urlCardapio: document.getElementById('cfgUrlCardapio').value.trim()
      } })
    });
    showToast('Configuracao do cardapio salva!','success');
  } catch(err) { showToast('Erro ao salvar','error'); }
});

async function uploadLogo() {
  const file = document.getElementById('logoFile').files[0];
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) { showToast('Arquivo muito grande (max 2MB)','error'); return; }
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      await apiFetch('/api/configuracoes/logo', {
        method: 'POST',
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify({ logo_base64: reader.result, logo_mime: file.type })
      });
      document.getElementById('logoPreview').innerHTML = '<img src="'+reader.result+'" class="w-full h-full object-contain">';
      showToast('Logo atualizada!','success');
    } catch(err) { showToast('Erro ao enviar logo','error'); }
  };
  reader.readAsDataURL(file);
}

async function removerLogo() {
  try {
    await apiFetch('/api/configuracoes/logo', { method: 'DELETE' });
    document.getElementById('logoPreview').innerHTML = '<i class="fas fa-image text-4xl text-gray-300"></i>';
    showToast('Logo removida!','success');
  } catch(err) { showToast('Erro ao remover logo','error'); }
}

// BACKUP
async function criarBackup() {
  const btn = document.getElementById('btnBackup');
  try {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-2"></i>Gerando backup...';
    
    const response = await apiFetch('/api/configuracoes/backup');
    if (!response.ok) throw new Error('Erro ao gerar backup');
    
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = response.headers.get('content-disposition')?.split('filename=')[1]?.replace(/"/g, '') || 'backup.zip';
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    a.remove();
    
    showToast('Backup baixado com sucesso!','success');
    carregarListaBackups();
  } catch(err) {
    showToast('Erro ao criar backup: ' + err.message,'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-download mr-2"></i>Baixar Backup Agora';
  }
}

async function carregarListaBackups() {
  try {
    const d = await (await apiFetch('/api/configuracoes/backup/listar')).json();
    const select = document.getElementById('backupSelect');
    if (select) {
      select.innerHTML = '<option value="">Selecione um backup...</option>' + 
        d.map(b => '<option value="'+b.nome+'">'+b.nome+' ('+formatBytes(b.tamanho)+')</option>').join('');
    }
    
    const container = document.getElementById('listaBackups');
    if (container && d.length > 0) {
      container.innerHTML = '<h4 class="font-medium text-gray-700 mb-2 text-sm">Backups anteriores:</h4>' +
        d.map(b => '<div class="flex items-center justify-between p-2 bg-gray-50 rounded-lg mb-2 text-sm">'+
          '<span><i class="fas fa-file-archive text-green-500 mr-2"></i>'+b.nome+'</span>'+
          '<span class="text-gray-400 text-xs">'+formatBytes(b.tamanho)+'</span>'+
          '<button onclick="excluirBackup(\''+b.nome+'\')" class="text-red-500 hover:text-red-700 text-xs"><i class="fas fa-trash"></i></button>'+
        '</div>').join('');
    } else if (container) {
      container.innerHTML = '<p class="text-gray-400 text-sm">Nenhum backup salvo no servidor.</p>';
    }
  } catch(e) {}
}

async function restaurarBackup() {
  const arquivo = document.getElementById('backupSelect').value;
  if (!arquivo) { showToast('Selecione um backup','error'); return; }
  if (!confirm('Restaurar este backup? O sistema sera reiniciado.')) return;
  
  try {
    const r = await apiFetch('/api/configuracoes/backup/restaurar', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ arquivo })
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    showToast('Backup restaurado! Reiniciando...','success');
    setTimeout(() => location.reload(), 3000);
  } catch(err) {
    showToast('Erro ao restaurar: ' + err.message,'error');
  }
}

async function excluirBackup(nome) {
  if (!confirm('Excluir este backup?')) return;
  try {
    await apiFetch('/api/configuracoes/backup/'+encodeURIComponent(nome), { method: 'DELETE' });
    showToast('Backup excluido','success');
    carregarListaBackups();
  } catch(e) { showToast('Erro ao excluir','error'); }
}

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

async function excluirCliente(id) { if (!confirm('Excluir?')) return; try { await apiFetch('/api/clientes/'+id,{method:'DELETE'}); showToast('Excluido','success'); carregarClientes(); } catch(e) { showToast('Erro ao excluir','error'); } }
function fecharModal() { document.getElementById('modalOverlay').classList.add('hidden'); }

// PRODUTOS
async function carregarProdutos() {
  try {
    const cat = document.getElementById('filtroCategoria')?.value||'';
    const d = await (await apiFetch('/api/produtos'+(cat?'?categoria='+cat:''))).json();
    const cats = {};
    d.forEach(p => { if (!cats[p.categoria]) cats[p.categoria] = []; cats[p.categoria].push(p); });
    const catCores = { Agua:'blue', Gas:'yellow', Bebida:'green', Outros:'gray' };
    let html = '';
    for (const [categoria, prods] of Object.entries(cats)) {
      const cor = catCores[categoria] || 'gray';
      html += '<div class="mb-6">';
      html += '<div class="flex items-center gap-2 mb-3 border-b-2 border-'+cor+'-200 pb-2"><span class="text-xs px-2 py-1 rounded-full bg-'+cor+'-100 text-'+cor+'-700 font-semibold">'+categoria.toUpperCase()+'</span><span class="text-xs text-gray-400">('+prods.length+' itens)</span></div>';
      html += '<div class="overflow-x-auto"><table class="w-full text-sm"><thead class="bg-gray-50"><tr><th class="text-left px-4 py-2">Produto</th><th class="text-right px-4 py-2">Preco</th><th class="text-center px-4 py-2">Cheios</th><th class="text-center px-4 py-2">Vazios</th><th class="text-center px-4 py-2">Min</th><th class="text-center px-4 py-2">Status</th><th class="text-center px-4 py-2">Acoes</th></tr></thead><tbody>';
      prods.forEach(p => {
        const baixo = (p.qtd_cheios||0) <= p.estoque_minimo;
        const statusHtml = baixo ? '<span class="text-xs px-2 py-1 rounded-full bg-red-100 text-red-700">Baixo</span>' : '<span class="text-xs px-2 py-1 rounded-full bg-green-100 text-green-700">OK</span>';
        html += '<tr class="hover:bg-gray-50 border-b">';
        html += '<td class="px-4 py-3 font-medium">'+p.nome+(p.requer_vasilhame?' <span class="text-xs text-orange-500"><i class="fas fa-exchange-alt"></i></span>':'')+'</td>';
        html += '<td class="px-4 py-3 text-right font-semibold text-green-600">'+fmt(p.preco_venda)+'</td>';
        html += '<td class="px-4 py-3 text-center">'+(p.qtd_cheios||0)+'</td>';
        html += '<td class="px-4 py-3 text-center">'+(p.qtd_vazios||0)+'</td>';
        html += '<td class="px-4 py-3 text-center text-gray-500">'+p.estoque_minimo+'</td>';
        html += '<td class="px-4 py-3 text-center">'+statusHtml+'</td>';
        html += '<td class="px-4 py-3 text-center"><button onclick="editarProduto('+p.id+')" class="text-blue-500 hover:text-blue-700 mx-1"><i class="fas fa-edit"></i></button><button onclick="excluirProduto('+p.id+')" class="text-red-500 hover:text-red-700 mx-1"><i class="fas fa-trash"></i></button></td>';
        html += '</tr>';
      });
      html += '</tbody></table></div></div>';
    }
    if (!d.length) html = '<div class="text-center py-12 text-gray-400"><i class="fas fa-box-open text-4xl mb-3"></i><p>Nenhum produto cadastrado</p></div>';
    document.getElementById('listaProdutos').innerHTML = html;
  } catch(e) { console.error(e); }
}

function abrirModalProduto(p) {
  const ie = !!p;
  document.getElementById('modalContent').innerHTML = '<div class="p-5"><div class="flex justify-between items-center mb-4"><h3 class="font-semibold">'+(ie?'Editar':'Novo')+' Produto</h3><button onclick="fecharModal()" class="text-gray-400"><i class="fas fa-times"></i></button></div><form id="formProduto" class="space-y-3"><div><label class="text-sm font-medium text-gray-600">Nome *</label><input type="text" id="pNome" value="'+(p?.nome||'')+'" class="w-full border rounded-lg px-4 py-2.5" required></div><div><label class="text-sm font-medium text-gray-600">Categoria *</label><select id="pCategoria" class="w-full border rounded-lg px-4 py-2.5"><option value="Agua"'+(p?.categoria==='Agua'?' selected':'')+'>Agua</option><option value="Gas"'+(p?.categoria==='Gas'?' selected':'')+'>Gas</option><option value="Bebida"'+(p?.categoria==='Bebida'?' selected':'')+'>Bebida</option><option value="Outros"'+(p?.categoria==='Outros'?' selected':'')+'>Outros</option></select></div><div><label class="text-sm font-medium text-gray-600">Preco *</label><input type="number" step="0.01" id="pPreco" value="'+(p?.preco_venda||'')+'" class="w-full border rounded-lg px-4 py-2.5" required></div><div class="flex items-center gap-3"><input type="checkbox" id="pVas" '+(p?.requer_vasilhame?'checked':'')+' class="w-4 h-4 rounded"><label for="pVas" class="text-sm">Requer Vasilhame</label></div><div><label class="text-sm font-medium text-gray-600">Estoque Minimo</label><input type="number" id="pEstMin" value="'+(p?.estoque_minimo||5)+'" class="w-full border rounded-lg px-4 py-2.5"></div><div class="flex gap-3 pt-2"><button type="submit" class="flex-1 bg-blue-600 text-white py-2.5 rounded-lg font-medium">Salvar</button><button type="button" onclick="fecharModal()" class="px-4 py-2.5 border rounded-lg">Cancelar</button></div></form></div>';
  document.getElementById('modalOverlay').classList.remove('hidden');
  document.getElementById('formProduto').onsubmit = async e => {
    e.preventDefault();
    const data = { nome:document.getElementById('pNome').value, categoria:document.getElementById('pCategoria').value, preco_venda:parseFloat(document.getElementById('pPreco').value), requer_vasilhame:document.getElementById('pVas').checked, estoque_minimo:parseInt(document.getElementById('pEstMin').value)||5 };
    try {
      const r = await apiFetch('/api/produtos'+(ie?'/'+p.id:''), { method:ie?'PUT':'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data) });
      if (!r.ok) { const er=await r.json(); showToast(er.error,'error'); return; }
      showToast('Salvo!','success'); fecharModal(); carregarProdutos(); carregarProdutosSelect();
    } catch(e) { showToast('Erro','error'); }
  };
}

async function editarProduto(id) { try { const p = await (await apiFetch('/api/produtos/'+id)).json(); abrirModalProduto(p); } catch(e) { showToast('Erro ao carregar produto','error'); } }
async function excluirProduto(id) { if (!confirm('Desativar?')) return; try { await apiFetch('/api/produtos/'+id,{method:'DELETE'}); showToast('Desativado','success'); carregarProdutos(); } catch(e) { showToast('Erro ao excluir','error'); } }

// BAIRROS
async function carregarBairros() {
  try {
    const d = await (await apiFetch('/api/bairros')).json();
    document.getElementById('listaBairros').innerHTML = d.map(b => '<tr class="hover:bg-gray-50"><td class="px-4 py-3 font-medium">'+b.nome+'</td><td class="px-4 py-3 text-right font-semibold">'+fmt(b.taxa_entrega)+'</td><td class="px-4 py-3 text-center"><button onclick="editarBairro('+b.id+',\''+b.nome+'\','+b.taxa_entrega+')" class="text-blue-500 mx-1"><i class="fas fa-edit"></i></button><button onclick="excluirBairro('+b.id+')" class="text-red-500"><i class="fas fa-trash"></i></button></td></tr>').join('');
  } catch(e) { showToast('Erro ao carregar bairros','error'); }
}

function abrirModalBairro(b) {
  const ie = !!b;
  document.getElementById('modalContent').innerHTML = '<div class="p-5"><div class="flex justify-between items-center mb-4"><h3 class="font-semibold">'+(ie?'Editar':'Novo')+' Bairro</h3><button onclick="fecharModal()" class="text-gray-400"><i class="fas fa-times"></i></button></div><form id="formBairro" class="space-y-3"><div><label class="text-sm font-medium text-gray-600">Nome *</label><input type="text" id="bNome" value="'+(b?.nome||'')+'" class="w-full border rounded-lg px-4 py-2.5" required></div><div><label class="text-sm font-medium text-gray-600">Taxa (R$) *</label><input type="number" step="0.01" id="bTaxa" value="'+(b?.taxa_entrega||0)+'" class="w-full border rounded-lg px-4 py-2.5" required></div><div class="flex gap-3 pt-2"><button type="submit" class="flex-1 bg-blue-600 text-white py-2.5 rounded-lg">Salvar</button><button type="button" onclick="fecharModal()" class="px-4 py-2.5 border rounded-lg">Cancelar</button></div></form></div>';
  document.getElementById('modalOverlay').classList.remove('hidden');
  document.getElementById('formBairro').onsubmit = async e => { e.preventDefault(); try { await apiFetch('/api/bairros'+(ie?'/'+b.id:''),{method:ie?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nome:document.getElementById('bNome').value,taxa_entrega:parseFloat(document.getElementById('bTaxa').value)})}); showToast('Salvo!','success'); fecharModal(); carregarBairros(); } catch(e){} };
}

function editarBairro(id,nome,taxa) { abrirModalBairro({id,nome,taxa_entrega:taxa}); }
async function excluirBairro(id) { if (!confirm('Excluir?')) return; await apiFetch('/api/bairros/'+id,{method:'DELETE'}); carregarBairros(); }

// ENTREGADORES
async function carregarEntregadores() {
  try {
    const d = await (await apiFetch('/api/entregadores')).json();
    document.getElementById('listaEntregadores').innerHTML = d.map(e => '<tr class="hover:bg-gray-50"><td class="px-4 py-3 font-medium">'+e.nome+'</td><td class="px-4 py-3">'+(e.telefone||'-')+'</td><td class="px-4 py-3 text-center"><button onclick="editarEntregador('+e.id+')" class="text-blue-500 mx-1"><i class="fas fa-edit"></i></button><button onclick="excluirEntregador('+e.id+')" class="text-red-500"><i class="fas fa-trash"></i></button></td></tr>').join('');
  } catch(e) { showToast('Erro ao carregar entregadores','error'); }
}

function abrirModalEntregador(e) {
  const ie = !!e;
  document.getElementById('modalContent').innerHTML = '<div class="p-5"><div class="flex justify-between items-center mb-4"><h3 class="font-semibold">'+(ie?'Editar':'Novo')+' Entregador</h3><button onclick="fecharModal()" class="text-gray-400"><i class="fas fa-times"></i></button></div><form id="formEnt" class="space-y-3"><div><label class="text-sm font-medium text-gray-600">Nome *</label><input type="text" id="eNome" value="'+(e?.nome||'')+'" class="w-full border rounded-lg px-4 py-2.5" required></div><div><label class="text-sm font-medium text-gray-600">Telefone</label><input type="text" id="eTel" value="'+(e?.telefone||'')+'" class="w-full border rounded-lg px-4 py-2.5"></div><div class="flex gap-3 pt-2"><button type="submit" class="flex-1 bg-blue-600 text-white py-2.5 rounded-lg font-medium">Salvar</button><button type="button" onclick="fecharModal()" class="px-4 py-2.5 border rounded-lg">Cancelar</button></div></form></div>';
  document.getElementById('modalOverlay').classList.remove('hidden');
  document.getElementById('formEnt').onsubmit = async ev => { ev.preventDefault(); try { const r = await apiFetch('/api/entregadores'+(ie?'/'+e.id:''),{method:ie?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nome:document.getElementById('eNome').value,telefone:document.getElementById('eTel').value})}); if (!r.ok) { const er=await r.json(); showToast(er.error,'error'); return; } showToast('Salvo!','success'); fecharModal(); carregarEntregadores(); } catch(err) { showToast('Erro ao salvar','error'); } };
}

async function editarEntregador(id) { try { const e = await (await apiFetch('/api/entregadores/'+id)).json(); abrirModalEntregador(e); } catch(err) { showToast('Erro ao carregar entregador','error'); } }

async function excluirEntregador(id) { if (!confirm('Desativar?')) return; await apiFetch('/api/entregadores/'+id,{method:'DELETE'}); carregarEntregadores(); }

// COMODATOS
async function carregarComodatos() {
  try {
    const status = document.getElementById('comFiltroStatus')?.value || '';
    const tipo = document.getElementById('comFiltroTipo')?.value || '';
    const periodo = document.getElementById('comFiltroPeriodo')?.value || '';
    
    let url = API + '/api/comodatos?';
    if (status) url += 'status=' + status + '&';
    if (tipo) url += 'tipo_vasilhame=' + tipo + '&';
    if (periodo === 'vencidos') url += 'vencidos=true&';
    if (periodo === 'proximos') url += 'proximos_vencer=true&';
    
    const d = await (await fetch(url)).json();
    
    // Carregar resumo para cards
    const resumo = await (await apiFetch('/api/comodatos/resumo')).json();
    const totalAtivos = resumo.reduce((acc, r) => acc + (r.pendente || 0), 0);
    
    // Carregar vencidos e próximos
    const vencidos = await (await apiFetch('/api/comodatos/vencidos')).json();
    const proximos = await (await apiFetch('/api/comodatos/proximos-vencer')).json();
    
    document.getElementById('comTotalAtivos').textContent = totalAtivos;
    document.getElementById('comVencidos').textContent = vencidos.length;
    document.getElementById('comVencendo').textContent = proximos.length;
    document.getElementById('comDevolvidos').textContent = '0';
    
    document.getElementById('listaComodatos').innerHTML = d.map(c => {
      const pendente = (c.quantidade_emprestada || 0) - (c.quantidade_devolvida || 0);
      const statusColor = {Aberto:'bg-blue-100 text-blue-700', Parcial:'bg-yellow-100 text-yellow-700', Devolvido:'bg-green-100 text-green-700', Cancelado:'bg-red-100 text-red-700'}[c.status] || 'bg-gray-100';
      const tipoLabel = {Botijao:'Botijao', Galao:'Garrafão', Garrafa:'Garrafa', Outro:'Outro'}[c.tipo_vasilhame] || c.tipo_vasilhame;
      const previsao = c.data_devolucao_prevista ? new Date(c.data_devolucao_prevista).toLocaleDateString('pt-BR') : '-';
      const isVencido = c.data_devolucao_prevista && new Date(c.data_devolucao_prevista) < new Date() && ['Aberto','Parcial'].includes(c.status);
      
      return '<tr class="hover:bg-gray-50 '+(isVencido?'bg-red-50':'')+'">'+
        '<td class="px-4 py-3 font-semibold">#'+c.id+'</td>'+
        '<td class="px-4 py-3">'+c.cliente_nome+'</td>'+
        '<td class="px-4 py-3">'+c.produto_nome+'</td>'+
        '<td class="px-4 py-3 text-center"><span class="text-xs px-2 py-1 rounded-full bg-gray-100">'+tipoLabel+'</span></td>'+
        '<td class="px-4 py-3 text-center font-semibold">'+c.quantidade_emprestada+'</td>'+
        '<td class="px-4 py-3 text-center">'+c.quantidade_devolvida+'</td>'+
        '<td class="px-4 py-3 text-center font-bold '+(pendente>0?'text-orange-600':'text-green-600')+'">'+pendente+'</td>'+
        '<td class="px-4 py-3 text-center '+(isVencido?'text-red-600 font-bold':'')+'">'+previsao+'</td>'+
        '<td class="px-4 py-3 text-center"><span class="text-xs px-2 py-1 rounded-full '+statusColor+'">'+c.status+'</span></td>'+
        '<td class="px-4 py-3 text-center space-x-1">'+
          (['Aberto','Parcial'].includes(c.status)?'<button onclick="abrirDevolucao('+c.id+')" class="text-green-500 hover:text-green-700" title="Devolver"><i class="fas fa-undo"></i></button>':'')+
          (['Aberto','Parcial'].includes(c.status)?'<button onclick="abrirRenovacao('+c.id+')" class="text-blue-500 hover:text-blue-700" title="Renovar"><i class="fas fa-sync-alt"></i></button>':'')+
          '<button onclick="verHistorico('+c.id+')" class="text-gray-500 hover:text-gray-700" title="Historico"><i class="fas fa-history"></i></button>'+
          (['Aberto','Parcial'].includes(c.status)?'<button onclick="cancelarComodato('+c.id+')" class="text-red-500 hover:text-red-700" title="Cancelar"><i class="fas fa-times"></i></button>':'')+
        '</td></tr>';
    }).join('') || '<tr><td colspan="10" class="text-center py-8 text-gray-400">Nenhum comodato encontrado</td></tr>';
  } catch(e) { showToast('Erro ao carregar comodatos','error'); }
}

function abrirModalNovoComodato() {
  document.getElementById('modalContent').innerHTML = '<div class="p-5"><div class="flex justify-between items-center mb-4"><h3 class="font-semibold">Novo Emprestimo de Vasilhame</h3><button onclick="fecharModal()" class="text-gray-400"><i class="fas fa-times"></i></button></div><form id="formNovoComodato" class="space-y-3"><div><label class="text-sm font-medium text-gray-600">Cliente *</label><select id="comCliente" class="w-full border rounded-lg px-4 py-2.5" required><option value="">Selecione...</option></select></div><div><label class="text-sm font-medium text-gray-600">Produto (Vasilhame) *</label><select id="comProduto" class="w-full border rounded-lg px-4 py-2.5" required><option value="">Selecione...</option></select></div><div class="grid grid-cols-2 gap-3"><div><label class="text-sm font-medium text-gray-600">Tipo *</label><select id="comTipo" class="w-full border rounded-lg px-4 py-2.5"><option value="Botijao">Botijao</option><option value="Galao">Garrafão</option><option value="Garrafa">Garrafa</option><option value="Outro">Outro</option></select></div><div><label class="text-sm font-medium text-gray-600">Quantidade *</label><input type="number" id="comQtd" min="1" value="1" class="w-full border rounded-lg px-4 py-2.5" required></div></div><div><label class="text-sm font-medium text-gray-600">Periodo (dias) *</label><input type="number" id="comPeriodo" min="1" value="30" class="w-full border rounded-lg px-4 py-2.5" required></div><div><label class="text-sm font-medium text-gray-600">Observacoes</label><textarea id="comObs" class="w-full border rounded-lg px-4 py-2.5" rows="2"></textarea></div><div class="flex gap-3 pt-2"><button type="submit" class="flex-1 bg-orange-600 text-white py-2.5 rounded-lg font-medium">Emprestar</button><button type="button" onclick="fecharModal()" class="px-4 py-2.5 border rounded-lg">Cancelar</button></div></form></div>';
  document.getElementById('modalOverlay').classList.remove('hidden');
  
  // Carregar clientes e produtos
  apiFetch('/api/clientes').then(r=>r.json()).then(clientes => {
    document.getElementById('comCliente').innerHTML = '<option value="">Selecione...</option>' + clientes.map(c=>'<option value="'+c.id+'">'+c.nome+'</option>').join('');
  });
  apiFetch('/api/produtos').then(r=>r.json()).then(produtos => {
    document.getElementById('comProduto').innerHTML = '<option value="">Selecione...</option>' + produtos.map(p=>'<option value="'+p.id+'">'+p.nome+' ('+p.categoria+')</option>').join('');
  });
  
  document.getElementById('formNovoComodato').onsubmit = async e => {
    e.preventDefault();
    try {
      const r = await apiFetch('/api/comodatos', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({
        cliente_id: parseInt(document.getElementById('comCliente').value),
        produto_vasilhame_id: parseInt(document.getElementById('comProduto').value),
        tipo_vasilhame: document.getElementById('comTipo').value,
        quantidade: parseInt(document.getElementById('comQtd').value),
        periodo_dias: parseInt(document.getElementById('comPeriodo').value),
        observacoes: document.getElementById('comObs').value
      })});
      if (!r.ok) { const e=await r.json(); showToast(e.error,'error'); return; }
      showToast('Emprestimo realizado!','success');
      fecharModal();
      carregarComodatos();
    } catch(e) { showToast('Erro ao criar comodato','error'); }
  };
}

function abrirDevolucao(id) {
  document.getElementById('modalContent').innerHTML = '<div class="p-5"><div class="flex justify-between items-center mb-4"><h3 class="font-semibold">Devolucao de Vasilhame</h3><button onclick="fecharModal()" class="text-gray-400"><i class="fas fa-times"></i></button></div><form id="formDev" class="space-y-3"><div><label class="text-sm font-medium text-gray-600">Quantidade a Devolver *</label><input type="number" id="devQtd" min="1" value="1" class="w-full border rounded-lg px-4 py-2.5" required></div><div><label class="text-sm font-medium text-gray-600">Observacoes</label><textarea id="devObs" class="w-full border rounded-lg px-4 py-2.5" rows="2"></textarea></div><div class="flex gap-3 pt-2"><button type="submit" class="flex-1 bg-green-600 text-white py-2.5 rounded-lg font-medium">Confirmar Devolucao</button><button type="button" onclick="fecharModal()" class="px-4 py-2.5 border rounded-lg">Cancelar</button></div></form></div>';
  document.getElementById('modalOverlay').classList.remove('hidden');
  
  document.getElementById('formDev').onsubmit = async e => {
    e.preventDefault();
    try {
      const r = await apiFetch('/api/comodatos/'+id+'/devolver', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({
        quantidade_devolvida: parseInt(document.getElementById('devQtd').value),
        observacoes: document.getElementById('devObs').value
      })});
      if (!r.ok) { const e=await r.json(); showToast(e.error,'error'); return; }
      showToast('Devolvido com sucesso!','success');
      fecharModal();
      carregarComodatos();
    } catch(e) { showToast('Erro ao devolver','error'); }
  };
}

function abrirRenovacao(id) {
  document.getElementById('modalContent').innerHTML = '<div class="p-5"><div class="flex justify-between items-center mb-4"><h3 class="font-semibold">Renovar Emprestimo</h3><button onclick="fecharModal()" class="text-gray-400"><i class="fas fa-times"></i></button></div><form id="formRenovar" class="space-y-3"><div><label class="text-sm font-medium text-gray-600">Periodo Adicional (dias) *</label><input type="number" id="renovPeriodo" min="1" value="30" class="w-full border rounded-lg px-4 py-2.5" required></div><div><label class="text-sm font-medium text-gray-600">Observacoes</label><textarea id="renovObs" class="w-full border rounded-lg px-4 py-2.5" rows="2"></textarea></div><div class="flex gap-3 pt-2"><button type="submit" class="flex-1 bg-blue-600 text-white py-2.5 rounded-lg font-medium">Renovar</button><button type="button" onclick="fecharModal()" class="px-4 py-2.5 border rounded-lg">Cancelar</button></div></form></div>';
  document.getElementById('modalOverlay').classList.remove('hidden');
  
  document.getElementById('formRenovar').onsubmit = async e => {
    e.preventDefault();
    try {
      const r = await apiFetch('/api/comodatos/'+id+'/renovar', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({
        novo_periodo_dias: parseInt(document.getElementById('renovPeriodo').value),
        observacoes: document.getElementById('renovObs').value
      })});
      if (!r.ok) { const e=await r.json(); showToast(e.error,'error'); return; }
      showToast('Emprestimo renovado!','success');
      fecharModal();
      carregarComodatos();
    } catch(e) { showToast('Erro ao renovar','error'); }
  };
}

async function verHistorico(id) {
  try {
    const c = await (await apiFetch('/api/comodatos/'+id)).json();
    const historico = c.historico || [];
    
    let html = '<div class="p-5"><div class="flex justify-between items-center mb-4"><h3 class="font-semibold">Historico do Comodato #'+id+'</h3><button onclick="fecharModal()" class="text-gray-400"><i class="fas fa-times"></i></button></div>';
    html += '<div class="mb-4 text-sm text-gray-600"><p><strong>Cliente:</strong> '+c.cliente_nome+'</p><p><strong>Produto:</strong> '+c.produto_nome+'</p><p><strong>Quantidade:</strong> '+c.quantidade_emprestada+'</p><p><strong>Status:</strong> '+c.status+'</p></div>';
    html += '<div class="space-y-2 max-h-64 overflow-y-auto">';
    
    if (historico.length === 0) {
      html += '<p class="text-gray-400 text-center py-4">Nenhum registro</p>';
    } else {
      historico.forEach(h => {
        const acoes = {CRIACAO:'Criado', RENOVACAO:'Renovado', DEVOLUCAO:'Devolvido', CANCELAMENTO:'Cancelado', MIGRACAO:'Migrado'}[h.acao] || h.acao;
        const cores = {CRIACAO:'bg-blue-100', RENOVACAO:'bg-yellow-100', DEVOLUCAO:'bg-green-100', CANCELAMENTO:'bg-red-100'}[h.acao] || 'bg-gray-100';
        html += '<div class="'+cores+' p-3 rounded-lg"><div class="flex justify-between text-sm"><span class="font-medium">'+acoes+'</span><span class="text-gray-500">'+new Date(h.data_acao).toLocaleString('pt-BR')+'</span></div><p class="text-xs text-gray-600 mt-1">'+h.observacoes+'</p></div>';
      });
    }
    
    html += '</div></div>';
    document.getElementById('modalContent').innerHTML = html;
    document.getElementById('modalOverlay').classList.remove('hidden');
  } catch(e) { showToast('Erro ao carregar historico','error'); }
}

async function cancelarComodato(id) {
  if (!confirm('Tem certeza que deseja cancelar este comodato?')) return;
  try {
    const r = await apiFetch('/api/comodatos/'+id+'/cancelar', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({observacoes:'Cancelado pelo usuario'})});
    if (!r.ok) { const e=await r.json(); showToast(e.error,'error'); return; }
    showToast('Comodato cancelado!','success');
    carregarComodatos();
  } catch(e) { showToast('Erro ao cancelar','error'); }
}

// ESTOQUE
async function carregarEstoque() {
  try {
    const d = await (await apiFetch('/api/produtos')).json();
    document.getElementById('listaEstoque').innerHTML = d.map(p => {
      const baixo = (p.qtd_cheios||0)<=p.estoque_minimo;
      return '<tr class="hover:bg-gray-50 '+(baixo?'bg-red-50':'')+'"><td class="px-4 py-3 font-medium">'+p.nome+'</td><td class="px-4 py-3 text-center">'+(p.qtd_cheios||0)+'</td><td class="px-4 py-3 text-center">'+(p.qtd_vazios||0)+'</td><td class="px-4 py-3 text-center">'+p.estoque_minimo+'</td><td class="px-4 py-3 text-center">'+(baixo?'<span class="text-xs px-2 py-1 rounded-full bg-red-100 text-red-700">Baixo</span>':'<span class="text-xs px-2 py-1 rounded-full bg-green-100 text-green-700">OK</span>')+'</td><td class="px-4 py-3 text-center"><button onclick="ajustarEstoque('+p.id+',\''+p.nome+'\','+(p.qtd_cheios||0)+','+(p.qtd_vazios||0)+')" class="text-blue-500"><i class="fas fa-edit"></i> Ajustar</button></td></tr>';
    }).join('');
  } catch(e) { showToast('Erro ao carregar estoque','error'); }
}

function ajustarEstoque(pid, nome, cheios, vazios) {
  document.getElementById('modalContent').innerHTML = '<div class="p-5"><div class="flex justify-between items-center mb-4"><h3 class="font-semibold">Estoque - '+nome+'</h3><button onclick="fecharModal()" class="text-gray-400"><i class="fas fa-times"></i></button></div><form id="formEst" class="space-y-3"><div><label class="text-sm">Cheios</label><input type="number" id="sCheios" value="'+cheios+'" min="0" class="w-full border rounded-lg px-4 py-2.5"></div><div><label class="text-sm">Vazios</label><input type="number" id="sVazios" value="'+vazios+'" min="0" class="w-full border rounded-lg px-4 py-2.5"></div><div class="flex gap-3 pt-2"><button type="submit" class="flex-1 bg-blue-600 text-white py-2.5 rounded-lg">Salvar</button><button type="button" onclick="fecharModal()" class="px-4 py-2.5 border rounded-lg">Cancelar</button></div></form></div>';
  document.getElementById('modalOverlay').classList.remove('hidden');
  document.getElementById('formEst').onsubmit = async e => { e.preventDefault(); await apiFetch('/api/produtos/'+pid+'/estoque',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({qtd_cheios:parseInt(document.getElementById('sCheios').value),qtd_vazios:parseInt(document.getElementById('sVazios').value)})}); showToast('Atualizado!','success'); fecharModal(); carregarEstoque(); };
}

// ENTREGAS
async function carregarEntregadoresSelect2() {
  try {
    const d = await (await apiFetch('/api/entregadores')).json();
    const s = document.getElementById('entregaEntregador');
    s.innerHTML = '<option value="">Selecione...</option><option value="todos">Todos os Entregadores</option>';
    d.forEach(e => { s.innerHTML += '<option value="'+e.id+'">'+e.nome+'</option>'; });
  } catch(e) { showToast('Erro ao carregar entregadores','error'); }
}

async function carregarPrestacao() {
  const id = document.getElementById('entregaEntregador').value;
  if (!id) { document.getElementById('prestacaoContas').classList.add('hidden'); return; }
  try {
    const d = await (await apiFetch('/api/vendas/entregador/'+id+'/prestacao')).json();
    document.getElementById('prestacaoContas').classList.remove('hidden');
    document.getElementById('prestDinheiro').textContent=fmt(d.resumo.total_dinheiro);
    document.getElementById('prestPix').textContent=fmt(d.resumo.total_pix);
    document.getElementById('prestCartao').textContent=fmt(d.resumo.total_cartao);
    document.getElementById('prestTotal').textContent=fmt(d.resumo.total_geral);
    const isTodos = id === 'todos';
    document.getElementById('listaPrestacao').innerHTML = d.vendas.map(v => '<tr class="hover:bg-gray-50"><td class="px-4 py-3">#'+v.id+'</td><td class="px-4 py-3">'+v.cliente_nome+'</td>'+(isTodos?'<td class="px-4 py-3 text-sm text-gray-600">'+(v.entregador_nome||'-')+'</td>':'')+'<td class="px-4 py-3 text-right font-semibold">'+fmt(v.valor_total)+'</td><td class="px-4 py-3 text-center"><span class="text-xs px-2 py-1 rounded-full bg-gray-100">'+(v.forma_pagamento||'-')+'</span></td></tr>').join('') || '<tr><td colspan="'+(isTodos?5:4)+'" class="text-center py-4 text-gray-400">Nenhuma entrega</td></tr>';
    if (isTodos) {
      const thead = document.querySelector('#listaPrestacao')?.closest('table')?.querySelector('thead tr');
      if (thead && !thead.querySelector('.th-entregador')) {
        const th = document.createElement('th');
        th.className = 'text-left px-4 py-3 th-entregador';
        th.textContent = 'Entregador';
        thead.children[1].after(th);
      }
    } else {
      const th = document.querySelector('.th-entregador');
      if (th) th.remove();
    }
  } catch(e) { showToast('Erro ao carregar prestacao','error'); }
}

// RELATORIOS
async function gerarRelatorioVendas() {
  try {
    const di = document.getElementById('relDataInicio').value, df = document.getElementById('relDataFim').value;
    const d = await (await apiFetch('/api/relatorios/vendas-periodo?data_inicio='+di+'&data_fim='+df)).json();
    const e = configCache.empresa || {};
    let h = '<div class="bg-gray-50 rounded-lg p-4 mb-4 border">';
    h += '<div class="flex items-center gap-4">';
    if (e.logo) h += '<img src="'+e.logo+'" class="h-12 object-contain">';
    h += '<div><p class="font-bold text-gray-800">'+(e.nome_fantasia || e.razao_social || 'Deposito')+'</p>';
    if (e.cnpj) h += '<p class="text-xs text-gray-500">CNPJ: '+e.cnpj+'</p>';
    if (e.telefone) h += '<p class="text-xs text-gray-500">Tel: '+e.telefone+'</p>';
    h += '</div></div>';
    h += '<p class="text-sm text-gray-600 mt-2 font-semibold">Relatorio de Vendas: '+di+' a '+df+'</p></div>';
    h += '<div class="grid grid-cols-4 gap-3 mb-4">';
    h += '<div class="bg-green-50 rounded-lg p-3 text-center"><p class="text-xs text-green-600">Dinheiro</p><p class="font-bold">'+fmt(d.resumo.total_dinheiro)+'</p></div>';
    h += '<div class="bg-blue-50 rounded-lg p-3 text-center"><p class="text-xs text-blue-600">PIX</p><p class="font-bold">'+fmt(d.resumo.total_pix)+'</p></div>';
    h += '<div class="bg-purple-50 rounded-lg p-3 text-center"><p class="text-xs text-purple-600">Cartao</p><p class="font-bold">'+fmt(d.resumo.total_cartao)+'</p></div>';
    h += '<div class="bg-gray-50 rounded-lg p-3 text-center"><p class="text-xs text-gray-600">Total</p><p class="font-bold">'+fmt(d.resumo.total_geral)+'</p></div></div>';
    h += '<p class="text-sm text-gray-500">'+d.resumo.quantidade+' venda(s)</p>';
    document.getElementById('relatorioVendas').innerHTML = h;
  } catch(e) { showToast('Erro','error'); }
}

async function gerarRelatorioClientes() {
  try {
    const dias = document.getElementById('relDias').value;
    const d = await (await apiFetch('/api/relatorios/clientes-crm?dias_sem_pedido='+dias)).json();
    const e = configCache.empresa || {};
    let h = '<div class="bg-gray-50 rounded-lg p-4 mb-4 border">';
    h += '<div class="flex items-center gap-4">';
    if (e.logo) h += '<img src="'+e.logo+'" class="h-12 object-contain">';
    h += '<div><p class="font-bold text-gray-800">'+(e.nome_fantasia || e.razao_social || 'Deposito')+'</p>';
    if (e.cnpj) h += '<p class="text-xs text-gray-500">CNPJ: '+e.cnpj+'</p>';
    if (e.telefone) h += '<p class="text-xs text-gray-500">Tel: '+e.telefone+'</p>';
    h += '</div></div>';
    h += '<p class="text-sm text-gray-600 mt-2 font-semibold">Clientes sem pedido ha '+dias+' dias</p></div>';
    h += '<table class="w-full text-sm"><thead class="bg-gray-50"><tr><th class="text-left px-3 py-2">Cliente</th><th class="text-left px-3 py-2">Telefone</th><th class="text-center px-3 py-2">Pedidos</th><th class="text-right px-3 py-2">Total</th><th class="text-left px-3 py-2">Ultimo</th><th class="text-center px-3 py-2">WhatsApp</th></tr></thead><tbody>';
    d.forEach(c => { const u = c.ultimo_pedido ? new Date(c.ultimo_pedido).toLocaleDateString('pt-BR') : 'Nunca'; h += '<tr class="hover:bg-gray-50"><td class="px-3 py-2">'+c.nome+'</td><td class="px-3 py-2">'+c.telefone+'</td><td class="px-3 py-2 text-center">'+(c.total_pedidos||0)+'</td><td class="px-3 py-2 text-right">'+fmt(c.valor_total_gasto)+'</td><td class="px-3 py-2 text-sm">'+u+'</td><td class="px-3 py-2 text-center"><a href="https://wa.me/'+c.telefone.replace(/\D/g,'')+'" target="_blank" class="text-green-500 hover:text-green-700"><i class="fab fa-whatsapp text-lg"></i></a></td></tr>'; });
    h += '</tbody></table>';
    document.getElementById('relatorioClientes').innerHTML = h;
  } catch(e) { showToast('Erro','error'); }
}

function cabecalhoRelatorio(titulo, subtitulo) {
  const e = configCache.empresa || {};
  let h = '<div class="bg-gray-50 rounded-lg p-4 mb-4 border">';
  h += '<div class="flex items-center gap-4">';
  if (e.logo) h += '<img src="'+e.logo+'" class="h-12 object-contain">';
  h += '<div><p class="font-bold text-gray-800">'+(e.nome_fantasia || e.razao_social || 'Deposito')+'</p>';
  if (e.cnpj) h += '<p class="text-xs text-gray-500">CNPJ: '+e.cnpj+'</p>';
  if (e.telefone) h += '<p class="text-xs text-gray-500">Tel: '+e.telefone+'</p>';
  h += '</div></div>';
  h += '<p class="text-sm text-gray-600 mt-2 font-semibold">'+titulo+'</p>';
  if (subtitulo) h += '<p class="text-xs text-gray-500">'+subtitulo+'</p>';
  h += '</div>';
  return h;
}

function imprimirRelatorio(elementId) {
  const el = document.getElementById(elementId);
  if (!el || !el.innerHTML.trim()) { showToast('Gere o relatorio primeiro', 'error'); return; }
  const empresa = configCache.empresa || {};
  const nomeEmpresa = empresa.nome_fantasia || empresa.razao_social || 'Deposito';
  const html = '<!DOCTYPE html><html><head><title>Relatorio - '+nomeEmpresa+'</title><style>body{font-family:Arial,sans-serif;padding:20px;font-size:13px;}table{width:100%;border-collapse:collapse;margin-top:10px;}th,td{border:1px solid #ddd;padding:8px;text-align:left;}th{background:#f3f4f6;font-weight:bold;}tr:nth-child(even){background:#f9fafb;}.text-right{text-align:right;}.text-center{text-align:center;}.font-bold{font-weight:bold;}.text-green-600{color:#16a34a;}.text-red-500{color:#ef4444;}.text-blue-600{color:#2563eb;}.text-purple-600{color:#9333ea;}.text-gray-500{color:#6b7280;}.bg-gray-50{background:#f9fafb;padding:12px;border:1px solid #e5e7eb;border-radius:8px;margin-bottom:16px;}.rounded-lg{border-radius:8px;}.p-4{padding:16px;}.mb-4{margin-bottom:16px;}.border{border:1px solid #e5e7eb;}.flex{display:flex;}.items-center{align-items:center;}.gap-4{gap:16px;}.h-12{height:48px;}.object-contain{object-fit:contain;}</style></head><body><h2 style="text-align:center;margin-bottom:20px;">'+nomeEmpresa+' - Relatorio</h2>'+el.innerHTML+'</body></html>';
  if (window.electronAPI && window.electronAPI.imprimir) {
    window.electronAPI.imprimir(html);
  } else {
    const w = window.open('','_blank');
    w.document.write(html);
    w.document.close();
    w.print();
  }
}

function imprimirPagina(pageId) {
  const el = document.getElementById(pageId);
  if (!el) { showToast('Pagina nao encontrada', 'error'); return; }
  const empresa = configCache.empresa || {};
  const nomeEmpresa = empresa.nome_fantasia || empresa.razao_social || 'Deposito';
  let titulo = 'Relatorio';
  if (pageId === 'page-comodatos') titulo = 'Vasilhames';
  else if (pageId === 'page-estoque') titulo = 'Estoque';
  else if (pageId === 'page-entregas') titulo = 'Prestacao de Contas';
  const conteudo = el.querySelector('.overflow-x-auto') || el.querySelector('table') || el;
  const html = '<!DOCTYPE html><html><head><title>'+titulo+' - '+nomeEmpresa+'</title><style>body{font-family:Arial,sans-serif;padding:20px;font-size:13px;}table{width:100%;border-collapse:collapse;margin-top:10px;}th,td{border:1px solid #ddd;padding:8px;text-align:left;}th{background:#f3f4f6;font-weight:bold;}tr:nth-child(even){background:#f9fafb;}.text-right{text-align:right;}.text-center{text-align:center;}.font-bold{font-weight:bold;}</style></head><body><h2 style="text-align:center;margin-bottom:20px;">'+nomeEmpresa+' - '+titulo+'</h2>'+conteudo.innerHTML+'</body></html>';
  if (window.electronAPI && window.electronAPI.imprimir) {
    window.electronAPI.imprimir(html);
  } else {
    const w = window.open('','_blank');
    w.document.write(html);
    w.document.close();
    w.print();
  }
}

function abrirAbaRelatorio(aba, el) {
  document.querySelectorAll('.rel-conteudo').forEach(x => x.classList.add('hidden'));
  document.querySelectorAll('.rel-tab').forEach(x => { x.classList.remove('bg-blue-600','text-white'); x.classList.add('bg-gray-100','text-gray-600'); });
  document.getElementById('rel-'+aba).classList.remove('hidden');
  if (el) {
    el.classList.remove('bg-gray-100','text-gray-600');
    el.classList.add('bg-blue-600','text-white');
  }
}

async function gerarRelatorioPorCliente() {
  try {
    const di = document.getElementById('relClienteInicio').value, df = document.getElementById('relClienteFim').value;
    let url = API+'/api/relatorios/vendas-por-cliente?';
    if (di) url += 'data_inicio='+di+'&';
    if (df) url += 'data_fim='+df+'&';
    const d = await (await fetch(url)).json();
    let h = cabecalhoRelatorio('Vendas por Cliente', (di||df) ? 'Periodo: '+(di||'Inicio')+' a '+(df||'Agora') : 'Todos os periodos');
    h += '<div class="grid grid-cols-3 gap-3 mb-4">';
    h += '<div class="bg-green-50 rounded-lg p-3 text-center"><p class="text-xs text-green-600">Total Clientes</p><p class="font-bold">'+d.length+'</p></div>';
    const totalVendas = d.reduce((a,b) => a + (b.valor_total||0), 0);
    const totalPedidos = d.reduce((a,b) => a + (b.total_pedidos||0), 0);
    h += '<div class="bg-blue-50 rounded-lg p-3 text-center"><p class="text-xs text-blue-600">Total Pedidos</p><p class="font-bold">'+totalPedidos+'</p></div>';
    h += '<div class="bg-purple-50 rounded-lg p-3 text-center"><p class="text-xs text-purple-600">Faturamento</p><p class="font-bold">'+fmt(totalVendas)+'</p></div></div>';
    h += '<table class="w-full text-sm"><thead class="bg-gray-50"><tr><th class="text-left px-3 py-2">#</th><th class="text-left px-3 py-2">Cliente</th><th class="text-left px-3 py-2">Telefone</th><th class="text-center px-3 py-2">Pedidos</th><th class="text-right px-3 py-2">Total Gasto</th><th class="text-left px-3 py-2">Ultimo Pedido</th></tr></thead><tbody>';
    d.forEach((c, i) => { h += '<tr class="hover:bg-gray-50"><td class="px-3 py-2 text-gray-400">'+(i+1)+'</td><td class="px-3 py-2 font-medium">'+c.nome+'</td><td class="px-3 py-2">'+c.telefone+'</td><td class="px-3 py-2 text-center">'+c.total_pedidos+'</td><td class="px-3 py-2 text-right font-semibold">'+fmt(c.valor_total)+'</td><td class="px-3 py-2 text-sm">'+(c.ultimo_pedido ? new Date(c.ultimo_pedido).toLocaleString('pt-BR') : '-')+'</td></tr>'; });
    h += '</tbody></table>';
    document.getElementById('relatorioPorCliente').innerHTML = h;
  } catch(e) { showToast('Erro','error'); }
}

async function gerarRelatorioPorProduto() {
  try {
    const di = document.getElementById('relProdutoInicio').value, df = document.getElementById('relProdutoFim').value;
    let url = API+'/api/relatorios/vendas-por-produto?';
    if (di) url += 'data_inicio='+di+'&';
    if (df) url += 'data_fim='+df+'&';
    const d = await (await fetch(url)).json();
    let h = cabecalhoRelatorio('Vendas por Produto', (di||df) ? 'Periodo: '+(di||'Inicio')+' a '+(df||'Agora') : 'Todos os periodos');
    const totalQtd = d.reduce((a,b) => a + (b.total_vendido||0), 0);
    const totalVal = d.reduce((a,b) => a + (b.valor_total||0), 0);
    h += '<div class="grid grid-cols-3 gap-3 mb-4">';
    h += '<div class="bg-orange-50 rounded-lg p-3 text-center"><p class="text-xs text-orange-600">Produtos Diferentes</p><p class="font-bold">'+d.length+'</p></div>';
    h += '<div class="bg-blue-50 rounded-lg p-3 text-center"><p class="text-xs text-blue-600">Unidades Vendidas</p><p class="font-bold">'+totalQtd+'</p></div>';
    h += '<div class="bg-green-50 rounded-lg p-3 text-center"><p class="text-xs text-green-600">Faturamento</p><p class="font-bold">'+fmt(totalVal)+'</p></div></div>';
    h += '<table class="w-full text-sm"><thead class="bg-gray-50"><tr><th class="text-left px-3 py-2">#</th><th class="text-left px-3 py-2">Produto</th><th class="text-left px-3 py-2">Categoria</th><th class="text-center px-3 py-2">Qtd Vendida</th><th class="text-center px-3 py-2">Pedidos</th><th class="text-right px-3 py-2">Faturamento</th></tr></thead><tbody>';
    d.forEach((p, i) => { h += '<tr class="hover:bg-gray-50"><td class="px-3 py-2 text-gray-400">'+(i+1)+'</td><td class="px-3 py-2 font-medium">'+p.nome+'</td><td class="px-3 py-2"><span class="text-xs bg-gray-100 px-2 py-0.5 rounded-full">'+p.categoria+'</span></td><td class="px-3 py-2 text-center font-semibold">'+p.total_vendido+'</td><td class="px-3 py-2 text-center">'+p.num_pedidos+'</td><td class="px-3 py-2 text-right font-semibold">'+fmt(p.valor_total)+'</td></tr>'; });
    h += '</tbody></table>';
    document.getElementById('relatorioPorProduto').innerHTML = h;
  } catch(e) { showToast('Erro','error'); }
}

async function gerarRelatorioMaisVendidos() {
  try {
    const di = document.getElementById('relMaisInicio').value, df = document.getElementById('relMaisFim').value, lim = document.getElementById('relMaisLimite').value;
    let url = API+'/api/relatorios/mais-vendidos?limite='+lim+'&';
    if (di) url += 'data_inicio='+di+'&';
    if (df) url += 'data_fim='+df+'&';
    const d = await (await fetch(url)).json();
    let h = cabecalhoRelatorio('Produtos Mais Vendidos - Top '+lim, (di||df) ? 'Periodo: '+(di||'Inicio')+' a '+(df||'Agora') : 'Todos os periodos');
    h += '<div class="space-y-2">';
    const maxQtd = d.length > 0 ? d[0].total_vendido : 1;
    d.forEach((p, i) => { const pct = Math.round((p.total_vendido / maxQtd) * 100); const medal = i===0?'text-yellow-500':i===1?'text-gray-400':i===2?'text-orange-400':'text-gray-300'; h += '<div class="flex items-center gap-3 p-3 bg-gray-50 rounded-lg"><span class="text-lg font-bold '+medal+' w-8 text-center">'+(i+1)+'</span><div class="flex-1"><div class="flex justify-between"><span class="font-medium text-sm">'+p.nome+'</span><span class="text-sm text-gray-500">'+p.total_vendido+' un.</span></div><div class="w-full bg-gray-200 rounded-full h-2 mt-1"><div class="bg-blue-500 h-2 rounded-full" style="width:'+pct+'%"></div></div></div><span class="font-semibold text-sm text-green-600">'+fmt(p.valor_total)+'</span></div>'; });
    h += '</div>';
    document.getElementById('relatorioMaisVendidos').innerHTML = h;
  } catch(e) { showToast('Erro','error'); }
}

async function gerarRelatorioMenosVendidos() {
  try {
    const di = document.getElementById('relMenosInicio').value, df = document.getElementById('relMenosFim').value, lim = document.getElementById('relMenosLimite').value;
    let url = API+'/api/relatorios/menos-vendidos?limite='+lim+'&';
    if (di) url += 'data_inicio='+di+'&';
    if (df) url += 'data_fim='+df+'&';
    const d = await (await fetch(url)).json();
    let h = cabecalhoRelatorio('Produtos Menos Vendidos - Bottom '+lim, (di||df) ? 'Periodo: '+(di||'Inicio')+' a '+(df||'Agora') : 'Todos os periodos');
    h += '<table class="w-full text-sm"><thead class="bg-gray-50"><tr><th class="text-left px-3 py-2">#</th><th class="text-left px-3 py-2">Produto</th><th class="text-left px-3 py-2">Categoria</th><th class="text-center px-3 py-2">Qtd Vendida</th><th class="text-right px-3 py-2">Faturamento</th></tr></thead><tbody>';
    d.forEach((p, i) => { h += '<tr class="hover:bg-gray-50"><td class="px-3 py-2 text-gray-400">'+(i+1)+'</td><td class="px-3 py-2 font-medium">'+p.nome+'</td><td class="px-3 py-2"><span class="text-xs bg-gray-100 px-2 py-0.5 rounded-full">'+p.categoria+'</span></td><td class="px-3 py-2 text-center font-semibold text-red-500">'+p.total_vendido+'</td><td class="px-3 py-2 text-right font-semibold">'+fmt(p.valor_total)+'</td></tr>'; });
    h += '</tbody></table>';
    document.getElementById('relatorioMenosVendidos').innerHTML = h;
  } catch(e) { showToast('Erro','error'); }
}

async function gerarRelatorioDetalheVendas() {
  try {
    const di = document.getElementById('relVendaInicio').value, df = document.getElementById('relVendaFim').value;
    const st = document.getElementById('relVendaStatus').value;
    const pg = document.getElementById('relVendaPagamento').value;
    let url = API+'/api/relatorios/detalhe-vendas?';
    if (di) url += 'data_inicio='+di+'&';
    if (df) url += 'data_fim='+df+'&';
    if (st) url += 'status='+st+'&';
    if (pg) url += 'forma_pagamento='+pg+'&';
    const d = await (await fetch(url)).json();
    let h = cabecalhoRelatorio('Detalhe de Vendas', d.quantidade+' venda(s) - Total: '+fmt(d.total_geral));
    h += '<div class="grid grid-cols-4 gap-3 mb-4">';
    h += '<div class="bg-green-50 rounded-lg p-3 text-center"><p class="text-xs text-green-600">Dinheiro</p><p class="font-bold">'+fmt(d.vendas.filter(v=>v.forma_pagamento==='Dinheiro').reduce((a,b)=>a+b.valor_total,0))+'</p></div>';
    h += '<div class="bg-blue-50 rounded-lg p-3 text-center"><p class="text-xs text-blue-600">PIX</p><p class="font-bold">'+fmt(d.vendas.filter(v=>v.forma_pagamento==='PIX').reduce((a,b)=>a+b.valor_total,0))+'</p></div>';
    h += '<div class="bg-purple-50 rounded-lg p-3 text-center"><p class="text-xs text-purple-600">Cartao</p><p class="font-bold">'+fmt(d.vendas.filter(v=>v.forma_pagamento?.includes('Cartao')).reduce((a,b)=>a+b.valor_total,0))+'</p></div>';
    h += '<div class="bg-gray-50 rounded-lg p-3 text-center"><p class="text-xs text-gray-600">Total</p><p class="font-bold">'+fmt(d.total_geral)+'</p></div></div>';
    h += '<div class="overflow-x-auto"><table class="w-full text-sm"><thead class="bg-gray-50"><tr><th class="text-left px-3 py-2">#</th><th class="text-left px-3 py-2">Data</th><th class="text-left px-3 py-2">Cliente</th><th class="text-center px-3 py-2">Status</th><th class="text-center px-3 py-2">Pagamento</th><th class="text-right px-3 py-2">Total</th></tr></thead><tbody>';
    d.vendas.forEach(v => { const stColor = {Pendente:'bg-yellow-100 text-yellow-700','Em Rota':'bg-blue-100 text-blue-700',Entregue:'bg-green-100 text-green-700',Cancelado:'bg-red-100 text-red-700'}[v.status]||'bg-gray-100'; h += '<tr class="hover:bg-gray-50"><td class="px-3 py-2 font-semibold">#'+v.id+'</td><td class="px-3 py-2 text-sm">'+new Date(v.data_hora).toLocaleString('pt-BR')+'</td><td class="px-3 py-2">'+(v.cliente_nome||'-')+'</td><td class="px-3 py-2 text-center"><span class="text-xs px-2 py-1 rounded-full '+stColor+'">'+v.status+'</span></td><td class="px-3 py-2 text-center"><span class="text-xs bg-gray-100 px-2 py-1 rounded-full">'+(v.forma_pagamento||'-')+'</span></td><td class="px-3 py-2 text-right font-semibold">'+fmt(v.valor_total)+'</td></tr>'; });
    h += '</tbody></table></div>';
    document.getElementById('relatorioDetalheVendas').innerHTML = h;
  } catch(e) { showToast('Erro','error'); }
}

// WHATSAPP
let waPollingInterval = null;

async function carregarWhatsApp() {
  await waVerificarStatus();
  await waCarregarConversas();
  await waCarregarConfig();
  if (waPollingInterval) clearInterval(waPollingInterval);
  waPollingInterval = setInterval(waVerificarStatus, 5000);
}

async function waVerificarStatus() {
  try {
    const d = await (await apiFetch('/api/whatsapp/status')).json();
    const badge = document.getElementById('waStatusBadge');
    const btnConectar = document.getElementById('waBtnConectar');
    const btnDesconectar = document.getElementById('waBtnDesconectar');
    const qrSection = document.getElementById('waQRSection');

    if (d.status === 'Conectado') {
      badge.textContent = 'Conectado';
      badge.className = 'px-3 py-1 rounded-full text-sm font-medium bg-green-100 text-green-700';
      btnConectar.classList.add('hidden');
      btnDesconectar.classList.remove('hidden');
      qrSection.classList.add('hidden');
    } else if (d.status === 'Aguardando QR' && d.qr) {
      badge.textContent = 'Aguardando QR';
      badge.className = 'px-3 py-1 rounded-full text-sm font-medium bg-yellow-100 text-yellow-700';
      btnConectar.classList.add('hidden');
      btnDesconectar.classList.remove('hidden');
      qrSection.classList.remove('hidden');
      document.getElementById('waQRCode').innerHTML = '<img src="https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=' + encodeURIComponent(d.qr) + '" alt="QR Code" class="w-48 h-48">';
    } else {
      badge.textContent = d.status || 'Desconectado';
      badge.className = 'px-3 py-1 rounded-full text-sm font-medium bg-red-100 text-red-700';
      btnConectar.classList.remove('hidden');
      btnDesconectar.classList.add('hidden');
      qrSection.classList.add('hidden');
    }
  } catch(e) { console.error(e); }
}

async function waConectar() {
  try {
    showToast('Conectando ao WhatsApp...', 'info');
    await apiFetch('/api/whatsapp/connect', { method: 'POST' });
    setTimeout(waVerificarStatus, 2000);
  } catch(e) { showToast('Erro ao conectar', 'error'); }
}

async function waDesconectar() {
  try {
    await apiFetch('/api/whatsapp/disconnect', { method: 'POST' });
    showToast('Desconectado', 'info');
    waVerificarStatus();
  } catch(e) { showToast('Erro ao desconectar', 'error'); }
}

async function waLimparDados() {
  if (!confirm('Isso ira apagar todos os dados da conexao WhatsApp (credenciais, sessoes). O QR Code sera gerado novamente na proxima conexao. Continuar?')) return;
  try {
    showToast('Limpando dados...', 'info');
    const res = await apiFetch('/api/whatsapp/clear-data', { method: 'POST' });
    const data = await res.json();
    if (data.ok) {
      showToast('Dados limpos! Clique em Conectar para gerar novo QR Code.', 'success');
      waVerificarStatus();
    } else {
      showToast('Erro ao limpar dados: ' + (data.error || ''), 'error');
    }
  } catch(e) { showToast('Erro ao limpar dados', 'error'); }
}

async function waToggleAtivo() {
  const ativo = document.getElementById('waAtivoToggle').checked;
  try {
    await apiFetch('/api/whatsapp/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ativo })
    });
    showToast(ativo ? 'Atendente ativado' : 'Atendente desativado', 'success');
  } catch(e) { showToast('Erro', 'error'); }
}

async function waSalvarConfig() {
  try {
    await apiFetch('/api/whatsapp/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        horario_inicio: document.getElementById('waHorarioInicio').value,
        horario_fim: document.getElementById('waHorarioFim').value,
        horario_domingo_inicio: document.getElementById('waHorarioDomInicio').value,
        horario_domingo_fim: document.getElementById('waHorarioDomFim').value
      })
    });
    showToast('Config salva!', 'success');
  } catch(e) { showToast('Erro ao salvar', 'error'); }
}

async function waCarregarConfig() {
  try {
    const c = await (await apiFetch('/api/whatsapp/config')).json();
    document.getElementById('waAtivoToggle').checked = c.ativo || false;
    if (c.horario_inicio) document.getElementById('waHorarioInicio').value = c.horario_inicio;
    if (c.horario_fim) document.getElementById('waHorarioFim').value = c.horario_fim;
    if (c.horario_domingo_inicio) document.getElementById('waHorarioDomInicio').value = c.horario_domingo_inicio;
    if (c.horario_domingo_fim) document.getElementById('waHorarioDomFim').value = c.horario_domingo_fim;
  } catch(e) { showToast('Erro ao carregar config WhatsApp','error'); }
}

async function waCarregarConversas() {
  try {
    const d = await (await apiFetch('/api/whatsapp/conversas')).json();
    const el = document.getElementById('waListaConversas');
    if (d.length === 0) {
      el.innerHTML = '<p class="text-gray-400 text-sm text-center py-8">Nenhuma conversa ativa</p>';
      return;
    }
    el.innerHTML = d.map(c => {
      const nome = c.nome || c.telefone;
      const estado = c.estado || 'INICIO';
      const ultima = c.historico?.length ? c.historico[c.historico.length - 1].mensagem : '';
      return '<div class="p-3 bg-gray-50 rounded-lg border cursor-pointer hover:bg-blue-50" onclick="waSelecionarConversa(\'' + c.telefone + '\')"><div class="flex justify-between items-center"><div><p class="font-medium text-sm">' + nome + '</p><p class="text-xs text-gray-500">' + c.telefone + '</p></div><span class="text-xs px-2 py-1 rounded-full bg-blue-100 text-blue-700">' + estado + '</span></div><p class="text-xs text-gray-400 mt-1 truncate">' + ultima + '</p></div>';
    }).join('');
  } catch(e) { showToast('Erro ao carregar conversas','error'); }
}

function waSelecionarConversa(telefone) {
  document.getElementById('waChatTelefone').value = telefone;
}

async function waEnviarMensagem() {
  const tel = document.getElementById('waChatTelefone').value;
  const msg = document.getElementById('waChatMensagem').value;
  if (!tel || !msg) { showToast('Preencha telefone e mensagem', 'error'); return; }
  try {
    await apiFetch('/api/whatsapp/enviar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ telefone: tel, mensagem: msg })
    });
    adicionarMensagemChat(tel, msg, 'enviado');
    document.getElementById('waChatMensagem').value = '';
  } catch(e) { showToast('Erro ao enviar', 'error'); }
}

function adicionarMensagemChat(telefone, mensagem, tipo) {
  const el = document.getElementById('waChatMensagens');
  if (el.querySelector('p.text-gray-400')) el.innerHTML = '';
  const div = document.createElement('div');
  div.className = 'mb-2 ' + (tipo === 'enviado' ? 'text-right' : 'text-left');
  const cores = tipo === 'enviado' ? 'bg-green-500 text-white' : 'bg-white border text-gray-800';
  div.innerHTML = '<div class="inline-block px-3 py-2 rounded-lg text-sm max-w-xs ' + cores + '"><p class="text-xs text-gray-400 mb-1">' + telefone + '</p>' + mensagem + '</div>';
  el.appendChild(div);
  el.scrollTop = el.scrollHeight;
}

socket.on('whatsapp:chat', d => {
  adicionarMensagemChat(d.telefone, d.mensagem, d.tipo === 'pedido' ? 'enviado' : 'recebido');
  waCarregarConversas();
});

socket.on('whatsapp:pedido', d => {
  showToast('Pedido #' + d.venda_id + ' - ' + d.cliente + ' - ' + fmt(d.total), 'success');
  carregarDashboard();
});

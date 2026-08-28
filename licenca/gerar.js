#!/usr/bin/env node

const crypto = require('crypto');
const readline = require('readline');

const HMAC_SECRET = 'd3p0s1t0p4v_l1c3nc3_s3cr3t_2025!@#$%';

function gerarAssinatura(dados) {
  return crypto.createHmac('sha256', HMAC_SECRET)
    .update(dados)
    .digest('hex');
}

function criarChave(nomeCliente, dataExpiracao) {
  const payload = `${nomeCliente.toUpperCase()}|${dataExpiracao}`;
  const assinatura = gerarAssinatura(payload);
  const chave = Buffer.from(`${payload}|${assinatura}`).toString('base64url');
  return chave;
}

function validarLocal(chave) {
  try {
    const decodificada = Buffer.from(chave, 'base64url').toString('utf8');
    const partes = decodificada.split('|');
    if (partes.length !== 3) return false;
    const [nome, dataExp, assinaturaRecebida] = partes;
    const payload = `${nome}|${dataExp}`;
    const assinaturaEsperada = gerarAssinatura(payload);
    return assinaturaRecebida === assinaturaEsperada;
  } catch (e) {
    return false;
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function perguntar(texto) {
  return new Promise(resolve => rl.question(texto, resolve));
}

async function main() {
  console.log('===========================================');
  console.log('  Gerador de Chaves - Deposito PDV');
  console.log('===========================================\n');

  const nome = (await perguntar('Nome do cliente: ')).trim();
  if (!nome) { console.log('Nome invalido.'); rl.close(); return; }

  console.log('\nPeriodos disponiveis:');
  console.log('  1 - 30 dias (1 mes)');
  console.log('  2 - 90 dias (3 meses)');
  console.log('  3 - 180 dias (6 meses)');
  console.log('  4 - 365 dias (1 ano)');
  console.log('  5 - Personalizado');

  const opcao = (await perguntar('\nEscolha (1-5): ')).trim();

  let dias;
  switch (opcao) {
    case '1': dias = 30; break;
    case '2': dias = 90; break;
    case '3': dias = 180; break;
    case '4': dias = 365; break;
    case '5':
      dias = parseInt((await perguntar('Quantos dias: ')).trim());
      if (isNaN(dias) || dias <= 0) { console.log('Valor invalido.'); rl.close(); return; }
      break;
    default:
      console.log('Opcao invalida.');
      rl.close();
      return;
  }

  const dataExpiracao = new Date();
  dataExpiracao.setDate(dataExpiracao.getDate() + dias);
  const dataFormatada = dataExpiracao.toISOString().split('T')[0].replace(/-/g, '');

  const chave = criarChave(nome, dataFormatada);

  const dataExibicao = dataExpiracao.toLocaleDateString('pt-BR');

  console.log('\n===========================================');
  console.log('  CHAVE GERADA COM SUCESSO');
  console.log('===========================================');
  console.log('  Cliente:      ' + nome);
  console.log('  Expira em:    ' + dataExibicao + ' (' + dias + ' dias)');
  console.log('  Chave:');
  console.log('  ' + chave);
  console.log('===========================================');

  const valida = validarLocal(chave);
  console.log('  Verificacao:  ' + (valida ? 'OK' : 'ERRO'));

  rl.close();
}

main();

import fetch from 'node-fetch';
import 'dotenv/config';

const ASAAS_BASE_URL = 'https://api-sandbox.asaas.com/v3';
const ASAAS_TOKEN = process.env.ASAAS_API_KEY;

async function createCustomer() {
  const res = await fetch(`${ASAAS_BASE_URL}/customers`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'access_token': ASAAS_TOKEN
    },
    body: JSON.stringify({
      name: 'Cliente Teste JS',
      email: 'clientejs@teste.com',
      cpfCnpj: '39053344705'
    })
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(JSON.stringify(data));
  }

  console.log('✔ Cliente criado:', data.id);
  return data.id;
}

async function tokenizeCard(customerId) {
  const res = await fetch(`${ASAAS_BASE_URL}/creditCard/tokenizeCreditCard`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'access_token': ASAAS_TOKEN
    },
    body: JSON.stringify({
      customer: customerId,
      creditCard: {
        holderName: 'JOAO DA SILVA',
        number: '4111111111111111',
        expiryMonth: '12',
        expiryYear: '2028',
        ccv: '123'
      },
    creditCardHolderInfo: {
    name: 'JOAO DA SILVA',
    email: 'joao.silva@teste.com',
    cpfCnpj: '39053344705',
    postalCode: '01310930',
    addressNumber: '100',
    addressComplement: null,
    phone: '1130000000',        // FIXO com DDD
    mobilePhone: '11999998888'  // CELULAR com DDD
  },
  remoteIp: '127.0.0.1'
    })
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(JSON.stringify(data));
  }

  console.log('Cartão tokenizado:', data.creditCardToken);
}

(async () => {
  try {
    const customerId = await createCustomer();
    await tokenizeCard(customerId);
  } catch (err) {
    console.error('ERRO:', err.message);
  }
})();


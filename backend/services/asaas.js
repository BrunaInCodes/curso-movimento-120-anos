import fetch from 'node-fetch';

const ASAAS_BASE_URL =
  process.env.ASAAS_ENV === 'production'
    ? 'https://api.asaas.com/v3'
    : 'https://api-sandbox.asaas.com/v3';

export async function tokenizeCreditCard(card) {
  const response = await fetch(`${ASAAS_BASE_URL}/creditCard/tokenize`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      access_token: process.env.ASAAS_API_KEY
    },
    body: JSON.stringify({
      creditCard: card
    })
  });

  if (!response.ok) {
    throw new Error(await response.text());
  }

  return response.json();
}


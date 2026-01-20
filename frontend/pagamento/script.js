document.addEventListener('DOMContentLoaded', () => {

  function safeValue(el, fieldName, required = true) {
    if (!el) {
      throw new Error(`Campo ${fieldName} não encontrado`);
    }
    const value = el.value.trim();
    if (required && !value) {
      throw new Error(`Campo ${fieldName} é obrigatório`);
    }
    return value || null;
  }

  const form = document.getElementById('paymentForm');
  const methodSelect = document.getElementById('paymentMethod');
  const cardSection = document.getElementById('creditCardSection');

  const nameInput = document.getElementById('name');
  const emailInput = document.getElementById('email');
  const cpfCnpjInput = document.getElementById('cpfCnpj');
  const postalCodeInput = document.getElementById('postalCode');
  const addressNumberInput = document.getElementById('addressNumber');
  const phoneInput = document.getElementById('phone');
  const mobilePhoneInput = document.getElementById('mobilePhone');
  const installmentsSelect = document.getElementById('installments');

  const ccHolderName = document.getElementById('ccHolderName');
  const ccNumber = document.getElementById('ccNumber');
  const ccExpMonth = document.getElementById('ccExpMonth');
  const ccExpYear = document.getElementById('ccExpYear');
  const ccCvv = document.getElementById('ccCvv');

  methodSelect.addEventListener('change', () => {
    cardSection.style.display =
      methodSelect.value === 'CREDIT_CARD' ? 'block' : 'none';
  });

  async function tokenizeCardAsaas() {
    const res = await fetch(
      'https://api-sandbox.asaas.com/v3/creditCard/tokenizeCreditCard',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'access_token': 'SUA_CHAVE_SANDBOX'
        },
        body: JSON.stringify({
          creditCard: {
            holderName: safeValue(ccHolderName, 'Nome no cartão'),
            number: safeValue(ccNumber, 'Número do cartão').replace(/\s/g, ''),
            expiryMonth: safeValue(ccExpMonth, 'Mês'),
            expiryYear: safeValue(ccExpYear, 'Ano'),
            ccv: safeValue(ccCvv, 'CVV')
          },
          creditCardHolderInfo: {
            name: safeValue(nameInput, 'Nome'),
            email: safeValue(emailInput, 'Email'),
            cpfCnpj: safeValue(cpfCnpjInput, 'CPF/CNPJ').replace(/\D/g, ''),
            postalCode: safeValue(postalCodeInput, 'CEP').replace(/\D/g, ''),
            addressNumber: safeValue(addressNumberInput, 'Número do endereço'),
            addressComplement: null,
            phone: phoneInput ? phoneInput.value.replace(/\D/g, '') : null,
            mobilePhone: safeValue(mobilePhoneInput, 'Celular').replace(/\D/g, '')
          },
          remoteIp: '127.0.0.1'
        })
      }
    );

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.errors?.[0]?.description || 'Erro ao tokenizar cartão');
    }

    return data.creditCardToken;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    if (methodSelect.value !== 'CREDIT_CARD') {
      alert('Método de pagamento não suportado');
      return;
    }

    try {
      const creditCardToken = await tokenizeCardAsaas();

      const res = await fetch('http://localhost:3000/payments/credit-card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          creditCardToken,
          value: 99.90,
          installments: Number(installmentsSelect.value) || 1
        })
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Erro no pagamento');
      }

      alert('Pagamento realizado com sucesso');

    } catch (err) {
      console.error(err);
      alert(err.message);
    }
  });
});


document
  .getElementById('paymentForm')
  .addEventListener('submit', async (e) => {
    e.preventDefault();

    const payload = {
      name: document.getElementById('name').value,
      email: document.getElementById('email').value,
      cpfCnpj: document.getElementById('cpfCnpj').value.replace(/\D/g, ''),
      phone: document.getElementById('phone').value.replace(/\D/g, ''),
      postalCode: document.getElementById('postalCode').value.replace(/\D/g, ''),
      address: document.getElementById('address').value,
      addressNumber: document.getElementById('addressNumber').value,
      province: document.getElementById('province').value,
      city: Number(document.getElementById('city').value),
      installments: Number(document.getElementById('installments').value),
      value: 99.90
    };

    const res = await fetch('http://localhost:3000/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();

    if (!res.ok) {
      alert(data.message || 'Erro ao gerar checkout');
      return;
    }

    // 🔴 REDIRECIONAMENTO AQUI
    window.location.href = data.checkoutUrl;
  });


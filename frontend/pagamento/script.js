document.getElementById('paymentForm').addEventListener('submit', async (e) => {
  e.preventDefault();

  const payload = {
    name: document.getElementById('name').value.trim(),
    email: document.getElementById('email').value.trim(),
    cpfCnpj: document.getElementById('cpfCnpj').value.replace(/\D/g, ''),
    installments: Number(document.getElementById('installments').value) || 1,
    value: 99.90
  };

  const res = await fetch('http://localhost:3000/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  const text = await res.text();
  console.log('RAW >>>', text);

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    alert('Resposta inválida do servidor');
    return;
  }

  if (!res.ok) {
    alert(data.message || 'Erro ao gerar checkout');
    return;
  }

  window.location.href = data.checkoutUrl;
});


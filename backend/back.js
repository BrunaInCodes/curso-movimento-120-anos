const express = require('express');
const { PrismaClient } = require('@prisma/client');
const fs = require('fs');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const { sendEmail } = require('./sendEmail');
require('dotenv').config();

const ASAAS_ENV = process.env.ASAAS_ENV || 'sandbox';

const ASAAS_TOKEN =
  ASAAS_ENV === 'sandbox'
    ? process.env.ASAAS_SANDBOX_KEY
    : process.env.ASAAS_PRODUCTION_KEY;

const ASAAS_BASE_URL =
  ASAAS_ENV === 'sandbox'
    ? 'https://api-sandbox.asaas.com/v3'
    : 'https://api.asaas.com/v3';

console.log('ENV:', process.env.ASAAS_ENV);
console.log('KEY EXISTS:', !!process.env.ASAAS_SANDBOX_KEY);

const app = express();

const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);

const allowedOrigins = [
    'http://localhost:3000',
    'http://127.0.0.1:5500',
    'http://localhost:5500',
    'http://127.0.0.1:3000', 
    'https://movimento120anos.ibr.com.br'
];

app.use(cors({
    origin: function(origin, callback) {
        // Permitir requisições sem origem (Postman, etc) ou de localhost
        if (!origin || origin.includes('localhost') || origin.includes('127.0.0.1')) {
            callback(null, true);
        } else {
            callback(null, false);
        }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use((req, res, next) => {
    res.header('Access-Control-Allow-Credentials', 'true');
    next();
});

app.use((req, res, next)=>{
    console.log("req", req.method);
    next();
})

// Parsers
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const sessionStore = new MySQLStore({
    host: 'localhost',
    port: 3306,
    user: 'root',
    password: '',
    database: 'movimento120anos'
});

// session
app.use(session({
    store: sessionStore,
    name: 'movimento.sid',
    secret: 'movimento-120-anos-secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: false,
        maxAge: 1000 * 60 * 60 * 24
    }
}));

const prisma = new PrismaClient();

function needs2FA(last2fa) {
    if (!last2fa) return true;
    const diff = new Date() - new Date(last2fa);
    return diff >= 7 * 24 * 60 * 60 * 1000;
}

// ✅ MIDDLEWARE DE ADMIN
const requireAdmin = async (req, res, next) => {
    console.log('🔍 [REQUIRE_ADMIN] ===== DEBUG =====');
    console.log('  - req.sessionID:', req.sessionID);
    console.log('  - req.session:', req.session);
    console.log('  - req.session.userId:', req.session.userId);
    console.log('  - req.session.isAdmin:', req.session.isAdmin);
    console.log('  - cookies recebidos:', req.headers.cookie);
    console.log('🔍 ================================');
    
    // ⚠️ ADICIONAR REGENERAÇÃO DA SESSÃO SE NÃO TIVER userId
    if (!req.session.userId) {
        console.log('❌ [ADMIN] Sessão sem userId. Tentando recarregar...');
        
        // Tentar recarregar a sessão
        await new Promise((resolve) => {
            req.session.reload((err) => {
                if (err) console.error('Erro ao recarregar sessão:', err);
                resolve();
            });
        });
        
        console.log('  - Após reload - userId:', req.session.userId);
        console.log('  - Após reload - isAdmin:', req.session.isAdmin);
    }
    
    if (!req.session.userId) {
        console.log('[ADMIN] Usuário não autenticado');
        return res.status(401).json({ success: false, message: 'Não autenticado' });
    }

    try {
        const user = await prisma.usuario.findUnique({
            where: { id: req.session.userId },
            select: { isAdmin: true }
        });

        if (!user || user.isAdmin !== 1) {
            console.log('[ADMIN] Usuário não é admin');
            return res.status(403).json({ success: false, message: 'Acesso negado' });
        }

        next();
    } catch (err) {
        console.error('[ADMIN] Erro ao verificar admin:', err);
        return res.status(500).json({ success: false, message: 'Erro no servidor' });
    }
};

async function getOrCreateAsaasCustomer({ name, email, cpfCnpj }) {
  const searchRes = await fetch(
    `${ASAAS_BASE_URL}/customers?email=${encodeURIComponent(email)}`,
    {
      headers: {
        access_token: ASAAS_TOKEN
      }
    }
  );

  const searchData = await searchRes.json();

  if (searchData?.data?.length) {
    return searchData.data[0].id;
  }

  const createRes = await fetch(`${ASAAS_BASE_URL}/customers`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      access_token: ASAAS_TOKEN
    },
    body: JSON.stringify({
      name,
      email,
      cpfCnpj
    })
  });

  const customer = await createRes.json();

  if (!createRes.ok) {
    console.error('ERRO CUSTOMER >>>', customer);
    throw new Error(customer.errors?.[0]?.description || 'Erro ao criar customer');
  }

  return customer.id;
}

// WEBHOOK ASAAS
const paidUsers = new Set();

app.post('/webhook/asaas', express.json(), (req, res) => {
  const event = req.body.event;
  const payment = req.body.payment;

  console.log('[ASAAS WEBHOOK]', event);

  if (event === 'PAYMENT_CONFIRMED' || event === 'PAYMENT_RECEIVED') {
    const customerEmail = payment.customerEmail;
    paidUsers.add(customerEmail);
  }

  res.sendStatus(200);
});

// checar acesso
app.get('/check-access', (req, res) => {
  const { email } = req.query;

  if (!email || !paidUsers.has(email)) {
    return res.status(403).json({ allowed: false });
  }

  res.json({ allowed: true });
});


// checkout
app.post('/checkout', async (req, res) => {
  console.log('==============================');
  console.log('[CHECKOUT] Nova requisição');
  console.log('[CHECKOUT] Body recebido:', req.body);

  try {
    const {
      name,
      email,
      cpfCnpj,
      phone,
      postalCode,
      address,
      addressNumber,
      province,
      city,
      installments,
      value
    } = req.body;

    const missingFields = [];

    if (!name) missingFields.push('name');
    if (!email) missingFields.push('email');
    if (!cpfCnpj) missingFields.push('cpfCnpj');
    if (!phone) missingFields.push('phone');
    if (!postalCode) missingFields.push('postalCode');
    if (!address) missingFields.push('address');
    if (!addressNumber) missingFields.push('addressNumber');
    if (!province) missingFields.push('province');
    if (!city) missingFields.push('city');
    if (!value) missingFields.push('value');

    if (missingFields.length > 0) {
      console.error('[CHECKOUT] Campos obrigatórios faltando:', missingFields);
      return res.status(400).json({
        message: `Campos obrigatórios faltando: ${missingFields.join(', ')}`
      });
    }

    const normalizedData = {
      name: name.trim(),
      email: email.trim(),
      cpfCnpj: cpfCnpj.replace(/\D/g, ''),
      phone: phone.replace(/\D/g, ''),
      postalCode: postalCode.replace(/\D/g, ''),
      address: address.trim(),
      addressNumber: addressNumber.trim(),
      province: province.trim(),
      city: Number(city),
      installments: Number(installments) || 1,
      value: Number(value)
    };

    console.log('[CHECKOUT] Dados normalizados:', normalizedData);

    const asaasPayload = {
      billingTypes: ['CREDIT_CARD'],
      chargeTypes:
        normalizedData.installments > 1
          ? ['INSTALLMENT', 'DETACHED']
          : ['DETACHED'],
      installmentCount: normalizedData.installments,
      minutesToExpire: 60,

      callback: {
        successUrl: 'http://localhost:3000/cadastro/index.html',
        cancelUrl:  'https://google.com',
        expiredUrl: 'https://google.com'
      },

      items: [
        {
          name: 'Curso Movimento 120 anos',
          description: 'Acesso completo ao curso',
          quantity: 1,
          value: normalizedData.value
        }
      ],

      customer: {
        name: normalizedData.name,
        email: normalizedData.email,
        cpfCnpj: normalizedData.cpfCnpj,
        phone: normalizedData.phone,
        postalCode: normalizedData.postalCode,
        address: normalizedData.address,
        addressNumber: normalizedData.addressNumber,
        province: normalizedData.province,
        mobilePhone: normalizedData.phone
      }
    };

    console.log('[CHECKOUT] ========== PAYLOAD ASAAS ==========');
    console.log(JSON.stringify(asaasPayload, null, 2));
    console.log('[CHECKOUT] ====================================');

    console.log('[CHECKOUT] Enviando para Asaas...');
    const response = await fetch(`${ASAAS_BASE_URL}/paymentLinks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        access_token: ASAAS_TOKEN
      },
      body: JSON.stringify(asaasPayload)
    });

    const responseData = await response.json();

    console.log('[CHECKOUT] ========== RESPOSTA ASAAS ==========');
    console.log('Status:', response.status);
    console.log('Corpo:', JSON.stringify(responseData, null, 2));
    console.log('[CHECKOUT] ======================================');

    if (!response.ok) {
      console.error('[CHECKOUT] ❌ Erro do Asaas:', responseData);
      return res.status(response.status).json({
        message: 'Erro ao criar link de pagamento',
        asaasError: responseData
      });
    }

    console.log('[CHECKOUT] ✅ Link criado com sucesso:', responseData.url);
    res.json({
      success: true,
      checkoutUrl: responseData.url
    });

  } catch (error) {
    console.error('[CHECKOUT] 💥 Erro fatal:', error);
    res.status(500).json({
      message: 'Erro interno no servidor',
      error: error.message
    });
  }
});

// ✅ LOGIN
app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;
    
    console.log('📧 Tentativa de login:', email);

    if (!email || !password) {
        return res.status(400).json({ 
            success: false, 
            message: 'Email e senha são obrigatórios' 
        });
    }

    try {
        const user = await prisma.usuario.findUnique({
            where: { email: email.toLowerCase() }
        });

        if (!user) {
            console.log('❌ Usuário não encontrado:', email);
            return res.status(401).json({ 
                success: false, 
                message: 'Email ou senha incorretos' 
            });
        }

        if (user.status === 'inativo') {
            console.log('❌ Usuário inativo:', email);
            return res.status(403).json({ 
                success: false, 
                message: 'Conta inativa. Entre em contato com o suporte.' 
            });
        }

        const validPassword = await bcrypt.compare(password, user.senha);

        if (!validPassword) {
            console.log('❌ Senha incorreta para:', email);
            return res.status(401).json({ 
                success: false, 
                message: 'Email ou senha incorretos' 
            });
        }

        if (needs2FA(user.last_2fa_at)) {
            console.log('🔐 2FA necessário para:', email);

            const code2FA = Math.floor(100000 + Math.random() * 900000).toString();
            const expires = new Date(Date.now() + 10 * 60 * 1000);

            await prisma.usuario.update({
                where: { id: user.id },
                data: {
                    twofa_code: code2FA,
                    twofa_expires_at: expires
                }
            });

            await sendEmail(
                email,
                'Seu código de verificação - Movimento 120 Anos',
                `Seu código de verificação é: ${code2FA}\n\nEste código expira em 10 minutos.`
            );

            return res.json({
                success: false,
                require2FA: true,
                email: email,
                name: user.nome,
                message: 'Código de verificação enviado para seu email'
            });
        }

       req.session.userId = user.id;
req.session.userEmail = user.email;
req.session.userName = user.nome;
req.session.isAdmin = user.isAdmin;

// ✅ FORÇAR SALVAR A SESSÃO
await new Promise((resolve, reject) => {
    req.session.save((err) => {
        if (err) reject(err);
        else resolve();
    });
});

await prisma.usuario.update({
    where: { id: user.id },
    data: { ultimo_login: new Date() }
});

console.log('✅ Login direto bem-sucedido:', email);
console.log('   - userId:', user.id);
console.log('   - isAdmin:', user.isAdmin);

res.json({
    success: true,
    name: user.nome,
    email: user.email,
    isAdmin: user.isAdmin,
    message: 'Login realizado com sucesso'
});

    } catch (error) {
        console.error('💥 Erro no login:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Erro no servidor' 
        });
    }
});

// ✅ VERIFY 2FA
app.post('/api/verify-2fa', async (req, res) => {
    const { email, code } = req.body;
    
    console.log('🔐 Verificando 2FA para:', email);
    console.log('🔢 Código recebido:', code);

    if (!email || !code) {
        return res.status(400).json({ 
            success: false, 
            message: 'Email e código são obrigatórios' 
        });
    }

    try {
        const user = await prisma.usuario.findUnique({
            where: { email: email.toLowerCase() }
        });

        if (!user) {
            console.log('❌ Usuário não encontrado:', email);
            return res.status(404).json({ 
                success: false, 
                message: 'Usuário não encontrado' 
            });
        }

        if (!user.twofa_code || !user.twofa_expires_at) {
            console.log('❌ Código 2FA não gerado para:', email);
            return res.status(400).json({ 
                success: false, 
                message: 'Código não foi gerado. Faça login novamente.' 
            });
        }

        const now = new Date();
        const expiresAt = new Date(user.twofa_expires_at);

        if (now > expiresAt) {
            console.log('❌ Código expirado para:', email);
            return res.status(400).json({ 
                success: false, 
                message: 'Código expirado. Solicite um novo.' 
            });
        }

        if (user.twofa_code !== code.trim()) {
            console.log('❌ Código incorreto para:', email);
            return res.status(401).json({ 
                success: false, 
                message: 'Código incorreto' 
            });
        }

        console.log('✅ Código 2FA válido para:', email);

        req.session.userId = user.id;
req.session.userEmail = user.email;
req.session.userName = user.nome;
req.session.isAdmin = user.isAdmin;

// ✅ FORÇAR SALVAR A SESSÃO
await new Promise((resolve, reject) => {
    req.session.save((err) => {
        if (err) reject(err);
        else resolve();
    });
});

await prisma.usuario.update({
    where: { id: user.id },
    data: {
        last_2fa_at: new Date(),
        ultimo_login: new Date(),
        twofa_code: null,
        twofa_expires_at: null
    }
});

        console.log('✅ Sessão criada - userId:', user.id);
        console.log('   - isAdmin:', user.isAdmin);

        res.json({
            success: true,
            name: user.nome,
            email: user.email,
            isAdmin: user.isAdmin,
            message: 'Autenticação concluída com sucesso'
        });

    } catch (error) {
        console.error('💥 Erro ao verificar 2FA:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Erro no servidor' 
        });
    }
});

// ✅ RESEND 2FA
app.post('/api/resend-2fa', async (req, res) => {
    const { email } = req.body;
    
    console.log('🔁 Reenviando código 2FA para:', email);

    if (!email) {
        return res.status(400).json({ 
            success: false, 
            message: 'Email é obrigatório' 
        });
    }

    try {
        const user = await prisma.usuario.findUnique({
            where: { email: email.toLowerCase() }
        });

        if (!user) {
            return res.status(404).json({ 
                success: false, 
                message: 'Usuário não encontrado' 
            });
        }

        const code2FA = Math.floor(100000 + Math.random() * 900000).toString();
        const expires = new Date(Date.now() + 10 * 60 * 1000);

        await prisma.usuario.update({
            where: { id: user.id },
            data: {
                twofa_code: code2FA,
                twofa_expires_at: expires
            }
        });

        await sendEmail(
            email,
            'Novo código de verificação - Movimento 120 Anos',
            `Seu novo código de verificação é: ${code2FA}\n\nEste código expira em 10 minutos.`
        );

        console.log('✅ Novo código 2FA enviado para:', email);

        res.json({
            success: true,
            message: 'Novo código enviado para seu email'
        });

    } catch (error) {
        console.error('💥 Erro ao reenviar 2FA:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Erro no servidor' 
        });
    }
});

// ✅ CADASTRO
app.post('/api/cadastro', async (req, res) => {
    const { nome, email, senha, wfaCode } = req.body;

    console.log('📝 Tentativa de cadastro:', email);

    if (!nome || !email || !senha) {
        return res.status(400).json({
            success: false,
            message: 'Nome, email e senha são obrigatórios'
        });
    }

    try {
        const existingUser = await prisma.usuario.findUnique({
            where: { email: email.toLowerCase() }
        });

        if (existingUser) {
            console.log('❌ Email já cadastrado:', email);
            return res.status(400).json({
                success: false,
                message: 'Email já cadastrado'
            });
        }

        const hashedPassword = await bcrypt.hash(senha, 10);

        const newUser = await prisma.usuario.create({
            data: {
                nome: nome.trim(),
                email: email.toLowerCase(),
                senha: hashedPassword,
                wfa_code: wfaCode || null,
                isAdmin: 0,
                status: 'ativo'
            }
        });

        console.log('✅ Usuário cadastrado com sucesso:', email);
        console.log('   - ID:', newUser.id);

        res.json({
            success: true,
            message: 'Cadastro realizado com sucesso',
            userId: newUser.id
        });

    } catch (error) {
        console.error('💥 Erro no cadastro:', error);
        res.status(500).json({
            success: false,
            message: 'Erro no servidor'
        });
    }
});

// ✅ LOGOUT
app.post('/api/logout', (req, res) => {
    console.log('👋 Logout do usuário:', req.session.userEmail);
    
    req.session.destroy((err) => {
        if (err) {
            console.error('Erro ao destruir sessão:', err);
            return res.status(500).json({ success: false, message: 'Erro ao fazer logout' });
        }
        
        res.json({ success: true, message: 'Logout realizado com sucesso' });
    });
});

// ✅ GET CLIENTES (ADMIN)
app.get('/api/admin/clientes', requireAdmin, async (req, res) => {
    console.log('[ADMIN] Listando clientes');

    try {
        const usuarios = await prisma.usuario.findMany({
            select: {
                id: true,
                nome: true,
                email: true,
                status: true,
                created_at: true
            },
            orderBy: {
                created_at: 'desc'
            }
        });

        console.log(`[ADMIN] ${usuarios.length} clientes encontrados`);

        res.json({
            success: true,
            clientes: usuarios.map(u => ({
                id: u.id,
                name: u.nome,
                email: u.email,
                status: u.status,
                created_at: u.created_at
            }))
        });

    } catch (error) {
        console.error('[ADMIN] Erro ao listar clientes:', error);
        res.status(500).json({
            success: false,
            message: 'Erro ao listar clientes'
        });
    }
});

// ✅ CREATE CLIENTE (ADMIN)
app.post('/api/admin/clientes/create', requireAdmin, async (req, res) => {
    const { name, email, password, status } = req.body;

    console.log('[ADMIN] Criando cliente:', email);

    if (!name || !email || !password) {
        return res.status(400).json({
            success: false,
            message: 'Nome, email e senha são obrigatórios'
        });
    }

    try {
        const existingUser = await prisma.usuario.findUnique({
            where: { email: email.toLowerCase() }
        });

        if (existingUser) {
            return res.status(400).json({
                success: false,
                message: 'Email já cadastrado'
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const newUser = await prisma.usuario.create({
            data: {
                nome: name.trim(),
                email: email.toLowerCase(),
                senha: hashedPassword,
                status: status || 'ativo',
                isAdmin: 0
            }
        });

        console.log('[ADMIN] Cliente criado com ID:', newUser.id);

        res.json({
            success: true,
            message: 'Cliente criado com sucesso',
            cliente: {
                id: newUser.id,
                name: newUser.nome,
                email: newUser.email,
                status: newUser.status
            }
        });

    } catch (error) {
        console.error('[ADMIN] Erro ao criar cliente:', error);
        res.status(500).json({
            success: false,
            message: 'Erro ao criar cliente'
        });
    }
});

// ✅ UPDATE CLIENTE (ADMIN)
app.put('/api/admin/clientes/update/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    const { name, email, password, status } = req.body;

    console.log('[ADMIN] Atualizando cliente ID:', id);

    if (!name || !email) {
        return res.status(400).json({
            success: false,
            message: 'Nome e email são obrigatórios'
        });
    }

    try {
        const existingUser = await prisma.usuario.findFirst({
            where: {
                email: email.toLowerCase(),
                NOT: { id: parseInt(id) }
            }
        });

        if (existingUser) {
            return res.status(400).json({
                success: false,
                message: 'Email já cadastrado para outro usuário'
            });
        }

        const updateData = {
            nome: name.trim(),
            email: email.toLowerCase(),
            status: status || 'ativo'
        };

        if (password && password.trim() !== '') {
            updateData.senha = await bcrypt.hash(password, 10);
        }

        const updatedUser = await prisma.usuario.update({
            where: { id: parseInt(id) },
            data: updateData
        });

        console.log('[ADMIN] Cliente atualizado:', updatedUser.email);

        res.json({
            success: true,
            message: 'Cliente atualizado com sucesso',
            cliente: {
                id: updatedUser.id,
                name: updatedUser.nome,
                email: updatedUser.email,
                status: updatedUser.status
            }
        });

    } catch (error) {
        console.error('[ADMIN] Erro ao atualizar cliente:', error);
        
        if (error.code === 'P2025') {
            return res.status(404).json({
                success: false,
                message: 'Cliente não encontrado'
            });
        }

        res.status(500).json({
            success: false,
            message: 'Erro ao atualizar cliente'
        });
    }
});

// ✅ DELETE CLIENTE (ADMIN)
app.delete('/api/admin/clientes/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;

    console.log('[ADMIN] Deletando cliente ID:', id);

    try {
        await prisma.usuario.delete({
            where: { id: parseInt(id) }
        });

        console.log('[ADMIN] Cliente deletado com sucesso');

        res.json({
            success: true,
            message: 'Cliente deletado com sucesso'
        });

    } catch (error) {
        console.error('[ADMIN] Erro ao deletar cliente:', error);

        if (error.code === 'P2025') {
            return res.status(404).json({
                success: false,
                message: 'Cliente não encontrado'
            });
        }

        res.status(500).json({
            success: false,
            message: 'Erro ao deletar cliente'
        });
    }
});

// ✅ TOGGLE STATUS CLIENTE (ADMIN)
app.patch('/api/admin/clientes/toggle-status/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    const { status } = req.body;

    console.log('[ADMIN] Alterando status do cliente ID:', id, 'para:', status);

    try {
        const updatedUser = await prisma.usuario.update({
            where: { id: parseInt(id) },
            data: { status: status }
        });

        console.log('[ADMIN] Status alterado com sucesso');

        res.json({
            success: true,
            message: 'Status alterado com sucesso',
            cliente: {
                id: updatedUser.id,
                status: updatedUser.status
            }
        });

    } catch (error) {
        console.error('[ADMIN] Erro ao alterar status:', error);

        if (error.code === 'P2025') {
            return res.status(404).json({
                success: false,
                message: 'Cliente não encontrado'
            });
        }

        res.status(500).json({
            success: false,
            message: 'Erro ao alterar status'
        });
    }
});

// ============================================
// ROTAS PARA GERENCIAMENTO DE CURSOS (ADMIN)
// ============================================

// GET - Listar todos os cursos
app.get('/api/cursos', async (req, res) => {
    console.log('[CURSOS] Listando cursos');
    
    try {
        const cursos = await prisma.curso.findMany({
            orderBy: { createdAt: 'desc' }
        });

        res.json({ 
            success: true, 
            cursos: cursos.map(c => ({
                id: c.id,
                nome: c.nome,
                descricao: c.descricao,
                tipo: c.tipo,
                disponivel: c.disponivel,
                created_at: c.createdAt
            }))
        });
    } catch (error) {
        console.error('[CURSOS] Erro ao listar:', error);
        res.status(500).json({ success: false, message: 'Erro no servidor' });
    }
});

// POST - Criar novo curso (apenas admin)
app.post('/api/cursos', requireAdmin, async (req, res) => {
    const { nome, descricao, tipo, disponivel } = req.body;
    console.log(`[CURSOS] Criando novo curso: ${nome}`);

    if (!nome || !descricao || !tipo) {
        return res.status(400).json({ success: false, message: 'Dados incompletos' });
    }

    try {
        const novoCurso = await prisma.curso.create({
            data: {
                nome: nome.trim(),
                descricao: descricao.trim(),
                tipo: tipo,
                disponivel: disponivel === true || disponivel === 'true'
            }
        });

        console.log(`[CURSOS] Curso criado com ID: ${novoCurso.id}`);
        res.json({ 
            success: true, 
            message: 'Curso criado com sucesso',
            id: novoCurso.id,
            curso: {
                id: novoCurso.id,
                nome: novoCurso.nome,
                descricao: novoCurso.descricao,
                tipo: novoCurso.tipo,
                disponivel: novoCurso.disponivel
            }
        });
    } catch (error) {
        console.error('[CURSOS] Erro ao criar:', error);
        res.status(500).json({ success: false, message: 'Erro ao criar curso' });
    }
});

// PUT - Atualizar curso (apenas admin)
app.put('/api/cursos/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    const { nome, descricao, tipo, disponivel } = req.body;
    console.log(`[CURSOS] Atualizando curso: ${id}`);

    if (!nome || !descricao || !tipo) {
        return res.status(400).json({ success: false, message: 'Dados incompletos' });
    }

    try {
        const cursoAtualizado = await prisma.curso.update({
            where: { id: parseInt(id) },
            data: {
                nome: nome.trim(),
                descricao: descricao.trim(),
                tipo: tipo,
                disponivel: disponivel === true || disponivel === 'true',
                updatedAt: new Date()
            }
        });

        console.log(`[CURSOS] Curso ${id} atualizado com sucesso`);
        res.json({ 
            success: true, 
            message: 'Curso atualizado com sucesso',
            curso: {
                id: cursoAtualizado.id,
                nome: cursoAtualizado.nome,
                descricao: cursoAtualizado.descricao,
                tipo: cursoAtualizado.tipo,
                disponivel: cursoAtualizado.disponivel
            }
        });
    } catch (error) {
        console.error('[CURSOS] Erro ao atualizar:', error);
        
        if (error.code === 'P2025') {
            return res.status(404).json({ success: false, message: 'Curso não encontrado' });
        }
        
        res.status(500).json({ success: false, message: 'Erro ao atualizar curso' });
    }
});

// DELETE - Excluir curso (apenas admin)
app.delete('/api/cursos/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    console.log(`[CURSOS] Excluindo curso: ${id}`);

    try {
        await prisma.curso.delete({
            where: { id: parseInt(id) }
        });

        console.log(`[CURSOS] Curso ${id} excluído com sucesso`);
        res.json({ 
            success: true, 
            message: 'Curso excluído com sucesso' 
        });
    } catch (error) {
        console.error('[CURSOS] Erro ao excluir:', error);
        
        if (error.code === 'P2025') {
            return res.status(404).json({ success: false, message: 'Curso não encontrado' });
        }
        
        res.status(500).json({ success: false, message: 'Erro ao excluir curso' });
    }
});

// ============================================
// ROTAS PARA GERENCIAMENTO DE MÓDULOS E AULAS
// ============================================

// GET - Listar modulos e aulas do curso
app.get('/api/modulos/:cursoId', async (req, res) => {
    const { cursoId } = req.params;
    console.log(`[MODULOS] Listando módulos do curso ${cursoId}`);

    try {
        const modulos = await prisma.modulo.findMany({
            orderBy: { createdAt: 'asc' }
        });

        const aulas = await prisma.aula.findMany({
            orderBy: [
                { moduloId: 'asc' },
                { createdAt: 'asc' }
            ]
        });

        res.json({
            success: true,
            modulos: modulos.map(m => ({
                id: m.id,
                nome: m.nome,
                descricao: m.descricao,
                created_at: m.createdAt
            })),
            aulas: aulas.map(a => ({
                id: a.id,
                modulo_id: a.moduloId,
                titulo: a.titulo,
                descricao: a.descricao,
                youtube_id: a.youtubeId,
                duracao: a.duracao,
                created_at: a.createdAt
            }))
        });

    } catch (error) {
        console.error('[MODULOS] Erro ao listar:', error);
        res.status(500).json({
            success: false,
            message: 'Erro no servidor'
        });
    }
});

// POST - Criar modulo (apenas admin)
app.post('/api/modulos/:cursoId', requireAdmin, async (req, res) => {
    const { cursoId } = req.params;
    const { nome, descricao } = req.body;
    
    console.log(`[MODULOS] Criando novo módulo: ${nome}`);

    if (!nome) {
        return res.status(400).json({
            success: false,
            message: 'Nome do módulo é obrigatório'
        });
    }

    try {
        const newModulo = await prisma.modulo.create({
            data: {
                nome: nome.trim(),
                descricao: descricao?.trim() || null
            }
        });

        console.log(`[MODULOS] Módulo criado com ID: ${newModulo.id}`);

        res.json({
            success: true,
            message: 'Módulo criado com sucesso',
            id: newModulo.id,
            modulo: {
                id: newModulo.id,
                nome: newModulo.nome,
                descricao: newModulo.descricao || ''
            }
        });

    } catch (error) {
        console.error('[MODULOS] Erro ao criar:', error);
        res.status(500).json({
            success: false,
            message: 'Erro ao criar módulo'
        });
    }
});

// PUT - Atualizar modulo (apenas admin)
app.put('/api/modulos/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    const { nome, descricao } = req.body;
    
    console.log(`[MODULOS] Atualizando módulo: ${id}`);

    if (!nome) {
        return res.status(400).json({
            success: false,
            message: 'Nome do módulo é obrigatório'
        });
    }

    try {
        const updatedModulo = await prisma.modulo.update({
            where: { id: parseInt(id) },
            data: {
                nome: nome.trim(),
                descricao: descricao?.trim() || null
            }
        });

        console.log(`[MODULOS] Módulo ${id} atualizado com sucesso`);

        res.json({
            success: true,
            message: 'Módulo atualizado com sucesso',
            modulo: {
                id: updatedModulo.id,
                nome: updatedModulo.nome,
                descricao: updatedModulo.descricao || ''
            }
        });

    } catch (error) {
        console.error('[MODULOS] Erro ao atualizar:', error);

        if (error.code === 'P2025') {
            return res.status(404).json({
                success: false,
                message: 'Módulo não encontrado'
            });
        }

        res.status(500).json({
            success: false,
            message: 'Erro ao atualizar módulo'
        });
    }
});

// DELETE - Excluir modulo (apenas admin)
app.delete('/api/modulos/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    
    console.log(`[MODULOS] Excluindo módulo: ${id}`);

    try {
        await prisma.modulo.delete({
            where: { id: parseInt(id) }
        });

        console.log(`[MODULOS] Módulo ${id} e suas aulas foram excluídos`);

        res.json({
            success: true,
            message: 'Módulo excluído com sucesso'
        });

    } catch (error) {
        console.error('[MODULOS] Erro ao deletar:', error);

        if (error.code === 'P2025') {
            return res.status(404).json({
                success: false,
                message: 'Módulo não encontrado'
            });
        }

        res.status(500).json({
            success: false,
            message: 'Erro ao deletar módulo'
        });
    }
});

// ============================================
// ROTAS PARA GERENCIAMENTO DE AULAS (ADMIN)
// ============================================

// POST - Criar aula (apenas admin)
app.post('/api/aulas', requireAdmin, async (req, res) => {
    const { modulo_id, titulo, descricao, youtube_id, duracao } = req.body;
    
    console.log(`[AULAS] Criando nova aula: ${titulo}`);

    if (!modulo_id || !titulo || !youtube_id) {
        return res.status(400).json({
            success: false,
            message: 'Dados obrigatórios faltando'
        });
    }

    try {
        const newAula = await prisma.aula.create({
            data: {
                moduloId: parseInt(modulo_id),
                titulo: titulo.trim(),
                descricao: descricao?.trim() || null,
                youtubeId: youtube_id,
                duracao: duracao || ''
            }
        });

        console.log(`[AULAS] Aula criada com ID: ${newAula.id}`);

        res.json({
            success: true,
            message: 'Aula criada com sucesso',
            id: newAula.id,
            aula: {
                id: newAula.id,
                modulo_id: newAula.moduloId,
                titulo: newAula.titulo,
                descricao: newAula.descricao || '',
                youtube_id: newAula.youtubeId,
                duracao: newAula.duracao
            }
        });

    } catch (error) {
        console.error('[AULAS] Erro ao criar:', error);
        res.status(500).json({
            success: false,
            message: 'Erro ao criar aula'
        });
    }
});

// PUT - Atualizar aula (apenas admin)
app.put('/api/aulas/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    const { modulo_id, titulo, descricao, youtube_id, duracao } = req.body;
    
    console.log(`[AULAS] Atualizando aula: ${id}`);

    if (!modulo_id || !titulo || !youtube_id) {
        return res.status(400).json({
            success: false,
            message: 'Dados obrigatórios faltando'
        });
    }

    try {
        const updatedAula = await prisma.aula.update({
            where: { id: parseInt(id) },
            data: {
                moduloId: parseInt(modulo_id),
                titulo: titulo.trim(),
                descricao: descricao?.trim() || null,
                youtubeId: youtube_id,
                duracao: duracao || ''
            }
        });

        console.log(`[AULAS] Aula ${id} atualizada com sucesso`);

        res.json({
            success: true,
            message: 'Aula atualizada com sucesso',
            aula: {
                id: updatedAula.id,
                modulo_id: updatedAula.moduloId,
                titulo: updatedAula.titulo,
                descricao: updatedAula.descricao || '',
                youtube_id: updatedAula.youtubeId,
                duracao: updatedAula.duracao
            }
        });

    } catch (error) {
        console.error('[AULAS] Erro ao atualizar:', error);

        if (error.code === 'P2025') {
            return res.status(404).json({
                success: false,
                message: 'Aula não encontrada'
            });
        }

        res.status(500).json({
            success: false,
            message: 'Erro ao atualizar aula'
        });
    }
});

// DELETE - Excluir aula (apenas admin)
app.delete('/api/aulas/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    
    console.log(`[AULAS] Excluindo aula: ${id}`);

    try {
        await prisma.aula.delete({
            where: { id: parseInt(id) }
        });

        console.log(`[AULAS] Aula ${id} excluída com sucesso`);

        res.json({
            success: true,
            message: 'Aula excluída com sucesso'
        });

    } catch (error) {
        console.error('[AULAS] Erro ao deletar:', error);

        if (error.code === 'P2025') {
            return res.status(404).json({
                success: false,
                message: 'Aula não encontrada'
            });
        }

        res.status(500).json({
            success: false,
            message: 'Erro ao deletar aula'
        });
    }
});

const PORT = 3000;
app.listen(PORT, () => {
    console.log(`🚀 Backend rodando em http://localhost:${PORT}`);
    console.log(`✅ Usando MySQL via Prisma`);
});
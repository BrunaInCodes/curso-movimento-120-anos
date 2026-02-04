const sqlite3 = require('sqlite3').verbose();
const mysql = require('mysql2/promise');

async function migrate() {
    console.log(' Iniciando migração SQLite → MySQL...\n');
    
    // Conexão SQLite
    const sqliteDb = new sqlite3.Database('./database.db', (err) => {
        if (err) {
            console.error(' Erro ao conectar SQLite:', err);
            process.exit(1);
        }
        console.log(' Conectado ao SQLite');
    });
    
    // Conexão MySQL (SEM SENHA)
    const mysqlDb = await mysql.createConnection({
        host: 'localhost',
        user: 'root',
        password: '', // ⚠️ SEM SENHA
        database: 'movimento120anos'
    });
    
    console.log(' Conectado ao MySQL\n');
    
    // Migrar usuários
    sqliteDb.all('SELECT * FROM usuarios', async (err, rows) => {
        if (err) {
            console.error(' Erro ao ler SQLite:', err);
            sqliteDb.close();
            await mysqlDb.end();
            return;
        }
        
        if (!rows || rows.length === 0) {
            console.log(' Nenhum usuário encontrado no SQLite');
            sqliteDb.close();
            await mysqlDb.end();
            return;
        }
        
        console.log(` Encontrados ${rows.length} usuários no SQLite`);
        console.log(' Migrando para MySQL...\n');
        
        for (const row of rows) {
            try {
                await mysqlDb.execute(
                    `INSERT INTO usuarios 
                    (id, nome, email, senha, ultimo_login, last_2fa_at, twofa_code, 
                     twofa_expires_at, wfa_code, isAdmin, status, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON DUPLICATE KEY UPDATE 
                    nome = VALUES(nome),
                    senha = VALUES(senha),
                    isAdmin = VALUES(isAdmin),
                    status = VALUES(status)`,
                    [
                        row.id,
                        row.nome,
                        row.email,
                        row.senha,
                        row.ultimo_login,
                        row.last_2fa_at,
                        row.twofa_code,
                        row.twofa_expires_at,
                        row.wfa_code,
                        row.isAdmin, //  Preserva 0 ou 1
                        row.status,
                        row.created_at
                    ]
                );
                
                const adminStatus = row.isAdmin === 1 ? '👑 ADMIN' : '👤 USER';
                console.log(`   ${row.email} (${adminStatus})`);
                
            } catch (error) {
                console.error(`   Erro ao migrar ${row.email}:`, error.message);
            }
        }
        
        console.log('\n MIGRAÇÃO CONCLUÍDA!');
        console.log('\n Verificando dados no MySQL...');
        
        // Verificar dados migrados
        const [usuarios] = await mysqlDb.execute('SELECT id, nome, email, isAdmin, status FROM usuarios');
        
        console.log('\n USUÁRIOS NO MYSQL:');
        console.log('─────────────────────────────────────────────');
        usuarios.forEach(u => {
            const role = u.isAdmin === 1 ? '👑 ADMIN' : '👤 USER';
            console.log(`  ${role} | ${u.email} | Status: ${u.status}`);
        });
        console.log('─────────────────────────────────────────────\n');
        
        // Fechar conexões
        sqliteDb.close();
        await mysqlDb.end();
        
        console.log(' Conexões fechadas');
        console.log(' Migração finalizada com sucesso!\n');
    });
}

migrate().catch(err => {
    console.error(' ERRO FATAL:', err);
    process.exit(1);
});
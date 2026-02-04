-- ========================================
-- TABELA USUARIOS (CRÍTICA)
-- ========================================
CREATE TABLE IF NOT EXISTS usuarios (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nome VARCHAR(255) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    senha VARCHAR(255) NOT NULL,
    
    ultimo_login DATETIME NULL,
    
    last_2fa_at DATETIME NULL,
    twofa_code VARCHAR(10) NULL,
    twofa_expires_at DATETIME NULL,
    
    wfa_code VARCHAR(255) NULL,
    
    -- ⚠️ CAMPO CRÍTICO: isAdmin como TINYINT(1)
    isAdmin TINYINT(1) DEFAULT 0,
    
    status ENUM('ativo', 'inativo') DEFAULT 'ativo',
    
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    
    INDEX idx_usuarios_email (email),
    INDEX idx_usuarios_isAdmin (isAdmin),
    INDEX idx_usuarios_status (status),
    INDEX idx_usuarios_wfa (email, wfa_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ========================================
-- TABELA SMTP_CONFIG
-- ========================================
CREATE TABLE IF NOT EXISTS smtp_config (
    id INT AUTO_INCREMENT PRIMARY KEY,
    host VARCHAR(255) NOT NULL,
    port INT NOT NULL,
    email VARCHAR(255) NOT NULL,
    senha VARCHAR(255) NOT NULL,
    secure TINYINT(1) DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Inserir configuração padrão
INSERT INTO smtp_config (id, host, port, email, senha, secure) 
VALUES (1, 'smtp.gmail.com', 587, 'seu-email@gmail.com', 'sua-senha-de-app', 1)
ON DUPLICATE KEY UPDATE id=id;

-- ========================================
-- TABELA CURSOS
-- ========================================
CREATE TABLE IF NOT EXISTS cursos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nome VARCHAR(255) NOT NULL,
    descricao TEXT NOT NULL,
    tipo ENUM('oficial', 'breve') NOT NULL,
    disponivel TINYINT(1) DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    INDEX idx_cursos_disponivel (disponivel),
    INDEX idx_cursos_tipo (tipo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ========================================
-- TABELA MODULOS
-- ========================================
CREATE TABLE IF NOT EXISTS modulos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nome VARCHAR(255) NOT NULL,
    descricao TEXT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    
    INDEX idx_modulos_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ========================================
-- TABELA AULAS
-- ========================================
CREATE TABLE IF NOT EXISTS aulas (
    id INT AUTO_INCREMENT PRIMARY KEY,
    modulo_id INT NOT NULL,
    titulo VARCHAR(255) NOT NULL,
    descricao TEXT NULL,
    youtube_id VARCHAR(50) NOT NULL,
    duracao VARCHAR(20) NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (modulo_id) REFERENCES modulos(id) ON DELETE CASCADE,
    
    INDEX idx_aulas_modulo (modulo_id),
    INDEX idx_aulas_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ========================================
-- TABELA ANEXOS
-- ========================================
CREATE TABLE IF NOT EXISTS anexos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    aula_id INT NOT NULL,
    nome_arquivo VARCHAR(255) NOT NULL,
    caminho_arquivo VARCHAR(500) NOT NULL,
    tamanho INT NULL,
    tipo_arquivo VARCHAR(100) NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (aula_id) REFERENCES aulas(id) ON DELETE CASCADE,
    
    INDEX idx_anexos_aula (aula_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

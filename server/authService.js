import crypto from 'crypto';

/**
 * Hashes a plain-text password using scrypt with a random 16-byte salt.
 */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

/**
 * Verifies a plain-text password against a stored `salt:hash` value.
 */
export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, key] = storedHash.split(':');
  const keyBuffer = Buffer.from(key, 'hex');
  const derivedBuffer = crypto.scryptSync(password, salt, 64);
  if (keyBuffer.length !== derivedBuffer.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
}

/**
 * Creates `users`, `user_login_logs`, and the MySQL trigger `trg_after_user_login`
 * which automatically records every login event with CURRENT_TIMESTAMP.
 */
export async function ensureAuthSchema(db) {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(255) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      role VARCHAR(60) DEFAULT 'Community Sentinel',
      login_count INT DEFAULT 0,
      last_login_at TIMESTAMP NULL DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS user_login_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(255) NOT NULL,
      role VARCHAR(60) DEFAULT 'Community Sentinel',
      login_timestamp TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // Non-prepared query required for DDL triggers in MySQL
  await db.query('DROP TRIGGER IF EXISTS trg_after_user_login');
  await db.query(`
    CREATE TRIGGER trg_after_user_login
    AFTER UPDATE ON users
    FOR EACH ROW
    BEGIN
      IF NEW.login_count > OLD.login_count THEN
        INSERT INTO user_login_logs (user_id, name, email, role, login_timestamp)
        VALUES (NEW.id, NEW.name, NEW.email, NEW.role, CURRENT_TIMESTAMP);
      END IF;
    END
  `);

  // Seed default Verified Sentinel demo account if users table is empty
  const [[userCount]] = await db.execute('SELECT COUNT(*) as cnt FROM users');
  if ((userCount?.cnt || 0) === 0) {
    const demoHash = hashPassword('securitypass123');
    await db.execute(
      `INSERT IGNORE INTO users (name, email, password_hash, role, login_count)
       VALUES (?, ?, ?, ?, 0)`,
      ['Elena Vance (Threat Analyst)', 'sentinel.alpha@scamshield.ai', demoHash, 'Verified Sentinel']
    );
  }

  console.log('✅ Auth schema verified: users, user_login_logs & trigger trg_after_user_login active');
}

export async function fetchUserLoginLogs(db, email, limit = 15) {
  const safeLimit = Math.min(Math.max(Number(limit) || 15, 1), 50);
  if (email) {
    const [rows] = await db.query(
      'SELECT id, user_id, name, email, role, login_timestamp FROM user_login_logs WHERE email = ? ORDER BY login_timestamp DESC, id DESC LIMIT ?',
      [email.trim().toLowerCase(), safeLimit]
    );
    return rows;
  }
  const [rows] = await db.query(
    'SELECT id, user_id, name, email, role, login_timestamp FROM user_login_logs ORDER BY login_timestamp DESC, id DESC LIMIT ?',
    [safeLimit]
  );
  return rows;
}

export async function registerUser(db, { name, email, password }) {
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const rawPassword = String(password || '');

  if (!cleanName || !cleanEmail || !/\S+@\S+\.\S+/.test(cleanEmail)) {
    const err = new Error('Valid full name and email address are required.');
    err.statusCode = 400;
    throw err;
  }
  if (rawPassword.length < 6) {
    const err = new Error('Password must be at least 6 characters.');
    err.statusCode = 400;
    throw err;
  }

  const [existing] = await db.execute('SELECT id FROM users WHERE email = ? LIMIT 1', [cleanEmail]);
  if (existing.length > 0) {
    const err = new Error('An account with this email already exists. Please sign in.');
    err.statusCode = 409;
    throw err;
  }

  const passwordHash = hashPassword(rawPassword);
  const role = 'Community Sentinel';
  const [insertRes] = await db.execute(
    'INSERT INTO users (name, email, password_hash, role, login_count) VALUES (?, ?, ?, ?, 0)',
    [cleanName, cleanEmail, passwordHash, role]
  );

  // Trigger initial login event via UPDATE so trg_after_user_login logs signup session
  await db.execute(
    'UPDATE users SET login_count = login_count + 1, last_login_at = CURRENT_TIMESTAMP WHERE id = ?',
    [insertRes.insertId]
  );

  const [[userRow]] = await db.execute(
    'SELECT id, name, email, role, login_count, last_login_at, created_at FROM users WHERE id = ?',
    [insertRes.insertId]
  );
  const loginLogs = await fetchUserLoginLogs(db, cleanEmail, 10);

  return { user: userRow, loginLogs };
}

export async function authenticateUser(db, { email, password }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const rawPassword = String(password || '');

  if (!cleanEmail || !rawPassword) {
    const err = new Error('Email and password are required.');
    err.statusCode = 400;
    throw err;
  }

  const [rows] = await db.execute(
    'SELECT id, name, email, password_hash, role, login_count, last_login_at, created_at FROM users WHERE email = ? LIMIT 1',
    [cleanEmail]
  );

  if (rows.length === 0 || !verifyPassword(rawPassword, rows[0].password_hash)) {
    const err = new Error('Invalid email or password.');
    err.statusCode = 401;
    throw err;
  }

  const userId = rows[0].id;

  // Updating login_count fires MySQL AFTER UPDATE trigger `trg_after_user_login`
  // which inserts (user_id, name, email, role, CURRENT_TIMESTAMP) into `user_login_logs`
  await db.execute(
    'UPDATE users SET login_count = login_count + 1, last_login_at = CURRENT_TIMESTAMP WHERE id = ?',
    [userId]
  );

  const [[updatedUser]] = await db.execute(
    'SELECT id, name, email, role, login_count, last_login_at, created_at FROM users WHERE id = ?',
    [userId]
  );
  const loginLogs = await fetchUserLoginLogs(db, cleanEmail, 10);

  return { user: updatedUser, loginLogs };
}

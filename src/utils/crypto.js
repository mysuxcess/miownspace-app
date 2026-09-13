/**
 * My Own Space - Vault Cryptographic Utilities
 * Provides client-side AES-256-GCM encryption with PBKDF2 key derivation.
 */

const crypto = require('crypto');

function deriveKey(passphrase, salt) {
  return crypto.pbkdf2Sync(passphrase, salt, 100000, 32, 'sha256');
}

/**
 * Encrypts a plaintext string with a user passphrase.
 * Returns a JSON string containing base64 salt, iv, tag, and ciphertext.
 */
function encryptData(plainText, passphrase) {
  const salt = crypto.randomBytes(16);
  const key = deriveKey(passphrase, salt);
  const iv = crypto.randomBytes(12); // 96-bit IV for AES-GCM

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  let encrypted = cipher.update(plainText, 'utf8', 'base64');
  encrypted += cipher.final('base64');
  const tag = cipher.getAuthTag();

  return JSON.stringify({
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted
  });
}

/**
 * Decrypts encrypted payload using passphrase.
 * Returns decrypted plaintext string or throws an error.
 */
function decryptData(encryptedPayloadJson, passphrase) {
  const payload = typeof encryptedPayloadJson === 'string' 
    ? JSON.parse(encryptedPayloadJson) 
    : encryptedPayloadJson;

  const salt = Buffer.from(payload.salt, 'base64');
  const iv = Buffer.from(payload.iv, 'base64');
  const tag = Buffer.from(payload.tag, 'base64');
  const ciphertext = Buffer.from(payload.ciphertext, 'base64');

  const key = deriveKey(passphrase, salt);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);

  let decrypted = decipher.update(ciphertext, undefined, 'utf8');
  decrypted += decipher.final('utf8');

  return decrypted;
}

module.exports = {
  encryptData,
  decryptData
};

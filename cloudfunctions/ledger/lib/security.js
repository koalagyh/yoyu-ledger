'use strict';

/**
 * 密码、手机号、验证码、会话令牌的加密工具。
 *
 * 三条原则：
 * 1. 密码只存 scrypt 哈希，永远不可逆；
 * 2. 手机号存两份：AES-256-GCM 密文（要回显/换绑时解密）+ HMAC 哈希（用来查，密文没法查）；
 * 3. 验证码和会话令牌同样只存哈希，数据库泄露也拿不到可用的码或 token。
 */

const crypto = require('crypto');

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

function keyFrom(hex, name) {
  const buf = Buffer.from(String(hex || ''), 'hex');
  if (buf.length !== 32) {
    throw new Error((name || 'PHONE_KEY') + ' 必须是 64 位十六进制（32 字节）');
  }
  return buf;
}

/* ---------------- 密码 ---------------- */

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, KEY_LEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return ['scrypt', SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString('base64'), hash.toString('base64')].join('$');
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!N || !r || !p) return false;
  const salt = Buffer.from(parts[4], 'base64');
  const expect = Buffer.from(parts[5], 'base64');
  let actual;
  try {
    actual = crypto.scryptSync(String(password), salt, expect.length, { N: N, r: r, p: p });
  } catch (e) {
    return false;
  }
  return actual.length === expect.length && crypto.timingSafeEqual(actual, expect);
}

/* ---------------- 手机号 ---------------- */

// 手机号必须能查（登录、换绑都要按号码找人），所以密文之外再存一个 HMAC 哈希做索引
function phoneHash(phone, key) {
  return crypto.createHmac('sha256', key).update(String(phone)).digest('hex');
}

function encryptPhone(phone, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(phone), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('base64'), tag.toString('base64'), enc.toString('base64')].join('.');
}

function decryptPhone(payload, key) {
  const parts = String(payload || '').split('.');
  if (parts.length !== 3) return '';
  try {
    const iv = Buffer.from(parts[0], 'base64');
    const tag = Buffer.from(parts[1], 'base64');
    const enc = Buffer.from(parts[2], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch (e) {
    return '';
  }
}

/* ---------------- 验证码与会话 ---------------- */

function randomCode() {
  // 100000–999999，避免出现前导 0 在输入框里被吞
  return String(crypto.randomInt(100000, 1000000));
}

function hashCode(code, key) {
  return crypto.createHmac('sha256', key).update('code:' + String(code)).digest('hex');
}

function randomToken() {
  return crypto.randomBytes(32).toString('hex');
}

function tokenHash(token, key) {
  return crypto.createHmac('sha256', key).update('token:' + String(token)).digest('hex');
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

module.exports = {
  keyFrom, hashPassword, verifyPassword,
  phoneHash, encryptPhone, decryptPhone,
  randomCode, hashCode, randomToken, tokenHash, safeEqual
};

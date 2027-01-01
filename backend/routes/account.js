const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { createHash, randomBytes } = require('node:crypto');
const Container = require('../models/Container');
const { available } = require('../lib/containerAccess');

const Account = mongoose.model('Account', new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true }
}));
const Login = mongoose.model('WorkspaceLogin', new mongoose.Schema({
  _id: String,
  account: { type: mongoose.Schema.Types.ObjectId, required: true },
  username: String,
  expiresAt: { type: Date, expires: 0 }
}));
const digest = token => createHash('sha256').update(token).digest('hex');
const router = express.Router();
const attempts = new Map();
const windowMs = 10 * 60 * 1000;
setInterval(() => {
  for (const [ip, item] of attempts) if (item.until <= Date.now()) attempts.delete(ip);
}, windowMs).unref();

async function identify(req, res, next) {
  const token = req.get('X-Workspace-Session');
  if (!token || !/^[\w-]{43}$/.test(token)) return next();
  try {
    req.login = await Login.findOne({ _id: digest(token), expiresAt: { $gt: new Date() } }).lean();
    next();
  } catch (error) { next(error); }
}

function signedIn(req, res, next) {
  res.set('Cache-Control', 'private, no-store');
  if (!req.login) return res.status(401).json({ code: 'LOGIN_REQUIRED', error: 'Sign in to access your workspaces.' });
  next();
}

router.post(['/signup', '/login'], async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const entry = attempts.get(req.ip);
  const rate = entry?.until > Date.now() ? entry : { count: 0, until: Date.now() + windowMs };
  attempts.set(req.ip, rate);
  if (++rate.count > 25) return res.status(429).json({ error: 'Too many attempts. Try again in 10 minutes.' });
  const username = typeof req.body.username === 'string' ? req.body.username.trim().toLowerCase() : '';
  const { password } = req.body;
  if (!/^[a-z0-9_]{3,32}$/.test(username) || typeof password !== 'string' ||
      password.length < 12 || Buffer.byteLength(password) > 72) {
    return res.status(400).json({ error: 'Use a 3–32 character username (letters, numbers, underscores) and a password of at least 12 characters, up to 72 bytes.' });
  }
  try {
    let account;
    if (req.path === '/signup') {
      await Account.init();
      account = await Account.create({ username, passwordHash: await bcrypt.hash(password, 12) });
    } else {
      account = await Account.findOne({ username });
      if (!account || !await bcrypt.compare(password, account.passwordHash)) {
        return res.status(401).json({ error: 'Incorrect username or password.' });
      }
    }
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 12 * 3600000);
    await Login.create({ _id: digest(token), account: account._id, username, expiresAt });
    res.json({ username, token, expiresAt, account: account._id });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'Username taken. Choose another or sign in.' });
    res.status(500).json({ error: 'Account service unavailable.' });
  }
});

router.post('/logout', async (req, res, next) => {
  try {
    if (req.login) await Login.deleteOne({ _id: req.login._id });
    res.sendStatus(204);
  } catch (error) { next(error); }
});

router.get('/workspaces', signedIn, async (req, res, next) => {
  try {
    const items = await Container.find({ ...available, workspaceOwner: req.login.account })
      .select('name githubInfo isTemporary lastAccessed').sort({ lastAccessed: -1 });
    res.json({ username: req.login.username, expiresAt: req.login.expiresAt, items });
  } catch (error) { next(error); }
});

module.exports = { router, identify, signedIn };

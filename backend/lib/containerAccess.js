const mongoose = require('mongoose');
const { randomBytes, createHash } = require('node:crypto');
const Container = require('../models/Container');

const Session = mongoose.model('ContainerSession', new mongoose.Schema({
  container: { type: mongoose.Schema.Types.ObjectId, required: true },
  access: { type: String, unique: true },
  download: { type: String, unique: true },
  admin: Boolean,
  finalView: Boolean,
  expiresAt: { type: Date, expires: 0 }
}));

// Both temporary and password-saved imports are private, including legacy imports.
const publicOnly = {
  isTemporary: { $ne: true }, workspaceOwner: null,
  'githubInfo.owner': { $in: [null, ''] }, 'githubInfo.repo': { $in: [null, ''] }
};
function isWorkspace(item) {
  return !!(item.workspaceOwner || item.isTemporary || item.githubInfo?.owner || item.githubInfo?.repo);
}
function owns(item, login) {
  return !!item.workspaceOwner && !!login && String(item.workspaceOwner) === String(login.account);
}
const finalLifetime = 30 * 60 * 1000;
const digest = value => createHash('sha256').update(value).digest('hex');
const available = { $expr: { $or: [
  { $lte: [{ $ifNull: ['$maxViews', 0] }, 0] },
  { $lt: [{ $ifNull: ['$currentViews', 0] }, '$maxViews'] }
] } };

async function issueSession(container, admin = false) {
  const access = randomBytes(32).toString('base64url');
  const download = randomBytes(32).toString('base64url');
  const finalView = container.maxViews > 0 && container.currentViews >= container.maxViews;
  const expiresAt = new Date(Date.now() + (finalView ? finalLifetime : 12 * 60 * 60 * 1000));
  await Session.create({
    container: container._id, admin, finalView, expiresAt,
    access: digest(access), download: digest(download)
  });
  return { access, download, expiresAt };
}

async function authorize(id, token, download = false, login) {
  if (!mongoose.isObjectIdOrHexString(id)) return null;
  const metadata = await Container.findById(id).select('workspaceOwner githubInfo isTemporary currentViews maxViews readOnly').lean();
  if (!metadata || (isWorkspace(metadata) && !owns(metadata, login))) return null;
  if (metadata.isTemporary) return { temporary: true, admin: false };
  if (typeof token !== 'string' || token.length !== 43) return null;
  const finalView = metadata.maxViews > 0 && metadata.currentViews >= metadata.maxViews;
  const session = await Session.findOne({
    container: id, [download ? 'download' : 'access']: digest(token), finalView, expiresAt: { $gt: new Date() }
  }).lean();
  return session && { admin: session.admin, expiresAt: session.expiresAt, readOnly: metadata.readOnly };
}

async function requireAccess(req, res, next) {
  try {
    const isDownload = ['GET', 'HEAD'].includes(req.method) && /^\/(?:files\/(?:[^/]+\/download|download-all)|uploads\/[^/]+)\/?$/.test(req.path);
    const token = isDownload ? req.query.ticket : req.get('X-Container-Access');
    const session = await authorize(req.params.id, token, isDownload, req.login);
    if (!session) return res.status(401).json({ error: 'Session expired or container unavailable. Unlock it again.' });
    const write = !['GET', 'HEAD'].includes(req.method);
    if (session.temporary && write && req.path !== '/save') {
      return res.status(403).json({ error: 'Save the sandbox before modifying the container.' });
    }
    if (session.readOnly && !session.admin && write && !/^\/messages(?:\/image)?\/?$/.test(req.path)) {
      return res.status(403).json({ error: 'This container is read-only.' });
    }
    req.containerAdmin = !!session.admin;
    next();
  } catch (error) {
    next(error);
  }
}

module.exports = { publicOnly, isWorkspace, owns, issueSession, authorize, requireAccess, available, finalLifetime, Session };

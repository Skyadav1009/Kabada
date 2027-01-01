const express = require('express');
const router = express.Router();
const { publicOnly, isWorkspace, owns, issueSession, requireAccess, available, Session } = require('../lib/containerAccess');
const bcrypt = require('bcryptjs');
const escapeQuery = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  res.set('Referrer-Policy', 'no-referrer');
  next();
});
router.param('id', (_req, res, next, id) => {
  if (!/^[a-f\d]{24}$/i.test(id)) return res.status(404).json({ error: 'Container not found' });
  next();
});
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const https = require('https');
const http = require('http');
const archiver = require('archiver');
const { v2: cloudinary } = require('cloudinary');
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const Container = require('../models/Container');

const isValidDiscordWebhook = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const allowedHosts = new Set(['discord.com', 'discordapp.com', 'canary.discord.com', 'ptb.discord.com']);
    return allowedHosts.has(parsed.hostname.toLowerCase()) && parsed.pathname.startsWith('/api/webhooks/');
  } catch {
    return false;
  }
};

// Helper to send Discord webhook
const sendDiscordWebhook = (webhookUrl, container, files) => {
  if (!isValidDiscordWebhook(webhookUrl)) return;
  try {
    const proto = https;
    const filesList = files.slice(0, 10).map(f => `- **${f.originalName}** (${(f.size / 1024 / 1024).toFixed(2)} MB)`).join('\n');
    const overLimit = files.length > 10 ? `\n*...and ${files.length - 10} more*` : '';

    const payload = JSON.stringify({
      embeds: [{
        title: `📤 New File Upload (${files.length})`,
        description: `New files have been uploaded to **${container.name}**.\n\n${filesList}${overLimit}`,
        color: 15309328 // Amber color
      }]
    });

    const url = new URL(webhookUrl);
    const options = {
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    };

    const req = proto.request(options, (res) => {
      res.on('data', () => { });
    });
    req.on('error', (e) => console.error('Webhook error:', e.message));
    req.write(payload);
    req.end();
  } catch (err) {
    console.error('Failed to parse or send webhook:', err.message);
  }
};

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// Configure Cloudinary storage for multer
const cloudinaryStorage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: async (req, file) => {
    // Use 'raw' for all uploads to prevent Cloudinary from rejecting
    // unsupported video/image formats. Files are served through our API
    // proxy with correct Content-Type headers, so this doesn't affect functionality.
    const resourceType = 'raw';

    // Sanitize filename: remove extension, replace invalid chars with underscores
    const sanitizedName = file.originalname
      .replace(/\.[^/.]+$/, '') // Remove extension
      .replace(/[^a-zA-Z0-9_-]/g, '_') // Replace invalid chars with underscore
      .substring(0, 100); // Limit length

    return {
      folder: 'kabada-uploads',
      resource_type: resourceType,
      public_id: `${Date.now()}-${Math.round(Math.random() * 1E9)}-${sanitizedName}`,
      allowed_formats: null, // Allow all formats
    };
  }
});

const upload = multer({
  storage: cloudinaryStorage,
  limits: {
    fileSize: parseInt(process.env.MAX_FILE_SIZE) || 500 * 1024 * 1024 // 500MB default
  }
});

// Multiple files upload config
const uploadMultiple = multer({
  storage: cloudinaryStorage,
  limits: {
    fileSize: parseInt(process.env.MAX_FILE_SIZE) || 500 * 1024 * 1024 // 500MB default
  }
}).array('files', 20); // Max 20 files at once

// Create a new container
router.post('/', async (req, res) => {
  try {
    const { name, password, maxViews, isReadOnly, adminPassword } = req.body;

    if (typeof name !== 'string' || !name.trim() || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Name and password are required' });
    }

    // If readOnly is true, adminPassword is required
    if (maxViews != null && (!Number.isSafeInteger(Number(maxViews)) || Number(maxViews) < 0)) {
      return res.status(400).json({ error: 'View limit must be a non-negative integer' });
    }
    if (isReadOnly && (typeof adminPassword !== 'string' || !adminPassword || adminPassword === password)) {
      return res.status(400).json({ error: 'Choose a separate admin password for read-only mode' });
    }

    // Check if container name already exists (case-insensitive)
    const existing = await Container.findOne({
      ...publicOnly,
      name: { $regex: new RegExp('^' + escapeQuery(name.trim()) + '$', 'i') }
    });

    if (existing) {
      return res.status(409).json({ error: 'Container name already exists. Please choose another.' });
    }

    const container = new Container({
      name: name.trim(),
      passwordHash: password, // Will be hashed by pre-save middleware
      adminPasswordHash: isReadOnly ? adminPassword : '', // Will be hashed by pre-save
      readOnly: !!isReadOnly,
      maxViews: maxViews ? parseInt(maxViews, 10) : 0 // 0 = unlimited
    });

    await container.save();

    const safeContainer = container.toSafeObject();
    if (isReadOnly) {
      safeContainer.isAdmin = true;
    }

    safeContainer.session = await issueSession(container, !!isReadOnly);
    res.status(201).json(safeContainer);
  } catch (error) {
    console.error('Create container error:', error);
    res.status(500).json({ error: 'Failed to create container' });
  }
});

// Get all recent containers (for homepage listing)
router.get('/recent', async (req, res) => {
  try {
    const containers = await Container.find({ ...available, ...publicOnly })
      .sort({ createdAt: -1 })
      .limit(50);

    res.json(containers.map(c => c.toSummary()));
  } catch (error) {
    console.error('Get recent containers error:', error);
    res.status(500).json({ error: 'Failed to get containers' });
  }
});

// Search containers by name
router.get('/search', async (req, res) => {
  try {
    const { q } = req.query;

    if (typeof q !== 'string' || !q.trim()) {
      return res.json([]);
    }

    const containers = await Container.find({
      ...available, ...publicOnly,
      name: { $regex: escapeQuery(q.trim()), $options: 'i' }
    })
      .sort({ createdAt: -1 })
      .limit(20);

    res.json(containers.map(c => c.toSummary()));
  } catch (error) {
    console.error('Search error:', error);
    res.status(500).json({ error: 'Search failed' });
  }
});

// Metadata and verification run before the normal container-session middleware.
async function visibleContainer(req, res, next) {
  try {
    const item = await Container.findById(req.params.id);
    if (item && isWorkspace(item)) {
      if (!req.login) return res.status(401).json({ code: 'LOGIN_REQUIRED', error: 'Sign in to open a workspace.' });
      if (!owns(item, req.login)) return res.status(404).json({ error: 'Workspace unavailable for this account.' });
    }
    req.visibleContainer = item;
    next();
  } catch (error) { next(error); }
}

// Get basic container info (for checking if password is required)
router.get('/:id/info', visibleContainer, async (req, res) => {
  try {
    const container = req.visibleContainer;

    if (!container) {
      return res.status(404).json({ error: 'Container not found' });
    }

    res.json({
      id: container._id,
      name: container.name,
      isTemporary: container.isTemporary,
      readOnly: container.readOnly,
      githubInfo: container.githubInfo || null
    });
  } catch (error) {
    console.error('Get container info error:', error);
    res.status(500).json({ error: 'Failed to get container info' });
  }
});

// Verify password for a container
router.post('/:id/verify', visibleContainer, async (req, res) => {
  try {
    const { password } = req.body;
    const container = req.visibleContainer;

    if (!container) {
      return res.status(404).json({ error: 'Container not found' });
    }

    let isValid = false;
    let isAdmin = false;

    // Temporary containers (GitHub imports) don't require password verification
    if (container.isTemporary) {
      isValid = true;
      isAdmin = false; // Temporary containers are not admin-controlled
    } else {
      if (typeof password !== 'string' || !password) return res.status(401).json({ error: 'Incorrect password' });
      isValid = await container.verifyPassword(password);

      // If regular password fails and it's a read-only container, check admin password
      if (!isValid && container.readOnly) {
        isValid = await container.verifyAdminPassword(password);
        if (isValid) {
          isAdmin = true;
        }
      }
    }

    if (!isValid) {
      return res.status(401).json({ error: 'Incorrect password' });
    }

    // Reserve one view atomically. A last viewer can still download files
    // through this session, while new unlocks and listings stop immediately.
    const now = new Date();
    const opened = await Container.findOneAndUpdate({
      _id: container._id, passwordHash: container.passwordHash, ...available
    }, [
      { $set: { currentViews: { $add: [{ $ifNull: ['$currentViews', 0] }, 1] }, lastAccessed: now } },
      { $set: { closedAt: { $cond: [
        { $and: [{ $gt: ['$maxViews', 0] }, { $gte: ['$currentViews', '$maxViews'] }] }, now, '$$REMOVE'
      ] } } }
    ], { new: true });
    if (!opened) return res.status(410).json({ error: 'View limit reached or access changed.' });
    const safeContainer = opened.toSafeObject();
    safeContainer.isAdmin = isAdmin;
    if (isAdmin || !opened.readOnly) safeContainer.webhookUrl = opened.webhookUrl || '';
    if (!opened.isTemporary) safeContainer.session = await issueSession(opened, isAdmin);
    if (opened.closedAt) {
      safeContainer.message = 'Last view. Download your files within 30 minutes.';
      req.app.get('io')?.in('container-' + opened.id).socketsLeave('container-' + opened.id);
    }
    res.json(safeContainer);
  } catch (error) {
    console.error('Verify error:', error);
    res.status(500).json({ error: 'Verification failed' });
  }
});

// Apply before multer, file streaming, chat and any writes.
router.use('/:id', requireAccess);

router.get('/:id', async (req, res) => {
  try {
    const container = await Container.findById(req.params.id);

    if (container) await Container.updateOne({ _id: container._id }, { $set: { lastAccessed: new Date() } });

    if (!container) {
      return res.status(404).json({ error: 'Container not found' });
    }

    const safeContainer = container.toSafeObject();
    const isAdmin = !!req.containerAdmin;
    safeContainer.isAdmin = isAdmin;
    if (isAdmin || !container.readOnly) {
      safeContainer.webhookUrl = container.webhookUrl || '';
    }

    res.json(safeContainer);
  } catch (error) {
    console.error('Get container error:', error);
    res.status(500).json({ error: 'Failed to get container' });
  }
});

// Update text content (legacy global text)
router.put('/:id/text', async (req, res) => {
  try {
    const { text } = req.body;
    const container = await Container.findById(req.params.id);

    if (!container) {
      return res.status(404).json({ error: 'Container not found' });
    }

    container.textContent = text || '';
    container.lastAccessed = new Date();
    await container.save();

    res.json({ success: true });
  } catch (error) {
    console.error('Update text error:', error);
    res.status(500).json({ error: 'Failed to update text' });
  }
});

// Update webhook URL
router.put('/:id/webhook', async (req, res) => {
  try {
    const { webhookUrl } = req.body;
    const adminPassword = req.headers['x-admin-password'];
    const container = await Container.findById(req.params.id);

    if (!container) return res.status(404).json({ error: 'Container not found' });

    // Ensure authorized
    if (container.readOnly) {
      const isAdmin = req.containerAdmin;
      if (!isAdmin) {
        return res.status(403).json({ error: 'Admin access required to modify webhook.' });
      }
    }

    const trimmed = typeof webhookUrl === 'string' ? webhookUrl.trim() : '';
    if (trimmed && !isValidDiscordWebhook(trimmed)) {
      return res.status(400).json({ error: 'Please provide a valid HTTPS Discord webhook URL.' });
    }
    container.webhookUrl = trimmed;
    await container.save();

    res.json({ success: true, webhookUrl: container.webhookUrl });
  } catch (error) {
    console.error('Update webhook error:', error);
    res.status(500).json({ error: 'Failed to update webhook' });
  }
});

// --- CLIPBOARDS ROUTES ---

// Get all clipboards
router.get('/:id/clipboards', async (req, res) => {
  try {
    const container = await Container.findById(req.params.id);
    if (!container) return res.status(404).json({ error: 'Container not found' });

    // Auto-migrate legacy text to a clipboard if clipboards array is empty but legacy text exists
    if (container.clipboards.length === 0 && container.textContent && container.textContent.trim() !== '') {
      container.clipboards.push({
        name: 'Legacy Clipboard',
        content: container.textContent
      });
      container.textContent = ''; // clear legacy text
      await container.save();
    }

    res.json(container.toSafeObject().clipboards);
  } catch (error) {
    console.error('Get clipboards error:', error);
    res.status(500).json({ error: 'Failed to get clipboards' });
  }
});

// Create a new clipboard
router.post('/:id/clipboards', async (req, res) => {
  try {
    const { name, content } = req.body;
    const adminPassword = req.headers['x-admin-password'];
    const container = await Container.findById(req.params.id);

    if (!container) return res.status(404).json({ error: 'Container not found' });

    // Check read-only access (Admin required)
    if (container.readOnly) {
      const isAdmin = req.containerAdmin;
      if (!isAdmin) {
        return res.status(403).json({ error: 'Admin access required to modify a read-only container' });
      }
    }

    if (!name || !name.trim()) return res.status(400).json({ error: 'Clipboard name is required' });

    // Check if clipboard name exists
    if (container.clipboards.some(c => c.name.toLowerCase() === name.trim().toLowerCase())) {
      return res.status(409).json({ error: 'Clipboard name already exists' });
    }

    container.clipboards.push({
      name: name.trim(),
      content: content || ''
    });

    container.lastAccessed = new Date();
    await container.save();

    res.status(201).json(container.toSafeObject().clipboards.pop()); // Return the newly created clipboard
  } catch (error) {
    console.error('Create clipboard error:', error);
    res.status(500).json({ error: 'Failed to create clipboard' });
  }
});

// Update a clipboard (name or content)
router.put('/:id/clipboards/:clipboardId', async (req, res) => {
  try {
    const { name, content, pinned } = req.body;
    const adminPassword = req.headers['x-admin-password'];
    const container = await Container.findById(req.params.id);

    if (!container) return res.status(404).json({ error: 'Container not found' });

    // Check read-only access (Admin required)
    if (container.readOnly) {
      const isAdmin = req.containerAdmin;
      if (!isAdmin) {
        return res.status(403).json({ error: 'Admin access required to modify a read-only container' });
      }
    }

    const clipboard = container.clipboards.id(req.params.clipboardId);
    if (!clipboard) return res.status(404).json({ error: 'Clipboard not found' });

    // Enforce unique name on update if name is changing
    if (name && name.trim().toLowerCase() !== clipboard.name.toLowerCase()) {
      if (container.clipboards.some(c => c.name.toLowerCase() === name.trim().toLowerCase())) {
        return res.status(409).json({ error: 'Clipboard name already exists' });
      }
      clipboard.name = name.trim();
    }

    if (content !== undefined) {
      clipboard.content = content;
    }

    if (pinned !== undefined) {
      clipboard.pinned = Boolean(pinned);
    }

    clipboard.updatedAt = new Date();
    container.lastAccessed = new Date();

    await container.save();

    res.json({ success: true, clipboard: container.toSafeObject().clipboards.find(c => c.id.toString() === req.params.clipboardId) });
  } catch (error) {
    console.error('Update clipboard error:', error);
    res.status(500).json({ error: 'Failed to update clipboard' });
  }
});

// Delete a clipboard
router.delete('/:id/clipboards/:clipboardId', async (req, res) => {
  try {
    const adminPassword = req.headers['x-admin-password'];
    const container = await Container.findById(req.params.id);
    if (!container) return res.status(404).json({ error: 'Container not found' });

    // Check read-only access (Admin required)
    if (container.readOnly) {
      const isAdmin = req.containerAdmin;
      if (!isAdmin) {
        return res.status(403).json({ error: 'Admin access required to modify a read-only container' });
      }
    }

    const clipboard = container.clipboards.id(req.params.clipboardId);
    if (!clipboard) return res.status(404).json({ error: 'Clipboard not found' });

    container.clipboards.pull(req.params.clipboardId);
    container.lastAccessed = new Date();
    await container.save();

    res.json({ success: true });
  } catch (error) {
    console.error('Delete clipboard error:', error);
    res.status(500).json({ error: 'Failed to delete clipboard' });
  }
});

// Upload file to container
router.post('/:id/files', upload.single('file'), async (req, res) => {
  try {
    const adminPassword = req.headers['x-admin-password'] || req.body['x-admin-password'];
    const container = await Container.findById(req.params.id);

    if (!container) {
      // Delete uploaded file from Cloudinary if container not found
      if (req.file && req.file.filename) {
        await cloudinary.uploader.destroy(req.file.filename, { resource_type: 'raw' });
      }
      return res.status(404).json({ error: 'Container not found' });
    }

    // Check read-only access (Admin required)
    if (container.readOnly) {
      const isAdmin = req.containerAdmin;
      if (!isAdmin) {
        if (req.file && req.file.filename) {
          await cloudinary.uploader.destroy(req.file.filename, { resource_type: 'raw' });
        }
        return res.status(403).json({ error: 'Admin access required to modify a read-only container' });
      }
    }

    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const relativePath = req.body.relativePath || '';

    const fileData = {
      filename: req.file.filename,
      originalName: req.file.originalname,
      mimetype: req.file.mimetype,
      size: req.file.size,
      path: req.file.path, // Cloudinary URL
      publicId: req.file.filename, // Cloudinary public_id
      resourceType: 'raw',
      relativePath: relativePath
    };

    container.files.push(fileData);
    container.lastAccessed = new Date();
    await container.save();

    const addedFile = container.files[container.files.length - 1];

    res.status(201).json({
      id: addedFile._id,
      name: addedFile.originalName,
      type: addedFile.mimetype,
      size: addedFile.size,
      relativePath: addedFile.relativePath || '',
      createdAt: addedFile.createdAt
    });

    // Trigger webhook if active
    sendDiscordWebhook(container.webhookUrl, container, [addedFile]);
  } catch (error) {
    console.error('File upload error:', error);
    if (req.file && req.file.filename) {
      await cloudinary.uploader.destroy(req.file.filename, { resource_type: 'raw' }).catch(() => { });
    }
    res.status(500).json({ error: 'Failed to upload file' });
  }
});

// Upload multiple files to container
router.post('/:id/files/multiple', (req, res) => {
  uploadMultiple(req, res, async (err) => {
    if (err) {
      console.error('Multiple file upload error:', err);
      return res.status(400).json({ error: err.message || 'Upload failed' });
    }

    try {
      const container = await Container.findById(req.params.id);
      const adminPassword = req.headers['x-admin-password'] || req.body['x-admin-password'];

      if (!container) {
        // Delete uploaded files from Cloudinary if container not found
        if (req.files && req.files.length > 0) {
          for (const file of req.files) {
            await cloudinary.uploader.destroy(file.filename, { resource_type: 'raw' }).catch(() => { });
          }
        }
        return res.status(404).json({ error: 'Container not found' });
      }

      // Check read-only access (Admin required)
      if (container.readOnly) {
        const isAdmin = req.containerAdmin;
        if (!isAdmin) {
          if (req.files && req.files.length > 0) {
            for (const file of req.files) {
              await cloudinary.uploader.destroy(file.filename, { resource_type: 'raw' }).catch(() => { });
            }
          }
          return res.status(403).json({ error: 'Admin access required to modify a read-only container' });
        }
      }

      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: 'No files uploaded' });
      }

      const addedFiles = [];
      // Parse relativePaths from body (sent as JSON array string)
      let relativePaths = [];
      try {
        if (req.body.relativePaths) {
          relativePaths = JSON.parse(req.body.relativePaths);
        }
      } catch (e) {
        // Ignore parse errors, treat as no paths
      }

      for (let i = 0; i < req.files.length; i++) {
        const file = req.files[i];
        const fileData = {
          filename: file.filename,
          originalName: file.originalname,
          mimetype: file.mimetype,
          size: file.size,
          path: file.path, // Cloudinary URL
          publicId: file.filename, // Cloudinary public_id
          resourceType: 'raw',
          relativePath: relativePaths[i] || ''
        };
        container.files.push(fileData);
        addedFiles.push(container.files[container.files.length - 1]);
      }

      container.lastAccessed = new Date();
      await container.save();

      res.status(201).json({
        success: true,
        files: addedFiles.map(f => ({
          id: f._id,
          name: f.originalName,
          type: f.mimetype,
          size: f.size,
          relativePath: f.relativePath || '',
          createdAt: f.createdAt
        }))
      });

      // Trigger webhook if active
      sendDiscordWebhook(container.webhookUrl, container, addedFiles);
    } catch (error) {
      console.error('Multiple file upload error:', error);
      if (req.files && req.files.length > 0) {
        for (const file of req.files) {
          await cloudinary.uploader.destroy(file.filename, { resource_type: 'raw' }).catch(() => { });
        }
      }
      res.status(500).json({ error: 'Failed to upload files' });
    }
  });
});

// Store for tracking chunked uploads (chunks stored locally on disk until merged)
const chunkUploads = new Map();
const chunkDir = path.join(__dirname, '..', 'uploads', '.chunks');
if (!fs.existsSync(chunkDir)) fs.mkdirSync(chunkDir, { recursive: true });
const uploadChunk = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, chunkDir),
    filename: (_req, _file, cb) => cb(null, `${Date.now()}-${Math.round(Math.random() * 1E9)}.part`)
  }),
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB per chunk
  }
});

// Chunked file upload endpoint
router.post('/:id/files/chunk', uploadChunk.single('chunk'), async (req, res) => {
  try {
    const { uploadId, chunkIndex, totalChunks, filename, fileType, fileSize, relativePath } = req.body;
    const adminPassword = req.headers['x-admin-password'] || req.body['x-admin-password'];
    const containerId = req.params.id;

    if (!req.file) {
      return res.status(400).json({ error: 'No chunk uploaded' });
    }

    // Check admin on the fly, since we might fail early before combining
    const containerCheck = await Container.findById(containerId);
    if (!containerCheck) {
      if (req.file) try { fs.unlinkSync(req.file.path); } catch (e) { }
      return res.status(404).json({ error: 'Container not found' });
    }

    if (containerCheck.readOnly) {
      const isAdmin = req.containerAdmin;
      if (!isAdmin) {
        if (req.file) try { fs.unlinkSync(req.file.path); } catch (e) { }
        return res.status(403).json({ error: 'Admin access required to modify a read-only container' });
      }
    }

    const chunkIdx = parseInt(chunkIndex);
    const total = parseInt(totalChunks);
    const uploadKey = `${containerId}-${uploadId}`;

    // Initialize or get upload tracking
    if (!chunkUploads.has(uploadKey)) {
      chunkUploads.set(uploadKey, {
        chunks: new Array(total).fill(null),
        filename,
        fileType,
        fileSize: parseInt(fileSize),
        createdAt: Date.now()
      });
    }

    const uploadData = chunkUploads.get(uploadKey);
    uploadData.chunks[chunkIdx] = req.file.path;

    // Check if all chunks are uploaded
    const allUploaded = uploadData.chunks.every(chunk => chunk !== null);

    if (!allUploaded) {
      return res.json({ success: true, chunkIndex: chunkIdx, received: true });
    }

    // All chunks received - combine them
    const container = await Container.findById(containerId);
    if (!container) {
      // Clean up chunks
      uploadData.chunks.forEach(chunkPath => {
        try { fs.unlinkSync(chunkPath); } catch (e) { }
      });
      chunkUploads.delete(uploadKey);
      return res.status(404).json({ error: 'Container not found' });
    }

    // Combine chunks into final file
    const uploadDir = path.join(__dirname, '..', 'uploads');
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const finalFilename = uniqueSuffix + '-' + filename;
    const finalPath = path.join(uploadDir, finalFilename);

    const writeStream = fs.createWriteStream(finalPath);

    for (const chunkPath of uploadData.chunks) {
      const chunkData = fs.readFileSync(chunkPath);
      writeStream.write(chunkData);
      // Delete chunk after reading
      fs.unlinkSync(chunkPath);
    }

    writeStream.end();

    // Wait for write to complete
    await new Promise((resolve, reject) => {
      writeStream.on('finish', resolve);
      writeStream.on('error', reject);
    });

    // Clean up tracking
    chunkUploads.delete(uploadKey);

    // Add file to container
    const fileData = {
      filename: finalFilename,
      originalName: filename,
      mimetype: fileType || 'application/octet-stream',
      size: uploadData.fileSize,
      path: finalPath,
      relativePath: relativePath || ''
    };

    container.files.push(fileData);
    container.lastAccessed = new Date();
    await container.save();

    const addedFile = container.files[container.files.length - 1];

    res.status(201).json({
      id: addedFile._id,
      name: addedFile.originalName,
      type: addedFile.mimetype,
      size: addedFile.size,
      relativePath: addedFile.relativePath || '',
      createdAt: addedFile.createdAt
    });

    // Trigger webhook if active
    sendDiscordWebhook(container.webhookUrl, container, [addedFile]);

  } catch (error) {
    console.error('Chunk upload error:', error);
    res.status(500).json({ error: 'Failed to upload chunk' });
  }
});

// Clean up stale chunk uploads (older than 1 hour)
setInterval(() => {
  const now = Date.now();
  for (const [key, data] of chunkUploads.entries()) {
    if (now - data.createdAt > 60 * 60 * 1000) {
      data.chunks.forEach(chunkPath => {
        if (chunkPath) {
          try { fs.unlinkSync(chunkPath); } catch (e) { }
        }
      });
      chunkUploads.delete(key);
    }
  }
}, 10 * 60 * 1000).unref(); // Run every 10 minutes

// Download file from container
router.get('/:id/files/:fileId/download', async (req, res) => {
  try {
    const container = await Container.findById(req.params.id);

    if (!container) {
      return res.status(404).json({ error: 'Container not found' });
    }

    const file = container.files.id(req.params.fileId);

    if (!file) {
      return res.status(404).json({ error: 'File not found' });
    }

    // Check if file has a valid path
    if (!file.path) {
      return res.status(404).json({ error: 'File data is corrupted or missing' });
    }

    // For Cloudinary files, proxy the file to enforce correct filename and extension
    if (file.path.startsWith('http')) {
      const safeAsciiName = String(file.originalName || 'file').replace(/[\r\n"\\]/g, '_').replace(/[^\x20-\x7E]/g, '_');
      const encodedName = encodeURIComponent(String(file.originalName || 'file')).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
      const fetchAndPipe = (url, redirects = 0) => {
        const protocol = url.startsWith('https') ? require('https') : require('http');
        protocol.get(url, (response) => {
          if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
            response.resume();
            if (redirects >= 5) {
              if (!res.headersSent) res.status(502).json({ error: 'Too many redirects while downloading file' });
              return;
            }
            const nextUrl = new URL(response.headers.location, url).href;
            fetchAndPipe(nextUrl, redirects + 1);
          } else {
            // Set headers to force download with ORIGINAL filename and format
            const disposition = req.query.download === '1' ? 'attachment' : 'inline';
            res.setHeader('Content-Disposition', `${disposition}; filename="${safeAsciiName}"; filename*=UTF-8''${encodedName}`);
            res.setHeader('Content-Type', file.mimetype || 'application/octet-stream');
            response.pipe(res);
          }
        }).on('error', (err) => {
          console.error('Error proxying file from Cloudinary:', err);
          if (!res.headersSent) res.status(500).json({ error: 'Failed to download file' });
        });
      };

      fetchAndPipe(file.path);
      return;
    }

    // Fallback for old local files
    if (!fs.existsSync(file.path)) {
      return res.status(404).json({ error: 'File not found on disk' });
    }

    res.download(file.path, file.originalName);
  } catch (error) {
    console.error('Download error:', error);
    res.status(500).json({ error: 'Failed to download file' });
  }
});

// Download all files as a ZIP archive
router.get('/:id/files/download-all', async (req, res) => {
  try {
    const container = await Container.findById(req.params.id);

    if (!container) {
      return res.status(404).json({ error: 'Container not found' });
    }

    if (container.files.length === 0) {
      return res.status(400).json({ error: 'No files to download' });
    }

    // Set response headers for ZIP download
    const zipFilename = `${container.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${zipFilename}"`);

    // Create archiver instance
    const archive = archiver('zip', { zlib: { level: 5 } });

    archive.on('error', (err) => {
      console.error('Archive error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to create archive' });
      }
    });

    // Pipe archive to response
    archive.pipe(res);

    // Add each file to the archive
    for (const file of container.files) {
      if (file.path && file.path.startsWith('http')) {
        // Fetch from Cloudinary URL
        try {
          const fileStream = await new Promise((resolve, reject) => {
            const getStream = (url, redirects = 0) => {
              const protocol = url.startsWith('https') ? https : http;
              protocol.get(url, (response) => {
                if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
                  response.resume();
                  if (redirects >= 5) return reject(new Error('Too many redirects'));
                  return getStream(new URL(response.headers.location, url).href, redirects + 1);
                }
                resolve(response);
              }).on('error', reject);
            };
            getStream(file.path);
          });
          archive.append(fileStream, { name: file.originalName });
        } catch (e) {
          console.error(`Error fetching file ${file.originalName} from Cloudinary:`, e);
        }
      } else if (file.path && fs.existsSync(file.path)) {
        // Local file
        archive.append(fs.createReadStream(file.path), { name: file.originalName });
      }
    }

    // Finalize the archive
    await archive.finalize();

  } catch (error) {
    console.error('Download all error:', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to download files' });
    }
  }
});

// Delete file from container
router.delete('/:id/files/:fileId', async (req, res) => {
  try {
    const adminPassword = req.headers['x-admin-password'];
    const container = await Container.findById(req.params.id);

    if (!container) {
      return res.status(404).json({ error: 'Container not found' });
    }

    // Check read-only access (Admin required)
    if (container.readOnly) {
      const isAdmin = req.containerAdmin;
      if (!isAdmin) {
        return res.status(403).json({ error: 'Admin access required to modify a read-only container' });
      }
    }

    const file = container.files.id(req.params.fileId);

    if (!file) {
      return res.status(404).json({ error: 'File not found' });
    }

    // Delete file from Cloudinary if it has a publicId
    if (file.publicId) {
      const resourceType = file.resourceType || 'raw';
      await cloudinary.uploader.destroy(file.publicId, { resource_type: resourceType }).catch(err => {
        console.error('Cloudinary delete error:', err);
      });
    } else if (file.path && fs.existsSync(file.path)) {
      // Fallback for old local files
      fs.unlinkSync(file.path);
    }

    // Remove from container
    container.files.pull(req.params.fileId);
    container.lastAccessed = new Date();
    await container.save();

    res.json({ success: true });
  } catch (error) {
    console.error('Delete file error:', error);
    res.status(500).json({ error: 'Failed to delete file' });
  }
});

// Get messages for a container
router.get('/:id/messages', async (req, res) => {
  try {
    const container = await Container.findById(req.params.id);

    if (!container) {
      return res.status(404).json({ error: 'Container not found' });
    }

    const messages = container.messages.map(m => ({
      id: m._id,
      sender: m.sender,
      text: m.text,
      imageUrl: m.imageUrl,
      createdAt: m.createdAt
    }));

    res.json(messages);
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(500).json({ error: 'Failed to get messages' });
  }
});

// Send a message to a container
router.post('/:id/messages', async (req, res) => {
  try {
    const { sender, text, imageUrl } = req.body;
    const container = await Container.findById(req.params.id);

    if (!container) {
      return res.status(404).json({ error: 'Container not found' });
    }

    if (!sender || (!text && !imageUrl)) {
      return res.status(400).json({ error: 'Sender and either text or image are required' });
    }

    if (!['owner', 'visitor'].includes(sender)) {
      return res.status(400).json({ error: 'Sender must be "owner" or "visitor"' });
    }

    const effectiveSender = (container.readOnly && !req.containerAdmin) ? 'visitor' : sender;
    const newMessage = {
      sender: effectiveSender,
      text: text || '',
      imageUrl: imageUrl || ''
    };

    container.messages.push(newMessage);
    container.lastAccessed = new Date();
    await container.save();

    const addedMessage = container.messages[container.messages.length - 1];

    const messageData = {
      id: addedMessage._id,
      sender: addedMessage.sender,
      text: addedMessage.text,
      imageUrl: addedMessage.imageUrl,
      createdAt: addedMessage.createdAt
    };

    // Emit real-time event to all clients in the container room
    const io = req.app.get('io');
    if (io) {
      io.to(`container-${req.params.id}`).emit('new-message', messageData);
    }

    res.status(201).json(messageData);
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({ error: 'Failed to send message' });
  }
});

// Upload image for chat message
router.post('/:id/messages/image', upload.single('image'), async (req, res) => {
  try {
    const container = await Container.findById(req.params.id);

    if (!container) {
      if (req.file && req.file.filename) {
        await cloudinary.uploader.destroy(req.file.filename, { resource_type: 'raw' }).catch(() => { });
      }
      return res.status(404).json({ error: 'Container not found' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'No image uploaded' });
    }

    // Return the URL to access the image
    const imageUrl = req.file.path;

    res.status(201).json({ imageUrl });
  } catch (error) {
    console.error('Image upload error:', error);
    if (req.file && req.file.filename) {
      await cloudinary.uploader.destroy(req.file.filename, { resource_type: 'raw' }).catch(() => { });
    }
    res.status(500).json({ error: 'Failed to upload image' });
  }
});

// Serve uploaded images/files
router.get('/:id/uploads/:filename', async (req, res) => {
  try {
    const uploadsRoot = path.resolve(__dirname, '..', 'uploads');
    const safeName = path.basename(req.params.filename);
    const filePath = path.resolve(uploadsRoot, safeName);
    if (!filePath.startsWith(uploadsRoot + path.sep) || safeName !== req.params.filename) {
      return res.status(400).json({ error: 'Invalid filename' });
    }

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File not found' });
    }

    res.sendFile(filePath);
  } catch (error) {
    console.error('Serve file error:', error);
    res.status(500).json({ error: 'Failed to serve file' });
  }
});

// Save container (convert temporary GitHub import to permanent with user password)
router.post('/:id/save', async (req, res) => {
  try {
    const { password } = req.body;
    const container = await Container.findById(req.params.id);

    if (!container) {
      return res.status(404).json({ error: 'Container not found' });
    }

    if (typeof password !== 'string' || password.length < 4) {
      return res.status(400).json({ error: 'Password must be at least 4 characters' });
    }

    // Only allow saving temporary containers (GitHub imports)
    if (!container.isTemporary) {
      return res.status(400).json({ error: 'This container is already saved' });
    }

    const hash = await bcrypt.hash(password, 10);
    const saved = await Container.findOneAndUpdate({ _id: container._id, isTemporary: true },
      { $set: { passwordHash: hash, isTemporary: false, lastAccessed: new Date() } }, { new: true });
    if (!saved) return res.status(409).json({ error: 'This sandbox was already saved.' });
    res.json({
      session: await issueSession(saved),
      success: true, 
      message: 'Container saved successfully. Use this password to delete the container later.',
      isTemporary: false
    });
  } catch (error) {
    console.error('Save container error:', error);
    res.status(500).json({ error: 'Failed to save container' });
  }
});

// Delete container (requires password verification)
// If container has adminPassword, only admin password can delete
// If container doesn't have adminPassword, regular password can delete
router.delete('/:id', async (req, res) => {
  try {
    const { password } = req.body;
    const container = await Container.findById(req.params.id);

    if (!container) {
      return res.status(404).json({ error: 'Container not found' });
    }

    if (!password) {
      return res.status(400).json({ error: 'Password is required to delete container' });
    }

    // Temporary containers cannot be deleted by users (only by cron/admin)
    if (container.isTemporary) {
      return res.status(403).json({ error: 'This is a temporary sandbox. Save it first to enable deletion with a password.' });
    }

    let isAuthorized = false;

    // If container has an admin password (read-only container), only admin password can delete
    if (container.adminPasswordHash) {
      isAuthorized = await container.verifyAdminPassword(password);
      if (!isAuthorized) {
        return res.status(403).json({ error: 'Only admin password can delete this container' });
      }
    } else {
      // Regular container - verify with container password
      isAuthorized = await container.verifyPassword(password);
      if (!isAuthorized) {
        return res.status(403).json({ error: 'Invalid password' });
      }
    }

    // Delete all Cloudinary files connected to this container
    for (const file of container.files) {
      try {
        if (file.publicId) {
          const resourceType = file.resourceType || 'raw';
          await cloudinary.uploader.destroy(file.publicId, { resource_type: resourceType });
        } else if (file.path && !file.path.startsWith('http') && fs.existsSync(file.path)) {
          fs.unlinkSync(file.path);
        }
      } catch (e) {
        console.error('Error deleting file during container deletion:', e);
      }
    }

    // Delete the container and its sessions from the database
    await Session.deleteMany({ container: req.params.id });
    await Container.findByIdAndDelete(req.params.id);

    res.json({ success: true, message: 'Container deleted successfully' });
  } catch (error) {
    console.error('Delete container error:', error);
    res.status(500).json({ error: 'Failed to delete container' });
  }
});

module.exports = router;

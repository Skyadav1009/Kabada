const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const fileSchema = new mongoose.Schema({
  filename: { type: String, required: true },
  originalName: { type: String, required: true },
  mimetype: { type: String, required: true },
  size: { type: Number, required: true },
  path: { type: String, required: true }, // Cloudinary URL or local path
  publicId: { type: String, default: '' }, // Cloudinary public_id for deletion
  resourceType: { type: String, default: 'auto' }, // Cloudinary resource type
  blobSha: String,
  relativePath: { type: String, default: '' }, // Folder path for folder uploads
  createdAt: { type: Date, default: Date.now }
});

const messageSchema = new mongoose.Schema({
  sender: {
    type: String,
    enum: ['owner', 'visitor'],
    required: true
  },
  text: { type: String, default: '' },
  imageUrl: { type: String, default: '' }, // For image messages
  createdAt: { type: Date, default: Date.now }
});

const clipboardSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  content: { type: String, default: '' },
  pinned: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const containerSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    index: true
  },
  passwordHash: {
    type: String,
    required: true
  },
  textContent: {
    type: String,
    default: ''
  },
  clipboards: [clipboardSchema],
  files: [fileSchema],
  messages: [messageSchema],
  maxViews: {
    type: Number,
    default: 0 // 0 means unlimited views
  },
  closedAt: Date,
  currentViews: {
    type: Number,
    default: 0
  },
  readOnly: {
    type: Boolean,
    default: false
  },
  adminPasswordHash: {
    type: String,
    default: ''
  },
  webhookUrl: {
    type: String,
    default: ''
  },
  workspaceOwner: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', index: true },
  githubInfo: {
    owner: { type: String, default: '' },
    repo: { type: String, default: '' },
    branch: { type: String, default: 'main' },
    description: { type: String, default: '' },
    stars: { type: Number, default: 0 },
    language: { type: String, default: '' }
  },
  isTemporary: {
    type: Boolean,
    default: false
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  lastAccessed: {
    type: Date,
    default: Date.now
  }
});

// Hash passwords before saving
containerSchema.pre('save', async function (next) {
  try {
    if (!this.isModified('passwordHash') && !this.isModified('adminPasswordHash')) return next();
    const salt = await bcrypt.genSalt(10);

    if (this.isModified('passwordHash')) {
      this.passwordHash = await bcrypt.hash(this.passwordHash, salt);
    }

    if (this.isModified('adminPasswordHash') && this.adminPasswordHash) {
      this.adminPasswordHash = await bcrypt.hash(this.adminPasswordHash, salt);
    }

    next();
  } catch (error) {
    next(error);
  }
});

// Method to verify password
containerSchema.methods.verifyPassword = async function (password) {
  return bcrypt.compare(password, this.passwordHash);
};

// Method to verify admin password
containerSchema.methods.verifyAdminPassword = async function (password) {
  if (!this.adminPasswordHash) return false;
  return bcrypt.compare(password, this.adminPasswordHash);
};

// Method to return safe container data (without password)
containerSchema.methods.toSafeObject = function () {
  return {
    id: this._id,
    name: this.name,
    textContent: this.textContent,
    clipboards: this.clipboards.map(c => ({
      id: c._id,
      name: c.name,
      content: c.content,
      pinned: c.pinned,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt
    })),
    files: this.files.map(f => ({
      id: f._id,
      name: f.originalName,
      type: f.mimetype,
      size: f.size,
      blobSha: f.blobSha,
      relativePath: f.relativePath || '',
      createdAt: f.createdAt
    })),
    messages: this.messages.map(m => ({
      id: m._id,
      sender: m.sender,
      text: m.text,
      imageUrl: m.imageUrl,
      createdAt: m.createdAt
    })),
    maxViews: this.maxViews,
    currentViews: this.currentViews,
    readOnly: this.readOnly,
    isTemporary: this.isTemporary,
    githubInfo: this.githubInfo || null,
    createdAt: this.createdAt,
    lastAccessed: this.lastAccessed
  };
};

// Static method to get summary (for search results)
containerSchema.methods.toSummary = function () {
  return {
    id: this._id,
    name: this.name,
    fileCount: this.files.length,
    hasText: Boolean(this.textContent || (Array.isArray(this.clipboards) && this.clipboards.some(c => c.content && c.content.trim()))),
    maxViews: this.maxViews,
    currentViews: this.currentViews,
    readOnly: this.readOnly,
    isTemporary: this.isTemporary,
    githubInfo: this.githubInfo || null,
    createdAt: this.createdAt
  };
};

module.exports = mongoose.model('Container', containerSchema);

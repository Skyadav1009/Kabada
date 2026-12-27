const express = require('express');
const router = express.Router();
const Container = require('../models/Container');
const { Session } = require('../lib/containerAccess');
const { v2: cloudinary } = require('cloudinary');
const fs = require('fs');

const { randomBytes } = require('node:crypto');
const tokens = new Map();

const requireAdminToken = (req, res, next) => {
    const token = req.headers['x-super-admin-token'];
    if ((tokens.get(token) || 0) <= Date.now()) {
        return res.status(403).json({ error: 'Admin session expired. Sign in again.' });
    }
    next();
};

router.post('/login', (req, res) => {
    const { username, password } = req.body;
    const { ADMIN_USERNAME, ADMIN_PASSWORD } = process.env;
    if (!ADMIN_USERNAME || !ADMIN_PASSWORD || ADMIN_PASSWORD === 'your_secure_admin_password') {
        return res.status(503).json({ error: 'Set ADMIN_USERNAME and ADMIN_PASSWORD on the server to enable admin sign-in.' });
    }
    if (username !== ADMIN_USERNAME || password !== ADMIN_PASSWORD) {
        return res.status(401).json({ error: 'Invalid username or password' });
    }
    const token = randomBytes(32).toString('base64url');
    const lifetime = 8 * 60 * 60 * 1000;
    tokens.set(token, Date.now() + lifetime);
    setTimeout(() => tokens.delete(token), lifetime).unref();
    res.set('Cache-Control', 'no-store').json({ success: true, token });
});

// GET /api/admin/containers
router.get('/containers', requireAdminToken, async (req, res) => {
    try {
        // Fetch all containers, latest first
        const containers = await Container.find({}).sort({ createdAt: -1 });

        // Return summary data so payload isn't too huge
        const summaries = containers.map(c => ({
            id: c._id,
            name: c.name,
            createdAt: c.createdAt,
            fileCount: c.files.length,
            viewCount: c.currentViews,
            readOnly: c.readOnly,
            webhookUrl: c.webhookUrl || ''
        }));

        res.json(summaries);
    } catch (error) {
        console.error('Failed to fetch admin containers:', error);
        res.status(500).json({ error: 'Failed to fetch containers' });
    }
});

// DELETE /api/admin/containers/:id
router.delete('/containers/:id', requireAdminToken, async (req, res) => {
    try {
        const container = await Container.findById(req.params.id);

        if (!container) {
            return res.status(404).json({ error: 'Container not found' });
        }

        // 1. Delete all Cloudinary files connected to this container
        for (const file of container.files) {
            try {
                if (file.publicId) {
                    const resourceType = file.resourceType || 'raw';
                    await cloudinary.uploader.destroy(file.publicId, { resource_type: resourceType });
                } else if (file.path && !file.path.startsWith('http') && fs.existsSync(file.path)) {
                    fs.unlinkSync(file.path);
                }
            } catch (e) {
                console.error('Error deleting file during admin container deletion:', e);
            }
        }

        // 2. Delete the container and its sessions from the database
        await Session.deleteMany({ container: req.params.id });
        await Container.findByIdAndDelete(req.params.id);

        res.json({ success: true });
    } catch (error) {
        console.error('Admin delete container error:', error);
        res.status(500).json({ error: 'Failed to delete container' });
    }
});

module.exports = router;

const express = require('express');
const router = express.Router();
const https = require('https');
const http = require('http');
const AdmZip = require('adm-zip');
const path = require('path');
const crypto = require('crypto');
const { v2: cloudinary } = require('cloudinary');
const Container = require('../models/Container');
const { Readable } = require('stream');

// ─── Constants ───────────────────────────────────────────────────────
const MAX_REPO_SIZE_MB = parseInt(process.env.MAX_REPO_SIZE_MB) || 100;
const MAX_REPO_SIZE_BYTES = MAX_REPO_SIZE_MB * 1024 * 1024;
const MAX_SINGLE_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per file
const MAX_FILE_COUNT = 500;

const BLOCKED_EXTENSIONS = new Set([
    '.exe', '.bat', '.cmd', '.sh', '.msi', '.dll', '.so',
    '.bin', '.com', '.scr', '.pif', '.vbs', '.wsf', '.ps1'
]);

// Simple in-memory rate limiter: IP -> { count, resetTime }
const rateLimitMap = new Map();
const RATE_LIMIT_MAX = 5;       // max 5 imports
const RATE_LIMIT_WINDOW = 60000; // per minute

// ─── Helpers ─────────────────────────────────────────────────────────

const { parseGitHubUrl, resolveBranch, validRepo, validBranch } = require('../lib/githubRepo');

function isBlockedFile(filename) {
    const ext = path.extname(filename).toLowerCase();
    return BLOCKED_EXTENSIONS.has(ext);
}

/**
 * Sanitize a file path — prevent path traversal.
 * Returns null if the path is dangerous.
 */
function sanitizePath(filePath) {
    // Normalize separators
    let normalized = filePath.replace(/\\/g, '/');

    // Reject absolute paths
    if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
        return null;
    }

    // Reject path traversal and sensitive/secret files
    const segments = normalized.split('/');
    if (segments.some(s => !s || s === '.' || s === '..' ||
        /^(?:\.git|node_modules|\.env(?:\..*)?|\.npmrc|\.netrc|\.ssh|\.aws|\.pypirc|credentials(?:\.json)?|id_rsa|id_ed25519|.*\.(?:pem|key|p12))$/i.test(s))) {
        return null;
    }

    return normalized;
}

/**
 * Detect MIME type from file extension.
 */
function getMimeType(filename) {
    const ext = path.extname(filename).toLowerCase();
    const mimeMap = {
        '.js': 'text/javascript', '.jsx': 'text/javascript',
        '.ts': 'application/typescript', '.tsx': 'application/typescript',
        '.json': 'application/json', '.html': 'text/html',
        '.css': 'text/css', '.scss': 'text/css',
        '.md': 'text/markdown', '.txt': 'text/plain',
        '.xml': 'application/xml', '.svg': 'image/svg+xml',
        '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
        '.gif': 'image/gif', '.webp': 'image/webp',
        '.pdf': 'application/pdf', '.zip': 'application/zip',
        '.yaml': 'text/yaml', '.yml': 'text/yaml',
        '.toml': 'text/plain', '.lock': 'text/plain',
        '.py': 'text/x-python', '.rb': 'text/x-ruby',
        '.go': 'text/x-go', '.rs': 'text/x-rust',
        '.java': 'text/x-java', '.c': 'text/x-c', '.cpp': 'text/x-c',
        '.h': 'text/x-c', '.sh': 'text/x-shellscript',
        '.env': 'text/plain', '.gitignore': 'text/plain',
    };
    return mimeMap[ext] || 'application/octet-stream';
}

/**
 * Fetch a URL and return a Buffer. Follows redirects.
 */
function fetchBuffer(url, redirects = 0) {
    return new Promise((resolve, reject) => {
        const proto = url.startsWith('https') ? https : http;
        const options = {
            headers: {
                'User-Agent': 'CodeDock-GitHub-Import/1.0',

            },
        };

        proto.get(url, options, (response) => {
            // Handle redirects (GitHub sends 302 for archive downloads)
            if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
                response.resume();
                try {
                    const target = new URL(response.headers.location, url);
                    if (redirects >= 4 || !['https://codeload.github.com', 'https://github.com'].includes(target.origin)) {
                        return reject(new Error('Invalid GitHub redirect'));
                    }
                    return fetchBuffer(target.href, redirects + 1).then(resolve, reject);
                } catch (error) { return reject(error); }
            }

            if (response.statusCode !== 200) {
                response.resume();
                return reject(new Error(`HTTP ${response.statusCode}`));
            }

            const chunks = [];
            let totalSize = 0;

            response.on('data', (chunk) => {
                totalSize += chunk.length;
                if (totalSize > MAX_REPO_SIZE_BYTES) {
                    response.destroy();
                    reject(new Error(`Repository archive exceeds ${MAX_REPO_SIZE_MB}MB limit`));
                    return;
                }
                chunks.push(chunk);
            });

            response.on('end', () => resolve(Buffer.concat(chunks)));
            response.on('error', reject);
        }).on('error', reject).setTimeout(60000, function () { this.destroy(new Error('GitHub request timed out')); });
    });
}

/**
 * Fetch JSON from a URL.
 */
function fetchJson(url, headers = {}) {
    return new Promise((resolve, reject) => {
        const proto = url.startsWith('https') ? https : http;
        const options = {
            headers: {
                'User-Agent': 'CodeDock-GitHub-Import/1.0',
                Accept: 'application/vnd.github.v3+json',
                ...headers,
            },
        };

        proto.get(url, options, (response) => {
            if (response.statusCode !== 200) {
                response.resume();
                return reject(new Error(`HTTP ${response.statusCode}`));
            }

            let data = '';
            response.on('data', (chunk) => { data += chunk; });
            response.on('end', () => {
                try { resolve(JSON.parse(data)); }
                catch (e) { reject(new Error('Invalid JSON response')); }
            });
            response.on('error', reject);
        }).on('error', reject).setTimeout(60000, function () { this.destroy(new Error('GitHub request timed out')); });
    });
}

/**
 * Rate limit check.
 */
function checkRateLimit(ip) {
    const now = Date.now();
    const entry = rateLimitMap.get(ip);

    if (!entry || now > entry.resetTime) {
        rateLimitMap.set(ip, { count: 1, resetTime: now + RATE_LIMIT_WINDOW });
        return true;
    }

    if (entry.count >= RATE_LIMIT_MAX) {
        return false;
    }

    entry.count++;
    return true;
}

// Clean up stale rate limit entries every 5 minutes
setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of rateLimitMap.entries()) {
        if (now > entry.resetTime) {
            rateLimitMap.delete(ip);
        }
    }
}, 5 * 60 * 1000).unref();

/**
 * Upload a buffer to Cloudinary and return { publicId, url, resourceType }.
 */
function uploadToCloudinary(buffer, filename) {
    return new Promise((resolve, reject) => {
        const sanitizedName = filename
            .replace(/\.[^/.]+$/, '')
            .replace(/[^a-zA-Z0-9_-]/g, '_')
            .substring(0, 100);

        const publicId = `${Date.now()}-${Math.round(Math.random() * 1E9)}-${sanitizedName}`;

        const uploadStream = cloudinary.uploader.upload_stream(
            {
                folder: 'kabada-uploads',
                resource_type: 'raw',
                public_id: publicId,
            },
            (error, result) => {
                if (error) return reject(error);
                resolve({
                    publicId: result.public_id,
                    url: result.secure_url,
                    resourceType: 'raw',
                });
            }
        );

        const readable = Readable.from(buffer);
        readable.pipe(uploadStream);
    });
}

// ─── ROUTE: POST /api/github/import ──────────────────────────────────
router.post('/import', async (req, res) => {
    try {
        const clientIp = req.ip || req.connection.remoteAddress || 'unknown';

        // Rate limit
        if (!checkRateLimit(clientIp)) {
            return res.status(429).json({
                error: 'Too many import requests. Please wait a minute and try again.',
            });
        }

        const { repoUrl, branch: requestedBranch } = req.body;

        if (!repoUrl) {
            return res.status(400).json({ error: 'Repository URL is required' });
        }

        // 1. Parse the URL
        const parsed = parseGitHubUrl(repoUrl);
        if (!parsed) {
            return res.status(400).json({
                error: 'Invalid GitHub URL. Use format: https://github.com/owner/repo',
            });
        }

        const { owner, repo } = parsed;
        // 2. Fetch repo metadata to validate existence and check size
        const githubHeaders = {};
        if (process.env.GITHUB_TOKEN) {
            githubHeaders.Authorization = `token ${process.env.GITHUB_TOKEN}`;
        }

        let repoMeta;
        try {
            repoMeta = await fetchJson(
                `https://api.github.com/repos/${owner}/${repo}`,
                githubHeaders
            );
        } catch (err) {
            if (err.message !== 'HTTP 404') return res.status(502).json({ error: 'GitHub metadata request failed. Try again later.' });
            return res.status(404).json({
                error: `Repository not found: ${owner}/${repo}. Make sure it's a public repository.`,
            });
        }

        if (repoMeta.private) return res.status(404).json({ error: 'Only public repositories can be imported.' });
        // GitHub reports size in KB
        const repoSizeBytes = (repoMeta.size || 0) * 1024;
        if (repoSizeBytes > MAX_REPO_SIZE_BYTES) {
            return res.status(413).json({
                error: `Repository is too large (${Math.round(repoSizeBytes / 1024 / 1024)}MB). Maximum allowed is ${MAX_REPO_SIZE_MB}MB.`,
            });
        }

        const branch = resolveBranch(parsed, repoMeta, requestedBranch);
        if (!branch) return res.status(400).json({ error: 'Missing or invalid Git branch' });
        const ref = branch.split('/').map(encodeURIComponent).join('/');
        let zipBuffer;
        try {
            zipBuffer = await fetchBuffer(`https://github.com/${owner}/${repo}/archive/refs/heads/${ref}.zip`);
        } catch (err) {
            if (err.message.includes('exceeds')) return res.status(413).json({ error: err.message });
            const missing = err.message === 'HTTP 404';
            return res.status(missing ? 404 : 502).json({
                error: missing ? `Branch "${branch}" not found.` : 'Could not download the GitHub archive. Try again.',
            });
        }

        // 4. Extract ZIP and process files
        let zip;
        try {
            zip = new AdmZip(zipBuffer);
        } catch (err) {
            return res.status(500).json({ error: 'Failed to process repository archive' });
        }

        const entries = zip.getEntries();
        const files = [];
        let totalSize = 0;
        let skippedCount = 0;

        // The ZIP from GitHub has a root folder: {repo}-{branch}/
        // We need to strip it to get clean relative paths
        const rootPrefix = entries.length > 0 ? entries[0].entryName.split('/')[0] + '/' : '';

        for (const entry of entries) {
            // Skip directories
            if (entry.isDirectory) continue;

            // Get relative path (strip the root folder)
            let relativePath = entry.entryName;
            if (rootPrefix && relativePath.startsWith(rootPrefix)) {
                relativePath = relativePath.substring(rootPrefix.length);
            }

            // Skip empty paths
            if (!relativePath) continue;

            // Sanitize path
            const safePath = sanitizePath(relativePath);
            if (!safePath) {
                skippedCount++;
                continue;
            }

            // Check blocked extensions
            if (isBlockedFile(safePath)) {
                skippedCount++;
                continue;
            }

            // Check individual file size
            if (entry.header.size > MAX_SINGLE_FILE_BYTES) {
                skippedCount++;
                continue;
            }

            // File count limit
            if (files.length >= MAX_FILE_COUNT) {
                skippedCount++;
                continue;
            }

            if (totalSize + entry.header.size > MAX_REPO_SIZE_BYTES) {
                return res.status(413).json({ error: 'Extracted repository exceeds the size limit' });
            }
            const buffer = entry.getData();

            // Skip empty files (Cloudinary rejects 0-byte uploads)
            if (buffer.length === 0) {
                skippedCount++;
                continue;
            }

            totalSize += buffer.length;

            files.push({
                relativePath: safePath,
                filename: path.basename(safePath),
                buffer,
                size: buffer.length,
                mimetype: getMimeType(safePath),
            });
        }

        if (files.length === 0) {
            return res.status(400).json({ error: 'No valid files found in the repository' });
        }

        console.log(`📂 Extracted ${files.length} files (${skippedCount} skipped), total ${Math.round(totalSize / 1024)}KB`);

        // 5. Create a Code Dock container
        const containerName = `gh-${owner}-${repo}`.substring(0, 50);
        const autoPassword = crypto.randomBytes(6).toString('hex'); // 12-char random password

        // Check if container name already exists, append random suffix if needed
        let finalName = containerName;
        const existing = await Container.findOne({
            workspaceOwner: req.login.account,
            name: { $regex: new RegExp(`^${containerName}$`, 'i') },
        });
        if (existing) {
            finalName = `${containerName}-${crypto.randomBytes(3).toString('hex')}`;
        }

        const container = new Container({
            workspaceOwner: req.login.account,
            name: finalName,
            passwordHash: autoPassword,
            readOnly: false,
            maxViews: 0,
            isTemporary: true, // GitHub imports are temporary until user saves with password
            githubInfo: {
                owner,
                repo,
                branch,
                description: repoMeta.description || '',
                stars: repoMeta.stargazers_count || 0,
                language: repoMeta.language || ''
            }
        });

        // 6. Upload files to Cloudinary and populate container.files
        const uploadFile = async (file) => {
            try {
                const result = await uploadToCloudinary(file.buffer, file.filename);
                return {
                    blobSha: crypto.createHash('sha1').update('blob ' + file.size + '\0').update(file.buffer).digest('hex'),
                    filename: result.publicId,
                    originalName: file.filename,
                    mimetype: file.mimetype,
                    size: file.size,
                    path: result.url,
                    publicId: result.publicId,
                    resourceType: result.resourceType,
                    relativePath: file.relativePath,
                };
            } catch (err) {
                console.error(`Failed to upload ${file.filename}:`, err.message);
                return null;
            }
        };

        const uploadedFiles = [];
        const batchSize = 10;
        for (let i = 0; i < files.length; i += batchSize) {
            const results = await Promise.all(files.slice(i, i + batchSize).map(uploadFile));
            uploadedFiles.push(...results.filter(Boolean));
        }
        skippedCount += files.length - uploadedFiles.length;
        totalSize = uploadedFiles.reduce((size, file) => size + file.size, 0);

        if (uploadedFiles.length === 0) {
            return res.status(500).json({ error: 'Failed to upload repository files' });
        }

        container.files = uploadedFiles;
        await container.save();

        console.log(`✅ GitHub import complete: ${finalName} (${uploadedFiles.length} files)`);

        // 7. Return response
        res.status(201).json({
            containerId: container._id,
            containerName: finalName,
            password: autoPassword,
            isTemporary: true,
            sandboxUrl: `#/sandbox/${container._id}`,
            fileCount: uploadedFiles.length,
            skippedCount,
            totalSize,
            repoInfo: {
                owner,
                repo,
                branch,
                description: repoMeta.description || '',
                stars: repoMeta.stargazers_count || 0,
                language: repoMeta.language || '',
            },
        });
    } catch (error) {
        console.error('GitHub import error:', error);
        res.status(500).json({ error: 'Failed to import repository. Please try again.' });
    }
});

// ─── ROUTE: GET /api/github/info ─────────────────────────────────────
// Quick repo info lookup (for preview before import)
router.get('/info', async (req, res) => {
    try {
        const clientIp = req.ip || req.connection.remoteAddress || 'unknown';
        if (!checkRateLimit(clientIp)) {
            return res.status(429).json({
                error: 'Too many requests. Please wait a minute and try again.',
            });
        }

        const { url: repoUrl } = req.query;

        if (!repoUrl) {
            return res.status(400).json({ error: 'URL parameter is required' });
        }

        const parsed = parseGitHubUrl(repoUrl);
        if (!parsed) {
            return res.status(400).json({ error: 'Invalid GitHub URL' });
        }

        const githubHeaders = {};
        if (process.env.GITHUB_TOKEN) {
            githubHeaders.Authorization = `token ${process.env.GITHUB_TOKEN}`;
        }

        const repoMeta = await fetchJson(
            `https://api.github.com/repos/${parsed.owner}/${parsed.repo}`,
            githubHeaders
        );

        if (repoMeta.private) {
            return res.status(404).json({ error: 'Only public repositories can be accessed.' });
        }

        res.json({
            owner: parsed.owner,
            repo: parsed.repo,
            branch: resolveBranch(parsed, repoMeta),
            description: repoMeta.description || '',
            stars: repoMeta.stargazers_count || 0,
            forks: repoMeta.forks_count || 0,
            language: repoMeta.language || '',
            size: repoMeta.size || 0, // KB
            sizeHuman: `${Math.round((repoMeta.size || 0) / 1024)}MB`,
            isTooBig: (repoMeta.size || 0) * 1024 > MAX_REPO_SIZE_BYTES,
            defaultBranch: repoMeta.default_branch || 'main',
        });
    } catch (error) {
        console.error('GitHub info error:', error);
        res.status(500).json({ error: 'Failed to fetch repository info' });
    }
});

// ─── ROUTE: POST /api/github/commit ──────────────────────────────────
// Commit (create or update) a single file to a GitHub repo.
router.post('/commit', async (req, res) => {
    try {
        const { owner, repo, branch, filePath, content, commitMessage, token } = req.body;

        // Validate required fields
        if (!owner || !repo || !branch || !filePath || content === undefined || !commitMessage || !token) {
            return res.status(400).json({
                error: 'Missing required fields: owner, repo, branch, filePath, content, commitMessage, token',
            });
        }

        // Validate owner/repo format
        if (!validRepo(owner, repo) || !validBranch(branch) || typeof filePath !== 'string' || typeof content !== 'string') {
            return res.status(400).json({ error: 'Invalid owner or repo name' });
        }

        // Sanitize file path
        const safePath = sanitizePath(filePath);
        if (!safePath) {
            return res.status(400).json({ error: 'Invalid file path' });
        }

        const githubHeaders = {
            Authorization: `token ${token}`,
            Accept: 'application/vnd.github.v3+json',
            'User-Agent': 'CodeDock-GitHub-IDE/1.0',
        };

        // 1. Get current file SHA (needed for updates, not for new files)
        let currentSha = null;
        try {
            const fileInfo = await fetchJson(
                `https://api.github.com/repos/${owner}/${repo}/contents/${safePath.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(branch)}`,
                githubHeaders
            );
            if (Array.isArray(fileInfo)) {
                return res.status(400).json({ error: 'Target path is a directory, not a file.' });
            }
            currentSha = fileInfo.sha;
        } catch (err) {
            if (err.message !== 'HTTP 404') throw err;
            console.log(`File ${safePath} not found in ${owner}/${repo}, will create new file`);
        }

        // A null SHA identifies a draft created in the IDE. Existing imports
        // carry the Git blob identifier for the exact bytes the editor read.
        const { expectedSha } = req.body;
        if (expectedSha !== undefined && expectedSha !== currentSha) {
            return res.status(409).json({ error: 'The file changed on GitHub. Your draft is intact. Re-import and merge the latest version before pushing.' });
        }
        // 2. Encode content to base64
        const contentBase64 = Buffer.from(content, 'utf-8').toString('base64');

        // 3. Create or update the file via GitHub API
        const putBody = {
            message: commitMessage,
            content: contentBase64,
            branch: branch,
        };
        if (currentSha) {
            putBody.sha = currentSha;
        }

        const putUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${safePath.split("/").map(encodeURIComponent).join("/")}`;

        // Use https to make a PUT request
        const result = await new Promise((resolve, reject) => {
            const bodyStr = JSON.stringify(putBody);
            const urlObj = new URL(putUrl);

            const options = {
                hostname: urlObj.hostname,
                path: urlObj.pathname + urlObj.search,
                method: 'PUT',
                headers: {
                    ...githubHeaders,
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(bodyStr),
                },
            };

            const request = https.request(options, (response) => {
                let data = '';
                response.on('data', (chunk) => { data += chunk; });
                response.on('end', () => {
                    try {
                        const parsed = JSON.parse(data);
                        if (response.statusCode >= 200 && response.statusCode < 300) {
                            resolve(parsed);
                        } else {
                            reject(new Error(parsed.message || `GitHub API error: ${response.statusCode}`));
                        }
                    } catch (e) {
                        reject(new Error(`Failed to parse GitHub response (${response.statusCode})`));
                    }
                });
                response.on('error', reject);
            });

            request.on('error', reject);
            request.setTimeout(60000, () => request.destroy(new Error('GitHub commit timed out')));
            request.write(bodyStr);
            request.end();
        });

        console.log(`✅ GitHub commit: ${safePath} → ${owner}/${repo}@${branch}`);

        res.json({
            success: true,
            commitSha: result.commit?.sha || '',
            commitUrl: result.commit?.html_url || `https://github.com/${owner}/${repo}/commit/${result.commit?.sha || ''}`,
            content: {
                sha: result.content?.sha || '',
                path: result.content?.path || safePath,
            },
        });
    } catch (error) {
        console.error('GitHub commit error:', error);

        // Provide user-friendly error messages
        const msg = error.message || 'Failed to commit to GitHub';
        let statusCode = 500;
        if (msg.includes('Bad credentials') || msg.includes('401')) {
            statusCode = 401;
        } else if (msg.includes('Not Found') || msg.includes('404')) {
            statusCode = 404;
        } else if (msg.includes('409') || msg.includes('conflict')) {
            statusCode = 409;
        } else if (msg.includes('403') || msg.includes('forbidden')) {
            statusCode = 403;
        }

        res.status(statusCode).json({
            error: msg,
            details: statusCode === 401
                ? 'Invalid GitHub token. Make sure your Personal Access Token has the "repo" scope.'
                : statusCode === 403
                    ? 'Permission denied. Your token may not have write access to this repository.'
                    : statusCode === 404
                        ? 'Repository or branch not found.'
                        : 'Failed to commit changes. Please try again.',
        });
    }
});

function githubRequest(method, urlStr, bodyObj, headers) {
    return new Promise((resolve, reject) => {
        const urlObj = new URL(urlStr);
        const bodyStr = bodyObj !== undefined ? JSON.stringify(bodyObj) : null;
        const reqHeaders = {
            ...headers,
            ...(bodyStr !== null ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(bodyStr),
            } : {}),
        };
        const request = https.request({
            hostname: urlObj.hostname,
            path: urlObj.pathname + urlObj.search,
            method,
            headers: reqHeaders,
        }, (response) => {
            let data = '';
            response.on('data', (chunk) => { data += chunk; });
            response.on('end', () => {
                try {
                    const parsed = data ? JSON.parse(data) : {};
                    if (response.statusCode >= 200 && response.statusCode < 300) {
                        resolve(parsed);
                    } else {
                        const err = new Error(parsed.message || `GitHub API error: ${response.statusCode}`);
                        err.statusCode = response.statusCode;
                        reject(err);
                    }
                } catch {
                    const err = new Error(`Failed to parse GitHub response (${response.statusCode})`);
                    err.statusCode = response.statusCode;
                    reject(err);
                }
            });
            response.on('error', reject);
        });
        request.on('error', reject);
        request.setTimeout(60000, () => request.destroy(new Error('GitHub request timed out')));
        if (bodyStr !== null) request.write(bodyStr);
        request.end();
    });
}

// ─── ROUTE: POST /api/github/commit-batch ────────────────────────────
// Atomically commit multiple created/updated files in a single Git commit.
router.post('/commit-batch', async (req, res) => {
    try {
        const { owner, repo, branch, files, commitMessage, token } = req.body;
        if (!owner || !repo || !branch || !Array.isArray(files) || !files.length || !commitMessage || !token) {
            return res.status(400).json({
                error: 'Missing required fields: owner, repo, branch, files, commitMessage, token',
            });
        }
        if (!validRepo(owner, repo) || !validBranch(branch) || typeof commitMessage !== 'string' || !commitMessage.trim() || typeof token !== 'string') {
            return res.status(400).json({ error: 'Invalid repository, branch, message, or token' });
        }
        if (files.length > 50) {
            return res.status(400).json({ error: 'Maximum 50 files per batch commit' });
        }

        const seen = new Set();
        const normalized = [];
        for (const item of files) {
            if (!item || typeof item.path !== 'string' || typeof item.content !== 'string') {
                return res.status(400).json({ error: 'Each file must include string path and content' });
            }
            const safe = sanitizePath(item.path);
            if (!safe) {
                return res.status(400).json({ error: `Invalid or restricted file path: ${item.path}` });
            }
            if (seen.has(safe)) {
                return res.status(400).json({ error: `Duplicate file path in batch: ${safe}` });
            }
            seen.add(safe);
            normalized.push({ path: safe, content: item.content, expectedSha: item.expectedSha });
        }

        const githubHeaders = {
            Authorization: `token ${token}`,
            Accept: 'application/vnd.github.v3+json',
            'User-Agent': 'CodeDock-GitHub-IDE/1.0',
        };
        const encodedBranch = branch.split('/').map(encodeURIComponent).join('/');
        const apiBase = `https://api.github.com/repos/${owner}/${repo}`;

        // 1. Get current branch HEAD commit & base tree
        const refData = await githubRequest('GET', `${apiBase}/git/ref/heads/${encodedBranch}`, undefined, githubHeaders);
        const baseCommitSha = refData.object?.sha;
        if (!baseCommitSha) throw new Error('Could not resolve branch HEAD commit');

        const baseCommit = await githubRequest('GET', `${apiBase}/git/commits/${baseCommitSha}`, undefined, githubHeaders);
        const baseTreeSha = baseCommit.tree?.sha;
        if (!baseTreeSha) throw new Error('Could not resolve base tree');

        // 2. Conflict-check files carrying expectedSha before creating any objects
        for (const file of normalized) {
            if (file.expectedSha === undefined) continue;
            let currentSha = null;
            try {
                const encodedPath = file.path.split('/').map(encodeURIComponent).join('/');
                const info = await fetchJson(
                    `${apiBase}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`,
                    githubHeaders
                );
                if (Array.isArray(info)) {
                    return res.status(400).json({ error: `Target path is a directory: ${file.path}` });
                }
                currentSha = info.sha;
            } catch (err) {
                if (err.message !== 'HTTP 404') throw err;
            }
            if (currentSha !== file.expectedSha) {
                return res.status(409).json({
                    error: `Conflict: "${file.path}" changed on GitHub. Your drafts are intact. Re-import and merge before pushing.`,
                });
            }
        }

        // 3. Create blobs in small batches
        const createdFiles = [];
        for (let i = 0; i < normalized.length; i += 5) {
            const batch = normalized.slice(i, i + 5);
            const results = await Promise.all(batch.map(async (file) => {
                const blob = await githubRequest(
                    'POST',
                    `${apiBase}/git/blobs`,
                    { content: file.content, encoding: 'utf-8' },
                    githubHeaders
                );
                return { path: file.path, sha: blob.sha };
            }));
            createdFiles.push(...results);
        }

        // 4. Create new tree & commit
        const tree = createdFiles.map(f => ({
            path: f.path,
            mode: '100644',
            type: 'blob',
            sha: f.sha,
        }));
        const newTree = await githubRequest(
            'POST',
            `${apiBase}/git/trees`,
            { base_tree: baseTreeSha, tree },
            githubHeaders
        );
        const newCommit = await githubRequest(
            'POST',
            `${apiBase}/git/commits`,
            { message: commitMessage.trim(), tree: newTree.sha, parents: [baseCommitSha] },
            githubHeaders
        );

        // 5. Fast-forward branch ref atomically
        await githubRequest(
            'PATCH',
            `${apiBase}/git/refs/heads/${encodedBranch}`,
            { sha: newCommit.sha, force: false },
            githubHeaders
        );

        console.log(`✅ GitHub batch commit: ${createdFiles.length} file(s) → ${owner}/${repo}@${branch}`);
        res.json({
            success: true,
            commitSha: newCommit.sha || '',
            commitUrl: newCommit.html_url || `https://github.com/${owner}/${repo}/commit/${newCommit.sha || ''}`,
            files: createdFiles,
        });
    } catch (error) {
        console.error('GitHub batch commit error:', error);
        const msg = error.message || 'Failed to commit batch to GitHub';
        const rawStatus = error.statusCode;
        let statusCode = 500;
        if (rawStatus === 401 || msg.includes('Bad credentials') || msg.includes('401')) statusCode = 401;
        else if (rawStatus === 403 || msg.includes('403') || msg.includes('forbidden')) statusCode = 403;
        else if (rawStatus === 404 || msg.includes('Not Found') || msg.includes('404')) statusCode = 404;
        else if (rawStatus === 409 || rawStatus === 422 || msg.includes('409') || msg.includes('fast forward')) statusCode = 409;
        res.status(statusCode).json({ error: msg });
    }
});

module.exports = router;

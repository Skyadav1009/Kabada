function validBranch(value) {
    return typeof value === 'string' && value.length > 0 && value.length <= 255 &&
        !value.startsWith('-') && !value.endsWith('.') && !value.includes('..') &&
        !value.includes('@{') && !/[\x00-\x20\x7f~^:?*\[\\]/.test(value) &&
        value.split('/').every(part => part && !part.startsWith('.') && !part.endsWith('.lock'));
}

function validRepo(owner, repo) {
    return [owner, repo].every(value => typeof value === 'string' && /^[\w.-]{1,100}$/.test(value) && !/^\.+$/.test(value));
}

function parseGitHubUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return null;
    const match = rawUrl.trim().match(/^(?:https?:\/\/)?github\.com\/([^/]+)\/([^/?#]+?)(?:\/tree\/([^?#]+?))?\/?(?:[?#].*)?$/i);
    if (!match) return null;
    const owner = match[1];
    const repo = match[2].replace(/\.git$/i, '');
    if (!validRepo(owner, repo)) return null;
    try {
        const branch = match[3] ? decodeURIComponent(match[3]) : undefined;
        if (branch !== undefined && !validBranch(branch)) return null;
        return { owner, repo, branch };
    } catch {
        return null;
    }
}

function resolveBranch(parsed, metadata, requested) {
    const branch = requested ?? parsed.branch ?? metadata.default_branch;
    return validBranch(branch) ? branch : null;
}

module.exports = { validRepo, validBranch, parseGitHubUrl, resolveBranch };

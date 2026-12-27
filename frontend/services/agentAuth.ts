function base64url(bytes: Uint8Array) {
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// The IDE uses COOP same-origin, so a cross-origin login cannot rely on window.opener.
export async function connectAccount(provider: 'openrouter' | 'puter', signal: AbortSignal) {
    const state = crypto.randomUUID();
    const callback = new URL('/agent-auth.html', location.origin);
    callback.searchParams.set('state', state);
    const channel = new BroadcastChannel('kabada-' + state);
    const popup = window.open('about:blank', '_blank', 'width=580,height=720');
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    try {
        if (!popup) throw new Error('Allow sign-in popups and retry.');
        popup.opener = null;
        if (provider === 'puter') {
            callback.searchParams.set('provider', provider);
            popup.location.replace(callback.href);
        } else {
            const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
            const params = new URLSearchParams({
                callback_url: callback.href, code_challenge: base64url(new Uint8Array(digest)), code_challenge_method: 'S256',
            });
            popup.location.replace('https://openrouter.ai/auth?' + params);
        }
        const data = await new Promise<{ code?: string; token?: string }>((resolve, reject) => {
            signal.throwIfAborted();
            const closedCheck = window.setInterval(() => {
                if (popup.closed) {
                    window.clearInterval(closedCheck);
                    reject(new Error('Sign-in popup was closed.'));
                }
            }, 500);
            const onAbort = () => {
                window.clearInterval(closedCheck);
                reject(new Error('Sign-in timed out.'));
            };
            signal.addEventListener('abort', onAbort, { once: true });
            channel.onmessage = e => {
                window.clearInterval(closedCheck);
                signal.removeEventListener('abort', onAbort);
                resolve(e.data);
            };
        });
        signal.throwIfAborted();
        if (provider === 'puter' && data.token) {
            const { puter } = await import('@heyputer/puter.js');
            signal.throwIfAborted();
            puter.setAuthToken(data.token);
            return '';
        }
        if (provider === 'openrouter' && data.code) {
            const response = await fetch('https://openrouter.ai/api/v1/auth/keys', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, signal, redirect: 'error',
                body: JSON.stringify({ code: data.code, code_verifier: verifier, code_challenge_method: 'S256' }),
            });
            if (response.ok) {
                const { key } = await response.json();
                if (typeof key === 'string' && key) return key;
            }
        }
        throw new Error('Sign-in failed. Retry or use a personal key.');
    } finally {
        channel.close();
        try { if (popup && !popup.closed) popup.close(); } catch { /* cross-origin close */ }
    }
}

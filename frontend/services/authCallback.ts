const params = new URLSearchParams(location.search);
const nonce = params.get('state');
history.replaceState(null, '', location.pathname);
const status = document.querySelector('p')!;
const button = document.querySelector('button')!;

function finish(result: { code?: string | null; token?: string | null }) {
    const channel = new BroadcastChannel('kabada-' + nonce);
    channel.postMessage(result);
    channel.close();
    status.textContent = 'Return to the IDE to check your connection.';
    window.close();
}

if (!nonce || !/^[a-f0-9-]{36}$/.test(nonce)) {
    status.textContent = 'Start sign-in from the Code Dock Agent panel.';
} else if (params.get('provider') === 'puter') {
    import('@heyputer/puter.js').then(({ puter }) => {
        status.textContent = 'Your Puter account covers model usage. Allow popups to continue.';
        button.hidden = false;
        button.onclick = async () => {
            try {
                if (!puter.auth.isSignedIn()) await puter.auth.signIn();
                finish({ token: puter.authToken });
            } catch {
                status.textContent = 'Sign-in failed. Allow popups and try again.';
            }
        };
    }).catch(() => { status.textContent = "Could not load Puter."; });
} else {
    finish({ code: params.get('code') });
}

export {};

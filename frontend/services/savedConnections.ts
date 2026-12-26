import { newConnection, providers, type Connection } from './agentCatalog';

type Saved = {
    id: string;
    updated: number;
    key: CryptoKey;
    iv: Uint8Array<ArrayBuffer>;
    ciphertext: ArrayBuffer;
};

const storeName = 'providers';

async function transaction<T>(mode: IDBTransactionMode, request: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('kabada-agent', 1);
        open.onupgradeneeded = () => open.result.createObjectStore(storeName, { keyPath: 'id' })
            .createIndex('updated', 'updated');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => resolve(open.result);
    });
    try {
        return await new Promise<T>((resolve, reject) => {
            const tx = db.transaction(storeName, mode);
            const operation = request(tx.objectStore(storeName));
            tx.oncomplete = () => resolve(operation.result);
            tx.onabort = () => reject(tx.error);
        });
    } finally {
        db.close();
    }
}

const encode = (text: string) => new TextEncoder().encode(text);

// Auto-unlock is for a trusted browser profile. Same-origin scripts can still use the key.
export async function rememberConnection(c: Connection) {
    if (providers[c.id].mode !== 'key' && c.id !== 'puter') throw new Error('Unsupported provider');
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    // Puter maintains its own session. Never persist billing consent or pairing codes.
    const contents = JSON.stringify({ model: c.model, key: c.id === 'puter' ? '' : c.key, accountId: c.accountId });
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encode(c.id) }, key, encode(contents));
    const record: Saved = { id: c.id, updated: Date.now(), key, iv, ciphertext };
    await transaction('readwrite', store => store.put(record));
}

export async function restoreConnection(id?: string): Promise<Connection | undefined> {
    const saved: Saved | undefined = id
        ? await transaction('readonly', store => store.get(id))
        : (await transaction('readonly', store => store.index('updated').openCursor(null, 'prev')))?.value;
    if (!saved || !Object.hasOwn(providers, saved.id) || (id && saved.id !== id)) return;
    const provider = providers[saved.id];
    if (provider.mode !== 'key' && saved.id !== 'puter') return;
    const data = await crypto.subtle.decrypt({
        name: 'AES-GCM', iv: saved.iv, additionalData: encode(saved.id),
    }, saved.key, saved.ciphertext);
    const { model, key, accountId } = JSON.parse(new TextDecoder().decode(data));
    const c = newConnection(saved.id);
    if (provider.custom || provider.models.includes(model)) c.model = model;
    if (saved.id === 'puter') {
        c.puterConnected = (await import('@heyputer/puter.js')).puter.auth.isSignedIn();
    } else {
        c.key = key;
        c.accountId = accountId;
    }
    return { ...c, remembered: true };
}

export async function forgetConnection(id: string) {
    await transaction('readwrite', store => store.delete(id));
}

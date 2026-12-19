// Only pending changes live on this device. IndexedDB structured cloning keeps
// photo buffers out of URLs, localStorage and JSON. Never store credentials here.
export function draftScope(userId, propertyId, inspectionId) {
    return [userId, propertyId, inspectionId].map(Number).join(':');
}

let database;
function openDatabase() {
    if (!database) {
        database = new Promise((resolve, reject) => {
            const request = indexedDB.open('1300io-inspections', 1);
            request.onupgradeneeded = () => {
                const store = request.result.createObjectStore('outbox', { keyPath: 'key' });
                store.createIndex('byDraft', 'scope');
            };
            request.onsuccess = () => {
                request.result.onversionchange = () => {
                    request.result.close();
                    database = null;
                };
                resolve(request.result);
            };
            request.onerror = () => reject(request.error);
        }).catch(error => {
            database = null;
            throw error;
        });
    }
    return database;
}

async function transaction(mode, handle) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('outbox', mode);
        const request = handle(tx.objectStore('outbox'));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
    });
}

export const outbox = {
    read: scope => transaction('readonly', store => store.index('byDraft').getAll(scope)),
    put: row => transaction('readwrite', store => store.put(row)),
    remove: row => transaction('readwrite', store => {
        const request = store.get(row.key);
        request.onsuccess = () => {
            // A second tab may already have written a newer change.
            if (request.result?.revision === row.revision) store.delete(row.key);
        };
        return request;
    }),
    discard: scope => transaction('readwrite', store => {
        const request = store.index('byDraft').getAllKeys(scope);
        request.onsuccess = () => request.result.forEach(key => store.delete(key));
        return request;
    }),
};

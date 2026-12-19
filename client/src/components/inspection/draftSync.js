import { outbox } from './outbox';

// One writer per draft, one pending change per question. Editing during a slow
// upload leaves the newer change queued. Replays always target the original draft.
export function createDraftSync({ scope, inspectionId, answers, restored, authFetch, storage = outbox }) {
    const pending = new Map(restored.map(row => [row.itemId, row]));
    const unsafe = new Set();
    const failedWrites = new Set();
    const stored = new Map(pending);
    const uploaded = new WeakMap();
    let snapshot = {
        answers: { ...answers, ...Object.fromEntries(restored.map(row => [row.itemId, row.answer])) },
        pending: pending.size, unsafe: false, error: '', syncing: false,
    };
    let active = false;
    let timer;
    const listeners = new Set();
    let sending = false;
    let error = '';
    let failedItem = null;
    let writes = Promise.resolve();

    function publish(changes = {}) {
        snapshot = {
            ...snapshot, ...changes, error, failedItem, syncing: sending,
            unsafe: !!unsafe.size, localFailure: !!failedWrites.size, pending: pending.size,
        };
        listeners.forEach(fn => fn());
    }

    function schedule(delay) {
        clearTimeout(timer);
        if (active && navigator.onLine && pending.size) timer = setTimeout(sync, delay);
    }

    function edit(itemId, answer) {
        const row = {
            key: scope + ':' + itemId, scope, itemId, answer,
            revision: crypto.getRandomValues(new Uint32Array(4)).join('-'),
        };
        pending.set(itemId, row);
        unsafe.add(itemId);
        if (failedItem === itemId) error = '';
        publish({ answers: { ...snapshot.answers, [itemId]: answer } });
        writes = writes.then(async () => {
            if (pending.get(itemId) !== row) return;
            try {
                await storage.put(row);
                stored.set(itemId, row);
                if (pending.get(itemId) === row) {
                    unsafe.delete(itemId);
                    failedWrites.delete(itemId);
                    publish();
                }
            } catch {
                // Memory fallback. Keep warning and prevent a silent exit until
                // the server has acknowledged the change.
                if (pending.get(itemId) === row) failedWrites.add(itemId);
                publish();
            }
        });
        schedule(400);
    }

    async function send(url, options) {
        const response = await authFetch(url, { ...options, method: 'POST', signal: AbortSignal.timeout(30000) });
        if (!response.ok) {
            throw Object.assign(new Error('Save failed'), { status: response.status });
        }
        return response;
    }

    async function prepare(row) {
        const findings = [];
        for (const { photo, ...finding } of row.answer.findings) {
            if (!active || pending.get(row.itemId) !== row) return null;
            if (photo) {
                if (!uploaded.has(photo)) {
                    const body = new FormData();
                    body.append('photo', new Blob([photo], { type: 'image/jpeg' }), 'aufnahme.jpg');
                    const file = await (await send('/api/upload', { body })).json();
                    if (!file.url) throw new Error('Missing photo URL');
                    uploaded.set(photo, file.url);
                }
                finding.photoUrl = uploaded.get(photo);
            }
            findings.push(finding);
        }
        return { ...row.answer, findings };
    }

    async function sync() {
        if (sending || !active || !navigator.onLine || !pending.size) return;
        sending = true;
        error = '';
        failedItem = null;
        publish();
        let retry = false;
        try {
            for (const row of [...pending.values()]) {
                await writes;
                if (!active || !navigator.onLine) break;
                if (pending.get(row.itemId) !== row) continue;
                try {
                    const answer = await prepare(row);
                    if (!answer || !active || pending.get(row.itemId) !== row) continue;
                    await send('/api/inspections/' + inspectionId + '/results', {
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ checklistItemId: row.itemId, ...answer }),
                    });
                    if (pending.get(row.itemId) !== row) continue;
                    const saved = stored.get(row.itemId);
                    if (saved) await storage.remove(saved);
                    if (pending.get(row.itemId) !== row) continue;
                    unsafe.delete(row.itemId);
                    failedWrites.delete(row.itemId);
                    stored.delete(row.itemId);
                    pending.delete(row.itemId);
                    publish({ answers: { ...snapshot.answers, [row.itemId]: answer } });
                } catch (reason) {
                    if (pending.get(row.itemId) !== row) continue;
                    failedItem = row.itemId;
                    retry = !reason.status || reason.status >= 500 || reason.status === 429;
                    error = reason.status === 429
                        ? 'Zu viele Anfragen. Wir versuchen es später erneut.'
                        : retry
                            ? 'Server nicht erreichbar. Die Übertragung wird erneut versucht.'
                            : 'Übertragung fehlgeschlagen. Bitte den Prüfpunkt und das Foto kontrollieren.';
                    if (retry) break;
                }
            }
        } finally {
            sending = false;
            publish();
            if (!error || retry) schedule(retry ? 15000 : 400);
        }
    }

    return {
        edit, sync,
        snapshot: () => snapshot,
        subscribe(fn) {
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
        start() {
            active = true;
            schedule(0);
            window.addEventListener('online', sync);
            return () => {
                active = false;
                clearTimeout(timer);
                window.removeEventListener('online', sync);
            };
        },
    };
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isAnswered, newFinding, restoreAnswers, selectStatus } from '../components/inspection/answers';
import { draftScope } from '../components/inspection/outbox';
import { createDraftSync } from '../components/inspection/draftSync';

const ok = { status: 'OK', resolvedDefectIds: [], findings: [] };
const defect = { status: 'DEFECT', resolvedDefectIds: [], findings: [{ ...newFinding(), location: 'Stiege A' }] };

describe('Inspection answers', () => {
    it('never assumes that an earlier defect was resolved just because OK was selected', () => {
        const previous = [{ id: 2 }];
        const continuing = selectStatus(null, 'DEFECT', previous);
        expect(continuing.findings).toEqual([]);
        expect(isAnswered(continuing, previous)).toBe(true);
        expect(selectStatus(continuing, 'OK', previous).resolvedDefectIds).toEqual([]);
        const resolved = { ...continuing, resolvedDefectIds: [2] };
        expect(isAnswered(resolved, previous)).toBe(false);
        expect(selectStatus(resolved, 'OK', previous).resolvedDefectIds).toEqual([2]);
        expect(selectStatus(resolved, 'NOT_APPLICABLE', previous).resolvedDefectIds).toEqual([]);
    });

    it('requires each new finding to have a location, comment or photo before completion', () => {
        expect(isAnswered(undefined)).toBe(false);
        expect(isAnswered(ok)).toBe(true);
        expect(isAnswered(defect)).toBe(true);
        expect(isAnswered({ ...defect, findings: [...defect.findings, newFinding()] })).toBe(false);
        expect(isAnswered({ ...defect, findings: [{ comment: '  ' }] })).toBe(false);
        expect(isAnswered({ ...defect, findings: [{ photoUrl: '/uploads/fixture.jpg' }] })).toBe(true);
    });

    it('restores legacy, multiple, and continuing defects without inventing a new one', () => {
        const answers = restoreAnswers([
            { checklist_item_id: 1, status: 'DEFECT', comment: 'Licht', photo_url: '/uploads/light.jpg' },
            { checklist_item_id: 2, status: 'DEFECT', findings: [{ location: 'A' }, { location: 'B' }], resolvedDefectIds: [4] },
            { checklist_item_id: 3, status: 'DEFECT', findings: [] },
        ]);
        expect(answers[1].findings[0]).toMatchObject({ comment: 'Licht', photoUrl: '/uploads/light.jpg' });
        expect(answers[2].findings).toEqual([{ location: 'A' }, { location: 'B' }]);
        expect(answers[2].resolvedDefectIds).toEqual([4]);
        expect(answers[3].findings).toHaveLength(0);
    });
});

describe('Draft synchronization', () => {
    const scope = draftScope(1, 21, 33);
    const authFetch = vi.fn();
    let rows;
    let stop;
    let connectivity;
    let storage;

    function start() {
        const sync = createDraftSync({
            scope, inspectionId: 33, answers: {}, restored: [...rows.values()],
            authFetch, storage,
        });
        stop = sync.start();
        return sync;
    }
    beforeEach(() => {
        vi.useFakeTimers();
        connectivity = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
        authFetch.mockReset().mockResolvedValue({ ok: true });
        rows = new Map();
        storage = {
            put: vi.fn(async row => rows.set(row.key, row)),
            remove: vi.fn(async row => rows.delete(row.key)),
        };
    });
    afterEach(() => {
        stop?.();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('separates users, properties and inspections even when numeric strings are passed', () => {
        expect(draftScope(1, '21', 33)).toBe(scope);
        expect(draftScope(2, 21, 33)).not.toBe(scope);
        expect(draftScope(1, 22, 33)).not.toBe(scope);
        expect(draftScope(1, 21, 34)).not.toBe(scope);
    });

    it('queues an offline photo and restores it into its original inspection on reconnect', async () => {
        connectivity.mockReturnValue(false);
        const first = start();
        const photo = new Uint8Array([1, 2, 3]).buffer;
        first.edit(12, { ...defect, findings: [{ location: 'B', photo }] });
        await vi.advanceTimersByTimeAsync(500);
        expect(authFetch).not.toHaveBeenCalled();
        expect(first.snapshot()).toMatchObject({ pending: 1, unsafe: false });
        stop();
        const second = start();
        expect(second.snapshot().answers[12].findings[0].photo).toEqual(photo);
        authFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ url: '/uploads/photo.jpg' }) });
        connectivity.mockReturnValue(true);
        window.dispatchEvent(new Event('online'));
        await vi.advanceTimersByTimeAsync(500);
        expect(authFetch).toHaveBeenCalledTimes(2);
        expect(authFetch.mock.calls[0][0]).toBe('/api/upload');
        expect(authFetch.mock.calls[0][1].body.get('photo').type).toBe('image/jpeg');
        expect(authFetch.mock.calls[1][0]).toBe('/api/inspections/33/results');
        expect(JSON.parse(authFetch.mock.calls[1][1].body).findings).toEqual([{ location: 'B', photoUrl: '/uploads/photo.jpg' }]);
        expect(rows.size).toBe(0);
        expect(second.snapshot().pending).toBe(0);
    });

    it('does not drop a later change while a prior request is in flight', async () => {
        let finish;
        authFetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        const sync = start();
        sync.edit(1, ok);
        await vi.advanceTimersByTimeAsync(500);
        sync.edit(1, defect);
        await vi.advanceTimersByTimeAsync(500);
        expect(authFetch).toHaveBeenCalledTimes(1);
        finish({ ok: true });
        await vi.advanceTimersByTimeAsync(1);
        expect(sync.snapshot().pending).toBe(1);
        expect(sync.snapshot().answers[1]).toEqual(defect);
        await vi.advanceTimersByTimeAsync(500);
        expect(authFetch).toHaveBeenCalledTimes(2);
        expect(JSON.parse(authFetch.mock.calls[1][1].body).status).toBe('DEFECT');
        expect(sync.snapshot().pending).toBe(0);
    });

    it('retains failed uploads and does not report unsaved work as complete', async () => {
        const sync = start();
        authFetch.mockResolvedValueOnce({ ok: false, status: 413 });
        sync.edit(1, { ...defect, findings: [{ photo: new ArrayBuffer(8) }] });
        await vi.advanceTimersByTimeAsync(500);
        expect(authFetch).toHaveBeenCalledTimes(1);
        expect(sync.snapshot()).toMatchObject({ pending: 1, failedItem: 1 });
        expect(rows.size).toBe(1);
        sync.edit(1, ok);
        await vi.advanceTimersByTimeAsync(500);
        expect(sync.snapshot()).toMatchObject({ pending: 0, error: '' });
    });

    it('warns when durable storage fails and clears stale data only after server acknowledgement', async () => {
        connectivity.mockReturnValue(false);
        const sync = start();
        sync.edit(1, defect);
        await vi.advanceTimersByTimeAsync(5);
        storage.put.mockRejectedValueOnce(new Error('Quota'));
        sync.edit(1, ok);
        await vi.advanceTimersByTimeAsync(5);
        expect(sync.snapshot()).toMatchObject({ pending: 1, unsafe: true, localFailure: true });
        expect(rows.size).toBe(1);
        connectivity.mockReturnValue(true);
        await sync.sync();
        expect(sync.snapshot()).toMatchObject({ pending: 0, unsafe: false, localFailure: false });
        expect(rows.size).toBe(0);
    });

    it('retries transient errors automatically, including when online events are missing', async () => {
        const sync = start();
        authFetch.mockRejectedValueOnce(new Error('Network failed'));
        sync.edit(42, ok);
        await vi.advanceTimersByTimeAsync(500);
        expect(sync.snapshot()).toMatchObject({ pending: 1, failedItem: 42 });
        await vi.advanceTimersByTimeAsync(15000);
        expect(sync.snapshot().pending).toBe(0);
    });
});

import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { ToastProvider } from '../context/ToastContext';
import InspectionWizard from '../components/InspectionWizard';
import InspectionFinish from '../components/InspectionFinish';

const authFetch = vi.fn();
vi.mock('../context/AuthContext', () => ({
    useAuth: () => ({ authFetch, user: { id: 8, name: 'Beispiel' } }),
}));
vi.mock('../components/inspection/outbox', () => ({
    draftScope: () => '8:7:9',
    outbox: { read: async () => [], put: async () => {}, remove: async () => {} },
}));

const draft = {
    id: 9, property_id: 7, status: 'DRAFT',
    checklist: [{ name: 'Eingang', items: [{ id: 1, text: 'Weg frei?' }] }],
};

function renderRoute(path) {
    render(
        <StrictMode>
            <ToastProvider>
                <MemoryRouter initialEntries={[path]}>
                    <Routes>
                        <Route path="/inspection/new/:propertyId" element={<InspectionWizard />} />
                        <Route path="/inspection/finish/:id" element={<InspectionFinish />} />
                    </Routes>
                </MemoryRouter>
            </ToastProvider>
        </StrictMode>,
    );
}

describe('Inspection approval', () => {
    beforeEach(() => {
        vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
        authFetch.mockReset().mockImplementation(async path => {
            const responses = {
                '/api/inspections/9': draft,
                '/api/inspections': draft,
                '/api/properties/7': { id: 7, address: 'Beispielweg' },
                '/api/properties/7/defects': [],
                '/api/properties/7/draft-inspection': null,
            };
            return { ok: path in responses, json: async () => responses[path] };
        });
    });
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
    });

    it('does not submit a draft by following or refreshing its finish URL', async () => {
        renderRoute('/inspection/finish/9');
        expect(await screen.findByText('Prüfung noch offen')).toBeInTheDocument();
        expect(authFetch.mock.calls.every(([url, opts]) => url === '/api/inspections/9' && !opts?.method)).toBe(true);
        expect(screen.queryByRole('button', { name: /PDF/ })).not.toBeInTheDocument();
    });

    it('creates only one draft in strict mode and disables approval for unanswered items', async () => {
        renderRoute('/inspection/new/7');
        fireEvent.click(await screen.findByRole('button', { name: 'Zur Übersicht' }));
        expect(screen.getByText('Noch zu prüfen · 1')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Prüfung abschließen' })).toBeDisabled();
        expect(authFetch.mock.calls.filter(([url]) => url === '/api/inspections')).toHaveLength(1);
    });

    it('keeps approval disabled after a rejected save and offers a retry', async () => {
        renderRoute('/inspection/new/7');
        fireEvent.click(await screen.findByRole('button', { name: 'OK' }));
        fireEvent.click(screen.getByRole('button', { name: 'Zur Übersicht' }));
        expect(screen.getByRole('button', { name: 'Prüfung abschließen' })).toBeDisabled();
        expect(await screen.findByRole('button', { name: 'Erneut versuchen' }, { timeout: 3500 })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Prüfung abschließen' })).toBeDisabled();
        expect(authFetch.mock.calls.some(([url]) => url.endsWith('/complete'))).toBe(false);
    });
});

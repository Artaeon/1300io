import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check, Download, FileSpreadsheet, LoaderCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../hooks/useToast';
import Logo from './Logo';
import './inspection/inspection.css';

// This page is read-only. Refreshing it (or following a link) must never
// approve a draft. The explicit action lives on the wizard's review step.
export default function InspectionFinish() {
    const { id } = useParams();
    const { authFetch } = useAuth();
    const { toast } = useToast();
    const [inspection, setInspection] = useState(null);
    const [downloading, setDownloading] = useState('');
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        authFetch('/api/inspections/' + id, { signal: controller.signal })
            .then(response => response.ok ? response.json() : Promise.reject())
            .then(data => { if (!controller.signal.aborted) setInspection(data); })
            .catch(() => { if (!controller.signal.aborted) setFailed(true); });
        return () => controller.abort();
    }, [id, authFetch]);

    async function download(format) {
        setDownloading(format);
        try {
            const response = await authFetch('/api/inspections/' + id + (format === 'csv' ? '/export/csv' : '/pdf'));
            if (!response.ok) throw new Error('Export failed');
            const url = URL.createObjectURL(await response.blob());
            const link = document.createElement('a');
            link.href = url;
            link.download = 'Pruefbericht-' + id + '.' + format;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 30000);
        } catch {
            toast.error('Der Bericht konnte nicht heruntergeladen werden. Bitte erneut versuchen.');
        } finally {
            setDownloading('');
        }
    }

    if (!inspection && !failed) return <div className="iw-loading" role="status">Bericht wird geladen …</div>;
    return (
        <div className="iw iw-center">
            <section className="iw-sheet">
                <Logo size={32} />
                {inspection?.status === 'COMPLETED' ? (
                    <>
                        <div className="iw-success"><Check size={32} strokeWidth={2.5} /></div>
                        <h1>Prüfung abgeschlossen</h1>
                        <p>Bericht Nr. {id} · {new Date(inspection.ended_at).toLocaleDateString('de-AT')}</p>
                        <button className="iw-action iw-primary" onClick={() => download('pdf')} disabled={!!downloading}>
                            {downloading === 'pdf' ? <LoaderCircle size={18} className="animate-spin" /> : <Download size={18} />}
                            Bericht als PDF
                        </button>
                        <button className="iw-action" onClick={() => download('csv')} disabled={!!downloading}>
                            {downloading === 'csv' ? <LoaderCircle size={18} className="animate-spin" /> : <FileSpreadsheet size={18} />}
                            Daten als CSV
                        </button>
                    </>
                ) : (
                    <h1 role="alert">{failed ? 'Bericht nicht verfügbar' : 'Prüfung noch offen'}</h1>
                )}
                {inspection && <Link className="iw-link" to={'/properties/' + inspection.property_id}>Zurück zum Objekt</Link>}
                <Link className="iw-link" to="/">Alle Objekte</Link>
            </section>
        </div>
    );
}

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText } from 'lucide-react';
import Shell, { Pager, ExportButton, LoadState } from './Shell';
import { formatDay, useResource } from '../hooks/useResource';

export function ReportList({ propertyId }) {
  const [page, setPage] = useState(1);
  const resource = useResource(
    '/api/inspections/history?limit=10&page=' + page + (propertyId ? '&propertyId=' + propertyId : ''),
  );
  const { data } = resource;
  if (!data) return <LoadState {...resource} />;
  if (!data.total) return <p className="empty">Noch keine Prüfberichte vorhanden.</p>;
  return (
    <>
      <ul>
        {data.data.map((row) => (
          <li className="report-row" key={row.id}>
            <FileText size={23} strokeWidth={1.6} />
            <div>
              {propertyId ? (
                <strong>{formatDay(row.ended_at)}</strong>
              ) : (
                <Link to={'/properties/' + row.property.id}>
                  <strong>{row.property.address}</strong>
                </Link>
              )}
              <small>
                {!propertyId && formatDay(row.ended_at) + ' · '}Bericht #{row.id} · {row.inspector_name}
              </small>
            </div>
            <div className="exports">
              <ExportButton id={row.id} />
              <ExportButton id={row.id} format="csv" />
            </div>
          </li>
        ))}
      </ul>
      <Pager page={page} totalPages={data.totalPages} onChange={setPage} />
    </>
  );
}

export default function Reports() {
  return (
    <Shell>
      <div className="page-title">
        <h1>Prüfberichte</h1>
      </div>
      <ReportList />
    </Shell>
  );
}

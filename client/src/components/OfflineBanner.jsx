import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export default function OfflineBanner() {
    const online = useOnlineStatus();
    if (online) return null;
    return (
        <div role="status" className="flex items-center justify-center gap-2 bg-amber-100 px-4 py-2 text-sm font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-100">
            <WifiOff size={16} className="shrink-0" />
            <span>Offline · Keine Verbindung zum Server.</span>
        </div>
    );
}

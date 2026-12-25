import React from 'react';
import { AuditLog } from '../types';
import { Search } from 'lucide-react';

interface AuditLogsProps {
  logs: AuditLog[];
  onClearLogs: () => void;
}

export const AuditLogs: React.FC<AuditLogsProps> = ({ logs, onClearLogs }) => {
  const [searchTerm, setSearchTerm] = React.useState('');
  const [filterRole, setFilterRole] = React.useState<string>('all');

  const filteredLogs = logs.filter((log) => {
    const matchesSearch =
      log.action.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.details.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (log.orderId && log.orderId.toLowerCase().includes(searchTerm.toLowerCase()));

    const matchesRole = filterRole === 'all' || log.userRole === filterRole;

    return matchesSearch && matchesRole;
  });

  const getRoleBadgeStyle = (role: string) => {
    switch (role) {
      case 'administrator':
        return 'bg-purple-50 border-purple-200 text-purple-750';
      case 'manager':
        return 'bg-amber-50 border-amber-200 text-amber-755';
      case 'expeditor':
        return 'bg-indigo-50 border-indigo-200 text-indigo-750';
      default:
        return 'bg-blue-50 border-blue-200 text-blue-750';
    }
  };

  const handleDownloadCSV = () => {
    const headers = ['Timestamp', 'User ID', 'Role', 'Action', 'Station', 'Order ID', 'Details'];
    const rows = logs.map(l => [
      l.timestamp,
      l.userId,
      l.userRole,
      l.action,
      l.station || '',
      l.orderId || '',
      l.details.replace(/"/g, '""')
    ]);
    
    const csvContent = "data:text/csv;charset=utf-8," 
      + [headers.join(','), ...rows.map(e => e.map(val => `"${val}"`).join(","))].join("\n");
      
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `KDS_Audit_Logs_${new Date().toISOString().slice(0,10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Redesign (page 13): title with Export / Clear, role chips, and a plain table.
  const roles: { key: string; label: string }[] = [
    { key: 'all', label: 'All roles' },
    { key: 'administrator', label: 'Administrator' },
    { key: 'manager', label: 'Manager' },
    { key: 'kitchen_staff', label: 'Kitchen staff' },
    { key: 'expeditor', label: 'Expeditor' },
  ];
  const roleLabel = (r: string) => roles.find(x => x.key === r)?.label || r.replace('_', ' ');

  return (
    <div className="space-y-4" id="audit-logs">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[240px]">
          <h1 className="text-[26px] font-extrabold leading-tight">Audit logs</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--c-sub)' }}>A permanent record of bumps, recalls, failures and setting changes.</p>
        </div>
        <div className="flex gap-2">
          <button
            id="btn-export-csv"
            onClick={handleDownloadCSV}
            className="h-[42px] px-4 rounded-lg text-sm font-bold border cursor-pointer"
            style={{ background: 'var(--c-surface)', color: 'var(--c-text)', borderColor: 'var(--c-line)' }}
          >
            Export CSV
          </button>
          <button
            id="btn-clear-audit-logs"
            onClick={onClearLogs}
            className="h-[42px] px-4 rounded-lg text-sm font-bold cursor-pointer"
            style={{ background: '#B3141B', color: '#FFFFFF' }}
          >
            Clear logs
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {roles.map(r => (
          <button
            key={r.key}
            type="button"
            id={`btn-log-role-${r.key}`}
            onClick={() => setFilterRole(r.key)}
            className="h-[34px] px-3.5 rounded-full text-sm font-semibold cursor-pointer"
            style={filterRole === r.key ? { background: 'var(--c-primary)', color: 'var(--c-on-primary)' } : { background: 'var(--c-chip)', color: 'var(--c-text)' }}
          >
            {r.label}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 h-[34px] px-3 rounded-full border w-full sm:w-[280px]" style={{ background: 'var(--c-surface)', borderColor: 'var(--c-line)' }}>
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--c-sub)' }} />
          <span className="sr-only">Search logs</span>
          <input
            id="input-log-search"
            type="text"
            placeholder="Search action, details or order"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="flex-1 min-w-0 bg-transparent border-0 text-[13px]"
            style={{ outline: 'none' }}
          />
        </label>
      </div>

      <div className="rounded-xl border overflow-hidden" style={{ background: 'var(--c-surface)', borderColor: 'var(--c-line)' }}>
        <div className="overflow-auto max-h-[calc(100vh-260px)]">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-left text-[11px] font-bold tracking-[.05em]" style={{ color: 'var(--c-sub)' }}>
                <th className="px-4 py-2.5 font-bold">TIME</th>
                <th className="px-4 py-2.5 font-bold">ROLE</th>
                <th className="px-4 py-2.5 font-bold">ACTION</th>
                <th className="px-4 py-2.5 font-bold">DETAILS</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.length === 0 ? (
                <tr><td colSpan={4} className="px-4 py-10 text-center" style={{ color: 'var(--c-sub)' }}>No audit logs match.</td></tr>
              ) : filteredLogs.slice().reverse().map((log) => (
                <tr key={log.id} className="border-t align-top" style={{ borderColor: 'var(--c-line)' }}>
                  <td className="px-4 py-2.5 whitespace-nowrap" style={{ color: 'var(--c-sub)' }}>{new Date(log.timestamp).toLocaleTimeString()}</td>
                  <td className="px-4 py-2.5 font-bold whitespace-nowrap">{roleLabel(log.userRole)}</td>
                  <td className="px-4 py-2.5 font-bold">{log.action}</td>
                  <td className="px-4 py-2.5">
                    {log.details}
                    {log.orderId && <span className="ml-2 text-xs" style={{ color: 'var(--c-sub)' }}>{log.orderId}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

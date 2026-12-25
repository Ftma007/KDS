import React from 'react';
import { Printer, PrintJob } from '../types';

interface PrintersLogProps {
  printers: Printer[];
  printJobs: PrintJob[];
  togglePrinterStatus: (printerId: string, status: 'online' | 'offline' | 'jammed') => void;
  clearPrintJobs: () => void;
  retryAllFailedJobs: () => void;
}

export const PrintersLog: React.FC<PrintersLogProps> = ({
  printers,
  printJobs,
  togglePrinterStatus,
  clearPrintJobs,
  retryAllFailedJobs,
}) => {
  const [selectedJob, setSelectedJob] = React.useState<PrintJob | null>(null);

  // Filter jobs
  const pendingJobs = printJobs.filter(j => j.status === 'pending');
  const printedJobs = printJobs.filter(j => j.status === 'printed');
  const failedJobs = printJobs.filter(j => j.status === 'failed');

  // Redesign (page 8): printers as rows with an Online / Offline / Jam switch, then the
  // print queue and the receipt preview side by side.
  const preview = selectedJob || printJobs.slice().reverse().find(j => j.status === 'printed') || null;
  const timeOf = (j: PrintJob) => {
    const raw = (j as any).createdAt || (j as any).timestamp;
    const d = raw ? new Date(raw) : null;
    return d && !isNaN(d.getTime()) ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  };
  const statusPill = (status: string) => {
    const map: Record<string, [string, string, string]> = {
      online: ['Online', 'var(--c-ok-bg)', 'var(--c-ok)'],
      offline: ['Offline', 'var(--c-bad-bg)', 'var(--c-bad)'],
      jammed: ['Jammed', 'var(--c-warn-bg)', 'var(--c-warn)'],
      printed: ['Printed', 'var(--c-ok-bg)', 'var(--c-ok)'],
      failed: ['Failed', 'var(--c-bad-bg)', 'var(--c-bad)'],
      pending: ['Waiting', 'var(--c-warn-bg)', 'var(--c-warn)'],
    };
    const [label, bg, fg] = map[status] || [status, 'var(--c-chip)', 'var(--c-text)'];
    return <span className="text-[11px] font-bold px-2 py-[3px] rounded-full whitespace-nowrap" style={{ background: bg, color: fg }}>{label}</span>;
  };
  const card = { background: 'var(--c-surface)', borderColor: 'var(--c-line)' } as React.CSSProperties;

  return (
    <div className="space-y-4" id="printers-page">
      <h1 className="text-[26px] font-extrabold leading-tight">Printers</h1>

      <div className="space-y-2" id="printers-status-panel">
        {printers.map((printer) => (
          <div key={printer.id} className="rounded-xl border px-4 py-3 flex flex-wrap items-center gap-3" style={card}>
            <div className="flex-1 min-w-[200px]">
              <div className="text-[17px] font-bold leading-tight">{printer.name}</div>
              <div className="text-[13px]" style={{ color: 'var(--c-sub)' }}>{printer.type === 'label' ? 'Sticky labels' : 'Receipts'} · ID {printer.id.toUpperCase()}</div>
            </div>
            {statusPill(printer.status)}
            <div className="flex rounded-lg p-[3px]" style={{ background: 'var(--c-chip)' }}>
              {(['online', 'offline', 'jammed'] as const).map(st => (
                <button
                  key={st}
                  id={`btn-printer-${printer.id}-${st}`}
                  onClick={() => togglePrinterStatus(printer.id, st)}
                  className="h-9 px-4 rounded-md text-sm font-semibold cursor-pointer"
                  style={printer.status === st ? { background: 'var(--c-surface)', color: 'var(--c-text)' } : { color: 'var(--c-text)' }}
                >
                  {st === 'online' ? 'Online' : st === 'offline' ? 'Offline' : 'Jam'}
                </button>
              ))}
            </div>
          </div>
        ))}
        <p className="text-[13px]" style={{ color: 'var(--c-sub)' }}>Online / Offline / Jam simulate printer problems to test the retry queue.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_minmax(0,0.85fr)] gap-3">
        <div className="rounded-xl border p-4 flex flex-col min-h-[420px]" style={card}>
          <div className="flex justify-between items-center gap-2 mb-3">
            <h2 className="text-lg font-bold">Print queue</h2>
            <div className="flex gap-2">
              <button
                id="btn-retry-failed-print"
                onClick={retryAllFailedJobs}
                disabled={failedJobs.length === 0}
                className="h-9 px-3 rounded-lg text-sm font-semibold border cursor-pointer disabled:opacity-40 disabled:cursor-default"
                style={{ background: 'var(--c-surface)', color: 'var(--c-text)', borderColor: 'var(--c-line)' }}
                title="Retry failed jobs"
              >
                Retry failed
              </button>
              <button
                id="btn-clear-print-jobs"
                onClick={clearPrintJobs}
                className="h-9 px-3 rounded-lg text-sm font-semibold border cursor-pointer"
                style={{ background: 'var(--c-surface)', color: 'var(--c-text)', borderColor: 'var(--c-line)' }}
              >
                Clear
              </button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 mb-3">
            {[['Printed', printedJobs.length], ['Failed', failedJobs.length], ['Queue', pendingJobs.length]].map(([label, n]) => (
              <div key={label as string} className="rounded-lg px-3 py-2.5" style={{ background: 'var(--c-chip)' }}>
                <div className="text-[13px] font-semibold" style={{ color: 'var(--c-sub)' }}>{label}</div>
                <div className="text-[26px] font-extrabold leading-tight">{n}</div>
              </div>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto space-y-1">
            {printJobs.length === 0 ? (
              <p className="text-sm py-8 text-center" style={{ color: 'var(--c-sub)' }}>Nothing printed yet. Bumps and completed orders print here.</p>
            ) : printJobs.slice().reverse().map((job) => {
              const printer = printers.find(p => p.id === job.printerId);
              const on = preview?.id === job.id;
              return (
                <button
                  key={job.id}
                  type="button"
                  onClick={() => setSelectedJob(job)}
                  className="w-full text-left rounded-lg px-3 py-2 cursor-pointer flex items-start justify-between gap-3"
                  style={{ background: on ? 'var(--c-on)' : 'transparent' }}
                  id={`print-job-${job.id}`}
                >
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold break-words">{job.title}</span>
                    <span className="block text-[13px]" style={{ color: 'var(--c-sub)' }}>{[timeOf(job), printer?.name].filter(Boolean).join(' · ')}</span>
                    {job.errorMessage && <span className="block text-xs mt-0.5" style={{ color: 'var(--c-bad)' }}>{job.errorMessage}</span>}
                  </span>
                  <span className="shrink-0 mt-0.5">{job.status === 'pending' ? statusPill('pending') : statusPill(job.status)}{job.status === 'pending' && job.attempts ? <span className="block text-[11px] text-right mt-0.5" style={{ color: 'var(--c-sub)' }}>try {job.attempts}</span> : null}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-xl border p-4 flex flex-col min-h-[420px]" style={card}>
          <h2 className="text-lg font-bold mb-3">Receipt preview</h2>
          {preview ? (
            <div className="flex flex-col items-center">
              <div className="w-full max-w-[305px] bg-white text-[#111] px-4 py-4 shadow-md font-mono text-[13px] leading-relaxed whitespace-pre-wrap break-words">
                {preview.content}
              </div>
              <div className="text-[13px] mt-2" style={{ color: 'var(--c-sub)' }}>80 mm docket</div>
            </div>
          ) : (
            <p className="text-sm py-8 text-center" style={{ color: 'var(--c-sub)' }}>Tap a printed job to see it here.</p>
          )}
        </div>
      </div>
    </div>
  );
};

import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { CheckCircle2, Download, FileSpreadsheet, Loader2, Plus, Send, Trash2, Upload, XCircle } from 'lucide-react';
import { api, type Envelope } from '../lib/api';
import { EmptyState, PxxlPageHeader, Select, Spinner } from '../components/ui';
import { BulkCsv } from '../components/BulkIcons';

function parseCsv(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const cells: string[] = [];
      let cur = ''; let inQ = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') { inQ = !inQ; continue; }
        if (ch === ',' && !inQ) { cells.push(cur.trim()); cur = ''; continue; }
        cur += ch;
      }
      cells.push(cur.trim());
      return cells;
    });
}

export default function BulkSend() {
  const [sp] = useSearchParams();
  const [templates, setTemplates] = useState<Envelope[]>([]);
  const [loading, setLoading] = useState(true);
  const [tplId, setTplId] = useState(sp.get('template') || '');
  const [rows, setRows] = useState<{ title: string; recipients: { id: string; name: string; email: string }[] }[]>([]);
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<any[] | null>(null);

  useEffect(() => {
    api<Envelope[]>('/envelopes?template=1')
      .then((list) => {
        setTemplates(list);
        if (!tplId && list[0]) setTplId(list[0].id);
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tpl = useMemo(() => templates.find((t) => t.id === tplId) || null, [templates, tplId]);

  useEffect(() => {
    if (!tpl) return;
    setResults(null);
    setRows([
      {
        title: '',
        recipients: tpl.recipients.map((r) => ({ id: r.id, name: '', email: '' })),
      },
    ]);
  }, [tpl?.id]);

  const downloadCsvTemplate = () => {
    if (!tpl) return;
    const headers = ['title', ...tpl.recipients.flatMap((r, i) => {
      const tag = (r.role_name || `role${i + 1}`).replace(/[^\w]+/g, '_').toLowerCase();
      return [`${tag}_name`, `${tag}_email`];
    })];
    const csv = `${headers.join(',')}\n`;
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${tpl.title.toLowerCase().replace(/\s+/g, '-')}-template.csv`;
    a.click();
  };

  const handleCsv = (file?: File) => {
    if (!file || !tpl) return;
    const reader = new FileReader();
    reader.onload = () => {
      const grid = parseCsv(String(reader.result || ''));
      if (grid.length < 2) { toast.error('CSV must include a header row and at least one data row'); return; }
      const dataRows = grid.slice(1).map((cols) => ({
        title: cols[0] || '',
        recipients: tpl.recipients.map((r, i) => ({
          id: r.id,
          name: cols[1 + i * 2] || '',
          email: cols[2 + i * 2] || '',
        })),
      }));
      setRows(dataRows);
      toast.success(`Loaded ${dataRows.length} rows from CSV`);
    };
    reader.readAsText(file);
  };

  const addRow = () => {
    if (!tpl) return;
    setRows((r) => [...r, { title: '', recipients: tpl.recipients.map((x) => ({ id: x.id, name: '', email: '' })) }]);
  };

  const sendAll = async () => {
    if (!tpl || !rows.length) return;
    setSending(true); setResults(null);
    try {
      const res = await api<{ results: any[]; sent: number }>(`/templates/${tpl.id}/bulk`, {
        method: 'POST',
        body: { rows },
      });
      setResults(res.results);
      toast.success(`Sent ${res.sent} of ${rows.length} envelopes`);
    } catch (e: any) { toast.error(e.message); }
    finally { setSending(false); }
  };

  if (loading) return <div className="grid place-items-center py-24"><Spinner /></div>;

  return (
    <div className="space-y-4 animate-fade-in">
      <PxxlPageHeader
        icon={BulkCsv}
        title="Bulk Send"
        action={
          tpl ? (
            <div className="flex items-center gap-2">
              <button className="btn-secondary btn-sm" onClick={downloadCsvTemplate}><Download size={14} /> CSV Template</button>
              <label className="btn-secondary btn-sm cursor-pointer">
                <Upload size={14} /> Import CSV
                <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => handleCsv(e.target.files?.[0])} />
              </label>
            </div>
          ) : undefined
        }
      />

      {templates.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={BulkCsv}
            title="Create a template first"
            action={<Link to="/templates" className="btn-primary btn-sm">Go to Templates</Link>}
          />
        </div>
      ) : (
        <>
          <div className="card p-5 flex flex-wrap items-end gap-4">
            <div className="min-w-[260px] flex-1">
              <label className="label">Template</label>
              <Select
                value={tplId}
                onChange={setTplId}
                options={templates.map((t) => ({ value: t.id, label: `${t.title} (${t.recipients.length} role${t.recipients.length === 1 ? '' : 's'})` }))}
                className="w-full"
              />
            </div>
            <div className="flex items-center gap-2">
              <button className="btn-secondary btn-sm" onClick={addRow}><Plus size={14} /> Add row</button>
              <button className="btn-primary btn-sm" disabled={sending || !rows.length} onClick={sendAll}>
                {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                Send {rows.length} request{rows.length === 1 ? '' : 's'}
              </button>
            </div>
          </div>

          {tpl && (
            <div className="card overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead className="border-b border-line text-[11px] uppercase tracking-wider text-soft">
                  <tr>
                    <th className="px-4 py-3 w-10">#</th>
                    <th className="px-3 py-3 min-w-[180px]">Document title</th>
                    {tpl.recipients.map((r, i) => (
                      <th key={r.id} className="px-3 py-3 min-w-[260px]">
                        {r.role_name || `Role ${i + 1}`} <span className="normal-case text-soft/70">({r.role})</span>
                      </th>
                    ))}
                    <th className="px-3 py-3 w-12" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((row, ri) => (
                    <tr key={ri}>
                      <td className="px-4 py-2.5 font-mono text-soft">{ri + 1}</td>
                      <td className="px-3 py-2.5">
                        <input
                          className="input !h-8 text-[12px]"
                          placeholder={`${tpl.title} — Row ${ri + 1}`}
                          value={row.title}
                          onChange={(e) => setRows((all) => all.map((x, i) => (i === ri ? { ...x, title: e.target.value } : x)))}
                        />
                      </td>
                      {row.recipients.map((rec, ci) => (
                        <td key={rec.id} className="px-3 py-2.5">
                          <div className="grid grid-cols-2 gap-1.5">
                            <input
                              className="input !h-8 text-[12px]"
                              placeholder="Name"
                              value={rec.name}
                              onChange={(e) =>
                                setRows((all) =>
                                  all.map((x, i) =>
                                    i === ri
                                      ? { ...x, recipients: x.recipients.map((rr, j) => (j === ci ? { ...rr, name: e.target.value } : rr)) }
                                      : x
                                  )
                                )
                              }
                            />
                            <input
                              type="email"
                              className="input !h-8 text-[12px]"
                              placeholder="Email"
                              value={rec.email}
                              onChange={(e) =>
                                setRows((all) =>
                                  all.map((x, i) =>
                                    i === ri
                                      ? { ...x, recipients: x.recipients.map((rr, j) => (j === ci ? { ...rr, email: e.target.value } : rr)) }
                                      : x
                                  )
                                )
                              }
                            />
                          </div>
                        </td>
                      ))}
                      <td className="px-3 py-2.5">
                        <button
                          className="btn-icon hover:!text-danger"
                          onClick={() => setRows((all) => all.filter((_, i) => i !== ri))}
                          disabled={rows.length === 1}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {results && (
            <div className="card p-5 space-y-2 animate-fade-in">
              <h2 className="section-title mb-2">Delivery results</h2>
              {results.map((r) => (
                <div key={r.row} className="card-inner px-3.5 py-2.5 flex items-center justify-between text-[12.5px]">
                  <div className="flex items-center gap-2">
                    {r.ok ? <CheckCircle2 size={15} className="text-success" /> : <XCircle size={15} className="text-danger" />}
                    <span>Row {r.row}</span>
                    {!r.ok && <span className="text-danger">— {r.error}</span>}
                  </div>
                  {r.ok && <Link to={`/documents/${r.id}`} className="text-brand hover:underline text-xs">Open →</Link>}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import { api, type Envelope } from '../lib/api';
import { playSound } from '../lib/sound';
import { UploadModal } from '../components/Layout';
import {
  BulkCsv, BulkDocuments, BulkEntities, BulkGlobe, BulkSignature, BulkStamp, BulkTemplates, BulkVerify,
} from '../components/BulkIcons';

/**
 * 1:1 replica of pxxl.app's /deploy 4-step vertical timeline stepper + borderless crosshair 2-column grid.
 */
export default function SendBundle() {
  const nav = useNavigate();
  const [uploadMode, setUploadMode] = useState<'send' | 'self' | 'template' | null>(null);
  const [defaultCat, setDefaultCat] = useState('Tax Return');
  const [uploading, setUploading] = useState(false);

  const handleUpload = async (payload: { files: File[]; title: string; category: string; entity_id: string }) => {
    setUploading(true);
    try {
      const fd = new FormData();
      payload.files.forEach((f) => fd.append('files', f));
      if (payload.title.trim()) fd.append('title', payload.title.trim());
      fd.append('category', payload.category || defaultCat);
      if (payload.entity_id) fd.append('entity_id', payload.entity_id);
      if (uploadMode === 'template') fd.append('is_template', '1');
      if (uploadMode === 'self') fd.append('self', '1');
      const env = await api<Envelope>('/envelopes', { body: fd });
      const mode = uploadMode;
      setUploadMode(null);
      playSound('success');
      toast.success('Bundle ready for preparation');
      nav(`/prepare/${env.id}${mode === 'self' ? '?self=1' : ''}`);
    } catch (e: any) {
      playSound('error');
      toast.error(e.message);
    } finally {
      setUploading(false);
    }
  };

  const sources = [
    {
      title: 'Tax Return & ATO Declarations',
      icon: BulkDocuments,
      onClick: () => { setDefaultCat('Tax Return'); setUploadMode('send'); },
    },
    {
      title: 'Engagement Letter',
      icon: BulkStamp,
      onClick: () => { setDefaultCat('Engagement Letter'); setUploadMode('send'); },
    },
    {
      title: 'Sign Myself',
      icon: BulkSignature,
      onClick: () => { setDefaultCat('General'); setUploadMode('self'); },
    },
    {
      title: 'Use a Template',
      icon: BulkTemplates,
      onClick: () => nav('/templates'),
    },
    {
      title: 'Bulk Send (CSV)',
      icon: BulkCsv,
      onClick: () => nav('/bulk-send'),
    },
    {
      title: 'Public Signing Form',
      icon: BulkGlobe,
      onClick: () => nav('/templates'),
    },
    {
      title: 'Clients (Xero / XPM)',
      icon: BulkEntities,
      onClick: () => nav('/entities'),
    },
    {
      title: 'Verify Signed PDF',
      icon: BulkVerify,
      onClick: () => nav('/verify'),
    },
  ];

  const futureSteps = [
    'Step 2 of 4 · Recipients & Verification',
    'Step 3 of 4 · Signature Fields',
    'Step 4 of 4 · Review & Send',
  ];

  return (
    <div className="w-full max-w-5xl py-2 animate-fade-in">
      <div className="mb-8">
        <h1 className="text-lg font-medium leading-tight text-fg md:text-xl">Send Documents</h1>
      </div>

      {/* Exact pxxl.app <ol class="max-w-3xl"> stepper */}
      <ol className="max-w-3xl">
        {/* Step 1 — Active */}
        <li className="relative isolate flex gap-2.5 z-30">
          <span aria-hidden="true" className="absolute bottom-1 left-[11px] top-8 z-0 w-px bg-[var(--step-line)]" />
          <span className="relative z-10 mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border bg-[var(--lp-panel)] p-0.5 border-[var(--step-ring-active)]" />
          <div className="min-w-0 flex-1 pb-4">
            <div className="text-sm font-normal">
              <span className="text-soft text-sm">Step 1 of 4</span>
              <span className="text-soft/60"> · </span>
              <span className="text-fg/85">Document Type</span>
            </div>

            {/* Exact pxxl.app BORDERLESS 2-column crosshair grid */}
            <div className="mt-5">
              <div className="grid sm:grid-cols-2">
                {sources.map((s, idx) => {
                  const isLeft = idx % 2 === 0;
                  const isLastRow = idx >= sources.length - 2;
                  return (
                    <button
                      key={s.title}
                      type="button"
                      onMouseEnter={() => playSound('hover')}
                      onMouseDown={() => playSound('click')}
                      onClick={s.onClick}
                      className={clsx(
                        'group relative flex min-h-[104px] w-full items-center gap-5 px-6 py-5 text-left transition-colors bg-transparent hover:bg-[var(--source-hover)]',
                        !isLastRow && 'border-b border-white/15 light:border-black/10',
                        isLeft && 'sm:border-r sm:border-white/15 light:sm:border-black/10',
                        idx === sources.length - 2 && 'border-b sm:border-b-0 border-white/15 light:border-black/10'
                      )}
                    >
                      <span className="flex w-12 shrink-0 items-center justify-center text-[var(--source-icon)] transition-colors group-hover:text-fg">
                        <s.icon size={42} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-fg">{s.title}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </li>

        {/* Steps 2–4 — Empty minimalist circle rings with breathing gaps */}
        {futureSteps.map((label, idx) => {
          const [stepPart, titlePart] = label.split(' · ');
          const isLast = idx === futureSteps.length - 1;
          return (
            <li key={label} className={clsx('relative isolate flex gap-2.5 z-0', !isLast && 'min-h-14')}>
              {!isLast && (
                <span aria-hidden="true" className="absolute bottom-1 left-[11px] top-8 z-0 w-px bg-[var(--step-line)]" />
              )}
              <span className="relative z-10 mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border bg-[var(--lp-panel)] p-0.5 border-[var(--step-ring)]" />
              <div className={clsx('min-w-0 flex-1', isLast ? 'pb-0' : 'pb-4')}>
                <span className="text-sm font-normal">
                  <span className="text-soft text-sm">{stepPart}</span>
                  <span className="text-soft/50"> · </span>
                  <span className="text-soft/65">{titlePart}</span>
                </span>
              </div>
            </li>
          );
        })}
      </ol>

      <UploadModal
        open={!!uploadMode}
        mode={uploadMode || 'send'}
        uploading={uploading}
        onClose={() => !uploading && setUploadMode(null)}
        onUpload={handleUpload}
      />
    </div>
  );
}

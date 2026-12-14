import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  type CsvImportPreview,
  parseAndValidateCsvFiles,
  SYNTHETIC_NOTICE,
} from '../store/libraryData';
import { useAppStore } from '../store/useAppStore';
import { triggerTemplateDownload } from './LibraryDrawer';

export const ImportCsvModal: React.FC = () => {
  const {
    importModalOpen,
    setImportModalOpen,
    importLibraryHarnesses,
    fetchLibrary,
    addToast,
  } = useAppStore();

  const [step, setStep] = useState<1 | 2>(1);
  const [dragActive, setDragActive] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<CsvImportPreview | null>(null);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredRows = useMemo(() => {
    if (!preview) return [];
    if (!errorsOnly) return preview.rows;
    return preview.rows.filter((r) => r.status === 'error' || r.status === 'warning');
  }, [preview, errorsOnly]);

  const errorCount = useMemo(
    () => preview?.rows.filter((r) => r.status === 'error').length ?? 0,
    [preview]
  );

  const warningCount = useMemo(
    () => preview?.rows.filter((r) => r.status === 'warning').length ?? 0,
    [preview]
  );

  if (!importModalOpen) return null;

  const resetAndClose = () => {
    setStep(1);
    setSelectedFiles([]);
    setPreview(null);
    setErrorsOnly(false);
    setDragActive(false);
    setImportModalOpen(false);
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setSelectedFiles(files);
    setIsParsing(true);
    try {
      const result = await parseAndValidateCsvFiles(files);
      setPreview(result);
      setStep(2);
    } finally {
      setIsParsing(false);
    }
  };

  const handleDownloadErrorReport = () => {
    if (!preview) return;
    const issueRows = preview.rows.filter((r) => r.status !== 'ok');
    const lines = [
      `# HarnessScan CSV Import Validation Report — ${SYNTHETIC_NOTICE}`,
      'file,row,harness_id,wire_id,status,message',
      ...(issueRows.length > 0
        ? issueRows.map(
            (r) =>
              `"${r.fileName}",${r.rowNum},"${r.harnessId}","${r.wireId}",${r.status},"${r.message.replace(/"/g, '""')}"`
          )
        : ['none,0,none,none,ok,No errors or warnings detected']),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'harnessscan-import-errors.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleConfirmImport = async () => {
    if (!preview || preview.validHarnesses.length === 0) return;
    setIsSubmitting(true);
    let backendHandled = false;
    try {
      const formData = new FormData();
      selectedFiles.forEach((f) => formData.append('files', f));
      const res = await fetch('/api/library/import', {
        method: 'POST',
        body: formData,
      });
      if (res.ok) {
        backendHandled = true;
        await fetchLibrary();
      }
    } catch {
      // Offline / backend endpoint not present: fall back to local store import
    }

    if (!backendHandled) {
      importLibraryHarnesses(preview.validHarnesses);
    }

    const count = preview.validHarnesses.length;
    addToast({
      type: 'success',
      title: `Added ${count} harness${count === 1 ? '' : 'es'} to library`,
      message: `${preview.wiresCount} wires validated and ready on bench.`,
    });
    setIsSubmitting(false);
    resetAndClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px] no-print"
      onClick={resetAndClose}
    >
      <div
        className="flex max-h-[86vh] w-[720px] max-w-[94vw] flex-col overflow-hidden rounded-lg border border-[#232A33] bg-[#151A21] text-[#E6EAF0] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#232A33] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-[#22D3EE]" />
            <div>
              <h3 className="text-[14px] font-semibold text-[#E6EAF0]">
                Import Harnesses from CSV / ZIP
              </h3>
              <p className="text-[12px] text-[#9AA7B8]">
                {SYNTHETIC_NOTICE}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void triggerTemplateDownload()}
              className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1 text-[12px] text-[#9AA7B8] hover:text-[#E6EAF0] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-[#22D3EE]" />
              <span>Template</span>
            </button>
            <button
              type="button"
              onClick={resetAndClose}
              className="rounded border border-[#232A33] bg-[#0E1116] p-1 text-[#9AA7B8] hover:text-[#E6EAF0] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Step Indicator */}
        <div className="flex items-center gap-3 border-b border-[#232A33] bg-[#0E1116] px-4 py-2 text-[12px] font-mono">
          <span className={step === 1 ? 'font-semibold text-[#22D3EE]' : 'text-[#3DDC97]'}>
            1. Select CSV / ZIP
          </span>
          <span className="text-[#9AA7B8]">→</span>
          <span className={step === 2 ? 'font-semibold text-[#22D3EE]' : 'text-[#9AA7B8]'}>
            2. Validation Preview
          </span>
          <span className="text-[#9AA7B8]">→</span>
          <span className="text-[#9AA7B8]">3. Add to Library</span>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {step === 1 ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                void handleFilesSelected(e.dataTransfer.files);
              }}
              className={`flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed p-10 text-center transition-colors ${
                dragActive
                  ? 'border-[#22D3EE] bg-[#22D3EE]/10'
                  : 'border-[#232A33] bg-[#0E1116]/70 hover:border-[#3A4658]'
              }`}
            >
              <Upload className="h-9 w-9 text-[#22D3EE]" />
              <div className="text-[14px] font-semibold text-[#E6EAF0]">
                {isParsing
                  ? 'Parsing & validating harness files...'
                  : 'Drag & drop single CSV, 3 CSVs, or a ZIP archive'}
              </div>
              <p className="max-w-md text-[12px] text-[#9AA7B8]">
                Expected columns: <code className="text-[#E6EAF0]">harness_id, harness_name, from_pin, to_pin, circuit_name, gauge_mm2, length_mm</code>.
              </p>

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".csv,.zip"
                onChange={(e) => void handleFilesSelected(e.target.files)}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="rounded bg-[#22D3EE] px-4 py-2 text-[12px] font-semibold text-[#0E1116] hover:bg-[#22D3EE]/90 cursor-pointer"
              >
                Choose Files
              </button>
            </div>
          ) : preview ? (
            <div className="space-y-3">
              {/* Summary Chips */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-[12px] font-mono-num">
                  <span className="rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1">
                    Harnesses: <strong className="text-[#22D3EE]">{preview.harnessesFound}</strong>
                  </span>
                  <span className="rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1">
                    Wires: <strong className="text-[#E6EAF0]">{preview.wiresCount}</strong>
                  </span>
                  <span className="rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1">
                    Splices: <strong className="text-[#E6EAF0]">{preview.splicesCount}</strong>
                  </span>
                  <span className="rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1">
                    Pins: <strong className="text-[#E6EAF0]">{preview.pinsCount}</strong>
                  </span>
                  {warningCount > 0 && (
                    <span className="rounded border border-[#FFB020]/50 bg-[#FFB020]/15 px-2.5 py-1 text-[#FFB020]">
                      {warningCount} warning{warningCount === 1 ? '' : 's'}
                    </span>
                  )}
                  {errorCount > 0 && (
                    <span className="rounded border border-[#FF5470]/50 bg-[#FF5470]/15 px-2.5 py-1 text-[#FF5470]">
                      {errorCount} error{errorCount === 1 ? '' : 's'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 text-[12px] text-[#9AA7B8] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={errorsOnly}
                      onChange={(e) => setErrorsOnly(e.target.checked)}
                      className="accent-[#FF5470]"
                    />
                    <span>Errors / warnings only</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleDownloadErrorReport}
                    className="flex items-center gap-1 rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1 text-[12px] text-[#9AA7B8] hover:text-[#E6EAF0] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download error report</span>
                  </button>
                </div>
              </div>

              {/* Validation Preview Table */}
              <div className="max-h-64 overflow-y-auto rounded border border-[#232A33] bg-[#0E1116]">
                <table className="w-full border-collapse text-left font-mono text-[12px]">
                  <thead className="sticky top-0 border-b border-[#232A33] bg-[#151A21] text-[#9AA7B8]">
                    <tr>
                      <th className="px-3 py-1.5">Status</th>
                      <th className="px-3 py-1.5">Row</th>
                      <th className="px-3 py-1.5">Harness</th>
                      <th className="px-3 py-1.5">Wire</th>
                      <th className="px-3 py-1.5">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#232A33]/70">
                    {filteredRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-6 text-center text-[#9AA7B8]">
                          No matching validation rows.
                        </td>
                      </tr>
                    ) : (
                      filteredRows.map((row, idx) => (
                        <tr key={`${row.fileName}-${row.rowNum}-${idx}`}>
                          <td className="px-3 py-1.5">
                            {row.status === 'ok' && (
                              <CheckCircle2 className="h-4 w-4 text-[#3DDC97]" />
                            )}
                            {row.status === 'warning' && (
                              <AlertTriangle className="h-4 w-4 text-[#FFB020]" />
                            )}
                            {row.status === 'error' && (
                              <XCircle className="h-4 w-4 text-[#FF5470]" />
                            )}
                          </td>
                          <td className="px-3 py-1.5 font-mono-num text-[#9AA7B8]">
                            #{row.rowNum}
                          </td>
                          <td className="px-3 py-1.5 text-[#E6EAF0]">{row.harnessId}</td>
                          <td className="px-3 py-1.5 text-[#22D3EE]">{row.wireId}</td>
                          <td
                            className={`px-3 py-1.5 ${
                              row.status === 'error'
                                ? 'text-[#FF5470]'
                                : row.status === 'warning'
                                ? 'text-[#FFB020]'
                                : 'text-[#9AA7B8]'
                            }`}
                          >
                            {row.message}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#232A33] bg-[#0E1116] px-4 py-3">
          {step === 2 ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setStep(1);
                  setPreview(null);
                }}
                className="rounded border border-[#232A33] bg-[#151A21] px-3 py-1.5 text-[12px] text-[#E6EAF0] hover:bg-[#1B222C] cursor-pointer"
              >
                Choose Different File
              </button>
              <button
                type="button"
                disabled={!preview || preview.validHarnesses.length === 0 || isSubmitting}
                onClick={() => void handleConfirmImport()}
                className="rounded bg-[#3DDC97] px-4 py-1.5 text-[12px] font-semibold text-[#0E1116] hover:bg-[#3DDC97]/90 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSubmitting
                  ? 'Adding...'
                  : `Add ${preview?.validHarnesses.length ?? 0} harness${
                      (preview?.validHarnesses.length ?? 0) === 1 ? '' : 'es'
                    } to library`}
              </button>
            </>
          ) : (
            <div className="flex w-full items-center justify-between text-[12px] text-[#9AA7B8]">
              <span>Valid harnesses are added immediately; invalid rows are skipped.</span>
              <button
                type="button"
                onClick={resetAndClose}
                className="rounded border border-[#232A33] bg-[#151A21] px-3 py-1.5 text-[12px] text-[#E6EAF0] hover:bg-[#1B222C] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

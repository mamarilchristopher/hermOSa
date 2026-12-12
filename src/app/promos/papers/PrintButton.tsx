"use client";
/** Print / Save as PDF (v1.18.0): the browser's print sheet with only the papers; the PDF takes the file name given. */
export function PrintButton({ file }: { file: string }) {
  return (
    <button type="button" onClick={() => { const was = document.title; document.title = file; window.print(); setTimeout(() => { document.title = was; }, 1000); }}>
      Print or save as PDF
    </button>
  );
}

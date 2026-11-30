"use client";

import { useState, type ReactNode } from "react";

/**
 * UX-06 (CHRIS Nov 30): a page's help text as one line under the title, with the rest of the same words behind
 * "How this works". Nothing is cut: `more` holds the rest of the original text, word for word.
 */
export function HelpLine({ children, more }: { children: ReactNode; more?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="help-line">
      <p className="muted small">
        {children}
        {more && <>{" "}<button type="button" className="help-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide ▴" : "How this works ▾"}</button></>}
      </p>
      {more && open && <p className="muted small help-more">{more}</p>}
    </div>
  );
}

import { useEffect, useState } from 'react';

/**
 * Slice a list into pages.
 *
 * `resetKey` is whatever changing it should send you back to page 1 — the
 * filter, the view, the search text. Without it you could be looking at page 3
 * of a result set that a new search just reduced to one page.
 */
export function usePagination(items, perPage, resetKey) {
  const [page, setPage] = useState(1);

  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / perPage));

  // Clamp during render, not only in an effect: polling can trim the list
  // under us, and an effect would leave one render showing an empty page
  // before it corrected itself.
  const current = Math.min(Math.max(page, 1), totalPages);

  useEffect(() => {
    setPage(1);
  }, [resetKey]);

  // Keep the state in step with the clamp above, so Prev/Next start from the
  // page actually on screen.
  useEffect(() => {
    if (page !== current) setPage(current);
  }, [page, current]);

  const start = (current - 1) * perPage;

  return {
    page: current,
    setPage,
    totalPages,
    total,
    start,
    perPage,
    visible: items.slice(start, start + perPage),
  };
}

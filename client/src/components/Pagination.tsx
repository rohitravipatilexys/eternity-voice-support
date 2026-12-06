/**
 * Pagination in Ant Design's shape: prev, numbered page boxes with ellipsis
 * jumps, then next. Colours come from this app's palette rather than antd's
 * blue.
 *
 * No total. Ant shows one by default and this did too, but the page numbers
 * already say how much there is, and "Total 31 calls" beside them was the
 * same fact counted differently.
 *
 * Renders nothing when everything fits on one page.
 */

/** How many pages either side of the current one stay visible. */
const WINDOW = 2;

/** Below this many pages, show them all rather than bothering with ellipses. */
const SHOW_ALL_UPTO = 7;

/** antd's ellipsis jumps five pages at a time. */
const JUMP = 5;

/**
 * The page list antd builds: first, a jump, a window around the current page,
 * another jump, last. Returns numbers and the strings 'jump-prev'/'jump-next'.
 */
export function pageItems(page, totalPages) {
  if (totalPages <= SHOW_ALL_UPTO) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const items: (number | string)[] = [1];
  const start = Math.max(2, page - WINDOW);
  const end = Math.min(totalPages - 1, page + WINDOW);

  if (start > 2) items.push('jump-prev');
  for (let i = start; i <= end; i += 1) items.push(i);
  if (end < totalPages - 1) items.push('jump-next');
  items.push(totalPages);

  return items;
}

export default function Pagination({ page, totalPages, onPage }) {
  if (totalPages <= 1) return null;

  const go = (next) => onPage(Math.min(Math.max(next, 1), totalPages));

  return (
    <nav className="pager" aria-label="Pages">
      <ul className="pager-list">
        <li>
          <button
            type="button"
            className="pager-item pager-arrow"
            onClick={() => go(page - 1)}
            disabled={page <= 1}
            aria-label="Previous page"
          >
            &lsaquo;
          </button>
        </li>

        {/* Replaces the numbered boxes on narrow screens — antd's own "simple"
            variant. It lives inside the list so it falls between the two
            arrows; as a sibling after the list it would end up beside them.
            aria-hidden because the buttons already announce the page. */}
        <li className="pager-simple" aria-hidden="true">
          {page} / {totalPages}
        </li>

        {/* Numbered boxes. Hidden on narrow screens by CSS, where the compact
            indicator above takes over. */}
        {pageItems(page, totalPages).map((item, index) =>
          typeof item === 'number' ? (
            <li key={item} className="pager-numbered">
              <button
                type="button"
                className={`pager-item${item === page ? ' pager-item-active' : ''}`}
                onClick={() => go(item)}
                aria-label={`Page ${item}`}
                aria-current={item === page ? 'page' : undefined}
              >
                {item}
              </button>
            </li>
          ) : (
            <li key={`${item}-${index}`} className="pager-numbered">
              <button
                type="button"
                className="pager-item pager-jump"
                onClick={() => go(item === 'jump-prev' ? page - JUMP : page + JUMP)}
                aria-label={
                  item === 'jump-prev' ? `Back ${JUMP} pages` : `Forward ${JUMP} pages`
                }
                title={item === 'jump-prev' ? `Back ${JUMP} pages` : `Forward ${JUMP} pages`}
              >
                &middot;&middot;&middot;
              </button>
            </li>
          ),
        )}

        <li>
          <button
            type="button"
            className="pager-item pager-arrow"
            onClick={() => go(page + 1)}
            disabled={page >= totalPages}
            aria-label="Next page"
          >
            &rsaquo;
          </button>
        </li>
      </ul>
    </nav>
  );
}

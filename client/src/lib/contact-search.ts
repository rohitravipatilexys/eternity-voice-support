function digitsOf(value) {
  return String(value ?? '').replace(/[^0-9]/g, '');
}

/**
 * Does this contact match what was typed?
 *
 * A numeric query compares digits, so "98765" finds "+91 98765 43210".
 * Anything else is a substring of the name, firm, or note.
 */
export function matchesContact(contact, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (q === '') return true;

  const queryDigits = digitsOf(q);
  if (queryDigits.length >= 2 && /^[\d\s+()-]+$/.test(q)) {
    return digitsOf(contact.number).includes(queryDigits);
  }

  const haystack = [contact.name, contact.company, contact.notes]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(q);
}

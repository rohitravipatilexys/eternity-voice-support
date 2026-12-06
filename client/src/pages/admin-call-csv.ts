import { ADMIN_CALL_COLUMNS } from '../../../shared/call-csv.ts';
import type { CallRecord, Contact } from '../../../shared/contracts.ts';
import { isOutbound, otherParty } from '../../../shared/call-state.ts';
import { outcomeOf, recordingStateOf } from '../lib/call-tone.ts';
import { fmtNumber } from '../lib/phone-format.ts';
import { callDuration, fmtDuration, fmtIst } from '../lib/time-format.ts';

export function adminCallCsvRows(
  calls: CallRecord[],
  lookup: (number: string | null) => Pick<Contact, 'name'> | null,
  countryCode: string,
) {
  const body = calls.map((call) => {
    const party = otherParty(call);
    const contact = lookup(party);
    return [
      call.uuid,
      fmtIst(call.startedAt),
      isOutbound(call) ? 'Outgoing' : 'Incoming',
      contact ? contact.name : '',
      fmtNumber(party, countryCode),
      outcomeOf(call).label,
      fmtDuration(callDuration(call)),
      recordingStateOf(call).label,
    ];
  });
  return [ADMIN_CALL_COLUMNS, ...body];
}

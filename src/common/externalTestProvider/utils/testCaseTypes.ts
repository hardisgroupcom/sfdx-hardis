// Provider-neutral types of the test case upsert (hardis:ticket:test-cases:upsert).
// Type-only: the ticket providers never import the external test ones
import type { TicketProviderKey } from '../../ticketProvider/index.js';

/** What a provider returns for a test case that exists on its side. */
export interface TestCaseRef {
  id: string;
  url: string;
}

/** Ticket a summary of the test cases is posted on, with the ticketing connector to post it with. */
export interface CarrierTicketRef {
  ticketId: string;
  /** Unset: the connector is deduced from the shape of the identifier */
  ticketProviderKey?: TicketProviderKey;
}

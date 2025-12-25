/**
 * Ingest Module
 *
 * Data ingestion for Geminiano
 */

export {
  parseFatturaPA,
  parseFatturaPAContent,
  validateForfettarioInvoice,
} from "./fatturapa";
export {
  loadClients,
  saveClients,
  findClient,
  upsertClient,
  importClientsFromCSV,
  importClientsFromJSON,
} from "./clients";
export { importInvoice, recordPayment, regenerateState } from "./ledger";
